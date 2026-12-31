/**
 * MARS-VET Firebase Configuration
 *
 * To set up Firebase:
 * 1. Go to https://console.firebase.google.com/
 * 2. Create a new project or select existing one
 * 3. Go to Project Settings > General > Your apps
 * 4. Click "Add app" and select Web (</>)
 * 5. Copy the config object and paste below
 * 6. Enable Firestore Database (Cloud Firestore) in the Firebase console
 * 7. Set up security rules (see below)
 *
 * Recommended Firestore Security Rules for development:
 * rules_version = '2';
 * service cloud.firestore {
 *   match /databases/{database}/documents {
 *     match /sessions/{sessionId} {
 *       allow read, write: if true;  // For development only!
 *     }
 *     match /events/{eventId} {
 *       allow read, write: if true;  // For development only!
 *     }
 *     match /users/{userId} {
 *       allow read, write: if true;  // For development only!
 *     }
 *     match /teams/{teamId} {
 *       allow read, write: if true;  // For development only!
 *     }
 *   }
 * }
 *
 * For production, use authenticated rules.
 */

// DEMONSTRATION MODE — visitors who entered through demo.html carry a
// per-tab sessionStorage flag; for them (and only them) js/demo-mode.js
// replaces the live Firebase SDK with an in-page, localStorage-backed
// stand-in, so the full teacher + student experience can be explored with
// mock data and ZERO backend reads/writes. document.write keeps the swap
// synchronous: demo-mode.js executes before any app script touches
// `firebase`. Absolute path — firebase-config.js is included from both the root
// pages and analytics/.
// Wipe every key a demo session may have written into the SHARED
// same-origin localStorage — without the wipe, a real student or teacher on
// the same browser could inherit demo teams, a demo research arm, or demo
// analytics rows as their own state. Called from the demo ribbon's exit
// link, and run below when a REAL visit follows an abandoned demo.
// The wipe used a hardcoded nine-key list, and demo play writes far more
// than nine keys. It missed marsvet-student-id, marsvet-participant-id,
// marsvet-completed-scenarios, marsvet-responses, marsvet-current-week,
// marsvet-session-timer, marsvet-live-cache, marsvet_research_consent,
// marsvet_guest_mode, the mvet:tapped:* observation marks, the
// marsvet:findings:* report drafts and marsvet-scaffold-override-*.
//
// So a real student on the same browser inherited the demo as their own:
// events logged under the DEMO's pseudonym (identity collision in the research
// data), demo-completed weeks shown as done, demo drafts pre-filled — and via
// marsvet_research_consent / marsvet_guest_mode the demo's consent decision
// applied, so the student was silently auto-consented, or stuck in guest mode
// with analytics off and no consent screen to fix it.
//
// The wipe defers to MARSVET_clearStudentState below, which does the
// keyspace sweep with a PRESERVE set that
// has been reasoned about — teacher-hub state on the shared origin, the maps
// shared across every class, and the two queues holding writes that have not
// reached the server. The wipe adds only what is specific to
// a demo, so a key added by any future module is swept by default instead of
// being missed until someone notices.
window.MARSVET_clearDemoResidue = function () {
    try {
        // The la_* archive needs care the blanket sweep cannot give it: a
        // browser can hold a real student's sessions AND an abandoned demo's.
        // Work out which ids survive first, then protect exactly those from
        // the sweep — otherwise cleaning up after a demo would destroy a real
        // student's local session history.
        var sessions = [];
        try { sessions = JSON.parse(localStorage.getItem('la_sessions') || '[]') || []; } catch (e) {}
        var kept = sessions.filter(function (id) { return String(id).indexOf('demo_') !== 0; });
        sessions.forEach(function (id) {
            if (String(id).indexOf('demo_') === 0) localStorage.removeItem('la_session_' + id);
        });
        var protectSessions = ['la_sessions'];
        kept.forEach(function (id) { protectSessions.push('la_session_' + id); });
        // The marker is cleared LAST, and only once everything else has
        // succeeded. The gate below fires the cleanup at most once, because the sweep
        // removes 'marsvet-demo-touched' — so if the sweep failed halfway
        // (storage full, quota, a throw mid-loop) the marker would already be
        // gone and the residue would never be cleaned on any later load.
        // Holding it back turns "one shot" into "one shot that worked".
        protectSessions.push('marsvet-demo-touched');

        window.MARSVET_clearStudentState({
            preserve: protectSessions,
            // Demo-fabricated entries in the normally-shared maps. The maps are
            // preserved for a student handover — wiping them would destroy
            // real classes' teams — but a demo's copies are invented, and the
            // previous list already removed both.
            //
            // marsvet_pseudonymised_ids is NOT in the alsoRemove list, deliberately:
            // the demo does add an entry, but that map holds every real class's
            // research-id mappings and losing it is far worse than one inert
            // stale row. Clearing marsvet-participant-id and
            // marsvet-student-id (which the sweep does) is what stops the next
            // user inheriting the demo's identity.
            // The demo seeds a sample class into marsvet-classes so
            // the teacher's "My Classes" opens with something to look at, and
            // stamps it with the demo uid.
            //
            // Only the OWNER MARKER is dropped here, NOT marsvet-classes
            // itself. A real teacher's classes can be sitting in that same
            // array on a shared staff-room browser, and wiping them to clean
            // up after a demo would be wrong —
            // which is exactly what the sweep's PRESERVE set exists to
            // prevent.
            //
            // The owner-marker guard does the precise thing instead: it drops classes
            // stamped for a DIFFERENT uid, so the demo's class goes and the
            // real teacher's stay, in one pass over the same array. Clearing
            // the marker is what stops a stale demo claim making a real
            // teacher's own cache look foreign to them.
            // mvet-research-mode: the walkthrough opens its hub in research
            // mode; where the demo cannot keep its own storage, that switch
            // would otherwise stay on for the real hub afterwards.
            alsoRemove: ['marsvet_teams', 'marsvet-condition-assignments',
                         'marsvet-current-week', 'marsvet-classes-owner-uid',
                         'mvet-research-mode']
        });

        localStorage.setItem('la_sessions', JSON.stringify(kept));
        // Not matched by any app prefix: the demo's in-memory Firestore stand-in.
        localStorage.removeItem('__fakefs');
        // Everything above succeeded — now it is safe to stop retrying.
        localStorage.removeItem('marsvet-demo-touched');
    } catch (e) { /* storage unavailable — the marker survives, so we retry */ }
};

