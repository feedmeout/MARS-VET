/**
 * The printed set shows the target vocabulary the AR arm shows.
 *
 * `chipFor` in hub.html's generateCaseMats resolves a hotspot's `vocabularyLink` against the
 * scenario-wide corpus, and prints the term with or without a gloss. Resolving only against
 * the hotspot's OWN location's `content.vocabulary`, and returning '' on a miss, would be
 * wrong twice:
 *   1. A link may name a term that the scenario's OTHER station defines. The chip would go
 *      without a meaning the data holds. Four links in the shipped catalogue are in the
 *      cross-station state (hvac-03 "set point", hvac-05 "cold chain", hvac-06 "PUE",
 *      tourism-03 "incident report").
 *   2. Dozens of the catalogue's links name a term no station defines (more miss their
 *      OWN station's list; the four above are the difference, and the counts are stated
 *      beside chipFor in hub.html, where a unit test measures them against the catalogue).
 *      The AR arm treats `vocabularyLink` as a DISPLAY STRING, not a key: it prints the raw
 *      text in the judgment panel and in the finding sentence (scene-viewer.html
 *      renderJudgment / findingText, ar-overlay.js), so the AR student sees the term and
 *      the paper student would see nothing on the same evidence item. That is a medium
 *      asymmetry on one of the study's two independent variables, not a formatting nicety.
 * The unresolved-link count is pinned as a CEILING, not an equality: links that resolve
 * nowhere are an authoring gap for the content owner to close, but a NEW bad link should not
 * slip in unnoticed.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { readSource, hubSource, fn } from './source.mjs';
import { printSet, catalogue, normalized, sheetOf, cardOf, sees, gated, judgement, textOf } from './print-set.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();

// Strip LINE comments BEFORE block comments: several of the scanned files carry
// `// ... /* ... */ ...` in prose, and a lone `/*` inside a line comment
// otherwise swallows the rest of the file.
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** The real chipFor, wired to a corpus and hub.html's escaping tl(). */
function realChipFor(vocabList) {
    const body = fn(HUB, 'chipFor');
    const factory = new Function('kitVocabByTerm', 'tl', `${body}; return chipFor;`);
    const byTerm = {};
    const tl = (obj) => {
        let v = '';
        if (typeof obj === 'string') v = obj;
        else if (obj && typeof obj === 'object') v = obj.en || obj.el || '';
        return String(v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    };
    (vocabList || []).forEach((v) => {
        const t = tl(v.term) || '';
        if (t && !byTerm[t.toLowerCase()]) byTerm[t.toLowerCase()] = v;
    });
    return factory(byTerm, tl);
}

/** The shipped catalogue, from the SPLIT files the deployed pages actually load. */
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
    const DATA = ctx.window.SCENARIOS_DATA;
    assert.ok(DATA && Object.keys(DATA).length >= 2, 'catalogue must load');
    const out = [];
    for (const entry of Object.values(DATA)) {
        const list = Array.isArray(entry) ? entry : (entry && entry.scenarios) || [];
        assert.ok(list.length, 'every sector must carry scenarios');
        // The figures are the twelve scenarios' and training's: the library's
        // extension scenarios (`extension: true`) are left out explicitly.
        out.push(...list.filter((s) => s.extension !== true));
    }
    return out;
}

// The same normaliser the hub runs, so the four legacy-shaped locations
// (hvac-05 and -06, both stations each) are in scope here too.
const normalizeShape = createRequire(import.meta.url)(
    resolve(repo, 'ar-app/js/scenario-normalize.js')
);

const SCENARIOS = loadCatalogue().map((s) => normalizeShape(s));

const pooled = (scenario) => {
    const out = [];
    (scenario.locations || []).forEach((loc) => {
        (((loc.content || {}).vocabulary) || []).forEach((v) => out.push(v));
    });
    return out;
};

