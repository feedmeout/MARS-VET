/**
 * A study arm belongs to the team it was set for.
 *
 * The phone kept the arm of its last team when the teacher took the student
 * off it. In a class without an arm nothing wrote over it: the phone hid the
 * teacher's own story, showed the first words of an edited one, and after a
 * paper class it went on sending the student to the paper page.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { appSource, loadFn, loadMethod, repoSource } from './source.mjs';

const app = appSource();
const progress = repoSource('ar-app/js/pages/student-progress/progress.js');
const noop = () => {};

function phone(seed = {}) {
    const store = new Map(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]));
    const localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
    const window = { localStorage, addEventListener: noop, dispatchEvent: noop };
    const context = vm.createContext({ window, localStorage, console: { log: noop, warn: noop, error: noop },
        document: { addEventListener: noop, getElementById: () => null }, CustomEvent: class {} });
    for (const file of ['condition-system.js', 'custom-scenes.js']) vm.runInContext(repoSource('ar-app/js/' + file), context);
    window.ConditionSystem.currentCondition = seed['marsvet-condition']?.condition || null;
    return { window, localStorage, store };
}

const arm = (condition, teamId = 'T001') => ({ 'marsvet-condition': { condition, teamId } });
const own = { id: 'custom-x', locations: [] };

test('a student taken off a team leaves its arm behind', () => {
    const p = phone(arm('PAPER_SYMMETRIC'));
    const student = { teamId: 'T001', _teardownRoleCoord: noop, _clearLiveSessionEnded: noop, _endHandedIn: noop, showScreen: noop, updateStartButton: noop };
    loadMethod(app, '_onTeamMembershipLost', { window: p.window, localStorage: p.localStorage, console: { warn: noop } })
        .call(student, 'removed-from-team');
    assert.equal(p.store.has('marsvet-condition'), false);
    assert.equal(p.window.ConditionSystem.isPaperAuthoritative(), false);
    assert.equal(p.window.CustomScenes.forStudent(own, undefined), own);
});

test('the next team starts without the arm of the last one, and keeps its own', () => {
    for (const [teamId, kept] of [['T002', null], ['T001', 'AR_SYMMETRIC']]) {
        const p = phone(arm('AR_SYMMETRIC'));
        p.window.TeamManager = { getTeamById: () => ({ id: teamId }) };
        loadMethod(app, 'loadConditionFromClassAssignment', { window: p.window, localStorage: p.localStorage, TeamManager: p.window.TeamManager })
            .call({ teamId, teamName: 'Team Atlas', maybeShowPaperNotice: noop });
        assert.equal(p.window.ConditionSystem.getCondition(), kept);
        assert.equal(p.store.has('marsvet-condition'), !!kept);
    }
});

test('a phone that already carries another team\'s arm is put right when the app opens', () => {
    const open = (team) => {
        const p = phone({ ...arm('PAPER_ASYMMETRIC'), ...(team ? { 'marsvet-team': { teamId: team } } : {}) });
        const student = new Proxy({}, { get: (o, k) => (k in o ? o[k] : noop) });
        try {
            loadMethod(app, 'loadSavedData', { window: p.window, localStorage: p.localStorage, console: { warn: noop },
                document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] } }).call(student);
        } catch (e) { /* the rest of the start needs the page */ }
        return p.window.ConditionSystem.isPaperAuthoritative();
    };
    assert.equal(open('T002'), false);
    assert.equal(open('T001'), true, 'its own team is still on paper');
    assert.equal(open(null), true, 'a paper student has no saved team: the arm is what brings them to their page');
});

async function paperPage({ teams, stored = arm('PAPER_ASYMMETRIC'), email = 'Student@Example.org' }) {
    const p = phone(stored);
    let went = null, asked = null;
    await loadFn(progress, 'leaveCorrectedPaperArm', {
        safeParseStored: (k, fallback) => JSON.parse(p.localStorage.getItem(k) || 'null') ?? fallback,
        signInRestored: async () => {}, localStorage: p.localStorage,
        window: { location: { replace: to => { went = to; } } },
        firebase: { apps: [{}], auth: () => ({ currentUser: email ? { email } : null }), firestore: () => ({ collection: () => ({
            where: (...by) => ({ get: async (from) => {
                asked = [...by, from.source];
                if (!teams) throw new Error('offline');
                return { docs: teams.map(t => ({ data: () => t })) };
            } })
        }) }) }
    })();
    return { went, asked, kept: p.store.has('marsvet-condition') };
}

test('a paper class corrected to the app: the phone goes back to the app', async () => {
    for (const condition of ['AR_ASYMMETRIC', undefined]) {
        const r = await paperPage({ teams: [{ condition }, { condition: 'PAPER_SYMMETRIC', isActive: false }] });
        assert.deepEqual(r, { went: 'index.html', asked: ['roster', 'array-contains', 'student@example.org', 'server'], kept: false });
    }
});

test('a paper student stays on the paper page while their team is on paper, or nothing says otherwise', async () => {
    for (const teams of [[{ condition: 'PAPER_SYMMETRIC' }], [{ condition: 'AR_SYMMETRIC' }, { condition: 'PAPER_ASYMMETRIC' }], [], null]) {
        const r = await paperPage({ teams });
        assert.equal(r.went, null);
        assert.equal(r.kept, true);
    }
    assert.equal((await paperPage({ teams: [{}], email: '' })).asked, null, 'signed out');
    assert.equal((await paperPage({ teams: [{}], stored: arm('AR_SYMMETRIC') })).asked, null, 'not a paper student');
});
