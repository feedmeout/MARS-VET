/**
 * Firestore offline persistence is enabled on the student app.
 *
 * `persistentLocalCache` and `persistentMultipleTabManager`
 *     this.db.settings({
 *         localCache: firebase.firestore.persistentLocalCache({
 *             tabManager: firebase.firestore.persistentMultipleTabManager()
 *         })
 *     });
 * are MODULAR v9 factories. index.html loads firebase-firestore-compat.js 9.22.0,
 * whose `firebase.firestore` namespace does not have them, so that expression
 * throws `TypeError: ... is not a function` before settings() is reached, and a
 * catch that only handles `err.code === 'failed-precondition'` and
 * `'unimplemented'` misses a TypeError (it has no `.code`) and swallows it in
 * silence. The student app uses the compat call the teacher dashboard uses.
 *
 * Both now ask for it through MV.fb.ensure({ persistence: 'multiTab' })
 * (js/fb/fb-init.js), which makes the call before it returns and hands back
 * the promise; firebase-service.js awaits it and reports the outcome. The
 * cases below run firebase-service.js's own handling over the handle the real
 * MV.fb.ensure gives, with the options firebase-service.js passes.
 *
 * The stake is the offline data loss the app promises will not happen. With no
 * IndexedDB cache, a write made offline lives only in the SDK's volatile
 * in-memory mutation queue: a reload, a tab close, or a mobile background-eviction
 * (routine on a phone mid-class) discards it permanently, while offline-manager
 * tells the student "we're holding your team's response on the device, and it will
 * upload automatically the moment the connection returns".
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';
import { loadUmd, MV_CORE, FB_INIT } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const FS = read('ar-app/analytics/firebase-service.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const INDEX = read('ar-app/index.html');
const OM = read('ar-app/js/offline-manager.js');
const FBI = read(FB_INIT);

// Code only — a comment quotes the broken call in its own comment.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The options a file passes to MV.fb.ensure, as written in it. */
function ensureOptions(src) {
    const m = code(src).match(/MV\.fb\.ensure\((\{[^}]*\})\)/);
    assert.ok(m, 'the file starts Firebase through MV.fb.ensure');
    // eslint-disable-next-line no-new-func
    return new Function(`return (${m[1]});`)();
}

/**
 * The real persistence block, lifted from init() and executed against the
 * handle the real MV.fb.ensure returns, with the options firebase-service.js
 * passes, over a fake SDK whose Firestore has `enablePersistence` (or, with
 * `missing`, none). Reports what was called and what was logged.
 */
async function runPersistence({ enablePersistence, missing = false } = {}) {
    const start = FS.indexOf('this.persistenceEnabled = false;');
    assert.notEqual(start, -1, 'the persistence block must still exist');
    const end = FS.indexOf('this.auth = fb.auth;', start);
    assert.notEqual(end, -1);
    const body = FS.slice(start, end);
    assert.ok(body.length > 300, 'the extracted block must not be truncated');

    const db = missing ? {} : { enablePersistence };
    const sdk = {
        apps: [],
        initializeApp() { sdk.apps.push({}); return sdk.apps[0]; },
        firestore: () => db,
        auth: () => ({}),
    };
    const page = loadUmd([MV_CORE, FB_INIT], { firebase: sdk, IS_FIREBASE_CONFIGURED: true, FIREBASE_CONFIG: {} });
    const fb = page.MV.fb.ensure(ensureOptions(FS));

    const logs = { warn: [], error: [] };
    const self = { db: fb.db };
    // eslint-disable-next-line no-new-func
    const run = new Function('console', 'fb', `return (async function () { ${body} }).bind(this);`)
        .call(self, { warn: (...a) => logs.warn.push(a.join(' ')),
                      error: (...a) => logs.error.push(a.join(' ')) }, fb);
    await run();
    return { self, logs };
}

test('persistence is now actually enabled, with tab sync', async () => {
    let opts = null;
    const { self } = await runPersistence({
        enablePersistence: async (o) => { opts = o; },
    });
    assert.deepEqual(JSON.parse(JSON.stringify(opts)), { synchronizeTabs: true });
    assert.equal(self.persistenceEnabled, true);
});

test('the OLD call threw a TypeError on the compat SDK — demonstrated', () => {
    // The compat namespace has neither factory, so the argument expression
    // threw before settings() was even reached.
    const compatNamespace = {};   // what firebase.firestore actually offers
    assert.throws(() => compatNamespace.persistentLocalCache({}), TypeError);
});

test('and the OLD catch could not see it — demonstrated', () => {
    // A TypeError has no `.code`, so both branches missed and nothing was
    // logged. That silence is why the bug survived to launch.
    let err;
    try { ({}).persistentLocalCache(); } catch (e) { err = e; }
    assert.ok(err instanceof TypeError);
    assert.equal(err.code, undefined);
    let handled = false;
    if (err.code === 'failed-precondition') handled = true;
    else if (err.code === 'unimplemented') handled = true;
    assert.equal(handled, false, 'swallowed — no warning, no error, no cache');
});

