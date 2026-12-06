/**
 * Three things the catalogue asserted about itself that were not true.
 *
 *   1.  Two locations in hvac-refrigeration-01 carried `characterId: "maria"`,
 *       a name no character in that scenario has (the ids are `tech_maria`,
 *       `manager_nikos`, `owner_elena`). Nothing broke, because the viewer's
 *       NPC resolver falls back to a fuzzy match that happens to land on
 *       `tech_maria` anyway — which is exactly why it survived so long. A
 *       reference that only works by accident is a trap for the next author,
 *       so the ids now resolve exactly and the pin below keeps them resolving.
 *
 *   2.  The final-nu rule. Modern Greek keeps the -ν of `την`/`στην` before a
 *       vowel and before κ, π, τ, ξ, ψ, γκ, μπ, ντ, τσ, τζ, and drops it
 *       elsewhere. The catalogue applies the rule correctly on 99.4% of its
 *       article+noun pairs — the text is careful human Greek, not machine output —
 *       but five strings had lost the -ν (`τη ψυκτική`, `στη ταράτσα`,
 *       `στη επόμενη`, `στη ξενοδοχειακή`, `τη καλύτερη`). Three of the five
 *       sit in vocabulary definitions and decision prompts: the sentences the
 *       app presents to a Greek pupil AS MODEL GREEK. On a language-learning
 *       product that is a content defect, not a typo.
 *
 *       The scan deliberately reports only the KEEP-required direction. The
 *       opposite direction — retaining -ν where it could be dropped — is a
 *       tolerated variant in Modern Greek and occurs 9 times here; failing on
 *       it would be enforcing a preference, not a rule.
 *
 *   3.  `ar-viewer.html` has not existed for a long time. An earlier fix
 *       (tests/unit/dead-export-and-doc.test.mjs) scrubbed it from
 *       docs/APPCHECK.md's call-site inventory and pinned that one slice, so
 *       two live references outlasted it: the loader comment in
 *       scripts/build-scenarios.mjs and the student-app inventory in
 *       docs/SECURITY_MODEL.md. The build comment was wrong twice over — it
 *       also claimed pages "pull only the sectors they need", while all five
 *       consuming pages load shared + both sectors.
 *
 * Fails against the unmodified tree: 4 of 6
 * (cases 3 and 4 are guards on the scanner itself and pass either way)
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

/** Load the built catalogue the way the pages do — shared, then both sectors. */
function loadCatalogue() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Object, Array, String, Number, JSON, Math, Date, RegExp, module: undefined,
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

function eachScenario() {
    const out = [];
    for (const entry of Object.values(DATA)) {
        const list = Array.isArray(entry) ? entry : (entry && entry.scenarios) || [];
        for (const s of list) out.push(s);
    }
    return out;
}

// ---------------------------------------------------------------------------
// Every characterId names a character of its own scenario
// ---------------------------------------------------------------------------

test('case 1: every location.characterId resolves inside its own scenario', () => {
    const dangling = [];
    let referencesSeen = 0;
    for (const s of eachScenario()) {
        const ids = new Set((s.characters || []).map((c) => c.id).filter(Boolean));
        (s.locations || []).forEach((loc, i) => {
            if (!loc || !loc.characterId) return;
            referencesSeen++;
            if (!ids.has(loc.characterId)) {
                dangling.push(`${s.id}[${i}] -> "${loc.characterId}" (has: ${[...ids].join(', ')})`);
            }
        });
    }
    assert.ok(referencesSeen > 0, 'no characterId references found — the walk broke');
    assert.deepEqual(dangling, [],
        'a characterId that resolves only by the viewer\'s fuzzy fallback is a trap for the next author');
});

// ---------------------------------------------------------------------------
// The final-nu rule, in the one direction that is a rule
// ---------------------------------------------------------------------------

