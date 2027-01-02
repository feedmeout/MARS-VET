/**
 * demo-mode.js — the demonstration environment, shipped with the app.
 *
 * The module is PRODUCTION code, not test scaffolding. firebase-config.js injects
 * it when the per-tab 'marsvet-demo-mode' sessionStorage flag is set, which
 * happens when a visitor enters through demo.html. It replaces the live
 * Firebase SDK with an in-page, localStorage-backed stand-in, so the whole
 * teacher and student experience runs on sample data with no backend traffic
 * and nothing written to the real project.
 *
 * Its Firebase stand-in shares an ancestor with tests/e2e/fixtures/
 * fake-firebase.js — the two were the same file once and have since diverged;
 * neither is generated from the other, and changing one does not change the
 * other. (The header is not that fixture's: Playwright route
 * interception has nothing to do with how demo-mode.js is loaded.)
 *
 * The demonstration bootstrap that uses all of the above — page gates, App Check,
 * the DEMO bar and its exit, the seeded sandbox — is the second IIFE, at
 * the end of the file.
 *
 * Implements just enough of the firebase compat surface for the MARS-VET
 * pages to boot and exercise Firestore reads/writes:
 *
 *   firebase.initializeApp / firebase.apps
 *   firebase.auth(): onAuthStateChanged (delivers a fake ACTIVATED TEACHER),
 *                    signInAnonymously, signOut, currentUser
 *   firebase.firestore(): collection → doc/get/set/update/delete/add,
 *                    where/orderBy/limit chains, onSnapshot (live: it fires
 *                    once at once, then again whenever the documents it
 *                    covers change, here or in another demo tab),
 *                    FieldValue sentinels, FieldPath.documentId()
 *
 * Backing store: localStorage '__fakefs' — a JSON object
 * { [collection]: { [docId]: data } }. js/demo-storage.js, loaded just
 * before demo-mode.js, gives every demo tab its own localStorage namespace, so
 * the store and everything else the demo writes stay apart from any real
 * session in the same browser. Demo tabs share that namespace, so a visitor
 * who opens the teacher hub in one tab and the student app in another sees
 * ONE database: publishing a scenario as the teacher makes it visible to the
 * student, which is the loop worth demonstrating. Where the namespace cannot
 * be set up, demo writes land in the localStorage a real session uses, which
 * is why the bootstrap below sweeps them on exit and firebase-config.js
 * sweeps them on the next real visit.
 *
 * The store is pre-seeded with teachers/fake-teacher-uid {activated: true}
 * so hub.html's auth gate passes.
 */
(function () {
    'use strict';

    var STORE_KEY = '__fakefs';
    var FAKE_USER = { uid: 'fake-teacher-uid', isAnonymous: false, email: 'demo@classroom.local', displayName: 'Demo Visitor' };

    var SENTINEL = {
        serverTimestamp: { __op: 'serverTimestamp' },
        delete: { __op: 'delete' }
    };

    function readStore() {
        try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; }
        catch (_) { return {}; }
    }
    function writeStore(store) {
        localStorage.setItem(STORE_KEY, JSON.stringify(store));
        queueNotify();
    }

    // ---- Live listeners ----
    //
    // onSnapshot delivers every change, not just one snapshot, so a page
    // shows the store as it is now: a hub tab sees
    // what a student tab or a walkthrough writes afterwards, and the
    // attention rail does not age its one snapshot until every team looks stalled.
    // Firestore fires again whenever the result changes; so does the stand-in. After
    // any write in the current tab, and after another demo tab writes the store,
    // each listener's result is worked out again and delivered only if it
    // differs from the last one it delivered.
    var listeners = [];
    var notifyQueued = false;
    var recentPasses = [];
    var braked = false;
    var lastPass = 0;

    function queueNotify() {
        if (notifyQueued) return;
        notifyQueued = true;
        var now = Date.now();
        recentPasses = recentPasses.filter(function (t) { return now - t < 1000; });
        // A page that writes on every snapshot of a result its write changes
        // loops here as it would on Firestore, but with no network between
        // the turns. Forty rounds in a second is such a loop: from then on a
        // round every half second, until two seconds pass with none (the
        // loop has stopped). Releasing as soon as the one-second window
        // drained let the loop run at forty rounds a second in bursts.
        if (recentPasses.length >= 40) braked = true;
        else if (braked && now - lastPass > 2000) braked = false;
        setTimeout(notifyListeners, braked ? 500 : 0);
    }

    function notifyListeners() {
        notifyQueued = false;
        lastPass = Date.now();
        recentPasses.push(lastPass);
        var store = readStore();
        listeners.slice().forEach(function (l) {
            if (l.closed) return;
            try { l.check(store); } catch (e) {
                if (l.onError) { try { l.onError(e); } catch (_) {} }
            }
        });
    }

    function addListener(check, onError) {
        var l = { check: check, onError: onError, closed: false };
        listeners.push(l);
        queueNotify();
        return function () {
            l.closed = true;
            var i = listeners.indexOf(l);
            if (i !== -1) listeners.splice(i, 1);
        };
    }

    // The 'storage' event another demo tab's write raises in the current tab
    // (demo-storage.js hands it on with the namespace prefix removed).
    // Guarded for the unit tests, which run the stand-in without a DOM.
    if (typeof window.addEventListener === 'function') {
        window.addEventListener('storage', function (e) {
            if (e.key === STORE_KEY || e.key === null) queueNotify();
        });
    }

    // onSnapshot(next, error), onSnapshot(observer) and
    // onSnapshot(options, next, error), as the SDK takes them.
    function snapshotCallbacks(a, b, c) {
        if (a && typeof a === 'object' && typeof a.next !== 'function' && b) {
            a = b;
            b = c;
        }
        if (typeof a === 'function') return { next: a, error: typeof b === 'function' ? b : null };
        return {
            next: (a && typeof a.next === 'function') ? a.next.bind(a) : function () {},
            error: (a && typeof a.error === 'function') ? a.error.bind(a) : null
        };
    }

    // Firestore compares by value, not identity, so a stored copy of an object
    // must still count as "already present" for arrayUnion / arrayRemove.
    function sameValue(a, b) {
        if (a === b) return true;
        if (a === null || b === null) return false;
        if (typeof a !== 'object' || typeof b !== 'object') return false;
        try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
    }

    // Replace FieldValue sentinels with concrete values before storing.
    //
    // Three of the four sentinels are RELATIVE to what the document already
    // holds, so materialize() needs the previous value; without it they were each
    // resolved as if the field had been empty:
    //
    //   arrayUnion  REPLACED the array with just the added elements, so a
    //               student joining a team wiped every teammate already in it;
    //   increment   SET the counter to the delta, so every counter that was
    //               meant to accumulate reset to 1 on each write;
    //   arrayRemove was not handled at all and fell through to the generic
    //               object branch, which stored the raw sentinel
    //               ({__op:'arrayRemove', elements:[…]}) INTO the document,
    //               replacing the array with a marker object.
    //
    // The demo is not a toy here: it is the shopfront, and it runs the real
    // student and teacher journeys against the __fakefs store.
    function materialize(value, prev) {
        // Returned as the sentinel itself, so the object branch below drops
        // the key: a FieldValue.delete() nested in a map (the hub's per-class
        // pin writes) was copied into the document as {__op:'delete'}.
        if (value === SENTINEL.delete || (value && value.__op === 'delete')) return SENTINEL.delete;
        if (value === SENTINEL.serverTimestamp) return new Date().toISOString();
        if (value && value.__op === 'serverTimestamp') return new Date().toISOString();
        if (Array.isArray(value)) return value.map(function (v) { return materialize(v); });
        if (value && typeof value === 'object') {
            if (value.__op === 'arrayUnion') {
                var union = Array.isArray(prev) ? prev.slice() : [];
                (value.elements || []).forEach(function (el) {
                    var m = materialize(el);
                    if (!union.some(function (x) { return sameValue(x, m); })) union.push(m);
                });
                return union;
            }
            if (value.__op === 'arrayRemove') {
                var kept = Array.isArray(prev) ? prev.slice() : [];
                var drop = (value.elements || []).map(function (el) { return materialize(el); });
                return kept.filter(function (x) {
                    return !drop.some(function (d) { return sameValue(x, d); });
                });
            }
            if (value.__op === 'increment') {
                return (typeof prev === 'number' ? prev : 0) + (Number(value.operand) || 0);
            }
            var out = {};
            Object.keys(value).forEach(function (k) {
                var before = (prev && typeof prev === 'object') ? prev[k] : undefined;
                var v = materialize(value[k], before);
                if (v !== SENTINEL.delete) out[k] = v;
            });
            return out;
        }
        return value;
    }

    // Apply a partial write to an existing document.
    //
    // Object.assign was doing the merge, which cannot express a field DELETION:
    // materialize() dropped the sentinel from the patch, and a key absent from
    // the patch is a key Object.assign leaves untouched — so FieldValue.delete()
    // silently kept the old value instead of removing it. Each field is applied
    // individually so the delete sentinel can be honoured, and so every other
    // sentinel is resolved against the value it is modifying.
    function applyPatch(prev, patch) {
        var base = Object.assign({}, prev || {});
        Object.keys(patch || {}).forEach(function (k) {
            var incoming = patch[k];
            if (incoming === SENTINEL.delete || (incoming && incoming.__op === 'delete')) {
                delete base[k];
                return;
            }
            base[k] = materialize(incoming, base[k]);
        });
        return base;
    }

    // set(…, {merge: true}) as Firestore applies it: a nested map is merged
    // into the stored one key by key, at any depth, with FieldValue.delete()
    // removing just that key; an empty map, an array or any other value
    // replaces. applyPatch replaced a nested map whole, so the hub's
    // per-class pin write ({assignments: {<class>: pin}}) dropped every
    // other class's pin from the document.
    function isMergeMap(v) {
        return !!v && typeof v === 'object' && !Array.isArray(v) && !v.__op && Object.keys(v).length > 0;
    }
    function mergeDeep(prev, patch) {
        var base = Object.assign({}, prev || {});
        Object.keys(patch || {}).forEach(function (k) {
            var incoming = patch[k];
            if (incoming === SENTINEL.delete || (incoming && incoming.__op === 'delete')) {
                delete base[k];
            } else if (isMergeMap(incoming)) {
                var stored = base[k];
                base[k] = mergeDeep(stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}, incoming);
            } else {
                base[k] = materialize(incoming, base[k]);
            }
        });
        return base;
    }

    // Every snapshot comes from the one local store: nothing is cached and
    // nothing waits for a server.
    var SNAPSHOT_METADATA = { fromCache: false, hasPendingWrites: false };

    function docSnapshot(collection, id, data) {
        return {
            id: id,
            exists: data !== undefined,
            data: function () { return data === undefined ? undefined : JSON.parse(JSON.stringify(data)); },
            get: function (field) { return data ? data[field] : undefined; },
            ref: docRef(collection, id),
            metadata: SNAPSHOT_METADATA
        };
    }

    function querySnapshot(docs, changes) {
        return {
            empty: docs.length === 0,
            size: docs.length,
            docs: docs,
            metadata: SNAPSHOT_METADATA,
            forEach: function (cb) { docs.forEach(cb); },
            // Several listeners read the delta rather than the whole snapshot,
            // and docChanges was missing entirely — so their first callback threw
            // "snap.docChanges is not a function" and the rest of that handler
            // never ran. A first snapshot reports every document as 'added',
            // as the real SDK does; a later one reports what changed since the
            // listener's previous snapshot.
            docChanges: function () {
                if (changes) return changes;
                return docs.map(function (d, i) {
                    return { type: 'added', doc: d, oldIndex: -1, newIndex: i };
                });
            }
        };
    }

    // The changes from one delivered result to the next, by document id.
    function diffDocs(prev, docs) {
        var changes = [];
        var seen = {};
        docs.forEach(function (d, i) {
            seen[d.id] = true;
            var before = prev.byId[d.id];
            if (!before) changes.push({ type: 'added', doc: d, oldIndex: -1, newIndex: i });
            else if (before.json !== JSON.stringify(d.data())) changes.push({ type: 'modified', doc: d, oldIndex: before.index, newIndex: i });
        });
        prev.order.forEach(function (id) {
            if (seen[id]) return;
            var gone = prev.byId[id];
            changes.push({ type: 'removed', doc: gone.doc, oldIndex: gone.index, newIndex: -1 });
        });
        return changes;
    }

    function indexDocs(docs) {
        var byId = {};
        docs.forEach(function (d, i) { byId[d.id] = { json: JSON.stringify(d.data()), index: i, doc: d }; });
        return { byId: byId, order: docs.map(function (d) { return d.id; }) };
    }

    function getField(docId, data, field) {
        if (field === '__name__') return docId;
        // dotted paths
        var parts = String(field).split('.');
        var cur = data;
        for (var i = 0; i < parts.length; i++) {
            if (cur == null) return undefined;
            cur = cur[parts[i]];
        }
        return cur;
    }

    function matches(docId, data, filter) {
        var v = getField(docId, data, filter.field);
        switch (filter.op) {
            case '==': return v === filter.value;
            case '!=': return v !== filter.value;
            case '>': return v > filter.value;
            case '>=': return v >= filter.value;
            case '<': return v < filter.value;
            case '<=': return v <= filter.value;
            case 'in': return Array.isArray(filter.value) && filter.value.indexOf(v) !== -1;
            case 'array-contains': return Array.isArray(v) && v.indexOf(filter.value) !== -1;
            default: return true;
        }
    }

    function queryRef(collection, filters, order, limitN) {
        return {
            where: function (field, op, value) {
                // FieldPath.documentId() sentinel
                var f = (field && field.__isDocumentId) ? '__name__' : field;
                return queryRef(collection, filters.concat([{ field: f, op: op, value: value }]), order, limitN);
            },
            orderBy: function (field, dir) {
                return queryRef(collection, filters, { field: field, dir: dir || 'asc' }, limitN);
            },
            limit: function (n) {
                return queryRef(collection, filters, order, n);
            },
            run: function (store) {
                var bucket = store[collection] || {};
                var docs = Object.keys(bucket)
                    .filter(function (id) {
                        return filters.every(function (fl) { return matches(id, bucket[id], fl); });
                    })
                    .map(function (id) { return docSnapshot(collection, id, bucket[id]); });
                if (order) {
                    docs.sort(function (a, b) {
                        var av = getField(a.id, a.data(), order.field);
                        var bv = getField(b.id, b.data(), order.field);
                        var cmp = av < bv ? -1 : av > bv ? 1 : 0;
                        return order.dir === 'desc' ? -cmp : cmp;
                    });
                }
                if (typeof limitN === 'number') docs = docs.slice(0, limitN);
                return docs;
            },
            get: function () {
                return Promise.resolve(querySnapshot(this.run(readStore())));
            },
            onSnapshot: function (a, b, c) {
                var cbs = snapshotCallbacks(a, b, c);
                var self = this;
                var prev = null;
                return addListener(function (store) {
                    var docs = self.run(store);
                    var next = indexDocs(docs);
                    var sig = JSON.stringify(next.order.map(function (id) { return [id, next.byId[id].json]; }));
                    if (prev && prev.sig === sig) return;
                    var snap = querySnapshot(docs, prev ? diffDocs(prev, docs) : null);
                    next.sig = sig;
                    prev = next;
                    cbs.next(snap);
                }, cbs.error);
            }
        };
    }

    function docRef(collection, id) {
        return {
            id: id,
            get: function () {
                var store = readStore();
                var bucket = store[collection] || {};
                return Promise.resolve(docSnapshot(collection, id, bucket[id]));
            },
            set: function (data, opts) {
                var store = readStore();
                if (!store[collection]) store[collection] = {};
                if (opts && opts.merge) {
                    store[collection][id] = mergeDeep(store[collection][id], data);
                } else {
                    store[collection][id] = materialize(data);
                }
                writeStore(store);
                return Promise.resolve();
            },
            update: function (data) {
                var store = readStore();
                if (!store[collection] || store[collection][id] === undefined) {
                    return Promise.reject(new Error('No document to update: ' + collection + '/' + id));
                }
                store[collection][id] = applyPatch(store[collection][id], data);
                writeStore(store);
                return Promise.resolve();
            },
            delete: function () {
                var store = readStore();
                if (store[collection]) {
                    delete store[collection][id];
                    writeStore(store);
                }
                return Promise.resolve();
            },
            onSnapshot: function (a, b, c) {
                // A station's share record being watched: the open demo's
                // bootstrap simulates the visitor's teammates from here.
                if (collection === 'teamShares' && typeof window.MARSVET_DEMO_ON_SHARE_WATCH === 'function') {
                    try { window.MARSVET_DEMO_ON_SHARE_WATCH(id); } catch (e) { /* simulation is best-effort */ }
                }
                // A teammate's form following the Recorder's live draft (only a
                // watcher's page watches one, app.js _subscribeTeamDraft): the
                // simulated Recorder writes it from here.
                if (collection === 'teamDrafts' && typeof window.MARSVET_DEMO_ON_DRAFT_WATCH === 'function') {
                    try { window.MARSVET_DEMO_ON_DRAFT_WATCH(id); } catch (e) { /* simulation is best-effort */ }
                }
                // onSnapshot(options, next, error) too: the options come
                // first (the hub's pin listener passes includeMetadataChanges),
                // and read as the observer they swallowed every snapshot.
                var cbs = snapshotCallbacks(a, b, c);
                var last;
                var delivered = false;
                return addListener(function (store) {
                    var data = (store[collection] || {})[id];
                    var sig = data === undefined ? '' : JSON.stringify(data);
                    if (delivered && sig === last) return;
                    delivered = true;
                    last = sig;
                    cbs.next(docSnapshot(collection, id, data));
                }, cbs.error);
            },
            collection: function (sub) {
                return collectionRef(collection + '/' + id + '/' + sub);
            }
        };
    }

    function collectionRef(collection) {
        var base = queryRef(collection, [], null, undefined);
        base.doc = function (id) {
            return docRef(collection, id || ('auto_' + Date.now() + '_' + Math.floor(Math.random() * 1e6)));
        };
        base.add = function (data) {
            var ref = base.doc();
            return ref.set(data).then(function () { return ref; });
        };
        return base;
    }

    var firestoreInstance = {
        collection: collectionRef,
        settings: function () {},
        enablePersistence: function () { return Promise.resolve(); },
        batch: function () {
            var ops = [];
            return {
                set: function (ref, data, opts) { ops.push(function () { return ref.set(data, opts); }); },
                update: function (ref, data) { ops.push(function () { return ref.update(data); }); },
                delete: function (ref) { ops.push(function () { return ref.delete(); }); },
                commit: function () {
                    return ops.reduce(function (p, op) { return p.then(op); }, Promise.resolve());
                }
            };
        },
        runTransaction: function (fn) {
            return Promise.resolve(fn({
                get: function (ref) { return ref.get(); },
                set: function (ref, data, opts) { ref.set(data, opts); },
                update: function (ref, data) { ref.update(data); },
                delete: function (ref) { ref.delete(); }
            }));
        }
    };

    var authListeners = [];
    var authInstance = {
        currentUser: FAKE_USER,
        onAuthStateChanged: function (cb) {
            authListeners.push(cb);
            setTimeout(function () { cb(FAKE_USER); }, 0);
            return function () {
                var i = authListeners.indexOf(cb);
                if (i !== -1) authListeners.splice(i, 1);
            };
        },
        signInAnonymously: function () {
            return Promise.resolve({ user: FAKE_USER });
        },
        signOut: function () {
            return Promise.resolve();
        },
        setPersistence: function () { return Promise.resolve(); }
    };

    function firestoreFn() { return firestoreInstance; }
    firestoreFn.FieldValue = {
        serverTimestamp: function () { return SENTINEL.serverTimestamp; },
        delete: function () { return SENTINEL.delete; },
        increment: function (n) { return { __op: 'increment', operand: n }; },
        arrayUnion: function () { return { __op: 'arrayUnion', elements: Array.prototype.slice.call(arguments) }; },
        arrayRemove: function () { return { __op: 'arrayRemove', elements: Array.prototype.slice.call(arguments) }; }
    };
    firestoreFn.FieldPath = {
        documentId: function () { return { __isDocumentId: true }; }
    };
    firestoreFn.Timestamp = {
        now: function () {
            var d = new Date();
            return { toDate: function () { return d; }, toMillis: function () { return d.getTime(); } };
        },
        fromDate: function (d) {
            return { toDate: function () { return d; }, toMillis: function () { return d.getTime(); } };
        },
        fromMillis: function (ms) {
            var d = new Date(ms);
            return { toDate: function () { return d; }, toMillis: function () { return d.getTime(); } };
        }
    };
    firestoreFn.persistentLocalCache = function () { return {}; };
    firestoreFn.persistentMultipleTabManager = function () { return {}; };
    firestoreFn.setLogLevel = function () {};

    function authFn() { return authInstance; }
    authFn.Auth = { Persistence: { LOCAL: 'local', SESSION: 'session', NONE: 'none' } };

    window.firebase = {
        apps: [],
        initializeApp: function () {
            var app = { name: '[DEFAULT]' };
            if (!window.firebase.apps.length) window.firebase.apps.push(app);
            return app;
        },
        app: function () { return window.firebase.apps[0]; },
        auth: authFn,
        firestore: firestoreFn
    };

    // Seed the fake teacher account so hub.html's auth gate passes.
    (function seed() {
        var store = readStore();
        if (!store.teachers) store.teachers = {};
        if (!store.teachers[FAKE_USER.uid]) {
            store.teachers[FAKE_USER.uid] = {
                activated: true,
                name: 'Demo Teacher',
                email: FAKE_USER.email,
                isAdmin: false
            };
            writeStore(store);
        }
    })();

    // Many documents in one write, for js/demo-walkthrough.js: its simulated
    // teams write a few dozen documents a minute, and one store rewrite (and
    // one round of listener updates) beats one per document.
    window.MARSVET_DEMO_DB = {
        read: readStore,
        mutate: function (fn) {
            var store = readStore();
            fn(store);
            writeStore(store);
        }
    };

    window.IS_FIREBASE_CONFIGURED = true;
    window.FIREBASE_CONFIG = { projectId: 'fake-e2e' };
})();