// Sweep the device-local state that belongs to ONE signed-in student, so the
// next student on a shared classroom device cannot inherit their team, S###
// pseudonym, completed weeks or drafts. Called on log-out and when a sign-in
// arrives under a different account. Lives here (not in app.js) because
// firebase-config.js loads first on BOTH index.html and student-login.html,
// and app.js is not loaded on the login page at all.
//
// The preserve set matters more than the sweep. The origin is shared with the
// teacher hub, so a blanket `marsvet*` wipe would take the TEACHER's cached
// classes with it, and `marsvet_teams` / `marsvet_pseudonymised_ids` are shared
// across every class — bulk-deleting those "destroyed real classes' teams +
// research-id mappings" (see the sandbox reset in hub.html, whose PRESERVE set
// the set here mirrors).
//
// Two queues are preserved because they hold data that has NOT reached the
// server yet and cannot be recovered: `marsvet-erasure-queue` carries PENDING
// GDPR deletion requests, `marsvet-fb-offline-queue` (FirebaseService's
// OFFLINE_QUEUE_KEY) the analytics writes that failed and re-send on `online`.
// (`marsvet-offline-queue` is also listed, as a legacy entry: it is the
// service worker's Cache Storage name, and the localStorage queue of the same
// name that an earlier OfflineManager wrote was removed — nothing
// writes that key today.) The `la_*` session archive is NOT preserved — it is
// a local copy of rows already written to Firestore, and keeping it would let
// one student's team and role show up in the next student's local session
// summary.
//
// The research-consent record IS cleared: a different student must see the
// consent screen rather than inherit the previous occupant's decision, or they
// are tracked without ever having consented. Consent WITHDRAWAL is the opposite
// policy and keeps its own sweep in app.js, which preserves that record on
// purpose. Callers can re-add keys via opts.preserve.
window.MARSVET_clearStudentState = function (opts) {
    // A refusal holds back what its student had answered with no connection
    // (flushQueue of the questionnaire, FirebaseService.guestMode). The sweep
    // takes the refusal away and leaves the queues, so the next student's
    // sign-in sent those answers. They go with the student who refused; a
    // classmate's row, and a paper student's (P_ code), stay.
    function dropRefusedAnswers() {
        var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } };
        try {
            var said = read('marsvet_research_consent') || {};
            if (localStorage.getItem('marsvet_guest_mode') !== 'true' &&
                !(said.revoked === true || said.declined === true || said.dataCollection === false)) return;
            var map = read('marsvet_pseudonymised_ids') || {}, codes = map.students || {}, mine = [];
            var add = function (id) { if (typeof id === 'string' && id.trim() && mine.indexOf(id.trim()) === -1) mine.push(id.trim()); };
            [localStorage.getItem('marsvet-participant-id'), localStorage.getItem('marsvet-student-id'),
                map.reservedStudentId, map.provisionalStudentId].forEach(add);
            // Answers may wait under the provisional code that the final one replaced.
            mine.slice().forEach(function (id) { add(codes[id]); });
            Object.keys(codes).forEach(function (id) { if (mine.indexOf(codes[id]) !== -1) add(id); });
            ['marsvet_questionnaire_queue', 'marsvet-paper-micro-surveys', 'marsvet-fb-offline-queue'].forEach(function (k) {
                var rows = read(k);
                if (!Array.isArray(rows)) return;
                var kept = rows.filter(function (row) {
                    var id = row && (row.studentId || (row.data && row.data.participantId));
                    return mine.indexOf(String(id || '').trim()) === -1;
                });
                if (kept.length !== rows.length) localStorage.setItem(k, JSON.stringify(kept));
            });
        } catch (_) { /* storage unavailable */ }
    }
    // What the tab itself remembers of a student's lesson: the questionnaire
    // draft, and the clocks, seat and messages that outlast the AR round trip.
    // A log-out keeps the tab, so the next student on the phone went on with
    // the clocks of the one before.
    ['marsvet_questionnaire_draft', 'marsvet-la-session', 'marsvet-phase-timer', 'marsvet-writing-deadline',
        'marsvet-seat-entry', 'marsvet-hints-seen', 'marsvet-guide-shown', 'marsvet-revision'].forEach(function (k) {
        try { sessionStorage.removeItem(k); } catch (_) {}
    });
    if (opts && opts.tabOnly) return [];
    dropRefusedAnswers();
    try {
        var PRESERVE = {
            // Device/browser preferences — not owned by any one student.
            'marsvet_language': 1,
            'marsvet-font-scale': 1,
            // Teacher-hub state on the shared origin.
            'marsvet-classes': 1,
            'marsvet-classes-owner-uid': 1,
            'marsvet-classes-v2': 1,
            'marsvet-selected-class': 1,
            'marsvet-current-week': 1,
            'marsvet-admin': 1,
            // The browser's research-mode switch (hub Settings): a teacher's
            // choice for this browser, not a student's state.
            'mvet-research-mode': 1,
            'marsvet_hub_base_url': 1,
            // Shared across EVERY class.
            'marsvet_teams': 1,
            'marsvet_pseudonymised_ids': 1,
            // Un-flushed, server-side copy does not exist yet.
            'marsvet-erasure-queue': 1,
            // Legacy (see above): no live writer, kept so an older build's
            // leftover is never swept by a handover.
            'marsvet-offline-queue': 1,
            // The same rule, and the two queues below were the ones it mattered
            // most for. Both hold RESEARCH DATA that exists nowhere else until
            // it flushes, and both were being swept.
            //
            // A questionnaire wave submitted on dropped wifi lives only here:
            // saveDoc() times out after 10s (a Firestore write promise settles
            // on server ack, so offline it never settles at all), the catch
            // queues the answers, and the flush runs on the NEXT load of
            // research-questionnaire.html. A shared classroom tablet — exactly
            // where dropped wifi and a student handover coincide — deleted the
            // anxiety / WTC / cognitive-load response of the student before.
            // Those are the study's primary outcome measures, and the loss is
            // silent: the student saw the done card, because the queue write
            // succeeded.
            //
            // The paper micro-survey key is the same shape, and its own module
            // says so outright: "localStorage is the RECORD: if that write
            // fails the answer does not exist anywhere." It is the paper arm's
            // only process measure.
            //
            // Both are keyed per submission (q_<wave>_<pseudo>_<ts>, and a doc
            // id per response), so a queue surviving a handover cannot leak one
            // student's answers into another's row — the flush writes each doc
            // under its own author's pseudonym, which is why preserving them is
            // safe as well as necessary.
            'marsvet_questionnaire_queue': 1,
            'marsvet-paper-micro-surveys': 1,
            // Analytics events awaiting a retry. Same "no server copy yet"
            // rule; unlike the la_* archive below, the events have NOT been written.
            'marsvet-fb-offline-queue': 1
        };
        ((opts && opts.preserve) || []).forEach(function (k) { PRESERVE[k] = 1; });
        // Callers that legitimately own one of the preserved keys can
        // drop it. The demo sweep uses alsoRemove for the shared maps a demo
        // fabricates; a student handover never should.
        ((opts && opts.alsoRemove) || []).forEach(function (k) { delete PRESERVE[k]; });

        var shouldRemove = function (key) {
            if (!key || PRESERVE[key]) return false;
            return key.indexOf('marsvet-') === 0
                || key.indexOf('marsvet_') === 0
                || key.indexOf('marsvet:') === 0   // marsvet:findings:<scene>::<role> — report draft
                || key.indexOf('mvet:') === 0      // mvet:tapped:<scene> — observation marks
                || key.indexOf('mvet_') === 0
                || key.indexOf('mvet-') === 0
                || key.indexOf('mars-vet') === 0
                || key.indexOf('la_') === 0
                || key.indexOf('leaderboard_snapshot_') === 0;
        };

        var toRemove = [];
        for (var i = 0; i < localStorage.length; i++) {
            var key = localStorage.key(i);
            if (shouldRemove(key)) toRemove.push(key);
        }
        toRemove.forEach(function (k) { localStorage.removeItem(k); });

        // The preserved map still named the previous student.
        //
        // marsvet_pseudonymised_ids is preserved above for a good reason: it
        // holds every class's research-id mappings and losing it is far worse
        // than a stale row. But two of its fields are not class-wide at all —
        // reservedStudentId and provisionalStudentId are the LOCAL DEVICE's student
        // — and mintStudentId() returns reservedStudentId as the very first
        // thing it does, before it looks at anything else.
        //
        // So the sweep did exactly what its comment above claims (both
        // participant-id keys go) and the next student was handed the previous
        // student's S### anyway. Measured by running the two real modules
        // against one fake device: A mints S007, the sweep runs,
        // marsvet-participant-id is null and the blob still reads
        // reservedStudentId "S007", and B's very next mint returns S007. Two
        // children filed as one research subject, on every shared tablet in
        // the study.
        //
        // Only the two device fields are dropped. students / reverseStudents /
        // teams / classrooms stay, and they are what makes the drop safe for the
        // student LEAVING: a returning student's id is recovered from the team
        // document by adoptStudentId() (app.js), which is server-backed and
        // keyed on their account, not on the device's leftovers.
        try {
            var pidRaw = localStorage.getItem('marsvet_pseudonymised_ids');
            if (pidRaw && !PRESERVE.__keepDeviceIdentity) {
                var pidMap = JSON.parse(pidRaw);
                if (pidMap && typeof pidMap === 'object' &&
                    (pidMap.reservedStudentId || pidMap.provisionalStudentId)) {
                    delete pidMap.reservedStudentId;
                    delete pidMap.provisionalStudentId;
                    localStorage.setItem('marsvet_pseudonymised_ids', JSON.stringify(pidMap));
                    toRemove.push('marsvet_pseudonymised_ids:deviceIdentity');
                }
            }
        } catch (e) { /* unreadable map — the id keys above are already gone */ }

        // The preserved teams named the previous student's teammates, one
        // without a name by e-mail address. The names go with the student
        // and come back with the next team the device reads. Where a teacher
        // is at home (their classes have an owner) the teams are the
        // teacher's, and the hub's own sign-out drops them.
        try {
            var held = localStorage.getItem('marsvet-classes-owner-uid') ? null
                : JSON.parse(localStorage.getItem('marsvet_teams') || 'null');
            var named = [];
            ((held && Array.isArray(held.teams) && held.teams) || []).forEach(function (team) {
                ((team && Array.isArray(team.members) && team.members) || []).forEach(function (m) {
                    if (m && (m.name || m.email)) named.push(m);
                });
            });
            if (named.length) {
                named.forEach(function (m) { delete m.name; delete m.email; });
                localStorage.setItem('marsvet_teams', JSON.stringify(held));
                toRemove.push('marsvet_teams:names');
            }
        } catch (e) { /* unreadable teams name nobody */ }

        return toRemove;
    } catch (e) {
        // Storage unavailable — nothing to clean.
        return [];
    }
};

