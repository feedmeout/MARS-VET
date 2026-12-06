/**
 * What `px-sim restart`, `px-sim cue` and a repeated `px-provision` leave
 * behind, run for real (scripts/px-sim.mjs, its seedAccount, restart, cue
 * and teamTick; scripts/px-provision.mjs, its provisionSlot, dryRunLine
 * and ensureAuthUser) against a small in-memory Firestore that implements just
 * the calls they make: doc get/set/update with dotted paths, equality and
 * document-id range queries, batches and transactions; and, for
 * provisioning, an in-memory Auth that revokes a user's refresh tokens
 * whenever its password is set, as Firebase Auth does.
 *
 * Five things went wrong before:
 *
 *   - `restart` published a new Demo session without ending the one before
 *     it. Run while that one was still live (anything but the documented
 *     "T3 ended it first" order), it left the slot with two active Demo
 *     sessions; the hub adopted the newer on reload and the older stayed
 *     live until `stop` or `run` swept it. It now ends an earlier active or
 *     locked Demo session, as `run` does, and still never touches the
 *     participant's own class sessions or another slot's.
 *   - `cue` moves a young session's start back by up to twelve minutes so
 *     the stall fits inside it. The hub arms its auto-lock from the start it
 *     read on adoption and does not re-arm on that change, but `run` and
 *     `cue` recomputed the lock from the moved start, so the simulated teams
 *     paused, and `cue` warned "auto-locked", up to twelve minutes before the
 *     hub actually locked. The lock time is now recorded on the control
 *     document when the session is published and read back from there.
 *   - `cue` waits two seconds for a tick already under way, then back-dates.
 *     A tick that committed later still (a slow link) left Team C with fresh
 *     events and a fresh draft, so neither card appeared. `cue` now makes a
 *     second, idempotent pass a moment later.
 *   - A running `run` noticed a `restart` only at its next tick, up to a
 *     minute later, and that tick was an ordinary one unless it had seen
 *     the session ended first. Until then the rail read the teams' activity
 *     from before T3 ended the Demo session, which after a pause of a few
 *     minutes flags Team A, B or D as stuck beside the cued Team C. `run`
 *     now wakes when the control document names a new session, and the
 *     first tick in it is a warm start for every team. It announces that
 *     tick as "new Demo session …: teams start afresh", the line the
 *     runbook has the moderator wait for, even when it saw T3 end the old
 *     session first (it used to print "active again" then).
 *   - Re-running `px-provision` over slots that already existed (the
 *     runbook's `--count 30` to add slots) set every slot's password again
 *     from the credentials file. Setting a password, even the same one,
 *     revokes the user's refresh tokens, so a participant signed in to the
 *     slot was sent back to teacher-login within the hour; and the run
 *     wrote an empty teacherConditions/{uid} over the slot's condition pins.
 *     A provisioned slot (a PX teachers doc, its Auth user and a password in
 *     the file) is now left as it is, and only gets a Demo class if it has
 *     none. A slot the file has no row for still gets a new password, the
 *     recovery for a lost file, but keeps its pins; one whose Auth user is
 *     gone is rebuilt with the password the file holds; px-reset still
 *     rotates.
 *
 * And `cue` took Team C's station from the control document it read before
 * the two-second settle. A move tick under way at that moment wrote `teams`
 * after that read, so the cue re-opened a live draft at the station Team C
 * had just left; uncue refreshes only the draft where the team is, so that
 * idle-writer card stayed up. `cue` now reads the station again after the
 * settle (case 8; mutation: use the first read and it fails).
 *
 * Fails against the unmodified tree: cases 1, 4, 5, 6, 7, 8, 9 and 10 through
 * 15 (13 of 15).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const imp = (rel) => import(pathToFileURL(resolve(repo, rel)).href);
const sim = await imp('scripts/px-sim.mjs');
const fx = await imp('scripts/px-fixtures.mjs');
const sched = await imp('scripts/px-sim-schedule.mjs');
const prov = await imp('scripts/px-provision.mjs');
const SIM_SRC = readFileSync(resolve(repo, 'scripts/px-sim.mjs'), 'utf8');
const RESET_SRC = readFileSync(resolve(repo, 'scripts/px-reset.mjs'), 'utf8');

const MIN = 60000;
const s = fx.slot(7);
const TEAM_C = fx.simTeamId(s, 'C');
const DOC_ID = Symbol('documentId');

/** The Firestore surface px-sim uses, over a Map of path -> data. */
function fakeCtx() {
    const store = new Map();
    const afterBatch = [];
    // Document listeners, path -> callbacks. Each write notifies them after
    // the write, asynchronously, as the SDK delivers a snapshot.
    const watchers = new Map();
    let autoId = 0;
    const clone = (v) => structuredClone(v);
    const snapshotOf = (path, self) => {
        const d = store.get(path);
        return { exists: d !== undefined, id: path.split('/').pop(), ref: self, data: () => (d === undefined ? undefined : clone(d)) };
    };
    function notify(path) {
        for (const cb of watchers.get(path) || []) setImmediate(() => cb(snapshotOf(path)));
    }
    function applyUpdate(path, data) {
        assert.ok(store.has(path), `update of a missing document: ${path}`);
        const doc = clone(store.get(path));
        for (const [key, value] of Object.entries(data)) {
            const parts = key.split('.');
            let o = doc;
            for (const p of parts.slice(0, -1)) o = (o[p] = o[p] && typeof o[p] === 'object' ? o[p] : {});
            if (value === undefined) delete o[parts.at(-1)];
            else o[parts.at(-1)] = clone(value);
        }
        store.set(path, doc);
    }
    function ref(path) {
        const id = path.split('/').pop();
        const self = {
            path,
            id,
            collection: (c) => coll(`${path}/${c}`),
            async get() { return snapshotOf(path, self); },
            async set(data) { store.set(path, clone(data)); notify(path); },
            async update(data) { applyUpdate(path, data); notify(path); },
            onSnapshot(cb) {
                if (!watchers.has(path)) watchers.set(path, new Set());
                watchers.get(path).add(cb);
                setImmediate(() => cb(snapshotOf(path, self)));
                return () => watchers.get(path).delete(cb);
            },
        };
        return self;
    }
    function query(path, filters) {
        return {
            where: (field, op, value) => query(path, [...filters, [field, op, value]]),
            async get() {
                const docs = [];
                for (const [p, d] of store) {
                    if (!p.startsWith(`${path}/`) || p.slice(path.length + 1).includes('/')) continue;
                    const id = p.slice(path.length + 1);
                    const match = filters.every(([field, op, value]) => {
                        const x = field === DOC_ID ? id : d[field];
                        if (op === '==') return x === value;
                        if (op === 'in') return value.includes(x);
                        if (op === '>=') return x >= value;
                        if (op === '<') return x < value;
                        throw new Error(`fake query has no operator ${op}`);
                    });
                    if (match) docs.push({ id, ref: ref(p), exists: true, data: () => clone(d) });
                }
                return { docs, size: docs.length, empty: docs.length === 0 };
            },
            // run's hint listeners: one empty first snapshot is all they get.
            onSnapshot(cb) {
                setImmediate(() => cb({ docChanges: () => [] }));
                return () => {};
            },
        };
    }
    function coll(path) {
        return { doc: (id) => ref(`${path}/${id === undefined ? `auto${++autoId}` : id}`), ...query(path, []) };
    }
    const db = {
        collection: coll,
        batch() {
            const ops = [];
            return {
                set(r, data, opts) {
                    ops.push(() => store.set(r.path, opts && opts.merge
                        ? { ...(store.get(r.path) || {}), ...clone(data) } : clone(data)));
                    ops.push(() => notify(r.path));
                },
                update(r, data) { ops.push(() => applyUpdate(r.path, data)); ops.push(() => notify(r.path)); },
                delete(r) { ops.push(() => store.delete(r.path)); ops.push(() => notify(r.path)); },
                async commit() {
                    ops.forEach((op) => op());
                    for (const hook of afterBatch.splice(0)) await hook();
                },
            };
        },
        // Reads go straight through; the writes land together at the end.
        async runTransaction(fn) {
            const batch = db.batch();
            const result = await fn({ get: (r) => r.get(), set: (r, data, opts) => batch.set(r, data, opts) });
            await batch.commit();
            return result;
        },
    };
    return {
        db,
        store,
        afterBatch,
        FieldValue: { serverTimestamp: () => '__server__', delete: () => undefined },
        FieldPath: { documentId: () => DOC_ID },
        Timestamp: { fromMillis: (ms) => ({ ms }) },
    };
}

