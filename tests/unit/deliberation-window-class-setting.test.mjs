/**
 * A class can set its own deliberation time before group decisions.
 *
 * The discuss window was a fixed 30 seconds (DISCUSSION_WINDOW_SECONDS in
 * decision-system.js). The hub's class Settings tab, and the New class modal,
 * now store a per-class value as teacherClasses/{uid}.classes[i]
 * .deliberationSeconds (an integer from 10 to 60; absent means 30). It reaches
 * a student device the same way the curriculum week does: app.js matches the
 * class record and caches the value in localStorage, and decision-system.js,
 * which runs on scene-viewer.html without app.js, reads it back when a
 * decision opens.
 *
 * What has to hold, end to end:
 *   - the hub row and the modal field save the value through saveClasses and
 *     nothing else, and saveClasses never writes a value the rules refuse;
 *   - app.js applies the setting BEFORE the week's early returns, so a
 *     settings-only change is not dropped when the week is unchanged, and
 *     removes the cached value when the class has none;
 *   - the resolver clamps to 10..60 with a 30 fallback, the clock seeds and
 *     caps at the window in force for the decision, and decision_made records
 *     that window on both ends of the la-module bridge.
 *
 * The row is read-only while the class has a pinned research condition: the
 * 30-second window is part of the running study's timed manipulation.
 *
 * Fails against the unmodified tree: every case (13 of 13) — none of the
 * setting, its propagation or its resolver existed.
 *
 * Added later: a research class always runs the study's 30 seconds. A class
 * set to 20 s and pinned afterwards kept 20 s in its record, the locked row
 * asked the teacher to restore 30, and every student device went on running
 * 20 s. Now the student side is the authority: the resolver returns 30 on any
 * device that carries an AR_* or PAPER_* arm (case 14), app.js caches no other
 * value for a team that carries one (case 15), and the hub's locked row shows
 * what the students get, 30 seconds and read-only, while keeping the stored
 * value (cases 1, 13, 16 and 17). Cases 1 and 13 to 17 fail against the tree
 * before that change; case 13 was rewritten for it.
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
const DS = read('ar-app/js/decision-system.js');
const LA = read('ar-app/analytics/la-module.js');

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
    return {
        getItem(k) { if (throws) throw new Error('blocked'); return m.has(k) ? m.get(k) : null; },
        setItem(k, v) { if (throws) throw new Error('blocked'); m.set(k, String(v)); },
        removeItem(k) { if (throws) throw new Error('blocked'); m.delete(k); },
        has: (k) => m.has(k),
        get: (k) => m.get(k),
    };
}

/** The real decision-system in a realm with no DOM; `extra` adds globals. */
function decisionSystem(ls, extra = {}) {
    const events = [];
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Math, JSON, Date, Object, Array, String, Number, Boolean, RegExp, Map, Set,
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
        document: { getElementById: () => null, addEventListener() {} },
        addEventListener() {},
        dispatchEvent: (e) => { events.push(e); return true; },
        CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
        localStorage: ls,
        module: undefined,
        ...extra,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/decision-text.js'), ctx, { filename: 'decision-text.js' });
    vm.runInContext(DS, ctx, { filename: 'decision-system.js' });
    assert.ok(ctx.window.decisionSystem, 'decision-system must expose its instance');
    return { ds: ctx.window.decisionSystem, events };
}

// ── the hub ─────────────────────────────────────────────────────────────────

test('case 1: Settings has a deliberation row wired to its own handler', () => {
    const fn = body(HUB, 'function mcRenderSettingsSubtab() {');
    assert.match(fn, /hubT\('hub\.mc\.settings\.delibHdr', 'Discussion time before a team decision'\)/);
    assert.match(fn, /<select id="mc-settings-deliberation" aria-label="\$\{hubT\('hub\.mc\.settings\.delibHdr'/,
        'the select needs an id and an accessible name');
    assert.match(fn, /onchange="mcSettingsUpdateDeliberation\(this\.value\)"/);
    assert.match(fn, /'mc-settings-deliberation-status'/);
    // Below the week row, in the main card.
    assert.ok(fn.indexOf('id="mc-settings-week"') < fn.indexOf('id="mc-settings-deliberation"'));
    assert.ok(fn.indexOf('id="mc-settings-deliberation"') < fn.indexOf('id="mc-settings-rename-input"'));
    // The class's value is selected, 30 when it has none; a locked row shows
    // the study's 30 alone.
    assert.match(fn, /const deliberationOptions = delibLocked\s*\n\s*\? mcDeliberationOptionsHtml\(30, true\)\s*\n\s*: mcDeliberationOptionsHtml\(cls \? cls\.deliberationSeconds : null, false\);/);
});

