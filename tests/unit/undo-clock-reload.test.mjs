/**
 * The first snapshot on a teammate's phone can show a fresh submission.
 * A fast clock must not cut off the whole team's Undo. Both the close-tab
 * rescue and the strip schedule a commit, so exercise them together.
 *
 * Fails against the unmodified tree: 4 of 6.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod, loadUmd } from './source.mjs';

const src = appSource();
const stamp = 1000000000;

function phone(skew) {
    let time = stamp + skew;
    const saved = new Map();
    const localStorage = {
        getItem: k => saved.get(k), setItem: (k, v) => saved.set(k, v),
        removeItem: k => saved.delete(k)
    };
    const Date = { now: () => time };
    return {
        advance(ms) { time += ms; },
        load({ live = false, version = 1 } = {}) {
            const commits = [], timers = [];
            let strip;
            const window = loadUmd('ar-app/js/session-lock.js', {
                localStorage, Date, document: { addEventListener() {} },
                MarsStates: { renderUndoStrip: opts => { strip = opts; return {}; } }
            });
            const app = {
                currentRole: 'navigator', studentId: 'S2',
                _pendingDocIsForCurrentLocation: () => true,
                _showPendingSubmission: p => p.renderStrip(),
                _onPendingSubmissionAppeared: loadMethod(src, '_onPendingSubmissionAppeared', {
                    window, Date, setTimeout: (callback, delay) => timers.push(delay)
                })
            };
            const pending = { status: 'pending', version, recorderStudentId: 'S1',
                recordedAt: { toMillis: () => stamp }, pendingUntilMs: stamp + 30000 };
            const doc = { id: 'report', data: () => pending };
            const lock = window.SessionLock;
            const query = { where: () => query, onSnapshot(next) {
                if (live) next({ docChanges: () => [] });
                next({ docChanges: () => [{ type: 'added', doc }] });
                return () => {};
            } };
            lock.db = { collection: () => query };
            lock.commitSubmission = async (id, v) => commits.push([id, v]);
            lock.initPendingSubmissionsListener({ teamId: 'A', studentId: app.studentId,
                callbacks: { onPending: (...args) => app._onPendingSubmissionAppeared(...args) } });
            return { commits, until: strip.pendingUntil - time, delay: timers[0] };
        }
    };
}

for (const skew of [180000, -180000]) {
    test('a phone ' + skew + ' ms out resumes the original version’s remaining time', () => {
        const device = phone(skew);
        assert.equal(device.load({ live: true }).until, 30000);
        device.advance(8000);
        assert.deepEqual(device.load(), { commits: [], until: 22000, delay: 22300 });
    });
}

test('a late teammate with a fast phone cannot close a fresh report on first sight', () => {
    const result = phone(180000).load();
    assert.deepEqual(result.commits, []);
    assert.ok(result.until > 0 && result.until <= 30000);
    assert.equal(result.delay, result.until + 300);
});

test('a clock correction between pages cannot close a fresh report either', () => {
    const device = phone(0);
    device.load({ live: true });
    device.advance(180000);
    assert.deepEqual(device.load().commits, []);
});

test('a replacement gets a full window even on the same station', () => {
    const device = phone(0);
    device.load({ live: true });
    device.advance(14000);
    assert.equal(device.load({ live: true, version: 2 }).until, 30000);
});

test('a report abandoned last week is still rescued immediately', () => {
    const device = phone(-180000);
    device.advance(7 * 86400000);
    assert.deepEqual(device.load().commits, [['report', 1]]);
});
