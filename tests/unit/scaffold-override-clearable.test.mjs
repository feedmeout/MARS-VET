/**
 * A teacher's "Add scaffolding" click lasts one lesson, and a reset can undo it.
 *
 * _applyScaffoldingBump writes `marsvet-scaffold-override-<teamId>` = 'high', and loadScaffolding forces it over the
 * week default. Scaffolding level IS the study's manipulation, so an override that never expired would hold a team bumped
 * in week 2 on HIGH through weeks 4-6, whose assigned level is LOW, and the exported scaffolding_level would stop
 * describing what they received. Two halves are pinned:
 *
 *   a reset intervention the teacher can send (the dashboard's Low button writes `kind: 'scaffolding-reset'`; the
 *   attention queue's lower-scaffolding case does too), and
 *   an override that carries the week it was made in, so it stops applying outside that lesson even if nobody sends
 *   a reset.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource, loadMethod, method } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const QUEUE = read('ar-app/teacher-dashboard/attention-queue.js');

// Code only — the fix quotes the old bare-'high' write in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * A student device: the real override read/write/clear methods over a
 * Map-backed localStorage, composed onto one object.
 */
function student({ teamId = 'T007', week = 5, seed = null } = {}) {
    const store = new Map();
    if (seed !== null) store.set('marsvet-scaffold-override-' + teamId, seed);
    const localStorage_ = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const hints = [];
    const self = {
        teamId,
        currentLanguage: 'en',
        currentScaffolding: null,
        currentScenario: { week },
        _scaffoldOverride: null,
        _weekNow: week,
        getCurrentWeek() { return this._weekNow; },
        _showTeacherHint(msg) { hints.push(msg); },
        switchScaffoldLevel() {},
    };
    const obj = new Function('localStorage', 'window', 'document', 'Date',
        'Number', 'JSON', 'console',
        `return ({
            ${method(APP, '_scaffoldOverrideKey')},
            ${method(APP, '_getScaffoldOverride')},
            ${method(APP, '_writeScaffoldOverride')},
            ${method(APP, '_clearScaffoldingBump')},
            ${method(APP, '_applyScaffoldingBump')}
        });`)(localStorage_, {}, { getElementById: () => null }, Date,
        Number, JSON, { log() {}, warn() {} });
    for (const k of Object.keys(obj)) self[k] = obj[k];
    return {
        s: self,
        hints,
        stored: () => store.get('marsvet-scaffold-override-' + teamId) ?? null,
        setWeek: (w) => { self._weekNow = w; self._scaffoldOverride = null; },
    };
}

// ---------------------------------------------------------------------------
// The override expires with its lesson.
// ---------------------------------------------------------------------------

test('a bump applies in the week it was made', () => {
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    assert.equal(d.s._getScaffoldOverride(), 'high');
});

test('and stops applying in a later week', () => {
    // Weeks 4-6 are LOW by assignment; a week-2 bump must not
    // survive into any of them.
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    d.setWeek(5);
    assert.equal(d.s._getScaffoldOverride(), null, 'the team is back on their condition');
});

// Found 25 Dec 2026, on a page left open from a week 3 lesson into the week 4 one: the copy in
// memory was returned before the week of the stored one was looked at, so the team's report came
// up with the full template while the other team had the hints of week 4.
// Fails against the unmodified tree: the first of the two (the second holds what stays).
/** The page, admitted to another lesson by the real live-session listener. */
function admitted(d, liveStartTimeMs) {
    const window = { SessionJoin: { getActive: () => ({ sessionId: 'last-week' }) } };
    Object.assign(d.s, { _liveSession: null, _cacheActiveSession() {}, _dropIntoLiveScenario() {},
        _endPhaseLog() {}, _clearStationClock() {} });
    d.s._onLiveSessionSnapshot = loadMethod(APP, '_onLiveSessionSnapshot', { window });
    d.s._onLiveSessionSnapshot([{ data: () => ({
        sessionId: 'today', state: 'active', scenarioId: 'any', liveStartTimeMs, durationMs: 2700000
    }) }]);
}

test('a page left open into the next week’s lesson does not take the bump along', () => {
    const d = student({ week: 3 });
    d.s._applyScaffoldingBump(true);
    d.s._scaffoldOverrideAt -= 7 * 86400000;
    d.s._weekNow = 4;                                // the class's week, as _applyClassWeek sets it
    admitted(d, Date.now() - 60000);
    assert.equal(d.s._getScaffoldOverride(), null, 'the team is back on their condition');
    assert.equal(d.stored(), null);
});

