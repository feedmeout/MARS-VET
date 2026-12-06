/**
 * Two research instruments that trapped or discarded the answer.
 *
 * ── The paper micro-survey had no way out ─────────────────────────────
 *
 * PaperMicroSurvey.show() puts a `position:fixed; z-index:10000` overlay over
 * the whole page. hide() existed, and was reachable from exactly one place: a
 * VALID three-question submission. There was no close button, no Escape
 * handler, and no backdrop dismissal.
 *
 * So the ways out of the kiosk were: answer it, or reload the page. In a study
 * with minors, declining to answer is a right rather than an edge case — and
 * the reload is worse than it sounds, because paper-survey.html holds the
 * class, week and station in plain form controls with no persistence. A reload
 * silently resets them to Week 1 / Station 1, so the NEXT student's response is
 * filed against the wrong station for as long as nobody notices.
 *
 * The backdrop is deliberately NOT a dismiss target. The content box is 90%
 * wide on a phone, so the backdrop is a thin strip beside a form a 14-year-old
 * is thumbing through; dismissing there trades a dead end for a stray touch
 * losing three answered questions. The button and Escape are both deliberate.
 *
 * ── Changing the wave threw every answer away ─────────────────────────
 *
 * renderForm() in research-questionnaire.html does `host.innerHTML = html`.
 * Three things call it, and two of them are one tap away from the student: the
 * wave dropdown and the EN/EL toggle. Either wiped a part-finished 30-item
 * instrument with no warning and no undo.
 *
 * The codebase already knew: flushQueue() guards its own re-render with
 * formUntouched() "so doing that under a student who is halfway through would
 * [not] throw their answers away to fix a label". The two paths the student can
 * reach had no such guard.
 *
 * BEHAVIOURAL throughout: the real dismissal state machine and the real
 * stash/restore run — the latter against the markup the real renderForm emits.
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

const PMS = read('ar-app/components/paper-micro-survey.js');
const KIOSK = read('ar-app/paper-survey.html');
const Q = read('ar-app/research-questionnaire.html');

// ===========================================================================
// Lifting the dismissal state machine.
// ===========================================================================

/** One top-level function of the component, by its first line, brace-matched. */
function lift(firstLine) {
    const at = PMS.indexOf(firstLine);
    assert.notEqual(at, -1, firstLine + ' not found — renamed?');
    let depth = 0, i = PMS.indexOf('{', at + firstLine.length - 1), inStr = null;
    for (; i < PMS.length; i++) {
        const c = PMS[i];
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return PMS.slice(at, i + 1);
}

/**
 * One class method, brace-matched, aware of strings and comments.
 *
 * The opening brace is found AFTER the parameter list: `show(stationId,
 * options = {})` has a `{}` in its signature, and starting at the first brace
 * would match that one and return a two-character function.
 */
function method(sig) {
    const at = PMS.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    // Step over the parameter list first.
    let i = PMS.indexOf('(', at), parens = 0;
    for (; i < PMS.length; i++) {
        if (PMS[i] === '(') parens++;
        else if (PMS[i] === ')') { parens--; if (parens === 0) break; }
    }
    const open = PMS.indexOf('{', i);
    let depth = 0, inStr = null, inLine = false, inBlock = false;
    for (i = open; i < PMS.length; i++) {
        const c = PMS[i], next = PMS[i + 1];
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
    assert.equal(depth, 0, sig + ' braces did not balance');
    return PMS.slice(at, i + 1).trim();
}

/** A survey instance with the real show/hide/dismiss/submit over a stub DOM. */
function survey({ saveOk = true } = {}) {
    const events = [];
    const nodes = {};
    const node = (id) => (nodes[id] || (nodes[id] = {
        id, style: {}, textContent: '', _values: {},
        reset() { this._values = {}; },
    }));
    ['paper-micro-survey-modal', 'paper-micro-survey-form', 'survey-thanks',
     'survey-error'].forEach(node);

    const timers = [];
    const src = [
        method('show(stationId, options = {}) {'),
        method('hide() {'),
        method('handleSubmit(e) {'),
        method('dismiss() {'),
        method('_finishComplete() {'),
    ].join(',\n');

    // handleSubmit stamps the owning teacher (records are isolated per
    // teacher, 30 October 2026). The real resolver and the parser it uses,
    // lifted over an empty localStorage: no owner, so no field.
    const owner = new Function('localStorage',
        lift('function safeParseStored(key, fallback) {') + '\n' +
        lift('function pmsOwningTeacherUid() {') + '\nreturn pmsOwningTeacherUid;')(
        { getItem: () => null });

    const obj = new Function(
        'document', 'window', 'CustomEvent', 'FormData', 'setTimeout', 'clearTimeout',
        'pmsOwningTeacherUid',
        'return ({\n'
        + '  currentStationId: null, currentStudentId: null, isVisible: false,\n'
        + '  _pendingComplete: null, _completeTimer: null, responses: [],\n'
        + '  __saveOk: true, __saved: [],\n'
        + '  t(k) { return k; },\n'
        + '  flushUnsynced() { return Promise.resolve(0); },\n'
        + '  saveResponse(r) { this.__saved.push(r); return this.__saveOk; },\n'
        + src + '\n})')(
        { getElementById: (id) => nodes[id] || null },
        { dispatchEvent: (e) => events.push(e) },
        class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
        class { constructor(form) { this._v = form._values; } get(k) { return this._v[k] ?? null; } },
        (fn, ms) => { timers.push(fn); return timers.length; },
        (id) => { if (id) timers[id - 1] = null; },
        owner,
    );
    obj.__saveOk = saveOk;
    const answer = (v) => { node('paper-micro-survey-form')._values = v; };
    const fire = () => timers.forEach((fn, i) => { if (fn) { timers[i] = null; fn(); } });
    return { s: obj, events, node, answer, fire, pending: () => timers.filter(Boolean).length };
}

const ANSWERS = { selfSharedInfo: 'true', speakingAmount: '3', teamDiscussed: 'false' };
const submitEvent = (h) => ({ preventDefault() {}, target: h.node('paper-micro-survey-form') });

// ---------------------------------------------------------------------------
// There is a way out.
// ---------------------------------------------------------------------------

test('dismissing an unanswered survey closes it', () => {
    // The finding. Before the fix, nothing but a valid submit reached hide().
    const h = survey();
    h.s.show('paper_B2_W4_S1');
    assert.equal(h.s.isVisible, true);
    h.s.dismiss();
    assert.equal(h.s.isVisible, false);
    assert.equal(h.node('paper-micro-survey-modal').style.display, 'none');
});

test('dismissing never claims an answer was saved', () => {
    // 'paper-micro-survey-complete' is what prints "✓ Saved — ready for the
    // next student" and bumps the counter. Firing it for a student who walked
    // away would be an earlier fix's lie in a new place.
    const h = survey();
    h.s.show('paper_B2_W4_S1');
    h.s.dismiss();
    assert.deepEqual(h.events.map((e) => e.type), ['paper-micro-survey-dismissed']);
    assert.equal(h.events[0].detail.stationId, 'paper_B2_W4_S1');
});

test('dismissing writes nothing', () => {
    const h = survey();
    h.s.show('paper_B2_W4_S1');
    h.s.dismiss();
    assert.deepEqual(h.s.__saved, []);
    assert.deepEqual(h.s.responses, []);
});

test('dismissing when nothing is open does nothing at all', () => {
    // Escape is bound to the DOCUMENT and fires on every keypress on the page.
    const h = survey();
    h.s.dismiss();
    assert.deepEqual(h.events, []);
});

test('a second dismiss is not a second event', () => {
    const h = survey();
    h.s.show('s1');
    h.s.dismiss();
    h.s.dismiss();
    assert.equal(h.events.length, 1);
});

// ---------------------------------------------------------------------------
// Closing during the thank-you delay.
// ---------------------------------------------------------------------------

test('closing after a SAVED answer delivers the completion, not a dismissal', () => {
    // The race the close button creates: the answer is already in
    // localStorage and on its way to Firestore, so "cancelled" would be false
    // — and 1.5s later the timer would contradict it with "✓ Saved".
    const h = survey();
    h.s.show('s1');
    h.answer(ANSWERS);
    h.s.handleSubmit(submitEvent(h));
    assert.deepEqual(h.events, [], 'nothing is dispatched until the delay is up');

    h.s.dismiss();
    assert.deepEqual(h.events.map((e) => e.type), ['paper-micro-survey-complete']);
    assert.equal(h.events[0].detail.speakingAmount, 3);
});

test('and the pending timer cannot fire it a second time', () => {
    const h = survey();
    h.s.show('s1');
    h.answer(ANSWERS);
    h.s.handleSubmit(submitEvent(h));
    h.s.dismiss();
    h.fire();                       // whatever the timer would have done
    assert.equal(h.events.length, 1);
    assert.equal(h.pending(), 0, 'the timer must have been cleared');
});

test('left alone, the normal auto-close still completes exactly once', () => {
    const h = survey();
    h.s.show('s1');
    h.answer(ANSWERS);
    h.s.handleSubmit(submitEvent(h));
    h.fire();
    assert.deepEqual(h.events.map((e) => e.type), ['paper-micro-survey-complete']);
    assert.equal(h.s.isVisible, false);
});

test('a FAILED save is still dismissible — and still not a completion', () => {
    // The fix leaves the student on the form with "not saved" showing. Without a
    // way out that is a permanent dead end on a full device.
    const h = survey({ saveOk: false });
    h.s.show('s1');
    h.answer(ANSWERS);
    h.s.handleSubmit(submitEvent(h));
    assert.equal(h.node('survey-error').style.display, 'block');
    h.s.dismiss();
    assert.deepEqual(h.events.map((e) => e.type), ['paper-micro-survey-dismissed']);
});

test('an incomplete answer is refused, and refusal is escapable', () => {
    const h = survey();
    h.s.show('s1');
    h.answer({ selfSharedInfo: 'true' });
    h.s.handleSubmit(submitEvent(h));
    assert.deepEqual(h.s.__saved, [], 'a partial answer is not a response');
    h.s.dismiss();
    assert.deepEqual(h.events.map((e) => e.type), ['paper-micro-survey-dismissed']);
});

test('opening never strands a previous completion', () => {
    const h = survey();
    h.s.show('s1');
    h.answer(ANSWERS);
    h.s.handleSubmit(submitEvent(h));
    h.s.show('s2');                 // before the delay elapsed
    assert.deepEqual(h.events.map((e) => e.type), ['paper-micro-survey-complete']);
    assert.equal(h.s.isVisible, true, 'and the new survey is open');
});

// ---------------------------------------------------------------------------
// The wiring, which the lifted methods cannot show.
// ---------------------------------------------------------------------------

test('the close button exists and is labelled in both languages', () => {
    assert.match(PMS, /id="paper-micro-survey-close"/);
    assert.match(PMS, /aria-label="\$\{this\.t\('close'\)\}"/);
    for (const lang of ['en', 'el']) {
        const at = PMS.indexOf(lang + ': {');
        assert.notEqual(at, -1);
        assert.match(PMS.slice(at, PMS.indexOf('\n            }', at)), /close: '.+'/,
            lang + ' has no close label');
    }
});

test('the close button is clickable and Escape is bound', () => {
    const src = method('bindEvents() {');
    assert.match(src, /getElementById\('paper-micro-survey-close'\)/);
    assert.match(src, /addEventListener\('click', \(\) => this\.dismiss\(\)\)/);
    assert.match(src, /e\.key === 'Escape'/);
    assert.match(src, /this\.isVisible &&/, 'Escape must not fire for a closed dialog');
});

test('the document-level Escape listener is bound exactly once', () => {
    // paper-survey.html removes and rebuilds the modal on every language
    // toggle, which calls bindEvents() again. A listener added per rebuild
    // would stack one per toggle.
    const src = method('bindEvents() {');
    assert.match(src, /if \(!this\._escBound\) \{/);
    assert.match(src, /this\._escBound = true;/);
    const i = src.indexOf('this._escBound = true;');
    const j = src.indexOf("document.addEventListener('keydown'");
    assert.ok(i !== -1 && j !== -1 && i < j, 'the flag must be set before binding');
});

test('the backdrop is deliberately NOT a dismiss target', () => {
    // Two deliberate exits are a complete escape route. A third that fires on
    // a stray touch beside a 90%-wide form is a new way to lose three answers.
    assert.ok(!/paper-micro-survey-overlay'\)[\s\S]{0,120}addEventListener/.test(PMS),
        'the overlay must not dismiss');
    // …and the reason is written down rather than left to look like an
    // oversight, since that is what invites someone to "finish" it.
    assert.match(method('bindEvents() {'), /BACKDROP is deliberately inert/);
});

test('the close control meets the touch-target size', () => {
    const at = PMS.indexOf('.paper-micro-survey-close {');
    assert.notEqual(at, -1, 'the close button has no styles');
    const css = PMS.slice(at, PMS.indexOf('}', at));
    assert.match(css, /width: 44px/);
    assert.match(css, /height: 44px/);
});

test('rebuilding the modal resets the visibility flag', () => {
    // A fresh element is display:none. A stale `true` left Escape convinced an
    // invisible dialog was open — it would dismiss nothing and tell the kiosk
    // a student had walked away.
    const src = method('createModalElement() {');
    const iEarly = src.indexOf('return;');
    const iFlag = src.indexOf('this.isVisible = false;');
    const iCreate = src.indexOf('document.createElement');
    assert.ok(iFlag !== -1, 'createModalElement never resets isVisible');
    assert.ok(iEarly < iFlag && iFlag < iCreate,
        'the reset belongs after the already-exists guard and before the build');
});

test('the kiosk reports a dismissal honestly', () => {
    const at = KIOSK.indexOf("window.addEventListener('paper-micro-survey-dismissed'");
    assert.notEqual(at, -1, 'the kiosk ignores the dismissal');
    const body = KIOSK.slice(at, KIOSK.indexOf('\n        });', at));
    assert.ok(!/savedCount/.test(body), 'a dismissal must not be counted as a response');
    assert.match(body, /nothing was saved/);
    assert.match(body, /δεν αποθηκεύτηκε τίποτα/);
    assert.match(body, /nameEl\.value = '';/,
        'the name must not carry over to whoever picks the device up next');
});

// ===========================================================================
// The questionnaire's answers survive a re-render.
// ===========================================================================

/** A slice of the questionnaire's script, by its start and the next marker. */
function slice(from, to) {
    const a = Q.indexOf(from);
    assert.notEqual(a, -1, 'missing anchor: ' + from);
    const b = Q.indexOf(to, a);
    assert.notEqual(b, -1, 'missing anchor: ' + to);
    return Q.slice(a, b);
}

/** Parse the subset of markup renderForm actually emits. */
function parse(html) {
    const groups = new Map();
    for (const m of html.matchAll(/<fieldset class="item" data-code="([^"]+)"/g)) {
        groups.set(m[1], []);
    }
    for (const m of html.matchAll(/<input type="radio" name="([^"]+)" value="([^"]+)"/g)) {
        if (groups.has(m[1])) groups.get(m[1]).push({ value: m[2], checked: false });
    }
    const byId = new Map();
    for (const m of html.matchAll(/<input type="(number|text)" id="(f-[^"]+)"/g)) {
        byId.set(m[2], { tagName: 'INPUT', value: '', options: [] });
    }
    for (const m of html.matchAll(/<select id="(f-[^"]+)">([\s\S]*?)<\/select>/g)) {
        const options = [...m[2].matchAll(/<option value="([^"]*)"([^>]*)>/g)]
            .map((o) => ({ value: o[1], disabled: /\bdisabled\b/.test(o[2]) }));
        byId.set(m[1], { tagName: 'SELECT', value: '', options });
    }
    const fieldsets = [...groups.entries()].map(([code, radios]) => ({
        code,
        radios,
        getAttribute: (n) => (n === 'data-code' ? code : null),
        querySelector: (sel) => (/checked/.test(sel) ? radios.find((r) => r.checked) || null : null),
        querySelectorAll: () => radios,
    }));
    return { fieldsets, byId };
}

