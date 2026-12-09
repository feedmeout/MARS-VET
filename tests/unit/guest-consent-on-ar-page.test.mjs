/**
 * A student who DECLINED consent had their AR-view activity collected.
 *
 * Four analytics guards decide whether MARS-VET collects anything from the
 * device, and all four asked the same absent object:
 *
 *     analytics/la-module.js        startSession     -> isActive
 *     analytics/firebase-service.js _isWriteBlocked  -> every Firestore write
 *     js/rashomon-narrative.js      markPerspectiveShared, exportData
 *     js/living-story.js            exportData
 *
 * each shaped `if (window.ConsentManager && …isGuestMode())`. ConsentManager
 * is defined in app.js, and app.js is loaded by index.html alone. On
 * scene-viewer.html — the AR surface, where most of a lesson happens — the
 * left-hand side was false for every student, so the guest branch was
 * unreachable and the fail-open half of the `&&` was the whole behaviour.
 *
 * MEASURED IN A BROWSER, same declined record in storage, both pages:
 *
 *                          index.html      scene-viewer.html
 *     isGuestMode()        true            (unanswerable)
 *     LA.isActive          false           TRUE
 *     _isWriteBlocked()    true            FALSE
 *     la_session_* keys    none            one, with 3 events already in it
 *     participantId        —               minted
 *
 * The three events were the AR page's own entry telemetry, recorded before
 * anything was asked of it. Writes did not reach Firestore in the probe only
 * because that environment had no project configured; the gate that decides
 * was open.
 *
 * THE FIX is js/guest-mode.js: the rule itself, reading the two storage keys,
 * depending on nothing. ConsentManager delegates to it, so there is one
 * implementation rather than a fifth copy, and every page can load it.
 *
 * Re-measured after: the AR page matches index.html exactly — isActive false,
 * writes blocked, no session key, no events, no participant id. A CONSENTED
 * student is unchanged on both pages: isActive true on the AR page, writes
 * allowed, events still recorded.
 *
 * BEHAVIOURAL where it counts: the real module is executed against stubbed
 * storage, and the real ConsentManager.isGuestMode is lifted and shown to
 * delegate.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const GM = read('ar-app/js/guest-mode.js');
const APP = read('ar-app/app.js');

/** The real module, executed over a stubbed localStorage. */
function guestMode(store) {
    const win = {
        localStorage: {
            getItem: (k) => (k in store ? store[k] : null),
        },
    };
    const ctx = { window: win, JSON };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(GM, ctx);
    assert.equal(typeof win.MARSVET_isGuestMode, 'function',
        'the module must export the rule on window');
    return win.MARSVET_isGuestMode();
}

const DECLINED = JSON.stringify({ declined: true, dataCollection: false });
const CONSENTED = JSON.stringify({ declined: false, dataCollection: true });

// ── the rule ─────────────────────────────────────────────────────────────────

test('the guest flag alone is a decline', () => {
    assert.equal(guestMode({ marsvet_guest_mode: 'true' }), true);
});

test('so is a declined consent record, with no flag', () => {
    // The flag can be lost on a partial clear; the record is the durable half.
    assert.equal(guestMode({ marsvet_research_consent: DECLINED }), true);
    assert.equal(guestMode({ marsvet_research_consent: JSON.stringify({ dataCollection: false }) }),
        true, 'a withdrawal writes dataCollection:false without declined');
});

test('a consented student is not a guest', () => {
    assert.equal(guestMode({ marsvet_research_consent: CONSENTED }), false);
    assert.equal(guestMode({ marsvet_guest_mode: 'false',
                             marsvet_research_consent: CONSENTED }), false);
});

test('and NOT-YET-DECIDED is not a decline', () => {
    // The direction matters more than the rule. The guest-mode check must never lock
    // a student out of the app; the consent wall is what stops collection
    // before they choose.
    assert.equal(guestMode({}), false, 'empty storage');
    assert.equal(guestMode({ marsvet_research_consent: '{oops' }), false, 'corrupt record');
    assert.equal(guestMode({ marsvet_research_consent: 'null' }), false);
});

test('unreadable storage is not a decline either', () => {
    const win = { localStorage: { getItem() { throw new Error('blocked'); } } };
    const ctx = { window: win, JSON };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(GM, ctx);
    assert.equal(win.MARSVET_isGuestMode(), false);
});

// ── one implementation, not a fifth copy ─────────────────────────────────────

