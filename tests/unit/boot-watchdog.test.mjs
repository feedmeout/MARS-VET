/**
 * A blocked Firebase host leaves a page that says so, not a blank one.
 *
 * With every third-party origin left HANGING instead of refused (the ordinary
 * school-firewall behaviour, since content filters drop packets instead of
 * rejecting connections), 9 of 11 pages stay in readyState "loading" after 9s
 * and 4 of them render nothing (teacher hub, AR scene viewer, both dashboards:
 * zero characters, zero controls).
 *
 * The cause was 38 ordinary synchronous <script src> tags pointing at
 * www.gstatic.com across the app's HTML, none deferred. The SDK is served from
 * this site now (vendor/firebase/), but its tags still block the parser, and a
 * network that stalls instead of refusing holds this site's files as well (the
 * third-party count, 0 now, is pinned against the comment in boot-watchdog.js
 * by boot-comments-current). A
 * synchronous script in the head blocks the parser until it arrives; if it
 * never arrives, the parser never resumes and none of the page's own code ever
 * runs. A REFUSED request is harmless: it fails in milliseconds. That is why the
 * outage suite aborts nothing but hangs the routes.
 *
 * The watchdog does not make the app work without Firebase, and it does not
 * defer the SDK. Deferring means restructuring every script that touches
 * `firebase` at parse time across eleven pages, and getting that subtly wrong
 * breaks the app on a HEALTHY network, trading a rare failure for a constant
 * one. The watchdog changes no ordering and no existing script: a timer
 * registered before the blocking tags, which still fires while the parser is
 * stalled, and paints a bilingual explanation with a retry.
 *
 * THE BUG THE TESTS MOSTLY EXIST TO PREVENT: standing down on DOMContentLoaded.
 * DOMContentLoaded waits for DEFERRED scripts, so with a deferred third-party
 * script on a hung origin the document reaches "interactive" (parsed, all its own
 * scripts run, working) while DOMContentLoaded never fires, and the panel stays
 * up over a recovered page. The watchdog stands down on readyState instead, and
 * the assertions below pin that, because the mistake does not announce itself.
 * No page defers a third party now; the gate stays because the next one would
 * recreate the hazard exactly.
 *
 * The browser-level behaviour (panel appears when hung, never on a healthy
 * load, removed on recovery) is verified by tests/e2e/third-party-outage.spec.mjs.
 * The unit tests pin the invariants that make that possible: chiefly that the
 * watchdog is loaded synchronously and BEFORE any third party on every page that
 * loads one, which cannot be observed from a browser once it is wrong.
 *
 * Scoped to pages that load a third party or the Firebase SDK, deliberately:
 * offline.html is shown precisely when the network is down and is required to
 * fetch NOTHING.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { readdirSync, statSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP_DIR = resolve(repo, 'ar-app');
const WD = readSource(resolve(APP_DIR, 'js', 'boot-watchdog.js'), 'utf8');
const SW = readSource(resolve(APP_DIR, 'sw.js'), 'utf8');

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const CODE = strip(WD);

function pages(dir = APP_DIR, out = [], depth = 0) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
            if (['node_modules', 'vendor', 'images', 'assets', 'icons'].includes(name)) continue;
            if (depth < 2) pages(p, out, depth + 1);
        } else if (name.endsWith('.html')) out.push(p);
    }
    return out;
}
const HTML = pages();
const rel = (p) => p.slice(APP_DIR.length + 1);

const THIRD_PARTY = /https?:\/\/(?:www\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com|www\.google\.com|aframe\.io|fonts\.googleapis\.com|fonts\.gstatic\.com)/;

// The Firebase SDK, self-hosted: 540 KB of synchronous tags that a stalled
// connection holds just as it held them on gstatic.
const FIREBASE_SDK = /<script src="[^"]*vendor\/firebase\/[^"]+"/;
const atRisk = (src) => THIRD_PARTY.test(src) || FIREBASE_SDK.test(src);

/** Pages that a stalled load can freeze — the ones that need it. */
const AT_RISK = HTML.filter((p) => atRisk(readSource(p, 'utf8')));

// ---------------------------------------------------------------------------
// Placement. The part a browser cannot tell you about once it is wrong.
// ---------------------------------------------------------------------------

test('the at-risk pages are identified, and it is most of them', () => {
    assert.ok(AT_RISK.length >= 8,
        'expected most pages to load a third party, found ' + AT_RISK.length);
});

test('every page that loads a third party or the Firebase SDK loads the watchdog', () => {
    const missing = AT_RISK.filter((p) => !/boot-watchdog\.js/.test(readSource(p, 'utf8'))).map(rel);
    assert.deepEqual(missing, [], 'pages with no watchdog: ' + missing.join(', '));
});

