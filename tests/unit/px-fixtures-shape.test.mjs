/**
 * Fails against the unmodified tree: 1 of 11.
 * scripts/px-fixtures.mjs builds every document the PX sandbox seeds: the
 * generic teacher slots, their demo students, the Demo class, the simulated
 * teams and their session, and the shapes the simulator writes for those
 * teams' devices. The hub reads them through the same code paths as real
 * documents, so each builder is checked against the writer it stands in for,
 * read from the shipped source rather than restated here:
 *
 *   - teachers/{uid} passes the activation gate and is never an admin;
 *   - students carry exactly the teacher's uid in teacherUids and an email
 *     (what MCStudentQuery and the assignment panel need);
 *   - the Demo class's spec id is one the per-device classroom counter
 *     cannot reach, and its track and scenario exist;
 *   - team docs have createTeam's keys, a non-T### id, a valid code, a full
 *     membership and no PAPER arm;
 *   - the session has startClassSession's keys; events have logEvent's
 *     envelope with an ISO timestamp and a top-level teamId; drafts stay
 *     inside the isValidTeamDraft key lock with a numeric updatedAt.
 *
 * And the anonymity rule: every name is generic and every address is on
 * example.org, so nothing seeded can identify a participant.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readSource, appSource, hubSource, loadMethod } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const fx = await import(pathToFileURL(resolve(repo, 'scripts/px-fixtures.mjs')).href);

const HUB = hubSource();
const TEAMS = read('ar-app/js/team-manager.js');
const LA = read('ar-app/analytics/la-module.js');
const FS = read('ar-app/analytics/firebase-service.js');
const RULES = read('firestore.rules');
const IDS = read('ar-app/js/pseudonymised-ids.js');
const APP = appSource();

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Top-level keys of the object literal that opens at `marker`. */
function literalKeys(src, marker, from = 0) {
    const at = src.indexOf(marker, from);
    assert.notEqual(at, -1, `${marker} moved`);
    let i = src.indexOf('{', at), depth = 0;
    const start = i;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}' && --depth === 0) break;
    }
    const body = stripComments(src.slice(start + 1, i));
    const keys = [];
    let d = 0;
    for (const line of body.split('\n')) {
        if (d === 0) {
            // `key: value` or the shorthand `key,`
            const m = /^\s*([A-Za-z_$][\w$]*)\s*(?::|,?\s*$)/.exec(line);
            if (m) keys.push(m[1]);
        }
        d += (line.match(/[{[(]/g) || []).length - (line.match(/[}\])]/g) || []).length;
    }
    return keys.sort();
}

const s1 = fx.slot(1);
const s25 = fx.slot(25);
const TS = { seconds: 1 };

test('slots are generic: px01 / px01@example.org / "PX Teacher 01", and bounded', () => {
    assert.deepEqual(s1, { n: 1, uid: 'px01', label: 'PX01', email: 'px01@example.org', displayName: 'PX Teacher 01' });
    assert.equal(s25.uid, 'px25');
    assert.equal(fx.slot(99).email, 'px99@example.org');
    for (const bad of [0, 100, 1.5, -1]) assert.throws(() => fx.slot(bad), RangeError);
});

test('teachers/{uid} passes the activation gate and carries no admin or request flag', () => {
    const t = fx.teacherDoc(s1, TS);
    assert.equal(t.activated, true);
    assert.equal(t.px, true);
    assert.equal(t.uid, 'px01');
    assert.equal(t.name, 'PX Teacher 01');
    assert.ok(!('isAdmin' in t) && !('activationRequested' in t));
    // The gates the doc has to pass, as they read today.
    assert.match(HUB, /doc\.data\(\)\.activated !== true/);
    assert.match(RULES, /get\('activated', false\) == true/);
});

