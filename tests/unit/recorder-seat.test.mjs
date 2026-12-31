/**
 * The Recorder's seat (js/recorder-seat.js, seam RECORDER-SEAT).
 *
 * The app sees for itself that the Recorder is not there and hands the seat on, with nothing on the
 * screen asking the team to do it (no "No Recorder in your team? Submit the answer yourself." line on
 * the Decide card).
 *
 * The record is one per team and scenario in a lesson: the Recorder checks in wherever they are, `firstAt` dates
 * the scenario, and cases 6 to 9 run whole lessons through a stand-in server that keeps the rules' own
 * conditions (90 s of the Recorder's silence by the server's clock, each station's seat once). One
 * record per station would fail twice when run as a lesson: with the Recorder absent and three
 * teammates on screen, the window would count from the oldest of the teammates' last check-ins, which
 * their own check-ins keep young, so the seat would never pass; and a Recorder still writing the last
 * station's report would count as absent at the next station.
 *
 * What this suite runs, on the real module:
 *   1. decide(): a written seat holds; else the Recorder while checked in within 90 s, wherever they
 *      are; else due, 'silent' (90 s since the Recorder's last check-in) or 'absent' (never, and 90 s
 *      since firstAt). heirOf() and heirDelay(): never a phone holding the Recorder's role; the last
 *      stand-in at once, else the Critic, the Narrator 15 s later, the Navigator 15 s after that.
 *   2. Check-ins: the first opens the record with `firstAt`; a repaint of the same station within 20 s
 *      does not check in again; only the Recorder's phone checks in on the clock, every 40 s; off
 *      screen, nothing.
 *   3. Never in the open demo, without a team, without Firestore, or without a known role.
 *   4. A cached record, or one with this device's write pending, decides nothing.
 *   5. The Recorder's phone asks the screen to stay on; leaving lets go.
 *   6. The Recorder absent, three teammates on screen and coming and going: the seat passes 90 s after
 *      the scenario opened, to the Critic, who logs it once and keeps it at the next station at once.
 *   7. The Recorder still writing the last station's report while the team waits at the next: no seat
 *      passes, for as long as the Recorder's phone checks in.
 *   8. The Recorder's phone dies: the seat passes 90 s after its last check-in; back on, the Recorder
 *      watches the rest of that station and holds the next.
 *   9. A Critic whose phone is off screen takes nothing; the Narrator takes the seat 15 s later. A
 *      takeover the server refuses is tried again.
 *  9b. A later lesson of the scenario: the Recorder has 90 s from the teammates' entry again, however
 *      old their last check-in, through a reload and the AR view; from then on the seat passes as before.
 *  9c. So they have on a phone left open between two lessons, and after the teacher's pause.
 *  9d. The station page does not follow the record, and knows the holder all the same: a check-in reads
 *      it, and a seat once read stays on the device for its next page. It takes no seat there.
 *  9e. whenRead(): resolves once the record is read, at once where none is coming, after the wait when
 *      nothing answers, and on leaving. Without a network it asks again every second.
 *  9f. The Recorder's phone, dark while the seat passes, or lit and offline: it is unsure from 90 s on,
 *      asks the record on whenRead() and when it is back in touch, and then watches. For less, it is sure.
 *      The first answer after a time offline may hold its own kept check-in alone: that is not the record.
 *  9g. No seat passes once the lesson is over, or paused, on the app's pages and on the AR page.
 *  9h. company(): a role of the record that this phone does not hold is a teammate's phone.
 *  9i. The whole team without internet for minutes: the Critic took the seat in the second the
 *      connection came back, before the Recorder's kept check-ins. The heirs now give them the 90 s
 *      from there. Not after a short loss, and at the database's daily limit they wait for a record.
 *      A connection that hung brings its answer late, and nothing is taken on it.
 *      Fails against the unmodified tree: 3 of its 4.
 *  9j. What ten minutes at a station cost a team of four: 15 check-ins by the clock, each read by the
 *      three teammates. It was 20, read by the Recorder's own phone too, a quarter of a lesson's reads.
 *      One lost check-in passes no seat, and where they do not get through the Recorder's phone follows
 *      the record again before the seat can pass, so two phones never write. The count fails against
 *      the unmodified tree.
 *  10. The rules' 90 s and the client's window are one number.
 *  11. The pages: both load the module before decision-system.js and the service worker keeps it; the
 *      shell checks in from the station page and follows the record from the writing page, and stops
 *      off the scenario's screens; the AR view follows it from its load and on a station change.
 *
 * Mutation: the absent Recorder's window counted from the oldest of the teammates' last check-ins fails
 * cases 1 and 6; a record per station fails cases 2, 4, 6, 7 and 8.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, loadMethod, withFb } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SEAT = readSource(resolve(repo, 'ar-app', 'js', 'recorder-seat.js'), 'utf8');
const RULES = readSource(resolve(repo, 'firestore.rules'), 'utf8');
const DS = readSource(resolve(repo, 'ar-app', 'js', 'decision-system.js'), 'utf8');
const APP = appSource();
const INDEX = readSource(resolve(repo, 'ar-app', 'index.html'), 'utf8');
const SCENE = readSource(resolve(repo, 'ar-app', 'scene-viewer.html'), 'utf8');
const SW = readSource(resolve(repo, 'ar-app', 'sw.js'), 'utf8');

const s = (n) => n * 1000;
const QUIET = s(90);
const LATENCY = 50;
const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const HEIRS = ['critic', 'narrator', 'navigator'];
const SERVER = { __server: true };

const ms = (t) => (t && typeof t.toMillis === 'function') ? t.toMillis() : (typeof t === 'number' ? t : null);
const stampAt = (t) => ({ toMillis: () => t });

/** Deep copy of a record, server times kept as times. */
function clone(v) {
    if (v === null || typeof v !== 'object') return v;
    if (typeof v.toMillis === 'function') return stampAt(v.toMillis());
    if (Array.isArray(v)) return v.map(clone);
    const out = {};
    for (const k of Object.keys(v)) out[k] = clone(v[k]);
    return out;
}

/**
 * A stand-in for Firestore around one team's scenario record: a server clock
 * (virtual), snapshots delivered LATENCY ms after each write, transactions,
 * and the conditions firestore.rules puts on the record (isValidTeamSeat,
 * isNewTeamSeat), so a takeover the real server would refuse is refused here.
 */
