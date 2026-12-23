/**
 * teacherConditions/{uid}: the per-class pin writes and the live pin
 * listener, on the emulator under the real rules.
 *
 * The hub wrote the doc by a read-merge-write of the whole map in which the
 * saving browser won per class, and read it once, at sign-in. So a browser,
 * or a hub tab left open, holding an old copy put back an arm cleared
 * elsewhere, wrote an old arm over one changed elsewhere, and kept
 * restamping teams with its stale pin until it reloaded.
 *
 * saveConditionAssignments now writes only the classes an action changed, as
 * one set() with merge: true and nested objects: an assignment sets
 * assignments.<class> and deletes cleared.<class> (FieldValue.delete()); a
 * clear deletes assignments.<class> and sets cleared.<class> to when; a
 * rename is both. The auth gate keeps an onSnapshot listener on the doc
 * (includeMetadataChanges) that applies the server's copy to the browser's
 * pins and gives back a pin the cloud has no record of, as a merge of that
 * class's assignment alone (it removes no clear record). The cases below run
 * those writes and that listener through the compat SDK the hub uses, and
 * hold that the rules (owner teacher or admin, no key allowlist) allow every
 * one of them, that Firestore applies them as the hub relies on — a dotted
 * class name is one map key, a delete takes one class and leaves the
 * others, the first write creates the doc — and that another teacher can
 * neither write the pins nor listen to them.
 *
 * Driven with the real code lifted from ar-app/hub.html: the class Settings
 * actions (mcSettingsAssignCondition and the rename) with the save they
 * call, and the gate's applyPinRecord and watchConditionPins. The unit layer
 * (tests/unit/hub-arm-cleared-elsewhere) runs the whole sign-in, the other
 * actions and two browsers over a fake.
 *
 * Fails against the unmodified tree: 3 of 6 (setup and teardown aside):
 * there the save writes the whole map with a plain set(), which also erases
 * every other field of the doc, and the gate has no listener. A teacher's
 * first pin, the refused other teacher and the legacy doc's write pass there
 * too.
 *
 * Run via:  cd tests && npm run test:rules
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
// The hub's code moved into ar-app/js/pages/ (the CSP refuses inline script);
// readSource puts it back where its <script> tag stands.
import { readSource } from '../unit/page-source.mjs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const here = dirname(fileURLToPath(import.meta.url));
const RULES = readFileSync(resolve(here, '..', '..', 'firestore.rules'), 'utf8');
const HUB = readSource(resolve(here, '..', '..', 'ar-app/hub.html'));

const OWNER = 'cleared-owner';
const EMAIL = 'cleared.owner@example.org';
const FRESH = 'cleared-fresh';           // a teacher with no teacherConditions doc yet
const OTHER = 'cleared-other';
const PIN_KEY = 'marsvet-condition-assignments';
const T10 = '2026-09-01T10:00:00.000Z';
const pin = (condition, assignedAt) => ({ condition, assignedAt, assignedBy: EMAIL });

/** Brace-match from the first `{` at or after `from`. */
function braced(from) {
    let depth = 0;
    for (let i = HUB.indexOf('{', from); i < HUB.length; i++) {
        if (HUB[i] === '{') depth++;
        else if (HUB[i] === '}') { depth--; if (depth === 0) return i; }
    }
    throw new Error('unbalanced braces');
}
/** A function declaration by name, whatever its parameters. */
function fn(name) {
    const m = new RegExp('(async )?function ' + name + '\\(').exec(HUB);
    assert.ok(m, 'missing: function ' + name);
    return HUB.slice(m.index, braced(HUB.indexOf(')', m.index)) + 1);
}
/** `const NAME = …;`, one line or a brace-matched object. */
function constDecl(name) {
    const at = HUB.indexOf('const ' + name + ' = ');
    assert.notEqual(at, -1, 'missing: const ' + name);
    const line = HUB.slice(at, HUB.indexOf('\n', at));
    return line.trimEnd().endsWith(';') ? line : HUB.slice(at, HUB.indexOf(';', braced(at)) + 1);
}
/** A `const NAME = (…) => {…};` declared in the auth gate (null: there is none). */
function arrow(name) {
    const at = HUB.indexOf('const ' + name + ' = (');
    return at === -1 ? null : HUB.slice(at, braced(HUB.indexOf('=>', at)) + 2);
}

