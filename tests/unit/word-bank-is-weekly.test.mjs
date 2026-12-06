/**
 * The "print once, reuse every week" sheet carried ONE week's vocabulary.
 *
 * The fix split the printed kit into two runs, taken from the kit's own assembly
 * guide:
 *
 *   Print ONCE per class (reusable): "The ROLE DECK + WORD BANK sheet. Cut the
 *   four role cards and the four word-bank quarters, laminate if you can, and
 *   reuse them every week."
 *
 * The role cards are genuinely reusable — the four roles never change. The
 * word bank is not: kitVocab is pooled from the SELECTED SCENARIO's locations,
 * and the scenarios' vocabularies are almost disjoint. Measured over the
 * shipped catalogue, terms shared with week 1:
 *
 *     hvac    01→02  0/8    01→03  0/8    01→04  0/8
 *     tourism 01→02  0/16   01→03  0/16   01→04  1/16
 *             01→05  1/16   01→06  0/16
 *
 * So a teacher who follows the instruction hands their paper teams week 1's
 * terms for the whole six-week study and none of the other ~40-80. The AR arm
 * gets each week's terms through its vocabulary popups, which makes the gap a
 * content difference along the study's medium variable — the same shape as the
 * decision points weeks 3-6 lost from the same kit.
 *
 * The word bank therefore moves to its own sheet in the WEEKLY run. The
 * physical design is unchanged and still works: the quarters are cut out and
 * tucked into the laminated role cards' pockets, exactly as the guide says —
 * the cards are just no longer reprinted with them.
 *
 * The move reverses a deliberate earlier choice ("no standalone near-blank page"),
 * so it is stated plainly rather than slipped in: one third of an A4 per team
 * per week is the price of the paper arm having the week's vocabulary at all.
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

function loadCatalogue() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Object, Array, String, Number, JSON, Math, Date, module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js',
                     'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    return ctx.window.SCENARIOS_DATA;
}
const DATA = loadCatalogue();
const tl = (o) => (typeof o === 'string' ? o : ((o && (o.en || o.el)) || ''));

/** The kit's pooled vocabulary for one scenario — the same pooling hub.html does. */
function kitVocab(scenario) {
    const terms = new Set();
    (scenario.locations || []).forEach((loc) => {
        (((loc.content || {}).vocabulary) || []).forEach((v) => {
            const t = tl(v.term);
            if (t) terms.add(t.toLowerCase());
        });
    });
    return terms;
}

/** CM_SUBSETS, read out of the page rather than restated here. */
function subsets() {
    const at = HUB.indexOf('const CM_SUBSETS = {');
    assert.notEqual(at, -1, 'CM_SUBSETS must still exist');
    const body = HUB.slice(at, HUB.indexOf('};', at));
    const pick = (name) => {
        const m = body.match(new RegExp(name + ":\\s*\\[([^\\]]*)\\]"));
        assert.ok(m, `${name} run must be a literal list`);
        return m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
    };
    return { once: pick('once'), week: pick('week') };
}

test('the premise — each week teaches different words', () => {
    for (const key of Object.keys(DATA)) {
        const list = (DATA[key].scenarios || []).filter((s) => s.week >= 1);
        const base = list.find((s) => s.week === 1);
        if (!base || list.length < 3) continue;
        const baseTerms = kitVocab(base);
        assert.ok(baseTerms.size >= 8, `${key} week 1 should carry a real bank`);
        for (const s of list) {
            if (s.week === 1) continue;
            const terms = kitVocab(s);
            if (!terms.size) continue;                    // hvac 05/06 author none
            const shared = [...terms].filter((t) => baseTerms.has(t)).length;
            assert.ok(shared <= 1,
                `${s.id}: week 1's bank covers ${shared}/${terms.size} of it — if the `
                + 'vocabulary ever becomes shared across weeks, a reusable bank is fine again');
        }
    }
});

