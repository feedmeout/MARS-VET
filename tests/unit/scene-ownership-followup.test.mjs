/**
 * Owner-keyed customScenes doc ids: the behaviours that depend on the id scheme.
 *
 *   1. A legacy (global-id) scene hydrates the builder through the legacy fallback, and an ordinary edit-and-save must not
 *      leave two documents standing. Delete removes both, so students stop seeing a photo the teacher was told is deleted
 *      "permanently".
 *   2. Hotspot ids derive from the scene doc id and the persisted tap bucket is keyed by scenario+location only, so a
 *      re-publish must not orphan the taps students already made (the "All observations complete -> Next" gate, `totalTapped`,
 *      and `hotspot_tap.order` all depend on that).
 *   3. The rules gate tests ownership, not id SHAPE, and an underscore in a scenario id or a uid does not defeat it.
 *      (The rules-layer proof is tests/firestore-rules/custom-scenes.test.mjs; the source pin is here.)
 *   4. The docs describe the owner-keyed id as the contract.
 *   5. The legacy READ fallback is the sole resolution path for every scene published under the global id, so it has its own
 *      behavioural coverage: if it broke, existing classroom scenes would go blank with the suite green.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const read = (p) => readSource(resolve(root, p), 'utf8');

const CS_SRC = read('ar-app/js/custom-scenes.js');
const HOTSPOTS_SRC = read('ar-app/js/ar-hotspots.js');
const HUB = hubSource();
const APP = appSource();
const RULES = read('firestore.rules');
const PLAYBOOK = read('docs/AR_SCENE_PLAYBOOK.md');

/** Strip comments — LINE first, then block. Reversing the order makes an
 *  innocuous `// … /*.js …` line swallow the rest of the file and every
 *  assertion below pass vacuously. */
