/**
 * The printed classroom kit silently dropped every decision point
 * in weeks 3-6, for both subjects.
 *
 * decisionPoints are authored four ways across the catalogue:
 *
 *     { question }                    week 0 training
 *     { prompt }                      weeks 1-2
 *     { title, description }          weeks 3, 5, 6 (hvac)
 *     { title, situation }            weeks 4-6
 *
 * The AR runtime resolved all four (decision-system.js buildQuestionText).
 * hub.html's print-materials code kept its own copy that resolved two:
 *
 *     const q = tl(dp.prompt || dp.question);
 *     if (!q) return '';              // <- prints nothing, says nothing
 *
 * Counted over the shipped catalogue below: 35 decision points, 23 of them
 * with neither `prompt` nor `question` — every one in hvac 03/04/05/06 and
 * tourism 03/04/05/06.
 *
 * Medium (AR vs PAPER) is one of the study's two independent variables. For
 * two thirds of the course the AR arm was making three scored decisions per
 * scenario that the paper arm was never handed, so a medium effect measured
 * over weeks 3-6 would have been partly an artifact of the print code. That
 * is why the resolver is now one shared file rather than two copies: the same
 * reasoning, and the same remedy, as js/answer-match.js.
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
const DS = read('ar-app/js/decision-system.js');
const SW = read('ar-app/sw.js');

/** The shared resolver, loaded the way a browser loads it. */
function loadResolver() {
    const ctx = { console, Object, Array, String, Number, JSON, Math };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/decision-text.js'), ctx, { filename: 'decision-text.js' });
    assert.ok(ctx.window.MARSVET_DecisionText, 'the module must expose itself on window');
    return ctx.window.MARSVET_DecisionText;
}

/** Every decision point in the SPLIT catalogue the deployed pages load. */
function loadDecisionPoints() {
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
        for (const s of list) {
            // The figures are the twelve scenarios' and training's: the
            // library's extension scenarios (`extension: true`) are left out
            // explicitly (they author `question`, which both surfaces read).
            if (s.extension === true) continue;
            for (const dp of (Array.isArray(s.decisionPoints) ? s.decisionPoints : [])) {
                out.push({ scenario: s.id, week: s.week, dp });
            }
        }
    }
    return out;
}

const DT = loadResolver();
const POINTS = loadDecisionPoints();

/** hub.html with its comments stripped — the notes below quote the old rule,
 *  and prose must not answer an assertion about code. LINE comments first: a
 *  `//` inside a block comment is not a nested comment. */
function codeOnly(src) {
    return src
        .replace(/^[ \t]*\/\/.*$/gm, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/<!--[\s\S]*?-->/g, '');
}
const HUB_CODE = codeOnly(HUB);

/** The resolver builds its objects inside a vm realm, so their prototype is
 *  not the test realm's Object.prototype and assert.strict.deepEqual would reject
 *  them on identity alone. Copy the fields across. */
const plain = (o) => Object.assign({}, o);

// ── the corpus ───────────────────────────────────────────────────────────

test('every authored decision point resolves to printable text', () => {
    assert.ok(POINTS.length >= 30, `expected the full catalogue, got ${POINTS.length}`);
    const blank = POINTS.filter(({ dp }) => {
        const q = DT.build(dp);
        return !(q && (q.en || q.el));
    });
    assert.deepEqual(blank.map((b) => `${b.scenario}:${b.dp.id}`), [],
        'a decision point that resolves to nothing prints as nothing');
});

test('both languages resolve — a Greek class must not get a blank', () => {
    const missing = POINTS.filter(({ dp }) => {
        const q = DT.build(dp);
        return !q.el || !String(q.el).trim();
    });
    assert.deepEqual(missing.map((b) => `${b.scenario}:${b.dp.id}`), []);
});

test('the scar — the old two-schema rule dropped 23 of 35', () => {
    // Kept as a number so the size of what was missing stays on the record,
    // and so re-introducing the old rule cannot look like a small change.
    const oldRule = (dp) => dp.prompt || dp.question;
    const dropped = POINTS.filter(({ dp }) => !oldRule(dp));
    assert.equal(POINTS.length, 35, 'catalogue size changed — re-check the count below');
    assert.equal(dropped.length, 23);
    const scenarios = [...new Set(dropped.map((d) => d.scenario))].sort();
    assert.deepEqual(scenarios, [
        'hvac-refrigeration-03', 'hvac-refrigeration-04',
        'hvac-refrigeration-05', 'hvac-refrigeration-06',
        'tourism-03', 'tourism-04', 'tourism-05', 'tourism-06',
    ], 'weeks 3-6, both subjects — the whole back half of the course');
    // And all of them are resolvable now.
    for (const { dp } of dropped) assert.ok(DT.build(dp).en, 'now resolved');
});

// ── the rule itself ──────────────────────────────────────────────────────