// Record which account owns the device-local student state, so the next
// sign-in can tell "same student returning" from "next student on the shared
// tablet". Anonymous sessions never claim ownership: _ensureAuth() signs in
// anonymously during boot, so treating that uid as an owner would wipe a
// signed-in student mid-session.
window.MARSVET_claimDeviceFor = function (user) {
    try {
        if (!user || user.isAnonymous || !user.uid) return false;
        var prev = localStorage.getItem('marsvet-owner-uid');
        // A guest (login.js continueAsGuest) owns nothing, but leaves a
        // research choice. It is not the choice of the student who signs in
        // next: kept, it put them outside the study unasked, and
        // js/consent-record.js saved it with their account as a refusal.
        var switched = prev ? prev !== user.uid
            : !!(localStorage.getItem('marsvet_research_consent') || localStorage.getItem('marsvet_guest_mode'));
        if (switched) window.MARSVET_clearStudentState();
        localStorage.setItem('marsvet-owner-uid', user.uid);
        return switched;
    } catch (e) {
        return false;
    }
};

// A student page belongs to the account that opened it. A sign-in in another
// tab changes the account under an open page at once: the page went on showing
// the first student's station with nothing saved from it any more, or, with a
// teacher signed in, ran as the teacher. So when the account changes, is
// signed out or is not the device's owner, the page goes to the login page,
// which shows who is signed in. Work saved on the device stays there for its
// owner. Called by app.js and the AR page's controller; the Me panel's own
// Log out goes there by itself, after its sweep.
window.MARSVET_leaveOnAccountChange = function () {
    try {
        if (!window.IS_FIREBASE_CONFIGURED || sessionStorage.getItem('marsvet-demo-mode') === '1') return;
        var mine = localStorage.getItem('marsvet-owner-uid');
        firebase.auth().onAuthStateChanged(function (user) {
            var now = (user && !user.isAnonymous && user.uid) || '';
            if (mine === null) { mine = now; return; }   // a guest, or a page with no owner on record
            if (now === mine || window.MARSVET_SIGNING_OUT) return;
            window.MARSVET_clearStudentState({ tabOnly: true });
            try { sessionStorage.removeItem('marsvet-entered'); } catch (e) { /* the login page asks */ }
            window.location.replace('student-login.html');
        });
    } catch (e) { /* no storage or no Firebase: the page's own gates hold */ }
};