/** The Settings actions and what they call, as one function of their page's globals. */
const PAGE_GLOBALS = ['window', 'AppState', 'TeamManager', 'localStorage', 'document', 'db', 'firebase', 'console',
    'setTimeout', 'hubT', 'mvConfirm', 'mvAlert', 'mcRenderSettingsSubtab', 'mcSettingsShowStatus', 'mcRenderClassList',
    'mcRenderActiveSubtab', 'mcActiveSubtab', 'currentSession', 'SESSION_STATES', 'getClasses', 'saveClasses'];
const PAGE = [constDecl('CONDITION_STORAGE_KEY'), constDecl('CONDITION_LABELS'), constDecl('CONDITION_LABEL_KEYS'),
    ...['mcConditionLabel', 'getConditionAssignments', 'saveConditionAssignments',
        'mcSettingsAssignCondition', 'mcSameClassName', 'mcSettingsRenameClass'].map(fn),
    'return { mcSettingsAssignCondition, mcSettingsRenameClass };'].join('\n');

function storage(init = {}) {
    const store = new Map(Object.entries(init));
    return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
}

let env;
const stored = async (uid = OWNER) => {
    let d;
    await env.withSecurityRulesDisabled(async (ctx) => {
        d = (await ctx.firestore().doc(`teacherConditions/${uid}`).get()).data();
    });
    return d;
};
/** Poll until `check()` holds (a listener or a fire-and-forget write landed). */
async function until(check, what) {
    for (let i = 0; i < 300; i++) {
        if (await check()) return;
        await new Promise((r) => setTimeout(r, 20));
    }
    assert.fail('timed out waiting for ' + what);
}

/**
 * One of a teacher's browsers, holding `local` pins, on a class list of
 * `classes`: `choose(cls, arm)` is Settings → Research condition ('' is "Not
 * assigned"), `rename(from, to)` the class rename, and `watch()` attaches the
 * gate's live listener. The writes are fire-and-forget, so an action resolves
 * once the per-teacher doc and the legacy one have both been written, and
 * fails if the rules refused either.
 */