test('an authored question or prompt is used as written', () => {
    const q = { en: 'Which valve?', el: 'Ποια βαλβίδα;' };
    assert.deepEqual(DT.build({ question: q, title: { en: 'ignored' } }), q);
    assert.deepEqual(DT.build({ prompt: q, title: { en: 'ignored' } }), q);
    assert.deepEqual(DT.build({ question: q, prompt: { en: 'lower priority' } }), q,
        'question wins over prompt, as the AR runtime has always had it');
});

test('title and body are joined per language, never across them', () => {
    const out = DT.build({
        title: { en: 'Refrigerant choice', el: 'Επιλογή ψυκτικού' },
        situation: { en: 'The cooler is warm.', el: 'Ο θάλαμος είναι ζεστός.' },
    });
    assert.equal(out.en, 'Refrigerant choice — The cooler is warm.');
    assert.equal(out.el, 'Επιλογή ψυκτικού — Ο θάλαμος είναι ζεστός.');
    assert.ok(!/[Ͱ-Ͽ]/.test(out.en), 'no Greek leaking into the English sheet');
    assert.ok(!/[a-z]{4}/.test(out.el.replace(/[Ͱ-Ͽ\s—.]/g, '')),
        'no English leaking into the Greek sheet');
});

test('description is accepted as the body too, and situation wins', () => {
    assert.equal(DT.build({
        title: { en: 'T' }, description: { en: 'D' },
    }).en, 'T — D');
    assert.equal(DT.build({
        title: { en: 'T' }, situation: { en: 'S' }, description: { en: 'D' },
    }).en, 'T — S');
});

test('a half-authored point degrades to whatever it does have', () => {
    assert.deepEqual(plain(DT.build({ title: { en: 'Only a title' } })), { en: 'Only a title' });
    assert.deepEqual(plain(DT.build({ situation: { en: 'Only a body' } })), { en: 'Only a body' });
    assert.deepEqual(plain(DT.build({})), { en: '', el: '' });
    assert.deepEqual(plain(DT.build(null)), { en: '', el: '' },
        'never throws — a missing point must not take down the whole print run');
});

// ── the wiring ───────────────────────────────────────────────────────────

test('the print kit calls the shared resolver, not its own rule', () => {
    assert.match(HUB_CODE, /MARSVET_DecisionText\.build\(dp\)/);
    assert.doesNotMatch(HUB_CODE, /tl\(dp\.prompt \|\| dp\.question\)/,
        'the two-schema copy must be gone, not merely bypassed');
});

test('the printed decision goes through tlx like every other narrative', () => {
    // deAR() is what stops a paper team being told to open a view they do not
    // have. Decision prose is narrative, so it takes the same treatment as the
    // task instruction and the hints beside it.
    assert.match(HUB_CODE, /const q = tlx\(MARSVET_DecisionText\.build\(dp\)\);/);
});

test('the scenario editor shows the decision text too', () => {
    // Same blindness, second surface. The editor loads BUILT-IN scenarios
    // ("Editing original version"), so a teacher opening week 5 saw three
    // decision points with empty text and could not tell whether the scenario
    // had any. A plain string is still honoured — the scene wizard writes one.
    const at = HUB_CODE.indexOf('function renderEditDecisionPointsList');
    assert.notEqual(at, -1, 'the editor renderer must still exist');
    const body = HUB_CODE.slice(at, at + 6000);
    assert.match(body, /typeof dp\.question === 'string' \? dp\.question\s*\n?\s*: MARSVET_DecisionText\.build\(dp\)/);
    assert.match(body, /value="\$\{mcV2Escape\(questionText\)\}"/,
        'and it is what the field shows');
});

test('the AR runtime delegates rather than keeping a second copy', () => {
    assert.match(DS, /buildQuestionText\(dp\) \{\s*\n\s*return window\.MARSVET_DecisionText\.build\(dp\);/);
    assert.doesNotMatch(DS, /dp\.situation \|\| dp\.description/,
        'the duplicate resolution must be gone from decision-system.js');
    assert.doesNotMatch(DS, /joinI18n\(/,
        'and its now-unused helper with it');
});

test('the module is loaded before its consumers on every page that needs it', () => {
    for (const [page, consumer] of [
        ['ar-app/index.html', 'js/decision-system.js'],
        ['ar-app/scene-viewer.html', 'js/decision-system.js'],
    ]) {
        const src = read(page);
        const mine = src.indexOf('js/decision-text.js');
        const theirs = src.indexOf(consumer);
        assert.notEqual(mine, -1, `${page} must load decision-text.js`);
        assert.ok(mine < theirs, `${page}: decision-text.js must precede ${consumer}`);
    }
    // The hub has no decision-system.js; it needs the module before the print
    // code that calls it, which lives in the page's own inline script.
    const kit = HUB.indexOf('MARSVET_DecisionText.build(dp)');
    assert.ok(HUB.indexOf('src="js/decision-text.js"') < kit,
        'hub.html must load it before the print-materials code runs');
});

test('offline students get the module too', () => {
    assert.match(SW, /'\/js\/decision-text\.js',/,
        'a page precached without it would break the AR decision panel offline');
});