test('ConsentManager delegates to it rather than keeping its own answer', () => {
    const at = APP.indexOf('\n    isGuestMode() {');
    assert.notEqual(at, -1, 'ConsentManager.isGuestMode not found — renamed?');
    let depth = 0, i = APP.indexOf('{', at);
    for (; i < APP.length; i++) {
        if (APP[i] === '{') depth++;
        else if (APP[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = APP.slice(at, i + 1).trim();

    const call = (helper, store) => {
        const ctx = {
            window: { MARSVET_isGuestMode: helper },
            localStorage: { getItem: (k) => (k in store ? store[k] : null) },
            JSON,
        };
        ctx.globalThis = ctx;
        vm.createContext(ctx);
        vm.runInContext('var cm = { GUEST_MODE_KEY: "marsvet_guest_mode",'
            + ' getStoredConsent() { try { const s ='
            + ' localStorage.getItem("marsvet_research_consent");'
            + ' return s ? JSON.parse(s) : null; } catch (e) { return null; } },\n'
            + body + ' };', ctx);
        return ctx.cm.isGuestMode();
    };

    // Whatever the helper says, ConsentManager says — including the answer its
    // own inline copy would NOT have given, which is what proves delegation.
    assert.equal(call(() => true, {}), true, 'helper true, storage empty');
    assert.equal(call(() => false, { marsvet_guest_mode: 'true' }), false,
        'helper false, storage says guest — the helper is the authority');
    // And with no helper loaded it still answers, so load order cannot brick it.
    assert.equal(call(undefined, { marsvet_guest_mode: 'true' }), true);
    assert.equal(call(undefined, {}), false);
});

// ── every guard can now reach the rule ───────────────────────────────────────

const GUARDED = [
    'ar-app/analytics/la-module.js',
    'ar-app/analytics/firebase-service.js',
    'ar-app/js/rashomon-narrative.js',
    'ar-app/js/living-story.js',
];

test('no guard asks ConsentManager alone any more', () => {
    // The exact shape that was unreachable off index.html. If a new guard is
    // written in the same shape it fails here rather than in a classroom.
    for (const f of GUARDED) {
        const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
        assert.ok(!/window\.ConsentManager && window\.ConsentManager\.isGuestMode\(\)/.test(src),
            f + ' still gates on ConsentManager being present');
        assert.match(src, /window\.MARSVET_isGuestMode/,
            f + ' must be able to ask when ConsentManager is absent');
    }
});

test('and each still prefers ConsentManager where it exists', () => {
    // It is the object that also knows about a mid-session revocation.
    for (const f of GUARDED) {
        assert.match(read(f), /window\.ConsentManager\s*\n?\s*\?\s*window\.ConsentManager\.isGuestMode\(\)/,
            f + ': ConsentManager should still answer first');
    }
});

// ── the wiring ───────────────────────────────────────────────────────────────

const PAGES = [];
(function walk(dir) {
    for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name.startsWith('.')) continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) { walk(full); continue; }
        if (name.endsWith('.html')) PAGES.push([relative(resolve(repo, 'ar-app'), full).replace(/\\/g, '/'),
                                                readFileSync(full, 'utf8')]);
    }
})(resolve(repo, 'ar-app'));

test('every page carrying a guarded module also carries the rule', () => {
    // Enumerated from disk, and keyed on the module rather than the page, so a
    // new surface that loads the analytics stack cannot reopen the hole.
    const consumers = PAGES.filter(([, p]) =>
        /<script src="[^"]*(la-module|firebase-service|rashomon-narrative|living-story)\.js"/.test(p));
    assert.ok(consumers.length >= 3, 'expected index, scene-viewer and the hub at least');
    for (const [name, page] of consumers) {
        assert.match(page, /<script src="[^"]*js\/guest-mode\.js"><\/script>/,
            name + ' decides whether to collect, but cannot ask whether it may');
    }
});

test('the service worker precaches it', () => {
    // A guard whose module 404s offline falls back to ConsentManager, which on
    // the AR page does not exist — exactly the hole the fix closes.
    assert.match(read('ar-app/sw.js'), /'\/js\/guest-mode\.js',/);
});

test('the premise — the AR page still does not load app.js', () => {
    // If it ever does, ConsentManager is reachable there and guest-mode.js
    // becomes belt-and-braces. Worth knowing, not worth breaking on.
    const sv = PAGES.find(([n]) => n === 'scene-viewer.html')[1];
    assert.ok(!/<script src="app\.js"/.test(sv));
    assert.match(APP, /const ConsentManager = \{/, 'and ConsentManager still lives in app.js');
});
