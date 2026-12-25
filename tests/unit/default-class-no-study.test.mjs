/**
 * A class outside a study is not told that it is in one.
 *
 * The hub seeds the Default Class with one ready team, and stamps that team
 * with an arm so that there is one to try (TeamManager.ensureSandboxTeam).
 * The class's Settings took any team in an arm for a team in a study, so
 * every new teacher read three times that "some teams in the class are part
 * of a research study". The ready team does keep its own Information,
 * discussion time and scoring, so the row names the team and what it has.
 * The words about a study stay where one was really set: a pinned class, or
 * any other team in an arm.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource } from './source.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const STUDY = /study|research|condition|μελέτη|έρευν|ερευν|συνθήκη/i;

/** A top-level statement of the hub, from its signature to its closing brace. */
function body(sig) {
    const i = HUB.indexOf(sig);
    assert.notEqual(i, -1, 'missing: ' + sig);
    let depth = 0;
    for (let j = HUB.indexOf('{', i + sig.length - 1); j < HUB.length; j++) {
        if (HUB[j] === '{') depth++;
        else if (HUB[j] === '}') { depth--; if (depth === 0) return HUB.slice(i, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/** The real TeamManager over an empty browser, with nobody else's teams in it. */
function teamManager() {
    const m = new Map();
    const localStorage = {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => m.set(k, String(v)),
        removeItem: (k) => m.delete(k),
    };
    const firebase = { apps: [{}], auth: () => ({ currentUser: { uid: 'teacher-A' } }) };
    const win = { localStorage, firebase, addEventListener() {}, dispatchEvent() {} };
    const ctx = {
        window: win, localStorage, firebase, document: { addEventListener() {} },
        CustomEvent: class {}, console: { log() {}, warn() {}, error() {} },
    };
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/pseudonymised-ids.js'), ctx);
    vm.runInContext(read('ar-app/js/team-manager.js'), ctx);
    return win.TeamManager;
}

/**
 * The help lines of the three rows a team's arm decides, as the Settings tab
 * draws them: { ordinary, research } is what each view shows.
 */
function settings({ name = 'Default Class', teams, pins = {}, strings = null }) {
    const pane = {};
    const TM = { ...teams.TM, getAllTeams: () => teams.list };
    const ctx = {
        window: { AppState: null, TeamManager: TM },
        AppState: { getSelectedClassName: () => name, getClassSpecId: () => 'C00' },
        TeamManager: TM,
        document: {
            body: { classList: { contains: () => false } },
            getElementById: (id) => (id === 'mc-sub-settings' ? pane : null),
        },
        getClasses: () => [{ name, specId: 'C00', isDefault: name === 'Default Class' }],
        getConditionAssignments: () => pins,
        CONDITION_LABELS: { AR_ASYMMETRIC: 1, AR_SYMMETRIC: 1, PAPER_ASYMMETRIC: 1, PAPER_SYMMETRIC: 1 },
        MV: { html: { escape: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') } },
        hubT: (key, fallback) => (strings ? strings(key) : fallback),
    };
    ctx.window.AppState = ctx.AppState;
    vm.createContext(ctx);
    for (const f of ['mcValidDeliberationSeconds(n)', 'mcDeliberationOptionsHtml(selected, defaultOnly)',
        'mcDeliberationLocked(className)', 'mcValidLeaderboardWeights(id)', 'mcLeaderboardPresets()',
        'mcLeaderboardWeightsOptionsHtml(selected, defaultOnly)', 'mcLeaderboardWeightsLocked(className)',
        'mcValidCefrLevel(level)', 'mcCefrLevels()', 'mcCefrLevelOptionsHtml(selected)',
        'mcClassInfoShared(cls, pin)', 'mcClassPinnedCondition(className)', 'mcRenderSettingsSubtab()']) {
        vm.runInContext(body('function ' + f + ' {'), ctx);
    }
    vm.runInContext('mcRenderSettingsSubtab()', ctx);
    const rows = ['info', 'deliberation', 'weights'].map((id) => {
        const end = pane.innerHTML.indexOf('id="mc-settings-' + id + '-status"');
        assert.notEqual(end, -1, id + ' row is drawn');
        return pane.innerHTML.slice(pane.innerHTML.lastIndexOf('class="mc-set-help"', end), end);
    });
    const only = (html, gone) => html.replace(new RegExp('<span class="mv-' + gone + '-only">[\\s\\S]*?</span>', 'g'), '');
    return { ordinary: rows.map((r) => only(r, 'research')), research: rows.map((r) => only(r, 'ordinary')) };
}

/** A new teacher's Default Class: its seeded team, then `more`. */
function seeded(...more) {
    const TM = teamManager();
    const ready = TM.ensureSandboxTeam('C00', null);
    return { TM, list: [ready, ...more], ready };
}

test('a new teacher reads nothing about a study in the Default Class: the ready team is named instead', () => {
    const teams = seeded({ id: 'T002', name: 'Ice', code: 'MARS-AAAA', condition: null });
    assert.equal(teams.ready.condition, 'AR_ASYMMETRIC', 'the ready team keeps the arm it is seeded with');
    const { ordinary, research } = settings({ teams });
    for (const row of ordinary) assert.doesNotMatch(row, STUDY);
    assert.match(ordinary[0], /“Test Team”, the team that comes ready with the class, always has role-divided information\./);
    assert.match(ordinary[1], /“Test Team”, the team that comes ready with the class, always has 30 seconds\./);
    assert.match(ordinary[2], /“Test Team”, the team that comes ready with the class, is always scored with Standard\./);
    for (const row of research) assert.match(row, /already carry a research condition/, 'research mode keeps its own note');
});

test('the same in Greek, and a team name is text on the page', () => {
    const win = {};
    const ctx = {
        window: win, localStorage: { getItem: () => null, setItem() {} }, console,
        document: { readyState: 'loading', addEventListener() {}, documentElement: {}, querySelectorAll: () => [] },
    };
    win.addEventListener = () => {};
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/hub-i18n.js'), ctx);
    const teams = seeded();
    teams.ready.name = '<b>$&</b> (MARS-1234)';
    const { ordinary } = settings({ teams, strings: (key) => win.HubI18n.map[key].el });
    for (const row of ordinary) {
        assert.doesNotMatch(row, STUDY);
        assert.ok(row.includes('Η ομάδα «&lt;b&gt;$&amp;&lt;/b&gt;», που υπάρχει έτοιμη στην τάξη,'), row);
    }
});

test('a class with no team in an arm says nothing about teams', () => {
    const { ordinary } = settings({ name: 'Class 3B', teams: { TM: teamManager(), list: [{ id: 'T002', name: 'Ice', code: 'MARS-AAAA', condition: null }] } });
    for (const row of ordinary) {
        assert.doesNotMatch(row, STUDY);
        assert.doesNotMatch(row, /comes ready/);
    }
});

test('where a study was set, the page still says so', () => {
    const inArm = { id: 'T002', name: 'Ice', code: 'MARS-AAAA', condition: 'AR_SYMMETRIC' };
    const teamsLine = /Some teams in the class are part of a research study/;
    for (const row of settings({ teams: seeded(inArm) }).ordinary) assert.match(row, teamsLine);
    for (const row of settings({ name: 'Class 3B', teams: { TM: teamManager(), list: [inArm] } }).ordinary) assert.match(row, teamsLine);
    // A pin moved the ready team to another arm, and was cleared since.
    const moved = seeded();
    moved.ready.condition = 'AR_SYMMETRIC';
    for (const row of settings({ teams: moved }).ordinary) assert.match(row, teamsLine);
    // A pinned class.
    for (const row of settings({ teams: seeded(), pins: { 'Default Class': { condition: 'AR_ASYMMETRIC' } } }).ordinary) {
        assert.match(row, /Fixed because the class is part of a research study\./);
    }
});
