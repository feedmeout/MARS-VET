/**
 * The camera AR mode: its safety switch and every string it shows.
 *
 * THE SWITCH. CAMERA_AR_ENABLED below is the one place the camera AR mode is
 * turned on. It is ON: every student in an AR class
 * sees each station that has a card through the camera, on its printed
 * station card, with the screen view as the automatic fallback; the consent
 * screen carries the camera line and the hub has "Station cards". It is not
 * a class setting, a teacher override or a student toggle: it is on for every
 * AR class at once. Setting it back to `false` (a one-line pull request, a
 * deploy) restores everything as it was before: the scene viewer never asks
 * for the camera and shows the screen view, the consent screen has no camera
 * line, the hub no "Station cards"; tests/unit/camera-ar-switch.test.mjs pins
 * both states.
 *
 * With the switch off, on a local test server (127.0.0.1 or localhost, never
 * the live host) a test can turn the mode on for its own tab by setting
 * window.MARSVET_CAMERA_AR_TEST = true before this file runs, or
 * sessionStorage['camera-ar-test'] = '1'. Nothing on a real host reads them.
 *
 * THE CAMERA DEMO. camera-demo.html turns the mode on for its own tab on any host,
 * the live one included, because that tab is a demonstration tab: it carries
 * the demo flag (sessionStorage 'marsvet-demo-mode'), so firebase-config.js
 * replaces the backend with the in-browser demo stand-in (js/demo-mode.js) and
 * js/demo-storage.js gives it its own storage namespace ('demo-cam:'). It runs
 * on sample data, needs no account and writes nothing to the study's
 * database. Both flags are needed: the camera-demo flag alone does nothing,
 * and the ordinary demo (demo.html's student and teacher entries) keeps the
 * screen view while the switch is off.
 *
 * THE COPY. Every string the camera mode shows lives in COPY below, in both
 * languages: the scene viewer's camera notices, the consent line and the
 * hub's station cards. Keeping them here keeps camera wording out of every
 * surface a student sees with the switch off; tests/audit-copy.mjs lints the
 * file with every rule except `no-markers`, which describes the screen view,
 * and tests/unit/camera-ar-switch.test.mjs pins the switched-off state too.
 *
 * Loaded by scene-viewer.html, index.html, hub.html and camera-demo.html. No
 * dependencies.
 */
