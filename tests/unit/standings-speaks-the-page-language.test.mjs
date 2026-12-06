/**
 * The Standings tab printed two tokens in the wrong language.
 *
 * The snapshot note is translated, but the date inside it was formatted with
 * `toLocaleDateString(undefined, …)`, and `undefined` means "the browser's
 * default locale" — the DEVICE, not the app's EN/EL toggle. On any device
 * whose OS locale differs from the selected language, one token came out in
 * the other: «Class leaderboard · weekly snapshot, τελευταία ενημέρωση Aug 19».
 * The toggle defaults to 'en' while the school's tablets are Greek-imaged, so
 * both directions occur. student-progress.html had already fixed exactly the same leak
 * for its chapter dates, two lines away.
 *
 * _formatSeconds hardcoded Latin 's' and 'm' into the Greek «Πρόσθετα σήματα
 * (χωρίς βαθμολογία)» block, for every positive time-to-first-input — the
 * sub-60 branch is the common case, not just the "Xm Ys" one. 'δ' is already
 * the project's student-tier seconds abbreviation (decision.discussTimer, on
 * the same page's decision timer). There was no Greek minute suffix anywhere,
 * so 'λεπ.' is authored to match the AR overlay's.
 *
 * MEASURED by running the real modules together, LoginI18n's language coming
 * from the same storage key the app writes:
 *
 *          42s        90s          120s      snapshot date
 *   en     42s        1m 30s       2m        Aug 19
 *   el     42δ        1λεπ. 30δ    2λεπ.     19 Αυγ
 *
 * Cosmetic — the values are correct either way and no exported column is
 * affected. It is the Greek page speaking English at a student.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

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
    vm.createContext(ctx);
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
    // «1 λ. 30 δ.» since 2 Dec 2026 («1λεπ. 30δ» broke over two lines on a
    // phone); a no-break space keeps each number with its unit.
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
    assert.equal(ui('en')._dateLocale(), undefined, 'English keeps the browser default');
    assert.equal(ui('el')._dateLocale(), 'el-GR');
    const d = new Date('2026-08-19T10:00:00Z');
    assert.equal(d.toLocaleDateString(ui('en')._dateLocale(), { month: 'short', day: 'numeric' }),
        'Aug 19');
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
    // «δ.» on both since 2 Dec 2026, after a no-break space (written as the
    // escape \u00a0 in the source).
    const timer = I18N_SRC.slice(I18N_SRC.indexOf("'decision.discussTimer'"));
    assert.match(timer.slice(0, 200), /\{n\}\\u00a0δ\./);
    const secs = I18N_SRC.slice(I18N_SRC.indexOf("'duration.secondsSuffix'"));
    assert.match(secs.slice(0, 120), /el: '\\u00a0δ\.'/);
});
