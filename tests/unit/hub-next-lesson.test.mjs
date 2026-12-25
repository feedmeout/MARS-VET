/**
 * A hub with no lesson running on it shows the teacher's next one, also when
 * it is started on another device, and Start there never ends it unasked.
 *
 * The hub asked the server for a running lesson once, as the page opened, and
 * otherwise heard only of a tab in the same browser. Open on a second computer
 * while the teacher started the lesson on the first, it said "No active
 * session. Start a session below." through the whole lesson, and Start there
 * ended the lesson the class was in, with no question.
 *
 * BEHAVIOURAL: the hub's real functions over a fake Firestore whose listeners
 * the test answers.
 *
 * Fails against the unmodified tree: 9 of 13 (the two "left alone" cases, the agreed
 * end and the page's own lesson pass). The three cases of a question without an
 * answer, added later, fail when the first answer of the hub's listener is left
 * out again, and the third when the question has no limit. The two of a lesson
 * locked on the page fail without the look at the waiting one.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn, withMV } from './source.mjs';

const HUB = hubSource();
const MIN = 60000;
const lesson = (id, minutesAgo, over = {}) => ({ sessionId: id, teacherId: 'uid-t', className: 'A1', classId: 'C01',
    startTime: new Date(Date.now() - minutesAgo * MIN).toISOString(), liveStartTimeMs: Date.now() - minutesAgo * MIN,
    durationMs: 45 * MIN, state: 'active', ...over });
const has = (name) => HUB.includes(`function ${name}(`);

/**
 * The hub after sign-in, with `open` the teacher's lessons on the server;
 * `answer` answers the question the hub puts as it opens, in the server's place.
 */
async function page(open = [], { hidden = false, answer = null } = {}) {
    const store = new Map(), docs = new Map(open.map((l) => [l.sessionId, l]));
    const lists = [], ticks = [], watches = new Map(), seen = [], said = [], asked = [];
    const doc = (id) => ({ id, exists: docs.has(id), metadata: {}, ref: { id }, data: () => ({ ...docs.get(id) }) });
    const newest = () => {
        const d = [...docs.values()].filter((l) => l.state !== 'ended')
            .sort((a, b) => (a.startTime < b.startTime ? 1 : -1)).slice(0, 1).map((l) => doc(l.sessionId));
        return { empty: !d.length, docs: d, metadata: { fromCache: false } };
    };
    const query = (openOnly) => ({
        where: (f) => query(openOnly || f === 'state'), orderBy() { return this; }, limit() { return this; },
        get: async () => (openOnly ? (answer ? answer() : newest()) : { docs: [...docs.keys()].map(doc), metadata: { fromCache: false } }),
        onSnapshot(...args) { lists.push(args.find((a) => typeof a === 'function')); return () => {}; },
    });
    const ctx = {
        console: { log() {}, warn() {}, error() {} }, setImmediate, setTimeout: () => 0, clearTimeout() {}, clearInterval() {},
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k) },
        document: { hidden, addEventListener: (type, cb) => { if (type === 'visibilitychange') seen.push(cb); } },
        db: {
            collection: () => ({
                where: (f) => query(f === 'state'),
                doc: (id) => ({ id, onSnapshot(...args) {
                    watches.set(id, args.find((a) => typeof a === 'function'));
                    return () => watches.delete(id);
                } }),
            }),
            batch: () => {
                const ops = [];
                return {
                    update: (ref, data) => ops.push(() => Object.assign(docs.get(ref.id), data)),
                    set: (ref, data) => ops.push(() => docs.set(ref.id, data)), commit: async () => ops.forEach((f) => f()),
                };
            },
        },
        currentTeacher: { uid: 'uid-t' }, getClasses: () => [], saveClasses() {},
        AppState: { changeLesson: async (db, l, fields) => Object.assign(docs.get(l.sessionId), fields) },
        HUB_SAVE_TIMEOUT_MS: 50, generateSessionCode: () => 'MARS-AAAA', mcShownClassName: (n) => n,
        hubT: (_k, f) => f, mvConfirm: async (m) => { asked.push(m); return true; },
        mcShowSessionMessage: (m) => said.push(m), mcUpdateSessionUI() {}, _armAdoptedSessionClock() {}, setInterval: (f) => { ticks.push(f); return 1; },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(`
        let currentSession = null, _mcLastAnnouncedState = null, sessionAutoLockTimer = null, sessionUpdateInterval = null,
            sessionDocUnsub = null, nextLesson = null, nextLessonUnsub = null;
        const SESSION_STATES = { NOT_STARTED: 'not_started', ACTIVE: 'active', LOCKED: 'locked', ENDED: 'ended' };
        const hubWithTimeout = (p) => Promise.race([p, new Promise((_, no) => setImmediate(() => no(new Error('timeout'))))]);
        ${['_sessionWrite', 'startClassSession', 'loadActiveSession', 'watchClassSessionDoc', 'adoptLocalSessionRecord',
        'endClassSession', 'startSessionUpdateInterval',
        ...['lessonRuns', 'watchForNextLesson', 'takeNextLesson', 'showLessonFromElsewhere'].filter(has)].map((n) => fn(HUB, n)).join('\n')}
        window.__shown = () => currentSession;`, ctx);
    await ctx.loadActiveSession();
    const tell = () => lists.forEach((f) => f(newest()));
    const tellDoc = (id) => watches.get(id)?.(doc(id));
    tell();
    ctx.startSessionUpdateInterval();
    const other = (id) => { store.set('marsvet-active-session', JSON.stringify(docs.get(id))); ctx.adoptLocalSessionRecord(); };
    return { docs, tell, tellDoc, other, tick: () => ticks.at(-1)(), end: () => ctx.endClassSession(), said, asked, now: () => ctx.__shown(), shown: () => ctx.__shown()?.sessionId || null, stored: () => store.get('marsvet-active-session'),
        look: () => { ctx.document.hidden = false; seen.forEach((f) => f()); },
        start: (className = 'A1', classId = 'C01') => ctx.startClassSession({ className, classId, scenarioId: 'hvac-refrigeration-01' }) };
}

