/**
 * js/error-reporting.js files a crash report only from a signed-in page,
 * and files the buffered ones as soon as the page's sign-in lands.
 *
 * firestore.rules now take a client_errors create only with
 * `request.auth != null` (an anonymous user will do); before, anyone with the
 * shipped web config could write the collection without signing in. The
 * reporter wrote whenever the Firebase app existed and consent was on, so on
 * the login pages, and in the first seconds of every page while the SDK
 * restores its user, the write would now be refused. It is not lost: send()
 * buffers a refused report, and the flush leaves a failed one in place. But
 * waiting for a user is cleaner than racing the rule, and a page that signs
 * in must not wait for the next 'online' event to file what it buffered.
 * Pinned, against the real module in a vm:
 *   1. with no user, send() buffers and the flush uploads nothing;
 *   2. the sign-in itself flushes the buffer;
 *   3. a page with no auth SDK keeps its reports for a page that has one.
 *
 * Fails against the unmodified tree: 2 of 3 (cases 1 and 3: it uploaded
 * with no user; case 2 held, because the old code uploaded at once).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readFileSync(resolve(repo, 'ar-app/js/error-reporting.js'), 'utf8');
const QUEUE_KEY = 'marsvet_error_queue';
const tick = () => new Promise((r) => setImmediate(r));

function realm({ withAuth = true } = {}) {
    const store = new Map();
    const added = [];
    const listeners = [];
    const auth = { currentUser: null, onAuthStateChanged: (fn) => listeners.push(fn) };
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const firestore = () => ({ collection: () => ({ add: (p) => { added.push(p); return Promise.resolve({ id: 'x' }); } }) });
    const ctx = {
        console: { warn() {}, error() {}, log() {} },
        localStorage,
        setTimeout: () => 0,
        clearTimeout: () => {},
        Promise, JSON, Object, Array, String, Number, Date, Math, Error,
        navigator: { userAgent: 'test', onLine: true },
    };
    ctx.window = ctx;
    ctx.window.addEventListener = () => {};
    ctx.window.location = { href: 'https://x/y' };
    ctx.document = { documentElement: { lang: 'el' } };
    ctx.firebase = withAuth ? { apps: [{}], firestore, auth: () => auth } : { apps: [{}], firestore };
    store.set('marsvet_research_consent', JSON.stringify({ dataCollection: true, declined: false, revoked: false }));
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    return {
        added, store, auth,
        report: (m) => ctx.window.MarsvetErrorReporting.reportError(m, ''),
        flush: () => ctx.window.MarsvetErrorReporting.flush(),
        queue: () => JSON.parse(store.get(QUEUE_KEY) || '[]'),
        signIn: () => { auth.currentUser = { uid: 'anon-1' }; listeners.forEach((fn) => fn(auth.currentUser)); },
    };
}

test('with no user, a report is buffered and the flush uploads nothing', async () => {
    const r = realm();
    r.report('boom');
    r.flush();
    await tick();
    assert.equal(r.added.length, 0, 'nothing went to the rules to be refused');
    assert.equal(r.queue().length, 1, 'the report waits in the buffer');
});

test('the sign-in itself flushes what was buffered', async () => {
    const r = realm();
    r.report('boom');
    r.flush();
    await tick();
    r.signIn();
    await tick(); await tick();
    assert.equal(r.added.length, 1, 'filed once the page had a user');
    assert.equal(r.added[0].message, 'boom');
    assert.equal(r.queue().length, 0);
});

test('a page with no auth SDK keeps its reports for a page that has one', async () => {
    const r = realm({ withAuth: false });
    r.report('boom');
    r.flush();
    await tick();
    assert.equal(r.added.length, 0);
    assert.equal(r.queue().length, 1);
});
