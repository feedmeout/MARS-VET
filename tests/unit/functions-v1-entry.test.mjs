/**
 * Functions/index.js loads against the firebase-functions it declares.
 *
 * functions/package.json pins `firebase-functions: ^6.0.0`. From v6 the root
 * export of `firebase-functions` is the v2 API: `firestore` has
 * onDocumentCreated/onDocumentWritten and no `document()`, `pubsub` has
 * onMessagePublished and no `schedule()`; the v1 builders live under
 * `firebase-functions/v1`. index.js required the root and then called
 * `functions.firestore.document(...)` and `functions.pubsub.schedule(...)`,
 * so the module threw `TypeError: functions.firestore.document is not a
 * function` at load — observed by installing firebase-functions@6 next to a
 * stubbed firebase-admin and requiring the file verbatim. The header's
 * deploy instructions could never have worked.
 *
 * Fixed by requiring `firebase-functions/v1`, which keeps both trigger shapes
 * intact. NOT changed: the functions are still not deployed (a recorded
 * decision — firebase.json has no functions block), the cascade and the
 * pubsub schedule.
 *
 * The load below runs the real file through a fake `require` that models
 * the v6 root shape (no v1 builders) and the v1 entry point (with them), so
 * a return to the root import fails here rather than at deploy time.
 *
 * Fails against the unmodified tree: cases 1, 2 and 3 (3 of 4).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const SRC = read('functions/index.js');

/** Load functions/index.js with firebase-functions@6-shaped modules. */
function load({ touched = [] } = {}) {
    const v2root = {
        firestore: { onDocumentCreated() {}, onDocumentWritten() {} },
        pubsub: { onMessagePublished() {} },
    };
    const builder = {
        firestore: { document: () => ({ onCreate: (h) => h, onUpdate: (h) => h }) },
        pubsub: { schedule: () => ({ onRun: (h) => h }) },
    };
    // functions.runWith(opts) returns the same builder, as firebase-functions/v1 does.
    const v1 = { ...builder, runWith: (opts) => { load.runWith.push(opts); return builder; } };
    const firestore = () => ({ collection: (name) => { touched.push(name); return {}; } });
    firestore.FieldValue = { delete: () => 'DEL', serverTimestamp: () => 'TS' };
    const admin = { initializeApp() {}, firestore };
    const modules = {
        'firebase-functions': v2root,
        'firebase-functions/v1': v1,
        'firebase-admin': admin,
    };
    const fakeRequire = (id) => {
        if (!(id in modules)) throw new Error(`unexpected require('${id}')`);
        return modules[id];
    };
    const module = { exports: {} };
    const fn = new Function('require', 'module', 'exports', 'process', SRC);
    fn(fakeRequire, module, module.exports, { env: {} });
    return module.exports;
}

test('case 1: the module loads under the v6 root export shape', () => {
    assert.doesNotThrow(load, 'firestore.document / pubsub.schedule are v1-only builders');
});

load.runWith = [];

test('case 2: both triggers are exported as functions', () => {
    const m = load();
    assert.equal(typeof m.processDeletionRequest, 'function');
    assert.equal(typeof m.purgeExpiredErasures, 'function');
});

test('case 3: the source requires the v1 entry point', () => {
    assert.match(SRC, /require\('firebase-functions\/v1'\)/);
    assert.ok(!/require\('firebase-functions'\)/.test(SRC),
        'the root export of firebase-functions ^6 has no document()/schedule()');
});

test('case 4: the declared dependency is the major the v1 path was chosen for', () => {
    const pkg = JSON.parse(read('functions/package.json'));
    assert.match(pkg.dependencies['firebase-functions'], /^\^6\./,
        'if the major changes, re-check which entry point carries the v1 builders');
});

test('case 5: erasure starts on an approval, never on a new request', async () => {
    // A request's pseudonym alone proves nothing (S### ids are sequential),
    // so erasing onCreate let one script erase the whole cohort. A new
    // request is only CHECKED: reviewDeletionRequest approves one whose
    // fields prove ownership, and the erasure then runs on that approval.
    assert.equal((SRC.match(/\.onCreate\(/g) || []).length, 1, 'only the review acts on creation');
    const review = SRC.slice(SRC.indexOf('exports.reviewDeletionRequest'));
    const body = review.slice(0, review.indexOf('\n    });\n') + 8);
    assert.match(body, /\.onCreate\(/);
    assert.doesNotMatch(body, /markRequest|markWhere|markUidDoc|purge|delete\(/,
        'the creation trigger reviews; it never marks or erases');
    const touched = [];
    const m = load({ touched });
    const change = (before, after) => ({
        before: { data: () => before },
        after: { data: () => after, ref: { update: async () => { touched.push('update'); } } },
    });
    for (const [before, after] of [
        [{ status: 'pending' }, { status: 'pending' }],
        [{ status: 'pending' }, { status: 'rejected' }],
        [{ status: 'approved' }, { status: 'approved' }],
        [{ status: 'approved' }, { status: 'marked' }],
    ]) {
        await m.processDeletionRequest(change(before, after), { params: { requestId: 'r1' } });
    }
    assert.deepEqual(touched, [], 'only pending -> approved does any work');
});

test('case 6: every trigger caps its instances', () => {
    load.runWith = [];
    load();
    assert.deepEqual(load.runWith.map((o) => typeof o.maxInstances), ['number', 'number', 'number']);
});