test('an unexpected failure is now logged as an error, not swallowed', async () => {
    const { self, logs } = await runPersistence({
        enablePersistence: async () => { throw new TypeError('is not a function'); },
    });
    assert.equal(self.persistenceEnabled, false);
    assert.equal(logs.error.length, 1, 'it must be loud');
    assert.match(logs.error[0], /could not enable offline persistence/);
});

test('the two expected codes stay named, and stay warnings', async () => {
    for (const [codeName, pattern] of [
        ['failed-precondition', /another tab holds persistence/],
        ['unimplemented', /does not support offline persistence/],
    ]) {
        const err = new Error('x'); err.code = codeName;
        const { self, logs } = await runPersistence({
            enablePersistence: async () => { throw err; },
        });
        assert.equal(self.persistenceEnabled, false);
        assert.equal(logs.error.length, 0, `${codeName} is expected, not an error`);
        assert.equal(logs.warn.length, 1);
        assert.match(logs.warn[0], pattern);
    }
});

test('"already started", which the SDK throws at once rather than rejecting, is the same warning', async () => {
    // On the hub the sign-in gate's read can start Firestore before this
    // script runs; the compat SDK then throws failed-precondition from the
    // call itself. It must land in the same branch, not in init()'s outer
    // catch, so the service still sets up its Auth.
    const err = new Error('Firestore has already been started'); err.code = 'failed-precondition';
    const { self, logs } = await runPersistence({
        enablePersistence: () => { throw err; },
    });
    assert.equal(self.persistenceEnabled, false);
    assert.equal(logs.error.length, 0);
    assert.equal(logs.warn.length, 1);
    assert.match(logs.warn[0], /another tab holds persistence/);
});

test('a swapped SDK is reported rather than silently repeating the bug', async () => {
    // If someone moves to the modular build, enablePersistence disappears.
    // The whole point of the row is that the disappearance must not be silent.
    const { self, logs } = await runPersistence({ missing: true });
    assert.equal(self.persistenceEnabled, false);
    assert.equal(logs.error.length, 1);
    assert.match(logs.error[0], /enablePersistence unavailable/);
});

test('the modular factories are gone from the service', () => {
    const body = code(FS);
    assert.ok(!/persistentLocalCache/.test(body), 'the modular cache factory must not survive');
    assert.ok(!/persistentMultipleTabManager/.test(body));
    assert.ok(!/localCache:/.test(body));
});

test('it uses the same compat call the dashboard has used all along', () => {
    // The dashboard was right; the student app was the outlier. One API now,
    // in one place: both ask MV.fb.ensure for the multi-tab cache, and it
    // makes the compat call.
    assert.equal(ensureOptions(DASH).persistence, 'multiTab');
    assert.equal(ensureOptions(FS).persistence, 'multiTab');
    assert.match(code(FBI), /db\.enablePersistence\(\{ synchronizeTabs: true \}\)/);
});

test('it is AWAITED, and before any other Firestore call', () => {
    // The SDK rejects enablePersistence outright once other calls have run.
    // MV.fb.ensure makes the call before it returns (fb-init.test.mjs pins
    // that order), so the ensure call must come before any use of this.db,
    // and its promise must be awaited before init() goes on.
    const body = code(FS);
    const ensured = body.indexOf('const fb = MV.fb.ensure(');
    assert.notEqual(ensured, -1, 'init starts Firebase through MV.fb.ensure');
    const dbSet = body.indexOf('this.db = fb.db;');
    assert.ok(dbSet > ensured, 'db from the handle, after the call');
    const at = body.indexOf('await fb.persistence');
    assert.ok(at > dbSet, 'the call must be awaited');
    // Nothing may touch this.db in between.
    const between = body.slice(ensured, at);
    assert.ok(!/this\.db\.(collection|doc|runTransaction|batch)/.test(between),
        'no Firestore operation may precede persistence');
    // And the Auth is taken only once the cache has been settled, as before.
    assert.ok(body.indexOf('this.auth = fb.auth;') > at);
});

test('the compat SDK really is what index.html loads — the premise', () => {
    // If the page ever moves to the modular build, the modular cache API
    // becomes correct again and the row is worth re-reading.
    assert.match(INDEX, /firebase-firestore-compat\.js/);
    assert.ok(!/firebase-firestore\.js"/.test(INDEX), 'not the modular build');
});

test('the offline promise the app makes is now backed by something', () => {
    // The copy the row falsified. It stays as written — it is true now.
    assert.match(OM, /holding your team's response on the device|offline\.saved/i);
});
