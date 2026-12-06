/**
 * The pseudonym map must not carry real identities.
 *
 * `pseudonymised_ids` is the one collection whose entire purpose is to link an
 * identity to a pseudonym, so anything identifying stored in it is a reverse
 * lookup table. Two paths put real data there:
 *
 *   1. _syncToFirebase persisted the CALLER's internalId verbatim. The kiosk
 *      pages passed a typed student name; the team / classroom / school /
 *      teacher paths pass whatever internal name they hold. (The finding names
 *      only the student case — the same write path carries the other four.)
 *   2. The local mapping kept that same raw text in localStorage — on kiosk
 *      pages, which are shared devices handling one student after another.
 *
 * The fix is at the write path rather than per call site, so it holds for
 * callers that do not exist yet. The tests load the real module and capture
 * what it would actually send to Firestore.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

// Load pseudonymised-ids.js with a localStorage stub and a fake Firestore that
// records every write instead of performing one.
function loadModule() {
    const store = new Map();
    const writes = [];
    const db = {
        collection: (name) => ({
            doc: (id) => ({
                set: async (data, opts) => { writes.push({ collection: name, id, data, opts }); },
            }),
            get: async () => ({ empty: true, docs: [], forEach() {} }),
            where: () => ({ get: async () => ({ empty: true, docs: [], forEach() {} }) }),
        }),
        runTransaction: async () => null,
    };
    const ctx = {
        window: {
            firebase: { firestore: () => db },
            FirebaseService: { ensureAuth: async () => ({ uid: 'anon' }) },
        },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        console: { log() {}, warn() {}, error() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/js/pseudonymised-ids.js')}\nthis.__m = window.PseudonymisedIds;`, ctx);
    const mod = ctx.__m;
    // Point the module's db accessor at the fake.
    mod._getDb = () => db;
    return { mod, writes, store };
}

const NAME = 'Maria Papadopoulou';

test('opaqueLocalKey turns a typed name into a stable non-name key', () => {
    const { mod } = loadModule();
    const key = mod.opaqueLocalKey(NAME);
    assert.match(key, /^k_[0-9a-f]{8}$/, 'key should be an opaque token');
    assert.ok(!key.toLowerCase().includes('maria'), 'the name must not survive in the key');
    // Stability is what makes T1/T2/T3 join on the same code.
    assert.equal(mod.opaqueLocalKey(NAME), key, 'same input must give the same key');
    assert.equal(mod.opaqueLocalKey('  MARIA PAPADOPOULOU  '), key,
        'trim + case must not change the key');
    assert.notEqual(mod.opaqueLocalKey('Someone Else'), key,
        'different names must give different keys');
});

test('the persisted internalId is the pseudonym, never the caller value', async () => {
    const { mod, writes } = loadModule();
    await mod._syncToFirebase('student', NAME, 'S001');
    assert.equal(writes.length, 1);
    const { collection, data } = writes[0];
    assert.equal(collection, 'pseudonymised_ids');
    assert.equal(data.internalId, 'S001', 'internalId must be the pseudonym');
    assert.equal(data.pseudoId, 'S001');
    const serialised = JSON.stringify(data);
    assert.ok(!/Maria|Papadopoulou/i.test(serialised),
        `the caller's identity leaked into the doc: ${serialised}`);
});

test('the same holds for team / classroom / school / teacher', async () => {
    // The finding names the student path, but one write path serves all five
    // entity types — a teacher internalId can be an email, a school an
    // institution name.
    const { mod, writes } = loadModule();
    await mod._syncToFirebase('teacher', 'head.of.year@school.gr', 'TCH1');
    await mod._syncToFirebase('school', '3o Gymnasio Athinon', 'SCH1');
    const serialised = JSON.stringify(writes.map((w) => w.data));
    assert.ok(!serialised.includes('@'), `an email reached the map: ${serialised}`);
    assert.ok(!/Gymnasio/i.test(serialised), `a school name reached the map: ${serialised}`);
});

test('free-text lookup stores no name locally', () => {
    const { mod, store } = loadModule();
    const pseudo = mod.getStudentPseudoIdForFreeText(NAME);
    assert.match(pseudo, /^S\d{3}$/, 'should still return a spec-format id');
    const raw = store.get('marsvet_pseudonymised_ids') || '';
    assert.ok(!/Maria|Papadopoulou/i.test(raw),
        `the name was written into localStorage: ${raw}`);
});

test('an existing raw-text mapping is migrated, not re-minted', () => {
    // A kiosk that already surveyed the student at T1 holds a mapping under
    // the raw text. Re-keying without migrating would mint a SECOND pseudonym
    // for them and silently break the T1/T2/T3 join.
    const { mod, store } = loadModule();
    store.set('marsvet_pseudonymised_ids', JSON.stringify({
        students: { [NAME]: 'S007' },
        reverseStudents: { S007: NAME },
        teams: {}, classrooms: {}, schools: {}, teachers: {},
        reverseTeams: {}, nextStudentNum: 8, nextTeamNum: 1,
    }));

    const pseudo = mod.getStudentPseudoIdForFreeText(NAME);
    assert.equal(pseudo, 'S007', 'the student must keep their original pseudonym');

    const after = JSON.parse(store.get('marsvet_pseudonymised_ids'));
    assert.equal(after.students[NAME], undefined, 'the raw-text entry must be deleted');
    assert.equal(after.students[mod.opaqueLocalKey(NAME)], 'S007',
        'the mapping must live under the opaque key');
    assert.ok(!/Maria|Papadopoulou/i.test(JSON.stringify(after)),
        'no trace of the name may remain');
});

test('both kiosk pages route typed names through the opaque path', () => {
    // The fix moved the entry point one level up: both pages now call
    // resolveFreeTextStudentId, which derives the ONE canonical identity and
    // then hands it to getStudentPseudoIdForFreeText. The property the fix exists
    // to protect is unchanged — raw typed text never reaches the local
    // mapping — and is now enforced inside the module rather than repeated on
    // each page.
    for (const page of ['ar-app/paper-survey.html', 'ar-app/research-questionnaire.html']) {
        const src = read(page);
        assert.ok(src.includes('resolveFreeTextStudentId'),
            `${page} must use the free-text entry point`);
        // The old call passed the raw name straight in.
        assert.ok(!/getStudentPseudoId\(\s*(name|rawId)\s*\)/.test(src),
            `${page} still passes raw text to getStudentPseudoId`);
    }
    // And the resolver itself folds before it touches the map. Comments
    // stripped first: the explanatory block between the signature and the
    // call is longer than any sane byte window.
    const mod = read('ar-app/js/pseudonymised-ids.js');
    const modCode = mod.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    // Anchored on the ARGUMENT that carries the identity, not on the arity:
    // The fix added an options argument to both signatures, and pinning the
    // exact parameter list reported a correct fold as a missing one.
    assert.match(modCode, /resolveFreeTextStudentId\(className, name\) \{[\s\S]*?getStudentPseudoIdForFreeText\(canonical, legacy[,)]/,
        'the resolver must still hand the FOLDED canonical value on, never the raw text');
    assert.match(mod, /getStudentPseudoIdForFreeText\(rawText, legacyForms[^)]*\) \{\s*\n\s*const key = this\.opaqueLocalKey\(rawText\);/,
        'and folding must still be the first thing it does');
});

test('reserveStudentId sanitises its internalId through the same guard', () => {
    // The reservation doc is written inside a transaction the fake db above
    // does not drive, so assert on the source of that single write.
    const src = read('ar-app/js/pseudonymised-ids.js');
    assert.ok(!src.includes('internalId: internalId || pseudoId'),
        'the reservation doc must not persist the caller value unchecked');
    assert.match(src, /entityType: 'student',\s*\n\s*internalId: this\._safeInternalId\(/,
        'the reservation doc must route internalId through _safeInternalId');
});

test('the shape guard keeps join-critical tokens and drops the rest', () => {
    // A blanket "always write the pseudonym" broke a real feature: the
    // reservation doc records the device PROVISIONAL id so rows written before
    // the reservation still join to the final S###. That value is a pseudonym
    // plus a random device suffix — not identifying — and must survive.
    const { mod } = loadModule();
    for (const keep of ['S001', 'S001-k3f9x2q', 'T001', 'C01', 'k_1f4a9c22']) {
        assert.equal(mod._safeInternalId(keep, 'S999'), keep, `${keep} should be kept`);
    }
    for (const drop of [NAME, 'head.of.year@school.gr', '3o Gymnasio Athinon', '', null, undefined]) {
        assert.equal(mod._safeInternalId(drop, 'S999'), 'S999',
            `${String(drop)} should collapse to the pseudonym`);
    }
});
