/**
 * The non-Recorder's "watch it fill in live" screen works with a screen reader.
 *
 * 1. THE WHOLE TEMPLATE IS PERCEIVABLE. `_setWritingSurfacesReadOnly` treats the two field types consistently:
 *
 *        inp.readOnly = !!on;      // text fields: still announced
 *        box.disabled = !!on;      // checkboxes: gone from the a11y tree  (not this)
 *
 *    A disabled control leaves the tab order and is typically not announced at all, so a watcher would perceive the text fields and not the boxes. The HTML
 *    `readonly` attribute has NO EFFECT on a checkbox, though, so it would leave a watcher able to tick boxes, producing changes that never reach the team and
 *    are wiped by the Recorder's next broadcast. The checkboxes use aria-disabled (announced, still focusable) plus a delegated guard that blocks the actual
 *    toggle. The test pins both halves, because either alone is a worse bug than disabling.
 *
 * 2. THE LIVE MIRROR IS AUDIBLE. `_applyDraftToReadOnlyForm` assigns values from script, and a scripted value change fires no event a screen reader reports, so
 *    the banner's promise ("the form below updates live as they write") needs a live region to be true.
 *
 * 3. THE BANNER IS ANNOUNCED. It is the only thing that tells a student they are watching instead of writing, so it is not a plain div.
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
const APP = appSource();
const I18N = readFileSync(resolve(repo, 'ar-app', 'js', 'login-i18n.js'), 'utf8');

/**
 * A class method's source, anchored on its DEFINITION — newline, the class
 * body's four-space indent, then the signature. A bare name finds the call
 * site instead.
 */
function method(signature) {
    const at = APP.indexOf('\n    ' + signature);
    assert.notEqual(at, -1, signature + ' not found — renamed?');
    const open = APP.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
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
    assert.equal(depth, 0, signature + ' braces did not balance');
    const src = APP.slice(at, i + 1);
    assert.ok(src.length > 60, signature + ' extracted suspiciously short');
    return src;
}

