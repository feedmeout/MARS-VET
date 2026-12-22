/**
 * The "Needs attention" rail follows the lesson at once.
 *
 * The rail looks at the lesson on its own tick (attention-queue.js
 * POLL_INTERVAL_MS). Without a push from the hub, a card of the lesson that ended
 * stays beside the new one until the next tick, with a button that sends a hint to
 * a team of the other class. mcUpdateSessionUI runs on every change of the lesson
 * and on the hub's own tick, so the rail is refreshed only when the lesson or its
 * state is another one than before.
 *
 * Sign-in is attention-rail-sees-recovered-session.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn } from './source.mjs';

const HUB = hubSource();

test('the rail is refreshed when a lesson starts, locks, ends or gives way to another, and not on a tick', () => {
    let refreshed = 0;
    const noop = () => {};
    const ctx = {
        AttentionQueue: { refresh() { refreshed++; } }, mcSyncAttnRail: noop, console: { warn: noop },
        document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
        mcTabChosen: true, mcActiveSubtab: 'session',
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(`var currentSession = null; ${HUB.match(/let mcAttnLesson = '';/)[0].replace('let', 'var')}
        ${fn(HUB, 'mcRefreshAttnRail')}\n${fn(HUB, 'mcUpdateSessionUI')}`, ctx);
    const after = (session) => {
        ctx.currentSession = session;
        const before = refreshed;
        ctx.mcUpdateSessionUI();
        return refreshed - before;
    };
    const lesson = (sessionId, state) => ({ sessionId, state });
    assert.equal(after(null), 0, 'no lesson, nothing new');
    assert.equal(after(lesson('one', 'active')), 1, 'a lesson starts');
    assert.equal(after(lesson('one', 'active')), 0, 'a tick');
    assert.equal(after(lesson('one', 'locked')), 1, 'it locks');
    assert.equal(after(lesson('two', 'active')), 1, 'another class’s lesson takes its place');
    assert.equal(after(null), 1, 'it ends');
    ctx.AttentionQueue = { refresh() { throw new Error('not ready'); } };
    assert.doesNotThrow(() => after(lesson('three', 'active')), 'the lesson’s own box is drawn whatever the rail does');
});