const quietly = async (fn) => {
    const log = console.log;
    console.log = () => {};
    try { return await fn(); } finally { console.log = log; }
};
const docsIn = (ctx, collection) => [...ctx.store.entries()]
    .filter(([p]) => p.startsWith(`${collection}/`) && p.split('/').length === 2)
    .map(([p, d]) => ({ id: p.split('/')[1], ...d }));
const demoSessions = (ctx, uid = s.uid) => docsIn(ctx, 'classSessions')
    .filter((d) => d.teacherId === uid && d.classId === fx.DEMO_SPEC_ID);
const control = (ctx) => ctx.store.get(`pxSandbox/marker/cues/${s.uid}`);

async function seeded() {
    const ctx = fakeCtx();
    await sim.seedAccount(ctx, s, { log: () => {}, nowMs: Date.now() - 5000 });
    return ctx;
}

test('restart while the Demo session is live ends it and leaves exactly one live Demo session', async () => {
    const ctx = await seeded();
    const before = demoSessions(ctx);
    assert.equal(before.length, 1);
    assert.equal(before[0].state, 'active');

    await quietly(() => sim.restart(ctx, s, { dryRun: false }));

    const after = demoSessions(ctx);
    const live = after.filter((d) => d.state === 'active' || d.state === 'locked');
    assert.equal(live.length, 1, 'one live Demo session per slot');
    assert.ok(live[0].liveStartTimeMs > before[0].liveStartTimeMs, 'and it is the newest');
    const old = after.find((d) => d.id === before[0].id);
    assert.equal(old.state, 'ended');
    assert.equal(old.endedReason, 'px-sim-restart');
    assert.ok(old.endTime, 'ended with a time, as stop and run end one');
    assert.equal(control(ctx).sessionId, live[0].id, 'run follows the new session through the control document');
});