test('a hub left open shows a lesson started on another device, and follows it', async () => {
    const p = await page();
    assert.equal(p.shown(), null);
    p.docs.set('one', lesson('one', 0));
    p.tell();
    assert.equal(p.shown(), 'one');
    assert.equal(JSON.parse(p.stored()).sessionId, 'one', 'the rail and the live page read it from there');
    p.docs.get('one').state = 'ended';
    p.tellDoc('one');
    assert.equal(p.shown(), null);
});

for (const first of ['list', 'document']) {
    test(`a start elsewhere that ends the lesson on the page moves the hub on (${first} first)`, async () => {
        const p = await page([lesson('one', 5)]);
        assert.equal(p.shown(), 'one');
        p.docs.get('one').state = 'ended';
        p.docs.set('two', lesson('two', 0));
        if (first === 'list') { p.tell(); p.tellDoc('one'); } else { p.tellDoc('one'); p.tell(); }
        assert.equal(p.shown(), 'two');
    });
}

test('a lesson whose time ran out gives way to the next one', async () => {
    const p = await page([lesson('one', 60, { state: 'locked' })]);
    assert.equal(p.shown(), 'one');
    p.docs.set('two', lesson('two', 0, { className: 'B2', classId: 'C02' }));
    p.tell();
    assert.equal(p.shown(), 'two');
});

test('a tab nobody looks at waits until it is opened', async () => {
    const p = await page([], { hidden: true });
    p.docs.set('one', lesson('one', 0));
    p.tell();
    assert.equal(p.shown(), null);
    p.look();
    assert.equal(p.shown(), 'one');
});

for (const other of [false, true]) {
    test(`Start a moment after a start elsewhere shows that lesson and ends nothing (${other ? 'another' : 'the same'} class)`, async () => {
        const p = await page();
        p.docs.set('one', lesson('one', 0, other ? { className: 'B2', classId: 'C02' } : {}));
        await p.start();
        assert.equal(p.docs.get('one').state, 'active');
        assert.equal(p.docs.size, 1, 'nothing was started');
        assert.equal(p.shown(), 'one');
        assert.match(p.said.at(-1), /^(A1|B2) is running a lesson that was started on another device/);
    });
}

