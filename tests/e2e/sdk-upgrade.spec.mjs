/**
 * The Firebase SDK upgrade on a device that already ran the old one: the
 * browser's IndexedDB, which the SDK cannot take back to an older version.
 *
 * Firestore keeps its offline cache and the queue of writes not yet sent in
 * IndexedDB, in a database whose version is the SDK's schema version
 * (SCHEMA_VERSION in the SDK's indexeddb_schema.ts): 15 in 9.22.0, 18 in
 * 12.19.0. Opening it with a newer SDK migrates it (16 clears the client-side
 * index stores, 17 adds a globals store, 18 clears the index stores again on
 * WebKit only; none touches the cached documents or the queued writes), and
 * an older SDK cannot open it again: IndexedDB refuses a lower version. Auth
 * keeps the signed-in user in a database of its own (firebaseLocalStorageDb,
 * version 1 in both SDKs). Each test runs on the local emulators, in one
 * browser context, so the pages share one origin's IndexedDB, as the tabs of
 * one device do:
 *
 *   1. Upgrade. On 9.22.0 a teacher signs in and saves while the device is
 *      offline; the write waits in IndexedDB; the tab closes. The device comes
 *      back online and opens the real analytics dashboard, which runs 12.x and
 *      starts Firestore with the offline cache (analytics/firebase-service.js):
 *      the cache is migrated, the teacher is still signed in, and the queued
 *      write reaches the server. MARSVET_clearFirestoreCache (the sign-out
 *      sweep) then deletes the migrated cache. The hub, on 12.x, opens for the
 *      same teacher without a new sign-in.
 *   2. Rollback. A device that ran 12.x opens 9.22.0: the cache cannot be
 *      opened, enablePersistence rejects with failed-precondition (the code the
 *      pages' catch already handles) and the SDK runs on a memory cache. The
 *      page works and its writes reach the server; a write queued under 12.x
 *      stays queued, and reaches the server once 12.x opens again.
 *      12.x itself no longer reports such a failure through enablePersistence:
 *      the promise resolves at once, and the SDK opens IndexedDB at the first
 *      Firestore call, falling back to memory there with a console warning.
 *   3. An old tab still open. While a 9.22.0 tab holds the cache, a 12.x tab
 *      cannot upgrade it (both SDKs ignore the "versionchange" event unless the
 *      database is being deleted). The new tab's Firestore calls wait, without
 *      an error, while Auth and the old tab keep working; once the old tab
 *      closes, the new tab migrates the cache and sends what it was holding,
 *      without a reload.
 *
 * The old SDK is served from tests/e2e/fixtures/firebase-sdk/9.22.0 (the
 * published build, pinned by unit/firebase-sdk-vendored.test.mjs) through a
 * route, never from the site. The tests run on a small page of the test's own
 * (served by a route too, so it is granted Chrome's local-network-access
 * permission to reach the emulators), made of the site's firebase-config.js, js/shared/mv-core.js and
 * js/fb/fb-init.js, which starts Firebase with the options the student app and
 * the dashboards pass (MV.fb.ensure({ persistence: 'multiTab' })).
 *
 * Runs only under `npm run test:flows` (tests/flows-rig.mjs), beside
 * emulator-flows.spec.mjs, and with the same fence: every request off loopback
 * is aborted, and a test fails if a page tried a Google API host.
 */

import { test, expect, prepareContext } from '../fixtures.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as emu from './fixtures/emulator-rest.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ON = process.env.FLOWS_EMULATOR === '1';
const LOOPBACK = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/;

test.skip(({ baseURL }) => !LOOPBACK.test(baseURL || ''), 'the upgrade checks run only against a loopback server');
test.skip(!ON, 'emulator flows rig only: npm run test:flows');
test.skip(({ isMobile, browserName }) => isMobile || browserName !== 'chromium', 'the upgrade checks run on desktop chromium');
test.describe.configure({ mode: 'default' });

// ─── The two SDKs ───────────────────────────────────────────────────────────

const OLD = '9.22.0';
const OLD_DIR = resolve(here, 'fixtures', 'firebase-sdk', OLD);
const VENDOR = resolve(here, '..', '..', 'ar-app', 'vendor', 'firebase');
const NEW = readdirSync(VENDOR).find((n) => /^\d+\.\d+\.\d+$/.test(n));
const manifest = (dir) => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const SDKS = {
    [OLD]: { base: `/__sdk/${OLD}`, files: manifest(OLD_DIR).files },
    [NEW]: { base: `/vendor/firebase/${NEW}`, files: manifest(join(VENDOR, NEW)).files },
};
const SCHEMA = { [OLD]: 15, [NEW]: 18 };
const FS_DB = `firestore/[DEFAULT]/${emu.PROJECT}/main`;

