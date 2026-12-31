// Fails against the unmodified tree: 19 of 19.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { repoSource, loadFn, loadMethod, loadUmd } from './source.mjs';

const hub = repoSource('ar-app/js/pages/hub/controller.js');
const dashboard = repoSource('ar-app/teacher-dashboard/dashboard.js');
const progress = repoSource('ar-app/js/pages/student-progress/progress.js');
const noop = () => {};
const t = (key, fallback) => fallback;
const quiet = { log: noop, warn: noop, error: noop };
const uid = 'teacher';
const user = { uid, email: 'test@example.org' };
const auth = () => ({ currentUser: user });
const firebase = { auth, firestore: { FieldValue: { serverTimestamp: Date.now, arrayRemove: id => ({ remove: id }) } } };
const bounded = { hubWithTimeout: loadFn(hub, 'hubWithTimeout'), HUB_SAVE_TIMEOUT_MS: 25,
    hubSaveRefused: loadFn(hub, 'hubSaveRefused', { hubT: t, hubErrorText: loadFn(hub, 'hubErrorText', { hubT: t }) }) };
const pending = () => new Promise(() => {});
const storage = () => {
    const data = new Map();
    return { getItem: k => data.get(k) || null, setItem: (k, v) => data.set(k, v) };
};

function classes(run) {
    const localStorage = storage(), writes = [], messages = [];
    const remote = [{ name: 'Old', specId: 'C01' }, { name: 'Other', specId: 'C02', week: 5 }];
    const ref = { set: async data => { writes.push(data); } };
    const db = {
        collection: () => ({ doc: () => ref }),
        runTransaction: run || (async f => f({
            get: async () => ({ exists: true, data: () => ({ classes: remote }) }),
            set: (r, data) => {
                writes.push(data);
                remote.splice(0, remote.length, ...data.classes);
            }
        }))
    };
    const AppState = { getSelectedClassName: () => 'New' };
    const scope = {
        ...bounded, db, localStorage, window: { currentTeacher: user, AppState }, AppState, console: quiet,
        hubT: t, mvToast: msg => messages.push(msg), mvAlert: msg => messages.push(msg),
        mcSettingsShowStatus: (id, msg) => messages.push(msg), mcSanitiseClassSettings: c => c,
        mcRenderClassList: noop, mcRenderDetailHeader: noop, currentSession: null,
        mcValidCefrLevel: () => true, getClasses: () => [{ name: 'New', specId: 'C01' }]
    };
    scope.mcSameClassName = loadFn(hub, 'mcSameClassName', {});
    scope.saveClasses = loadFn(hub, 'saveClasses', scope);
    return { scope, writes, messages, remote };
}

test('R2-MV-03: renaming an unstamped cloud class replaces its previous name', async () => {
    const { scope, writes, remote } = classes();
    delete remote[0].specId;
    scope.AppState.getSelectedClassName = () => 'Old';
    scope.AppState.setSelectedClass = noop;
    await loadFn(hub, 'mcSettingsRenameClass', {
        ...scope, getClasses: () => [{ name: 'Old', specId: 'C01' }],
        document: { getElementById: () => ({ value: 'New' }) }
    })();
    assert.deepEqual(writes[0].classes.map(c => [c.name, c.specId]), [['New', 'C01'], ['Other', 'C02']]);
});

test('two class names that read alike are one name', () => {
    const same = loadFn(hub, 'mcSameClassName', {});
    assert.equal(same('Β Τουρισμού', 'Β  τουρισμού '), true);
    assert.equal(same('Β Τουρισμού', 'Β2 Τουρισμού'), false);
    assert.equal(same('', undefined), false);
});

