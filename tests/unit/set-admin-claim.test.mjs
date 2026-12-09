/**
 * scripts/set-admin-claim.mjs: the argument rules (a uid always; the address
 * lookup of the move from the address to the claim is refused, since the
 * rules name no address now), and the claim change itself (other claims
 * kept). The Admin SDK calls run only in the workflow.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import * as script from '../../scripts/set-admin-claim.mjs';

const { parseArgs, nextClaims, UsageError } = script;

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('the account is always named by --uid', () => {
    assert.deepEqual(parseArgs(['--uid', 'abcDEF123_-']), { uid: 'abcDEF123_-', remove: false });
    assert.deepEqual(parseArgs(['--uid', 'u1', '--remove']), { uid: 'u1', remove: true });
    assert.throws(() => parseArgs([]), UsageError);
    assert.throws(() => parseArgs(['--remove']), UsageError, 'removal names its account');
    assert.throws(() => parseArgs(['--uid']), UsageError);
    assert.throws(() => parseArgs(['--uid', '--remove']), UsageError);
    assert.throws(() => parseArgs(['--uid', 'a b']), UsageError);
    assert.throws(() => parseArgs(['--uid', 'u1', '--force']), UsageError);
});

test('--from-rules is refused with the way forward, since the rules name no address', () => {
    for (const argv of [['--from-rules'], ['--uid', 'u1', '--from-rules'], ['--from-rules', '--remove']]) {
        assert.throws(() => parseArgs(argv),
            (e) => e instanceof UsageError && /no longer offered/.test(e.message) && /--uid <uid>/.test(e.message),
            argv.join(' '));
    }
    assert.equal(script.addressFromRules, undefined, 'nothing looks for an address any more');
    const src = readFileSync(resolve(repo, 'scripts', 'set-admin-claim.mjs'), 'utf8');
    assert.doesNotMatch(src, /firestore\.rules['"]/, 'the script does not read the rules');
    assert.doesNotMatch(src, /getUserByEmail/, 'an account is found by uid only');
    const rules = readFileSync(resolve(repo, 'firestore.rules'), 'utf8');
    assert.doesNotMatch(rules, /request\.auth\.token\.email == '/, 'the rules compare no e-mail with a literal');
});

test('granting adds admin, removing drops it, other claims stay', () => {
    assert.deepEqual(nextClaims(undefined, false), { admin: true });
    assert.deepEqual(nextClaims({ role: 'x' }, false), { role: 'x', admin: true });
    assert.deepEqual(nextClaims({ role: 'x', admin: true }, true), { role: 'x' });
    assert.deepEqual(nextClaims(null, true), {});
});

test('the script prints no address or uid', () => {
    const src = readFileSync(resolve(repo, 'scripts', 'set-admin-claim.mjs'), 'utf8');
    for (const line of src.split('\n').filter((l) => /console\.(log|error|warn)/.test(l))) {
        assert.doesNotMatch(line, /\$\{(address|user\.uid|args\.uid|user\.email)/, line.trim());
    }
});

test('the workflow passes its inputs through env and calls the script', () => {
    const wf = yaml.load(readFileSync(resolve(repo, '.github', 'workflows', 'admin-claim.yml'), 'utf8'));
    const step = wf.jobs.claim.steps.find((s) => s.name === 'Grant or remove the claim');
    assert.equal(step.env.CLAIM_UID, '${{ inputs.uid }}');
    assert.equal(step.env.CLAIM_REMOVE, '${{ inputs.remove }}');
    assert.match(step.run, /node scripts\/set-admin-claim\.mjs "\$@"/);
    assert.doesNotMatch(step.run, /\$\{\{/);
});

test('the workflow needs a uid: no run grants the claim to a default account', () => {
    const wf = yaml.load(readFileSync(resolve(repo, '.github', 'workflows', 'admin-claim.yml'), 'utf8'));
    const uid = wf.on.workflow_dispatch.inputs.uid;
    assert.equal(uid.required, true);
    assert.equal(uid.default, undefined);
    const step = wf.jobs.claim.steps.find((s) => s.name === 'Grant or remove the claim');
    assert.match(step.run, /if \[ -z "\$CLAIM_UID" \]; then echo "refusing: [^"]*"; exit 2; fi/);
    assert.match(step.run, /set -- --uid "\$CLAIM_UID"/);
    assert.doesNotMatch(step.run, /--from-rules/);
});
