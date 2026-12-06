/**
 * scripts/px-setup.mjs creates and deploys the PX sandbox project through the
 * Firebase CLI, on the owner's own Google account, from a Windows cmd
 * window. The CLI acts on whatever project it is told, and the same account
 * owns the research project ar-vet, so the helper's guards are the only thing
 * that keeps a setup or deploy command off ar-vet. They are pinned here with
 * a fake runner: no CLI is started and nothing reaches the network.
 *
 * 1. Refusals before any CLI call: an argument naming another project or any
 *    --project; a project variable, FIREBASE_CONFIG, a key or FIREBASE_TOKEN
 *    that points elsewhere; the emulator variables; a .firebaserc that sets a
 *    default project or an alias (the CLI resolves `--project ar-vet-px`
 *    through an alias of that name).
 * 2. The command allowlist: every command names --project ar-vet-px or no
 *    project, `firebase use` cannot be built, and a deploy is exactly
 *    firestore:rules, firestore:indexes and hosting.
 * 3. How a command is spawned: on win32 the .cmd shim through the shell, as
 *    one command line with the two arguments that need it double-quoted and
 *    every other shell character refused; elsewhere the binary with raw
 *    arguments.
 * 4. The flows against canned CLI output: create on a fresh account runs
 *    exactly the commands its dry run lists, in order; on a complete project
 *    it creates nothing; a taken project id stops it, with the command for
 *    an own Cloud project that lacks Firebase; a default Hosting site under
 *    another name stops it; a site that cannot be created, and a failed
 *    deploy, point to the console's Hosting setup; check says when it could
 *    not list the web apps; deploy refuses the placeholder config that
 *    is committed today, a config carrying the research project's values, an
 *    appId that is not one of the project's web apps, and a site that is not
 *    the default; a dry run starts nothing.
 * 5. Every `node scripts\px-*.mjs` command docs/px/PX_RUNBOOK.md gives uses a
 *    subcommand and flags the script really accepts, and every cmd line that
 *    takes a %USERPROFILE% path quotes it (a profile path with a space split
 *    each unquoted path in two; case 24, which failed against the runbook
 *    before its paths were quoted).
 *
 * Fails against the unmodified tree: every case (25 of 25); px-setup.mjs did
 * not exist. The guard cases also fail under their own mutation: cases 2 and
 * 22 with the project-variable loop removed from checkEnvironment, case 4
 * with the alias branch removed from checkFirebaserc, case 5 with `use` added
 * to the PROJECTLESS set, cases 15 and 17 with both placeholder tests removed
 * from pxConfigProblem, case 17 with the research-value comparison removed,
 * cases 14 and 16 with the console Hosting-setup advice removed, case 20
 * with the failed-apps:list branch removed from check.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SCRIPT = resolve(repo, 'scripts', 'px-setup.mjs');
const setup = await import(pathToFileURL(SCRIPT).href);
const { CMD } = setup;
const PX = 'ar-vet-px';
const REAL_CONFIG = readFileSync(resolve(repo, 'ar-app', 'firebase-config.js'), 'utf8');
const RUNBOOK = readFileSync(resolve(repo, 'docs', 'px', 'PX_RUNBOOK.md'), 'utf8');

const ROOT = '/fake/repo';
const BIN = join(ROOT, 'tests', 'node_modules', '.bin', 'firebase');
const API_KEY = 'AIza' + 'B'.repeat(35);
const APP_ID = '1:111122223333:web:0a1b2c3d4e5f';
const SDK = {
    apiKey: API_KEY, authDomain: `${PX}.firebaseapp.com`, projectId: PX,
    storageBucket: `${PX}.firebasestorage.app`, messagingSenderId: '111122223333', appId: APP_ID,
};

/** firebase-config.js with the sandbox block filled in as `values` says. */
function configSource(values = SDK) {
    return REAL_CONFIG.replace(/const MARSVET_PX_FIREBASE_CONFIG = \{[\s\S]*?\};/, () => [
        'const MARSVET_PX_FIREBASE_CONFIG = {',
        ...Object.entries(values).map(([k, v], i, all) => `    ${k}: "${v}"${i === all.length - 1 ? '' : ','}`),
        '};',
    ].join('\n'));
}

const ok = (result) => ({ status: 0, stdout: JSON.stringify({ status: 'success', result }, null, 2), stderr: '' });
const bad = (error) => ({ status: 1, stdout: JSON.stringify({ status: 'error', error }, null, 2), stderr: '' });