test('MV-X-17: creating and deleting stop on refusal and continue on a late confirmation', async () => {
    for (const create of [true, false]) {
        for (const timeout of [false, true]) {
            let finish;
            const { scope, messages } = classes(timeout ? () => new Promise(resolve => { finish = resolve; }) : async () => { throw new Error('denied'); });
            const selected = [], status = {};
            scope.AppState.setSelectedClass = name => selected.push(name);
            const ids = { 'mc-v2-new-name': { value: 'Created' }, 'mc-new-class-status': status };
            const pins = { New: {} };
            // The line under Delete says that the save is on its way (class-saving.test.mjs).
            scope.mcSettingsShowStatus = noop;
            const saving = loadFn(hub, create ? 'mcV2SubmitCreateClass' : 'mcSettingsDeleteClass', {
                ...scope, mvConfirm: async () => true, mcValidDeliberationSeconds: () => true,
                mcV2GetSelectedRadio: name => (name === 'mc-v2-track' ? 'tourism' : ''),
                mcV2CloseCreateClassModal: noop, mcV2ApplyMode: noop, mcV2RenderClassScreen: noop,
                CONDITION_LABELS: {}, getConditionAssignments: () => pins, saveConditionAssignments: noop,
                document: { getElementById: id => ids[id], querySelectorAll: () => [] }, setTimeout: noop,
                mcActiveSubtab: '', mcTabChosen: false
            })();
            if (timeout) {
                await new Promise(resolve => setTimeout(resolve, 50));
                assert.match(messages[0], /syncing/i);
                assert.deepEqual(selected, []);
                assert.ok('New' in pins);
                assert.equal(status.textContent, undefined);
                finish();
            }
            await saving;
            assert.match(messages[0], timeout ? /syncing/i : /could not/i);
            assert.deepEqual(selected, timeout ? [create ? 'Created' : null] : []);
            if (!create) assert.equal('New' in pins, !timeout);
            if (!timeout) assert.equal(status.textContent, undefined);
        }
    }
});

test('R2-MV-02: the grade and feedback survive a list refresh until the row closes', async () => {
    let row;
    const fields = {}, pending = { querySelector: () => row }, graded = {};
    const button = { insertAdjacentElement(_, el) { row = el; }, focus: noop };
    const document = {
        getElementById: id => id === 'mc-pending-submissions' ? pending : graded,
        querySelector: () => button,
        createElement: () => ({ ...node(), remove() { row = null; }, querySelector: key => fields[key] ||= { ...node(), focus: noop } })
    };
    const scope = { document, hubT: t, window: {}, _mcGradingLoadGen: 0 };
    const answer = loadFn(hub, 'mcGradeRow', scope)('Grade', '', { gid: 'g0', note: { value: '' }, opened: { value: '', note: '' } });
    fields.input.value = '18/20';
    fields.textarea.value = 'Specific feedback';
    await loadFn(hub, 'mcLoadPendingSubmissions', scope)();
    assert.equal(pending.innerHTML, undefined);
    row.submit({ preventDefault: noop });
    assert.deepEqual(await answer, { value: '18/20', note: 'Specific feedback' });
    assert.match(pending.innerHTML, /Pick a class/);
});

test('MV-X-07 merges a renamed class by id and removes only the deleted class', async () => {
    const { scope, writes } = classes();
    const list = scope.getClasses();
    await scope.saveClasses(list, list[0]);
    assert.deepEqual(writes[0].classes.map(c => c.name), ['New', 'Other']);
    await scope.saveClasses([], list[0], true);
    assert.deepEqual(writes[1].classes.map(c => c.name), ['Other']);
});

test('MV-X-07 an offline browser cannot queue a replacement of the whole class list', async () => {
    let calls = 0;
    const { scope, writes } = classes(async () => { calls++; throw Object.assign(new Error('offline'), { code: 'unavailable' }); });
    const list = scope.getClasses();
    assert.equal(await scope.saveClasses(list, list[0]), false);
    assert.equal(calls, 1);
    assert.deepEqual(writes, []);
});

test('MV-X-17 week and CEFR wait for the write and distinguish timeout from refusal', async () => {
    for (const [name, value] of [['mcSettingsUpdateWeek', '3'], ['mcSettingsUpdateCefrLevel', 'A2']]) {
        for (const slow of [true, false]) {
            let refuse;
            const { scope, writes, messages } = classes(slow ? () => new Promise((_res, reject) => { refuse = reject; }) : async () => { throw new Error('denied'); });
            const result = loadFn(hub, name, scope)(value);
            assert.deepEqual(messages, []);
            if (slow) {
                await new Promise(resolve => setTimeout(resolve, 50));
                assert.equal(messages.length, 1);
                assert.match(messages[0], /syncing/i);
                refuse(new Error('denied'));
            }
            await result;
            assert.equal(messages.length, slow ? 2 : 1);
            assert.match(messages[messages.length - 1], /could not/i);
            assert.equal(writes.length, 0);
        }
    }
});