test('restart never touches the participant\'s own sessions or another slot\'s', async () => {
    const ctx = await seeded();
    const own = { teacherId: s.uid, classId: 'C01', className: 'Year 2 A', state: 'active', startTime: new Date().toISOString() };
    const other = { teacherId: 'px08', classId: fx.DEMO_SPEC_ID, state: 'active', startTime: new Date().toISOString() };
    ctx.store.set('classSessions/session_own', structuredClone(own));
    ctx.store.set('classSessions/session_other', structuredClone(other));

    await quietly(() => sim.restart(ctx, s, { dryRun: false }));

    assert.deepEqual(ctx.store.get('classSessions/session_own'), own);
    assert.deepEqual(ctx.store.get('classSessions/session_other'), other);
});

test('restart after the participant ended the Demo session (T3 first) ends nothing and publishes one', async () => {
    const ctx = await seeded();
    const [first] = demoSessions(ctx);
    ctx.store.set(`classSessions/${first.id}`, { ...ctx.store.get(`classSessions/${first.id}`), state: 'ended', endedReason: 'superseded' });

    await quietly(() => sim.restart(ctx, s, { dryRun: false }));

    const after = demoSessions(ctx);
    assert.equal(after.find((d) => d.id === first.id).endedReason, 'superseded', 'the participant\'s ending is kept');
    assert.equal(after.filter((d) => d.state === 'active').length, 1);
});

test('restart wakes a running `run`, whose next tick starts every team afresh in the new session', async () => {
    const ctx = await seeded();
    const until = async (cond, ms) => {
        const end = Date.now() + ms;
        while (!cond()) {
            if (Date.now() > end) return false;
            await new Promise((r) => setTimeout(r, 20));
        }
        return true;
    };
    let done = false;
    // Half a minute between ticks: the tick for the new session must not wait for it.
    const running = quietly(() => sim.run(ctx, s, { tickSeconds: 30, ticks: 2, resume: true, dryRun: false }))
        .then(() => { done = true; });
    try {
        assert.ok(await until(() => control(ctx).tick === 0, 5000), 'run ticks once as it starts');
        const first = control(ctx).sessionId;
        await quietly(() => sim.restart(ctx, s, { dryRun: false }));
        const second = control(ctx).sessionId;
        assert.notEqual(second, first);
        assert.ok(await until(() => done, 5000), 'the next tick follows the restart at once');

        // A warm start: every team arrives and taps a hotspot in the new
        // session, so nothing from before the restart reads as a stall.
        for (const letter of fx.SIM_TEAM_LETTERS) {
            const types = new Set(docsIn(ctx, 'events')
                .filter((e) => e.teamId === fx.simTeamId(s, letter) && e.classSessionId === second)
                .map((e) => e.eventType));
            assert.ok(types.has('location_visit'), `Team ${letter} arrives in the new session`);
            assert.ok(sched.HOTSPOT_EVENTS.some((t) => types.has(t)), `Team ${letter} taps a hotspot in the new session`);
        }
    } finally {
        if (!done) {
            await ctx.db.collection('pxSandbox').doc('marker').collection('cues').doc(s.uid).update({ stopRequested: true });
            await running;
        }
    }
});

