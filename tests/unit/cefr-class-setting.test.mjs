/**
 * A class's CEFR level, set by the educator for the whole class.
 *
 * Manuscript (Table 1): "CEFR-referenced content model with class-level
 * configuration"; "The operative level is set by the educator for a whole
 * class; per-learner adaptation is specified in the content model and awaits
 * implementation". Before, no CEFR field existed anywhere on the class path:
 * app.js getStudentCEFRLevel returned a hard-coded 'B1',
 * LA.trackCEFRLevelForSession had no caller, the session doc's
 * cefrLevelPerSession was null on every session, and data-export.js read a
 * session.cefrLevel nothing wrote.
 *
 * The level now travels the path every class setting travels:
 * teacherClasses/{uid}.classes[i].cefrLevel ('A1' | 'A2' | 'B1' | 'B2';
 * absent is B1), set on the hub's Settings tab or in the New class modal,
 * validated by mcSanitiseClassSettings and by firestore.rules, cached by the
 * student device (app.js _applyClassSettings -> marsvet-class-cefr-level),
 * read by getStudentCEFRLevel, stamped on every LA session and exported.
 *
 * DECISION pinned here (case 4): unlike Information, deliberation time and
 * leaderboard scoring, the row is NOT locked while a research condition is
 * pinned. The level is a class property applied the same way in every arm,
 * not a manipulated variable, and every session logs it.
 *
 * Fails against the unmodified tree: 11 of 11.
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

const HUB = read('ar-app/hub.html');
const APP = read('ar-app/app.js');
const LA = read('ar-app/analytics/la-module.js');
const DE = read('ar-app/analytics/data-export.js');
const RULES = read('firestore.rules');
const I18N = read('ar-app/js/hub-i18n.js');

const LEVELS = ['A1', 'A2', 'B1', 'B2'];
const ARMS = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'];
const KEY = 'marsvet-class-cefr-level';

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

/** A localStorage stand-in that records what was written. */
function storage(initial = {}, { throws = false } = {}) {
    const m = new Map(Object.entries(initial));
    const writes = [];
    return {
        getItem(k) { if (throws) throw new Error('blocked'); return m.has(k) ? m.get(k) : null; },
        setItem(k, v) { if (throws) throw new Error('blocked'); writes.push(k); m.set(k, String(v)); },
        removeItem(k) { if (throws) throw new Error('blocked'); writes.push(k); m.delete(k); },
        has: (k) => m.has(k),
        get: (k) => m.get(k),
        writes,
    };
}

// ── one list everywhere ────────────────────────────────────────────────────