function world({ quiet = QUIET } = {}) {
    let now = 0;
    let lesson = 'lesson-1';
    let pauses = 0;
    let seq = 0;
    const timers = [];
    const sched = {
        setTimeout: (fn, wait) => { const t = { at: now + Math.max(0, Number(wait) || 0), fn, id: ++seq, off: false }; timers.push(t); return t.id; },
        clearTimeout: (id) => { const t = timers.find((x) => x.id === id); if (t) t.off = true; },
    };
    const MAIN = 'teamSeats/T025__tourism-01';
    const server = {
        docs: {}, listeners: [], log: [], refuseNext: 0,
        down: new Set(),                                  // the phones without a network
        queued: [],                                       // their check-ins, kept until it is back
        /** These phones lose the server; their listeners hear it as Firestore says it: the record from the cache. */
        cut(phones) {
            for (const p of phones) this.down.add(p.name);
            for (const l of this.listeners) if (!l.off && this.down.has(l.who)) l.cb(snapOf(this.docs[l.path] || null, { fromCache: true }));
        },
        /** They reach it again: a listener at once, a kept check-in when its phone next tries, `later` ms on. */
        back(phones, later) {
            for (const p of phones) this.down.delete(p.name);
            for (const l of this.listeners) if (!l.off && phones.some((p) => p.name === l.who)) l.cb(snapOf(this.docs[l.path] || null));
            for (const send of this.queued.splice(0)) sched.setTimeout(send, later);
        },
        reads: 0,
        delivered: {},                                    // the records each phone's listener was sent
        hung: null,                                       // the answers of a connection that hangs, until it is back
        limit: null,                                      // a number at the daily limit: the transactions refused
        get doc() { return this.docs[MAIN] || null; },
        paths() { return Object.keys(this.docs).sort(); },
    };

    const stamp = (v) => {
        if (v === SERVER) return stampAt(now);
        if (v === null || typeof v !== 'object' || typeof v.toMillis === 'function') return v;
        const out = Array.isArray(v) ? [] : {};
        for (const k of Object.keys(v)) out[k] = stamp(v[k]);
        return out;
    };
    const merge = (a, b) => {
        const out = clone(a);
        for (const k of Object.keys(b)) {
            const v = b[k];
            out[k] = (v && typeof v === 'object' && typeof v.toMillis !== 'function' && out[k] && typeof out[k] === 'object' && typeof out[k].toMillis !== 'function')
                ? merge(out[k], v) : clone(v);
        }
        return out;
    };
    const refuse = (why) => { const e = new Error('permission-denied: ' + why); e.code = 'permission-denied'; throw e; };

    function check(before, after, who) {
        const t = now;
        if (server.refuseNext > 0 && after.seats && Object.keys(after.seats).length > Object.keys((before && before.seats) || {}).length) {
            server.refuseNext--;
            refuse('refused on purpose');
        }
        if (!Object.keys(after).every((k) => ['teamId', 'scenarioId', 'firstAt', 'beats', 'seats', 'newSeat'].includes(k))) refuse('key');
        if (!['teamId', 'scenarioId', 'firstAt', 'beats'].every((k) => k in after)) refuse('missing');
        if (!before) { if (ms(after.firstAt) !== t) refuse('firstAt'); }
        else if (ms(after.firstAt) !== ms(before.firstAt) || after.teamId !== before.teamId || after.scenarioId !== before.scenarioId) refuse('changed');
        const bb = (before && before.beats) || {};
        for (const r of Object.keys(after.beats || {})) {
            if (!ROLES.includes(r)) refuse('role');
            if (ms(after.beats[r]) !== ms(bb[r]) && ms(after.beats[r]) !== t) refuse('beat time');
        }
        for (const r of Object.keys(bb)) if (!(after.beats && r in after.beats)) refuse('beat removed');
        const bs = (before && before.seats) || {};
        const as = after.seats || {};
        for (const k of Object.keys(bs)) {
            if (!(k in as) || as[k].role !== bs[k].role || as[k].reason !== bs[k].reason || ms(as[k].at) !== ms(bs[k].at)) refuse('seat moved');
        }
        const added = Object.keys(as).filter((k) => !(k in bs));
        if (!added.length) {
            if ((after.newSeat ?? null) !== ((before && before.newSeat) ?? null)) refuse('newSeat');
            return;
        }
        if (!before || added.length !== 1 || added[0] !== after.newSeat || !/^[0-9]{1,2}$/.test(after.newSeat)) refuse('seat key');
        const seat = as[added[0]];
        if (!HEIRS.includes(seat.role) || ms(seat.at) !== t) refuse('seat');
        const rec = ms(bb.recorder);
        if (seat.reason === 'silent') { if (rec === null || !(t > rec + quiet)) refuse('the Recorder is not quiet yet'); }
        else if (seat.reason === 'absent') { if (rec !== null || !(t > ms(before.firstAt) + quiet)) refuse('the scenario is young'); }
        else refuse('reason');
        server.log.push({ t, who, station: added[0], seat: clone(seat) });
    }

    function snapOf(doc, meta = {}) {
        const data = doc ? clone(doc) : null;
        return { exists: !!doc, data: () => clone(data), metadata: { fromCache: false, hasPendingWrites: false, ...meta } };
    }

    function apply(op, who, path) {
        const before = server.docs[path] ? clone(server.docs[path]) : null;
        const data = stamp(op.data);
        let after;
        if (op.kind === 'set') after = (op.merge && before) ? merge(before, data) : data;
        else {
            if (!before) refuse('no record');
            after = clone(before);
            for (const k of Object.keys(data)) {
                const path = k.split('.');
                let o = after;
                for (let i = 0; i < path.length - 1; i++) { o[path[i]] = (o[path[i]] && typeof o[path[i]] === 'object') ? o[path[i]] : {}; o = o[path[i]]; }
                o[path[path.length - 1]] = data[k];
            }
        }
        check(before, after, who);
        server.docs[path] = after;
        const shot = clone(after);
        for (const l of server.listeners) {
            if (l.path === path && !server.down.has(l.who)) sched.setTimeout(() => { if (!l.off) { server.delivered[l.who] = (server.delivered[l.who] || 0) + 1; l.cb(snapOf(shot)); } }, LATENCY);
        }
    }

    function firebaseFor(who) {
        const refs = {};
        const offline = () => Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' }));
        const refFor = (path) => refs[path] || (refs[path] = {
            path,
            get: () => { if (server.down.has(who)) return offline(); server.reads++; return Promise.resolve(snapOf(server.docs[path] || null)); },
            set: (data, opts) => {
                if (server.down.has(who)) return new Promise((sent) => { server.queued.push(() => { apply({ kind: 'set', data, merge: !!(opts && opts.merge) }, who, path); sent(); }); });
                try { apply({ kind: 'set', data, merge: !!(opts && opts.merge) }, who, path); return Promise.resolve(); } catch (e) { return Promise.reject(e); }
            },
            onSnapshot: (opts, cb) => {
                const l = { who, path, cb, off: false };
                server.listeners.push(l);
                const shot = server.docs[path] ? clone(server.docs[path]) : null;
                sched.setTimeout(() => { if (!l.off) l.cb(snapOf(shot)); }, LATENCY);
                return () => { l.off = true; };
            },
        });
        const store = {
            collection: (name) => ({ doc: (id) => refFor(name + '/' + id) }),
            runTransaction: (fn) => {
                if (server.down.has(who)) return offline();
                if (server.limit !== null) { server.limit++; return Promise.reject(Object.assign(new Error('Quota exceeded.'), { code: 'resource-exhausted' })); }
                const ops = [];
                const tx = {
                    get: (r) => {
                        const read = snapOf(server.docs[r.path] || null);
                        return server.hung ? new Promise((come) => server.hung.push(() => come(read))) : Promise.resolve(read);
                    },
                    set: (r, data, opts) => { ops.push({ kind: 'set', data, merge: !!(opts && opts.merge), path: r.path }); },
                    update: (r, data) => { ops.push({ kind: 'update', data, path: r.path }); },
                };
                return Promise.resolve().then(() => fn(tx)).then((res) => { for (const op of ops) apply(op, who, op.path); return res; });
            },
        };
        const firestore = () => store;
        firestore.FieldValue = { serverTimestamp: () => SERVER };
        return { apps: [{}], firestore, refFor };
    }

    /** A phone: the real module in its own realm, on this world's clock and server. */
    function phone(name, { roles, team = 'T025', scenarioId = 'tourism-01', demo = false, noDb = false, wake = true, watchOnly = false, tab = null, disk = null } = {}) {
        const logged = [];
        const events = [];
        const locks = [];
        const listeners = {};
        const document = {
            visibilityState: 'visible',
            addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
            dispatchEvent: (e) => { events.push(e); return true; },
        };
        const fb = noDb ? undefined : firebaseFor(name);
        const ctx = {
            console: { log() {}, warn() {}, error() {} },
            document,
            performance: { now: () => now },
            setTimeout: sched.setTimeout,
            clearTimeout: sched.clearTimeout,
            CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
            firebase: fb,
            LA: { logEvent: (type, data) => logged.push({ type, data }) },
            DecisionSystem: { RECORDER_QUIET_MS: quiet },
            navigator: wake ? { wakeLock: { request: () => { const l = { released: false, release() { this.released = true; }, addEventListener() {} }; locks.push(l); return Promise.resolve(l); } } } : {},
            MARSVET_DEMO_SIMULATED_TEAM: demo ? true : undefined,
        };
        // A device's storage and its own clock, which is an hour out.
        if (tab) {
            const kept = (o) => ({ getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); } });
            const onDisk = kept(disk || {});
            const link = { 'marsvet-active-class-session': () => ({ sessionId: lesson }), 'marsvet-live-cache': () => ({ pausedCount: pauses }) };
            ctx.localStorage = { ...onDisk, getItem: (k) => (k in link ? JSON.stringify(link[k]()) : onDisk.getItem(k)) };
            ctx.sessionStorage = kept(tab);
            ctx.Date = class extends Date { static now() { return now + 3_600_000; } };
        }
        ctx.window = ctx;
        ctx.globalThis = ctx;
        vm.createContext(ctx);
        // mv-core.js and fb-init.js, as the page loads them: db() takes the
        // Firestore through MV.fb.ensure.
        withFb(ctx);
        vm.runInContext(SEAT, ctx, { filename: 'recorder-seat.js' });
        const S = ctx.MARSVET_RecorderSeat;
        const visibility = (v) => { document.visibilityState = v; (listeners.visibilitychange || []).forEach((f) => f()); };
        return {
            name, S, logged, events, locks, page: ctx, ref: fb && fb.refFor('teamSeats/' + team + '__' + scenarioId),
            at: (loc, listen, over) => S.enter({ team, scenarioId, locationIndex: loc, roles, listen, watchOnly, over }),
            holder: () => (S.state() || {}).holder,
            hide: () => visibility('hidden'),
            show: () => visibility('visible'),
            // The phone dies: its timers and its listener stop with it.
            dies: () => { S.leave(); for (const l of server.listeners) if (l.who === name) l.off = true; },
            handovers: () => logged.filter((e) => e.type === 'recorder_seat_handover').map((e) => ({ ...e.data })),
        };
    }

    const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
    /** Let `wait` ms pass on the virtual clock, running every timer due on the way. */
    async function run(wait) {
        await settle();
        const end = now + wait;
        for (;;) {
            const next = timers.filter((t) => !t.off && t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
            if (!next) { now = end; await settle(); return; }
            now = next.at;
            next.off = true;
            next.fn();
            await settle();
        }
    }
    return { phone, run, settle, server, now: () => now, nextLesson: (id) => { lesson = id; pauses = 0; }, pause: () => { pauses++; } };
}

