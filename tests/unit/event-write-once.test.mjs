/**
 * Fails against the unmodified tree: 2 of 16.
 * Each event and each sharing row is written once.
 *
 * Walking one student in a real AR_ASYMMETRIC team through "Mark shared with my
 * team", the AR view and back must leave one rashomon_sharing row, with its team
 * and week.
 *  1. TWO WRITERS, ONE BOOKKEEPING. logEvent sends every event to
 *     FirebaseService.saveEvent() at once AND appends it to the localStorage array
 *     that syncLocalStorageToFirebase() replays on the next page load. The live
 *     write marks the event, and the replay skips marked events. A page that
 *     closes before the answer came cannot mark it, so the event is also stored
 *     under its own id: in a trial lesson of 8 phones on 1 January 2027, 915
 *     events were 1,046 documents, each copy under a random id, and every count
 *     taken from the raw documents was too high.
 *     The mark cannot be arithmetic: it is an INDEX into an array that
 *     saveToLocalStorage reslices under quota pressure and that startSession
 *     replaces wholesale on a tab resume, so the flag travels with the event.
 *     analytics/teacher-dashboard.html dedupes by eventId defensively as well.
 *  2. THE DUPLICATE-SHARE GUARD SURVIVES THE NAVIGATION. The AR round trip is a
 *     real page navigation: index.html boots, init runs, _sharingHistory is empty.
 *     The guard therefore reads a ledger that survives a reload, scoped to this
 *     scenario AND this week, and not _sharingHistory alone (reset in init).
 *  3. TEAM AND WEEK ON THE ROW. init()'s options argument is the only way _teamId
 *     and _sessionNumber are set, so every call site, including the station
 *     page's start of the Rashomon engine (js/briefing-v3.js roleCard, case 13,
 *     app._rashomonOptions()), passes it. The sharing row is the AR_ASYMMETRIC
 *     arm's own instrument and the team is its unit of analysis, so team_id and
 *     session_number must not be null:
 *       team_id="T001" session_number=1 loc=0 role=navigator order=1
 * The share guard lives in rashomon-narrative.js, and the button's done state
 * (briefing-v3 shareButton) reads isPerspectiveShared.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const FS = read('ar-app/analytics/firebase-service.js');
const LA = read('ar-app/analytics/la-module.js');
const RN = read('ar-app/js/rashomon-narrative.js');
const APP = appSource();
const BV3 = read('ar-app/js/briefing-v3.js');
const SV = read('ar-app/scene-viewer.html');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

/** A method body, anchored on its DEFINITION instead of a call site. */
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
    const at = fs.indexOf('const unsent = (parsed.events || [])');
    assert.notEqual(at, -1);
    const region = fs.slice(at, at + 700);
    assert.match(region, /\.filter\(\(e\) => !\(e && e\._synced\)\)/);
    assert.doesNotMatch(region, /\.slice\(/, 'a stale index must not hide unsent events');
});

test('and the replay marks confirmed ids in the current copy', () => {
    const fs = code(FS);
    assert.match(fs, /sent\.has\(e\.eventId\)\) e\._synced = true/);
    assert.match(fs, /mark\(current\.events\)/);
});

test('the flag is writer bookkeeping and never reaches the research data', () => {
    const b = body(code(FS), '_eventDoc(event) {');
    assert.match(b, /const \{ _synced, \.\.\.rest \} = event \|\| \{\};/,
        'stripped, not spread');
    assert.match(b, /savedAt: firebase\.firestore\.FieldValue\.serverTimestamp\(\)/);
});

test('both writers build the document the same way', () => {
    // Two literals maintained separately would diverge. A field
    // added to one and not the other is a schema split down the middle of
    // one collection.
    const fs = code(FS);
    assert.match(fs, /await this\._eventRef\(event\)\.set\(this\._eventDoc\(event\)\)/);
    assert.match(fs, /batch\.set\(this\._eventRef\(event\), this\._eventDoc\(event\)\)/);
    // No third one beside them.
    assert.equal(fs.split('this._eventDoc(event)').length - 1, 2);
    assert.equal(fs.split("collection('events').add(").length - 1, 0);
});

// Fails against the unmodified tree: 1 of 1.
test('an event sent a second time, live, from the queue or by a replay, is still one document', async () => {
    const docs = new Map();
    const put = (id, data) => docs.set(id || 'random_' + docs.size, data);
    const stored = new Map();
    const ctx = withMV(vm.createContext({
        window: { addEventListener() {} }, console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (stored.has(k) ? stored.get(k) : null),
            setItem: (k, v) => stored.set(k, String(v)),
            removeItem: (k) => stored.delete(k),
        },
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 'now' } } },
        setTimeout, clearTimeout,
    }));
    ctx.window.localStorage = ctx.localStorage;
    vm.runInContext(FS + '\nthis.S = FirebaseService;', ctx);
    const svc = new ctx.S();
    svc._isWriteBlocked = () => false;
    svc.saveSession = async () => true;
    svc.db = {
        collection: () => ({
            doc: (id) => ({ id, set: async (data) => put(id, data) }),
            add: async (data) => put(null, data),
        }),
        batch() {
            const rows = [];
            return { set: (ref, data) => rows.push([ref.id, data]), commit: async () => rows.forEach((row) => put(...row)) };
        },
    };
    const event = { eventId: 'evt_1_abc', sessionId: 's1', teacherUid: 't1', eventType: 'decision_made', data: { optionId: 'b' } };
    // The page closes before the answer: saved, and not marked as saved.
    stored.set('la_sessions', '["s1"]');
    stored.set('la_session_s1', JSON.stringify({ session: { sessionId: 's1' }, events: [event] }));
    assert.equal(await svc.saveEvent(event), true);
    await svc.syncLocalStorageToFirebase();
    svc.offlineQueue = [{ type: 'event', data: event }];
    await svc.processOfflineQueue();
    assert.deepEqual([...docs.keys()], ['evt_1_abc']);
    assert.equal(docs.get('evt_1_abc').data.optionId, 'b');
    // A row with no id of its own (an old queue) is still kept.
    svc.offlineQueue = [{ type: 'event', data: { eventType: 'session_start' } }];
    await svc.processOfflineQueue();
    assert.equal(docs.size, 2);
});

test('and the export collapses any duplicate that still reaches it', () => {
    // Either source can have duplicate events from a retried write.
    const rae = read('ar-app/analytics/research-analytics-export.js');
    const b = code(rae);
    const at = b.indexOf('async getEvents(dateRange = null) {');
    assert.notEqual(at, -1);
    const fn = b.slice(at, b.indexOf('\n    }', at));
    // Deduped and ordered, cut to the chosen study's days, then handed to the
    // team-report credit (REPORT-CREDIT-RECORDER), which moves reports between
    // sessions but never adds or drops an event.
    assert.match(fn, /const ordered = this\._dedupeByEventId\(events\)\.sort\(/);
    assert.match(fn, /return this\._creditTeamReports\(this\._cutToStudy\(ordered, 'timestamp'\), dateRange\);/);
    assert.ok(!/^\s*return events;\s*$/m.test(fn), 'raw events must not be returned');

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
    // Three call sites, and options is the only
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
    withMV(vm.createContext(ctx));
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
    assert.match(b, /sessionNumber: this\._roleClaimWeek \?\? this\.getCurrentWeek\(\)/);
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
