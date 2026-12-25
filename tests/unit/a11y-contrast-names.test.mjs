/**
 * Colours that pass WCAG 2.1 AA, and a name for every control.
 *
 * Text on the teacher hub's generated rows, the scenario editor, the analytics
 * badges, the locked achievement and the role card accents must reach the AA
 * contrast ratio (the hub's --text-muted, #57626E, is 6.22:1 on white). Every
 * select, scroll box, frame and icon-only button must carry an accessible name
 * (label for=, aria-label, title) or keyboard focus (tabindex, role).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, hubSource, loadMethod, repoSource } from './source.mjs';

const read = (rel) => repoSource('ar-app/' + rel);

const HUB = hubSource();
const ANALYTICS = read('analytics/teacher-dashboard.html');
const APP_CSS = read('app-styles.css');
const PROGRESS = read('student-progress.html');
// The station page (js/briefing-v3.js) takes the darker role palette for the
// card and the shared brief alike.
const BRIEFING = read('js/briefing-v3.js');
const APP = appSource();
const DASH = read('teacher-dashboard/dashboard.js');
const INDEX = read('index.html');
const LB = read('js/leaderboard-ui.js');
const HUB_I18N = read('js/hub-i18n.js');
const LOGIN_I18N = read('js/login-i18n.js');

const rgb = (hex) => { const h = hex.replace('#', ''); const f = h.length === 3 ? [...h].map((c) => c + c).join('') : h; return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)); };
const lum = ([r, g, b]) => { const c = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** A colour at an alpha over an opaque one, as the browser paints it. */
const over = (top, alpha, under) => top.map((v, i) => Math.round(v * alpha + under[i] * (1 - alpha)));
const stripComments = (s) => s.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');

