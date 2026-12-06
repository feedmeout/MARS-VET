/**
 * time_to_first_input_sec was blank for every AR station in weeks 0-3,
 * and an AR team in week 1 read exactly like a PAPER team.
 *
 * The only producer of window.LA.trackTimeToFirstInput was an `input` listener
 * on #team-response. That textarea lives inside #guided-freeform, and
 * switchScaffoldLevel does
 *
 *     structuredResponse.style.display = 'block';
 *     guidedFreeform.style.display = 'none';
 *
 * whenever the level is HIGH — which ResearchConfig.getScaffoldingLevel makes
 * it for the training week and weeks 1-3. On those stations the student types
 * into the structured template's .template-field inputs, which had only an
 * autosave listener: no first-input measurement, and no
 * LivingStory.noteActivity either, so an asymmetric team's story health
 * decayed to "idle" while they were writing — the exact thing the fix corrected for
 * the other surface.
 *
 * The column's own convention makes the gap worse than a hole:
 * research-analytics-export reserves null there for the non-AR arms, "where
 * the metric does not exist at all". A blank AR cell is therefore not read as
 * missing, it is read as PAPER.
 *
 * MEASURED in a browser, week 1, hvac-refrigeration-01, LA session live:
 *
 *                        before      after
 *   guided-freeform      display:none            (the textarea is hidden)
 *   structured fields    12                      (what the student types into)
 *   time_to_first_input  0 events    1 event, 4s
 *
 * BEHAVIOURAL: the real _noteWritingInput is lifted and run.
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

const APP = read('ar-app/app.js');
const INDEX = read('ar-app/index.html');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const CFG = read('ar-app/js/research-config.js');

function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    // The signature string ends with its opening brace, so the body brace is
    // at a KNOWN offset — searching for the next '{' from anywhere earlier
    // finds the one inside `opts = {}` instead, which balances immediately and
    // returns a 41-character "method". ('\n    ' is 5 characters.)
    let d = 0, i = at + 5 + sig.length - 1, s = null, l = false, b = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (l) { if (c === '\n') l = false; continue; }
        if (b) { if (c === '*' && n === '/') { b = false; i++; } continue; }
        if (s) { if (c === '\\') { i++; continue; } if (c === s) s = null; continue; }
        if (c === '/' && n === '/') { l = true; i++; continue; }
        if (c === '/' && n === '*') { b = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { s = c; continue; }
        if (c === '{') d++;
        else if (c === '}') { d--; if (d === 0) break; }
    }
    assert.equal(d, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1).trim();
}

/** The real _noteWritingInput over a stubbed LA and LivingStory. */
function writer({ startedMsAgo = 5000, alreadyTracked = false, la = true } = {}) {
    const calls = [];
    const activity = [];
    const ctx = {
        window: {
            LA: la ? { trackTimeToFirstInput: (...a) => calls.push(a) } : null,
            LivingStory: { noteActivity: () => activity.push(1) },
        },
        Date, Object, console: { warn() {}, log() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var app = { ' + method(APP, '_noteWritingInput() {') + ' };', ctx);
    Object.assign(ctx.app, {
        firstInputTracked: alreadyTracked,
        writingStartTime: startedMsAgo === null ? null : Date.now() - startedMsAgo,
        currentLocationIndex: 2,
        currentScenario: { locations: [{}, {}, { writingTask: { type: 'diagnostic_note' } }] },
    });
    return { app: ctx.app, calls, activity };
}

// ── the measurement happens, once, on whichever surface came first ───────────

test('typing records time to first input', () => {
    const w = writer({ startedMsAgo: 4200 });
    w.app._noteWritingInput();
    assert.equal(w.calls.length, 1);
    const [locationIndex, ms, taskType] = w.calls[0];
    assert.equal(locationIndex, 2);
    assert.ok(ms >= 4000 && ms < 6000, 'elapsed looked wrong: ' + ms);
    assert.equal(taskType, 'diagnostic_note');
    assert.equal(w.app.firstInputTracked, true);
});

test('and only once per station, whichever surface fired first', () => {
    // Both listeners call the same helper now, so a student who touches the
    // structured template and then the textarea must not measure twice.
    const w = writer();
    w.app._noteWritingInput();
    w.app._noteWritingInput();
    w.app._noteWritingInput();
    assert.equal(w.calls.length, 1);
});

test('an already-measured station is left alone', () => {
    const w = writer({ alreadyTracked: true });
    w.app._noteWritingInput();
    assert.equal(w.calls.length, 0);
});

test('no clock, no measurement — never a bogus zero', () => {
    const w = writer({ startedMsAgo: null });
    w.app._noteWritingInput();
    assert.equal(w.calls.length, 0);
    assert.equal(w.app.firstInputTracked, false, 'and it stays open for a later real one');
});

test('activity is noted even when the measurement is not', () => {
    // Typing is on-task work whether or not the keystroke is the first.
    const w = writer({ alreadyTracked: true });
    w.app._noteWritingInput();
    assert.equal(w.activity.length, 1);
    assert.equal(w.calls.length, 0);
});

test('a missing analytics module does not break typing', () => {
    const w = writer({ la: false });
    w.app._noteWritingInput();
    assert.equal(w.calls.length, 0);
    assert.equal(w.activity.length, 1, 'the story still hears the keystroke');
});

// ── both surfaces reach it ───────────────────────────────────────────────────

test('the structured template calls it, not just the textarea', () => {
    const show = method(APP, 'showWritingTask() {');
    const hits = (show.match(/this\._noteWritingInput\(\);/g) || []).length;
    assert.equal(hits, 2, 'expected one call per writing surface, found ' + hits);
    // And specifically inside the #structured-response listener.
    // Anchored on the autosave listener's own flag — the bare
    // getElementById string also appears in a serialisation helper.
    const at = show.indexOf('structuredEl._autosaveBound');
    assert.notEqual(at, -1);
    // Unstripped source, and the call sits behind the note explaining why it
    // is there, so the window has to clear the comment.
    assert.match(show.slice(at, at + 1400), /this\._noteWritingInput\(\);/);
});

// ── the premise ──────────────────────────────────────────────────────────────

test('HIGH is the level for the weeks this affected', () => {
    const lvl = method(CFG, 'getScaffoldingLevel(weekNumber) {');
    assert.match(lvl, /HIGH/, 'the level table must still name HIGH');
    assert.match(CFG, /week/i);
});

test('HIGH really does hide the textarea the instrument was bound to', () => {
    const sw = method(APP, 'switchScaffoldLevel(level, opts = {}) {');
    assert.match(sw, /structuredResponse\.style\.display = 'block';/);
    assert.match(sw, /guidedFreeform\.style\.display = 'none';/);
    // #team-response lives inside #guided-freeform, so hiding one hides both.
    const gf = INDEX.indexOf('id="guided-freeform"');
    const ta = INDEX.indexOf('id="team-response"');
    assert.ok(gf !== -1 && ta > gf, 'the textarea must still be inside the freeform block');
});

test('and the structured surface renders fields, never a #team-response', () => {
    const rt = method(APP, 'renderStructuredTemplate(template) {');
    assert.match(rt, /template-field/);
    assert.ok(!/team-response/.test(rt),
        'if the structured surface ever grows a #team-response, re-read this file');
});

test('null in that column is reserved for the non-AR arms', () => {
    // Which is why a blank AR cell was not read as missing, but as PAPER.
    assert.match(RAE, /for the non-AR arms, where the metric does not exist at all/);
});
