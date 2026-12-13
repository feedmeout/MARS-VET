/**
 * The LA dashboard arrives with its sample data in the public demo.
 *
 * analytics/teacher-dashboard.html seeds its built-in sample dataset on
 * DOMContentLoaded, but only when ?demo is on ITS OWN url:
 *     if (new URLSearchParams(window.location.search).has('demo')
 *         && typeof enableLADemoMode === 'function' ... ) enableLADemoMode();
 * The hub embeds it as data-src="analytics/teacher-dashboard.html" with no query
 * string, so ensureDashboardFrameLoaded translates the hub's demo flag into the
 * frame's URL. Otherwise a teacher who followed the advertised demo link and opened
 * Analytics would meet every panel in its empty state, with the sample dataset one
 * undiscoverable header toggle away.
 *
 * The flag goes into the URL, and the dashboard does not read the parent's: an
 * iframe does not inherit the parent's query string, and while sessionStorage IS
 * shared across same-origin frames, the dashboard's seeding condition reads ?demo.
 * Passing it explicitly leaves the dashboard's own behaviour untouched when it is
 * opened directly, which is also how the "Demo" header toggle keeps working.
 *
 * The loader is lifted out of hub.html and RUN against stubs, so the assertions
 * are about the URL that actually gets assigned.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const HUB = readSource(resolve(repo, 'ar-app', 'hub.html'), 'utf8');
const DASH = readSource(resolve(repo, 'ar-app', 'analytics', 'teacher-dashboard.html'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The ensureDashboardFrameLoaded declaration, brace-matched. */
function loaderSource() {
    const at = HUB.indexOf('function ensureDashboardFrameLoaded()');
    assert.notEqual(at, -1, 'ensureDashboardFrameLoaded not found — renamed?');
    const open = HUB.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < HUB.length; i++) {
        const c = HUB[i], next = HUB[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, 'ensureDashboardFrameLoaded braces did not balance');
    const out = HUB.slice(at, i + 1);
    assert.ok(out.length > 80, 'extracted loader suspiciously short');
    return out;
}

/**
 * Run the real loader against a fake frame.
 * @param {object} opts.demo      platform demo session active
 * @param {string} opts.dataSrc   the iframe's data-src
 * @param {string} opts.src       an already-set src, if any
 * @param {boolean} opts.broken   sessionStorage throws
 */
function run({ demo = false, dataSrc = 'analytics/teacher-dashboard.html',
               src = '', broken = false } = {}) {
    const frame = {
        src,
        dataset: { src: dataSrc },
        getAttribute: (k) => (k === 'src' ? (frame.src || null) : null),
    };
    const boom = () => { throw new Error('storage unavailable'); };
    const ctx = {
        document: { getElementById: (id) => (id === 'dashboard-frame' ? frame : null) },
        sessionStorage: {
            getItem: broken ? boom : (k) => (k === 'marsvet-demo-mode' && demo ? '1' : null),
        },
        console: { log() {}, warn() {} },
        String, Object, Array, Boolean, Error,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(loaderSource() + '\nensureDashboardFrameLoaded();', ctx);
    return frame;
}

// ---------------------------------------------------------------------------
// The behaviour under test.
// ---------------------------------------------------------------------------

test('in a demo session the iframe is loaded with ?demo', () => {
    // Without ?demo the dashboard never seeds.
    const frame = run({ demo: true });
    assert.equal(frame.src, 'analytics/teacher-dashboard.html?demo=1');
});

test('outside a demo session the url is untouched', () => {
    // A real classroom must not be shown sample data.
    const frame = run({ demo: false });
    assert.equal(frame.src, 'analytics/teacher-dashboard.html');
});

test('the flag key is the one demo.html actually sets', () => {
    // The sibling row was entirely a key mismatch; do not repeat it.
    const demoHtml = readSource(resolve(repo, 'ar-app', 'demo.html'), 'utf8');
    assert.match(demoHtml, /sessionStorage\.setItem\('marsvet-demo-mode','1'\)/);
    assert.match(code(loaderSource()), /getItem\('marsvet-demo-mode'\) === '1'/);
});

test('an existing query string gets & rather than a second ?', () => {
    // data-src is a plain path today, but a malformed url would fail to seed
    // AND could drop whatever param was already there.
    const frame = run({ demo: true, dataSrc: 'analytics/teacher-dashboard.html?lang=el' });
    assert.equal(frame.src, 'analytics/teacher-dashboard.html?lang=el&demo=1');
});

test('unavailable sessionStorage still loads the dashboard', () => {
    // Private mode must degrade to "no sample data", never to a blank tab.
    const frame = run({ broken: true });
    assert.equal(frame.src, 'analytics/teacher-dashboard.html');
});

// ---------------------------------------------------------------------------
// The laziness the loader exists for.
// ---------------------------------------------------------------------------

test('it is still idempotent — a set src is left alone', () => {
    // The whole point of data-src is that the embedded page and its Firestore
    // listeners start once. Re-assigning src would reload the iframe on every
    // tab activation.
    const frame = run({ demo: true, src: 'analytics/teacher-dashboard.html' });
    assert.equal(frame.src, 'analytics/teacher-dashboard.html',
        'an already-loaded frame must not be reloaded, even to add ?demo');
});

test('the iframe still ships without a src', () => {
    // If data-src became src in the markup, the dashboard would load on every
    // hub open and ensureDashboardFrameLoaded would never get to add the flag.
    assert.match(HUB, /<iframe data-src="analytics\/teacher-dashboard\.html"[^>]*id="dashboard-frame"/);
    const tag = HUB.match(/<iframe data-src="analytics\/teacher-dashboard\.html"[^>]*>/)[0];
    assert.ok(!/\ssrc=/.test(tag), 'the iframe must not carry a src attribute');
});

test('nothing loads it before the Analytics tab is opened', () => {
    assert.match(code(HUB), /if \(tabId === 'analytics-hub'\) ensureDashboardFrameLoaded\(\)/);
});

// ---------------------------------------------------------------------------
// The other end of the contract.
// ---------------------------------------------------------------------------

test('the dashboard really does seed on ?demo', () => {
    // If it ever stops reading the query string, passing it becomes a no-op
    // and the row silently regresses.
    const src = code(DASH);
    assert.match(src, /new URLSearchParams\(window\.location\.search\)\.has\('demo'\)/);
    assert.match(src, /enableLADemoMode\(\)/);
});

test('seeding is skipped when demo data is already on', () => {
    // enableLADemoMode re-runs loadData itself; the guard is what keeps a
    // second visit from reseeding over a teacher's own toggle.
    assert.match(code(DASH), /&& !isLADemoModeEnabled\(\)/);
});

test('the dashboard seeds BEFORE its first load', () => {
    // Seeding after loadData would paint the empty state first and leave it.
    const src = code(DASH);
    const iSeed = src.indexOf('enableLADemoMode();');
    const iLoad = src.indexOf('loadData();', iSeed);
    assert.ok(iSeed !== -1 && iLoad !== -1 && iSeed < iLoad);
});

test('the header Demo toggle is untouched', () => {
    // The row adds an automatic path; the manual one a teacher may rely on
    // outside a demo session must still exist.
    assert.match(code(DASH), /enableLADemoMode\(\)/);
    assert.ok(code(DASH).includes('isLADemoModeEnabled'));
});
