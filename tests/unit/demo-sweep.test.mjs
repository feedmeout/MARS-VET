/**
 * Item 7 of the demo fix: the sweep of every teacher and student screen
 * (the demo sweep, the student-path review). Each test pins one fix:
 *
 *   - the hub's main menu on a phone: compact, wrapping, and not pinned
 *     over the page (its phone rule had lost to the later .tab-btn rule);
 *   - scenarios named "Week N · Title" in the session status line and the
 *     Grading cards, as the Session dropdown names them, not by their id;
 *   - the Teams tab's count of joined students says "Joined";
 *   - the DEMO ribbon sits above the hub's build badge, not over it (since
 *     2 Dec 2026 a bar at the top of the page, nowhere near it);
 *   - the open demo's writing task tells a visitor in any role but the
 *     Recorder that the teammates are simulated and do not type, with the
 *     takeover at the top of the page;
 *   - the open demo's review before sending counts the simulated seats, and
 *     Team Setup says three teammates are simulated.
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
const HUB = read('ar-app/hub.html');
const TMUI = read('ar-app/js/team-manager-ui.js');
const HUB_I18N = read('ar-app/js/hub-i18n.js');
const CSS_APP = read('ar-app/app-styles.css');

/** A top-level `function name(...) {...}` of hub.html, as source. */
function liftFunction(src, name) {
    const start = src.indexOf(`function ${name}(`);
    assert.notEqual(start, -1, `${name} must exist`);
    const open = src.indexOf('{', src.indexOf(')', start));
    let depth = 0, i = open, inStr = null, inLine = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${name} braces did not balance`);
    return src.slice(start, i + 1);
}

/** An object-literal method (`    name(args) {...}`) of a file, as source. */
function liftMethod(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature.trim()} must exist`);
    let depth = 0, i = start + signature.length - 1, inStr = null, inLine = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature.trim()} braces did not balance`);
    return src.slice(start, i + 1).trim();
}

// ---------------------------------------------------------------------------
// Hub, main menu on a phone.
// ---------------------------------------------------------------------------

test('the phone menu rule wins over the base .tab-btn rule, and the menu is not pinned on a phone', () => {
    const at = HUB.indexOf('@media (max-width: 600px) {\n            .tab-nav { flex-wrap: wrap;');
    assert.notEqual(at, -1, 'the phone rule for the main menu');
    const block = HUB.slice(at, HUB.indexOf('}\n        }', at) + 11);
    assert.match(block, /\.tab-nav \{ flex-wrap: wrap; justify-content: center; overflow-x: visible; position: static; \}/);
    // .tab-nav .tab-btn (two classes) outranks the plain .tab-btn rule that
    // comes after the media query, whatever the order.
    assert.match(block, /\.tab-nav \.tab-btn \{ padding: 10px 12px; font-size: 0\.92rem; \}/);
    assert.ok(HUB.indexOf('        .tab-btn {\n            padding: 15px 30px;') > at, 'the base rule still comes later');
});

// ---------------------------------------------------------------------------
// Scenario names instead of ids.
// ---------------------------------------------------------------------------

function scenarioName() {
    const SCENARIOS_DATA = {
        'tourism-hospitality': { scenarios: [
            { id: 'week0-ministry', week: 0, practice: true, name: { en: 'The Ministry of Augmentation' } },
            { id: 'tourism-04', week: 4, name: { en: 'The Season Handover: Summer to Winter Transition', el: 'Η Παράδοση' } },
            { id: 'tourism-lib-01', week: 'library', name: { en: 'Four Out of Ten: Answering an Online Review' } },
        ] },
    };
    const fn = new Function('SCENARIOS_DATA', 'hubT', 'scenarioLibraryLabel', 'scenarioSubjectLabel', 'window',
        liftFunction(HUB, 'mcScenarioDisplayName') + '\nreturn mcScenarioDisplayName;');
    return fn(SCENARIOS_DATA, (k, f) => f,
        (s) => (s.week === 'library' ? 'Library' : ''),
        (s) => (s.id.startsWith('tourism') ? 'Tourism & Hospitality' : ''),
        {});
}

test('a scenario is named "Week N · Title" (training "Training", decision 15; library "Sector · Title"), the id only when unknown', () => {
    const name = scenarioName();
    assert.equal(name('tourism-04'), 'Week 4 · The Season Handover: Summer to Winter Transition');
    assert.equal(name('week0-ministry'), 'Training · The Ministry of Augmentation');
    assert.equal(name('tourism-lib-01'), 'Tourism & Hospitality · Four Out of Ten: Answering an Online Review');
    assert.equal(name('no-such-scenario'), 'no-such-scenario');
    assert.equal(name(''), '');
});

test('the session status line and the Grading cards name the scenario, not its id', () => {
    assert.match(HUB, /\$\{hubT\('hub\.mc\.session\.lblScenario', 'Scenario:'\)\} \$\{mcV2Escape\(mcScenarioDisplayName\(currentSession\.scenarioId\)\)\}/);
    assert.match(HUB, /const scenario = esc\(mcScenarioDisplayName\(g\.scenarioId\)\);/);
    assert.doesNotMatch(HUB, /mcV2Escape\(currentSession\.scenarioId\)/);
    assert.doesNotMatch(HUB, /const scenario = esc\(g\.scenarioId\);/);
});

// ---------------------------------------------------------------------------
// Teams tab: the count of joined students.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// The DEMO ribbon and the hub's build badge.
// ---------------------------------------------------------------------------

const DEMO = read('ar-app/js/demo-mode.js');

// Rewritten on 2 Dec 2026 (a11y and touch fixes): the ribbon used to float in
// the badge's corner, raised above it; the DEMO bar is now at the top of the
// page, in its flow (tests/unit/demo-ribbon-taps.test.mjs), so the two never
// meet and the bar needs no offset for the badge.
test('the DEMO bar is nowhere near the build badge where a page has one', () => {
    const ribbon = DEMO.slice(DEMO.indexOf('function ribbon() {'), DEMO.indexOf('\n    }', DEMO.indexOf('function ribbon() {')));
    assert.doesNotMatch(ribbon, /build-badge/, 'no offset for the badge');
    assert.doesNotMatch(ribbon, /el\.style\.bottom/, 'the bar is not placed from the bottom');
    assert.match(ribbon, /body\.insertBefore\(el, /, 'at the top of the page');
    assert.match(HUB, /<button id="build-badge"[^>]*\n[^>]*bottom:8px; right:10px;/, 'the badge still sits in that corner');
});

// ---------------------------------------------------------------------------
// The open demo's simulated teammates, said where they matter.
// ---------------------------------------------------------------------------

const APP = read('ar-app/app.js');
const I18N = read('ar-app/js/login-i18n.js');

test('only the open demo’s student entry says the team is simulated', () => {
    const install = DEMO.slice(DEMO.indexOf('function installOpenDemoStudent()'));
    assert.match(install.slice(0, 2000), /window\.MARSVET_DEMO_SIMULATED_TEAM = true;/);
    assert.equal(DEMO.split('MARSVET_DEMO_SIMULATED_TEAM = true').length - 1, 1, 'set in one place');
    for (const f of ['ar-app/hub.html', 'ar-app/js/demo-walkthrough.js', 'ar-app/demo.html']) {
        assert.doesNotMatch(read(f), /MARSVET_DEMO_SIMULATED_TEAM = true/, f);
    }
});

// Rewritten on 7 Dec 2026 (owner's iPhone test of the demo): the orange note
// under the progress strip ("Demo: your three teammates are simulated and do
// not type, so the report waits for you." and its "Go to the form" button)
// went, with the box of the team's whole pieces. One short line now leads the
// teammates' lines right above the form (_renderDemoTeamShared), and
// _applyDemoWriterNote only takes away a note an older build left.
test('the writing task says, right above the form and in the demo only, that the visitor writes for the team', () => {
    const at = APP.indexOf('    _applyDemoWriterNote(show) {');
    assert.notEqual(at, -1);
    const fn = APP.slice(at, APP.indexOf('\n    }\n', at) + 6);
    assert.match(fn, /const old = document\.getElementById\('writing-demo-note'\);\s*if \(old\) old\.remove\(\);/, 'an old note goes');
    assert.doesNotMatch(fn, /createElement|_demoGoToForm|writing-progress-strip/, 'and nothing is drawn there now');
    const tells = APP.slice(APP.indexOf('    _renderDemoTeamShared() {'));
    assert.match(tells.slice(0, 4000), /if \(window\.MARSVET_DEMO_SIMULATED_TEAM !== true\) return drop\(\);/, 'demo only');
    assert.match(tells.slice(0, 6000), /t\('writing\.demoNote', 'Demo: you write for the team\.'\)/);
    assert.match(tells.slice(0, 6000), /area\.parentNode\.insertBefore\(box, area\);/, 'right above the form');
    assert.doesNotMatch(APP, /_demoGoToForm\(/, 'no "Go to the form" left');
    for (const k of ['writing.demoNote', 'writing.demoTeamShared', 'onboard.demoSimulated']) {
        const line = I18N.slice(I18N.indexOf(`'${k}':`), I18N.indexOf('},', I18N.indexOf(`'${k}':`)));
        assert.match(line, /en: '[^']+'/, k + ' English');
        assert.match(line, /el: '[^']+'/, k + ' Greek');
    }
});

test('after a report the next station starts with its own sharing state, in the demo and in every class', () => {
    // Rewritten on purpose: the demo-only guard is gone (owner's decision 1,
    // the demo review); tests/unit/continue-moves-station.test.mjs runs it.
    const at = APP.indexOf('    _advanceNarrativeToStation() {');
    assert.notEqual(at, -1);
    const fn = APP.slice(at, APP.indexOf('\n    }\n', at) + 6);
    assert.doesNotMatch(fn, /MARSVET_DEMO_SIMULATED_TEAM/, 'not the open demo only any more');
    assert.match(fn, /rn\.advanceLocation\(this\.currentLocationIndex\);/, 'as Next does (navigateLocation)');
    assert.match(fn, /const stale = document\.getElementById\('rashomon-timeline-panel'\);\s*if \(stale\) stale\.remove\(\);/);
    // Both ways on from a report call it, right after the index moves.
    const pAt = APP.indexOf('async proceedAfterWriting(');
    const proceed = APP.slice(pAt, APP.indexOf('\n    async showCompletion()', pAt));
    assert.match(proceed, /this\.currentLocationIndex = unfinished;\s*this\._advanceNarrativeToStation\(\);/);
    assert.match(proceed, /this\.currentLocationIndex\+\+;\s*this\._advanceNarrativeToStation\(\);/);
    // Next / Previous still move the engine themselves, as before.
    assert.match(APP, /this\.currentLocationIndex = newIndex;\s*\/\/ Advance Rashomon Narrative to new location\s*if \(window\.RashomonNarrative && window\.RashomonNarrative\.isActive\(\)\) \{\s*window\.RashomonNarrative\.advanceLocation\(newIndex\);/);
});

test('the review before sending counts the demo’s simulated seats; Team Setup says they are simulated', () => {
    assert.match(APP, /rolesContributed = Math\.max\(claimed, fromMembers, 1\);\s*(\/\/[^\n]*\n\s*)*if \(window\.MARSVET_DEMO_SIMULATED_TEAM === true\) rolesContributed = Math\.max\(rolesContributed, totalRoles\);/);
    assert.match(APP, /if \(window\.MARSVET_DEMO_SIMULATED_TEAM === true\) \{\s*line \+= ' · ' \+ t\('onboard\.demoSimulated', '3 more are simulated in the demo'\);\s*\}/);
});

test('the Teams tab counts joined students under "Joined", with a tooltip, not "Students"', () => {
    assert.match(TMUI, /<span class="tm8-stat-num">\$\{stats\.totalStudents\}<\/span>\s*<span class="tm8-stat-label">\$\{this\._t\('team\.stat\.joined', 'Joined'\)\}<\/span>/);
    assert.match(TMUI, /title="\$\{TeamManagerUI\._esc\(this\._t\('team\.stat\.joinedTitle', 'Students who have joined their team on their own device'\)\)\}"/);
    assert.match(HUB_I18N, /'team\.stat\.joined':\s*\{ en: 'Joined', el: 'Συνδέθηκαν' \}/);
    assert.doesNotMatch(TMUI, /team\.stat\.students/);
});

// ---------------------------------------------------------------------------
// Review round 3 (item 7, teacher side, and the student notes).
// ---------------------------------------------------------------------------

const LB_UI = read('ar-app/js/leaderboard-ui.js');
const LIVE_CSS = read('ar-app/teacher-dashboard/dashboard.css');
const LIVE_HTML = read('ar-app/teacher-dashboard/index.html');
const LA_HTML = read('ar-app/analytics/teacher-dashboard.html');
const LIVE_JS = read('ar-app/teacher-dashboard/dashboard.js');

test('the teacher’s leaderboard loads its sample teams at once, and has no "Exit Demo" inside the platform demo', () => {
    const at = LB_UI.indexOf('    renderTeacherDashboard(containerId, options = {}) {');
    const fn = LB_UI.slice(at, LB_UI.indexOf('\n    },', at));
    assert.match(fn, /if \(demoModeEnabled && !LeaderboardSystem\.hasMockData\(\)\) LeaderboardSystem\.loadMockData\(8\);/);
    assert.match(LB_UI, /platformDemo = sessionStorage\.getItem\(LeaderboardSystem\.PLATFORM_DEMO_KEY\) === '1';/);
    assert.match(LB_UI, /\$\{platformDemo \? '' : `<button class="lb8-btn-text lb8-btn-text--danger" onclick="LeaderboardUI\.disableDemoMode\(\)">/);
});

