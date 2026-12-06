/**
 * "Add scaffolding" on the idle-writer card adds scaffolding.
 *
 * The attention rail's "no writing activity" card (signal idle-writer) has
 * two buttons, "Send nudge" and "Add scaffolding" ("Αύξησε υποστήριξη").
 * The second carried the id `lower-scaffolding`, and its handler sent
 * `{ kind: 'scaffolding-reset' }`. On the student device a reset only removes
 * a teacher bump (app.js _clearScaffoldingBump), so for a stalled team that
 * had no bump the press changed nothing, and for one that had a bump it took
 * the support away. The button never gave anyone more support.
 *
 * The dashboard's scaffolding control already does what the label promises:
 * its HIGH button sends `{ kind: 'scaffolding-bump', delta: 1 }`
 * (dashboard.js _writeScaffolding), which the student app applies as full
 * support for the lesson it was sent in (_applyScaffoldingBump stamps the
 * week, _isCurrentLessonDay stops a replay on another day), and its LOW
 * button sends the reset. The card's button now sends that same bump, under
 * the id `add-scaffolding`, so the id says what the label says. The old id
 * runs the same branch, because the rail fetches its spec with force-cache
 * and a teacher's browser can keep the copy from before the rename (case 7).
 *
 * Run for real: the spec, attention-queue.js handleAction, dashboard.js
 * setScaffolding, and the student app's interventions listener and override
 * methods lifted from app.js.
 *
 * Fails against the unmodified tree: all seven cases (7 of 7). Case 6 pins
 * that the dashboard's LOW still takes the support back off, and fails
 * there only because the old tree has no handler to press.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const SPEC = JSON.parse(read('ar-app/teacher-dashboard/attention-spec.json'));
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const APP = read('ar-app/app.js');

/** Brace-match a function or method out of the source, skipping strings and comments. */
function lift(src, signature) {
    const at = src.indexOf(signature);
    assert.notEqual(at, -1, `${signature} must still exist`);
    let i = src.indexOf('{', at + signature.length - 1);
    let depth = 0, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(at, i + 1);
}

/** Press a card button: the real handleAction over a recording Firestore. */
async function press(actionId, { lang = 'en', teamId = 'team-d' } = {}) {
    const writes = [];
    const toasts = [];
    const stubs = [];
    const fakeDb = {
        collection: (name) => ({
            doc: (id) => ({ set: (data) => { writes.push({ name, id, data }); return Promise.resolve(); } }),
            add: (data) => { writes.push({ name, id: null, data }); return Promise.resolve(); },
        }),
    };
    const parts = [lift(AQ, 'function writeHintDoc(teamId, payload) {'),
        lift(AQ, 'function handleAction(actionId, signal) {')].join('\n');
    // eslint-disable-next-line no-new-func
    const handleAction = new Function('getDb', 'currentLang', 'toast', 'getTeams', 'getCurrentSession', 'stubbed',
        `${parts}; return handleAction;`)(
        () => fakeDb, () => lang, (m) => toasts.push(m), () => [], () => ({}), (id) => stubs.push(id));
    handleAction(actionId, { id: 'sig-1', signal: 'idle-writer', meta: { teamId } });
    await new Promise((r) => setImmediate(r));
    return { writes, toasts, stubs };
}

/** The dashboard's scaffolding control, for real. */
async function dashboardHigh() {
    const writes = [];
    const ctx = {
        window: {},
        document: { getElementById: () => null, querySelectorAll: () => [] },
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        mvAlert: () => {},
        firebase: { firestore: { FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true }) } } },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, setTimeout, clearTimeout,
    };
    vm.createContext(ctx);
    vm.runInContext(`${DASH}\nthis.__D = window.Dashboard;`, ctx);
    const d = ctx.__D;
    d.db = { collection: (name) => ({ add: (data) => { writes.push({ name, data }); return Promise.resolve(); } }) };
    d.groups = { Rovers: { sessions: [{ sessionId: 's1', teamId: 'team-d' }] } };
    d.selectedGroupId = 'Rovers';
    d.addActivityItem = () => {};
    await d.setScaffolding('high');
    return writes;
}

