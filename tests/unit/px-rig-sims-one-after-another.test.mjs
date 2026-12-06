/**
 * The PX rig starts each slot's simulated class one after the other.
 *
 * What was wrong: tests/px-rig.mjs started `px-sim run` for PX01 and PX02 at
 * the same moment. Each publishes a fresh Demo session as
 * classSessions/session_<ms> (px-fixtures demoSessionDoc, the hub's own id
 * shape), so two simulators that published in the same millisecond wrote the
 * same document: both slots shared one Demo lesson, PX01's T3 ended it, and
 * PX02's T3 then found no live Demo session.
 *
 * How it was seen: a PX rig run on 2 Dec 2026 failed PX02 with "one live
 * Demo session before T3"; its log showed "[PX01] fresh Demo session
 * session_1796241307916" and "[PX02] fresh Demo session
 * session_1796241307916". An earlier run that day had shared an id too, and
 * a later one missed by one millisecond (…393009, …393010).
 *
 * The fix: the rig waits for one simulator's first tick, after its session is
 * written, before it starts the next, so each slot's session has its own id.
 * The id keeps the hub's shape.
 *
 * Fails against the unmodified tree: 1 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const RIG = readFileSync(resolve(repo, 'tests/px-rig.mjs'), 'utf8');
const fx = await import(pathToFileURL(resolve(repo, 'scripts/px-fixtures.mjs')).href);

test('two sessions published in the same millisecond would share one id', () => {
    const at = Date.UTC(2026, 11, 2, 19, 55);
    assert.equal(fx.demoSessionDoc({ uid: 'u1' }, at, 'AAAA').sessionId, `session_${at}`);
    assert.equal(fx.demoSessionDoc({ uid: 'u1' }, at, 'AAAA').sessionId, fx.demoSessionDoc({ uid: 'u2' }, at, 'BBBB').sessionId);
});

test('the rig starts the next simulator only after the one before has ticked', async () => {
    // The rig's own statement that starts the simulators, run with a stand-in
    // startSim that records when each one starts and when its first tick comes.
    const line = RIG.split('\n').map((l) => l.trim())
        .find((l) => /startSim\(account, sims\)/.test(l) && !/^(async )?function startSim/.test(l));
    assert.ok(line, 'the rig starts its simulators with startSim(account, sims)');
    const order = [];
    const ctx = {
        ACCOUNTS: ['PX01', 'PX02'],
        sims: [],
        order,
        startSim: (account) => {
            order.push('start ' + account);
            return new Promise((ok) => setTimeout(() => { order.push('tick 0 ' + account); ok(); }, 5));
        },
        setTimeout,
    };
    vm.createContext(ctx);
    await vm.runInContext(`(async () => { ${line} })()`, ctx);
    assert.deepEqual(Array.from(order), ['start PX01', 'tick 0 PX01', 'start PX02', 'tick 0 PX02']);
});
