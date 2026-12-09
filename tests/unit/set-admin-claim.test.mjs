/**
 * scripts/set-admin-claim.mjs: the argument rules, the address lookup used
 * once for the move from the address to the claim, and the claim change
 * itself (other claims kept). The Admin SDK calls run only in the workflow.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { parseArgs, addressFromRules, nextClaims, UsageError } from '../../scripts/set-admin-claim.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('exactly one of --uid or --from-rules', () => {
    assert.deepEqual(parseArgs(['--uid', 'abcDEF123_-']), { uid: 'abcDEF123_-', fromRules: false, remove: false });
    assert.deepEqual(parseArgs(['--from-rules']), { uid: null, fromRules: true, remove: false });
    assert.deepEqual(parseArgs(['--uid', 'u1', '--remove']), { uid: 'u1', fromRules: false, remove: true });
    assert.throws(() => parseArgs([]), UsageError);
    assert.throws(() => parseArgs(['--uid', 'u1', '--from-rules']), UsageError);
    assert.throws(() => parseArgs(['--uid']), UsageError);
    assert.throws(() => parseArgs(['--uid', '--remove']), UsageError);
    assert.throws(() => parseArgs(['--from-rules', '--remove']), UsageError, 'removal names its account');
    assert.throws(() => parseArgs(['--uid', 'a b']), UsageError);
    assert.throws(() => parseArgs(['--uid', 'u1', '--force']), UsageError);
});

test('the address comes from the e-mail comparison in the rules, or nothing', () => {
    const rules = "function isDesignatedAdmin() {\n  return request.auth.token.email == 'someone@example.org' &&\n";
    assert.equal(addressFromRules(rules), 'someone@example.org');
    assert.equal(addressFromRules("return request.auth.token.get('admin', false) == true;"), null);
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
