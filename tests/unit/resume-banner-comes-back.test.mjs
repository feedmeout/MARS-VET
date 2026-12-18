/**
 * The class banner (js/session-resume.js) comes back after "Continue independently"
 * and a same-id re-admission.
 *
 * handleAction() (the banner's own button) clears the linkage record, unsubscribes, hides the banner and
 * also clears _watchedSessionId, because adoptSession() early-returns when the incoming id equals it.
 * Otherwise:
 *
 *   1. the teacher locks the class for a discussion
 *   2. the banner offers "Continue independently" and the student taps it, which is what that button is
 *      for
 *   3. the teacher presses Unlock
 *   4. app.js re-admits the student and calls adoptSession with the SAME id
 *   5. it would return immediately, and there would be no banner for the rest of the lesson
 *
 * The student would be in a live class with no sign of it. Driving the module's own button and its own
 * export (banner up, action taken, same-id re-admission) on the emulator, the banner is present.
 *
 * watchSession stamps _watchedSessionId AFTER the onSnapshot subscription exists, and its catch clears
 * both, so a throw cannot leave the id recorded with no listener behind it (adoptSession would refuse to
 * retry that session forever).
 *
 * The probe must wire its dependencies (wireContext): without it Firebase never loads, watchSession bails
 * at its first line, _watchedSessionId is never set, and the early-return cannot be reached, so a probe
 * that does not wire its dependencies reports a pass for the wrong reason. Hence the isFirestoreLive check
 * in the driver.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, appSource, loadMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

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
    assert.match(appSource(),
        /window\.SessionResume\.adoptSession === 'function'\) \{\s*\n\s*window\.SessionResume\.adoptSession\(\);/);
});

// ── the banner is bilingual ──────────────────────

test('the banner IS bilingual — all five keys are defined', () => {
    // Recorded because the opposite is easy to conclude: a grep for quoted
    // keys misses them, login-i18n.js defines its keys unquoted, and the
    // runtime resolves every one of them to Greek.
    for (const key of ['sessionResumeActive', 'sessionResumeEnded', 'sessionResumePaused',
                       'sessionResumeLeave', 'sessionResumeContinue']) {
        const at = I18N.indexOf(key + ':');
        assert.notEqual(at, -1, key + ' is missing from login-i18n.js');
        const line = I18N.slice(at, I18N.indexOf('\n', at));
        assert.match(line, /en: '/, key + ' has no English');
        assert.match(line, /el: '/, key + ' has no Greek');
    }
});

test('and the module reads them through the shared map', () => {
    // The module's own t, run over MV.i18n.loginT (js/shared/mv-core.js) as
    // the page loads it. This replaced a pin on the text of the lookup when it
    // moved into the shared translator; the resolution it pinned
    // (map[key][lang] ?? map[key].en, else the fallback) is checked by running it.
    const tOf = (globals) => new Function('MV', code(body(SR, '    function t(key, fallback) {')) + '\nreturn t;')(loadMV(globals));
    const map = { sessionResumeLeave: { en: 'Leave', el: 'Αποχώρηση' }, onlyEn: { en: 'English' }, nullEl: { en: 'E', el: null } };
    const greek = tOf({ LoginI18n: { map, getLanguage: () => 'el' } });
    assert.equal(greek('sessionResumeLeave', 'x'), 'Αποχώρηση');
    assert.equal(greek('onlyEn', 'x'), 'English', 'the same resolution app.js and student-progress.html use');
    assert.equal(greek('nullEl', 'x'), 'E');
    assert.equal(greek('nowhere', 'Fallback'), 'Fallback');
    const english = tOf({ LoginI18n: { map, getLanguage: () => 'en' } });
    assert.equal(english('sessionResumeLeave', 'x'), 'Leave');
    const bare = tOf({});
    assert.equal(bare('sessionResumeLeave', 'Leave now'), 'Leave now', 'and an English fallback for a page without the map');
});
