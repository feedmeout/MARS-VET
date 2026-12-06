/**
 * The canonical catalogue's CEFR header must say what runs.
 *
 * It used to describe a live feature that did not run ("When CEFR Adaptive
 * Mode is enabled by teachers, content is adapted...") and was rewritten to
 * say the model was DORMANT: no CEFR module, no `cefrVariants`, and two
 * exports nothing read. The manuscript then made the model real at class
 * level: a CEFR-referenced content model authored for every scenario,
 * mapping A1 to B2 to vocabulary tiers, scaffolding modes and toggleable
 * writing supports, with the operative level set by the educator for a whole
 * class, and per-learner adaptation specified but awaiting implementation.
 *
 * So the header now describes the live, class-level model (the cases below
 * were the dormancy pins; they flip with it):
 *   1. both files carry the class-level heading, name who sets the level and
 *      say per-learner adaptation awaits implementation;
 *   2. the export comment names the reader, and the reader exists (app.js
 *      asks getCEFRVariant and getCEFRWordBankTerms);
 *   3. the per-learner half is still not shipped: no file under ar-app/
 *      defines CEFRContentAdapter / CEFRLearnerModel / CEFRDiagnosticQuiz,
 *      and no *cefr* file ships, exactly as the header says;
 *   4. every built-in scenario declares `cefrVariants` (the fact the old
 *      case 4 pinned the other way round).
 *
 * The model's content (all four levels, the tiers, the worked examples) is
 * covered by cefr-content-model.test.mjs.
 *
 * Fails against the unmodified tree: 3 of 4 (case 3 is true either way).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const DATA = read('ar-app/scenarios-data.js');
const SHARED = read('ar-app/scenarios-shared.js');
const APP = read('ar-app/app.js');

/** The CEFR header block: from its heading to the closing of that doc comment. */
function cefrBlock(src) {
    const at = src.indexOf('CEFR CONTENT MODEL');
    assert.notEqual(at, -1, 'CEFR header block present');
    return src.slice(at, src.indexOf('*/', at));
}

test('1. the canonical header describes the live, class-level model, in both files', () => {
    for (const [name, src] of [['scenarios-data.js', DATA], ['scenarios-shared.js', SHARED]]) {
        assert.ok(!src.includes('CEFR CONTENT ADAPTATION MODEL (Phase 5) — DORMANT'), `${name}: the dormant heading is gone`);
        const block = cefrBlock(src);
        assert.match(block.split('\n')[0], /CEFR CONTENT MODEL \(class-level\)/, `${name}: heading`);
        assert.ok(!/DORMANT|No deployed page loads a CEFR module/.test(block), `${name}: no dormancy claim`);
        assert.match(block, /The educator, for a whole class/, `${name}: who sets the level`);
        assert.match(block, /classes\[i\]\.cefrLevel/, `${name}: where the level is stored`);
        assert.match(block, /PER-LEARNER ADAPTATION is specified in the model and awaits implementation/,
            `${name}: the unimplemented half is named as such`);
        for (const field of ['vocabularyTier', 'scaffoldingMode', 'supports']) {
            assert.ok(block.includes(field), `${name}: documents ${field}`);
        }
        assert.match(block, /DRAFTED and await an EFL specialist's review/, `${name}: the tiers are drafts`);
    }
});

test('2. the export comment names its reader, and the reader exists', () => {
    for (const [name, src] of [['scenarios-data.js', DATA], ['scenarios-shared.js', SHARED]]) {
        const at = src.indexOf('window.CEFR_VARIANTS_TEMPLATE = CEFR_VARIANTS_TEMPLATE;');
        assert.notEqual(at, -1, `${name}: export still present`);
        const comment = src.slice(src.lastIndexOf('\n//', at), at);
        assert.ok(!/no shipped page reads/.test(comment), `${name}: no longer says nothing reads it`);
        assert.match(comment, /Read by app\.js/, `${name}: names the reader`);
    }
    assert.match(APP, /window\.getCEFRVariant\(this\.currentScenario, cefrLevel\)/);
    assert.match(APP, /window\.getCEFRWordBankTerms\(location, variant && variant\.vocabularyTier\)/);
});

/** Every .js / .html file under ar-app (excluding vendored trees). */
function appSources() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name === 'vendor' || name.startsWith('.')) continue;
            const p = join(dir, name);
            const st = statSync(p);
            if (st.isDirectory()) walk(p);
            else if (/\.(js|html)$/.test(name)) out.push(p);
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out;
}

test('3. per-learner adaptation is still unshipped, as the header says', () => {
    const definer = /window\.(CEFRContentAdapter|CEFRLearnerModel|CEFRDiagnosticQuiz)\s*=/;
    const hits = appSources().filter((p) => definer.test(readFileSync(p, 'utf8')));
    assert.deepEqual(hits, [], `a per-learner CEFR module is now defined — revisit the header: ${hits.join(', ')}`);
    const named = appSources().filter((p) => /cefr/i.test(p.slice(p.lastIndexOf('/') + 1)));
    assert.deepEqual(named, [], `a *cefr* file now ships — revisit the header: ${named.join(', ')}`);
});

test('4. every built-in scenario declares cefrVariants', () => {
    const ctx = { console: { log() {}, warn() {}, error() {} }, Object, Array, String, Number, JSON, Math, Date };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    const missing = [];
    let n = 0;
    for (const entry of Object.values(ctx.window.SCENARIOS_DATA)) {
        for (const s of (Array.isArray(entry) ? entry : (entry && entry.scenarios) || [])) {
            // The count is the twelve scenarios' and training's; a library
            // extension scenario (`extension: true`) must declare the model too.
            if (s.extension !== true) n++;
            if (!s.cefrVariants) missing.push(s.id);
        }
    }
    assert.equal(n, 14, 'thirteen ids, the training scenario in both sectors');
    assert.deepEqual(missing, [], `scenarios without cefrVariants: ${missing.join(', ')}`);
});
