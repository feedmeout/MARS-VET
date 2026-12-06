/**
 * The paper arm's Likert was two different instruments wearing one
 * column name.
 *
 * `speakingAmount` is the PAPER arm's self-report turn-balance proxy, and the
 * analysis compares it against a turn balance the AR arm measures
 * automatically. The fix established that the verbal anchors are the only thing
 * giving the bare 1-5 row a direction. So a Greek scale that is not the
 * English scale is not a translation problem: it is a different measurement.
 *
 * Two divergences, both in ar-app/components/paper-micro-survey.js.
 *
 * 1. THE SCALE HAD NO MIDDLE AND TWO TOPS.
 *
 *      EN   Very little / A little / Some      / Quite a bit  / A lot
 *      EL   Πολύ λίγο   / Λίγο     / Αρκετά    / Αρκετά πολύ  / Πολύ
 *
 *    «Αρκετά» at point 3 is the ordinary Greek rendering of "quite a bit" —
 *    point 4 — and «Αρκετά πολύ» at point 4 is a near-synonym of it. A Greek
 *    student had no true midpoint to sit on and two adjacent near-equal
 *    options at the top, which shifts the distribution relative to the
 *    English one. Now: Πολύ λίγο / Λίγο / Μέτρια / Αρκετά / Πάρα πολύ — a
 *    conventional Greek five-point, monotone, with a real middle and an
 *    unambiguous top («Πολύ» alone reads as point 4).
 *
 * 2. Q2 ASKED THE TEAM, IN GREEK. «μιλήσατε» is second-person PLURAL, sitting
 *    between a first-person-singular q1 and a q3 about the team — so it read
 *    as "how much did your team speak". An individual-level proxy answered at
 *    group level by some students and individual level by others is not one
 *    variable. Both languages now pin the individual, because English "you"
 *    is ambiguous for number too and fixing only the Greek would leave the
 *    arms mismatched the other way round.
 *
 * Changed rather than reported because no data has been collected yet. With a
 * wave already in, editing an instrument is itself a threat to validity and
 * the divergence would have belonged in the limitations section instead.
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
const COMP = readFileSync(resolve(repo, 'ar-app/components/paper-micro-survey.js'), 'utf8');

/** The translation table as data, so the assertions read the shipped strings. */
function strings(lang) {
    const at = COMP.indexOf('\n            ' + lang + ': {');
    assert.notEqual(at, -1, lang + ' block must exist');
    const body = COMP.slice(at, COMP.indexOf('\n            }', at));
    const out = {};
    for (const m of body.matchAll(/^\s*(\w+):\s*'((?:[^'\\]|\\.)*)'/gm)) out[m[1]] = m[2];
    return out;
}

const EN = strings('en');
const EL = strings('el');

test('both languages still have all five anchors', () => {
    for (const k of ['scale1', 'scale2', 'scale3', 'scale4', 'scale5']) {
        assert.ok(EN[k] && EN[k].trim(), 'EN ' + k);
        assert.ok(EL[k] && EL[k].trim(), 'EL ' + k);
    }
});

test('no two Greek anchors are the same word wearing a modifier', () => {
    // The exact failure: «Αρκετά» at 3 and «Αρκετά πολύ» at 4. Two adjacent
    // points a student cannot tell apart are not two points.
    const el = [EL.scale1, EL.scale2, EL.scale3, EL.scale4, EL.scale5];
    for (let i = 0; i < el.length; i++) {
        for (let j = i + 1; j < el.length; j++) {
            const a = el[i], b = el[j];
            assert.notEqual(a, b, 'identical anchors at ' + (i + 1) + ' and ' + (j + 1));
            const contains = a.includes(b) || b.includes(a);
            assert.ok(!contains,
                `anchor ${j + 1} ("${b}") contains anchor ${i + 1} ("${a}") — `
                + 'one is a modified form of the other, so the two points blur');
        }
    }
});

test('the Greek scale has a true midpoint', () => {
    // «Μέτρια» is the conventional Greek middle. Without one, a student with
    // nothing to report has to pick a side, and the whole scale leans.
    assert.equal(EL.scale3, 'Μέτρια');
});

test('and an unambiguous top', () => {
    // «Πολύ» alone reads as point 4 in Greek; «Πάρα πολύ» is the end of the
    // scale that the English "A lot" occupies.
    assert.equal(EL.scale5, 'Πάρα πολύ');
    assert.notEqual(EL.scale5, 'Πολύ');
});

test('«Αρκετά» sits where "Quite a bit" sits, not one point below it', () => {
    assert.equal(EL.scale4, 'Αρκετά');
    assert.equal(EN.scale4, 'Quite a bit');
    assert.notEqual(EL.scale3, 'Αρκετά', 'this was the collision');
});

test('the English scale is unchanged — it was never the broken half', () => {
    assert.deepEqual(
        [EN.scale1, EN.scale2, EN.scale3, EN.scale4, EN.scale5],
        ['Very little', 'A little', 'Some', 'Quite a bit', 'A lot']);
});

test('the speaking item asks about the STUDENT in both languages', () => {
    // The construct is individual speaking amount, and it sits next to a
    // team-level q3. Neither wording may leave that to inference.
    assert.match(EN.q2, /you personally/, 'English "you" is ambiguous for number too');
    assert.match(EL.q2, /μίλησες/, 'second-person SINGULAR');
    assert.ok(!/μιλήσατε/.test(EL.q2), 'the plural form read as "did your team speak"');
    assert.match(EL.q2, /εσύ/, 'the explicit pronoun carries the same contrast as "personally"');
});

test('the Greek addresses one student throughout', () => {
    // q1 and saveFailed already spoke to one child; the subtitle, the thanks,
    // the error and q3's possessive were the plural odd ones out.
    assert.match(EL.subtitle, /^Απάντησε/);
    assert.match(EL.required, /απάντησε/);
    assert.match(EL.thanks, /Συνέχισε/);
    assert.match(EL.q3, /η ομάδα σου/);
    for (const [k, v] of Object.entries(EL)) {
        assert.ok(!/\bΑπαντήστε\b|\bΣυνεχίστε\b|\bομάδα σας\b/.test(v),
            `EL.${k} still uses the plural form: "${v}"`);
    }
});

test('the two languages have the same item count and the same keys', () => {
    // A key present in one and not the other is a question one arm answers
    // and the other never sees.
    assert.deepEqual(Object.keys(EN).sort(), Object.keys(EL).sort());
});

test('the anchors are still the only thing carrying the direction', () => {
    // An earlier fix's premise, re-pinned: if the stem ever states the direction the
    // anchors stop being load-bearing and the tests can relax. It does not.
    for (const stem of [EN.q2, EL.q2]) {
        assert.ok(!/1\s*=|5\s*=|least|most|λιγότερο|περισσότερο/i.test(stem),
            'the stem must not state the scale direction: ' + stem);
    }
});
