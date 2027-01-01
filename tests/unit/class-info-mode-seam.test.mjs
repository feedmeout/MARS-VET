/**
 * A class with no research condition can share all its information.
 *
 * The hub's class Settings tab (and the New class modal) has an "Information"
 * row: "Role-divided information" (the default) or "Shared information",
 * stored as teacherClasses/{uid}.classes[i].infoMode. It is a CLASS SETTING,
 * not a research condition, and everything here guards that difference:
 *
 *   - the hub handler writes the class entry and nothing else: no condition
 *     pin, no team restamp, no condition_assigned event, no stored arm; and
 *     the row is read-only while the class has a pinned research condition;
 *   - on the student device the arm ALWAYS decides. Only a student with no
 *     arm follows the setting, at the three places role-divided vs shared is
 *     decided: the station briefing (app.js showRoleActions, plus the
 *     training guide that describes it), the scene-viewer hotspots, and the
 *     AR overlay rings;
 *   - the research labels stay what they were: the station event logs
 *     not_assigned instead of an arm the student never had, the hotspot
 *     events keep their condition tag and add what was actually shown as
 *     `visibility`, and no export module can see the setting at all. (The
 *     classes table reads the class list itself, teacherClasses; it takes no
 *     setting from it. Case 14 guards that.)
 *
 * Case 15: the matcher must reach the settings even when it finds no class, so a
 * device moved to a team no class matches (or to no team) drops the Shared
 * information and deliberation time an earlier class had cached, which is
 * role-divided and the 30-second default; an empty class list still changes
 * nothing.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const HUB = hubSource();
const APP = appSource();
const SV = read('ar-app/scene-viewer.html');
const HOT = read('ar-app/js/ar-hotspots.js');
const LA = read('ar-app/analytics/la-module.js');
const CASES = read('ar-app/js/cases-framework.js');

/** The source of a function or method, from its signature to its closing brace. */
function body(src, sig) {
    const i = src.indexOf(sig);
    assert.notEqual(i, -1, 'missing: ' + sig);
    let depth = 0;
    for (let j = src.indexOf('{', i + sig.length - 1); j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/** Comments out, so a pin cannot be satisfied by its own explanation. */
const code = (src) => src.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

function storage(initial = {}, { throws = false } = {}) {
    const m = new Map(Object.entries(initial));
    return {
        getItem(k) { if (throws) throw new Error('blocked'); return m.has(k) ? m.get(k) : null; },
        setItem(k, v) { if (throws) throw new Error('blocked'); m.set(k, String(v)); },
        removeItem(k) { if (throws) throw new Error('blocked'); m.delete(k); },
        has: (k) => m.has(k),
        get: (k) => m.get(k),
    };
}

// The writers of the research-condition apparatus. None may appear in the
// Information path.
const CONDITION_WRITERS = [/saveConditionAssignments/, /setClassCondition/, /condition_assigned/,
    /marsvet-condition['"]/, /setCondition\(/, /events'\)\.add/, /teacherConditions/];

// ── the hub ─────────────────────────────────────────────────────────────────

test('case 1: Settings has an Information row, locked by a pinned research condition', () => {
    const fn = body(HUB, 'function mcRenderSettingsSubtab() {');
    assert.match(fn, /const infoPin = mcClassPinnedCondition\(selected\);/);
    assert.match(fn, /const infoLocked = !!infoPin;/);
    assert.match(fn, /<select id="mc-settings-info" aria-label="\$\{hubT\('hub\.mc\.settings\.infoHdr', 'Information'\)\}" data-on-change="mcSettingsUpdateInfoMode\(this\.value\)" \$\{infoLocked \? 'disabled' : ''\}/);
    assert.match(fn, /hubT\('hub\.mc\.settings\.info\.role', 'Role-divided information'\)/);
    assert.match(fn, /hubT\('hub\.mc\.settings\.info\.shared', 'Shared information'\)/);
    assert.match(fn, /hub\.mc\.settings\.infoHelpLocked/, 'a locked row says why');
    // Between the week and the deliberation time.
    const iWeek = fn.indexOf('id="mc-settings-week"');
    const iInfo = fn.indexOf('id="mc-settings-info"');
    const iDelib = fn.indexOf('id="mc-settings-deliberation"');
    assert.ok(iWeek < iInfo && iInfo < iDelib);
});

test('case 2: the handler writes the class entry and nothing of the research apparatus', () => {
    const fn = body(HUB, 'function mcSettingsUpdateInfoMode(value) {');
    assert.match(fn, /if \(value !== 'role' && value !== 'shared'\)/);
    const iPin = fn.indexOf('if (mcClassPinnedCondition(selected)) {');
    const iWrite = fn.indexOf('classes[idx].infoMode = value;');
    const iSave = fn.indexOf('await saveClasses(classes, classes[idx])');
    assert.notEqual(iPin, -1, 'a pinned class refuses the change');
    assert.ok(iPin < iWrite && iWrite < iSave, 'refuse first, then write the entry, then save');
    const live = code(fn);
    for (const w of CONDITION_WRITERS) assert.doesNotMatch(live, w, 'Information touched ' + w);
    // The same holds for the deliberation handler next door.
    const delib = code(body(HUB, 'function mcSettingsUpdateDeliberation(value) {'));
    for (const w of CONDITION_WRITERS) assert.doesNotMatch(delib, w, 'deliberation touched ' + w);
});

test('case 3: a pinned arm decides what the row shows; unpinned, the class setting does', () => {
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(body(HUB, 'function mcClassInfoShared(cls, pin) {'), ctx);
    const f = ctx.mcClassInfoShared;
    assert.equal(f({ infoMode: 'shared' }, 'AR_ASYMMETRIC'), false, 'the arm wins over the setting');
    assert.equal(f({}, 'AR_SYMMETRIC'), true);
    assert.equal(f({}, 'PAPER_SYMMETRIC'), true);
    assert.equal(f({}, 'PAPER_ASYMMETRIC'), false);
    assert.equal(f({ infoMode: 'shared' }, null), true);
    assert.equal(f({ infoMode: 'role' }, null), false);
    assert.equal(f({}, null), false, 'absent is role-divided');
    assert.equal(f(undefined, null), false);
});

test('case 4: saveClasses drops an infoMode the rules would refuse', () => {
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(body(HUB, 'function mcValidDeliberationSeconds(n) {'), ctx);
    vm.runInContext(body(HUB, 'function mcSanitiseClassSettings(c) {'), ctx);
    const bad = { name: 'A', infoMode: 'everyone', deliberationSeconds: 20 };
    const out = ctx.mcSanitiseClassSettings(bad);
    assert.equal('infoMode' in out, false);
    assert.equal(out.deliberationSeconds, 20, 'the valid sibling survives');
    assert.equal(bad.infoMode, 'everyone', 'the caller\'s object is left alone');
    for (const ok of ['role', 'shared']) {
        assert.equal(ctx.mcSanitiseClassSettings({ name: 'B', infoMode: ok }).infoMode, ok);
    }
});

test('case 5: the New class modal offers it, and a chosen arm locks both settings', () => {
    assert.match(HUB, /<label for="mc-v2-new-info"[^>]*data-i18n="hub\.mc\.modal\.info">Information<\/label>/);
    assert.match(HUB, /<select id="mc-v2-new-info"/);
    assert.match(HUB, /data-on-change="mcV2SyncNewClassLocks\(\)"/, 'the condition radios drive the lock');
    const sync = body(HUB, 'function mcV2SyncNewClassLocks() {');
    assert.match(sync, /const locked = !!CONDITION_LABELS\[mcV2GetSelectedRadio\('mc-v2-condition'\)\];/);
    assert.match(sync, /infoSel\.disabled = locked;/);
    assert.match(sync, /delibSel\.disabled = locked;/);
    // Picking "Not assigned" again gives back the teacher's own choices.
    assert.match(sync, /if \(locked && !mcV2NewClassOwnChoice && infoSel && delibSel\) \{/);
    assert.match(sync, /if \(!locked && mcV2NewClassOwnChoice\) \{/);
    const open = body(HUB, 'function mcV2OpenCreateClassModal() {');
    assert.match(open, /mcV2NewClassOwnChoice = null;\n\s*mcV2SyncNewClassLocks\(\);/,
        'a fresh modal never restores a choice from the last one');
    const submit = body(HUB, 'function mcV2SubmitCreateClass() {');
    assert.match(submit, /if \(!CONDITION_LABELS\[condition\]\) \{[\s\S]*?if \(infoMode === 'shared'\) newClass\.infoMode = 'shared';/,
        'stored only without an arm, and only when it differs from the default');
    const live = code(submit.slice(submit.indexOf('const newClass'), submit.indexOf('saveClasses(classes, newClass);')));
    for (const w of CONDITION_WRITERS) assert.doesNotMatch(live, w);
});

test('case 6: the Settings controls have accessible names, the legacy pin kept', () => {
    const fn = body(HUB, 'function mcRenderSettingsSubtab() {');
    // The prefix teacher-controls-status-accurate pins, then the new name.
    assert.match(fn, /<select data-on-change="mcSettingsAssignCondition\(this\.value\)" id="mc-settings-condition" aria-label="\$\{hubT\('hub\.mc\.settings\.condHdr', 'Research condition'\)\}"/);
    assert.match(fn, /<select id="mc-settings-week" aria-label="\$\{hubT\('hub\.mc\.settings\.weekHdr', 'Curriculum week'\)\}"/);
    assert.match(fn, /id="mc-settings-rename-input" value="\$\{safeSelected\}" aria-label="\$\{hubT\('hub\.mc\.settings\.renameHdr', 'Class name'\)\}"/);
    // A new pin repaints the pane, so the two dependent rows lock at once.
    const assign = body(HUB, 'async function mcSettingsAssignCondition(conditionValue) {');
    assert.match(assign, /try \{ mcRenderSettingsSubtab\(\); \} catch \(_\) \{\}\n\s*mcSettingsShowStatus\('mc-settings-condition-status', hubT\('hub\.mc\.settings\.assignedTo'/,
        'the repaint runs immediately before the Assigned status line');
});

// ── the student device ─────────────────────────────────────────────────────

test('case 7: app.js caches Shared information and removes anything else', () => {
    const method = body(APP, '_applyClassSettings(cls) {');
    const run = (cls, ls) => {
        const ctx = { localStorage: ls, Number, String };
        vm.createContext(ctx);
        vm.runInContext('var o = { ' + method + ' };', ctx);
        ctx.o._applyClassSettings(cls);
        return ls;
    };
    assert.equal(run({ infoMode: 'shared' }, storage()).get('marsvet-class-info-mode'), 'shared');
    for (const cls of [{ infoMode: 'role' }, {}, { infoMode: 'Shared' }, null]) {
        const ls = run(cls, storage({ 'marsvet-class-info-mode': 'shared' }));
        assert.equal(ls.has('marsvet-class-info-mode'), false, JSON.stringify(cls));
    }
    for (const w of CONDITION_WRITERS) assert.doesNotMatch(code(method), w);
});

test('case 8: the arm always decides; only a student with no arm follows the class', () => {
    // The briefing asks the one visibility predicate (ARHotspots.isVisibleTo,
    // the real module here) under the value _visibilityCondition resolves, so
    // both methods run. (Updated when the briefing came to ask the predicate
    // instead of its own `condition === 'AR_SYMMETRIC'` test; every answer
    // below is unchanged, and tests/unit/visibility-predicate.test.mjs
    // compares the old and new decisions over every state.)
    const method = body(APP, '_sharedInformation(condition) {') + ',\n' + body(APP, '_visibilityCondition(condition) {');
    const hotCtx = { console: { log() {}, warn() {}, error() {} }, document: { readyState: 'complete', addEventListener() {} } };
    hotCtx.window = hotCtx;
    vm.createContext(hotCtx);
    vm.runInContext(HOT, hotCtx);
    const shared = (condition, { key, teamCondition, throws } = {}) => {
        const ls = storage(key ? { 'marsvet-class-info-mode': key } : {}, { throws });
        const ctx = {
            localStorage: ls,
            window: {
                ARHotspots: hotCtx.ARHotspots,
                TeamManager: { getTeamById: () => (teamCondition === undefined ? { id: 't' } : { id: 't', condition: teamCondition }) },
            },
        };
        vm.createContext(ctx);
        vm.runInContext('var o = { teamId: "t", ' + method + ' };', ctx);
        return ctx.o._sharedInformation(condition);
    };
    // With an arm, _sharedInformation is exactly the old `condition === 'AR_SYMMETRIC'`.
    assert.equal(shared('AR_SYMMETRIC'), true);
    assert.equal(shared('AR_ASYMMETRIC', { key: 'shared' }), false, 'the class setting never overrides an arm');
    assert.equal(shared('PAPER_SYMMETRIC', { key: 'shared' }), false);
    // No arm: the class setting.
    assert.equal(shared(null, { key: 'shared' }), true);
    assert.equal(shared(null), false, 'role-divided by default, as before');
    // The team record carries an arm the device has not resolved yet: keep the
    // old role-divided default instead of borrowing the class setting.
    assert.equal(shared(null, { key: 'shared', teamCondition: 'AR_ASYMMETRIC' }), false);
    assert.equal(shared(null, { key: 'shared', throws: true }), false, 'blocked storage is role-divided');
    for (const w of CONDITION_WRITERS) assert.doesNotMatch(code(method), w);
    // The class setting is a value the predicate reads, never a decision.
    assert.match(method, /localStorage\.getItem\('marsvet-class-info-mode'\) === 'shared' \? 'CLASS_SHARED' : 'AR_ASYM'/);
});

test('case 9: the briefing and the training guide both ask it; the station event never invents an arm', () => {
    const fn = body(APP, 'showRoleActions() {');
    assert.match(fn, /const isSymmetricCondition = this\._sharedInformation\(condition\);/);
    const live = code(fn);
    const calls = live.split('trackStationContentDelivery(').slice(1).map((c) => c.slice(0, c.indexOf(');')));
    assert.equal(calls.length, 2, 'one call per branch');
    for (const c of calls) {
        assert.doesNotMatch(c, /'AR_SYMMETRIC'/, 'a class-shared briefing must not be labelled with an arm');
        assert.match(c, /condition \|\| 'not_assigned'/);
    }
    assert.match(APP, /const asym = !this\._sharedInformation\(_guideCond\);/);
});

test('case 10: the scene-viewer filters by the visibility value and still tags by the arm', () => {
    const at = SV.indexOf('var visibilityCondition = currentCondition;');
    assert.notEqual(at, -1);
    assert.ok(at > SV.indexOf("var _storedArm = (JSON.parse(localStorage.getItem('marsvet-condition')"),
        'computed after the stored arm is reconciled');
    const block = SV.slice(at, SV.indexOf('} catch (e)', at));
    assert.match(block, /var _armAssigned = !!params\.get\('condition'\) \|\| !!_storedArm;/);
    assert.match(block, /if \(!_armAssigned && localStorage\.getItem\('marsvet-class-info-mode'\) === 'shared'\)/);
    // V2: the marker filter and the hotspot engine.
    // (Updated when four roles came to every team: the filter takes the
    // seat's roles, so a paired seat sees both roles' hotspots; the
    // visibility value is unchanged. Updated again when the page's copy of
    // the rule, the fallback for a missing module, went: the one predicate
    // decides, tests/unit/visibility-predicate.test.mjs. And again when the
    // options gained keepUnplaced, the marks kept for the teacher's story.)
    assert.match(SV, /window\.ARHotspots\.visibleSubset\(hotspots, seatRoles, visibilityCondition\)/);
    assert.doesNotMatch(code(SV), /var isAsymCond = /, 'no copy of the rule on the page');
    assert.match(SV, /currentCondition,\s*\{ resetForGuest: freshEntry, visibilityCondition: visibilityCondition,\s*keepUnplaced: !teacherStoryRead, seatRoles: seatRoles \}/,
        'the arm stays the condition argument; the visibility goes in opts');
    // V3: the overlay uses its condition for visibility only.
    assert.match(SV, /condition: visibilityCondition,\s*\n\s*hotspots: locHotspots,/);
    // Research mechanics keep keying on the arm.
    assert.match(SV, /if \(window\.LivingStory && currentCondition\.indexOf\('ASYM'\) !== -1\)/);
});

test('case 11: the hotspot engine shows the full set for a shared class and logs what it showed', () => {
    const events = [];
    const ctx = {
        window: {
            LA: {
                isActive: true,
                logHotspotLocationStart: (d) => events.push({ t: 'location_start', ...d }),
                logHotspotTap: () => {}, logHotspotObservationSet: () => {}, logEvent: () => {},
            },
        },
        document: {
            getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
            createElement: () => ({ style: {}, classList: { add() {}, remove() {} },
                setAttribute() {}, appendChild() {}, addEventListener() {} }),
            addEventListener() {}, removeEventListener() {}, body: { appendChild() {} },
        },
        localStorage: storage(),
        setTimeout: (fn) => { fn(); return 1; }, clearTimeout() {},
        JSON, Date, Math, Object, String, Number, Array, Map, Set, Boolean,
        CustomEvent: function (n, o) { return { type: n, detail: o && o.detail }; },
        console: { warn() {}, log() {}, error() {} },
    };
    ctx.window.document = ctx.document;
    ctx.window.localStorage = ctx.localStorage;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(HOT, ctx);
    const H = ctx.window.ARHotspots;
    const SPOTS = [
        { id: 'a', roleVisibility: ['navigator'] },
        { id: 'b', roleVisibility: ['critic'] },
        { id: 'c' },
    ];
    H.loadLocation('s1', 'loc0', SPOTS, 'navigator', 'AR_ASYM');
    assert.equal(H.getObservationState().total, 2, 'the jigsaw: navigator sees a and c');
    assert.equal(events.at(-1).visibility, 'role');
    H.loadLocation('s1', 'loc1', SPOTS, 'navigator', 'AR_ASYM', { visibilityCondition: 'CLASS_SHARED' });
    assert.equal(H.getObservationState().total, 3, 'shared: every hotspot');
    const ev = events.at(-1);
    assert.equal(ev.condition, 'AR_ASYM', 'the condition tag is untouched');
    assert.equal(ev.visibility, 'shared', 'and the row says what was shown');
    assert.equal(ev.hotspotCount, 3);
    // The symmetric arm reads as shared without any class setting.
    H.loadLocation('s1', 'loc2', SPOTS, 'navigator', 'AR_SYMMETRIC');
    assert.equal(events.at(-1).visibility, 'shared');
    // Every hotspot payload that carries the condition carries the visibility.
    const live = code(HOT);
    assert.equal((live.match(/condition: STATE\.condition,\n\s*visibility: visibilityLabel\(\),/g) || []).length, 5);
});

test('case 12: la-module keeps the visibility field it is handed', () => {
    for (const sig of ['logHotspotLocationStart(details = {}) {', 'logHotspotTap(details = {}) {',
        'logHotspotObservationSet(details = {}) {']) {
        assert.match(body(LA, sig), /visibility: details\.visibility \|\| null,/, sig);
    }
    // The sixth parameter (the station page's fields, seam BRIEF-V3) is
    // optional; the five the test is about are unchanged.
    const station = body(LA, 'trackStationContentDelivery(locationIndex, locationName, contentType, condition, role, page) {');
    assert.match(station, /visibility: contentType === 'shared' \? 'shared' : 'role',/);
    assert.match(station, /\n\s*condition,\n/, 'the condition passes through as given');
});

test('case 13: CASES feedback follows the briefing, not the arm alone', () => {
    const run = (sharedInfo) => {
        const ctx = {
            console: { log() {}, warn() {}, error() {} },
            JSON, Math, Number, Array, Object, String, Set, Map, Date, isFinite,
            document: { addEventListener() {}, dispatchEvent: () => true,
                getElementById: () => null, querySelectorAll: () => [] },
            addEventListener() {}, dispatchEvent: () => true,
            localStorage: { getItem: () => null, setItem() {} },
            setTimeout: () => 0, module: undefined,
        };
        ctx.window = ctx;
        vm.createContext(ctx);
        vm.runInContext(CASES, ctx);
        ctx.window.app = { currentLanguage: 'en', currentRole: 'recorder',
            _sharedInformation: () => sharedInfo };
        return ctx.window.CASES._integrationMessage('missing', 'critic', 'key_information');
    };
    assert.equal(run(true), "Missing Critic's key information — include it in your report.");
    assert.equal(run(false), "Missing Critic's key information — did they share it?");
});

// NARROWED when the classes table moved onto the hub's class lists. The guard
// forbade the word teacherClasses in every export module, and the classes
// table read a `classes` collection nothing writes, so it was always empty.
// research-analytics-export.js now reads teacherClasses for that one table
// (_classRecords), and the guard pins what it was for: no class setting
// reaches an export. The table's columns are an explicit list without them.
test('case 14: no export module can see the class settings', () => {
    for (const rel of ['ar-app/analytics/research-analytics-export.js', 'ar-app/analytics/data-export.js',
        'ar-app/analytics/export-seams.js']) {
        const src = read(rel);
        for (const word of ['infoMode', 'deliberationSeconds', 'marsvet-class-info-mode']) {
            assert.ok(!src.includes(word), `${rel} mentions ${word}`);
        }
    }
    for (const rel of ['ar-app/analytics/data-export.js', 'ar-app/analytics/export-seams.js']) {
        assert.ok(!read(rel).includes('teacherClasses'), `${rel} mentions teacherClasses`);
    }
    {
        const RAE = read('ar-app/analytics/research-analytics-export.js');
        const outside = RAE.replace(body(RAE, 'async _classRecords() {'), '');
        assert.ok(!/collection\('teacherClasses'\)/.test(outside), 'teacherClasses is read outside the classes table');
        const classes = body(RAE, 'async getClasses(options = {}) {');
        const row = classes.slice(classes.indexOf('rows.push({'), classes.indexOf('});', classes.indexOf('rows.push({')));
        const keys = [...row.matchAll(/^\s+(\w+)[:,]/gm)].map((m) => m[1]);
        assert.deepEqual(keys, ['class_id', 'teacher_id', 'school_id', 'condition', 'medium', 'mechanism', 'study_type']);
    }
    // The team export stays an explicit whitelist. Rewritten on purpose
    // (18 Dec 2026): membersNotInStudy, a count, joined it
    // (teams-members-not-in-study.test.mjs); no info-mode column did.
    const RAE = read('ar-app/analytics/research-analytics-export.js');
    const team = body(RAE, '_exportableTeam(id, d, notInStudy) {');
    const keys = [...team.slice(team.indexOf('return {')).matchAll(/^\s+(\w+): /gm)].map((m) => m[1]);
    assert.deepEqual(keys, ['id', 'name', 'classId', 'condition', 'maxSize', 'memberCount', 'membersNotInStudy',
        'isConfigured', 'isFull', 'isActive', 'createdAt']);
    // And the research-condition module knows nothing of the setting.
    const CS = read('ar-app/js/condition-system.js');
    assert.ok(!/infoMode|marsvet-class-info-mode/.test(CS));
});

test('case 15: a device the matcher places in no class drops both cached settings', () => {
    // The real matcher and the real cache writer, on a stand-in app object.
    const week = body(APP, '_applyClassWeek(classes, opts = {}) {');
    const settings = body(APP, '_applyClassSettings(cls) {');
    const team = { id: 't1', classId: 'C01', createdBy: 'u1' };
    const run = (classes, { teamId = 't1', teamName = 'Team A', current = 2 } = {}) => {
        const ls = storage({ 'marsvet-deliberation-seconds': '20', 'marsvet-class-info-mode': 'shared' });
        const tracks = [];
        const ctx = {
            localStorage: ls,
            console: { log() {}, warn() {}, error() {} },
            document: { getElementById: () => null },
            window: { TeamManager: { getTeamById: (id) => (id && id === teamId ? team : null) } },
        };
        vm.createContext(ctx);
        vm.runInContext('var o = { ' + week + ', ' + settings + ' };', ctx);
        Object.assign(ctx.o, {
            teamId, teamName,
            _applyClassTrack: (c) => tracks.push(c),
            getCurrentWeek: () => current,
            _weekHighwaterKey: () => 'marsvet-week-highwater-' + teamId,
            _liveCacheStillActive: () => false,
        });
        ctx.o._applyClassWeek(classes, {});
        return { ls, tracks };
    };
    const cached = (ls) => [ls.get('marsvet-deliberation-seconds') ?? null, ls.get('marsvet-class-info-mode') ?? null];
    const ours = { name: 'Ours', specId: 'C01', ownerUid: 'u1', week: 3, deliberationSeconds: 45, infoMode: 'shared' };

    // Matched: a week change and a settings-only change both still land.
    let r = run([ours], { current: 2 });
    assert.deepEqual(cached(r.ls), ['45', 'shared']);
    assert.equal(r.ls.get('marsvet-current-week'), '3');
    r = run([{ ...ours, deliberationSeconds: 20, infoMode: 'role' }], { current: 3 });
    assert.deepEqual(cached(r.ls), ['20', null], 'the week is unchanged, the settings are not');

    // No class fits the team: the 30 s default and role-divided.
    r = run([{ name: 'Theirs', specId: 'C02', ownerUid: 'u2', week: 3, deliberationSeconds: 45, infoMode: 'shared' }]);
    assert.deepEqual(cached(r.ls), [null, null], 'nothing from an earlier class survives');
    assert.equal(r.tracks.length, 0);
    assert.equal(r.ls.has('marsvet-current-week'), false, 'and no week is applied');
    // A class id held by two other teachers' classes matches none of them.
    r = run([{ ...ours, ownerUid: 'u2' }, { ...ours, name: 'Other', ownerUid: 'u3' }]);
    assert.deepEqual(cached(r.ls), [null, null]);
    // A device with no team is in no class; joining re-applies the snapshot.
    r = run([ours], { teamId: null, teamName: '' });
    assert.deepEqual(cached(r.ls), [null, null]);
    assert.match(body(APP, '_reapplyClassWeek() {'), /this\._applyClassWeek\(this\._weekWatchClasses,/);
    // An empty list names no class at all, so it changes nothing.
    r = run([]);
    assert.deepEqual(cached(r.ls), ['20', 'shared']);

    for (const w of CONDITION_WRITERS) assert.doesNotMatch(code(week), w, 'the matcher touched ' + w);
});
