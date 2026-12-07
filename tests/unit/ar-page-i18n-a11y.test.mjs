/**
 * The AR screen was announced in the wrong language for six weeks.
 *
 * 1.  <html lang> WAS NEVER RE-STAMPED ON scene-viewer.html.
 *     The page ships `<html lang="en">`, fully supports Greek (its own
 *     UI_STRINGS.el), and is entered from app.js with `?lang=el`. Nothing ever
 *     updated the declared language — not applyChromeLang at boot, not
 *     toggleLanguage. It loads neither login-i18n.js nor hub-i18n.js (it owns
 *     its own t()), and those are the only two files in the repo that touch
 *     documentElement.lang; login-i18n's own comment records the same bug
 *     being fixed on the pages that DO load it.
 *
 *     So a Greek AR session declared English while rendering Greek: location
 *     titles, the aria-live findings band, NPC dialogue, decision options,
 *     vocabulary. A screen reader applies English phoneme rules to Greek text
 *     — unintelligible output or silent skips — across the AR arm's primary
 *     screen for the whole intervention. It also stamped `language: 'en'` on
 *     every error report raised from that page, constant across the study.
 *
 * 2.  TEN HARDCODED ENGLISH aria-labels ON THE SAME PAGE.
 *     Several announce English over already-localised Greek text: the back
 *     button reads "← Πίσω" and said "Go back"; the findings-band back button
 *     shows the Greek clue label and said "Back to clues". Under WCAG 2.5.3
 *     (Label in Name) that also breaks voice control — speaking the visible
 *     Greek label will not activate the control. The glyph-only zoom trio had
 *     no Greek name at all, and the language toggle had no accessible name
 *     beyond the bare string "EN".
 *
 * 3.  THE SAME DEFECT ON index.html's TWO MOST-USED BUTTONS.
 *     One <nav>, two conventions: prev/next carried data-i18n-aria-label, AR
 *     View and Writing Task did not. aria-label wins over content, so a Greek
 *     student heard two English labels sandwiched between two Greek ones — on
 *     the buttons that drive every single lesson.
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
const VIEWER = read('ar-app/scene-viewer.html');
const INDEX = read('ar-app/index.html');
const I18N = read('ar-app/js/login-i18n.js');

const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** Balanced-brace body of a named function declaration. */
function fnBody(src, name) {
    const at = src.indexOf('function ' + name + '(');
    assert.ok(at > 0, name + ' not found');
    const open = src.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(open + 1, i); }
    }
    throw new Error(name + ' braces unbalanced');
}

// ---------------------------------------------------------------------------
// The declared document language.
// ---------------------------------------------------------------------------

test('the AR page declares the language it is actually rendering', () => {
    const body = fnBody(code(VIEWER), 'applyChromeLang');
    assert.match(body, /document\.documentElement\.lang = \(currentLang === 'el'\) \? 'el' : 'en';/);
});

test('it is normalised, not assigned raw', () => {
    // ?lang= is unvalidated on scene-viewer.html (no allowlist at parse time)
    // and t() falls back to EN for anything that is not 'el'. Assigning the raw
    // value would declare lang="fr" on a page rendering English.
    const body = fnBody(code(VIEWER), 'applyChromeLang');
    assert.ok(!/documentElement\.lang = currentLang/.test(body),
        'the raw parameter must not reach the attribute');
});

test('both entry points reach it — boot and the toggle', () => {
    // One line in one function covers page entry, deep links, refresh (which
    // re-reads ?lang= / marsvet_language) and mid-scene toggles, with no new
    // call site to keep in step.
    const body = code(VIEWER);
    assert.match(body, /applyChromeLang\(\);/);
    assert.ok((body.match(/applyChromeLang\(\)/g) || []).length >= 3,
        'defined plus at least the boot and toggle calls');
    const toggle = body.indexOf('window.toggleLanguage');
    assert.ok(toggle > 0);
    assert.match(body.slice(toggle, toggle + 2500), /applyChromeLang\(\)/);
});

// ---------------------------------------------------------------------------
// The accessible names.
// ---------------------------------------------------------------------------

test('the AR page has Greek names for every control it labels', () => {
    const body = code(VIEWER);
    // a11yMinimize went with Decide's "−" (owner's test of 7 Dec 2026,
    // second round: Decide is a page, closed by the header's ← Back).
    for (const key of ['a11yClose', 'a11yZoomIn', 'a11yZoomOut',
                       'a11yZoomReset']) {
        const en = body.indexOf('en: {');
        const el = body.indexOf('el: {', en);
        assert.ok(body.indexOf(key, en) > 0 && body.indexOf(key, en) < el,
            key + ' missing from UI_STRINGS.en');
        assert.ok(body.indexOf(key, el) > el, key + ' missing from UI_STRINGS.el');
    }
});

test('the back button no longer says one thing and shows another', () => {
    // It renders "← Πίσω" via t('back'); its aria-label said "Go back".
    const body = fnBody(code(VIEWER), 'applyChromeLang');
    assert.match(body, /aria\('back-btn', t\('back'\)\);/);
    assert.match(body, /aria\('fd-back', t\('findClues'\)\);/);
});