// ── 1. the rule ──────────────────────────────────────────────────────────

test('1. decide(): a written seat holds; else the Recorder while checked in within 90 s; else due, silent or absent', () => {
    const { phone } = world();
    const { S } = phone('x', { roles: ['critic'] });
    const rec = (t, extra = {}) => ({ firstAt: 0, beats: { recorder: t, critic: s(1) }, ...extra });
    assert.deepEqual({ ...S.decide(rec(s(10)), 2, s(50)) }, { holder: 'recorder', reason: 'present', dueAt: s(100) });
    assert.deepEqual({ ...S.decide(rec(s(10)), 2, s(100)) }, { holder: 'recorder', reason: 'due', why: 'silent', since: s(10), dueAt: s(100) });
    // The Recorder never checked in: 90 s from the scenario's first check-in,
    // however recently the others checked in.
    const none = { firstAt: s(5), beats: { critic: s(94), narrator: s(93), navigator: s(92) } };
    assert.deepEqual({ ...S.decide(none, 0, s(94)) }, { holder: 'recorder', reason: 'grace', dueAt: s(95) });
    assert.deepEqual({ ...S.decide(none, 0, s(95)) }, { holder: 'recorder', reason: 'due', why: 'absent', since: s(5), dueAt: s(95) });
    // A station's written seat, and only that station's.
    const seated = rec(s(10), { seats: { 1: { role: 'narrator', reason: 'silent', at: s(120) } }, newSeat: '1' });
    assert.deepEqual({ ...S.decide(seated, 1, s(500)) }, { holder: 'narrator', reason: 'seated' });
    assert.equal(S.decide(seated, 2, s(500)).reason, 'due');
    assert.equal(S.decide({ ...seated, beats: { recorder: s(480) } }, 2, s(500)).holder, 'recorder', 'the Recorder back: theirs at the next station');
    assert.equal(S.decide(rec(s(10), { seats: { 1: { role: 'recorder' } } }), 1, s(50)).reason, 'present', 'a seat naming the Recorder is no seat');
    assert.equal(S.decide(null, 0, s(50)).reason, 'unknown');
    assert.equal(S.decide(rec(s(10)), 0, null).reason, 'unknown', 'no clock, no takeover');
    // Firestore Timestamps and {seconds, nanoseconds} read alike.
    assert.equal(S.decide({ firstAt: { seconds: 0, nanoseconds: 0 }, beats: { recorder: { toMillis: () => 0 } } }, 0, s(91)).why, 'silent');
    assert.equal(S.docId('T025', 'tourism-01'), 'T025__tourism-01');
    assert.equal(S.docId('T025', 'tourism-01', 'session_2'), 'T025__tourism-01__session_2');
    // The report names the same lesson, so the access rules find the seat.
    assert.ok(readSource(resolve(repo, 'ar-app', 'js', 'session-lock.js'), 'utf8')
        .includes('if (data.sessionId) doc.sessionId = data.sessionId;'));
    // Who would take it, and when.
    assert.equal(S.heirOf(['critic']), 'critic');
    assert.equal(S.heirOf(['navigator', 'narrator']), 'narrator');
    assert.equal(S.heirOf(['recorder', 'critic']), null, 'a phone holding the Recorder\'s role never takes the seat');
    assert.deepEqual(['critic', 'narrator', 'navigator'].map((h) => S.heirDelay(h, {})), [0, s(15), s(30)]);
    const after = { seats: { 0: { role: 'navigator', reason: 'absent', at: 1 } }, newSeat: '0' };
    assert.deepEqual(['critic', 'narrator', 'navigator'].map((h) => S.heirDelay(h, after)), [s(15), s(30), 0], 'the last stand-in first');
});

// ── 2. check-ins ─────────────────────────────────────────────────────────

test('2. check-ins: the first opens the record with firstAt; no second within 20 s; only the Recorder on the clock; off screen nothing', async () => {
    const w = world();
    const critic = w.phone('critic', { roles: ['critic'] });
    critic.at(0, false);
    await w.run(0);
    assert.deepEqual(w.server.paths(), ['teamSeats/T025__tourism-01'], 'one record for the team\'s scenario');
    assert.deepEqual(Object.keys(w.server.doc).sort(), ['beats', 'firstAt', 'scenarioId', 'teamId']);
    assert.equal(ms(w.server.doc.firstAt), 0);
    assert.equal(ms(w.server.doc.beats.critic), 0);
    await w.run(s(10));
    critic.at(0, false);                                  // a repaint
    await w.run(0);
    assert.equal(ms(w.server.doc.beats.critic), 0, 'no second check-in within 20 s');
    critic.at(1, false);                                  // the next station
    await w.run(0);
    assert.equal(ms(w.server.doc.beats.critic), s(10));
    assert.deepEqual(w.server.paths(), ['teamSeats/T025__tourism-01'], 'the same record at every station');
    await w.run(s(120));
    assert.equal(ms(w.server.doc.beats.critic), s(10), 'the others do not check in on the clock');
    // The Recorder's phone: on the clock, every 40 s, while on screen.
    const rec = w.phone('recorder', { roles: ['recorder'] });
    rec.at(1, false);
    await w.run(0);
    assert.equal(ms(w.server.doc.firstAt), 0, 'the record is opened once');
    const start = w.now();
    await w.run(s(81));
    assert.equal(ms(w.server.doc.beats.recorder), start + s(80));
    rec.hide();
    await w.run(s(90));
    assert.equal(ms(w.server.doc.beats.recorder), start + s(80), 'off screen, nothing');
    rec.show();
    await w.run(0);
    assert.equal(ms(w.server.doc.beats.recorder), w.now(), 'back on screen, at once');
});