try {
    if (sessionStorage.getItem('marsvet-demo-mode') === '1') {
        // demo-storage.js first: it gives the tab its own localStorage
        // namespace before demo-mode.js touches a key. js/boot-watchdog.js
        // has already written it on every page that loads the watchdog (it
        // has to run before the page's own head scripts); the fallback here covers
        // any page without it.
        if (!window.MARSVET_DEMO_STORAGE) document.write('<script src="/js/demo-storage.js"><\/script>');
        document.write('<script src="/js/demo-mode.js"><\/script>');
    } else if (localStorage.getItem('marsvet-demo-touched') === '1') {
        // Real visit after an abandoned demo tab: clean before the app boots.
        window.MARSVET_clearDemoResidue();
    }
} catch (e) { /* no sessionStorage — never demo */ }

// Firebase configuration - AR-VET Project
const firebaseConfig = {
    apiKey: "AIzaSyDObzMv8mlKYFQHfU6n93GGnr9cObMVsM8",
    authDomain: "ar-vet.firebaseapp.com",
    projectId: "ar-vet",
    storageBucket: "ar-vet.firebasestorage.app",
    messagingSenderId: "1023172613365",
    appId: "1:1023172613365:web:d7ec5663238803c08a61bc"
};

// PX usability sandbox: a separate Firebase project (ar-vet-px) that holds no
// research data. It is selected by hostname only, so nothing a page or a URL
// carries can point the research deployment above at it, or it at research.
// The values are the sandbox web app's public config, copied from that
// project's console (the PX runbook); until they are filled in, the
// sandbox host runs local-only rather than falling back to ar-vet. The apiKey
// is double-quoted on purpose: the CI neuter sed (tests.yml) blanks it too.
const MARSVET_PX_FIREBASE_CONFIG = {
    apiKey: "AIzaSyDqP7LghObRWIQ_IzexrA6ma6TbdueKanY",
    authDomain: "ar-vet-px.firebaseapp.com",
    projectId: "ar-vet-px",
    storageBucket: "ar-vet-px.firebasestorage.app",
    messagingSenderId: "975080119293",
    appId: "1:975080119293:web:9a18684aace0cf29479794"
};

// The sandbox's live site and its preview channels (ar-vet-px--<channel>),
// on either Hosting domain. Anchored at both ends: a lookalike host gets the
// default config, exactly as before the PX switch existed.
var MARSVET_PX_HOST_RE = /^ar-vet-px(--[a-z0-9-]+)?\.(web\.app|firebaseapp\.com)$/;

// Local emulators (the PX rig and smoke runs). Honoured only on a loopback
// host AND only when the page was opted in: by the harness setting
// window.MARSVET_USE_EMULATOR before firebase-config.js runs, or by
// sessionStorage['px-emulator'] (a key outside every prefix
// MARSVET_clearStudentState sweeps). Either may be `true`/'1' or carry
// {fsPort, authPort}; the defaults are the ports firebase.json declares. The
// project id is a demo- id, which no Firebase backend serves, so even a
// request the wiring below missed cannot reach a real project. Demo mode
// replaces the SDK with its own stub and wins. The result is published as
// window.MARSVET_EMULATOR_INFO (null when not in emulator mode).
var MARSVET_EMULATOR_INFO = (function () {
    try {
        var host = (typeof location !== 'undefined' && location && location.hostname) || '';
        if (host !== '127.0.0.1' && host !== 'localhost') return null;
        var w = (typeof window !== 'undefined' && window) ? window : {};
        var optIn = null;
        if (w.MARSVET_USE_EMULATOR === true) optIn = {};
        else if (w.MARSVET_USE_EMULATOR && typeof w.MARSVET_USE_EMULATOR === 'object') optIn = w.MARSVET_USE_EMULATOR;
        if (!optIn) {
            var stored = null;
            try { stored = sessionStorage.getItem('px-emulator'); } catch (e) { stored = null; }
            if (stored === '1') {
                optIn = {};
            } else if (stored && stored.charAt(0) === '{') {
                try {
                    var parsed = JSON.parse(stored);
                    if (parsed && typeof parsed === 'object') optIn = parsed;
                } catch (e) { optIn = null; }
            }
        }
        if (!optIn) return null;
        try { if (sessionStorage.getItem('marsvet-demo-mode') === '1') return null; } catch (e) { /* no storage — not demo */ }
        var port = function (v, fallback) {
            var n = Number(v);
            return (Math.floor(n) === n && n > 0 && n < 65536) ? n : fallback;
        };
        return {
            projectId: 'demo-ar-vet-px',
            fsHost: '127.0.0.1',
            fsPort: port(optIn.fsPort, 8080),
            authUrl: 'http://127.0.0.1:' + port(optIn.authPort, 9099)
        };
    } catch (e) {
        return null;
    }
})();

// The one config every page initialises with: emulator, then sandbox host,
// then the research deployment (every other host, unchanged).
var MARSVET_EFFECTIVE_CONFIG = (function () {
    if (MARSVET_EMULATOR_INFO) {
        return {
            apiKey: 'demo-api-key',
            authDomain: '127.0.0.1',
            projectId: MARSVET_EMULATOR_INFO.projectId,
            appId: '1:0:web:emulator'
        };
    }
    try {
        var host = (typeof location !== 'undefined' && location && location.hostname) || '';
        if (MARSVET_PX_HOST_RE.test(host)) return MARSVET_PX_FIREBASE_CONFIG;
    } catch (e) { /* no location — the default config */ }
    return firebaseConfig;
})();