/** The questionnaire's render + stash + restore, running. */
function form({ wave = 'T1', locked = false, lang = 'en' } = {}) {
    let dom = { fieldsets: [], byId: new Map() };
    const host = {
        style: {},
        set innerHTML(v) { dom = parse(v); },
        get innerHTML() { return ''; },
    };
    const document_ = {
        getElementById: (id) => {
            if (id === 'form-host') return host;
            if (id === 'submit-btn') return { parentElement: { style: {} } };
            return dom.byId.get(id) || null;
        },
        querySelectorAll: (sel) => {
            assert.match(sel, /#form-host fieldset\[data-code\]/);
            return dom.fieldsets;
        },
    };
    let currentWave = wave, isLocked = locked;
    const src = slice('const SCALES = {', '    let lang = localStorage')
        + slice('    // ── A re-render must not eat', '    /**\n     * Escape a value')
        + slice('    function attr(s) {', '\n    // ── EL/EN toggle')
        + '\nreturn { renderForm, clearAnswers, stash: answerStash, dom: () => dom };';
    const api = new Function('document', 'lang', 'currentWave', 'waveLocked', 'dom_', src)(
        document_, lang, () => currentWave, () => isLocked, () => dom);
    return {
        ...api,
        dom: () => dom,
        setWave: (w) => { currentWave = w; },
        setLocked: (v) => { isLocked = v; },
        pick: (code, value) => {
            const fs = dom.fieldsets.find((f) => f.code === code);
            assert.ok(fs, code + ' is not on screen');
            const r = fs.radios.find((x) => x.value === String(value));
            assert.ok(r, code + ' has no option ' + value);
            fs.radios.forEach((x) => { x.checked = false; });
            r.checked = true;
        },
        picked: (code) => {
            const fs = dom.fieldsets.find((f) => f.code === code);
            if (!fs) return undefined;
            const r = fs.radios.find((x) => x.checked);
            return r ? r.value : null;
        },
        field: (code) => dom.byId.get('f-' + code),
        onScreen: (code) => dom.fieldsets.some((f) => f.code === code),
    };
}

// ---------------------------------------------------------------------------
// The wave dropdown.
// ---------------------------------------------------------------------------

test('changing the wave keeps the answers the new wave still asks', () => {
    // The finding. sflcas and wtc are asked at T1, T2 AND T3; a wave change used to
    // return an empty form.
    const f = form({ wave: 'T1' });
    f.renderForm();
    f.pick('sflcas_1', 4);
    f.pick('wtc_form_2', 2);

    f.setWave('T2');
    f.renderForm();
    assert.equal(f.picked('sflcas_1'), '4');
    assert.equal(f.picked('wtc_form_2'), '2');
});

test('demographics come back when the student taps back to T1', () => {
    // T1 only. Switching away unmounts them, which is correct — but they are
    // held, not thrown away.
    const f = form({ wave: 'T1' });
    f.renderForm();
    f.field('age').value = '15';
    f.field('gender').value = 'female';

    f.setWave('T3');
    f.renderForm();
    assert.equal(f.field('age'), undefined, 'T3 does not ask for demographics');

    f.setWave('T1');
    f.renderForm();
    assert.equal(f.field('age').value, '15');
    assert.equal(f.field('gender').value, 'female');
});

test('a section only the OTHER wave asks is held across the round trip', () => {
    const f = form({ wave: 'T2' });
    f.renderForm();
    assert.ok(f.onScreen('icl_1'), 'T2 asks the cognitive-load section');
    f.pick('icl_1', 6);

    f.setWave('T3');
    f.renderForm();
    assert.ok(!f.onScreen('icl_1'), 'T3 does not');

    f.setWave('T2');
    f.renderForm();
    assert.equal(f.picked('icl_1'), '6');
});

test('the EN/EL toggle keeps them too', () => {
    // The second destructive caller, and the likelier one: a student who
    // switches language to read a question they did not understand used to
    // lose everything above it.
    const f = form({ wave: 'T1', lang: 'el' });
    f.renderForm();
    f.pick('sflcas_3', 5);
    f.renderForm();                 // what applyLang() does
    assert.equal(f.picked('sflcas_3'), '5');
});

test('an unanswered question stays unanswered', () => {
    const f = form({ wave: 'T1' });
    f.renderForm();
    f.pick('sflcas_1', 3);
    f.renderForm();
    assert.equal(f.picked('sflcas_2'), null);
});

test('clearing a demographic really clears it', () => {
    // The stash must not resurrect a value the student deleted. Radios cannot
    // be un-picked in the survey UI; a number field can.
    const f = form({ wave: 'T1' });
    f.renderForm();
    f.field('age').value = '15';
    f.renderForm();
    assert.equal(f.field('age').value, '15');

    f.field('age').value = '';
    f.renderForm();
    assert.equal(f.field('age').value, '', 'a cleared field must stay cleared');
});

test('the locked card does not eat the answers either', () => {
    // renderForm replaces the host on the locked path too, and flushQueue can
    // reach it while a student is part-way through another wave.
    const f = form({ wave: 'T1' });
    f.renderForm();
    f.pick('sflcas_1', 2);

    f.setLocked(true);
    f.renderForm();
    assert.equal(f.dom().fieldsets.length, 0, 'the form is replaced by the lock');

    f.setLocked(false);
    f.renderForm();
    assert.equal(f.picked('sflcas_1'), '2');
});

// ---------------------------------------------------------------------------
// Where the stash MUST stop.
// ---------------------------------------------------------------------------

test('the next student inherits nothing', () => {
    // The bug the fix could have created. One kiosk device, passed along:
    // student B must not open a form pre-filled with student A's answers.
    const f = form({ wave: 'T1' });
    f.renderForm();
    f.pick('sflcas_1', 5);
    f.field('age').value = '16';

    f.clearAnswers();
    f.renderForm();
    assert.equal(f.picked('sflcas_1'), null);
    assert.equal(f.field('age').value, '');
});

test('clearing empties the host FIRST, or the DOM refills the stash', () => {
    // renderForm() reads the live controls back in on its way past, so
    // clearing the stash while the previous student's answers are still on
    // screen would put them straight back.
    const src = slice('    function clearAnswers() {', '\n    /**\n     * Escape a value');
    const iHost = src.indexOf("host.innerHTML = ''");
    const iStash = src.indexOf('delete answerStash');
    assert.ok(iHost !== -1 && iStash !== -1);
    assert.ok(iHost < iStash, 'the host must be emptied before the stash is dropped');
});

test('a submitted response is cleared, so a later wave is not pre-filled', () => {
    // sflcas and wtc repeat at every wave. A stash that outlived a submit
    // would pre-fill T2 with the student's own T1 answers the moment they
    // touched the dropdown — anchoring the instrument the study measures with.
    const at = Q.indexOf('function showDoneCard(queued) {');
    assert.notEqual(at, -1);
    const body = Q.slice(at, Q.indexOf('\n    }', at));
    assert.match(body, /clearAnswers\(\);/);
});

test('and the kiosk hand-over clears it', () => {
    const at = Q.indexOf('function resetForNextStudent() {');
    assert.notEqual(at, -1);
    const body = Q.slice(at, Q.indexOf('\n    }', at));
    assert.match(body, /clearAnswers\(\);/);
    assert.ok(body.indexOf('clearAnswers();') < body.indexOf('renderForm();'),
        'clearing after the re-render would re-stash and restore');
});

// ---------------------------------------------------------------------------
// The pieces the harness cannot show.
// ---------------------------------------------------------------------------

test('renderForm stashes before it writes and restores after', () => {
    const at = Q.indexOf('function renderForm() {');
    const body = Q.slice(at, Q.indexOf('\n    // ── EL/EN toggle', at));
    const iStash = body.indexOf('stashAnswers();');
    const iLocked = body.indexOf("host.innerHTML = '<div class=\"card\"");
    const iWrite = body.indexOf('host.innerHTML = html;');
    const iRestore = body.indexOf('restoreAnswers();');
    assert.ok(iStash !== -1 && iLocked !== -1 && iWrite !== -1 && iRestore !== -1);
    assert.ok(iStash < iLocked, 'the locked card replaces the host too');
    assert.ok(iWrite < iRestore);
});

test('an unmounted control is never read as "cleared"', () => {
    // The whole fix turns on one point: a wave change removes entire sections, and
    // treating absent-from-the-DOM as answered-then-deleted would drop exactly
    // the answers the stash exists to keep.
    const src = slice('    function stashAnswers() {', '\n    /** Put them back');
    assert.match(src, /if \(!el\) return;/);
    assert.match(src, /delete answerStash\[code\];/);
    // The delete is inside the loop over RENDERED fieldsets, so it can only
    // reach a control that is on screen.
    assert.match(src, /querySelectorAll\('#form-host fieldset\[data-code\]'\)/);
});

test('restore refuses a select value that has no matching option', () => {
    // A <select> silently ignores an unknown value, which would leave the
    // placeholder showing while the stash claimed an answer — and collect()
    // would call a question the student answered "missing".
    const src = slice('    function restoreAnswers() {', '\n    /**\n     * Empty the stash');
    assert.match(src, /el\.tagName === 'SELECT'/);
    assert.match(src, /o\.value === String\(v\) && !o\.disabled/);
});
