/**
 * The post-submit grading panel must read as a SUMMARY.
 *
 * The fix removed the "Next steps for your team" block from the panel (a recorded
 * decision: the guidance only makes sense if resubmission is possible, and it
 * isn't). The tier copy around it was left behind still pointing at a revision
 * the product cannot accept:
 *
 *   sub-low       "…Compare notes with your teammates and revise the report."
 *   sub-mixed     "…several items need another look before the report is complete."
 *   sub-allmatch  "Weave in more of your teammates' information to strengthen
 *                  the report."
 *   header-mixed  "Partly Confirmed — Review Together"
 *
 * Every tier now states what was found and stops.
 *
 * The panel renders after EVERY location, not just the last one — its Continue
 * button advances to the next location (app.js proceedAfterWriting). That is
 * why the copy is neutral rather than forward-looking: the same string has to
 * be true on the final location too, where no next report exists.
 *
 * ⚠ The auto-check computation is CORRECT and asserted here to stay: a garbage
 * report genuinely matches 0 answers. Only the imperative follow-up went.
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

// Load an i18n module for real and hand back its catalogue.
function loadCatalogue(rel, global) {
    const store = new Map();
    const document = {
        readyState: 'complete', documentElement: {}, title: '',
        querySelector: () => null, querySelectorAll: () => [],
        addEventListener() {}, dispatchEvent() {},
    };
    const window = { document, addEventListener() {} };
    const ctx = {
        window, document, console,
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
        },
        CustomEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i); } },
    };
    vm.createContext(ctx);
    vm.runInContext(`${read(rel)}\nthis.__map = window.${global}.map;`, ctx);
    return ctx.__map;
}

// Render the panel for real against a minimal DOM stub (same approach as
// owner-removals.test.mjs) so the suite asserts on output, not on source text.
function loadCollabUI({ lang = 'en' } = {}) {
    const makeEl = () => ({
        className: '', id: '', innerHTML: '', textContent: '',
        style: {}, dataset: {}, appendChild() {}, addEventListener() {},
    });
    const document = {
        getElementById: () => null, querySelector: () => null,
        querySelectorAll: () => [], createElement: makeEl,
        head: { appendChild() {} }, body: { appendChild() {} },
        addEventListener() {},
    };
    const window = {
        document, app: { currentLanguage: lang },
        LoginI18n: null, ConditionSystem: null, addEventListener() {},
    };
    const ctx = { window, document, console };
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/js/collaboration-ui.js')}\nthis.__ui = window.CollabUI;`, ctx);
    return ctx.__ui;
}

const login = loadCatalogue('ar-app/js/login-i18n.js', 'LoginI18n');
const hub = loadCatalogue('ar-app/js/hub-i18n.js', 'HubI18n');

const gradingKeys = (cat) => Object.keys(cat).filter((k) => k.startsWith('grading.'));

// Wording that asks for work on a submission that is already final. Scoped to
// the grading.* namespace: "revise"/"review" are legitimate copy elsewhere.
const FORBIDDEN_EN = [
    /\brevise\b/i, /\bresubmit\w*/i, /\brebuild\b/i, /\bgo back\b/i,
    /before the report is complete/i, /\bcompare notes\b/i,
    /\bweave in\b/i, /\bstrengthen the report\b/i,
];
const FORBIDDEN_EL = [
    /αναθεωρήσ/i,      // "revise"
    /ξαναφτιάξ/i,      // "rebuild"
    /επανυποβ/i,       // "resubmit"
    /Συγκρίνετε/i,     // imperative "compare"
    /Ενσωματώστε/i,    // imperative "weave in / incorporate"
    /πριν ολοκληρωθεί η αναφορά/i, // "before the report is complete"
];

test('no grading tier asks for work on a final submission (EN)', () => {
    for (const [label, cat] of [['login-i18n', login], ['hub-i18n', hub]]) {
        for (const key of gradingKeys(cat)) {
            for (const re of FORBIDDEN_EN) {
                assert.equal(re.test(cat[key].en), false,
                    `${label} ${key} (en) matches ${re}: "${cat[key].en}"`);
            }
        }
    }
});

test('no grading tier asks for work on a final submission (EL)', () => {
    for (const [label, cat] of [['login-i18n', login], ['hub-i18n', hub]]) {
        for (const key of gradingKeys(cat)) {
            for (const re of FORBIDDEN_EL) {
                assert.equal(re.test(cat[key].el), false,
                    `${label} ${key} (el) matches ${re}: "${cat[key].el}"`);
            }
        }
    }
});

test('hub-i18n really mirrors login-i18n for grading.*', () => {
    // hub-i18n.js claims in a comment to mirror the grading.* keys, but drifted — it
    // was missing the allmatch tier entirely. A silent drift means a teacher
    // previewing student feedback reads different copy than the student.
    assert.deepEqual(gradingKeys(hub).sort(), gradingKeys(login).sort(),
        'the two catalogues must carry the same grading.* keys');
    for (const key of gradingKeys(login)) {
        assert.equal(hub[key].en, login[key].en, `${key} (en) differs between catalogues`);
        assert.equal(hub[key].el, login[key].el, `${key} (el) differs between catalogues`);
    }
});

