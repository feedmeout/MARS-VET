/**
 * Running text is justified on every page.
 *
 * A fully justified rule applies wherever running text appears, including the Help
 * tab's scaffolding note. Every screen of the open demo at 390 px, in English, in Greek
 * and in research mode, was walked (the browser check is
 * tests/e2e/justified-everywhere.spec.mjs). This file pins where each rule lives (the
 * first pass is pinned in justified-prose.test.mjs and teacher-phone-layout.test.mjs):
 *  1. Each page justifies its running text: the hub's Help tab, scenario editor, notes,
 *     Session and Grading lines; the student's key information, writing supports,
 *     review and result; the progress page; the questionnaire and the paper kiosk; the
 *     sign-in, demo, camera demo and offline pages; the live dashboard and the
 *     analytics page; the shared dialog.
 *  2. A sentence set centred under an icon or a control keeps its centred look:
 *     justified, its last line centred.
 *  3. Greek may break at syllables (:lang(el) only); English words never, an English
 *     text inside a Greek block included: one rule in lang-switch.css keeps it whole.
 *  4. The Help tab's role table: each role's icon and name on one line, as the Critic's
 *     always was, and the duties justified.
 *  5. Nothing interactive is justified.
 * Cases 3 and 5 pin neighbouring intent.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource, repoSource } from './source.mjs';

const read = (rel) => repoSource(rel);

/** Strip CSS comments so a rule quoted in prose cannot satisfy, or trip, a check. */
const noComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '');

/** Every `selectors { body }` rule (innermost braces) as { sel: [..], body }, parsed once per file. */
const parsed = new Map();
function rules(src) {
    if (parsed.has(src)) return parsed.get(src);
    const out = [];
    parsed.set(src, out);
    const re = /([^{}]+)\{([^{}]*)\}/g;
    const text = noComments(src);
    let m;
    while ((m = re.exec(text))) {
        // :is( … ) lists hold commas of their own: split at top-level commas only.
        const head = m[1].split(';').pop();
        if (head.length > 2000) continue; // script, not a selector list
        const sel = [];
        let depth = 0, cur = '';
        for (const ch of head) {
            if (ch === '(') depth++;
            if (ch === ')') depth--;
            if (ch === ',' && depth === 0) { sel.push(cur); cur = ''; } else cur += ch;
        }
        sel.push(cur);
        out.push({ sel: sel.map((x) => x.replace(/\s+/g, ' ').trim()), body: m[2] });
    }
    return out;
}
const justified = (src) => rules(src).filter((r) => /text-align:\s*justify/.test(r.body)).flatMap((r) => r.sel);

const FILES = {
    'ar-app/hub.html': ['.help-lead', '.help-list li', '.help-note', '.help-roles td + td', '.wizard-panel p',
        '#scene-builder .section-card p', '.materials-label', '#mc-session-status-content :is(p, div)',
        '.mc-grade-card > div', '.mc-roster-sub', '.mc-key-note', '.mc-key-tally', '.mc-key-wrote', '.mc-key-expected',
        '.data-category-header p', '.lb8-scoring', '#mc-session-scenario-full', '.rc-grid p > strong:first-child'],
    'ar-app/app-styles.css': ['.key-info-intro', '.key-info-list > li', '#team-members-info', '.ws-panel-note',
        '.ws-example-text', '.wd-tell-line', '.ms-review-checklist li > span:not(.tick)', '.ms-review-undo .label',
        '#consent-status-text', '#ms-tour-body'],
    'ar-app/briefing-v3.css': ['.bv3-who', '.bv3-words-hint', '.bv3-strip-done > span'],
    'ar-app/scene-viewer.html': ['.fd-empty > span'],
    'ar-app/js/collaboration-ui.js': ['.integration-details > div', '.integration-blanks .blank-text'],
    'ar-app/js/ui-dialogs.js': ['.mv-dialog-body'],
    'ar-app/student-progress.html': ['[data-i18n="progress.paper.kpiNote"]', '[data-i18n="progress.demo.sampleNote"]',
        '[data-i18n="progress.research.body"]', '.feedback-text', '.empty-state p'],
    'ar-app/research-questionnaire.html': ['.item-text', '.stem', '.legend', '.note', '.warn'],
    'ar-app/paper-survey.html': ['.note', '.warn'],
    'ar-app/components/paper-micro-survey.js': ['.question-text'],
    'ar-app/student-login.html': ['.alert', '#verify-email-text', '[data-i18n="student.resetWelcome"]'],
    'ar-app/teacher-login.html': ['.alert', '.info-box'],
    'ar-app/demo.html': ['.pitch', '.path p', '.note', '.fine', '.dlg p', '.dlg li', '#walk .sub', '#walk .note'],
    'ar-app/camera-demo.html': ['.lead', '.sub', '.steps li > span', '.note', '.feat-roles', '.device', '.fold-intro',
        '.one-how', '.reset-note', '.card .side .how-card'],
    'ar-app/offline.html': ['p', '.note'],
    'ar-app/teacher-dashboard/dashboard.css': ['.activity-title', '.spatial-help', '.actions-hint', '.actions-note',
        '.stat-note', '.toggle-help', '.team-report', '.suggestion-reason', '.share-caption', '.empty-text'],
    'ar-app/analytics/teacher-dashboard.html': ['.card-body p', '#confirm-modal-message', '#research-export-panel p',
        '#research-export-panel strong + div', '.empty-state-text'],
};

