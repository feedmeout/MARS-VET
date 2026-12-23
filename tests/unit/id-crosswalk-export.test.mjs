/**
 * The provisional -> final id crosswalk reaches an export, so earlier rows are not
 * orphaned.
 *
 * A device that is offline, or racing the central reservation, mints a PROVISIONAL id
 * ("S001-k3f9x2q") and writes real rows under it. When the reservation lands the
 * student becomes "S005", and every row written before that moment stays keyed on the
 * provisional. The link between the two lives only in the `pseudonymised_ids`
 * collection; unless it is exported, from the CSVs alone those rows belong to a
 * participant who appears nowhere else.
 *
 * The export is deliberately NARROW. `internalId` is not always a pseudonym: older
 * clients wrote typed NAMES into it (scripts/repair-pseudonym-ids.mjs cleans that up,
 * and may never have been run against the deployed project). Emitting the column
 * unfiltered would put a student's real name into a research export. So only rows
 * whose internalId is a provisional id are emitted, and when the module that can tell
 * the difference is absent, the converter emits NOTHING and does not guess.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, withMV, loadFn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const DE = read('ar-app/analytics/data-export.js');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');
const HUB = hubSource();

/** DataExport in a realm, with PseudonymisedIds present unless told otherwise. */
function realm({ withPseudo = true } = {}) {
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite, parseInt,
        setTimeout: () => 0, clearTimeout: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    if (withPseudo) vm.runInContext(PSEUDO, ctx);
    vm.runInContext(DE, ctx);
    return ctx.window.DataExport;
}

const doc = (over = {}) => ({
    entityType: 'student', pseudoId: 'S005', internalId: 'S001-k3f9x2q',
    assignedAt: '2026-03-02T10:00:00.000Z', ...over,
});

test('a provisional row is emitted, so the two halves can be rejoined', () => {
    const D = realm();
    const csv = D.idCrosswalkToCSV([doc()]);
    const [header, row] = csv.split('\n');
    assert.equal(header, 'pseudo_id,provisional_id,assigned_at');
    assert.match(row, /^S005,S001-k3f9x2q,/);
});

test('a TYPED NAME in internalId is never emitted', () => {
    // The reason the crosswalk export is filtered instead of dumped. A pre-fix doc
    // holds a real name here.
    const D = realm();
    const csv = D.idCrosswalkToCSV([
        doc({ internalId: 'Giannis Papadopoulos' }),
        doc({ internalId: 'anna@school.gr' }),
        doc({ internalId: 'firebase-uid-abc123' }),
    ]);
    assert.equal(csv, 'No id crosswalk data');
    assert.ok(!csv.includes('Giannis'));
    assert.ok(!csv.includes('anna@school.gr'));
});

test('names are DROPPED, not hashed', () => {
    // Hashing would look safe and be useless: a hash of a name joins to
    // nothing, so it would be noise carrying a privacy risk.
    const D = realm();
    const csv = D.idCrosswalkToCSV([doc(), doc({ internalId: 'Maria K.' })]);
    assert.equal(csv.split('\n').length, 2, 'header plus exactly the one real row');
    assert.match(csv, /S001-k3f9x2q/);
});

test('with the pseudonym module absent it emits NOTHING', () => {
    // Fail closed. Without the module there is no way to tell a provisional
    // id from a typed name, and guessing wrong leaks the name.
    const D = realm({ withPseudo: false });
    assert.equal(D.idCrosswalkToCSV([doc()]), 'No id crosswalk data');
});

test('a self-referential row is skipped', () => {
    // A student who never held a provisional has internalId === pseudoId;
    // that row is a tautology, not a crosswalk entry.
    const D = realm();
    assert.equal(D.idCrosswalkToCSV([doc({ internalId: 'S005' })]), 'No id crosswalk data');
});

test('malformed docs do not take the export down', () => {
    const D = realm();
    const csv = D.idCrosswalkToCSV([null, {}, doc(), { pseudoId: 'S006' }, { internalId: 'S002-abc1' }]);
    assert.equal(csv.split('\n').length, 2);
});

test('the JSON bundle carries the same rows', () => {
    const D = realm();
    const rows = D.flattenIdCrosswalk([doc(), doc({ internalId: 'Maria K.' })]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].pseudo_id, 'S005');
    assert.equal(rows[0].provisional_id, 'S001-k3f9x2q');
});

test('and an empty crosswalk is an empty array, not a string', () => {
    const D = realm();
    assert.deepEqual(JSON.parse(JSON.stringify(D.flattenIdCrosswalk([]))), []);
});

test('both hub exports read the crosswalk', () => {
    assert.match(HUB, /async function fetchIdCrosswalk\(db\)/);
    assert.match(HUB, /pseudonymised_ids: fetchIdCrosswalk\(db\)/);
    assert.equal(HUB.split('await readAdminExport(db)').length - 1, 2,
        'both formats use the shared reads');
    assert.match(HUB, /idCrosswalkToCSV\(idCrosswalk\)/, 'the CSV export');
    assert.match(HUB, /bundle\.id_crosswalk = window\.DataExport\.flattenIdCrosswalk/, 'the JSON bundle');
});

test('a denied crosswalk read reaches the export failure check', async () => {
    const fetch = loadFn(HUB, 'fetchIdCrosswalk', {
        adminExportRead: async () => { throw new Error('permission-denied'); },
    });
    await assert.rejects(fetch({}), /permission-denied/);
});

test('the file count in the teacher-facing message is the number downloaded', () => {
    // It said "6 CSV files" and would then download seven — a small lie that
    // makes a teacher think a download failed. Later the export gained the
    // discontinuity register beside the CSVs (Paper 3: "Every export ships a
    // machine-readable register of known dataset discontinuities"), and the
    // message names it too. Rewritten on purpose for the study selector
    // (MV-C-11): with two or more studies the export adds the study overlap
    // list as an eighth CSV, so the count is the length of the list the
    // register is given, never a number typed into the copy.
    assert.match(HUB, /CSV files: \{files\}, plus the register of known dataset discontinuities\./);
    assert.match(HUB, /\.replace\('\{files\}', tables\.length\)/);
    assert.ok(!/— [67] CSV files\./.test(HUB));
});

test('adopting a final id records what it superseded', () => {
    // Without the record, translate(provisional) keeps returning the provisional
    // forever on the device and the two halves never rejoin locally.
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        setTimeout: () => 0, clearTimeout: () => {},
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(PSEUDO, ctx);
    const P = ctx.window.PseudonymisedIds;

    assert.equal(P.adoptStudentId('S001-k3f9x2q'), true, 'provisional first');
    assert.equal(P.translate('S001-k3f9x2q'), 'S001-k3f9x2q');
    assert.equal(P.adoptStudentId('S005'), true, 'then the real reservation arrives');
    assert.equal(P.translate('S001-k3f9x2q'), 'S005',
        'the old rows must now resolve to the student\'s final id');
});

test('…and adopting the same final id twice is stable', () => {
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        setTimeout: () => 0, clearTimeout: () => {},
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(PSEUDO, ctx);
    const P = ctx.window.PseudonymisedIds;
    P.adoptStudentId('S001-k3f9x2q');
    P.adoptStudentId('S005');
    P.adoptStudentId('S005');
    assert.equal(P.translate('S001-k3f9x2q'), 'S005');
    assert.equal(P.translate('S005'), 'S005');
});
