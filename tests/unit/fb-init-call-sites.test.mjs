/**
 * Each file that starts Firebase asks MV.fb.ensure (js/fb/fb-init.js) for
 * what its own copy of the start-up lines used to do.
 *
 * The copies differed, and the differences are kept as options:
 *
 *   - App Check: started by every copy but four. The student app's sign-in
 *     gate, decision-system.js, recorder-seat.js and the scene viewer's
 *     custom-scenario overlay never started it; leaderboard-system.js started
 *     it only when it had made the app itself ('ifCreated').
 *   - The offline cache: firebase-service.js and the live dashboard asked
 *     Firestore for it (enablePersistence({ synchronizeTabs: true })) before
 *     their first read ('multiTab').
 *   - The kept sign-in: the teacher sign-in page set the Auth's persistence
 *     to LOCAL ('local').
 *   - When Firebase cannot be started: decision-system.js, recorder-seat.js and
 *     leaderboard-system.js checked the config only when there was no app,
 *     and gave up with null ('null'); the sign-in gate skipped initializeApp
 *     with no config and carried on into its fail-open catch ('open'); every
 *     other copy, behind its own configured-and-SDK check, called
 *     initializeApp unguarded, so a failure threw into the caller's catch, or
 *     out ('throw').
 *
 * Case 1 pins the options each file passes, call by call, so a changed
 * behaviour is a changed line here. The other cases run three of the files'
 * own functions over the real MV.fb.ensure and a stub SDK, and check they
 * still do what their copy did.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import vm from 'node:vm';
import { REPO, loadUmd, loadMethod, MV_CORE, FB_INIT, withFb } from './source.mjs';

const APP = resolve(REPO, 'ar-app');
const read = (rel) => readFileSync(resolve(APP, rel), 'utf8');
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');

/** The option objects a file passes to MV.fb.ensure, in source order. */
function ensureCalls(src) {
    return [...code(src).matchAll(/MV\.fb\.ensure\((\{[^}]*\})\)/g)]
        // eslint-disable-next-line no-new-func
        .map((m) => new Function(`return (${m[1]});`)());
}

// ── 1. The options, file by file ────────────────────────────────────────────

const T = { appCheck: true, onMissingConfig: 'throw' };
const EXPECTED = {
    'analytics/firebase-service.js': [{ appCheck: true, persistence: 'multiTab', onMissingConfig: 'throw' }],
    'teacher-dashboard/dashboard.js': [{ appCheck: true, persistence: 'multiTab', onMissingConfig: 'throw' }],
    'js/decision-system.js': [{ appCheck: false, onMissingConfig: 'null' }],
    'js/recorder-seat.js': [{ appCheck: false, onMissingConfig: 'null' }],
    'js/leaderboard-system.js': [{ appCheck: 'ifCreated', onMissingConfig: 'null' },
                                 { appCheck: 'ifCreated', onMissingConfig: 'null' }],
    'js/session-lock.js': [T],
    // The lesson's session, and the student's role claim (Codex QA on cbcdaba).
    'js/ar-session-guard.js': [T, T],
    'js/pages/index/login-gate.js': [{ appCheck: false, onMissingConfig: 'open' }],
    'js/pages/hub/boot.js': [T],
    'js/pages/hub/controller.js': [T],
    'js/pages/analytics-dashboard/gate.js': [T],
    'js/pages/paper-survey/kiosk.js': [T],
    'js/pages/research-questionnaire/questionnaire.js': [T],
    'js/pages/scene-viewer/controller.js': [T, { appCheck: false, onMissingConfig: 'throw' }],
    // With the cache since a phone handed over lost what the student before had not sent.
    'js/pages/student-login/login.js': [{ appCheck: true, persistence: 'multiTab', onMissingConfig: 'throw' }],
    'js/pages/teacher-login/login.js': [{ appCheck: true, authPersistence: 'local', onMissingConfig: 'throw' }],
};

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) { if (name !== 'vendor') walk(full, out); continue; }
        if (name.endsWith('.js')) out.push(full);
    }
    return out;
}

test('each file passes the options that give what its copy did, call by call', () => {
    for (const [file, calls] of Object.entries(EXPECTED)) {
        assert.deepEqual(ensureCalls(read(file)), calls, file);
    }
});

test('and no other file starts Firebase: the table above is the whole inventory', () => {
    const callers = walk(APP)
        .map((f) => relative(APP, f).replace(/\\/g, '/'))
        .filter((r) => r !== 'js/fb/fb-init.js' && ensureCalls(read(r)).length > 0)
        .sort();
    assert.deepEqual(callers, Object.keys(EXPECTED).sort());
});

