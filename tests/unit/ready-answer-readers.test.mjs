/**
 * A teacher changes the right answer on a quiz with a separate, shorter
 * printed consequence. The first team answer counts, so the viewer must
 * have the same key as the completion card when Decide opens.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadFn, loadMethod, loadUmd, repoSource } from './source.mjs';
import { catalogue, printSet, sheetOf } from './print-set.mjs';

const viewer = repoSource('ar-app/scene-viewer.html');
const ready = catalogue().find(s => s.id === 'hvac-refrigeration-01');
const teacher = 'teacher';
const comment = { en: 'Look at the reading < 10 & compare.', el: 'Δες την ένδειξη < 10 και σύγκρινε.' };
const edited = () => {
    const s = structuredClone(ready);
    s.ownerUid = teacher;
    const dp = s.decisionPoints[0];
    dp.correctAnswer = dp.options[0].id;
    dp.feedbackByOptionId[dp.correctAnswer] = comment;
    return s;
};

function phone(copy, condition) {
    const catalogue = { hvac: { scenarios: [structuredClone(ready)] } };
    const storage = {
        'marsvet-active-class-session': { teacherUid: teacher, sessionId: 'live' },
        'marsvet-condition': condition && { condition }
    };
    const snapshots = [{ exists: true, data: () => structuredClone(copy) }];
    const fields = { 'feedback-text': {}, 'feedback-points': { style: {} } };
    const ctx = loadUmd(['ar-app/js/research-config.js', 'ar-app/js/decision-text.js', 'ar-app/js/custom-scenes.js',
        'ar-app/js/decision-system.js'], {
        console: { log() {}, warn() {}, error() {} }, updateDecideButtonState() {},
        document: { getElementById: id => fields[id] || null, addEventListener() {} }, addEventListener() {},
        localStorage: { getItem: key => JSON.stringify(storage[key] || null) },
        SCENARIOS_DATA: catalogue, IS_FIREBASE_CONFIGURED: true, MV: { fb: { ensure() {} } },
        firebase: { apps: [{}], firestore: () => ({ collection: () => ({
            where: () => ({ get: async () => ({ docs: snapshots, forEach: f => snapshots.forEach(f) }) })
        }) }) }
    });
    const app = {};
    const run = page => page === 'app' ? loadMethod(appSource(), 'loadCustomScenarios', ctx).call(app)
        : loadFn(viewer, 'overlayCustomScenarios', ctx)();
    return { run, story: () => catalogue.hvac.scenarios[0], ctx, fields };
}

for (const page of ['app', 'viewer']) {
    test(page + ' uses the saved key for both points and feedback', async () => {
        const { run, story, ctx, fields } = phone(edited());
        await run(page);
        const ds = ctx.decisionSystem;
        const q = story().decisionPoints[0];
        const normal = ds.normalizeScenarioDecisionPoints([q])[q.id];
        const check = loadMethod(appSource(), '_isOptimalTeamDecision', ctx).bind({ currentScenario: story() });
        assert.deepEqual(normal.options.map(o => check(q.id, o.id)), [true, false, false]);
        assert.deepEqual(normal.options.map(o => o.points), [10, 0, 0]);
        ds.feedbackElement = { style: {}, classList: { add() {} } };
        ds._revealContinue = () => {};
        for (const lang of ['en', 'el']) {
            ds.language = lang;
            ds.showFeedback(normal.options[0]);
            assert.equal(fields['feedback-text'].textContent, comment[lang]);
        }
    });
    test(page + ' reads an older copy with missing comments and no key by option id', async () => {
        const older = edited(), q = older.decisionPoints[0], base = ready.decisionPoints[0];
        delete q.correctAnswer;
        delete q.feedbackByOptionId[base.correctAnswer];
        q.options.reverse();
        const { run, story } = phone(older);
        await run(page);
        const shown = story().decisionPoints[0];
        assert.equal(shown.correctAnswer, base.correctAnswer);
        assert.deepEqual({ ...shown.feedbackByOptionId[base.correctAnswer] }, base.feedbackByOptionId[base.correctAnswer]);
        assert.equal(shown.feedbackByOptionId[q.options[2].id].en, comment.en);
    });
}

test('printed preview keeps the comments and check mark on the teacher side alone', async () => {
    for (const lang of ['en', 'el']) {
        for (const mechanism of ['ASYMMETRIC', 'SYMMETRIC']) {
            const copy = edited();
            const pages = await printSet(copy, { lang, mechanism });
            assert.equal(pages.filter(p => p.station).length, copy.locations.length * 4);
            const key = sheetOf(pages, 'teacher', 0, 'back');
            assert.ok(key.text.includes(comment[lang]), lang);
            assert.ok(key.text.includes('✓ A.'));
            assert.ok(key.html.includes('&lt; 10'));
            assert.ok(!pages.some(p => p !== key && p.text.includes(comment[lang])));
        }
    }
});

test('Decide cannot take the first answer from the built-in while the class copy is coming', async () => {
    const { ctx } = phone(edited());
    let release, presses = 0;
    const read = new Promise(resolve => { release = resolve; });
    ctx.firebase.firestore = () => ({ collection: () => ({ where: () => ({ get: () => read }) }) });
    ctx.decisionSystem.triggerDecision = () => presses++;
    ctx.decideTarget = () => ({ kind: 'open', decision: { id: 'question' } });
    ctx.closeAllPanels = () => {};
    const body = viewer.slice(viewer.indexOf('window.triggerDecisionPoint = function() {'));
    new Function(...Object.keys(ctx), body.slice(0, body.indexOf('\n        };') + 11))(...Object.values(ctx));
    const waiting = loadFn(viewer, 'overlayCustomScenarios', ctx)();
    ctx.triggerDecisionPoint();
    assert.equal(presses, 0);
    release({ forEach() {} });
    await waiting;
    ctx.triggerDecisionPoint();
    assert.equal(presses, 1);
});

test('all four study arms keep the complete original on both student pages', async () => {
    for (const condition of ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'AR_ASYM', 'PAPER_SYM']) {
        for (const page of ['app', 'viewer']) {
            const copy = edited();
            copy.locations[0].name.en = 'Teacher version';
            const device = phone(copy, condition);
            await device.run(page);
            assert.deepEqual(device.story(), ready, page + ' ' + condition);
        }
    }
});

test('the testing class shows the teacher\'s own words, although its ready team is in an arm', async () => {
    for (const page of ['app', 'viewer']) {
        for (const pinned of [false, true]) {
            const { ctx, run, story } = phone(edited());
            const kept = { 'marsvet-condition': { condition: 'AR_ASYMMETRIC' }, 'marsvet-team': { teamId: 'T001', teamCode: 'MARS-1234' },
                'marsvet-active-class-session': { teacherUid: teacher, sessionId: 'live', readyOnly: pinned } };
            ctx.localStorage.getItem = key => JSON.stringify(kept[key] || null);
            await run(page);
            assert.equal(story().ownerUid, pinned ? undefined : teacher, page + (pinned ? ' pinned' : ''));
        }
    }
});

test('a study lesson replaces an ordinary copy immediately, including offline', async () => {
    const { ctx, story } = phone(edited());
    const app = {};
    const load = loadMethod(appSource(), 'loadCustomScenarios', ctx).bind(app);
    await load();
    assert.equal(story().ownerUid, teacher);
    ctx.firebase.apps = [];
    await load({ readyOnly: true, sessionId: 'study', scenarioId: ready.id });
    assert.deepEqual(story(), ready);
});

test('the class link carries the original-only choice onto a second page before the team condition arrives', async () => {
    const { ctx, run, story } = phone(edited());
    const data = {};
    ctx.localStorage.getItem = key => data[key] || null;
    ctx.localStorage.setItem = (key, value) => { data[key] = value; };
    const { SessionJoin } = loadUmd('ar-app/js/session-join.js', { localStorage: ctx.localStorage, console: ctx.console });
    const lesson = { teacherId: teacher, sessionId: 's', classCode: 'code', scenarioId: ready.id };
    SessionJoin.linkFromLiveSession(lesson);
    SessionJoin.linkFromLiveSession({ ...lesson, readyOnly: true });
    await run('viewer');
    assert.deepEqual(story(), ready);
    SessionJoin.linkFromLiveSession({ ...lesson, sessionId: 'other' });
    await run('viewer');
    assert.equal(story().ownerUid, teacher);
});

test('a delayed list of copies cannot replace the key for a later lesson by the same teacher', async () => {
    const { ctx, story } = phone(edited());
    const app = {};
    const load = loadMethod(appSource(), 'loadCustomScenarios', ctx).bind(app);
    let resolve;
    const slow = new Promise(ok => { resolve = ok; });
    ctx.firebase.firestore = () => ({ collection: () => ({
        where: () => ({ get: () => slow }),
        doc: () => ({ get: async () => ({ exists: false }) })
    }) });
    const earlier = load();
    await load({ sessionId: 'later', scenarioId: ready.id });
    resolve({ docs: [{ exists: true, data: edited }] });
    await earlier;
    assert.deepEqual(story(), ready);
});

test('the class or its teams select the original, independently of the teacher view', () => {
    const { AppState } = loadUmd('ar-app/js/app-state.js', {
        getConditionAssignments: () => ({ A: { condition: 'PAPER_SYMMETRIC' }, B: 'AR_ASYM' }),
        TeamManager: { getAllTeams: id => [{ classId: id, createdBy: id === 'C04' ? 'other' : teacher,
            code: id === 'C00' ? 'MARS-1234' : 'MARS-ABCD', condition: id === 'C05' ? null : 'AR_ASYMMETRIC' }] },
        localStorage: { getItem: () => null }
    });
    for (const [name, id, only] of [['A', null, true], ['B', null, true], ['C', 'C03', true], ['D', 'C04', false], ['E', 'C05', false],
        ['Default Class', 'C00', false], ['A', 'C00', true]]) {
        assert.equal(AppState.usesReadyStories(name, id, teacher), only, name);
    }
});

test('both Start buttons stamp study lessons without copying the research condition', async () => {
    const win = { currentTeacher: { uid: teacher }, AppState: { usesReadyStories: () => true } };
    const noop = () => {};
    const scope = {
        window: win, AppState: win.AppState, db: null, currentSession: null,
        hubReadyStories: new Map([[ready.id, ready]]), getClasses: () => [{ name: 'A', specId: 'C01' }],
        SESSION_STATES: { ACTIVE: 'active' }, saveClasses: noop, clearTimeout: noop, setTimeout: noop, sessionAutoLockTimer: null,
        _sessionWrite: async () => false, hubT: (k, f) => f, generateSessionCode: () => 'code',
        mcShowSessionMessage: noop, watchClassSessionDoc: noop, mcUpdateSessionUI: noop, startSessionUpdateInterval: noop,
        lessonRuns: () => false
    };
    let hub;
    scope.localStorage = { setItem: (key, value) => { hub = JSON.parse(value); } };
    const start = loadFn(repoSource('ar-app/js/pages/hub/controller.js'), 'startClassSession', scope);
    await start({ className: 'A', scenarioId: 'custom-mine' });
    assert.equal(hub, undefined);
    await start({ className: 'A', scenarioId: ready.id });
    const dashboard = { _resolveTeacherClass: () => ({ name: 'A' }), teacherScope: win.currentTeacher, _resolveScenarioForClass: () => ready.id,
        _resolveClassId: () => 'C01', _generateClassCode: noop, _persistLocalSessionRecord: noop, _refreshClassSessionCutoff: noop,
        _watchClassSessionDoc: noop, _armSessionAutoLock: noop, updateSessionLockUI: noop, renderSpatialMarkers: noop,
        _shownClassName: n => n, addActivityItem: noop, showSessionCodePopup: noop };
    await loadMethod(repoSource('ar-app/teacher-dashboard/dashboard.js'), 'startNewSession', scope).call(dashboard);
    for (const session of [hub, dashboard.classSession]) {
        assert.equal(session.readyOnly, true);
        assert.equal(session.condition, undefined);
    }
});

test('removing the last playable question in a copy does not bring it back on the phone', async () => {
    for (const questions of [[], [{ id: 'discussion', options: [] }]]) {
        const copy = edited();
        copy.decisionPoints = questions;
        const { ctx, run, story } = phone(copy);
        const ds = ctx.decisionSystem;
        ctx.console.debug = () => {};
        ds.setTeamContext = ds.loadTeamAnswers = undefined;
        const open = currentScenario => loadFn(viewer, 'initSubsystems', {
            ...ctx, currentScenario, currentLang: 'en', currentLocation: 0, currentRole: 'recorder',
            restoreAnsweredDecisions() {}
        })();
        open(story());
        assert.ok(Object.keys(ds.decisionPoints).length, 'the ready questions load before the teacher’s copy');
        await run('viewer');
        open(story());
        assert.deepEqual(Object.keys(ds.decisionPoints), []);
        assert.equal(loadFn(viewer, 'decideTarget', { window: ctx, decisionLeftOpen: () => false })().kind, 'done');
    }
});