function hubBrowser(uid, local = {}, classes = []) {
    const db = env.authenticatedContext(uid, { email: EMAIL }).firestore();
    const ls = storage({
        [PIN_KEY]: JSON.stringify(local), 'marsvet-classes-owner-uid': uid,
        'marsvet-classes': JSON.stringify(classes.map((name) => ({ name, week: 1 }))),
    });
    const pending = [];
    const errors = [];
    const tracked = { collection: (c) => ({
        // condition_assigned is not under test here (the unit layer pins it).
        add: async () => ({ id: 'event' }),
        doc: (id) => {
            const ref = db.collection(c).doc(id);
            return {
                get: () => ref.get(),
                set: (...a) => { const p = ref.set(...a); pending.push(p); return p; },
                update: (...a) => ref.update(...a),
                onSnapshot: (...a) => ref.onSnapshot(...a),
            };
        },
    }) };
    const AppState = { sel: null, getSelectedClassName() { return this.sel; }, setSelectedClass(n) { this.sel = n; },
        getClassSpecId: () => null };
    const TeamManager = { getAllTeams: () => [], setClassCondition: () => ({ changed: 0, synced: Promise.resolve(true) }) };
    const window = { currentTeacher: { uid, email: EMAIL }, AppState, TeamManager };
    const quiet = { log() {}, warn: (...a) => errors.push(a.join(' ')), error: (...a) => errors.push(a.join(' ')) };
    const form = {};
    const document = { getElementById: (id) => (id === 'mc-settings-rename-input' ? { value: form.rename } : null) };
    // eslint-disable-next-line no-new-func
    const page = new Function(...PAGE_GLOBALS, PAGE)(window, AppState, TeamManager, ls, document, tracked, firebase,
        quiet, setTimeout, (k, d) => d, async () => true, () => {}, () => {}, () => {}, () => {}, () => {}, 'settings',
        null, { ACTIVE: 'active', ENDED: 'ended' },
        () => JSON.parse(ls.getItem('marsvet-classes') || '[]'), (c) => ls.setItem('marsvet-classes', JSON.stringify(c)));
    const landed = async (n) => {
        for (let i = 0; i < 300 && pending.length < n + 2; i++) await new Promise((r) => setTimeout(r, 10));
        await Promise.all(pending.slice(n));
        assert.deepEqual(errors, []);
    };
    const pins = () => JSON.parse(ls.getItem(PIN_KEY) || '{}');
    return {
        pins, errors,
        async choose(cls, arm) {
            const n = pending.length;
            AppState.sel = cls;
            await page.mcSettingsAssignCondition(arm);
            await landed(n);
        },
        async rename(from, to) {
            const n = pending.length;
            AppState.sel = from;
            form.rename = to;
            page.mcSettingsRenameClass();
            await landed(n);
        },
        watch() {
            const apply = arrow('applyPinRecord');
            const watch = arrow('watchConditionPins');
            if (!apply || !watch) return () => {};   // a tree with no listener
            // eslint-disable-next-line no-new-func
            new Function('db', 'user', 'window', 'localStorage', 'firebase', 'console',
                apply + ';\n' + watch + ';\nwatchConditionPins();')(tracked, { uid, email: EMAIL }, window, ls, firebase, quiet);
            return () => window.__mcConditionsUnsub && window.__mcConditionsUnsub();
        },
    };
}

test('setup', async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-conditions-cleared',
        firestore: { rules: RULES, host: '127.0.0.1', port: 8080 },
    });
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        for (const uid of [OWNER, FRESH, OTHER]) await db.doc(`teachers/${uid}`).set({ activated: true });
        await db.doc(`teacherConditions/${OWNER}`).set({
            assignments: { Beta: pin('PAPER_SYMMETRIC', T10) },
            cleared: { Gamma: T10 }, ownerUid: OWNER, migratedFromLegacy: true,
        });
    });
});

test('the first pin of a teacher with no doc creates it, holding just that class', async () => {
    await hubBrowser(FRESH, {}, ['Alpha.1']).choose('Alpha.1', 'AR_ASYMMETRIC');
    const d = await stored(FRESH);
    assert.ok(d, 'the merge did not create the doc');
    assert.deepEqual(Object.keys(d.assignments), ['Alpha.1']);
    assert.equal(d.assignments['Alpha.1'].condition, 'AR_ASYMMETRIC');
    assert.equal(d.assignments.Alpha, undefined, 'the dot in the class name was read as a path');
    assert.equal(d.cleared, undefined, 'removing a record that is not there must leave no trace');
    assert.equal(d.ownerUid, FRESH);
    assert.equal(d.updatedBy, EMAIL);
});

test('a dotted class name is merged in as one key, beside the other classes and records', async () => {
    await hubBrowser(OWNER, { Beta: pin('PAPER_SYMMETRIC', T10) }, ['A.1', 'Beta']).choose('A.1', 'AR_ASYMMETRIC');
    const d = await stored();
    assert.deepEqual(Object.keys(d.assignments).sort(), ['A.1', 'Beta'], 'the save rewrote the other classes');
    assert.equal(d.assignments.A, undefined, 'the dot in the class name was read as a path');
    assert.deepEqual(d.cleared, { Gamma: T10 }, 'the save rewrote the clear records');
    assert.equal(d.migratedFromLegacy, true, 'the save rewrote the rest of the doc');
});

