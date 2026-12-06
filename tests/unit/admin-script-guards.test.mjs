/**
 * scripts/project-guard.mjs: which Firebase project an admin script acts on.
 *
 * The destructive scripts fell back to `ar-vet`, the live project, when none
 * was named, a `--project` could disagree with the key in use, and a bare
 * `--confirm` (from shell history, say) deleted for real. Pinned here:
 *   - the project is named every time (--project or FIREBASE_PROJECT_ID);
 *   - the key's project_id must be that project;
 *   - a live run repeats the project as --confirm=<id>;
 *   - every destructive script goes through the guard and none keeps a default;
 *   - purge-auth-accounts never deletes a teacher's account.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const G = await import(pathToFileURL(resolve(repo, 'scripts/project-guard.mjs')).href);

test('the project is named every time: no default', () => {
    assert.throws(() => G.namedProject([], {}), G.GuardError);
    assert.throws(() => G.namedProject(['--project'], {}), G.GuardError, 'a flag with no value');
    assert.equal(G.namedProject(['--project', 'ar-vet-px'], {}), 'ar-vet-px');
    assert.equal(G.namedProject(['--project=ar-vet'], {}), 'ar-vet');
    assert.equal(G.namedProject([], { FIREBASE_PROJECT_ID: 'demo-test' }), 'demo-test');
    assert.equal(G.namedProject(['--project=ar-vet-px'], { FIREBASE_PROJECT_ID: 'ar-vet' }), 'ar-vet-px', 'the flag wins');
    assert.throws(() => G.namedProject(['--project=Not A Project'], {}), G.GuardError);
});

test('the key must belong to the named project', () => {
    const key = (id) => () => JSON.stringify({ project_id: id });
    assert.equal(G.checkKey('/k.json', 'ar-vet-px', key('ar-vet-px')).project_id, 'ar-vet-px');
    assert.throws(() => G.checkKey('/k.json', 'ar-vet-px', key('ar-vet')), /belongs to project "ar-vet", not "ar-vet-px"/);
    assert.throws(() => G.checkKey(null, 'ar-vet'), /No service-account key/);
    assert.throws(() => G.checkKey('/k.json', 'ar-vet', () => 'not json'), /Could not read/);
});

test('with no key file a script signs in through gcloud; a key must still match', () => {
    // 2026-11-19: CI went keyless and the service account's keys were to be
    // retired, so the scripts run without one: gcloud's application-default
    // credentials (best as the deploy account by impersonation) name no
    // project, so --project is the target, and --confirm=<id> still guards a
    // live run. Every one of these used to refuse without a key file.
    assert.deepEqual(G.adminCredential(null, 'ar-vet'), { kind: 'adc' });
    assert.deepEqual(G.adminCredential('', 'ar-vet'), { kind: 'adc' });
    const file = (json) => () => JSON.stringify(json);
    const key = G.adminCredential('/k.json', 'ar-vet', file({ type: 'service_account', project_id: 'ar-vet' }));
    assert.equal(key.kind, 'key');
    assert.equal(key.serviceAccount.project_id, 'ar-vet');
    assert.throws(() => G.adminCredential('/k.json', 'ar-vet', file({ type: 'service_account', project_id: 'ar-vet-px' })),
        /belongs to project "ar-vet-px", not "ar-vet"/);
    // An application-default file in GOOGLE_APPLICATION_CREDENTIALS is used as it is.
    for (const type of ['authorized_user', 'impersonated_service_account', 'external_account']) {
        assert.deepEqual(G.adminCredential('/adc.json', 'ar-vet', file({ type })), { kind: 'adc' }, type);
    }
    assert.throws(() => G.adminCredential('/x.json', 'ar-vet', file({ type: 'something_else' })), /not a Google credentials file/);
    assert.throws(() => G.adminCredential('/x.json', 'ar-vet', () => 'not json'), /Could not read/);
    // The log line names the mode, never the credential.
    assert.match(G.describeCredential({ kind: 'adc' }, 'ar-vet'), /without a key/);
    assert.doesNotMatch(G.describeCredential({ kind: 'key', serviceAccount: { private_key: 'SECRET' } }, 'ar-vet'), /SECRET/);
});

test('a live run repeats the project; a bare --confirm is refused', () => {
    assert.equal(G.confirmedLive([], 'ar-vet'), false, 'no --confirm is a dry run');
    assert.equal(G.confirmedLive(['--confirm=ar-vet'], 'ar-vet'), true);
    assert.throws(() => G.confirmedLive(['--confirm'], 'ar-vet'), /--confirm=ar-vet/);
    assert.throws(() => G.confirmedLive(['--confirm=ar-vet-px'], 'ar-vet'), /you confirmed "ar-vet-px"/);
});

test('every destructive script goes through the guard and keeps no default project', () => {
    for (const rel of ['scripts/wipe-firebase.mjs', 'scripts/wipe-firestore.mjs', 'scripts/purge-auth-accounts.mjs',
        'scripts/repair-pseudonym-ids.mjs', 'scripts/set-teacher-pin.mjs']) {
        const src = read(rel);
        assert.match(src, /from '\.\/project-guard\.mjs'/, rel);
        assert.match(src, /namedProject\(/, rel);
        assert.match(src, /adminCredential\(/, rel);
        assert.doesNotMatch(src, /must point to a service-account JSON keyfile/, `${rel} still requires a key file`);
        assert.doesNotMatch(src, /:\s*'ar-vet'\s*;|\|\|\s*'ar-vet'/, `${rel} falls back to the live project`);
    }
});

test('wipe-firebase refuses a run that names no project, before touching anything', () => {
    const run = spawnSync(process.execPath, [resolve(repo, 'scripts/wipe-firebase.mjs'), '--auth', '--confirm'], {
        encoding: 'utf8', env: { PATH: process.env.PATH },
    });
    // firebase-admin may be missing here; either way nothing ran against a project.
    assert.notEqual(run.status, 0);
    assert.doesNotMatch(run.stdout, /LIVE WIPE/);
});

test('purge-auth-accounts never deletes a teacher\'s account', () => {
    const src = read('scripts/purge-auth-accounts.mjs');
    const at = src.indexOf("const teacherUids = new Set();");
    assert.notEqual(at, -1);
    const del = src.indexOf('auth.deleteUser(');
    assert.ok(at < del, 'teacher accounts are filtered out before any delete');
    assert.match(src, /db\.collection\('teachers'\)\.doc\(t\.uid\)\.get\(\)\)\.exists/);
    assert.match(src, /targets = targets\.filter\(\(t\) => !teacherUids\.has\(t\.uid\)\)/);
});