/** The test's page: the site's start-up code on the SDK `version`, nothing else. */
function harnessPage(version) {
    const sdk = SDKS[version];
    const tag = (f) => `<script src="${sdk.base}/${f}" integrity="${sdk.files[f]}"></script>`;
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>SDK ${version}</title>
<script src="/js/shared/mv-core.js"></script>
${tag('firebase-app-compat.js')}
${tag('firebase-auth-compat.js')}
${tag('firebase-firestore-compat.js')}
<script src="/firebase-config.js"></script>
<script src="/js/fb/fb-init.js"></script>
<script src="/__sdk-harness.js"></script>
</head><body><p>Firebase SDK ${version}</p></body></html>`;
}

// Starts Firebase as analytics/firebase-service.js does, makes the first
// Firestore call, and says how it went. 9.22.0 opened IndexedDB inside
// enablePersistence and rejected it on failure; 12.x only records the request
// there (the promise resolves at once) and opens IndexedDB at the first call
// that needs Firestore, where a failure falls back to memory with the SDK's
// warning "Falling back to memory cache". Both are caught here.
const HARNESS_JS = `window.__harness = (async function () {
    var warnings = [];
    var warn = console.warn;
    console.warn = function () { warnings.push(Array.prototype.map.call(arguments, String).join(' ')); return warn.apply(console, arguments); };
    var fb = MV.fb.ensure({ appCheck: true, persistence: 'multiTab', authPersistence: 'local', onMissingConfig: 'throw' });
    var out = { sdk: firebase.SDK_VERSION, persistence: 'indexeddb', rejected: false, code: null, message: null, firstRead: null };
    try { await fb.persistence; } catch (e) {
        out.persistence = 'memory'; out.rejected = true; out.code = e && e.code; out.message = String(e && e.message);
    }
    var user = await new Promise(function (r) { var u = fb.auth.onAuthStateChanged(function (x) { u(); r(x); }); });
    out.uid = user ? user.uid : null;
    try {
        await firebase.firestore().collection('teacherConditions').limit(1).get({ source: 'cache' });
        out.firstRead = 'ok';
    } catch (e) { out.firstRead = 'failed: ' + (e && e.code) + ': ' + (e && e.message); }
    console.warn = warn;
    var fellBack = warnings.filter(function (w) { return /Falling back to memory cache/.test(w); })[0];
    if (fellBack && !out.rejected) {
        out.persistence = 'memory';
        out.code = (/code=([a-z-]+)/.exec(fellBack) || [])[1] || null;
        out.message = fellBack;
    }
    return out;
})();`;

// ─── The emulators, and the fence ───────────────────────────────────────────

const hostPort = (v, fallback) => Number(String(v || '').split(':').pop()) || fallback;
const PAGE_PORTS = {
    fsPort: hostPort(process.env.FIRESTORE_EMULATOR_HOST, 8180),
    authPort: hostPort(process.env.FIREBASE_AUTH_EMULATOR_HOST, 9199),
};
const GOOGLE_API = /(^|\.)(googleapis\.com|firebaseio\.com|firebaseapp\.com|web\.app|cloudfunctions\.net|run\.app|google\.com)$/;
const isLoopback = (url) => url.protocol === 'data:' || url.protocol === 'blob:'
    || ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
const attempts = [];
const contexts = [];

const TEACHER = { uid: 'upgrade-teacher', email: 'upgrade-teacher@example.test', password: 'upgrade-pass-1', name: 'Upgrade Teacher' };

async function seedTeacher() {
    const now = new Date();
    await emu.createAccount({ uid: TEACHER.uid, email: TEACHER.email, password: TEACHER.password, displayName: TEACHER.name });
    await emu.setDoc(`teachers/${TEACHER.uid}`, {
        uid: TEACHER.uid, name: TEACHER.name, email: TEACHER.email, role: 'teacher', activated: true, activatedAt: now, createdAt: now,
    });
    await emu.setDoc(`teacherConditions/${TEACHER.uid}`, { assignments: {}, ownerUid: TEACHER.uid, updatedAt: 'seeded' });
}

/** One device: a context with the emulator opt-in, the old SDK's route and the fence. */
async function device(browser) {
    // The test's page comes from a route, not from the loopback server, so
    // Chrome counts it outside the loopback address space and, without this
    // permission, refuses its requests to the emulators (Local Network Access).
    const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block', permissions: ['local-network-access'] });
    contexts.push(context);
    await prepareContext(context);
    await context.addInitScript((ports) => { window.MARSVET_USE_EMULATOR = ports; }, PAGE_PORTS);
    await context.route((url) => !isLoopback(url), (route) => {
        attempts.push(route.request().url());
        return route.abort('blockedbyclient');
    });
    await context.route('**/__sdk/9.22.0/*', (route) => route.fulfill({
        path: join(OLD_DIR, new URL(route.request().url()).pathname.split('/').pop()),
        contentType: 'text/javascript; charset=utf-8',
    }));
    await context.route('**/__sdk-harness.js', (route) => route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: HARNESS_JS }));
    await context.route('**/__sdk-page-*.html', (route) => {
        const version = /__sdk-page-([\d.]+)\.html/.exec(route.request().url())[1];
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: harnessPage(version) });
    });
    return context;
}

/** Opens the test's page on SDK `version` and waits for its first Firestore call. */
async function openHarness(context, version) {
    const page = await context.newPage();
    await page.goto(`/__sdk-page-${version}.html`);
    const state = await page.evaluate(() => window.__harness);
    expect(state.sdk, 'the page runs the SDK it was given').toBe(version);
    return { page, state };
}

/** Firestore's database in this origin's IndexedDB: its version and its queued writes. */
const cacheState = (page, name = FS_DB) => page.evaluate(async (dbName) => {
    const listed = (await indexedDB.databases()).find((d) => d.name === dbName);
    if (!listed) return null;
    // Opened without a version (no upgrade), read, and closed at once: an open
    // connection would block the SDK's own upgrade. Never called while an
    // upgrade is waiting: this open would queue behind it.
    const db = await new Promise((ok, fail) => {
        const req = indexedDB.open(dbName);
        req.onsuccess = () => ok(req.result);
        req.onerror = () => fail(req.error);
    });
    try {
        if (!db.objectStoreNames.contains('mutations')) return { version: db.version, queued: 0 };
        const queued = await new Promise((ok, fail) => {
            const req = db.transaction('mutations', 'readonly').objectStore('mutations').count();
            req.onsuccess = () => ok(req.result);
            req.onerror = () => fail(req.error);
        });
        return { version: db.version, queued };
    } finally {
        db.close();
    }
}, name);

const signIn = (page) => page.evaluate(({ email, password }) =>
    firebase.auth().signInWithEmailAndPassword(email, password).then((c) => c.user.uid), TEACHER);

/** Saves the class's research pin, as the hub's settings do; not awaited (offline it waits for the server). */
const queueWrite = (page, tag) => page.evaluate(({ uid, tag }) => {
    window.__write = firebase.firestore().collection('teacherConditions').doc(uid)
        .set({ assignments: { 'Upgrade class': 'asymmetric' }, ownerUid: uid, updatedAt: tag }, { merge: true })
        .then(() => 'sent', (e) => 'failed: ' + (e && e.code));
}, { uid: TEACHER.uid, tag });

/** The version of Firestore's database, read without opening it. */
const cacheVersion = (page) => page.evaluate(async (n) =>
    ((await indexedDB.databases()).find((d) => d.name === n) || {}).version || null, FS_DB);

/** What `window.<name>` has settled to, or 'pending' if it has not settled. */
const settled = (page, name) => page.evaluate((n) =>
    Promise.race([window[n], new Promise((r) => setTimeout(() => r('pending'), 100))]), name);

const serverTag = async () => ((await emu.readDoc(`teacherConditions/${TEACHER.uid}`)) || {}).updatedAt;

test.beforeEach(async () => {
    attempts.length = 0;
    await emu.clearFirestore();
    await emu.clearAuth();
    await seedTeacher();
});

test.afterEach(async () => {
    await Promise.all(contexts.splice(0).map((c) => c.close()));
    // Offline, Firestore's WebChannel checks the connection by loading an image
    // from www.google.com (cleardot.gif); it is aborted with the rest, and is
    // no API call.
    const googleApi = attempts.filter((u) => GOOGLE_API.test(new URL(u).hostname)
        && new URL(u).hostname !== 'fonts.googleapis.com' && !u.startsWith('https://www.google.com/images/cleardot.gif'));
    expect(googleApi, 'no page may reach a Google API or Firebase host; only the emulators').toEqual([]);
});

// ─── 1. Upgrade ─────────────────────────────────────────────────────────────

test(`a write queued offline on ${OLD} reaches the server from ${NEW}, and the teacher stays signed in`, async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await device(browser);

    await test.step(`on ${OLD}: sign in, go offline, save, close the tab`, async () => {
        const { page, state } = await openHarness(context, OLD);
        expect(state, `the offline cache is on under ${OLD}`).toMatchObject({ persistence: 'indexeddb', firstRead: 'ok' });
        expect(await signIn(page)).toBe(TEACHER.uid);
        // Offline before Firestore's first request, so no open stream can carry the write.
        await context.setOffline(true);
        await queueWrite(page, `queued on ${OLD}`);
        await expect.poll(() => cacheState(page), { message: 'the write waits in IndexedDB' })
            .toEqual({ version: SCHEMA[OLD], queued: 1 });
        expect(await serverTag(), 'and has not reached the server').toBe('seeded');
        await page.close();
    });

    await context.setOffline(false);
    expect(await serverTag(), 'nothing sends it while no page runs Firestore').toBe('seeded');

    await test.step(`on ${NEW}: the analytics dashboard migrates the cache and sends the write`, async () => {
        const page = await context.newPage();
        await page.goto('/analytics/teacher-dashboard.html');
        const state = await page.evaluate(async () => {
            await window.FirebaseService._initPromise;
            await window.FirebaseService._authReady;
            return {
                sdk: firebase.SDK_VERSION,
                persistence: window.FirebaseService.persistenceEnabled,
                uid: firebase.auth().currentUser && firebase.auth().currentUser.uid,
            };
        });
        expect(state, `the dashboard runs ${NEW} with the offline cache, signed in as the teacher from ${OLD}`)
            .toEqual({ sdk: NEW, persistence: true, uid: TEACHER.uid });
        await expect.poll(serverTag, { timeout: 30_000, message: `the write queued on ${OLD} reaches the server` })
            .toBe(`queued on ${OLD}`);
        await expect.poll(() => cacheState(page), { message: 'the cache is migrated, its queue empty' })
            .toEqual({ version: SCHEMA[NEW], queued: 0 });

        // The sign-out sweep on the migrated cache.
        expect(await page.evaluate(() => window.MARSVET_clearFirestoreCache())).toBe(true);
        expect(await cacheState(page), 'the sign-out sweep deleted the cache').toBeNull();
        await page.close();
    });

    await test.step(`the hub on ${NEW} opens for the teacher signed in under ${OLD}`, async () => {
        const page = await context.newPage();
        await page.goto('/hub.html');
        await expect.poll(() => page.evaluate(() => ({
            path: location.pathname,
            shown: getComputedStyle(document.documentElement).visibility !== 'hidden',
            email: (window.firebase && firebase.auth && firebase.auth().currentUser || {}).email || null,
        })), { timeout: 30_000 }).toEqual({ path: '/hub.html', shown: true, email: TEACHER.email });
        const auth = await page.evaluate(async () => {
            const dbs = await indexedDB.databases();
            return dbs.filter((d) => d.name === 'firebaseLocalStorageDb').map((d) => d.version);
        });
        expect(auth, 'one Auth database, the same version in both SDKs').toEqual([1]);
    });
});

// ─── 2. Rollback ────────────────────────────────────────────────────────────

test(`a rollback to ${OLD} runs on a memory cache and keeps ${NEW}'s queued write for later`, async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await device(browser);

    await test.step(`on ${NEW}: sign in, go offline, save, close the tab`, async () => {
        const { page, state } = await openHarness(context, NEW);
        expect(state).toMatchObject({ persistence: 'indexeddb', firstRead: 'ok' });
        await signIn(page);
        await context.setOffline(true);
        await queueWrite(page, `queued on ${NEW}`);
        await expect.poll(() => cacheState(page)).toEqual({ version: SCHEMA[NEW], queued: 1 });
        await page.close();
    });
    await context.setOffline(false);

    await test.step(`on ${OLD}: the cache cannot be opened; the page runs on memory and works`, async () => {
        const { page, state } = await openHarness(context, OLD);
        expect(state, `${OLD}'s enablePersistence rejects, with the code the pages' catch handles (analytics/firebase-service.js)`)
            .toMatchObject({ persistence: 'memory', rejected: true, code: 'failed-precondition', firstRead: 'ok' });
        expect(state.message).toContain('A newer version of the Firestore SDK was previously used');
        expect(state.uid, 'the Auth database opens in either SDK').toBe(TEACHER.uid);
        await queueWrite(page, `sent on ${OLD}`);
        expect(await page.evaluate(() => window.__write)).toBe('sent');
        expect(await serverTag()).toBe(`sent on ${OLD}`);
        expect(await cacheState(page), `the ${NEW} cache is left as it was, its write still queued`)
            .toEqual({ version: SCHEMA[NEW], queued: 1 });
        await page.close();
    });

    await test.step(`back on ${NEW}: the queued write is sent`, async () => {
        const { page, state } = await openHarness(context, NEW);
        expect(state).toMatchObject({ persistence: 'indexeddb', firstRead: 'ok' });
        await expect.poll(serverTag, { timeout: 30_000 }).toBe(`queued on ${NEW}`);
        await expect.poll(() => cacheState(page)).toEqual({ version: SCHEMA[NEW], queued: 0 });
    });
});

