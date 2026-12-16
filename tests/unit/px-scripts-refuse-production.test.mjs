/**
 * The PX sandbox scripts (scripts/px-*.mjs) write with the Admin SDK, which
 * bypasses firestore.rules entirely. The only thing between them and the
 * research project is the target guard in scripts/px-lib.mjs, so it is
 * pinned here from three sides.
 *
 * 1. resolveTarget, the pure decision: an allowlist of exactly two targets
 *    (loopback emulators under a demo- project, or ar-vet-px) and a
 *    refusal for everything else, the research project first of all.
 * 2. checkCredentials: a key for any project but the target is refused, so
 *    a research key cannot be used under the sandbox's name.
 * 3. Each entry script, spawned for real with FIREBASE_PROJECT_ID=ar-vet and
 *    no emulator variables, exits 2 without importing firebase-admin. A
 *    module-resolution hook records every firebase-admin specifier the child
 *    asks for; a control child proves the hook sees one when it is imported.
 *
 * Plus the static shape: no px script defaults a project to ar-vet, and
 * firebase-admin appears only behind px-lib's dynamic import.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, existsSync, rmSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const scriptsDir = resolve(repo, 'scripts');
const LIB_SRC = readFileSync(resolve(scriptsDir, 'px-lib.mjs'), 'utf8');
const PX_FILES = readdirSync(scriptsDir).filter((f) => /^px-.*\.mjs$/.test(f)).sort();
const ENTRY = [
    ['px-provision.mjs', ['--count', '1']],
    ['px-provision.mjs', ['--init-sandbox']],
    ['px-reset.mjs', ['--account', 'PX01', '--confirm']],
    ['px-teardown.mjs', ['--confirm']],
    ...['seed', 'run', 'cue', 'uncue', 'restart', 'stop', 'reset']
        .map((sub) => ['px-sim.mjs', [sub, '--account', 'PX01']]),
];

const lib = await import(pathToFileURL(resolve(scriptsDir, 'px-lib.mjs')).href);
const { resolveTarget, checkCredentials } = lib;

const EMU = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' };

test('the research project is refused by name, in every mode', () => {
    for (const env of [
        { FIREBASE_PROJECT_ID: 'ar-vet' },
        { FIREBASE_PROJECT_ID: 'ar-vet', GOOGLE_APPLICATION_CREDENTIALS: '/k.json' },
        { ...EMU, FIREBASE_PROJECT_ID: 'ar-vet' },
    ]) {
        const r = resolveTarget(env);
        assert.equal(r.ok, false, JSON.stringify(env));
        assert.match(r.reason, /never targets the research project/);
    }
});

test('no project, or any real project but ar-vet-px, is refused', () => {
    for (const env of [
        {},
        { GOOGLE_APPLICATION_CREDENTIALS: '/k.json' },
        { FIREBASE_PROJECT_ID: 'ar-vet-px-2', GOOGLE_APPLICATION_CREDENTIALS: '/k.json' },
        { FIREBASE_PROJECT_ID: 'AR-VET-PX', GOOGLE_APPLICATION_CREDENTIALS: '/k.json' },
        { FIREBASE_PROJECT_ID: 'demo-ar-vet-px', GOOGLE_APPLICATION_CREDENTIALS: '/k.json' },
        { FIREBASE_PROJECT_ID: 'ar-vet-px-2' },
    ]) {
        assert.equal(resolveTarget(env).ok, false, JSON.stringify(env));
    }
});

test('the sandbox needs exactly ar-vet-px, with or without a credentials file', () => {
    const r = resolveTarget({ FIREBASE_PROJECT_ID: 'ar-vet-px' });
    assert.equal(r.ok, true);
    assert.equal(r.mode, 'sandbox');
    assert.equal(r.projectId, 'ar-vet-px');
    assert.equal(r.credentialsPath, null);
    assert.deepEqual(resolveTarget({ FIREBASE_PROJECT_ID: 'ar-vet-px', GOOGLE_APPLICATION_CREDENTIALS: '/k.json' }),
        { ...r, credentialsPath: '/k.json' });
});

test('the emulator needs both hosts on loopback, a demo- project and no key', () => {
    let r = resolveTarget(EMU);
    assert.equal(r.ok, true);
    assert.equal(r.mode, 'emulator');
    assert.equal(r.projectId, 'demo-ar-vet-px', 'the default emulator project is a demo- id');
    assert.equal(resolveTarget({ ...EMU, FIREBASE_PROJECT_ID: 'demo-px-rig' }).projectId, 'demo-px-rig');
    for (const env of [
        { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' },
        { FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' },
        { ...EMU, FIRESTORE_EMULATOR_HOST: 'firestore.googleapis.com:443' },
        { ...EMU, FIREBASE_AUTH_EMULATOR_HOST: '10.0.0.5:9099' },
        { ...EMU, FIRESTORE_EMULATOR_HOST: '127.0.0.1' },
        { ...EMU, FIREBASE_PROJECT_ID: 'ar-vet-px' },
        { ...EMU, GOOGLE_APPLICATION_CREDENTIALS: '/k.json' },
    ]) {
        assert.equal(resolveTarget(env).ok, false, JSON.stringify(env));
    }
});

test('a sandbox run with emulator variables still set is refused, and the message names them', () => {
    const r = resolveTarget({ ...EMU, FIREBASE_PROJECT_ID: 'ar-vet-px', GOOGLE_APPLICATION_CREDENTIALS: '/k.json' });
    assert.equal(r.ok, false);
    assert.match(r.reason, /unset FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST/);
    assert.match(resolveTarget({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }).reason, /FIREBASE_AUTH_EMULATOR_HOST is not set/);
    assert.match(resolveTarget({ FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' }).reason, /FIRESTORE_EMULATOR_HOST is not set/);
    assert.match(resolveTarget({ ...EMU, GOOGLE_APPLICATION_CREDENTIALS: '/k.json' }).reason, /unset it/);
});

test('ambient project settings must agree with the target', () => {
    const px = { FIREBASE_PROJECT_ID: 'ar-vet-px', GOOGLE_APPLICATION_CREDENTIALS: '/k.json' };
    assert.equal(resolveTarget({ ...px, GCLOUD_PROJECT: 'ar-vet' }).ok, false);
    assert.equal(resolveTarget({ ...px, GOOGLE_CLOUD_PROJECT: 'ar-vet' }).ok, false);
    assert.equal(resolveTarget({ ...px, FIREBASE_CONFIG: '{"projectId":"ar-vet"}' }).ok, false);
    assert.equal(resolveTarget({ ...px, FIREBASE_CONFIG: '/some/file.json' }).ok, false);
    // What `firebase emulators:exec --project=demo-ar-vet-px` sets for its child.
    assert.equal(resolveTarget({ ...EMU, GCLOUD_PROJECT: 'demo-ar-vet-px',
        FIREBASE_CONFIG: '{"projectId":"demo-ar-vet-px"}' }).ok, true);
});

test('a key for another project is refused under the sandbox id', () => {
    const target = resolveTarget({ FIREBASE_PROJECT_ID: 'ar-vet-px', GOOGLE_APPLICATION_CREDENTIALS: '/k.json' });
    const key = (project_id) => () => JSON.stringify({ type: 'service_account', project_id });
    assert.equal(checkCredentials(target, key('ar-vet')).ok, false);
    assert.match(checkCredentials(target, key('ar-vet')).reason, /belongs to project "ar-vet"/);
    for (const type of ['authorized_user', 'impersonated_service_account', 'external_account']) {
        assert.deepEqual(checkCredentials(target, () => JSON.stringify({ type })),
            { ok: true, kind: 'adc', serviceAccount: null }, type);
    }
    assert.equal(checkCredentials(target, () => '{"type":"unknown"}').ok, false);
    assert.equal(checkCredentials(target, () => { throw new Error('ENOENT'); }).ok, false);
    assert.equal(checkCredentials(target, key('ar-vet-px')).ok, true);
});

test('credentials are never written inside the repository', () => {
    assert.equal(lib.isInsideRepo(resolve(repo, 'px-accounts.csv')), true);
    assert.equal(lib.isInsideRepo(resolve(repo, 'docs/new-dir/px.csv')), true);
    assert.equal(lib.isInsideRepo(join(tmpdir(), 'px-accounts.csv')), false);
    const target = { mode: 'sandbox' };
    assert.throws(() => lib.resolveCredentialsPath(target, resolve(repo, 'px.csv')), /inside the repository/);
    // The path takes the platform's separator: backslashes on Windows.
    assert.match(lib.defaultCredentialsPath(target, '/home/x'), /[\\/]home[\\/]x[\\/]\.px-sandbox[\\/]px-accounts\.csv$/);
    assert.match(lib.defaultCredentialsPath({ mode: 'emulator' }, '/home/x'), /px-accounts-emulator\.csv$/,
        'an emulator run never overwrites the sandbox passwords');
    const ignore = readFileSync(resolve(repo, '.gitignore'), 'utf8');
    assert.match(ignore, /^\.px-sandbox\/$/m);
    assert.match(ignore, /^px-accounts\*\.csv$/m);
    assert.match(ignore, /^\.firebaserc$/m, 'no committed `firebase use` default');
});

test('anything off example.org is never provisioned', () => {
    assert.throws(() => lib.assertSandboxEmail('teacher@school.gr'), /not an @example\.org address/);
    assert.throws(() => lib.assertSandboxEmail('px01@example.org.evil.com'));
    assert.equal(lib.assertSandboxEmail('px01@example.org'), 'px01@example.org');
});

test('a sandbox whose Auth holds an account with the admin claim is refused, on any page', async () => {
    // isDesignatedAdmin() in firestore.rules is the `admin` custom claim; such
    // an account would see every slot. listUsers pages by 1000.
    const ctx = (pages) => ({
        auth: {
            calls: 0,
            async listUsers(max, token) {
                assert.equal(max, 1000);
                const i = token ? Number(token) : 0;
                this.calls += 1;
                return { users: pages[i], pageToken: i + 1 < pages.length ? String(i + 1) : undefined };
            },
        },
    });
    const plain = { uid: 'px01', customClaims: undefined };
    const other = { uid: 'px02', customClaims: { role: 'x', admin: 'true' } };
    const admin = { uid: 'owner', customClaims: { admin: true } };
    const clean = ctx([[plain, other], [plain]]);
    await lib.refuseAdminClaimAccounts(clean);
    assert.equal(clean.auth.calls, 2, 'every page is read');
    await assert.rejects(lib.refuseAdminClaimAccounts(ctx([[plain], [plain, admin]])),
        (e) => e instanceof lib.UsageError && /admin claim/.test(e.message) && !/owner/.test(e.message));
    // The rules name no address for the scripts to read.
    assert.equal(lib.designatedAdminEmail, undefined);
});

test('the sandbox marker lives where no rules match reaches, so no browser can forge it', () => {
    assert.equal(`${lib.MARKER_COLLECTION}/${lib.MARKER_DOC}`, 'pxSandbox/marker');
    const rules = readFileSync(resolve(repo, 'firestore.rules'), 'utf8');
    assert.ok(!/match \/pxSandbox\b/.test(rules), 'a rule for pxSandbox would open the marker to clients');
    assert.ok(!/match \/\{[^}]*=\*\*\}/.test(rules), 'a recursive wildcard match would cover it');
    for (const f of PX_FILES) {
        assert.ok(!/settings\/pxSandbox/.test(readFileSync(resolve(scriptsDir, f), 'utf8')), `${f} names the old, client-writable path`);
    }
});

test('no px script defaults a project, and firebase-admin is only imported lazily by px-lib', () => {
    assert.ok(PX_FILES.length >= 7, `expected the px scripts, found ${PX_FILES.join(', ')}`);
    // Code only: px-lib's header quotes the older scripts' default.
    const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const f of PX_FILES) {
        const src = code(readFileSync(resolve(scriptsDir, f), 'utf8'));
        assert.ok(!/\|\|\s*['"]ar-vet['"]/.test(src), `${f} defaults a project to ar-vet`);
        assert.ok(!/^\s*import\s[^;]*firebase-admin/m.test(src), `${f} imports firebase-admin statically`);
        if (f !== 'px-lib.mjs') assert.ok(!/firebase-admin\//.test(src), `${f} reaches firebase-admin itself`);
    }
    // The guard runs before connect() in every entry script.
    for (const [f] of ENTRY) {
        const src = readFileSync(resolve(scriptsDir, f), 'utf8');
        const main = src.slice(src.indexOf('async function main()'));
        assert.ok(main.indexOf('guardOrExit(') !== -1 && main.indexOf('guardOrExit(') < main.indexOf('connect('),
            `${f}: the guard must run before connect()`);
    }
    assert.match(LIB_SRC, /await import\('firebase-admin\/app'\)/);
});

// ─── The real processes ─────────────────────────────────────────────────────

const work = mkdtempSync(join(tmpdir(), 'px-guard-'));
const sentinel = join(work, 'firebase-admin-requested');
const hooks = join(work, 'hooks.mjs');
const register = join(work, 'register.mjs');
writeFileSync(hooks, `import { appendFileSync } from 'node:fs';
export async function resolve(specifier, context, next) {
    if (/^firebase-admin(\\/|$)/.test(specifier)) appendFileSync(${JSON.stringify(sentinel)}, specifier + '\\n');
    return next(specifier, context);
}
`);
writeFileSync(register, `import { register } from 'node:module';
register(${JSON.stringify(pathToFileURL(hooks).href)});
`);

function spawnScript(file, args, env) {
    return spawnSync(process.execPath, ['--import', pathToFileURL(register).href, resolve(scriptsDir, file), ...args], {
        cwd: repo,
        env: { PATH: process.env.PATH, HOME: work, ...env },
        encoding: 'utf8',
        timeout: 30000,
    });
}

test('control: the hook does record a firebase-admin import', () => {
    rmSync(sentinel, { force: true });
    const probe = join(work, 'probe.mjs');
    writeFileSync(probe, "await import('firebase-admin/app').catch(() => {});\n");
    spawnSync(process.execPath, ['--import', pathToFileURL(register).href, probe], { encoding: 'utf8', timeout: 30000 });
    assert.ok(existsSync(sentinel), 'the resolution hook must see a firebase-admin import, or the next case proves nothing');
});

test('every entry script, aimed at ar-vet, exits 2 and never asks for firebase-admin', () => {
    for (const [file, args] of ENTRY) {
        for (const env of [
            { FIREBASE_PROJECT_ID: 'ar-vet' },
            { FIREBASE_PROJECT_ID: 'ar-vet', GOOGLE_APPLICATION_CREDENTIALS: join(work, 'key.json') },
        ]) {
            rmSync(sentinel, { force: true });
            const r = spawnScript(file, args, env);
            const label = `${file} ${args.join(' ')} ${JSON.stringify(env)}`;
            assert.equal(r.status, 2, `${label}: exit ${r.status}\n${r.stderr}`);
            assert.match(r.stderr, /refusing: FIREBASE_PROJECT_ID is "ar-vet"/, label);
            assert.ok(!existsSync(sentinel), `${label} asked for firebase-admin`);
            assert.ok(!/Project:/.test(r.stdout), `${label} got as far as the banner`);
        }
    }
});

test('and with no target at all, the same', () => {
    for (const [file, args] of ENTRY) {
        rmSync(sentinel, { force: true });
        const r = spawnScript(file, args, {});
        assert.equal(r.status, 2, `${file}: exit ${r.status}`);
        assert.match(r.stderr, /refusing: FIREBASE_PROJECT_ID is required/);
        assert.ok(!existsSync(sentinel), `${file} asked for firebase-admin`);
    }
});

test('a research key under the sandbox id is refused before any import', () => {
    const key = join(work, 'research-key.json');
    writeFileSync(key, JSON.stringify({ type: 'service_account', project_id: 'ar-vet' }));
    rmSync(sentinel, { force: true });
    const r = spawnScript('px-reset.mjs', ['--account', 'PX01', '--confirm'],
        { FIREBASE_PROJECT_ID: 'ar-vet-px', GOOGLE_APPLICATION_CREDENTIALS: key });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /the key belongs to project "ar-vet"/i);
    assert.ok(!existsSync(sentinel));
});

test('cleanup', () => {
    rmSync(work, { recursive: true, force: true });
});
