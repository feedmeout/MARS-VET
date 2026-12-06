/**
 * MARSVET_clearDemoResidue wiped a hardcoded nine-key list, and demo
 * play writes far more than nine keys.
 *
 *     ['__fakefs', 'marsvet-demo-touched', 'marsvet_teams', 'marsvet-team',
 *      'marsvet-team-name', 'marsvet-condition', 'marsvet-condition-assignments',
 *      'marsvet-active-scenario', 'la_demo_session_ids']
 *
 * It missed marsvet-student-id, marsvet-participant-id,
 * marsvet-completed-scenarios, marsvet-responses, marsvet-current-week,
 * marsvet-session-timer, marsvet-live-cache, marsvet_research_consent,
 * marsvet_guest_mode, the mvet:tapped:* observation marks, the
 * marsvet:findings:* report drafts and marsvet-scaffold-override-*.
 *
 * So a real student on the same browser inherited the demo as their own:
 * events logged under the DEMO's pseudonym (identity collision in the research
 * data), demo-completed weeks shown as done, demo drafts pre-filled — and via
 * marsvet_research_consent / marsvet_guest_mode the demo's consent decision
 * applied, so the student was silently auto-consented, or stuck in guest mode
 * with analytics off and no consent screen left to fix it.
 *
 * The same file's MARSVET_clearStudentState already did the keyspace sweep
 * correctly, with a PRESERVE set that has been reasoned about. A fixed list
 * was the wrong shape from the start.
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
const CONFIG = read('ar-app/firebase-config.js');

/**
 * firebase-config.js in a realm, with a real Map-backed localStorage. Only the
 * function definitions are wanted — the boot gate at the bottom reads
 * sessionStorage, which the fake reports as absent.
 */
function realm(seed = {}, { failAfter = null } = {}) {
    const store = new Map(Object.entries(seed));
    let writes = 0;
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            get length() { return store.size; },
            key: (i) => [...store.keys()][i] ?? null,
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => { store.set(k, String(v)); },
            removeItem: (k) => {
                if (failAfter !== null && ++writes > failAfter) throw new Error('quota');
                store.delete(k);
            },
        },
        sessionStorage: { getItem: () => null, setItem() {} },
        document: { write() {}, addEventListener() {} },
        JSON, Object, Array, String, Number, Set, Map, Math, Date,
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(CONFIG, ctx);
    return { ctx, store };
}

/** Everything a demo play flow leaves behind, per the audit. */
const DEMO_RESIDUE = {
    '__fakefs': '{}',
    'marsvet-demo-touched': '1',
    'marsvet_teams': '[{"id":"demo"}]',
    'marsvet-team': '{"teamId":"demo"}',
    'marsvet-team-name': 'Demo Team',
    'marsvet-condition': '{"condition":"AR_ASYMMETRIC"}',
    'marsvet-condition-assignments': '{}',
    'marsvet-active-scenario': 'hvac-refrigeration-01',
    'la_demo_session_ids': '["demo_1"]',
    // The twelve the fixed list missed.
    'marsvet-student-id': 'demo-student',
    'marsvet-participant-id': 'S042',
    'marsvet-completed-scenarios': '["hvac-refrigeration-01"]',
    'marsvet-responses': '{"loc0":"demo text"}',
    'marsvet-current-week': '3',
    'marsvet-session-timer': '{"remaining":900}',
    'marsvet-live-cache': '{}',
    'marsvet_research_consent': '{"dataCollection":true}',
    'marsvet_guest_mode': 'true',
    'mvet:tapped:hvac-refrigeration-01::0': '["h1"]',
    'marsvet:findings:hvac-refrigeration-01::navigator': 'demo findings',
    'marsvet-scaffold-override-hvac-refrigeration-01': 'high',
};

const MISSED_BY_THE_OLD_LIST = [
    'marsvet-student-id', 'marsvet-participant-id', 'marsvet-completed-scenarios',
    'marsvet-responses', 'marsvet-current-week', 'marsvet-session-timer',
    'marsvet-live-cache', 'marsvet_research_consent', 'marsvet_guest_mode',
    'mvet:tapped:hvac-refrigeration-01::0',
    'marsvet:findings:hvac-refrigeration-01::navigator',
    'marsvet-scaffold-override-hvac-refrigeration-01',
];

test('every key the demo wrote is now cleared', () => {
    // The finding, in one assertion.
    const { ctx, store } = realm({ ...DEMO_RESIDUE });
    ctx.window.MARSVET_clearDemoResidue();
    for (const key of Object.keys(DEMO_RESIDUE)) {
        assert.equal(store.has(key), false, `${key} must not survive a demo`);
    }
});