test('no text in the old pale greys on the teacher pages or in the student styles', () => {
    // Text only. docs/OPERATIONS.md keeps "no global #8A95A1 grey recolour":
    // a decorative use (an icon, a medal, a border) keeps it, so the one icon
    // rule that sets it as a colour is left out here.
    const DECORATIVE = /\.lb8-empty-box svg \{[^}]*\}/;
    for (const [name, src] of [['hub.html', HUB], ['analytics/teacher-dashboard.html', ANALYTICS], ['app-styles.css', APP_CSS]]) {
        const bad = stripComments(src).replace(DECORATIVE, '').match(/(?<![-\w])color:\s*#(8A95A1|6B7480|9aa3ad)\b/gi) || [];
        assert.deepEqual(bad, [], name);
    }
    assert.match(APP_CSS, /\.lb8-empty-box svg \{\s*color: #8A95A1;/, 'the decorative icon keeps its grey');
    assert.ok(ratio(rgb('#57626E'), rgb('#FFFFFF')) >= 4.5 && ratio(rgb('#57626E'), rgb('#EDF1F5')) >= 4.5, 'the grey that replaced them');
});

test('the four role accents read 4.5:1 as text and under white text, the same in the role card and the shared brief', () => {
    const card = {};
    for (const m of BRIEFING.matchAll(/(navigator|narrator|recorder|critic):\s*\{ icon: '[^']*',\s*ink: '(#[0-9A-Fa-f]{6})'/g)) card[m[1]] = m[2];
    assert.equal(Object.keys(card).length, 4, 'the four roles');
    // One palette in both arms: the role card and the shared brief are drawn
    // by the same module from the same table, and app.js keeps no second one.
    assert.doesNotMatch(APP, /const ACCENT = \{/, 'no second palette in app.js');
    for (const [role, hex] of Object.entries(card)) {
        for (const bg of ['#FFFFFF', '#EDF1F5']) assert.ok(ratio(rgb(hex), rgb(bg)) >= 4.5, `${role} ${hex} on ${bg}: ${ratio(rgb(hex), rgb(bg)).toFixed(2)}`);
        assert.ok(ratio(rgb('#FFFFFF'), rgb(hex)) >= 4.5, `white on ${role}`);
    }
});

test('a scenario-editor step not reached yet is faded but readable', () => {
    const marks = HUB.match(/class="wizard-step" data-step="\d" data-on-click="goToStep\(\d\)" style="[^"]*opacity: ([\d.]+);"/g) || [];
    assert.equal(marks.length, 5, 'steps 2 to 6');
    const js = HUB.slice(HUB.indexOf('function goToStep(step) {'), HUB.indexOf('currentStoryStep = step;'));
    const faded = Number(/el\.style\.opacity = '([\d.]+)';\s*\}/.exec(js)[1]);
    for (const a of [faded, ...marks.map((m) => Number(/opacity: ([\d.]+);/.exec(m)[1]))]) {
        const fg = over(rgb('#121A24'), a, rgb('#F7F9FB'));
        assert.ok(ratio(fg, rgb('#F7F9FB')) >= 4.5, `opacity ${a}: ${ratio(fg, rgb('#F7F9FB')).toFixed(2)}:1`);
    }
});

test('all eight team colours can carry white letters on the map and its key', () => {
    const colour = loadMethod(DASH, 'getGroupColor');
    for (let i = 0; i < 8; i++) {
        const bg = colour(i);
        assert.ok(ratio(rgb('#FFFFFF'), rgb(bg)) >= 4.5, bg);
    }
});

test('the team badge, the analytics DEMO badge and the LOW bar read 4.5:1', () => {
    const badge = HUB.slice(HUB.indexOf('.tm8-card-badge {'), HUB.indexOf('}', HUB.indexOf('.tm8-card-badge {')));
    const wash = /background: rgba\(0,0,0,([\d.]+)\);/.exec(badge);
    assert.ok(wash, 'a dark wash under the badge');
    for (const head of ['#1F7A4D', '#A05F12', '#4F46E5']) {
        assert.ok(ratio(rgb('#FFFFFF'), over([0, 0, 0], Number(wash[1]), rgb(head))) >= 4.5, `badge on ${head}`);
        assert.ok(ratio(rgb('#FFFFFF'), rgb(head)) >= 4.5, `team name on ${head}`);
    }
    assert.match(HUB, /\.tm8-header--waiting \{[^}]*background: #4F46E5;/);
    const la = /id="la-demo-badge"[^>]*background: (#[0-9A-Fa-f]{6}); color: (#[0-9A-Fa-f]{6});/.exec(ANALYTICS);
    assert.ok(ratio(rgb(la[2]), rgb(la[1])) >= 4.5, 'analytics DEMO badge');
    const low = /\.h-bar-low \{ background: (#[0-9A-Fa-f]{6}); \}/.exec(ANALYTICS)[1];
    assert.ok(ratio(rgb('#FFFFFF'), rgb(low)) >= 4.5, 'the LOW bar under its white figure');
});

test('the professional terms on the analytics page read 4.5:1 on their own tint', () => {
    const chip = /<span lang="en" style="background: (#[0-9a-f]{6})([0-9a-f]{2}); color: (#[0-9A-F]{6});[^"]*">\$\{escapeHtml\(term\)\}/i.exec(read('js/pages/analytics-dashboard/controller.js'));
    const tint = over(rgb(chip[1]), parseInt(chip[2], 16) / 255, rgb('#FFFFFF'));
    assert.ok(ratio(rgb(chip[3]), tint) >= 4.5, `${chip[3]}: ${ratio(rgb(chip[3]), tint).toFixed(2)}:1`);
});

test('a locked achievement greys its icon, not its words; the leaderboard notes are readable', () => {
    const locked = PROGRESS.slice(PROGRESS.indexOf('.achievement.locked {'), PROGRESS.indexOf('.achievement.earned {'));
    assert.doesNotMatch(locked.slice(0, locked.indexOf('}')), /opacity/, 'not the whole card');
    assert.match(locked, /\.achievement\.locked \.achievement-icon \{\s*opacity: 0\.4;/);
    const words = /\.achievement\.locked \.achievement-desc \{\s*color: (#[0-9A-Fa-f]{6});/.exec(locked)[1];
    const card = /\.achievement\.locked \{\s*background: (#[0-9A-Fa-f]{6});/.exec(locked)[1];
    assert.ok(ratio(rgb(words), rgb(card)) >= 4.5);
    const note = /\.lb8-metric-note \{[^}]*color: (#[0-9A-Fa-f]{6});/.exec(stripComments(APP_CSS))[1];
    assert.ok(ratio(rgb(note), rgb('#FFFFFF')) >= 4.5 && ratio(rgb(note), rgb('#F7F9FB')) >= 4.5, 'leaderboard note');
});

/** <select> tags without a name, in markup and in the templates scripts write. */
function unnamedSelects(src) {
    const s = stripComments(src);
    const fors = new Set([...s.matchAll(/<label[^>]*\bfor="([^"]+)"/g)].map((m) => m[1]));
    const out = [];
    for (const m of s.matchAll(/<select\b([^>]*)>/g)) {
        const a = m[1];
        // A "<select>" in a line comment is prose, not markup.
        if (s.slice(s.lastIndexOf('\n', m.index) + 1, m.index).includes('//')) continue;
        if (/aria-label(ledby)?\s*=|\btitle\s*=/.test(a)) continue;
        const id = /\bid="([^"]+)"/.exec(a);
        if (id && fors.has(id[1])) continue;
        const back = s.slice(Math.max(0, m.index - 400), m.index);
        if (back.lastIndexOf('<label') > back.lastIndexOf('</label>')) continue;
        out.push(m[0].slice(0, 90));
    }
    return out;
}

test('every select in the hub and the live dashboard has a name', () => {
    assert.deepEqual(unnamedSelects(HUB), [], 'hub.html');
    assert.deepEqual(unnamedSelects(DASH), [], 'teacher-dashboard/dashboard.js');
    assert.match(HUB, /<label for="story-specialization"[^>]*>Subject<\/label>/);
    assert.match(HUB, /<label for="story-week"[^>]*>Week \/ Difficulty<\/label>/);
});

test('the analytics frame in the hub has a title', () => {
    assert.match(HUB, /<iframe data-src="analytics\/teacher-dashboard\.html" class="dashboard-embed" id="dashboard-frame" title="Learning Analytics Dashboard" data-i18n-title="hub\.an\.dash\.title"><\/iframe>/);
});

test('the three scroll boxes take keyboard focus and have a name', () => {
    assert.match(ANALYTICS, /<div class="activity-feed" id="activity-feed" tabindex="0" role="region" aria-labelledby="activity-feed-title">/);
    assert.match(ANALYTICS, /id="activity-feed-title">Live Activity</);
    // Named by its own label: the panel has no visible title, and the toggle
    // above names it already.
    assert.match(INDEX, /id="ws-example-text"[^>]*tabindex="0" role="region" aria-label="Worked example" data-i18n-aria-label="writing\.supports\.example"/);
    assert.match(LB, /<div class="lb8-table-wrap" tabindex="0" role="region" aria-label="\$\{this\._t\('leaderboard\.table\.aria', 'Team rankings'\)\}">/);
});

test('no "×" button goes without a name', () => {
    const bad = [];
    for (const [name, src] of [['hub.html', HUB], ['analytics', ANALYTICS], ['student-progress.html', PROGRESS], ['dashboard.js', DASH], ['index.html', INDEX]]) {
        for (const m of stripComments(src).matchAll(/<button\b([^>]*)>\s*(×|&times;|✕)\s*<\/button>/g)) {
            if (!/aria-label(ledby)?\s*=/.test(m[1])) bad.push(`${name}: ${m[0].slice(0, 90)}`);
        }
    }
    assert.deepEqual(bad, []);
});

test('the new names are in both languages', () => {
    for (const key of ['hub.a11y.dpLocation', 'hub.a11y.mediaType', 'leaderboard.table.aria']) {
        const m = new RegExp(`'${key.replace(/\./g, '\\.')}':\\s*\\{ en: '([^']+)',\\s*el: '([^']+)' \\}`).exec(HUB_I18N);
        assert.ok(m, key + ' in hub-i18n.js');
        assert.match(m[2], /[Ͱ-Ͽ]/, key + ' has Greek');
    }
    assert.match(LOGIN_I18N, /'leaderboard\.table\.aria':\s*\{ en: 'Team rankings', el: 'Κατάταξη ομάδων' \}/);
    assert.match(HUB, /data-i18n-aria-label="hub\.a11y\.mediaType"/);
    assert.match(HUB, /data-i18n-aria-label="hub\.a11y\.dpLocation"/);
});
