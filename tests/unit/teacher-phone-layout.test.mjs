/**
 * The teacher's pages on a phone: the rules behind the owner's review of
 * 8 Dec 2026 ("Teacher view from mobile phone is messed up
 * visual/UI-UX-wise"). tests/e2e/teacher-phone.spec.mjs measures the result
 * at 390 px and checks that a 1366 px laptop keeps its layout; this file pins
 * where each rule lives, so a later edit cannot move a phone rule onto every
 * screen or drop one without notice.
 *
 *  1. The hub's tabs have a short name for a phone where the long one will
 *     not fit ("Classes", "Library", "Αναλυτικά"), in both languages, hidden
 *     on a wide screen.
 *  2. Every layout change sits under max-width 600 px (699 px for the My
 *     Classes columns, which stack from there): the header grid, the
 *     one-row tabs, the single padding, the hidden build tag, the class
 *     named once, the short student rows.
 *  3. A student who has joined is marked on the roster, and only a phone
 *     leaves that roster row out: the member's × removes the student from
 *     the team and its roster alike.
 *  4. The live dashboard's red bar leaves the stuck team to the "Needs
 *     attention" card only on a phone, where the card comes right under it.
 *  5. Running text is justified on the teacher pages too; Greek may break
 *     at syllables, English never.
 *
 * Fails against the unmodified tree: all five.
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

/** Strip comments so a rule quoted in prose cannot satisfy — or trip — a check. */
const noCssComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '');

/** The bodies of every `@media (<query>) { … }` block, braces matched. */
function mediaBlocks(css, query) {
    const out = [];
    const head = `@media (${query})`;
    let at = css.indexOf(head);
    while (at !== -1) {
        const open = css.indexOf('{', at);
        let depth = 0;
        let i = open;
        for (; i < css.length; i++) {
            if (css[i] === '{') depth++;
            else if (css[i] === '}' && --depth === 0) break;
        }
        out.push(css.slice(open + 1, i));
        at = css.indexOf(head, i);
    }
    return out.join('\n');
}

/** The CSS outside every @media block. */
function outsideMedia(css) {
    let out = '';
    let i = 0;
    while (i < css.length) {
        const at = css.indexOf('@media', i);
        if (at === -1) { out += css.slice(i); break; }
        out += css.slice(i, at);
        let depth = 0;
        let j = css.indexOf('{', at);
        for (; j < css.length; j++) {
            if (css[j] === '{') depth++;
            else if (css[j] === '}' && --depth === 0) break;
        }
        i = j + 1;
    }
    return out;
}

const HUB = read('ar-app/hub.html');
const HUB_CSS = noCssComments(HUB.slice(HUB.indexOf('<style>'), HUB.indexOf('</style>')));
const PHONE = mediaBlocks(HUB_CSS, 'max-width: 600px');
const STACKED = mediaBlocks(HUB_CSS, 'max-width: 699px');
const WIDE = outsideMedia(HUB_CSS);
const I18N = read('ar-app/js/hub-i18n.js');
const TMUI = read('ar-app/js/team-manager-ui.js');
const DASH_JS = read('ar-app/teacher-dashboard/dashboard.js');
const DASH_CSS = noCssComments(read('ar-app/teacher-dashboard/dashboard.css'));
const ATTN_CSS = noCssComments(read('ar-app/teacher-dashboard/attention.css'));