// Check if Firebase config is set up. The emulator needs no key; a
// placeholder key on either project means "not set up".
const isFirebaseConfigured = MARSVET_EMULATOR_INFO
    ? true
    : (MARSVET_EFFECTIVE_CONFIG.apiKey !== "YOUR_API_KEY" &&
       MARSVET_EFFECTIVE_CONFIG.apiKey !== "YOUR_PX_API_KEY");

// Export for use in other modules
window.FIREBASE_CONFIG = MARSVET_EFFECTIVE_CONFIG;
window.IS_FIREBASE_CONFIGURED = isFirebaseConfigured;
window.MARSVET_EMULATOR_INFO = MARSVET_EMULATOR_INFO;

// Off the research deployment, say which project the page talks to, in the
// console and on <html data-mv-project>, so a page aimed at the wrong
// project is visible at a glance. A warning, not an error: the smoke gate
// fails on console errors.
if (MARSVET_EFFECTIVE_CONFIG !== firebaseConfig) {
    try { document.documentElement.dataset.mvProject = MARSVET_EFFECTIVE_CONFIG.projectId; } catch (e) { /* no DOM */ }
    console.warn('[config] projectId=' + MARSVET_EFFECTIVE_CONFIG.projectId + (MARSVET_EMULATOR_INFO
        ? ' (LOCAL emulators: Firestore ' + MARSVET_EMULATOR_INFO.fsHost + ':' + MARSVET_EMULATOR_INFO.fsPort +
          ', Auth ' + MARSVET_EMULATOR_INFO.authUrl + ')'
        : ' (PX usability sandbox)'));
}

// Every page starts Firebase through MV.fb.ensure (js/fb/fb-init.js, loaded
// right after this file), which calls firebase.initializeApp(window.FIREBASE_CONFIG)
// when there is no app yet, and touches Firestore and Auth right after. Wrapping that
// one call points both services at the emulators before any page code can
// read or sign in. ensure reads firebase.initializeApp when it is called, so
// it goes through this wrapper. The wired flag
// is set only once both calls have gone through.
if (MARSVET_EMULATOR_INFO && typeof firebase !== 'undefined' && firebase &&
    typeof firebase.initializeApp === 'function') {
    var MARSVET_initializeAppDirect = firebase.initializeApp;
    firebase.initializeApp = function () {
        var app = MARSVET_initializeAppDirect.apply(firebase, arguments);
        try {
            if (!window.__MARSVET_EMULATOR_WIRED) {
                if (typeof firebase.firestore === 'function') {
                    firebase.firestore().useEmulator(MARSVET_EMULATOR_INFO.fsHost, MARSVET_EMULATOR_INFO.fsPort);
                }
                if (typeof firebase.auth === 'function') {
                    firebase.auth().useEmulator(MARSVET_EMULATOR_INFO.authUrl, { disableWarnings: true });
                }
                window.__MARSVET_EMULATOR_WIRED = true;
            }
        } catch (e) {
            console.warn('[emulator] wiring failed:', e && e.message);
        }
        return app;
    };
}

if (!isFirebaseConfigured) {
    console.warn('Firebase not configured. Data will only be stored locally.');
    console.info('To enable Firebase, edit ar-app/firebase-config.js with your Firebase project credentials.');
}

// ============================================================================
// Firebase App Check (anti-abuse attestation)
// ----------------------------------------------------------------------------
// App Check attests that requests come from the MARS-VET app (not a script / curl),
// which is the missing guard on the anonymous-friendly `create: if true`
// ingest collections (events, sessions, surveys, …). It is independent of
// auth — it verifies the app instance, not the user.
//
// SAFE BY DEFAULT: with no site key set below, MARSVET_initAppCheck() is a
// no-op, so the app behaves exactly as before. Nothing here enables
// enforcement — that is a separate toggle in the Firebase Console. See
// docs/APPCHECK.md for the full rollout (create a reCAPTCHA v3 key, set it here,
// watch metrics in "monitor" mode, THEN enforce).
//
//   WARNING: do not enable Console enforcement until every surface reports valid
//       App Check tokens, or all Firestore access will be rejected.
// ============================================================================

// reCAPTCHA v3 site key. Empty string = App Check disabled.
//
// PUBLIC BY DESIGN. A reCAPTCHA site key is meant to ship in the browser
// bundle; it identifies the site, it does not authorise anything. Its pair —
// the SECRET key — lives only in the Firebase Console and must never appear in
// the repository.
//
// Registered for MARS-VET (Web app) against ar-vet.web.app AND
// ar-vet.firebaseapp.com. The second one is not optional: firebaseapp.com is
// the project's `authDomain` below, so the sign-in flow runs there, and a key
// that omits it would fail exactly on the login redirect.
//
// Setting the site key only starts App Check MINTING tokens. Firestore is not
// enforcing — that is a separate switch (scripts/app-check.mjs, docs/APPCHECK.md),
// and it stays off until the Console metrics show close to 100% verified
// requests across every surface. Until then the key changes nothing a student or
// teacher can see: every failure path in MARSVET_initAppCheck() below is
// caught and logged, never thrown.
// The registered reCAPTCHA v3 site key, kept here as well as in the active
// line below, so that parking it again (setting the active one to '') and
// restoring it are both one-line changes.
window.APP_CHECK_SITE_KEY_PARKED = '6Leze2ctAAAAAO4Mp6fay3CoZeH9KyWqTBXbThpx';