function node() {
    return { children: [], appendChild(el) { this.children.push(el); this.firstChild ||= el; },
        addEventListener(type, cb) { this[type] = cb; }, setAttribute: noop };
}

test('MV-X-16 AR and ordinary classes open the camera cards with the lesson selected', () => {
    for (const condition of ['AR_SYMMETRIC', null]) {
        const select = node(), note = Object.assign(node(), { dataset: {} }), AppState = { getSelectedClassName: () => 'K' };
        const ids = { 'station-cards-scenario': select, 'station-cards-preset-note': note };
        const document = { getElementById: id => ids[id], querySelector: noop };
        let section;
        loadFn(hub, 'mcOpenPrintForClass', {
            AppState, window: { AppState }, hubT: t, mcClassRecord: () => ({}), mcShownClassName: name => name, SESSION_STATES: { ENDED: 'ended' },
            currentSession: { className: 'K', scenarioId: 'story' }, getConditionAssignments: () => ({ K: { condition } }),
            document, pmShowPreset: loadFn(hub, 'pmShowPreset', { document, hubT: t, mcShownClassName: name => name }), switchMaterialsTab: id => { section = id; }, pmPrintChanged: noop
        })();
        assert.equal(section, 'qr-section');
        assert.equal(select.value, 'story');
        assert.match(note.textContent, /Station cards/);
    }
});

/**
 * A lesson with a story of the teacher's own: it has no station cards, so the
 * list of cards does not hold it, and "press Station cards to print" led to
 * "Choose a scenario first".
 * Fails against the unmodified tree: 1 of 1.
 */
test('the print page says that a lesson\'s story has no station cards, and does not ask to print them', () => {
    for (const [value, says] of [['', /has no station cards/], ['story', /press Station cards/]]) {
        const cards = { dataset: { preset: value || 'custom-mine' }, value, options: [{}, {}] }, note = { dataset: {} };
        const document = { getElementById: id => ({ 'station-cards-scenario': cards, 'station-cards-preset-note': note })[id] };
        loadFn(hub, 'pmShowPreset', { document, hubT: t, mcShownClassName: name => name })('station-cards-preset-note', 'K');
        assert.match(note.textContent, says);
        assert.equal(note.hidden, false);
    }
});

const scenarios = { sector: { scenarios: [{ id: 'custom-mine', week: 2 }, { id: 'story', week: 2 }] } };
test('MV-X-05 study classes cannot select a teacher story, including a remembered choice', () => {
    for (const condition of ['AR_SYMMETRIC', 'AR_ASYMMETRIC', 'PAPER_SYMMETRIC', null]) {
        const select = node();
        loadFn(hub, 'mcV2FillScenarioSelect', {
            mcClassRecord: () => ({ week: 2 }), mcClassSubjectId: () => 'sector',
            window: loadUmd('ar-app/js/app-state.js', { localStorage: storage(), getConditionAssignments: () => ({ K: { condition } }) }),
            hubReadyStories: new Map([['story', { id: 'story', week: 2 }]]),
            SCENARIOS_DATA: scenarios, hubT: t, scenarioLibraryLabel: () => false,
            document: { createElement: node, getElementById: noop }, _mcScenarioChoice: { K: { id: 'custom-mine', week: 2 } }
        })(select, 'K');
        const choices = select.children.flatMap(group => group.children.map(o => o.value));
        assert.deepEqual(choices, condition ? ['story'] : ['custom-mine', 'story']);
        assert.equal(select.value, choices[0]);
    }
});