test('1. the hub\'s tabs carry a short name for a phone, in both languages', () => {
    const nav = HUB.slice(HUB.indexOf('<nav class="tab-nav">'), HUB.indexOf('</nav>', HUB.indexOf('<nav class="tab-nav">')));
    for (const [tab, key] of [['my-classes', 'myClasses'], ['content-library', 'contentLibrary'], ['analytics-hub', 'analytics']]) {
        const btn = nav.slice(nav.indexOf(`showTab('${tab}'`) - 80, nav.indexOf('</button>', nav.indexOf(`showTab('${tab}'`)));
        assert.match(btn, /class="tab-btn has-short/, `${tab}: marked as having a short name`);
        assert.match(btn, new RegExp(`<span class="tab-lbl" data-i18n="hub\\.nav\\.${key}">`), `${tab}: its long name`);
        assert.match(btn, new RegExp(`<span class="tab-lbl-short" data-i18n="hub\\.nav\\.short\\.${key}">`), `${tab}: its short name`);
        const entry = I18N.match(new RegExp(`'hub\\.nav\\.short\\.${key}':\\s*\\{\\s*en: '([^']+)',\\s*el: '([^']+)'`));
        assert.ok(entry, `hub.nav.short.${key} in English and Greek`);
    }
    assert.match(I18N, /'hub\.nav\.short\.myClasses':\s*\{\s*en: 'Classes',\s*el: 'Τάξεις'/);
    assert.match(I18N, /'hub\.nav\.short\.contentLibrary':\s*\{\s*en: 'Library',\s*el: 'Βιβλιοθήκη'/);
    // Hidden on a wide screen, shown (and the long name hidden) on a phone.
    assert.match(WIDE, /\.tab-btn \.tab-lbl-short \{ display: none; \}/);
    assert.match(PHONE, /\.tab-nav \.tab-btn\.has-short \.tab-lbl \{ display: none; \}/);
    assert.match(PHONE, /\.tab-nav \.tab-btn\.has-short \.tab-lbl-short \{ display: block; \}/);
    // One row: the phone rule no longer wraps them.
    assert.match(PHONE, /\.tab-nav \{ flex-wrap: nowrap;/);
});

test('2. every layout change sits under a phone\'s width', () => {
    const phoneOnly = [
        /\.main-header-inner \{\s*display: grid !important;/,
        /#user-info \{ display: contents; \}/,
        /\.tab-content \{ padding: 10px 8px 24px; \}/,
        /\.section-card \{ padding: 16px 14px;/,
        /#build-badge \{ display: none !important; \}/,
        /\.mc-session-for, \.mc-session-name \{ display: none; \}/,
        /\.mcs-row \{\s*display: grid !important;/,
        /\.mc-set-ctl \{ flex: 1 1 100% !important;/,
        /\.tm8-stats-row \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/,
    ];
    for (const re of phoneOnly) {
        assert.match(PHONE, re, `in the phone block: ${re}`);
        assert.doesNotMatch(WIDE, re, `not on every screen: ${re}`);
    }
    for (const re of [/#mc-sidebar > h3 \{ display: none; \}/, /#my-classes:not\(\.mc-has-class\) #mc-detail \{ display: none; \}/]) {
        assert.match(STACKED, re, `where the columns stack: ${re}`);
        assert.doesNotMatch(WIDE, re);
    }
    // The hooks those rules hang on.
    assert.match(HUB, /function mcMarkClassOpen\(selected\) \{[\s\S]{0,200}classList\.toggle\('mc-has-class', !!selected\)/);
    assert.equal((HUB.match(/mcMarkClassOpen\(selected\);/g) || []).length, 2, 'the header and the mode both mark it');
    assert.match(HUB, /<div class="mc-session-for"/);
    assert.match(HUB, /<strong class="mc-session-name"/);
    assert.match(HUB, /<div class="mc-empty-state"/);
    assert.match(HUB, /'<div class="mcs-row"/);
    // On a wide screen the name-and-school group adds nothing.
    assert.match(WIDE, /\.hub-who \{ display: contents; \}/);
});

test('3. a joined student is marked on the roster, and only a phone leaves the row out', () => {
    assert.match(TMUI, /const rosterJoined = \(em\) => joinedEmails\.has\(String\(em \|\| ''\)\.trim\(\)\.toLowerCase\(\)\);/);
    assert.match(TMUI, /class="tm8-roster\$\{rosterAllJoined \? ' tm8-roster--joined' : ''\}"/);
    assert.match(TMUI, /class="tm8-chip\$\{rosterJoined\(em\) \? ' tm8-chip--joined' : ''\}"/);
    assert.match(PHONE, /\.tm8-roster \.tm8-chip--joined, \.tm8-roster--joined \{ display: none !important; \}/);
    assert.doesNotMatch(WIDE, /tm8-chip--joined/);
    // The member's × still removes the student from the roster as well.
    const rm = TMUI.slice(TMUI.indexOf('async removeMember(teamId, email)'), TMUI.indexOf('async removeMember(teamId, email)') + 1200);
    assert.match(rm, /TeamManager\.removeFromRoster\(team\.code, email\)/);
});

test('4. the live dashboard\'s red bar leaves the stuck team to the panel only on a phone', () => {
    const bar = DASH_JS.slice(DASH_JS.indexOf('    updateAlertBar() {'), DASH_JS.indexOf('    showAlertDetails(alertId) {'));
    assert.match(bar, /window\.matchMedia\('\(max-width: 600px\)'\)\.matches/);
    assert.match(bar, /const leaveToPanel = phone && !!document\.getElementById\('attn-panel'\);/);
    assert.match(bar, /&& !\(leaveToPanel && a\.type === 'stuck_group'\)/);
    // Every other alert keeps its place in the bar.
    assert.doesNotMatch(bar, /a\.type !== 'collaboration_dropping'|leaveToPanel && a\.type !== /);
    // And the header's four rows are a phone's.
    const phone = mediaBlocks(DASH_CSS, 'max-width: 600px');
    assert.match(phone, /\.dashboard-header \{\s*display: grid;\s*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/);
    assert.match(phone, /\.dashboard-header \.mv-lang-switch \{\s*grid-column: 4;\s*grid-row: 1;/);
    assert.doesNotMatch(outsideMedia(DASH_CSS), /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
});

test('5. running text on the teacher pages is justified; only Greek breaks at syllables', () => {
    const just = WIDE.match(/([^{}]+)\{\s*text-align: justify;\s*\}/g) || [];
    const sel = just.join('\n');
    for (const s of ['.section-card > p', '.mc-hint', '.mc-grading-note', '.mc-grading-report', '.mc-set-help',
        '#mc-research-mode-help', '#help-research-mode-help', '.help-step__body p', '.mc-session-print > span']) {
        assert.ok(sel.includes(s), `${s} is justified`);
    }
    assert.match(WIDE, /:is\(\.section-card > p,[\s\S]*?\):lang\(el\) \{\s*-webkit-hyphens: auto; hyphens: auto;/);
    assert.doesNotMatch(HUB_CSS, /hyphens: auto;[^}]*\}[^{]*\.section-card > p[^{]*\{/, 'no hyphenation outside :lang(el)');
    // The attention card's sentence, in the hub and on the live dashboard.
    assert.match(ATTN_CSS, /\.attn-card \.attn-detail \{[^}]*text-align: justify;/);
    assert.match(ATTN_CSS, /\.attn-card \.attn-detail:lang\(el\) \{ -webkit-hyphens: auto; hyphens: auto; \}/);
    // No button, tab, chip or form label is justified (.materials-label is
    // the print materials' description line, running text since the second
    // sweep of 8 Dec 2026).
    for (const s of just) assert.doesNotMatch(s, /btn|tab|chip|badge|summary|(^|[\s,>+~(])label\b/, s);
});
