/**
 * events-copy.js — the events a research export has read, kept on this device.
 *
 * A term of three classes is about 59,000 events, and the free plan allows
 * 50,000 document reads a day for every teacher and student together. An
 * export that reads them all on each click uses up the day for everybody, and
 * one term could never be exported: every attempt began at its first event.
 * read() keeps each page as it lands. An interrupted read goes on from there,
 * and a later one reads only what was saved since (savedAt, the server's time).
 *
 * The files must be those of a whole read, to the byte: a file that lacks rows
 * and looks complete is worse than no file. Clients cannot delete an event or
 * change what it says (firestore.rules); a phone that sends one again only
 * moves its savedAt, and the copy takes the newer one. But the erasure script
 * tags, untags, deletes and redacts them. So:
 *
 *   - An event is kept only while a session of the account vouches for it: the
 *     same learner's, and neither of the two tagged. The script takes both, so
 *     a vouching session found tagged or gone drops the whole copy, as does a
 *     kept event that was tagged, or whose sender was redacted, since.
 *   - Any other event is kept by its id alone and read again each time.
 *   - Before a copy is used, the server counts the events up to the last minute
 *     read (count()), a read for every thousand. Another number than the copy's
 *     drops it, and the events are read whole.
 *   - With the line cut, or the day's reads used up, the read fails. It never
 *     answers from the Firestore cache and never with a part.
 *
 * The copy holds pseudonymous research data, so it is one account's. It is in
 * the LA dashboard's event store (FirebaseService._storeRun, `meta`, keys
 * `export|{uid}|…`), which goes at sign-out; a copy of another account, or
 * older than MAX_AGE_MS, goes when a page opens and before each read. The
 * sender's account id is in no table and is not kept. Where nothing can be
 * stored (a private window, a full disk), read() is a plain whole read.
 *
 * A file of its own because the hub's Admin export and the analytics
 * dashboard's exports both read every event, and neither can import the
 * other's code. Loaded after firebase-service.js and erasure-filter.js.
 */