test('and the pages that load neither do not get one', () => {
    // Not tidiness. offline.html is displayed precisely when the network is
    // unavailable, and a separate invariant requires it to fetch NOTHING — a
    // script it had to load would be the one thing guaranteed not to arrive.
    // Adding the watchdog everywhere by reflex broke exactly that, which is why
    // the rule is scoped to pages that can actually be blocked instead of
    // applied to all of them.
    const safe = HTML.filter((p) => !atRisk(readSource(p, 'utf8')));
    const pointless = safe.filter((p) => /boot-watchdog\.js/.test(readSource(p, 'utf8'))).map(rel);
    assert.deepEqual(pointless, [],
        'watchdog added to a page with nothing to watch for: ' + pointless.join(', '));
});

test('it is the FIRST script on every page', () => {
    // The whole mechanism depends on the timer being registered before the
    // parser stalls, and "before the first third-party <script src>" is NOT a
    // strong enough rule — checking only literal markup tags let a real hole
    // through. The analytics dashboard writes a Chart.js fallback with
    // document.write when the vendored copy is missing, and document.write
    // inserts that script into the parser stream, so it blocks exactly like a
    // markup tag. It sat above the watchdog, meaning on a partial deploy with
    // that CDN hung the parser would stall before the watchdog existed.
    //
    // "First script, full stop" is the rule that has no such gaps, and it is
    // trivially true or false instead of requiring a judgement about which
    // URLs count.
    // Compare TAG positions, not the first textual mention of the
    // filename. `indexOf('boot-watchdog.js')` matched whichever came first,
    // and on every page that was the explanatory comment ABOVE the tag — so
    // the row passed because of a comment instead of because of the tag, and
    // reported a false failure the moment a page was reworded. What it means
    // to assert is that the <script> element loading the watchdog is the first
    // <script> element on the page.
    const late = [];
    for (const p of AT_RISK) {
        const src = readSource(p, 'utf8');
        const first = src.search(/<script\b/);
        if (first === -1) continue;
        const tags = [...src.matchAll(/<script\b[^>]*>/g)];
        const wdTag = tags.find((m) => m[0].includes('boot-watchdog.js'));
        if (!wdTag) {
            late.push(rel(p) + ' (no boot-watchdog <script> tag at all)');
            continue;
        }
        if (wdTag.index !== first) {
            late.push(rel(p) + ' (first script at ' + first
                + ', watchdog tag at ' + wdTag.index + ')');
        }
    }
    assert.deepEqual(late, [], 'watchdog is not the first script on:\n  ' + late.join('\n  '));
});

test('and before every third-party URL, however it is injected', () => {
    // The property that actually matters, asserted independently of the rule
    // above so the reason survives even if the rule is relaxed. Catches a
    // third-party reference inside an inline script or a document.write, which
    // a search for markup tags misses.
    const late = [];
    for (const p of AT_RISK) {
        const src = readSource(p, 'utf8');
        const wd = src.indexOf('boot-watchdog.js');
        for (const m of src.matchAll(/https?:\/\/(?:www\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com|www\.google\.com|aframe\.io)/g)) {
            if (m.index < wd) { late.push(rel(p) + ' → ' + m[0]); break; }
        }
    }
    assert.deepEqual(late, [], 'third-party reference precedes the watchdog on:\n  ' + late.join('\n  '));
});

test('it is loaded synchronously — no defer, no async', () => {
    // A deferred watchdog runs after parsing, which is exactly the moment it is
    // supposed to be reporting on. An async one is a race.
    for (const p of AT_RISK) {
        const src = readSource(p, 'utf8');
        const m = /<script[^>]*boot-watchdog\.js[^>]*>/.exec(src);
        assert.ok(m, rel(p) + ' has no watchdog tag');
        assert.ok(!/\bdefer\b/.test(m[0]), rel(p) + ': watchdog must not be deferred');
        assert.ok(!/\basync\b/.test(m[0]), rel(p) + ': watchdog must not be async');
    }
});

test('it is loaded same-origin, and the path resolves per page', () => {
    // A watchdog fetched from the origin that is down would be pointless — and
    // two pages sit a directory down, where a copied path silently 404s.
    for (const p of AT_RISK) {
        const src = readSource(p, 'utf8');
        const m = /<script[^>]*src="([^"]*boot-watchdog\.js)"/.exec(src);
        assert.ok(m, rel(p) + ' has no watchdog src');
        const href = m[1];
        assert.ok(!/^(https?:)?\/\//.test(href), rel(p) + ': watchdog is loaded cross-origin');
        const target = href.startsWith('/') ? join(APP_DIR, href.slice(1)) : resolve(dirname(p), href);
        assert.ok(existsSync(target), rel(p) + ': watchdog path does not resolve → ' + href);
    }
});

