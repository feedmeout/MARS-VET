/**
 * Two teachers, or two schools, never share a research code after the live
 * data was cleared.
 *
 * A browser remembers the code of its teacher (TCH#) and of their school
 * (SCH#). The wipe clears the shared registry of codes but no browser, and it
 * keeps the owner's account: at the next start the hub used the remembered
 * code without reserving it, and the next teacher was given the same one.
 * teacher_id and school_id of the analysis file then named two at once.
 *
 * Fails against the unmodified tree: 2 of 3 (the third holds either way).
 * Passes with the fix: 3 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

const IDS = repoSource('ar-app/js/pseudonymised-ids.js');

/** The shared registry: documents by path, read alone or in a transaction. */
function registry() {
    const docs = new Map();
    const snap = (path) => ({ exists: docs.has(path), data: () => docs.get(path) });
    return {
        docs, offline: false,
        collection(c) { return { doc: (id) => ({ path: `${c}/${id}`,
            get: async () => { if (this.offline) throw new Error('client is offline'); return snap(`${c}/${id}`); } }) }; },
        async runTransaction(fn) { return fn({ get: async (ref) => snap(ref.path), set: (ref, d) => docs.set(ref.path, d) }); }
    };
}

function browser(db) {
    const store = new Map();
    const ctx = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
        console: { log() {}, warn() {}, error() {} }, document: { addEventListener() {} }, setTimeout: () => 0, clearTimeout() {}, db };
    ctx.window = ctx;
    vm.runInContext(IDS, vm.createContext(ctx));
    return ctx.window.PseudonymisedIds;
}

test('the owner, whose account a wipe keeps, and a new teacher get two codes', async () => {
    const db = registry();
    const owner = browser(db);
    assert.equal(await owner.ensureTeacherId('owner'), 'TCH1');
    db.docs.clear();
    const after = await owner.ensureTeacherId('owner');
    assert.notEqual(await browser(db).ensureTeacherId('teacher'), after);
});

test('two schools get two codes', async () => {
    const db = registry();
    const used = browser(db);
    assert.equal(await used.ensureSchoolId('1ο ΕΠΑΛ Αθηνών'), 'SCH1');
    db.docs.clear();
    const after = await used.ensureSchoolId('1ο ΕΠΑΛ Αθηνών');
    assert.notEqual(await browser(db).ensureSchoolId('EPAL Chania'), after);
    assert.equal(await browser(db).ensureSchoolId('1ο επαλ αθηνων'), after, 'a colleague of the first school gets its code');
});

test('without a wipe the browser keeps its codes, offline too', async () => {
    const db = registry();
    const b = browser(db);
    await browser(db).ensureTeacherId('other');
    assert.equal(await b.ensureTeacherId('me'), 'TCH2');
    await b.ensureSchoolId('EPAL Chania');
    for (const offline of [false, true]) {
        db.offline = offline;
        assert.equal(await b.ensureTeacherId('me'), 'TCH2');
        assert.equal(await b.ensureSchoolId('EPAL Chania'), 'SCH1');
    }
});
