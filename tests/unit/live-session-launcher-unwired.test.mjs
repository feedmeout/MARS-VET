/**
 * The hub's one-click live-session launcher is unreachable, and three
 * places said otherwise.
 *
 * mcV2StartLiveSession / mcV2OpenLiveDashboard (the "Phase C" block in
 * hub.html) resolve a class's track + week to a scenario, start the session
 * and open the orchestration dashboard. The "Start a live session" button
 * that called them lived on the class-screen overview dashboard, and that
 * overview was removed (its renderer's own note says so). What remained:
 *
 *   - the block header still described "the 'Start a live session' button";
 *   - the comment in the catch insisted the path ran "on a button a
 *     teacher presses";
 *   - tests/unit/hub-roster-admin-i18n.test.mjs pinned the claim as
 *     "wired to the 'Start a live session' button" — but asserted only the
 *     window export and the catch, so it could not notice the button was
 *     gone;
 *   - docs/architecture/02-teacher-flow.md offered the teacher a one-click
 *     launcher the class screen does not have.
 *
 * OBSERVED: grep over ar-app/ (hub.html markup and scripts, js/,
 * teacher-dashboard/) finds no onclick, data attribute or JS reference to
 * either function beyond their definitions and window exports, and the
 * #mc-v2-live-status element they write to is not in the page.
 *
 * FIXED: the header and the comment now say the launcher is not wired to
 * any control (and what a re-wiring must check — startClassSession returns
 * undefined on every refused or cancelled path, so "Session started" cannot
 * be inferred from the absence of a rejection); the pin's header records why
 * its old claim no longer holds; the doc describes the Session sub-tab's
 * Start Session as the live path.
 *
 * DELIBERATELY NOT DONE: the ~80-line block is neither deleted nor wired.
 * Deleting it drops the track/week resolution a future one-click launch
 * would need; wiring it is a product decision and, as written, would
 * misreport a cancelled Start. The pin below is self-consistent either way:
 * while nothing calls the launcher, the header must say so; the moment a
 * caller appears, the "not wired" header becomes the lie and the pin fails.
 *
 * Fails against the unmodified tree: 3 of 5.
 *
 * LATER (Paper 3: "All classroom operations run through a single integrated
 * teacher hub"): the live dashboard had no way in from the hub, so
 * mcV2OpenLiveDashboard is wired again — to an "Open live dashboard" button
 * in the Session sub-tab's live-session controls, beside End Session. The
 * launcher (mcV2StartLiveSession) stays unwired. The pins below were split per
 * function: the old premise ("nothing reaches EITHER function") is the
 * behaviour the manuscript replaces, so it now holds for the launcher alone,
 * and the button is pinned in its place.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');
const DOC = read('docs/architecture/02-teacher-flow.md');

const code = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Every .html/.js under ar-app (skipping vendored trees), as one string. */
function appSources() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (['node_modules', 'vendor'].includes(name)) continue;
            const p = join(dir, name);
            if (statSync(p).isDirectory()) walk(p);
            else if (/\.(html|js)$/.test(name)) out.push(readFileSync(p, 'utf8'));
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out.join('\n');
}

/** ar-app's code with `name`'s definition and window export stripped. */
function callersOf(name) {
    return code(appSources())
        .replace(new RegExp('(async )?function ' + name + '\\(\\)', 'g'), '')
        .replace(new RegExp('window\\.' + name + ' = ' + name + ';', 'g'), '');
}

/** True when anything in ar-app calls the one-click launcher. */
function launcherIsWired() {
    return /mcV2StartLiveSession/.test(callersOf('mcV2StartLiveSession'));
}

