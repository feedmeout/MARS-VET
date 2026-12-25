/**
 * A live lesson page with no lesson on it shows the teacher's next one, also
 * when it is started on another device.
 *
 * The page followed the lesson it opened with, and a hub tab in the same
 * browser through localStorage. Open on a tablet while the teacher worked the
 * hub on the PC, it showed the first lesson's end and "Teams appear here when
 * the next session starts", and the second lesson, straight after, never came
 * until the page was reloaded.
 *
 * BEHAVIOURAL: the real dashboard.js over a fake Firestore whose listeners the
 * test answers, with the documents and in the order the emulator gave them.
 *
 * Fails against the unmodified tree: 5 of 8 (the two "left alone" cases and the page's
 * own lesson pass). The cases of a startup question without an answer, added
 * later, fail (3 of 3) when the listener's first answer is left out again.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource, withMV } from './source.mjs';

const SRC = repoSource('ar-app/teacher-dashboard/dashboard.js');
const at = (min) => new Date(Date.UTC(2026, 11, 2, 9, min)).toISOString();
const lesson = (id, min, over = {}) => ({ sessionId: id, teacherId: 'uid-t', className: 'Live 1', classId: 'C01',
    classCode: 'MARS-' + id.toUpperCase(), startTime: at(min), durationMs: 45 * 60000, state: 'active', ...over });

/**
 * The page after its startup, with `open` the lessons the teacher has open;
 * `answer` answers the startup question, in the server's place.
 */
async function page(open = [], answer = null) {
    const store = new Map();
    const docs = new Map(open.map((l) => [l.sessionId, l]));
    const lists = [], watches = new Map();
    const newest = () => [...docs.values()].filter((l) => l.state !== 'ended')
        .sort((a, b) => (a.startTime < b.startTime ? 1 : -1)).slice(0, 1)
        .map((l) => ({ id: l.sessionId, data: () => ({ ...l }) }));
    const snap = (hasPendingWrites = false) => { const d = newest(); return { empty: !d.length, docs: d, metadata: { fromCache: false, hasPendingWrites } }; };
    const query = (states) => ({
        where: (f, op, v) => query(f === 'state' ? v : states),
        orderBy() { return this; }, limit() { return this; },
        get: async () => (Array.isArray(states) ? (answer ? answer() : snap()) : { empty: true, docs: [] }),
        onSnapshot(...args) { lists.push(args.find((a) => typeof a === 'function')); return () => {}; },
    });
    const ctx = {
        console: { log() {}, info() {}, warn() {}, error() {} }, setTimeout: () => 0, clearTimeout() {},
        setInterval: () => 0, clearInterval() {},
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k) },
        document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
        addEventListener() {}, dispatchEvent() {}, location: { pathname: '/teacher-dashboard/index.html', href: '' },
    };
    ctx.window = ctx;
    withMV(ctx);
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    const D = ctx.window.Dashboard;
    for (const name of ['updateSessionLockUI', 'renderSpatialMarkers', 'renderGroups', 'updateKPIs', 'updateSpatialVisualization',
        '_clearSelection', '_refreshTeamsListenerScope', '_armSessionAutoLock', '_showEndSummary']) D[name] = () => {};
    D.teacherScope = { uid: 'uid-t', isAdmin: false };
    D.db = { collection: () => ({
        where: (f, op, v) => query(f === 'state' ? v : null),
        doc: (id) => ({ onSnapshot(...args) {
            watches.set(id, args.find((a) => typeof a === 'function'));
            return () => watches.delete(id);
        }, get: async () => ({ exists: docs.has(id), id, data: () => docs.get(id) }) }),
    }) };
    await D._initClassSession();
    const tell = (pending) => lists.forEach((f) => f(snap(pending)));
    const tellDoc = (id) => watches.get(id)?.({ exists: true, id, metadata: {}, data: () => ({ ...docs.get(id) }) });
    tell();
    return { D, docs, tell, tellDoc, shown: () => (D.classSession && D.classSession.sessionId) || null };
}

test('a page opened before the lesson shows it when it starts on another device', async () => {
    const p = await page();
    assert.equal(p.shown(), null);
    p.docs.set('one', lesson('one', 5));
    p.tell();
    assert.equal(p.shown(), 'one');
});

