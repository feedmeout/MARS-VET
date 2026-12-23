/**
 * The research controls sit behind a research mode.
 *
 * The ordinary teacher view does not show the research condition, the research ID,
 * condition labels or the research exports; one switch at the bottom of a class's
 * Settings tab (per browser, localStorage 'mvet-research-mode') shows them. They are
 * only shown or hidden: the markup and logic stay, and a hidden control never
 * supplies a value.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, repoSource } from './source.mjs';
import { labels } from './print-set.mjs';

const read = (rel) => repoSource(rel);
const HUB = hubSource();
const LA = read('ar-app/analytics/teacher-dashboard.html');
const LIVE = read('ar-app/teacher-dashboard/index.html');
const LIVE_CSS = read('ar-app/teacher-dashboard/dashboard.css');
const TMUI = read('ar-app/js/team-manager-ui.js');
const CFG = read('ar-app/firebase-config.js');
const DEMO_HTML = read('ar-app/demo.html');

const HIDE = 'body:not(.mv-research-mode) .mv-research-only { display: none !important; }';
const SHOW = 'body.mv-research-mode .mv-ordinary-only { display: none !important; }';
const EARLY = "if (localStorage.getItem('mvet-research-mode') === '1') document.body.classList.add('mv-research-mode');";

test('the hub, the analytics dashboard and the live dashboard all hide research-only controls by default', () => {
    for (const [name, css] of [['hub.html', HUB], ['analytics', LA], ['live dashboard css', LIVE_CSS]]) {
        assert.ok(css.includes(HIDE), name + ': research-only rule');
        assert.ok(css.includes(SHOW), name + ': ordinary-only rule');
    }
    // The class is set at the top of <body>, before anything paints.
    for (const [name, page] of [['hub.html', HUB], ['analytics', LA], ['live', LIVE]]) {
        const at = page.indexOf('<body>');
        assert.notEqual(at, -1, name);
        assert.ok(page.slice(at, at + 400).includes(EARLY), name + ': research mode is read before anything paints');
    }
});

test('the switch keeps its choice in this browser, through a student sign-out on the same device', () => {
    assert.match(HUB, /function mcSetResearchMode\(on\) \{[\s\S]*?localStorage\.setItem\('mvet-research-mode', '1'\)[\s\S]*?localStorage\.removeItem\('mvet-research-mode'\)[\s\S]*?classList\.toggle\('mv-research-mode', !!on\)/);
    assert.match(HUB, /data-on-change="mcSetResearchMode\(this\.checked\)"/, 'the switch is wired');
    // The student sign-out / handover sweep removes every mvet- key it is not
    // told to keep.
    const at = CFG.indexOf('var PRESERVE = {');
    assert.notEqual(at, -1);
    assert.ok(CFG.slice(at, CFG.indexOf('};', at)).includes("'mvet-research-mode': 1"), 'kept by the sweep');
});

test('every research control of the inventory is wrapped, never restyled in place', () => {
    const wrapped = [
        // Settings: the research condition row (the select itself is untouched)
        [HUB, /<div class="mv-research-only">\s*\$\{row\(\s*hubT\('hub\.mc\.settings\.condHdr', 'Research condition'\)/],
        [HUB, /<select data-on-change="mcSettingsAssignCondition\(this\.value\)" id="mc-settings-condition" aria-label=/],
        // the class header's research ID
        [HUB, /<span class="mv-research-only">\$\{hubT\('hub\.mc\.detail\.researchId', 'Research ID: \{id\}'\)/],
        // New class: the condition block and its locked note
        [HUB, /<div class="mv-research-only">\s*<label[^>]*data-i18n="hub\.mc\.modal\.condition">Research condition<\/label>/],
        [HUB, /id="mc-v2-new-locked-note" class="mv-research-only"/],
        // Help: the research conditions section
        [HUB, /<div class="section-card mv-research-only">\s*<h2>[^\n]*data-i18n="hub\.help\.rc\.title"/],
        // Print materials: condition names, with plain words in the ordinary view
        [HUB, /<span class="mv-research-only" data-i18n="hub\.pm\.tab\.qr">QR Codes \(AR Condition\)<\/span><span class="mv-ordinary-only" data-i18n="hub\.pm\.tab\.qrPlain">/],
        [HUB, /<span class="mv-research-only" data-i18n="hub\.pm\.tab\.cards">Physical Cards \(Control Condition\)<\/span><span class="mv-ordinary-only"/],
        // the research exports
        [LA, /<span class="mv-research-only" style="display: contents;">\s*<button class="btn btn-light" data-on-click="showResearchExportPanel\(\)"/],
        [LIVE, /<span class="mv-research-only" style="display: contents;">\s*<a class="btn btn-light" id="research-export-link"/],
        // Teams tab: the condition picker and the team cards' condition chips
        [TMUI, /<label class="mv-research-only">\s*<span class="tm8-create-label">\$\{this\._t\('team\.label\.condition', 'Condition'\)\}<\/span>/],
        [TMUI, /<span class="mv-research-only" style="display: contents;">\$\{TeamManagerUI\._conditionPickerHtml\(classId\)\}<\/span>/],
        [TMUI, /<span class="mv-research-only" style="display: contents;">\$\{TeamManagerUI\._conditionBadge\(team\)\}<\/span>/],
    ];
    for (const [src, re] of wrapped) assert.match(src, re);
    // The print Mechanism select stays visible in both views (it decides
    // which kit prints); only its label changes to the Settings vocabulary.
    assert.match(HUB, /<span class="mv-research-only" data-i18n="hub\.pm\.mech\.label">Mechanism<\/span><span class="mv-ordinary-only" data-i18n="hub\.pm\.mech\.labelPlain">Information<\/span>/);
    assert.match(HUB, /<select id="print-mech-select"[^>]*>/);
});

test('a locked row never points at a hidden control: the ordinary view says why in plain words', () => {
    assert.match(HUB, /const studyNote = \(researchText\) => '<span class="mv-ordinary-only">' \+ hubT\('hub\.mc\.settings\.fixedByStudy'[^\n]*\n\s*\+ '<span class="mv-research-only">' \+ researchText \+ '<\/span>';/);
    for (const k of ['infoHelpLocked', 'delibHelpLocked', 'weightsHelpLocked']) {
        assert.match(HUB, new RegExp("studyNote\\(hubT\\('hub\\.mc\\.settings\\." + k + "'"), k + ' goes through studyNote');
    }
});

// A hidden research control never supplies a value (review C14).

function tmui(researchMode, pickerValue) {
    const win = {};
    const ctx = {
        window: win, console: { log() {}, warn() {} },
        document: {
            body: { classList: { contains: (c) => researchMode && c === 'mv-research-mode' } },
            getElementById: (id) => (id === 'tm-condition' ? { value: pickerValue } : null),
        },
        getClasses: () => [{ name: 'Class A', specId: 'C01' }],
        getConditionAssignments: () => ({}),
        Object, Array, String, JSON,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(TMUI, ctx);
    return win.TeamManagerUI || ctx.TeamManagerUI;
}

test('the Teams-tab picker supplies a condition only in research mode', () => {
    assert.equal(tmui(false, 'AR_ASYMMETRIC')._pickerCondition(), null, 'ordinary view: hidden, no value');
    assert.equal(tmui(true, 'AR_ASYMMETRIC')._pickerCondition(), 'AR_ASYMMETRIC', 'research mode: the picker decides');
    // A pinned class keeps its pin in both views.
    assert.equal(tmui(false, '')._conditionForNewTeams('C01', 'AR_SYMMETRIC'), 'AR_SYMMETRIC');
});

test('the New class dialog sends no condition, and locks nothing, outside research mode', () => {
    assert.match(HUB, /const researchMode = typeof mcResearchModeOn !== 'function' \|\| mcResearchModeOn\(\);\s*const condition = researchMode \? \(mcV2GetSelectedRadio\('mc-v2-condition'\) \|\| ''\) : '';/);
    // Nothing can lock: the dialog opens on "Not assigned", and the block is hidden.
    assert.match(HUB, /condRadios\.forEach\(r => \{ r\.checked = \(r\.value === ''\); \}\);/);
});

test('the teachers’ evaluation walkthrough opens its hub in research mode', () => {
    // Its tasks and its e2e spec show the class's research ID and condition.
    const at = DEMO_HTML.indexOf("localStorage.setItem(W.STATE_KEY, JSON.stringify(built.state));", DEMO_HTML.indexOf("W.seed({"));
    assert.notEqual(at, -1);
    assert.ok(DEMO_HTML.slice(at, at + 600).includes("localStorage.setItem('mvet-research-mode', '1');"));
    // The open demo does not: its teacher view is the ordinary one.
    const open = DEMO_HTML.indexOf('W.seedOpen({');
    assert.ok(!DEMO_HTML.slice(open, open + 900).includes('mvet-research-mode'));
});

// ---------------------------------------------------------------------------
// Findings on the research-mode switch, the print title and the arm label.
// ---------------------------------------------------------------------------

const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const HUB_I18N = read('ar-app/js/hub-i18n.js');

test('the live dashboard feed shows "Condition: …" in research mode only', () => {
    // Every session of a class with an arm logs research_condition, and the
    // feed worded it "Condition: AR_ASYMMETRIC" in the ordinary view.
    assert.match(DASH, /research: et === 'research_condition'/);
    assert.match(DASH, /<div class="activity-item\$\{normalized\.research \? ' mv-research-only' : ''\}">/);
    // The page's CSS hides .mv-research-only outside research mode.
    assert.ok(LIVE_CSS.includes(HIDE));
    // Run the two real functions: the class lands on that item only.
    const grab = (sig) => {
        const at = DASH.indexOf(sig);
        assert.notEqual(at, -1, sig);
        let depth = 0, i = DASH.indexOf('{', at + sig.length - 1);
        for (; i < DASH.length; i++) { if (DASH[i] === '{') depth++; else if (DASH[i] === '}') { depth--; if (depth === 0) break; } }
        return DASH.slice(at, i + 1);
    };
    const Dashboard = new Function(`return ({ ${grab('    _normalizeActivityEvent(event) {')}, ${grab('    _activityItemHtml(normalized) {').replace(/Dashboard\./g, 'this.')}, _escapeHtml: (s) => String(s), _formatTime: () => '' });`)();
    const cond = Dashboard._normalizeActivityEvent({ eventType: 'research_condition', data: { condition: 'AR_ASYMMETRIC' }, teamName: 'Team A' });
    assert.equal(cond.research, true);
    assert.match(Dashboard._activityItemHtml(cond), /class="activity-item mv-research-only"/);
    const sub = Dashboard._normalizeActivityEvent({ eventType: 'writing_submission', data: { wordCount: 120 }, teamName: 'Team A' });
    assert.equal(sub.research, false);
    assert.match(Dashboard._activityItemHtml(sub), /class="activity-item"/);
});

test('research mode can be switched in Help too, both switches move together, and an open dashboard follows', () => {
    assert.match(HUB, /<input type="checkbox" id="help-research-mode-toggle" aria-describedby="help-research-mode-help" data-on-change="mcSetResearchMode\(this\.checked\)"/);
    // Each switch is named "Research mode" only; its help is its description,
    // outside the label, so no other control's name is matched by its text
    // (the PX rig's T2 looks up the "Research condition" select by label).
    assert.match(HUB, /<\/label>\s*<span id="help-research-mode-help"[^>]*data-i18n="hub\.mc\.research\.help">/);
    assert.match(HUB, /<input type="checkbox" id="mc-research-mode-toggle" aria-describedby="mc-research-mode-help"/);
    assert.match(HUB, /<\/label>\s*<span id="mc-research-mode-help"[^>]*>\$\{hubT\('hub\.mc\.research\.help'/);
    const at = HUB.indexOf('function mcSetResearchMode(on) {');
    const fn = HUB.slice(at, HUB.indexOf('\n        }\n', at));
    assert.match(fn, /\['mc-research-mode-toggle', 'help-research-mode-toggle'\]\.forEach/);
    assert.match(fn, /document\.querySelectorAll\('iframe'\)\.forEach\(\(f\) => \{\s*try \{\s*const b = f\.contentDocument && f\.contentDocument\.body;\s*if \(b\) b\.classList\.toggle\('mv-research-mode', !!on\);/);
});

test('the demo residue sweep removes research mode; a student sign-out keeps it', () => {
    const at = CFG.indexOf('alsoRemove: [');
    assert.ok(CFG.slice(at, at + 220).includes("'mvet-research-mode'"));
    assert.match(CFG, /'mvet-research-mode': 1,/, 'still in PRESERVE for the student sweep');
});

test('no research wording left where the reviewer found it in the ordinary view', () => {
    // The QR tab makes ONE code that opens the app.
    assert.match(HUB_I18N, /'hub\.pm\.qr\.labelPlain':\s*\{ en: 'Generates one QR code that opens the student app \(students sign in or continue as a guest\)'/);
    // The CEFR help and the Information status have plain variants.
    assert.match(HUB, /<span class="mv-ordinary-only">\$\{hubT\('hub\.mc\.settings\.cefrHelpPlain'/);
    assert.match(HUB, /\? hubT\('hub\.mc\.settings\.infoLocked', 'Set by the research condition\.'\)\s*: hubT\('hub\.mc\.settings\.infoLockedPlain', 'Fixed because the class is part of a research study\.'\)/);
    // The printed set speaks of no condition: a saved file has the scenario's
    // name, and the sheets' own words name no arm. (The observer sheet, for the
    // classes that are observed, is tests/unit/print-set-four-sides.test.mjs's.)
    assert.match(HUB, /document\.title = `MARS-VET · \$\{output\.dataset\.title\}`/);
    assert.doesNotMatch(HUB + HUB_I18N, /Paper Conditions\)|hub\.pm\.matsTitle/);
    assert.doesNotMatch(JSON.stringify(labels()), /symmetric|condition|συμμετρικ|συνθήκη/i);
    // The switch's help reads plainly. Worded on purpose:
    // it now says the mode turns on by itself for a class in a research arm.
    assert.match(HUB_I18N, /Students see no difference\. It is on by itself when one of your classes has a research condition; otherwise the setting is kept in your browser only\./);
});