// ── 3. where it never runs ───────────────────────────────────────────────

test('3. never in the open demo, without a team, without Firestore, or without a known role', async () => {
    const w = world();
    const demo = w.phone('demo', { roles: ['critic'], demo: true });
    assert.equal(demo.at(0, true), null);
    const noTeam = w.phone('noteam', { roles: ['critic'], team: 'noteam' });
    assert.equal(noTeam.at(0, true), null);
    const noDb = w.phone('nodb', { roles: ['critic'], noDb: true });
    assert.equal(noDb.at(0, true), null);
    const odd = w.phone('odd', { roles: ['teacher'] });
    assert.equal(odd.at(0, true), null);
    await w.run(s(200));
    assert.deepEqual(w.server.paths(), [], 'nothing was written');
    assert.equal(demo.S.state(), null);
});

// ── 4. cache and pending writes ──────────────────────────────────────────

test('4. a cached record, or one with this device\'s write pending, decides nothing', async () => {
    const w = world();
    const critic = w.phone('critic', { roles: ['critic'] });
    let cb = null;
    critic.ref.onSnapshot = (opts, fn) => { cb = fn; return () => {}; };
    critic.at(0, true);
    await w.run(0);
    const seated = { teamId: 'T025', scenarioId: 'tourism-01', firstAt: stampAt(0), beats: {}, seats: { 0: { role: 'narrator', reason: 'absent', at: stampAt(s(95)) } }, newSeat: '0' };
    cb({ exists: true, data: () => seated, metadata: { fromCache: true, hasPendingWrites: false } });
    assert.equal(critic.holder(), 'recorder');
    cb({ exists: true, data: () => seated, metadata: { fromCache: false, hasPendingWrites: true } });
    assert.equal(critic.holder(), 'recorder');
    cb({ exists: true, data: () => seated, metadata: { fromCache: false, hasPendingWrites: false } });
    assert.equal(critic.holder(), 'narrator', 'what the server confirmed');
    assert.equal(critic.events.at(-1).type, 'recorder-seat-changed');
    assert.deepEqual({ ...critic.events.at(-1).detail }, { holder: 'narrator', reason: 'seated' });
});

// ── 5. the screen stays on ───────────────────────────────────────────────

test('5. the Recorder\'s phone asks the screen to stay on, and lets go on leaving', async () => {
    const w = world();
    const rec = w.phone('recorder', { roles: ['recorder'] });
    rec.at(0, true);
    await w.run(0);
    assert.equal(rec.locks.length, 1);
    rec.S.leave();
    assert.equal(rec.locks[0].released, true);
    assert.equal(rec.S.state(), null);
    const critic = w.phone('critic', { roles: ['critic'] });
    critic.at(0, true);
    await w.run(0);
    assert.equal(critic.locks.length, 0, 'not for the others');
});

// ── 6 to 9. lessons ──────────────────────────────────────────────────────

test('6. the Recorder absent, three teammates on screen: the seat passes 90 s after the scenario opened, to the Critic, and stays with them', async () => {
    const w = world();
    const critic = w.phone('critic', { roles: ['critic'] });
    const narrator = w.phone('narrator', { roles: ['narrator'] });
    const navigator = w.phone('navigator', { roles: ['navigator'] });
    const team = [critic, narrator, navigator];
    team.forEach((p) => p.at(0, false));                  // the station page
    await w.run(s(25));
    team.forEach((p) => p.at(0, true));                   // the AR view
    // The teammates come and go between pages, checking in again and again:
    // the window still counts from the scenario's first check-in.
    for (let t = 0; t < 5; t++) {
        await w.run(s(12));
        team.forEach((p) => p.at(0, true));
    }
    assert.ok(w.now() < s(90));
    team.forEach((p) => assert.equal(p.holder(), 'recorder', 'within the window, the Recorder may still come'));
    await w.run(s(91) - w.now());
    team.forEach((p) => assert.equal(p.holder(), 'critic', p.name));
    assert.deepEqual(w.server.log.map((e) => [e.who, e.station, e.seat.role, e.seat.reason]), [['critic', '0', 'critic', 'absent']]);
    assert.deepEqual(critic.handovers(), [{ scenario_id: 'tourism-01', location_index: 0, to_role: 'critic', reason: 'absent', quiet_seconds: 90 }]);
    assert.deepEqual([narrator.handovers(), navigator.handovers()], [[], []], 'logged once, by the heir');
    // The next station: the Critic stands in again at once.
    await w.run(s(200));
    team.forEach((p) => p.at(1, true));
    await w.run(s(2));
    team.forEach((p) => assert.equal(p.holder(), 'critic', p.name + ' at station 1'));
    assert.deepEqual(w.server.log.map((e) => [e.station, e.seat.role]), [['0', 'critic'], ['1', 'critic']]);
});

test('7. the Recorder still writing the last station\'s report: the team waits at the next, and no seat passes', async () => {
    const w = world();
    const rec = w.phone('recorder', { roles: ['recorder'] });
    const critic = w.phone('critic', { roles: ['critic'] });
    const pair = w.phone('pair', { roles: ['navigator', 'narrator'] });
    [rec, critic, pair].forEach((p) => p.at(0, false));
    await w.run(s(60));
    rec.at(0, true);                                      // the Recorder writes station 0's report...
    critic.at(1, true);                                   // ...while the others went on to station 1
    pair.at(1, true);
    await w.run(s(8 * 60));
    assert.deepEqual(w.server.log, [], 'no seat passed');
    assert.equal(w.server.doc.seats, undefined);
    [rec, critic, pair].forEach((p) => assert.equal(p.holder(), 'recorder', p.name));
    rec.at(1, true);
    await w.run(s(120));
    [rec, critic, pair].forEach((p) => assert.equal(p.holder(), 'recorder', p.name + ' at station 1'));
    assert.deepEqual(w.server.log, []);
});

test('8. the Recorder\'s phone dies: the seat passes 90 s after its last check-in; back on, the Recorder watches that station and holds the next', async () => {
    const w = world();
    const rec = w.phone('recorder', { roles: ['recorder'] });
    const critic = w.phone('critic', { roles: ['critic'] });
    const narrator = w.phone('narrator', { roles: ['narrator'] });
    [rec, critic, narrator].forEach((p) => p.at(1, true));
    await w.run(s(100));
    rec.dies();
    const last = ms(w.server.doc.beats.recorder);
    await w.run(last + s(89) - w.now());
    [critic, narrator].forEach((p) => assert.equal(p.holder(), 'recorder', 'not before 90 s'));
    await w.run(s(2));
    [critic, narrator].forEach((p) => assert.equal(p.holder(), 'critic', p.name));
    assert.deepEqual(w.server.log.map((e) => [e.who, e.station, e.seat.reason]), [['critic', '1', 'silent']]);
    assert.equal(critic.handovers()[0].quiet_seconds, 90);
    // The Recorder's phone comes back, on the same station: the Critic keeps it.
    const back = w.phone('recorder', { roles: ['recorder'] });
    back.at(1, true);
    await w.run(s(5));
    assert.equal(back.holder(), 'critic');
    // The next station: the Recorder's again, for everyone.
    [back, critic, narrator].forEach((p) => p.at(2, true));
    await w.run(s(200));
    [back, critic, narrator].forEach((p) => assert.equal(p.holder(), 'recorder', p.name + ' at station 2'));
    assert.equal(w.server.log.length, 1);
});

