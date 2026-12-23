/**
 * Observer coding for the paper arm, and the school level of the export.
 *
 * Paper 3: "the hub produces a printable station kit with per-role evidence
 * slips, and an observer-coding scheme maps each manual observation to its
 * automatic counterpart, preserving construct equivalence with the digital
 * event stream"; "Research exports and observer-coding entry points sit in a
 * dedicated research-export panel of the same dashboard"; "A multi-level
 * export hierarchy, from school down to student".
 *
 *   - js/observer-codes.js defines the codes once, each naming its app-side
 *     column; the printed set's observer sheet, the hub's entry form and the
 *     export all read it, and firestore.rules lists the same keys;
 *   - the research export ships observer_codes (data_source OBSERVER_CODED) under
 *     the stations_export column names and join keys, in exportAllTables, and one
 *     click from the live dashboard;
 *   - a teacher sets her school on her hub profile; ensureSchoolId gives the same
 *     SCH# to the same school on every device; only the SCH# is exported
 *     (analysis_main.school_id, and the schools table).
 *
 * The rules themselves are exercised on the emulator in
 * tests/firestore-rules/observer-codes.test.mjs and
 * tests/firestore-rules/teacher-profile-fields.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, withMV } from './source.mjs';
import { printSet, catalogue, textOf } from './print-set.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const OC_SRC = existsSync(resolve(repo, 'ar-app/js/observer-codes.js')) ? read('ar-app/js/observer-codes.js') : '';
const RAE = read('ar-app/analytics/research-analytics-export.js');
const IDS = read('ar-app/js/pseudonymised-ids.js');
const HUB = hubSource();
const I18N = read('ar-app/js/hub-i18n.js');
const TD = read('ar-app/analytics/teacher-dashboard.html');
const LIVE = read('ar-app/teacher-dashboard/index.html');
const RULES = read('firestore.rules');
const SEAMS = read('ar-app/analytics/export-seams.js');

/** The module in a fresh realm; arrays copied out so deepEqual sees plain arrays. */
function loadOC() {
    assert.ok(OC_SRC, 'ar-app/js/observer-codes.js is missing');
    const ctx = { console };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(OC_SRC, ctx);
    return ctx.window.MARSVET_ObserverCodes;
}

function exporter({ db = null } = {}) {
    const ctx = {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {}, click() {} }),
            body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(IDS, ctx);
    vm.runInContext(read('ar-app/js/contribution-types.js'), ctx);
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    if (OC_SRC) vm.runInContext(OC_SRC, ctx);
    vm.runInContext(RAE, ctx);
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = db;
    return ex;
}

// ── (a) the mapping ─────────────────────────────────────────────────────────

test('every manual code names its automatic counterpart — the five the design requires, plus votes', () => {
    const OC = loadOC();
    const byId = Object.fromEntries(OC.CODES.map((c) => [c.id, c]));
    const pairs = Object.fromEntries(OC.CODES.map((c) => [c.id, c.counterpart.column]));
    assert.deepEqual({ ...pairs }, {
        turns: 'turn_balance',
        shared: 'info_sharing_events',
        voted: 'decision_votes',
        hints_asked: 'hints_used',
        consensus: 'consensus_reached',
        report_words: 'word_count',
    });
    // The counterpart events are the ones the app logs for the same act.
    assert.ok(byId.shared.counterpart.events.includes('cases_info_sharing'));
    assert.ok(byId.hints_asked.counterpart.events.includes('hint_usage'));
    assert.ok(byId.consensus.counterpart.events.includes('decision_made'));
    assert.ok(byId.report_words.counterpart.events.includes('writing_submission'));
    assert.ok(byId.voted.counterpart.events.includes('decision_vote'));
    // The turn stream is the one list the export scores (contribution-types.js).
    const ctx = {};
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/contribution-types.js'), ctx);
    assert.deepEqual([...byId.turns.counterpart.events], [...ctx.window.MARSVET_ContributionTypes.list()]);
    // Every code is bilingual on the printed sheet.
    for (const c of OC.CODES) {
        for (const k of ['label', 'hint']) {
            assert.ok(c[k].en && c[k].el, `${c.id}.${k} needs en and el`);
        }
    }
});