test('case 1: the hub, the rules and the student cache name the same four levels', () => {
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(body(HUB, 'function mcValidCefrLevel(level) {'), ctx);
    for (const l of LEVELS) assert.equal(ctx.mcValidCefrLevel(l), true, l);
    for (const bad of ['C1', 'a1', 'b2 ', '', null, undefined, 1, 'B1+', '__proto__']) {
        assert.equal(ctx.mcValidCefrLevel(bad), false, String(bad));
    }
    const rulesList = RULES.match(/cefr in \[([^\]]*)\]/);
    assert.ok(rulesList, 'the rules check the level against a list');
    assert.deepEqual(rulesList[1].split(',').map((x) => x.trim().replace(/'/g, '')), LEVELS);
    assert.match(RULES, /c\.get\('cefrLevel', 'B1'\)/, 'absent is B1, a valid value');
    // The device caches every level but the default.
    const method = body(APP, '_applyClassSettings(cls) {');
    assert.match(method, /if \(level === 'A1' \|\| level === 'A2' \|\| level === 'B2'\)/);
});

// ── the hub ─────────────────────────────────────────────────────────────────

test('case 2: saveClasses drops a level the rules would refuse, and keeps a valid one', () => {
    const ctx = { getClasses: () => [], getConditionAssignments: () => ({}) };
    vm.createContext(ctx);
    vm.runInContext([
        body(HUB, 'function mcValidDeliberationSeconds(n) {'),
        body(HUB, 'function mcValidLeaderboardWeights(id) {'),
        body(HUB, 'function mcValidCefrLevel(level) {'),
        body(HUB, 'function mcSanitiseClassSettings(c) {'),
    ].join('\n'), ctx);
    const bad = { name: 'A', cefrLevel: 'C1', infoMode: 'shared' };
    const out = ctx.mcSanitiseClassSettings(bad);
    assert.equal('cefrLevel' in out, false);
    assert.equal(out.infoMode, 'shared', 'the valid sibling survives');
    assert.equal(bad.cefrLevel, 'C1', 'the caller\'s object is left alone');
    for (const l of LEVELS) assert.equal(ctx.mcSanitiseClassSettings({ name: 'B', cefrLevel: l }).cefrLevel, l);
    const none = { name: 'C' };
    assert.equal(ctx.mcSanitiseClassSettings(none), none, 'an untouched class passes through as itself');
    assert.match(body(HUB, 'function saveClasses(classes) {'), /mcSanitiseClassSettings\(c\)/);
});

/** The hub's real Settings pane for one class, rendered into a stand-in. */
function renderCefrRow({ cls, pin = null }) {
    const pane = { innerHTML: '' };
    const ctx = {
        document: {
            addEventListener() {}, readyState: 'complete', documentElement: {},
            querySelectorAll: () => [], querySelector: () => null,
            getElementById: (id) => (id === 'mc-sub-settings' ? pane : null),
        },
        localStorage: storage(),
        console: { log() {}, warn() {}, error() {} },
        AppState: { getSelectedClassName: () => cls.name, getClassSpecId: () => 'C05' },
        TeamManager: { getAllTeams: () => [] },
        getClasses: () => [cls],
        getConditionAssignments: () => (pin ? { [cls.name]: { condition: pin } } : {}),
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/hub-i18n.js'), ctx);
    vm.runInContext([
        body(HUB, 'function hubT(key, fallback) {'),
        body(HUB, 'const CONDITION_LABELS = {') + ';',
        body(HUB, 'function mcClassPinnedCondition(className) {'),
        body(HUB, 'function mcValidDeliberationSeconds(n) {'),
        body(HUB, 'function mcDeliberationOptionsHtml(selected, defaultOnly) {'),
        body(HUB, 'function mcDeliberationLocked(className) {'),
        body(HUB, 'function mcValidLeaderboardWeights(id) {'),
        body(HUB, 'function mcLeaderboardPresets() {'),
        body(HUB, 'function mcLeaderboardWeightsOptionsHtml(selected, defaultOnly) {'),
        body(HUB, 'function mcLeaderboardWeightsLocked(className) {'),
        body(HUB, 'function mcValidCefrLevel(level) {'),
        body(HUB, 'function mcCefrLevels() {'),
        body(HUB, 'function mcCefrLevelOptionsHtml(selected) {'),
        body(HUB, 'function mcClassInfoShared(cls, pin) {'),
        body(HUB, 'function mcRenderSettingsSubtab() {'),
        'mcRenderSettingsSubtab();',
    ].join('\n'), ctx);
    const html = pane.innerHTML;
    const at = html.indexOf('English level (CEFR)</div>');
    assert.notEqual(at, -1, 'the CEFR row rendered');
    const row = html.slice(at, html.indexOf('</select>', at) + '</select>'.length);
    const select = row.slice(row.indexOf('<select id="mc-settings-cefr"'));
    return {
        html,
        help: row.slice(0, row.indexOf('<select')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        disabled: /^<select[^>]*\sdisabled[\s>]/.test(select),
        options: [...select.matchAll(/<option value="(\w+)" (selected)?>([^<]*)<\/option>/g)]
            .map((m) => ({ value: m[1], selected: !!m[2], text: m[3] })),
    };
}

test('case 3: Settings has a CEFR level row after the week, with plain help and the four levels', () => {
    const fn = body(HUB, 'function mcRenderSettingsSubtab() {');
    assert.match(fn, /<select id="mc-settings-cefr" aria-label="\$\{hubT\('hub\.mc\.settings\.cefrHdr', 'English level \(CEFR\)'\)\}" onchange="mcSettingsUpdateCefrLevel\(this\.value\)" style="\$\{selectStyle\}">\$\{cefrOptions\}<\/select>/);
    assert.match(fn, /'mc-settings-cefr-status'/);
    assert.ok(fn.indexOf('id="mc-settings-week"') < fn.indexOf('id="mc-settings-cefr"'), 'after the week');
    assert.ok(fn.indexOf('id="mc-settings-cefr"') < fn.indexOf('id="mc-settings-info"'), 'before Information');

    let r = renderCefrRow({ cls: { name: 'Open', week: 2 } });
    assert.deepEqual(r.options, [
        { value: 'A1', selected: false, text: 'A1 (beginner)' },
        { value: 'A2', selected: false, text: 'A2 (elementary)' },
        { value: 'B1', selected: true, text: 'B1 (intermediate, default)' },
        { value: 'B2', selected: false, text: 'B2 (upper intermediate)' },
    ]);
    assert.equal(r.disabled, false);
    // The ordinary view's help, then research mode's (item 2): only the
    // research one names the research conditions.
    const PLAIN = "The class's level of English. It decides which words the writing word bank "
        + 'offers and which writing supports open first: A1 and A2 start with the most help, B2 with the least. '
        + 'Students can still turn each support on or off. Every session records it.';
    const RESEARCH = "The class's level of English. It decides which words the writing word bank "
        + 'offers and which writing supports open first: A1 and A2 start with the most help, B2 with the least. '
        + 'Students can still turn each support on or off. The level works the same way under every research '
        + 'condition, and every session records it.';
    assert.equal(r.help, 'English level (CEFR) ' + PLAIN + ' ' + RESEARCH);
    assert.ok(r.html.includes('<span class="mv-ordinary-only">' + PLAIN + '</span><span class="mv-research-only">' + RESEARCH + '</span>'));
    for (const l of LEVELS) {
        r = renderCefrRow({ cls: { name: 'Open', week: 2, cefrLevel: l } });
        assert.deepEqual(r.options.filter((o) => o.selected).map((o) => o.value), [l]);
    }
    r = renderCefrRow({ cls: { name: 'Open', week: 2, cefrLevel: 'C1' } });
    assert.deepEqual(r.options.filter((o) => o.selected).map((o) => o.value), ['B1'], 'an unknown value reads B1');
});

test('case 4: DECISION — a pinned research condition does not lock the CEFR row', () => {
    const cls = { name: 'Pinned', week: 1, cefrLevel: 'A2', leaderboardWeights: 'writing' };
    for (const pin of ARMS) {
        const r = renderCefrRow({ cls, pin });
        assert.equal(r.disabled, false, pin + ': the level stays the teacher\'s to set');
        assert.deepEqual(r.options.filter((o) => o.selected).map((o) => o.value), ['A2'], pin + ': shows the stored level');
        // ...while the rows the arm decides are locked beside it.
        assert.match(r.html, /<select id="mc-settings-weights"[^>]*disabled/, pin + ': scoring is locked');
    }
    // The handler has no lock branch, and the comment records why.
    const handler = body(HUB, 'function mcSettingsUpdateCefrLevel(value) {');
    assert.doesNotMatch(handler, /mcClassPinnedCondition|Locked\(/);
    assert.match(HUB, /DECISION: the row is NOT locked while a research condition is\s*\n\s*\/\/ pinned/);
});

test('case 5: the handler saves the class entry and nothing of the research apparatus', () => {
    const handler = body(HUB, 'function mcSettingsUpdateCefrLevel(value) {');
    for (const forbidden of [/saveConditionAssignments/, /setClassCondition/, /condition_assigned/,
        /marsvet-condition['"]/, /setCondition\(/, /events'\)\.add/, /teacherConditions/, /logEvent|trackEvent/]) {
        assert.doesNotMatch(handler, forbidden, 'a level change touches no research apparatus');
    }
    const exec = ({ pin = null, value, stored = {} }) => {
        const saved = [];
        const status = [];
        const ctx = {
            AppState: { getSelectedClassName: () => 'K' },
            getClasses: () => [{ name: 'K', week: 2, ...stored }, { name: 'Other', week: 1, cefrLevel: 'B2' }],
            saveClasses: (c) => saved.push(JSON.parse(JSON.stringify(c))),
            getConditionAssignments: () => (pin ? { K: { condition: pin } } : {}),
            mcSettingsShowStatus: (id, msg, type) => status.push([id, msg, type]),
            hubT: (k, d) => d,
        };
        ctx.window = ctx;
        vm.createContext(ctx);
        vm.runInContext([
            body(HUB, 'function mcValidCefrLevel(level) {'),
            handler,
            'mcSettingsUpdateCefrLevel(' + JSON.stringify(value) + ');',
        ].join('\n'), ctx);
        return { saved, status };
    };
    let r = exec({ value: 'A2' });
    assert.deepEqual(r.saved, [[{ name: 'K', week: 2, cefrLevel: 'A2' }, { name: 'Other', week: 1, cefrLevel: 'B2' }]],
        'only the selected class\'s field changes');
    assert.deepEqual(r.status, [['mc-settings-cefr-status', 'Set to A2', 'success']]);
    // B1 removes the field: the record is again that of an untouched class.
    r = exec({ value: 'B1', stored: { cefrLevel: 'A1' } });
    assert.deepEqual(r.saved[0][0], { name: 'K', week: 2 });
    assert.equal(r.status[0][1], 'Set to B1');
    // Anything else is refused without a save.
    for (const bad of ['C1', 'b1', '', 'default']) {
        r = exec({ value: bad });
        assert.equal(r.saved.length, 0, bad);
        assert.equal(r.status[0][2], 'error');
    }
    // Under every research pin the change is saved like any other.
    for (const pin of ARMS) {
        r = exec({ pin, value: 'B2', stored: { cefrLevel: 'A1' } });
        assert.equal(r.saved[0][0].cefrLevel, 'B2', pin);
    }
});

test('case 6: the New class modal offers it, resets it, and stores only a change, under any condition', () => {
    assert.match(HUB, /<label for="mc-v2-new-cefr"[^>]*data-i18n="hub\.mc\.modal\.cefr">English level \(CEFR\)<\/label>/);
    assert.match(HUB, /<select id="mc-v2-new-cefr"/);
    assert.match(body(HUB, 'function mcV2OpenCreateClassModal() {'),
        /if \(cefrSel\) cefrSel\.innerHTML = mcCefrLevelOptionsHtml\('B1'\);/);
    assert.doesNotMatch(body(HUB, 'function mcV2SyncNewClassLocks() {'), /cefr/i,
        'a research condition chosen in the modal leaves the level alone');

    const submit = body(HUB, 'function mcV2SubmitCreateClass() {');
    const create = ({ cefr, condition = '' }) => {
        const saved = [];
        const el = (value) => ({ value, focus() {}, style: {}, textContent: '' });
        const fields = {
            'mc-v2-new-name': el('Tourism 2B'), 'mc-v2-new-week': el('1'), 'mc-v2-new-deliberation': el('30'),
            'mc-v2-new-info': el('role'), 'mc-v2-new-weights': el('default'),
            ...(cefr === undefined ? {} : { 'mc-v2-new-cefr': el(cefr) }),
        };
        const noop = () => {};
        const ctx = {
            document: { getElementById: (id) => fields[id] || null, querySelectorAll: () => [] },
            getClasses: () => [],
            saveClasses: (c) => saved.push(JSON.parse(JSON.stringify(c))),
            getConditionAssignments: () => ({}),
            saveConditionAssignments: noop,
            mcV2GetSelectedRadio: (g) => (g === 'mc-v2-condition' ? condition : 'tourism'),
            mcV2SetCreateClassError: (m) => { if (m) throw new Error(m); },
            hubT: (k, d) => d,
            mcV2CloseCreateClassModal: noop, mcRenderClassList: noop, mcRenderDetailHeader: noop,
            mcV2ApplyMode: noop, mcV2RenderClassScreen: noop, setTimeout: noop,
            Date, JSON,
        };
        ctx.window = ctx;
        vm.createContext(ctx);
        vm.runInContext([
            'var mcActiveSubtab = null;',
            body(HUB, 'const CONDITION_LABELS = {') + ';',
            body(HUB, 'function mcValidDeliberationSeconds(n) {'),
            body(HUB, 'function mcValidLeaderboardWeights(id) {'),
            body(HUB, 'function mcValidCefrLevel(level) {'),
            submit,
            'mcV2SubmitCreateClass();',
        ].join('\n'), ctx);
        return saved[0][0];
    };
    assert.equal(create({ cefr: 'A1' }).cefrLevel, 'A1');
    assert.equal(create({ cefr: 'B2' }).cefrLevel, 'B2');
    assert.equal('cefrLevel' in create({ cefr: 'B1' }), false, 'the default is left implicit');
    assert.equal('cefrLevel' in create({ cefr: 'C2' }), false);
    assert.equal('cefrLevel' in create({}), false, 'an older modal without the field');
    for (const condition of ARMS) {
        const cls = create({ cefr: 'A2', condition });
        assert.equal(cls.cefrLevel, 'A2', condition + ': the level is kept under a research condition');
        assert.equal('leaderboardWeights' in cls, false, 'while the arm-decided settings are not');
    }
});

test('case 7: every hub key has English and Greek', () => {
    const keys = ['hub.mc.modal.cefr', 'hub.mc.settings.cefrHdr', 'hub.mc.settings.cefrHelp',
        'hub.mc.settings.cefr.A1', 'hub.mc.settings.cefr.A2', 'hub.mc.settings.cefr.B1', 'hub.mc.settings.cefr.B2',
        'hub.mc.settings.cefrInvalid', 'hub.mc.settings.cefrSet'];
    for (const k of keys) {
        const at = I18N.indexOf(`'${k}':`);
        assert.notEqual(at, -1, k);
        const entry = I18N.slice(at, I18N.indexOf('},', at) + 1);
        assert.match(entry, /en: ['"]/, k + ' en');
        assert.match(entry, /el: ['"][^'"]*[Ͱ-Ͽ]/, k + ' el is Greek');
    }
});

// ── the student device ─────────────────────────────────────────────────────

test('case 8: app.js caches the level (but B1), removes anything else, and caches it for an armed team too', () => {
    const method = body(APP, '_applyClassSettings(cls) {');
    const exec = (cls, ls, teamCondition) => {
        const ctx = teamCondition === undefined
            ? { localStorage: ls }
            : { localStorage: ls, window: { TeamManager: { getTeamById: () => ({ id: 't', condition: teamCondition }) } } };
        vm.createContext(ctx);
        vm.runInContext('var o = { teamId: "t", ' + method + ' };', ctx);
        ctx.o._applyClassSettings(cls);
        return ls;
    };
    for (const l of ['A1', 'A2', 'B2']) assert.equal(exec({ cefrLevel: l }, storage()).get(KEY), l);
    for (const cls of [{}, { cefrLevel: 'B1' }, { cefrLevel: 'C1' }, { cefrLevel: 'a2' }, { cefrLevel: 2 }, null]) {
        const ls = exec(cls, storage({ [KEY]: 'A1' }));
        assert.equal(ls.has(KEY), false, 'a shared tablet must not keep another class\'s level: ' + JSON.stringify(cls));
    }
    for (const arm of ARMS) {
        assert.equal(exec({ cefrLevel: 'A2' }, storage(), arm).get(KEY), 'A2', arm + ': the level is the class\'s in every arm');
    }
    assert.doesNotThrow(() => exec({ cefrLevel: 'A2' }, storage({}, { throws: true })));
    assert.doesNotMatch(method.slice(method.indexOf("cls.cefrLevel")), /teamArmed/,
        'the level is not gated on the arm');
    assert.doesNotMatch(method, /setCondition|marsvet-condition'|saveConditionAssignments/);
});

test('case 9: getStudentCEFRLevel returns the class level, B1 by default', () => {
    const method = body(APP, 'getStudentCEFRLevel() {');
    const levelWith = (ls) => {
        const ctx = { localStorage: ls };
        vm.createContext(ctx);
        vm.runInContext('var o = { ' + method + ' };', ctx);
        return ctx.o.getStudentCEFRLevel();
    };
    for (const l of ['A1', 'A2', 'B2']) assert.equal(levelWith(storage({ [KEY]: l })), l);
    assert.equal(levelWith(storage()), 'B1', 'no level cached: the default');
    for (const bad of ['B1', 'C1', '', 'a1']) assert.equal(levelWith(storage({ [KEY]: bad })), 'B1', bad);
    assert.equal(levelWith(storage({}, { throws: true })), 'B1', 'blocked storage');
    assert.doesNotMatch(method, /async|CEFRContentAdapter/, 'synchronous, and no per-learner module asked');
});

// ── every session records it ───────────────────────────────────────────────

/** The real la-module and data-export in one realm (as live-la-week-zero does). */
function realm(cached) {
    const store = new Map(cached ? [[KEY, cached]] : []);
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
            key: () => null, length: 0,
        },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, Error,
        isFinite, parseInt, parseFloat, isNaN,
        setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {},
            hidden: false, visibilityState: 'visible', querySelector: () => null },
        navigator: { userAgent: 'node', language: 'en', onLine: true, hardwareConcurrency: 2 },
        screen: { width: 800, height: 600 },
        performance: { now: () => 0 },
        crypto: { getRandomValues: (a) => a, randomUUID: () => 'u' },
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
        CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
        module: undefined,
    };
    ctx.window = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/research-config.js'), ctx);
    vm.runInContext(LA, ctx);
    vm.runInContext(DE, ctx);
    return ctx.window;
}

test('case 10: every LA session carries the class level, and the start logs it', () => {
    for (const [cached, want] of [['A2', 'A2'], ['B2', 'B2'], [null, 'B1'], ['C9', null]]) {
        const w = realm(cached);
        w.LA.startSession('Team A', 'recorder', 'tourism-01', 'Tourism', 'AR_ASYMMETRIC');
        assert.equal(w.LA.sessionData.cefrLevelPerSession, want, `cached ${cached}`);
    }
    assert.match(LA, /cefrLevelPerSession: this\._currentCefrLevel\(\),/);
    // app.js logs the event right after both scenario-entry session starts.
    const tracker = body(APP, '_trackClassCefrLevel() {');
    const calls = [];
    const ctx = { localStorage: storage({ [KEY]: 'A1' }), window: { LA: { trackCEFRLevelForSession: (l, s) => calls.push([l, s]) } } };
    vm.createContext(ctx);
    vm.runInContext('var o = { ' + body(APP, 'getStudentCEFRLevel() {') + ', ' + tracker + ' };', ctx);
    ctx.o._trackClassCefrLevel();
    ctx.localStorage = storage();
    vm.runInContext('o._trackClassCefrLevel();', ctx);
    assert.deepEqual(calls, [['A1', 'teacher_assigned'], ['B1', 'system_default']]);
    assert.equal((APP.match(/this\._trackClassCefrLevel\(\);/g) || []).length, 2, 'both scenario-entry starts');
    for (const site of [/scenario\.id,\s*this\.currentSpecialization,\s*condition\s*\);\s*this\._trackClassCefrLevel\(\);/,
        /this\.currentSpecialization, _cond\s*\);\s*this\._trackClassCefrLevel\(\);/]) {
        assert.match(APP, site);
    }
    // The real tracker logs the event and restates the field.
    const w = realm('A1');
    w.LA.startSession('Team A', 'recorder', 'tourism-01', 'Tourism', 'AR_SYMMETRIC');
    w.LA.trackCEFRLevelForSession('A1', 'teacher_assigned');
    const ev = w.LA.events.filter((e) => e.eventType === 'cefr_level_per_session');
    assert.equal(ev.length, 1);
    assert.equal(ev[0].data.cefrLevel, 'A1');
    assert.equal(ev[0].data.source, 'teacher_assigned');
});

test('case 11: the session export reads the field that is written', () => {
    const w = realm(null);
    const csv = w.DataExport.sessionsToCSV([
        { id: 's1', participantId: 'S001', role: 'recorder', scenarioId: 'tourism-01',
          startTime: '2026-10-05T09:00:00.000Z', cefrLevelPerSession: 'A2' },
        { id: 's2', participantId: 'S002', role: 'critic', scenarioId: 'tourism-01',
          startTime: '2026-10-05T09:00:00.000Z' },
    ]).split('\n');
    const col = csv[0].split(',').indexOf('cefr_level');
    assert.notEqual(col, -1);
    assert.equal(csv[1].split(',')[col], 'A2');
    assert.equal(csv[2].split(',')[col], '', 'an older session without the stamp stays blank');
    assert.doesNotMatch(DE, /session\.cefrLevel \|\|/, 'no read of the field nothing writes');
});