test('case 2: the handler validates, writes the class entry, and only saves classes', () => {
    const fn = body(HUB, 'function mcSettingsUpdateDeliberation(value) {');
    assert.match(fn, /if \(!mcValidDeliberationSeconds\(secs\)\)/);
    const iWrite = fn.indexOf('classes[idx].deliberationSeconds = secs;');
    const iSave = fn.indexOf('saveClasses(classes);');
    assert.notEqual(iWrite, -1, 'the value must land on the class entry');
    assert.ok(iWrite < iSave, 'and be written before the save');
    assert.match(fn, /hub\.mc\.settings\.delibSet/);
    for (const forbidden of [/saveConditionAssignments/, /setClassCondition/, /condition_assigned/,
        /marsvet-condition/, /events'\)\.add/]) {
        assert.doesNotMatch(fn, forbidden, 'a deliberation change touches no research apparatus');
    }
});

test('case 3: the hub accepts exactly the integers 10 to 60', () => {
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(body(HUB, 'function mcValidDeliberationSeconds(n) {'), ctx);
    for (const ok of [10, 15, 30, 45, 60]) assert.equal(ctx.mcValidDeliberationSeconds(ok), true, String(ok));
    for (const bad of [9, 61, 0, -5, 20.5, '20', null, undefined, NaN]) {
        assert.equal(ctx.mcValidDeliberationSeconds(bad), false, String(bad));
    }
});

test('case 4: saveClasses drops a value the rules would refuse, without mutating the input', () => {
    const save = body(HUB, 'function saveClasses(classes) {');
    assert.match(save, /let out = mcSanitiseClassSettings\(c\);/,
        'one bad value would get the whole fire-and-forget write refused');
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(body(HUB, 'function mcValidDeliberationSeconds(n) {'), ctx);
    vm.runInContext(body(HUB, 'function mcSanitiseClassSettings(c) {'), ctx);
    const bad = { name: 'A', week: 2, deliberationSeconds: 999 };
    const out = ctx.mcSanitiseClassSettings(bad);
    assert.equal('deliberationSeconds' in out, false);
    assert.equal(out.name, 'A');
    assert.equal(bad.deliberationSeconds, 999, 'the caller\'s object is left alone');
    const good = { name: 'B', deliberationSeconds: 20 };
    assert.equal(ctx.mcSanitiseClassSettings(good).deliberationSeconds, 20);
    assert.equal(ctx.mcSanitiseClassSettings({ name: 'C' }).deliberationSeconds, undefined);
});

test('case 5: the New class modal offers it, defaulting to 30, and stores only a change', () => {
    assert.match(HUB, /<label for="mc-v2-new-deliberation"[^>]*data-i18n="hub\.mc\.modal\.delib">Discussion time before a team decision<\/label>/);
    assert.match(HUB, /<select id="mc-v2-new-deliberation"/);
    const open = body(HUB, 'function mcV2OpenCreateClassModal() {');
    assert.match(open, /delibSel\.innerHTML = mcDeliberationOptionsHtml\(30\);/);
    const submit = body(HUB, 'function mcV2SubmitCreateClass() {');
    assert.match(submit, /if \(!mcValidDeliberationSeconds\(deliberationSeconds\)\)/);
    assert.match(submit, /if \(deliberationSeconds !== 30\) newClass\.deliberationSeconds = deliberationSeconds;/);
    assert.ok(submit.indexOf('newClass.deliberationSeconds') < submit.indexOf('saveClasses(classes);'));
});

// ── the student device ─────────────────────────────────────────────────────

test('case 6: app.js applies the setting before the week can return early', () => {
    const fn = body(APP, '_applyClassWeek(classes, opts = {}) {');
    const iTrack = fn.indexOf('this._applyClassTrack(matched);');
    const iSettings = fn.indexOf('this._applyClassSettings(matched);');
    const iWeekGuard = fn.indexOf('if (!Number.isInteger(matched.week)) return;');
    const iSameWeek = fn.indexOf('if (matched.week === previous) {');
    assert.notEqual(iSettings, -1, 'the class settings are never applied');
    assert.ok(iTrack < iSettings, 'after the class is matched and its track applied');
    assert.ok(iSettings < iWeekGuard, 'before the no-week return');
    assert.ok(iSettings < iSameWeek, 'and before the unchanged-week return');
});

test('case 7: _applyClassSettings caches a valid value and removes anything else', () => {
    const method = body(APP, '_applyClassSettings(cls) {');
    const run = (cls, ls) => {
        const ctx = { localStorage: ls, Number, String };
        vm.createContext(ctx);
        vm.runInContext('var o = { ' + method + ' };', ctx);
        ctx.o._applyClassSettings(cls);
        return ls;
    };
    assert.equal(run({ deliberationSeconds: 20 }, storage()).get('marsvet-deliberation-seconds'), '20');
    assert.equal(run({ deliberationSeconds: 60 }, storage()).get('marsvet-deliberation-seconds'), '60');
    for (const cls of [{}, { deliberationSeconds: 5 }, { deliberationSeconds: 61 },
        { deliberationSeconds: '20' }, { deliberationSeconds: 20.5 }, null]) {
        const ls = run(cls, storage({ 'marsvet-deliberation-seconds': '45' }));
        assert.equal(ls.has('marsvet-deliberation-seconds'), false,
            'a shared tablet must not keep another class\'s value: ' + JSON.stringify(cls));
    }
    // Blocked storage is survivable.
    assert.doesNotThrow(() => run({ deliberationSeconds: 20 }, storage({}, { throws: true })));
});

// ── the decision engine ────────────────────────────────────────────────────

test('case 8: the resolver clamps to 10..60 and falls back to 30', () => {
    const cases = [['20', 20], ['10', 10], ['60', 60], ['5', 30], ['61', 30], ['abc', 30],
        [undefined, 30], ['20.5', 30], [' 20', 30], ['', 30], ['999', 30]];
    for (const [stored, want] of cases) {
        const ls = storage(stored === undefined ? {} : { 'marsvet-deliberation-seconds': stored });
        const { ds } = decisionSystem(ls);
        assert.equal(ds.constructor.resolveDiscussionWindowSeconds(), want, JSON.stringify(stored));
    }
    const { ds } = decisionSystem(storage({}, { throws: true }));
    assert.equal(ds.constructor.resolveDiscussionWindowSeconds(), 30, 'unreadable storage is the default');
});

test('case 9: a fresh decision resolves its window once, before the clock starts', () => {
    const fn = body(DS, 'triggerDecision(decisionId) {');
    const iResolve = fn.indexOf('this.discussionWindowSeconds = DecisionSystem.resolveDiscussionWindowSeconds();');
    const iStart = fn.indexOf('this.startTimer();');
    assert.notEqual(iResolve, -1);
    assert.ok(iResolve < iStart, 'the clock must seed from this decision\'s window');
    // The resume branch returns before it, so a resumed decision keeps the
    // window it opened with.
    assert.ok(fn.indexOf('this.reopen();') < iResolve);
});

test('case 10: the clock seeds from and caps at the window in force', () => {
    const { ds } = decisionSystem(storage());
    ds.discussionWindowSeconds = 60;
    ds.startTimer();
    assert.equal(ds.discussionTime, 60, 'a fresh 60 s window');
    ds.startTimer(45);
    assert.equal(ds.discussionTime, 45, 'a 45 s remainder is not cut to 30');
    ds.startTimer(999);
    assert.equal(ds.discussionTime, 60, 'and no resume exceeds the window');
    ds.discussionWindowSeconds = 20;
    ds.startTimer(25);
    assert.equal(ds.discussionTime, 20);
    ds.discussionWindowSeconds = undefined;
    ds.startTimer();
    assert.equal(ds.discussionTime, 30, 'no window recorded is the default');
    ds.stopTimer();
});

test('case 11: the timeout analytic measures against the same window', () => {
    const { ds, events } = decisionSystem(storage());
    ds.optionsElement = { querySelectorAll: () => [] };
    ds.currentDecision = { id: 'd1' };
    ds.discussionWindowSeconds = 20;
    ds.discussionTime = 5;
    ds.onTimerEnd();
    const ev = events.find((e) => e.type === 'decision-timeout');
    assert.ok(ev, 'decision-timeout must still be dispatched');
    assert.equal(ev.detail.discussionTime, 15, '20 s window, 5 s left: 15 s spent discussing');
    // The window runs unseen (owner's test of 7 Dec 2026, second round: a
    // clock on the card read as ten seconds to decide). Its element stays,
    // hidden and empty, and its end says nothing on the card.
    const show = body(DS, 'updateTimerDisplay() {');
    assert.match(show, /this\.timerElement\.hidden = true;\s*this\.timerElement\.textContent = '';/);
    assert.doesNotMatch(body(DS, 'onTimerEnd() {'), /timeToDecide|animation/);
});

test('case 12: decision_made records the window on both ends of the bridge', () => {
    const select = body(DS, 'async selectOption(option, buttonElement) {');
    assert.match(select, /discussionWindowSeconds: this\.discussionWindowSeconds \|\| DISCUSSION_WINDOW_SECONDS,/);
    const recv = body(LA, 'trackDecisionWithConsensus(decisionData) {');
    assert.match(recv, /discussionWindowSeconds: decisionData\.discussionWindowSeconds,/,
        'la-module\'s field list drops anything it does not name');
    // Every pre-existing field is still there: the log stays backward compatible.
    for (const f of ['discussionDurationSeconds', 'timeToDecideSeconds', 'consensusReached',
        'timeToConsensusSeconds', 'votingPattern', 'voteCounts', 'expectedVotes', 'totalVotes',
        'dissenterRoles', 'isTie', 'tiedOptions']) {
        assert.match(recv, new RegExp(f + ': decisionData\\.' + f), f);
    }
});

test('case 13: a research-pinned class cannot change its window', () => {
    // The lock is one function, so the render and the handler cannot disagree.
    const lock = body(HUB, 'function mcDeliberationLocked(className) {');
    assert.match(lock, /return !!mcClassPinnedCondition\(className\);/);
    const fn = body(HUB, 'function mcRenderSettingsSubtab() {');
    assert.match(fn, /const delibLocked = mcDeliberationLocked\(selected\);/);
    assert.match(fn, /onchange="mcSettingsUpdateDeliberation\(this\.value\)" \$\{delibLocked \? 'disabled' : ''\}/);
    assert.match(fn, /hub\.mc\.settings\.delibHelpLocked/, 'a locked row says why');
    // No message asks the teacher to restore 30 by hand any more: a research
    // device runs 30 whatever the class stores (case 14).
    for (const src of [HUB, read('ar-app/js/hub-i18n.js')]) {
        assert.ok(!src.includes('delibHelpStray') && !src.includes('delibStray'));
    }
    const handler = body(HUB, 'function mcSettingsUpdateDeliberation(value) {');
    const iLock = handler.indexOf('if (mcDeliberationLocked(selected)) {');
    assert.notEqual(iLock, -1, 'the handler refuses while locked');
    assert.ok(iLock < handler.indexOf('saveClasses(classes);'));
    assert.doesNotMatch(handler, /delete classes\[idx\]\.deliberationSeconds/,
        'a value stored before the pin is kept');
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(body(HUB, 'function mcValidDeliberationSeconds(n) {'), ctx);
    ctx.hubT = (k, d) => d;
    vm.runInContext(body(HUB, 'function mcDeliberationOptionsHtml(selected, defaultOnly) {'), ctx);
    const values = (html) => [...html.matchAll(/value="(\d+)"/g)].map((m) => Number(m[1]));
    assert.deepEqual(values(ctx.mcDeliberationOptionsHtml(30, true)), [30], 'what the locked row offers');
    assert.deepEqual(values(ctx.mcDeliberationOptionsHtml(45, true)), [30, 45]);
    assert.equal(values(ctx.mcDeliberationOptionsHtml(20, false)).length, 11);
    // The modal keeps the default while an arm is chosen.
    const submit = body(HUB, 'function mcV2SubmitCreateClass() {');
    assert.match(submit, /if \(!CONDITION_LABELS\[condition\]\) \{\s*\n\s*if \(deliberationSeconds !== 30\) newClass\.deliberationSeconds = deliberationSeconds;/);
});

// ── a research arm always runs the study's 30 seconds ──────────────────────

const ARMS = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'];

test('case 14: a device that carries a research arm resolves 30 s whatever the class cached', () => {
    const resolveWith = (ls, extra) => decisionSystem(ls, extra).ds.constructor.resolveDiscussionWindowSeconds();
    const blob = (condition) => JSON.stringify({ condition, setAt: '2026-01-05T09:00:00.000Z', setBy: 'team_doc_watch' });
    const noWrites = { setCondition() { throw new Error('the resolver must not set a condition'); } };
    for (const arm of ARMS) {
        // The arm ConditionSystem persisted, the copy scene-viewer.html reads.
        const ls = storage({ 'marsvet-deliberation-seconds': '20', 'marsvet-condition': blob(arm) });
        assert.equal(resolveWith(ls), 30, arm + ' stored on the device');
        assert.equal(ls.get('marsvet-condition'), blob(arm), 'the arm is only read');
        assert.equal(ls.get('marsvet-deliberation-seconds'), '20', 'and the cache is left alone');
        // ConditionSystem's in-memory arm, before anything is stored.
        const live = { ...noWrites, getCondition: () => arm };
        assert.equal(resolveWith(storage({ 'marsvet-deliberation-seconds': '20' }), { ConditionSystem: live }), 30,
            arm + ' in memory');
    }
    // No arm: the class's value, exactly as before.
    const cached = (more = {}) => storage({ 'marsvet-deliberation-seconds': '20', ...more });
    assert.equal(resolveWith(cached()), 20, 'nothing stored');
    assert.equal(resolveWith(cached(), { ConditionSystem: { ...noWrites, getCondition: () => null } }), 20,
        'ConditionSystem holds no arm');
    assert.equal(resolveWith(cached({ 'marsvet-condition': blob(null) })), 20, 'a stored blob without an arm');
    assert.equal(resolveWith(cached({ 'marsvet-condition': '{not json' })), 20, 'a corrupt blob is no arm');
    assert.equal(resolveWith(cached({ 'marsvet-condition': blob('not_assigned') })), 20,
        'only AR_* and PAPER_* values are arms');
    // decision_made records the resolved window (case 12), so a research
    // decision now logs discussionWindowSeconds: 30.
    const fn = body(DS, 'static resolveDiscussionWindowSeconds() {');
    assert.ok(fn.indexOf('_deviceResearchArm()') < fn.indexOf("localStorage.getItem('marsvet-deliberation-seconds')"),
        'the arm is asked before the class value is read');
    const arm = body(DS, 'static _deviceResearchArm() {');
    assert.doesNotMatch(arm, /setCondition|setItem|removeItem/, 'reads only');
});

test('case 15: app.js caches no class window for a team that carries a research arm', () => {
    const method = body(APP, '_applyClassSettings(cls) {');
    const run = (cls, ls, getTeamById) => {
        const ctx = { localStorage: ls, window: { TeamManager: { getTeamById } } };
        vm.createContext(ctx);
        vm.runInContext('var o = { teamId: "t", ' + method + ' };', ctx);
        ctx.o._applyClassSettings(cls);
        return ls;
    };
    for (const condition of ARMS) {
        const ls = run({ deliberationSeconds: 20 }, storage({ 'marsvet-deliberation-seconds': '20' }),
            () => ({ id: 't', condition }));
        assert.equal(ls.has('marsvet-deliberation-seconds'), false,
            condition + ': nothing cached, and a value cached before the arm goes');
    }
    // A team with no arm, or no team record, follows the class as before.
    assert.equal(run({ deliberationSeconds: 20 }, storage(), () => ({ id: 't' }))
        .get('marsvet-deliberation-seconds'), '20');
    assert.equal(run({ deliberationSeconds: 20 }, storage(), () => null).get('marsvet-deliberation-seconds'), '20');
    assert.equal(run({ deliberationSeconds: 20 }, storage(), () => { throw new Error('no cache'); })
        .get('marsvet-deliberation-seconds'), '20', 'a failed lookup is no arm; the resolver still guards the device');
    // The same team-record check the briefing makes. (Updated when the
    // briefing came to ask the one visibility predicate: the check moved
    // into _visibilityCondition, where an armed team's value is the
    // role-divided default, AR_ASYM, instead of a bare false.)
    assert.match(method, /teamArmed = !!\(team && team\.condition\);/);
    assert.match(body(APP, '_visibilityCondition(condition) {'), /if \(team && team\.condition\) return 'AR_ASYM';/);
});

/** The hub's real Settings pane for one class, rendered into a stand-in. */
function renderSettings({ cls, pin = null, teams = [] }) {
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
        TeamManager: { getAllTeams: () => teams },
        getClasses: () => [cls],
        getConditionAssignments: () => (pin ? { [cls.name]: { condition: pin } } : {}),
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    // The English the teacher reads comes from the table, as on the page.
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
        // The CEFR level row (never locked) renders with the rest.
        body(HUB, 'function mcValidCefrLevel(level) {'),
        body(HUB, 'function mcCefrLevels() {'),
        body(HUB, 'function mcCefrLevelOptionsHtml(selected) {'),
        body(HUB, 'function mcClassInfoShared(cls, pin) {'),
        body(HUB, 'function mcRenderSettingsSubtab() {'),
        'mcRenderSettingsSubtab();',
    ].join('\n'), ctx);
    const html = pane.innerHTML;
    const at = html.indexOf('Discussion time before a team decision</div>');
    assert.notEqual(at, -1, 'the deliberation row rendered');
    const row = html.slice(at, html.indexOf('</select>', at) + '</select>'.length);
    const select = row.slice(row.indexOf('<select id="mc-settings-deliberation"'));
    return {
        help: row.slice(0, row.indexOf('<select')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        disabled: /^<select[^>]*\sdisabled\s/.test(select),
        options: [...select.matchAll(/<option value="(\d+)" (selected)?>([^<]*)<\/option>/g)]
            .map((m) => ({ value: Number(m[1]), selected: !!m[2], text: m[3] })),
    };
}

test('case 16: the locked row shows what research students get, 30 seconds, and keeps the stored value', () => {
    const cls = { name: 'Pinned 2B', week: 2, deliberationSeconds: 20 };
    for (const pin of ARMS) {
        const r = renderSettings({ cls, pin });
        assert.equal(r.disabled, true, pin + ': read-only');
        assert.deepEqual(r.options, [{ value: 30, selected: true, text: '30 seconds (default)' }],
            pin + ': 30 seconds, not the stored 20');
        assert.match(r.help, /while it is assigned, students use the study's 30 seconds/);
        assert.doesNotMatch(r.help, /20 seconds|restore/);
    }
    assert.equal(cls.deliberationSeconds, 20, 'rendering changes nothing stored');
    // Unpinned, the class's own value shows and can be changed.
    let r = renderSettings({ cls });
    assert.equal(r.disabled, false);
    assert.deepEqual(r.options.filter((o) => o.selected).map((o) => o.value), [20]);
    assert.equal(r.help, 'Discussion time before a team decision How long a team discusses before it can submit '
        + 'a group decision. It ends early once every teammate has suggested an answer.');
    // Unpinned, but teams already carry an arm (the Teams tab, or a pin since
    // cleared): the row says those students keep 30.
    r = renderSettings({ cls, teams: [{ id: 'a', condition: 'AR_ASYMMETRIC' }, { id: 'b' }] });
    assert.equal(r.disabled, false);
    assert.match(r.help, /Some teams in the class already carry a research arm, so their students keep the study's 30 seconds\.$/);
});

test('case 17: while locked the handler saves nothing, whatever is picked', () => {
    const handler = body(HUB, 'function mcSettingsUpdateDeliberation(value) {');
    const run = ({ pin, value }) => {
        const saved = [];
        let repaints = 0;
        const ctx = {
            AppState: { getSelectedClassName: () => 'K' },
            getClasses: () => [{ name: 'K', week: 2, deliberationSeconds: 20 }],
            saveClasses: (c) => saved.push(c),
            getConditionAssignments: () => (pin ? { K: { condition: pin } } : {}),
            mcRenderSettingsSubtab: () => { repaints++; },
            mcSettingsShowStatus() {},
            hubT: (k, d) => d,
        };
        ctx.window = ctx;
        vm.createContext(ctx);
        vm.runInContext([
            body(HUB, 'const CONDITION_LABELS = {') + ';',
            body(HUB, 'function mcClassPinnedCondition(className) {'),
            body(HUB, 'function mcValidDeliberationSeconds(n) {'),
            body(HUB, 'function mcDeliberationLocked(className) {'),
            handler,
            'mcSettingsUpdateDeliberation(' + JSON.stringify(value) + ');',
        ].join('\n'), ctx);
        return { saved, repaints };
    };
    for (const pin of ARMS) {
        for (const value of ['30', '45', '20']) {
            const r = run({ pin, value });
            assert.equal(r.saved.length, 0, `${pin} ${value}: nothing saved, the stored 20 is kept`);
            assert.equal(r.repaints, 1, 'the row snaps back to 30');
        }
    }
    const open = run({ pin: null, value: '45' });
    assert.equal(open.saved.length, 1);
    assert.equal(open.saved[0][0].deliberationSeconds, 45, 'unpinned, the change is saved as before');
});