test('the OLD fixed list really left twelve keys behind — demonstrated', () => {
    const OLD = ['__fakefs', 'marsvet-demo-touched', 'marsvet_teams', 'marsvet-team',
                 'marsvet-team-name', 'marsvet-condition', 'marsvet-condition-assignments',
                 'marsvet-active-scenario', 'la_demo_session_ids'];
    const survivors = Object.keys(DEMO_RESIDUE).filter(k => !OLD.includes(k));
    assert.deepEqual(survivors.sort(), [...MISSED_BY_THE_OLD_LIST].sort());
});

test('the consent decision does not carry over — the worst of them', () => {
    // Inheriting marsvet_research_consent auto-consents a student who was
    // never asked; inheriting marsvet_guest_mode leaves them tracked by
    // nothing, with no consent screen left to fix it.
    const { ctx, store } = realm({
        'marsvet-demo-touched': '1',
        'marsvet_research_consent': '{"dataCollection":true}',
        'marsvet_guest_mode': 'true',
    });
    ctx.window.MARSVET_clearDemoResidue();
    assert.equal(store.has('marsvet_research_consent'), false);
    assert.equal(store.has('marsvet_guest_mode'), false);
});

test('the demo pseudonym does not become the next student\'s', () => {
    const { ctx, store } = realm({ 'marsvet-demo-touched': '1',
                                   'marsvet-participant-id': 'S042',
                                   'marsvet-student-id': 'demo-student' });
    ctx.window.MARSVET_clearDemoResidue();
    assert.equal(store.has('marsvet-participant-id'), false);
    assert.equal(store.has('marsvet-student-id'), false);
});

test('a real student\'s session archive survives the demo cleanup', () => {
    // A browser can hold both. Cleaning up after a demo must not destroy a
    // real student's local history — which a blanket la_* sweep would.
    const { ctx, store } = realm({
        'marsvet-demo-touched': '1',
        'la_sessions': '["demo_1","sess_real"]',
        'la_session_demo_1': '{"session":{}}',
        'la_session_sess_real': '{"session":{"participantId":"S001"}}',
    });
    ctx.window.MARSVET_clearDemoResidue();
    assert.equal(store.get('la_sessions'), '["sess_real"]');
    assert.equal(store.has('la_session_demo_1'), false);
    assert.equal(store.has('la_session_sess_real'), true, 'the real session must survive');
});

test('the TEACHER\'s hub state on this shared origin survives', () => {
    // The demo sweep can fire when a teacher opens the hub after someone
    // abandoned a demo. Wiping their classes would be a far worse bug than
    // the one being fixed.
    const { ctx, store } = realm({
        'marsvet-demo-touched': '1',
        'marsvet-classes': '[{"id":"c1"}]',
        'marsvet-classes-v2': '[{"id":"c1"}]',
        'marsvet-selected-class': 'c1',
        'marsvet-admin': '1',
        'marsvet_language': 'el',
    });
    ctx.window.MARSVET_clearDemoResidue();
    for (const key of ['marsvet-classes', 'marsvet-classes-v2',
                       'marsvet-selected-class', 'marsvet-admin', 'marsvet_language']) {
        assert.equal(store.has(key), true, `${key} belongs to the teacher, not the demo`);
    }
});

test('un-flushed queues survive — they have no server copy', () => {
    // marsvet-erasure-queue holds PENDING GDPR requests; marsvet-offline-queue
    // is the legacy key an earlier OfflineManager wrote (removed under an earlier fix —
    // the live analytics queue is marsvet-fb-offline-queue), preserved so an
    // older build's leftover is never swept.
    const { ctx, store } = realm({
        'marsvet-demo-touched': '1',
        'marsvet-erasure-queue': '[{"uid":"u1"}]',
        'marsvet-offline-queue': '[{"type":"event"}]',
    });
    ctx.window.MARSVET_clearDemoResidue();
    assert.equal(store.has('marsvet-erasure-queue'), true);
    assert.equal(store.has('marsvet-offline-queue'), true);
});

test('the shared research-id map is NOT wiped', () => {
    // A demo does add an entry, but the shared map holds every real class's
    // pseudonym mappings. Losing it is far worse than one inert stale row —
    // and clearing marsvet-participant-id is what actually stops the next
    // user inheriting the demo's identity.
    const { ctx, store } = realm({
        'marsvet-demo-touched': '1',
        'marsvet_pseudonymised_ids': '{"students":{"real":"S001"}}',
    });
    ctx.window.MARSVET_clearDemoResidue();
    assert.equal(store.get('marsvet_pseudonymised_ids'), '{"students":{"real":"S001"}}');
});