function stripComments(src) {
    return src.replace(/^\s*\/\/[^\n]*$/gm, '')
        .replace(/\/\*[\s\S]*?\*\//g, '');
}

// ---------------------------------------------------------------------------
// The legacy read fallback resolves a scene published under the global id
// ---------------------------------------------------------------------------

/**
 * Load custom-scenes.js against a fake Firestore whose `customScenes`
 * collection holds exactly the docs given. Returns { CustomScenes, reads }.
 */
function loadCustomScenes(docs, { ownerUid = null, currentTeacher = null } = {}) {
    const reads = [];
    const collection = (name) => {
        assert.equal(name, 'customScenes');
        return {
            doc: (id) => ({
                get: () => {
                    reads.push(id);
                    const data = docs[id];
                    return Promise.resolve({
                        exists: !!data,
                        id,
                        data: () => data,
                    });
                },
            }),
            where: () => ({ limit: () => ({ get: () => Promise.resolve({ empty: true, docs: [] }) }) }),
        };
    };
    const store = {};
    if (ownerUid) {
        store['marsvet-active-class-session'] = JSON.stringify({ teacherUid: ownerUid });
    }
    const win = {
        firebase: { apps: [{}], firestore: () => ({ collection }) },
        localStorage: {
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
        },
        console: { warn() {}, log() {} },
    };
    if (currentTeacher) win.currentTeacher = currentTeacher;
    const ctx = { window: win, ...win };
    ctx.globalThis = ctx;
    vm.runInNewContext(CS_SRC, ctx);
    return { CS: ctx.window.CustomScenes, reads };
}

const SCENE = (id) => ({
    id,
    image: 'data:image/jpeg;base64,AAAA',
    hotspots: [{ n: 1, x: 10, y: 20, label: { en: 'A', el: 'Α' }, observation: { en: 'o', el: 'ο' } }],
});

test('a pre-fix scene still resolves through the legacy id', async () => {
    const legacyId = 'cs__hvac-refrigeration-01__loc_1';
    const { CS, reads } = loadCustomScenes({ [legacyId]: SCENE(legacyId) }, { ownerUid: 'teacher-1' });
    const doc = await CS.getForLocation('hvac-refrigeration-01', 'loc_1');
    assert.ok(doc, 'the whole migration promise is that this keeps rendering');
    assert.equal(doc.image, 'data:image/jpeg;base64,AAAA');
    // Owned id first, legacy second — order matters, see below.
    assert.deepEqual(reads, ['cs__teacher-1__hvac-refrigeration-01__loc_1', legacyId]);
});

test('the owner\'s own copy WINS over a surviving legacy doc', async () => {
    const legacyId = 'cs__hvac-refrigeration-01__loc_1';
    const ownedId = 'cs__teacher-1__hvac-refrigeration-01__loc_1';
    const owned = { ...SCENE(ownedId), image: 'data:image/jpeg;base64,MINE' };
    const { CS, reads } = loadCustomScenes(
        { [legacyId]: SCENE(legacyId), [ownedId]: owned }, { ownerUid: 'teacher-1' });
    const doc = await CS.getForLocation('hvac-refrigeration-01', 'loc_1');
    assert.equal(doc.image, 'data:image/jpeg;base64,MINE',
        'once a teacher re-publishes, nobody can overwrite them again');
    assert.deepEqual(reads, [ownedId], 'the legacy doc must not even be read');
});

test('with no resolvable owner, only the legacy id is tried', async () => {
    const legacyId = 'cs__hvac-refrigeration-01__loc_1';
    const { CS, reads } = loadCustomScenes({ [legacyId]: SCENE(legacyId) }, {});
    const doc = await CS.getForLocation('hvac-refrigeration-01', 'loc_1');
    assert.ok(doc);
    assert.deepEqual(reads, [legacyId]);
});

test('the student resolves their JOINED CLASS\'s teacher, not their own uid', async () => {
    // resolveOwnerUid prefers window.currentTeacher (the hub) and falls back to
    // the class link (every student page). Without that fallback a student
    // would resolve no owner and silently drop to the legacy doc — which is
    // some other teacher's scene, or nothing.
    const ownedId = 'cs__teacher-9__hvac-refrigeration-01__loc_1';
    const { CS, reads } = loadCustomScenes({ [ownedId]: SCENE(ownedId) }, { ownerUid: 'teacher-9' });
    const doc = await CS.getForLocation('hvac-refrigeration-01', 'loc_1');
    assert.ok(doc, 'the student must see their own teacher\'s scene');
    assert.equal(reads[0], ownedId);
});

test('the cache key carries the owner', async () => {
    // Two teachers on one device (a shared classroom laptop) must not serve
    // each other's scene out of the module cache.
    const a = 'cs__teacher-a__s__l';
    const b = 'cs__teacher-b__s__l';
    const docs = { [a]: { ...SCENE(a), image: 'A' }, [b]: { ...SCENE(b), image: 'B' } };
    const { CS } = loadCustomScenes(docs, { ownerUid: 'teacher-a' });
    assert.equal((await CS.getForLocation('s', 'l', 'teacher-a')).image, 'A');
    assert.equal((await CS.getForLocation('s', 'l', 'teacher-b')).image, 'B');
});

// ---------------------------------------------------------------------------
// A re-published scene must not orphan the taps a student already made
// ---------------------------------------------------------------------------

/**
 * Run ar-hotspots.js in a fake DOM/localStorage and hand back the module.
 * Only the pieces restoreTappedFromStorage touches are stubbed.
 */
function loadHotspots(seed = {}) {
    const store = { ...seed };
    const win = {
        localStorage: {
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; },
        },
        addEventListener() {},
        dispatchEvent() {},
        CSS: { escape: (s) => s },
        setTimeout: (fn) => { /* visuals need a DOM; skip */ void fn; return 0; },
    };
    const ctx = {
        window: win,
        localStorage: win.localStorage,
        CSS: win.CSS,
        setTimeout: win.setTimeout,
        clearTimeout() {},
        document: {
            readyState: 'complete',
            addEventListener() {},
            querySelector: () => null,
            querySelectorAll: () => [],
            createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} }),
        },
        console: { log() {}, warn() {}, error() {}, info() {} },
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(HOTSPOTS_SRC, ctx);
    return { AR: ctx.window.ARHotspots, store };
}

const KEY = 'mvet:tapped:hvac-refrigeration-01::loc_1';
const liveHotspots = (prefix) => [1, 2].map((n) => ({
    id: `${prefix}__h${n}`,
    label: { en: 'x', el: 'χ' },
    observationPrompt: { en: 'p', el: 'π' },
    roleVisibility: ['navigator', 'narrator', 'recorder', 'critic'],
    required: true,
}));

