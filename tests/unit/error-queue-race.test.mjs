/**
 * The offline error queue dropped reports and duplicated them.
 *
 * DROP. flushOfflineQueue read the queue, started the uploads, and then wrote
 * its own leftovers straight over the key:
 *
 *     const remaining = [];
 *     Promise.all(queue.map(p => db.collection('client_errors').add(p)
 *         .catch(() => { remaining.push(p); })
 *     )).then(() => {
 *         localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
 *     });
 *
 * `queue` was read BEFORE the uploads, so any error buffered while they were
 * in flight was overwritten and lost. The window is a full network round-trip
 * per payload — and it is exactly when new errors are most likely, because the
 * app is already failing.
 *
 * DUPLICATE. Nothing stopped two flushes overlapping. The `online` listener
 * and the 4s install timer can both fire, and `online` fires again on every
 * reconnect of a flaky classroom network. Two concurrent flushes read the same
 * queue and each upload every payload in it.
 *
 * The fakes below enforce the real constraints: localStorage is shared mutable
 * state, and `add()` resolves on a later turn so the race window genuinely
 * exists rather than being simulated.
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
const SRC = readFileSync(resolve(repo, 'ar-app/js/error-reporting.js'), 'utf8');
const QUEUE_KEY = 'marsvet_error_queue';

const tick = () => new Promise((r) => setImmediate(r));

/**
 * The real module, with consent granted and a controllable Firestore.
 *
 * @param addBehaviour  how `add()` settles: 'ok' | 'fail' | a function
 */
function realm({ add } = {}) {
    const store = new Map();
    const calls = { added: [], resolvers: [] };

    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };

    const firestore = () => ({
        collection: () => ({
            add: (payload) => {
                calls.added.push(payload);
                if (typeof add === 'function') return add(payload, calls);
                if (add === 'fail') return Promise.reject(new Error('denied'));
                // Resolve on a LATER turn: the race window is the point.
                return new Promise((res) => calls.resolvers.push(() => res({ id: 'x' })));
            },
        }),
    });

    const ctx = {
        console: { warn() {}, error() {}, log() {} },
        localStorage,
        setTimeout: () => 0,
        clearTimeout: () => {},
        Promise, JSON, Object, Array, String, Number, Date, Math, Error,
        navigator: { userAgent: 'test', onLine: true },
    };
    ctx.window = ctx;
    ctx.window.addEventListener = () => {};
    ctx.window.location = { href: 'https://x/y' };
    // A signed-in page: the rules take a report only from one.
    ctx.firebase = { apps: [{}], firestore, auth: () => ({ currentUser: { uid: 'u1' }, onAuthStateChanged() {} }) };
    // Consent granted, not guest — the two gates the flush checks first.
    // hasConsented() requires dataCollection:true specifically; a
    // `{consented:true}` fixture fails the gate and every assertion below
    // then passes or fails for the wrong reason.
    store.set('marsvet_research_consent',
        JSON.stringify({ dataCollection: true, declined: false, revoked: false }));

    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);

    return {
        calls,
        store,
        flush: () => ctx.window.MarsvetErrorReporting.flush(),
        queue: () => JSON.parse(store.get(QUEUE_KEY) || '[]'),
        setQueue: (arr) => store.set(QUEUE_KEY, JSON.stringify(arr)),
        /** Simulate a new error arriving mid-flight, via the same read-modify-write. */
        bufferDuring: (payload) => {
            const q = JSON.parse(store.get(QUEUE_KEY) || '[]');
            q.push(payload);
            store.set(QUEUE_KEY, JSON.stringify(q));
        },
        settleAll: () => { calls.resolvers.splice(0).forEach((r) => r()); },
    };
}

const err = (msg) => ({ message: msg, stack: 's', url: 'u', userAgent: 'ua', timestamp: msg });

test('an error buffered mid-flush is no longer lost', () => {
    // The drop half. Mid-flush is the moment errors are MOST likely — the app is
    // already failing — and it was the moment the queue was least safe.
    const r = realm();
    r.setQueue([err('a'), err('b')]);
    r.flush();

    r.bufferDuring(err('c'));      // a new error arrives while uploads are in flight
    r.settleAll();

    return tick().then(() => {
        const left = r.queue().map((e) => e.message);
        assert.deepEqual(left, ['c'], 'the uploaded pair is gone; the newcomer survives');
    });
});

test('the OLD blind overwrite really did lose it — demonstrated', () => {
    // The shipped line, run against the same shared store.
    const store = new Map();
    store.set(QUEUE_KEY, JSON.stringify([err('a'), err('b')]));
    const queue = JSON.parse(store.get(QUEUE_KEY));      // read before upload
    const remaining = [];                                 // both uploads succeed
    store.set(QUEUE_KEY, JSON.stringify(                  // a new error arrives
        JSON.parse(store.get(QUEUE_KEY)).concat([err('c')])));
    store.set(QUEUE_KEY, JSON.stringify(remaining));      // the old .then()
    assert.deepEqual(JSON.parse(store.get(QUEUE_KEY)), [], 'error "c" was overwritten');
    assert.equal(queue.length, 2);
});

test('a second flush cannot start while one is in flight', () => {
    // The duplicate half. `online` fires on every reconnect.
    const r = realm();
    r.setQueue([err('a'), err('b')]);
    r.flush();
    r.flush();
    r.flush();
    assert.equal(r.calls.added.length, 2, 'each payload uploaded exactly once');
    r.settleAll();
    return tick();
});