test('a second lesson of the same week keeps it, and so does a late student whose week is not known yet', () => {
    const d = student({ week: 3 });
    d.s._applyScaffoldingBump(true);
    d.s._scaffoldOverrideAt -= 3600000;
    admitted(d, Date.now() - 60000);
    assert.equal(d.s._getScaffoldOverride(), 'high', 'the same week');
    const late = student({ week: 3 });               // last week's number, until the class record is read
    late.s._applyScaffoldingBump(false);             // today's bump, replayed as the page opens
    admitted(late, Date.now() - 600000);
    late.s._weekNow = 4;
    assert.equal(late.s._getScaffoldOverride(), 'high');
});

test('the OLD value carried no week at all — demonstrated', () => {
    // localStorage.setItem(key, 'high'), in full. Nothing to expire on.
    const raw = 'high';
    assert.equal(raw.charAt(0) === '{', false);
    assert.equal(/week/.test(raw), false);
});

test('the expired override is dropped, not merely ignored', () => {
    // Left in place it would be re-parsed on every read, and would come back
    // if the team ever cycled through that week number again.
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    assert.notEqual(d.stored(), null);
    d.setWeek(5);
    d.s._getScaffoldOverride();
    assert.equal(d.stored(), null);
});

test('a legacy bare-string override is adopted into THIS week', () => {
    // Its week is unknown. Treating unknown as expired would silently undo a
    // bump a teacher made minutes ago; adopting it bounds a stale one from
    // here rather than forever.
    const d = student({ week: 5, seed: 'high' });
    assert.equal(d.s._getScaffoldOverride(), 'high', 'a live intervention survives');
    assert.match(String(d.stored()), /"week":5/, 'and is re-written with a week');
    d.setWeek(6);
    assert.equal(d.s._getScaffoldOverride(), null, 'bounded from now on');
});

test('a corrupt override is treated as absent', () => {
    for (const seed of ['{not json', '{}', '{"week":3}']) {
        const d = student({ week: 3, seed });
        assert.equal(d.s._getScaffoldOverride(), null, seed);
    }
});

test('unavailable storage cannot break the writing screen', () => {
    const self = { teamId: 'T007', _scaffoldOverride: null, getCurrentWeek: () => 3 };
    const obj = new Function('window', 'localStorage', 'JSON', 'Number', 'Date', 'console',
        `return ({
            ${method(APP, '_scaffoldOverrideKey')},
            ${method(APP, '_getScaffoldOverride')},
            ${method(APP, '_writeScaffoldOverride')}
        });`)({}, { getItem() { throw new Error('denied'); },
                setItem() { throw new Error('denied'); },
                removeItem() { throw new Error('denied'); } },
        JSON, Number, Date, { log() {}, warn() {} });
    for (const k of Object.keys(obj)) self[k] = obj[k];
    assert.doesNotThrow(() => self._getScaffoldOverride());
    assert.equal(self._getScaffoldOverride(), null);
});

// ---------------------------------------------------------------------------
// The teacher can take it back off.
// ---------------------------------------------------------------------------

test('a reset clears the override', () => {
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    d.s._clearScaffoldingBump(true);
    assert.equal(d.s._getScaffoldOverride(), null);
    assert.equal(d.stored(), null);
});

test('the student is told, once', () => {
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    d.hints.length = 0;
    d.s._clearScaffoldingBump(true);
    assert.equal(d.hints.length, 1);
    assert.match(d.hints[0], /back to normal/i);
    // A reset with nothing to reset says nothing — a backlog doc replayed on
    // reload must not toast at a student who never had a bump.
    d.hints.length = 0;
    d.s._clearScaffoldingBump(true);
    assert.equal(d.hints.length, 0);
});

test('a backlog reset applies silently', () => {
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    d.hints.length = 0;
    d.s._clearScaffoldingBump(false);
    assert.equal(d.s._getScaffoldOverride(), null, 'still applied');
    assert.equal(d.hints.length, 0, 'just not announced');
});