test('taps made before a re-publish survive the id reshape', () => {
    const OLD = 'cs__hvac-refrigeration-01__loc_1';
    const NEW = 'cs__teacher-1__hvac-refrigeration-01__loc_1';
    const { AR } = loadHotspots({
        [KEY]: JSON.stringify([
            [`${OLD}__h1`, { id: `${OLD}__h1`, timestamp: 1, order: 1, role: 'navigator' }],
            [`${OLD}__h2`, { id: `${OLD}__h2`, timestamp: 2, order: 2, role: 'navigator' }],
        ]),
    });
    AR.loadLocation('hvac-refrigeration-01', 'loc_1', liveHotspots(NEW), 'navigator', 'AR_ASYM');
    // The gate the student actually hits.
    assert.equal(AR.isObservationComplete(), true,
        'the "All observations complete → Next" gate must not re-close on a student who finished');
});

test('a tap for a hotspot that no longer exists is DROPPED, not carried', () => {
    const OLD = 'cs__hvac-refrigeration-01__loc_1';
    const NEW = 'cs__teacher-1__hvac-refrigeration-01__loc_1';
    const { AR, store } = loadHotspots({
        [KEY]: JSON.stringify([
            [`${OLD}__h1`, { id: `${OLD}__h1`, timestamp: 1, order: 1, role: 'navigator' }],
            [`${OLD}__h2`, { id: `${OLD}__h2`, timestamp: 2, order: 2, role: 'navigator' }],
            // The teacher deleted hotspot 3 in the re-publish.
            [`${OLD}__h3`, { id: `${OLD}__h3`, timestamp: 3, order: 7, role: 'navigator' }],
        ]),
    });
    AR.loadLocation('hvac-refrigeration-01', 'loc_1', liveHotspots(NEW), 'navigator', 'AR_ASYM');
    const snap = AR.getObservationState ? AR.getObservationState() : null;
    if (snap && typeof snap.markedTotal === 'number') {
        assert.equal(snap.markedTotal, 2, 'a 2-hotspot scene must not report 3 marked');
    }
    // The bucket is rewritten with the reconciled set, so the dead id does not
    // live in localStorage forever inflating totalTapped on every later load.
    const rewritten = JSON.parse(store[KEY]);
    const ids = rewritten.map((e) => e[0]).sort();
    assert.deepEqual(ids, [`${NEW}__h1`, `${NEW}__h2`]);
});

test('the marks on a teacher\'s picture survive the built-in story the page opens with', () => {
    // The viewer opens on the built-in story and gets the teacher's a moment
    // later. The first restore matched none of the saved marks and emptied the
    // bucket, so a student back at the station found every clue open again.
    const MINE = 'cs__teacher-1__hvac-refrigeration-01__loc_1';
    const { AR, store } = loadHotspots({
        [KEY]: JSON.stringify([1, 2].map((n) =>
            [`${MINE}__h${n}`, { id: `${MINE}__h${n}`, timestamp: n, order: n, role: 'navigator' }])),
    });
    const builtIn = [{ ...liveHotspots('x')[0], id: 'ice_on_coil' }];
    const open = (points, opts) =>
        AR.loadLocation('hvac-refrigeration-01', 'loc_1', points, 'navigator', 'PAPER_ASYM', opts);
    open(builtIn, { keepUnplaced: true });
    assert.equal(AR.getObservationState().markedTotal, 0, 'marks of other points are not counted');
    AR.markByIdFromPaperForm('ice_on_coil');   // a mark made meanwhile writes the bucket again
    assert.equal(JSON.parse(store[KEY]).length, 3);
    open(liveHotspots(MINE), { keepUnplaced: false });
    assert.equal(AR.getObservationState().markedTotal, 2);
    assert.equal(AR.isObservationComplete(), true, 'the student had finished the station');
    assert.deepEqual(JSON.parse(store[KEY]).map((e) => e[0]).sort(), [`${MINE}__h1`, `${MINE}__h2`]);
});