test('the glyph-only zoom buttons localise their tooltip too', () => {
    // With no visible text the aria-label is the only name — and because the
    // buttons are glyph-only their `title` is a VISIBLE tooltip, so leaving it
    // English would show English chrome on a Greek page.
    const body = fnBody(code(VIEWER), 'applyChromeLang');
    assert.match(body, /aria\('zoom-in', t\('a11yZoomIn'\)\);/);
    assert.match(body, /aria\('zoom-out', t\('a11yZoomOut'\)\);/);
    assert.match(body, /aria\('zoom-reset', t\('a11yZoomReset'\)\);/);
    assert.match(body, /\['zoom-in', 'zoom-out', 'zoom-reset'\]\.forEach/);
    assert.match(body, /el\.title = el\.getAttribute\('aria-label'\) \|\| '';/);
});

test('every dismiss button is named Close, in the page\'s language', () => {
    // They were told apart by their onclick (Close or Minimize), never by
    // the current title or label, which applyChromeLang rewrites on every
    // toggle. Since Decide's "−" went (owner's test of 7 Dec 2026, second
    // round) all of them close, so all of them say so.
    const body = fnBody(code(VIEWER), 'applyChromeLang');
    assert.match(body, /querySelectorAll\('\.dialogue-close'\),\s*function \(b\) \{ b\.setAttribute\('aria-label', t\('a11yClose'\)\); \}/);
    assert.ok(!/b\.title === 'Minimize'|a11yMinimize/.test(body), 'no label-based discriminator, no Minimize');
    assert.ok(!/onclick="minimizeDecision\(\)"/.test(VIEWER), 'no "−" left to name');
});

test('the language toggle says what it does', () => {
    // Its accessible name used to be the bare string "EN", which does not say
    // whether it reports the current language or the destination. Since
    // 2 Dec 2026 it is the «ΕΛ | EN» switch of every student page: each
    // option names its language in that language, and the one in use is
    // marked (js/lang-switch.js paint).
    const body = fnBody(code(VIEWER), 'applyChromeLang');
    assert.match(body, /window\.MarsvetLangSwitch\.paint\(currentLang\)/);
    assert.match(VIEWER, /data-lang="el" lang="el" aria-label="Ελληνικά"[^>]*>ΕΛ<\/button>/);
    assert.match(VIEWER, /data-lang="en" lang="en" aria-label="English"[^>]*>EN<\/button>/);
    assert.ok(!/>EL</.test(VIEWER), 'no Latin "EL" anywhere on the AR page');
});

test('the findings band is labelled BY its localised heading', () => {
    // No new string and no JS: #fd-eyebrow is already set to t('findH') at
    // render time, so pointing at it makes the region name follow the language.
    assert.match(VIEWER, /<section id="inspection-findings" aria-labelledby="fd-eyebrow">/);
    assert.match(VIEWER, /els\.eyebrow\.textContent = t\('findH'\)/);
});

// ---------------------------------------------------------------------------
// The student shell's nav.
// ---------------------------------------------------------------------------

test('every button in the AR nav uses one convention', () => {
    const nav = INDEX.slice(INDEX.indexOf('<nav class="ar-navigation"'),
                            INDEX.indexOf('</nav>', INDEX.indexOf('<nav class="ar-navigation"')));
    const buttons = nav.match(/<button[^>]*>/g) || [];
    // Writing task, previous, next: since 7 Dec 2026 the scene doorway is
    // the station page's one AR View button, so the nav has no second one.
    assert.equal(buttons.length, 3, 'writing task, prev, next');
    for (const b of buttons) {
        assert.match(b, /data-i18n-aria-label="/,
            'aria-label wins over content, so an unlocalised one is heard: ' + b.slice(0, 70));
    }
});

test('the help button announces what it shows', () => {
    const at = INDEX.indexOf('id="student-help-btn"');
    assert.ok(at > 0);
    assert.match(INDEX.slice(at, at + 320), /data-i18n-aria-label="a11y\.needHelp"/);
});

test('the three new keys are registered and bilingual', () => {
    for (const key of ['a11y.arView', 'a11y.writingTask', 'a11y.needHelp']) {
        const at = I18N.indexOf("'" + key + "'");
        assert.ok(at > 0, key + ' registered');
        const entry = I18N.slice(at, at + 300);
        assert.match(entry, /en: '[^']+'/);
        assert.match(entry, /el: '[^']*[Ͱ-Ͽ][^']*'/);
    }
});

test('the spoken Greek label matches the visible Greek label', () => {
    // The point of the finding: a voice-control user must be able to activate
    // a control by saying what is on screen. ar.nav.writingTask renders
    // "Εργασία γραφής" (the writing screen's own title since 2 Dec 2026; it
    // read "Άσκηση γραφής" on the button), so the aria-label has to use the
    // same words.
    const visible = I18N.slice(I18N.indexOf("'ar.nav.writingTask'"), I18N.indexOf("'ar.nav.writingTask'") + 200);
    assert.match(visible, /Εργασία γραφής/);
    const spoken = I18N.slice(I18N.indexOf("'a11y.writingTask'"), I18N.indexOf("'a11y.writingTask'") + 200);
    assert.match(spoken, /εργασίας γραφής/,
        'the spoken label must reuse the visible label\'s vocabulary');
});

test('the declarative applier is the single source of truth', () => {
    // setLanguage() runs applyLoginLanguage BEFORE dispatching
    // marsvet-language-changed, so the attribute is already rewritten when any
    // listener fires. A second imperative setter would be a competing writer.
    const body = code(I18N);
    assert.match(body, /data-i18n-aria-label/);
    const at = body.indexOf('setLanguage(lang)');
    assert.ok(at > 0);
    const fn = body.slice(at, at + 700);
    assert.ok(fn.indexOf('applyLoginLanguage') < fn.indexOf('marsvet-language-changed'),
        'the applier runs before the event');
});
