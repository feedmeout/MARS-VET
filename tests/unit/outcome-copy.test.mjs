/**
 * The "Story Outcome" copy must read as a CLOSING SUMMARY.
 *
 * The completion card is terminal: once a team submits, there is no resubmit,
 * no revise and no way back to the report. The low-score tiers nevertheless
 * told them to "go back through the evidence as a team and rebuild it before
 * resubmitting" — instructions for a path the product does not have.
 *
 * The test guards the copy, not the render code. The tier thresholds and the
 * "0 of 7 answers match" computation are CORRECT and deliberately untouched:
 * a garbage report rightly scores zero. Only the imperative follow-up goes.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

// Load login-i18n.js for real and hand back its catalogue, so the cases assert on
// the shipped strings rather than on a regex over source text.
function loadCatalogue() {
    const store = new Map();
    const document = {
        readyState: 'complete',
        documentElement: {},
        title: '',
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener() {},
        dispatchEvent() {},
    };
    const window = { document, addEventListener() {} };
    const ctx = {
        window, document, console,
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
        },
        CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
    };
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/js/login-i18n.js')}\nthis.__map = window.LoginI18n.map;`, ctx);
    return ctx.__map;
}

const catalogue = loadCatalogue();

// The four tiers app.js selects between (intg >=70 / >=50 / >=30 / below).
const TIERS = ['exceptional', 'satisfactory', 'needsImprovement', 'challenging'];
const KEYS = TIERS.map((t) => `comp.outcome.${t}`);

// Wording that promises a path the product does not have. Scoped to the
// comp.outcome.* namespace on purpose — "Ελέγξτε"/"check" is perfectly
// legitimate copy elsewhere (e.g. checking a class code with your teacher).
const FORBIDDEN_EN = [
    /\bresubmit\w*/i,
    /\brebuild\b/i,
    /\bgo back\b/i,
    /\brevise\b/i,
    /\btry again\b/i,
    /\bbefore submitting\b/i,
];
const FORBIDDEN_EL = [
    /ξαναφτιάξ/i,          // "rebuild it"
    /ξαναδείτε/i,          // "go back over / look again"
    /υποβάλετε/i,          // imperative "submit" (as in "before you submit it")
    /επανυποβ/i,           // "resubmission"
    /αναθεωρήσ/i,          // "revise"
    /προσθέστε/i,          // imperative "add"
    /διορθώστε/i,          // imperative "correct"
];

test('every outcome tier exists in both languages', () => {
    for (const key of KEYS) {
        const entry = catalogue[key];
        assert.ok(entry, `${key} is missing from the catalogue`);
        assert.ok(entry.en && entry.en.trim().length > 0, `${key} has no English text`);
        assert.ok(entry.el && entry.el.trim().length > 0, `${key} has no Greek text`);
        // A Greek value that is byte-identical to the English one is an
        // untranslated placeholder, not a translation.
        assert.notEqual(entry.el, entry.en, `${key} Greek text is a copy of the English`);
    }
});

test('no outcome tier asks for a resubmit, rebuild or revision (EN)', () => {
    for (const key of KEYS) {
        for (const re of FORBIDDEN_EN) {
            assert.equal(re.test(catalogue[key].en), false,
                `${key} (en) matches ${re} — there is no resubmit path: "${catalogue[key].en}"`);
        }
    }
});

test('no outcome tier asks for a resubmit, rebuild or revision (EL)', () => {
    for (const key of KEYS) {
        for (const re of FORBIDDEN_EL) {
            assert.equal(re.test(catalogue[key].el), false,
                `${key} (el) matches ${re} — there is no resubmit path: "${catalogue[key].el}"`);
        }
    }
});

test('the two low tiers name the teacher as what happens next', () => {
    // A summary that just states the failure and stops is worse than the bug
    // it replaced. Both low tiers must close on the real next step: a human
    // reads it. (The precedent pair is grading.sub-unvalidated.)
    for (const tier of ['needsImprovement', 'challenging']) {
        const entry = catalogue[`comp.outcome.${tier}`];
        assert.match(entry.en, /teacher will review/i,
            `comp.outcome.${tier} (en) should say the teacher will review it`);
        assert.match(entry.el, /εκπαιδευτικός σου θα την ελέγξει/,
            `comp.outcome.${tier} (el) should say the teacher will review it`);
    }
});

test('the i18nT fallback in app.js is a summary, not an instruction', () => {
    // window.i18nT(key, fallback) returns the fallback when the catalogue has
    // not loaded (e.g. a surface that ships without login-i18n.js). The
    // fallback used to read "Review the scene evidence together and strengthen
    // the report." — the same defect, on the path least likely to be noticed.
    const app = appSource();
    // (No score has its own key since 2 Dec 2026: outcomeKey || '…teacherReview'.)
    const call = app.match(/window\.i18nT\(outcomeKey(?: \|\| '[\w.]+')?,\s*\n?\s*'([^']+)'\)/);
    assert.ok(call, 'could not find the outcome i18nT fallback in app.js');
    for (const re of FORBIDDEN_EN) {
        assert.equal(re.test(call[1]), false,
            `the outcome fallback matches ${re}: "${call[1]}"`);
    }
    assert.match(call[1], /teacher will review/i);
});

test('app.js still maps all four tiers to real catalogue keys', () => {
    // Renaming a key without renaming its use would silently drop every team
    // onto the fallback string, which no one would notice in a green build.
    const app = appSource();
    for (const tier of TIERS) {
        assert.ok(app.includes(`'comp.outcome.${tier}'`),
            `app.js no longer references comp.outcome.${tier}`);
    }
});