test('restart after `run` saw T3 end the Demo session prints the line the runbook waits for', async () => {
    const ctx = await seeded();
    const lines = [];
    const log = console.log;
    console.log = (...args) => { lines.push(args.join(' ')); };
    let done = false;
    let running = null;
    try {
        // T3 ends the Demo session straight after `run`'s first tick.
        ctx.afterBatch.push(async () => {
            const id = control(ctx).sessionId;
            ctx.store.set(`classSessions/${id}`, { ...ctx.store.get(`classSessions/${id}`), state: 'ended', endedReason: 'superseded' });
        });
        running = sim.run(ctx, s, { tickSeconds: 0.05, ticks: 2, resume: true, dryRun: false })
            .then(() => { done = true; });
        const end = Date.now() + 5000;
        while (!lines.some((l) => /Demo session ended: teams wait/.test(l)) && Date.now() < end) {
            await new Promise((r) => setTimeout(r, 20));
        }
        assert.ok(lines.some((l) => /Demo session ended: teams wait/.test(l)), 'run pauses once T3 has ended the session');

        await sim.restart(ctx, s, { dryRun: false });
        const second = control(ctx).sessionId;
        while (!done && Date.now() < end + 5000) await new Promise((r) => setTimeout(r, 20));
        assert.ok(done, 'run ticks in the new session');
        assert.ok(lines.some((l) => l.includes(`new Demo session ${second}: teams start afresh`)),
            'the runbook\'s line names the new session');
        assert.ok(!lines.some((l) => /active again/.test(l)), 'not the line for a session that came back');
    } finally {
        if (running && !done) {
            await ctx.db.collection('pxSandbox').doc('marker').collection('cues').doc(s.uid).update({ stopRequested: true });
            await running;
        }
        console.log = log;
    }
});

test('a cue that moves the session start back keeps the auto-lock time the hub armed', async () => {
    const ctx = await seeded();
    await quietly(() => sim.restart(ctx, s, { dryRun: false }));
    const published = control(ctx);
    const session = ctx.store.get(`classSessions/${published.sessionId}`);
    assert.equal(published.lockAtMs, session.liveStartTimeMs + fx.DEMO_SESSION_MINUTES * MIN,
        'recorded when the session is published');

    // A brand-new session is younger than the stall, so the cue moves it.
    await quietly(() => sim.cue(ctx, s, { letter: 'C', signals: sched.SIGNALS, dryRun: false, settleMs: 0 }));
    const moved = ctx.store.get(`classSessions/${published.sessionId}`);
    assert.ok(moved.liveStartTimeMs < session.liveStartTimeMs, 'the cue moved the start back');
    assert.equal(control(ctx).lockAtMs, published.lockAtMs, 'the cue leaves the recorded lock alone');
    assert.equal(sim.sessionLockAtMs(control(ctx), { ...moved, sessionId: published.sessionId }), published.lockAtMs);
    // A control document written before the lock was recorded, or one that
    // names another session, falls back to the session's own start.
    assert.equal(sim.sessionLockAtMs({ sessionId: published.sessionId }, { ...moved, sessionId: published.sessionId }),
        moved.liveStartTimeMs + fx.DEMO_SESSION_MINUTES * MIN);
    assert.equal(sim.sessionLockAtMs({ ...control(ctx), sessionId: 'session_other' }, { ...moved, sessionId: published.sessionId }),
        moved.liveStartTimeMs + fx.DEMO_SESSION_MINUTES * MIN);
});

