/**
 * fake-firebase.js — in-page Firebase compat stub for e2e tests.
 *
 * Served IN PLACE OF ar-app/firebase-config.js via Playwright route
 * interception (the vendored firebase-*-compat.js scripts are kept from
 * loading by the same route set; installFakeFirebase in tests/fixtures.mjs
 * does both, or test.use({ fakeFirebase: true })). Implements just enough of the
 * firebase compat surface for the MARS-VET pages to boot and exercise
 * Firestore reads/writes:
 *
 *   firebase.initializeApp / firebase.apps
 *   firebase.auth(): onAuthStateChanged (delivers a fake ACTIVATED TEACHER,
 *                    or nobody: see startUser below),
 *                    signInAnonymously, signOut, currentUser
 *   firebase.firestore(): collection → doc/get/set/update/delete/add,
 *                    where/orderBy/limit chains, onSnapshot (fires once),
 *                    FieldValue sentinels, FieldPath.documentId()
 *
 * Backing store: localStorage '__fakefs' — a JSON object
 * { [collection]: { [docId]: data } }. localStorage is shared across pages
 * of the same origin in one Playwright context, so the teacher hub (page A)
 * and the student app (page B) see the SAME database — which is exactly the
 * publish → student-visible loop the subjects-registry spec verifies.
 *
 * The store is pre-seeded with teachers/fake-teacher-uid {activated: true}
 * so hub.html's auth gate passes.
 */
(function () {
    'use strict';

    var STORE_KEY = '__fakefs';
    var FAKE_USER = { uid: 'fake-teacher-uid', isAnonymous: false, email: 'teacher@test.local' };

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
    }

    // Replace FieldValue sentinels with concrete values before storing.
    function materialize(value) {
        // The sentinel itself, so the object branch below drops the key and a
        // nested FieldValue.delete() is not stored as {__op:'delete'}.
        if (value === SENTINEL.delete || (value && value.__op === 'delete')) return SENTINEL.delete;
        if (value === SENTINEL.serverTimestamp) return new Date().toISOString();
        if (value && value.__op === 'serverTimestamp') return new Date().toISOString();
        if (Array.isArray(value)) return value.map(materialize);
        if (value && typeof value === 'object') {
            if (value.__op === 'arrayUnion') return value.elements.slice();
            if (value.__op === 'increment') return value.operand;
            var out = {};
            Object.keys(value).forEach(function (k) {
                var v = materialize(value[k]);
                if (v !== SENTINEL.delete) out[k] = v;
            });
            return out;
        }
        return value;
    }

    // set(…, {merge: true}) as Firestore applies it: a nested map merges into
    // the stored one key by key, at any depth, FieldValue.delete() removing
    // just that key; an empty map, an array or any other value replaces.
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
                base[k] = materialize(incoming);
            }
        });
        return base;
    }

    function docSnapshot(collection, id, data) {
        return {
            id: id,
            exists: data !== undefined,
            data: function () { return data === undefined ? undefined : JSON.parse(JSON.stringify(data)); },
            get: function (field) { return data ? data[field] : undefined; },
            ref: docRef(collection, id)
        };
    }

    function querySnapshot(docs) {
        return {
            empty: docs.length === 0,
            size: docs.length,
            docs: docs,
            forEach: function (cb) { docs.forEach(cb); }
        };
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
            get: function () {
                var store = readStore();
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
                return Promise.resolve(querySnapshot(docs));
            },
            onSnapshot: function (cbOrObserver, errCb, errCb2) {
                // onSnapshot(options, next, error) too, as the SDK takes it.
                if (cbOrObserver && typeof cbOrObserver === 'object' && typeof cbOrObserver.next !== 'function' && errCb) {
                    cbOrObserver = errCb;
                    errCb = errCb2;
                }
                var cb = typeof cbOrObserver === 'function' ? cbOrObserver
                    : (cbOrObserver && cbOrObserver.next) || function () {};
                var self = this;
                setTimeout(function () {
                    self.get().then(cb).catch(errCb || function () {});
                }, 0);
                return function () {};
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
                store[collection][id] = Object.assign({}, store[collection][id], materialize(data));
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
            onSnapshot: function (cbOrObserver, errCb, errCb2) {
                // onSnapshot(options, next, error) too, as the SDK takes it.
                if (cbOrObserver && typeof cbOrObserver === 'object' && typeof cbOrObserver.next !== 'function' && errCb) {
                    cbOrObserver = errCb;
                    errCb = errCb2;
                }
                var cb = typeof cbOrObserver === 'function' ? cbOrObserver
                    : (cbOrObserver && cbOrObserver.next) || function () {};
                var self = this;
                setTimeout(function () {
                    self.get().then(cb).catch(errCb || function () {});
                }, 0);
                return function () {};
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

    // Who is signed in when the page opens: the activated teacher above, unless
    // the spec set window.__FAKE_FIREBASE_USER before this script ran
    // (installFakeFirebase in tests/fixtures.mjs). null is a device nobody has
    // signed in on, as a student's is until signInAnonymously().
    var startUser = Object.prototype.hasOwnProperty.call(window, '__FAKE_FIREBASE_USER')
        ? window.__FAKE_FIREBASE_USER : FAKE_USER;

    var authListeners = [];
    // As the SDK does: every listener hears each change of user.
    function notifyAuth() {
        authListeners.slice().forEach(function (cb) { cb(authInstance.currentUser); });
    }
    var authInstance = {
        currentUser: startUser,
        onAuthStateChanged: function (cb) {
            authListeners.push(cb);
            setTimeout(function () { cb(authInstance.currentUser); }, 0);
            return function () {
                var i = authListeners.indexOf(cb);
                if (i !== -1) authListeners.splice(i, 1);
            };
        },
        signInAnonymously: function () {
            // The user already signed in, else a new anonymous one.
            if (!authInstance.currentUser) {
                authInstance.currentUser = { uid: 'fake-anon-uid', isAnonymous: true, email: null };
                setTimeout(notifyAuth, 0);
            }
            return Promise.resolve({ user: authInstance.currentUser });
        },
        signOut: function () {
            if (authInstance.currentUser) {
                authInstance.currentUser = null;
                setTimeout(notifyAuth, 0);
            }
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
                name: 'Test Teacher',
                email: FAKE_USER.email,
                isAdmin: false
            };
            writeStore(store);
        }
    })();

    // The real firebase-config.js asks the RULES whether the user is the
    // designated admin (MARSVET_isDesignatedAdmin reads researchArchive, which
    // only isDesignatedAdmin(), the `admin` custom claim, may). The fake has
    // no rules and no claims, so a spec says what they would answer by
    // putting `designatedAdmin: true` (the claim) on the user.
    window.MARSVET_isDesignatedAdmin = function (db, user) {
        return Promise.resolve(!!(user && !user.isAnonymous && user.designatedAdmin === true));
    };

    window.IS_FIREBASE_CONFIGURED = true;
    window.FIREBASE_CONFIG = { projectId: 'fake-e2e' };
})();
