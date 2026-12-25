/**
 * The Teams tab does not say "No teams" before the server has answered.
 *
 * On a computer that never opened the class, the list of teams starts empty and
 * is read from the server, which takes seconds on a slow school line. In that
 * time the tab said that the class has no teams and offered "Create Teams", and
 * the list of students counted everybody as waiting. Now both say that they are
 * loading. When the server gives no answer, the next visit to the tab asks
 * again: before, the tab asked once, and the class stayed empty until the page
 * was loaded again.
 *
 * Fails against the unmodified tree: 3 of 5 (the other two hold what stays).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, repoSource, fn } from './source.mjs';

const HUB = hubSource();

/** The real panel over a list of teams and the hub's "being read" mark. */
function panel(teams, reading) {
    const box = { innerHTML: '' };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        document: { getElementById: () => box, querySelectorAll: () => [], addEventListener() {} },
        localStorage: { getItem: () => null, setItem() {} },
        TeamManager: { getAllTeams: () => teams, getTeamStats: () => ({ total: teams.length, full: 0 }) },
    };
    ctx.window = ctx;
    ctx.__mcTeamsHydrating = reading;
    vm.createContext(ctx);
    vm.runInContext(repoSource('ar-app/js/team-manager-ui.js') + '\nthis.UI = TeamManagerUI;', ctx);
    Object.assign(ctx.UI, { _resolveClassId: () => 'C01', _getClassPin: () => null, _conditionPickerHtml: () => '', _esc: (s) => s, _renderTeamsView: () => 'THE TEAMS' });
    ctx.UI.renderTeacherPanel('box', 'Class A');
    return box.innerHTML;
}

test('while the class is being read, an empty list says that it is loading', () => {
    const html = panel([], 'C01');
    assert.match(html, /Loading/);
    assert.doesNotMatch(html, /No teams|Create Teams/);
});

test('once it is read, or while another class is, an empty class says so', () => {
    for (const reading of [null, undefined, 'C02']) assert.match(panel([], reading), /No teams[\s\S]*Create Teams/);
});

test('teams kept on the computer show at once', () => {
    assert.match(panel([{ id: 'T001' }], 'C01'), /THE TEAMS/);
});

/** The hub's Teams tab with the answers the server gives, one a visit. */
function tab(answers) {
    let asked = 0;
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        document: { getElementById: (id) => (id === 'mc-teams-container' ? { innerHTML: '' } : null) },
        hubT: (k, f) => f,
        mcReconcileClassCondition() {},
        mcMaybeSeedSandboxTeam() {},
        AppState: { getSelectedClassName: () => 'Class A', getSelectedClassSpecId: () => 'C01' },
        TeamManager: { refreshClassTeamsFromCloud: async () => answers[asked++] },
        TeamManagerUI: { renderTeacherPanel() {} },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(fn(HUB, 'mcRenderTeamsSubtab') + '\nthis.visit = mcRenderTeamsSubtab;', ctx);
    return { asked: () => asked, visit: async () => { ctx.visit(); await new Promise((r) => setImmediate(r)); } };
}

test('no answer from the server: the next visit asks again, and an answer is kept', async () => {
    const t = tab([{ ok: false, teams: [] }, { ok: true, teams: [] }]);
    await t.visit();
    await t.visit();
    assert.equal(t.asked(), 2);
    await t.visit();
    assert.equal(t.asked(), 2, 'one read for a class whose teams were read');
});

test('the list of students waits for the teams too', () => {
    const start = HUB.indexOf('\n            paint(className) {', HUB.indexOf('window.MCStudentRoster = {'));
    const body = HUB.slice(start, HUB.indexOf('} else if (students.length === 0) {', start));
    // The first half of the real method: which of its bodies it chooses.
    const choose = new Function('document', 'hubT', 'window', `return ({ ${body.trim()} } return body; } });`)(
        { getElementById: () => ({}) }, (k, f) => f, { __mcTeamsHydrating: 'C01' });
    const list = (teams, id) => Object.assign(choose, {
        _error: null, _students: [{ email: 'a@x.test' }], _teams: () => teams, _resolveFilterId: () => id, _esc: (s) => s,
    }).paint('Class A');
    assert.match(String(list([], 'C01')), /Loading students/);
    assert.equal(list([], 'C02'), undefined, 'another class is being read: the list is drawn');
    assert.equal(list([{ id: 'T001' }], 'C01'), undefined, 'the teams are known: the list is drawn');
});
