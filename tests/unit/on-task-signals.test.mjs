/**
 * Two things that were wrong for a student doing everything right.
 *
 * LivingStory told an on-task team they were failing.
 *
 * _lastActivityTimestamp was written in exactly TWO places: startSession, and
 * _onPerspectiveShared. Reading the AR briefing, viewing the scene, making a
 * decision, typing the report and moving between locations all counted as
 * IDLE.
 *
 * So an AR_ASYMMETRIC team doing precisely what the design asks — exploring
 * their own perspective before anyone presses "Mark shared" — passed the
 * 120000ms idle threshold with infoSharingProgress still 0. calculateHealth
 * weights sharing 0.70, so overall is capped at 30 even for a PERFECT
 * time-on-task score, and every point of decay comes straight off that: at
 * the threshold it is 9, and it falls to 3 at the floor. Both are under the
 * intervention threshold of 20, so the NPC told them they were failing to
 * collaborate. (The audit's "≈ 3" is the floor, reached around six minutes,
 * not at the two-minute threshold — the finding holds either way, and the
 * arithmetic is pinned below rather than quoted.)
 *
 * The health signal that drives AR richness and NPC mood was wrong precisely
 * during the phase it exists to reward — and it repeats on every
 * advanceLocation, which resets shares to 0.
 *
 * The vocab popover opened off-screen once the page was scrolled.
 *
 * openPopover computed its position from getBoundingClientRect (VIEWPORT
 * coordinates) and wrote it straight into style.left/top on an element that is
 * appended to document.body and styled `position: absolute` — so those are
 * DOCUMENT coordinates. With the page scrolled by S px the word sits at
 * document-y scrollY + r.top while the popover was placed at r.top: S px
 * above it, and off the top of the viewport entirely once S exceeds the word's
 * offset.
 *
 * Tap-to-translate looked dead exactly when students are reading, which is the
 * only time they scroll a long Read tab. The `window scroll -> hidePopover`
 * listener does not cover it: that dismisses on ACTIVE scrolling, and a tap
 * after scrolling does not re-scroll.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const LS = read('ar-app/js/living-story.js');
const VOCAB = read('ar-app/js/vocab.js');
const APP = read('ar-app/app.js');
const CSS = read('ar-app/app-styles.css');

// Code only — both fixes quote the old arithmetic in their comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ---------------------------------------------------------------------------
// The activity signal.
// ---------------------------------------------------------------------------

/** The real _calculateTimeOnTask, over a chosen idle gap. */
function timeOnTask(msSinceActivity) {
    const at = LS.indexOf('    _calculateTimeOnTask() {');
    assert.notEqual(at, -1, '_calculateTimeOnTask must still exist');
    const end = LS.indexOf('\n    }', at);
    const body = LS.slice(LS.indexOf('{', at) + 1, end);
    const now = 1_700_000_000_000;
    const self = { _lastActivityTimestamp: now - msSinceActivity };
    // eslint-disable-next-line no-new-func
    return new Function('Date', 'Math', body).call(self,
        class extends Date { static now() { return now; } }, Math);
}

/** noteActivity + the listener wiring, in a realm that records subscriptions. */
function realm() {
    const listeners = {};
    const on = (target) => (type, fn) => {
        (listeners[type] = listeners[type] || []).push(fn);
    };
    const document_ = { addEventListener: on('document') };
    const window_ = { addEventListener: on('window'), ConditionSystem: { isAsymmetric: () => true } };

    const bindAt = LS.indexOf('    _bindEventListeners() {');
    const bindEnd = LS.indexOf('\n    }', bindAt);
    const bindBody = LS.slice(LS.indexOf('{', bindAt) + 1, bindEnd);

    const noteAt = LS.indexOf('    noteActivity() {');
    assert.notEqual(noteAt, -1, 'noteActivity must exist');
    const noteEnd = LS.indexOf('\n    }', noteAt);
    const noteBody = LS.slice(LS.indexOf('{', noteAt) + 1, noteEnd);

    const self = { _active: true, _lastActivityTimestamp: null, _onPerspectiveShared() {} };
    // eslint-disable-next-line no-new-func
    self.noteActivity = new Function('Date', noteBody).bind(self, Date);
    // eslint-disable-next-line no-new-func
    new Function('document', 'window', bindBody).call(self, document_, window_);
    return {
        self,
        fire: (type) => (listeners[type] || []).forEach(fn => fn({})),
        subscribed: Object.keys(listeners),
    };
}