test('a resolved link still prints term AND gloss', () => {
    const chipFor = realChipFor([{ term: 'superheat', definition: 'vapour above boiling point' }]);
    const html = chipFor({ vocab: 'superheat' });
    assert.match(html, /<b>superheat<\/b>/, 'the term must print in bold');
    assert.match(html, /vapour above boiling point/, 'the gloss must print');
    assert.match(html, /—/, 'gloss is separated by an em dash');
});

test('the lookup is case-insensitive, as the catalogue relies on', () => {
    const chipFor = realChipFor([{ term: 'CRAC unit', definition: 'computer room air conditioner' }]);
    assert.match(chipFor({ vocab: 'crac unit' }), /computer room air conditioner/);
});

test('an UNRESOLVED link now prints the bare term instead of vanishing', () => {
    const chipFor = realChipFor([{ term: 'superheat', definition: 'x' }]);
    const html = chipFor({ vocab: 'occupancy rate' });
    assert.notEqual(html, '', 'the chip must not be dropped — the AR arm shows this term');
    assert.match(html, /<b>occupancy rate<\/b>/, 'the term prints');
    assert.doesNotMatch(html, /—/, 'no em dash when there is no gloss to print');
    assert.doesNotMatch(html, /undefined/, 'never leak a missing gloss as "undefined"');
});

test('no vocab link at all still prints no chip', () => {
    const chipFor = realChipFor([{ term: 'superheat', definition: 'x' }]);
    assert.equal(chipFor({ vocab: null }), '');
    assert.equal(chipFor({ vocab: '' }), '');
    assert.equal(chipFor({}), '');
});

test('a teacher-authored link is escaped on the way to the printed sheet', () => {
    // Custom scenes feed h.vocab straight through. Without the guard an
    // unresolved value never reached the output at all; now it does, so the
    // escaping choke point has to hold.
    const chipFor = realChipFor([]);
    const html = chipFor({ vocab: '<img src=x onerror=alert(1)>' });
    assert.doesNotMatch(html, /<img/, 'raw markup must not reach the print document');
    assert.match(html, /&lt;img/, 'it prints escaped instead');
});

test('the corpus is scenario-wide, so a chip finds the meaning wherever the scenario defines it', () => {
    // hvac-05 station 1 links "cold chain"; the term is defined on station 2,
    // whose report prints it. Location-scoped lookup missed it.
    const hvac05 = SCENARIOS.find((s) => s.id === 'hvac-refrigeration-05');
    assert.ok(hvac05, 'hvac-refrigeration-05 must be in the catalogue');
    const chipFor = realChipFor(pooled(hvac05));
    const html = chipFor({ vocab: 'cold chain' });
    assert.match(html, /—/, 'the cross-station gloss must now print');
});

