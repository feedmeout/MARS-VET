/**
 * The grading mirror refused on the calendar, not on the report.
 *
 * Scaffolding is week-based: HIGH in weeks 0-3, LOW in 4-6. At LOW the team
 * writes free prose into a plain textarea and there are no blanks, so an earlier fix
 * gated the answer-key mirror off for those weeks and put an honest note in
 * its place — otherwise every factual row came back "?" above a message
 * blaming a template mismatch.
 *
 * The week is not the whole story. A teacher can override it mid-lesson: a
 * "scaffolding bump" (the interventions collection, kind 'scaffolding-bump')
 * puts a struggling team back on the HIGH template in weeks 4-6, and app.js
 * loadScaffolding() honours it over the week default. Those teams DO fill in
 * blanks. The hub, deriving the level from scenario.week alone, told the very
 * teacher who made that intervention:
 *
 *     "This is a minimal-scaffolding week: the team wrote free prose, with no
 *      template and no blanks to fill."
 *
 * — beside a report full of them, with no key to check it against.
 *
 * buildMirror already answers the real question. `aligned` is true only when
 * the report could be reconstructed against the template, which is exactly
 * "did the team use it". So the hub now builds the mirror either way and
 * lets the evidence decide; a LOW week that did not align is the designed
 * case and still gets an earlier fix's note.
 *
 * Measured against the shipped catalogue below: free prose aligns nowhere, a
 * filled template aligns in all 24 keyed locations.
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

function loadWorld() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Object, Array, String, Number, JSON, Math, Date, RegExp, module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js',
                     'ar-app/scenarios-tourism.js', 'ar-app/js/answer-match.js',
                     'ar-app/js/answer-key.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    return { DATA: ctx.window.SCENARIOS_DATA, AK: ctx.window.AnswerKey };
}
const { DATA, AK } = loadWorld();

/** Every location that carries an authored HIGH key. */
function keyedLocations() {
    const out = [];
    for (const entry of Object.values(DATA)) {
        const list = Array.isArray(entry) ? entry : (entry && entry.scenarios) || [];
        for (const s of list) {
            (s.locations || []).forEach((loc, i) => {
                const high = loc.writingTask && loc.writingTask.scaffolding
                    && loc.writingTask.scaffolding.high;
                if (high && Array.isArray(high.answers) && high.answers.length
                    && typeof high.template === 'string') {
                    out.push({ scenario: s.id, week: s.week, index: i, loc, template: high.template });
                }
            });
        }
    }
    return out;
}

/**
 * A filled template as the app actually submits it. The renderer turns the
 * template's ═ rules into <hr> and _serializeStructuredTemplate writes those
 * back as "\n---\n", then collapses blank-line runs and trims — the same
 * normalisation reconstructBlanks applies to build its skeleton. Filling the
 * RAW template instead leaves the ═ runs in place and nothing anchors, which
 * is a property of the fake response, not of the reconstruction.
 */
const asSubmitted = (tpl) => String(tpl)
    .replace(/═+/g, '\n---\n')
    .replace(/_{3,}/g, 'ANSWER')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const FREE_PROSE = 'The outdoor unit was blocked, so we cleaned the condenser coil '
    + 'and logged the work for the night shift. Pressure test still outstanding.';

test('free prose never aligns — the LOW-week note stays reachable', () => {
    const keyed = keyedLocations();
    assert.ok(keyed.length >= 20, `expected the full catalogue, got ${keyed.length}`);
    const aligned = keyed.filter((k) => {
        const m = AK.buildMirror(k.loc, FREE_PROSE, 'en');
        return m && m.aligned;
    });
    assert.deepEqual(aligned.map((k) => `${k.scenario}[${k.index}]`), [],
        'a team that wrote prose must not be graded against blanks');
});

test('a filled template aligns everywhere it is authored', () => {
    const notAligned = keyedLocations().filter((k) => {
        const m = AK.buildMirror(k.loc, asSubmitted(k.template), 'en');
        return !m || !m.aligned;
    });
    assert.deepEqual(notAligned.map((k) => `w${k.week} ${k.scenario}[${k.index}]`), [],
        'every authored key must reconstruct against its own filled template');
});

test('the bumped case — a LOW week whose team used the template', () => {
    // The state the fix exists for. Weeks 4-6 with an authored HIGH key are
    // where a scaffolding bump lands, so the state is not a hypothetical corner.
    const low = keyedLocations().filter((k) => k.week >= 4);
    assert.ok(low.length >= 6, `expected weeks 4-6 keys, got ${low.length}`);
    for (const k of low) {
        const m = AK.buildMirror(k.loc, asSubmitted(k.template), 'en');
        assert.ok(m && m.aligned,
            `w${k.week} ${k.scenario}[${k.index}] must be checkable when the team filled it in`);
        assert.ok(m.counts.factual > 0, 'and it must have factual rows to check');
    }
});

test('the hub decides on alignment, and only then on the week', () => {
    // Bounded by the code, not by a byte count: the note above the mirror block has
    // grown twice already, and a fixed window would silently stop covering
    // the lines it is meant to be asserting on.
    const at = HUB.indexOf('let mirror = null;');
    assert.notEqual(at, -1);
    const end = HUB.indexOf("console.warn('[Grading] answer key unavailable:'", at);
    assert.ok(end > at, 'the catch that closes this block must still be there');
    const block = HUB.slice(at, end);
    assert.match(block, /if \(location && window\.AnswerKey\) \{/,
        'the mirror is built regardless of the week');
    assert.match(block, /if \(mirror && !mirror\.aligned && weekLevel === 'LOW'\) mirror = null;/,
        'and dropped only when a LOW week genuinely did not use the template');
    assert.ok(!/window\.AnswerKey && weekLevel !== 'LOW'/.test(block),
        'the week must no longer gate the build itself');
});

test('the earlier note survives for the case it was written for', () => {
    assert.match(HUB, /hub\.mc\.grading\.mirrorLowScaffold/,
        'the minimal-scaffolding explanation is still there');
    assert.match(HUB, /hub\.mc\.grading\.mirrorNoKey/,
        'and so is the no-authored-key one');
    // weekLevel is still computed — it now chooses the WORDING rather than
    // whether to look at the report at all.
    assert.match(HUB, /weekLevel = String\(ResearchConfig\.getScaffoldingLevel\(scenario\.week\)\)\.toUpperCase\(\);/);
});

test('the premise — a bump really can raise a LOW week to HIGH', () => {
    // If the intervention ever stops overriding the week default, the fix is
    // solving a problem that no longer exists and should be revisited.
    const APP = read('ar-app/app.js');
    assert.match(APP, /const scaffoldOverride = this\._getScaffoldOverride\(\);\s*\n\s*if \(scaffoldOverride\) \{\s*\n\s*defaultLevel = scaffoldOverride;/,
        'loadScaffolding honours the teacher override over the week default');
    assert.match(APP, /data\.kind === 'scaffolding-bump'/,
        'and the interventions channel is what delivers it');
});
