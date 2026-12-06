/**
 * The class banner disappeared for good; of three suspected defects in
 * the module, only one was real.
 *
 * js/session-resume.js had ZERO test references — one of three such modules
 * left, and the only one in the live-lesson path.
 *
 * ── The defect ──────────────────────────────────────────────────────────────
 *
 * handleAction() (the banner's own button) cleared the linkage record,
 * unsubscribed and hid the banner — but left _watchedSessionId set.
 * adoptSession() early-returns when the incoming id equals it. So:
 *
 *   1. the teacher locks the class for a discussion
 *   2. the banner offers "Continue independently" and the student taps it,
 *      which is exactly what that button is for
 *   3. the teacher presses Unlock
 *   4. app.js re-admits the student and calls adoptSession with the SAME id
 *   5. it returns immediately, and there is no banner for the rest of the
 *      lesson
 *
 * The student is in a live class with no sign of it — the mirror of
 * what the fix corrected: there the banner announced the class had ended above a
 * running clock; here it announces nothing at all.
 *
 * MEASURED against the emulator, driving the module's own button and its own
 * export — banner up, action taken, same-id re-admission:
 *
 *              before   after
 *   banner     absent   present
 *
 * watchSession had the same wedge by another route: it stamped
 * _watchedSessionId BEFORE onSnapshot, so a throw left the id recorded with no
 * listener behind it and adoptSession refused to retry that session forever.
 * The stamp now happens after the subscription exists, and the catch clears
 * both.
 *
 * ── Two findings that did NOT survive, recorded so nobody re-raises them ────
 *
 * "The banner is English-only." FALSE. All four i18n keys exist and resolve to
 * Greek ("Στην τάξη:", "Η συνεδρία τάξης σας έχει λήξει.", "Έξοδος",
 * "Συνέχιση ανεξάρτητα"). A grep for quoted keys misses them because
 * login-i18n.js defines them unquoted.
 *
 * And the first two runs of the probe reported the defect as ALREADY FIXED —
 * because they imported the emulator harness without calling wireContext, so
 * Firebase never loaded, watchSession bailed at its first line,
 * _watchedSessionId was never set, and the early-return could not be reached.
 * A probe that does not wire its dependencies reports a pass for the wrong
 * reason. Hence the isFirestoreLive check in the driver.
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

const SR = read('ar-app/js/session-resume.js');
const I18N = read('ar-app/js/login-i18n.js');

/** A function body, brace-matched from its signature. */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(at, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/** Strip comments — the test file's prose quotes the code under test. */
function code(s) {
    return s.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

// ── the fix ─────────────────────────────────────────────────────────────────

test('the action releases the watched session id', () => {
    const fn = code(body(SR, '    function handleAction() {'));
    assert.match(fn, /_watchedSessionId = null;/,
        'without this, re-admission to the same session is a no-op forever');
    // It must still do the other three things.
    assert.match(fn, /clearActive\(\);/);
    assert.match(fn, /_unsubSnapshot\(\);/);
    assert.match(fn, /hideBanner\(\);/);
});

test('the id is claimed only once a subscription exists', () => {
    const fn = code(body(SR, '    function watchSession(state) {'));
    const iSub = fn.indexOf('ref.onSnapshot(');
    const iStamp = fn.indexOf('_watchedSessionId = state.sessionId;');
    assert.notEqual(iSub, -1);
    assert.notEqual(iStamp, -1, 'the stamp is gone — adoptSession can no longer dedupe');
    assert.ok(iSub < iStamp,
        'stamping before onSnapshot leaves the id set when it throws');
});

test('and a failed attach clears both, rather than wedging', () => {
    const fn = code(body(SR, '    function watchSession(state) {'));
    const at = fn.indexOf('} catch (err) {');
    assert.notEqual(at, -1);
    const cat = fn.slice(at);
    assert.match(cat, /_watchedSessionId = null;/);
    assert.match(cat, /_unsubSnapshot = null;/);
});

test('adoptSession still dedupes — the guard is the point of the id', () => {
    // Removing the early-return would also "fix" the banner, by resubscribing
    // on every session snapshot. That is not the fix.
    const fn = code(body(SR, '    function adoptSession() {'));
    assert.match(fn, /next\.sessionId === _watchedSessionId\) return;/);
});

// ── the premise, so the reasoning stays checkable ───────────────────────────

test('app.js still calls adoptSession on admission', () => {
    // If the call goes, the banner stops being re-pointed at all and the
    // whole area needs re-reading.
    assert.match(read('ar-app/app.js'),
        /window\.SessionResume\.adoptSession === 'function'\) \{\s*\n\s*window\.SessionResume\.adoptSession\(\);/);
});

// ── the refuted finding, pinned so it is not re-raised ──────────────────────

test('the banner IS bilingual — all four keys are defined', () => {
    // Recorded because the opposite is easy to conclude: a grep for quoted
    // keys misses them, login-i18n.js defines its keys unquoted, and the
    // runtime resolves every one of them to Greek.
    for (const key of ['sessionResumeActive', 'sessionResumeEnded',
                       'sessionResumeLeave', 'sessionResumeContinue']) {
        const at = I18N.indexOf(key + ':');
        assert.notEqual(at, -1, key + ' is missing from login-i18n.js');
        const line = I18N.slice(at, I18N.indexOf('\n', at));
        assert.match(line, /en: '/, key + ' has no English');
        assert.match(line, /el: '/, key + ' has no Greek');
    }
});

test('and the module reads them through the shared map', () => {
    const fn = code(body(SR, '    function t(key, fallback) {'));
    assert.match(fn, /window\.LoginI18n\.map\[key\]\[lang\] \?\? window\.LoginI18n\.map\[key\]\.en/,
        'the same resolution app.js and student-progress.html use');
    assert.match(fn, /return fallback;/, 'and an English fallback for a page without the map');
});