test(`on ${NEW} a cache it cannot open falls back to memory at the first call, and enablePersistence resolves regardless`, async ({ browser }) => {
    const context = await device(browser);
    // The database as a later SDK would leave it: one version above this one's.
    const page = await context.newPage();
    await page.goto('/404-sdk-upgrade');
    await page.evaluate(({ name, version }) => new Promise((ok, fail) => {
        const req = indexedDB.open(name, version);
        req.onsuccess = () => { req.result.close(); ok(); };
        req.onerror = () => fail(req.error);
    }), { name: FS_DB, version: SCHEMA[NEW] + 1 });
    await page.close();

    const { page: harness, state } = await openHarness(context, NEW);
    expect(state, 'the promise the pages await resolves; the SDK falls back, with its warning, at the first call')
        .toMatchObject({ persistence: 'memory', rejected: false, code: 'failed-precondition', firstRead: 'ok' });
    await signIn(harness);
    await queueWrite(harness, `sent on ${NEW} from memory`);
    expect(await harness.evaluate(() => window.__write)).toBe('sent');
    expect(await serverTag()).toBe(`sent on ${NEW} from memory`);
});

// ─── 3. An old tab still open ───────────────────────────────────────────────

test(`a ${NEW} tab opened beside a ${OLD} tab waits for it to close, then migrates the cache and sends its writes`, async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await device(browser);

    const old = await openHarness(context, OLD);
    expect(old.state).toMatchObject({ persistence: 'indexeddb', firstRead: 'ok' });
    await signIn(old.page);
    await expect.poll(() => cacheState(old.page)).toEqual({ version: SCHEMA[OLD], queued: 0 });

    // Opened without waiting for its first Firestore call: that call waits for
    // the upgrade, and the upgrade for the old tab's connection to close.
    const fresh = await context.newPage();
    await fresh.goto(`/__sdk-page-${NEW}.html`);
    await queueWrite(fresh, `queued on ${NEW} beside ${OLD}`);
    await fresh.waitForTimeout(3000);
    expect(await settled(fresh, '__harness'), `the ${NEW} tab's first Firestore call waits; no error, no fallback`).toBe('pending');
    expect(await settled(fresh, '__write'), 'and so does its write').toBe('pending');
    expect(await cacheVersion(fresh), 'the cache is not upgraded').toBe(SCHEMA[OLD]);
    expect(await fresh.evaluate(() => firebase.auth().currentUser && firebase.auth().currentUser.uid), 'Auth works').toBe(TEACHER.uid);

    await queueWrite(old.page, `sent on ${OLD} beside ${NEW}`);
    expect(await old.page.evaluate(() => window.__write), `the ${OLD} tab keeps working`).toBe('sent');
    expect(await serverTag()).toBe(`sent on ${OLD} beside ${NEW}`);

    await old.page.close();
    const state = await fresh.evaluate(() => window.__harness);
    expect(state, `with the old tab closed, the ${NEW} tab goes on, with the offline cache, without a reload`)
        .toMatchObject({ sdk: NEW, persistence: 'indexeddb', firstRead: 'ok', uid: TEACHER.uid });
    expect(await fresh.evaluate(() => window.__write)).toBe('sent');
    expect(await serverTag(), 'its waiting write reaches the server').toBe(`queued on ${NEW} beside ${OLD}`);
    expect(await cacheState(fresh), 'the cache is migrated').toEqual({ version: SCHEMA[NEW], queued: 0 });
});