/**
 * A fake CLI: `responses` maps a command name (args[0]) to a reply or a
 * function of the args. Every call is recorded with its invocation.
 */
function fakeRunner(responses) {
    const calls = [];
    const runner = (inv, { capture }) => {
        calls.push({ inv, capture });
        const name = inv.args[0];
        const reply = responses[name];
        if (reply === undefined) throw new Error(`unexpected CLI call: ${inv.display}`);
        return typeof reply === 'function' ? reply(inv.args) : reply;
    };
    return { runner, calls };
}

const SIGNED_IN = { status: 0, stdout: 'Logged in as owner@example.com\n', stderr: '' };
const FRESH = {
    '--version': { status: 0, stdout: '13.35.1\n', stderr: '' },
    'login:list': SIGNED_IN,
    'projects:list': ok([{ projectId: 'some-other-project' }]),
    'projects:create': ok({ projectId: PX, displayName: 'MARS-VET PX' }),
    'apps:list': ok([]),
    'apps:create': ok({ appId: APP_ID, displayName: 'MARS-VET PX', platform: 'WEB' }),
    'firestore:databases:list': bad('Cloud Firestore API has not been used in project 1 before or it is disabled.'),
    'firestore:databases:create': ok({ name: `projects/${PX}/databases/(default)`, locationId: 'eur3' }),
    'hosting:sites:list': ok({ sites: [] }),
    'hosting:sites:create': ok({ name: `projects/111122223333/sites/${PX}`, defaultUrl: `https://${PX}.web.app` }),
    'apps:sdkconfig': ok({ fileName: 'google-config.js', sdkConfig: SDK }),
};
const COMPLETE = {
    ...FRESH,
    'projects:list': ok([{ projectId: PX, displayName: 'MARS-VET PX' }]),
    'apps:list': ok([{ appId: APP_ID, displayName: 'MARS-VET PX', platform: 'WEB' }]),
    'firestore:databases:list': ok([{ name: `projects/${PX}/databases/(default)`, locationId: 'eur3' }]),
    'hosting:sites:list': ok({ sites: [{ name: `projects/111122223333/sites/${PX}`, type: 'DEFAULT_SITE' }] }),
};

/** runSetup with fakes; returns { code, out, err, calls } or { thrown }. */
function run(argv, { responses = COMPLETE, env = {}, platform = 'linux', files = {}, binExists = true, repoRoot = ROOT } = {}) {
    const { runner, calls } = fakeRunner(responses);
    const out = [];
    const err = [];
    const readFile = (p) => {
        if (p in files) return files[p];
        if (p === join(ROOT, 'ar-app', 'firebase-config.js')) return REAL_CONFIG;
        throw Object.assign(new Error(`ENOENT ${p}`), { code: 'ENOENT' });
    };
    const exists = (p) => (p in files) || (binExists && (p === BIN || p === `${BIN}.cmd`));
    try {
        const code = setup.runSetup({
            argv, env, platform, repoRoot, runner, readFile, exists,
            out: (s) => out.push(String(s)), err: (s) => err.push(String(s)),
        });
        return { code, out: out.join('\n'), err: err.join('\n'), calls };
    } catch (e) {
        return { thrown: e, out: out.join('\n'), err: err.join('\n'), calls };
    }
}

const refused = (r, pattern) => {
    assert.ok(r.thrown, `expected a refusal, got exit ${r.code}\n${r.out}\n${r.err}`);
    assert.equal(r.thrown.exitCode, 2, 'a refusal exits 2');
    if (pattern) assert.match(r.thrown.message, pattern);
    assert.equal(r.calls.length, 0, 'nothing may be spawned before a refusal');
};

// ─── 1. Refusals before any CLI call ────────────────────────────────────────

test('an argument that names another project, or any --project, is refused', () => {
    for (const argv of [
        ['check', '--project', 'ar-vet'], ['check', '--project=ar-vet-px'], ['check', '-P', 'x'],
        ['create', '--location', 'ar-vet'], ['create', '--location=ar-vet'], ['deploy', 'ar-vet'],
        ['create', '--location', 'eur3', 'ar-vet-px-2'],
    ]) {
        refused(run(argv), /refusing/);
    }
    refused(run(['create', '--location', 'ar-vet']), /the research project/);
});