(function (global) {
    'use strict';

    // ── THE CAMERA SAFETY SWITCH ─────────────────────────────────────────
    var CAMERA_AR_ENABLED = true;

    function isLoopback(host) {
        return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1';
    }

    function testOptIn() {
        try {
            if (!global.location || !isLoopback(global.location.hostname)) return false;
            if (global.MARSVET_CAMERA_AR_TEST === true) return true;
            return !!(global.sessionStorage && global.sessionStorage.getItem('camera-ar-test') === '1');
        } catch (e) { return false; }
    }

    // The same flag set to false (or sessionStorage['camera-ar-test'] = '0'),
    // on a local test server only, runs its tab as if the switch were off: the
    // browser tests of the screen view and of the switched-off app use it, so
    // they do not depend on how the switch ships. The live host ignores it.
    function testOptOut() {
        try {
            if (!global.location || !isLoopback(global.location.hostname)) return false;
            if (global.MARSVET_CAMERA_AR_TEST === false) return true;
            return !!(global.sessionStorage && global.sessionStorage.getItem('camera-ar-test') === '0');
        } catch (e) { return false; }
    }

    // A camera-demo tab: a demonstration tab (sample data, no database) that
    // was entered through camera-demo.html.
    function cameraDemo() {
        try {
            var ss = global.sessionStorage;
            return !!(ss && ss.getItem('marsvet-demo-mode') === '1' && ss.getItem('marsvet-camera-demo') === '1');
        } catch (e) { return false; }
    }

    // The way back from a station opened from the camera demo. The scene
    // viewer's exits (Back and the report button) lead to the student app
    // (index.html), which the camera demo never sets up: "Back" from a
    // station opened there would show the research consent form. In a
    // camera-demo tab Back leads to the demo
    // page the station was opened from instead: js/camera-demo.js keeps its
    // address in sessionStorage 'camera-demo-return' when a station or a card
    // is opened, and only an address of the demo page itself (its first view
    // or a station's view, with an anchor) is followed. The report button
    // still opens the report, and the tab comes back to that page once the
    // report is sent (scene-viewer.html leaveViewer, app.js
    // _leaveCameraDemoReport). Null in every other tab, a student's included,
    // whose exits stay as they are.
    var DEMO_RETURN = /^camera-demo\.html(?:\?station=[A-Za-z0-9_-]+)?(?:#[A-Za-z0-9_-]+)?$/;
    function demoReturn() {
        if (!cameraDemo()) return null;
        var back = '';
        try { back = String(global.sessionStorage.getItem('camera-demo-return') || ''); } catch (e) { back = ''; }
        return DEMO_RETURN.test(back) ? back : 'camera-demo.html';
    }

    // The ordinary demo: a demonstration tab NOT entered through
    // camera-demo.html (demo.html's student and teacher entries). It keeps the
    // screen view with the switch on too: visitors mostly look on a computer,
    // and the camera demo is the camera mode's own showcase.
    function ordinaryDemo() {
        try {
            var ss = global.sessionStorage;
            return !!(ss && ss.getItem('marsvet-demo-mode') === '1' && ss.getItem('marsvet-camera-demo') !== '1');
        } catch (e) { return false; }
    }

    // The switch as this tab sees it: the committed switch, unless a local
    // test runs its tab switched off.
    function switchOn() { return CAMERA_AR_ENABLED === true && !testOptOut(); }

    function enabled() { return (switchOn() && !ordinaryDemo()) || testOptIn() || cameraDemo(); }

    // ── THE STUDENT'S CHOICE ────────────────────────────────────────────
    // In the AR view a student can turn
    // the camera on or off. available() says where the camera can run at
    // all: the switch (the ordinary demo too), a local test opt-in or the
    // camera demo; the scene viewer shows its camera button there, at a
    // station with a printed card. The choice holds for the tab
    // (sessionStorage 'marsvet-camera-choice': 'on' or 'off'). With none
    // made, a station opens as enabled() says: in the camera in an AR class
    // and in the camera demo, on the screen in the ordinary demo. wanted()
    // is the result. With the switch off nothing changes: available() is
    // false on every real host outside the camera demo.
    var CHOICE_KEY = 'marsvet-camera-choice';
    var choiceMemo = null;   // the choice where the tab's storage refuses it
    function available() { return switchOn() || testOptIn() || cameraDemo(); }
    function choice() {
        try {
            var v = global.sessionStorage ? global.sessionStorage.getItem(CHOICE_KEY) : null;
            if (v === 'on' || v === 'off') return v;
        } catch (e) { /* the memo below */ }
        return choiceMemo;
    }
    function setChoice(on) {
        choiceMemo = on ? 'on' : 'off';
        try { if (global.sessionStorage) global.sessionStorage.setItem(CHOICE_KEY, choiceMemo); } catch (e) { /* the memo holds it */ }
    }
    function wanted() {
        if (!available()) return false;
        var c = choice();
        if (c === 'on') return true;
        if (c === 'off') return false;
        return enabled();
    }

    // Lively clues (js/ar-lively.js):
    // the card's own parts move with its clues, in the camera view. Which
    // stations' lively blocks run in this tab:
    //   'all'       a camera-demo tab (unless the demo's menu turns them off,
    //               ?lively=off on the station's address), or a local test
    //               server with ?lively=on;
    //   'students'  any other tab, a student's included: only the blocks a
    //               station opens to students (`students: true` in its scene
    //               config; every station);
    //   'none'      ?lively=off.
    function lively() {
        try {
            var m = /[?&]lively=(on|off)(?:&|$)/.exec(String((global.location && global.location.search) || ''));
            if (m && m[1] === 'off') return 'none';
            if (cameraDemo()) return 'all';
            if (m && m[1] === 'on' && global.location && isLoopback(global.location.hostname)) return 'all';
            return 'students';
        } catch (e) { return 'none'; }
    }

    // ── THE 3D ROOM'S SWITCH ─────────────────────────────────────────────
    // The 3D room (js/ar-depth.js): in
    // the camera view the station card's own art is drawn as a small lit
    // room, its parts at depth, turning with the phone's tilt. Setting
    // DEPTH_ENABLED to false (a one-line pull request) turns it off
    // everywhere, the camera demo included: the camera view is then exactly
    // as it was before. With it on, which stations' depth blocks run in this
    // tab, as lively() above:
    //   'all'       a camera-demo tab (unless the demo's menu turns it off,
    //               ?depth=off on the station's address), or a local test
    //               server with ?depth=on;
    //   'students'  any other tab, a student's included: only the blocks a
    //               station opens to students (`students: true` in its scene
    //               config; every station);
    //   'none'      ?depth=off, or the switch off.
    var DEPTH_ENABLED = true;
    function depth() {
        if (DEPTH_ENABLED !== true) return 'none';
        try {
            var m = /[?&]depth=(on|off)(?:&|$)/.exec(String((global.location && global.location.search) || ''));
            if (m && m[1] === 'off') return 'none';
            if (cameraDemo()) return 'all';
            if (m && m[1] === 'on' && global.location && isLoopback(global.location.hostname)) return 'all';
            return 'students';
        } catch (e) { return 'none'; }
    }

    // ── THE MODELS' SWITCH ───────────────────────────────────────────────
    // The stations' 3D models (js/ar-models.js): in the 3D room, the parts
    // that have a model (assets/models/stations/models.json) are drawn as
    // those models. MODELS_ENABLED is the switch for every student: on, and
    // a student sees the models only after tapping "Tap to see in 3D" on the
    // stage (js/ar-depth.js). With it off, ?models=on on a station's address
    // turns them on for that tab (any host, the live one included, for phone
    // tests); with it on, ?models=off turns them off for that tab, to
    // compare. Either way they need the 3D room (depth() above): with the
    // room off there are no models.
    var MODELS_ENABLED = true;
    function models() {
        if (depth() === 'none') return false;
        try {
            var m = /[?&]models=(on|off)(?:&|$)/.exec(String((global.location && global.location.search) || ''));
            if (m) return m[1] === 'on';
        } catch (e) { return false; }
        return MODELS_ENABLED === true;
    }

    // ── A TEACHER'S SCENE IN 3D ──────────────────────────────────────────
    // A scene a teacher built in the Scene Builder, with objects placed on
    // it, can be seen in 3D in the screen view (js/scene-3d.js): the bar's
    // "See in 3D" stands its objects out of the picture, each drawn as its 3D
    // model where the object pool has one (assets/models/stock/models.json).
    // SCENE3D_ENABLED is the switch for every student: with it on,
    // ?scene3d=off on the scene's address turns it off for that tab, and with
    // it off ?scene3d=on turns it on (any host, the live one included, for
    // phone tests). It needs no camera and no 3D room of a station's: depth()
    // above leaves it alone. Its models follow the models' switch (?models=on
    // or off, MODELS_ENABLED); without them the objects stand out flat.
    var SCENE3D_ENABLED = true;
    function scene3d() {
        try {
            var m = /[?&]scene3d=(on|off)(?:&|$)/.exec(String((global.location && global.location.search) || ''));
            if (m) return m[1] === 'on';
        } catch (e) { return false; }
        return SCENE3D_ENABLED === true;
    }
    function scene3dModels() {
        if (!scene3d()) return false;
        try {
            var m = /[?&]models=(on|off)(?:&|$)/.exec(String((global.location && global.location.search) || ''));
            if (m) return m[1] === 'on';
        } catch (e) { return false; }
        return MODELS_ENABLED === true;
    }

    // ── THE HOLD'S SWITCH ────────────────────────────────────────────────
    // The hold: once the camera has found the
    // station card, the card stays on the screen when the camera loses it,
    // drawn from its own art, with its clues and its 3D room, so the student
    // can move the phone freely; pointing at the card again shows it live.
    // Setting HOLD_ENABLED to false (a one-line pull request) restores the
    // view as it was: a lost card goes back to the search. ?hold=off on a
    // station's address does the same for that tab, to compare.
    var HOLD_ENABLED = true;
    function hold() {
        if (HOLD_ENABLED !== true) return false;
        try { return !/[?&]hold=off(?:&|$)/.test(String((global.location && global.location.search) || '')); } catch (e) { return true; }
    }

    // ── THE ROOM'S PICTURE ───────────────────────────────────────────────
    // The 3D room (js/ar-depth.js) is drawn from the card's art. The live
    // picture, the room cut from the camera's own picture of the card while
    // the camera sees it, flickers and shakes on an iPhone (each pose's small
    // error moves it against the card), so it is a phone test's only, and a
    // phone too slow to cut it keeps the drawn room. In a phone test or in
    // the demo's menu:
    //   'drawn'   as shipped (and ?room=drawn): the room drawn from the card's art;
    //   'live'    ?room=live: the camera's picture while it sees the card;
    //   'forced'  ?room=forced: the camera's picture even where the slow
    //             rule would stop it (a test of how a slow phone copes).
    function roomPicture() {
        try {
            var m = /[?&]room=(drawn|live|forced)(?:&|$)/.exec(String((global.location && global.location.search) || ''));
            return m ? m[1] : 'drawn';
        } catch (e) { return 'drawn'; }
    }

    // One { en, el } pair per string, the shape the rest of the app uses, so
    // tests/audit-copy.mjs reads every English value.
    var COPY = {
        // Scene viewer (student). One line before the browser's own camera prompt.
        prePrompt: { en: 'The camera finds the station card. Tap Allow.',
            el: 'Η κάμερα βρίσκει την κάρτα του σταθμού. Πάτησε «Να επιτρέπεται».' },
        starting: { en: 'Starting the camera…',
            el: 'Η κάμερα ξεκινά…' },
        // The short notice shown with the screen view, per reason.
        fallback_unavailable: { en: 'The camera is not available on your device, so the scene is shown on the screen.',
            el: 'Η κάμερα δεν είναι διαθέσιμη στη συσκευή σου, γι’ αυτό η σκηνή εμφανίζεται στην οθόνη.' },
        fallback_denied: { en: 'The camera was not allowed, so the scene is shown on the screen.',
            el: 'Δεν δόθηκε άδεια για την κάμερα, γι’ αυτό η σκηνή εμφανίζεται στην οθόνη.' },
        fallback_error: { en: 'The camera could not start, so the scene is shown on the screen.',
            el: 'Η κάμερα δεν μπόρεσε να ξεκινήσει, γι’ αυτό η σκηνή εμφανίζεται στην οθόνη.' },
        fallback_no_lock: { en: 'The station card was not found, so the scene is shown on the screen.',
            el: 'Η κάρτα του σταθμού δεν βρέθηκε, γι’ αυτό η σκηνή εμφανίζεται στην οθόνη.' },
        retry: { en: 'Try camera again', el: 'Δοκίμασε ξανά την κάμερα' },
        dismiss: { en: 'Close', el: 'Κλείσιμο' },
        stageLabel: { en: 'Camera view of the station card',
            el: 'Προβολή κάμερας της κάρτας του σταθμού' },
        // A tapped clue zooms the camera view onto it; the button zooms back out.
        zoomOut: { en: 'Whole card', el: 'Όλη η κάρτα' },
        // The card left the camera view: it stays on the screen, drawn from
        // its own picture, until the camera finds it again (the hold; with
        // the hold off, only while a clue is open).
        held: { en: 'The card stays on the screen: you can move the phone.',
            el: 'Η κάρτα μένει στην οθόνη: μπορείς να μετακινήσεις το κινητό.' },
        // The camera sees another station's card (js/camera-mode.js): in
        // class it says whose card it is, in the camera demo it opens it.
        otherCard: { en: 'The card in the camera is for Station {n}. Your team is at Station {m}.',
            el: 'Η κάρτα στην κάμερα είναι για τον σταθμό {n}. Η ομάδα σου είναι στον σταθμό {m}.' },
        openingCard: { en: 'Opening the station on the card in the camera…',
            el: 'Ανοίγει ο σταθμός της κάρτας στην κάμερα…' },
        // The 3D room (js/ar-depth.js). An iPhone asks once for motion access,
        // from this button; then (or at once where no permission is asked)
        // one line tells the student how to look inside.
        depthButton: { en: 'Tap to see in 3D', el: 'Πάτησε για να δεις σε 3D' },
        depthHint: { en: 'Tilt the phone a little to look inside.',
            el: 'Γείρε λίγο το κινητό για να δεις μέσα.' },
        // The AR view's camera button,
        // in the findings panel's header: from the screen view it opens the
        // station in the camera, from the camera it goes back to the picture.
        toCamera: { en: 'Camera', el: 'Κάμερα' },
        toScreen: { en: 'Picture', el: 'Εικόνα' },
        // A teacher's scene in 3D (js/scene-3d.js): the bar's button (back to
        // the flat picture: toScreen), then one line on how to turn the view,
        // on a phone or with a computer's mouse.
        scene3dButton: { en: 'See in 3D', el: 'Δες σε 3D' },
        scene3dHintTilt: { en: 'Tilt the phone a little to look round the objects.',
            el: 'Γείρε λίγο το κινητό για να δεις γύρω από τα αντικείμενα.' },
        scene3dHintMouse: { en: 'Move the mouse over the picture to look round the objects.',
            el: 'Κίνησε το ποντίκι πάνω στην εικόνα για να δεις γύρω από τα αντικείμενα.' },
        // Consent screen (student): one line.
        consentLine: { en: 'Camera pictures used to find the station cards stay on your device. Nothing is stored or uploaded.',
            el: 'Οι εικόνες της κάμερας που βρίσκουν τις κάρτες των σταθμών μένουν στη συσκευή σου. Τίποτα δεν αποθηκεύεται ούτε ανεβαίνει.' },
        // Hub (teacher): the button and its line in the teacher's language, the
        // printed cards in the print language (js/station-cards.js).
        cardsButton: { en: 'Station cards', el: 'Κάρτες σταθμών' },
        cardsLabel: { en: 'For AR classes: one A4 card per station, with the scene the camera finds.',
            el: 'Για τάξεις AR: μία κάρτα A4 ανά σταθμό, με τη σκηνή που βρίσκει η κάμερα.' },
        cardsPick: { en: 'Choose a scenario first.', el: 'Διαλέξτε πρώτα σενάριο.' },
        cardsTitle: { en: 'MARS-VET Station Cards', el: 'Κάρτες σταθμών MARS-VET' },
        cardsStation: { en: 'Station {n}', el: 'Σταθμός {n}' },
        cardsFooter: { en: 'Print on matte paper. Do not laminate.', el: 'Τυπώστε σε ματ χαρτί. Μην πλαστικοποιείτε.' },
        cardsQrAlt: { en: 'QR code for station {n}', el: 'Κωδικός QR για τον σταθμό {n}' }
    };

    function copy(lang, key) {
        var e = COPY[key];
        if (!e) return '';
        return (lang === 'el' && e.el) ? e.el : (e.en || '');
    }

    // ── Consent screen line ─────────────────────────────────────────────
    // index.html only. Added to the "What Data We Collect" list when the
    // switch is on, re-labelled when the student flips the language. With the
    // switch off nothing is added, so the consent text is the approved one.
    function currentLang() {
        try {
            var l = (global.document && global.document.documentElement.getAttribute('lang')) ||
                (global.localStorage && global.localStorage.getItem('marsvet_language')) || 'en';
            return l === 'el' ? 'el' : 'en';
        } catch (e) { return 'en'; }
    }

    function addConsentLine(doc) {
        doc = doc || global.document;
        if (!enabled() || !doc) return null;
        var list = doc.querySelector('#consent-screen .consent-section .consent-list');
        if (!list) return null;
        var li = doc.getElementById('consent-camera-line');
        if (!li) {
            li = doc.createElement('li');
            li.id = 'consent-camera-line';
            list.appendChild(li);
        }
        li.textContent = copy(currentLang(), 'consentLine');
        return li;
    }

    if (global.document && global.document.addEventListener) {
        var onReady = function () { addConsentLine(); };
        if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', onReady);
        else onReady();
        global.document.addEventListener('marsvet-language-changed', function (e) {
            var li = global.document.getElementById('consent-camera-line');
            if (!li) return;
            var lang = (e && e.detail && e.detail.lang) || currentLang();
            li.textContent = copy(lang, 'consentLine');
        });
    }

    var api = {
        enabled: enabled,
        cameraDemo: cameraDemo,
        demoReturn: demoReturn,
        lively: lively,
        depth: depth,
        models: models,
        hold: hold,
        scene3d: scene3d,
        scene3dModels: scene3dModels,
        roomPicture: roomPicture,
        // Read by the 3D room's tests; never consulted at runtime.
        DEPTH_SWITCH: DEPTH_ENABLED === true,
        // Read by the hold's tests; never consulted at runtime.
        HOLD_SWITCH: HOLD_ENABLED === true,
        // Read by the models' tests; never consulted at runtime.
        MODELS_SWITCH: MODELS_ENABLED === true,
        // Read by the teacher's scene's 3D tests; never consulted at runtime.
        SCENE3D_SWITCH: SCENE3D_ENABLED === true,
        isLoopback: isLoopback,
        copy: copy,
        COPY: COPY,
        addConsentLine: addConsentLine,
        // The student's choice.
        available: available,
        choice: choice,
        setChoice: setChoice,
        wanted: wanted,
        // Read by the switch tests; never consulted at runtime. The switch
        // as this tab sees it (a local test may run its tab switched off).
        SWITCH: switchOn()
    };
    global.CameraARConfig = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