test('the viewer keeps unmatched marks until the server gave the teacher\'s stories', () => {
    const VIEWER = read('ar-app/js/pages/scene-viewer/controller.js');
    assert.match(VIEWER, /var teacherStoryRead = false;/);
    assert.match(VIEWER, /keepUnplaced: !teacherStoryRead/);
    assert.match(VIEWER, /teacherStoryRead = !\(snap\.metadata && snap\.metadata\.fromCache\);/);
});

test('a pure RENAME heals the bucket too, not just a drop', () => {
    // Caught by the live probe, not by the suite's first version: the
    // heal was gated on `STATE.tapped.size !== parsed.length`, and the common
    // case — every id re-prefixed, none removed — keeps the count identical.
    // The stale ids then sat in localStorage forever, re-derived on every load.
    const OLD = 'cs__hvac-refrigeration-01__loc_1';
    const NEW = 'cs__teacher-1__hvac-refrigeration-01__loc_1';
    const { AR, store } = loadHotspots({
        [KEY]: JSON.stringify([
            [`${OLD}__h1`, { id: `${OLD}__h1`, timestamp: 1, order: 1, role: 'navigator' }],
            [`${OLD}__h2`, { id: `${OLD}__h2`, timestamp: 2, order: 2, role: 'navigator' }],
        ]),
    });
    AR.loadLocation('hvac-refrigeration-01', 'loc_1', liveHotspots(NEW), 'navigator', 'AR_ASYM');
    const ids = JSON.parse(store[KEY]).map((e) => e[0]).sort();
    assert.deepEqual(ids, [`${NEW}__h1`, `${NEW}__h2`],
        'same count, but every id moved — the bucket must be rewritten');
});

test('the reconciliation is pinned in source, with its reasons', () => {
    const fn = HOTSPOTS_SRC.slice(
        HOTSPOTS_SRC.indexOf('function restoreTappedFromStorage'),
        HOTSPOTS_SRC.indexOf('function applyTappedVisualsFromState'));
    assert.match(fn, /__h\(\\d\+\)\$/, 'remap keys on the trailing hotspot number');
    assert.match(fn, /if \(!remapped\) return;/, 'unmatched ids are dropped');
    assert.match(fn, /persistTappedToStorage\(\);/, 'and the bucket is rewritten');
});

test('an untouched scene is unaffected by the reconciliation', () => {
    const NEW = 'cs__teacher-1__hvac-refrigeration-01__loc_1';
    const { AR, store } = loadHotspots({
        [KEY]: JSON.stringify([
            [`${NEW}__h1`, { id: `${NEW}__h1`, timestamp: 1, order: 1, role: 'navigator' }],
        ]),
    });
    const before = store[KEY];
    AR.loadLocation('hvac-refrigeration-01', 'loc_1', liveHotspots(NEW), 'navigator', 'AR_ASYM');
    assert.equal(AR.isObservationComplete(), false, 'one of two tapped is not complete');
    assert.equal(store[KEY], before, 'nothing to reconcile → no pointless rewrite');
});

// ---------------------------------------------------------------------------
// One Delete must actually delete
// ---------------------------------------------------------------------------

test('publishing retires the author\'s own pre-fix copy', () => {
    const code = stripComments(HUB);
    assert.match(code, /await sbRetireOwnLegacyScene\(sbOwnerUid, saving\);/,
        'an edit-and-save of a pre-fix scene must migrate, not duplicate');
    const save = HUB.indexOf('async function sbSaveScene');
    const ref = HUB.indexOf("const sceneRef = db.collection('customScenes').doc(sceneDoc.id)", save);
    const set = HUB.indexOf('tx.set(sceneRef, sceneDoc)', ref);
    const retire = HUB.indexOf('sbRetireOwnLegacyScene(sbOwnerUid, saving)', save);
    const committed = HUB.indexOf('await hubWithTimeout(db.runTransaction(publish), HUB_SAVE_TIMEOUT_MS);', set);
    assert.ok(ref > save && set > ref && committed > set && retire > committed,
        'retire only AFTER the owned copy is safely written');
});

test('deleting removes the legacy copy too', () => {
    const del = HUB.indexOf('async function sbDeleteScene');
    const body = HUB.slice(del, HUB.indexOf('window.sbDeleteScene', del));   // the whole function
    assert.match(body, /sbRetireOwnLegacyScene\(_sbOwner, deleting\)/,
        'choosing ONE id is what made "deleted permanently" false');
});

