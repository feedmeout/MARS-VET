/**
 * The leaderboard's weekly cache key used the calendar year, so it
 * changed in the middle of an ISO week at New Year.
 *
 *     return d.getUTCFullYear() + '-W' + String(week).padStart(2, '0');
 *
 * The week NUMBER was computed correctly (the standard Thursday algorithm) and
 * then paired with the wrong year. The ISO week-year is the year containing
 * that week's Thursday, and the two disagree either side of 1 January:
 *
 *     Mon 2025-12-29  ->  2025-W01
 *     Thu 2026-01-01  ->  2026-W01     same ISO week, different key
 *
 * That silently invalidated the snapshot mid-week — exactly what the weekly cache
 * exists to prevent. Its own comment says the rankings must not shuffle while
 * a teacher is still grading.
 *
 * THE COLLISION IS WORSE THAN THE MISS. `2025-W01` is also what 1-2 January
 * 2025 produced, so a snapshot cached in early January could be served again
 * the following late December: an eleven-month-old leaderboard presented as
 * the current week's. And at the other boundary 2027-01-01 produced `2027-W53` — a
 * week number that does not exist in 2027.
 *
 * The function now takes an optional `now`, so the boundaries are tested
 * rather than argued about. Production still calls it with no argument.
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
const SRC = readFileSync(resolve(repo, 'ar-app/js/leaderboard-system.js'), 'utf8');

// The shipped function, lifted verbatim so the test cannot drift from it.
const weekKey = (() => {
    const at = SRC.indexOf('_currentISOWeekKey(now) {');
    assert.notEqual(at, -1, '_currentISOWeekKey must still exist with an injectable clock');
    const end = SRC.indexOf('\n    },', at);
    assert.notEqual(end, -1, 'the method must terminate');
    const body = SRC.slice(at, end);
    assert.ok(body.length > 300, 'the extracted body must not be empty');
    // eslint-disable-next-line no-new-func
    const fn = new Function('now', body.slice(body.indexOf('{') + 1));
    return (iso) => fn(new Date(iso + 'T12:00:00Z'));
})();

// The OLD line, reconstructed, so the regression is demonstrated rather than
// remembered. Everything else is identical — only the year source differs.
function oldWeekKey(iso) {
    const d = new Date(iso + 'T12:00:00Z');
    const target = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = (target.getUTCDay() + 6) % 7;
    target.setUTCDate(target.getUTCDate() - dayNum + 3);
    const thisThursday = target.getTime();
    target.setUTCMonth(0, 1);
    if (target.getUTCDay() !== 4) {
        target.setUTCMonth(0, 1 + ((4 - target.getUTCDay()) + 7) % 7);
    }
    const week = 1 + Math.ceil((thisThursday - target.getTime()) / 604800000);
    return d.getUTCFullYear() + '-W' + String(week).padStart(2, '0');
}

test('the OLD key really did flip mid-week — the finding', () => {
    assert.equal(oldWeekKey('2025-12-29'), '2025-W01', 'Monday');
    assert.equal(oldWeekKey('2026-01-01'), '2026-W01', 'Thursday of the SAME ISO week');
    assert.notEqual(oldWeekKey('2025-12-29'), oldWeekKey('2026-01-01'),
        'one ISO week, two cache keys');
});

test('the OLD key collided with a real week eleven months earlier', () => {
    // The part that could serve stale data rather than merely miss.
    assert.equal(oldWeekKey('2025-01-02'), '2025-W01', 'the real week 1 of 2025');
    assert.equal(oldWeekKey('2025-12-30'), '2025-W01', 'and late December 2025 reused it');
});

test('an ISO week now keeps ONE key across New Year', () => {
    // ISO week 1 of 2026 runs Mon 29 Dec 2025 - Sun 4 Jan 2026.
    const days = ['2025-12-29', '2025-12-30', '2025-12-31',
                  '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'];
    const keys = new Set(days.map(weekKey));
    assert.deepEqual([...keys], ['2026-W01'],
        `the week must have one key, got ${[...keys].join(', ')}`);
});

test('the weeks either side are distinct and adjacent', () => {
    assert.equal(weekKey('2025-12-28'), '2025-W52', 'the Sunday before is still week 52');
    assert.equal(weekKey('2026-01-05'), '2026-W02', 'the Monday after starts week 2');
});

test('a 53-week year keeps its week 53 across the boundary', () => {
    // 2026 has 53 ISO weeks; week 53 runs Mon 28 Dec 2026 - Sun 3 Jan 2027.
    for (const d of ['2026-12-28', '2026-12-31', '2027-01-01', '2027-01-03']) {
        assert.equal(weekKey(d), '2026-W53', `${d} belongs to week 53 of 2026`);
    }
    assert.equal(weekKey('2027-01-04'), '2027-W01', 'and 2027 starts at week 1');
});

test('the impossible key is gone', () => {
    // 2027 has 52 ISO weeks, so `2027-W53` was never a real week.
    assert.equal(oldWeekKey('2027-01-01'), '2027-W53', 'the old key invented it');
    assert.equal(weekKey('2027-01-01'), '2026-W53');
});

test('no collision remains anywhere in a decade', () => {
    // The scan. Every date in ten years is mapped, and each key must cover a
    // contiguous run of exactly 7 days — which is what "an ISO week" means and
    // what the cache assumes.
    const seen = new Map();
    // Exactly 520 WHOLE weeks from a known Monday (2024-01-01). Scanning an
    // arbitrary date range leaves a partial bucket at each end, which fails
    // the 7-day assertion for a reason that has nothing to do with the code.
    const start = Date.UTC(2024, 0, 1);
    assert.equal(new Date(start).getUTCDay(), 1, '2024-01-01 must be a Monday');
    for (let i = 0; i < 520 * 7; i++) {
        const t = start + i * 86400000;
        const iso = new Date(t).toISOString().slice(0, 10);
        const k = weekKey(iso);
        if (!seen.has(k)) seen.set(k, []);
        seen.get(k).push(t);
    }
    for (const [k, days] of seen) {
        assert.equal(days.length, 7, `${k} covers ${days.length} days, not 7`);
        assert.equal(days[days.length - 1] - days[0], 6 * 86400000,
            `${k} is not a contiguous week — the days are not consecutive`);
    }
    assert.ok(seen.size > 500, `expected ~522 weeks in a decade, saw ${seen.size}`);
});

test('every week runs Monday to Sunday', () => {
    // Confirms the key really is keyed on ISO weeks and not something that
    // merely partitions into sevens.
    const firstDayOf = new Map();
    // From a Monday again, for the same reason: starting mid-week would make
    // the first bucket's earliest-seen day a Wednesday and fail on the scan,
    // not on the key.
    const start = Date.UTC(2024, 0, 1);
    for (let i = 0; i < 200 * 7; i++) {
        const t = start + i * 86400000;
        const k = weekKey(new Date(t).toISOString().slice(0, 10));
        if (!firstDayOf.has(k)) firstDayOf.set(k, new Date(t).getUTCDay());
    }
    for (const [k, day] of firstDayOf) {
        assert.equal(day, 1, `${k} starts on weekday ${day}, not Monday`);
    }
});

test('ordinary mid-year weeks are unchanged by the fix', () => {
    // The property that makes the fix safe to ship: for ~50 weeks a year the old
    // and new keys are identical, so almost no cached snapshot is disturbed.
    let same = 0, different = 0;
    for (let t = Date.UTC(2025, 0, 1); t < Date.UTC(2027, 0, 1); t += 86400000) {
        const iso = new Date(t).toISOString().slice(0, 10);
        if (weekKey(iso) === oldWeekKey(iso)) same++; else different++;
    }
    assert.ok(same > 700, `most days must be unaffected, saw ${same}`);
    assert.ok(different > 0 && different < 15,
        `only the New Year boundary days should change, saw ${different}`);
});

test('production still calls it with no clock', () => {
    // The injectable `now` is for tests. If the call site started passing
    // something, the cache key would follow that instead of the wall clock.
    assert.match(SRC, /const weekKey = this\._currentISOWeekKey\(\);/,
        'getWeeklySnapshot must use the real clock');
    assert.match(SRC, /const d = now instanceof Date \? now : new Date\(\);/,
        'and the default must be a fresh Date, not a falsy-check that a 0 could pass');
});

test('the misleading local name is gone', () => {
    // `firstThursday` held the CURRENT week's Thursday, then got compared against the
    // year's first Thursday computed into the same variable. Mis-reading it is
    // how the wrong year survived review.
    const at = SRC.indexOf('_currentISOWeekKey(now) {');
    const body = SRC.slice(at, SRC.indexOf('\n    },', at))
        .replace(/\/\/[^\n]*/g, '');          // the fix's comment explains the old name
    assert.ok(!/const firstThursday/.test(body));
    assert.match(body, /const thisThursday = target\.getTime\(\);/);
    assert.match(body, /const weekYear = target\.getUTCFullYear\(\);/);
});