// ── 2. Three of the files' own functions, over the real MV.fb.ensure ────────

/** A stub compat SDK that records initializeApp and App Check in one log. */
function sdk({ apps = [] } = {}) {
    const log = [];
    const db = { collection: () => ({}) };
    const fb = {
        apps: [...apps],
        initializeApp(cfg) { log.push('initializeApp'); fb.apps.push({ options: cfg }); return fb.apps[fb.apps.length - 1]; },
        firestore: () => db,
        auth: () => ({}),
    };
    return { fb, db, log };
}

function pageWith(s, settings) {
    return loadUmd([MV_CORE, FB_INIT], {
        firebase: s.fb,
        MARSVET_initAppCheck: () => s.log.push('appCheck'),
        ...settings,
    });
}

test('decision-system _getDb: the app made only when absent and configured, never App Check, null otherwise', () => {
    const src = read('js/decision-system.js');
    const run = (s, settings) => {
        const page = pageWith(s, settings);
        return loadMethod(src, '_getDb', { firebase: s.fb, window: page, MV: page.MV }, { in: 'DecisionSystem' }).call({});
    };
    const fresh = sdk();
    assert.equal(run(fresh, { IS_FIREBASE_CONFIGURED: true, FIREBASE_CONFIG: {} }), fresh.db);
    assert.deepEqual(fresh.log, ['initializeApp']);
    const there = sdk({ apps: [{}] });
    assert.equal(run(there, { IS_FIREBASE_CONFIGURED: false }), there.db, 'an app already there is used, config or not');
    assert.deepEqual(there.log, []);
    const off = sdk();
    assert.equal(run(off, { IS_FIREBASE_CONFIGURED: false, FIREBASE_CONFIG: {} }), null);
    assert.equal(run(off, { IS_FIREBASE_CONFIGURED: true, FIREBASE_CONFIG: undefined }), null);
    assert.deepEqual(off.log, []);
});

/** leaderboard-system.js in a page context of its own, as the published-team tests run it. */
function leaderboard(s, settings) {
    const ctx = {
        firebase: s.fb,
        MARSVET_initAppCheck: () => s.log.push('appCheck'),
        MarsErasure: { keep: (x) => x },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout, clearTimeout, Promise,
        ...settings,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    withFb(ctx);
    vm.runInContext(read('js/leaderboard-system.js'), ctx, { filename: 'leaderboard-system.js' });
    return ctx.LeaderboardSystem;
}

test("leaderboard-system: App Check only from the call that made the app ('ifCreated')", async () => {
    const fresh = sdk();
    fresh.db.collection = () => ({ doc: () => ({ get: async () => ({ exists: false }) }), where: () => ({ get: async () => ({ docs: [] }) }) });
    const LS = leaderboard(fresh, { IS_FIREBASE_CONFIGURED: true, FIREBASE_CONFIG: {} });
    await LS.fetchPublishedClassTeams();
    LS._teamTruthPromise = null;
    await LS.primeTeamSubmissionTruth();
    assert.deepEqual(fresh.log, ['initializeApp', 'appCheck'], 'made once, App Check once, by the call that made it');

    const there = sdk({ apps: [{}] });
    const LS2 = leaderboard(there, { IS_FIREBASE_CONFIGURED: true, FIREBASE_CONFIG: {} });
    LS2._teamTruthPromise = null;
    await LS2.primeTeamSubmissionTruth();
    assert.deepEqual(there.log, [], 'an app another script made: no App Check from here');
});

test('leaderboard-system: not configured and no app, nothing is started and the reads give up', async () => {
    const off = sdk();
    const LS = leaderboard(off, { IS_FIREBASE_CONFIGURED: false, FIREBASE_CONFIG: {} });
    assert.equal(await LS.fetchPublishedClassTeams(), null);
    LS._teamTruthPromise = null;
    const truth = await LS.primeTeamSubmissionTruth();
    assert.equal(truth.size, 0);
    assert.deepEqual(off.log, []);
});

test('the teacher sign-in page keeps the session across browser restarts (LOCAL), the one page that does', () => {
    for (const [file, calls] of Object.entries(EXPECTED)) {
        const local = calls.some((o) => o.authPersistence === 'local');
        assert.equal(local, file === 'js/pages/teacher-login/login.js', file);
    }
});