// A fixed clock from LOCAL date parts, as scaffold-intervention-replay does,
// so "the same lesson day" means the same thing in every timezone.
const NOW = new Date(2026, 6, 27, 12, 0, 0);
const IN_A_MOMENT = new Date(2026, 6, 27, 12, 0, 30).toISOString();
const EARLIER_TODAY = new Date(2026, 6, 27, 9, 30, 0).toISOString();
const YESTERDAY = new Date(2026, 6, 26, 12, 0, 0).toISOString();
function fixedClock() {
    const fixed = NOW.getTime();
    return class FakeDate extends Date {
        constructor(...args) { if (args.length === 0) super(fixed); else super(...args); }
        static now() { return fixed; }
    };
}

/** A student device: the real interventions listener and override methods. */
function student({ teamId = 'team-d', week = 5 } = {}) {
    const store = new Map();
    const localStorage_ = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const hints = [];
    let onSnap = null;
    const firebase_ = {
        firestore: () => ({
            collection: () => {
                const q = { where: () => q, onSnapshot: (cb) => { onSnap = cb; return () => {}; } };
                return q;
            },
        }),
    };
    const self = {
        teamId, currentLanguage: 'en', currentScaffolding: null, currentScenario: { week },
        _scaffoldOverride: null, _weekNow: week,
        getCurrentWeek() { return this._weekNow; },
        _showTeacherHint(msg) { hints.push(msg); },
        switchScaffoldLevel() {},
    };
    const m = (sig) => lift(APP, '\n    ' + sig).replace(/^\n    /, '');
    const obj = new Function('firebase', 'localStorage', 'window', 'document', 'Date', 'Number',
        'JSON', 'console', 'Array', 'Set',
        `return ({
            ${m('_initTeacherInterventionsListener() {')},
            ${m('_hasScaffoldOverrideState() {')},
            ${m('_teacherChannelSinceIso(nowMs) {')},
            ${m('_listenTeacherChannel(db, collection, teamId, sinceIso, onSnap, onErr) {')},
            ${m('_teardownTeacherInterventionsListener() {')},
            ${m('_orderInterventions(changes) {')},
            ${m('_isCurrentLessonDay(createdAt) {')},
            ${m('_scaffoldOverrideKey() {')},
            ${m('_getScaffoldOverride() {')},
            ${m('_writeScaffoldOverride(level, week) {')},
            ${m('_clearScaffoldingBump(live) {')},
            ${m('_applyScaffoldingBump(live) {')}
        });`)(firebase_, localStorage_, {}, { getElementById: () => null }, fixedClock(),
        Number, JSON, { log() {}, warn() {} }, Array, Set);
    for (const k of Object.keys(obj)) self[k] = obj[k];
    self._initTeacherInterventionsListener();
    assert.ok(onSnap, 'the listener must have subscribed');
    let n = 0;
    return {
        s: self,
        hints,
        deliver: (docs) => onSnap({ docChanges: () => docs.map((data) => ({
            type: 'added', doc: { id: 'doc-' + (n++), data: () => data },
        })) }),
        setWeek: (w) => { self._weekNow = w; self._scaffoldOverride = null; },
    };
}

test('case 1: the idle-writer card offers "Add scaffolding", and its id names what it does', () => {
    const actions = SPEC.signals['idle-writer'].actions;
    const add = actions.find((a) => a.label && a.label.en === 'Add scaffolding');
    assert.ok(add, 'the button is still on the card');
    assert.equal(add.id, 'add-scaffolding', 'the id said "lower" for a button that says "add"');
    // The teacher's Greek: a noun for a button, the glossary's term.
    assert.equal(add.label.el, 'Περισσότερη βοήθεια στο γράψιμο');
    // No button on any card falls through to the stub: every id has its case.
    const handler = lift(AQ, 'function handleAction(actionId, signal) {');
    for (const sig of Object.values(SPEC.signals)) {
        for (const a of (sig.actions || [])) {
            assert.ok(handler.includes(`case '${a.id}':`), `no handler for the "${a.label.en}" button (${a.id})`);
        }
    }
    assert.ok(!/lower-scaffolding/.test(JSON.stringify(SPEC)), 'the old id is gone from the spec');
});