// The key is live, and a real browser on the live origin gets a token on the
// first attempt.
//
// An activated key that cannot mint a token is pure cost: enforcement is off,
// so it protects nothing, and activate() keeps retrying, so every Firestore
// request first waits on a failing attempt (the hub loads with visible lag).
// That happens when the secret stored in Firebase App Check does not match the
// key pair: the token exchange returns 403 and the reCAPTCHA console reports
// 0 requests.
//
// The one condition that keeps it on: the probe against the DEPLOYED site,
//
//     node scripts/appcheck-traffic.mjs      # must print  TOKEN: yes
//
// or the same getToken(true) in a real browser's console there. If it prints
// TOKEN: NO, set the line below back to '' the same day. Enforcement stays
// off until the Console shows close to 100% verified requests on every
// surface for a week; that is a separate step (docs/APPCHECK.md).
window.APP_CHECK_SITE_KEY = window.APP_CHECK_SITE_KEY || '6Leze2ctAAAAAO4Mp6fay3CoZeH9KyWqTBXbThpx';
// Optional: a debug token (string) for local dev / CI where reCAPTCHA can't
// run. Generate one per the Console "App Check > Apps > Manage debug tokens".
window.APP_CHECK_DEBUG_TOKEN = window.APP_CHECK_DEBUG_TOKEN || '';
// The compat SDK the pages load, self-hosted (vendor/firebase/; absolute,
// because this file is included from the root pages and from analytics/).
window.APP_CHECK_SDK_URL = '/vendor/firebase/12.14.0/firebase-app-check-compat.js';
// Subresource Integrity, as on every SDK <script> tag: the browser refuses the
// file unless it is byte-for-byte the vendored 12.14.0 build (its hash is in
// vendor/firebase/12.14.0/manifest.json), so an altered file cannot run with
// the app's privileges.
window.APP_CHECK_SDK_INTEGRITY = 'sha384-IX7YQk10BN9UjmUM8NTXim9wbo80yrVQUkiie+uuiOhXNmaPgIQQQkqPFG4rOlht';

// Idempotent. Called right AFTER firebase.initializeApp() on any surface
// that talks to Firestore, from <head> or later: by MV.fb.ensure
// (js/fb/fb-init.js), the one caller, unless its caller passes
// appCheck: false. No-op unless APP_CHECK_SITE_KEY is set.
window.MARSVET_initAppCheck = function MARSVET_initAppCheck() {
    if (window.__APP_CHECK_STARTED) return;
    var siteKey = window.APP_CHECK_SITE_KEY;
    if (!siteKey) return; // disabled — safe no-op
    if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) {
        console.warn('[AppCheck] firebase app not initialized yet; skipping activation.');
        return;
    }

    // A reCAPTCHA v3 site key is DOMAIN-BOUND. The MARS-VET key is registered for
    // ar-vet.web.app and ar-vet.firebaseapp.com, so on localhost or 127.0.0.1
    // reCAPTCHA rejects it and logs an error — every time, on every page.
    //
    // That is not a hypothetical. Setting the key turned the e2e smoke gate
    // red on three pages ("page loads without console errors" for /,
    // /student-login.html and /teacher-login.html), which stopped the Tests
    // run concluding success, which meant the deploy workflow SKIPPED — so
    // the very commit that added the key could not ship, and neither could
    // anything after it.
    //
    // A debug token is the supported way to attest from a host reCAPTCHA
    // cannot serve, and it works anywhere — so if one is set we go ahead. If
    // not, activating on a local host can only produce noise, so we skip and
    // say why. Production is untouched: ar-vet.web.app is not in CANNOT_SERVE_RECAPTCHA.
    var localHost = '';
    try { localHost = (window.location && window.location.hostname) || ''; } catch (e) { localHost = ''; }
    var CANNOT_SERVE_RECAPTCHA = ['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1'];
    if (CANNOT_SERVE_RECAPTCHA.indexOf(localHost) !== -1 && !window.APP_CHECK_DEBUG_TOKEN) {
        console.info('[AppCheck] ' + localHost + ' cannot serve a domain-bound reCAPTCHA key; ' +
            'skipping activation. Set APP_CHECK_DEBUG_TOKEN to attest from here (see docs/APPCHECK.md).');
        return;
    }

    window.__APP_CHECK_STARTED = true;

    // Debug token must be set before activate().
    if (window.APP_CHECK_DEBUG_TOKEN) {
        self.FIREBASE_APPCHECK_DEBUG_TOKEN = window.APP_CHECK_DEBUG_TOKEN;
    }

    function activate() {
        try {
            firebase.appCheck().activate(siteKey, /* isTokenAutoRefreshEnabled */ true);
            console.info('[AppCheck] activated.');
        } catch (e) {
            // Not retried, so __APP_CHECK_STARTED stays true. By the time
            // activate() throws, the SDK has registered App Check for this
            // app, and a second activate() returns that instance without an
            // error: a retry would only log "activated." over an App Check
            // that still cannot mint a token.
            console.warn('[AppCheck] activate failed:', e && e.message);
        }
    }

    // The reCAPTCHA v3 provider appends a hidden <div> to document.body
    // inside activate(). A call from <head> runs before the parser has made
    // <body>, and there activate() throws half way through: App Check is
    // registered, reCAPTCHA never loads and getToken() never settles. So
    // activation waits for <body>: a MutationObserver on <html> fires as soon
    // as the parser adds it, and DOMContentLoaded is the fallback. A
    // Firestore request made before then goes out without a token.
    function activateWhenBodyExists() {
        if (document.body) {
            activate();
            return;
        }
        var done = false;
        var observer = null;
        function onBody() {
            if (done || !document.body) return;
            done = true;
            if (observer) observer.disconnect();
            document.removeEventListener('DOMContentLoaded', onBody);
            activate();
        }
        try {
            document.addEventListener('DOMContentLoaded', onBody);
            if (typeof MutationObserver === 'function' && document.documentElement) {
                observer = new MutationObserver(onBody);
                observer.observe(document.documentElement, { childList: true });
            }
        } catch (e) {
            // A document that cannot be watched: activate now, as before.
            console.warn('[AppCheck] cannot wait for <body>:', e && e.message);
            done = true;
            activate();
        }
    }

    if (firebase.appCheck) {
        activateWhenBodyExists();
        return;
    }
    // App Check compat SDK not present — load it, then activate. (For full
    // enforcement, add the SDK as a synchronous <script> before firebase-config.js
    // so tokens attach to the very first request; see docs/APPCHECK.md.)
    try {
        var s = document.createElement('script');
        s.src = window.APP_CHECK_SDK_URL;
        s.integrity = window.APP_CHECK_SDK_INTEGRITY;
        s.async = false;
        s.onload = activateWhenBodyExists;
        s.onerror = function () {
            console.warn('[AppCheck] failed to load App Check SDK from', window.APP_CHECK_SDK_URL);
            window.__APP_CHECK_STARTED = false;
        };
        document.head.appendChild(s);
    } catch (e) {
        console.warn('[AppCheck] could not inject App Check SDK:', e && e.message);
        window.__APP_CHECK_STARTED = false;
    }
};

