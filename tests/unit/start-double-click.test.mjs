import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadCards } from './page-cards.mjs';
import { hubSource, fn } from './source.mjs';

const HUB = hubSource();

test('the second click of a double-click leaves the in-page confirm open', async () => {
    const { mvConfirm, opener, card } = loadCards();
    const p = mvConfirm('Start the new session?', { okText: 'End it and start', danger: true });
    const question = card();
    assert.ok(opener.hasAttribute('inert'));
    question.fire('click', { detail: 2 });
    assert.equal(card(), question);
    question.querySelector('[data-act="cancel"]').fire('click');
    assert.equal(await p, false);
});

test('a deliberate Cancel still dismisses the card safely', async () => {
    const { mvConfirm, card } = loadCards();
    const p = mvConfirm('Delete the class?', { okText: 'Delete', danger: true });
    const question = card();
    question.querySelector('[data-act="cancel"]').fire('click');
    assert.equal(await p, false);
    assert.ok(!question.isConnected);
});

function liftStart(startClassSession) {
    const calls = [];
    const src = 'let _mcStartInFlight = false;\n' + fn(HUB, 'mcStartClassSession')
        + '\nreturn mcStartClassSession;';
    const document = { getElementById: (id) => ({ value: id === 'mc-session-scenario-select' ? 'tourism-04' : '45' }) };
    // eslint-disable-next-line no-new-func
    const start = new Function('window', 'AppState', 'document', 'hubT', 'mcShowSessionMessage', 'startClassSession', src)(
        { AppState: { getSelectedClassName: () => 'Tourism 2B' } }, { getSelectedClassName: () => 'Tourism 2B' },
        document, (_k, fb) => fb, () => {}, (opts) => { calls.push(opts); return startClassSession(opts); });
    return { start, calls };
}

test('a double-click starts the session once, and Start works again once the run settles', async () => {
    let release;
    const pending = new Promise((r) => { release = r; });
    const { start, calls } = liftStart(() => pending);
    start();
    start();   // the double-click's second click, before the first run's awaits return
    assert.equal(calls.length, 1, 'the second click ran startClassSession again');
    release();
    await pending;
    await new Promise((r) => setTimeout(r, 0));
    start();
    assert.equal(calls.length, 2, 'the next lesson must still be startable');
    assert.deepEqual(calls[0], { className: 'Tourism 2B', scenarioId: 'tourism-04', autoLockMinutes: '45' });
});
