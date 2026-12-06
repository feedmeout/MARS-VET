/**
 * Buffered error reports uploaded without a consent check.
 *
 * send() has always gated correctly: guest mode returns early, and without
 * consent the payload is buffered to localStorage instead of sent. But
 * flushOfflineQueue() checked only that Firebase was initialised before
 * writing the whole buffer to `client_errors` — and install() arms it
 * unconditionally, via an `online` listener and a 4-second timer.
 *
 * So an error thrown before the consent screen was uploaded about four
 * seconds after load, whatever the student went on to choose. Declining
 * afterwards did not stop it; the upload had already happened.
 *
 * The tests drive the real module against a stubbed Firebase and a captured
 * timer, so they assert on what would actually be written.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const CONSENT_KEY = 'marsvet_research_consent';
const QUEUE_KEY = 'marsvet_error_queue';

// Load error-reporting.js with a fake Firestore that records writes, and hand
// back the levers install() would normally own: the 4s timer and the `online`
// listener.
function loadReporter({ storage = {} } = {}) {
    const store = new Map(Object.entries(storage));
    const writes = [];
    const timers = [];
    const listeners = {};

    const firestore = () => ({
        collection: (name) => ({
            add: async (payload) => { writes.push({ collection: name, payload }); return { id: 'x' }; },
        }),
    });
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const window = {
        // A signed-in page: the rules take a report only from one.
        firebase: { apps: [{}], firestore, auth: () => ({ currentUser: { uid: 'u1' }, onAuthStateChanged() {} }) },
        addEventListener: (evt, fn) => { (listeners[evt] = listeners[evt] || []).push(fn); },
        MARSVET_VERSION: { sha: 'test' },
    };
    const ctx = {
        window,
        firebase: window.firebase,
        localStorage,
        sessionStorage: { getItem: () => null, setItem() {} },
        document: { documentElement: { lang: 'en' } },
        location: { href: 'https://example.test/app' },
        navigator: { userAgent: 'test-agent' },
        console: { log() {}, warn() {}, error() {} },
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
        JSON, Date, Object, String, Promise, Math,
    };
    ctx.window.localStorage = localStorage;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/error-reporting.js'), ctx);

    return {
        writes,
        store,
        // install() registers exactly one 4s timer — that is the flush.
        fireDelayedFlush: () => timers.filter((t) => t.ms === 4000).forEach((t) => t.fn()),
        fireOnline: () => (listeners.online || []).forEach((fn) => fn()),
        api: ctx.window.MarsvetErrorReporting,
    };
}

const BUFFERED = JSON.stringify([
    { errorType: 'window.error', message: 'boom', url: 'https://example.test/app' },
]);

test('with no consent decision yet, nothing uploads', async () => {
    // The state a student is in while the consent screen is on screen.
    const r = loadReporter({ storage: { [QUEUE_KEY]: BUFFERED } });
    r.fireDelayedFlush();
    r.fireOnline();
    await new Promise((res) => setImmediate(res));
    assert.equal(r.writes.length, 0,
        `nothing may upload before a decision, got ${JSON.stringify(r.writes)}`);
    // …but the buffer survives, so a later consent still flushes it.
    assert.equal(r.store.get(QUEUE_KEY), BUFFERED, 'the buffer must be kept for a later consent');
});

test('an explicit decline never uploads', async () => {
    const r = loadReporter({ storage: {
        [QUEUE_KEY]: BUFFERED,
        [CONSENT_KEY]: JSON.stringify({ dataCollection: false, declined: true }),
    } });
    r.fireDelayedFlush();
    r.fireOnline();
    await new Promise((res) => setImmediate(res));
    assert.equal(r.writes.length, 0, 'a declined student must never have errors uploaded');
});

test('guest mode never uploads', async () => {
    const r = loadReporter({ storage: {
        [QUEUE_KEY]: BUFFERED,
        marsvet_guest_mode: 'true',
    } });
    r.fireDelayedFlush();
    r.fireOnline();
    await new Promise((res) => setImmediate(res));
    assert.equal(r.writes.length, 0, 'guest mode must never upload');
});

test('a revoked consent never uploads', async () => {
    // ConsentManager's revocation record already sets dataCollection:false, so
    // the case guards the flag being flipped on its own — matching how
    // ar-hotspots.js isGuestIdentity() treats it.
    const r = loadReporter({ storage: {
        [QUEUE_KEY]: BUFFERED,
        [CONSENT_KEY]: JSON.stringify({ dataCollection: true, revoked: true }),
    } });
    r.fireDelayedFlush();
    r.fireOnline();
    await new Promise((res) => setImmediate(res));
    assert.equal(r.writes.length, 0, 'a revoked record must not read as consent');
});

test('once consent is given the buffer uploads', async () => {
    // The fix must not break the feature: consenting is what releases the
    // buffered errors.
    const r = loadReporter({ storage: {
        [QUEUE_KEY]: BUFFERED,
        [CONSENT_KEY]: JSON.stringify({ dataCollection: true }),
    } });
    r.fireDelayedFlush();
    await new Promise((res) => setImmediate(res));
    assert.equal(r.writes.length, 1, 'the buffered error must upload after consent');
    assert.equal(r.writes[0].collection, 'client_errors');
    assert.equal(r.writes[0].payload.message, 'boom');
});

test('a consented flush drains the buffer so it cannot upload twice', async () => {
    const r = loadReporter({ storage: {
        [QUEUE_KEY]: BUFFERED,
        [CONSENT_KEY]: JSON.stringify({ dataCollection: true }),
    } });
    r.fireDelayedFlush();
    await new Promise((res) => setImmediate(res));
    r.fireOnline();
    await new Promise((res) => setImmediate(res));
    assert.equal(r.writes.length, 1,
        `the same payload must not upload twice, got ${r.writes.length}`);
    assert.equal(r.store.get(QUEUE_KEY), '[]', 'the buffer must be drained');
});

test('the flush path checks consent, not just Firebase init', () => {
    // Source guard: the defect was that flushOfflineQueue's only precondition
    // was `firebase.apps.length`, while send() checked properly. If the checks
    // are ever reordered below that early return, the bug is back.
    const src = read('ar-app/js/error-reporting.js');
    const fn = src.slice(src.indexOf('function flushOfflineQueue()'),
                         src.indexOf('function send('));
    const guestAt = fn.indexOf('if (isGuestMode()) return;');
    const consentAt = fn.indexOf('if (!hasConsented()) return;');
    const firebaseAt = fn.indexOf('firebase.apps.length');
    assert.ok(guestAt !== -1, 'flushOfflineQueue must check guest mode');
    assert.ok(consentAt !== -1, 'flushOfflineQueue must check consent');
    assert.ok(guestAt < firebaseAt && consentAt < firebaseAt,
        'the consent checks must run before the Firebase-init early return');
});