// ============================================================================
// Teacher asset uploads (Firebase Storage)
// ----------------------------------------------------------------------------
// Real file storage for teacher-uploaded images (Scene Builder, course
// assets), replacing the base64-in-Firestore stash. Uploads go to
// teacher-uploads/{uid}/{uuid} and the app stores the download URL.
//
// DORMANT BY DEFAULT. Firebase Storage requires the Blaze plan, so until the
// project is upgraded and a bucket exists, STORAGE_UPLOADS_ENABLED stays false
// and MARSVET_uploadImageAsset() returns the inline base64 data URL unchanged
// — exactly today's behavior. Any upload error also falls back to base64, so a
// misconfiguration can never block a teacher.
//
// TO ENABLE (after upgrading to Blaze):
//   1. Firebase Console → Storage → "Get started" (provisions the
//      `${storageBucket}` bucket).
//   2. Deploy the locked-down rules: `firebase deploy --only storage`.
//   3. (Recommended) set a billing budget alert first.
//   4. Set window.STORAGE_UPLOADS_ENABLED = true below (or inject it before
//      firebase-config.js loads).
// ============================================================================

window.STORAGE_UPLOADS_ENABLED = window.STORAGE_UPLOADS_ENABLED || false;
// The same self-hosted SDK version as the rest of the app.
window.STORAGE_SDK_URL = '/vendor/firebase/12.14.0/firebase-storage-compat.js';
window.STORAGE_SDK_INTEGRITY = 'sha384-sd1OYrFqCVkWMaobDVrdC7NR0YamsMCKdY5cyoeSqVQecfG9FcL7Xkyetu1P6IsE';

// Load the Storage compat SDK on demand (idempotent). Resolves true once
// firebase.storage is available, false if the SDK can't be loaded.
window.MARSVET_ensureStorageSDK = function () {
    return new Promise(function (resolve) {
        if (typeof firebase !== 'undefined' && firebase.storage) return resolve(true);
        if (typeof document === 'undefined') return resolve(false);
        var existing = document.querySelector('script[data-mv-storage-sdk]');
        if (existing) {
            existing.addEventListener('load', function () {
                resolve(!!(typeof firebase !== 'undefined' && firebase.storage));
            });
            existing.addEventListener('error', function () { resolve(false); });
            return;
        }
        var s = document.createElement('script');
        s.src = window.STORAGE_SDK_URL;
        s.integrity = window.STORAGE_SDK_INTEGRITY;
        s.async = false;
        s.setAttribute('data-mv-storage-sdk', '1');
        s.onload = function () { resolve(!!(typeof firebase !== 'undefined' && firebase.storage)); };
        s.onerror = function () { console.warn('[assets] Storage SDK failed to load'); resolve(false); };
        document.head.appendChild(s);
    });
};

// Is the signed-in account the designated (founding) admin?
//
// The pages do not carry the admin's e-mail address as a literal to compare
// to user.email: that would publish the address on every teacher page, and
// be a second copy of a decision the rules already make: isDesignatedAdmin()
// in firestore.rules checks the `admin` custom claim on the sign-in token. So
// ask the rules. researchArchive is readable by isDesignatedAdmin() alone, and
// a server read of a document nobody writes answers "is it you?" without
// fetching anything. A token without the claim is answered here, with no
// read: the rules see the same token.
//
// Resolves true or false. A denied read is false. Any other failure (offline,
// no Firestore) rejects, so the caller can keep what it knew rather than
// demote the admin on a network blip. One read per call; call it only where
// the answer changes what the page does.
window.MARSVET_isDesignatedAdmin = async function MARSVET_isDesignatedAdmin(db, user) {
    if (!db || !user || user.isAnonymous) return false;
    const token = await user.getIdTokenResult();
    if (!token || !token.claims || token.claims.admin !== true) return false;
    try {
        await db.collection('researchArchive').doc('_designated-admin-probe').get({ source: 'server' });
        return true;
    } catch (e) {
        if (e && e.code === 'permission-denied') return false;
        throw e;
    }
};

// RFC4122 v4 uuid, crypto-backed when available (browser context — Date/Math
// fallbacks are fine here).
window.MARSVET_uuid = function () {
    try {
        if (self.crypto && self.crypto.randomUUID) return self.crypto.randomUUID();
        var buf = new Uint8Array(16);
        self.crypto.getRandomValues(buf);
        buf[6] = (buf[6] & 0x0f) | 0x40;
        buf[8] = (buf[8] & 0x3f) | 0x80;
        var hex = [];
        for (var i = 0; i < 16; i++) hex.push((buf[i] + 0x100).toString(16).slice(1));
        return hex.slice(0, 4).join('') + '-' + hex.slice(4, 6).join('') + '-' +
               hex.slice(6, 8).join('') + '-' + hex.slice(8, 10).join('') + '-' +
               hex.slice(10, 16).join('');
    } catch (e) {
        return 'a' + Date.now().toString(16) + Math.floor(Math.random() * 1e9).toString(16);
    }
};

// Upload an already-downscaled image (data URL) to Storage and return a
// permanent download URL. Falls back to the data URL itself when uploads are
// disabled or anything fails, so callers can ALWAYS use the result directly as
// an <img> src. `opts.kind` tags the asset index; opts.w/opts.h are recorded.
window.MARSVET_uploadImageAsset = async function (dataUrl, opts) {
    opts = opts || {};
    if (!window.STORAGE_UPLOADS_ENABLED) return dataUrl; // dormant — base64 as today
    try {
        if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) return dataUrl;
        var user = firebase.auth && firebase.auth().currentUser;
        var uid = (window.currentTeacher && window.currentTeacher.uid) || (user && user.uid);
        if (!uid || typeof dataUrl !== 'string' || dataUrl.indexOf('data:') !== 0) return dataUrl;
        var ready = await window.MARSVET_ensureStorageSDK();
        if (!ready) return dataUrl;

        var mime = dataUrl.slice(5, dataUrl.indexOf(';')) || 'image/png';
        var ext = (mime.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'png';
        var id = window.MARSVET_uuid();
        var path = 'teacher-uploads/' + uid + '/' + id + '.' + ext;
        var ref = firebase.storage().ref().child(path);
        await ref.putString(dataUrl, 'data_url');
        var url = await ref.getDownloadURL();

        // Best-effort asset index (provenance / future listing). Never blocks.
        try {
            await firebase.firestore().collection('assets').doc(id).set({
                id: id, ownerUid: uid, path: path, url: url, contentType: mime,
                kind: opts.kind || 'image', w: opts.w || null, h: opts.h || null,
                createdAt: firebase.firestore.FieldValue.serverTimestamp()
            });
        } catch (e) { console.warn('[assets] index write skipped:', e && e.message); }

        return url;
    } catch (e) {
        console.warn('[assets] upload failed, using inline image:', e && e.message);
        return dataUrl; // graceful fallback — never block the teacher
    }
};

