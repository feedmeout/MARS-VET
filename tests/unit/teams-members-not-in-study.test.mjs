/**
 * The research export's teams table says how many of a team's members are
 * not in the study.
 *
 * A signed-in student who declines or withdraws stays in their team and its
 * lesson (decided 18 Dec 2026), and their device sends nothing that records
 * them. They have no rows of their own in the export: their device writes
 * no sessions, events or questionnaires, and the students table is not
 * exported. But team measures that count every member (turn balance, team
 * size) read them as silent. The teams table now carries
 * membersNotInStudy, a count, so the analysis can account for it. It is
 * filled for the admin (the only reader of the consent records besides the
 * student) and null for anyone else. No address or account id is exported.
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
const read = (rel) => readFileSync(resolve(here, '..', '..', rel), 'utf8');

const TEAMS = {
    T001: { name: 'Falcons', classId: 'C01', maxSize: 4, members: [
        { id: 'S001', email: 'a@school.test' }, { id: 'S002', email: 'B@School.test ' },
        { id: 'S003', email: 'c@school.test' }, { id: 'S004', email: 'd@school.test' }] },
    T002: { name: 'Owls', classId: 'C01', maxSize: 4, members: [{ id: 'S005', email: 'e@school.test' }] },
};
const CONSENT = { u2: { status: 'declined' }, u4: { status: 'withdrawn' }, u9: { status: 'declined' } };
const STUDENTS = { u2: { email: 'b@school.test' }, u4: { email: 'd@school.test' }, u9: { email: 'z@other.test' } };

function exporter({ isAdmin, consentReadable = true, fails = {} }) {
    const ctx = {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/pseudonymised-ids.js'), ctx);
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(read('ar-app/analytics/research-analytics-export.js'), ctx);
    ctx.window.FirebaseService = { resolveTeacherScope: async () => ({ uid: 'reader', isAdmin }) };
    const asDocs = (map) => Object.entries(map).map(([id, d]) => ({ id, exists: true, data: () => d }));
    const queries = [];
    const db = {
        collection: (name) => ({
            get: async () => {
                if (name === 'teams') return { docs: asDocs(TEAMS) };
                throw Object.assign(new Error('no'), { code: 'permission-denied' });
            },
            where: (field, op, value) => ({
                get: async () => {
                    queries.push([name, field, op, JSON.stringify(value)]);
                    if (name !== 'consentRecords' || !consentReadable) throw Object.assign(new Error('no'), { code: 'permission-denied' });
                    return { docs: asDocs(CONSENT).filter((d) => value.indexOf(d.data().status) !== -1) };
                },
            }),
            doc: (id) => ({
                get: async () => {
                    if (fails[id]) throw Object.assign(new Error('no'), { code: fails[id] });
                    return name === 'students' && STUDENTS[id]
                        ? { exists: true, data: () => STUDENTS[id] } : { exists: false, data: () => undefined };
                },
            }),
        }),
    };
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = db;
    return { ex, queries };
}

test('for the admin, each team says how many of its members declined or withdrew', async () => {
    const { ex, queries } = exporter({ isAdmin: true });
    const teams = await ex.getTeams();
    const by = Object.fromEntries(teams.map((t) => [t.id, t]));
    assert.equal(by.T001.membersNotInStudy, 2, 'one declined, one withdrew; addresses compared without case or spaces');
    assert.equal(by.T002.membersNotInStudy, 0);
    assert.equal(by.T001.memberCount, 4, 'the team size is unchanged');
    assert.deepEqual(queries.find((q) => q[0] === 'consentRecords'), ['consentRecords', 'status', 'in', '["declined","withdrawn"]']);
});

test('no address or account id reaches the table', async () => {
    const { ex } = exporter({ isAdmin: true });
    const text = JSON.stringify(await ex.getTeams());
    assert.ok(!/@/.test(text));
    assert.ok(!/\bu[249]\b/.test(text));
});

test('for a teacher the column is empty, and nothing is asked of the consent records', async () => {
    const { ex, queries } = exporter({ isAdmin: false });
    const teams = await ex.getTeams();
    assert.ok(teams.every((t) => t.membersNotInStudy === null));
    assert.equal(queries.filter((q) => q[0] === 'consentRecords').length, 0);
});

test('records the admin cannot read leave the column empty and are reported', async () => {
    const { ex } = exporter({ isAdmin: true, consentReadable: false });
    const teams = await ex.getTeams();
    assert.ok(teams.every((t) => t.membersNotInStudy === null));
    assert.ok(ex._readErrors.has('consentRecords'));
});

test('a connection that drops while the addresses are read is reported, in place of a lower count', async () => {
    const { ex } = exporter({ isAdmin: true, fails: { u4: 'unavailable' } });
    const teams = await ex.getTeams();
    assert.ok(teams.every((t) => t.membersNotInStudy === null));
    assert.ok(ex._readErrors.has('consentRecords'), 'which stops the export');
    // One record that is refused leaves the rest of the count.
    const refused = exporter({ isAdmin: true, fails: { u4: 'permission-denied' } });
    assert.equal((await refused.ex.getTeams()).find((t) => t.id === 'T001').membersNotInStudy, 1);
    assert.equal(refused.ex._readErrors.size, 0);
});
