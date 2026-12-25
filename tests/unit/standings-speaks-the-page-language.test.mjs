/**
 * The Standings tab speaks the page's language (EN/EL toggle), not the device's.
 *
 * The snapshot note's date is formatted for the app's language, not with `toLocaleDateString(undefined, ...)`, where `undefined`
 * means the browser's default locale (the DEVICE). The toggle defaults to 'en' while the school's tablets are Greek-imaged, so
 * both directions occur: «Class leaderboard · weekly snapshot, τελευταία ενημέρωση Aug 19» mixes two languages.
 * student-progress.html does the same for its chapter dates.
 *
 * _formatSeconds does not hardcode Latin 's' and 'm' into the Greek «Πρόσθετα σήματα (χωρίς βαθμολογία)» block, for every positive
 * time-to-first-input (the sub-60 branch is the common case). 'δ.' is the project's student-tier seconds abbreviation
 * (decision.discussTimer on the same page's decision timer), and 'λ.' is the minute suffix.
 *
 * Measured by running the real modules together, LoginI18n's language coming from the storage key the app writes:
 *
 *          42s        90s          120s      snapshot date
 *   en     42s        1m 30s       2m        19 Aug
 *   el     42δ.       1λ. 30δ.     2λ.       19 Αυγ
 *
 * Cosmetic: the values are correct either way and no exported column is affected.
 *
 * The Journey's dates and the lock screen's "Locked at" follow the same rule: day first and 24 hours in both languages.
 * Fails against the tree that left English to the device: 2 (the date, and the last test).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const UI_SRC = read('ar-app/js/leaderboard-ui.js');
const I18N_SRC = read('ar-app/js/login-i18n.js');

/** The real LoginI18n and LeaderboardUI, with the page set to one language. */
function ui(lang) {
    const el = () => ({
        style: {}, classList: { add() {}, remove() {} }, setAttribute() {},
        getAttribute: () => null, appendChild() {}, textContent: '',
    });
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        JSON, Math, Number, Array, Object, String, Date, isFinite,
        document: {
            documentElement: {}, body: el(), getElementById: () => null,
            querySelector: () => null, querySelectorAll: () => [],
            addEventListener() {}, createElement: el,
        },
        // The key the app's own toggle writes.
        localStorage: { getItem: (k) => (k === 'marsvet_language' ? lang : null), setItem() {} },
        navigator: { language: 'en-US' },
        setTimeout: () => 0, addEventListener() {}, module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(I18N_SRC, ctx);
    vm.runInContext(UI_SRC, ctx);
    assert.equal(ctx.window.LoginI18n.getLanguage(), lang, 'setup: the page language did not take');
    return ctx.window.LeaderboardUI;
}

// ── the durations ────────────────────────────────────────────────────────────

test('English is unchanged', () => {
    const U = ui('en');
    assert.equal(U._formatSeconds(42), '42s');
    assert.equal(U._formatSeconds(90), '1m 30s');
    assert.equal(U._formatSeconds(120), '2m');
});

test('Greek gets Greek units, in both branches', () => {
    const U = ui('el');
    // «1 λ. 30 δ.»: a no-break space keeps each number with its unit, so
    // it does not break over two lines on a phone.
    assert.equal(U._formatSeconds(42), '42\u00a0δ.', 'the sub-minute case is the common one');
    assert.equal(U._formatSeconds(90), '1\u00a0λ. 30\u00a0δ.');
    assert.equal(U._formatSeconds(120), '2\u00a0λ.');
});

test('and no Latin unit letter survives in Greek', () => {
    const U = ui('el');
    for (const n of [1, 5, 42, 59, 60, 61, 90, 119, 120, 599, 3601]) {
        const out = U._formatSeconds(n);
        assert.ok(!/[sm]/.test(out), n + ' seconds still renders Latin units: ' + out);
    }
});

test('the "unknown" dash is untouched — 0 is not "instant"', () => {
    for (const lang of ['en', 'el']) {
        const U = ui(lang);
        assert.equal(U._formatSeconds(0), '—');
        assert.equal(U._formatSeconds(-3), '—');
        assert.equal(U._formatSeconds(null), '—');
        assert.equal(U._formatSeconds('nonsense'), '—');
    }
});