test('real work now counts as being on task', () => {
    // The finding. Each event below is a student doing exactly what the lesson
    // asks, and each used to leave the clock ticking toward "idle".
    for (const type of ['decision-made', 'decision-vote-recorded',
                        'dialogue-option-selected', 'rashomon-location-changed']) {
        const r = realm();
        assert.equal(r.self._lastActivityTimestamp, null);
        r.fire(type);
        assert.equal(typeof r.self._lastActivityTimestamp, 'number', type + ' must count');
    }
});

test('the OLD scoring really did collapse — demonstrated', () => {
    // The real decay, at the real thresholds. With nobody having pressed
    // "Mark shared" yet, infoSharingProgress is 0 and sharing is weighted
    // 0.70 — so overall is capped at 30 even for a team scoring a PERFECT
    // 100 on time-on-task, and every point of decay comes straight off that.
    const infoSharing = 0;
    const overall = (onTask) => Math.round(infoSharing * 0.70 + onTask * 0.30);

    assert.equal(overall(100), 30, 'the ceiling, before any decay at all');

    // The moment the 2-minute idle threshold passes, it is already under the
    // intervention threshold of 20.
    assert.equal(timeOnTask(120_000), 30);
    assert.equal(overall(30), 9);
    assert.ok(overall(30) < 20, 'the "team is failing" branch fires here');

    // And it keeps falling to the floor from there. (The audit's "~10" is the
    // FLOOR, reached around six minutes — not at the two-minute threshold.)
    assert.equal(timeOnTask(360_000), 10);
    assert.equal(overall(10), 3);
});

test('and the decay itself is unchanged — only what feeds it', () => {
    // The scoring curve is a research-facing measure. The row is about the
    // INPUT being wrong, not the formula.
    assert.equal(timeOnTask(10_000), 100, 'active within 30s');
    assert.equal(timeOnTask(60_000), 65, 'linear decay');
    assert.equal(timeOnTask(120_000), 30, 'at the threshold');
    assert.equal(timeOnTask(150_000), 24, 'hyperbolic tail');
    assert.equal(timeOnTask(600_000), 10, 'floor');
});

test('noteActivity does nothing when no session is running', () => {
    // It is called from a typing handler that outlives the session.
    const r = realm();
    r.self._active = false;
    r.self.noteActivity();
    assert.equal(r.self._lastActivityTimestamp, null);
});

