/**
 * Adopting a final S### from the roster records an identity mapping, so the
 * next lookup does not mint a SECOND, device-local S### for the same student.
 *
 * The roster-rejoin path (app.js: a signed-in student lands on a device with
 * no local identity and adopts the member id their old device published)
 * calls adoptStudentId(finalId). Like the reservation path
 * (_adoptReservedStudentId), it writes the identity entry
 * `students[finalId] = finalId`. getStudentPseudoId(finalId) is called with the
 * live participant id by la-module's getPseudonymisedId and
 * assembleLocationMetrics, and by paper-micro-survey's init; without the entry
 * it would fall through to assignStudentId and mint 'S' + the DEVICE-LOCAL
 * counter. That would be a second research code for one child, colliding with
 * whichever student holds the centrally reserved S001, or a bogus reservation
 * doc that burns the slot for the central allocator.
 *
 * So adoptStudentId's final-id branch writes the identity mapping exactly as
 * _adoptReservedStudentId does, and assignStudentId returns a spec-format S###
 * unchanged, the way it returns a provisional unchanged.
 *
 * adoptStudentId still writes nothing to Firestore (its header explains why),
 * does not bump nextStudentNum, and records the provisional to final crosswalk
 * as before.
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
const PSEUDO = readFileSync(resolve(repo, 'ar-app', 'js', 'pseudonymised-ids.js'), 'utf8');

/**
 * The real module in a realm with a Map-backed localStorage and a fake
 * signed-in Firestore that records every reservation-doc write.
 */
function realm() {
    const store = new Map();
    const writes = [];
    const db = {
        collection: (name) => ({
            doc: (id) => ({ set: async (data) => { writes.push({ path: name + '/' + id, data }); } }),
        }),
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        setTimeout: () => 0, clearTimeout: () => {},
        db,
        firebase: { auth: () => ({ currentUser: { uid: 'u1', isAnonymous: false } }) },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(PSEUDO, ctx);
    const P = ctx.window.PseudonymisedIds;
    const mappings = () => JSON.parse(store.get(P.STORAGE_KEY) || '{}');
    return { P, mappings, writes };
}

const tick = () => new Promise((r) => setImmediate(r));

test('adopting a final id with no provisional leaves the identity mapping', async () => {
    const { P, mappings, writes } = realm();

    assert.equal(P.adoptStudentId('S005'), true, 'setup: the roster id is adopted');
    let m = mappings();
    assert.equal(m.students.S005, 'S005', 'students[final] = final, as the reservation path writes');
    assert.equal(m.reverseStudents.S005, 'S005', 'and the reverse entry beside it');

    assert.equal(P.getStudentPseudoId('S005'), 'S005',
        'the participant id resolves to itself, never to a second code');
    m = mappings();
    assert.equal(m.students.S005, 'S005', 'the mapping is unchanged by the lookup');
    assert.ok(!('S001' in m.reverseStudents), 'no device-local S001 was minted');
    assert.equal(m.nextStudentNum, 1, 'the device-local counter was not consumed');

    await tick();
    assert.deepEqual(writes, [], 'adoptStudentId still writes nothing to Firestore');
});

test('a spec-format S### passes through getStudentPseudoId even with no mapping at all', async () => {
    // Devices that adopted a final id BEFORE the fix hold reservedStudentId
    // with an empty students map; the pass-through is what keeps them whole.
    const { P, mappings, writes } = realm();
    assert.equal(P.getStudentPseudoId('S007'), 'S007');
    const m = mappings();
    assert.equal(Object.keys(m.students || {}).length, 0, 'a pass-through does not write a mapping');
    assert.equal(m.nextStudentNum || 1, 1, 'and does not burn a local number');
    await tick();
    assert.deepEqual(writes, [], 'and syncs no bogus student_S### reservation doc');
});

test('the provisional → final crosswalk is preserved and the final now resolves too', () => {
    const { P, mappings } = realm();
    assert.equal(P.adoptStudentId('S001-k3f9x2q'), true);
    assert.equal(P.adoptStudentId('S005'), true);
    const m = mappings();
    // Exactly what id-crosswalk-export pins, unchanged.
    assert.equal(P.translate('S001-k3f9x2q'), 'S005');
    assert.equal(m.students['S001-k3f9x2q'], 'S005');
    assert.equal(m.reverseStudents.S005, 'S001-k3f9x2q',
        'the reverse entry still names the superseded provisional');
    assert.equal(m.provisionalStudentId, undefined);
    // …plus the identity entry the reservation path always had.
    assert.equal(m.students.S005, 'S005');
    assert.equal(P.getStudentPseudoId('S005'), 'S005');
});

test('assignStudentId returns a final S### before it reaches the device-local counter', () => {
    const at = PSEUDO.indexOf('    assignStudentId(internalId, classroomId, options) {');
    assert.notEqual(at, -1);
    const body = PSEUDO.slice(at, PSEUDO.indexOf("const counterKey = paper ? 'nextPaperNum' : 'nextStudentNum';", at));
    assert.match(body, /if \(this\.STUDENT_ID_REGEX\.test\(internalId\)\) \{\s*\n\s*return internalId;/,
        'the spec-format pass-through must sit ahead of the counter mint');
    // The provisional pass-through it mirrors is still there too.
    assert.match(body, /if \(this\.isProvisionalStudentId\(internalId\)\) \{\s*\n\s*return internalId;/);
});