test('at phone width the print kit, the live dashboard’s header and the LA dashboard’s header wrap', () => {
    assert.match(HUB, /#cards-section label \{ display: flex !important; flex-wrap: wrap; white-space: normal !important; max-width: 100%; \}/);
    // From 1100 px down since 2 Dec 2026: the header buttons keep their
    // words on a phone now, so the header wraps sooner; a phone is inside it.
    assert.match(LIVE_CSS, /@media \(max-width: 1100px\) \{\s*\.dashboard-header \{\s*position: static;\s*height: auto;\s*flex-wrap: wrap;/);
    assert.match(LA_HTML, /\.dashboard-header \{ flex-wrap: wrap; gap: 10px; padding: 14px 16px; \}/);
});

test('the live feed names its events plainly and folds the same moment into one row with a count', () => {
    // Through the page's language layer (dashT, aliased T): same English.
    assert.match(LIVE_JS, /case 'hotspot_tap':\s*return (?:T\('dash\.feed\.clue', )?'Tapped a clue in the AR view'\)?;/);
    assert.match(LIVE_JS, /case 'hotspot_location_start': return (?:T\('dash\.feed\.arStation', )?'Opened a station in the AR view'\)?;/);
    assert.match(LIVE_JS, /row\.count = \(row\.count \|\| 1\) \+ 1;/);
    assert.match(LIVE_JS, /\$\{normalized\.count > 1 \? ` <span class="activity-count">×\$\{Number\(normalized\.count\)\}<\/span>` : ''\}/);
});

test('at phone width the Story & Content Editor wraps its rows, and the LA dashboard’s tables scroll inside their cards', () => {
    // The editor: mode buttons, six steps, media rows, vocabulary grid
    // (445 px, 759 px at Media & Vocab, at 390), and its template cards'
    // 350 px minimum column.
    for (const cls of ['ce-mode-row', 'ce-steps', 'ce-vocab-grid']) assert.match(HUB, new RegExp(`<div class="${cls}" style="display: (flex|grid);`), cls);
    assert.equal((HUB.match(/<div class="ce-media-row" style="display: flex; gap: 10px; margin-bottom: 10px;">/g) || []).length, 2, 'both scenes’ first media rows');
    assert.match(HUB, /div\.className = 'ce-media-row';\s*div\.style\.cssText = 'display: flex; gap: 10px; margin-bottom: 10px;';/, 'and the rows "+ Add Media" adds');
    assert.equal((HUB.match(/<div class="ce-vocab-grid" style="display: grid; grid-template-columns: 1fr 2fr 2fr auto;/g) || []).length, 2, 'the first word and the words "+ Add" adds');
    const at = HUB.indexOf('.ce-mode-row { flex-wrap: wrap;');
    assert.notEqual(at, -1);
    const rule = HUB.slice(HUB.lastIndexOf('@media (max-width: 600px) {', at), HUB.indexOf('\n        }', at));
    assert.match(rule, /\.ce-steps \.wizard-step \{ flex: 1 1 30% !important; min-width: 0;/);
    assert.match(rule, /\.ce-media-row > input \{ order: 1; flex: 1 1 100% !important; min-width: 0; \}/);
    assert.match(rule, /\.ce-vocab-grid \{ grid-template-columns: minmax\(0, 1fr\) auto !important; \}/);
    assert.match(HUB, /<div class="ce-tpl-grid" style="display: grid; grid-template-columns: repeat\(auto-fill, minmax\(min\(350px, 100%\), 1fr\)\); gap: 20px;">/);
    // The LA dashboard (about 280 px wide in the hub on a phone): .card is
    // overflow: hidden, so the tables scroll in the card body instead.
    const la = LA_HTML.slice(LA_HTML.indexOf('@media (max-width: 640px) {'), LA_HTML.indexOf('@media (min-width: 1600px)'));
    assert.match(la, /\.card-body \{ overflow-x: auto; \}/);
    assert.match(la, /\.card-header \{ flex-wrap: wrap; gap: 8px; \}/);
    assert.match(la, /\.colored-stat \{ min-width: 0; overflow-wrap: anywhere; \}/);
    // The roster's select-all box names itself, as the row boxes do.
    assert.match(HUB, /<input type="checkbox" id="mcsr-select-all" aria-label="\$\{this\._esc\(hubT\('hub\.roster\.selectAll', 'Select all waiting'\)\)\}"/);
});

test('the "Response sent · undo" strips stand in the page, a row wide, and the LA dashboard’s tabs wrap', () => {
    // Fixed over the screen's foot they squeezed their message into a column
    // on a phone and covered the page's own buttons; since the owner's phone
    // test of 8 Dec 2026 (one layer at a time) both strips, the pending one
    // and showUndoWindow's, stand in the page (js/ms-states.js placeInPage)
    // and take the row's width, the countdown and Undo wrapping under the
    // message where they do not fit beside it.
    const css = read('ar-app/app-styles.css');
    assert.equal(css.indexOf('#ms-review-undo-strip,\n    body > .ms-review-undo {'), -1, 'no phone rule for fixed strips');
    const rule = css.slice(css.indexOf('.ms-review-undo {'), css.indexOf('}', css.indexOf('.ms-review-undo {')));
    assert.doesNotMatch(rule, /position: fixed/);
    assert.match(rule, /flex-wrap: wrap;/);
    assert.match(css, /\.ms-review-undo \.label \{ flex: 1 1 14em; min-width: 0; \}/);
    const ms = read('ar-app/js/ms-states.js');
    assert.doesNotMatch(ms, /position:fixed; left:50%; transform:translateX\(-50%\); bottom:20px/);
    const la = LA_HTML.slice(LA_HTML.indexOf('@media (max-width: 640px) {'), LA_HTML.indexOf('@media (min-width: 1600px)'));
    assert.match(la, /\.tab-navigation \{ flex-wrap: wrap; overflow-x: visible; \}/);
});

test('the live feed groups as events arrive, with the students’ ISO times, and names the time spent at a station', () => {
    const grab = (sig) => liftMethod(LIVE_JS, sig);
    const D = new Function(`const Dashboard = ({ ${grab('    _groupActivity(items) {')}, ${grab('    _activityMs(ts) {')}, ${grab('    _normalizeActivityEvent(event) {')} }); return Dashboard;`)();
    const t0 = Date.parse('2026-12-02T09:00:00.000Z');
    const ev = (et, data, ms, team = 'Team Phoenix') =>
        D._normalizeActivityEvent({ eventType: et, data, teamName: team, timestamp: new Date(ms).toISOString() });
    const rows = D._groupActivity([
        ev('location_visit', { locationName: 'Station 2' }, t0),
        ev('location_visit', { locationName: 'Station 2' }, t0 - 5000),
        ev('location_visit', { locationName: 'Station 2' }, t0 - 9000),
        ev('location_visit', { locationName: 'Station 2' }, t0 - 9000, 'Team Odyssey'),
        ev('location_visit', { locationName: 'Station 2' }, t0 - 120000, 'Team Odyssey'),
    ]);
    assert.deepEqual(rows.map((r) => [r.groupId, r.count || 1]),
        [['Team Phoenix', 3], ['Team Odyssey', 1], ['Team Odyssey', 1]],
        'same team, same text, within a minute: one row with a count; ISO strings no longer subtract to NaN');
    assert.equal(D._activityMs(t0), t0);
    assert.equal(D._activityMs({ toMillis: () => t0 }), t0);
    assert.equal(D._activityMs('not a date'), null);
    assert.equal(D._activityMs(undefined), null);
    assert.equal(ev('location_duration', { locationIndex: 1, durationSeconds: 125 }, t0).message, 'Spent 2 min 5 s at Station 2');
    assert.equal(ev('location_duration', { locationIndex: 0, durationSeconds: 42 }, t0).message, 'Spent 42 s at Station 1');
    assert.equal(ev('location_duration', { locationIndex: 2 }, t0).message, 'Left Station 3');
    // A new event repaints the feed through renderActivityFeed (where the
    // grouping is), once per burst, instead of inserting itself alone.
    const add = grab('    addActivityItem(event) {');
    assert.match(add, /this\.renderActivityFeed\(\)/);
    assert.match(add, /if \(this\._activityRepaintPending\) return;/);
    assert.doesNotMatch(add, /insertAdjacentHTML/);
    assert.match(grab('    renderActivityFeed() {'), /const grouped = Dashboard\._groupActivity\(items\);/);
    assert.equal(ev('hotspot_observation_set', { locationKey: 'x', totalTapped: 4 }, t0).message, 'Marked every required clue in the AR view');
});

test('the live feed shows the newest events first, folds a team’s arrival, and skips an event it cannot read', () => {
    // The listener's first snapshot delivers newest first; each student logs
    // location_visit then hotspot_location_start on arrival, so a team's
    // identical rows are never neighbours; the LA events carry the team's id.
    const grab = (sig) => liftMethod(LIVE_JS, '    ' + sig);
    const feed = { innerHTML: '' };
    const doc = { getElementById: (id) => (id === 'activity-feed' ? feed : null) };
    const methods = ['renderActivityFeed() {', '_groupActivity(items) {', '_activityMs(ts) {', '_normalizeActivityEvent(event) {',
        '_activityMatchesFilter(normalized) {', '_activityItemHtml(normalized) {', '_escapeHtml(s) {'].map(grab).join(', ');
    const D = new Function('document', `const Dashboard = ({ activityLog: [], activityFilter: 'all', ${methods} }); return Dashboard;`)(doc);
    const t0 = Date.parse('2026-12-02T09:00:00.000Z');
    const at = (s) => new Date(t0 + s * 1000).toISOString();
    const log = [{ eventType: 'location_visit', data: { locationName: 'Station 2' }, teamId: 'T002', timestamp: at(10) }];
    for (let m = 3; m >= 0; m--) {
        log.push({ eventType: 'hotspot_location_start', data: {}, teamId: 'T001', timestamp: at(m + 0.5) });
        log.push({ eventType: 'location_visit', data: { locationName: 'Station 2' }, teamId: 'T001', timestamp: at(m) });
    }
    log.push({ eventType: 'cases_info_sharing', data: { role: 42 }, teamId: 'T001', timestamp: at(1) });   // role not a string: throws
    log.push({ eventType: 'scenario_completion', data: {}, teamId: 'T003', timestamp: at(-600) });
    D.activityLog = log;
    D.renderActivityFeed();
    const rows = [...feed.innerHTML.matchAll(/class="activity-title">([^<]*?)\s*(?:<span class="activity-count">×(\d+)<\/span>)?<\/div>/g)]
        .map((m) => `${m[1].trim()} ×${m[2] || 1}`);
    assert.deepEqual(rows, [
        'Entered Station 2 ×1',                  // Team T002, the newest
        'Opened a station in the AR view ×4',   // Team T001's four students
        'Entered Station 2 ×4',
        'Finished the scenario ×1',             // the oldest, last
    ]);
});

test('both dashboards follow research mode switched in another tab, in their own storage namespace', () => {
    for (const page of [LIVE_HTML, LA_HTML]) {
        assert.match(page, /var p = \(window\.MARSVET_DEMO_STORAGE && window\.MARSVET_DEMO_STORAGE\.prefix\) \|\| '';\s*if \(e\.key === p \+ 'mvet-research-mode'\) document\.body\.classList\.toggle\('mv-research-mode', e\.newValue === '1'\);/);
    }
});

test('the Teams tab explains Ready, Progress and a card’s count; Delete class reads plainly', () => {
    for (const k of ['team.stat.readyTitle', 'team.stat.progressTitle', 'team.card.badgeTitle']) {
        assert.ok(TMUI.includes(`this._t('${k}'`), k);
        const key = k.replace(/\./g, '\\.');
        assert.match(HUB_I18N, new RegExp("'" + key + "':\\s*\\{ en: '[^']+', el: '[^']+' \\}"), k);
    }
    assert.match(HUB, /hubT\(researchView \? 'hub\.mc\.settings\.confirmDelete' : 'hub\.mc\.settings\.confirmDeletePlain'/);
    assert.match(HUB, /mvConfirm\(confirmText, \{/);
});

test('the student notes: the tour waits in the open demo, room at the bottom, the feedback in view with the strip, timers per set of roles', () => {
    assert.match(DEMO, /if \(!localStorage\.getItem\('mars-vet:tour-seen-v1'\)\) localStorage\.setItem\('mars-vet:tour-seen-v1', 'demo'\);/);
    // The room at the bottom was for the ribbon and "Need help?" floating
    // there. Since 2 Dec 2026 the DEMO bar is at the top of the page and, on a
    // phone, "Need help?" sits in the page (app-styles.css): nothing floats at
    // the foot, so no screen needs the room.
    assert.doesNotMatch(DEMO, /padding-bottom:56px/);
    assert.match(CSS_APP, /@media \(max-width: 900px\) \{\s*#student-help-btn \{\s*position: static !important;/);
    // After Submit the page shows what follows the Submit bar from the bar
    // down: the bar, the "Response sent · undo" strip (in the page right
    // after the bar since 8 Dec 2026), then the feedback from its top down to
    // its Continue. It waits, briefly, for the strip still to come: one put
    // in during the move pushed Continue off the screen. No room is kept for
    // a strip over the foot any more.
    const after = APP.slice(APP.indexOf('feedbackSection.appendChild(continueBtn);'), APP.indexOf('return; // Wait for user to click continue'));
    assert.doesNotMatch(after, /const room = /);
    assert.match(after, /feedbackSection\.style\.marginBottom = '';\s*continueBtn\.style\.scrollMarginBottom = '';/);
    assert.match(after, /const top = \(bar && bar\.getClientRects\(\)\.length\) \? bar : feedbackSection;/);
    assert.match(after, /top\.scrollIntoView\(\{ behavior: still \? 'auto' : 'smooth', block: 'start' \}\)/);
    assert.match(after, /if \(top !== bar \|\| stripIn\(\) \|\| typeof MutationObserver !== 'function'\) move\(\);/);
    assert.match(after, /setTimeout\(\(\) => \{ wait\.disconnect\(\); move\(\); \}, 400\);/);
    assert.match(DEMO, /var heldKey = docId \+ '\|' \+ held\.slice\(\)\.sort\(\)\.join\(','\);\s*if \(watched\[heldKey\]\) return;/);
});