test('the retirement is gated on createdBy, never on the id alone', () => {
    const fn = HUB.slice(
        HUB.indexOf('async function sbRetireOwnLegacyScene'),
        HUB.indexOf('async function sbDeleteScene'));
    assert.match(fn, /createdBy \|\| ''\) !== ownerUid\) return false;/,
        'a legacy doc was SHARED — deleting a colleague\'s scene is not cleanup');
    assert.match(fn, /catch \(err\)/, 'cleanup must never fail the publish or the delete');
});

test('the student intro screen no longer resurrects an unwired scene', () => {
    const at = APP.indexOf('window.CustomScenes.getForLocation(scenario.id, location.id)');
    assert.notEqual(at, -1);
    const before = APP.slice(at - 900, at);
    assert.match(before, /if \(!location\.customSceneId\) return;/,
        'gate on the scenario\'s own pointer, as scene-viewer.html always has');
});

// ---------------------------------------------------------------------------
// Ownership is a field, not an id shape
// ---------------------------------------------------------------------------

test('the shape-inference bypass is gone from the rules', () => {
    const at = RULES.indexOf('match /customScenes/{sceneId}');
    assert.notEqual(at, -1);
    // Strip comments FIRST: the block now explains the bypass at length, and
    // scanning the raw text matches the explanation rather than the rule — the
    // exact trap the project keeps re-learning.
    const block = stripComments(RULES.slice(at, RULES.indexOf('\n    }', at)));
    assert.ok(!/\!sceneId\.matches\('\^cs__\[\^_\]\+__\[\^_\]\+__\.\*'\)/.test(block),
        'an underscore in a scenario id or a uid defeated this outright');
    assert.match(block, /allow create, update:/, 'the stripper must not have eaten the rule');
    assert.match(block, /request\.resource\.data\.get\('createdBy', ''\) == request\.auth\.uid/,
        'create/update check the author field');
    assert.match(block, /resource\.data\.get\('createdBy', ''\) == request\.auth\.uid/,
        'and delete keys the legacy escape hatch on it');
    assert.match(block, /isExistingAdmin\(\)/,
        'a malformed createdBy must not make a doc permanently undeletable');
});

test('create requires the owned id outright — no legacy write path remains', () => {
    const at = RULES.indexOf('match /customScenes/{sceneId}');
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    const create = block.slice(block.indexOf('allow create, update:'), block.indexOf('allow delete:'));
    assert.match(create, /sceneId\.matches\('\^cs__' \+ request\.auth\.uid \+ '__\.\*'\)/);
    assert.ok(!/\|\|/.test(create.split('&&')[1] || ''),
        'the owned-id clause must not be an alternation any more');
});

// ---------------------------------------------------------------------------
// The contract is documented as it now is
// ---------------------------------------------------------------------------

test('no present-tense doc still calls the global id the contract', () => {
    for (const [label, src] of [
        ['custom-scenes.js header', CS_SRC.slice(0, CS_SRC.indexOf('(function (global)'))],
        ['hub.html Scene Builder header', HUB.slice(HUB.indexOf('// log observations, role-gated'), HUB.indexOf('// log observations, role-gated') + 700)],
        ['AR_SCENE_PLAYBOOK.md', PLAYBOOK],
    ]) {
        const stale = /cs__<scenarioId>__<locationId>/g;
        const hits = (src.match(stale) || []);
        for (const h of hits) {
            const at = src.indexOf(h);
            const near = src.slice(Math.max(0, at - 220), at + 220);
            assert.ok(/legacy|read-only|pre-fix|before/i.test(near),
                `${label}: "${h}" must be marked as the legacy fallback, not the contract`);
        }
    }
});

test('the owner-keyed shape is what the docs now state', () => {
    assert.match(CS_SRC, /cs__<ownerUid>__<scenarioId>__<locationId>/);
    assert.match(HUB, /cs__<ownerUid>__<scenarioId>__<locationId>/);
    assert.match(PLAYBOOK, /cs__<ownerUid>__<scenarioId>__<locationId>/);
});