test('1. every page justifies its running text', () => {
    for (const [file, sels] of Object.entries(FILES)) {
        const have = new Set(justified(read(file)));
        for (const s of sels) assert.ok(have.has(s), `${file}: ${s} is justified`);
    }
    // Set in the markup itself, where an inline style would beat the sheet.
    assert.match(read('ar-app/index.html'), /<p id="next-blocked-hint"[^>]*text-align: justify; text-align-last: center;/);
    assert.match(read('ar-app/js/collaboration-ui.js'), /line-height: 1\.5; text-align: justify;">\$\{esc\(nudgeText\)\}/);
    // The result's headline is a heading, not running text: set left (justified
    // beside the score it opens wide gaps).
    assert.match(read('ar-app/js/collaboration-ui.js'), /\.integration-details > div\.integration-headline \{ text-align: left;/);
    assert.match(read('ar-app/js/collaboration-ui.js'), /<div class="integration-headline" style="font-weight: 600; font-size: 1\.1em;">/);
    assert.doesNotMatch(hubSource(), /id="mc-session-scenario-full"[^>]*text-align: left/,
        'an inline left alignment would beat the sheet');
});

test('2. a sentence centred under an icon or a control keeps its centred look, its last line centred', () => {
    const centred = {
        'ar-app/app-styles.css': ['#consent-status-text', '#ms-tour-body'],
        'ar-app/scene-viewer.html': ['.fd-empty > span'],
        'ar-app/student-progress.html': ['.empty-state p'],
        'ar-app/demo.html': ['#walk .sub', '#walk .note'],
        'ar-app/camera-demo.html': ['.card .side .how-card'],
        'ar-app/offline.html': ['p'],
        'ar-app/teacher-dashboard/dashboard.css': ['.empty-text'],
        'ar-app/analytics/teacher-dashboard.html': ['.empty-state-text'],
    };
    for (const [file, sels] of Object.entries(centred)) {
        const rs = rules(read(file)).filter((r) => /text-align:\s*justify/.test(r.body) && /text-align-last:\s*center/.test(r.body));
        const have = new Set(rs.flatMap((r) => r.sel));
        for (const s of sels) assert.ok(have.has(s), `${file}: ${s} keeps its last line centred`);
    }
});

test('3. only Greek breaks at syllables', () => {
    for (const file of Object.keys(FILES)) {
        for (const r of rules(read(file))) {
            if (!/(^|[;\s])hyphens:\s*auto/.test(r.body)) continue;
            for (const s of r.sel) assert.match(s, /:lang\(el\)/, `${file}: ${s} hyphenates outside Greek`);
        }
    }
});

test('3b. English inside a Greek block does not inherit the Greek\'s syllable breaks', () => {
    const whole = rules(read('ar-app/lang-switch.css')).find((r) => r.sel.includes('[lang="en"]'));
    assert.ok(whole, 'lang-switch.css: a rule for English');
    assert.match(whole.body, /(^|[;\s])hyphens:\s*manual/);
    assert.match(whole.body, /-webkit-hyphens:\s*manual/, 'Safari on older iPhones');
    // The pages that show English beside Greek carry that sheet.
    for (const page of ['index', 'hub', 'scene-viewer', 'teacher-dashboard/index', 'analytics/teacher-dashboard']) {
        assert.match(read(`ar-app/${page}.html`), /<link rel="stylesheet" href="(\.\.\/)?lang-switch\.css/, `${page}.html`);
    }
});

test('4. the Help tab\'s role table: each role on one line, its duties justified', () => {
    const hub = hubSource();
    assert.match(hub, /<table class="help-roles"/);
    const one = rules(hub).find((r) => r.sel.includes('.help-roles td:first-child'));
    assert.ok(one, 'a rule for the role cells');
    assert.match(one.body, /white-space:\s*nowrap/);
    assert.ok(justified(hub).includes('.help-roles td + td'));
    for (const cls of ['help-lead', 'help-list', 'help-note']) assert.match(hub, new RegExp(`class="${cls}"`));
});

test('5. nothing interactive is justified', () => {
    for (const [file, sels] of Object.entries(FILES)) {
        for (const s of sels) assert.doesNotMatch(s, /(^|[\s>+~(])(button|input|label|select|textarea)\b|\bbtn\b|chip|\[role="tab"\]|tab-btn/,
            `${file}: ${s} is not running text`);
    }
});