test('a clear deletes that one class and records when; a rename is one write of both names', async () => {
    const before = new Date().toISOString();
    const laptop = hubBrowser(OWNER, { 'A.1': pin('AR_ASYMMETRIC', T10), Beta: pin('PAPER_SYMMETRIC', T10) }, ['A.1', 'Beta']);
    await laptop.choose('A.1', '');
    let d = await stored();
    assert.deepEqual(Object.keys(d.assignments), ['Beta'], 'the clear took more than its class');
    assert.equal(typeof (d.cleared || {})['A.1'], 'string', 'the clear left no record');
    assert.ok(d.cleared['A.1'] >= before);
    assert.equal(d.cleared.Gamma, T10, 'an earlier record was erased');
    // The rename: the pin moves to the new name as it was.
    await laptop.rename('Beta', 'B.2');
    d = await stored();
    assert.deepEqual(Object.keys(d.assignments), ['B.2']);
    assert.deepEqual(d.assignments['B.2'], pin('PAPER_SYMMETRIC', T10));
    assert.deepEqual(Object.keys(d.cleared).sort(), ['A.1', 'Beta', 'Gamma']);
});

test('the tab open on another browser follows by its listener, and gives back only its own unsynced pin', async () => {
    // The tablet still holds A.1 as it was before the clear above, and a pin
    // the cloud never saw (set offline, its write lost).
    const tablet = hubBrowser(OWNER, { 'A.1': pin('AR_ASYMMETRIC', T10), 'Z.9': pin('PAPER_ASYMMETRIC', T10) });
    const stop = tablet.watch();
    try {
        await until(() => !tablet.pins()['A.1'] && tablet.pins()['B.2'], 'the tablet to follow the clear and the rename');
        await until(async () => !!(await stored()).assignments['Z.9'], 'the unsynced pin to be given back');
        const d = await stored();
        assert.deepEqual(Object.keys(d.assignments).sort(), ['B.2', 'Z.9'], 'the give-back wrote more than its class');
        assert.equal(d.cleared['A.1'] !== undefined, true, 'the give-back touched another class\'s record');
        // A change made on the laptop now reaches the open tablet.
        await hubBrowser(OWNER, { 'B.2': pin('PAPER_SYMMETRIC', T10) }, ['B.2']).choose('B.2', 'AR_SYMMETRIC');
        await until(() => (tablet.pins()['B.2'] || {}).condition === 'AR_SYMMETRIC', 'the tablet to take the change');
        assert.deepEqual(tablet.errors, []);
    } finally { stop(); }
});

test('another teacher can neither write a pin nor listen to the doc', async () => {
    const other = env.authenticatedContext(OTHER, { email: 'other@example.org' }).firestore();
    const ref = other.collection('teacherConditions').doc(OWNER);
    await assert.rejects(ref.set({ assignments: { Beta: pin('AR_ASYMMETRIC', T10) } }, { merge: true }),
        /PERMISSION_DENIED|permission/i);
    const err = await new Promise((resolve) => {
        const unsub = ref.onSnapshot({ includeMetadataChanges: true }, () => {}, (e) => { unsub(); resolve(e); });
    });
    assert.match(String(err && err.code), /permission-denied/);
});

test('the legacy global doc is still written whole, for older hubs', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc('settings/conditionAssignments').set({
            assignments: { Other: { condition: 'PAPER_ASYMMETRIC', assignedBy: 'someone@example.org' } },
        });
    });
    await hubBrowser(OWNER, { 'B.2': pin('AR_SYMMETRIC', T10) }, ['B.2', 'Delta']).choose('Delta', 'AR_ASYMMETRIC');
    let legacy;
    await env.withSecurityRulesDisabled(async (ctx) => {
        legacy = (await ctx.firestore().doc('settings/conditionAssignments').get()).data();
    });
    assert.deepEqual(Object.keys(legacy.assignments).sort(), ['B.2', 'Delta', 'Other']);
    assert.deepEqual(Object.keys(legacy).sort(), ['assignments', 'updatedAt', 'updatedBy']);
});

test('teardown', async () => { await env.cleanup(); });