test('the word bank prints in the WEEKLY run', () => {
    const { once, week } = subsets();
    assert.ok(week.includes('wordbank'), 'it changes every week, so it prints every week');
    assert.ok(!once.includes('wordbank'), 'and it is not part of the laminate-once run');
});

test('the role deck stays reusable', () => {
    // The four roles never change. Reprinting the cards weekly is the waste
    // the fix removed, and the word-bank move must not put it back.
    const { once, week } = subsets();
    assert.ok(once.includes('deck'));
    assert.ok(!week.includes('deck'));
});

test('the word bank is its own sheet, not folded back into the deck', () => {
    assert.match(HUB, /<div class="cm-sheet" data-cm="wordbank">/,
        'a run can only include or exclude whole sheets');
    const deckAt = HUB.indexOf('<div class="cm-sheet" data-cm="deck">');
    assert.notEqual(deckAt, -1);
    const deck = HUB.slice(deckAt, HUB.indexOf('`);', deckAt));
    assert.ok(!/wordBankHtml/.test(deck),
        'the deck sheet must no longer carry the bank');
});

test('every sheet type still lands in a run', () => {
    // The guard the fix wrote against exactly the kind of addition a new sheet is.
    const markers = new Set(
        (HUB.match(/data-cm="(\w+)"/g) || []).map((m) => m.replace(/data-cm="|"/g, '')));
    const known = new Set([...subsets().once, ...subsets().week]);
    for (const m of markers) assert.ok(known.has(m), `sheet type "${m}" is in neither run`);
});

test('the new sheet is numbered and labelled like the others', () => {
    // The footer reads "SHEET n / total · what it is" so a shuffled stack can
    // be re-sorted. A sheet with no label prints a bare number.
    assert.match(HUB, /wordbank: L\('kitWordBank'\)/);
    assert.match(HUB, /kitWordBank:\s*\{ en: '[^']+', el: '[^']*[Ͱ-Ͽ][^']*' \}/,
        'and the label is bilingual, like every other kit label');
});

test('the assembly guide no longer promises a reusable word bank', () => {
    const once = HUB.match(/kitGuideOnce:\s*\{ en: '([^']+)'/);
    assert.ok(once, 'the once-run guidance must still exist');
    assert.ok(!/WORD BANK/.test(once[1]),
        'the once run is the role deck alone now');
    assert.match(once[1], /ROLE DECK/);
    const week = HUB.match(/kitGuideWeek:\s*\{ en: '([^']+)'/);
    assert.ok(week, 'the weekly guidance must still exist');
    assert.match(week[1], /WORD BANK/,
        'and the weekly run has to tell the teacher the bank is in it');
    // Greek teachers get the same instruction, not a stale one. The kit's own
    // term for the bank is ΤΡΑΠΕΖΑ ΛΕΞΕΩΝ (see the `wordBank` label), so that
    // is what the guide has to say — matching on ΛΕΞΙΛΟΓΙΟ would be asserting
    // against a word the sheet does not use.
    const onceEl = HUB.match(/kitGuideOnce:\s*\{ en: '[^']+', el: '([^']+)'/);
    const weekEl = HUB.match(/kitGuideWeek:\s*\{ en: '[^']+', el: '([^']+)'/);
    assert.ok(onceEl, 'EL once-run guidance must exist');
    assert.ok(!/ΚΑΡΤΕΣ ΡΟΛΩΝ \+ ΛΕΞΙΛΟΓΙΟ/.test(onceEl[1]),
        'EL once-run must stop naming the bank as part of the laminated sheet');
    assert.ok(weekEl && /ΤΡΑΠΕΖΑ ΛΕΞΕΩΝ/.test(weekEl[1]), 'EL weekly run gains it');
    assert.match(HUB, /wordBankNote:\{ en: '[^']+', el: '[^']*[Ͱ-Ͽ][^']*' \}/,
        'and the sheet itself carries a bilingual "reprint this weekly" note');
});