test('a tick that commits after the cue\'s rewrite is moved back by the cue\'s second pass', async () => {
    const ctx = await seeded();
    const before = control(ctx);
    // The race: a `run` tick that read the control document before the cue
    // landed commits right after the cue's first pass. Tick 6 is a move for
    // Team C (index 2), so it also opens a draft at the next station.
    ctx.afterBatch.push(async () => {
        const tickNow = Date.now();
        const plan = {
            set(r, data, opts) { ctx.store.set(r.path, opts && opts.merge ? { ...(ctx.store.get(r.path) || {}), ...data } : data); },
            update(r, data) { ctx.store.set(r.path, { ...ctx.store.get(r.path), ...data }); },
            add(collection, data) { ctx.store.set(`${collection}/late${Math.random().toString(36).slice(2)}`, data); },
        };
        const session = { ...ctx.store.get(`classSessions/${before.sessionId}`), sessionId: before.sessionId };
        const p = sim.teamTick(ctx, plan, { s, letter: 'C', index: 2, ts: structuredClone(before.teams.C), tick: 6,
            warm: false, scenario: fx.loadScenario(repo), session, nowMs: tickNow });
        assert.ok(p.move, 'the late tick is a move');
    });

    await quietly(() => sim.cue(ctx, s, { letter: 'C', signals: sched.SIGNALS, dryRun: false, settleMs: 0 }));
    assert.equal(ctx.afterBatch.length, 0, 'the late tick ran between the two passes');

    // The cue's cut-offs are measured from its own clock, which is never
    // later than the `nowish` reading below.
    const nowish = Date.now();
    const events = docsIn(ctx, 'events').filter((e) => e.teamId === TEAM_C);
    const late = (types, agoMin) => events
        .filter((e) => types.includes(e.eventType) && Date.parse(e.timestamp) > nowish - agoMin * MIN);
    assert.deepEqual(late(sched.LOCATION_EVENTS, sched.CUE_ADVANCE_AGO_MIN), [], 'no recent advance for Team C');
    assert.deepEqual(late(sched.HOTSPOT_EVENTS, sched.CUE_HOTSPOT_AGO_MIN), [], 'no recent hotspot activity for Team C');
    const open = docsIn(ctx, 'teamDrafts').filter((d) => d.teamId === TEAM_C && !d.submitted);
    assert.ok(open.length >= 1);
    for (const d of open) {
        assert.ok(d.updatedAt <= nowish - sched.CUE_DRAFT_AGO_MIN * MIN,
            `open draft at station ${d.locationIndex} is idle since the cue's time`);
    }
    // The other teams are untouched by the cue.
    const others = docsIn(ctx, 'events').filter((e) => e.teamId !== TEAM_C);
    assert.ok(others.some((e) => Date.parse(e.timestamp) > nowish - MIN), 'Teams A, B and D keep their fresh activity');
});

test('a move tick that lands while the cue settles leaves one live draft, at the station Team C moved to', async () => {
    const ctx = await seeded();
    const before = control(ctx);
    const controlPath = `pxSandbox/marker/cues/${s.uid}`;
    // The race: the tick read the cues just before the cue flag landed, so it
    // moves Team C anyway, and its `teams` write lands after the cue's first
    // read of the control document. Run it the moment the flag is written.
    const set = ctx.store.set.bind(ctx.store);
    let armed = true;
    let movedTo = null;
    ctx.store.set = (path, doc) => {
        set(path, doc);
        if (armed && path === controlPath && doc && doc.cue && doc.cue.C) {
            armed = false;
            const plan = {
                set(r, data, opts) { ctx.store.set(r.path, opts && opts.merge ? { ...(ctx.store.get(r.path) || {}), ...data } : data); },
                update(r, data) { ctx.store.set(r.path, { ...ctx.store.get(r.path), ...data }); },
                add(collection, data) { ctx.store.set(`${collection}/late${Math.random().toString(36).slice(2)}`, data); },
            };
            const ts = structuredClone(before.teams.C);
            const session = { ...ctx.store.get(`classSessions/${before.sessionId}`), sessionId: before.sessionId };
            const p = sim.teamTick(ctx, plan, { s, letter: 'C', index: 2, ts, tick: 6,
                warm: false, scenario: fx.loadScenario(repo), session, nowMs: Date.now() });
            assert.ok(p.move, 'the late tick is a move');
            movedTo = ts.loc;
            set(path, { ...ctx.store.get(path), teams: { ...ctx.store.get(path).teams, C: ts } });
        }
        return ctx.store;
    };

    await quietly(() => sim.cue(ctx, s, { letter: 'C', signals: sched.SIGNALS, dryRun: false, settleMs: 0 }));
    assert.equal(armed, false, 'the late tick ran');
    assert.notEqual(movedTo, before.teams.C.loc, 'Team C moved station');

    const open = docsIn(ctx, 'teamDrafts').filter((d) => d.teamId === TEAM_C && !d.submitted);
    assert.deepEqual(open.map((d) => d.locationIndex), [movedTo],
        'one live draft, at the station Team C is at — not a re-opened one where it was');
});