test('the inline fallbacks in collaboration-ui.js match the catalogue', () => {
    // The panel resolves each tier as t('key', fallbackEn, fallbackEl) so it
    // still renders when the map is not loaded. Three copies of every string
    // is the real regression risk in the fix — a future edit that updates the
    // catalogue but not the fallback ships the old imperative to any surface
    // where login-i18n.js is absent.
    const src = read('ar-app/js/collaboration-ui.js');
    const re = /t\(\s*'(grading\.[a-z-]+)'\s*,\s*(['"])([\s\S]*?)\2\s*,\s*(['"])([\s\S]*?)\4\s*\)/g;
    const seen = [];
    for (const m of src.matchAll(re)) {
        const [, key, , en, , el] = m;
        seen.push(key);
        assert.ok(login[key], `${key} is used as a fallback but missing from login-i18n.js`);
        assert.equal(en, login[key].en, `${key} (en) fallback differs from the catalogue`);
        assert.equal(el, login[key].el, `${key} (el) fallback differs from the catalogue`);
    }
    assert.ok(seen.length >= 8, `expected every tier to be checked, saw ${seen.length}`);
});

test('the orphaned recheck/next-steps headers are gone', () => {
    // grading.recheck-header survived in BOTH catalogues with no code
    // referencing it, and grading.next-steps-header was resolved by the dead
    // computation the fix left behind. Either is an invitation to re-wire the
    // removed block.
    for (const [label, cat] of [['login-i18n', login], ['hub-i18n', hub]]) {
        assert.equal(cat['grading.recheck-header'], undefined,
            `${label} must not keep the orphaned grading.recheck-header`);
    }
    const src = read('ar-app/js/collaboration-ui.js');
    assert.ok(!src.includes('grading.next-steps-header'),
        'collaboration-ui.js must not resolve grading.next-steps-header');
    assert.ok(!src.includes('Next steps for your team'),
        'the removed heading must not survive as an inline fallback');
});

// A junk report: every checked answer wrong, so the auto-check reports 0 of 7.
const LOW_SCORE_RESULT = {
    score: 0.2,
    feedback: [
        { type: 'partial', role: null, element: 'checked_answers',
          message: 'Auto-check: 0 of 7 answers match the scene evidence.' },
        { type: 'recheck', blankIndex: 0, message: 'Does not match the scene: look again at the condenser coils.' },
        { type: 'missing', role: 'navigator', message: "Missing Navigator's key information." },
        { type: 'missing', role: null, message: 'Response is too short to assess.' },
    ],
    missingElements: [{ role: 'navigator' }],
    breakdown: null,
};

test('the low-score card keeps the match count and drops the imperative', () => {
    const html = loadCollabUI().createIntegrationFeedback(LOW_SCORE_RESULT).innerHTML;
    // The honest computation must survive — garbage rightly matches nothing.
    assert.ok(html.includes('0 of 7 answers match the scene evidence'),
        'the auto-check match count must still render');
    assert.ok(html.includes('Few answers could be confirmed against the scene evidence'),
        'the low tier must render its final-state summary');
    for (const re of FORBIDDEN_EN) {
        assert.equal(re.test(html), false, `the rendered panel matches ${re}`);
    }
});

test('the low-score card is a summary in Greek too', () => {
    const html = loadCollabUI({ lang: 'el' }).createIntegrationFeedback(LOW_SCORE_RESULT).innerHTML;
    assert.ok(html.includes('Λίγες απαντήσεις επιβεβαιώθηκαν από τα στοιχεία της σκηνής'),
        'the EL low tier must render its final-state summary');
    for (const re of FORBIDDEN_EL) {
        assert.equal(re.test(html), false, `the rendered EL panel matches ${re}`);
    }
});

test('collateral guard: the panel still renders its surviving parts', () => {
    // Removing the dead computation touched ~70 lines around code the panel
    // still needs. If `esc`/`generalItems` went with it the function throws
    // before app.js appends Continue, soft-locking the student.
    const html = loadCollabUI().createIntegrationFeedback(LOW_SCORE_RESULT).innerHTML;
    assert.ok(html.includes('score-circle'), 'the score circle must survive');
    assert.ok(html.includes('20%'), 'the score percentage must survive');
    // The low tier's headline, labelled for what it measures since the user
    // test of 2 Dec 2026 (it read "More Collaboration Needed").
    assert.ok(html.includes('Report check: few answers match'), 'the headline must survive');
    assert.ok(html.includes('Response is too short to assess.'),
        'role-less guard-path explanations must survive');
    // Role-attributed 'missing' items fed the removed block and must not return.
    assert.ok(!html.includes("Missing Navigator's key information"),
        'role-attributed missing items must not render');
});
