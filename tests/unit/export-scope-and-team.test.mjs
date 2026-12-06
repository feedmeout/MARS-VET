/**
 * What an ORDINARY teacher got when they exported the study: nothing.
 *
 * Measured against the emulator. One student's session and four events,
 * stamped with teacherA's uid, exported twice from the real dashboard:
 *
 *     ADMIN             sessions=1  events=4  stations_export rows=1  team_id=""
 *     teacherA (owner)  sessions=0  events=0  stations_export rows=0  team_id=null
 *
 * with the rule denial visible only in the console:
 *   "Error fetching events from Firebase: FirebaseError:
 *    Property teacherUid is undefined on object. for 'list' @ L532"
 *
 * THREE DEFECTS MET IN THAT ONE MEASUREMENT.
 *
 * 1. SCOPE. firestore.rules allows reading `sessions` / `events` only where
 *    `request.auth.uid == resource.data.teacherUid`, or for an admin. Rules
 *    are not filters: an unconstrained LIST is denied outright. Both readers
 *    issued a bare collection query and swallowed the rejection in a catch
 *    with a console.warn, so a non-admin teacher downloaded a structurally
 *    valid CSV with no rows and no error. FirebaseService._scopedCollection
 *    already scopes correctly — eleven call sites, every one of them
 *    inside firebase-service.js.
 *
 * 2. team_id. Four of the five producers pseudonymised the team NAME.
 *    anonymizeId fails closed unless the result is a real pseudonym, and a
 *    display name is not in the id map, so the column was null on every row —
 *    in a study whose unit of analysis is the team. session.teamId was
 *    sitting unused on the same object, and exportAnalysisMain already used
 *    it.
 *
 * 3. TRUNCATION. The events read was limit(10000) with NO orderBy, so past
 *    ten thousand documents Firestore returned an arbitrary unordered subset
 *    and the export said nothing. One class of twenty over six weeks is on
 *    the order of seven thousand events.
 *
 * After: both teachers read sessions=1 events=4 rows=1, team_id="T001".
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
const RAE = read('ar-app/analytics/research-analytics-export.js');
const FS = read('ar-app/analytics/firebase-service.js');
const RULES = read('firestore.rules');

/** Comments quote the old code; assertions must not read prose. */
const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
const CODE = code(RAE);

// ── 1. scope ─────────────────────────────────────────────────────────────

test('the premise — the rules really do deny an unscoped list', () => {
    // If the rule ever relaxes, the scoping below becomes belt-and-braces rather
    // than the only thing that makes the export work.
    for (const coll of ['sessions', 'events']) {
        const at = RULES.indexOf(`match /${coll}/{`);
        assert.notEqual(at, -1, `${coll} must have a rule`);
        const block = RULES.slice(at, at + 400);
        assert.match(block, /allow read: if \(request\.auth != null &&\s*\n\s*request\.auth\.uid == resource\.data\.teacherUid\) \|\|\s*\n\s*isExistingAdmin\(\);/,
            `${coll} read is scoped to the owning teacher or an admin`);
    }
});