test('run and cue read the lock time through sessionLockAtMs, not from the session\'s current start', () => {
    const body = (signature) => {
        const start = SIM_SRC.indexOf(signature);
        assert.notEqual(start, -1, `${signature} must still exist`);
        const next = SIM_SRC.indexOf('\nasync function ', start + 1);
        const nextExport = SIM_SRC.indexOf('\nexport async function ', start + 1);
        const end = [next, nextExport].filter((i) => i > 0).reduce((a, b) => Math.min(a, b), SIM_SRC.length);
        return SIM_SRC.slice(start, end);
    };
    for (const signature of ['async function run(', 'export async function cue(']) {
        const src = body(signature);
        assert.match(src, /sessionLockAtMs\(control, /, `${signature} uses the recorded lock time`);
        assert.doesNotMatch(src, /startTime\)?\.getTime\(\) \+ DEMO_SESSION_MINUTES|Date\.parse\(session\.startTime\) >= DEMO_SESSION_MINUTES/,
            `${signature} does not recompute the lock from the moved start`);
    }
    assert.match(body('export async function restart('), /freshSession\(ctx, s, \{ dryRun, reason: 'px-sim-restart' \}\)/);
});

// ─── px-provision run again ─────────────────────────────────────────────────

/**
 * The Auth surface px-provision uses. Setting a password, even the same one,
 * moves the user's tokensValidAfterTime on, which ends every sign-in.
 */
function fakeAuth() {
    const users = new Map();
    const calls = [];
    let clock = 0;
    return {
        users,
        calls,
        async getUser(uid) {
            if (!users.has(uid)) throw Object.assign(new Error(`no user ${uid}`), { code: 'auth/user-not-found' });
            return { uid, ...structuredClone(users.get(uid)) };
        },
        async createUser({ uid, ...props }) {
            calls.push(['createUser', uid, { ...props }]);
            users.set(uid, { ...props, tokensValidAfterTime: ++clock });
        },
        async updateUser(uid, props) {
            calls.push(['updateUser', uid, { ...props }]);
            const user = { ...users.get(uid), ...props };
            if ('password' in props) user.tokensValidAfterTime = ++clock;
            users.set(uid, user);
        },
    };
}

function provisioningCtx() {
    const ctx = fakeCtx();
    ctx.auth = fakeAuth();
    ctx.Timestamp = { ...ctx.Timestamp, now: () => ({ seconds: 1777777777, nanoseconds: 0 }) };
    return ctx;
}

const PINS = {
    assignments: { 'B2 Tourism': { condition: 'AR_SYM', assignedBy: s.email, assignedAt: '2026-05-01T09:00:00.000Z' } },
    ownerUid: s.uid,
    updatedAt: '2026-05-01T09:00:00.000Z',
};
const passwordCalls = (ctx, uid) => ctx.auth.calls.filter(([, u, props]) => u === uid && 'password' in props);

/** One provisioning run over `slots`; returns each slot's note and how many times the CSV was saved. */
async function provisionRun(ctx, rows, slots, opts = {}) {
    let saves = 0;
    const notes = [];
    for (const x of slots) notes.push(await prov.provisionSlot(ctx, x, rows, { ...opts, save: () => { saves++; } }));
    return { notes, saves };
}

test('px-provision run again leaves a provisioned slot exactly as it is, and still creates a missing one', async () => {
    const ctx = provisioningCtx();
    const rows = new Map();
    const first = await provisionRun(ctx, rows, [s]);
    assert.deepEqual(first.notes, [' (Demo class seeded)']);
    assert.equal(first.saves, 1);
    assert.equal(rows.get(s.uid).password.length, 16);
    // The participant signs in and pins a class.
    ctx.store.set(`teacherConditions/${s.uid}`, structuredClone(PINS));
    const signedIn = ctx.auth.users.get(s.uid).tokensValidAfterTime;
    const row = { ...rows.get(s.uid) };
    const before = structuredClone([...ctx.store]);
    ctx.auth.calls.length = 0;

    // `--count 8` later: PX07 exists, PX08 does not.
    const s8 = fx.slot(8);
    const again = await provisionRun(ctx, rows, [s]);
    assert.deepEqual(again.notes, [' (already provisioned, kept)']);
    assert.deepEqual(ctx.auth.calls, [], 'no updateUser at all, so no password set and no session revoked');
    assert.equal(ctx.auth.users.get(s.uid).tokensValidAfterTime, signedIn, 'the participant stays signed in');
    assert.deepEqual([...ctx.store], before, 'nothing of the slot is rewritten: pins, teacher, students, Demo class');
    assert.deepEqual(ctx.store.get(`teacherConditions/${s.uid}`), PINS);
    assert.equal(again.saves, 0, 'and neither is its credentials row');
    assert.deepEqual(rows.get(s.uid), row);

    const added = await provisionRun(ctx, rows, [s8]);
    assert.deepEqual(added.notes, [' (Demo class seeded)']);
    assert.equal(added.saves, 1);
    assert.deepEqual(ctx.auth.calls.map(([op, uid]) => [op, uid]), [['createUser', 'px08']]);
    assert.equal(ctx.auth.users.get('px08').password, rows.get('px08').password);
    assert.equal(ctx.store.get('teachers/px08').px, true);
    assert.deepEqual(ctx.store.get('teacherConditions/px08').assignments, {});
    assert.ok(ctx.store.get('pxSandbox/marker/cues/px08'), 'PX08 has its Demo class');
});

