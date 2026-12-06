/**
 * One tap brought the previous NPC's line back over an instant message.
 *
 * The fix gave showInstantMessage the same _cancelTyping() displayDialogue has,
 * because a surviving typewriter chain overwrote the new message on its next
 * 25ms tick. That stopped the timers. It did not stop the STATE:
 *
 *     isTyping        still true
 *     _fullText       still the abandoned message
 *     _pendingOptions still that message's reply options
 *
 * A tap on the dialogue text is wired to skipTyping(), whose only test is
 * `if (!this.isTyping) return;`. So after an instant message the first tap
 * called _finishTyping(), which writes `this._fullText` back into the element
 * and schedules `this._pendingOptions`.
 *
 * Measured in a browser on scene-viewer.html, before the fix: the instant
 * message rendered, then one click on the text replaced it with the previous
 * NPC's sentence and rendered that message's two reply buttons underneath.
 * The student is reading a line nobody said and answering a question that is
 * no longer on screen. Both messages here are authored dialogue, so it is not
 * a cosmetic flicker — it is the wrong content, persistently.
 *
 * The path is ordinary: showInstantMessage is what a REVISIT to a location
 * plays (the follow-up greeting), and revisiting is normal AR movement. The
 * tap-to-skip affordance exists because the typewriter is slow, so students
 * tap it by habit.
 *
 * BEHAVIOURAL: the real _cancelTyping, _finishTyping and skipTyping are lifted
 * and run against a stub element.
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
const DLG = readFileSync(resolve(repo, 'ar-app/js/dialogue-system.js'), 'utf8');

function method(sig) {
    const at = DLG.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    let depth = 0, i = DLG.indexOf('{', at), inStr = null, inLine = false, inBlock = false;
    for (; i < DLG.length; i++) {
        const c = DLG[i], n = DLG[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return DLG.slice(at, i + 1).trim();
}

const LONG = 'the previous NPC was still saying this';
const INSTANT = 'the follow-up greeting';

/**
 * A dialogue panel carrying the four real methods, mid-typewriter, with reply
 * options queued behind the message being typed. Everything the lifted code
 * touches is stubbed; nothing about the decision under test is paraphrased.
 */
function panel() {
    const src = ['_cancelTyping() {', '_finishTyping() {', 'skipTyping() {',
                 'showInstantMessage(text) {']
        .map(method).join(',\n');
    const timers = [];
    const ctx = {
        console: { warn() {}, log() {} },
        setTimeout: (fn) => { timers.push(fn); return timers.length; },
        clearTimeout: () => {},
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var obj = { ' + src + ' };', ctx);

    const el = { textContent: '' };
    Object.assign(ctx.obj, {
        textElement: el,
        optionsElement: { children: [] },
        // Mid-animation, exactly as displayDialogue leaves it.
        isTyping: true,
        _fullText: LONG,
        _pendingOptions: [{ text: 'stale reply A' }, { text: 'stale reply B' }],
        _typingTimeoutId: 7,
        _optionsTimeoutId: null,
        shownOptions: null,
        clearOptions() {},
        showOptions(o) { this.shownOptions = o; },
        _showContinueAffordance() { this.shownOptions = 'continue'; },
    });
    return { obj: ctx.obj, el, flush: () => timers.forEach((f) => f()) };
}

// ── the finding ──────────────────────────────────────────────────────────────

test('a tap after an instant message does not restore the old line', () => {
    const p = panel();
    p.obj.showInstantMessage(INSTANT);
    assert.equal(p.el.textContent, INSTANT, 'precondition: the message rendered');

    p.obj.skipTyping();                     // one tap on the dialogue text
    assert.equal(p.el.textContent, INSTANT,
        'the abandoned message came back over the top of it');
});

test('nor brings its reply options with it', () => {
    const p = panel();
    p.obj.showInstantMessage(INSTANT);
    p.obj.skipTyping();
    p.flush();                              // whatever _finishTyping scheduled
    assert.equal(p.obj.shownOptions, 'continue',
        'an instant message offers Continue, never the previous message\'s replies');
});

test('cancelling clears the state it is cancelling', () => {
    const p = panel();
    p.obj._cancelTyping();
    assert.equal(p.obj.isTyping, false);
    assert.equal(p.obj._fullText, null);
    assert.equal(p.obj._pendingOptions, null);
    assert.equal(p.obj._typingTimeoutId, null, 'and still clears the timers');
});

// ── and the affordance still works when it should ────────────────────────────

test('a tap DURING a real typewriter still completes it', () => {
    // The whole point of skipTyping. Breaking the skip to fix the above would
    // trade one wrong line for a message the student cannot hurry.
    const p = panel();
    p.el.textContent = 'the previous NP';   // part-way through
    p.obj.skipTyping();
    assert.equal(p.el.textContent, LONG, 'the full message, at once');
    p.flush();
    assert.deepEqual(p.obj.shownOptions, [{ text: 'stale reply A' }, { text: 'stale reply B' }],
        'with its own options, which are not stale in this path');
});

test('and a tap with nothing typing does nothing at all', () => {
    const p = panel();
    p.obj.isTyping = false;
    p.el.textContent = INSTANT;
    p.obj.skipTyping();
    assert.equal(p.el.textContent, INSTANT);
});

// ── the premise ──────────────────────────────────────────────────────────────

test('the tap is really wired to skipTyping, and skipTyping to isTyping', () => {
    // If either changes, the tap stops being the reachable path and the test
    // should be reread rather than trusted.
    assert.match(DLG, /this\.textElement\.addEventListener\('click', \(\) => this\.skipTyping\(\)\)/);
    assert.match(method('skipTyping() {'), /if \(!this\.isTyping\) return;/);
});

test('displayDialogue still re-arms everything cancel now clears', () => {
    // The one caller that legitimately depends on the state surviving the
    // call — it sets all three immediately afterwards.
    const body = method('displayDialogue(text, options = null) {');
    const cancel = body.indexOf('this._cancelTyping();');
    assert.notEqual(cancel, -1);
    const after = body.slice(cancel);
    assert.match(after, /this\._fullText = text;/);
    assert.match(after, /this\._pendingOptions = options \|\| null;/);
    assert.match(after, /this\.isTyping = true;/);
});