/** Initial that requires the article to keep its -ν. */
const KEEPS_NU = /^(?:[αάεέηήιίϊΐοόυύϋΰωώΑΆΕΈΗΉΙΊΟΌΥΎΩΏ]|γκ|μπ|ντ|τσ|τζ|[κπτξψΚΠΤΞΨ])/;
const ARTICLE_PAIR = /(?<![Α-Ωα-ωΆ-ώ])(σ?τη[ν]?)\s+([Α-Ωα-ωΆ-ώ]+)/g;

/** Every Greek string in the catalogue, with a path so a failure is findable. */
function greekStrings() {
    const out = [];
    const walk = (node, path) => {
        if (!node) return;
        if (Array.isArray(node)) return node.forEach((v, i) => walk(v, `${path}[${i}]`));
        if (typeof node !== 'object') return;
        for (const [k, v] of Object.entries(node)) {
            if (k === 'el' && typeof v === 'string') out.push({ path: `${path}.el`, text: v });
            else walk(v, `${path}.${k}`);
        }
    };
    walk(DATA, '');
    return out;
}

test('case 2: no Greek string drops the -ν where the rule keeps it', () => {
    const strings = greekStrings();
    assert.ok(strings.length > 2000,
        `expected the authored Greek corpus, found ${strings.length} strings`);

    const violations = [];
    for (const { path, text } of strings) {
        for (const m of text.matchAll(ARTICLE_PAIR)) {
            const [, article, next] = m;
            if (KEEPS_NU.test(next) && !article.endsWith('ν')) {
                violations.push(`${path}: "${article} ${next}"`);
            }
        }
    }
    assert.deepEqual(violations, [],
        `${violations.length} article(s) lost the final -ν the rule keeps`);
});

test('case 3: the scan can actually fail (guard against a dead regex)', () => {
    // If ARTICLE_PAIR or KEEPS_NU ever rots, case 2 would pass vacuously.
    const probe = 'Πήγαμε στη ταράτσα και είδαμε τη καλύτερη θέα.';
    const hits = [...probe.matchAll(ARTICLE_PAIR)]
        .filter(([, a, n]) => KEEPS_NU.test(n) && !a.endsWith('ν'));
    assert.equal(hits.length, 2, 'the scanner must still detect a known-bad pair');
});

test('case 4: the tolerated direction is not enforced', () => {
    // Keeping -ν where it could be dropped is a variant, not an error. If the test
    // ever starts failing, someone has turned a preference into a rule.
    const probe = 'Δώσε την βαλίτσα.';                     // -ν kept before β
    const hits = [...probe.matchAll(ARTICLE_PAIR)]
        .filter(([, a, n]) => KEEPS_NU.test(n) && !a.endsWith('ν'));
    assert.deepEqual(hits, [], 'the retained-nu variant must not be reported');
});

// ---------------------------------------------------------------------------
// A page that does not exist is not referenced as though it does
// ---------------------------------------------------------------------------

test('case 5: no live reference to the long-gone ar-viewer.html', () => {
    // The fix pinned only docs/APPCHECK.md's inventory slice, so the two files below outlived it.
    for (const rel of ['scripts/build-scenarios.mjs', 'docs/SECURITY_MODEL.md']) {
        assert.ok(!/ar-viewer\.html/.test(read(rel)),
            `${rel} still points at ar-viewer.html, which does not exist`);
    }
});

test('case 6: the build comment describes the loading the pages actually do', () => {
    const src = read('scripts/build-scenarios.mjs');
    assert.ok(!/pull only the sectors they need/.test(src),
        'every consuming page loads shared + BOTH sectors; the comment claimed selective loading');
    // And that is still true of the pages themselves.
    const pages = ['ar-app/hub.html', 'ar-app/index.html', 'ar-app/scene-viewer.html',
                   'ar-app/student-progress.html', 'ar-app/teacher-dashboard/index.html'];
    for (const p of pages) {
        const html = read(p);
        for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) {
            assert.ok(html.includes(f), `${p} no longer loads ${f} — update the build comment`);
        }
    }
});