test('hub.html builds ONE corpus for the chips, of the whole scenario\'s words', () => {
    const src = code(HUB);
    assert.match(src, /const kitVocabByTerm = \{\};\s*\(scenario\.locations \|\| \[\]\)\.forEach\(loc => \{/, 'pooled over every station');
    assert.doesNotMatch(src, /const allVocab = \[\]/, 'no second corpus');
    assert.doesNotMatch(src, /const vocabByTerm = \{\}/, 'the per-location lookup that caused the miss must be gone');
});

test('a point\'s word stands with the point\'s question, once for each student who reads it, and nowhere else', async () => {
    // 103 of the 132 links sit on role-gated points, and for 72 of them the
    // term is in no other text of the point: the role's card is the only place
    // the term can reach a paper student, as the judgement panel is on a phone.
    // The case and the cards key off the same `it.roles`, which SYMMETRIC nulls
    // for every point, so a word is on the shared sheet or on the cards, never on
    // both. Where the word is the gap's own answer it waits for the answers.
    const chips = (html) => [...html.matchAll(/<span class="cm-vchip"><b>([\s\S]*?)<\/b>/g)].map((m) => textOf(m[1]).toLowerCase());
    const wordOf = (h) => textOf(String(h.vocabularyLink).replace(/&/g, '&amp;').replace(/</g, '&lt;')).toLowerCase();
    const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    let words = 0, waiting = 0;
    for (const raw of catalogue()) {
        const scenario = normalized(raw);
        const divided = await printSet(raw, {}), shared = await printSet(raw, { mechanism: 'SYMMETRIC' });
        scenario.locations.forEach((loc, i) => {
            const st = i + 1, where = `${raw.id} station ${st}`;
            const linked = ((loc.content || {}).hotspots || []).filter((h) => h.vocabularyLink);
            const list = (of) => linked.filter(of).map(wordOf).sort();
            assert.deepEqual(chips(sheetOf(divided, 'case', st).html).sort(), list((h) => !gated(h)), `${where}: the case, the words of what every role sees`);
            for (const role of ROLES) {
                assert.deepEqual(chips(cardOf(divided, st, role).html).sort(), list((h) => gated(h) && sees(h, role)), `${where}: the ${role}'s card, the words of its own points`);
            }
            const evidence = sheetOf(shared, 'evidence', st, 'front').html + sheetOf(shared, 'evidence', st, 'back').html;
            assert.deepEqual(chips(evidence).sort(), list(() => true), `${where}: the same for all, every word on the shared sheet`);
            assert.deepEqual(chips(sheetOf(shared, 'case', st).html), [], `${where}: and none a second time on the case`);
            words += linked.length;
            for (const h of linked) {
                const answer = judgement(raw.id, loc.id, h.id).cloze.answer.toLowerCase();
                if (answer !== wordOf(h)) continue;
                const clue = new RegExp(`data-clue="${h.id}">[\\s\\S]*?</div>\\s*</div>`).exec(evidence);
                assert.ok(clue && !/cm-vchip/.test(clue[0]), `${where} ${h.id}: the word is the answer, so the question goes without it`);
                waiting++;
            }
        });
    }
    assert.ok(words >= 132 && waiting > 0, `words ${words}, of them answers ${waiting}`);
});

test('unresolved links across the shipped catalogue stay at or below 48/132', () => {
    // A ceiling, not an equality. The 43 links that resolve NOWHERE are a
    // content-authoring gap; the ceiling guards against a new one being added.
    let total = 0, unresolved = 0;
    const offenders = [];
    for (const scenario of SCENARIOS) {
        const terms = new Set(
            pooled(scenario).map((v) => String(
                typeof v.term === 'string' ? v.term : (v.term && (v.term.en || v.term.el)) || ''
            ).toLowerCase()).filter(Boolean)
        );
        (scenario.locations || []).forEach((loc) => {
            (((loc.content || {}).hotspots) || []).forEach((h) => {
                if (!h || !h.vocabularyLink) return;
                total++;
                if (!terms.has(String(h.vocabularyLink).toLowerCase())) {
                    unresolved++;
                    offenders.push(`${scenario.id}:${h.vocabularyLink}`);
                }
            });
        });
    }
    assert.equal(total, 132, 'the catalogue still carries 132 vocabularyLink values');
    assert.ok(unresolved <= 48,
        `unresolved vocabularyLink count rose to ${unresolved} (was 48): ${offenders.join(', ')}`);
});

test('every unresolved link still reaches the sheet, catalogue-wide', () => {
    // The property that actually matters: whatever the authoring state, no
    // hotspot's target vocabulary is silently withheld from the paper arm.
    let checked = 0;
    for (const scenario of SCENARIOS) {
        const chipFor = realChipFor(pooled(scenario));
        (scenario.locations || []).forEach((loc) => {
            (((loc.content || {}).hotspots) || []).forEach((h) => {
                if (!h || !h.vocabularyLink) return;
                const html = chipFor({ vocab: h.vocabularyLink });
                assert.notEqual(html, '',
                    `${scenario.id} dropped the chip for "${h.vocabularyLink}"`);
                assert.ok(html.includes('<b>'), 'the term must be present in bold');
                checked++;
            });
        });
    }
    assert.equal(checked, 132, 'every link in the catalogue was exercised');
});