/** True when a control in ar-app calls mcV2OpenLiveDashboard. */
function openDashboardIsWired() {
    // mcV2StartLiveSession's own body calls mcV2OpenLiveDashboard; that is
    // not a control reaching it.
    const src = callersOf('mcV2OpenLiveDashboard')
        .replace(/setTimeout\(\(\) => \{\s*mcV2OpenLiveDashboard\(\);/g, '');
    return /mcV2OpenLiveDashboard/.test(src);
}

const header = () => {
    const at = HUB.indexOf('Live-session launcher: direct live-session launch from the Class screen.');
    assert.notEqual(at, -1, 'the live-session launcher block header moved — re-point this test');
    return HUB.slice(at, HUB.indexOf('function mcV2TrackToSpecialization', at));
};

test('the premise — nothing in ar-app reaches the one-click launcher', () => {
    // If the premise fails, the launcher has been wired: update the block header
    // (drop the NOT WIRED note) and the assertion below, not the premise.
    assert.equal(launcherIsWired(), false);
    assert.ok(!/id="mc-v2-live-status"/.test(HUB), 'the status element it writes to is not in the page');
});

test('the block header and the code agree about reachability', () => {
    const h = header();
    if (launcherIsWired()) {
        assert.ok(!/NOT WIRED/.test(h), 'wired now — the header still says it is not');
    } else {
        assert.match(h, /mcV2StartLiveSession is NOT WIRED/, 'unreachable, and the header presents it as live');
        assert.match(h, /startClassSession returns undefined/, 'and says what a re-wiring must check');
    }
    assert.equal(openDashboardIsWired(), true, 'the live dashboard is reachable from the hub');
    assert.match(h, /wired to the\s+\/\/ Session sub-tab's "Open live lesson" button/,
        'and the header says where from');
});

test('the Session sub-tab opens the live dashboard from its live controls', () => {
    const at = HUB.indexOf('function mcRenderSessionSubtab()');
    assert.notEqual(at, -1, 'mcRenderSessionSubtab moved');
    const body = HUB.slice(at, HUB.indexOf('function mcStartClassSession()', at));
    const live = body.slice(body.indexOf('id="mc-active-session-controls"'),
        body.indexOf('id="mc-session-message"'));
    assert.match(live, /id="mc-open-live-dashboard-btn"[^>]*onclick="mcV2OpenLiveDashboard\(\)"/,
        'the button sits with End Session and calls the opener');
    assert.match(live, /hubT\('hub\.mc\.session\.openDashboard', 'Open live lesson'\)/,
        'English teacher copy, through the hub table');
    const I18N = read('ar-app/js/hub-i18n.js');
    assert.match(I18N, /'hub\.mc\.session\.openDashboard':\s*\{ en: 'Open live lesson',\s*el: '[^']+' \}/,
        'the key carries an el value as every hub key does');
    // The opener itself: the hub's own tab since 2 Dec 2026 (a new tab left
    // the user test's phone teacher with no way back; the dashboard now links
    // back to the class's Session tab).
    const opener = HUB.slice(HUB.indexOf('function mcV2OpenLiveDashboard()'));
    assert.match(opener.slice(0, 900), /window\.location\.href = 'teacher-dashboard\/index\.html';/);
});

test('the catch comment no longer claims a button reaches it', () => {
    const at = HUB.indexOf("console.error('[mcV2] startClassSession failed:', err);");
    assert.notEqual(at, -1);
    const comment = HUB.slice(at, HUB.indexOf("hubT('hub.mc.live.startFail'", at));
    assert.ok(!/on a button a teacher/.test(comment), 'the comment still describes a button that is not rendered');
    assert.ok(!/it is not\./.test(comment), 'the comment still denies the dead-code finding outright');
});

test('the teacher-flow doc no longer offers a one-click launcher', () => {
    assert.ok(!/The class screen also offers one-click/.test(DOC),
        'docs/architecture/02-teacher-flow.md still promises the removed button');
    assert.match(DOC, /Start Session\*\*\s+is the live path/,
        'and names the Session sub-tab as the live path');
    assert.match(DOC, /\*\*Open live lesson\*\*/,
        'and says how the hub reaches the live dashboard');
});

test('the launcher itself is intact — nothing was deleted', () => {
    const src = code(HUB);
    assert.match(src, /async function mcV2StartLiveSession\(\)/);
    assert.match(src, /window\.mcV2StartLiveSession = mcV2StartLiveSession;/);
    assert.match(src, /window\.mcV2OpenLiveDashboard = mcV2OpenLiveDashboard;/);
    assert.match(src, /function mcV2ResolveScenarioForWeek\(track, week\)/,
        'the Session sub-tab pre-select shares this resolver');
});
