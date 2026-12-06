/**
 * The questionnaire and paper-survey pages sign in (anonymously, unless the
 * device already holds an account) before they write.
 *
 * Neither page loaded the auth SDK, so all their writes were unauthenticated:
 * the kiosk's pseudonym mapping (pseudonymised_ids/student_P_<hex8>, whose
 * create needs a signed-in caller) was refused every time, silently, and
 * `questionnaires` / `paper_micro_surveys` had to stay open to anyone.
 * js/kiosk-auth.js gives both pages MARSVET_ensureKioskAuth(). Pinned:
 *   1. it keeps a restored account, signs in anonymously only when there is
 *      none, and shares one sign-in between concurrent callers;
 *   2. it never rejects and never hangs: no SDK, a failed sign-in or a
 *      silent network all resolve null within the timeout, so the pages'
 *      own queues keep the answer exactly as before;
 *   3. both pages load the auth SDK and the helper (after the Firebase app,
 *      before their own script), and the service worker caches the helper;
 *   4. every write path awaits it first: the questionnaire's saveDoc, the
 *      micro survey's cloud sync, and the pseudonym mapping's sync when there
 *      is no FirebaseService.
 *
 * Fails against the unmodified tree: 4 of 4 (there was no helper, and no
 * page loaded the auth SDK).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const HELPER = 'ar-app/js/kiosk-auth.js';

/** The helper in a vm, over a fake auth whose behaviour each case sets. */
function load(authFake, { timers = 'real' } = {}) {
    const ctx = { Promise, console: { warn() {}, log() {} } };
    ctx.setTimeout = timers === 'real' ? setTimeout : (fn) => { ctx._timers = (ctx._timers || []).concat(fn); return 0; };
    ctx.window = ctx;
    ctx.firebase = authFake ? { apps: [{}], auth: () => authFake } : { apps: [] };
    vm.createContext(ctx);
    vm.runInContext(existsSync(resolve(repo, HELPER)) ? read(HELPER) : '', ctx);
    return ctx;
}
function fakeAuth({ restored = null, signIn = 'ok' } = {}) {
    const a = { currentUser: null, signIns: 0 };
    a.onAuthStateChanged = (cb) => { setImmediate(() => { a.currentUser = restored; cb(restored); }); return () => {}; };
    a.signInAnonymously = () => {
        a.signIns++;
        if (signIn === 'fail') return Promise.reject(new Error('auth/network-request-failed'));
        if (signIn === 'hang') return new Promise(() => {});
        a.currentUser = { uid: 'anon-' + a.signIns, isAnonymous: true };
        return Promise.resolve({ user: a.currentUser });
    };
    return a;
}

test('a restored account is kept; otherwise one anonymous sign-in, shared by concurrent callers', async () => {
    const teacherDevice = fakeAuth({ restored: { uid: 'teacher-1' } });
    const t = load(teacherDevice);
    assert.equal(typeof t.MARSVET_ensureKioskAuth, 'function', 'the helper exists');
    assert.equal((await t.MARSVET_ensureKioskAuth()).uid, 'teacher-1');
    assert.equal(teacherDevice.signIns, 0, 'a signed-in device is not signed out into an anonymous account');

    const kiosk = fakeAuth();
    const k = load(kiosk);
    const [a, b] = await Promise.all([k.MARSVET_ensureKioskAuth(), k.MARSVET_ensureKioskAuth()]);
    assert.equal(a.uid, 'anon-1');
    assert.equal(b.uid, 'anon-1');
    assert.equal(kiosk.signIns, 1, 'one sign-in for both callers');
    assert.equal((await k.MARSVET_ensureKioskAuth()).uid, 'anon-1', 'and the next call reuses it');
});

test('it never rejects and never hangs: offline or without the SDK it resolves null', async () => {
    assert.equal(await load(null).MARSVET_ensureKioskAuth(), null, 'no Firebase app');
    assert.equal(await load(fakeAuth({ signIn: 'fail' })).MARSVET_ensureKioskAuth(), null, 'sign-in refused');
    // A sign-in that never answers: the timeout settles it.
    const ctx = load(fakeAuth({ signIn: 'hang' }), { timers: 'manual' });
    const p = ctx.MARSVET_ensureKioskAuth();
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    (ctx._timers || []).forEach((fn) => fn());
    await new Promise((r) => setImmediate(r));
    (ctx._timers || []).forEach((fn) => fn());
    assert.equal(await p, null);
});

test('both pages load the auth SDK and the helper, and the worker caches it', () => {
    for (const page of ['ar-app/research-questionnaire.html', 'ar-app/paper-survey.html']) {
        const src = read(page);
        const app = src.indexOf('firebase-app-compat.js');
        const authSdk = src.indexOf('firebase-auth-compat.js');
        const helper = src.indexOf('<script src="js/kiosk-auth.js"></script>');
        assert.ok(app !== -1 && authSdk > app, `${page}: the auth SDK after the app SDK`);
        assert.ok(helper > authSdk, `${page}: the helper after the SDKs`);
        assert.match(src, /window\.MARSVET_ensureKioskAuth && window\.MARSVET_ensureKioskAuth\(\);/, `${page}: signs in at start-up`);
        // The same pinned SDK build, with its integrity hash, as the other pages.
        const tag = src.match(/<script src="https:\/\/www\.gstatic\.com\/firebasejs\/9\.22\.0\/firebase-auth-compat\.js" integrity="sha384-[^"]+" crossorigin="anonymous"><\/script>/);
        assert.ok(tag, `${page}: a pinned, hashed SDK tag`);
        assert.ok(read('ar-app/index.html').includes(tag[0]), 'the same tag index.html uses');
    }
    assert.match(read('ar-app/sw.js'), /'\/js\/kiosk-auth\.js',/);
});

test('every kiosk write path signs in first', () => {
    const quest = read('ar-app/research-questionnaire.html');
    const save = quest.slice(quest.indexOf('async function saveDoc(doc) {'), quest.indexOf("collection('questionnaires').doc(doc.id).set(doc)"));
    assert.match(save, /await window\.MARSVET_ensureKioskAuth\(\);/);
    const pms = read('ar-app/components/paper-micro-survey.js');
    const sync = pms.slice(pms.indexOf('    _syncToCloud(response) {'), pms.indexOf('    _writeToCloud(response) {'));
    assert.match(sync, /window\.MARSVET_ensureKioskAuth\(\) : Promise\.resolve\(null\);\s*\n\s*return signedIn\.then\(\(\) => this\._writeToCloud\(response\)\);/);
    const pid = read('ar-app/js/pseudonymised-ids.js');
    const map = pid.slice(pid.indexOf('    async _syncToFirebase(entityType, internalId, pseudoId) {'), pid.indexOf("collection('pseudonymised_ids').doc(`${entityType}_${pseudoId}`).set("));
    assert.match(map, /else if \(typeof window\.MARSVET_ensureKioskAuth === 'function'\) \{[\s\S]*await window\.MARSVET_ensureKioskAuth\(\);/);
});