test('MV-X-05 station cards offer only targets and explain a stale choice before opening a window', async () => {
    const ids = { 'qr-section': node() }, opened = [];
    const document = { head: node(), createElement: node, getElementById: id => ids[id] };
    const manifest = { targets: { one: { scenarioId: 'story', locationIndex: 0 } } };
    const window = { document, CameraARConfig: { enabled: () => true, copy: (lang, key) => key },
        open: () => opened.push(true), SCENARIOS_DATA: scenarios, hubT: t };
    vm.runInNewContext(repoSource('ar-app/js/station-cards.js'), {
        window, console: quiet, fetch: async () => ({ ok: true, json: async () => manifest })
    });
    const box = window.StationCards.mount(document);
    const find = (el, prop, key) => el[prop] === key ? el : el.children.map(c => find(c, prop, key)).find(Boolean);
    const select = find(box, 'id', 'station-cards-scenario');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(select.children.map(o => o.value), ['', 'story']);
    select.value = 'custom-mine';
    find(box, 'id', 'station-cards-btn').click();
    assert.ok(find(box, 'className', 'sc-msg').textContent);
    assert.equal(opened.length, 0);
});

async function mark(value, group = {}, confirm = true) {
    const grades = [], questions = [];
    await loadFn(hub, 'gradeTeamReport', {
        ...bounded, window: { currentTeacher: user, _mcGradingGroups: { g: { eventIds: ['a', 'b'], ...group } } },
        firebase, hubT: t, mvPrompt: async () => ({ value }), mcGradeRow: async () => ({ value, note: '' }), mvConfirm: async q => { questions.push(q); return confirm; },
        mvToast: noop, mcLoadPendingSubmissions: noop,
        db: { collection: () => ({ doc: noop }), batch: () => ({ set: (ref, data) => grades.push(data), commit: async () => {} }) }
    })('g');
    return { grades, questions };
}

test('MV-X-18 a bare grade retains the suggested or previous /100 scale, explicit scales win', async () => {
    for (const group of [{ suggested: '80' }, { current: '80/100' }]) {
        assert.equal((await mark('15', group)).grades[0].grade, '15/100');
        assert.equal((await mark('15/20', group)).grades[0].grade, '15/20');
    }
});

test('MV-X-18 a bare school grade requires confirmation before any write', async () => {
    const r = await mark('17,5', {}, false);
    assert.match(r.questions[0], /Would you like to save the grade as 17\.5\/20\?/);
    assert.deepEqual(r.grades, []);
    assert.equal((await mark('20')).grades[0].grade, '20/20');
    assert.deepEqual((await mark('21')).questions, []);
});

test('MV-X-11 every contributor gets the grader uid without the email', async () => {
    const { grades } = await mark('17/20');
    assert.equal(grades.length, 2);
    for (const g of grades) {
        assert.equal(g.teacherUid, uid);
        assert.equal('gradedBy' in g, false);
    }
});

test('MV-X-11 analytics resolves self, another grader and a legacy attribution', async () => {
    const data = [{ teacherUid: uid }, { teacherUid: 'other' }, { gradedBy: 'legacy' }];
    const db = { collection: () => ({
        get: async () => ({ docs: data.map((d, i) => ({ id: String(i), data: () => ({ ...d, grade: 'A' }) })) }),
        doc: () => ({ get: async () => ({ exists: true, data: () => ({ name: 'Teacher B' }) }) })
    }) };
    let rows;
    await loadFn(repoSource('ar-app/js/pages/analytics-dashboard/controller.js'), 'loadSubmissions', {
        window: {}, firebase: { auth, apps: [{}], firestore: () => db }, tdT: () => 'you',
        gatherAllSessionData: async () => [{ events: data.map((_, i) => ({ eventType: 'writing_submission', id: String(i) })) }],
        renderSubmissions: s => { rows = s; }
    })();
    assert.deepEqual(rows.map(s => s.gradedBy), ['you', 'Teacher B', 'legacy']);
});

async function feedback(data) {
    const list = {}, scope = {
        window: { location: { search: '' } }, console: quiet, safeParseStored: (k, fallback) => fallback,
        localStorage: { getItem: k => k === 'marsvet-team' ? '{"teamId":"T001"}' : null },
        isProgressDemoMode: () => false, document: { getElementById: id => id === 'feedback-list' ? list : { textContent: '', setAttribute: noop } },
        firebase: { apps: [{}], auth, firestore: () => ({ collection: () => ({ where: () => ({
            get: async () => {
                if (!data) throw new Error('denied');
                return data.map(d => ({ data: () => ({ graded: true, scenarioId: 's', ...d }) }));
            }
        }) }) }) },
        tProg: t, escHtml: String, scenarioTitleForId: String, loadTeacherStories: noop, signInRestored: noop, setTimeout: noop,
        updateAchievements: noop, renderChapters: noop, updateCompetencies: noop
    };
    scope.renderFeedback = loadFn(progress, 'renderFeedback', scope);
    await loadFn(progress, 'loadStudentData', scope)();
    return list.textContent || list.innerHTML;
}