test('9. a Critic off screen takes nothing, the Narrator takes the seat 15 s later; a refused takeover is tried again', async () => {
    const w = world();
    const critic = w.phone('critic', { roles: ['critic'] });
    const narrator = w.phone('narrator', { roles: ['narrator'] });
    critic.at(0, true);
    narrator.at(0, true);
    await w.run(s(30));
    critic.hide();                                        // the Critic's phone face down
    w.server.refuseNext = 1;                              // the server refuses the first takeover
    await w.run(s(90 + 15) - w.now() + 300);
    assert.equal(narrator.holder(), 'recorder', 'refused once');
    await w.run(s(11));
    assert.equal(narrator.holder(), 'narrator', 'tried again 10 s later');
    assert.deepEqual(w.server.log.map((e) => [e.who, e.seat.role]), [['narrator', 'narrator']]);
    critic.show();
    await w.run(s(1));
    assert.equal(critic.holder(), 'narrator');
    assert.deepEqual(critic.handovers(), []);
});

// ── 9b. a later lesson ───────────────────────────────────────────────────

test('9b. a later lesson: the Recorder has 90 s from the team\'s entry again, through a reload and the AR view, and then the seat passes', async () => {
    const w = world();
    const first = [w.phone('recorder', { roles: ['recorder'], tab: {} }), w.phone('critic', { roles: ['critic'], tab: {} })];
    first.forEach((p) => p.at(0, true));
    await w.run(s(600));
    first.forEach((p) => p.dies());
    assert.deepEqual(w.server.log, []);

    // A week later the Critic is there first, and the Recorder a minute after.
    await w.run(7 * 24 * 3600 * 1000);
    w.nextLesson('lesson-2');
    const start = w.now();
    const tab = {};
    const roles = { roles: ['critic'], tab };
    let critic = w.phone('critic', roles);
    critic.at(0, false);                                  // the station page
    await w.run(s(20));
    critic.dies();
    critic = w.phone('critic', roles);
    critic.at(0, true);                                   // the AR view, another document of the tab
    await w.run(s(40));
    assert.deepEqual(w.server.log, [], 'the Recorder may still come');
    assert.deepEqual({ ...critic.S.state() }, { holder: 'recorder', reason: 'grace', key: 'T025__tourism-01__lesson-2__loc0' });
    const rec = w.phone('recorder', { roles: ['recorder'], tab: {} });
    rec.at(0, false);
    await w.run(s(300));
    assert.equal(critic.holder(), 'recorder');
    assert.deepEqual(w.server.log, []);
    rec.dies();
    critic.dies();

    // In the third lesson the Recorder is away: the seat passes 90 s after the
    // Critic came in, and not after each page they open.
    await w.run(7 * 24 * 3600 * 1000);
    w.nextLesson('lesson-3');
    const third = w.now();
    assert.ok(third > start);
    critic = w.phone('critic', roles);
    critic.at(0, false);
    await w.run(s(70));
    critic.dies();
    critic = w.phone('critic', roles);
    critic.at(0, true);
    await w.run(third + s(89) - w.now());
    assert.equal(critic.holder(), 'recorder');
    await w.run(s(2));
    assert.equal(critic.holder(), 'critic');
    assert.deepEqual(critic.handovers(), [{ scenario_id: 'tourism-01', location_index: 0, to_role: 'critic', reason: 'absent', quiet_seconds: 90 }]);
    critic.at(1, true);
    await w.run(s(2));
    assert.equal(critic.holder(), 'critic', 'the next station at once');
});

test('a passed seat survives a pause and reload, but the same station in a new lesson starts with the Recorder', async () => {
    const w = world();
    const opts = { roles: ['critic'], tab: {}, disk: {} };
    const critic = w.phone('critic', opts);
    critic.at(0, true);
    await w.run(s(92));
    assert.equal(critic.holder(), 'critic');
    const previous = w.server.listeners[0];
    const record = w.server.docs[previous.path];
    w.pause();
    critic.at(0, true);
    const rec = w.phone('recorder', { roles: ['recorder'], tab: {}, disk: {} });
    rec.at(0, false);
    await w.run(s(1));
    assert.equal(rec.holder(), 'critic');
    rec.dies();
    w.nextLesson('lesson-2');
    critic.at(0, true);
    assert.equal(critic.holder(), 'recorder', 'no seat from disk');
    previous.cb({ exists: true, data: () => record });
    assert.equal(critic.holder(), 'recorder', 'no late snapshot from the old lesson');
    await w.run(s(89));
    assert.equal(critic.holder(), 'recorder');
    assert.equal(w.server.paths().length, 2);
    assert.equal(w.server.docs[previous.path].seats[0].role, 'critic');
    rec.at(0, true);
    await w.run(s(120));
    assert.equal(critic.holder(), 'recorder');
    assert.equal(rec.holder(), 'recorder');
});

test('9c. a phone left open between two lessons gives the Recorder the 90 s again too', async () => {
    const w = world();
    const rec = w.phone('recorder', { roles: ['recorder'], tab: {} });
    const critic = w.phone('critic', { roles: ['critic'], tab: {} });
    [rec, critic].forEach((p) => p.at(0, true));
    await w.run(s(300));
    rec.dies();
    critic.at(0, false);                                  // the end: off the pages that follow the seat
    await w.run(s(900));
    w.nextLesson('lesson-2');
    const start = w.now();
    critic.at(0, true);
    await w.run(s(89));
    assert.equal(critic.holder(), 'recorder');
    assert.deepEqual(w.server.log, []);
    await w.run(start + s(91) - w.now());
    assert.equal(critic.holder(), 'critic');
});

test('9c. and after the teacher\'s pause, when every phone had been put away', async () => {
    const w = world();
    const rec = w.phone('recorder', { roles: ['recorder'], tab: {} });
    const critic = w.phone('critic', { roles: ['critic'], tab: {} });
    [rec, critic].forEach((p) => p.at(0, true));
    await w.run(s(300));
    [rec, critic].forEach((p) => p.hide());
    await w.run(s(600));
    w.pause();                                            // counted on the lesson, and gone on with
    const on = w.now();
    critic.show();
    critic.at(0, true);                                   // the first to wake opens the report
    await w.run(s(60));
    assert.deepEqual(w.server.log, [], 'the Recorder\'s phone may still be waking');
    critic.at(1, true);
    await w.run(on + s(89) - w.now());
    assert.deepEqual(w.server.log, [], 'one window for the lesson that goes on, not one for each page');
    await w.run(s(2));
    assert.equal(critic.holder(), 'critic');
});

