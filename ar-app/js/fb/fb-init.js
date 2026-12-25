/**
 * fb-init.js — MV.fb.ensure(opts), the one place a page starts Firebase.
 *
 * Every file that talked to Firebase used to start it itself, with its own copy
 * of the same few lines:
 *
 *     if (!firebase.apps.length) firebase.initializeApp(window.FIREBASE_CONFIG);
 *     window.MARSVET_initAppCheck && window.MARSVET_initAppCheck();
 *     db = firebase.firestore();
 *
 * The copies differed in ways that matter: whether App Check is started,
 * whether Firestore keeps its offline cache, whether the sign-in is kept
 * across browser restarts, and what happens when Firebase cannot be started.
 * Each difference is now an option, and each caller passes the options that
 * give what its copy did, so the start-up calls to the SDK are made from here
 * and nowhere else.
 *
 * Loaded right after firebase-config.js on every page that uses Firebase,
 * after js/shared/mv-core.js. It reads nothing at load. At call time it uses
 * whatever window.firebase is then: the compat SDK (vendor/firebase/), the stand-in
 * js/demo-mode.js puts there in a demo tab, or the e2e fake
 * (tests/e2e/fixtures/fake-firebase.js). It calls only what all three have:
 * firebase.apps, initializeApp(), firestore(), auth(), the Firestore's
 * enablePersistence() and the Auth's setPersistence(). App Check is started
 * through MARSVET_initAppCheck (firebase-config.js), which stays the one place
 * that knows its key and its timing; a page without it (the e2e fake) skips
 * the call.
 *
 *   MV.fb.ensure(opts) → { app, created, db, auth, persistence }, or null
 *
 *     The default app is made once. When firebase.apps is empty and the page
 *     is configured (IS_FIREBASE_CONFIGURED and FIREBASE_CONFIG are set), it
 *     calls firebase.initializeApp(FIREBASE_CONFIG), through the emulator
 *     wiring firebase-config.js wraps around it when that is on, and `created`
 *     is true. When an app is there already, that app is used. Then, in this
 *     order, at once, before the caller's first read:
 *
 *       appCheck: true         MARSVET_initAppCheck(), when it is defined
 *                 'ifCreated'  the same, only when this call made the app
 *                 false        never
 *       persistence: 'none'      nothing (the default)
 *                    'multiTab'  firestore().enablePersistence({ synchronizeTabs: true })
 *       authPersistence: null     nothing (the default)
 *                        'local'  auth().setPersistence(LOCAL), not awaited; a
 *                                 throw from setPersistence is ignored
 *
 *     db and auth are getters: firebase.firestore() and firebase.auth() are
 *     called when the caller reads them, so each service is made at the moment
 *     the caller asks for it, as it was, and a service the page did not load
 *     throws there. `persistence` is null unless it was asked for. Then it is
 *     the promise enablePersistence returned, or a rejected promise carrying
 *     what enablePersistence threw at once (the SDK throws failed-precondition
 *     when Firestore has already started), or null when the Firestore in hand
 *     has no enablePersistence at all (a modular build). Where the page's
 *     storage is full or refused, the cache is not asked for and the promise
 *     is rejected: the page works online, without it (noRoom below).
 *
 *     onMissingConfig says what happens when Firebase cannot be started here:
 *     there is no window.firebase, or there is no app yet and the page is not
 *     configured.
 *       'null'   return null (the default)
 *       'throw'  throw it, for a caller whose catch reports the failure: a
 *                ReferenceError "firebase is not defined" when there is no SDK
 *                (the error a direct firebase.apps read threw), an Error when
 *                the page is not configured
 *       'open'   carry on without an app: the handle comes back with app null
 *                and nothing started, and the caller's first use of db or auth
 *                throws inside the caller's own try, where it fails open (the
 *                student app's sign-in gate)
 *     An error thrown by the SDK itself (initializeApp, firestore(), auth())
 *     is never caught here: it reaches the caller as it did before.
 */
(function (global) {
    'use strict';

    const APP_CHECK = [true, false, 'ifCreated'];
    const PERSISTENCE = ['none', 'multiTab'];
    const AUTH_PERSISTENCE = [null, 'local'];
    const ON_MISSING = ['null', 'throw', 'open'];

    function option(o, name, allowed, fallback) {
        const v = o[name] === undefined ? fallback : o[name];
        if (allowed.indexOf(v) === -1) throw new TypeError('MV.fb.ensure: unknown ' + name + ' ' + String(v));
        return v;
    }

    function noSdk() {
        return new ReferenceError('firebase is not defined');
    }

    /** The handle a call returns. The services are made when they are read. */
    function handle(fb, app, created) {
        return {
            app: app,
            created: created,
            persistence: null,
            get db() {
                if (!fb) throw noSdk();
                return fb.firestore();
            },
            get auth() {
                if (!fb) throw noSdk();
                return fb.auth();
            },
        };
    }

    /**
     * Is the page's storage full, or refused by the browser? Between tabs the
     * offline cache keeps its state there, and a write that fails stops
     * Firestore for as long as the page is open: nothing is read, nothing
     * sent. The room asked for leaves some for the page itself.
     */
    function noRoom() {
        const key = 'marsvet-room';
        try {
            const store = global.localStorage;
            if (!store) return false;
            try { store.setItem(key, new Array(50001).join('0')); } finally { store.removeItem(key); }
            return false;
        } catch (e) { return true; }
    }

    function ensure(opts) {
        const o = opts || {};
        const appCheck = option(o, 'appCheck', APP_CHECK, true);
        const persistence = option(o, 'persistence', PERSISTENCE, 'none');
        const authPersistence = option(o, 'authPersistence', AUTH_PERSISTENCE, null);
        const onMissing = option(o, 'onMissingConfig', ON_MISSING, 'null');

        // The SDK by its bare name and the page's settings on window, as the
        // copies read them (on a page the two are the same object).
        const fb = typeof firebase !== 'undefined' ? firebase : undefined;
        const cannotStart = (error) => {
            if (onMissing === 'throw') throw error;
            if (onMissing === 'open') return handle(fb, null, false);
            return null;
        };
        if (!fb) return cannotStart(noSdk());

        let app;
        let created = false;
        if (!fb.apps || !fb.apps.length) {
            if (!(global.IS_FIREBASE_CONFIGURED && global.FIREBASE_CONFIG)) {
                return cannotStart(new Error('Firebase is not configured on this page'));
            }
            app = fb.initializeApp(global.FIREBASE_CONFIG);
            created = true;
        } else {
            app = fb.apps[0];
        }

        if ((appCheck === true || (appCheck === 'ifCreated' && created)) &&
            typeof global.MARSVET_initAppCheck === 'function') {
            global.MARSVET_initAppCheck();
        }

        const h = handle(fb, app, created);

        if (persistence === 'multiTab') {
            const db = fb.firestore();
            if (db && typeof db.enablePersistence === 'function') {
                try {
                    if (noRoom()) throw new Error('No room in the page\'s storage for the offline cache');
                    h.persistence = db.enablePersistence({ synchronizeTabs: true });
                } catch (e) {
                    h.persistence = Promise.reject(e);
                }
            }
        }

        if (authPersistence === 'local') {
            const auth = fb.auth();
            try { auth.setPersistence(fb.auth.Auth.Persistence.LOCAL); } catch (e) { /* non-fatal */ }
        }

        return h;
    }

    const MV = global.MV || (global.MV = {});
    MV.fb = { ensure };
})(typeof window !== 'undefined' ? window : globalThis);