test('the module, the rules and the stations_export columns agree on the keys', () => {
    const OC = loadOC();
    const m = RULES.match(/function observerCodeOk\(docId\) \{[\s\S]*?d\.keys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/);
    assert.ok(m, 'firestore.rules observerCodeOk must list the keys');
    const ruleKeys = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    assert.deepEqual(ruleKeys, [...OC.FIELDS], 'the strict key list is the module\'s FIELDS, in order');
    // The id the rules rebuild from the body is the one docId() writes.
    assert.match(RULES, /docId == d\.teacherUid \+ '__' \+ d\.classId \+ '__' \+ d\.teamId\s*\+ '__W' \+ string\(d\.week\) \+ '__S' \+ string\(d\.station\)/);
    assert.equal(OC.docId({ teacherUid: 'uidA', classId: 'cls_1', teamId: 'T001', week: 3, station: 2 }),
        'uidA__cls_1__T001__W3__S2');
    for (const bad of [
        { teacherUid: 'u/x', classId: 'c', teamId: 't', week: 1, station: 1 },
        { teacherUid: 'u', classId: 'c', teamId: 't', week: 13, station: 1 },
        { teacherUid: 'u', classId: 'c', teamId: 't', week: 1, station: 0 },
        { teacherUid: 'u', classId: '', teamId: 't', week: 1, station: 1 },
    ]) assert.equal(OC.docId(bad), null);
    // The columns an observer row fills are the app-side ones (or, for the
    // per-role vote count, the decision_vote events the app logs).
    const stationRow = RAE.slice(RAE.indexOf('station_id: `STA_${session.sessionId}_S${stationNumber}`'),
        RAE.indexOf('// Written Output (ALL conditions)'));
    for (const c of OC.CODES) {
        if (c.id === 'voted') continue;
        assert.ok(stationRow.includes(c.counterpart.column + ':'), `stations_export has ${c.counterpart.column}`);
    }
});

test('a blank code is not coded — absent, never 0; out-of-range values and stray keys are dropped', () => {
    const OC = loadOC();
    const d = OC.sanitize({
        teacherUid: 'u1', classId: 'c1', teamId: 'T001', week: '2', station: '1', coder: 'observer',
        updatedAt: '2026-10-30T09:00:00.000Z', condition: 'PAPER_ASYMMETRIC', scenarioId: 'hvac-02',
        turns_navigator: 4, turns_narrator: '', turns_recorder: 120, turns_critic: 0,
        shared_navigator: true, shared_critic: 'yes',
        hints_asked: 2.5, consensus: false, report_words: 87,
        studentName: 'Maria', notes: 'free text',
    });
    assert.equal(d.week, 2);
    assert.equal(d.station, 1);
    assert.equal(d.turns_navigator, 4);
    assert.equal(d.turns_critic, 0, 'a typed zero is a zero');
    assert.ok(!('turns_narrator' in d), 'blank is absent');
    assert.ok(!('turns_recorder' in d), 'over the box range is dropped, not clamped');
    assert.ok(!('shared_critic' in d), 'only a boolean ticks');
    assert.ok(!('hints_asked' in d), 'only whole numbers');
    assert.equal(d.consensus, false);
    assert.equal(d.report_words, 87);
    assert.ok(!('studentName' in d) && !('notes' in d), 'no key outside FIELDS');
    for (const k of Object.keys(d)) assert.ok(OC.FIELDS.includes(k), k);
    assert.equal(OC.sanitize({ teacherUid: 'u1', classId: 'c1', week: 1, station: 1 }), null, 'no team, no record');
    assert.equal(OC.sanitize({ teacherUid: 'u1', classId: 'c1', teamId: 'T1', week: 1, station: 1, coder: 'x' }).coder,
        'teacher');
});

test('construct equivalence: tallied turns are scored by the export\'s own formula, as logged ones are', () => {
    const OC = loadOC();
    const ex = exporter();
    const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    for (const tally of [[5, 5, 5, 5], [6, 0, 0, 0], [3, 1, 0, 2], [0, 0, 0, 0]]) {
        const doc = Object.fromEntries(ROLES.map((r, i) => ['turns_' + r, tally[i]]));
        // The same team, logged by the app: one role-tagged contribution per turn.
        const logged = [];
        ROLES.forEach((r, i) => {
            for (let k = 0; k < tally[i]; k++) logged.push({ eventType: 'cases_collaborative_contribution', data: { role: r } });
        });
        const row = OC.metricRow(doc, (e) => ex.calculateTurnBalance(e));
        assert.equal(row.turn_balance, ex.calculateTurnBalance(logged), `tally ${tally}`);
    }
    // Nothing coded: every column empty, not zero.
    const none = OC.metricRow({}, (e) => ex.calculateTurnBalance(e));
    for (const v of Object.values(none)) assert.equal(v, null);
    // Ticks count the roles that shared / voted, like one share per role per station in the app.
    const r = OC.metricRow({ shared_navigator: true, shared_critic: true, shared_narrator: false,
        voted_recorder: true, consensus: true, hints_asked: 0, report_words: 120 }, () => null);
    assert.equal(r.info_sharing_events, 2);
    assert.equal(r.decision_votes, 1);
    assert.equal(r.consensus_reached, true);
    assert.equal(r.hints_used, 0);
    assert.equal(r.word_count, 120);
});

// ── (b) the printed sheet ───────────────────────────────────────────────────

test('the observer sheet of the printed set is built from the module: every code, a line for each team at each station', async () => {
    assert.match(HUB, /<script src="js\/observer-codes\.js"><\/script>/);
    const CODES = loadOC().CODES;
    const ROLES = 4;
    const scenario = catalogue().find((s) => s.id === 'tourism-04');
    for (const lang of ['en', 'el']) {
        for (const mechanism of ['ASYMMETRIC', 'SYMMETRIC']) {
            const set = await printSet(scenario, { lang, mechanism, observer: true });
            const sheets = set.filter((s) => s.kind === 'observer');
            assert.equal(sheets.length, Math.ceil(scenario.locations.length / 2), 'two stations to a side, once for all teams');
            const html = sheets.map((s) => s.html).join('');
            const tables = [...html.matchAll(/<table class="cm-obs">([\s\S]*?)<\/table>/g)].map((m) => m[1]);
            assert.equal(tables.length, scenario.locations.length, 'a table for each station');
            for (const table of tables) {
                // The columns are the module's codes, in its order, one for each role where the code is per role.
                assert.deepEqual([...table.matchAll(/data-code="([^"]+)"/g)].map((m) => m[1]), Array.from(CODES, (c) => c.id));
                const perRole = Array.from(CODES).filter((c) => /-role$/.test(c.kind)).length;
                const rows = table.split('<tr>').slice(3);
                assert.equal(rows.length, 8, 'a line for each of eight teams');
                for (const row of rows) assert.equal((row.match(/<td/g) || []).length, 1 + perRole * ROLES + (CODES.length - perRole));
            }
            // What each code means stands above the tables, once, in the set's language.
            const text = textOf(html);
            for (const c of CODES) assert.ok(text.includes(textOf(c.label[lang])) && text.includes(textOf(c.hint[lang])), `${lang}: ${c.id}`);
            // How the numbers reach the export is the hub's business, not the observer's.
            assert.doesNotMatch(text, /_[a-z]+_|counterpart/, 'no column name of the export on paper');
        }
    }
    assert.ok(CODES.every((c) => c.counterpart && c.counterpart.column), 'the module still names each code\'s app counterpart, for the export');
});

// ── (c) the entry form ──────────────────────────────────────────────────────

test('the Grading pane takes the tallies per team x station and writes exactly the sanitised record', () => {
    assert.match(HUB, /<section id="ppo"/);
    for (const id of ['ppo-team', 'ppo-station', 'ppo-coder', 'ppo-fields', 'ppo-save', 'ppo-status']) {
        assert.ok(HUB.includes(`id="${id}"`), id);
    }
    const save = HUB.slice(HUB.indexOf('window.mcPpoSave = async function () {'));
    const body = save.slice(0, save.indexOf('\n        };\n'));
    assert.match(body, /const key = _ppoKey;/, 'saves the record on screen, not whatever the selects now say');
    assert.match(body, /OC\.sanitize\(/);
    assert.match(body, /OC\.docId\(/);
    assert.match(body, /db\.collection\(OC\.COLLECTION\)\.doc\(id\)\.set\(docData\)/, 'a whole-record write, no merge');
    assert.ok(!/merge: true/.test(body), 'a cleared box must clear the stored value');
    // The week switch asks before discarding unsaved codes.
    assert.match(HUB, /mcPpPaintGrid\(\);\n                mcPpoWeekChanged\(\);/);
    // Every hub.ppo.* key the hub reads exists with an el.
    const used = new Set([...HUB.matchAll(/hubT\('(hub\.ppo\.[a-zA-Z.]+)'/g)].map((m) => m[1]));
    assert.ok(used.size >= 15, `${used.size} hub.ppo keys used`);
    for (const k of used) {
        const re = new RegExp(`'${k.replace(/\./g, '\\.')}':\\s*\\{ en: [\\s\\S]*?el: '`);
        assert.match(I18N, re, `${k} in hub-i18n.js with an el`);
    }
});

// ── (d) the export ──────────────────────────────────────────────────────────

test('observer_codes rows join the app-side rows on team x week x station and say OBSERVER_CODED', () => {
    const ex = exporter();
    const rows = ex.buildObserverCodeRows([
        { teacherUid: 'u1', classId: 'C01', teamId: 'T002', week: 3, station: 2, coder: 'teacher',
          updatedAt: '2026-10-30T09:15:00.000Z', condition: 'PAPER_ASYMMETRIC', scenarioId: 'hvac-03',
          turns_navigator: 2, turns_narrator: 2, turns_recorder: 2, turns_critic: 2,
          shared_navigator: true, consensus: true, report_words: 64 },
        { teacherUid: 'u1', classId: 'C01', teamId: 'T001', week: 3, station: 1, coder: 'observer',
          updatedAt: '2026-10-30T09:00:00.000Z', condition: 'PAPER_SYMMETRIC', hints_asked: 1 },
        { teacherUid: 'u1', classId: 'C01', week: 3, station: 1, coder: 'teacher', updatedAt: 'x' },   // malformed
    ]);
    assert.equal(rows.length, 2, 'a malformed document is skipped, never guessed into a row');
    const [a, b] = rows;
    assert.equal(a.team_id, 'T001', 'ordered by team, week, station');
    assert.deepEqual(Object.keys(a).slice(0, 10), ['team_id', 'class_id', 'condition', 'medium', 'mechanism',
        'week_number', 'station_number', 'scaffolding_level', 'data_source', 'coder']);
    assert.equal(a.data_source, 'OBSERVER_CODED');
    assert.equal(a.condition, 'PAPER_SYM');
    assert.equal(a.medium, 'PAPER');
    assert.equal(a.mechanism, 'SYMMETRIC');
    assert.equal(a.week_number, 3);
    assert.equal(a.station_number, 1);
    assert.equal(a.hints_used, 1);
    assert.equal(a.turn_balance, null, 'not coded is empty');
    assert.equal(a.coder, 'observer');
    assert.equal(b.team_id, 'T002');
    assert.equal(b.class_id, 'C01');
    assert.equal(b.turn_balance, 1);
    assert.equal(b.info_sharing_events, 1);
    assert.equal(b.consensus_reached, true);
    assert.equal(b.word_count, 64);
    assert.equal(b.turns_critic, 2, 'the raw tallies follow, so an analyst can recompute');
    assert.equal(b.shared_narrator, null);
    assert.equal(b.scenario_id, 'hvac-03');
    assert.equal(b.coded_at, '2026-10-30 09:15:00');
    // The same id functions as stations_export, so the keys join.
    assert.equal(b.team_id, ex.teamIdOf({ teamId: 'T002' }));
    // The condition filter of the other tables applies.
    assert.equal(ex.buildObserverCodeRows([
        { teacherUid: 'u1', classId: 'C01', teamId: 'T001', week: 1, station: 1, coder: 'teacher',
          updatedAt: 'x', condition: 'PAPER_SYMMETRIC' }], { conditionFilter: 'PAPER_ASYM' }).length, 0);
});

test('the table is read owner-scoped, ships in exportAllTables and so with the register', () => {
    const get = RAE.slice(RAE.indexOf('async getObserverCodes() {'));
    assert.match(get.slice(0, 400), /this\._readResearchCollection\('observer_codes'\)/);
    assert.match(get.slice(0, 400), /window\.MarsErasure\.keep\(/);
    const all = RAE.slice(RAE.indexOf('async exportAllTables('));
    assert.match(all.slice(0, 12000), /exports\[`MARSVET_observer_codes_\$\{exportDate\}\.\$\{format\}`\] =\s*await this\.exportObserverCodes\(\{ format \}\);/);
    // downloadAllExports writes every file of exportAllTables, then the register.
    const dl = RAE.slice(RAE.indexOf('async downloadAllExports(options = {}) {'));
    assert.match(dl.slice(0, 2500), /this\.exportAllTables\(/);
    assert.match(dl.slice(0, 2500), /this\.downloadDiscontinuityRegister\(/);
    // The dashboard loads the scheme before the exporter that reads it.
    const oc = TD.indexOf('<script src="../js/observer-codes.js"></script>');
    const rae = TD.indexOf('<script src="research-analytics-export.js"></script>');
    assert.ok(oc !== -1 && oc < rae);
});

test('the R16 seam says the paper arm now carries observer-coded measures, and what that does not fix', () => {
    const at = SEAMS.indexOf("id: 'R16-AR-ONLY-PROCESS',");
    const seam = SEAMS.slice(at, SEAMS.indexOf("id: 'C1-DNT'", at));
    assert.match(seam, /OBSERVER_CODED/);
    assert.match(seam, /observer_codes/);
    assert.match(seam, /missing, not zero/);
    assert.match(seam, /keep data_source/);
    assert.ok(!/there is no observer in/i.test(seam), 'the removed-module wording is gone');
});

// ── (e) the entry points ────────────────────────────────────────────────────

test('the Research Export panel has an Observer coding item, and the live dashboard opens the panel', () => {
    const panel = TD.slice(TD.indexOf('function showResearchExportPanel('), TD.indexOf('function closeResearchExportPanel('));
    assert.match(panel, /tdT\('td\.research\.observer\.name'\)/);
    assert.match(panel, /exportObserverCodingDataset\('csv'\)/);
    assert.match(panel, /exportObserverCodingDataset\('json'\)/);
    const fn = TD.slice(TD.indexOf('async function exportObserverCodingDataset(format) {'));
    assert.match(fn.slice(0, 1800), /ex\.exportObserverCodes\(\{ format \}\)/);
    assert.match(fn.slice(0, 1800), /MARSVET_downloadDiscontinuityRegister\(\{ files: \[file\]/);
    for (const k of ['td.research.observer.name', 'td.research.observer.desc', 'td.alert.observerExportEmpty']) {
        const n = TD.split(`'${k}':`).length - 1;
        assert.equal(n, 2, `${k} in en and el`);
    }
    // The live dashboard's entry, and the hash that opens the panel.
    assert.match(LIVE, /<a class="btn btn-light" id="research-export-link" href="\.\.\/analytics\/teacher-dashboard\.html#research-export"/);
    assert.match(TD, /if \(window\.location\.hash === '#research-export'\) showResearchExportPanel\(\);/);
    assert.match(TD, /document\.addEventListener\('DOMContentLoaded', openResearchExportFromHash\);/);
});

// ── School on the teacher profile ───────────────────────────────────────────

/** A shared Firestore stand-in with transactions over docs that carry data. */
function fakeDb() {
    const docs = new Map();
    let transactions = 0;
    return {
        docs,
        get transactions() { return transactions; },
        collection: (c) => ({ doc: (id) => ({ path: `${c}/${id}` }) }),
        runTransaction: async (fn) => {
            transactions++;
            const writes = [];
            const tx = {
                get: async (ref) => ({ exists: docs.has(ref.path), data: () => docs.get(ref.path) }),
                set: (ref, data) => writes.push([ref.path, data]),
            };
            const out = await fn(tx);
            writes.forEach(([p, d]) => docs.set(p, d));
            return out;
        },
    };
}

function device(db) {
    const store = new Map();
    const ctx = {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    ctx.db = db;
    withMV(vm.createContext(ctx));
    vm.runInContext(IDS, ctx);
    return ctx.PseudonymisedIds;
}

test('one school, one SCH#, on every device; the registry holds the salted key, never the name', async () => {
    const P = device(null);
    assert.equal(P.schoolKey('1ο ΕΠΑΛ Αθηνών'), P.schoolKey('  1ο  επαλ αθηνων. '), 'case, accents, spacing, punctuation');
    assert.notEqual(P.schoolKey('1ο ΕΠΑΛ Αθηνών'), P.schoolKey('2ο ΕΠΑΛ Αθηνών'));
    assert.match(P.schoolKey('Any School'), /^k_[0-9a-f]{8}$/);
    assert.equal(P.schoolKey('   '), '');

    const db = fakeDb();
    const a = await device(db).ensureSchoolId('1ο ΕΠΑΛ Αθηνών');
    const b = await device(db).ensureSchoolId('1ο επαλ αθηνων');
    const c = await device(db).ensureSchoolId('EPAL Chania');
    assert.equal(a, 'SCH1');
    assert.equal(b, 'SCH1', 'a colleague of the same school, on another device, gets the same number');
    assert.equal(c, 'SCH2', 'another school, the next free number');
    const doc = db.docs.get('pseudonymised_ids/school_SCH1');
    assert.deepEqual(Object.keys(doc).sort(), ['assignedAt', 'entityType', 'internalId', 'pseudoId']);
    assert.equal(doc.entityType, 'school');
    assert.match(doc.internalId, /^k_[0-9a-f]{8}$/);
    assert.ok(![...db.docs.values()].some((d) => JSON.stringify(d).includes('ΕΠΑΛ') || JSON.stringify(d).includes('Chania')));
    // A device that has it records it locally, and asks the registry no more.
    const d = device(db);
    await d.ensureSchoolId('EPAL Chania');
    const before = db.transactions;
    assert.equal(await d.ensureSchoolId('epal chania'), 'SCH2');
    assert.equal(db.transactions, before);
    // Offline or blank: no number, never a locally minted one.
    assert.equal(await device(null).ensureSchoolId('EPAL Chania'), null);
    assert.equal(await device(db).ensureSchoolId(''), null);
    assert.equal(P.MAX_SCHOOLS, 9);
});

test('the hub: a School field on the teacher profile, stamped as SCH#, the name kept on the teacher doc', () => {
    assert.match(HUB, /<button[^>]*id="teacher-school-btn"[^>]*data-on-click="hubEditSchool\(\)"/);
    const fn = HUB.slice(HUB.indexOf('async function hubEditSchool() {'));
    const body = fn.slice(0, fn.indexOf('\n        }\n'));
    assert.match(body, /P\.ensureSchoolId\(school\)/);
    assert.match(body, /ref\.set\(\{ school, pseudonymousSchoolId: sch \|\| del \}, \{ merge: true \}\)/);
    assert.match(body, /\.slice\(0, 120\)/, 'the length the rules allow');
    // A school whose number could not be reserved when saved gets it at the next sign-in.
    const gate = HUB.slice(HUB.indexOf('function gateEnsureTeacherPseudonym(uid, teacherData) {'));
    assert.match(gate.slice(0, 4000), /P\.ensureSchoolId\(school\)/);
    assert.match(gate.slice(0, 4000), /set\(\{ pseudonymousSchoolId: sch \}, \{ merge: true \}\)/);
    for (const k of ['hub.profile.schoolIs', 'hub.profile.schoolSet', 'hub.profile.schoolPrompt',
        'hub.profile.schoolSaved', 'hub.profile.schoolFail']) {
        assert.match(I18N, new RegExp(`'${k.replace(/\./g, '\\.')}':\\s*\\{ en: [\\s\\S]*?el: '`), k);
    }
    // The rules take the two keys with type and size checks, on self-create and self-update.
    assert.match(RULES, /d\.school is string && d\.school\.size\(\) <= 120/);
    assert.match(RULES, /d\.pseudonymousSchoolId\.matches\('\^SCH\[0-9\]\{1,2\}\$'\)/);
    assert.equal(RULES.split('teacherProfileFieldsOk();').length - 1, 2);
});

test('the export: schools from the SCH# stamps, school_id on analysis_main and teachers, no name anywhere', async () => {
    const teachers = [
        { id: 'uid-A', data: { school: 'EPAL One', pseudonymousSchoolId: 'SCH1', pseudonymousTeacherId: 'TCH1' } },
        { id: 'uid-B', data: { school: 'EPAL One', pseudonymousSchoolId: 'SCH1' } },
        { id: 'uid-C', data: { school: 'Not reserved yet' } },
    ];
    const db = {
        collection: () => ({
            get: async () => ({ docs: teachers.map((t) => ({ id: t.id, data: () => t.data })) }),
            doc: () => ({ get: async () => ({ exists: false }) }),
        }),
    };
    const ex = exporter({ db });
    const schools = await ex.getSchools();
    assert.equal(JSON.stringify(schools), JSON.stringify([{ school_id: 'SCH1', teacher_count: 2 }]));
    const stamps = await ex._schoolPseudonymsByUid();
    assert.equal(ex.schoolIdOf('uid-A', stamps), 'SCH1');
    assert.equal(ex.schoolIdOf('uid-C', stamps), null, 'no stamp, no school');
    assert.equal(ex.schoolIdOf(undefined, stamps), null, 'no owning teacher, never a hash of undefined');
    const csv = await ex.exportTeachers({ format: 'csv' });
    assert.ok(csv.split('\n')[0].endsWith(',teacher_id,school_id'));
    assert.ok(!/EPAL|Not reserved/.test(csv + JSON.stringify(schools)), 'the school name never leaves');
    // analysis_main reads the stamp of the row's owning teacher.
    const main = RAE.slice(RAE.indexOf('async exportAnalysisMain(options = {}) {'));
    assert.match(main, /const schoolStamps = await this\._schoolPseudonymsByUid\(\);/);
    assert.match(main, /school_id: this\.schoolIdOf\(teacherUid, schoolStamps\),/);
});
