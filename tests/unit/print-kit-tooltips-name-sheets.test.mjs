/**
 * The print-kit tooltips named the wrong sheets.
 *
 * "Print once (reusable)" and "Print weekly pages" print the runs CM_SUBSETS
 * defines: once = ['guide', 'deck'], week = ['mat', 'desk', 'report',
 * 'wordbank', 'slips']. When the word bank moved from the once run to the
 * weekly one (word-bank-is-weekly.test.mjs), the buttons' tooltips were left
 * behind:
 *
 *   once: "The role deck and word bank — cut and laminate these once, then
 *          reuse them every week."
 *   week: "The station mats, report sheets and evidence slips — …"
 *
 * So the once tooltip told the teacher to laminate the word bank (the very
 * thing the move was to stop: one week's terms reused all study long) and
 * left out the assembly guide it does print, while the weekly tooltip left
 * out the word bank it does print. The kit's own guide and the buttons said
 * one thing; the hover text said another.
 *
 * The tooltip lives in two places: hub-i18n.js (en + el, applied by the
 * data-i18n-title walker) and the hard-coded `title` on each button in
 * hub.html (the pre-walker default). Both are checked, and against the REAL
 * CM_SUBSETS table, so a later change to a run that forgets its tooltip fails
 * here rather than in front of a teacher.
 *
 * Fails against the unmodified tree: 4 of 5.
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

const HUB = read('ar-app/hub.html');

/** The real CM_SUBSETS table, lifted (as print-kit-split-runs does). */
function subsets() {
    const at = HUB.indexOf('const CM_SUBSETS = {');
    assert.notEqual(at, -1, 'CM_SUBSETS not found — renamed?');
    const end = HUB.indexOf('};', at);
    return new Function(HUB.slice(at, end + 2) + '\nreturn CM_SUBSETS;')();
}

/** Load hub-i18n.js for real and hand back its catalogue. */
function hubCatalogue() {
    const document = {
        readyState: 'complete', documentElement: {}, title: '',
        querySelector: () => null, querySelectorAll: () => [],
        addEventListener() {}, dispatchEvent() {},
    };
    const ctx = {
        window: { document, addEventListener() {} }, document, console,
        localStorage: { getItem: () => null, setItem() {} },
        CustomEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i); } },
    };
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/js/hub-i18n.js')}\nthis.__map = window.HubI18n.map;`, ctx);
    return ctx.__map;
}

// How a tooltip names each sheet kind, in the kit's own vocabulary (the
// KIT_SHEET_LABELS / CM_LABELS terms). `mat` and `desk` are the two halves of
// the one case mat, so both are "station mats" to the teacher.
const NAMES = {
    guide:    { en: /assembly guide/i,          el: /οδηγός συναρμολόγησης/iu },
    deck:     { en: /role deck/i,               el: /κάρτες ρόλων/iu },
    wordbank: { en: /word bank/i,               el: /τράπεζα λέξεων/iu },
    mat:      { en: /station mats?/i,           el: /πλάνα σταθμών/iu },
    desk:     { en: /station mats?/i,           el: /πλάνα σταθμών/iu },
    report:   { en: /report sheets?/i,          el: /φύλλα αναφοράς/iu },
    slips:    { en: /evidence slips?/i,         el: /δελτία στοιχείων/iu },
    observer: { en: /observer coding sheets?/i, el: /φύλλα κωδικοποίησης παρατήρησης/iu },
};

const BUTTONS = { once: 'hub.pm.btn.printOnce.title', week: 'hub.pm.btn.printWeek.title' };

/** The hard-coded English title on the button that prints `subset`. */
function htmlTitle(subset) {
    const m = HUB.match(new RegExp(
        `<button[^>]*onclick="printPhysicalCards\\('${subset}'\\)"[^>]*\\stitle="([^"]*)"`));
    assert.ok(m, `the '${subset}' print button must keep its title attribute`);
    return m[1];
}

/** Assert `text` names every sheet in `run` and none of the others. */
function namesExactly(text, run, lang, where) {
    // Patterns, not kinds: `mat` and `desk` share one name, so a name is
    // forbidden only when NO sheet in the run answers to it.
    const wanted = new Set(run.map(kind => String(NAMES[kind][lang])));
    for (const [kind, names] of Object.entries(NAMES)) {
        if (run.includes(kind)) {
            assert.match(text, names[lang], `${where} must name the ${kind} sheet it prints`);
        } else if (!wanted.has(String(names[lang]))) {
            assert.doesNotMatch(text, names[lang],
                `${where} names the ${kind} sheet, which this button does not print`);
        }
    }
}

test('every sheet in a run has a name the tooltips can be checked against', () => {
    // A new sheet kind added to a run must be given a name here, or the
    // tooltip check below would silently ignore it.
    for (const run of [subsets().once, subsets().week]) {
        for (const kind of run) assert.ok(NAMES[kind], `no tooltip name for sheet "${kind}"`);
    }
});

test('"Print once" tooltip names exactly the once run (EN)', () => {
    namesExactly(hubCatalogue()[BUTTONS.once].en, subsets().once, 'en', 'printOnce.title (en)');
});

test('"Print once" tooltip names exactly the once run (EL)', () => {
    namesExactly(hubCatalogue()[BUTTONS.once].el, subsets().once, 'el', 'printOnce.title (el)');
});

test('"Print weekly pages" tooltip names exactly the weekly run (EN and EL)', () => {
    const entry = hubCatalogue()[BUTTONS.week];
    namesExactly(entry.en, subsets().week, 'en', 'printWeek.title (en)');
    namesExactly(entry.el, subsets().week, 'el', 'printWeek.title (el)');
});

test('the hard-coded title= defaults match the catalogue and name the same sheets', () => {
    // The static title is what shows before the i18n walker runs; a stale
    // copy there would bring the wrong sheet list straight back.
    const cat = hubCatalogue();
    for (const [subset, key] of Object.entries(BUTTONS)) {
        assert.match(HUB, new RegExp(`onclick="printPhysicalCards\\('${subset}'\\)" data-i18n-title="${key.replace(/\./g, '\\.')}"`));
        assert.equal(htmlTitle(subset), cat[key].en, `${subset} title= must mirror ${key}.en`);
        namesExactly(htmlTitle(subset), subsets()[subset], 'en', `hub.html ${subset} title=`);
    }
});
