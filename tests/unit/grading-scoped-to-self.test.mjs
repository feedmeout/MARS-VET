/**
 * An admin's Grading pane listed another teacher's pupils.
 *
 * mcLoadPendingSubmissions scoped every query by the signed-in teacher's uid
 * for a non-admin and waived the scope entirely for an admin. The comment
 * that stood above it gave the reason the scope exists —
 *
 *     "class NAMES are not unique across teachers"
 *
 * — immediately before exempting the one account for whom the exemption is
 * dangerous. Every filter the function has is a colliding one:
 *
 *   className   two teachers both teach "Β2 Τουρισμός"
 *   classId     the spec-id counter is DEVICE-LOCAL, so every teacher's first
 *               class is C01 — the same collision the fix corrected in _applyClassWeek
 *               and again in the revision marker. The Grading query is the third site.
 *   classCode   genuinely unique, but it is read out of the classSessions
 *               query above, so it inherits whatever that over-matched.
 *
 * MEASURED in a browser against the emulator: an admin and a colleague, each
 * with a class named
 * "Β2 Τουρισμός" / C01 and one writing submission. The admin opened Grading
 * on THEIR OWN class:
 *
 *                                   before          after
 *   admin's own submission listed   yes             yes
 *   colleague's pupil listed        YES, first row  no
 *
 * With a Grade control beside it. Grading it would have written a mark
 * against another teacher's pupil, and every roll-up behind the Grading tab counted
 * it as work by the admin's class.
 *
 * WHY THERE WAS NO SERVER BACKSTOP, and why the sibling case turned out fine:
 * classSessions `allow read` is `request.auth != null`, so nothing stopped the
 * over-wide read. The Reset-sandbox action a few hundred lines away has the
 * identical client-side waiver on a DELETE, and the probe for it found the
 * colleague's data intact — because `allow delete` requires
 * `resource.data.teacherId == request.auth.uid` and grants admins no
 * exemption. Read had no such rule; delete did. That asymmetry is the whole
 * difference between a live defect and a latent one, and it is why both are
 * asserted here.
 *
 * Nothing an admin may legitimately see is lost. The Grading pane grades ONE class
 * picked from the sidebar, and that list is hydrated from
 * teacherClasses/{uid} — the signed-in teacher's own, admin included, with
 * foreign cached entries dropped at sign-in (CLASSES_OWNER_KEY). Deployment-
 * wide access lives in the Admin tab, where exportDataCSV keeps its waiver on
 * purpose.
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
const RULES = read('firestore.rules');

/** A function body including its signature, brace-matched. */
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

/** Strip comments — several assertions below would otherwise match prose. */
function code(s) {
    return s.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

const GRADING = () => code(body(HUB, 'async function mcLoadPendingSubmissions() {'));

// ── the grading pane ────────────────────────────────────────────────────────

test('the grading pane no longer waives its scope for admins', () => {
    const fn = GRADING();
    assert.ok(!/isAdmin/.test(fn),
        'an isAdmin branch is back in mcLoadPendingSubmissions — it is the bug');
});

test('and every one of its three queries is scoped', () => {
    const fn = GRADING();
    // One helper, three uses: the duplicate predicate is how the admin case
    // came to differ from the teacher case in the first place.
    assert.match(fn, /const scopeToSelf = \(q, field\) =>\s*\n?\s*_selfUid \? q\.where\(field, '==', _selfUid\) : q;/,
        'the shared scoping helper is gone');
    assert.match(fn, /scopeToSelf\(\s*\n?\s*db\.collection\('classSessions'\)\.where\('className', '==', selected\),\s*\n?\s*'teacherId'\)/,
        'the classSessions query must be scoped by teacherId');
    assert.match(fn, /const scopeSessions = \(q\) => scopeToSelf\(q, 'teacherUid'\);/);
    assert.match(fn, /const scopeEvents = \(q\) => scopeToSelf\(q, 'teacherUid'\);/);
});

test('the three scopers all still get used', () => {
    // Scoping helpers that nothing calls would pass the checks above and
    // change nothing.
    const fn = GRADING();
    assert.ok((fn.match(/scopeSessions\(db\.collection\('sessions'\)\)/g) || []).length >= 3,
        'the sessions queries stopped going through the scoper');
    assert.ok((fn.match(/scopeEvents\(db\.collection\('events'\)\)/g) || []).length >= 3,
        'the events queries stopped going through the scoper');
});

test('a missing uid still falls through rather than querying uid=null', () => {
    // `where(field,'==',null)` matches nothing useful and, on some paths, far
    // too much — the session-end case in hub.html is exactly that mistake.
    const fn = GRADING();
    assert.match(fn, /_selfUid \? q\.where/,
        'the helper must guard on the uid being present');
    assert.match(fn, /const _selfUid = window\.currentTeacher\?\.uid \|\| null;/);
});

// ── the sibling that was NOT a defect, so it stays that way ─────────────────

test('the sandbox reset is scoped too', () => {
    const fn = body(HUB, 'async function mcV2ResetDefaultClass() {');
    assert.match(code(fn), /if \(window\.currentTeacher\?\.uid\) \{\s*\n\s*q = q\.where\('teacherId', '==', window\.currentTeacher\.uid\);/,
        'the admin waiver is back on a DELETE against the shipped class name');
    assert.ok(!/isAdmin/.test(code(fn)),
        'no admin branch belongs in a per-class destructive action');
});

test('and the rule that actually stopped it is still there', () => {
    // The delete rule is the backstop the probe found doing the work. If an admin
    // exemption is ever added to it, the client scope above becomes the only
    // thing standing between an admin and every colleague's sandbox.
    const at = RULES.indexOf('match /classSessions/{sessionId}');
    assert.notEqual(at, -1, 'the classSessions rule moved');
    const rule = RULES.slice(at, RULES.indexOf('match /', at + 10));
    const del = rule.slice(rule.indexOf('allow delete'));
    assert.match(del, /resource\.data\.teacherId == request\.auth\.uid/,
        'classSessions delete is no longer owner-scoped');
    assert.ok(!/isExistingAdmin\(\)/.test(del.slice(0, del.indexOf(';'))),
        'an admin exemption appeared on the delete — re-read r29');
});

test('the read rule now has a server guard too; the client scope still matters', () => {
    // The asymmetry the probes exposed: delete had a server guard, read did
    // not. The list rule now refuses an unscoped query, but a teacher's own
    // query must still carry where('teacherId','==',uid) to pass it.
    const at = RULES.indexOf('match /classSessions/{sessionId}');
    const rule = RULES.slice(at, RULES.indexOf('match /', at + 10));
    assert.doesNotMatch(rule, /allow read: if request\.auth != null;/,
        'the open read is back — re-read the reasoning in this file');
    assert.match(rule, /isTeacher\(\) && resource\.data\.teacherId == request\.auth\.uid/);
});

// ── the waiver that is deliberate ───────────────────────────────────────────

test('the Admin-tab research export KEEPS its deployment-wide scope', () => {
    // The contrast that makes the rule legible: an admin waiver belongs where
    // the feature is deployment-wide by definition. Removing it here would be
    // over-correcting, and the test asserts that nobody did.
    const fn = body(HUB, 'function scopeResearchQuery(query) {');
    assert.match(code(fn), /if \(!window\.currentTeacher\?\.isAdmin && window\.currentTeacher\?\.uid\)/,
        'the research export lost its admin waiver — that one is on purpose');
});
