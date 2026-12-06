/**
 * `--force` on scripts/app-check.mjs actually takes effect.
 *
 * The ENFORCED pre-flight refused whenever the live site key was empty:
 * `if (args.set === 'ENFORCED' && !live.ok) { …; process.exit(1); }`. The
 * `--force` branch that follows it — the one that prints "enforcing with NO
 * live site key. Expect total outage." — could never run, because the
 * refusal had already exited. Yet the header, the HELP text, the refusal's
 * own last line ("--force overrides this") and docs/APPCHECK.md all
 * described an override. Observed by slicing the guard block out of the
 * script, running it with args={set:'ENFORCED', force:true} and
 * live={ok:false}: process.exit(1), no warning.
 *
 * The existing pin ("--force is available but says what it is doing") only
 * asserted the warning STRING was present in the source, so it passed with
 * the branch dead. The tests below execute the block instead.
 *
 * Fixed by adding `&& !args.force` to the refusal. NOT changed: the refusal
 * itself, the rollout advice it prints, and that OFF / UNENFORCED are never
 * gated (app-check-enforcement-guard.test.mjs).
 *
 * Fails against the unmodified tree: case 1 (1 of 4).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readFileSync(resolve(repo, 'scripts/app-check.mjs'), 'utf8');

/** The guard block, from its banner to the apply banner. */
function guardBlock() {
    const at = SRC.indexOf('// ── the guard');
    const end = SRC.indexOf('// ── apply', at);
    assert.ok(at !== -1 && end > at, 'the guard block could not be delimited');
    return SRC.slice(at, end);
}

/** Run the guard with fakes; report whether it exited and what it warned. */
function runGuard(args, live) {
    const warns = [];
    const errors = [];
    let exitCode = null;
    const fn = new Function('args', 'live', 'console', 'process', guardBlock());
    try {
        fn(args, live,
            { warn: (m) => warns.push(String(m)), error: (m) => errors.push(String(m)), log() {} },
            { exit(code) { exitCode = code; throw new Error(`exit ${code}`); } });
    } catch (e) {
        if (!/^exit \d/.test(e.message)) throw e;
    }
    return {
        exitCode,
        warned: warns.some((w) => /--force: enforcing with NO live site key/.test(w)),
        refused: errors.some((m) => /REFUSING to enable enforcement/.test(m)),
    };
}

const NO_KEY = { ok: false, why: 'the served firebase-config.js has an EMPTY site key' };

test('case 1: --force gets past the refusal and says so out loud', () => {
    const r = runGuard({ set: 'ENFORCED', force: true }, NO_KEY);
    assert.equal(r.exitCode, null, '--force was refused by the message that names --force as the override');
    assert.equal(r.warned, true, 'the escape hatch must not be silent');
});

test('case 2: without --force the refusal still exits 1', () => {
    const r = runGuard({ set: 'ENFORCED', force: false }, NO_KEY);
    assert.equal(r.exitCode, 1);
    assert.equal(r.refused, true);
    assert.equal(r.warned, false);
});

test('case 3: --force changes nothing when nothing is being refused', () => {
    for (const set of ['OFF', 'UNENFORCED']) {
        const r = runGuard({ set, force: true }, NO_KEY);
        assert.equal(r.exitCode, null, `${set} must never be gated`);
        assert.equal(r.warned, false, `${set} is not an enforce, so no outage warning`);
    }
    const live = runGuard({ set: 'ENFORCED', force: true }, { ok: true, key: 'abc' });
    assert.equal(live.exitCode, null);
    assert.equal(live.warned, false, 'a configured live key needs no override');
});

test('case 4: the refusal still tells the operator the override exists', () => {
    assert.match(guardBlock(), /--force overrides this\. It is the wrong answer during a live session\./);
});