test('MV-X-19 keep grade-only marks and count each scenario and station once', async () => {
    const report = { locationIndex: 0, grade: '90/100', feedback: 'latest', gradedAt: { toMillis: () => 10 } };
    const html = await feedback([report, { locationIndex: 0, feedback: 'old' }, { locationIndex: 1, grade: '75/100' },
        { locationIndex: 0, scenarioId: 'another', grade: '70/100' }, report, report]);
    assert.equal(html.split('latest').length, 2);
    assert.match(html, /75\/100/);
    assert.match(html, /70\/100/);
    assert.doesNotMatch(html, /old|""/);
});

test('MV-X-19 a grade read failure is distinct from unmarked work', async () => {
    const failed = await feedback(null);
    assert.match(failed, /Could not load your grades/);
    assert.notEqual(failed, await feedback([]));
});

test('MV-X-20 a fresh device reads submitted team text only, and the local copy takes precedence', async () => {
    const docs = ['first', 'draft', 'last'].map((text, i) => ({ data: () => ({
        scenarioId: 's', locationIndex: i, text, submitted: i !== 1
    }) }));
    const db = { collection: () => ({ where: () => ({ get: async () => ({ docs }) }) }) };
    const LB = {}, window = { LeaderboardSystem: LB, MarsErasure: { keep: d => d } };
    const scope = { firebase, MV: { fb: { ensure: () => ({ db }) } }, window, setTimeout: noop,
        localStorage: { getItem: () => '{"teamId":"T001"}' } };
    const source = repoSource('ar-app/js/leaderboard-system.js');
    for (const name of ['primeTeamSubmissionTruth', 'getTeamSubmissionTruth']) LB[name] = loadMethod(source, name, scope);
    await LB.primeTeamSubmissionTruth();
    const local = {};
    const reports = loadFn(progress, 'reportsForScenario', { window, safeParseStored: () => local });
    assert.deepEqual(reports('s'), [{ loc: 0, text: 'first' }, { loc: 2, text: 'last' }]);
    local.s = { 's-loc0': 'local' };
    assert.deepEqual(reports('s'), [{ loc: 0, text: 'local' }, { loc: 2, text: 'last' }]);
});

// Found 25 Dec 2026: a lesson that ended before the second station told every student
// "See my work" lists the reports that were saved, and the page then named the story "In
// Progress" with no report at all. Fails without the change (no report under the story).
test('an unfinished story lists the reports the team has sent, and the end of a lesson opens them', () => {
    const list = { innerHTML: '' }, t = (k, f) => f;
    const sent = new Map([['s', { reports: [{ loc: 0, text: 'the sent report' }] }]]);
    const window = { LeaderboardSystem: { getTeamSubmissionTruth: () => sent } };
    const local = { s: { 's-loc0': 'the copy here', 's-loc1': 'never sent' } };
    const scope = { document: { getElementById: () => list }, window, tProg: t, escHtml: x => x, safeParseStored: () => local,
        scenarioTitleForId: x => x, sceneIdForChapterScenario: () => null };
    scope.reportsForScenario = loadFn(progress, 'reportsForScenario', scope);
    const render = loadFn(progress, 'renderChapters', scope);
    render([{ scenario: 's', completed: false, timestamp: null }], []);
    assert.match(list.innerHTML, /In Progress/);
    assert.match(list.innerHTML, /Read your reports \(1\)/);
    assert.match(list.innerHTML, /the sent report/);
    assert.doesNotMatch(list.innerHTML, /never sent|the copy here/, 'only what reached the team\'s record');
    render([{ scenario: 's', completed: true, timestamp: null }], []);
    assert.match(list.innerHTML, /Read your reports \(2\)/, 'a finished story as before');
    render([{ scenario: 'none', completed: false, timestamp: null }], []);
    assert.doesNotMatch(list.innerHTML, /Read your reports/);

    const timer = repoSource('ar-app/js/session-timer.js');
    assert.equal(timer.split("window.open('student-progress.html?tab=journey','_blank')").length, 4, 'the button, its handler and the call in it');
});