test('flushing is possible again once the first one finishes', () => {
    // A guard that never clears would silently disable error reporting for the
    // rest of the session — worse than the bug.
    const r = realm();
    r.setQueue([err('a')]);
    r.flush();
    r.settleAll();
    return tick().then(() => {
        r.setQueue([err('b')]);
        r.flush();
        assert.deepEqual(r.calls.added.map((e) => e.message), ['a', 'b']);
        r.settleAll();
        return tick();
    });
});

test('a failed upload stays queued', () => {
    const r = realm({ add: 'fail' });
    r.setQueue([err('a'), err('b')]);
    r.flush();
    return tick().then(() => tick()).then(() => {
        assert.deepEqual(r.queue().map((e) => e.message), ['a', 'b'],
            'nothing was sent, so nothing may be removed');
    });
});

test('a partial failure removes only what was sent', () => {
    const r = realm({
        add: (p) => (p.message === 'b'
            ? Promise.reject(new Error('denied'))
            : Promise.resolve({ id: 'x' })),
    });
    r.setQueue([err('a'), err('b'), err('c')]);
    r.flush();
    return tick().then(() => tick()).then(() => {
        assert.deepEqual(r.queue().map((e) => e.message), ['b'],
            'only the rejected report remains');
    });
});

test('two byte-identical errors are two reports, not one', () => {
    // Removal is one-per-sent-payload rather than a filter. Two identical
    // errors in the same millisecond are two real reports, and a filter would
    // drop both when only one had been uploaded.
    const r = realm({
        add: (p, calls) => (calls.added.filter((x) => x.message === p.message).length === 1
            ? Promise.resolve({ id: 'x' })          // first copy uploads
            : Promise.reject(new Error('denied'))), // second fails
    });
    r.setQueue([err('same'), err('same')]);
    r.flush();
    return tick().then(() => tick()).then(() => {
        assert.equal(r.queue().length, 1, 'exactly one copy remains');
    });
});

test('a synchronous add() throw does not wedge the flush forever', () => {
    // The hazard the guard itself introduces. If an exception escapes while
    // flushInFlight is true, error reporting is dead for the rest of the
    // session — worse than the race being fixed. Exercised with an add() that
    // throws SYNCHRONOUSLY, which is what would slip past a .catch().
    let explode = true;
    const r = realm({
        add: () => {
            if (explode) throw new TypeError('broken SDK handle');
            return Promise.resolve({ id: 'x' });
        },
    });
    r.setQueue([err('a')]);
    assert.doesNotThrow(() => r.flush(), 'the throw must not escape the flush');

    // The guard must have been released, so a later flush still works.
    explode = false;
    r.setQueue([err('b')]);
    r.flush();
    return tick().then(() => tick()).then(() => {
        assert.deepEqual(r.queue(), [], 'the second flush ran and cleared the queue');
    });
});

test('the queue stays capped after a flush', () => {
    // bufferOffline trims to QUEUE_MAX; the flush writes the key too, so it
    // must respect the same bound rather than reintroducing unbounded growth.
    assert.match(SRC, /current\.slice\(-QUEUE_MAX\)/);
});

test('consent and guest gates still run before anything else', () => {
    // The buffer's guarantee. The re-entrancy guard must not have moved ahead of it,
    // or a declined student's buffer would start uploading.
    // Brace-matched, not a byte window. The extraction was `SRC.slice(at, at + 2200)`,
    // and the fix added a comment explaining the new decline check — which pushed
    // `if (flushInFlight) return;` out of the window and reported a gate that
    // had not moved as missing. Same class of harness bug as the parse scan in
    // safe-parse-stored.test.mjs, found in the same change.
    const at = SRC.indexOf('function flushOfflineQueue()');
    assert.notEqual(at, -1, 'the flush must still exist');
    let depth = 0, i = SRC.indexOf('{', at);
    const open = i;
    for (; i < SRC.length; i++) {
        if (SRC[i] === '{') depth++;
        else if (SRC[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = SRC.slice(open, i + 1);
    assert.ok(body.length > 200, 'the extracted flush body must not be truncated');
    const guest = body.indexOf('if (isGuestMode()) return;');
    const consent = body.indexOf('if (!hasConsented()) return;');
    const inflight = body.indexOf('if (flushInFlight) return;');
    assert.ok(guest !== -1 && consent !== -1 && inflight !== -1);
    // The decline drop is a gate too, and it must run before the flush
    // is claimed, or a declined student's buffer waits on an in-flight flush.
    const declined = body.indexOf('if (hasDeclinedDataCollection())');
    assert.notEqual(declined, -1, 'the decline drop must be one of the gates');
    assert.ok(declined < inflight, 'the buffer is dropped before the flush is claimed');
    assert.ok(guest < inflight && consent < inflight,
        'consent is checked before the flush is claimed');
});

test('the blind overwrite is gone from the source', () => {
    // Scanned over code only — the fix quotes the old line to explain it.
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.ok(!/setItem\(QUEUE_KEY, JSON\.stringify\(remaining\)\)/.test(code),
        'the overwrite must be gone');
    assert.match(code, /const needle = JSON\.stringify\(payload\);/,
        'and replaced by a re-read and targeted removal');
});