/**
 * ---- Demonstration-mode bootstrap (appended to the Firebase stand-in) ----
 *
 * Loaded ONLY when the per-tab 'marsvet-demo-mode' sessionStorage flag is
 * set (visitors enter via demo.html). Everything above the bootstrap replaces
 * the live Firebase SDK with an in-page, localStorage-backed database, so
 * the full teacher and student experience runs on mock data with zero
 * backend traffic. The bootstrap passes the page gates, defuses App Check,
 * and puts a DEMO bar with an exit at the top of every page.
 */
(function () {
    'use strict';

    // Never attest a fake app against the real App Check backend.
    window.APP_CHECK_SITE_KEY = '';

    // The uid the stand-in's FAKE_USER carries. The bootstrap is a SEPARATE
    // IIFE from the stand-in above, so FAKE_USER is not in scope here — the
    // uid was being written as a bare literal in each of the four places
    // below. Named once so the seeded class, team and students cannot drift
    // apart from the account they are supposed to belong to; a mismatch
    // silently hides them from the very hub queries that look them up.
    var DEMO_TEACHER_UID = 'fake-teacher-uid';
    // The open demo's own sample class. The name is a key as well as a label
    // (the hub's condition pins and session slot are keyed by class name), so
    // it is written once here and used everywhere below.
    var DEMO_CLASS_NAME = 'Demo · HVAC & Refrigeration';

    // A walkthrough tab runs on the store demo.html prepared for it, and
    // js/demo-walkthrough.js drives it; the sample seed at the end of the
    // bootstrap is for the open demo only. demo.html sets the flag; a tab the
    // walkthrough opens inherits it with the rest of sessionStorage.
    var walkthrough = null;
    try { walkthrough = sessionStorage.getItem('marsvet-demo-walkthrough'); } catch (e) { walkthrough = null; }
    var isolated = !!(window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.isolated);
    if (walkthrough && !isolated) {
        // demo.html starts a walkthrough only where the demo has a namespace
        // of its own; a tab that lost it on the way (the storage script did
        // not load) would run on a real session's keys. Back to the start
        // page, which says why if the browser cannot keep them apart.
        try {
            sessionStorage.removeItem('marsvet-demo-walkthrough');
            sessionStorage.removeItem('marsvet-demo-mode');
        } catch (e) { /* storage unavailable */ }
        window.location.replace('/demo.html?walkthrough=teacher-evaluation');
        return;
    }

    // A first visit reads the demo in the browser's language: a Greek phone
    // opened the student demo in English. Only when
    // no language is stored yet, only in the demo's own storage, and before
    // any page script reads the key (firebase-config.js writes this file
    // first). The «ΕΛ | EN» switch changes it as before. Real classes keep
    // English until the student switches: docs/AR_SCENE_PLAYBOOK.md section 8
    // lists it under research integrity, and the demo has no study.
    if (isolated) {
        try {
            if (!localStorage.getItem('marsvet_language')) {
                var prefs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || ''];
                if (/^el\b/i.test(String(prefs[0] || ''))) localStorage.setItem('marsvet_language', 'el');
            }
        } catch (e) { /* the pages open in English, as before */ }
    }
    // The open demo runs the walkthrough's class too, when demo.html put it
    // in the open demo's namespace ("Enter as a teacher"): four simulated
    // teams at work in a running session, for the live dashboard to watch.
    // The module then moves the class on and mounts no guide.
    var simulatedClass = false;
    try { simulatedClass = isolated && !!localStorage.getItem('marsvet-walkthrough'); } catch (e) { simulatedClass = false; }
    if (walkthrough || simulatedClass) document.write('<script src="/js/demo-walkthrough.js"><\/script>');

    // A link that opens a page of the platform in a new tab, such as the
    // survey link beside the printable kit, used target="_blank" with
    // rel="noopener". A tab opened that way starts without the opener tab's session
    // storage, so it ran as the real platform, where a form sends to the live
    // database. In a demonstration tab such links open with window.open
    // instead, which copies session storage, so the new tab is a demonstration
    // tab too.
    function openInDemo(e) {
        if (e.defaultPrevented || (e.type === 'auxclick' && e.button !== 1)) return;
        var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!a || a.hasAttribute('download')) return;
        var newTab = a.target === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey || e.type === 'auxclick';
        if (!newTab) return;
        var url;
        try { url = new URL(a.getAttribute('href'), window.location.href); } catch (err) { return; }
        if (url.origin !== window.location.origin) return;
        e.preventDefault();
        window.open(url.href, '_blank');
    }
    document.addEventListener('click', openInDemo, true);
    document.addEventListener('auxclick', openInDemo, true);

    // The same for a page a script opens. The hub's "Open live dashboard"
    // (mcV2OpenLiveDashboard) calls window.open(url, '_blank', 'noopener'),
    // and a tab opened with noopener starts without the opener tab's session
    // storage: the live dashboard ran as the real platform and sent the
    // visitor to the sign-in page. In a demonstration tab a page of the
    // platform opens without noopener/noreferrer, which copies session
    // storage, so the new tab is a demonstration tab too. Other sites open as
    // asked.
    var nativeOpen = window.open;
    window.open = function (url, target, features) {
        var f = features;
        try {
            var u = new URL(String(url), window.location.href);
            if (u.origin === window.location.origin && typeof f === 'string') {
                f = f.split(',').filter(function (x) {
                    return !/^\s*no(opener|referrer)\s*(=.*)?$/i.test(x);
                }).join(',');
            }
        } catch (err) { f = features; }
        return f === undefined ? nativeOpen.call(window, url, target) : nativeOpen.call(window, url, target, f);
    };

    // Everything a demo session may write into the SHARED same-origin
    // localStorage. A later REAL session on the same browser would otherwise
    // read demo teams / a demo arm / demo analytics as its own state.
    // firebase-config.js runs the same sweep (via the marker) when a real
    // visit follows an abandoned demo that never used the exit link.
    try { localStorage.setItem('marsvet-demo-touched', '1'); } catch (e) {}

    // Pass the session gates the way a signed-in visitor would have:
    // hub/analytics check 'marsvet-teacher-entered', the student app
    // checks 'marsvet-entered' (its async auth check also passes — the
    // stand-in delivers a non-anonymous user — the flag just skips the wait).
    try {
        sessionStorage.setItem('marsvet-teacher-entered', '1');
        sessionStorage.setItem('marsvet-entered', '1');
    } catch (e) { /* storage unavailable — gates fall back to fake auth */ }

    // Honest labelling: one slim DEMO bar at the top of every page in demo
    // mode.
    //
    // The bar is a slim one at the top of the page, not a small pill fixed in
    // a corner at the maximum z-index: a pill lets taps through to what lies
    // beneath it but still covers controls a reader cannot see through (option C
    // of a decision, Submit, the Undo strip, tabs, the text-size buttons).
    // Its "exit" link is big enough to tap (44 px on a touch screen), and the
    // colours pass axe (white 13 px text on #8A4006, 7.5:1).
    //
    // The bar takes its own room instead: it is the first thing in the page
    // (after a skip link), pushes the page down by its height and scrolls
    // away with it, so it covers nothing. White 13 px text on #8A4006
    // (7.5:1); "Restart the demo" and "Exit" are 44 px tall on a touch
    // screen. A page whose body lays its children out in a row (the sign-in
    // pages centre a card) would put the bar beside the card: there it is
    // fixed at the top and the body is padded by its height. Its height is
    // published as --mv-demo-bar-h for a page with a header of its own fixed
    // to the top (teacher-dashboard/dashboard.css moves it below the bar).
    function ribbon() {
        if (document.getElementById('marsvet-demo-ribbon')) return;
        // One ribbon per screen: a demo page framed inside another (the
        // analytics dashboard inside the hub's Analytics tab) drew a second
        // one inside the frame.
        try { if (window.self !== window.top) return; } catch (e) { /* cross-origin parent: draw it */ }
        var body = document.body;
        if (!body) return;
        var el = document.createElement('div');
        el.id = 'marsvet-demo-ribbon';
        el.className = 'mv-demo-bar';
        // On the teacher's pages of the open demo the bar also restarts the
        // demo (restartDemo, below): "DEMO · sample environment · Restart
        // the demo · Exit". On a phone the long words go ("DEMO · Restart ·
        // Exit").
        var restartable = demoRestartable();
        el.innerHTML = '<style>'
            + '#marsvet-demo-ribbon{position:relative;z-index:20;flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:0 6px;'
            + 'min-height:32px;margin:0;padding:0 12px;box-sizing:border-box;background:#8A4006;color:#fff;'
            + 'font:600 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.02em;text-align:left}'
            + '#marsvet-demo-ribbon .mv-ribbon-tag{font-weight:800;letter-spacing:.06em}'
            + '#marsvet-demo-ribbon .mv-demo-bar-actions{display:inline-flex;flex-wrap:wrap;align-items:center;gap:0 4px;margin-left:4px}'
            + '#marsvet-demo-ribbon a{display:inline-block;min-height:32px;line-height:32px;padding:0 8px;text-align:center;'
            + 'border-radius:6px;color:#fff;font-weight:700;text-decoration:underline;text-underline-offset:2px}'
            + '#marsvet-demo-ribbon a:hover{background:rgba(255,255,255,.16)}'
            + '#marsvet-demo-ribbon a:focus-visible{outline:2px solid #fff;outline-offset:-2px}'
            + '#marsvet-demo-ribbon.mv-demo-bar--fixed{position:fixed;top:0;left:0;right:0;z-index:2147483000}'
            + '@media (pointer:coarse){#marsvet-demo-ribbon{min-height:44px}#marsvet-demo-ribbon a{min-height:44px;line-height:44px;min-width:44px}}'
            + '@media (max-width:480px){#marsvet-demo-ribbon .mv-ribbon-long{display:none}}'
            + '</style>'
            + '<span class="mv-ribbon-tag">DEMO</span>'
            + '<span class="mv-ribbon-long mv-ribbon-env"> &middot; sample environment</span>'
            + '<span class="mv-demo-bar-actions">'
            + (restartable
                ? '<a href="#" id="marsvet-demo-restart" title="The sample classes start again, with the lesson running">'
                    + '<span class="mv-ribbon-restart">Restart</span><span class="mv-ribbon-long"> the demo</span></a>'
                : '')
            + '<a href="#" id="marsvet-demo-exit">Exit</a>'
            + '</span>';
        // First in the page, after a skip link if the page starts with one
        // (the student app's "Skip to main content" stays the first stop).
        var first = body.firstElementChild;
        var skip = first && first.tagName === 'A' && /^#/.test(first.getAttribute('href') || '');
        body.insertBefore(el, skip ? first.nextSibling : body.firstChild);
        var cs = null;
        try { cs = window.getComputedStyle(body); } catch (e) { cs = null; }
        if (cs && ((/flex/.test(cs.display) && !/column/.test(cs.flexDirection)) || /grid/.test(cs.display))) {
            el.classList.add('mv-demo-bar--fixed');
            body.style.paddingTop = 'calc(' + (cs.paddingTop || '0px') + ' + var(--mv-demo-bar-h, 0px))';
        } else if (cs) {
            // A padded body (the questionnaire, the paper survey) would
            // inset the bar: it reaches the page's edges and top instead,
            // and the content keeps its distance below it.
            var pt = parseFloat(cs.paddingTop) || 0, pr = parseFloat(cs.paddingRight) || 0, pl = parseFloat(cs.paddingLeft) || 0;
            if (pt || pr || pl) el.style.margin = (-pt) + 'px ' + (-pr) + 'px ' + pt + 'px ' + (-pl) + 'px';
        }
        var publishHeight = function () {
            try { document.documentElement.style.setProperty('--mv-demo-bar-h', el.offsetHeight + 'px'); } catch (e) { /* no custom property: pages keep 0 */ }
        };
        publishHeight();
        try {
            if (typeof ResizeObserver === 'function') new ResizeObserver(publishHeight).observe(el);
            else window.addEventListener('resize', publishHeight);
        } catch (e) { /* the first height stays */ }
        // The ribbon reads in the page's language: a Greek student screen
        // showed "DEMO · sample environment exit" in English. It follows
        // <html lang>, which every page stamps (the student pages with the
        // student's choice, the teacher pages with the teacher's), so the English
        // stays as it was wherever the page is English.
        var RIBBON_TEXT = {
            en: { tag: 'DEMO', long: ' · sample environment', exit: 'Exit' },
            el: { tag: 'ΔΟΚΙΜΗ', long: ' · με δοκιμαστικά δεδομένα', exit: 'Έξοδος' }
        };
        // "Restart the demo" and its question follow the same language. Only
        // the teacher pages show it, so its Greek speaks to the teacher in the
        // polite plural, like the rest of the teacher side.
        var RESTART_TEXT = {
            en: {
                link: 'Restart', linkLong: ' the demo',
                hint: 'The sample classes start again, with the lesson running',
                title: 'Restart the demo?',
                question: 'The sample classes go back to how they started: the Tourism lesson runs again with its four teams, and what you changed in the demo is undone.',
                ok: 'Restart', cancel: 'Cancel',
                busy: 'Restarting…', failed: 'Restart failed: try again'
            },
            el: {
                link: 'Επανεκκίνηση', linkLong: ' της δοκιμής',
                hint: 'Οι δοκιμαστικές τάξεις ξεκινούν από την αρχή, με το μάθημα σε εξέλιξη',
                title: 'Επανεκκίνηση της δοκιμής;',
                question: 'Οι δοκιμαστικές τάξεις γυρίζουν όπως ήταν στην αρχή: το μάθημα του Τουρισμού ξεκινά ξανά με τις τέσσερις ομάδες του, και ό,τι αλλάξατε στη δοκιμή αναιρείται.',
                ok: 'Επανεκκίνηση', cancel: 'Ακύρωση',
                busy: 'Επανεκκίνηση…', failed: 'Η επανεκκίνηση απέτυχε: δοκιμάστε ξανά'
            }
        };
        var ribbonLang = function () {
            return document.documentElement.getAttribute('lang') === 'el' ? 'el' : 'en';
        };
        var again = document.getElementById('marsvet-demo-restart');
        var restartState = 'ready';
        var paintRestart = function (lang) {
            if (!again) return;
            var r = RESTART_TEXT[lang];
            again.setAttribute('title', r.hint);
            if (restartState === 'busy') { again.textContent = r.busy; return; }
            if (restartState === 'failed') { again.textContent = r.failed; return; }
            var word = again.querySelector('.mv-ribbon-restart');
            var rest = again.querySelector('.mv-ribbon-long');
            if (word) word.textContent = r.link;
            if (rest) rest.textContent = r.linkLong;
        };
        var paintRibbon = function () {
            var lang = ribbonLang();
            var txt = RIBBON_TEXT[lang];
            var tag = el.querySelector('.mv-ribbon-tag');
            var longEl = el.querySelector('.mv-ribbon-env');
            var exit = el.querySelector('#marsvet-demo-exit');
            if (tag) tag.textContent = txt.tag;
            if (longEl) longEl.textContent = txt.long;
            if (exit) exit.textContent = txt.exit;
            paintRestart(lang);
            el.setAttribute('lang', lang);
        };
        paintRibbon();
        try {
            new MutationObserver(paintRibbon).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
        } catch (e) { /* the ribbon keeps its first language */ }
        if (again) again.addEventListener('click', function (ev) {
            ev.preventDefault();
            if (again.getAttribute('aria-busy') === 'true') return;
            var r = RESTART_TEXT[ribbonLang()];
            var ask = (typeof window.mvConfirm === 'function')
                ? window.mvConfirm(r.question, { title: r.title, okText: r.ok, cancelText: r.cancel })
                : window.confirm(r.title + ' ' + r.question);
            Promise.resolve(ask).then(function (ok) {
                if (!ok) return;
                again.setAttribute('aria-busy', 'true');
                restartState = 'busy';
                paintRestart(ribbonLang());
                restartDemo().then(function () {
                    window.hubLeaving = true;   // asked already, so the hub does not ask about unsaved work
                    window.location.reload();
                }, function () {
                    again.removeAttribute('aria-busy');
                    restartState = 'failed';
                    paintRestart(ribbonLang());
                });
            });
        });
        var x = document.getElementById('marsvet-demo-exit');
        if (x) x.addEventListener('click', function (ev) {
            ev.preventDefault();
            // The hub asks about unsaved work, and it must ask before the demo is emptied.
            var unsaved = typeof window.hubUnsaved === 'function' ? window.hubUnsaved() : [];
            if (!unsaved.length) { exitDemo(); return; }
            window.hubLoseChanges(unsaved).then(function (ok) { if (ok) exitDemo(); });
        });
        function exitDemo() {
            window.hubLeaving = true;
            try {
                sessionStorage.removeItem('marsvet-demo-mode');
                sessionStorage.removeItem('marsvet-demo-walkthrough');
                sessionStorage.removeItem('marsvet-teacher-entered');
                sessionStorage.removeItem('marsvet-entered');
                // The lesson's own records in the tab go too: the station's
                // phase clock, the analytics session, the Guide's lines already
                // said, the view chosen. They are not in the demo's namespace,
                // so a real lesson, or a second visit, in the same tab would
                // carry on from them. The chosen language stays.
                for (var i = sessionStorage.length - 1; i >= 0; i--) {
                    var key = sessionStorage.key(i);
                    if (key && key.indexOf('marsvet-') === 0 && key !== 'marsvet-demo-lang') sessionStorage.removeItem(key);
                }
                // With its own namespace (js/demo-storage.js) the demo wrote
                // nothing anywhere else, so emptying the namespace is the
                // whole clean-up. Without it, sweep the shared keys.
                // Another open-demo tab starts again with it (RESTART_KEY,
                // below): its team went with the namespace, and the student
                // app there said the teacher had changed the team.
                if (isolated) { try { localStorage.setItem(RESTART_KEY, String(Date.now())); } catch (err) { /* the other tab stays as it is */ } }
                if (isolated) window.MARSVET_DEMO_STORAGE.wipe();
                else if (window.MARSVET_clearDemoResidue) window.MARSVET_clearDemoResidue();
            } catch (e) {}
            window.location.href = '/demo.html';
        }
    }

    // ---- "Restart the demo" (the ribbon, on the open demo's teacher pages) --
    //
    // Ending the class's lesson empties the live dashboard for good: the
    // simulated teams wait for a session that never comes back, and only
    // "exit" and a new "Enter as a teacher" bring them back. The ribbon offers a restart on the hub, the live
    // dashboard and the analytics page: the open demo's namespace is emptied
    // (the visitor's language kept) and seeded again as demo.html's teacher
    // entry seeds it (seedSample, then js/demo-walkthrough.js seedOpen), and
    // the page reloads. Any other open-demo tab reloads with it.
    var RESTART_KEY = 'marsvet-demo-restart';
    function demoRestartable() {
        var path = String((window.location && window.location.pathname) || '');
        return !!(isolated && !walkthrough && window.MARSVET_DEMO_STORAGE.prefix === 'demo-open:'
            && /(^|\/)(hub\.html|teacher-dashboard\/|analytics\/)/.test(path));
    }
    function loadOnce(src, present) {
        return new Promise(function (resolve, reject) {
            if (present()) { resolve(); return; }
            var s = document.createElement('script');
            s.src = src;
            s.onload = function () { resolve(); };
            s.onerror = function () { reject(new Error('could not load ' + src)); };
            document.head.appendChild(s);
        });
    }
    function restartDemo() {
        return Promise.all([
            loadOnce('/scenarios-tourism.js', function () { return !!(window.SCENARIOS_DATA && window.SCENARIOS_DATA.tourism); }),
            loadOnce('/js/demo-walkthrough.js', function () { return !!window.MarsvetWalkthrough; }),
            fetch('/js/vocab-spec.json').then(function (r) {
                if (!r.ok) throw new Error('vocabulary ' + r.status);
                return r.json();
            })
        ]).then(function (loaded) {
            var W = window.MarsvetWalkthrough;
            var api = window.MARSVET_DEMO_STORAGE;
            var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
            var lang = localStorage.getItem('marsvet_language');
            api.wipe();
            if (lang === 'el' || lang === 'en') localStorage.setItem('marsvet_language', lang);
            if (api.SEED_VERSION) localStorage.setItem('demo-seed-version', api.SEED_VERSION);
            seedSample();
            var built = W.seedOpen({
                nowMs: Date.now(),
                sector: window.SCENARIOS_DATA.tourism,
                vocabSpec: loaded[2],
                store: read('__fakefs'),
                classes: read('marsvet-classes'),
                state: null
            });
            // The class list the student app and the hub read
            // (teacherClasses), as demo.html's teacher entry keeps it.
            var own = built.store.teacherClasses && built.store.teacherClasses[W.TEACHER_UID];
            if (own && Array.isArray(own.classes) && !own.classes.some(function (c) { return c && c.specId === W.SPEC_ID; })) {
                var atWork = built.classes.filter(function (c) { return c && c.specId === W.SPEC_ID; })[0];
                if (atWork) own.classes.push(atWork);
            }
            localStorage.setItem('__fakefs', JSON.stringify(built.store));
            localStorage.setItem('marsvet-classes', JSON.stringify(built.classes));
            localStorage.setItem('marsvet-classes-owner-uid', W.TEACHER_UID);
            localStorage.setItem(W.STATE_KEY, JSON.stringify(built.state));
            localStorage.setItem(RESTART_KEY, String(Date.now()));
        });
    }
    // Another open-demo tab restarted the demo, left it, or a new visit began
    // (demo.html): start again here too.
    if (isolated && !walkthrough && window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.prefix === 'demo-open:'
        && typeof window.addEventListener === 'function') {
        window.addEventListener('storage', function (e) {
            if (e.key !== RESTART_KEY || !e.newValue) return;
            window.hubLeaving = true;
            window.location.reload();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ribbon);
    } else {
        ribbon();
    }


    // ---- The open demo's student view (demo fix, item 5) ------------------
    //
    // Only in the OPEN demo (its own namespace, not the walkthrough), and only
    // on a device with no real research arm. Nothing here exists outside a
    // demonstration tab: firebase-config.js writes this file only under the
    // per-tab demo flag.
    //
    // The camera demo (camera-demo.html, namespace 'demo-cam:') is the same
    // demo (owner, 12 December 2026: "there is just demo"): its stations and
    // reports run with the same simulated team, under the same rules as a
    // class (placeCameraVisitor puts the visitor in Team Demo, after the seed
    // below).
    var openDemo = isolated && !walkthrough
        && window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.prefix === 'demo-open:';
    var cameraDemo = isolated && !walkthrough
        && window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.prefix === 'demo-cam:';
    if (openDemo || cameraDemo) installOpenDemoStudent();
    if (openDemo && /(^|\/)hub\.html$|\/teacher-dashboard\//.test(window.location.pathname)) installHvacClassSim();

    function installOpenDemoStudent() {
        // 1. Week 0 follows the class's Information setting, like every other
        //    week (app.js _visibilityCondition, scene-viewer.html). Real
        //    classes show the training scenario's full information in every
        //    arm; the flag exists only here.
        window.MARSVET_DEMO_FOLLOWS_CLASS_INFO = true;
        // The visitor's three teammates are simulated (3. below): they share
        // their pieces but never type. Team Setup, the writing task and the
        // review before sending say so or count them (app.js).
        window.MARSVET_DEMO_SIMULATED_TEAM = true;
        // The visitor's team reads in the student's language: "Team Demo" is
        // «Ομάδα Δοκιμής» on a Greek screen (app.js _teamLabel,
        // student-progress.html). The record keeps its English name, which the
        // hub shows as it was typed, like any team name.
        window.MARSVET_teamLabel = function (name, lang) {
            return (name === 'Team Demo' && lang === 'el') ? 'Ομάδα Δοκιμής' : name;
        };
        // The first-run tour waits for "Show tutorial again": started by itself
        // it covered Team Setup a few seconds in, and took a visitor's click on
        // "Start Learning Experience". (In the demo's own storage.)
        try {
            if (!localStorage.getItem('mars-vet:tour-seen-v1')) localStorage.setItem('mars-vet:tour-seen-v1', 'demo');
        } catch (e) { /* the tour starts as usual */ }

        // 2. The jigsaw. The demo classes carry no research arm, so that the
        //    teacher can try every setting; but the role card's "Read" tab,
        //    the key detail, the share button, the Story Timeline and Living
        //    Story run under the AR + Asymmetric arm only, through
        //    ConditionSystem.isAsymmetric(). On a device with no arm the
        //    class's Information setting answers those two presentation
        //    questions instead: role-divided -> isAsymmetric(), shared ->
        //    isSymmetric(). Decided per call, so a change of the setting, or
        //    an arm arriving, is followed at once; a real arm (live or stored)
        //    always gets the original answer. getCondition() is untouched, so
        //    the deliberation and leaderboard resolvers keep following the
        //    teacher's settings and nothing records an arm.
        function patchConditionSystem() {
            var cs = window.ConditionSystem;
            if (!cs || cs.__demoClassInfo) return;
            var origAsym = cs.isAsymmetric, origSym = cs.isSymmetric;
            if (typeof origAsym !== 'function' || typeof origSym !== 'function') return;
            var realArm = function () {
                var live = null;
                try { live = cs.currentCondition || null; } catch (e) { live = null; }
                if (live) return live;
                try {
                    var st = typeof cs.getStoredCondition === 'function' ? cs.getStoredCondition() : null;
                    return (st && st.condition) || null;
                } catch (e) { return null; }
            };
            var shared = function () {
                try { return localStorage.getItem('marsvet-class-info-mode') === 'shared'; } catch (e) { return false; }
            };
            cs.isAsymmetric = function () { return realArm() ? origAsym.apply(cs, arguments) : !shared(); };
            cs.isSymmetric = function () { return realArm() ? origSym.apply(cs, arguments) : shared(); };
            cs.__demoClassInfo = true;
        }
        // Before the student app boots: app.js starts on readystatechange and
        // asks isAsymmetric() in its constructor; this listener is registered
        // first (demo-mode.js runs in the head), so it runs first.
        document.addEventListener('readystatechange', function () {
            try { patchConditionSystem(); } catch (e) { /* the page keeps its own answers */ }
        });

        // 3. The visitor's teammates. A visitor tries the student view alone,
        //    so the three other pieces of the jigsaw would never be shared.
        //    When the visitor's station opens (its teamShares record is
        //    watched), the other roles of the visitor's demo team are shared
        //    one by one, about 15, 30 and 45 seconds later, through the same
        //    record a teammate's device writes. The app applies them through
        //    its cross-device path: the Story Timeline ticks each role, as in
        //    class. Only for the demo's own team, once per station.
        //    The visitor's own roles are never a teammate's:
        //    - the student app knows them (window.app); the AR page
        //      (scene-viewer.html) has no window.app and takes the role from
        //      its URL (?role=) and the team record it trusts (marsvet-team),
        //      so do we. When no role is known, nothing is simulated: a
        //      teammate sharing the visitor's own piece was the fault there.
        //    - a share of one of them that a simulated teammate made earlier
        //      (a role tried before at this station) is taken back, before the
        //      app reads the record (this runs inside onSnapshot, before its
        //      first delivery);
        //    - a role already shared is never written again (each page load
        //      starts its own timers).
        var ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
        var TEAMMATES = ['demo-student-a', 'demo-student-b', 'demo-student-c'];
        var visitorRoles = function () {
            try {
                var app = window.app;
                var mine = (app && typeof app._getEffectiveRoles === 'function') ? app._getEffectiveRoles() : null;
                if (Array.isArray(mine) && mine.length) return mine;
                if (app && app.currentRole) return [app.currentRole];
            } catch (e) { /* fall through */ }
            try {
                var fromUrl = new URLSearchParams(window.location.search).get('role');
                var stored = (JSON.parse(localStorage.getItem('marsvet-team') || 'null') || {}).role;
                // scene-viewer.html lets the stored role win over the URL's.
                var r = stored || fromUrl;
                if (r && ROLES.indexOf(r) !== -1) return [r];
            } catch (e) { /* fall through */ }
            return [];
        };
        var watched = {};
        window.MARSVET_DEMO_ON_SHARE_WATCH = function (docId) {
            if (String(docId).indexOf('T001__') !== 0 || !window.MARSVET_DEMO_DB) return;
            var held = visitorRoles();
            if (!held.length) return;
            var parts = String(docId).split('__');
            window.MARSVET_DEMO_DB.mutate(function (store) {
                var doc = store.teamShares && store.teamShares[docId];
                if (!doc || !doc.shares) return;
                held.forEach(function (r) {
                    var s = doc.shares[r];
                    if (s && /^demo-student-/.test(String(s.by || ''))) delete doc.shares[r];
                });
            });
            // Once per station and per set of visitor roles: a visitor who
            // switches role at the same station gets new timers, or the role
            // they held before (now a teammate's) was never shared.
            var heldKey = docId + '|' + held.slice().sort().join(',');
            if (watched[heldKey]) return;
            watched[heldKey] = true;
            [1, 2, 3].forEach(function (n) {
                setTimeout(function () {
                    try {
                        var heldNow = visitorRoles();
                        if (!heldNow.length) return;
                        var role = ROLES.filter(function (r) { return heldNow.indexOf(r) === -1; })[n - 1];
                        if (!role) return;
                        var now = new Date().toISOString();
                        window.MARSVET_DEMO_DB.mutate(function (store) {
                            if (!store.teamShares) store.teamShares = {};
                            var doc = store.teamShares[docId] || {
                                teamId: parts[0], scenarioId: parts[1] || null,
                                locationIndex: parseInt(String(parts[2] || 'loc0').replace('loc', ''), 10) || 0,
                                shares: {}
                            };
                            if (!doc.shares) doc.shares = {};
                            if (doc.shares[role]) return;             // shared already: never rewritten
                            doc.shares[role] = { method: 'described_it', at: now, by: TEAMMATES[n - 1] };
                            doc.updatedAt = now;
                            store.teamShares[docId] = doc;
                        });
                    } catch (e) { /* simulation is best-effort */ }
                }, n * 15000);
            });
        };

        // 4. One click in: the demo moves past the research consent form by
        //    itself, through the form's own "I agree" (so everything the app
        //    does on consent still happens, in the demo's namespace), and
        //    Team Setup says so (app.js updateConsentManagementUI).
        var tries = 0;
        var autoConsent = function () {
            try {
                var screen = document.getElementById('consent-screen');
                if (screen && screen.classList.contains('active') && typeof window.acceptConsent === 'function') {
                    var a = document.getElementById('consent-data-collection');
                    var b = document.getElementById('consent-anonymized-publication');
                    if (a && b) {
                        a.checked = true;
                        b.checked = true;
                        window.acceptConsent();
                        return;
                    }
                }
            } catch (e) { return; }
            if (++tries < 30) setTimeout(autoConsent, 200);
        };
        if (/\/index\.html$|\/$/.test(window.location.pathname)) {
            document.addEventListener('DOMContentLoaded', function () { setTimeout(autoConsent, 300); });
        }

        // 5. The simulated Recorder answers the decision point. At a
        //    decision a visitor who is not the Recorder can only suggest an
        //    option ("Your suggestion for the Recorder: B"), and the team's
        //    answer is the Recorder's. A simulated Recorder that never answered
        //    would leave the visitor waiting 30 s
        //    and more, with only a small "No Recorder in your
        //    team?" link that forgets the choice. About five seconds after the
        //    visitor's suggestion (and not before the decision's discussion
        //    window is over, as for a real Recorder), the Recorder confirms
        //    it through the same teamDecisions record a Recorder's device
        //    writes, so the decision system mirrors it as it does a real
        //    Recorder's answer; the record carries demoSimulated, and the
        //    visitor reads that the simulated Recorder confirmed their
        //    suggestion (js/decision-system.js _applyRemoteAnswer). The
        //    latest suggestion counts, once per decision; never when the
        //    visitor holds the Recorder seat, and never over an answer
        //    already in (the visitor's own, through the link). On the
        //    student pages only, for the demo team only.
        var RECORDER_CONFIRM_MS = 5000;
        var answering = {};
        var answerAsRecorder = function (id, tries) {
            // A real Recorder cannot answer while the decision's discussion
            // window runs (js/decision-system.js _discussHoldActive): nor
            // does the simulated one, so the answer never lands under a
            // still-counting "Discuss" clock. Checked again each second.
            // The window is also over once its seconds have passed since the
            // decision opened: the visitor's card closes on their tap, and
            // opening Station Info then stops the card's own clock, which
            // would hold the answer back for a minute.
            try {
                var ds = window.decisionSystem;
                var opened = ds ? Number(ds.discussionStartTime) : 0;
                var windowMs = ds ? Number(ds.discussionWindowSeconds) * 1000 : 0;
                var spent = opened > 0 && windowMs > 0 && Date.now() - opened >= windowMs;
                if ((tries || 0) < 60 && !spent && ds && typeof ds._discussHoldActive === 'function' && ds._discussHoldActive()) {
                    setTimeout(function () { answerAsRecorder(id, (tries || 0) + 1); }, 1000);
                    return;
                }
            } catch (e) { /* answer now */ }
            // Nor before the simulated teammates have suggested (section 6
            // below), so the visitor sees the team's badges before the
            // answer goes in, as a class would. Checked each second, for
            // twelve seconds at most.
            try {
                var now = window.MARSVET_DEMO_DB.read();
                var pending = now.teamDecisions && now.teamDecisions[id];
                var heldNow = visitorRoles();
                var waitingFor = ROLES.filter(function (r) {
                    return heldNow.indexOf(r) === -1 && r !== 'recorder' && !((pending && pending.suggestions) || {})[r];
                });
                if (pending && !pending.optionId && waitingFor.length && (tries || 0) < 12) {
                    setTimeout(function () { answerAsRecorder(id, (tries || 0) + 1); }, 1000);
                    return;
                }
            } catch (e) { /* answer now */ }
            try {
                var wrote = false;
                window.MARSVET_DEMO_DB.mutate(function (store) {
                    var doc = store.teamDecisions && store.teamDecisions[id];
                    if (!doc || doc.optionId) return;               // answered meanwhile
                    var held = visitorRoles();
                    if (!held.length || held.indexOf('recorder') !== -1) return;
                    var sug = doc.suggestions || {};
                    var pick = null;
                    held.forEach(function (r) { if (pick === null && sug[r]) pick = String(sug[r]); });
                    if (pick === null) return;
                    doc.optionId = pick;
                    doc.submittedByRole = 'recorder';
                    doc.demoSimulated = true;
                    doc.updatedAt = Date.now();
                    wrote = true;
                });
                if (!wrote) answering[id] = false;                  // a later suggestion arms it again
            } catch (e) { answering[id] = false; }
        };
        var considerDecision = function (id, data) {
            if (!data || data.optionId || answering[id]) return;
            if (String(data.teamId || '') !== 'T001') return;
            var held = visitorRoles();
            if (!held.length || held.indexOf('recorder') !== -1) return;
            var sug = data.suggestions || {};
            if (!held.some(function (r) { return sug[r]; })) return;
            answering[id] = true;
            setTimeout(function () { answerAsRecorder(id); }, RECORDER_CONFIRM_MS);
        };
        var watchDecisions = function () {
            var fb = window.firebase;
            if (!fb || typeof fb.firestore !== 'function' || !window.MARSVET_DEMO_DB) return;
            try {
                fb.firestore().collection('teamDecisions').where('teamId', '==', 'T001').onSnapshot(function (snap) {
                    snap.forEach(function (d) { considerDecision(d.id, d.data()); });
                }, function () { /* simulation is best-effort */ });
            } catch (e) { /* simulation is best-effort */ }
        };
        if (/\/index\.html$|\/scene-viewer\.html$|\/$/.test(window.location.pathname)) watchDecisions();

        // 6. The simulated teammates suggest too. On each decision, every
        //    simulated teammate who does not hold the Recorder's seat taps an
        //    option, SUGGEST_GAP_MS apart, through the same teamDecisions
        //    record a real teammate's tap writes, so the options show their
        //    badges (decision-system.js _renderSuggestionBadges). Their picks
        //    are a fixed rotation over the options, from a start the
        //    decision's id sets: two teammates never pick the same option,
        //    so there is something to talk over, and no pick is chosen for
        //    being right, so a student who opens the demo cannot read an
        //    answer off them. Never
        //    over an answer already in, never twice.
        var SUGGEST_GAP_MS = 3000;
        var suggestTimers = [];
        var spreadPick = function (decision, slot) {
            var opts = (decision && decision.options) || [];
            if (!opts.length) return null;
            var key = String(decision.id);
            var h = 2166136261;
            for (var k = 0; k < key.length; k++) { h ^= key.charCodeAt(k); h = Math.imul(h, 16777619) >>> 0; }
            return String(opts[(h + slot) % opts.length].id);
        };
        var onDecision = function (e) {
            var d = e && e.detail && e.detail.decision;
            var ds = window.decisionSystem;
            if (!d || !ds || !window.MARSVET_DEMO_DB || String(ds.teamId || '') !== 'T001') return;
            if (typeof ds._teamDecisionDocId !== 'function') return;
            var held = visitorRoles();
            if (!held.length) return;
            var mates = ROLES.filter(function (r) { return held.indexOf(r) === -1 && r !== 'recorder'; });
            var docId = ds._teamDecisionDocId(d.id);
            suggestTimers.forEach(function (t) { clearTimeout(t); });
            suggestTimers = [];
            mates.forEach(function (role, i) {
                suggestTimers.push(setTimeout(function () {
                    try {
                        var pick = spreadPick(d, i);
                        if (pick === null) return;
                        window.MARSVET_DEMO_DB.mutate(function (store) {
                            if (!store.teamDecisions) store.teamDecisions = {};
                            var doc = store.teamDecisions[docId] || {
                                teamId: 'T001', scenarioId: String(ds.scenarioId || ''),
                                locationIndex: ds.locationIndex || 0, decisionId: String(d.id)
                            };
                            if (doc.optionId) return;                       // answered meanwhile
                            if (!doc.suggestions) doc.suggestions = {};
                            if (doc.suggestions[role]) return;              // suggested already
                            doc.suggestions[role] = pick;
                            doc.updatedAt = Date.now();
                            store.teamDecisions[docId] = doc;
                        });
                    } catch (err) { /* simulation is best-effort */ }
                }, SUGGEST_GAP_MS * (i + 1)));
            });
        };
        if (/\/scene-viewer\.html$/.test(window.location.pathname) && typeof window.addEventListener === 'function') {
            window.addEventListener('decision-triggered', onDecision);
        }

        // 7. The simulated Recorder writes the report. The class rule holds
        //    in the demo: the Recorder writes the team's report, and a
        //    teammate in any other role watches the form fill in, read-only,
        //    as the Recorder types (app.js _applyWritingRoleGate). A visitor
        //    who holds the Recorder's role writes it. Otherwise the simulated
        //    Recorder writes it, through the live-draft record a Recorder's
        //    device broadcasts (teamDrafts), one entry per broadcast at the
        //    broadcast's own pace, and sends it as a Recorder's device does:
        //    the pending submission every teammate's device follows, with the
        //    30 seconds in which anyone may undo it (js/session-lock.js), and
        //    the score its report check gives, which Scenario Complete shows
        //    each teammate. The visitor reads that the Recorder submitted, and
        //    goes on once the 30 seconds are over; a report the visitor undoes
        //    is sent again a little later. It starts when the visitor's form
        //    begins to follow the draft (the stand-in's watch on the record,
        //    above), for the demo team only, once per station and page.
        //
        //    It works from the station's own data (what each role tells, the
        //    form's blanks and boxes, its template and answers), read from the
        //    visitor's page while that page shows the station and kept, not
        //    from the form on screen: it goes on when the visitor leaves the
        //    report page, as a Recorder writes in class whatever the
        //    teammates' screens show. Before 13 December 2026 it wrote only
        //    while the visitor watched, so a visitor who tapped Continue
        //    before the report was sent left it unsent, and Scenario Complete
        //    showed "–" for that station. A visitor who moves on leaves the
        //    Recorder with the teammates who stayed: they tell it what they
        //    have still to tell, and it writes every blank and sends the
        //    report there and then (MARSVET_DEMO_ON_DRAFT_LEAVE), because the
        //    page the visitor goes to may be another one (the AR view, the
        //    camera demo's page), where these timers do not run.
        //
        //    What it writes is what the team found, never the answer key, as
        //    with the simulated suggestions (6.): a student who opens the
        //    demo cannot read a report's answers off it. Each role's piece
        //    (the line its holder tells, app.js _demoSaidLine) has its own
        //    blank: the one that asks for that role's part, else the next open
        //    blank in the station's time order; the findings the visitor
        //    logged in the scene take the open blanks after the pieces'. A
        //    piece goes in once its holder has
        //    told it (their share, 3.; the visitor's own is taken as told,
        //    as the banner asks them to, and the Recorder's is its own
        //    record), and the report is sent once the whole team has told
        //    (after a minute's wait at most, with what the Recorder was told).
        //    A blank the report scores takes only a word it accepts, from a
        //    piece or finding about that blank (one that shares a word with
        //    the blank's name, or gives the number with its unit), a number
        //    only as written whole (the 4 of "ERROR 4.4" or of "Form 4-4" is
        //    no count of 4, and "TEAMWORK-REQUIRED" is no answer to "The
        //    empty frame is reserved for"), and no word twice. A blank that
        //    is a role's name alone (a form's list of who holds each role)
        //    takes the name of its holder. The date and the team's name are
        //    filled in, and the boxes are left to the team. A report with no
        //    form takes the pieces as they are told, and the findings once the
        //    team has told, as sentences.
        var RECORDER_START_MS = 4000;
        var RECORDER_STEP_MS = 2500;      // app.js DRAFT_PUBLISH_DEBOUNCE_MS
        var RECORDER_SEND_MS = 4000;
        var RECORDER_RESEND_MS = 10000;
        var RECORDER_RESENDS = 3;
        var RECORDER_WAIT_MS = 60000;     // for the team to tell (the shares come within 45 s, 3.)
        var PENDING_WINDOW_MS = 30000;    // js/session-lock.js PENDING_WINDOW_MS
        var drafting = {};
        // "My record shows X. It does not show Y." is what a teammate tells;
        // the Recorder notes X.
        var noteOf = function (line) {
            var s = String(line || '').replace(/\s+/g, ' ').trim();
            s = s.replace(/\s*It does not show\b[^.!?]*[.!?]?\s*$/i, '').trim();
            s = s.replace(/^My record shows\s+/i, '');
            return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
        };
        // The words that say what a text or a blank's name is about: three
        // letters or more, the commonest left out, each kept to its first
        // five letters so that "condition" and "conditions" are one word.
        var COMMON = ['the', 'and', 'for', 'was', 'are', 'has', 'had', 'his', 'her', 'its', 'our', 'you',
            'who', 'how', 'why', 'not', 'but', 'all', 'any', 'can', 'one', 'two', 'per', 'out', 'off',
            'did', 'may', 'ask', 'what', 'when', 'where', 'which', 'with', 'that', 'from', 'have', 'were',
            'your', 'their', 'they', 'them', 'there', 'about', 'after', 'before', 'during', 'into', 'than',
            'then', 'will', 'would', 'should', 'could', 'been', 'does', 'each', 'only', 'also', 'more',
            'most', 'some', 'such', 'while', 'copy', 'exactly'];
        var topics = function (s) {
            return (String(s || '').toLowerCase().match(/[a-z]{3,}/g) || [])
                .filter(function (w) { return COMMON.indexOf(w) === -1; })
                .map(function (w) { return w.slice(0, 5); });
        };
        var about = function (label, text) {
            var mine = topics(text);
            return topics(label).some(function (w) { return mine.indexOf(w) !== -1; });
        };
        // Where `term` stands in `text` as written: a word's start (a stem
        // runs on to the word's end), or a number whole, never inside a time,
        // a code or a longer number. -1 when it does not.
        var termAt = function (text, term) {
            var low = String(text || '').toLowerCase();
            var digit = /^[-0-9]/.test(term);
            for (var at = low.indexOf(term); at !== -1; at = low.indexOf(term, at + 1)) {
                var before = at > 0 ? low.charAt(at - 1) : ' ';
                if (/[a-z0-9]/.test(before) || (digit && /[.,:\/-]/.test(before))) continue;
                if (digit && /^[0-9]|^[.,:\/-][0-9]/.test(low.slice(at + term.length, at + term.length + 2))) continue;
                return at;
            }
            return -1;
        };
        // The word a scored blank takes from the texts about it (its number
        // within the tolerance, written whole, beside its unit or in a text
        // about the blank; or a word that starts with an accepted stem), never
        // one in `given` (written in an earlier blank already), or ''.
        var acceptedWord = function (spec, texts, label, given) { return acceptedIn(spec, texts, label, given).word; };
        // The same, with the index of the text the word came from ({ word, at }).
        var acceptedIn = function (spec, texts, label, given) {
            var none = { word: '', at: -1 };
            if (!spec) return none;
            var i, k;
            var fresh = function (w) { return !given || given.indexOf(String(w).toLowerCase()) === -1; };
            if (spec.num && typeof spec.num.value === 'number') {
                var tol = Math.abs(Number(spec.num.tol) || 0);
                var unit = String(spec.unit || '').toLowerCase().trim();
                for (i = 0; i < texts.length; i++) {
                    var text = String(texts[i] || '');
                    var re = /\d+(?:[.,]\d+)?/g, m;
                    while ((m = re.exec(text))) {
                        var at = m.index, end = at + m[0].length;
                        if (at > 0 && /[A-Za-z0-9.,:\/-]/.test(text.charAt(at - 1))) continue;
                        var next = text.slice(end).replace(/^\s+/, '').toLowerCase();
                        var prev = text.slice(0, at).replace(/\s+$/, '').toLowerCase();
                        var unitNext = !!unit && next.indexOf(unit) === 0 && !/[a-z]/.test(next.charAt(unit.length));
                        var unitPrev = !!unit && prev.slice(-unit.length) === unit;
                        if (!unitNext && /^[0-9]|^[.,:\/-][0-9]/.test(text.slice(end, end + 2))) continue;
                        if (Math.abs(parseFloat(m[0].replace(',', '.')) - spec.num.value) > tol) continue;
                        if ((unitNext || unitPrev || about(label, text)) && fresh(m[0])) return { word: m[0], at: i };
                    }
                }
                return none;
            }
            var terms = ((spec.accept && spec.accept.en) || []).map(function (t) { return String(t || '').toLowerCase().trim(); })
                .filter(Boolean);
            for (i = 0; i < texts.length; i++) {
                var said = String(texts[i] || '');
                if (!about(label, said)) continue;
                for (k = 0; k < terms.length; k++) {
                    var from = termAt(said, terms[k]);
                    if (from === -1) continue;
                    var to = from + terms[k].length;
                    if (!/^[-0-9]/.test(terms[k])) {
                        while (to < said.length && /[A-Za-z0-9\u0027-]/.test(said.charAt(to))) to++;
                    }
                    if (fresh(said.slice(from, to))) return { word: said.slice(from, to), at: i };
                }
            }
            return none;
        };
        var DATE_LABEL = /^date( of investigation)?$/i;
        var TEAM_LABEL = /^(technician\(s\)|technicians?|team members|team name|investigating team|reporting team|lead investigator)$|\(team\)$|regards,?$/i;
        var ROLE_LABEL = /\b(navigator|narrator|recorder|critic)\b/i;
        // The values, one per blank: labels are the blanks' names (their
        // aria-labels), specs the answers' entries when they line up with
        // the blanks (else none is scored), lines [{role, note}] in the
        // station's time order (a note is what the teammate's record shows,
        // never what it says it does not show), findings the visitor's
        // logged texts, names who holds each role. Each piece has its own
        // blank, the one it takes once the whole team has told; told (when
        // given) lists the roles that have, and a piece of any other role,
        // or a word taken from it, waits in its blank until they tell it.
        var reportValues = function (labels, specs, lines, findings, today, names, told) {
            var notes = lines.filter(function (l) { return l.note; });
            var texts = notes.map(function (l) { return l.note; }).concat(findings);
            var tellers = notes.map(function (l) { return l.role; }).concat(findings.map(function () { return ''; }));
            var out = labels.map(function () { return ''; });
            var by = labels.map(function () { return ''; });
            var settled = labels.map(function () { return false; });
            var used = {};
            var given = [];
            labels.forEach(function (label, i) {
                var name = String(label || '').replace(/\s+/g, ' ').trim();
                var spec = specs[i];
                if (spec && (spec.num || spec.accept)) {
                    var hit = acceptedIn(spec, texts, name, given);
                    out[i] = hit.word;
                    by[i] = hit.word ? tellers[hit.at] : '';
                    if (out[i]) given.push(out[i].toLowerCase());
                    settled[i] = true;
                    return;
                }
                if (DATE_LABEL.test(name)) { out[i] = today; settled[i] = true; return; }
                if (TEAM_LABEL.test(name)) { out[i] = 'Team Demo'; settled[i] = true; return; }
                var named = name.match(ROLE_LABEL);
                if (!named) return;
                var role = named[1].toLowerCase();
                // "Navigator: ___" in a list of the team's roles: who holds it.
                if (name.toLowerCase() === role) { out[i] = (names && names[role]) || ''; settled[i] = true; return; }
                // "Our Navigator found ___": that role's piece, once; a blank
                // that asks for a role's part never takes another's.
                var piece = notes.filter(function (l) { return l.role === role; })[0];
                if (piece && !used[role]) { out[i] = piece.note; by[i] = role; used[role] = true; }
                settled[i] = true;
            });
            var rest = notes.filter(function (l) { return !used[l.role]; })
                .map(function (l) { return { value: l.note, by: l.role }; })
                .concat(findings.map(function (f) { return { value: f, by: '' }; }));
            labels.forEach(function (label, i) {
                if (settled[i] || !rest.length) return;
                var r = rest.shift();
                out[i] = r.value;
                by[i] = r.by;
            });
            return told ? out.map(function (v, i) { return by[i] && told.indexOf(by[i]) === -1 ? '' : v; }) : out;
        };
        // The report as text, as a Recorder's device sends it (app.js
        // _serializeStructuredTemplate): the template with each blank's value
        // ('___' while empty) and each box as it stands.
        var reportText = function (template, values, checks) {
            var b = 0, c = 0;
            var fits = typeof template === 'string'
                && (template.match(/___+/g) || []).length === values.length
                && (template.match(/\[ \]|\[X\]/g) || []).length === checks.length;
            if (!fits) return values.filter(Boolean).join('\n');
            return template.replace(/___+|\[ \]|\[X\]/g, function (tok) {
                if (tok.charAt(0) === '_') { var v = values[b++]; return v || '___'; }
                return checks[c++] ? '[X]' : '[ ]';
            }).replace(/\n{3,}/g, '\n\n').trim();
        };
        var words = function (s) { return String(s || '').split(/\s+/).filter(Boolean).length; };
        // The station on the visitor's writing page, when it is the draft's.
        var stationOf = function (draftId) {
            var app = window.app;
            var screen = document.getElementById('writing-screen');
            if (!app || !screen || !screen.classList.contains('active')) return null;
            if (typeof app._teamDraftId !== 'function' || app._teamDraftId() !== draftId) return null;
            var scen = app.currentScenario;
            var idx = app.currentLocationIndex || 0;
            var loc = scen && Array.isArray(scen.locations) ? scen.locations[idx] : null;
            return loc ? { app: app, scen: scen, idx: idx, loc: loc, draftId: draftId } : null;
        };
        // The visitor writes this report: they are on its page and the seat
        // is theirs (they hold the Recorder's role, or the seat came to them).
        // A report the visitor is not on can only be the Recorder's.
        var visitorWrites = function (draftId) {
            var st = stationOf(draftId);
            return !!(st && typeof st.app._isDesignatedWriter === 'function' && st.app._isDesignatedWriter());
        };
        // Who holds each role in Team Demo, by name: the visitor as the team
        // record names them, and each other role its sample student, the
        // teammates in the order the shares count them (3.).
        var holders = function (held) {
            var names = {};
            ROLES.filter(function (r) { return held.indexOf(r) === -1; }).forEach(function (r, i) {
                if (TEAMMATES[i]) names[r] = 'Student ' + TEAMMATES[i].slice(-1).toUpperCase();
            });
            var me = '';
            try {
                var team = JSON.parse(localStorage.getItem('marsvet-team') || 'null') || {};
                me = String(((team.teamMembers || [])[0] || {}).name || '');
            } catch (e) { me = ''; }
            held.forEach(function (r) { if (me) names[r] = me; });
            return names;
        };
        // The Recorder this team has: the teammate on the Recorder's role, as
        // the shares count them (3.).
        var recorderUid = function (held) {
            var mates = ROLES.filter(function (r) { return held.indexOf(r) === -1; });
            return TEAMMATES[Math.max(0, mates.indexOf('recorder'))] || TEAMMATES[0];
        };
        // What the Recorder knows of a station's report, from the station's
        // own data: where it is, the roles the visitor holds there and who
        // holds the others, what each role tells (app.js _demoSaidLine, in
        // the station's time order) and the report's form (the blanks' names,
        // the number of boxes, the template and its answers; null for a
        // report written as sentences). Read from the visitor's page each time
        // it shows the station, so that a form the page draws again is
        // followed, and kept for when it does not.
        var jobs = {};
        var know = function (draftId) {
            var st = stationOf(draftId);
            var held = st ? visitorRoles() : [];
            if (st && held.length) {
                var app = st.app;
                var BM = window.MARSVET_BriefModel;
                var order = (BM && typeof BM.order === 'function') ? BM.order(st.loc) : ROLES;
                var high = st.loc.writingTask && st.loc.writingTask.scaffolding && st.loc.writingTask.scaffolding.high;
                var form = document.getElementById('structured-response');
                var shown = !!(form && form.style.display !== 'none');
                var labels = Array.prototype.map.call(shown ? form.querySelectorAll('input.template-field') : [],
                    function (inp) { return inp.getAttribute('aria-label') || ''; });
                jobs[draftId] = {
                    draftId: draftId, scenId: String(st.scen.id), idx: st.idx, held: held.slice(), names: holders(held),
                    lines: order.map(function (r) {
                        var said = '';
                        try { said = typeof app._demoSaidLine === 'function' ? app._demoSaidLine(r) : ''; } catch (e) { said = ''; }
                        return { role: r, note: noteOf(said) };
                    }),
                    form: labels.length ? {
                        labels: labels,
                        boxes: form.querySelectorAll('input[type="checkbox"]').length,
                        template: high && high.template,
                        answers: (high && Array.isArray(high.answers) && high.answers.length === labels.length) ? high.answers : []
                    } : null
                };
            }
            return jobs[draftId] || null;
        };
        // Who has told the Recorder their piece: the teammates whose share
        // the station's record holds (3.), the visitor (the banner asks them
        // to tell; their piece is taken as told) and the Recorder, whose own
        // record it is.
        var toldRoles = function (job) {
            var store = window.MARSVET_DEMO_DB.read();
            var doc = store.teamShares && store.teamShares[job.draftId];
            var shares = (doc && doc.shares) || {};
            return ROLES.filter(function (r) { return !!shares[r] || r === 'recorder' || job.held.indexOf(r) !== -1; });
        };
        // The whole team has told, or the Recorder has waited a minute for
        // it and goes on with what it was told.
        var teamTold = function (job) {
            if (toldRoles(job).length === ROLES.length) return true;
            var since = drafting[job.draftId];
            return typeof since === 'number' && Date.now() - since >= RECORDER_WAIT_MS;
        };
        // What the Recorder means to have written at the station by now:
        // { fields, checks, template, ready } (fields null for a report with
        // no form, which has sentences), from what the team has told so far;
        // ready says the whole team has told. With all, every teammate's
        // piece, as when the visitor moves on (MARSVET_DEMO_ON_DRAFT_LEAVE).
        var targetFor = function (job, all) {
            var heard = all ? ROLES.slice() : toldRoles(job);
            var ready = !!all || teamTold(job);
            var findings = [];
            try {
                job.held.forEach(function (r) {
                    var raw = localStorage.getItem('marsvet:findings:' + job.scenId + '::' + job.idx + '::' + r);
                    var f = (raw && (JSON.parse(raw) || {}).findings) || {};
                    Object.keys(f).forEach(function (k) {
                        var text = f[k] && String(f[k].text || '').replace(/\s+/g, ' ').trim();
                        if (text && findings.indexOf(text) === -1) findings.push(text);
                    });
                });
            } catch (e) { findings = []; }
            if (job.form) {
                var today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                var checks = [];
                for (var b = 0; b < job.form.boxes; b++) checks.push(false);
                return { fields: reportValues(job.form.labels, job.form.answers, job.lines, findings, today, job.names, heard),
                    checks: checks, template: job.form.template, ready: ready };
            }
            var sentences = job.lines.filter(function (l) { return heard.indexOf(l.role) !== -1; })
                .map(function (l) { return l.note; }).filter(Boolean).concat(ready ? findings : [])
                .map(function (s) { return /[.!?]$/.test(s) ? s : s + '.'; });
            return { fields: null, checks: null, sentences: sentences, ready: ready };
        };
        var sent = function (store, draftId) {
            var p = store.pendingSubmissions && store.pendingSubmissions[draftId];
            var d = store.teamDrafts && store.teamDrafts[draftId];
            return !!(p || (d && d.submitted === true));
        };
        // The draft a step on from prev, as a Recorder's device broadcasts it
        // (one blank, or one sentence, more; with all, everything at once),
        // and whether there is more to write.
        var nextDraft = function (job, target, prev, all) {
            var doc = {
                teamId: 'T001', scenarioId: job.scenId, locationIndex: job.idx,
                role: 'recorder', writerUid: recorderUid(job.held), demoSimulated: true
            };
            var more = false;
            if (target.fields) {
                var fields = (Array.isArray(prev.fields) && prev.fields.length === target.fields.length)
                    ? prev.fields.slice() : target.fields.map(function () { return ''; });
                var checks = (Array.isArray(prev.checks) && prev.checks.length === target.checks.length)
                    ? prev.checks.slice() : target.checks.slice();
                for (var i = 0; i < fields.length; i++) {
                    if (target.fields[i] && fields[i] !== target.fields[i]) {
                        fields[i] = target.fields[i];
                        if (!all) break;
                    }
                }
                more = fields.some(function (v, k) { return target.fields[k] && v !== target.fields[k]; });
                doc.fields = fields;
                doc.checks = checks;
                doc.fieldCount = fields.length;
                doc.checkCount = checks.length;
                doc.text = reportText(target.template, fields, checks);
                doc.userText = fields.filter(Boolean).join(' ');
            } else {
                // After the sentences already written.
                var had = String(prev.text || '');
                var missing = target.sentences.filter(function (x) { return had.indexOf(x) === -1; });
                var add = all ? missing : missing.slice(0, 1);
                doc.text = add.length ? (had ? had + ' ' : '') + add.join(' ') : had;
                doc.userText = doc.text;
                more = missing.length > add.length;
            }
            return { doc: doc, more: more };
        };
        var putDraft = function (draftId, doc, prev) {
            if (doc.text === prev.text && JSON.stringify(doc.fields) === JSON.stringify(prev.fields)) return;
            doc.updatedAt = Date.now();
            window.MARSVET_DEMO_DB.mutate(function (s) {
                if (!s.teamDrafts) s.teamDrafts = {};
                if (sent(s, draftId)) return;
                s.teamDrafts[draftId] = doc;
            });
        };
        var draftStep = function (draftId) {
            var job = know(draftId);
            // No station known, or the visitor writes it now.
            if (!job || visitorWrites(draftId)) { drafting[draftId] = false; return; }
            var store = window.MARSVET_DEMO_DB.read();
            if (sent(store, draftId)) { drafting[draftId] = false; return; }
            var prev = (store.teamDrafts && store.teamDrafts[draftId]) || {};
            var target = targetFor(job, false);
            var step = nextDraft(job, target, prev, false);
            // Written all it was told while a teammate has still to tell: it
            // waits for them, and sends once the team has told.
            var wait = !step.more && !target.ready;
            putDraft(draftId, step.doc, prev);
            setTimeout(function () { (step.more || wait) ? draftStep(draftId) : sendReport(draftId, 0); },
                (step.more || wait) ? RECORDER_STEP_MS : RECORDER_SEND_MS);
        };
        // The report check's view of the draft, as the visitor's page reads a
        // form that holds it (app.js _getWritingResponseStats), worked out
        // from the station's data and the draft rather than from the page.
        var statsOf = function (job, d) {
            if (job.form) {
                var values = (Array.isArray(d.fields) ? d.fields : []).map(function (v) { return String(v || ''); });
                var boxes = Array.isArray(d.checks) ? d.checks : [];
                var stats = {
                    mode: 'structured',
                    totalFields: values.length,
                    filledFields: values.filter(function (v) { return v.trim(); }).length,
                    totalChecks: boxes.length,
                    checkedChecks: boxes.filter(Boolean).length,
                    fieldValues: values,
                    fieldLabels: job.form.labels.slice(),
                    userText: values.map(function (v) { return v.trim(); }).filter(Boolean).join('\n')
                };
                if (job.form.answers.length && job.form.answers.length === values.length) stats.answers = job.form.answers;
                return stats;
            }
            var text = String(d.userText || d.text || '').trim();
            return {
                mode: 'textarea', totalFields: 1, filledFields: text ? 1 : 0, totalChecks: 0, checkedChecks: 0,
                fieldValues: [text], fieldLabels: [''], userText: text
            };
        };
        // The score a Recorder's device writes with the report (app.js
        // _finalizeTeamDraft), which each teammate's Scenario Complete reads
        // (_renderClosingLine): the same check (CASES.validateInfoIntegration)
        // on the report the Recorder wrote. The check runs on a copy whose
        // own records start blank, so the visitor's record keeps only what
        // the visitor did, as a teammate's device does in class. null when
        // the page runs no check, as a Recorder's device then writes.
        var scoreOf = function (job, d) {
            var C = window.CASES;
            var app = window.app;
            if (!C || !app || !app.casesEnabled || typeof C.validateInfoIntegration !== 'function') return null;
            try {
                var check = Object.create(C);
                check.logResearchEvent = function () {};
                check.infoSharing = {};
                check.collaborationMetrics = { roleContributions: {} };
                var r = check.validateInfoIntegration(job.idx, String(d.text || ''), statsOf(job, d));
                return (r && typeof r.score === 'number' && isFinite(r.score)) ? Math.max(0, Math.min(1, r.score)) : null;
            } catch (e) { return null; }
        };
        // Sends the report; true when it went.
        var sendReport = function (draftId, resends) {
            var job = jobs[draftId];
            if (!job || visitorWrites(draftId)) { drafting[draftId] = false; return false; }
            var now = Date.now();
            var wrote = false;
            var held = (window.MARSVET_DEMO_DB.read().teamDrafts || {})[draftId];
            var score = held ? scoreOf(job, held) : null;
            window.MARSVET_DEMO_DB.mutate(function (s) {
                var d = s.teamDrafts && s.teamDrafts[draftId];
                // Nothing written (the team found nothing the form takes):
                // nothing to send, as a Recorder's empty Submit is refused.
                var filled = Array.isArray(d && d.fields) ? d.fields.some(Boolean) : !!String((d && d.userText) || '').trim();
                if (!d || sent(s, draftId) || !filled) return;
                var text = String(d.text);
                var user = String(d.userText || text);
                if (!s.pendingSubmissions) s.pendingSubmissions = {};
                s.pendingSubmissions[draftId] = {
                    teamId: 'T001', recorderStudentId: recorderUid(job.held), submittedByRole: 'recorder',
                    scenarioId: job.scenId, locationIndex: job.idx,
                    responseText: text, userText: user, wordCount: words(user),
                    timeSpentSec: Math.round((now - (drafting[draftId] || now)) / 1000), vocabUsed: [],
                    recordedAt: new Date(now).toISOString(), pendingUntilMs: now + PENDING_WINDOW_MS,
                    status: 'pending', version: 1, demoSimulated: true
                };
                d.submitted = true;
                d.wordCount = words(user);
                d.integrationScore = score;
                d.submittedByRole = 'recorder';
                d.submittedAt = now;
                d.updatedAt = now;
                wrote = true;
            });
            if (!wrote) { drafting[draftId] = false; return false; }
            // Undone within the 30 seconds (the doc is gone before it turns
            // final): the Recorder sends it again, a few times at most.
            var watch = setInterval(function () {
                var s = window.MARSVET_DEMO_DB.read();
                var p = s.pendingSubmissions && s.pendingSubmissions[draftId];
                if (p && p.status === 'final') { clearInterval(watch); return; }
                if (p) return;
                clearInterval(watch);
                if (resends >= RECORDER_RESENDS) { drafting[draftId] = false; return; }
                setTimeout(function () { sendReport(draftId, resends + 1); }, RECORDER_RESEND_MS);
            }, 1000);
            setTimeout(function () { clearInterval(watch); }, PENDING_WINDOW_MS + 60000);
            return true;
        };
        window.MARSVET_DEMO_ON_DRAFT_WATCH = function (draftId) {
            if (String(draftId).indexOf('T001__') !== 0 || !window.MARSVET_DEMO_DB || drafting[draftId]) return;
            var held = visitorRoles();
            if (!held.length || held.indexOf('recorder') !== -1) return;     // the visitor is the Recorder: they write
            if (sent(window.MARSVET_DEMO_DB.read(), draftId)) return;
            know(draftId);
            drafting[draftId] = Date.now();
            setTimeout(function () { draftStep(draftId); }, RECORDER_START_MS);
        };
        // The visitor moves on before the report is sent: app.js
        // proceedAfterWriting, the one way out of a station's writing step,
        // calls this while the station is still the page's. The teammates who
        // stayed tell the Recorder what they have still to tell, and it writes
        // every blank it can and sends the report now, with its score, so
        // Scenario Complete shows the station's score. True when the report
        // went (the visitor's device then knows it at once). Nothing for the
        // visitor's own report, another team's, or one already sent.
        window.MARSVET_DEMO_ON_DRAFT_LEAVE = function (draftId) {
            if (String(draftId).indexOf('T001__') !== 0 || !window.MARSVET_DEMO_DB) return false;
            if (sent(window.MARSVET_DEMO_DB.read(), draftId) || visitorWrites(draftId)) return false;
            var job = know(draftId);
            if (!job || job.held.indexOf('recorder') !== -1) return false;
            var prev = (window.MARSVET_DEMO_DB.read().teamDrafts || {})[draftId] || {};
            putDraft(draftId, nextDraft(job, targetFor(job, true), prev, true).doc, prev);
            if (typeof drafting[draftId] !== 'number') drafting[draftId] = Date.now();
            return sendReport(draftId, 0);
        };
        window.MARSVET_DEMO_RECORDER = { noteOf: noteOf, acceptedWord: acceptedWord, reportValues: reportValues, reportText: reportText };
    }

    // ---- The sample HVAC class at work --------
    //
    // A lesson started in the sample HVAC class showed no teams on the live
    // dashboard: only the Tourism class had teams at work
    // (js/demo-walkthrough.js). While an HVAC lesson runs, the class's sample
    // students now keep a device session open and work through the lesson's
    // stations as a class does: Team Phoenix, Team Odyssey and Team Demo's
    // three sample students (the visitor's own device joins Team Demo as
    // before). Their events carry the lesson's id. When the lesson ends, or
    // another class's lesson replaces it, their sessions end too. One teacher
    // tab moves them, once a minute: the hub when one is open, else a
    // dashboard. The seed is untouched; nothing runs outside the open demo.
    function installHvacClassSim() {
        var db = window.MARSVET_DEMO_DB;
        if (!db) return;
        var TEAMS = [['T001', 'Team Demo', 'abc'], ['T002', 'Team Phoenix', 'defg'], ['T003', 'Team Odyssey', 'hijk']];
        var ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
        var TICK_MS = 60 * 1000;
        // A team moves on every 6 minutes and taps a clue every 2: the live
        // dashboard's rail calls a team stuck after 10 minutes at one station
        // with no clue tapped for 5, so the sample teams never read as stuck.
        var MOVE_EVERY = 6;
        var TAP_EVERY = 2;
        var KEEP_MS = 2 * 60 * 60 * 1000;
        var LOCK_KEY = 'marsvet-hvac-sim-lock';
        var onHub = /(^|\/)hub\.html$/.test(window.location.pathname);
        var tabId = 'tab-' + Math.random().toString(36).slice(2, 10);
        var iso = function (ms) { return new Date(ms).toISOString(); };
        var sessionIdOf = function (team, letter) { return 'sess_hvac_' + team + '_' + letter; };

        // The newest running lesson of the HVAC class, or null.
        function liveLesson(store) {
            var docs = store.classSessions || {};
            var best = null;
            Object.keys(docs).forEach(function (id) {
                var s = docs[id];
                if (!s || s.state !== 'active' || s.endTime) return;
                if (s.classId !== 'C00' && s.className !== DEMO_CLASS_NAME) return;
                if (!best || (s.liveStartTimeMs || 0) > (best.liveStartTimeMs || 0)) best = s;
            });
            return best;
        }

        // The lesson's stations, from the scenario data the page has loaded.
        function stationsOf(scenarioId) {
            var data = window.SCENARIOS_DATA || {};
            var found = null;
            Object.keys(data).forEach(function (k) {
                ((data[k] && data[k].scenarios) || []).forEach(function (s) { if (s && s.id === scenarioId) found = s; });
            });
            return (found && Array.isArray(found.locations) && found.locations.length) ? found.locations : null;
        }

        function tick(store, lesson, minute, nowMs) {
            var sessions = store.sessions || (store.sessions = {});
            var events = store.events || (store.events = {});
            Object.keys(sessions).forEach(function (id) {
                var s = sessions[id];
                if (id.indexOf('sess_hvac_') !== 0 || !s || s.endTime) return;
                if (lesson && s.classCode === lesson.classCode) return;
                s.endTime = iso(nowMs);
            });
            Object.keys(events).forEach(function (id) {
                var e = events[id];
                // This class's simulated events only (evt_<time>_hv<n>, below):
                // the sample report's ids hold "_hvac" and stay.
                if (!/_hv\d+$/.test(id) || !e) return;
                var t = Date.parse(e.timestamp);
                if (Number.isFinite(t) && nowMs - t > KEEP_MS) delete events[id];
            });
            if (!lesson) return;
            var locs = stationsOf(lesson.scenarioId);
            // Every built-in story has two stations. The page may not have
            // loaded the stories yet when the lesson starts.
            var count = locs ? locs.length : 2;
            var seq = 0;
            TEAMS.forEach(function (t, ti) {
                var letters = t[2].split('');
                // Teams start at different stations and move on in turn.
                var loc = (ti + Math.floor((minute + ti * 2) / MOVE_EVERY)) % count;
                var station = locs ? locs[loc] : null;
                var first = sessions[sessionIdOf(t[0], letters[0])];
                var arrived = !first || first.endTime || first.classCode !== lesson.classCode
                    || first.currentLocationIndex !== loc;
                var addEvent = function (letter, type, data) {
                    seq += 1;
                    var id = 'evt_' + nowMs + '_hv' + seq;
                    events[id] = {
                        eventId: id, sessionId: sessionIdOf(t[0], letter), participantId: 'demo-student-' + letter,
                        teacherUid: DEMO_TEACHER_UID, classSessionId: lesson.sessionId, teamId: t[0],
                        eventType: type, timestamp: iso(nowMs), data: data, userId: null, savedAt: iso(nowMs)
                    };
                };
                letters.forEach(function (l, mi) {
                    var id = sessionIdOf(t[0], l);
                    var prev = sessions[id];
                    var fresh = !prev || prev.endTime || prev.classCode !== lesson.classCode;
                    sessions[id] = {
                        sessionId: id, participantId: 'demo-student-' + l, studentName: 'Student ' + l.toUpperCase(),
                        startTime: fresh ? iso(nowMs) : prev.startTime, endTime: null,
                        teamName: t[1], role: ROLES[mi % ROLES.length], scenarioId: lesson.scenarioId,
                        specialization: 'hvac-refrigeration', classCode: lesson.classCode, className: lesson.className,
                        teamId: t[0], classId: lesson.classId || 'C00', teacherUid: DEMO_TEACHER_UID,
                        condition: 'not_assigned', weekNumber: 1, currentLocationIndex: loc,
                        lastActivityAt: iso(nowMs), userId: null, savedAt: iso(nowMs)
                    };
                    if (arrived) {
                        addEvent(l, 'location_visit', {
                            locationIndex: loc, scenarioId: lesson.scenarioId, timestamp: iso(nowMs),
                            locationName: station ? ((station.name && (station.name.en || station.name)) || station.id) : null
                        });
                    }
                });
                if (!arrived && (minute + ti) % TAP_EVERY === 0) {
                    var hotspots = (station && station.content && station.content.hotspots) || [];
                    var n = Math.floor(minute / TAP_EVERY);
                    var h = hotspots.length ? hotspots[n % hotspots.length] : null;
                    var who = (n + ti) % letters.length;
                    addEvent(letters[who], 'hotspot_tap', {
                        locationKey: lesson.scenarioId + '::' + (station ? station.id : loc),
                        hotspotId: h ? h.id : 'clue_' + (n % 4), marked: true, order: n,
                        role: ROLES[who % ROLES.length], source: 'ar_tap'
                    });
                }
            });
        }

        function pump() {
            var nowMs = Date.now();
            var lock = null;
            try { lock = JSON.parse(localStorage.getItem(LOCK_KEY) || 'null'); } catch (e) { lock = null; }
            var mine = !!lock && lock.tab === tabId;
            var stale = !lock || nowMs - lock.at > 3 * TICK_MS;
            if (!mine && !stale && !(onHub && !lock.hub)) return;
            var store = db.read();
            var lesson = liveLesson(store);
            // Once a minute of the lesson, whichever tab gets there first.
            var minute = lesson ? Math.max(0, Math.floor((nowMs - (Date.parse(lesson.startTime) || nowMs)) / TICK_MS)) : -1;
            var step = lesson ? lesson.sessionId + ':' + minute : 'none';
            var last = lock && lock.step;
            try { localStorage.setItem(LOCK_KEY, JSON.stringify({ tab: tabId, at: nowMs, hub: onHub, step: step })); } catch (e) { return; }
            if (step === last) return;
            db.mutate(function (s) { tick(s, lesson, minute, nowMs); });
        }

        setInterval(pump, 5000);
        pump();
        document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') pump(); });
        // A closing tab hands the class on at once rather than in 3 minutes.
        window.addEventListener('pagehide', function () {
            try {
                var lock = JSON.parse(localStorage.getItem(LOCK_KEY) || 'null');
                if (lock && lock.tab === tabId) localStorage.setItem(LOCK_KEY, JSON.stringify({ tab: null, at: 0, step: lock.step }));
            } catch (e) { /* storage unavailable */ }
        });
    }

    if (!walkthrough) seedSample();
    if (cameraDemo) placeCameraVisitor();

    // ---- The camera demo's visitor is in Team Demo --------------------------
    //
    // A station opened from the camera demo runs as a station of the student
    // view does: the visitor is the fourth member of Team Demo, beside its
    // three simulated teammates, holding the role picked on the station page
    // (the station's ?role=). The student view gets there through Team Setup:
    // the roster finds the demo account, and the role picker claims the role
    // for the week. A camera station opens with no Team Setup, so what the
    // join and the claim leave behind is written here, before any page script
    // reads it: the team on the device (marsvet-team) holding the role, the
    // visitor on the team's members and roster, the role's claim for the week
    // and the visitor's id. (The demo's consent, which the student view gives
    // through its form, installOpenDemoStudent 4., is written by index.html's
    // head guard: the report opens straight from the station, and the guard runs
    // before this file.) Every station and
    // report page writes it again from its own address, so the role is always
    // the one the station was opened with: the station page trusts the stored
    // role over its address, and a role used at an earlier station is never
    // carried to the next. The week is a demonstration tab's (app.js
    // getCurrentWeek opens every week in the demo, as week 6), or the student
    // app would clear a role claimed for another week.
    function placeCameraVisitor() {
        var DEMO_WEEK = 6;
        var VISITOR = 'S001';
        var EMAIL = 'demo@classroom.local';
        var params;
        try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
        var role = params.get('role');
        if (['navigator', 'narrator', 'recorder', 'critic'].indexOf(role) === -1) return;
        if (!/(^|\/)(scene-viewer|index)\.html$/.test(window.location.pathname)) return;
        try {
            var store = JSON.parse(localStorage.getItem('__fakefs') || '{}') || {};
            var team = store.teams && store.teams.T001;
            if (!team) return;
            var scenario = String(params.get('scenario') || '');
            var now = new Date().toISOString();
            if (!Array.isArray(team.roster)) team.roster = [];
            if (team.roster.indexOf(EMAIL) === -1) team.roster.unshift(EMAIL);
            if (!Array.isArray(team.members)) team.members = [];
            var member = team.members.filter(function (m) { return m && m.id === VISITOR; })[0];
            if (!member) {
                member = { id: VISITOR, name: 'Student ' + VISITOR, email: EMAIL, joinedAt: now, role: null };
                team.members.push(member);
            }
            member.role = role;
            if (!store.roleRotationHistory) store.roleRotationHistory = {};
            var claimId = 'T001_w' + DEMO_WEEK;
            var claim = store.roleRotationHistory[claimId] || { teamId: 'T001', week: DEMO_WEEK, roles: {}, teamSize: 4 };
            var roles = {};
            Object.keys(claim.roles || {}).forEach(function (r) { if (claim.roles[r] !== VISITOR) roles[r] = claim.roles[r]; });
            roles[role] = VISITOR;
            claim.roles = roles;
            claim.updatedAt = now;
            store.roleRotationHistory[claimId] = claim;
            localStorage.setItem('__fakefs', JSON.stringify(store));
            localStorage.setItem('marsvet-team', JSON.stringify({
                teamName: team.name || 'Team Demo', teamCode: team.code || 'MARS-DEMO', teamId: 'T001',
                classId: team.classId || 'C00', teamVerified: true, isCaptain: false,
                teamMembers: [JSON.parse(JSON.stringify(member))],
                teamMaxSize: 4, teamRosterSize: 4, role: role, roleWeek: DEMO_WEEK,
                specialization: scenario.indexOf('tourism') === 0 ? 'tourism' : 'hvac-refrigeration'
            }));
            localStorage.setItem('marsvet-student-id', VISITOR);
            // Not a guest: a guest's findings are dropped each time a station
            // opens, and the report reads them. (An earlier build entered the
            // camera demo's report as a guest.)
            localStorage.removeItem('marsvet_guest_mode');
        } catch (e) { /* the station opens without the team, as a guest's would */ }
    }

    // Seed the sandbox database so both views open with something real to do:
    // a team whose roster carries the demo account (the student app's roster
    // auto-placement finds it and walks the visitor through the actual join
    // flow — first member becomes captain and picks the team size), plus a
    // few sample students for the teacher's assignment panel.
    function seedSample() {
    try {
        var store = JSON.parse(localStorage.getItem('__fakefs') || '{}') || {};
        if (!store.teams) store.teams = {};
        // Seeded once in the open demo's own storage (js/demo-storage.js): the
        // sample's teams, students and report are put in on the first load of
        // a visit and never again, so a team the visitor deleted or a student
        // they removed stays as they left it when a page loads again. Every
        // load must not put back whatever was missing: a removed student would come
        // back on the next reload while also standing under Removed. A new visit starts afresh
        // (demo.html), as do "Restart the demo" and "Exit".
        var SAMPLE_SEEDED_KEY = 'marsvet-demo-sample-data';
        var ownNamespace = typeof window !== 'undefined' && !!(window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.isolated);
        var sampleSeeded = ownNamespace && localStorage.getItem(SAMPLE_SEEDED_KEY) === '1';

        // The seeded team's id has to sit INSIDE the allocatable T### range.
        //
        // PseudonymisedIds.MAX_TEAMS is 150 (~25 sections × 6 teams — the
        // study's real scale, deliberately far below what the T### format
        // could hold), and TeamManager.syncTeamCounterFromCloud sets the mint
        // counter from a CENSUS of every team in the collection. The seed
        // used T900 to stay "out of the way", so the census set nextTeamNum to
        // 901 and mintTeamId refused everything after it: every "Create Teams"
        // in demo mode reported "Created 0 of 1 teams. The team ID range is
        // full", which dead-ended any class a visitor made.
        //
        // Raising MAX_TEAMS would only move the trap — ANY seed id above the
        // ceiling jams the allocator the same way. T001 is the id the
        // allocator hands out first anyway, so the demo class's single team
        // looks exactly like a real first team and leaves T002…T150 free for
        // the visitor to create.
        var LEGACY_DEMO_TEAM_ID = 'T900';
        if (store.teams[LEGACY_DEMO_TEAM_ID]
            && store.teams[LEGACY_DEMO_TEAM_ID].code === 'MARS-DEMO') {
            // Residue from the old out-of-range seed on a browser that has
            // demoed before: leaving it in the census would re-jam the counter
            // at 901 even though the new seed is in range. Matched on the demo
            // code as well as the id so the delete can only ever drop the demo's own
            // fabricated team.
            delete store.teams[LEGACY_DEMO_TEAM_ID];
        }
        // Eleven sample students and the visitor, already placed in three
        // balanced teams of four (the hub's "Logged-in students" opened on
        // eleven students to place by hand, one dropdown each).
        //
        // Team Demo is the visitor's own team in the student view: the
        // visitor plus Students A, B and C on its roster. A roster of four
        // keeps every role open to the visitor and sizes the team's gates for
        // four, as in class (a roster of one would grey out the Critic, "held
        // with the Recorder in a team of 2", and drop the discussion hold).
        // Its captain is Student A, a sample teammate who never joins: every
        // join gate asks the FIRST student for a team size while a team has
        // neither members nor a captain (app.js, team-manager.js), and a demo
        // visitor should not meet that question. Phoenix and Odyssey have
        // joined, as their work is shown; their ids go on from the one the
        // report in Grading was sent under (REPORT_BY, Student F).
        //
        // And four more who are in no team yet (Students L to O), so "Form
        // teams" can be tried at once: with everyone placed the panel read
        // "0 not in a team yet", and the visitor had to take students off
        // their teams first.
        var nowIso = new Date().toISOString();
        var SAMPLE = 'abcdefghijk'.split('');
        var WAITING = 'lmno'.split('');
        var sampleEmail = function (l) { return 'student' + l + '@classroom.local'; };
        var sampleMember = function (l) {
            return {
                id: 'S' + String(SAMPLE.indexOf(l) + 1).padStart(3, '0'), name: 'Student ' + l.toUpperCase(),
                email: sampleEmail(l), joinedAt: nowIso, role: null
            };
        };
        if (!sampleSeeded && !store.teams.T001) {
            store.teams.T001 = {
                id: 'T001', name: 'Team Demo', code: 'MARS-DEMO', classId: 'C00',
                condition: null, createdAt: nowIso,
                createdBy: DEMO_TEACHER_UID, maxSize: 4, isConfigured: true,
                roster: ['demo@classroom.local'].concat(['a', 'b', 'c'].map(sampleEmail)),
                members: [], captainId: 'demo-student-a',
                isFull: false, isActive: true
            };
        }
        // Named from the app's own list (TeamManager.TEAM_NAMES), as "+ Add
        // Teams" and "Form teams" name new ones: "Team 2" and "Team 3" stood
        // beside a new "Team Apollo".
        [['T002', 'Team Phoenix', 'MARS-DEMO2', ['d', 'e', 'f', 'g']],
         ['T003', 'Team Odyssey', 'MARS-DEMO3', ['h', 'i', 'j', 'k']]].forEach(function (t) {
            if (sampleSeeded || store.teams[t[0]]) return;
            var joined = t[3].map(sampleMember);
            store.teams[t[0]] = {
                id: t[0], name: t[1], code: t[2], classId: 'C00',
                condition: null, createdAt: nowIso,
                createdBy: DEMO_TEACHER_UID, maxSize: 4, isConfigured: true,
                roster: t[3].map(sampleEmail), members: joined, captainId: joined[0].id,
                isFull: true, isActive: true
            };
        });
        if (!store.students) store.students = {};
        SAMPLE.concat(WAITING).map(function (l) {
            return ['demo-student-' + l, 'Student ' + l.toUpperCase(), sampleEmail(l)];
        }).forEach(function (d) {
            if (!sampleSeeded && !store.students[d[0]]) {
                store.students[d[0]] = { uid: d[0], name: d[1], email: d[2], role: 'student' };
            }
            // A student the visitor removed has no record to stamp.
            if (!store.students[d[0]]) return;
            // teacherUids is what makes a student VISIBLE to a teacher:
            // hub.html's MCStudentQuery may only ask two scoped questions —
            // `teacherUids array-contains <me>` and `teacherUids == []` — and
            // the seed answered neither, so the assignment panel showed "No
            // students" and the demo teacher could not put anyone on a team.
            // (The `== []` bucket cannot rescue them here: the stand-in's `==`
            // is a === comparison, and no array is === to the query's own
            // literal.) Stamped with the demo teacher's uid — the demo teacher
            // is who "owns" the fabricated students. Patched on every seed
            // pass so a store written by an older demo build is healed too.
            if (!Array.isArray(store.students[d[0]].teacherUids)
                || store.students[d[0]].teacherUids.indexOf(DEMO_TEACHER_UID) === -1) {
                store.students[d[0]].teacherUids = [DEMO_TEACHER_UID];
            }
        });

        // A report to grade in the sample class. Its Grading tab read "No
        // writing submissions": Team Phoenix handed in
        // station 1 of week 1 (the walk-in cooler) yesterday, the documents a
        // real final submission leaves behind (the student's learning-analytics
        // session, its writing_submission and location_consensus events, the
        // finalised pending submission and the submitted draft), as the
        // Tourism class's Team A report is seeded (js/demo-walkthrough.js
        // writeFinishedReport). The report is the week's fill-in form with the
        // team's entries, so the Grading tab sets it beside the answer key.
        // Never a 'demo_' session id: the analytics views leave those out.
        // Seeded once; grading it is the visitor's.
        if (!store.events) store.events = {};
        var REPORT_EVENT = 'evt_open_hvac_t002_loc0';
        if (!sampleSeeded && !store.events[REPORT_EVENT]) {
            var reportAtMs = Math.floor((Date.now() - 24 * 60 * 60 * 1000) / 60000) * 60000;
            var reportAt = new Date(reportAtMs).toISOString();
            var dateLine = new Date(reportAtMs).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
            var reportText = [
                'WALK-IN COOLER INSPECTION REPORT',
                '',
                'Date: ' + dateLine,
                'Technician(s): Team Phoenix',
                "Client: Athena's Kitchen Restaurant",
                'Equipment: Walk-in Cooler',
                '',
                'TEMPERATURE CHECK:',
                'Target temperature: 2-4°C',
                'Actual temperature: 6°C',
                'Temperature status: [ ] Normal  [ ] Warning  [X] Critical',
                '',
                'EVAPORATOR INSPECTION:',
                'Coil condition: covered in ice',
                'Ice buildup: [ ] None  [ ] Light  [X] Moderate  [ ] Heavy',
                'Fan operation: reduced, the fan runs slowly',
                'Fan speed: [ ] Normal  [X] Reduced  [ ] Not running',
                '',
                'DOOR SEAL INSPECTION:',
                'Gasket condition: cracked',
                'Location of wear: bottom of the door',
                'Air leakage detected: [X] Yes  [ ] No',
                '',
                'OTHER OBSERVATIONS:',
                'The door is propped open during deliveries, so warm air gets in.',
                'The last defrost cycle ran for only 8 minutes instead of 25.',
                '',
                'PRELIMINARY DIAGNOSIS:',
                'The cooler is not maintaining target temperature because:',
                '1. ice on the evaporator coils blocks the airflow',
                '2. the cracked door gasket lets warm air in',
                '',
                'IMMEDIATE ACTIONS REQUIRED:',
                '[X] Manual defrost needed',
                '[X] Door gasket replacement',
                '[ ] Further investigation of compressor',
                '[X] Other: tell the manager to keep the door closed',
                '',
                'NEXT STEPS:',
                'Proceed to condenser unit inspection: [X] Yes'
            ].join('\n');
            var reportWords = reportText.trim().split(/\s+/).filter(Boolean).length;
            var REPORT_SCENARIO = 'hvac-refrigeration-01';
            var REPORT_PENDING = 'T002__' + REPORT_SCENARIO + '__loc0';
            var REPORT_SESSION = 'sess_open_T002_3';
            var REPORT_BY = 'S006';
            if (!store.sessions) store.sessions = {};
            store.sessions[REPORT_SESSION] = {
                sessionId: REPORT_SESSION, participantId: REPORT_BY,
                startTime: new Date(reportAtMs - 40 * 60000).toISOString(),
                endTime: new Date(reportAtMs + 10 * 60000).toISOString(),
                teamName: 'Team Phoenix', role: 'recorder',
                scenarioId: REPORT_SCENARIO, specialization: 'hvac-refrigeration',
                classCode: null, className: DEMO_CLASS_NAME, teamId: 'T002', classId: 'C00',
                teacherUid: DEMO_TEACHER_UID, condition: 'not_assigned', weekNumber: 1,
                currentLocationIndex: 1,
                lastActivityAt: new Date(reportAtMs + 10 * 60000).toISOString(),
                userId: null, savedAt: reportAt
            };
            var envelope = function (id, type, data) {
                return {
                    eventId: id, sessionId: REPORT_SESSION, participantId: REPORT_BY,
                    teacherUid: DEMO_TEACHER_UID, classSessionId: null, teamId: 'T002',
                    eventType: type, timestamp: reportAt, data: data, userId: null, savedAt: reportAt
                };
            };
            store.events[REPORT_EVENT] = envelope(REPORT_EVENT, 'writing_submission', {
                locationIndex: 0, responseText: reportText, responseLength: reportText.length,
                wordCount: reportWords, timeSpentSeconds: 480,
                pendingSubmissionId: REPORT_PENDING, finalizedVia: 'pending-window',
                recorderStudentId: REPORT_BY, teamId: 'T002', userText: reportText
            });
            store.events[REPORT_EVENT + '_consensus'] = envelope(REPORT_EVENT + '_consensus', 'location_consensus',
                { locationIndex: 0, consensus_reached: true, timestamp: reportAt });
            // The help its form came with in week 1, logged when the form opened:
            // Analytics names it beside the report.
            store.events[REPORT_EVENT + '_help'] = Object.assign(
                envelope(REPORT_EVENT + '_help', 'scaffolding_selection', { level: 'high', locationIndex: 0 }),
                { timestamp: new Date(reportAtMs - 30000 - 480 * 1000).toISOString() });
            // The app's own check of the report, which the Grading tab turns
            // into the suggested grade. The numbers are what
            // cases-framework.js gives for the text above.
            store.events[REPORT_EVENT + '_check'] = envelope(REPORT_EVENT + '_check', 'cases_info_integration_validation', {
                locationIndex: 0, score: 0.8535714285714285, graded: 'answers', answerMatchVersion: 26,
                factualCorrect: 5, factualTotal: 5, openEarned: 6, openTotal: 7,
                integrationMatched: 2, integrationTotal: 4,
                missingElements: ['narrator', 'critic'].map(function (role) {
                    return { role: role, element: 'key_information' };
                })
            });
            if (!store.pendingSubmissions) store.pendingSubmissions = {};
            store.pendingSubmissions[REPORT_PENDING] = {
                teamId: 'T002', recorderStudentId: REPORT_BY, submittedByRole: 'recorder',
                scenarioId: REPORT_SCENARIO, locationIndex: 0,
                responseText: reportText, userText: reportText, wordCount: reportWords,
                timeSpentSec: 480, vocabUsed: ['evaporator coils', 'defrost cycle', 'door gasket'],
                recordedAt: new Date(reportAtMs - 30000).toISOString(), pendingUntilMs: reportAtMs,
                status: 'final', version: 1, finalizedAt: reportAt, finalizedBy: REPORT_BY
            };
            if (!store.teamDrafts) store.teamDrafts = {};
            store.teamDrafts[REPORT_PENDING] = {
                teamId: 'T002', scenarioId: REPORT_SCENARIO, locationIndex: 0, text: reportText,
                role: 'recorder', updatedAt: reportAtMs - 30000, submitted: true,
                wordCount: reportWords, integrationScore: null, submittedByRole: 'recorder',
                submittedAt: reportAtMs - 30000
            };
        }
        localStorage.setItem('__fakefs', JSON.stringify(store));
        if (ownNamespace) localStorage.setItem(SAMPLE_SEEDED_KEY, '1');

        // The TEACHER half of the demo had nothing to show. The seed
        // above gives the student app a team to join, but the hub reads its
        // class list from localStorage 'marsvet-classes', which no demo ever
        // wrote — so a visitor exploring the teacher view opened "My Classes"
        // to an empty panel and could not reach the roster, session or
        // grading tools that hang off a selected class. The demo demonstrated
        // half a product.
        //
        // One class, matching the seeded team's classId so the two views
        // describe the same thing rather than two disconnected fictions.
        //
        // Stamped with the demo teacher's uid on purpose: the owner marker
        // means a REAL teacher signing in on the same browser drops a cache
        // claimed by the demo, and firebase-config's demo sweep names the class
        // keys explicitly (they are preserved by the ordinary handover
        // sweep). Two independent layers, because leaving a fake class in a
        // real teacher's hub would be a worse bug than the empty panel.
        //
        // Seeded once. In the demo's own storage namespace the list can
        // already hold the walkthrough's class at work, which demo.html adds
        // for the open demo's teacher entry before the hub loads: the sample
        // class then joins it, at the top, and the marker keeps a class the
        // visitor has deleted from coming back. A tab on the shared storage
        // (no namespace) never adds to a list it finds: that list may be a
        // real teacher's.
        var ownStorage = typeof window !== 'undefined' && !!(window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.isolated);
        var classesRaw = localStorage.getItem('marsvet-classes');
        if (!classesRaw || (ownStorage && localStorage.getItem('marsvet-demo-sample-class') !== '1')) {
            var classList = [];
            try { classList = JSON.parse(classesRaw || '[]') || []; } catch (e) { classList = []; }
            if (!Array.isArray(classList)) classList = [];
            if (!classList.some(function (c) { return c && c.id === 'C00'; })) {
                classList.unshift({
                    id: 'C00',
                    specId: 'C00',
                    // One pattern for both sample classes, the sector in full
                    // ("Demo · Tourism & Hospitality" is the other, from
                    // js/demo-walkthrough.js seedOpen). `track` names the
                    // sector outright, so the hub never has to guess it from
                    // the name (mcV2InferTrack) to group the scenario list.
                    name: DEMO_CLASS_NAME,
                    track: 'hvac',
                    week: 1,
                    deliberationSeconds: 10,
                    ownerUid: DEMO_TEACHER_UID,
                    students: SAMPLE.concat(WAITING).map(function (l) {
                        return { name: 'Student ' + l.toUpperCase(), email: sampleEmail(l) };
                    })
                });
                localStorage.setItem('marsvet-classes', JSON.stringify(classList));
                localStorage.setItem('marsvet-classes-owner-uid', DEMO_TEACHER_UID);
            }
            localStorage.setItem('marsvet-demo-sample-class', '1');
        }

        // The class record the student app reads (teacherClasses/{uid}): with
        // it, a visitor who enters as a student first finds the class's
        // sector, week and settings, as one who entered as a teacher first
        // does (the hub writes the record then). The whole list the demo
        // holds goes in, because the hub adopts the cloud list whenever one
        // exists; demo.html adds the class at work if it joins later.
        if (ownStorage) {
            if (!store.teacherClasses) store.teacherClasses = {};
            if (!store.teacherClasses[DEMO_TEACHER_UID]) {
                var listNow = [];
                try { listNow = JSON.parse(localStorage.getItem('marsvet-classes') || '[]') || []; } catch (e) { listNow = []; }
                store.teacherClasses[DEMO_TEACHER_UID] = {
                    classes: listNow, ownerUid: DEMO_TEACHER_UID, updatedAt: new Date().toISOString()
                };
                localStorage.setItem('__fakefs', JSON.stringify(store));
            }
        }

        // No research arm anywhere in the open demo: no condition pin, no
        // team condition, none on the class record. With an arm, the class's
        // Information, Deliberation time and Leaderboard scoring were locked
        // ("Set by the research condition above"), so a visitor could not try
        // them. The research controls themselves sit behind the hub's research
        // mode. A visitor who assigns a condition there gets the ordinary pin,
        // which the demo residue sweep (firebase-config.js) still names.

        // The leaderboard's sample (js/leaderboard-system.js generateMockTeams
        // reads it in a demonstration tab): the two sample classes' teams,
        // with fixed figures for the lessons they have finished, so the board
        // shows the teams of a hub that holds these, not invented teams in no class
        // ("Frost Force"). The Tourism class is in week 4, so its teams finished
        // weeks 1 to 3; in the HVAC class Team Demo and Team Odyssey finished
        // week 1 yesterday, and Team Phoenix has a station still to finish
        // (its first report waits in Grading). Team C shares little and reads
        // "Warning"; the others are well. Per lesson, oldest first: words
        // written, turn balance (0-1), information shared, consensus, hints,
        // seconds to the first input, professional vocabulary ratio, days ago.
        if (typeof window !== 'undefined' && window) {
            var run = function (w, b, s, c, h, t, v, d) {
                return { wordCount: w, turnBalance: b, infoSharingEvents: s, consensusReached: c,
                    hintsUsed: h, timeToFirstInputSec: t, professionalVocabRatio: v, daysAgo: d };
            };
            window.MARSVET_DEMO_LEADERBOARD = { teams: [
                { teamId: 'demo-team-A', teamName: 'Team A', sessions: [
                    run(90, 0.84, 4, true, 2, 60, 0.18, 21), run(100, 0.88, 5, true, 1, 45, 0.22, 14), run(120, 0.92, 6, true, 1, 35, 0.26, 7)] },
                { teamId: 'demo-team-B', teamName: 'Team B', sessions: [
                    run(80, 0.76, 4, true, 3, 75, 0.15, 21), run(90, 0.78, 4, true, 2, 60, 0.17, 14), run(95, 0.8, 5, true, 2, 50, 0.2, 7)] },
                { teamId: 'demo-team-C', teamName: 'Team C', sessions: [
                    run(95, 0.8, 3, false, 3, 90, 0.14, 21), run(100, 0.8, 3, false, 4, 95, 0.13, 14), run(100, 0.76, 2, false, 5, 110, 0.12, 7)] },
                { teamId: 'demo-team-D', teamName: 'Team D', sessions: [
                    run(100, 0.82, 5, true, 2, 55, 0.2, 21), run(105, 0.84, 5, true, 1, 50, 0.21, 14), run(110, 0.86, 6, true, 1, 40, 0.24, 7)] },
                { teamId: 'T001', teamName: 'Team Demo', sessions: [run(90, 0.84, 5, true, 1, 50, 0.2, 1)] },
                { teamId: 'T003', teamName: 'Team Odyssey', sessions: [run(70, 0.78, 4, true, 3, 80, 0.15, 1)] }
            ] };
        }
    } catch (e) { /* seeding is best-effort */ }
    }
})();