// ── the snapshot date ────────────────────────────────────────────────────────

test('the date follows the page, not the device', () => {
    // The browser's default on a Greek phone is Greek: the English page read "last updated 19 Αυγ".
    assert.equal(ui('en')._dateLocale(), 'en-GB', 'English is written as in the UK, whatever the device');
    assert.equal(ui('el')._dateLocale(), 'el-GR');
    const d = new Date('2026-08-19T10:00:00Z');
    assert.equal(d.toLocaleDateString(ui('en')._dateLocale(), { month: 'short', day: 'numeric' }),
        '19 Aug');
    assert.equal(d.toLocaleDateString(ui('el')._dateLocale(), { month: 'short', day: 'numeric' }),
        '19 Αυγ');
});

test('the snapshot note actually uses it', () => {
    // The one call site. A bare `undefined` here is the bug.
    const at = UI_SRC.indexOf("leaderboard.snapshot.note");
    assert.notEqual(at, -1, 'the snapshot note is gone — re-point this test');
    const line = UI_SRC.slice(at, UI_SRC.indexOf('\n', at));
    assert.match(line, /toLocaleDateString\(this\._dateLocale\(\)/);
});

test('no student-facing formatter is left on the device locale', () => {
    // The rule, not the instance: any toLocaleDate/TimeString in leaderboard-ui.js
    // must take a locale from the app language.
    const bare = [...UI_SRC.matchAll(/toLocale(?:Date|Time)String\(\s*undefined/g)];
    assert.equal(bare.length, 0,
        'a formatter is back on the device locale: ' + bare.map((m) => m[0]).join(', '));
});

// ── the keys ─────────────────────────────────────────────────────────────────

test('both suffixes are in the shared table, in both languages', () => {
    for (const key of ['duration.secondsSuffix', 'duration.minutesSuffix']) {
        const at = I18N_SRC.indexOf("'" + key + "'");
        assert.notEqual(at, -1, key + ' has no entry');
        const entry = I18N_SRC.slice(at, I18N_SRC.indexOf('\n', at));
        assert.match(entry, /\ben:/, key + ' has no English');
        assert.match(entry, /\bel:/, key + ' has no Greek');
    }
});

test('the seconds abbreviation matches the one already on this page', () => {
    // decision.discussTimer renders on the same student surface. Two different
    // Greek abbreviations for seconds, side by side, would be worse than one
    // Latin one.
    // «δ.» on both, after a no-break space (written as the
    // escape \u00a0 in the source).
    const timer = I18N_SRC.slice(I18N_SRC.indexOf("'decision.discussTimer'"));
    assert.match(timer.slice(0, 200), /\{n\}\\u00a0δ\./);
    const secs = I18N_SRC.slice(I18N_SRC.indexOf("'duration.secondsSuffix'"));
    assert.match(secs.slice(0, 120), /el: '\\u00a0δ\.'/);
});

test('the Journey and the lock screen write English dates and times as in the UK', () => {
    const journey = read('ar-app/js/pages/student-progress/progress.js');
    assert.match(journey, /const dateLocale = \(window\.LoginI18n && window\.LoginI18n\.getLanguage\(\) === 'el'\)\s*\? 'el-GR' : 'en-GB';/);

    const lock = read('ar-app/js/session-lock.js');
    const call = lock.match(/new Date\(this\.lockTime\)(\.toLocaleTimeString\(.*?\{ hourCycle: 'h23' \}\))\}/);
    assert.ok(call, 'the lock screen names the time it was locked at');
    for (const language of ['en', 'el']) {
        // eslint-disable-next-line no-new-func
        const shown = new Function('window', 'at', `return new Date(at)${call[1]};`)(
            { LoginI18n: { getLanguage: () => language } }, '2027-02-03T15:05:09Z');
        assert.match(shown, /^\d\d:05:09$/, `${language}: ${shown}`);
    }
});