test('it is precached, but NOT in the all-or-nothing shell list', () => {
    // It went in the shell list first, and that was wrong. The shell list is
    // all-or-nothing — one missing entry fails the whole service-worker install
    // and leaves no offline capability at all — so a file only belongs there if
    // the app cannot boot offline without it.
    //
    // The watchdog is the opposite of an offline concern. It exists for a
    // network that accepts connections and then DROPS packets, which stalls the
    // parser indefinitely. Offline is the other case: requests fail in
    // milliseconds, the parser resumes, and the watchdog stands down with
    // nothing to report. Where the shell cache matters is exactly where the
    // watchdog is least needed, so putting it there bought almost nothing and
    // added a new way for the install to fail outright.
    const listOf = (name) => {
        const at = SW.indexOf('const ' + name + ' = [');
        assert.notEqual(at, -1, name + ' is gone from sw.js');
        return SW.slice(at, SW.indexOf('];', at));
    };
    assert.ok(listOf('OPTIONAL_CACHE_FILES').includes("'/js/boot-watchdog.js'"),
        'the watchdog is not precached at all');
    assert.ok(!listOf('CACHE_FILES').includes("'/js/boot-watchdog.js'"),
        'the watchdog is in the all-or-nothing shell list — a deploy missing it '
        + 'would fail the install and cost offline support entirely');
});

// ---------------------------------------------------------------------------
// The stand-down condition.
// ---------------------------------------------------------------------------

test('it stands down on readyState, not on DOMContentLoaded alone', () => {
    // THE REGRESSION GUARD. DOMContentLoaded waits for deferred scripts, so a
    // hung deferred third party holds it open for ever on a page that is parsed
    // and working — and the panel stayed up over it. If the stand-down ever
    // reduces to DOMContentLoaded only, that returns.
    assert.match(CODE, /readystatechange/,
        'nothing watches readyState — a recovered page will keep the panel');
    assert.match(CODE, /document\.readyState !== 'loading'/,
        'the stand-down condition is not readyState-based');
});