test('both research reads go through the scoped helper', () => {
    assert.match(CODE, /_readResearchCollection\('sessions'/);
    assert.match(CODE, /_readResearchCollection\('events'/);
    assert.ok(!/this\.db\.collection\('sessions'\)/.test(CODE),
        'no bare sessions query is left');
    assert.ok(!/this\.db\.collection\('events'\)/.test(CODE),
        'no bare events query is left');
});

test('the helper asks FirebaseService, which scopes by teacherUid', () => {
    const at = CODE.indexOf('async _readResearchCollection(name, applyRange) {');
    assert.notEqual(at, -1);
    const body = CODE.slice(at, CODE.indexOf('\n    }', at));
    assert.match(body, /FS\._scopedCollection\(name\)/);
    // And that helper really is the one that adds the constraint.
    const sc = code(FS).indexOf('async _scopedCollection(name) {');
    assert.notEqual(sc, -1, 'the helper must still exist');
    const scBody = code(FS).slice(sc, code(FS).indexOf('\n    }', sc));
    assert.match(scBody, /query\.where\('teacherUid', '==', scope\.uid\)/);
    assert.match(scBody, /scope && !scope\.isAdmin/, 'admins still read everything');
});

test('a page without FirebaseService still works for an admin', () => {
    // research-analytics-export.js is also loaded where FirebaseService may
    // not be. Falling back to the raw collection keeps the admin path working
    // and lets the catch report the denial honestly for anyone else.
    const at = CODE.indexOf('async _readResearchCollection(name, applyRange) {');
    const body = CODE.slice(at, CODE.indexOf('\n    }', at));
    assert.match(body, /base = this\.db\.collection\(name\)/);
});

test('firebase-service loads before the export on the dashboard', () => {
    const page = read('ar-app/analytics/teacher-dashboard.html');
    const fs = page.indexOf('src="firebase-service.js"');
    const rae = page.indexOf('src="research-analytics-export.js"');
    assert.ok(fs > 0 && rae > fs, 'the helper must exist by the time the export runs');
});

// ── 2. team_id ───────────────────────────────────────────────────────────

test('every team_id column comes from the team ID, never the name alone', () => {
    // Producers only: the value is an expression. The data dictionary near the
    // bottom of the file also has a `team_id:` key whose value is the column's
    // English description, and matching that would be reading prose.
    const producers = (CODE.match(/team_id: [^,\n]+/g) || [])
        .filter((p) => !/team_id: ['"`]/.test(p));
    assert.ok(producers.length >= 5, `expected all five producers, found ${producers.length}`);
    // Every producer built from a session-shaped record goes through the
    // helper. The one exception is the paper row added below: the kiosk
    // survey doc is pinned by firestore.rules to seven keys and none of them
    // is a team, so an explicit null is the honest value — not a lookup that
    // would fail closed to the same null while looking like it tried.
    const viaHelper = producers.filter((p) => /this\.teamIdOf\(/.test(p));
    const explicitNull = producers.filter((p) => /team_id: null/.test(p));
    assert.equal(viaHelper.length + explicitNull.length, producers.length,
        `a producer does neither: ${producers.find((p) => !/teamIdOf\(|null/.test(p))}`);
    assert.equal(explicitNull.length, 1, 'only the paper row has no team to name');
    assert.ok(viaHelper.length >= 5, `expected five real producers, found ${viaHelper.length}`);
    assert.ok(!/team_id: this\.anonymizeId\(\w+\.teamName\)/.test(CODE),
        'the name-only form must be gone, not merely outnumbered');
});

test('the helper prefers the id and keeps the name as the fallback', () => {
    const at = CODE.indexOf('teamIdOf(row) {');
    assert.notEqual(at, -1, 'the helper must exist');
    const body = CODE.slice(at, CODE.indexOf('\n    }', at));
    assert.match(body, /this\.anonymizeId\(row\.teamId \|\| row\.teamName\)/);
    assert.match(body, /if \(!row\) return null;/, 'and it never throws on a missing row');
});

// ── 3. truncation ────────────────────────────────────────────────────────

test('the events read is no longer capped at an arbitrary 10,000', () => {
    assert.ok(!/\.limit\(10000\)/.test(CODE),
        'a silent ceiling on the study is worse than a slow export');
});

test('it pages with a total order, so the cursor is well defined', () => {
    const at = CODE.indexOf('async _readResearchCollection(name, applyRange) {');
    const body = CODE.slice(at, CODE.indexOf('\n    }', at));
    assert.match(body, /orderBy\(firebase\.firestore\.FieldPath\.documentId\(\)\)/,
        'startAfter needs an order; __name__ is the field every doc has');
    assert.match(body, /startAfter\(cursor\)/);
    assert.match(body, /if \(snap\.size < PAGE\) break;/, 'a short page is the end');
});

test('the remaining safety stop SAYS it truncated', () => {
    // The old cap was silent, which is what made it dangerous. A stop that
    // announces itself is a different kind of thing.
    const at = CODE.indexOf('async _readResearchCollection(name, applyRange) {');
    const body = CODE.slice(at, CODE.indexOf('\n    }', at));
    assert.match(body, /HARD_STOP/);
    assert.match(body, /console\.warn\(/);
    assert.match(RAE, /the export is INCOMPLETE/);
});

// ── 4. the paper arm's missing rows ──────────────────────────────────────

test('analysis_longitudinal emits rows for students with no session', () => {
    // A paper student never opens the app, so the session loop can never
    // reach them — and the two proxy measures the paper arm exists to
    // contribute were null in every row of every analysis-ready file.
    const at = CODE.indexOf('async exportAnalysisLongitudinal(options = {}) {');
    assert.notEqual(at, -1);
    const body = CODE.slice(at, CODE.indexOf('\n    // ====', at));
    assert.match(body, /paperByStudentWeek/, 'a pass over the kiosk surveys');
    assert.match(body, /seenStudentWeeks\.has\(key\)/,
        'and it must not duplicate a student who has both');
    assert.match(body, /speaking_amount: speaking/);
    assert.match(body, /team_discussed: rows\.some\(r => r\.teamDiscussed\)/);
});

test('a paper row carries nulls for the AR-only metrics', () => {
    const at = CODE.indexOf('async exportAnalysisLongitudinal(options = {}) {');
    const body = CODE.slice(at, CODE.indexOf('\n    // ====', at));
    const paper = body.slice(body.indexOf('for (const { student, week, rows } of'));
    for (const col of ['word_count', 'turn_balance', 'info_sharing_events',
                       'hints_used', 'consensus_reached', 'professional_vocab_ratio']) {
        assert.match(paper, new RegExp(col + ': null'),
            `${col} is AR-only and must be null for a paper student, not zero`);
    }
});

test('an unknown arm stays unknown rather than being guessed', () => {
    const at = CODE.indexOf('_conditionForStudent(studentKey, pretests, posttests) {');
    assert.notEqual(at, -1);
    const body = CODE.slice(at, CODE.indexOf('\n    }', at));
    assert.match(body, /return undefined;/,
        'a shared kiosk stamps no condition; mapCondition resolves that to UNKNOWN');
    assert.match(body, /this\.anonymizeId\(r\.studentId\) === studentKey/);
});

test('the paper pass has the questionnaires it needs in scope', () => {
    // They were fetched only by exportAnalysisMain; referencing them here
    // without fetching would be a ReferenceError at export time, which
    // node --check cannot see.
    const at = CODE.indexOf('async exportAnalysisLongitudinal(options = {}) {');
    const body = CODE.slice(at, CODE.indexOf('\n    // ====', at));
    assert.match(body, /(?:const|let) pretests = await this\.getPretestSurveys\(options\);/);
    assert.match(body, /(?:const|let) posttests = await this\.getPosttestSurveys\(options\);/);
});
