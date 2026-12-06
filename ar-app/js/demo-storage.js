/**
 * demo-storage.js: a demonstration tab's own localStorage.
 *
 * js/boot-watchdog.js, the first script on every page, writes demo-storage.js
 * when the tab carries the demo flag, so it runs before any page script
 * reads a key; firebase-config.js writes it too, for a page without the
 * watchdog, and demo.html loads it when it prepares a walkthrough. It
 * replaces the tab's `localStorage` with a view of the origin's one real
 * localStorage in which only keys under the tab's prefix exist: everything
 * the demo reads or writes lives there, and no key a real session uses is
 * visible or reachable from the tab.
 *
 * Without it a demonstration shared every key with a real session in the same
 * browser. A teacher showing the demo in a second tab, beside their own hub,
 * had the two tabs on one class cache and one running-session record: the hub
 * adopts a record that another tab of the browser writes ('storage' events on
 * 'marsvet-active-session'), so the real tab could pick up the demo's session,
 * and the demo showed and acted on the real tab's classes. The residue sweeps
 * in firebase-config.js clean up after a demo has gone; they do nothing for a
 * real tab that is open at the same time.
 *
 * 'storage' events are split the same way. A change another demo tab makes
 * reaches the current tab's listeners with the prefix taken off, as the app
 * expects; a change a real tab makes never reaches them.
 *
 * Where the browser does not let the property be replaced, the tab keeps the
 * shared localStorage, as before the module, and MARSVET_DEMO_STORAGE.isolated
 * stays false, so the demo's exit link falls back to the residue sweep.
 */
(function () {
    'use strict';

    if (window.MARSVET_DEMO_STORAGE) return;

    // Two namespaces: the open demo's and the walkthrough's, so starting one
    // never empties the other in a second tab. Neither starts with an app
    // prefix (marsvet, mvet, la_ and the rest), so the clean-ups a real tab
    // runs (a student signing out, "delete my data", the sandbox reset)
    // cannot sweep a running demo away.
    var walkthrough = null, cameraDemo = null;
    try { walkthrough = window.sessionStorage.getItem('marsvet-demo-walkthrough'); } catch (e) { walkthrough = null; }
    try { cameraDemo = window.sessionStorage.getItem('marsvet-camera-demo'); } catch (e) { cameraDemo = null; }
    // The camera AR demo (camera-demo.html) keeps a namespace of its own too,
    // so a student's role and arm from the open demo never reach its stations.
    var PREFIX = walkthrough ? 'demo-walk:' : (cameraDemo === '1' ? 'demo-cam:' : 'demo-open:');
    // Raise it whenever the open demo's seeds change (js/demo-mode.js
    // seedSample, js/demo-walkthrough.js seedOpen); see the end of the file.
    var DEMO_SEED_VERSION = '2026-12-03a';
    var api = { isolated: false, prefix: PREFIX, wipe: function () {} };
    window.MARSVET_DEMO_STORAGE = api;

    var real = null;
    try { real = window.localStorage; } catch (e) { real = null; }
    if (!real || typeof Proxy !== 'function' || typeof Object.getPrototypeOf(real).getItem !== 'function') return;

    var proto = Object.getPrototypeOf(real);
    var rawGet = proto.getItem;
    var rawSet = proto.setItem;
    var rawRemove = proto.removeItem;
    var rawKey = proto.key;

    // The demo's own key names, in the real store's order.
    function names() {
        var out = [];
        for (var i = 0; i < real.length; i++) {
            var k = rawKey.call(real, i);
            if (k !== null && k.indexOf(PREFIX) === 0) out.push(k.slice(PREFIX.length));
        }
        return out;
    }

    var storage = {
        getItem: function (k) { return rawGet.call(real, PREFIX + String(k)); },
        setItem: function (k, v) { rawSet.call(real, PREFIX + String(k), String(v)); },
        removeItem: function (k) { rawRemove.call(real, PREFIX + String(k)); },
        key: function (i) {
            var all = names();
            return i >= 0 && i < all.length ? all[i] : null;
        },
        // Only the demo's keys: a real session's state is not the demo's to clear.
        clear: function () {
            names().forEach(function (k) { rawRemove.call(real, PREFIX + k); });
        }
    };

    // Storage's own shape: methods, `length`, and each key readable as a
    // property (Object.keys(localStorage) is how app.js walks the store).
    var view = new Proxy(storage, {
        get: function (target, p) {
            if (p === 'length') return names().length;
            if (p in target) return target[p];
            if (typeof p !== 'string') return undefined;
            var v = storage.getItem(p);
            return v === null ? undefined : v;
        },
        set: function (target, p, v) {
            if (typeof p === 'string') storage.setItem(p, v);
            return true;
        },
        has: function (target, p) {
            return p === 'length' || p in target || (typeof p === 'string' && storage.getItem(p) !== null);
        },
        deleteProperty: function (target, p) {
            if (typeof p === 'string') storage.removeItem(p);
            return true;
        },
        ownKeys: function () { return names(); },
        getOwnPropertyDescriptor: function (target, p) {
            if (typeof p !== 'string') return undefined;
            var v = storage.getItem(p);
            return v === null ? undefined : { value: v, writable: true, enumerable: true, configurable: true };
        }
    });

    try {
        Object.defineProperty(window, 'localStorage', { configurable: true, enumerable: true, get: function () { return view; } });
    } catch (e) { return; }
    if (window.localStorage !== view) return;

    // Registered before any app script, and as a capturing listener, so it
    // sees every 'storage' event first.
    window.addEventListener('storage', function (e) {
        if (e.marsvetDemoRelay || e.storageArea !== real) return;
        e.stopImmediatePropagation();
        if (e.key !== null && e.key.indexOf(PREFIX) !== 0) return;
        var relay;
        try {
            relay = new StorageEvent('storage', {
                key: e.key === null ? null : e.key.slice(PREFIX.length),
                oldValue: e.oldValue,
                newValue: e.newValue,
                url: e.url
            });
        } catch (err) { return; }
        relay.marsvetDemoRelay = true;
        window.dispatchEvent(relay);
    }, true);

    api.isolated = true;
    api.wipe = function () { storage.clear(); };

    // The open demo's sample data carries a version. A browser that opened an
    // earlier demo keeps that demo's namespace (its classes, teams, research
    // pin, the student's team and arm), and the seeds only ever add what is
    // missing, so it showed the old sample class for good. When the stored
    // version differs, the namespace is emptied once, here, before any page
    // or demo.html seeds it again; the walkthrough and camera namespaces are
    // rebuilt on every start and are left alone.
    api.SEED_VERSION = DEMO_SEED_VERSION;
    if (PREFIX === 'demo-open:' && storage.getItem('demo-seed-version') !== DEMO_SEED_VERSION) {
        // The visitor's language is not sample data. demo.html writes it into
        // the namespace just before the first entry, so the student demo opens
        // in the language chosen there; the wipe kept nothing, and a fresh
        // browser's first visit opened in English.
        var keepLang = storage.getItem('marsvet_language');
        storage.clear();
        storage.setItem('demo-seed-version', DEMO_SEED_VERSION);
        if (keepLang === 'el' || keepLang === 'en') storage.setItem('marsvet_language', keepLang);
    }
})();