test('and it does not rely on a single event arriving', () => {
    // Belt-and-braces on purpose: the watchdog must never be the thing
    // standing between a student and a page that works.
    assert.match(CODE, /setInterval\(/, 'no polling fallback for the stand-down');
    assert.match(CODE, /clearInterval\(/, 'the poll is never cleared — it would run for ever');
});

test('standing down clears the timer AND removes a visible panel', () => {
    const at = CODE.indexOf('function stand_down()');
    assert.notEqual(at, -1, 'stand_down is gone — renamed?');
    const body = CODE.slice(at, CODE.indexOf('\n    }', at));
    assert.match(body, /clearTimeout\(/, 'the pending timer is not cancelled');
    assert.match(body, /remove\(\)/, 'a panel already on screen is not taken down');
});

test('showing is refused once the document has left "loading"', () => {
    // The timer can fire in the same tick the page becomes interactive. Without
    // the re-check the panel would flash up on a page that just finished loading.
    const at = CODE.indexOf('function show()');
    assert.notEqual(at, -1, 'show is gone — renamed?');
    const body = CODE.slice(at, at + 400);
    assert.match(body, /if \(document\.readyState !== 'loading'\) return/,
        'show does not re-check readyState before painting');
});

test('it never paints twice', () => {
    const at = CODE.indexOf('function show()');
    const body = CODE.slice(at, at + 400);
    assert.match(body, /getElementById\(PANEL_ID\)\) return/, 'no guard against a second panel');
});

// ---------------------------------------------------------------------------
// Robustness. It runs before everything, so it must not be able to throw.
// ---------------------------------------------------------------------------

test('it appends to documentElement when there is no body yet', () => {
    // On most of the affected pages the parser never reaches <body> — the SDK
    // tags are in the head. Appending to a null body would throw and leave the
    // blank screen the file exists to replace. Verified in a browser: appending
    // to <html> renders.
    assert.match(CODE, /document\.body \|\| document\.documentElement/,
        'no fallback parent — this throws on the pages that need it most');
});

test('storage access is guarded', () => {
    // localStorage throws outright in some privacy modes. The watchdog runs
    // before any of the app's own error handling exists.
    const at = CODE.indexOf('function pickLang()');
    assert.notEqual(at, -1, 'pickLang is gone — renamed?');
    const body = CODE.slice(at, CODE.indexOf('\n    }', at));
    assert.match(body, /try \{[^}]*localStorage/, 'unguarded localStorage read');
});

test('the timer registration itself is guarded', () => {
    assert.match(CODE, /try \{\s*timer = setTimeout/, 'unguarded setTimeout at load');
});

test('it declares no dependency on the app or the i18n modules', () => {
    // Those live behind the same blocked parser. Reaching for i18nT, firebase,
    // or app state would throw at exactly the wrong moment.
    for (const forbidden of ['i18nT', 'LoginI18n', 'HubI18n', 'firebase', 'window.app']) {
        assert.ok(!new RegExp('\\b' + forbidden.replace('.', '\\.') + '\\b').test(CODE),
            'the watchdog reaches for ' + forbidden + ', which cannot exist when it runs');
    }
});

// ---------------------------------------------------------------------------
// The copy.
// ---------------------------------------------------------------------------

test('the panel speaks both languages', () => {
    const at = CODE.indexOf('var COPY = {');
    assert.notEqual(at, -1, 'the copy table is gone');
    const table = CODE.slice(at, CODE.indexOf('\n    };', at));
    for (const lang of ['en:', 'el:']) assert.ok(table.includes(lang), 'no ' + lang + ' copy');
    for (const key of ['title', 'body', 'hint', 'retry']) {
        const hits = table.match(new RegExp(key + ':', 'g')) || [];
        assert.equal(hits.length, 2, key + ' is not present in both languages');
    }
    assert.match(table, /[Α-Ωα-ω]/, 'the Greek copy is not actually Greek');
});

test('it falls back to English rather than guessing', () => {
    const at = CODE.indexOf('function pickLang()');
    const body = CODE.slice(at, CODE.indexOf('\n    }', at));
    assert.match(body, /'el' : 'en'/, 'no explicit English fallback');
});

test('it blames the network, not the student', () => {
    // The watchdog panel is the only thing a participant sees when a school
    // firewall blocks Google. It should not read as "the app is broken" or as
    // their mistake, and it must not name a backend service.
    const at = CODE.indexOf('var COPY = {');
    const table = CODE.slice(at, CODE.indexOf('\n    };', at));
    assert.match(table, /network/i, 'the English copy does not explain what is wrong');
    for (const leak of ['Firebase', 'gstatic', 'Firestore', 'localStorage', 'console']) {
        assert.ok(!new RegExp(leak, 'i').test(table), 'the copy names an internal: ' + leak);
    }
});

test('the panel offers an action, announces itself, and covers the page', () => {
    assert.match(CODE, /role', 'alert'/, 'a screen reader is never told the panel appeared');
    assert.match(CODE, /location\.reload\(\)/, 'the retry button does not retry');
    assert.match(CODE, /btn\.focus\(\)/, 'focus is not moved to the one usable control');
    assert.match(CODE, /position:fixed/, 'the panel does not cover the dead page beneath it');
});

test('the retry reload is guarded too', () => {
    // A sandboxed or restricted frame can throw on location.reload.
    const at = CODE.indexOf('btn.onclick');
    assert.notEqual(at, -1, 'the retry handler is gone');
    assert.match(CODE.slice(at, at + 120), /try \{/, 'unguarded reload');
});

test('a file that stays missing reloads the page once, on Safari too', () => {
    // Safari fires the load event of the page it is leaving after the reload is
    // asked for; Chrome does not. Seven reloads in a row were measured.
    const store = new Map();
    let reloads = 0;
    const open = () => {
        const on = {};
        const noop = () => {};
        const document = {
            readyState: 'loading', documentElement: { lang: 'en' }, addEventListener: noop, removeEventListener: noop,
            getElementById: () => null, querySelector: () => null, body: null,
        };
        const window = {
            document, setTimeout: () => 0, clearTimeout: noop, navigator: {},
            location: { href: 'https://site.test/index.html', origin: 'https://site.test', reload: () => { reloads++; } },
            sessionStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
            addEventListener: (type, fn) => (on[type] ||= []).push(fn), removeEventListener: noop,
        };
        window.window = window;
        vm.runInNewContext(WD, Object.assign(window, { URL, console }));
        return {
            scriptFails: () => (on.error || []).forEach((fn) => fn({ target: { tagName: 'SCRIPT', src: 'https://site.test/js/event-actions.js' } })),
            loads: () => { document.readyState = 'complete'; (on.load || []).forEach((fn) => fn({})); },
        };
    };
    const first = open();
    first.scriptFails();
    assert.equal(reloads, 1, 'the page did not reload');
    first.loads();
    const second = open();
    second.scriptFails();
    assert.equal(reloads, 1, 'the missing file reloads the page again');
    // The page has started as far as it can: the next visit may reload once again.
    second.loads();
    open().scriptFails();
    assert.equal(reloads, 2);
});
