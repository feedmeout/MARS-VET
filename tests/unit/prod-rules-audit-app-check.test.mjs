/**
 * The production rules audit once App Check is enforced for Cloud Firestore.
 *
 * The audit probes production with requests that carry no App Check token.
 * With enforcement on, App Check refuses all of them before the rules run, so
 * the old classification would report every public collection as MISMATCH and
 * turn the rules workflow red after every merge. These tests pin the new
 * behaviour: public-and-denied becomes "not checkable from outside", a
 * readable collection the rules close is still a LEAK, and the deploy is
 * checked against the released ruleset instead. No network: fetch is faked.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    classify, googleAccessToken, appCheckEnforcement, releasedRulesSource, sameRules,
} from '../audit-production-rules.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(resolve(here, '..', 'audit-production-rules.mjs'), 'utf8');

const intended = [
    { name: 'pub', isPublic: true, conditions: ['true'] },
    { name: 'priv', isPublic: false, conditions: ['isTeacher()'] },
    { name: 'priv2', isPublic: false, conditions: ['isTeacher()'] },
];
const denied = { state: 'denied', status: 'PERMISSION_DENIED' };
const readable = { state: 'readable', docs: 1 };

test('enforced: a public collection that is denied is not checkable, not a mismatch', () => {
    const r = classify(intended, new Map([['pub', denied], ['priv', denied], ['priv2', denied]]),
        { appCheckEnforced: true });
    assert.deepEqual(r.overtight, []);
    assert.deepEqual(r.notCheckable.map((n) => n.name), ['pub']);
    assert.deepEqual(r.leaks, []);
    assert.equal(r.ok, 2);
});

test('enforced: a collection the rules close that comes back readable is still a leak', () => {
    const r = classify(intended, new Map([['pub', denied], ['priv', readable], ['priv2', denied]]),
        { appCheckEnforced: true });
    assert.deepEqual(r.leaks.map((l) => l.name), ['priv']);
});

test('enforced: a known-exposed collection that is denied is not a stale waiver', () => {
    const known = new Map([['priv', 'why it cannot be closed by rule']]);
    const r = classify(intended, new Map([['pub', denied], ['priv', denied], ['priv2', denied]]),
        { appCheckEnforced: true, knownExposed: known });
    assert.deepEqual(r.staleWaiver, []);
    assert.deepEqual(r.notCheckable.map((n) => n.name).sort(), ['priv', 'pub']);
});

test('not enforced: the old verdicts are unchanged', () => {
    const r = classify(intended, new Map([['pub', denied], ['priv', readable], ['priv2', denied]]));
    assert.deepEqual(r.overtight.map((o) => o.name), ['pub'], 'a denied public collection is still MISMATCH');
    assert.deepEqual(r.leaks.map((l) => l.name), ['priv']);
    assert.deepEqual(r.notCheckable, []);
    const known = new Map([['priv2', 'x']]);
    const s = classify(intended, new Map([['pub', readable], ['priv', denied], ['priv2', denied]]),
        { knownExposed: known });
    assert.deepEqual(s.staleWaiver.map((w) => w.name), ['priv2']);
});

test('unreachable stays unreachable either way', () => {
    const r = classify(intended, new Map([['pub', { state: 'unreachable', why: 'x' }]]),
        { appCheckEnforced: true });
    assert.deepEqual(r.unreachable.map((u) => u.name), ['pub']);
});

// ---------------------------------------------------------------------------
// Credentials: keyless only, faked fetch.
// ---------------------------------------------------------------------------

function fakeFetch(routes) {
    const calls = [];
    const fn = async (url, opts = {}) => {
        calls.push({ url: String(url), opts });
        const hit = routes.find(([m]) => String(url).startsWith(m));
        if (!hit) return { ok: false, status: 404, json: async () => ({}) };
        const body = typeof hit[1] === 'function' ? hit[1](opts) : hit[1];
        return { ok: true, status: 200, json: async () => body };
    };
    fn.calls = calls;
    return fn;
}
const files = (cred) => ({ readFile: () => JSON.stringify(cred), exists: () => true,
    env: { GOOGLE_APPLICATION_CREDENTIALS: '/x/cred.json' } });

test('the CI external_account file is exchanged keylessly for the service account', async () => {
    const cred = {
        type: 'external_account', audience: '//iam.googleapis.com/projects/1/x',
        subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
        token_url: 'https://sts.googleapis.com/v1/token',
        service_account_impersonation_url: 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/sa@p.iam.gserviceaccount.com:generateAccessToken',
        credential_source: { url: 'https://oidc.example/token', headers: { Authorization: 'Bearer runner' },
            format: { type: 'json', subject_token_field_name: 'value' } },
    };
    const f = fakeFetch([
        ['https://oidc.example/token', { value: 'oidc-jwt' }],
        ['https://sts.googleapis.com/v1/token', { access_token: 'federated' }],
        ['https://iamcredentials.googleapis.com/', { accessToken: 'sa-token' }],
    ]);
    const auth = await googleAccessToken({ ...files(cred), fetchImpl: f });
    assert.equal(auth.token, 'sa-token');
    assert.match(auth.via, /sa@p\.iam\.gserviceaccount\.com/);
    assert.equal(f.calls[0].opts.headers.Authorization, 'Bearer runner');
    assert.equal(JSON.parse(f.calls[1].opts.body).subjectToken, 'oidc-jwt');
    assert.equal(f.calls[2].opts.headers.Authorization, 'Bearer federated');
});

test('gcloud application-default sign-in, plain and impersonating, both work', async () => {
    const user = { type: 'authorized_user', client_id: 'c', client_secret: 's', refresh_token: 'r' };
    const f1 = fakeFetch([['https://oauth2.googleapis.com/token', { access_token: 'user-token' }]]);
    const a1 = await googleAccessToken({ ...files(user), fetchImpl: f1 });
    assert.equal(a1.token, 'user-token');
    assert.ok(a1.quotaProject, 'user credentials need a quota project');

    const imp = { type: 'impersonated_service_account', source_credentials: user, delegates: [],
        service_account_impersonation_url: 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/sa@p.iam.gserviceaccount.com:generateAccessToken' };
    const f2 = fakeFetch([
        ['https://oauth2.googleapis.com/token', { access_token: 'user-token' }],
        ['https://iamcredentials.googleapis.com/', { accessToken: 'sa-token' }],
    ]);
    const a2 = await googleAccessToken({ ...files(imp), fetchImpl: f2 });
    assert.equal(a2.token, 'sa-token');
    assert.equal(f2.calls[1].opts.headers.Authorization, 'Bearer user-token');
});

test('no credentials means null, and a key file is refused', async () => {
    assert.equal(await googleAccessToken({ env: {}, exists: () => false }), null);
    await assert.rejects(googleAccessToken({ ...files({ type: 'service_account', private_key: 'x' }),
        fetchImpl: fakeFetch([]) }), /without key files/);
});

test('the App Check mode and the released ruleset are read from the right APIs', async () => {
    const auth = { token: 't', quotaProject: null };
    const f = fakeFetch([
        ['https://firebaseappcheck.googleapis.com/v1/projects/p/services/firestore.googleapis.com', { enforcementMode: 'ENFORCED' }],
        ['https://firebaserules.googleapis.com/v1/projects/p/releases/cloud.firestore', { rulesetName: 'projects/p/rulesets/abc' }],
        ['https://firebaserules.googleapis.com/v1/projects/p/rulesets/abc', { source: { files: [{ name: 'firestore.rules', content: 'rules_version = "2";' }] } }],
    ]);
    assert.equal(await appCheckEnforcement(auth, { fetchImpl: f, project: 'p' }), 'ENFORCED');
    assert.equal(await releasedRulesSource(auth, { fetchImpl: f, project: 'p' }), 'rules_version = "2";');
    assert.equal(f.calls[0].opts.headers.Authorization, 'Bearer t');
});

test('the ruleset comparison ignores line endings and trailing spaces, nothing else', () => {
    assert.ok(sameRules('a {\r\n  b;  \r\n}\r\n', 'a {\n  b;\n}'));
    assert.ok(!sameRules('allow read: if false;', 'allow read: if true;'));
});

// ---------------------------------------------------------------------------
// What must not change.
// ---------------------------------------------------------------------------

test('the probes still carry no token and the audit holds no App Check secret', () => {
    const at = SRC.indexOf('async function probeOnce');
    const body = SRC.slice(at, SRC.indexOf('\n}', at));
    assert.match(body, /res = await fetch\(url\);/, 'a probe must go out exactly as a stranger would send it');
    assert.doesNotMatch(SRC, /X-Firebase-AppCheck/i, 'no App Check token may be attached');
    assert.doesNotMatch(SRC, /APP_CHECK_DEBUG|debugToken|process\.env\.\w*TOKEN/i, 'no debug token');
});

test('with enforcement on, the run still fails when the ruleset cannot be verified or differs', () => {
    const at = SRC.indexOf('if (enforced) {');
    assert.notEqual(at, -1);
    const block = SRC.slice(at, SRC.indexOf('\n    }\n', at));
    assert.match(block, /releasedRulesSource/);
    assert.equal((block.match(/failed = true;/g) || []).length, 2, 'both DIFFERS and UNVERIFIED must fail');
});