test('teacherConditions starts empty, which stops the legacy global pin import', () => {
    assert.deepEqual(fx.teacherConditionsDoc(s1, 'iso'), { assignments: {}, ownerUid: 'px01', updatedAt: 'iso' });
    // The hub skips settings/conditionAssignments once the per-teacher doc has a map.
    assert.match(HUB, /let hydrated = cdoc\.exists \? \(cdoc\.data\(\)\.assignments \|\| null\) : null;/);
    assert.match(HUB, /if \(!hydrated && localEmpty\) \{/);
});

test('eight students, scoped to their teacher by teacherUids, with an email each', () => {
    const st = fx.studentDocs(s1, TS);
    assert.equal(st.length, 8);
    st.forEach((x, i) => {
        assert.equal(x.id, `px01-a${i + 1}`);
        assert.deepEqual(x.data.teacherUids, ['px01'], 'exactly the owner: [] would list them for every teacher');
        assert.equal(x.data.email, `px01.a${i + 1}@example.org`);
        assert.equal(x.data.name, `Student A${i + 1}`);
        assert.deepEqual(Object.keys(x.data).sort(),
            ['createdAt', 'email', 'lastSeen', 'name', 'px', 'role', 'teacherUids', 'uid']);
    });
    // The hub's student query, as it reads today.
    assert.match(HUB, /where\('teacherUids', 'array-contains', uid\)/);
});

test('the Demo class sits on a spec id the device counter cannot mint', () => {
    const c = fx.demoClassEntry(s1);
    assert.deepEqual(c, { name: 'Demo class (Tourism)', week: 4, track: 'tourism', specId: 'C90', ownerUid: 'px01' });
    const max = Number(IDS.match(/MAX_CLASSROOMS:\s*(\d+)/)[1]);
    assert.ok(/^C\d{2}$/.test(c.specId) && Number(c.specId.slice(1)) > max, `C90 must sit above C${max}`);
    assert.match(read('ar-app/js/subjects-registry.js'), /id: 'tourism'/);
    const sc = fx.loadScenario(repo);
    assert.equal(sc.id, 'tourism-04');
    assert.equal(sc.locations.length, 2);
    sc.locations.forEach((l) => assert.ok(l.hotspots.length >= 1 && l.hotspots.every((h) => h.id)));
});

test('teacherClasses keeps the participant\'s classes and holds the Demo class exactly once', () => {
    const mine = { name: 'B2 Tourism', week: 1, track: 'tourism', specId: 'C01', ownerUid: 'px01' };
    const doc = fx.teacherClassesDoc(s1, [mine, fx.demoClassEntry(s1), { name: 'Demo class (Tourism)', week: 2 }], 'iso');
    assert.deepEqual(doc.classes.map((c) => c.name), ['Demo class (Tourism)', 'B2 Tourism']);
    assert.deepEqual(Object.keys(doc).sort(), ['classes', 'ownerUid', 'updatedAt'],
        'the shape saveClasses writes');
    assert.equal(fx.teacherClassesDoc(s1, undefined, 'iso').classes.length, 1);
});

test('simulated teams: createTeam\'s keys, a full membership, no PAPER arm, ids the T### counter ignores', () => {
    const createKeys = literalKeys(TEAMS, 'const team = {');
    for (const letter of fx.SIM_TEAM_LETTERS) {
        const t = fx.simTeamDoc(s1, letter, '2026-05-01T09:00:00.000Z');
        assert.deepEqual(Object.keys(t).filter((k) => k !== 'updatedAt').sort(), createKeys);
        assert.equal(t.id, `px-px01-${letter}`);
        assert.ok(!/^T(\d{3,})$/.test(t.id), 'the team-counter scan only reads T### ids');
        assert.match(t.code, /^MARS-[A-Z0-9]{4}$/);
        assert.ok([...t.code.slice(5)].every((ch) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'.includes(ch)));
        assert.equal(t.name, `Team ${letter}`);
        assert.equal(t.classId, 'C90');
        assert.equal(t.createdBy, 'px01');
        assert.equal(t.condition, null);
        assert.ok(t.members.length >= Math.max(t.maxSize, t.roster.length), 'not-joined stays quiet');
        assert.deepEqual(t.roster, t.members.map((m) => m.email));
        t.members.forEach((m) => {
            assert.deepEqual(Object.keys(m).sort(), ['email', 'id', 'joinedAt', 'name', 'role']);
            assert.match(m.id, /^S9\d{2}$/);
            assert.equal(m.role, null, 'joinTeam writes role: null');
        });
    }
    const codes = new Set();
    for (let n = 1; n <= 99; n++) for (const l of fx.SIM_TEAM_LETTERS) codes.add(fx.simTeamCode(fx.slot(n), l));
    assert.equal(codes.size, 99 * 4, 'codes are unique across slots');
});

test('the Demo session has startClassSession\'s keys and the class entry\'s name and id', () => {
    const fnAt = HUB.indexOf('async function startClassSession(');
    const keys = literalKeys(HUB, 'const session = {', fnAt);
    const doc = fx.demoSessionDoc(s1, 1777777777000, 'MARS-TEST');
    assert.deepEqual(Object.keys(doc).sort(), keys);
    assert.equal(doc.sessionId, 'session_1777777777000');
    assert.equal(doc.className, fx.DEMO_CLASS_NAME);
    assert.equal(doc.classId, fx.DEMO_SPEC_ID);
    assert.equal(doc.teacherId, 'px01');
    assert.equal(doc.state, 'active');
    assert.equal(doc.startTime, new Date(1777777777000).toISOString());
    assert.equal(doc.durationMs, doc.autoLockAfterMinutes * 60000);
    assert.match(HUB, /<option value="90">/, 'the Session tab offers the 90-minute timer the Demo session uses');
    assert.match(fx.sessionCode(() => 0.5), /^MARS-[A-Z0-9]{4}$/);
});

test('events carry logEvent\'s envelope, an ISO timestamp and a top-level teamId', () => {
    const laKeys = literalKeys(LA, 'const event = {', LA.indexOf('logEvent(eventType, data) {'));
    const eventDoc = loadMethod(FS, '_eventDoc', {
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 'ts' } } },
    });
    const writer = { _writerUid: () => 'current', _activeClassTeacherUid: () => 'later' };
    const doc = eventDoc.call(writer, { userId: 'old', teacherUid: null });
    assert.equal(doc.userId, 'current');
    assert.equal(doc.teacherUid, null);
    assert.equal(doc.savedAt, 'ts');
    const sc = fx.loadScenario(repo);
    const e = fx.eventEnvelope({ s: s1, letter: 'C', memberIndex: 2, classSessionId: 'session_1', eventType: 'hotspot_tap',
        data: fx.hotspotTapData(sc, 0, 1, 2, 'recorder', 'AR_ASYM'), atMs: 1777777777000, random: () => 0.25 });
    assert.deepEqual(Object.keys(e).sort(), laKeys.concat(['userId']).sort());
    assert.equal(e.timestamp, '2026-05-03T03:09:37.000Z');
    assert.equal(e.teamId, 'px-px01-C');
    assert.equal(e.teacherUid, 'px01');
    assert.match(e.eventId, /^evt_1777777777000_[a-z0-9]{6}$/);
    assert.ok(!e.sessionId.startsWith('demo_'), 'exports and the LA views drop demo_ sessions');
    assert.equal(e.data.locationKey, `tourism-04::${sc.locations[0].id}`);
    assert.equal(e.data.hotspotId, sc.locations[0].hotspots[1].id);
    assert.deepEqual(Object.keys(fx.locationVisitData(sc, 1, 0)).sort(), ['locationIndex', 'locationName', 'scenarioId', 'timestamp']);
    assert.deepEqual(Object.keys(fx.infoSharingData('critic', 0, 5)).sort(), ['infoId', 'locationIndex', 'method', 'role', 'timestamp']);
});