test('MV-X-24 a late failure rolls back only the team the teacher left', async () => {
    let lit = 'low', resolve;
    const buttons = ['low', 'high', 'medium'].map(level => ({ dataset: { level }, classList: {
        toggle: (_, on) => { if (on) lit = level; }
    } }));
    const d = { selectedGroupId: 'A', _scaffoldSet: {}, _activeScaffoldLevel: () => lit,
        _writeScaffolding: () => new Promise(done => { resolve = done; }) };
    const change = loadMethod(dashboard, 'setScaffolding', { document: { querySelectorAll: () => buttons } }).call(d, 'high');
    d._scaffoldSet.A = lit;
    d.selectedGroupId = 'B';
    lit = 'medium';
    resolve(false);
    await change;
    assert.equal(lit, 'medium');
    assert.equal(d._scaffoldSet.A, 'low');
});

function sessions() {
    const commits = [], direct = [];
    const doc = id => ({ id, set: async () => direct.push(id), update: async () => direct.push(id) });
    const db = {
        collection: () => ({ doc, where: () => ({ get: async () => ({
            docs: [{ id: 'old', ref: doc('old'), data: () => ({ state: 'active', classId: 'C01' }) }]
        }) }) }),
        batch() {
            const ops = [];
            return { update: r => ops.push(r.id), set: r => ops.push(r.id), commit: async () => { commits.push(ops); } };
        }
    };
    return { db, commits, direct };
}

test('MV-C-24 hub batches both supersedes with Start and clears a previous auto-lock on retry', async () => {
    for (const className of ['K', 'Other']) {
        const { db, commits, direct } = sessions(), cleared = [];
        const scope = { db, window: { currentTeacher: user }, currentSession: { className, state: 'active', sessionId: 'prior' },
            SESSION_STATES: { ACTIVE: 'active', ENDED: 'ended' }, mcShowSessionMessage: noop, saveClasses: noop, hubT: t,
            mcShownClassName: name => name, getClasses: () => [], generateSessionCode: () => 'code', mvConfirm: async () => true,
            ...bounded, _sessionWrite: loadFn(hub, '_sessionWrite', { db, ...bounded }), localStorage: storage(),
            sessionAutoLockTimer: 'earlier', clearTimeout: id => cleared.push(id), setTimeout: noop,
            mcUpdateSessionUI: noop, startSessionUpdateInterval: noop, watchClassSessionDoc: noop };
        scope.lessonRuns = loadFn(hub, 'lessonRuns', scope);
        await loadFn(hub, 'startClassSession', scope)({ className: 'K', classId: 'C01', scenarioId: 's' });
        assert.deepEqual(cleared, ['earlier']);
        assert.deepEqual(direct, []);
        assert.equal(commits.length, 1);
        assert.deepEqual(commits[0].slice(0, -1).sort(), className === 'K' ? ['old'] : ['old', 'prior']);
        assert.match(commits[0].at(-1), /^session_/);
    }
});

test('MV-C-24 dashboard publishes the replacement and ends the previous lesson in one commit', async () => {
    const { db, commits, direct } = sessions();
    const d = { db, teacherScope: user, _resolveTeacherClass: () => ({ name: 'K' }), _resolveScenarioForClass: () => 's',
        _resolveClassId: () => 'C01', _generateClassCode: noop, _withTimeout: p => p,
        _sessionWrite: async f => { await f(); return false; }, updateSessionLockUI: noop, addActivityItem: noop,
        _toastLastFailure: noop };
    await loadMethod(dashboard, 'startNewSession', { window: {} }).call(d);
    assert.deepEqual(direct, []);
    assert.equal(commits.length, 1);
    assert.equal(commits[0][0], 'old');
    assert.match(commits[0][1], /^session_/);
});

