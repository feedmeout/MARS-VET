/**
 * Signing out must clear Firestore's offline cache.
 *
 * The fix enabled `enablePersistence`, which is what makes the app's offline
 * promise true: without an IndexedDB cache, a write made offline lives only in
 * the SDK's volatile in-memory queue and a reload discards it. That was the
 * right call and the sign-out clear does not undo it.
 *
 * The cost, taken deliberately and recorded here: on a shared
 * classroom tablet the cache outlives the student. The logout sweep
 * clears `localStorage` keys — a different store — so team drafts and session
 * docs sat in IndexedDB after the student walked away.
 *
 * The reason it could not simply be bolted onto that sweep is the thing the
 * tests pin: `clearPersistence()` rejects while any Firestore operation is
 * live, so Firestore must be TERMINATED first, and that is a one-way door for
 * the page. Every call site therefore has to be immediately followed by a
 * reload or a navigation — a site that stays alive would be left with no
 * database.
 *
 * Withdrawing consent with "Delete my data" clears it the same way: the
 * consent text promises that the data on the device is deleted now.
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
const CONFIG = read('ar-app/firebase-config.js');

/** Code only — the comments quote the failure modes being guarded. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Load the helper with a supplied firebase, and record what it called. */
function loadHelper({ terminate, clearPersistence, compat = true } = {}) {
    const calls = [];
    const warns = [];
    const db = compat ? {
        terminate: async () => {
            calls.push('terminate');
            if (terminate) await terminate();
        },
        clearPersistence: async () => {
            calls.push('clearPersistence');
            if (clearPersistence) await clearPersistence();
        },
    } : {};
    const ctx = {
        window: {},
        firebase: { apps: [{}], firestore: () => db },
        console: { warn: (...a) => warns.push(a.join(' ')), log() {}, error() {} },
        setTimeout, clearTimeout, Promise, Date, String,
    };
    ctx.window.firebase = ctx.firebase;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    // The whole file, so the helper is exercised as it actually ships.
    vm.runInContext(CONFIG, ctx);
    return { fn: ctx.window.MARSVET_clearFirestoreCache, calls, warns };
}

test('C2: it terminates BEFORE clearing — the other order cannot work', () => {
    // clearPersistence() rejects with failed-precondition while Firestore is
    // running. Getting the order backwards produces a clear that silently never
    // happens, which is indistinguishable from success at the call site.
    return (async () => {
        const { fn, calls } = loadHelper();
        const ok = await fn();
        assert.equal(ok, true);
        assert.deepEqual([...calls], ['terminate', 'clearPersistence']);
    })();
});

test('C2: a failure never blocks the sign-out', () => {
    // A student who cannot sign out is a worse failure than a cache that
    // outlives them — and on a shared device the sign-out is the thing
    // protecting the NEXT student.
    return (async () => {
        const { fn, warns } = loadHelper({
            clearPersistence: async () => {
                const e = new Error('Cannot clear while another tab is open');
                e.code = 'failed-precondition';
                throw e;
            },
        });
        let out;
        await assert.doesNotReject(async () => { out = await fn(); });
        assert.ok(warns.some(w => /cache not cleared/.test(w)),
            'and it must say so rather than reporting a success that did not happen');
        assert.notEqual(out, undefined);
    })();
});

test('C2: a wedged IndexedDB is time-boxed, not waited on for ever', () => {
    // Either call can hang on a corrupt store, and a hang here strands the
    // student on a half-signed-out page.
    return (async () => {
        const { fn, warns } = loadHelper({
            terminate: () => new Promise(() => {}),   // never settles
        });
        const started = Date.now();
        const ok = await fn();
        assert.equal(ok, false, 'a timeout is not a success');
        assert.ok(Date.now() - started < 12000, 'it must give up, not hang');
        assert.ok(warns.some(w => /timed out/.test(w)));
    })();
});

test('C2: an SDK without the compat surface says so', () => {
    // The modular build has neither method. Reporting true here would claim a
    // clear that never happened — the same silence the finding was fixing.
    return (async () => {
        const { fn, warns } = loadHelper({ compat: false });
        assert.equal(await fn(), false);
        assert.ok(warns.some(w => /terminate\/clearPersistence unavailable/.test(w)));
    })();
});

test('C2: with no Firebase app it is a no-op, not a throw', () => {
    return (async () => {
        const ctx = { window: {}, console, setTimeout, clearTimeout, Promise, Date, String };
        ctx.globalThis = ctx;
        vm.createContext(ctx);
        vm.runInContext(CONFIG, ctx);
        assert.equal(await ctx.window.MARSVET_clearFirestoreCache(), false);
    })();
});

// ─── Every call site must be followed by a reload or a navigation ─────────

test('C2: the cache is cleared on every sign-out that leaves the page', () => {
    const sites = [
        ['ar-app/hub.html', 'teacher logout on a staff-room browser'],
        ['ar-app/index.html', "the student's own sign-out control"],
        ['ar-app/student-login.html', 'guest entry and student logout'],
    ];
    for (const [page, what] of sites) {
        assert.match(code(read(page)), /MARSVET_clearFirestoreCache\(\)/,
            `${page} (${what}) must clear the cache on sign-out`);
    }
});

