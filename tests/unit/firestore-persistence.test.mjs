/**
 * Firestore offline persistence was NEVER enabled on the student app.
 *
 *     this.db.settings({
 *         localCache: firebase.firestore.persistentLocalCache({
 *             tabManager: firebase.firestore.persistentMultipleTabManager()
 *         })
 *     });
 *
 * `persistentLocalCache` and `persistentMultipleTabManager` are MODULAR v9
 * factories. index.html loads firebase-firestore-compat.js 9.22.0, whose
 * `firebase.firestore` namespace does not have them — so the expression threw
 * `TypeError: ... is not a function` before settings() was ever reached.
 *
 * And the catch only handled `err.code === 'failed-precondition'` and
 * `'unimplemented'`. A TypeError has no `.code`, so both branches missed and
 * the error was swallowed in total silence. No cache was ever configured, and
 * nothing anywhere said so.
 *
 * The consequence is the offline data loss the app explicitly promises will
 * not happen. With no IndexedDB cache, a write made offline lives only in the
 * SDK's volatile in-memory mutation queue: a reload, a tab close, or a mobile
 * background-eviction — routine on a phone mid-class — discards it
 * permanently, while offline-manager tells the student "we're holding your
 * team's response on the device, and it will upload automatically the moment
 * the connection returns".
 *
 * The teacher dashboard has used the correct compat call all along.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const FS = read('ar-app/analytics/firebase-service.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const INDEX = read('ar-app/index.html');
const OM = read('ar-app/js/offline-manager.js');

// Code only — the fix quotes the broken call in its own comment.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * The real persistence block, lifted from init() and executed against a fake
 * db. Reports what was called and what was logged.
 */
async function runPersistence({ enablePersistence, missing = false } = {}) {
    const start = FS.indexOf('this.persistenceEnabled = false;');
    assert.notEqual(start, -1, 'the persistence block must still exist');
    const end = FS.indexOf('this.auth = firebase.auth();', start);
    assert.notEqual(end, -1);
    const body = FS.slice(start, end);
    assert.ok(body.length > 300, 'the extracted block must not be truncated');

    const logs = { warn: [], error: [] };
    const self = {
        db: missing ? {} : { enablePersistence },
    };
    // eslint-disable-next-line no-new-func
    const fn = new Function('console', `return (async function () { ${body} }).bind(this);`)
        .call(self, { warn: (...a) => logs.warn.push(a.join(' ')),
                      error: (...a) => logs.error.push(a.join(' ')) });
    await fn();
    return { self, logs };
}

test('persistence is now actually enabled, with tab sync', async () => {
    // The finding.
    let opts = null;
    const { self } = await runPersistence({
        enablePersistence: async (o) => { opts = o; },
    });
    assert.deepEqual(opts, { synchronizeTabs: true });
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
    // The dashboard was right; the student app was the outlier. One API now.
    assert.match(code(DASH), /this\.db\.enablePersistence\(\{ synchronizeTabs: true \}\)/);
    assert.match(code(FS), /await this\.db\.enablePersistence\(\{ synchronizeTabs: true \}\)/);
});

test('it is AWAITED, and before any other Firestore call', () => {
    // The SDK rejects enablePersistence outright once other calls have run.
    const body = code(FS);
    // Anchored on the AWAITED call. The bare name finds the `typeof
    // this.db.enablePersistence !== 'function'` guard a few lines earlier,
    // which is of course not preceded by `await`.
    const at = body.indexOf('await this.db.enablePersistence');
    assert.notEqual(at, -1, 'the call must be awaited');
    const dbCreated = body.indexOf('this.db = firebase.firestore();');
    assert.ok(dbCreated !== -1 && dbCreated < at, 'db first');
    // Nothing may touch this.db in between.
    const between = body.slice(dbCreated + 'this.db = firebase.firestore();'.length, at);
    assert.ok(!/this\.db\.(collection|doc|runTransaction|batch)/.test(between),
        'no Firestore operation may precede persistence');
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