test('case 2: pressing it raises support: one bump for the team', async () => {
    const { writes, toasts, stubs } = await press('add-scaffolding');
    assert.deepEqual(stubs, [], 'the press reached the stub');
    assert.equal(writes.length, 1, 'one document');
    const { name, data } = writes[0];
    assert.equal(name, 'interventions');
    assert.deepEqual(Object.keys(data).sort(), ['createdAt', 'delta', 'kind', 'teamId']);
    assert.equal(data.teamId, 'team-d');
    assert.equal(data.kind, 'scaffolding-bump', 'the "Add" button sent a reset');
    assert.equal(data.delta, 1);
    assert.match(data.createdAt, /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/, 'an ISO string, as the student compares it');
    assert.deepEqual(toasts, ['Writing support raised for the current lesson']);
    const el = await press('add-scaffolding', { lang: 'el' });
    assert.deepEqual(el.toasts, ['Η βοήθεια στο γράψιμο αυξήθηκε για το τρέχον μάθημα']);
});

test('case 3: it is the document the dashboard\'s HIGH button sends', async () => {
    const card = (await press('add-scaffolding')).writes[0];
    const high = (await dashboardHigh())[0];
    assert.equal(card.name, high.name);
    const strip = (d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'createdAt'));
    assert.deepEqual(strip(card.data), strip(high.data));
    assert.deepEqual(Object.keys(card.data).sort(), Object.keys(high.data).sort());
});

test('case 4: on the student device the card\'s press means full support, and the team is told', async () => {
    const { data } = (await press('add-scaffolding')).writes[0];
    const d = student({ week: 5 });   // a LOW week by assignment
    assert.equal(d.s._getScaffoldOverride(), null, 'the team starts on its assigned level');
    d.deliver([{ ...data, createdAt: IN_A_MOMENT }]);
    assert.equal(d.s._getScaffoldOverride(), 'high');
    assert.deepEqual(d.hints, ['Your teacher added more writing support.']);
});

test('case 5: for the current lesson only', async () => {
    const { data } = (await press('add-scaffolding')).writes[0];
    // Pressed earlier today and replayed on a reload: still this lesson.
    const today = student({ week: 5 });
    today.deliver([{ ...data, createdAt: EARLIER_TODAY }]);
    assert.equal(today.s._getScaffoldOverride(), 'high', 'a reload in the same lesson keeps it');
    // Replayed on another day: another lesson, so the assigned level.
    const later = student({ week: 5 });
    later.deliver([{ ...data, createdAt: YESTERDAY }]);
    assert.equal(later.s._getScaffoldOverride(), null, 'a press yesterday does not reach today');
    // And it expires with the week it was made in.
    const live = student({ week: 5 });
    live.deliver([{ ...data, createdAt: IN_A_MOMENT }]);
    live.setWeek(6);
    assert.equal(live.s._getScaffoldOverride(), null);
});

test('case 7: a card from a spec cached before the rename raises support too', async () => {
    // loadSpec fetches attention-spec.json with force-cache, so a browser can
    // keep the old copy, whose button still says `lower-scaffolding`.
    assert.match(lift(AQ, 'function loadSpec() {'), /cache: 'force-cache'/,
        'if the spec stops being force-cached, the alias below can go');
    const old = await press('lower-scaffolding');
    const now = await press('add-scaffolding');
    assert.deepEqual(old.stubs, [], 'the old id fell through to the stub');
    assert.equal(old.writes.length, 1);
    assert.equal(old.writes[0].data.kind, 'scaffolding-bump', 'the old id sent a reset');
    assert.equal(old.writes[0].data.delta, 1);
    assert.deepEqual(old.toasts, now.toasts);
});

test('case 6: the dashboard\'s LOW still takes it back off', async () => {
    const { data } = (await press('add-scaffolding')).writes[0];
    const d = student({ week: 5 });
    d.deliver([{ ...data, createdAt: IN_A_MOMENT }]);
    d.deliver([{ teamId: 'team-d', kind: 'scaffolding-reset', delta: 0,
        createdAt: new Date(2026, 6, 27, 12, 5, 0).toISOString() }]);
    assert.equal(d.s._getScaffoldOverride(), null, 'the team is back on its assigned level');
});