test('px-provision run again gives a slot first provisioned with --no-sim its Demo class, and nothing else', async () => {
    const ctx = provisioningCtx();
    const rows = new Map();
    assert.deepEqual((await provisionRun(ctx, rows, [s], { noSim: true })).notes, ['']);
    assert.equal(control(ctx), undefined);
    ctx.store.set(`teacherConditions/${s.uid}`, structuredClone(PINS));
    const teacher = structuredClone(ctx.store.get(`teachers/${s.uid}`));
    const signedIn = ctx.auth.users.get(s.uid).tokensValidAfterTime;
    ctx.auth.calls.length = 0;

    const again = await provisionRun(ctx, rows, [s]);
    assert.deepEqual(again.notes, [' (already provisioned, kept; Demo class seeded)']);
    assert.ok(control(ctx), 'the Demo class is seeded');
    assert.equal(demoSessions(ctx).length, 1);
    assert.deepEqual(ctx.auth.calls, []);
    assert.equal(ctx.auth.users.get(s.uid).tokensValidAfterTime, signedIn);
    assert.deepEqual(ctx.store.get(`teacherConditions/${s.uid}`), PINS);
    assert.deepEqual(ctx.store.get(`teachers/${s.uid}`), teacher);
    assert.equal(again.saves, 0);
});

test('px-provision run again gives a slot with no credentials row a new password, and keeps its pins', async () => {
    const ctx = provisioningCtx();
    const rows = new Map();
    await provisionRun(ctx, rows, [s]);
    ctx.store.set(`teacherConditions/${s.uid}`, structuredClone(PINS));
    const old = rows.get(s.uid).password;
    const signedIn = ctx.auth.users.get(s.uid).tokensValidAfterTime;
    const session = control(ctx).sessionId;
    ctx.auth.calls.length = 0;

    rows.clear(); // the credentials file is lost
    const again = await provisionRun(ctx, rows, [s]);
    assert.deepEqual(again.notes, [' (Demo class already seeded, kept)']);
    assert.equal(again.saves, 1);
    const set = passwordCalls(ctx, s.uid);
    assert.equal(set.length, 1, 'one updateUser with a password');
    assert.notEqual(set[0][2].password, old);
    assert.equal(rows.get(s.uid).password, set[0][2].password, 'the new password is in the new file');
    assert.ok(ctx.auth.users.get(s.uid).tokensValidAfterTime > signedIn, 'which ends the old sign-ins');
    assert.deepEqual(ctx.store.get(`teacherConditions/${s.uid}`), PINS, 'an existing pin doc is never emptied');
    assert.equal(ctx.store.get(`teachers/${s.uid}`).px, true);
    assert.equal(control(ctx).sessionId, session, 'the Demo class is kept');
});