test('9c. nor does a phone that slept through the pause take the seat as it wakes: it learns of the pause a moment later', async () => {
    const wakes = async (learns) => {
        const w = world();
        const rec = w.phone('recorder', { roles: ['recorder'], tab: {} });
        const critic = w.phone('critic', { roles: ['critic'], tab: {} });
        [rec, critic].forEach((p) => p.at(0, true));
        await w.run(s(300));
        [rec, critic].forEach((p) => p.hide());
        await w.run(s(600));
        const on = w.now();
        critic.show();
        await w.run(s(2));
        learns(w, critic);
        await w.run(s(80));
        assert.deepEqual(w.server.log, [], 'the Recorder\'s phone may still be waking');
        rec.show();
        await w.run(s(300));
        assert.equal(critic.holder(), 'recorder');
        assert.deepEqual(w.server.log, []);
        return w.now() - on;
    };
    await wakes((w) => w.pause());                                                // the app: its lesson cache
    await wakes((w, critic) => { critic.page.MARSVET_LESSON_PAUSES = 1; });       // the AR page: its own follow of the lesson
    // With no pause to learn of, the seat of a Recorder who is away passes 5 s after.
    const w = world();
    const rec = w.phone('recorder', { roles: ['recorder'], tab: {} });
    const critic = w.phone('critic', { roles: ['critic'], tab: {} });
    [rec, critic].forEach((p) => p.at(0, true));
    await w.run(s(300));
    [rec, critic].forEach((p) => p.hide());
    await w.run(s(600));
    critic.show();
    await w.run(s(4));
    assert.equal(critic.holder(), 'recorder');
    await w.run(s(2));
    assert.equal(critic.holder(), 'critic');
});

test('9g. nor as it wakes after the lesson\'s end, which it learns of a moment later too', async () => {
    const w = world();
    let over = false;
    const rec = w.phone('recorder', { roles: ['recorder'], tab: {} });
    const critic = w.phone('critic', { roles: ['critic'], tab: {} });
    [rec, critic].forEach((p) => p.at(0, true, () => over));
    await w.run(s(300));
    [rec, critic].forEach((p) => p.hide());
    await w.run(s(600));
    critic.show();
    await w.run(s(1));
    over = true;
    await w.run(s(300));
    assert.deepEqual(w.server.log, []);
});

// ── 9d to 9g. what a page knows of the seat, and when it stands still ────

test('9d. the station page knows the holder: from its check-in, and from the pages before it', async () => {
    const w = world();
    const mine = { roles: ['critic'], tab: {}, disk: {} };
    let critic = w.phone('critic', mine);
    critic.at(0, false);
    await w.run(s(200));
    assert.deepEqual(w.server.log, [], 'the station page takes no seat');
    critic.at(0, true);
    await w.run(s(2));
    assert.equal(critic.holder(), 'critic');
    critic.dies();                                        // off to the AR view, and back to the station page
    critic = w.phone('critic', mine);
    critic.at(0, false);
    assert.equal(critic.holder(), 'critic', 'at once: a seat, once written, stays');
    assert.equal(critic.S.unsure(), false);
    assert.equal(critic.S.state(1).holder, 'recorder', 'that station\'s only');

    const rec = w.phone('recorder', { roles: ['recorder'], tab: {}, disk: {} });
    rec.at(0, false);
    assert.equal(rec.holder(), 'recorder');
    assert.equal(rec.S.unsure(), true, 'its page has only just opened');
    await w.run(0);
    assert.equal(rec.holder(), 'critic', 'the check-in read the record');
    assert.equal(rec.S.unsure(), false);
    rec.at(1, false);
    assert.equal(rec.S.state(0).holder, 'critic');
    assert.equal(rec.S.unsure(), true, 'another station: its seat may have passed since');
    await w.run(0);
    assert.equal(rec.S.unsure(), false);
    assert.equal(rec.holder(), 'recorder');
});

test('9e. whenRead(): once the record is read, at once where none is coming, and never for good', async () => {
    const w = world();
    const answers = (p, wait) => { const a = { at: null }; p.S.whenRead(wait).then(() => { a.at = w.now(); }); return a; };
    const nobody = w.phone('x', { roles: ['critic'] });
    const none = answers(nobody, s(3));
    await w.settle();
    assert.equal(none.at, 0, 'in no scenario');
    const watcher = w.phone('watcher', { roles: ['recorder'], watchOnly: true });
    watcher.at(0, false);
    assert.equal(watcher.S.unsure(), false);
    const watching = answers(watcher, s(3));
    await w.settle();
    assert.equal(watching.at, 0, 'a watching phone on a page that does not follow');

    const follows = w.phone('narrator', { roles: ['narrator'] });
    follows.at(0, true);
    const read = answers(follows, s(3));
    await w.run(LATENCY - 1);
    assert.equal(read.at, null);
    await w.run(s(1));
    assert.equal(read.at, LATENCY, 'with the listener\'s first snapshot');

    // No network: it asks every second. A phone just woken has its network a
    // moment later, and at the lesson's end it is asked but once.
    w.server.down.add('recorder');
    const rec = w.phone('recorder', { roles: ['recorder'] });
    rec.at(0, false);
    let off = answers(rec, s(3));
    let from = w.now();
    await w.run(s(3) - 1);
    assert.equal(off.at, null);
    await w.run(1);
    assert.equal(off.at, from + s(3), 'by what it knows');
    assert.equal(rec.S.unsure(), true);
    from = w.now();
    off = answers(rec, s(8));
    await w.run(1500);
    assert.equal(off.at, null);
    w.server.down.delete('recorder');
    await w.run(s(1));
    assert.equal(off.at, from + s(2));
    assert.equal(rec.S.unsure(), false);
    const { reads } = w.server;
    await w.run(s(10));
    assert.equal(w.server.reads, reads, 'read, it is not asked for again');

    const critic = w.phone('critic', { roles: ['critic'] });
    critic.ref.onSnapshot = () => () => {};               // connected, and nothing comes
    critic.at(1, true);
    const late = answers(critic, s(3));
    await w.run(s(3) - 1);
    assert.equal(late.at, null);
    await w.run(1);
    assert.equal(late.at, w.now());
    const leaving = answers(critic, s(3));
    critic.S.leave();
    await w.settle();
    assert.equal(leaving.at, w.now());
});

test('9f. the Recorder\'s phone, dark while the seat passes: unsure, it asks the record, and watches', async () => {
    for (const asks of ['the end', 'back on screen']) {
        const w = world();
        const rec = w.phone('recorder', { roles: ['recorder'], tab: {} });
        const critic = w.phone('critic', { roles: ['critic'], tab: {} });
        rec.at(0, false);
        critic.at(0, true);
        await w.run(s(45));
        assert.equal(rec.S.unsure(), false, 'on screen, its own check-ins hold the seat');
        rec.hide();
        await w.run(s(60));
        assert.equal(rec.S.unsure(), false, 'the last check-in is 75 s old');
        const before = w.server.reads;
        await rec.S.whenRead(s(8));
        assert.equal(w.server.reads, before, 'sure: nothing is read');
        await w.run(s(40));
        assert.equal(critic.holder(), 'critic');
        assert.equal(rec.holder(), 'recorder', 'as it last read it');
        assert.equal(rec.S.unsure(), true);
        if (asks === 'the end') {
            await rec.S.whenRead(s(8));
        } else {
            rec.show();
            assert.equal(rec.S.unsure(), true, 'until the record is read');
            await w.run(0);
        }
        assert.equal(rec.holder(), 'critic', asks);
        assert.equal(rec.S.unsure(), false);
    }
});

test('9f. nor does a lit screen without a network hold the seat: back in touch, it reads the record', async () => {
    const w = world();
    const rec = w.phone('recorder', { roles: ['recorder'], tab: {} });
    const critic = w.phone('critic', { roles: ['critic'], tab: {} });
    rec.at(0, false);
    critic.at(0, true);
    await w.run(s(45));
    w.server.down.add('recorder');
    await w.run(s(60));
    assert.equal(rec.S.unsure(), false, 'the server had its check-in 75 s ago');
    await w.run(s(40));
    assert.equal(critic.holder(), 'critic');
    assert.equal(rec.S.unsure(), true, 'its later ones never left it');
    assert.equal(rec.S.unsure(1), true, 'another station\'s seat may have passed as well');
    w.server.down.delete('recorder');
    await w.run(s(30));
    assert.equal(rec.holder(), 'critic', 'the next check-in went out, and it asked');
    assert.equal(rec.S.unsure(), false);
    assert.equal(rec.S.unsure(1), false);
});

