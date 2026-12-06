/**
 * All four session controls reported success whatever the write did.
 *
 * Start / Lock / Unlock / End had the identical shape: swallow the Firestore
 * error into a console.error, then announce success unconditionally. Two
 * distinct failures hid behind that:
 *
 *   rejected (rules, quota)  the catch fired, the teacher was told it worked,
 *                            and the classSessions doc still held the OLD state
 *   offline                  a Firestore write promise settles on server ack,
 *                            so `await` never returned at all and no message
 *                            appeared either way (the mechanism)
 *
 * What the teacher was told, against what was true:
 *
 *   Lock    "Students can no longer submit"   they still could
 *   Unlock  "Students can submit again"       still frozen
 *   Start   "Students join automatically"     no doc existed, nobody could join
 *   End     "Session ended"                   doc still ACTIVE — and because
 *           End also cleared currentSession and localStorage, the hub lost its
 *           only handle to that session. An orphan kept admitting students with
 *           no way to stop it from the hub's controls.
 *
 * End is the one that could not be recovered from, so the ordering matters as
 * much as the message: confirm the write BEFORE letting go of the handle.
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
const HUB = read('ar-app/hub.html');
const I18N = read('ar-app/js/hub-i18n.js');

// Brace-matched, skipping strings and comments.
function extractFunction(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — renamed?`);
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
    const body = src.slice(start, i + 1);
    assert.ok(body.length > 100, `extracted ${signature} is suspiciously short`);
    return body;
}

const CONTROLS = {
    start: extractFunction(HUB, 'async function startClassSession(opts)'),
    lock: extractFunction(HUB, 'async function lockClassSession(opts)'),
    unlock: extractFunction(HUB, 'async function unlockClassSession()'),
    end: extractFunction(HUB, 'async function endClassSession()'),
};

// Comment-stripped, so a scan for "the old shape is gone" cannot match the
// fix's own explanation of it.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test('every control now checks whether the write landed', () => {
    for (const [name, body] of Object.entries(CONTROLS)) {
        assert.match(code(body), /_sessionWrite\(/,
            `${name} must route its write through the bounded helper`);
    }
});

test('the bounded helper reports rather than assumes', () => {
    const helper = extractFunction(HUB, 'async function _sessionWrite(run)');
    assert.match(helper, /await hubWithTimeout\(run\(\), HUB_SAVE_TIMEOUT_MS\)/,
        'an offline write must not hang forever — the hubWithTimeout mechanism');
    assert.match(helper, /return true;/);
    assert.match(helper, /return false;/);
    assert.match(helper, /if \(!db\) return false;/,
        'with no cloud configured, local-only is the honest answer');
});

test('no control still swallows its write into a bare console.error', () => {
    // The shape that shipped. Scanned over code only.
    for (const [name, body] of Object.entries(CONTROLS)) {
        assert.ok(!/catch \(error\) \{\s*console\.error\('Error updating session in Firebase:', error\);\s*\}/
            .test(code(body)), `${name} still swallows the failure`);
    }
});

test('Lock does not claim students are locked out when they are not', () => {
    const body = code(CONTROLS.lock);
    const writeAt = body.indexOf('_sessionWrite(');
    const stateAt = body.indexOf('currentSession.state = SESSION_STATES.LOCKED');
    assert.ok(writeAt !== -1 && stateAt !== -1);
    assert.ok(writeAt < stateAt,
        'the server must confirm before local state says LOCKED');
    assert.match(body, /if \(!ok\) \{[\s\S]{0,400}hub\.mc\.session\.lockFailed[\s\S]{0,400}return;/,
        'a failed lock must say so and stop');
});

test('a failed Lock leaves the auto-lock timer armed', () => {
    // Subtle, and it matters: the auto-lock is what still ends the class on
    // time. Clearing it after a lock that did not take would remove the only
    // remaining mechanism.
    const body = code(CONTROLS.lock);
    const failAt = body.indexOf('lockFailed');
    const timerAt = body.indexOf('clearTimeout(sessionAutoLockTimer)');
    assert.ok(failAt !== -1 && timerAt !== -1);
    assert.ok(failAt < timerAt, 'the early return must precede the timer clear');
});

test('Unlock does not claim students can submit when they still cannot', () => {
    const body = code(CONTROLS.unlock);
    const writeAt = body.indexOf('_sessionWrite(');
    const stateAt = body.indexOf('currentSession.state = SESSION_STATES.ACTIVE');
    assert.ok(writeAt < stateAt, 'confirm, then adopt');
    assert.match(body, /hub\.mc\.session\.unlockFailed/);
});

test('End confirms the write BEFORE dropping its own handle', () => {
    // The unrecoverable one. Clearing localStorage and currentSession first
    // meant a rejected End left a live session nothing could reach.
    const body = code(CONTROLS.end);
    const writeAt = body.indexOf('_sessionWrite(');
    const clearLocal = body.indexOf("localStorage.removeItem('marsvet-active-session')");
    const clearRef = body.indexOf('currentSession = null');
    assert.ok(writeAt !== -1 && clearLocal !== -1 && clearRef !== -1);
    assert.ok(writeAt < clearLocal, 'the handle must survive a failed End');
    assert.ok(writeAt < clearRef);
    assert.match(body, /if \(!ok\) \{[\s\S]{0,400}hub\.mc\.session\.endFailed[\s\S]{0,400}return;/);
});

test('a failed End keeps the session reachable for a retry', () => {
    // The property that makes the fix a fix: the early return happens while
    // currentSession is still set, so pressing End again works.
    const body = code(CONTROLS.end);
    const failReturn = body.indexOf('endFailed');
    const clearLocal = body.indexOf("localStorage.removeItem('marsvet-active-session')");
    assert.ok(failReturn < clearLocal,
        'End must bail out before it forgets the session');
});

test('Start does not tell the teacher students can join when no doc exists', () => {
    const body = code(CONTROLS.start);
    assert.match(body, /const published = await _sessionWrite\(/);
    assert.match(body, /if \(published\) \{[\s\S]{0,300}hub\.mc\.session\.started/,
        'the success message must be gated');
    assert.match(body, /hub\.mc\.session\.startUnconfirmed/,
        'and the failure must have its own message');
});

test('Start keeps the local record even when publishing failed', () => {
    // Deliberate, and the opposite of what Lock/Unlock/End do. On a TIMEOUT
    // the write may still land; dropping the record would leave a live session
    // on the server that the hub has no handle to end. Keeping it means End
    // still works, and the message is what tells the teacher the truth.
    const body = code(CONTROLS.start);
    const writeAt = body.indexOf('const published = await _sessionWrite(');
    const saveAt = body.indexOf("localStorage.setItem('marsvet-active-session'");
    assert.ok(writeAt !== -1 && saveAt !== -1);
    assert.ok(writeAt < saveAt);
    // And it is NOT inside a success branch.
    const between = body.slice(writeAt, saveAt);
    assert.ok(!/if \(published\)/.test(between),
        'the local record must be kept unconditionally, so End retains a handle');
});

test('each failure message names what the CLASS can do right now', () => {
    // Not "the write failed" — a teacher mid-lesson needs to know whether
    // their students can submit, and what to press.
    const cases = [
        ['hub.mc.session.startUnconfirmed', /cannot join/i, /press Start again/i],
        ['hub.mc.session.lockFailed', /can still submit/i, /try again/i],
        ['hub.mc.session.unlockFailed', /still cannot submit/i, /try again/i],
        ['hub.mc.session.endFailed', /can still join and submit/i, /press End again/i],
    ];
    for (const [key, state, action] of cases) {
        const at = I18N.indexOf(`'${key}':`);
        assert.notEqual(at, -1, `${key} must be defined`);
        const entry = I18N.slice(at, at + 900);
        assert.match(entry, state, `${key} must say what students can do`);
        assert.match(entry, action, `${key} must say what to press`);
    }
});

test('every new message exists in Greek', () => {
    // The hub is used by Greek teachers, and the Greek table was full of
    // keys referenced but never defined.
    for (const key of ['hub.mc.session.startUnconfirmed', 'hub.mc.session.lockFailed',
                       'hub.mc.session.unlockFailed', 'hub.mc.session.endFailed']) {
        const at = I18N.indexOf(`'${key}':`);
        const entry = I18N.slice(at, at + 900);
        assert.match(entry, /en: '/, `${key} needs English`);
        assert.match(entry, /el: '/, `${key} needs Greek`);
        assert.match(entry, /el: '[^']*[Ͱ-Ͽ]/, `${key}'s Greek must be Greek`);
    }
});

test('the success messages are unchanged for the paths that succeed', () => {
    // A teacher whose controls work must see exactly what they saw before.
    assert.match(CONTROLS.lock, /Session locked! Students can no longer submit\./);
    assert.match(CONTROLS.unlock, /Session unlocked! Students can submit again\./);
    assert.match(CONTROLS.end, /Session ended\. Final submissions recorded\./);
    assert.match(CONTROLS.start, /hub\.mc\.session\.started/);
});

test('the confirm prompts still gate the destructive controls', () => {
    // Lock and End ask first. Reordering the write must not have moved the
    // write ahead of the confirmation.
    for (const name of ['lock', 'end']) {
        const body = code(CONTROLS[name]);
        const confirmAt = body.indexOf('mvConfirm(');
        const writeAt = body.indexOf('_sessionWrite(');
        assert.notEqual(confirmAt, -1, `${name} must still confirm`);
        assert.ok(confirmAt < writeAt, `${name} must confirm before it writes`);
    }
});