(function (root) {
    'use strict';

    const PAGE = 2000;
    // Only so a runaway cannot hang the browser.
    const HARD_STOP = 500000;
    // Writes that crossed the newest event read.
    const OVERLAP_MS = 60 * 1000;
    // The grace between a tag and the deletion (process-deletion-requests.mjs).
    const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
    const WAIT_MS = 20 * 1000;
    // The most ids one `in` takes.
    const IDS = 30;

    const erasing = (d) => root.MarsErasure.isErasing(d);
    const savedAt = (d) => {
        const t = d.get('savedAt');
        return t && typeof t.toMillis === 'function' ? t.toMillis() : (typeof t === 'number' ? t : NaN);
    };
    // An answer of the server still carries this browser's own writes on their
    // way to it: they have no savedAt yet and may be refused, so an answer that
    // holds one is not kept.
    const waiting = (snap) => !!(snap.metadata && snap.metadata.hasPendingWrites);

    /** `work`, or `otherwise` when it takes longer than WAIT_MS. */
    function within(work, otherwise) {
        let timer = null;
        const late = new Promise((resolve) => { timer = setTimeout(() => resolve(otherwise), WAIT_MS); });
        return Promise.race([work, late]).finally(() => clearTimeout(timer));
    }

    /** One transaction on the store; false when it did not happen. */
    function store(fn) {
        const FS = root.FirebaseService;
        if (!FS || typeof FS._storeRun !== 'function') return Promise.resolve(false);
        return within(FS._storeRun('readwrite', (_, meta) => fn(meta)), false);
    }

    function signedIn() {
        try { return (root.firebase.auth().currentUser || {}).uid || null; } catch (e) { return null; }
    }

    /**
     * Every event of the account, in document id order, as a whole read
     * returns them.
     *
     * @param {Object} account
     * @param {string} account.uid      the signed-in account, whose copy it is
     * @param {boolean} account.admin   reads every teacher's events
     * @param {Object} account.events   the query for the account's events
     * @param {Array} account.sessions  the account's session documents, read
     *   from the server before this call, so they are never the newer of the two
     * @returns {Promise<Array>} documents with id, data() and get(field). A
     *   rejection carries `eventsKept: true` when the next read goes on from here.
     */
    async function read(account) {
        await dropOld(account.uid);
        const progress = { kept: false };
        try {
            // Null: the server counts other events than the copy holds, which is gone now.
            const all = await readOnce(account, progress) || await readOnce(account, progress);
            if (!all) throw Object.assign(new Error('The events read are not the number the server has.'), { code: 'data-loss' });
            return all;
        } catch (e) {
            if (progress.kept && e && typeof e === 'object') e.eventsKept = true;
            throw e;
        }
    }

    async function readOnce({ uid, admin, events, sessions }, progress) {
        const copy = await openCopy({ uid, admin, events, sessions }, progress);
        const out = [];
        let cursor = copy ? copy.cursor : null;
        while (!copy || !copy.whole) {
            let q = events.orderBy(root.firebase.firestore.FieldPath.documentId()).limit(PAGE);
            if (cursor) q = q.startAfter(cursor);
            const snap = await q.get({ source: 'server' });
            if (snap.empty) break;
            out.push(...snap.docs);
            if (copy) await copy.page(snap);
            cursor = snap.docs[snap.docs.length - 1];
            if (snap.size < PAGE) break;
            if (out.length >= HARD_STOP) {
                console.warn(`[events-copy] stopped at ${out.length} events — the export is INCOMPLETE. ` +
                    'This is a safety stop, not a real limit.');
                break;
            }
        }
        return copy ? copy.finish(out.length < HARD_STOP) : out;
    }

    /**
     * The copy this device keeps of the account's events, new or as it was
     * left. Null when nothing can be stored, or no event has a savedAt.
     *
     * @returns {Promise<?{whole: boolean, cursor: ?string, page: function, finish: function}>}
     *   `cursor`, the document id the read goes on from; `whole`, nothing is
     *   left to page through; `finish(end)`, all the events, or null when the
     *   server counts another number of them than the copy.
     */
    async function openCopy({ uid, admin, events, sessions }, progress) {
        if (!uid || typeof root.MarsErasure.tagged !== 'function') return null;
        const prefix = `export|${uid}|${admin ? 'all' : 'own'}|`;
        const own = new Map(sessions.filter((d) => !erasing(d)).map((d) => [d.id, d]));

        // One transaction, so the pages are the ones the head counts. With no
        // copy it leaves its stamp: a sign-out deletes that with the store, and
        // the read under way then finds it gone and keeps nothing (keep()).
        let head = null;
        let stamp = `${Date.now()}-${Math.random()}`;
        const born = Date.now();
        const pages = [];
        const opened = await store((meta) => {
            const req = meta.get(prefix + 'head');
            req.onsuccess = () => {
                if (!req.result || !req.result.sessions) {
                    meta.put({ pages: 0, born, stamp }, prefix + 'head');
                    return;
                }
                head = req.result;
                stamp = head.stamp;
                for (let n = 0; n < head.pages; n++) {
                    const page = meta.get(prefix + n);
                    page.onsuccess = () => { pages[n] = page.result; };
                }
            };
        });
        if (!opened) return null;
        progress.kept = !!(head && head.pages);

        // The store keeps a Timestamp's fields and drops its class.
        const Timestamp = root.firebase.firestore.Timestamp;
        const revive = (t) => (Timestamp && t && typeof t.seconds === 'number' && !t.toMillis
            ? new Timestamp(t.seconds, t.nanoseconds) : t);
        const held = new Map();
        for (const { id, data } of pages.flatMap((page) => page || [])) {
            for (const f of ['savedAt', 'timestamp']) if (f in data) data[f] = revive(data[f]);
            held.set(id, { id, data: () => ({ ...data }), get: (f) => data[f] });
        }
        const vouched = (e) => {
            const session = own.get(e.get('sessionId'));
            return !!session && !erasing(e) && session.get('participantId') === e.get('participantId');
        };
        // Asked for each time (few or none): the script tags the events before
        // the sessions, and redacts a teammate's event without any tag.
        const idsOf = async (q) => new Set((await q.get({ source: 'server' })).docs.map((d) => d.id));
        const marked = head ? await idsOf(root.MarsErasure.tagged(events)) : null;
        const redacted = head ? await idsOf(events.where('data.recorderStudentId', '==', 'erased')) : null;
        const stale = head && (pages.filter(Array.isArray).length !== head.pages ||
            head.sessions.some((id) => !own.has(id)) ||
            [...held.values()].some((e) => !vouched(e) || marked.has(e.id) ||
                (redacted.has(e.id) && (e.get('data') || {}).recorderStudentId !== 'erased')));

        // Keep one page (`docs`, or null for none) with the head that counts
        // it, or neither; `next` null drops the copy. When another tab wrote
        // meanwhile its copy stays, and after a sign-out there is none: this
        // read then keeps nothing more.
        let keeping = true;
        const keep = async (docs, next) => {
            if (!keeping || signedIn() !== uid) { keeping = false; return; }
            const mine = `${Date.now()}-${Math.random()}`;
            let written = false;
            const done = await store((meta) => {
                const req = meta.get(prefix + 'head');
                req.onsuccess = () => {
                    const now = req.result;
                    if (!now || now.stamp !== stamp) return;
                    if (docs) {
                        meta.put(docs.map((d) => {
                            const { userId, ...data } = d.data();
                            return { id: d.id, data };
                        }), prefix + (next.pages - 1));
                    }
                    if (!next) for (let n = 0; n < now.pages; n++) meta.delete(prefix + n);
                    meta.put(next ? { ...next, stamp: mine } : { pages: 0, born, stamp: mine }, prefix + 'head');
                    written = true;
                };
            });
            keeping = done && written;
            stamp = mine;
            if (keeping) progress.kept = !!(next && next.pages);
        };

        if (stale) {
            await keep(null, null);
            progress.kept = false;
            head = null;
            held.clear();
        }
        const resumed = !!head;
        const sessionIds = [...own.keys()];
        if (head) {
            head = { ...head, sessions: sessionIds };
        } else {
            // Events saved from here on may sort before the page being read.
            const newest = await events.orderBy('savedAt', 'desc').limit(1).get({ source: 'server' });
            const at = newest.empty ? NaN : savedAt(newest.docs[0]);
            if (!Number.isFinite(at)) return null;
            head = { pages: 0, cursor: null, whole: false, since: at - OVERLAP_MS, born, sessions: sessionIds, left: [] };
        }
        const left = head.left;

        return {
            whole: head.whole,
            cursor: head.cursor,
            page: async (snap) => {
                const docs = snap.docs;
                docs.forEach((d) => held.set(d.id, d));
                if (waiting(snap)) keeping = false;
                head = { ...head, pages: head.pages + 1, cursor: docs[docs.length - 1].id,
                    left: head.left.concat(docs.filter((d) => !vouched(d)).map((d) => d.id)) };
                await keep(docs.filter(vouched), head);
            },
            finish: async (end) => {
                const fresh = [];
                const take = (snap) => {
                    if (waiting(snap)) keeping = false;
                    // New to the copy, or sent again since: the copy's savedAt
                    // is the older one then, and the server would count one
                    // event fewer before `since`.
                    const news = snap.docs.filter((d) => !held.has(d.id) || savedAt(held.get(d.id)) < savedAt(d));
                    fresh.push(...news);
                    for (const d of news) held.set(d.id, d);
                };
                let since = head.since;
                // The events kept by their id alone, as they are now.
                for (let i = 0; i < left.length; i += IDS) {
                    take(await events.where(root.firebase.firestore.FieldPath.documentId(), 'in', left.slice(i, i + IDS))
                        .get({ source: 'server' }));
                }
                // The hub's condition_assigned events have no savedAt; their
                // timestamp is the server's time. The others' is a string,
                // which a range of times never matches.
                for (const field of resumed ? ['savedAt', 'timestamp'] : []) {
                    for (let cursor = null; ;) {
                        let q = events.where(field, '>=', new Date(head.since)).orderBy(field, 'desc').limit(PAGE);
                        if (cursor) q = q.startAfter(cursor);
                        const snap = await q.get({ source: 'server' });
                        const docs = snap.docs;
                        const at = docs.length ? savedAt(docs[0]) - OVERLAP_MS : NaN;
                        if (at > since) since = at;
                        take(snap);
                        if (docs.length < PAGE) break;
                        cursor = docs[docs.length - 1];
                    }
                }
                const all = [...held.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
                if (resumed && end) {
                    const there = await count(uid, admin, since);
                    const here = all.filter((e) => savedAt(e) < since).length;
                    if (there !== null && there !== here) {
                        console.warn(`[events-copy] the copy has ${here} events and the server ${there}: read again`);
                        await keep(null, null);
                        progress.kept = false;
                        return null;
                    }
                }
                const add = fresh.filter(vouched);
                head = { ...head, since, whole: head.whole || end, pages: head.pages + (add.length ? 1 : 0),
                    left: all.filter((e) => !vouched(e)).map((e) => e.id) };
                await keep(add.length ? add : null, head);
                return all;
            },
        };
    }

    /**
     * How many of the account's events saved before `before` the server has.
     * The compat SDK has no count(), so this asks the same REST method the
     * modular one does. Null when it cannot be asked: the copy then rests on
     * the checks above alone.
     */
    async function count(uid, admin, before) {
        const ask = async () => {
            const { firebase } = root;
            const emulator = root.MARSVET_EMULATOR_INFO;
            const host = emulator ? `http://${emulator.fsHost}:${emulator.fsPort}` : 'https://firestore.googleapis.com';
            const headers = { 'Content-Type': 'application/json',
                Authorization: 'Bearer ' + await firebase.auth().currentUser.getIdToken() };
            // Needed once App Check is enforced (docs/APPCHECK.md); no token before it is active.
            try { headers['X-Firebase-AppCheck'] = (await firebase.appCheck().getToken()).token; } catch (e) { /* none */ }
            const is = (fieldPath, op, value) => ({ fieldFilter: { field: { fieldPath }, op, value } });
            const filters = [is('savedAt', 'LESS_THAN', { timestampValue: new Date(before).toISOString() })];
            if (!admin) filters.unshift(is('teacherUid', 'EQUAL', { stringValue: uid }));
            const answer = await fetch(`${host}/v1/projects/${firebase.app().options.projectId}/databases/(default)/documents:runAggregationQuery`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ structuredAggregationQuery: {
                    structuredQuery: {
                        from: [{ collectionId: 'events' }],
                        where: { compositeFilter: { op: 'AND', filters } },
                        // The order of the composite index the delta uses.
                        orderBy: [{ field: { fieldPath: 'savedAt' }, direction: 'DESCENDING' }],
                    },
                    aggregations: [{ alias: 'n', count: {} }],
                } }),
            });
            const [{ result }] = await answer.json();
            const n = Number(result.aggregateFields.n.integerValue);
            return Number.isInteger(n) ? n : null;
        };
        const n = await within(ask().catch(() => null), null);
        if (n === null) console.warn('[events-copy] the server did not count the events');
        return n;
    }

    /**
     * Delete the copies past their age and those of any account but `uid`
     * (undefined: it is not known who is signed in, so by age alone). A copy
     * from the future is one made under a wrong clock. Never throws.
     */
    async function dropOld(uid) {
        try {
            await store((meta) => {
                const keys = meta.getAllKeys();
                keys.onsuccess = () => keys.result.filter((k) => /^export\|.*\|head$/.test(k)).forEach((k) => {
                    const req = meta.get(k);
                    req.onsuccess = () => {
                        const age = Date.now() - (req.result || {}).born;
                        if ((uid === undefined || k.startsWith(`export|${uid}|`)) &&
                            age > -60 * 60 * 1000 && age < MAX_AGE_MS) return;
                        const prefix = k.slice(0, -'head'.length);
                        keys.result.filter((p) => String(p).startsWith(prefix)).forEach((p) => meta.delete(p));
                    };
                });
            });
        } catch (e) { /* the next read tries again */ }
    }

    /**
     * Why an export's reads failed, for the words on the page: `limit`, the
     * day's reads are used up; `line`, the server did not answer, which is how
     * the SDK reports most of those too; `kept`, the next export goes on from
     * where this one stopped.
     * @param {Array} errors
     */
    function why(errors) {
        const list = (errors || []).filter(Boolean);
        const limit = list.some((e) => e.code === 'resource-exhausted');
        return { limit, line: !limit && list.some((e) => e.code === 'unavailable'), kept: list.some((e) => e.eventsKept === true) };
    }

    root.MARSVET_EventsCopy = { read, dropOld, why };

    // When a page opens: once it is known who is signed in, nobody else's copy
    // stays, whichever way the last account left.
    (async () => {
        const FS = root.FirebaseService;
        if (!FS) return;
        await FS._initPromise;
        if (FS._authReady) await FS._authReady;
        await dropOld(FS._authReady && FS.auth ? (FS.auth.currentUser || {}).uid || null : undefined);
    })().catch(() => { /* the next read tries again */ });
})(typeof window !== 'undefined' ? window : globalThis);