/** Comments stripped — the fix quotes the code it replaced. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ---------------------------------------------------------------------------
// 1. The checkboxes.
// ---------------------------------------------------------------------------

test('mirrored checkboxes are not removed from the a11y tree', () => {
    // Not `box.disabled = !!on`.
    const src = code(method('_setWritingSurfacesReadOnly(on) {'));
    assert.ok(!/box\.disabled\s*=\s*!!on/.test(src),
        'a disabled control leaves the tab order and is not announced');
    assert.match(src, /box\.disabled\s*=\s*false/);
});

test('they are announced as unavailable instead', () => {
    const src = code(method('_setWritingSurfacesReadOnly(on) {'));
    assert.match(src, /setAttribute\('aria-disabled', on \? 'true' : 'false'\)/);
});

test('and the watcher still cannot actually tick one', () => {
    // The half the audit's own suggestion would have lost: `readOnly` does
    // nothing on a checkbox, so aria-disabled alone would leave the box
    // editable — changes that never reach the team and are overwritten by
    // the next broadcast.
    const guard = code(method('_guardReadOnlyChecks(structured) {'));
    assert.match(guard, /addEventListener\('click'/);
    assert.match(guard, /addEventListener\('keydown'/);
    assert.match(guard, /preventDefault\(\)/);
    assert.match(guard, /aria-disabled'\) === 'true'/);
    assert.ok(!/readOnly/.test(guard));
});

test('the guard blocks Space and nothing else', () => {
    // Trapping every key would undo the fix: Tab and screen-reader
    // navigation are exactly what has to keep working now the box is
    // focusable again.
    const guard = code(method('_guardReadOnlyChecks(structured) {'));
    assert.match(guard, /e\.key === ' ' \|\| e\.key === 'Spacebar'/);
    assert.ok(!/e\.key === 'Tab'/.test(guard));
});

test('the guard is installed once, not per box', () => {
    // The template is re-rendered on every scaffold switch, so per-box
    // listeners would be lost on re-render and stacked on re-entry.
    const guard = code(method('_guardReadOnlyChecks(structured) {'));
    assert.match(guard, /_msReadOnlyGuard/);
    assert.match(guard, /if \(structured\._msReadOnlyGuard\) return;/);
    // Delegated from the container, so it survives the re-render.
    assert.match(guard, /structured\.addEventListener/);
    assert.match(code(method('_setWritingSurfacesReadOnly(on) {')),
        /this\._guardReadOnlyChecks\(structured\)/);
});

test('the text fields are untouched — they were already correct', () => {
    // readOnly on a text input keeps it focusable and announced. Only the
    // checkbox branch differs, and a "consistency" rewrite of both would
    // be a regression.
    assert.match(code(method('_setWritingSurfacesReadOnly(on) {')),
        /inp\.readOnly = !!on/);
    assert.match(code(method('_setWritingSurfacesReadOnly(on) {')),
        /ta\.readOnly = !!on/);
});

// ---------------------------------------------------------------------------
// 2. The silent mirror.
// ---------------------------------------------------------------------------

test('an update to the mirrored form is announced', () => {
    const mirror = code(method('_applyDraftToReadOnlyForm(data) {'));
    assert.match(mirror, /this\._announceWatchUpdate\('form'\)/);
    assert.match(mirror, /this\._announceWatchUpdate\('text'\)/);
});

test('only a REAL change is announced', () => {
    // The Recorder's broadcast repeats. Announcing every arrival would talk
    // over a student who is reading the form.
    const mirror = code(method('_applyDraftToReadOnlyForm(data) {'));
    assert.match(mirror, /let changed = false;/);
    assert.match(mirror, /if \(inp\.value !== v\) \{ inp\.value = v; changed = true; \}/);
    assert.match(mirror, /if \(box\.checked !== next\) \{ box\.checked = next; changed = true; \}/);
    assert.match(mirror, /if \(changed\) this\._announceWatchUpdate\('form'\);/);
});

test('the announcement is a status region, not the form itself', () => {
    // Wrapping the whole form in aria-live would re-read every field on
    // every keystroke the Recorder makes — noise a watcher cannot escape.
    const ann = code(method('_announceWatchUpdate(kind) {'));
    assert.match(ann, /setAttribute\('role', 'status'\)/);
    assert.match(ann, /setAttribute\('aria-live', 'polite'\)/);
    assert.match(ann, /setAttribute\('aria-atomic', 'true'\)/);
    assert.match(ann, /left:-9999px/, 'it is for screen readers only');
});

test('it is debounced', () => {
    // A Recorder typing produces a broadcast per keystroke.
    const ann = code(method('_announceWatchUpdate(kind) {'));
    assert.match(ann, /clearTimeout\(this\._watchAnnounceTimer\)/);
    assert.match(ann, /this\._watchAnnounceTimer = setTimeout\(/);
    const ms = Number((ann.match(/\}, (\d+)\);/) || [])[1]);
    assert.ok(ms >= 1000 && ms <= 5000, `${ms}ms is not a sensible debounce`);
});

test('the region is created once and reused', () => {
    const ann = code(method('_announceWatchUpdate(kind) {'));
    assert.match(ann, /getElementById\('writing-watch-live'\)/);
    assert.match(ann, /if \(!live\) \{/);
});

test('a repeat of the same message is still announced', () => {
    // Most screen readers ignore a live region set to the text it already
    // holds, so two identical updates in a row would be one announcement.
    const ann = code(method('_announceWatchUpdate(kind) {'));
    assert.match(ann, /live\.textContent === msg/);
});

// ---------------------------------------------------------------------------
// 3. The banner.
// ---------------------------------------------------------------------------

test('the watch-mode banner is announced when it appears', () => {
    const at = APP.indexOf("banner.id = 'writing-role-gate'");
    assert.notEqual(at, -1, 'the banner must still exist');
    const near = APP.slice(at, at + 600);
    assert.match(near, /banner\.setAttribute\('role', 'status'\)/);
});

// ---------------------------------------------------------------------------
// Copy.
// ---------------------------------------------------------------------------

test('both announcements exist in English and Greek', () => {
    for (const key of ['watch.live.form', 'watch.live.text']) {
        const at = I18N.indexOf(`'${key}':`);
        assert.notEqual(at, -1, key + ' must be defined');
        const entry = I18N.slice(at, at + 300);
        assert.match(entry, /en: '/, key + ' needs English');
        assert.match(entry, /el: '/, key + ' needs Greek');
        assert.match(entry, /[Ͱ-Ͽ]/, key + "'s Greek must be real Greek");
    }
});

test('the English fallbacks in app.js match the keys', () => {
    // The fallback is what renders if the i18n module fails to load, and it
    // is what the next reader sees. A stale one is how the two drift.
    const ann = method('_announceWatchUpdate(kind) {');
    for (const key of ['watch.live.form', 'watch.live.text']) {
        const en = (I18N.slice(I18N.indexOf(`'${key}':`)).match(/en: '((?:[^'\\]|\\.)*)'/) || [])[1];
        assert.ok(en, key + ' has no English');
        assert.ok(ann.includes(`window.i18nT('${key}', '${en}')`),
            `${key}'s fallback in app.js differs from its key`);
    }
});

test('the announcement names whoever writes, as the banner above it does', () => {
    // Found 25 Dec 2026: with the seat passed to the Critic, the Recorder's own phone
    // said "The Critic is writing" and then announced "Your Recorder updated the form".
    // Fails without the change.
    const say = (holder, language, kind) => {
        const live = { textContent: '' };
        const greek = (k) => I18N.slice(I18N.indexOf(`'${k}':`)).match(/el: '((?:[^'\\]|\\.)*)'/)[1];
        const app = new Function('window', 'document', 'setTimeout', 'clearTimeout', 'return {'
            + [method('_announceWatchUpdate(kind) {'), method('_roleLabel(role) {')].join(',') + '};')(
            { i18nT: (k, f) => (language === 'el' ? greek(k) : f) }, { getElementById: () => live }, (fn) => fn(), () => {});
        app.currentLanguage = language;
        app._seatHolder = () => holder;
        app._announceWatchUpdate(kind);
        return live.textContent;
    };
    assert.equal(say('critic', 'en', 'form'), 'The Critic updated the form.');
    assert.equal(say('critic', 'el', 'form'), 'Ο Κριτικός ενημέρωσε τη φόρμα.');
    assert.equal(say('recorder', 'el', 'text'), 'Ο Καταγραφέας ενημέρωσε την απάντηση.');
    assert.equal(say(null, 'en', 'text'), 'The Recorder updated the response.');
});

test('the way out of watch mode needs no tap', () => {
    // A watcher with no Recorder must still end up writing. The banner carries
    // no takeover link: the Recorder's seat passes by itself (js/recorder-seat.js) and the gate follows it, so the
    // banner says who writes and nothing asks the watcher to act.
    const at = APP.indexOf("banner.id = 'writing-role-gate'");
    const near = APP.slice(at, at + 1600);
    assert.doesNotMatch(near, /_unlockWriting\(\)|<button/);
    assert.match(APP, /document\.addEventListener\('recorder-seat-changed', \(\) => \{[\s\S]{0,200}this\._applyWritingRoleGate\(\)/);
});