test('sharing is still measured separately', () => {
    // The point of the fix is that on-task-ness and SHARING are different
    // things. Feeding shares into timeOnTask would hide the very signal the
    // asymmetric condition exists to measure.
    const body = code(LS);
    assert.match(body, /_calculateInfoSharingProgress\(\) \{/);
    assert.match(body, /document\.addEventListener\('perspective-shared'/);
    // And none of the new signals is a sharing event.
    const at = body.indexOf("['decision-made', 'decision-vote-recorded'");
    const list = body.slice(at, body.indexOf(']', at));
    assert.ok(!/perspective-shared/.test(list), 'sharing must not be double-counted');
});

/** A class method, brace-matched from its definition. The signature string
 *  ends with its opening brace, so the body brace is at a known offset. */
function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    let d = 0, i = at + 5 + sig.length - 1;
    for (; i < src.length; i++) {
        if (src[i] === '{') d++;
        else if (src[i] === '}') { d--; if (d === 0) break; }
    }
    return src.slice(at, i + 1);
}

test('typing the report counts too', () => {
    // The writing screen has no dedicated event, which is why noteActivity is
    // public.
    const body = code(APP);
    assert.match(body, /if \(window\.LivingStory && typeof window\.LivingStory\.noteActivity === 'function'\) \{\s*\n\s*window\.LivingStory\.noteActivity\(\);/);
    // The call moved into _noteWritingInput, which BOTH writing surfaces
    // now reach. It used to sit inline in the textarea handler only, so a
    // HIGH-scaffolding team (weeks 0-3, where the textarea is hidden and the
    // structured template is shown) decayed to "idle" while they were typing.
    assert.match(method(APP, '_noteWritingInput() {'), /window\.LivingStory\.noteActivity\(\);/);
    // Still reached from the textarea handler, next to the typing tracker...
    const at = body.indexOf('window.CollabUI.trackTypingActivity(this.currentRole, textarea.value);');
    assert.notEqual(at, -1);
    assert.match(body.slice(at, at + 400), /this\._noteWritingInput\(\)/);
    // ...and from the structured one.
    // Anchored on the autosave listener's own flag: the plain
    // getElementById('structured-response') string appears earlier in a
    // serialisation helper, and anchoring there read the wrong block.
    const st = body.indexOf('structuredEl._autosaveBound');
    assert.notEqual(st, -1);
    assert.match(body.slice(st, st + 400), /this\._noteWritingInput\(\)/);
});

test('the sharing handler still stamps activity as well', () => {
    const body = code(LS);
    const at = body.indexOf('_onPerspectiveShared(event) {');
    const fn = body.slice(at, body.indexOf('\n    }', at));
    assert.match(fn, /this\._lastActivityTimestamp = Date\.now\(\);/);
});

// ---------------------------------------------------------------------------
// The popover position.
// ---------------------------------------------------------------------------

/** The real positioning block, run against a chosen scroll offset. */
function place({ scrollY = 0, scrollX = 0, rect, popHeight = 180, innerHeight = 800, innerWidth = 400 }) {
    const start = VOCAB.indexOf('        const r = anchor.getBoundingClientRect();');
    assert.notEqual(start, -1, 'the positioning block must still exist');
    const end = VOCAB.indexOf("pop.style.setProperty('--arrow-x'", start);
    assert.notEqual(end, -1);
    const body = VOCAB.slice(start, VOCAB.indexOf(';', end) + 1);
    assert.ok(body.length > 400, 'the extracted block must not be truncated');

    const style = { setProperty(k, v) { this[k] = v; } };
    const pop = {
        style, offsetHeight: popHeight,
        setAttribute() {}, removeAttribute() {},
    };
    const anchor = { getBoundingClientRect: () => rect };
    const window_ = { innerHeight, innerWidth, pageXOffset: scrollX, pageYOffset: scrollY };
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    // eslint-disable-next-line no-new-func
    new Function('anchor', 'pop', 'window', 'clamp', 'Math', body)(anchor, pop, window_, clamp, Math);
    return { top: parseFloat(style.top), left: parseFloat(style.left), arrowX: style['--arrow-x'] };
}

// A word 300px down the viewport, on a page scrolled 500px.
const WORD = { top: 300, bottom: 320, left: 40, width: 60 };

test('a popover opens next to the word after scrolling', () => {
    // The finding. Document coordinates, so the scroll offset has to be in
    // them.
    const p = place({ scrollY: 500, rect: WORD });
    assert.equal(p.top, 500 + 320 + 14, 'document-y of the word, plus the gap');
});

test('the OLD placement put it a full scroll-height too high — demonstrated', () => {
    const scrollY = 500;
    const oldTop = WORD.bottom + 14;            // viewport value written as document value
    const wordDocumentY = scrollY + WORD.top;
    assert.ok(oldTop < wordDocumentY - 400, `${oldTop} vs ${wordDocumentY}`);
    assert.ok(oldTop < scrollY, 'above the top of the visible page entirely');
});

test('an unscrolled page is unchanged', () => {
    // The case that always worked, and the only one anyone had tested.
    const p = place({ scrollY: 0, rect: WORD });
    assert.equal(p.top, WORD.bottom + 14);
});

test('the flip-above branch is offset too', () => {
    // A word near the bottom of the viewport opens upward. Both branches
    // wrote a viewport value.
    const low = { top: 700, bottom: 720, left: 40, width: 60 };
    const p = place({ scrollY: 500, rect: low, innerHeight: 800 });
    assert.equal(p.top, 500 + (700 - 14 - 180));
});

test('the top clamp stays in VIEWPORT space', () => {
    // `if (top < 14) top = 14` keeps the popover on screen. Applying it after
    // adding the scroll offset would pin it to the top of the DOCUMENT
    // instead — visible only if the student scrolls all the way back up.
    const high = { top: 20, bottom: 40, left: 40, width: 60 };
    const p = place({ scrollY: 500, rect: high, innerHeight: 100, popHeight: 180 });
    assert.equal(p.top, 500 + 14, 'clamped to 14 from the top of the VIEWPORT');
});

test('horizontal scroll is handled the same way', () => {
    const p = place({ scrollX: 120, scrollY: 0, rect: WORD });
    assert.equal(p.left, 120 + Math.max(14, 40 + 30 - 30));
});

test('the arrow offset is NOT shifted', () => {
    // It is a difference between two viewport values, so it is already
    // scroll-independent — adding the offset would point the arrow off the
    // side of the popover.
    const a = place({ scrollY: 0, rect: WORD });
    const b = place({ scrollY: 900, rect: WORD });
    assert.equal(a.arrowX, b.arrowX);
});

test('the popover really is position:absolute — the premise', () => {
    // If it ever becomes `fixed`, the fix has to be undone, not kept.
    assert.match(CSS, /\.vocab-popover \{\s*\n\s*position: absolute;/);
    assert.match(code(VOCAB), /document\.body\.appendChild\(/);
});

test('the scroll-dismiss listener is still there', () => {
    // It handles a DIFFERENT case — scrolling while a popover is open — and
    // is why the bug survived: it looks like scroll is accounted for.
    assert.match(code(VOCAB), /window\.addEventListener\('scroll'/);
});