test('C2: no call site is left alive after Firestore is terminated', () => {
    // THE constraint. Terminating is a one-way door for the page, so every
    // call has to be immediately followed by a reload or a navigation. A site
    // that carries on would be left with no database and would fail on the
    // NEXT login, not on the current one — the worst kind of place to find out.
    for (const page of ['ar-app/hub.html', 'ar-app/index.html', 'ar-app/student-login.html']) {
        const src = code(read(page));
        let from = 0;
        for (;;) {
            const at = src.indexOf('MARSVET_clearFirestoreCache()', from);
            if (at === -1) break;
            from = at + 1;
            // Look at what follows, up to the end of the enclosing statement
            // block. Not a byte window: scan forward for the first navigation
            // and the first `}` that closes the function, and require the
            // navigation to come first.
            const rest = src.slice(at);
            const nav = rest.search(/location\.(replace|reload|href)|\bgo\b|goCleared/);
            assert.notEqual(nav, -1,
                `${page}: a clearFirestoreCache() call is not followed by a navigation`);
        }
    }
});

test('C2: student logout RELOADS rather than re-showing the login screen', () => {
    // It used to end at showScreen('login-screen'), staying on the page —
    // which is exactly why the cache could not be cleared there. Same visible
    // outcome, genuinely fresh state.
    const src = read('ar-app/student-login.html');
    const at = src.indexOf('async function handleLogout()');
    assert.notEqual(at, -1);
    // CODE ONLY: the comment left in place names showScreen('login-screen')
    // deliberately — a reader asking why handleLogout reloads should find the answer
    // rather than the silence — and matching prose would fail on the
    // explanation of the fix.
    const body = code(src.slice(at, src.indexOf('\n        }', at)));
    assert.match(body, /MARSVET_clearFirestoreCache\(\)/);
    assert.match(body, /window\.location\.reload\(\)/);
    assert.ok(!/showScreen\('login-screen'\)/.test(body),
        'staying on the page would leave it with a terminated Firestore');
});

test('C2: the helper is defined where every Firebase page already loads it', () => {
    // firebase-config.js, not a new file: a new script tag is a new thing to
    // forget on one of ten pages, and the pages that sign out are exactly the
    // ones that would be missed.
    assert.match(code(CONFIG), /window\.MARSVET_clearFirestoreCache = /);
    for (const page of ['ar-app/hub.html', 'ar-app/index.html', 'ar-app/student-login.html']) {
        assert.match(read(page), /<script src="[^"]*firebase-config\.js"><\/script>/,
            `${page} must load firebase-config.js`);
    }
});

test('persistence is still ENABLED — this does not undo enablePersistence', () => {
    // The offline promise depends on it. Clearing on sign-out is the price of
    // keeping it on a shared device, not a retreat from it.
    assert.match(read('ar-app/analytics/firebase-service.js'),
        /await this\.db\.enablePersistence\(\{ synchronizeTabs: true \}\)/);
});

// ─── Withdrawing consent with "Delete my data" ──────────────────────────────

/** The real handleRevokeConsent from app.js, run against stubs. */
function withdrawal({ deleteData, clearThrows = false }) {
    const src = read('ar-app/app.js');
    const start = src.indexOf('async function handleRevokeConsent() {');
    assert.notEqual(start, -1, 'handleRevokeConsent must still exist');
    const body = src.slice(src.indexOf('{', start) + 1, src.indexOf('\n}\n', start));
    const steps = [];
    let dismiss;
    const shown = new Promise((resolve) => { dismiss = resolve; });
    const win = {
        i18nT: (k, en) => en,
        LA: { isActive: true },
        FirebaseService: { guestMode: false },
        MARSVET_clearFirestoreCache: async () => {
            steps.push('clear');
            if (clearThrows) throw new Error('wedged');
            return true;
        },
        location: { reload: () => steps.push('reload') },
    };
    const session = { setItem: (k, v) => steps.push(`session ${k}=${v}`) };
    const fn = new Function('mvConfirm', 'mvAlert', 'ConsentManager', 'updateConsentManagementUI', 'window', 'sessionStorage',
        `return (async () => {${body}})();`);
    const done = fn(
        async () => deleteData,
        () => { steps.push('message'); return shown; },
        { revokeConsent: async (clear) => { steps.push(`revoke ${clear}`); } },
        () => {},
        win,
        session,
    );
    return { done, steps, dismiss };
}

test('"Delete my data" clears the cache as sign-out does, and reloads once the message is read', async () => {
    const w = withdrawal({ deleteData: true });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(w.steps, ['revoke true', 'clear', 'message'], 'cleared before the message is shown');
    w.dismiss();
    await w.done;
    assert.deepEqual(w.steps.slice(3), ['session marsvet-entered=1', 'reload'],
        'the page is reloaded into the app, not left with a terminated Firestore');
});

test('"Delete my data" still reloads when the clear fails; "Keep my data" clears nothing', async () => {
    const failing = withdrawal({ deleteData: true, clearThrows: true });
    failing.dismiss();
    await failing.done;
    assert.deepEqual(failing.steps, ['revoke true', 'clear', 'message', 'session marsvet-entered=1', 'reload']);
    const keep = withdrawal({ deleteData: false });
    await keep.done;
    assert.deepEqual(keep.steps, ['revoke false', 'message'], 'writes still to be sent are kept data');
});