test('9f. an answer that holds only the phone\'s own kept check-in is not the record: it asks again', async () => {
    const w = world();
    const rec = w.phone('recorder', { roles: ['recorder'], tab: {} });
    const critic = w.phone('critic', { roles: ['critic'], tab: {} });
    rec.at(0, false);
    critic.at(0, true);
    await w.run(s(45));
    rec.hide();
    await w.run(s(100));
    assert.equal(critic.holder(), 'critic');
    // Firestore, back online, for a record this phone holds no copy of.
    const ref = rec.page.firebase.refFor(w.server.paths()[0]);
    const { get } = ref;
    let asked = 0;
    ref.get = () => (++asked > 1 ? get()
        : Promise.resolve({ exists: true, data: () => ({ beats: { recorder: null } }), metadata: { fromCache: false, hasPendingWrites: true } }));
    const before = rec.events.length;
    let knows = null;
    rec.S.whenRead(s(3)).then(() => { knows = rec.holder(); });
    await w.run(s(1) - 1);
    assert.equal(knows, null, 'whoever waits goes on waiting');
    assert.equal(rec.S.unsure(), true);
    await w.run(1);
    assert.equal(knows, 'critic');
    assert.deepEqual(rec.events.slice(before).map((e) => e.detail.holder), ['critic'], 'no word of a Recorder in between');
});

test('9i. the whole team without internet: the seat stays with the Recorder, who never left', async () => {
    const w = world();
    const team = [['recorder'], ['critic'], ['narrator'], ['navigator']].map((roles) => w.phone(roles[0], { roles, tab: {} }));
    team.forEach((p) => p.at(0, true));
    await w.run(s(60));
    w.server.cut(team);                     // the router restarts, and everyone goes on working
    await w.run(s(150));
    w.server.back(team, s(40));             // the Recorder's check-ins leave the phone a little later
    await w.run(s(300));
    assert.deepEqual(w.server.log, [], 'the Critic took it as the connection came back');
    team.forEach((p) => assert.equal(p.holder(), 'recorder', p.name));

    // The Recorder's phone does not come back with the others: the seat passes, 90 s after they do.
    w.server.cut(team);
    await w.run(s(150));
    team[0].dies();
    const back = w.now();
    w.server.queued = [];
    w.server.back(team.slice(1), 0);
    await w.run(s(89));
    assert.deepEqual(w.server.log, []);
    await w.run(s(10));
    assert.deepEqual(w.server.log.map((e) => [e.who, e.t >= back + QUIET]), [['critic', true]]);
});

test('9i. a connection that hung brings its answer late: nothing is taken on it', async () => {
    const w = world();
    const recorder = w.phone('recorder', { roles: ['recorder'], tab: {} });
    const critic = w.phone('critic', { roles: ['critic'], tab: {} });
    [recorder, critic].forEach((p) => p.at(0, true));
    await w.run(s(60));
    // Wi-Fi without internet: no page hears of a loss, and what they ask waits on the way.
    w.server.hung = [];
    w.server.down.add('recorder');
    await w.run(s(150));
    assert.ok(w.server.hung.length, 'the Critic asked for the seat meanwhile');
    const late = w.server.hung;
    w.server.hung = null;
    late.forEach((come) => come());
    await w.run(200);
    w.server.back([recorder], s(1));
    await w.run(s(120));
    assert.deepEqual(w.server.log, []);
    assert.equal(critic.holder(), 'recorder');
});

test('9i. a short loss does not start the 90 s again', async () => {
    const w = world();
    const critic = w.phone('critic', { roles: ['critic'], tab: {} });
    critic.at(0, true);
    await w.run(s(60));
    w.server.cut([critic]);
    await w.run(s(10));
    w.server.back([critic], 0);
    await w.run(s(25));
    assert.equal(critic.holder(), 'critic');
});

test('9i. at the database\'s daily limit a takeover is not tried again and again: the next record starts the count', async () => {
    const w = world();
    const critic = w.phone('critic', { roles: ['critic'], tab: {} });
    const narrator = w.phone('narrator', { roles: ['narrator'], tab: {} });
    [critic, narrator].forEach((p) => p.at(0, true));
    await w.run(s(60));
    w.server.limit = 0;
    await w.run(s(600));
    assert.equal(w.server.limit, 2, 'one try from each phone');
    w.server.limit = null;
    narrator.hide(); narrator.show();       // the first check-in the database takes
    await w.run(s(80));
    assert.deepEqual(w.server.log, []);
    await w.run(s(20));
    assert.equal(critic.holder(), 'critic');
});

test('9g. no seat passes once the lesson is over, or paused: every phone is put away', async () => {
    for (const page of ['the app', 'the AR page']) {
        const w = world();
        const rec = w.phone('recorder', { roles: ['recorder'] });
        const critic = w.phone('critic', { roles: ['critic'] });
        let over = false;
        const says = page === 'the app' ? () => over : undefined;
        rec.at(0, false);
        critic.at(0, true, says);
        await w.run(s(40));
        rec.dies();                                       // dark in the lesson's last minute, the report on it not sent
        over = true;
        if (!says) critic.page.MARSVET_SESSION_OVER = true;
        await w.run(s(300));                              // the Critic's phone, lit on "Session Complete"
        assert.deepEqual(w.server.log, [], page);
        assert.equal(critic.holder(), 'recorder');
        over = false;                                     // unlocked, the station is entered again
        if (!says) critic.page.MARSVET_SESSION_OVER = false;
        critic.at(0, true, says);
        await w.run(s(1));
        assert.equal(critic.holder(), 'critic', page);
    }
});

// ── 9j. what it costs ─────────────────────────────────────────────────────

test('9j. ten minutes at a station: 15 check-ins on the clock, read by the three teammates and not by the Recorder', async () => {
    const w = world();
    const team = [['critic'], ['narrator'], ['navigator'], ['recorder']].map((roles) => w.phone(roles[0], { roles, tab: {} }));
    for (const p of team) { p.at(0, true); await w.run(s(1)); }
    const rec = team[3];
    let writes = 0;
    const ref = rec.page.firebase.refFor(w.server.paths()[0]);
    const { set } = ref;
    ref.set = (...a) => { writes++; return set(...a); };
    w.server.delivered = {};
    const { reads } = w.server;
    for (let min = 0; min < 10; min++) {
        await w.run(s(60));
        rec.at(0, true);                                  // the writing page painted again
    }
    const { recorder = 0, ...others } = w.server.delivered;
    assert.equal(rec.holder(), 'recorder');
    assert.equal(rec.S.unsure(), false);
    assert.deepEqual(w.server.log, []);
    assert.deepEqual([writes, recorder, w.server.reads - reads], [15, 0, 0]);
    // The 15, and the check-ins of nine repaints (the tenth is on its way).
    assert.deepEqual(others, { critic: 24, narrator: 24, navigator: 24 });
});

test('9j. one check-in that does not arrive passes no seat', async () => {
    const w = world();
    const rec = w.phone('recorder', { roles: ['recorder'], tab: {} });
    const critic = w.phone('critic', { roles: ['critic'], tab: {} });
    [critic, rec].forEach((p) => p.at(0, true));
    await w.run(s(100));
    const ref = rec.page.firebase.refFor(w.server.paths()[0]);
    const { set } = ref;
    let lost = 0;
    ref.set = (...a) => { if (lost) return set(...a); lost++; return new Promise(() => {}); };
    await w.run(s(200));
    assert.equal(lost, 1);
    assert.deepEqual(w.server.log, []);
    assert.equal(critic.holder(), 'recorder');
});

