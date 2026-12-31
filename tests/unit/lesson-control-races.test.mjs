/**
 * A confirmation and the answer to its write belong to the lesson that
 * opened the dialog. Another tab can replace it during either wait.
 * A local snapshot of a pending End can still be rolled back.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn, repoSource, loadMethod, loadUmd } from './source.mjs';

const hub = hubSource();
const dash = repoSource('ar-app/teacher-dashboard/dashboard.js');
const noop = () => {};
const { AppState } = loadUmd('ar-app/js/app-state.js');
const lesson = (id) => ({ sessionId: id, className: id, state: 'active' });

function page(surface) {
    const writes = [], cleared = [];
    let snapshot, confirm = async () => true, update = async () => {};
    const db = { runTransaction: async cb => {
        let written;
        await cb({
            get: async () => ({ exists: true, data: () => env[key] }),
            update: (ref, fields) => { written = ref.update(fields); }
        });
        await written;
    }, collection: () => ({ doc: id => ({
        update(data) { writes.push([id, data.state]); return update(); },
        onSnapshot(...args) { snapshot = args.find(arg => typeof arg === 'function'); return noop; }
    }) }) };
    const env = {
        db, SESSION_STATES: { ACTIVE: 'active', LOCKED: 'locked', ENDED: 'ended' },
        currentSession: lesson('A'), classSession: lesson('A'), sessionDocUnsub: null,
        sessionAutoLockTimer: 'clock', sessionUpdateInterval: null, _mcLastAnnouncedState: null,
        clearTimeout: id => cleared.push(id), mcUpdateSessionUI: noop, mcShowSessionMessage: noop,
        hubT: (_k, f) => f, mvConfirm: () => confirm(), _sessionWrite: async run => {
            try { await run(); return true; } catch (e) { if (e.message === 'lesson-changed') return null; throw e; }
        },
        firebase: { firestore: { FieldValue: { increment: n => n, delete: () => null } } },
        localStorage: { setItem: noop, removeItem: key => cleared.push(key) },
        _clearClassSession() { this.classSession = null; cleared.push('class'); },
        _persistLocalSessionRecord: noop, _refreshClassSessionCutoff: noop, _armSessionAutoLock: noop,
        _refreshTeamsListenerScope: noop, updateSessionLockUI: noop, _showEndSummary: noop,
        _endSummaryFor: noop, addActivityItem: noop, unsubscribers: [], _lessonTimeIsUp: () => false,
        window: { AppState }, _armAdoptedSessionClock: noop, takeNextLesson: noop
    };
    const isHub = surface === 'hub';
    if (isHub) {
        vm.runInNewContext(['watchClassSessionDoc', 'endClassSession', 'lockClassSession',
            'unlockClassSession', 'endSessionForDeletedClass'].map(name => fn(hub, name)).join('\n'), env);
    } else {
        for (const name of ['_listen', '_watchClassSessionDoc', 'endCurrentSession', 'lockCurrentSession', 'unlockCurrentSession']) {
            env[name] = loadMethod(dash, name, env);
        }
    }
    const key = isHub ? 'currentSession' : 'classSession';
    return {
        env, writes, cleared, current: () => env[key],
        change: () => { env[key] = lesson('B'); },
        onConfirm: cb => { confirm = cb; }, onUpdate: cb => { update = cb; },
        watch: () => isHub ? env.watchClassSessionDoc() : env._watchClassSessionDoc(),
        control: verb => env[verb + (isHub ? 'ClassSession' : 'CurrentSession')](),
        emit: (state, metadata) => snapshot({ id: 'A', exists: !!state, metadata, data: () => ({ state }) })
    };
}

for (const surface of ['hub', 'dashboard']) {
    for (const verb of ['end', 'lock']) {
        test(surface + ': changing lessons while confirming ' + verb + ' writes nothing', async () => {
            const p = page(surface);
            p.onConfirm(() => { p.change(); return true; });
            await p.control(verb);
            assert.deepEqual(p.writes, []);
            assert.equal(p.current().sessionId, 'B');
        });
    }
    for (const verb of ['end', 'lock', 'unlock']) {
        test(surface + ': a late ' + verb + ' acknowledgement leaves the new lesson alone', async () => {
            const p = page(surface);
            if (verb === 'unlock') p.current().state = 'locked';
            p.onUpdate(p.change);
            await p.control(verb);
            assert.equal(p.writes[0][0], 'A');
            assert.deepEqual(p.current(), lesson('B'));
            assert.deepEqual(p.cleared, []);
        });
    }
    test(surface + ': a pending or cached End cannot remove the only handle for a retry', () => {
        const p = page(surface);
        p.watch();
        p.emit('ended', { hasPendingWrites: true });
        p.emit(null, { fromCache: true });
        assert.deepEqual(p.current(), lesson('A'));
        assert.deepEqual(p.cleared, []);
        p.emit('ended', {});
        assert.equal(p.current(), null);
    });
    test(surface + ': a late snapshot cannot cancel the next lesson or its timer', () => {
        const p = page(surface);
        p.watch();
        p.change();
        p.emit('ended', {});
        assert.deepEqual(p.current(), lesson('B'));
        assert.deepEqual(p.cleared, []);
    });
    test(surface + ': a sandbox reset on another device clears the live session', () => {
        const p = page(surface);
        p.watch();
        p.emit(null, {});
        assert.equal(p.current(), null);
    });
}

test('removing a class does not clear a different lesson that started while ending it', async () => {
    const p = page('hub');
    p.onUpdate(p.change);
    assert.ok(await p.env.endSessionForDeletedClass('A'));
    assert.deepEqual(p.current(), lesson('B'));
});

for (const surface of ['hub', 'dashboard']) {
    for (const verb of ['lock', 'unlock']) {
        test(surface + ': ' + verb + ' cannot reopen a lesson ended on a second device', async () => {
            const p = page(surface);
            if (verb === 'unlock') p.current().state = 'locked';
            p.env.db.runTransaction = async cb => cb({
                get: async () => ({ exists: true, data: () => ({ state: 'ended' }) }),
                update: (ref, fields) => ref.update(fields)
            });
            await p.control(verb);
            assert.deepEqual(p.writes, []);
        });
    }
}

test('Unlock checks the pause and the deadline on each transaction attempt', async () => {
    const saved = [], paused = { ...lesson('A'), state: 'locked', lockedAt: 'one', pausedCount: 1 };
    const tryUnlock = live => AppState.changeLesson({
        collection: () => ({ doc: id => id }),
        runTransaction: run => run({
            get: () => ({ exists: true, data: () => live }),
            update: (id, fields) => saved.push([id, fields.state])
        })
    }, paused, { state: 'active' });
    await assert.rejects(tryUnlock({ ...paused, lockedAt: 'two', pausedCount: 2 }), /lesson-changed/);
    await assert.rejects(tryUnlock({ ...paused, liveStartTimeMs: Date.now() - 60000, durationMs: 10000 }), /lesson-changed/);
    await tryUnlock(paused);
    assert.deepEqual(saved, [['A', 'active']]);
});

// Fails against the unmodified tree: no pauses. Unlock removes lockedAt, so a
// page loaded afterwards could not know that the teams had been stopped.
test('Unlock leaves the pause in the lesson, in the write it makes anyway', async () => {
    const writes = [], first = { from: '2026-10-01T08:00:00.000Z', to: '2026-10-01T08:05:00.000Z' };
    const change = (live, fields) => AppState.changeLesson({
        collection: () => ({ doc: id => id }),
        runTransaction: work => work({ get: async () => ({ exists: true, data: () => live }), update: (_id, f) => writes.push(f) })
    }, live, fields);
    const paused = { ...lesson('A'), state: 'locked', lockedAt: '2026-10-01T08:10:00.000Z', pausedCount: 2, pauses: [first] };
    await change(paused, { state: 'active' });
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0].pauses[0], first);
    assert.equal(writes[0].pauses[1].from, paused.lockedAt);
    assert.ok(Date.parse(writes[0].pauses[1].to) > Date.now() - 5000);
    await change({ ...lesson('A') }, { state: 'locked', lockedAt: 'now' });
    await change(paused, { state: 'ended' });
    assert.ok(writes.slice(1).every(f => !('pauses' in f)), 'Lock and End write what they did');
});

test('a change whose answer was lost on the way is known as this page\u2019s own, and nobody else\u2019s is', async () => {
    const run = async (session, fields, between = noop) => {
        const doc = { ...session };
        await AppState.changeLesson({
            collection: () => ({ doc: id => id }),
            runTransaction: async work => {
                let sent;
                const tx = { get: async () => ({ exists: true, data: () => ({ ...doc }) }), update: (_id, f) => { sent = f; } };
                await work(tx);
                for (const [key, value] of Object.entries(sent)) value === 'gone' ? delete doc[key] : doc[key] = value;
                between(doc);
                await work(tx);
            }
        }, session, fields);
        return doc.state;
    };
    const live = lesson('A'), locked = { ...live, state: 'locked', lockedAt: 'one', pausedCount: 1 };
    assert.equal(await run(live, { state: 'locked', lockedAt: 'one', pausedCount: 1 }), 'locked');
    assert.equal(await run(locked, { state: 'active', lockedAt: 'gone' }), 'active');
    assert.equal(await run(locked, { state: 'ended', endTime: 'now' }), 'ended');

    await assert.rejects(run(live, { state: 'locked', lockedAt: 'one', pausedCount: 1 },
        doc => { doc.lockedAt = 'two'; }), /lesson-changed/, 'paused again by another page');
    await assert.rejects(run(live, { state: 'ended', endTime: 'now' },
        doc => { doc.endTime = 'later'; }), /lesson-changed/, 'ended by another page');
});

test('two open pages lock the lesson at its end, and the second one finds nothing wrong', async () => {
    const writes = [], over = { ...lesson('A'), liveStartTimeMs: Date.now() - 60000, durationMs: 10000 };
    const lock = (live, fields) => AppState.changeLesson({
        collection: () => ({ doc: id => id }),
        runTransaction: work => work({ get: async () => ({ exists: true, data: () => live }), update: (_id, f) => writes.push(f.lockedAt) })
    }, over, { state: 'locked', lockedAt: 'mine', ...fields });
    await lock({ ...over, state: 'locked', lockedAt: 'theirs', pausedCount: 1 }, { lockedReason: 'time-expired' });
    assert.deepEqual(writes, []);
    await assert.rejects(lock({ ...over, state: 'locked', lockedAt: 'theirs', pausedCount: 1 }), /lesson-changed/, 'a teacher\u2019s own Lock still asks');
    await assert.rejects(lock({ ...over, state: 'ended' }, { lockedReason: 'time-expired' }), /lesson-changed/);
});