test('the listener routes the reset kind', () => {
    const body = code(APP);
    assert.match(body, /\} else if \(data\.kind === 'scaffolding-reset'\) \{\s*\n[\s\S]{0,80}?this\._clearScaffoldingBump\(isLive\);/);
    assert.match(body, /if \(data\.kind === 'scaffolding-bump'\) \{/, 'and the bump still works');
});

test('the reset re-renders at the ASSIGNED level, not a hardcoded one', () => {
    const fn = code(method(APP, '_clearScaffoldingBump'));
    // Asked from the one method the load path asks too (the class's arm can decide it: same-tool-study.test.mjs).
    assert.match(fn, /const level = this\._scaffoldingLevelNow\(\);/);
    const now = code(method(APP, '_scaffoldingLevelNow'));
    assert.match(now, /window\.ResearchConfig\.getScaffoldingLevel\(week, arm\)\.toLowerCase\(\)/);
    assert.match(now, /\(week <= 3\) \? 'high' : 'low';/);
    // And it must not cost the team what they have written.
    assert.match(fn, /this\.switchScaffoldLevel\(level, \{ preserveWork: true \}\)/);
});

// ---------------------------------------------------------------------------
// Both teacher controls.
// ---------------------------------------------------------------------------

test('the dashboard Low button sends a reset instead of nothing', () => {
    const body = code(DASH);
    assert.match(body, /const kind = \(level === 'high'\) \? 'scaffolding-bump' : 'scaffolding-reset';/);
    // The old branch told the teacher it had not been delivered — accurate at
    // the time, which is why it had to change rather than be deleted.
    assert.ok(!/Lowering scaffolding is not yet delivered/.test(body));
    assert.ok(!/lowering is not yet sent to student devices/.test(body));
});

// REWRITTEN. The case pinned the attention queue's `lower-scaffolding`
// action sending a reset. That control is the idle-writer card's button,
// labelled "Add scaffolding" ("Αύξησε υποστήριξη"), and a reset gave a
// stalled team nothing. It is `add-scaffolding` now and sends the bump the
// dashboard's HIGH button sends; the dashboard's LOW button is the reset
// (above), so the teacher can still take the support back off.
// tests/unit/idle-writer-add-scaffolding.test.mjs runs both writers.
test('the attention queue\'s "Add scaffolding" control raises, as the dashboard\'s HIGH does', () => {
    const body = code(QUEUE);
    // The old id survives only as an alias that falls into the same branch,
    // for a spec a browser cached before the rename.
    assert.match(body, /case 'lower-scaffolding':\s*case 'add-scaffolding':/,
        'the old id must run the "Add" branch, never a branch of its own');
    const at = body.indexOf("case 'add-scaffolding':");
    assert.notEqual(at, -1);
    const branch = body.slice(at, body.indexOf("case '", at + 1));
    assert.match(branch, /kind: 'scaffolding-bump',/);
    assert.match(branch, /delta: 1,/);
    assert.ok(!/kind: 'scaffolding-reset'/.test(branch), 'the "Add" control sent a reset');
    assert.match(branch, /Writing support raised for the current lesson/);
    assert.match(branch, /Η βοήθεια στο γράψιμο αυξήθηκε για το τρέχον μάθημα/, 'in Greek too');
});

test('"lower" means back to ASSIGNED, never below it', () => {
    // The research constraint. A teacher may add support beyond the assigned
    // level and take it away again; forcing a team BELOW their condition would
    // be changing the manipulation mid-study.
    assert.match(APP, /pushing a team BELOW their assigned level/);
    assert.match(DASH, /Low is `scaffolding-reset`, not "force LOW"/);
    // Nothing anywhere writes an override of 'low'.
    const everywhere = [APP, DASH, QUEUE].map(code).join('\n');
    assert.ok(!/_writeScaffoldOverride\('low'/.test(everywhere));
});

test('the interventions rule needs no change for the new kind', () => {
    // It is key-free, so a new kind writes without a rules deploy — worth
    // pinning, because a key-locked rule would have made the fix silently
    // file nothing.
    const rules = read('firestore.rules');
    const at = rules.indexOf('match /interventions/{interventionId} {');
    assert.notEqual(at, -1);
    const block = rules.slice(at, rules.indexOf('\n    }', at));
    // The team's own teacher (teamStaff), still with no key list.
    assert.match(block, /allow create: if teamStaff\(request\.resource\.data\.get\('teamId', ''\)\);/);
    assert.ok(!/hasOnly/.test(block));
});