test('9j. where its check-ins do not get through, the Recorder\'s phone hears of the passed seat at once', async () => {
    const w = world();
    const rec = w.phone('recorder', { roles: ['recorder'], tab: {} });
    const critic = w.phone('critic', { roles: ['critic'], tab: {} });
    [critic, rec].forEach((p) => p.at(0, true));
    await w.run(s(100));
    assert.equal(w.server.listeners.filter((l) => l.who === 'recorder' && !l.off).length, 0, 'its own check-ins hold the seat');
    rec.page.firebase.refFor(w.server.paths()[0]).set = () => new Promise(() => {});            // held up behind other work: the phone reads and does not write
    let both = 0;
    for (let t = 0; t < 200; t++) {
        await w.run(s(1));
        if (critic.holder() === 'critic' && rec.holder() === 'recorder') both++;
    }
    assert.equal(w.server.log.length, 1);
    assert.equal(rec.holder(), 'critic');
    assert.equal(both, 0, 'two writers');
});

// ── 10. one number ───────────────────────────────────────────────────────

// Fails against the unmodified tree: 1 of 1.
test('9h. a teammate\'s phone in the scenario is company on the last page, and a student alone stays alone', async () => {
    // A teacher's own story: nothing to share, no decision, one report by the Recorder.
    const w = world();
    const ana = w.phone('ana', { roles: ['recorder', 'critic'] });
    const alone = () => !loadMethod(APP, '_hadCompanyThisRun', { window: ana.page })
        .call({ _safeTeamDrafts: () => [{ role: 'recorder', submitted: true }], _isDesignatedWriter: () => true });
    assert.equal(alone(), true, 'no scenario yet');
    ana.at(0, true);
    await w.run(s(5));
    assert.equal(alone(), true, 'both roles of the record are Ana\'s own');
    const ben = w.phone('ben', { roles: ['navigator', 'narrator'] });
    ben.at(0, false);
    await w.run(s(5));
    assert.equal(alone(), false, '"You worked on the scenario on your own"');
});

test('10. the rules\' 90 s and the client\'s window are one number', () => {
    const inRules = RULES.match(/duration\.value\((\d+), 's'\)/g) || [];
    assert.equal(inRules.length, 2, 'isNewTeamSeat: silent and absent');
    assert.ok(inRules.every((m) => m === "duration.value(90, 's')"));
    assert.match(DS, /static get RECORDER_QUIET_MS\(\) \{ return 90 \* 1000; \}/);
});

// ── 11. the pages ────────────────────────────────────────────────────────

/** The body of a method or function, from its opening line to its closing brace at the same indent. */
function body(src, opening) {
    const i = src.indexOf(opening);
    assert.ok(i !== -1, opening);
    const indent = src.slice(src.lastIndexOf('\n', i) + 1, i);
    const end = src.indexOf('\n' + indent + '}', i);
    return src.slice(i, end);
}

test('11. the pages load the module first, check in from the station page, follow from the writing page and the AR view, and stop off the scenario', () => {
    for (const [name, page] of [['index.html', INDEX], ['scene-viewer.html', SCENE]]) {
        const seat = page.indexOf('<script src="js/recorder-seat.js"></script>');
        assert.ok(seat !== -1 && seat < page.indexOf('<script src="js/decision-system.js"></script>'), name);
    }
    assert.match(SW, /'\/js\/recorder-seat\.js'/);
    assert.match(body(APP, '    renderCurrentLocation('), /this\._enterSeat\(false\);/);
    assert.match(body(APP, '    showWritingTask() {'), /this\._enterSeat\(true\);/);
    const enterSeat = body(APP, '    _enterSeat(listen) {');
    assert.match(enterSeat, /const team = this\.teamId \? String\(this\.teamId\) : '';/, 'the team\'s own id, as the rules check it');
    assert.match(enterSeat, /listen: !!listen/);
    assert.match(enterSeat, /over: \(\) => this\._liveSessionEnded\(\) \|\| this\._liveWindowSpent\(\)/);
    const show = body(APP, '    showScreen(screenId) {');
    assert.match(show, /screenId === 'scenario-screen' \|\| screenId === 'waiting-room-screen'/);
    assert.match(show, /S\.leave\(\)/);
    const scene = body(SCENE, '        function enterSeat() {');
    assert.match(scene, /listen: true/);
    assert.match(scene, /roles: seatRolesFor\(currentRole\)/);
    assert.match(body(SCENE, '        function goToLocation(index) {'), /if \(currentLocation !== from\) enterSeat\(\);/);
});

// ── not in the research: watch only ─────────────────────────────────────────

test('a Recorder not in the research writes nothing to the record; the seat passes to a teammate who is, and every phone reads it', async () => {
    const w = world();
    const recorder = w.phone('recorder', { roles: ['recorder'], watchOnly: true });
    const critic = w.phone('critic', { roles: ['critic'] });
    const narrator = w.phone('narrator', { roles: ['narrator'] });
    recorder.at(0, true);
    await w.run(0);
    assert.equal(w.server.doc, null, 'no check-in opens the record from the watching phone');
    critic.at(0, true);
    await w.run(s(1));
    narrator.at(0, true);
    await w.run(s(4));
    assert.deepEqual(Object.keys(w.server.doc.beats).sort(), ['critic', 'narrator']);
    await w.run(s(100));
    assert.equal(w.server.doc.beats.recorder, undefined, 'never a Recorder\'s beat');
    assert.deepEqual(w.server.log.map((l) => [l.who, l.station, l.seat.role, l.seat.reason]), [['critic', '0', 'critic', 'absent']]);
    assert.equal(recorder.holder(), 'critic', 'the watching phone reads the holder like any teammate');
    assert.equal(narrator.holder(), 'critic');
    assert.equal(recorder.locks.length, 0, 'no screen lock is asked for');
    // The next station: due at once, and the same stand-in takes it.
    for (const p of [recorder, critic, narrator]) p.at(1, true);
    await w.run(s(5));
    assert.deepEqual(w.server.log.map((l) => [l.station, l.seat.role]), [['0', 'critic'], ['1', 'critic']]);
    assert.equal(recorder.holder(), 'critic');
    assert.equal(w.server.log.filter((l) => l.who === 'recorder').length, 0);
});

test('a teammate not in the research takes no seat as heir: the next one in the research does', async () => {
    const w = world();
    const recorder = w.phone('recorder', { roles: ['recorder'] });
    const critic = w.phone('critic', { roles: ['critic'], watchOnly: true });
    const narrator = w.phone('narrator', { roles: ['narrator'] });
    for (const p of [recorder, critic, narrator]) { p.at(0, true); await w.run(s(1)); }
    await w.run(s(2));
    recorder.dies();
    await w.run(s(150));
    assert.deepEqual(w.server.log.map((l) => [l.who, l.seat.role]), [['narrator', 'narrator']]);
    assert.equal(critic.holder(), 'narrator');
    assert.equal(w.server.doc.beats.critic, undefined);
});

test('the app and the AR page enter the seat watching when the student is not in the research', () => {
    const enter = APP.slice(APP.indexOf('\n    _enterSeat(listen) {'));
    assert.match(enter.slice(0, 2500), /watchOnly: this\._collectionWithdrawn\(\)/);
    const scene = body(SCENE, '        function enterSeat() {');
    assert.match(scene, /notInResearch = !!\(window\.MARSVET_isGuestMode && window\.MARSVET_isGuestMode\(\)\)/);
    assert.match(scene, /watchOnly: notInResearch/);
});

