/**
 * The study counted a lot of things twice.
 *
 * Measured on the emulator, one student in a real AR_ASYMMETRIC team. They
 * press "Mark shared with my team" once, then open the AR view and come back,
 * pressing NOTHING:
 *
 *   after one share ........................ 1 rashomon_sharing row
 *   after the AR trip, before any press .... 2      ← a share nobody made
 *   after pressing once more ............... 3
 *
 * Three separate defects in one measurement.
 *
 * 1. TWO WRITERS, NO SHARED BOOKKEEPING. logEvent sends every event to
 *    FirebaseService.saveEvent() the moment it happens AND appends it to the
 *    localStorage array that syncLocalStorageToFirebase() replays on the next
 *    page load. Only the replay ever advanced la_synced_count_*, so on every
 *    load each event since the previous one was past the mark, was re-pushed,
 *    and — event docs get random ids — landed as a SECOND document. The AR
 *    round trip is the core per-location loop, so the re-push ran several times a
 *    lesson and inflated every count derived from raw event docs. The
 *    codebase already knew: analytics/teacher-dashboard.html dedupes by
 *    eventId defensively and says why. The exports do not.
 *
 *    The mark could not be fixed by arithmetic: it is an INDEX into an array
 *    that saveToLocalStorage reslices under quota pressure, and that
 *    startSession replaces wholesale on a tab resume. The flag travels with
 *    the event instead.
 *
 * 2. THE DUPLICATE-SHARE GUARD DID NOT SURVIVE THE NAVIGATION. The fix keyed it
 *    on _sharingHistory, described as "scenario-scoped (reset only in init)".
 *    The AR round trip is a real page navigation: index.html boots, init runs,
 *    the array is empty. What stood in for it was the teamShares listener —
 *    a network round trip, against a button briefing-v2 renders enabled
 *    immediately, so it only ever covered a student slower than Firestore.
 *
 * 3. NO TEAM AND NO WEEK ON THE ROW. init()'s options argument is the only
 *    way _teamId and _sessionNumber are ever set, and it was added for
 *    scene-viewer alone. Both shell call sites passed three arguments, so
 *    every row written from index.html — the surface the share button lives
 *    on — carried team_id: null, session_number: null, while the event
 *    envelope beside it carried teamId "T001". The sharing row is the AR_ASYMMETRIC
 *    arm's own instrument and the team is its unit of analysis.
 *
 * After, same journey: 1 row, then 1, then 1, reading
 *   team_id="T001" session_number=1 loc=0 role=navigator order=1
 *
 * Rewritten 3 Dec 2026 for the v3 station page: briefing-v2.js is gone, and
 * the station page's own start of the Rashomon engine (for a student whose
 * path did not start it) is in js/briefing-v3.js roleCard. Case 13 reads it
 * there and runs it: the engine started from the station page carries the
 * team and the week (app._rashomonOptions()), as the other two call sites
 * do. Every other case is unchanged; the share guard still lives in
 * rashomon-narrative.js, and the button's done state (briefing-v3
 * shareButton) still reads isPerspectiveShared, as briefing-v2's did.
 *
 * Checked by mutation (3 Dec 2026, scratch copy): roleCard starting the
 * engine without the options argument fails case 13.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const FS = read('ar-app/analytics/firebase-service.js');
const LA = read('ar-app/analytics/la-module.js');
const RN = read('ar-app/js/rashomon-narrative.js');
const APP = read('ar-app/app.js');
const BV3 = read('ar-app/js/briefing-v3.js');
const SV = read('ar-app/scene-viewer.html');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

/** A method body, anchored on its DEFINITION rather than a call site. */
const body = (src, sig, indent = '    ') => {
    const at = src.indexOf('\n' + indent + sig);
    assert.notEqual(at, -1, `${sig} must still be defined`);
    return src.slice(at, src.indexOf('\n' + indent + '}', at));
};

// ── 1. one event, one document ───────────────────────────────────────────