function manager(db) {
    let n = 0;
    const window = { PseudonymisedIds: { mintTeamId: () => 'T00' + (++n), isSpecFormat: () => true } };
    const ctx = { window, localStorage: storage(), console: quiet, firebase, setTimeout, clearTimeout, ...bounded };
    vm.runInNewContext(repoSource('ar-app/js/team-manager.js'), ctx);
    return Object.assign(window.TeamManager, { _currentTeacherUid: () => uid, _getDb: () => db });
}

test('MV-C-23 team creation retries occupied and unreadable ids and caches the committed id', async () => {
    const writes = [], direct = [];
    const db = {
        collection: () => ({ doc: id => ({ id, set: async () => direct.push(id) }) }),
        runTransaction: async f => f({
            get: async r => {
                if (r.id === 'T002') throw Object.assign(new Error('denied'), { code: 'permission-denied' });
                return { exists: r.id === 'T001' };
            },
            set: (r, data) => writes.push([r.id, data.id])
        })
    };
    const m = manager(db);
    const team = m.createTeam({ classId: 'C01' });
    await team.synced;
    assert.deepEqual(direct, []);
    assert.deepEqual(writes, [['T003', 'T003']]);
    assert.equal(team.id, 'T003');
    assert.equal(m.getAllTeams()[0].id, 'T003');
});

test('MV-C-23 Add Teams waits and identifies teams not saved online', async () => {
    const alerts = [];
    let finish;
    const teams = [{ name: 'One', synced: Promise.resolve(true) }, { name: 'Two', synced: new Promise(r => { finish = r; }) }];
    const TeamManager = { createMultipleTeams: () => teams };
    const create = loadMethod(repoSource('ar-app/js/team-manager-ui.js'), 'createTeams', {
        TeamManager, window: { TeamManager }, document: { getElementById: () => ({ value: '2' }) },
        mvAlert: msg => alerts.push(msg), ...bounded
    });
    const result = create.call({ _getClassPin: noop, CLASS_CONDITIONS: [], _pickerCondition: noop,
        _resolveClassId: () => 'C01', _t: t, _rerenderLast: noop }, 'K');
    assert.deepEqual(alerts, []);
    finish(false);
    await result;
    assert.match(alerts[0], /not saved online/i);
    assert.match(alerts[0], /Two/);
    assert.doesNotMatch(alerts[0], /One/);
});

test('MV-C-01 shared account removal only unlinks the caller, even if the rules deny it', async () => {
    for (const [teacherUids, denied] of [[[uid, 'second'], false], [[uid, 'second'], true], [[uid], false], [[], false]]) {
        const writes = [], alerts = [], rec = { docId: 'student', teacherUids };
        const tx = {
            get: async () => ({ exists: true, data: () => rec }),
            update: (ref, data) => { writes.push(data); if (denied) throw new Error('denied'); },
            set: () => writes.push('tombstone'), delete: () => writes.push('delete'), commit: async () => {}
        };
        const db = { collection: () => ({ doc: () => ({ update: async data => tx.update(null, data) }) }),
            batch: () => tx, runTransaction: async f => f(tx) };
        const remove = loadMethod(hub, 'remove', {
            firebase, hubT: t, mvConfirm: async () => true, mvAlert: msg => alerts.push(msg), console: quiet, ...bounded,
            hubErrorText: loadFn(hub, 'hubErrorText', { hubT: t })
        }, { in: 'MCAllStudents' });
        const cached = denied ? rec : { ...rec, teacherUids: [uid] };
        await remove.call({ _db: () => db, _students: [cached] }, rec.docId, '');
        assert.deepEqual(writes, teacherUids.length > 1 ? [{ teacherUids: { remove: uid } }] : ['tombstone', 'delete']);
        assert.equal(alerts.length, +denied);
    }
});

test('the Students tab names the class of every placed student, and says who has not joined yet', () => {
    const row = loadMethod(hub, '_row', { hubT: t }, { in: 'MCAllStudents' });
    const label = kind => row.call({
        _assignment: () => ({ kind, team: { name: 'Team Phoenix' } }), _classNameFor: () => 'Class B', _esc: String
    }, { email: 'a@example.org', name: 'A', docId: 'a' });
    assert.match(label('member'), />In Team Phoenix · Class B</);
    assert.match(label('roster'), />Placed in Team Phoenix · Class B, not joined yet</);
});