test('ensureAuthUser realigns a known slot without a password; px-reset still rotates one', async () => {
    const ctx = provisioningCtx();
    await prov.ensureAuthUser(ctx, s, { knownPassword: 'Known-password-1' });
    assert.equal(ctx.auth.users.get(s.uid).password, 'Known-password-1', 'a new user gets the known password');
    ctx.auth.users.set(s.uid, { ...ctx.auth.users.get(s.uid), displayName: 'Renamed', disabled: true });
    const signedIn = ctx.auth.users.get(s.uid).tokensValidAfterTime;
    ctx.auth.calls.length = 0;

    assert.equal(await prov.ensureAuthUser(ctx, s, { knownPassword: 'Known-password-1' }), 'Known-password-1');
    assert.deepEqual(ctx.auth.calls, [['updateUser', s.uid, { displayName: s.displayName, disabled: false }]],
        'only the fields that drifted, and no password');
    assert.equal(ctx.auth.users.get(s.uid).tokensValidAfterTime, signedIn);
    ctx.auth.calls.length = 0;
    assert.equal(await prov.ensureAuthUser(ctx, s, { knownPassword: 'Known-password-1' }), 'Known-password-1');
    assert.deepEqual(ctx.auth.calls, [], 'an aligned user is not written');

    const rotated = await prov.ensureAuthUser(ctx, s, { knownPassword: 'Known-password-1', newPassword: 'Fresh-password-2' });
    assert.equal(rotated, 'Fresh-password-2');
    assert.equal(passwordCalls(ctx, s.uid).length, 1);
    assert.ok(ctx.auth.users.get(s.uid).tokensValidAfterTime > signedIn, 'rotation ends the old sign-ins');
    assert.match(RESET_SRC, /ensureAuthUser\(ctx, s, \{ newPassword: generatePassword\(\) \}\)/,
        'px-reset passes its fresh password as one to set');
    await assert.rejects(prov.ensureAuthUser(ctx, { ...s, email: 'px70@example.org' }, { knownPassword: 'x' }),
        /has address px07@example\.org/);
});

test('px-provision run again rebuilds a slot whose Auth user is gone with the password in the file, and keeps its pins', async () => {
    const ctx = provisioningCtx();
    const rows = new Map();
    await provisionRun(ctx, rows, [s]);
    ctx.store.set(`teacherConditions/${s.uid}`, structuredClone(PINS));
    const row = { ...rows.get(s.uid) };
    const session = control(ctx).sessionId;
    ctx.auth.users.delete(s.uid); // deleted in the console
    ctx.auth.calls.length = 0;

    assert.equal(await prov.dryRunLine(ctx, s, rows.get(s.uid)),
        `Auth user ${s.email} ("${s.displayName}"), teachers/${s.uid} (activated), its condition pins kept, 8 students; Demo class already seeded, kept`,
        'no new-password warning: the file still holds the password');
    const again = await provisionRun(ctx, rows, [s]);
    assert.deepEqual(again.notes, [' (Demo class already seeded, kept)']);
    assert.deepEqual(ctx.auth.calls, [['createUser', s.uid,
        { email: s.email, displayName: s.displayName, emailVerified: false, disabled: false, password: row.password }]]);
    assert.deepEqual(ctx.store.get(`teacherConditions/${s.uid}`), PINS);
    assert.equal(again.saves, 1);
    assert.equal(rows.get(s.uid).password, row.password, 'the file keeps the password it had');
    assert.equal(control(ctx).sessionId, session, 'the Demo class is kept');
});

test('px-provision --dry-run says what a run would do to each slot, and writes nothing', async () => {
    const ctx = provisioningCtx();
    const rows = new Map();
    const [s8, s9] = [fx.slot(8), fx.slot(9)];
    await provisionRun(ctx, rows, [s]);
    await provisionRun(ctx, rows, [s9], { noSim: true });
    ctx.store.set(`teacherConditions/${s.uid}`, structuredClone(PINS));
    const store = structuredClone([...ctx.store]);
    const users = structuredClone([...ctx.auth.users]);
    ctx.auth.calls.length = 0;
    const fresh = (x) => `Auth user ${x.email} ("${x.displayName}"), teachers/${x.uid} (activated)`;

    assert.equal(await prov.dryRunLine(ctx, s, rows.get(s.uid)), 'already provisioned, kept');
    assert.equal(await prov.dryRunLine(ctx, s9, rows.get(s9.uid)),
        'already provisioned, kept; Demo class + 4 simulated teams + session');
    assert.equal(await prov.dryRunLine(ctx, s9, rows.get(s9.uid), { noSim: true }), 'already provisioned, kept');
    assert.equal(await prov.dryRunLine(ctx, s8, undefined),
        `${fresh(s8)}, empty condition pins, 8 students, Demo class + 4 simulated teams + session`);
    assert.equal(await prov.dryRunLine(ctx, s8, undefined, { noSim: true }), `${fresh(s8)}, empty condition pins, 8 students`);
    assert.equal(await prov.dryRunLine(ctx, s, undefined),
        `Auth user ${s.email} ("${s.displayName}") with a new password (no row in the credentials file; ends its sign-ins), ` +
        `teachers/${s.uid} (activated), its condition pins kept, 8 students; Demo class already seeded, kept`);

    assert.deepEqual([...ctx.store], store, 'no Firestore write');
    assert.deepEqual([...ctx.auth.users], users, 'no Auth write');
    assert.deepEqual(ctx.auth.calls, []);
});
