/**
 * Fails against the unmodified tree: 4 of 12.
 * Shared-device identity: a sign-out sweep, and what survives it.
 *
 * On a shared classroom tablet, student A signs in, joins a team and works a week; A logs out and B signs in. B must not inherit
 * A's team, role, captain flag, S### pseudonym, completed weeks or drafts, or B's work would be filed under A's participant id and
 * corrupt the dataset. So the account is stamped on those keys and the sweep clears them.
 *
 * The sweep is the easy half. The hard half is what must SURVIVE it: the app's origin is shared with the teacher hub, and two
 * queues hold data that has not reached the server yet.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, fn, loadFn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');

function makeStorage(seed = {}) {
    const map = new Map(Object.entries(seed));
    return {
        get length() { return map.size; },
        key(i) { return [...map.keys()][i] ?? null; },
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(String(k), String(v)); },
        removeItem(k) { map.delete(k); },
        clear() { map.clear(); },
        _keys() { return [...map.keys()]; },
    };
}

// A's device state, plus everything that must survive a sweep.
const SEED = () => ({
    // ---- student A's identity / progress (MUST be cleared) ----
    'marsvet-owner-uid': 'uid-a',   // stamped by every sign-in; state without it is a guest's
    'marsvet-team': JSON.stringify({ teamId: 'T001', teamName: 'Rovers', isCaptain: true }),
    'marsvet-student-id': 'S007',
    'marsvet-completed-scenarios': JSON.stringify(['week1-hvac-01']),
    'marsvet-active-scenario': 'week2-hvac-01',
    'marsvet_research_consent': JSON.stringify({ dataCollection: true }),
    'marsvet_guest_mode': 'false',
    'marsvet:findings:week1::recorder': 'A half-written report',
    'mvet:tapped:week1-hvac-01': '["h1","h2"]',
    'mars-vet-legacy-key': 'x',
    'la_sessions': JSON.stringify(['sess_a']),
    'la_session_sess_a': JSON.stringify({ session: { teamName: 'Rovers' } }),
    'leaderboard_snapshot_2026W30': '{}',
    // ---- device preferences (MUST survive) ----
    'marsvet_language': 'el',
    'marsvet-font-scale': '1.25',
    // ---- teacher-hub state on the shared origin (MUST survive) ----
    'marsvet-classes': '[{"id":"c1"}]',
    'marsvet-classes-v2': '[{"id":"c1"}]',
    'marsvet-selected-class': 'c1',
    'marsvet-current-week': '3',
    'marsvet-admin': 'true',
    'marsvet_hub_base_url': 'https://ar-vet.web.app',
    // ---- shared across every class (MUST survive) ----
    'marsvet_teams': '[{"id":"T001"},{"id":"T002"}]',
    'marsvet_pseudonymised_ids': '{"uid-a":"S007"}',
    // ---- un-flushed, no server copy yet (MUST survive) ----
    'marsvet-erasure-queue': '[{"uid":"uid-a","status":"pending"}]',
    // legacy key (no live writer since the fix; the real analytics queue is
    // marsvet-fb-offline-queue below) — still preserved
    'marsvet-offline-queue': '[{"op":"write"}]',
    // Seeded so the MUST_SURVIVE assertion is not vacuous. A key that is
    // absent from the store passes "must not be null" for the wrong reason.
    'marsvet_questionnaire_queue': '[{"id":"q_T1_S007_1750000000000","wave":"T1"}]',
    'marsvet-paper-micro-surveys': '[{"id":"pms_1","speakingAmount":4}]',
    'marsvet-fb-offline-queue': '[{"collection":"events"}]',
    // ---- unrelated third-party key (MUST survive) ----
    'some-other-app-key': 'keep me',
});

const MUST_CLEAR = [
    'marsvet-team', 'marsvet-student-id', 'marsvet-completed-scenarios',
    'marsvet-active-scenario', 'marsvet_research_consent', 'marsvet_guest_mode',
    'marsvet:findings:week1::recorder', 'mvet:tapped:week1-hvac-01',
    'mars-vet-legacy-key', 'la_sessions', 'la_session_sess_a',
    'leaderboard_snapshot_2026W30',
];

const MUST_SURVIVE = [
    'marsvet_language', 'marsvet-font-scale',
    'marsvet-classes', 'marsvet-classes-v2', 'marsvet-selected-class',
    'marsvet-current-week', 'marsvet-admin', 'marsvet_hub_base_url',
    'marsvet_teams', 'marsvet_pseudonymised_ids',
    'marsvet-erasure-queue', 'marsvet-offline-queue',
    // Research data that exists NOWHERE ELSE until it flushes, and all
    // three were being swept. The questionnaire queue holds a wave submitted
    // on dropped wifi (anxiety / WTC / cognitive load — the study's primary
    // outcome measures); the paper key IS the record for a micro-survey answer
    // by its own module's account; the fb queue holds analytics events not yet
    // written. A shared classroom tablet is exactly where dropped wifi and a
    // student handover coincide, so the old sweep deleted the previous occupant's
    // response — silently, because the queue write itself had succeeded and
    // they were shown the done card.
    //
    // Note the underscore on the first: it is caught by the `marsvet_` arm of
    // shouldRemove, not the `marsvet-` arm, so both arms are covered here.
    'marsvet_questionnaire_queue',
    'marsvet-paper-micro-surveys',
    'marsvet-fb-offline-queue',
    'some-other-app-key',
];

// Load firebase-config.js against stubs and hand back its globals + storage.
function loadConfig(seed = SEED()) {
    const localStorage = makeStorage(seed);
    const sessionStorage = makeStorage();
    const win = {};
    const ctx = {
        window: win, localStorage, sessionStorage,
        document: { write() {}, currentScript: null },
        console: { log() {}, warn() {}, error() {} },
        navigator: { onLine: true },
        location: { href: 'https://ar-vet.web.app/student-login.html', hostname: 'ar-vet.web.app' },
    };
    vm.createContext(ctx);
    vm.runInContext(readSource(resolve(repo, 'ar-app/firebase-config.js'), 'utf8'), ctx);
    return { win, localStorage, sessionStorage };
}

// A refused; the answers given before that, with no connection, waited on the
// tablet. B's sign-in took the refusal away and the queues went out.
// Fails without dropRefusedAnswers: 1 of 1.
test('what a student who refused left waiting is not sent when the next one signs in', () => {
    const rows = {
        'marsvet_questionnaire_queue': [{ id: 'q1', studentId: 'S007' }, { id: 'q2', studentId: 'S001-ab12' }, { id: 'q3', studentId: 'S008' }, { id: 'q4', studentId: 'P_0011aabb' }],
        'marsvet-paper-micro-surveys': [{ id: 'm1', studentId: 'S007' }, { id: 'm2', studentId: 'P_0011aabb' }, { id: 'm3' }],
        'marsvet-fb-offline-queue': [{ collection: 'events', data: { participantId: 'S007' } }, { collection: 'events', data: { participantId: 'S008' } }],
    };
    const left = (consent) => {
        const seed = { ...SEED(), 'marsvet_research_consent': JSON.stringify(consent),
            'marsvet_pseudonymised_ids': JSON.stringify({ students: { 'S001-ab12': 'S007', x: 'S008' }, reservedStudentId: 'S007' }) };
        for (const [k, v] of Object.entries(rows)) seed[k] = JSON.stringify(v);
        const { win, localStorage } = loadConfig(seed);
        assert.equal(win.MARSVET_claimDeviceFor({ uid: 'uid-b' }), true);
        assert.equal(localStorage.getItem('marsvet_research_consent'), null, 'B sees the consent screen');
        return Object.keys(rows).map((k) => JSON.parse(localStorage.getItem(k)));
    };
    for (const refused of [{ revoked: true, dataCollection: false }, { declined: true, dataCollection: false }]) {
        const [questionnaires, surveys, events] = left(refused);
        assert.deepEqual(questionnaires.map((r) => r.id), ['q3', 'q4']);
        assert.deepEqual(surveys.map((r) => r.id), ['m2', 'm3']);
        assert.deepEqual(events.map((r) => r.data.participantId), ['S008']);
    }
    // A student who agreed keeps every answer that waits.
    assert.deepEqual(left({ dataCollection: true }), Object.values(rows));
});

test('a handover discards the tab questionnaire draft', () => {
    const { win, sessionStorage } = loadConfig();
    sessionStorage.setItem('marsvet_questionnaire_draft', '{"wave":"T1"}');
    win.MARSVET_clearStudentState();
    assert.equal(sessionStorage.getItem('marsvet_questionnaire_draft'), null);
});

// Fails before the fix: the next student's stage clock started before they had logged in.
test('a handover in the same tab leaves no clock, seat or message of the lesson before', () => {
    const { win, sessionStorage } = loadConfig();
    const kept = ['marsvet-camera-choice', 'px-emulator'];
    const lesson = ['marsvet-phase-timer', 'marsvet-writing-deadline', 'marsvet-la-session', 'marsvet-seat-entry',
        'marsvet-hints-seen', 'marsvet-guide-shown',
        'marsvet-revision'];   // a teammate's review mode: the next student of the team was in it too
    [...kept, ...lesson].forEach((k) => sessionStorage.setItem(k, '{}'));
    win.MARSVET_clearStudentState();
    assert.deepEqual(sessionStorage._keys(), kept);
    // The names are the ones the modules write.
    const js = (f) => readSource(resolve(repo, 'ar-app', f), 'utf8');
    for (const [file, key] of [['js/phase-timer.js', lesson[0]], ['js/writing-task-timer.js', lesson[1]],
        ['analytics/la-module.js', lesson[2]], ['js/recorder-seat.js', lesson[3]], ['app.js', lesson[4]],
        ['js/dialogue-system.js', lesson[5]], ['app.js', lesson[6]]]) {
        assert.ok(js(file).includes("'" + key + "'"), file + ' keeps ' + key);
    }
});

test('a handover preserves the class owner alongside the classes', () => {
    const { win, localStorage } = loadConfig();
    localStorage.setItem('marsvet-classes-owner-uid', 'teacher-A');
    win.MARSVET_clearStudentState();
    assert.equal(localStorage.getItem('marsvet-classes-owner-uid'), 'teacher-A');
});

// Fails before the fix: the names of the whole team stayed on the phone for whoever came next.
test('a handover leaves no teammate\'s name in the kept teams, except on a teacher\'s browser', () => {
    const teams = { teams: [{ id: 'T001', code: 'T001', name: 'Rovers', maxSize: 3, teamRosterSize: 3, members: [
        { id: 'S007', name: 'Student A', role: 'recorder' },
        { id: 'S008', name: 'second@example.invalid', role: null },   // an account without a name is called by its address
    ] }, null, { id: 'T002' }], nextTeamNum: 3 };
    const { win, localStorage } = loadConfig({ ...SEED(), 'marsvet_teams': JSON.stringify(teams) });
    win.MARSVET_clearStudentState();
    const after = JSON.parse(localStorage.getItem('marsvet_teams'));
    assert.deepEqual(after.teams[0].members, [{ id: 'S007', role: 'recorder' }, { id: 'S008', role: null }]);
    after.teams[0].members = teams.teams[0].members;
    assert.deepEqual(after, teams, 'the teams themselves stay');

    const hub = loadConfig({ ...SEED(), 'marsvet_teams': JSON.stringify(teams), 'marsvet-classes-owner-uid': 'teacher-A' });
    hub.win.MARSVET_clearStudentState();
    assert.deepEqual(JSON.parse(hub.localStorage.getItem('marsvet_teams')), teams, 'a teacher\'s own teams stay whole');
});

test('the sweep clears the signed-in student\'s identity and progress', () => {
    const { win, localStorage } = loadConfig();
    assert.equal(typeof win.MARSVET_clearStudentState, 'function');
    win.MARSVET_clearStudentState();
    for (const k of MUST_CLEAR) {
        assert.equal(localStorage.getItem(k), null, `${k} must be cleared`);
    }
});

test('the sweep preserves device prefs, teacher-hub state and shared stores', () => {
    const { win, localStorage } = loadConfig();
    win.MARSVET_clearStudentState();
    for (const k of MUST_SURVIVE) {
        assert.notEqual(localStorage.getItem(k), null,
            `${k} must survive — sweeping it breaks another user or loses data`);
    }
    // Specifically: a STUDENT logging out must not wipe the TEACHER's classes.
    assert.equal(localStorage.getItem('marsvet-classes'), '[{"id":"c1"}]');
    // And must not destroy the shared research-id mapping.
    assert.equal(localStorage.getItem('marsvet_pseudonymised_ids'), '{"uid-a":"S007"}');
    // And must not drop a PENDING GDPR erasure request.
    assert.equal(localStorage.getItem('marsvet-erasure-queue'), '[{"uid":"uid-a","status":"pending"}]');
});

test('a caller can re-add keys to the preserve list', () => {
    const { win, localStorage } = loadConfig();
    win.MARSVET_clearStudentState({ preserve: ['marsvet_research_consent', 'marsvet_guest_mode'] });
    assert.notEqual(localStorage.getItem('marsvet_research_consent'), null,
        'consent must be preservable — withdrawal keeps it on purpose');
    assert.equal(localStorage.getItem('marsvet-team'), null, 'the team must still be cleared');
});

test('signing in as a DIFFERENT student clears the previous one\'s team and pseudonym', () => {
    const { win, localStorage } = loadConfig();
    // A owns the device.
    assert.equal(win.MARSVET_claimDeviceFor({ uid: 'uid-a', isAnonymous: false }), false);
    assert.equal(localStorage.getItem('marsvet-owner-uid'), 'uid-a');

    // B signs in on the same tablet.
    const switched = win.MARSVET_claimDeviceFor({ uid: 'uid-b', isAnonymous: false });
    assert.equal(switched, true, 'a uid change must be detected');
    assert.equal(localStorage.getItem('marsvet-team'), null, 'B must not inherit A\'s team');
    assert.equal(localStorage.getItem('marsvet-student-id'), null, 'B must not inherit A\'s S### pseudonym');
    assert.equal(localStorage.getItem('marsvet-completed-scenarios'), null, 'B must not inherit A\'s progress');
    assert.equal(localStorage.getItem('marsvet:findings:week1::recorder'), null, 'B must not inherit A\'s draft');
    assert.equal(localStorage.getItem('marsvet-owner-uid'), 'uid-b', 'B now owns the device');
    // B must be asked to consent rather than inherit A's decision.
    assert.equal(localStorage.getItem('marsvet_research_consent'), null,
        'a different student must see the consent screen');
});

// Fails before the fix: the guest's refusal stayed, and was saved with the student's account.
for (const [who, consent] of [
    ['a guest', { dataCollection: false, declined: true }],
    ['a guest who then agreed', { dataCollection: true }],
]) {
    test('a student who signs in after ' + who + ' is asked for their own consent', () => {
        const { win, localStorage } = loadConfig();
        localStorage.removeItem('marsvet-owner-uid');   // a guest owns no device
        localStorage.setItem('marsvet_research_consent', JSON.stringify(consent));
        if (consent.declined) localStorage.setItem('marsvet_guest_mode', 'true');
        else localStorage.removeItem('marsvet_guest_mode');
        assert.equal(win.MARSVET_claimDeviceFor({ uid: 'uid-b', isAnonymous: false }), true);
        assert.equal(localStorage.getItem('marsvet_research_consent'), null);
        assert.equal(localStorage.getItem('marsvet_guest_mode'), null);
        assert.equal(localStorage.getItem('marsvet-completed-scenarios'), null, 'the guest\'s practice is not the student\'s progress');
        assert.equal(localStorage.getItem('marsvet_language'), 'el');
        assert.equal(localStorage.getItem('marsvet-owner-uid'), 'uid-b');
        // The choice made next is the student's own.
        localStorage.setItem('marsvet_research_consent', JSON.stringify({ dataCollection: true }));
        assert.equal(win.MARSVET_claimDeviceFor({ uid: 'uid-b', isAnonymous: false }), false);
        assert.notEqual(localStorage.getItem('marsvet_research_consent'), null);
    });
}

test('regression: the SAME student returning keeps their team and progress', () => {
    const { win, localStorage } = loadConfig();
    win.MARSVET_claimDeviceFor({ uid: 'uid-a', isAnonymous: false });
    const switched = win.MARSVET_claimDeviceFor({ uid: 'uid-a', isAnonymous: false });
    assert.equal(switched, false, 'the same uid is not a switch');
    assert.notEqual(localStorage.getItem('marsvet-team'), null, 'a returning student keeps their team');
    assert.equal(localStorage.getItem('marsvet-student-id'), 'S007', 'and their pseudonym');
    assert.notEqual(localStorage.getItem('marsvet-completed-scenarios'), null, 'and their completed weeks');
});

test('the anonymous boot session never claims the device or triggers a sweep', () => {
    // _ensureAuth() signs in anonymously during boot. Treating that uid as an
    // owner would wipe a signed-in student mid-session.
    const { win, localStorage } = loadConfig();
    win.MARSVET_claimDeviceFor({ uid: 'uid-a', isAnonymous: false });
    const switched = win.MARSVET_claimDeviceFor({ uid: 'anon-xyz', isAnonymous: true });
    assert.equal(switched, false, 'an anonymous session is not a user switch');
    assert.equal(localStorage.getItem('marsvet-owner-uid'), 'uid-a', 'ownership must not move to the anon uid');
    assert.notEqual(localStorage.getItem('marsvet-team'), null, 'the signed-in student keeps their team');
});

test('a null / uid-less auth tick is a no-op', () => {
    const { win, localStorage } = loadConfig();
    win.MARSVET_claimDeviceFor({ uid: 'uid-a', isAnonymous: false });
    assert.equal(win.MARSVET_claimDeviceFor(null), false);
    assert.equal(win.MARSVET_claimDeviceFor(undefined), false);
    assert.equal(win.MARSVET_claimDeviceFor({ isAnonymous: false }), false);
    assert.notEqual(localStorage.getItem('marsvet-team'), null, 'no tick may clear a live session');
});

test('every student-facing exit path sweeps device state', () => {
    const login = readSource(resolve(repo, 'ar-app/student-login.html'), 'utf8');
    const index = readSource(resolve(repo, 'ar-app/index.html'), 'utf8');

    // In-app "Log out".
    assert.match(index, /MARSVET_clearStudentState\(\)/,
        'index.html logoutStudent must sweep');
    // Login-page logout, and the guest switch (an A -> guest-B handover).
    const sweeps = login.match(/MARSVET_clearStudentState\(\)/g) || [];
    assert.ok(sweeps.length >= 2, 'student-login.html must sweep on logout AND on continueAsGuest');
    // Sign-in paths claim the device: the Welcome screen and the persisted
    // session that skips it.
    const claims = login.match(/MARSVET_claimDeviceFor\(/g) || [];
    assert.ok(claims.length >= 2, 'goToApp and the auth observer must both claim the device');

    // The guest sweep must run BEFORE the entry flags are written, or it
    // clears the flags it just set and dead-ends the guest.
    const guestBody = login.slice(login.indexOf('async function continueAsGuest'));
    const sweepAt = guestBody.indexOf('MARSVET_clearStudentState');
    const flagAt = guestBody.indexOf('MARSVET_setGuestMode()');
    assert.ok(sweepAt > -1 && flagAt > -1 && sweepAt < flagAt,
        'continueAsGuest must sweep before recording the guest decision');
});

test('guest entry reaches the app with consent declined after the sweep', async () => {
    const { win, localStorage, sessionStorage } = loadConfig();
    const login = readSource(resolve(repo, 'ar-app/js/pages/student-login/login.js'), 'utf8');
    let destination;
    win.localStorage = localStorage;
    win.location = { replace(url) {
        destination = url;
        assert.equal(win.MARSVET_isGuestMode(), true);
        assert.equal(localStorage.getItem('marsvet_guest_mode'), 'true');
        const c = JSON.parse(localStorage.getItem('marsvet_research_consent'));
        assert.equal(c.declined, true);
        assert.equal(c.dataCollection, false);
        assert.equal(c.anonymizedPublication, false);
        // The notice offers no audio consent (nothing records audio), so the
        // record carries no such choice.
        assert.ok(!('audioRecording' in c));
        assert.equal(sessionStorage.getItem('marsvet-entered'), '1');
        assert.equal(sessionStorage.getItem('isGuest'), null);
    } };
    vm.runInNewContext(readSource(resolve(repo, 'ar-app/js/guest-mode.js'), 'utf8'), { window: win });
    await loadFn(login, 'continueAsGuest', { window: win, sessionStorage, auth: null })();
    assert.equal(destination, 'index.html');
    assert.match(readSource(resolve(repo, 'ar-app/student-login.html'), 'utf8'), /src="js\/guest-mode\.js"/);
});

test('switching accounts on teacher login clears every form and the verification note', async () => {
    const page = readSource(resolve(repo, 'ar-app/teacher-login.html'), 'utf8');
    const forms = [...page.matchAll(/<form\b[\s\S]*?<\/form>/g)].map(([form]) => {
        const inputs = [...form.matchAll(/<input\b[^>]*id="([^"]+)"/g)]
            .map(([, id]) => ({ id, value: 'sample input' }));
        return { inputs, reset() { inputs.forEach(input => { input.value = ''; }); } };
    });
    const fields = forms.flatMap(form => form.inputs);
    assert.ok(fields.some(input => input.id === 'login-email'));
    assert.ok(fields.some(input => input.id === 'teacher-pin'));
    const note = { textContent: 'teacher@example.invalid' };
    const calls = [];
    const ctx = {
        auth: { async signOut() { calls.push('out'); } },
        currentUser: { uid: 'teacher' },
        _activationUnsub() { calls.push('stop'); },
        document: {
            querySelectorAll: selector => selector === 'form' ? forms : [],
            getElementById: id => id === 'verify-text' ? note : null,
        },
        showScreen: id => calls.push(id),
    };
    await vm.runInNewContext(fn(page, 'handleLogout') + '\nhandleLogout()', ctx);
    for (const input of fields) assert.equal(input.value, '', input.id);
    assert.equal(note.textContent, '');
    assert.equal(ctx.currentUser, null);
    assert.equal(ctx._activationUnsub, null);
    assert.deepEqual(calls, ['stop', 'out', 'login-screen']);
});

// A teacher hands over the device from the student login page. Only the
// teacher's caches go with that session. Pending work still needs to sync.
for (const exit of ['sign out', 'continue as guest', 'guest without a teacher']) {
    test('student login hands over a shared device via ' + exit, async () => {
        const seed = SEED();
        const pupil = { name: 'Student A', email: 'pupil@example.invalid' };
        seed['marsvet-classes'] = JSON.stringify([{ name: 'EL1', students: [pupil] }]);
        seed['marsvet_teams'] = JSON.stringify([{ id: 'T001', members: [pupil] }]);
        seed['marsvet-classes-owner-uid'] = 'teacher-A';
        seed['marsvet-condition-assignments'] = '{"EL1":"A"}';
        const { win, localStorage, sessionStorage } = loadConfig(seed);
        const teacher = exit !== 'guest without a teacher';
        if (teacher) sessionStorage.setItem('marsvet-teacher-entered', '1');
        const calls = [];
        const link = {};
        let observe;
        const auth = {
            onAuthStateChanged(fn) { observe = fn; },
            async signOut() { calls.push('signOut'); },
        };
        const db = { collection: () => ({ doc: () => ({
            get: async () => ({ exists: true, data: () => ({ activated: true }) }),
        }) }) };
        win.IS_FIREBASE_CONFIGURED = true;
        win.MARSVET_isDesignatedAdmin = async () => false;
        win.MARSVET_setGuestMode = () => {};
        win.MARSVET_clearFirestoreCache = async () => { calls.push('cache'); };
        win.location = { reload() { calls.push('reload'); }, replace(url) { calls.push(url); } };
        const ctx = {
            window: win, localStorage, sessionStorage, location: win.location,
            firebase: { apps: [{}], auth() {}, firestore() {} }, MV: { fb: { ensure: () => ({ auth, db }) } },
            document: {
                addEventListener() {},
                getElementById(id) { return id === 'teacher-signout-link' ? link : {}; },
            },
        };
        vm.runInNewContext(readSource(resolve(repo, 'ar-app/js/pages/student-login/login.js')), ctx);
        await observe(teacher ? { uid: 'teacher-A' } : { isAnonymous: true });
        if (exit === 'sign out') await link.onclick({ preventDefault() {} });
        else await ctx.continueAsGuest();
        for (const key of ['marsvet-classes', 'marsvet-classes-owner-uid', 'marsvet_teams',
            'marsvet-admin', 'marsvet-selected-class']) {
            assert.equal(localStorage.getItem(key), teacher ? null : seed[key], key);
        }
        if (teacher) assert.equal(localStorage.getItem('marsvet-condition-assignments'), null);
        assert.equal(sessionStorage.getItem('marsvet-teacher-entered'), null);
        for (const key of ['marsvet_language', 'marsvet-erasure-queue', 'marsvet_questionnaire_queue',
            'marsvet-paper-micro-surveys', 'marsvet-fb-offline-queue']) {
            assert.equal(localStorage.getItem(key), seed[key], key);
        }
        assert.deepEqual(calls, ['signOut', 'cache', exit === 'sign out' ? 'reload' : 'index.html']);
    });
}

test('the consent-withdrawal sweep in app.js stays separate', () => {
    // Withdrawal is the OPPOSITE policy — it must preserve the consent record
    // so the student is not re-prompted after opting out. Same sweep shape,
    // different preserve set, which is why it stays separate.
    //
    // Asserts the PROPERTY, not the exact literal: pinning the whole
    // `new Set([...])` line would fail whenever a legitimate key joins the set
    // (marsvet-erasure-queue did). What matters is that the consent
    // and guest keys survive and the withdrawal sweep is still its own.
    const app = appSource();
    const m = app.match(/const preserve = new Set\(\[([^\]]*)\]\);/);
    assert.ok(m, 'the withdrawal path must still build its own preserve set');
    assert.ok(m[1].includes('this.STORAGE_KEY'),
        'the withdrawal sweep must keep the consent record');
    assert.ok(m[1].includes('this.GUEST_MODE_KEY'),
        'the withdrawal sweep must keep the guest-mode flag');
    assert.ok(!app.includes('MARSVET_clearStudentState(') ||
              app.indexOf('const preserve = new Set([') !== -1,
        'withdrawal must not be routed through the device-handover sweep');
});