test('a second lesson straight after the first shows too, and follows its own document', async () => {
    const p = await page([lesson('one', 5)]);
    assert.equal(p.shown(), 'one');
    p.docs.get('one').state = 'ended';
    p.tell(); p.tellDoc('one');
    assert.equal(p.shown(), null);
    p.docs.set('two', lesson('two', 50));
    p.tell();
    assert.equal(p.shown(), 'two');
    p.docs.get('two').state = 'locked';
    p.tellDoc('two');
    assert.equal(p.D.classSession.state, 'locked');
});

for (const first of ['list', 'document']) {
    test(`a start that ends the lesson before it in the same write moves the page on (${first} first)`, async () => {
        const p = await page([lesson('one', 5)]);
        p.docs.get('one').state = 'ended';
        p.docs.set('two', lesson('two', 50));
        if (first === 'list') { p.tell(); p.tellDoc('one'); } else { p.tellDoc('one'); p.tell(); }
        assert.equal(p.shown(), 'two');
    });
}

test('a lesson whose time ran out gives way to the next class\'s', async () => {
    const p = await page([lesson('one', 5)]);
    p.D._lessonTimeIsUp = (l) => l.sessionId === 'one';
    p.docs.set('two', lesson('two', 55, { classId: 'C02', className: 'Live 2' }));
    p.tell();
    assert.equal(p.shown(), 'two');
});

test('the page\'s own lesson keeps its state when its time runs out', async () => {
    const p = await page();
    p.docs.set('one', lesson('one', 5));
    p.D.classSession = { ...lesson('one', 5) };   // from a hub tab of the browser, before the list told
    p.tell();
    p.D._lessonTimeIsUp = () => true;
    p.docs.get('one').state = p.D.classSession.state = 'locked';
    p.tell();
    assert.equal(p.D.classSession.state, 'locked');
});

test('left alone: a lesson of another day that nobody ended does not take the page after an End', async () => {
    const p = await page([lesson('old', 1, { state: 'locked' }), lesson('one', 5)]);
    p.docs.get('one').state = 'ended';
    p.tell(); p.tellDoc('one');
    assert.equal(p.shown(), null);
});

test('left alone: a lesson started elsewhere does not replace the one on the page', async () => {
    const p = await page([lesson('one', 5)]);
    p.docs.set('two', lesson('two', 20, { classId: 'C02' }));
    p.tell();
    assert.equal(p.shown(), 'one');
});

const NO_ANSWER = [
    ['no connection yet: an empty list from the browser\'s own copy', () => ({ empty: true, docs: [], metadata: { fromCache: true } })],
    ['the question fails', () => { throw new Error('unavailable'); }],
];
for (const [why, answer] of NO_ANSWER) {
    test(`a lesson already under way shows once the server answers (${why})`, async () => {
        const p = await page([lesson('one', 5)], answer);
        assert.equal(p.shown(), 'one');
        assert.equal(p.D._classSessionRecoveryFailed, false);
    });
}

test('and with none under way the page no longer says that it could not check', async () => {
    const p = await page([], NO_ANSWER[1][1]);
    assert.equal(p.shown(), null);
    assert.equal(p.D._classSessionRecoveryFailed, false, 'Start is offered');
});

test('the page looks at the waiting lesson again on its own tick, as the time of the one it shows runs out', () => {
    assert.match(SRC, /setInterval\(\(\) => \{[^}]*this\._takeNextLesson\(\);\s*\}, 30000\);/);
});

// Fails against the unmodified tree: the listener hears a Start of its own
// browser before the server does. On a slow line the page showed the lesson,
// its clock and its code, while the message beside them said that the session
// was NOT started and that Start should be pressed again.
test('a start counts once the server has it, not while the page still sends it', async () => {
    const p = await page();
    p.docs.set('refused', lesson('refused', 5));
    p.tell(true);
    assert.equal(p.shown(), null, 'no phone can join it yet');
    p.docs.delete('refused');
    p.tell();
    assert.equal(p.shown(), null);
    p.docs.set('sent', lesson('sent', 7));
    p.tell(true);
    assert.equal(p.shown(), null);
    p.tell();
    assert.equal(p.shown(), 'sent', 'a write that lands late shows by itself');
});
