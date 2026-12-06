/**
 * The printed case-mat kit dropped target vocabulary that the
 * AR arm showed.
 *
 * `chipFor` in hub.html's generateCaseMats resolved a hotspot's
 * `vocabularyLink` against its OWN location's `content.vocabulary` and, on a
 * miss, returned '' — no chip at all. Two things were wrong with that.
 *
 *   1. The printed WORD BANK pools every location's terms onto the role-card
 *      backs, so a link naming a term defined in the scenario's OTHER station
 *      was omitted from the chip while its definition sat on the sheet in
 *      front of the team. Four links in the shipped catalogue are in the cross-station
 *      state (hvac-03 "set point", hvac-05 "cold chain", hvac-06 "PUE",
 *      tourism-03 "incident report").
 *
 *   2. Dozens of the catalogue's links name a term no word bank defines (more
 *      miss their OWN station's bank; the four above are the difference, and
 *      the counts are stated beside chipFor in hub.html, where a unit test
 *      measures them against the catalogue). The
 *      AR arm treats `vocabularyLink` as a DISPLAY STRING, not a key — it
 *      prints the raw text in the judgment panel and in the finding sentence
 *      (scene-viewer.html renderJudgment / findingText, ar-overlay.js) — so
 *      the AR student saw the term and the paper student saw nothing, on the
 *      same evidence item. That is a medium asymmetry on one of the study's
 *      two independent variables, not a formatting nicety.
 *
 * The fix pools one scenario-wide corpus (shared with the word bank so the
 * two cannot drift), and prints the term with or without a gloss.
 *
 * The unresolved-link count is pinned as a CEILING, not an equality: the
 * links that resolve nowhere are an authoring gap for the content owner to
 * close, but a NEW bad link should not slip in unnoticed.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');

// Strip LINE comments BEFORE block comments: several of the scanned files carry
// `// ... /* ... */ ...` in prose, and a lone `/*` inside a line comment
// otherwise swallows the rest of the file.
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** Brace-match a `const name = (args) => {...}` or `function name(...)` out of the page. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

/** The real chipFor, wired to a corpus and hub.html's escaping tl(). */
function realChipFor(vocabList) {
    const body = lift(HUB, 'const chipFor = (item) => {');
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
    // Custom scenes feed h.vocab straight through. Before the fix an
    // unresolved value never reached the output at all; now it does, so the
    // escaping choke point has to hold.
    const chipFor = realChipFor([]);
    const html = chipFor({ vocab: '<img src=x onerror=alert(1)>' });
    assert.doesNotMatch(html, /<img/, 'raw markup must not reach the print document');
    assert.match(html, /&lt;img/, 'it prints escaped instead');
});

test('the corpus is scenario-wide, so the chip matches the printed word bank', () => {
    // hvac-05 station 1 links "cold chain"; the term is defined on station 2
    // and prints in the word bank. Location-scoped lookup missed it.
    const hvac05 = SCENARIOS.find((s) => s.id === 'hvac-refrigeration-05');
    assert.ok(hvac05, 'hvac-refrigeration-05 must be in the catalogue');
    const chipFor = realChipFor(pooled(hvac05));
    const html = chipFor({ vocab: 'cold chain' });
    assert.match(html, /—/, 'the cross-station gloss must now print');
});

test('hub.html builds ONE corpus, shared by the chips and the word bank', () => {
    const src = code(HUB);
    assert.match(src, /const kitVocabByTerm = \{\}/, 'the pooled map must exist');
    assert.match(src, /kitVocab\.forEach\(\(v, idx\) => quarters\[idx % 4\]\.push\(v\)\)/,
        'the word bank must consume the SAME pooled list, not a second dedupe loop');
    assert.doesNotMatch(src, /const allVocab = \[\]/,
        'the word bank\'s private second corpus must be gone');
    assert.doesNotMatch(src, /const vocabByTerm = \{\}/,
        'the per-location lookup that caused the miss must be gone');
    assert.doesNotMatch(src, /usedTerms/,
        'usedTerms was written and never read — dead weight, removed');
});

test('the role-gated slip carries the chip too, or 72 terms reach nobody', () => {
    // 103 of the 132 links sit on role-gated points. In ASYMMETRIC the mat
    // prints "see slip" for those, so the slip is the ONLY place the term can
    // appear on paper — and for 72 of them the term is absent from the label,
    // prompt and finding. The AR role-holder sees it in the judgment panel.
    const src = code(HUB);
    const gated = src.slice(src.indexOf('const gatedLines = items'));
    assert.ok(gated.length, 'gatedLines must still exist');
    const line = gated.slice(0, gated.indexOf('});') + 3);
    assert.match(line, /chipFor\(it\)/,
        'the gated slip line must render the vocabulary chip');
    assert.match(line, /const chip = chipFor\(it\)/,
        'compute the chip once, not twice per line');
});

test('a point\'s chip prints on the mat or on the slips, never both', () => {
    // The mat's shared branch and the slip's gated branch key off the SAME
    // `it.roles` flag, and SYMMETRIC nulls it for every item.
    //
    // Rewritten on purpose with the loupe slips (owner decision of 3 December
    // 2026, seam PAPER-KIT-LOUPE). A slip now carries every point its role
    // sees, by the AR arm's predicate (ARHotspots.isVisibleTo), so a point two
    // roles see prints on both their slips, where it printed on roles[0]'s
    // alone; and a point with a judgement (every built-in) carries its chip in
    // its clue block on the slips, shared or gated, not on the mat. The mat
    // keeps the chip only for a shared point without a judgement (a
    // teacher-made scene), and the slips' plain gated lines take only gated
    // points without one. A chip can print on several slips, as each of those
    // students sees the clue on the AR card; it never prints on the mat as well.
    const src = code(HUB);
    assert.match(src, /if \(symmetric\) items\.forEach\(\(it\) => \{ it\.roles = null; \}\);/,
        'SYMMETRIC must still un-gate every item at the single choke point');
    assert.match(src, /const shared = !item\.roles;/,
        'the mat must still branch on the same flag the slips filter by');
    assert.match(src, /\$\{item\.judge \? '' : chipFor\(item\)\}/,
        'the mat prints a chip only for a point without a judgement');
    assert.match(src, /\.filter\(it => !it\.judge && it\.roles && sees\(it, role\)\)/,
        'plain gated lines: gated points without a judgement, on each slip whose role sees them');
    assert.match(src, /const clueItems = items\.filter\(it => it\.judge && sees\(it, role\)\);/,
        'clue blocks (with their chip): the points with a judgement');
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
