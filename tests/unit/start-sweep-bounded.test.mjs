/**
 * An offline Start cannot hang silently before the publish: the sweep writes are bounded.
 *
 * Both kinds of supersede update now share the bounded publish batch.
 *
 * The timeout path must not show the plain "Ended the previous live session" message, which would tell the teacher a class's
 * students were locked out while its doc was still ACTIVE. The supersede block tracks whether the update landed and, when it did
 * not, shows hub.mc.session.endedPriorUnconfirmed as an error. Test 2 pins that copy; supersede-timeout-status.test.mjs covers the
 * rest.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource, fn } from './source.mjs';
import { startLesson } from './session-start.mjs';

const HUB = hubSource();

const never = () => new Promise(() => {});
const settledWithin = (p, ms) => Promise.race([
    p.then(() => 'settled', () => 'rejected'),
    new Promise((res) => setTimeout(() => res('hung'), ms)),
]);

function sweep({ update }) {
    return startLesson({ priorClass: 'A1', newClass: 'A1', update });
}

function supersede({ update }) {
    return startLesson({ update });
}

test('the same-class sweep returns when the update never settles', async () => {
    const { p, warnings } = sweep({ update: never });
    assert.equal(await settledWithin(p, 1500), 'settled',
        'Start stalled instead of reporting the unconfirmed batch');
    assert.ok(warnings.some((w) => /control write timed out/.test(w)), 'the bounded publish reports the timeout');
});

test('the supersede update returns when it never settles', async () => {
    const { p, messages } = supersede({ update: never });
    assert.equal(await settledWithin(p, 1500), 'settled');
    // The entire batch is still unconfirmed.
    assert.ok(!messages.some((m) => /Ended the previous live session/.test(m.msg)),
        'an update that never landed must not be reported as done');
    assert.ok(messages.some((m) => /Could not confirm the previous live session/.test(m.msg) && m.kind === 'error'),
        'the honest message, as an error');
});

test('both are bounded by the same budget as the publish', () => {
    const start = fn(HUB, 'startClassSession');
    assert.equal((start.match(/batch\.update\(/g) || []).length, 2);
    assert.match(start, /const published = await _sessionWrite\([\s\S]*batch\.set\([\s\S]*return batch.commit\(\)/);
    assert.match(fn(HUB, '_sessionWrite'), /hubWithTimeout\(run\(\), HUB_SAVE_TIMEOUT_MS\)/);
    assert.equal((start.match(/HUB_TEAMS_CHECK_TIMEOUT_MS\)/g) || []).length, 1, 'the teams read, on its own budget');
});

test('a sweep whose updates land is unaffected', async () => {
    const ended = [];
    const { p, warnings } = sweep({ update: async (patch) => { ended.push(patch); } });
    assert.equal(await settledWithin(p, 1500), 'settled');
    assert.deepEqual(ended, [{ state: 'ended', endedReason: 'superseded' }]);
    assert.deepEqual(warnings, []);
});