test('a confirmed live write is remembered on the event itself', () => {
    const la = code(LA);
    const at = la.indexOf('window.FirebaseService.saveEvent(event)');
    assert.notEqual(at, -1, 'the live write must still happen');
    const region = la.slice(at - 200, at + 600);
    assert.match(region, /\.then\(\(ok\) => \{/);
    assert.match(region, /if \(ok !== true \|\| event\._synced\) return;/,
        'only a CONFIRMED write counts, and only once');
    assert.match(region, /event\._synced = true;/);
    assert.match(region, /this\.saveToLocalStorage\(\);/,
        'the array holds the same object, so one re-save persists the flag');
});

test('saveEvent says whether the event actually landed', () => {
    // The flag above is only as good as saveEvent's answer. Returning undefined on
    // failure would mark a lost event as synced and retire it from the replay.
    const b = body(code(FS), 'async saveEvent(event) {');
    assert.match(b, /return true;/, 'success');
    const fails = (b.match(/return false;/g) || []).length;
    assert.equal(fails, 3, 'blocked, no db, and the catch — all three say no');
    assert.match(b, /this\._enqueueOffline\(\{ type: 'event', data: event \}\)/,
        'a failed write still goes to the queue, which is its retry');
});

test('the replay skips what the live write already landed', () => {
    const fs = code(FS);
    const at = fs.indexOf('const hwKey = `la_synced_count_${sessionId}`;');
    assert.notEqual(at, -1);
    const region = fs.slice(at, at + 700);
    assert.match(region, /\.filter\(\(e\) => !\(e && e\._synced\)\)/);
    assert.match(region, /\.slice\(already\)/, 'the mark stays as the legacy backstop');
});

test('and the mark then covers everything it examined', () => {
    // `already + freshEvents.length` was the count BEFORE the filter, so the
    // skipped events would be re-examined on every later load forever.
    const fs = code(FS);
    assert.match(fs, /localStorage\.setItem\(hwKey, String\(\(parsed\.events \|\| \[\]\)\.length\)\)/);
    assert.ok(!/setItem\(hwKey, String\(already \+ freshEvents\.length\)\)/.test(fs));
});

test('the flag is writer bookkeeping and never reaches the research data', () => {
    const b = body(code(FS), '_eventDoc(event) {');
    assert.match(b, /const \{ _synced, \.\.\.rest \} = event \|\| \{\};/,
        'stripped, not spread');
    assert.match(b, /savedAt: firebase\.firestore\.FieldValue\.serverTimestamp\(\)/);
});

test('both writers build the document the same way', () => {
    // They diverged before: two literals, maintained separately. A field
    // added to one and not the other is a schema split down the middle of
    // one collection.
    const fs = code(FS);
    assert.match(fs, /await this\.db\.collection\('events'\)\.add\(this\._eventDoc\(event\)\)/);
    assert.match(fs, /batch\.set\(eventsRef\.doc\(\), this\._eventDoc\(event\)\)/);
});

test('and the export collapses any duplicate that still reaches it', () => {
    // Belt as well as braces. getEvents merges localStorage and Firestore,
    // two sources that overlap by construction — every Firestore doc was
    // written from the same array being read from disk — and nothing deduped
    // them, so an export run on a machine that had itself been in a lesson
    // counted its own events twice, before any double-write.
    const rae = read('ar-app/analytics/research-analytics-export.js');
    const b = code(rae);
    const at = b.indexOf('async getEvents(dateRange = null) {');
    assert.notEqual(at, -1);
    const fn = b.slice(at, b.indexOf('\n    }', at));
    assert.match(fn, /return this\._dedupeByEventId\(events\);/);
    assert.ok(!/^\s*return events;\s*$/m.test(fn), 'the raw merge must not be returned');

    const d = body(b, '_dedupeByEventId(events) {');
    assert.match(d, /const id = e && e\.eventId;/, 'the only field stable across both copies');
    assert.match(d, /if \(!id\) \{ out\.push\(e\); continue; \}/,
        'a pre-eventId record is kept, not collapsed on some other guess');
    assert.match(d, /if \(seen\.has\(id\)\) continue;/);
});

// ── 2. the share guard across the navigation ─────────────────────────────

test('the duplicate-share guard reads a source that survives a reload', () => {
    const b = code(RN);
    const at = b.indexOf('const loggedHere = this._sharingHistory.find(');
    assert.notEqual(at, -1);
    assert.match(b.slice(at, at + 300), /\|\| this\._persistedShare\(role\);/,
        'in-memory OR persisted — the AR round trip empties the first');
});

test('the ledger is scoped to this scenario AND this week', () => {
    // Unscoped, it would answer "have I ever shared at all" and silently
    // suppress next week's genuine share at the same station.
    const b = body(code(RN), '_shareLedger() {');
    assert.match(b, /raw\.scenarioId !== scenarioId/);
    assert.match(b, /raw\.week !== \(this\._sessionNumber == null \? null : this\._sessionNumber\)/);
    assert.match(b, /return null;/, 'a ledger from elsewhere is discarded, not migrated');
});

test('the ledger holds no research data of its own', () => {
    // The research record is the LA event. The ledger exists so that record is
    // written once — if it started carrying completeness or perspective text
    // there would be two answers to the same question.
    const b = body(code(RN), '_recordPersistedShare(role, method, timestamp) {');
    assert.match(b, /\{\s*at: timestamp, method: method\s*\}/);
    for (const forbidden of ['story_completeness', 'keyDetail', 'timeframe', 'sharing_order']) {
        assert.ok(!b.includes(forbidden), `${forbidden} belongs in the event, not the ledger`);
    }
});

test('it is recorded before anything downstream can throw', () => {
    const b = code(RN);
    const rec = b.indexOf('this._recordPersistedShare(role, sharingMethod, timestamp);');
    const la = b.indexOf("window.LA.logEvent('rashomon_sharing'");
    const cases = b.indexOf('window.CASES.trackInfoSharing(');
    assert.ok(rec !== -1 && la !== -1 && cases !== -1);
    assert.ok(rec < cases && rec < la,
        'a throw in CASES or LA must not leave the guard unarmed for the next press');
});

test('a share still writes exactly one event', () => {
    // The guard must refuse the SECOND row, never the first.
    const b = code(RN);
    assert.equal((b.match(/logEvent\('rashomon_sharing'/g) || []).length, 1);
});

// ── 3. the team and the week on the row ──────────────────────────────────

test('every Rashomon init passes the identity', () => {
    // Three call sites. Two passed three arguments, and options is the only
    // way _teamId and _sessionNumber are ever set.
    assert.match(code(APP), /window\.RashomonNarrative\.init\(scenario, this\.currentRole,\s*this\.currentLocationIndex, this\._rashomonOptions\(\)\)/);
    assert.match(code(BV3), /app\.currentLocationIndex \|\| 0,\s*\(typeof app\._rashomonOptions === 'function'\) \? app\._rashomonOptions\(\) : undefined\)/);
    assert.match(code(SV), /sessionNumber: isFinite\(rashomonWeek\) \? rashomonWeek : null/);
    // The station page's call, run: the engine it starts knows the team and week.
    const inits = [];
    const ctx = { console: { log() {}, warn() {}, error() {} }, document: { addEventListener() {}, getElementById: () => null } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.ConditionSystem = { isAsymmetric: () => true };
    ctx.RashomonNarrative = { isActive: () => false, init: (...a) => inits.push(a) };
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) vm.runInContext(read('ar-app/' + f), ctx);
    const scenario = { id: 'hvac-refrigeration-05' };
    ctx.MarsBriefingV3.roleCard({
        currentScenario: scenario, currentRole: 'navigator', currentLocationIndex: 1, currentLanguage: 'en',
        _rashomonOptions: () => ({ teamId: 'T001', sessionNumber: 1 }), _getEffectiveRoles: () => ['navigator'],
    }, { content: { roleExclusiveInfo: { navigator: { en: 'NAVIGATOR ONLY: x' } } } });
    assert.equal(inits.length, 1);
    assert.equal(inits[0][0], scenario);
    assert.deepEqual([inits[0][1], inits[0][2]], ['navigator', 1]);
    assert.deepEqual({ ...inits[0][3] }, { teamId: 'T001', sessionNumber: 1 }, 'the row is filed under the team and the week');
});

test('the shell helper names the team and the week', () => {
    const b = body(code(APP), '_rashomonOptions() {');
    assert.match(b, /teamId: this\.teamId \|\| null/);
    assert.match(b, /sessionNumber: this\.getCurrentWeek\(\)/);
});

test('the AR page reads the same week key the shell does', () => {
    // scene-viewer.html loads no app.js, so it cannot call getCurrentWeek().
    // If the two ever read different keys the same lesson would be filed
    // under two week numbers depending on which surface logged the share.
    assert.match(code(APP), /localStorage\.getItem\('marsvet-current-week'\) \|\| '1'/);
    assert.match(code(SV), /localStorage\.getItem\('marsvet-current-week'\) \|\| '1'/);
});

test('the row still prefers what the share itself recorded', () => {
    // _teamId is the fallback, not the source — a share logged before the
    // team resolved must not be retro-labelled with a team it did not have.
    const b = code(RN);
    assert.match(b, /const entryTeamId = entry\.team_id \|\| this\._teamId \|\| null;/);
    assert.match(b, /session_number: entry\.session_number != null \? entry\.session_number : \(this\._sessionNumber != null \? this\._sessionNumber : null\)/);
});