test('drafts and shares use the device ids and stay inside the rules\' key lock', () => {
    const id = fx.draftId('px-px01-A', 'tourism-04', 1);
    assert.equal(id, 'px-px01-A__tourism-04__loc1');
    assert.match(APP, /return `\$\{team\}__\$\{scen\}__loc\$\{loc\}`;/, 'app.js _teamDraftIdFor');
    const lock = RULES.slice(RULES.indexOf('function isValidTeamDraft() {'));
    const allowed = (lock.slice(lock.indexOf('hasOnly('), lock.indexOf(']')).match(/'([^']+)'/g) || [])
        .map((x) => x.slice(1, -1));
    assert.ok(allowed.includes('teamId') && allowed.includes('updatedAt'), 'read the key lock');
    for (const d of [fx.liveDraftDoc('px-px01-A', 'tourism-04', 0, 'text', 5), fx.submittedDraftDoc('px-px01-A', 'tourism-04', 0, 'two words', 5)]) {
        for (const k of Object.keys(d)) assert.ok(allowed.includes(k), `${k} is outside isValidTeamDraft`);
        assert.equal(typeof d.updatedAt, 'number', 'the rail ignores a non-numeric updatedAt');
    }
    assert.equal(fx.submittedDraftDoc('t', 's', 0, 'two words', 5).wordCount, 2);
    assert.equal(fx.teamShareId('px-px01-A', 'tourism-04', 0), 'px-px01-A__tourism-04__loc0');
    assert.match(APP, /doc\(this\.teamId \+ '__' \+ scenarioId \+ '__loc' \+ locIndex\)/, 'app.js _teamShareDocRef');
});

test('anonymity: every name is generic and every address is on example.org', () => {
    const sc = fx.loadScenario(repo);
    const docs = [
        fx.teacherDoc(s25, TS), ...fx.studentDocs(s25, TS).map((x) => x.data), fx.demoClassEntry(s25),
        ...fx.SIM_TEAM_LETTERS.map((l) => fx.simTeamDoc(s25, l, 'iso')),
        fx.heartbeatDoc({ s: s25, letter: 'B', memberIndex: 1, classCode: 'MARS-TEST', startIso: 'a', nowIso: 'b', locationIndex: 0, scenario: sc }),
    ];
    const strings = [];
    const walk = (v, key) => {
        if (typeof v === 'string') strings.push([key, v]);
        else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
        else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => walk(x, k));
    };
    docs.forEach((d) => walk(d, ''));
    for (const [key, v] of strings) {
        if (v.includes('@')) assert.match(v, /^[a-z0-9.]+@example\.org$/, `${key}: ${v}`);
        if (/name$/i.test(key)) {
            assert.match(v, /^(PX Teacher \d{2}|Student A\d|Sim [A-D]\d|Team [A-D]|Demo class \(Tourism\))$/, `${key}: ${v}`);
        }
    }
    assert.ok(strings.some(([, v]) => v === 'px25.sim.b2@example.org'));
});
