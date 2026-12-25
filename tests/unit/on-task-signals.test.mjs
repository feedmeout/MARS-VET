/**
 * Two signals for a student doing everything right.
 *
 * LivingStory counts real work as being on task. _lastActivityTimestamp is written
 * by startSession, _onPerspectiveShared and the real-work events (reading the AR
 * briefing, viewing the scene, making a decision, typing the report, moving between
 * locations); otherwise an AR_ASYMMETRIC team doing exactly what the design asks
 * (exploring their own perspective before anyone presses "Mark shared") would pass
 * the 120000ms idle threshold with infoSharingProgress still 0. calculateHealth
 * weights sharing 0.70, so overall is capped at 30 even for a PERFECT time-on-task
 * score and every point of decay comes straight off that: 9 at the threshold,
 * falling to 3 at the floor (reached around six minutes), both under the
 * intervention threshold of 20, so the NPC would tell them they were failing to
 * collaborate, precisely during the phase the health signal exists to reward, and
 * again on every advanceLocation, which resets shares to 0. The arithmetic is pinned
 * below instead of quoted.
 *
 * Each word's meaning follows its paragraph regardless of the viewport. MV-X-13. Fails against the unmodified tree: 8 of 16.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const LS = read('ar-app/js/living-story.js');
const VOCAB = read('ar-app/js/vocab.js');
const APP = appSource();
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

    const self = { _active: true, _lastActivityTimestamp: null, _onPerspectiveShared() {}, _onStationChanged() {} };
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
    // Each event below is a student doing exactly what the lesson asks, and
    // each must reset the clock that ticks toward "idle".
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
    // The call is in _noteWritingInput, which BOTH writing surfaces reach. Inline
    // in the textarea handler only, a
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

function place() {
    const doc = {}, win = {}, taps = [], controls = {};
    let after, focus;
    const pop = {
        style: { setProperty() {} }, attrs: {}, contains: el => el === pop, offsetHeight: 180,
        setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
        hasAttribute(k) { return k in this.attrs; },
        querySelector(sel) { return controls[sel] ||= { setAttribute() {}, removeAttribute() {}, addEventListener(k, f) { this[k] = f; } }; },
    };
    const word = slug => ({
        dataset: { term: slug }, isConnected: true,
        closest(sel) { return sel === 'p' ? this.paragraph : sel === '.vocab-word' ? this : null; },
        paragraph: { after(el) { assert.equal(el, pop); after = this; } },
        focus() { focus = this; }, getBoundingClientRect: () => ({ top: 300, bottom: 320, left: 40, width: 60 }),
    });
    const words = [word('one'), word('two')];
    const document = {
        addEventListener(k, f) { doc[k] = f; }, querySelectorAll: () => words,
        createElement: () => pop, getElementById: () => null, body: { appendChild() {} }, head: { appendChild() {} },
    };
    const window = {
        pageYOffset: 500, innerWidth: 390, innerHeight: 700, addEventListener(k, f) { win[k] = f; },
        LA: { trackVocabularyInteraction: (...args) => taps.push(args) },
    };
    new Function('document', 'window', 'requestAnimationFrame', 'getComputedStyle', VOCAB)(
        document, window, f => f(), () => ({ display: 'none', position: 'absolute' }));
    window.MarsVocab.init({ dict: { one: { en: 'One', el: 'Ένα', def: { en: 'First' } }, two: { en: 'Two' } } });
    const tap = target => doc.click({ target, stopPropagation() {}, preventDefault() {} });
    tap(words[0]);
    return { words, taps, pop, doc, win, tap, controls, get after() { return after; }, get focus() { return focus; } };
}

test('after scrolling, the meaning opens immediately under the tapped paragraph', () => {
    const p = place();
    assert.equal(p.after, p.words[0].paragraph);
    assert.match(p.pop.innerHTML, /Ένα/);
    assert.match(p.pop.innerHTML, /First/);
});

test('the card has no viewport offset or arrow to go stale', () => {
    const { pop } = place();
    assert.equal(pop.style.top, undefined);
    assert.equal(pop.style.left, undefined);
    assert.equal(pop.style['--arrow-x'], undefined);
});

test('a second word moves the same meaning card to its own paragraph', () => {
    const p = place();
    p.tap(p.words[1]);
    assert.equal(p.after, p.words[1].paragraph);
    assert.match(p.pop.innerHTML, /Two/);
});

test('keyboard activation moves the card and Escape returns to that word', () => {
    const p = place();
    p.doc.keydown({ key: 'Enter', target: p.words[1], preventDefault() {} });
    assert.equal(p.after, p.words[1].paragraph);
    p.doc.keydown({ key: 'Escape' });
    assert.equal(p.focus, p.words[1]);
    assert.ok(!p.pop.hasAttribute('data-show'));
});

test('clicks inside keep the inline card open and outside clicks dismiss it', () => {
    const p = place();
    assert.equal(p.after, p.words[0].paragraph);
    p.tap(p.pop);
    assert.ok(p.pop.hasAttribute('data-show'));
    p.tap({ closest: () => null });
    assert.ok(!p.pop.hasAttribute('data-show'));
});

test('resize and scroll dismiss the inline card', () => {
    const p = place();
    for (const event of ['resize', 'scroll']) {
        p.tap(p.words[1]);
        assert.equal(p.after, p.words[1].paragraph);
        p.win[event]();
        assert.ok(!p.pop.hasAttribute('data-show'));
    }
});

test('marking the inline word known refreshes in place without another lookup', () => {
    const p = place();
    p.controls['[data-action="toggle-known"]'].click();
    assert.equal(p.after, p.words[0].paragraph);
    assert.equal(p.words[0].dataset.state, 'known');
    assert.deepEqual(p.taps, [['One', 'tap']]);
});

test('the meaning takes space only while open, including in the fallback stylesheet', () => {
    for (const source of [CSS, VOCAB]) {
        const rule = source.split('.vocab-popover {')[1].split('}')[0];
        assert.doesNotMatch(rule, /position:\s*(fixed|absolute)/);
        assert.match(rule, /display:\s*none/);
        assert.match(source, /\.vocab-popover\[data-show\] \{\s*display:\s*block/);
    }
});

test('the scroll-dismiss listener is still there', () => {
    // It handles a DIFFERENT case — scrolling while a popover is open — and
    // is why the bug survived: it looks like scroll is accounted for.
    assert.match(code(VOCAB), /window\.addEventListener\('scroll'/);
});