// ============================================================================
// SIGN-OUT: clear the Firestore offline cache (a recorded project decision)
// ============================================================================
//
// `enablePersistence` is on, which is what makes the app's offline
// promise true: without an IndexedDB cache a write made offline lives only in
// the SDK's volatile in-memory queue and a reload discards it.
//
// The cost, taken deliberately at the time and recorded here: on a
// SHARED CLASSROOM TABLET the cache outlives the student. Team drafts and
// session docs sit in IndexedDB after they walk away, and the logout
// sweep does not touch it — that clears `localStorage` keys, which is a
// different store.
//
// clearPersistence() cannot simply be bolted onto the existing sweep: it
// rejects with `failed-precondition` while any Firestore operation is live, so
// Firestore has to be TERMINATED first. That makes it a one-way door for the
// page — every call site here is immediately followed by a reload or a navigation,
// which is exactly why the cache clear belongs at sign-out and nowhere else.
//
// NEVER BLOCKS THE SIGN-OUT. A student who cannot sign out is a worse failure
// than a cache that outlives them, and on a shared device the sign-out is the
// thing protecting the NEXT student. So every step is caught, the whole call
// is time-boxed, and the caller proceeds regardless.
window.MARSVET_clearFirestoreCache = async function MARSVET_clearFirestoreCache() {
    if (!window.firebase || !firebase.apps || !firebase.apps.length) return false;
    var db;
    try { db = firebase.firestore(); } catch (e) { return false; }
    if (!db || typeof db.terminate !== 'function' ||
        typeof db.clearPersistence !== 'function') {
        // Modular build, or an SDK without the compat surface. Say so rather
        // than reporting a success that did not happen.
        console.warn('[Firebase] cache not cleared: terminate/clearPersistence unavailable');
        return false;
    }
    // A wedged IndexedDB can make either call hang indefinitely, and a hang
    // here strands the student on a half-signed-out page. Same 6s race the
    // erasure and auth paths use.
    var timedOut = false;
    var guard = new Promise(function (resolve) {
        setTimeout(function () { timedOut = true; resolve(); }, 6000);
    });
    await Promise.race([
        (async function () {
            // The LA dashboard's event store (EVENT_STORE_DB in
            // analytics/firebase-service.js) is a copy of the same reads,
            // kept by the app rather than the SDK so a teacher's next visit
            // does not read the term's history again: it goes with the cache.
            // Its own connections are short-lived: one that is open now (an
            // export under way in another tab) closes in a moment, and the
            // delete goes through then.
            await new Promise(function (resolve) {
                try {
                    if (typeof indexedDB === 'undefined') { resolve(); return; }
                    var del = indexedDB.deleteDatabase('marsvet-la-events');
                    del.onsuccess = del.onerror = function () { resolve(); };
                    del.onblocked = function () { setTimeout(resolve, 2000); };
                } catch (e) { resolve(); }
            });
            try {
                await db.terminate();
                await db.clearPersistence();
            } catch (e) {
                // failed-precondition here means another TAB still holds the
                // cache open — the sign-out is still correct, the device just
                // keeps the cache until that tab closes. Worth saying, not
                // worth blocking.
                console.warn('[Firebase] cache not cleared:', (e && e.code) || (e && e.message) || e);
            }
        })(),
        guard,
    ]);
    if (timedOut) {
        console.warn('[Firebase] cache clear timed out; continuing sign-out');
        return false;
    }
    return true;
};

// ============================================================================
// DO NOT TRACK (a recorded project decision)
// ============================================================================
//
// Honoured, and honoured NARROWLY, because the two halves of "tracking" are
// not the same thing here.
//
// DNT (and its successor, Global Privacy Control) is a request not to be
// TRACKED — not a request to be locked out of the lesson. So honouring DNT
// suppresses PASSIVE TELEMETRY: the analytics event stream, the session
// records built from it, and crash reports. It deliberately does NOT touch:
//
//   - the student's own work (pendingSubmissions, teamDrafts, teamDecisions).
//     Refusing to save what a child just wrote, in the name of their privacy,
//     would be an absurd reading of the signal and would cost them the lesson.
//   - questionnaires and micro-surveys, which a student ACTIVELY fills in
//     under explicit consent. Answering a question you were asked is not
//     being tracked.
//   - anything device-local. DNT asks a site not to collect about you; it does
//     not ask your own browser to forget what you are doing.
//
// The signal is read fresh each time rather than cached: a student can turn it
// on mid-session, and the point of honouring it is to honour it then too.
window.MARSVET_doNotTrack = function MARSVET_doNotTrack() {
    try {
        // Global Privacy Control is the one still gaining ground — and it is
        // the one with legal weight in several jurisdictions — so it is
        // checked first and treated as equivalent.
        if (typeof navigator !== 'undefined' && navigator.globalPrivacyControl === true) return true;
        var dnt = (typeof navigator !== 'undefined' &&
                   (navigator.doNotTrack || navigator.msDoNotTrack)) ||
                  (typeof window !== 'undefined' && window.doNotTrack) || null;
        // '1' and 'yes' are both in the wild. '0'/'unspecified'/null are not
        // a request, and must NOT be read as one — treating "unspecified" as
        // opt-out would silently drop most of the cohort.
        return dnt === '1' || dnt === 'yes';
    } catch (e) {
        // A detector that throws must not decide the question either way.
        return false;
    }
};
