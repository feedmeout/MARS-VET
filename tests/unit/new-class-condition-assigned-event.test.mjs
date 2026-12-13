/**
 * The New class dialog logs a `condition_assigned` event when it saves a
 * research condition's pin.
 *
 * A teacher can give a class its arm in two places: the class's Settings tab
 * (mcSettingsAssignCondition) or the "Research condition" radios of the New
 * class dialog (mcV2SubmitCreateClass). Both save the pin through
 * saveConditionAssignments, and both log
 *
 *     db.collection('events').add({ eventType: 'condition_assigned',
 *         className, condition, assignedBy, teacherUid, timestamp })
 *
 * so a class assigned from the dialog, the ordinary setup path, has a record
 * in the research log of when and to which arm it was assigned. The dialog's
 * create path writes the event when a real condition is chosen, with the new
 * class's name as className. The
 * cases below drive both functions and compare what they log, so the two
 * events stay field for field the same thing for the exports (data-export.js
 * dumps events by eventType and nothing reads condition_assigned specially).
 *
 * "Not assigned" writes neither a pin nor an event; case 2 guards that.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const HUB = readSource(resolve(repo, 'ar-app/hub.html'), 'utf8');

/** The source of a function, from its signature to its closing brace. */
function body(src, sig) {
    const i = src.indexOf(sig);
    assert.notEqual(i, -1, 'missing: ' + sig);
    let depth = 0;
    for (let j = src.indexOf('{', i + sig.length - 1); j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

const ARMS = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'];
const SERVER_TS = { sentinel: 'serverTimestamp' };
const TEACHER = { uid: 'uid-teacher-1', email: 'teacher@example.org' };

/**
 * A context shared by both writers. `dbMode`: 'ok' records each add,
 * 'reject' makes add() reject, 'throw' makes collection() throw, 'none'
 * leaves db undefined (the hub before Firebase is up).
 */
function harness({ teacher = TEACHER, dbMode = 'ok' } = {}) {
    const log = [];              // every write, in order
    const errors = [];
    const noop = () => {};
    const db = {
        collection(name) {
            if (dbMode === 'throw') throw new Error('firestore down');
            return {
                add(doc) {
                    log.push({ kind: 'add', collection: name, doc });
                    return dbMode === 'reject' ? Promise.reject(new Error('denied')) : Promise.resolve({ id: 'e1' });
                },
            };
        },
    };
    const ctx = {
        getClasses: () => [],
        saveClasses: (c) => log.push({ kind: 'classes', classes: JSON.parse(JSON.stringify(c)) }),
        getConditionAssignments: () => ({}),
        saveConditionAssignments: (a) => log.push({ kind: 'pin', assignments: JSON.parse(JSON.stringify(a)) }),
        hubT: (k, d) => d,
        firebase: { firestore: { FieldValue: { serverTimestamp: () => SERVER_TS } } },
        console: { error: (...a) => errors.push(a), warn: noop, log: noop },
        currentTeacher: teacher,
        // Settings-path collaborators: a first assignment on a clean class.
        mcConditionLabel: () => null,
        mcRenderSettingsSubtab: noop,
        mcSettingsShowStatus: noop,
        mvConfirm: async () => { throw new Error('a first assignment must not confirm'); },
        // Dialog-path collaborators.
        mcV2SetCreateClassError: (m) => { if (m) throw new Error(m); },
        mcV2CloseCreateClassModal: noop, mcRenderClassList: noop, mcRenderDetailHeader: noop,
        mcV2ApplyMode: noop, mcV2RenderClassScreen: noop, setTimeout: noop,
        Date, JSON, Promise,
    };
    if (dbMode !== 'none') ctx.db = db;
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext([
        'var mcActiveSubtab = null;',
        'var currentSession = null;',
        "var SESSION_STATES = { ACTIVE: 'active' };",
        body(HUB, 'const CONDITION_LABELS = {') + ';',
        body(HUB, 'function mcValidDeliberationSeconds(n) {'),
        body(HUB, 'function mcValidLeaderboardWeights(id) {'),
        body(HUB, 'function mcV2SubmitCreateClass() {'),
        body(HUB, 'async function mcSettingsAssignCondition(conditionValue) {'),
    ].join('\n'), ctx);
    return { ctx, log, errors };
}

/** Submit the New class dialog with the given name and condition radio. */
function createFromDialog(h, { name = 'Tourism 2B', condition = '' } = {}) {
    const el = (value) => ({ value, focus() {}, style: {}, textContent: '' });
    const fields = {
        'mc-v2-new-name': el(name), 'mc-v2-new-week': el('1'),
        'mc-v2-new-deliberation': el('30'), 'mc-v2-new-info': el('role'), 'mc-v2-new-weights': el('default'),
    };
    h.ctx.document = { getElementById: (id) => fields[id] || null, querySelectorAll: () => [] };
    h.ctx.mcV2GetSelectedRadio = (g) => (g === 'mc-v2-condition' ? condition : 'tourism');
    h.ctx.mcV2SubmitCreateClass();
}

/** Assign from an existing class's Settings tab. */
async function assignFromSettings(h, { name = 'Tourism 2B', condition }) {
    h.ctx.AppState = { getSelectedClassName: () => name, getClassSpecId: () => null };
    await h.ctx.mcSettingsAssignCondition(condition);
}

const events = (log) => log.filter((w) => w.kind === 'add');
const plain = (o) => JSON.parse(JSON.stringify(o));
const tick = () => new Promise((r) => setImmediate(r));

test('case 1: a condition chosen in the New class dialog writes one condition_assigned event, after the pin', () => {
    for (const condition of ARMS) {
        const h = harness();
        createFromDialog(h, { name: 'Tourism 2B', condition });
        const evs = events(h.log);
        assert.equal(evs.length, 1, condition + ': exactly one event');
        assert.equal(evs[0].collection, 'events');
        assert.deepEqual(plain(evs[0].doc), {
            eventType: 'condition_assigned',
            className: 'Tourism 2B',
            condition,
            assignedBy: TEACHER.uid,
            teacherUid: TEACHER.uid,
            userId: TEACHER.uid,
            timestamp: SERVER_TS,
        }, condition);
        assert.ok(!JSON.stringify(evs[0].doc).includes(TEACHER.email), 'no email reaches the research log');
        // The pin is still saved, and saved first, as on the Settings tab.
        const kinds = h.log.map((w) => w.kind);
        assert.deepEqual(kinds, ['classes', 'pin', 'add'], condition);
        assert.equal(h.log[1].assignments['Tourism 2B'].condition, condition);
    }
});

test('case 2: "Not assigned" writes neither a pin nor an event', () => {
    for (const condition of ['', 'NOT_A_CONDITION']) {
        const h = harness();
        createFromDialog(h, { condition });
        assert.deepEqual(h.log.map((w) => w.kind), ['classes'], JSON.stringify(condition));
    }
});

test('case 3: the dialog event is the Settings event, field for field', async () => {
    for (const teacher of [TEACHER, null]) {
        for (const condition of ARMS) {
            const fromDialog = harness({ teacher });
            createFromDialog(fromDialog, { name: 'Electricians A', condition });
            const fromSettings = harness({ teacher });
            await assignFromSettings(fromSettings, { name: 'Electricians A', condition });
            const a = events(fromDialog.log);
            const b = events(fromSettings.log);
            assert.equal(b.length, 1, 'premise: the Settings tab logs the assignment');
            assert.equal(a.length, 1, condition + ': the dialog logs it too');
            assert.equal(a[0].collection, b[0].collection);
            assert.deepEqual(plain(a[0].doc), plain(b[0].doc), condition + ' / teacher ' + (teacher ? 'signed in' : 'missing'));
        }
    }
    // Signed out, both stamp the same fallbacks.
    const h = harness({ teacher: null });
    createFromDialog(h, { condition: 'AR_SYMMETRIC' });
    const doc = events(h.log)[0].doc;
    assert.equal(doc.assignedBy, 'unknown');
    assert.equal(doc.teacherUid, null);
});

test('case 4: a failed event write is logged and never stops the class being created', async () => {
    // add() rejects: reported the way the Settings tab reports it.
    const rejected = harness({ dbMode: 'reject' });
    createFromDialog(rejected, { condition: 'PAPER_ASYMMETRIC' });
    await tick();
    assert.equal(events(rejected.log).length, 1, 'the write was attempted');
    assert.equal(rejected.errors.length, 1);
    assert.equal(rejected.errors[0][0], 'Error logging condition assignment:');
    // A new class opens on its Teams tab, not on Settings.
    assert.equal(rejected.ctx.mcActiveSubtab, 'teams', 'the dialog finished: the new class opens on Teams');

    // collection() throws, or db is not there yet: swallowed, class and pin kept.
    for (const dbMode of ['throw', 'none']) {
        const h = harness({ dbMode });
        assert.doesNotThrow(() => createFromDialog(h, { condition: 'AR_ASYMMETRIC' }), dbMode);
        assert.deepEqual(h.log.map((w) => w.kind), ['classes', 'pin'], dbMode);
        assert.equal(h.ctx.mcActiveSubtab, 'teams', dbMode);
    }
});