test('a project variable, FIREBASE_CONFIG, FIREBASE_TOKEN or an emulator variable pointing elsewhere is refused', () => {
    for (const name of ['FIREBASE_PROJECT_ID', 'FIREBASE_PROJECT', 'GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT', 'CLOUDSDK_CORE_PROJECT']) {
        refused(run(['check'], { env: { [name]: 'ar-vet' } }), new RegExp(`${name} is "ar-vet", the research project`));
        refused(run(['check'], { env: { [name]: 'someone-else' } }), new RegExp(`set ${name}=`));
    }
    refused(run(['check'], { env: { FIREBASE_CONFIG: '{"projectId":"ar-vet"}' } }), /FIREBASE_CONFIG/);
    refused(run(['check'], { env: { FIREBASE_CONFIG: '/a/file.json' } }), /FIREBASE_CONFIG/);
    refused(run(['check'], { env: { FIREBASE_TOKEN: 'x' } }), /FIREBASE_TOKEN/);
    refused(run(['check'], { env: { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' } }), /FIRESTORE_EMULATOR_HOST/);
    refused(run(['check'], { env: { FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' } }), /FIREBASE_AUTH_EMULATOR_HOST/);
    // The provisioning window's own variables are the sandbox's: accepted.
    const key = '/keys/px.json';
    const files = { [key]: JSON.stringify({ type: 'service_account', project_id: PX }) };
    const r = run(['check'], { env: { FIREBASE_PROJECT_ID: PX, GOOGLE_APPLICATION_CREDENTIALS: key }, files });
    assert.ok(!r.thrown, r.thrown && r.thrown.message);
});

test('a GOOGLE_APPLICATION_CREDENTIALS key for another project, or none at all, is refused', () => {
    const files = {
        '/keys/research.json': JSON.stringify({ type: 'service_account', project_id: 'ar-vet' }),
        '/keys/user.json': JSON.stringify({ type: 'authorized_user' }),
    };
    refused(run(['check'], { env: { GOOGLE_APPLICATION_CREDENTIALS: '/keys/research.json' }, files }), /key for project "ar-vet"/);
    refused(run(['check'], { env: { GOOGLE_APPLICATION_CREDENTIALS: '/keys/user.json' }, files }), /service-account key/);
    refused(run(['check'], { env: { GOOGLE_APPLICATION_CREDENTIALS: '/keys/missing.json' }, files }), /service-account key/);
});

test('a .firebaserc that sets a default project or any alias is refused', () => {
    const rc = join(ROOT, '.firebaserc');
    refused(run(['check'], { files: { [rc]: '{"projects":{"default":"ar-vet"}}' } }), /sets a default project \("ar-vet"\)/);
    refused(run(['deploy', '--dry-run'], { files: { [rc]: '{"projects":{"ar-vet-px":"ar-vet"}}' } }), /aliases \(ar-vet-px\)/);
    refused(run(['check'], { files: { [rc]: '// set by firebase use\n{"projects":{"default":"ar-vet-px"}}' } }), /default project/);
    refused(run(['check'], { files: { [rc]: 'not json' } }), /cannot read/);
    for (const harmless of ['{}', '{"projects":{}}', '{"targets":{}}']) {
        assert.ok(!run(['check'], { files: { [rc]: harmless } }).thrown, harmless);
    }
});

// ─── 2. The command allowlist ───────────────────────────────────────────────

test('every command names --project ar-vet-px or none, and `firebase use` cannot be built', () => {
    const all = [CMD.version(), CMD.loginList(), CMD.projectsList(), CMD.projectsCreate(), CMD.appsList(),
        CMD.appsCreate(), CMD.databasesList(), CMD.databaseCreate('eur3'), CMD.sitesList(), CMD.siteCreate(),
        CMD.sdkconfig(APP_ID), CMD.deploy()];
    for (const args of all) {
        assert.doesNotThrow(() => setup.assertSafeCommand(args), args.join(' '));
        const at = args.indexOf('--project');
        if (at !== -1) assert.equal(args[at + 1], PX, args.join(' '));
        assert.ok(!args.some((a) => /ar-vet/.test(a) && a !== PX), args.join(' '));
    }
    for (const args of [
        ['use', PX], ['use', 'ar-vet'], ['login:use', 'x'], ['firestore:delete', '--all-collections', '--project', PX],
        ['apps:list', 'WEB', '--json'], ['apps:list', 'WEB', '--project', 'ar-vet', '--json'],
        ['apps:list', 'WEB', '--project', PX, '--project', 'ar-vet'], ['apps:list', 'WEB', '-P', 'ar-vet'],
        ['projects:list', '--project', PX], ['projects:create', 'ar-vet-2'], ['hosting:sites:create', 'other', '--project', PX],
    ]) {
        assert.throws(() => setup.assertSafeCommand(args), /refusing/, args.join(' '));
    }
});

test('a deploy is exactly firestore:rules, firestore:indexes and hosting on ar-vet-px', () => {
    assert.deepEqual(CMD.deploy(), ['deploy', '--only', 'firestore:rules,firestore:indexes,hosting', '--project', PX, '--non-interactive']);
    for (const args of [
        ['deploy', '--project', PX],
        ['deploy', '--only', 'hosting,storage', '--project', PX],
        ['deploy', '--only', 'firestore:rules,firestore:indexes,hosting,functions', '--project', PX],
        ['deploy', '--only', 'firestore:rules,firestore:indexes,hosting', '--only', 'storage', '--project', PX],
        ['deploy', '--only', 'firestore:rules,firestore:indexes,hosting', '--project', PX, '--force'],
        ['deploy', '--only', 'firestore:rules,firestore:indexes,hosting', '--project', PX, '--except', 'storage'],
        ['deploy', '--only', 'firestore:rules,firestore:indexes,hosting', '--project', 'ar-vet'],
    ]) {
        assert.throws(() => setup.assertSafeCommand(args), /refusing/, args.join(' '));
    }
});

// ─── 3. How a command is spawned ────────────────────────────────────────────

test('on Windows the .cmd shim runs through the shell, with the two spaced or bracketed arguments quoted', () => {
    const win = setup.buildInvocation(CMD.databaseCreate('eur3'), { platform: 'win32', repoRoot: ROOT });
    assert.equal(win.shell, true);
    assert.equal(win.file, `"${join(ROOT, 'tests', 'node_modules', '.bin', 'firebase.cmd')}"`);
    assert.deepEqual(win.args, ['firestore:databases:create', '"(default)"', '--location', 'eur3', '--project', PX, '--json']);
    assert.equal(win.commandLine, `${win.file} firestore:databases:create "(default)" --location eur3 --project ar-vet-px --json`);
    assert.equal(win.display, 'tests\\node_modules\\.bin\\firebase.cmd firestore:databases:create "(default)" --location eur3 --project ar-vet-px --json');
    assert.equal(win.cwd, ROOT, 'the CLI runs beside firebase.json');
    const name = setup.buildInvocation(CMD.appsCreate(), { platform: 'win32', repoRoot: ROOT });
    assert.deepEqual(name.args.slice(0, 3), ['apps:create', 'WEB', '"MARS-VET PX"']);

    const posix = setup.buildInvocation(CMD.databaseCreate('eur3'), { platform: 'linux', repoRoot: ROOT });
    assert.equal(posix.shell, false);
    assert.equal(posix.file, BIN);
    assert.deepEqual(posix.args, CMD.databaseCreate('eur3'), 'no shell, so the arguments go as they are');
});

test('the real runner runs the quoted line through the shell, and the binary directly otherwise', () => {
    const direct = setup.spawnRunner({ file: process.execPath, args: ['-e', 'process.stdout.write("direct")'], shell: false, commandLine: null, cwd: repo });
    assert.equal(direct.status, 0);
    assert.equal(direct.stdout, 'direct');
    const viaShell = setup.spawnRunner({
        file: 'not-run', args: ['not-run'], shell: true, cwd: repo,
        commandLine: `"${process.execPath}" -e "process.stdout.write('shell')"`,
    });
    assert.equal(viaShell.status, 0);
    assert.equal(viaShell.stdout, 'shell', 'with the shell, only the command line is used');
});

test('anything else a shell would interpret is refused, not escaped', () => {
    for (const bad of ['a%PATH%', 'a"b', 'a&b', 'a|b', 'a^b', 'a<b', 'a>b', 'a;b', 'a\nb', 'a$b', 'a`b']) {
        assert.throws(() => setup.quoteArg(bad), /refusing/, JSON.stringify(bad));
    }
    assert.equal(setup.quoteArg('firestore:rules,firestore:indexes,hosting'), 'firestore:rules,firestore:indexes,hosting');
    assert.throws(() => setup.buildInvocation(CMD.loginList(), { platform: 'win32', repoRoot: 'D:\\100%\\repo' }), /cmd\.exe/);
});

test('create needs a Firestore location id, and only create takes one', () => {
    refused(run(['create']), /needs --location/);
    for (const loc of ['EUR3', 'eur3&calc', 'europe', 'eur3 nam5', '../x']) refused(run(['create', '--location', loc]), /not a Firestore location/);
    for (const loc of ['eur3', 'nam5', 'europe-west1', 'us-central1', 'northamerica-northeast1']) {
        assert.equal(run(['create', '--location', loc, '--dry-run']).code, 0, loc);
    }
    refused(run(['check', '--location', 'eur3']), /belongs to create/);
    refused(run(['wipe']), /usage/);
    refused(run(['check', 'extra']), /usage/);
});

// ─── 4. The flows ───────────────────────────────────────────────────────────

test('create on a fresh account runs exactly the commands its dry run lists, in order', () => {
    const r = run(['create', '--location', 'eur3'], { responses: FRESH });
    assert.equal(r.code, 0, r.err);
    const expected = setup.plan('create', { location: 'eur3' })
        .map((s) => s.args.map((a) => (a === setup.APP_ID_PLACEHOLDER ? APP_ID : a)));
    assert.deepEqual(r.calls.map((c) => c.inv.args), expected);
    assert.ok(r.calls.every((c) => c.capture), 'create reads every reply');
    assert.match(r.out, /const MARSVET_PX_FIREBASE_CONFIG = \{\n {4}apiKey: "AIzaB{35}",\n/);
    assert.match(r.out, new RegExp(`appId: "${APP_ID}"\n\\};`));
    assert.ok(r.out.includes(setup.CONSOLE.authProviders) && r.out.includes(setup.CONSOLE.serviceAccount));
    assert.match(r.out, /untick "Enable create \(sign-up\)"/);

    const dry = run(['create', '--location', 'eur3', '--dry-run'], { responses: FRESH });
    assert.equal(dry.calls.length, 0);
    for (const step of setup.plan('create', { location: 'eur3' })) {
        assert.ok(dry.out.includes(setup.buildInvocation(step.args, { platform: 'linux', repoRoot: ROOT }).display));
    }
});

test('create on a complete project creates nothing and prints the config', () => {
    const r = run(['create', '--location', 'eur3'], { responses: COMPLETE });
    assert.equal(r.code, 0, r.err);
    const names = r.calls.map((c) => c.inv.args[0]);
    assert.deepEqual(names, ['login:list', 'projects:list', 'apps:list', 'firestore:databases:list', 'hosting:sites:list', 'apps:sdkconfig']);
    assert.match(r.out, /already there/);
});

test('a project id taken by someone else stops create with the reason', () => {
    const r = run(['create', '--location', 'eur3'], {
        responses: { ...FRESH, 'projects:create': bad('Failed to create project because there is already a project with ID ar-vet-px. Please try again with a unique project ID.') },
    });
    assert.equal(r.code, 1);
    assert.match(r.err, /already taken/);
    assert.match(r.err, /cd tests && npx firebase projects:addfirebase ar-vet-px && cd \.\./);
    assert.match(r.err, /do not choose another ID/);
    assert.equal(r.calls.at(-1).inv.args[0], 'projects:create', 'nothing runs after the refusal');
});

test('a default Hosting site under another name stops create and deploy; a site that cannot be created says what to do', () => {
    const other = ok({ sites: [{ name: 'projects/1/sites/ar-vet-px-1a2b3', type: 'DEFAULT_SITE' }] });
    const c = run(['create', '--location', 'eur3'], { responses: { ...COMPLETE, 'hosting:sites:list': other } });
    assert.equal(c.code, 1);
    assert.match(c.err, /default Hosting site is "ar-vet-px-1a2b3"/);
    assert.ok(!c.calls.some((x) => x.inv.args[0] === 'hosting:sites:create'));
    const d = run(['deploy'], { responses: { ...COMPLETE, 'hosting:sites:list': other }, files: { [join(ROOT, 'ar-app', 'firebase-config.js')]: configSource() } });
    assert.equal(d.code, 1);
    assert.ok(!d.calls.some((x) => x.inv.args[0] === 'deploy'));

    const failed = run(['create', '--location', 'eur3'], { responses: { ...FRESH, 'hosting:sites:create': bad('HTTP Error: 400, Request contains an invalid argument.') } });
    assert.equal(failed.code, 1);
    assert.match(failed.err, /Failed while creating the Hosting site/);
    assert.ok(failed.err.includes(setup.CONSOLE.hosting), failed.err);
    assert.match(failed.err, /"Get started"[\s\S]*then run node scripts\/px-setup\.mjs create --location eur3 again\./);
    assert.equal(failed.calls.at(-1).inv.args[0], 'hosting:sites:create', 'nothing runs after the failure');
});

test('the committed sandbox config passes the deploy check; a placeholder one is refused before any CLI call', () => {
    assert.equal(setup.pxConfigProblem(REAL_CONFIG), null,
        'the committed MARSVET_PX_FIREBASE_CONFIG must be deployable');
    const at = join(ROOT, 'ar-app', 'firebase-config.js');
    const placeholder = { files: { [at]: configSource({
        ...SDK, apiKey: 'YOUR_PX_API_KEY', messagingSenderId: 'YOUR_PX_SENDER_ID', appId: 'YOUR_PX_APP_ID',
    }) } };
    refused(run(['deploy'], placeholder), /refusing to deploy: .*placeholder/);
    const dry = run(['deploy', '--dry-run'], placeholder);
    assert.equal(dry.code, 0);
    assert.equal(dry.calls.length, 0);
    assert.match(dry.out, /A real deploy would refuse now/);
    assert.ok(dry.out.includes('tests/node_modules/.bin/firebase deploy --only firestore:rules,firestore:indexes,hosting --project ar-vet-px --non-interactive'));
});

test('deploy runs the one deploy command, visibly, once the config is filled in', () => {
    const files = { [join(ROOT, 'ar-app', 'firebase-config.js')]: configSource() };
    const r = run(['deploy'], { responses: { ...COMPLETE, deploy: { status: 0, stdout: '', stderr: '' } }, files });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.calls.map((c) => c.inv.args), setup.plan('deploy').map((s) => s.args));
    const last = r.calls.at(-1);
    assert.deepEqual(last.inv.args, CMD.deploy());
    assert.equal(last.capture, false, 'the owner sees the deploy and its predeploy guard');
    const failed = run(['deploy'], { responses: { ...COMPLETE, deploy: { status: 1, stdout: '', stderr: '' } }, files });
    assert.equal(failed.code, 1);
    assert.match(failed.err, /If it says there is no Hosting site/);
    assert.ok(failed.err.includes(setup.CONSOLE.hosting), failed.err);
    const winFailed = run(['deploy'], { platform: 'win32', responses: { ...COMPLETE, deploy: { status: 1, stdout: '', stderr: '' } }, files });
    assert.match(winFailed.err, /then run node scripts\\px-setup\.mjs deploy again\./);
});

test('deploy refuses a config carrying the research project\'s values, or another project\'s app', () => {
    const research = readFileSync(resolve(repo, 'ar-app', 'firebase-config.js'), 'utf8')
        .match(/const firebaseConfig = \{([\s\S]*?)\};/)[1];
    const researchKey = /apiKey: "([^"]+)"/.exec(research)[1];
    const researchApp = /appId: "([^"]+)"/.exec(research)[1];
    const at = join(ROOT, 'ar-app', 'firebase-config.js');
    refused(run(['deploy'], { files: { [at]: configSource({ ...SDK, apiKey: researchKey }) } }), /apiKey is the research project's own value/);
    refused(run(['deploy'], { files: { [at]: configSource({ ...SDK, appId: researchApp }) } }), /appId is the research project's own value/);
    refused(run(['deploy'], { files: { [at]: configSource({ ...SDK, projectId: 'ar-vet' }) } }), /projectId is "ar-vet"/);
    refused(run(['deploy'], { files: { [at]: configSource({ ...SDK, appId: 'YOUR_PX_APP_ID' }) } }), /appId is still a placeholder/);
    refused(run(['deploy'], { files: { [at]: configSource({ ...SDK, apiKey: 'not-a-key' }) } }), /not a Firebase web API key/);
    const stranger = run(['deploy'], {
        responses: { ...COMPLETE, 'apps:list': ok([{ appId: '1:9:web:ff', platform: 'WEB' }]) },
        files: { [at]: configSource() },
    });
    assert.equal(stranger.code, 1);
    assert.match(stranger.err, /not one of ar-vet-px's web apps/);
    assert.ok(!stranger.calls.some((c) => c.inv.args[0] === 'deploy'));
});

test('config prints the block, and never one that names another project', () => {
    const r = run(['config']);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.calls.map((c) => c.inv.args), setup.plan('config').map((s) => s.args.map((a) => (a === setup.APP_ID_PLACEHOLDER ? APP_ID : a))));
    assert.match(r.out, /copy from this line/);
    const wrong = run(['config'], { responses: { ...COMPLETE, 'apps:sdkconfig': ok({ sdkConfig: { ...SDK, projectId: 'ar-vet' } }) } });
    assert.equal(wrong.code, 1);
    assert.ok(!/MARSVET_PX_FIREBASE_CONFIG = \{/.test(wrong.out), 'the block must not be printed');
    const none = run(['config'], { responses: { ...COMPLETE, 'apps:list': ok([]) } });
    assert.equal(none.code, 1);
    assert.match(none.err, /no web app yet/);
});

test('a missing storageBucket keeps the repo value and says so', () => {
    const { storageBucket, ...rest } = SDK;
    const r = run(['config'], { responses: { ...COMPLETE, 'apps:sdkconfig': ok({ sdkConfig: rest }) } });
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /storageBucket: "ar-vet-px\.firebasestorage\.app",/);
    assert.match(r.out, /\(storageBucket: Firebase returned none/);
    assert.equal(storageBucket, `${PX}.firebasestorage.app`);
});

test('check reports what is missing and exits 1 until everything is in place', () => {
    const notSignedIn = run(['check'], { responses: { ...COMPLETE, 'login:list': { status: 0, stdout: 'No authorized accounts, run "firebase login"', stderr: '' } } });
    assert.equal(notSignedIn.code, 1);
    assert.match(notSignedIn.err, /cd tests && npx firebase login/);
    const noCli = run(['check'], { binExists: false });
    assert.equal(noCli.code, 1);
    assert.equal(noCli.calls.length, 0);
    assert.match(noCli.out, /cd tests && npm ci/);

    const fresh = run(['check'], { responses: FRESH });
    assert.equal(fresh.code, 1);
    assert.match(fresh.out, /Next: node scripts\/px-setup\.mjs create --location eur3/);
    const noConfig = run(['check'], { responses: COMPLETE });
    assert.equal(noConfig.code, 1);
    assert.match(noConfig.out, /send the config block/);
    const ready = run(['check'], { responses: COMPLETE, files: { [join(ROOT, 'ar-app', 'firebase-config.js')]: configSource() } });
    assert.equal(ready.code, 0, ready.out);
    assert.match(ready.out, /Ready: node scripts\/px-setup\.mjs deploy/);
    assert.deepEqual(ready.calls.map((c) => c.inv.args), setup.plan('check').map((s) => s.args));
    const win = run(['check'], { platform: 'win32', responses: FRESH });
    assert.match(win.out, /Next: node scripts\\px-setup\.mjs create --location eur3/, 'Windows gets backslashes');
    // A failed apps:list is reported as such, not as a config naming a stranger's app.
    const unlisted = run(['check'], { responses: { ...COMPLETE, 'apps:list': bad('HTTP Error: 503') }, files: { [join(ROOT, 'ar-app', 'firebase-config.js')]: configSource() } });
    assert.equal(unlisted.code, 1);
    assert.match(unlisted.out, /Web app {9}could not list the web apps/);
    assert.match(unlisted.out, /Config in repo {2}could not list the web apps/);
    assert.ok(!/tell Claude/.test(unlisted.out), unlisted.out);
});

test('a dry run of every subcommand starts nothing', () => {
    for (const argv of [['check'], ['create', '--location', 'eur3'], ['config'], ['deploy']]) {
        const r = run([...argv, '--dry-run']);
        assert.equal(r.code, 0, argv.join(' '));
        assert.equal(r.calls.length, 0, argv.join(' '));
        assert.match(r.out, /DRY-RUN/);
    }
    const win = run(['create', '--location', 'eur3', '--dry-run'], { platform: 'win32' });
    assert.match(win.out, /tests\\node_modules\\\.bin\\firebase\.cmd projects:create ar-vet-px --display-name "MARS-VET PX" --json/);
    // REPO_ROOT ends in a separator; the header names the folder without it.
    const slash = run(['check', '--dry-run'], { repoRoot: `${ROOT}/` });
    assert.match(slash.out, /Every command runs in \/fake\/repo\n/);
});

test('the real script refuses ar-vet before it starts anything', () => {
    for (const [args, env, pattern] of [
        [['create', '--location', 'eur3'], { FIREBASE_PROJECT_ID: 'ar-vet' }, /FIREBASE_PROJECT_ID is "ar-vet", the research project/],
        [['deploy', '--project', 'ar-vet'], {}, /takes no --project/],
    ]) {
        const r = spawnSync(process.execPath, [SCRIPT, ...args], {
            cwd: repo, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 30000,
        });
        assert.equal(r.status, 2, `${args.join(' ')}: exit ${r.status}\n${r.stderr}`);
        assert.match(r.stderr, pattern);
        assert.equal(r.stdout, '', 'refused before any output');
    }
});

// ─── 5. The runbook's commands ──────────────────────────────────────────────

/** Flag names (and aliases) from a script's `const SPEC = {…};`. */
function specFlags(file) {
    const src = readFileSync(resolve(repo, 'scripts', file), 'utf8');
    const spec = src.slice(src.indexOf('const SPEC = {'), src.indexOf('};', src.indexOf('const SPEC = {')));
    assert.ok(spec.length > 10, `${file} has no SPEC`);
    return new Set([...spec.matchAll(/'?([a-z][a-z-]*)'?:\s*'(?:boolean|string|int|account)'/g)].map((m) => m[1]));
}

function subcommands(file) {
    const m = /const SUBCOMMANDS = \[([^\]]*)\]/.exec(readFileSync(resolve(repo, 'scripts', file), 'utf8'));
    return m ? [...m[1].matchAll(/'([a-z-]+)'/g)].map((x) => x[1]) : null;
}

test('every px script command in the runbook uses a subcommand and flags the script accepts', () => {
    const commands = [...RUNBOOK.matchAll(/node scripts[\\/](px-[a-z-]+\.mjs)([^\n`]*)/g)];
    assert.ok(commands.length >= 15, `found only ${commands.length} commands`);
    const seen = new Set();
    for (const [whole, file, rest] of commands) {
        seen.add(file);
        const flags = specFlags(file);
        const subs = subcommands(file);
        const tokens = rest.replace(/#.*$/, '').trim().split(/\s+/).filter(Boolean);
        if (subs) assert.ok(subs.includes(tokens[0]), `${whole}: "${tokens[0]}" is not a ${file} subcommand`);
        for (const t of tokens.filter((x) => x.startsWith('--'))) {
            const name = t.slice(2).split('=')[0];
            assert.ok(flags.has(name), `${whole}: ${file} has no --${name}`);
        }
    }
    for (const f of ['px-setup.mjs', 'px-provision.mjs', 'px-sim.mjs', 'px-reset.mjs', 'px-teardown.mjs']) {
        assert.ok(seen.has(f), `the runbook gives no ${f} command`);
    }
});

test('the runbook quotes every %USERPROFILE% path a cmd command takes', () => {
    // cmd expands the variable before it splits the line, so a profile such
    // as C:\Users\John Smith split each unquoted path in two: mkdir made the
    // wrong folders and move, findstr and del failed. `set` takes the rest of
    // the line and needs no quotes. Mutation: unquote any one line and the test
    // fails (it fails against the unmodified runbook).
    const lines = RUNBOOK.split('\n').map((l) => l.trim())
        .filter((l) => /%USERPROFILE%/.test(l) && /^(mkdir|move|findstr|del|copy|type|rmdir)\b/i.test(l));
    assert.ok(lines.length >= 5, 'the key, credentials and clean-up commands are still there');
    for (const l of lines) {
        const bare = l.replace(/"[^"]*"/g, '');
        assert.doesNotMatch(bare, /%USERPROFILE%/, `unquoted path: ${l}`);
    }
});

test('the runbook leads with Windows cmd and the decided task order', () => {
    assert.match(RUNBOOK, /node scripts\\px-setup\.mjs create --location eur3/);
    assert.match(RUNBOOK, /set GOOGLE_APPLICATION_CREDENTIALS=%USERPROFILE%\\keys\\ar-vet-px-key\.json/);
    assert.match(RUNBOOK, /%USERPROFILE%\\\.px-sandbox\\px-accounts\.csv/);
    assert.match(RUNBOOK, /git checkout -f main\ngit reset --hard origin\/main/, 'a dirty tree must not stop the update half-way');
    assert.match(RUNBOOK, /discard every local change/);
    assert.match(RUNBOOK, /protocol order is \*\*T1, T2, T4, T3, T5, T6\*\*/);
    const map = readFileSync(resolve(repo, 'docs', 'px', 'PX_TASK_MAP.md'), 'utf8');
    assert.match(map, /protocol order \*\*T1, T2, T4, T3, T5, T6\*\*/);
    assert.match(map, /Fallback: the brief's order/);
});