test('the demo sweep drops the owner MARKER, not the classes', () => {
    // The demo now seeds marsvet-classes so the teacher view has something to
    // show. Wiping that key would be the wrong cleanup: a real teacher's
    // classes can be in the same array on a shared browser, and the sweep's
    // PRESERVE set exists precisely to stop that. Dropping the stale demo
    // CLAIM is what is needed; an earlier fix's per-class ownerUid filter removes the
    // demo's entry and keeps the teacher's, in one pass.
    const { ctx, store } = realm({
        'marsvet-demo-touched': '1',
        'marsvet-classes': '[{"id":"C00","ownerUid":"fake-teacher-uid"}]',
        'marsvet-classes-owner-uid': 'fake-teacher-uid',
    });
    ctx.window.MARSVET_clearDemoResidue();
    assert.equal(store.has('marsvet-classes-owner-uid'), false,
        'a stale demo claim must not make a real teacher\'s cache look foreign');
    assert.equal(store.has('marsvet-classes'), true,
        'but the classes array itself survives — the owner sweep filters it by owner');
});

test('a STUDENT handover still preserves a teacher\'s classes', () => {
    // The alsoRemove list must not leak into the ordinary sweep — that is
    // exactly the "wiping the teacher's classes" failure the fix guards against.
    const { ctx, store } = realm({
        'marsvet-classes': '[{"id":"C01","name":"Real Class"}]',
        'marsvet-selected-class': 'C01',
        'marsvet-team': '{"teamId":"t1"}',
    });
    ctx.window.MARSVET_clearStudentState();
    assert.equal(store.has('marsvet-classes'), true);
    assert.equal(store.has('marsvet-selected-class'), true);
    assert.equal(store.has('marsvet-team'), false, 'and the student key still goes');
});

test('demo-fabricated shared maps ARE wiped', () => {
    // marsvet_teams and marsvet-condition-assignments are preserved for a
    // student handover, but a demo's copies are invented — and the old fixed
    // list removed both, so the removal is not a behaviour change.
    const { ctx, store } = realm({
        'marsvet-demo-touched': '1',
        'marsvet_teams': '[{"id":"demo"}]',
        'marsvet-condition-assignments': '{"demo":"AR_ASYM"}',
    });
    ctx.window.MARSVET_clearDemoResidue();
    assert.equal(store.has('marsvet_teams'), false);
    assert.equal(store.has('marsvet-condition-assignments'), false);
});

test('a half-failed sweep leaves the marker, so it retries', () => {
    // The gate fires at most once because the sweep removes the marker. If
    // the sweep died halfway — storage full, quota, a throw mid-loop — the
    // marker was already gone and the residue was never cleaned on any later
    // load. It is now removed LAST, and only once everything else succeeded.
    const { ctx, store } = realm({ ...DEMO_RESIDUE }, { failAfter: 3 });
    ctx.window.MARSVET_clearDemoResidue();
    assert.equal(store.has('marsvet-demo-touched'), true,
        'the marker must survive a failed sweep so the next load retries');
});

test('a clean sweep DOES clear the marker', () => {
    const { ctx, store } = realm({ ...DEMO_RESIDUE });
    ctx.window.MARSVET_clearDemoResidue();
    assert.equal(store.has('marsvet-demo-touched'), false, 'no reason to retry');
});

test('it defers to the one sweep instead of listing keys again', () => {
    // The structural point: a key added by a future module is swept by
    // default now, rather than missed until someone notices.
    const body = CONFIG.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const at = body.indexOf('window.MARSVET_clearDemoResidue = function () {');
    assert.notEqual(at, -1);
    // End anchored on the DEFINITION. The bare name finds the CALL inside the
    // very function, so the slice stopped before the thing under test.
    const fn = body.slice(at, body.indexOf('window.MARSVET_clearStudentState = function', at));
    assert.match(fn, /window\.MARSVET_clearStudentState\(\{/);
    assert.ok(!/'marsvet-team-name'/.test(fn), 'the fixed list must be gone');
    assert.ok(!/'marsvet-active-scenario'/.test(fn));
});

test('alsoRemove only drops what the caller names', () => {
    // The new option must not weaken the handover sweep, which has no
    // business dropping anything from PRESERVE.
    const { ctx, store } = realm({
        'marsvet_teams': '[{"id":"real"}]',
        'marsvet-team': '{"teamId":"t1"}',
    });
    ctx.window.MARSVET_clearStudentState();
    assert.equal(store.has('marsvet_teams'), true, 'preserved by default');
    assert.equal(store.has('marsvet-team'), false, 'and the student key still goes');
});

test('the sweep reaches every app prefix the demo can write', () => {
    // mvet: and marsvet: (colon) are easy to forget — the old list had none
    // of them.
    const { ctx, store } = realm({
        'marsvet-demo-touched': '1',
        'mvet:tapped:x::0': '["h1"]',
        'mvet_other': '1',
        'mars-vet-legacy': '1',
        'marsvet:findings:x::navigator': 'text',
        'leaderboard_snapshot_demo': '{}',
    });
    ctx.window.MARSVET_clearDemoResidue();
    for (const key of ['mvet:tapped:x::0', 'mvet_other', 'mars-vet-legacy',
                       'marsvet:findings:x::navigator', 'leaderboard_snapshot_demo']) {
        assert.equal(store.has(key), false, `${key} must be swept`);
    }
});