test('the news of it arriving while Start waits for its answers changes nothing', async () => {
    const p = await page();
    const start = p.start();
    p.docs.set('one', lesson('one', 0));
    p.tell();
    await start;
    assert.equal(p.docs.get('one').state, 'active');
    assert.equal(p.docs.size, 1, 'nothing was started');
    assert.equal(p.shown(), 'one');
});

test('two Starts that crossed on a slow line leave the class one lesson, the one its phones take', async () => {
    const p = await page();
    await p.start();
    const own = p.shown();
    p.tell();
    assert.equal(p.shown(), own);
    p.docs.set('two', lesson('two', -1));
    p.tell();
    assert.equal(p.docs.get(own).state, 'ended');
    assert.equal(p.docs.get(own).endedReason, 'superseded');
    p.tellDoc(own);
    assert.equal(p.shown(), 'two');
});

test('the page\'s own lesson does not come back as it ends', async () => {
    const p = await page();
    await p.start();
    const own = p.shown();
    p.tell();
    p.docs.get(own).state = 'ended';
    p.tellDoc(own);
    assert.equal(p.shown(), null);
});

test('a lesson the teacher has agreed to end is ended', async () => {
    const p = await page([lesson('one', 5, { className: 'B2', classId: 'C02' })]);
    await p.start();
    assert.match(p.asked.at(-1), /^B2 is running a lesson now\. Starting A1 ends that lesson/);
    assert.equal(p.docs.get('one').state, 'ended');
    assert.equal(p.docs.size, 2);
});

test('left alone: Start still closes the class\'s lesson of another day that nobody ended', async () => {
    const p = await page([lesson('old', 3 * 24 * 60)]);
    await p.start();
    assert.equal(p.docs.get('old').state, 'ended');
    assert.equal(p.docs.size, 2);
});

test('left alone: a lesson started elsewhere does not replace the one that runs on the page', async () => {
    const p = await page([lesson('one', 5)]);
    p.docs.set('two', lesson('two', 0, { className: 'B2', classId: 'C02' }));
    p.tell();
    assert.equal(p.shown(), 'one');
});

for (const [why, answer] of [
    ['no connection yet: an empty list from the browser\'s own copy', () => ({ empty: true, docs: [], metadata: { fromCache: true } })],
    ['the question fails', () => { throw new Error('unavailable'); }],
    ['the question never gets an answer', () => new Promise(() => {})],
]) {
    test(`a lesson already under way shows once the server answers (${why})`, async () => {
        const p = await page([lesson('one', 5)], { answer });
        assert.equal(p.shown(), 'one');
        p.docs.get('one').state = 'ended';
        p.tellDoc('one');
        assert.equal(p.shown(), null);
    });
}

test('left alone: a lesson of another day that nobody ended does not take a page that opened without an answer', async () => {
    const p = await page([lesson('old', 3 * 24 * 60)], { answer: () => { throw new Error('unavailable'); } });
    assert.equal(p.shown(), null);
});

// "Lock" at the end of the hour instead of "End", then Start for the next class:
// the locked lesson still has time left, so a second computer keeps showing it.
for (const over of ['its time runs out', 'End is pressed here']) {
    test(`a lesson waiting behind a locked one shows once ${over}`, async () => {
        const p = await page([lesson('one', 44, { state: 'locked' })]);
        p.docs.set('two', lesson('two', 0, { className: 'B2', classId: 'C02' }));
        p.tell();
        p.tick();
        assert.equal(p.shown(), 'one', 'the locked lesson has time left');
        if (over === 'End is pressed here') await p.end();
        else { p.now().liveStartTimeMs -= 2 * MIN; p.tick(); }
        assert.equal(p.shown(), 'two');
    });
}

// The hub in a tab behind the live page: a lesson started on another device
// waits here, the live page in front takes it, and this tab then follows that
// page. Ended in the hub, the lesson came back from the wait, as running, until
// the server's word that it was over arrived.
// Fails against the unmodified tree.
test('a lesson that another tab has shown here meanwhile no longer waits, and does not come back as it ends', async () => {
    const p = await page([], { hidden: true });
    p.docs.set('one', lesson('one', 5));
    p.tell();
    assert.equal(p.shown(), null, 'the tab is behind');
    p.other('one');
    assert.equal(p.shown(), 'one');
    p.look();
    await p.end();
    assert.equal(p.shown(), null);
    assert.equal(p.stored(), undefined);
});
