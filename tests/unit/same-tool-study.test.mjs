/**
 * The two study types, and the "Same tool" one in particular.
 *
 * A class takes part in "AR vs paper", the 2x2 as before, or in "Same tool":
 * both groups use the AR stories with role-divided cards, and the condition
 * alone decides the writing help, in every week. The owner asked for an explicit
 * distinction between the two (1 January 2027).
 *
 * What has to hold:
 *   1. one list of six conditions, the same in every file that keeps its own
 *      (team manager, standings, New class form, class Settings, hub labels,
 *      research export, database rules), each named in English and in Greek;
 *   2. the form and the Settings show the two types apart, under the same names;
 *   3. the writing help: full with scaffolding and none without, in every week;
 *      the older conditions still follow the week; the training is the same for all;
 *   4. without scaffolding the writing page has the full task and an empty box,
 *      and nothing else, no task there speaks of a form, and a class that is moved
 *      gets the other page at once;
 *   5. no teacher can add or take away help in such a class: the app ignores it,
 *      the live page locks its buttons and the cards do not offer it;
 *   6. the Grading pane goes by the condition, not by the week;
 *   7. the exports name the study, the condition and the help, and do not mix
 *      the two studies up.
 *
 * Fails against the unmodified tree: 22 of 22.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, hubSource, repoSource, fn, loadFn, loadMethod, loadUmd, withMV } from './source.mjs';

const APP = appSource();
const HUB = hubSource();
const DASH = repoSource('ar-app/teacher-dashboard/dashboard.js');
const QUEUE = repoSource('ar-app/teacher-dashboard/attention-queue.js');
const WITH = 'AR_ASYMMETRIC_SCAFFOLDED', WITHOUT = 'AR_ASYMMETRIC_UNSCAFFOLDED';
const SAME = [WITH, WITHOUT];
const PAPER_STUDY = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'];
const SIX = [...PAPER_STUDY, ...SAME];

const page = loadUmd(['ar-app/js/research-config.js', 'ar-app/js/condition-system.js', 'ar-app/js/team-composition.js',
    'ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js', 'ar-app/js/scenario-normalize.js',
    'ar-app/js/answer-match.js', 'ar-app/js/answer-key.js', 'ar-app/js/hub-i18n.js', 'ar-app/js/login-i18n.js'], {
    document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], documentElement: { lang: 'en' } },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {}, dispatchEvent() {}, CustomEvent: class {},
});
const RC = page.ResearchConfig;
const plain = (x) => JSON.parse(JSON.stringify(x));
const quoted = (text) => [...String(text).matchAll(/'((?:AR|PAPER)_[A-Z_]+)'/g)].map((m) => m[1]);
const listAfter = (src, mark) => { const at = src.indexOf(mark); assert.notEqual(at, -1, mark); return quoted(src.slice(at, src.indexOf(']', at))); };
const stories = Object.values(page.SCENARIOS_DATA).flatMap((d) => d.scenarios);
/** Every story but the training: weeks 1 to 6 and the two extension stories, which have no week. */
const lessons = stories.filter((s) => s.week !== 0);
const story = (id) => page.MARSVET_normalizeScenarioShape(JSON.parse(JSON.stringify(stories.find((s) => s.id === id))));

// ── 1 and 2: the lists and the names ────────────────────────────────────────

test('1. every file that keeps a list of the conditions has the same six', () => {
    assert.deepEqual([...RC.CLASS_CONDITIONS], SIX);
    const radios = [...HUB.matchAll(/<input type="radio" name="mc-v2-condition" value="([A-Z_]+)"/g)].map((m) => m[1]);
    const lists = {
        'team-manager.js': listAfter(repoSource('ar-app/js/team-manager.js'), 'CLASS_CONDITIONS: ['),
        'team-manager-ui.js': listAfter(repoSource('ar-app/js/team-manager-ui.js'), 'CLASS_CONDITIONS: ['),
        'leaderboard-system.js': listAfter(repoSource('ar-app/js/leaderboard-system.js'), 'const ARMS = ['),
        'the New class form': radios,
        'the class Settings': [...HUB.matchAll(/\{ v: '([A-Z_]+)',\s+k: 'hub\.mc\.settings\.cond\./g)].map((m) => m[1]),
        'the hub\'s labels': [...HUB.slice(HUB.indexOf('const CONDITION_LABELS = {'), HUB.indexOf('const CONDITION_LABEL_KEYS = {')).matchAll(/^\s+([A-Z_]+): '/gm)].map((m) => m[1]),
        'the research export': listAfter(repoSource('ar-app/analytics/research-analytics-export.js'), 'get CLASS_ARMS() {'),
        'firestore.rules': listAfter(repoSource('firestore.rules'), "d.get('condition', null) in [null,"),
    };
    for (const [where, list] of Object.entries(lists)) assert.deepEqual(list, SIX, where);
    assert.deepEqual(Object.values(page.ConditionSystem.CONDITIONS).sort(), SIX.filter((c) => /^AR_/.test(c)).sort());
});

test('2. the two types stand apart in the form and in the Settings, under the same names in both languages', () => {
    const { boxes, radiosOf } = (() => {
        const sets = [...HUB.matchAll(/<fieldset class="mc-study">([\s\S]*?)<\/fieldset>/g)].map((m) => m[1]);
        return { boxes: sets, radiosOf: (html) => [...html.matchAll(/value="([A-Z_]+)"/g)].map((m) => m[1]) };
    })();
    assert.equal(boxes.length, 2);
    assert.deepEqual(radiosOf(boxes[0]), PAPER_STUDY);
    assert.deepEqual(radiosOf(boxes[1]), SAME);
    assert.match(boxes[0], /<legend data-i18n="hub\.mc\.study\.paper">AR vs paper<\/legend>/);
    assert.match(boxes[1], /<legend data-i18n="hub\.mc\.study\.same">Same tool<\/legend>/);
    const settings = HUB.slice(HUB.indexOf('const condStudies = ['), HUB.indexOf('const condStudyHelp = '));
    assert.match(settings, /hubT\('hub\.mc\.study\.paper', 'AR vs paper'\)[\s\S]*PAPER_SYMMETRIC[\s\S]*hubT\('hub\.mc\.study\.same', 'Same tool'\)[\s\S]*AR_ASYMMETRIC_UNSCAFFOLDED/);
    assert.match(settings, /<optgroup label="\$\{s\.name\}">/);
    const words = repoSource('ar-app/js/hub-i18n.js');
    for (const key of ['hub.mc.study.paper', 'hub.mc.study.paper.p', 'hub.mc.study.same', 'hub.mc.study.same.p', 'hub.mc.modal.cond.scaf',
        'hub.mc.modal.cond.noScaf', 'hub.mc.settings.cond.arScaf', 'hub.mc.settings.cond.arNoScaf', 'team.cond.badge.arScaf',
        'team.cond.badge.arNoScaf', 'team.cond.scaf', 'team.cond.noScaf', 'hub.help.rc.scaf.p1', 'hub.help.rc.noScaf.p1',
        'hub.help.rc.same.note', 'hub.mc.grading.mirrorNoScaffold']) {
        const entry = words.slice(words.indexOf(`'${key}':`));
        assert.match(entry, /^'[\w.]+':\s*\{ en: '[^']+',\s*el: '[^']*[α-ωά-ώ][^']*' \}/, key);
    }
});

test('3. each condition belongs to one study, and no condition to none', () => {
    for (const c of PAPER_STUDY) { assert.equal(RC.studyTypeOf(c), 'AR_VS_PAPER', c); assert.equal(RC.isSameToolCondition(c), false, c); }
    for (const c of SAME) { assert.equal(RC.studyTypeOf(c), 'SAME_TOOL', c); assert.equal(RC.isSameToolCondition(c), true, c); }
    for (const c of [null, undefined, '', 'not_assigned', 'AR', 'toString']) {
        assert.equal(RC.studyTypeOf(c), null, String(c));
        assert.equal(RC.isSameToolCondition(c), false, String(c));
    }
});

// ── 3: the help ─────────────────────────────────────────────────────────────

test('4. the condition decides the help in "Same tool", the week in every other class', () => {
    for (let week = 1; week <= 6; week++) {
        assert.equal(RC.getScaffoldingLevel(week, WITH), 'HIGH', 'week ' + week);
        assert.equal(RC.getScaffoldingLevel(week, WITHOUT), 'NONE', 'week ' + week);
        for (const c of [...PAPER_STUDY, null, 'not_assigned', undefined]) {
            assert.equal(RC.getScaffoldingLevel(week, c), week <= 3 ? 'HIGH' : 'LOW', `week ${week}, ${c}`);
        }
    }
    const none = RC.getScaffoldingFeatures('NONE');
    assert.deepEqual(Object.entries(none).filter(([, v]) => v).map(([k]) => k), [], 'nothing is offered');
});

test('5. the lesson itself is the same: both groups have role-divided cards', () => {
    const cs = page.ConditionSystem;
    const before = cs.currentCondition;
    try {
        for (const [c, asym, same] of [[WITH, true, true], [WITHOUT, true, true], ['AR_ASYMMETRIC', true, false],
            ['AR_SYMMETRIC', false, false], ['PAPER_ASYMMETRIC', false, false], [null, false, false]]) {
            cs.currentCondition = c;
            assert.equal(!!cs.isAsymmetric(), asym, String(c));
            assert.equal(!!cs.isSameTool(), same, String(c));
        }
    } finally { cs.currentCondition = before; }
});

/** The app's own rule for the open story, in a class of a condition. */
function levelNow(id, condition, { classWeek = 1 } = {}) {
    const scenario = stories.find((s) => s.id === id);
    const window = { ResearchConfig: RC, getScaffoldingWeekForScenario: page.getScaffoldingWeekForScenario,
        ConditionSystem: { getCondition: () => condition } };
    return loadMethod(APP, '_scaffoldingLevelNow', { window }).call({
        currentScenario: scenario, getCurrentWeek: () => classWeek, _isPracticeRun: () => /^week0-/.test(id),
    });
}

test('6. the app serves that help, and the same training to every class', () => {
    const weekly = stories.filter((s) => s.week >= 1);
    assert.ok(weekly.length >= 12);
    for (const s of weekly) {
        assert.equal(levelNow(s.id, WITH), 'high', s.id);
        assert.equal(levelNow(s.id, WITHOUT), 'none', s.id);
        assert.equal(levelNow(s.id, 'AR_ASYMMETRIC'), s.week <= 3 ? 'high' : 'low', s.id);
        assert.equal(levelNow(s.id, null), s.week <= 3 ? 'high' : 'low', s.id);
    }
    for (const c of [...SIX, null]) assert.equal(levelNow('week0-ministry-01', c, { classWeek: 0 }), 'high', 'training, ' + c);
    // A library story has no week of its own: the condition decides there too.
    assert.equal(levelNow('tourism-x1', WITHOUT, { classWeek: 5 }), 'none');
    assert.equal(levelNow('tourism-x1', WITH, { classWeek: 5 }), 'high');
});

// ── 4: the writing page ─────────────────────────────────────────────────────

/** The writing page of a station, with the app's real methods. */
function writing(id, { lang = 'en', station = 0, edit = null, words = {} } = {}) {
    const els = {};
    const el = (name) => els[name] || (els[name] = {
        id: name, style: {}, hidden: false, textContent: '', placeholder: '', value: '', attrs: {}, cls: new Set(), _html: '',
        get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); },
        get classList() { const c = this.cls; return { add: (x) => c.add(x), remove: (x) => c.delete(x), contains: (x) => c.has(x),
            toggle: (x, on) => (on === false ? c.delete(x) : c.add(x)) }; },
        setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k]; }, addEventListener() {},
        querySelector(sel) { return /input/.test(sel) && /___|<input/.test(this._html) ? {} : null; },
        querySelectorAll(sel) { return sel === 'input.template-field' ? [...this._html.matchAll(/___/g)].map(() => ({ value: '' })) : []; },
    });
    const logged = [];
    const scenario = story(id);
    if (edit) edit(scenario.locations[station].writingTask);
    const scope = {
        document: { getElementById: el, querySelector: () => null, activeElement: null }, console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    };
    scope.window = { ResearchConfig: RC, getCEFRWordBankTerms: page.getCEFRWordBankTerms, getCEFRVariantsForScenario: page.getCEFRVariantsForScenario,
        getCEFRVariant: page.getCEFRVariant, getSentenceStartersForTask: page.getSentenceStartersForTask,
        i18nT: (k, d) => words[k] || d,
        LA: { trackScaffoldingSelection: (l, level) => logged.push(['level', level]), trackScaffoldingIntensityDelivered: (l, d) => logged.push(['delivered', plain(d)]),
            trackHintUsage() {}, trackWritingSupportToggled() {} } };
    scope.window.window = scope.window;
    scope.LA = scope.window.LA; scope.ResearchConfig = RC;
    scope.MARSVETApp = class {};
    const app = {
        currentScenario: scenario, currentLocationIndex: station, currentLanguage: lang, currentScaffolding: scenario.locations[station].writingTask.scaffolding,
        getText: (v) => (v && typeof v === 'object' ? v[lang] || '' : String(v ?? '')),
        escapeHTML: (s) => String(s ?? ''), renderStructuredTemplate: (t) => t.replace(/_{3,}/g, '___'),
        extractChecklistFromTemplate: () => '<label>part</label>',
        _snapshotStructuredFields: () => ({ fields: [], checks: [] }), _restoreStructuredFields() {}, _isDesignatedWriter: () => true,
        _setWritingSurfacesReadOnly() {}, _applyDraftToReadOnlyForm() {}, _lastDraftData: null, getCurrentWeek: () => scenario.week,
    };
    for (const name of ['switchScaffoldLevel', '_resolveWritingSupports', '_renderWritingSupports', '_renderWordBank', '_greekWord', '_applyWritingSupportVisibility',
        '_bindWritingFieldFocus', 'getSentenceStarters', 'getStudentCEFRLevel', '_renderTaskInstruction']) {
        app[name] = loadMethod(APP, name, scope).bind(app);
    }
    el('writing-screen').classList.add('active');
    el('guided-freeform').style.display = 'none';
    return { app, els, el, logged, scenario, scope };
}
const visible = (e) => e.style.display !== 'none' && !e.hidden && !e.cls.has('hidden');

test('7. without scaffolding: the full task, an empty box and nothing else, in every story', () => {
    for (const s of lessons) {
        for (const station of [0, 1]) {
            for (const lang of ['en', 'el']) {
                const { app, el, logged, scenario } = writing(s.id, { lang, station });
                app.switchScaffoldLevel('none');
                app._renderTaskInstruction();
                const place = `${s.id}/${station + 1} ${lang}`;
                assert.equal(visible(el('scaffolding-section')), false, place + ': no "Help me write"');
                assert.equal(visible(el('guided-freeform')), true, place + ': the box to write in');
                assert.equal(visible(el('structured-response')), false, place + ': no form');
                assert.equal(visible(el('writing-checklist')), false, place + ': no checklist');
                const task = scenario.locations[station].writingTask;
                assert.equal(el('task-instruction').textContent, (task.instructionWithoutForm || task.instruction)[lang], place + ': the whole task');
                const shown = logged.filter((x) => x[0] === 'delivered').map((x) => x[1]);
                assert.equal(shown.length, 1, place);
                assert.equal(shown[0].fadeLevel, 'NONE', place);
                assert.deepEqual(Object.entries(shown[0]).filter(([k, v]) => /Shown$/.test(k) && v).map(([k]) => k), [], place + ': nothing recorded as shown');
                assert.deepEqual([shown[0].wordBankTermsCount, shown[0].sentenceStartersCount, shown[0].hintsCount], [0, 0, 0], place);
            }
        }
    }
});

test('7b. no task speaks of a form to the group that has none', () => {
    // "Complete the initial inspection form" stood over an empty box.
    // ("COMPLETE" is also a status in the handover of week 4, and "κενά" the gaps in a witness's story.)
    const form = { en: /\bComplete the\b|\bfill(ed)? in\b|\bforms?\b|\bblanks?\b|\btemplate\b/, el: /συμπλήρωσ|συμπληρώ|φόρμα|έντυπο/i };
    const other = [];
    for (const s of lessons) {
        for (const station of [0, 1]) {
            for (const lang of ['en', 'el']) {
                const line = (level, edit) => {
                    const { app, el, scenario } = writing(s.id, { lang, station, edit });
                    if (edit) { scenario.ownerUid = 't1'; app._isTeachersInstruction = () => true; }
                    app.switchScaffoldLevel(level);
                    app._renderTaskInstruction();
                    return [el('task-instruction').textContent, scenario.locations[station].writingTask];
                };
                const place = `${s.id}/${station + 1} ${lang}`;
                const [without, task] = line('none');
                assert.doesNotMatch(without, form[lang], place);
                if (!task.instructionWithoutForm) continue;
                other.push(place);
                // The same task: only its first sentence is put another way.
                const rest = (t) => t.slice(t.search(/[.!?]\s/) + 1);
                assert.notEqual(without, task.instruction[lang], place);
                assert.equal(rest(without), rest(task.instruction[lang]), place + ': it asks for the same things');
                // With the form, and with the light help of weeks 4 to 6, nothing changes.
                assert.ok(task.instruction[lang].startsWith(line('high')[0]), place + ': with the form');
                assert.equal(line('low')[0], task.instruction[lang], place + ': with light help');
                // A teacher's own wording is never replaced.
                const own = 'Γράψτε στον κ. Παπαδόπουλο. Πείτε τι βρήκατε.';
                assert.equal(line('none', (t) => { t.instruction = { en: own, el: own }; })[0], own, place);
            }
        }
    }
    assert.equal(other.length, 8, other.join(', '));
});

test('8. with scaffolding: the form, the help and the same box of help in weeks 4 to 6 too', () => {
    for (const s of lessons) {
        for (const station of [0, 1]) {
            const { app, el, logged } = writing(s.id, { station });
            app.switchScaffoldLevel('high');
            assert.equal(visible(el('scaffolding-section')), true, s.id);
            assert.equal(visible(el('structured-response')), true, s.id + ': the form');
            const shown = logged.filter((x) => x[0] === 'delivered')[0][1];
            assert.equal(shown.fadeLevel, 'HIGH', s.id);
            assert.equal(shown.templateShown, true, s.id);
            assert.ok(shown.hintsCount >= 3 && shown.sentenceStartersCount >= 3 && shown.wordBankTermsCount >= 1, s.id);
        }
    }
});

test('9. a story that says its task in the form alone still has a task without it', () => {
    const line = /'writing\.plainTask':\s*\{ en: '([^']+)',\s*el: '([^']+)'/.exec(repoSource('ar-app/js/login-i18n.js'));
    assert.ok(line, 'the line in both languages');
    for (const [lang, said] of [['en', line[1]], ['el', line[2]]]) {
        const { app, el } = writing('tourism-02', { lang, words: { 'writing.plainTask': said }, edit: (task) => { delete task.instruction; } });
        app.switchScaffoldLevel('none');
        app._renderTaskInstruction();
        assert.equal(el('task-instruction').textContent, said, lang);
        app.switchScaffoldLevel('high');
        app._renderTaskInstruction();
        assert.equal(el('task-instruction').textContent, '', 'with the form nothing changes');
    }
});

test('10. a class put into the other group while a report is open gets that page at once, and keeps its text', () => {
    const redraw = (open, asked, now) => {
        const calls = [];
        const app = { currentScaffolding: {}, _scaffoldLevelAsked: asked, _getScaffoldOverride: () => null, _scaffoldingLevelNow: () => now,
            switchScaffoldLevel: (level, opts) => calls.push([level, opts.preserveWork]), _renderTaskInstruction: () => calls.push('task') };
        loadMethod(APP, '_redrawWritingForArm', { document: { getElementById: () => ({ classList: { contains: () => open } }) } }).call(app);
        return { calls, asked: app._scaffoldLevelAsked };
    };
    assert.deepEqual(redraw(true, 'high', 'none'), { calls: [['none', true], 'task'], asked: 'none' });
    assert.deepEqual(redraw(true, 'none', 'high'), { calls: [['high', true], 'task'], asked: 'high' });
    assert.deepEqual(redraw(true, 'high', 'high').calls, [], 'nothing to change');
    assert.deepEqual(redraw(false, 'high', 'none').calls, [], 'no report is open');
});

// ── 5: nobody changes it ────────────────────────────────────────────────────

test('11. the app takes no "Add writing support" in such a class, now or from before', () => {
    const run = (same) => {
        const calls = [];
        const scope = { window: { ConditionSystem: { isSameTool: () => same } }, document: { getElementById: () => null },
            localStorage: { getItem: () => JSON.stringify({ level: 'high', week: 4 }) } };
        const app = { _scaffoldOverride: 'high', _scaffoldOverrideKey: () => 'k', getCurrentWeek: () => 4, currentLanguage: 'en',
            _writeScaffoldOverride: () => calls.push('kept'), _showTeacherHint: () => calls.push('said') };
        const level = loadMethod(APP, '_getScaffoldOverride', scope).call(app);
        app._scaffoldOverride = null;
        loadMethod(APP, '_applyScaffoldingBump', scope).call(app, true);
        return { level, calls, set: app._scaffoldOverride };
    };
    assert.deepEqual(run(true), { level: null, calls: [], set: null });
    assert.deepEqual(run(false), { level: 'high', calls: ['kept', 'said'], set: 'high' }, 'every other class as before');
});

/** The live page with one chosen team of a condition. */
function livePage(condition) {
    const btns = ['high', 'low'].map((level) => ({ dataset: { level }, disabled: false, classList: { toggle() {}, contains: () => false } }));
    const lines = Object.fromEntries(['scaffold-caption', 'scaffold-note'].map((id) => [id, { textContent: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }]));
    const scope = { document: { querySelectorAll: () => btns, getElementById: (id) => lines[id] || null } };
    const sent = [];
    const d = { groups: { T1: { id: 'T1', teamData: { condition } } }, _teamDocs: {}, selectedGroupId: 'T1', _realTeamId: (id) => id,
        _writeScaffolding: () => { sent.push('sent'); return Promise.resolve(true); }, _activeScaffoldLevel: () => 'high' };
    for (const name of ['_scaffoldFixedByStudy', '_lockScaffold', 'setScaffolding']) d[name] = loadMethod(DASH, name, scope).bind(d);
    return { d, btns, lines, sent };
}

test('12. the live page locks the two buttons of such a team and says why', async () => {
    for (const c of SAME) {
        const { d, btns, lines, sent } = livePage(c);
        assert.equal(d._scaffoldFixedByStudy('T1'), true, c);
        d._lockScaffold(true);
        assert.deepEqual(btns.map((b) => b.disabled), [true, true]);
        assert.equal(lines['scaffold-note'].attrs['data-i18n'], 'dash.scaffold.noteFixed');
        assert.match(lines['scaffold-note'].textContent, /research study/);
        assert.equal(await d.setScaffolding('high'), false);
        assert.deepEqual(sent, [], 'nothing goes to the team');
        d._lockScaffold(false);
        assert.deepEqual(btns.map((b) => b.disabled), [false, false]);
        assert.equal(lines['scaffold-note'].attrs['data-i18n'], 'dash.scaffold.note');
    }
    for (const c of [...PAPER_STUDY, null, undefined]) assert.equal(livePage(c).d._scaffoldFixedByStudy('T1'), false, String(c));
});

test('13. the cards about such a team do not offer more help', () => {
    const fixed = loadFn(QUEUE, 'isHelpFixedTeam');
    for (const c of SAME) assert.equal(fixed({ condition: c }), true, c);
    for (const c of [...PAPER_STUDY, null]) assert.equal(fixed({ condition: c }), false, String(c));
    const filter = /\(spec\.actions \|\| \[\]\)\.filter\(function \(a\) \{([\s\S]*?)\}\)\.map/.exec(fn(QUEUE, 'renderCard'));
    assert.ok(filter, 'renderCard picks the buttons of a card');
    const offered = (meta) => [{ id: 'send-hint' }, { id: 'add-scaffolding' }, { id: 'boost-scaffolding' }]
        .filter(new Function('item', 'return function (a) {' + filter[1] + '}')({ meta })).map((a) => a.id);
    assert.deepEqual(offered({ helpFixed: true }), ['send-hint']);
    assert.equal(offered({}).length, 3);
    assert.equal(offered(undefined).length, 3);
});

// ── 6: grading ──────────────────────────────────────────────────────────────

test('14. the Grading pane goes by the condition of the team\'s class', () => {
    const render = loadFn(HUB, 'mcRenderAnswerMirror', {
        MV: { html: { escape: (v) => String(v ?? '') } }, hubT: (k, f) => `[${k}] ${f}`, mcStoryForClass: (s) => s,
        sbFindScenario: (id) => story(id), ResearchConfig: RC, AppState: { getSelectedClassName: () => 'C' }, getClasses: () => [],
        window: { ResearchConfig: RC, AnswerKey: page.AnswerKey, isExtensionScenario: page.isExtensionScenario,
            getScaffoldingWeekForScenario: page.getScaffoldingWeekForScenario, AppState: {} },
        console: { log() {}, warn() {} },
    });
    const free = 'We found a cooler that is too warm and we decided to wait.';
    const filled = (id) => story(id).locations[0].writingTask.scaffolding.high.template.replace(/_{3,}/g, 'our words');
    const noteOf = (html) => (/\[(hub\.mc\.grading\.mirror(?:NoScaffold|LowScaffold|NoKey))\]/.exec(html) || [])[1] || (/mc-key-row/.test(html) ? 'key' : 'nothing');
    for (const id of ['hvac-refrigeration-01', 'hvac-refrigeration-05', 'tourism-03', 'tourism-06']) {
        const week = story(id).week;
        assert.equal(noteOf(render(free, id, 0, WITHOUT)), 'hub.mc.grading.mirrorNoScaffold', id);
        assert.equal(noteOf(render(filled(id), id, 0, WITH)), 'key', id);
        assert.equal(noteOf(render(filled(id), id, 0, WITHOUT)), 'key', id + ': a form filled in before the class was moved keeps its key');
        assert.equal(noteOf(render(free, id, 0, 'AR_ASYMMETRIC')), week <= 3 ? 'key' : 'hub.mc.grading.mirrorLowScaffold', id);
        assert.equal(noteOf(render(free, id, 0)), week <= 3 ? 'key' : 'hub.mc.grading.mirrorLowScaffold', id + ': no condition');
    }
    // The training is the same for both groups, with its form and its key.
    assert.equal(noteOf(render(filled('week0-ministry-01'), 'week0-ministry-01', 0, WITHOUT)), 'key');
});

// ── 7: the exports ──────────────────────────────────────────────────────────

/** The research export over the given sessions, each with one report. */
function researchExport(sessions = []) {
    const ctx = withMV({ console: { log() {}, warn() {}, error() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {}, click() {} }), body: { appendChild() {}, removeChild() {} } },
        setTimeout: () => 0, clearTimeout() {}, window: {} });
    const files = ['ar-app/js/research-config.js', 'ar-app/js/pseudonymised-ids.js', 'ar-app/js/contribution-types.js',
        'ar-app/js/observer-codes.js', 'ar-app/analytics/erasure-filter.js', 'ar-app/analytics/research-analytics-export.js'];
    const page_ = loadUmd(files, { MV: ctx.MV, safeParseStored: ctx.safeParseStored, console: ctx.console, localStorage: ctx.localStorage,
        document: ctx.document, setTimeout: ctx.setTimeout, clearTimeout: ctx.clearTimeout });
    const ex = page_.ResearchAnalyticsExport;
    ex.db = null;
    ex.getSessions = async () => sessions;
    ex.getEvents = async () => sessions.map((s, i) => ({ eventId: 'e' + i, sessionId: s.sessionId, eventType: 'writing_submission',
        timestamp: '2027-02-02T09:20:00.000Z', data: { locationIndex: 0, wordCount: 40, role: 'recorder', responseText: 'ok' } }));
    for (const none of ['getPaperMicroSurveys', 'getStationMetrics', 'getPretestSurveys', 'getPosttestSurveys', 'getDelayedSurveys']) ex[none] = async () => [];
    return ex;
}
const session = (n, condition, scenarioId, weekNumber) => ({ sessionId: 's' + n, participantId: 'S00' + n, teamId: 'T00' + n, classId: 'C0' + n,
    role: 'recorder', condition, scenarioId, weekNumber, startTime: '2027-02-02T09:00:00.000Z', endTime: '2027-02-02T09:40:00.000Z' });

test('15. the research export names the study, the condition and the help', () => {
    const ex = researchExport();
    const expected = {
        AR_ASYMMETRIC: ['AR_ASYM', 'AR', 'ASYMMETRIC', 'AR_VS_PAPER'], AR_SYMMETRIC: ['AR_SYM', 'AR', 'SYMMETRIC', 'AR_VS_PAPER'],
        PAPER_ASYMMETRIC: ['PAPER_ASYM', 'PAPER', 'ASYMMETRIC', 'AR_VS_PAPER'], PAPER_SYMMETRIC: ['PAPER_SYM', 'PAPER', 'SYMMETRIC', 'AR_VS_PAPER'],
        [WITH]: ['AR_SCAFFOLDED', 'AR', 'ASYMMETRIC', 'SAME_TOOL'], [WITHOUT]: ['AR_UNSCAFFOLDED', 'AR', 'ASYMMETRIC', 'SAME_TOOL'],
        not_assigned: ['not_assigned', 'UNKNOWN', 'UNKNOWN', 'UNKNOWN'],
    };
    for (const [stored, [code, medium, mechanism, study]] of Object.entries(expected)) {
        const mapped = ex.mapCondition(stored);
        assert.deepEqual([mapped, ex.deriveFactors(mapped).medium, ex.deriveFactors(mapped).mechanism, ex.studyTypeOf(mapped)],
            [code, medium, mechanism, study], stored);
        const level = (week, scenarioId = 'tourism-0' + week) => ex.getScaffoldingLevel(week, ex._helpArm({ condition: stored, scenarioId }));
        const byWeek = [1, 2, 3, 4, 5, 6].map((w) => level(w));
        assert.deepEqual(byWeek, stored === WITH ? Array(6).fill('HIGH') : stored === WITHOUT ? Array(6).fill('NONE')
            : ['HIGH', 'HIGH', 'HIGH', 'LOW', 'LOW', 'LOW'], stored);
        assert.equal(level(0, 'week0-ministry-01'), 'HIGH', stored + ': the training');
        assert.equal(level(null, 'custom-1'), stored === WITH ? 'HIGH' : stored === WITHOUT ? 'NONE' : null, stored + ': the week is not known');
    }
});

test('16. every table with a condition carries the study, and the help its class really had', async () => {
    const ex = researchExport([session(1, WITH, 'tourism-05', 5), session(2, WITHOUT, 'tourism-01', 1),
        session(3, WITHOUT, 'week0-ministry-01', 0), session(4, 'AR_ASYMMETRIC', 'tourism-05', 5)]);
    const want = { S001: ['AR_SCAFFOLDED', 'SAME_TOOL', 'HIGH'], S002: ['AR_UNSCAFFOLDED', 'SAME_TOOL', 'NONE'],
        S003: ['AR_UNSCAFFOLDED', 'SAME_TOOL', 'HIGH'], S004: ['AR_ASYM', 'AR_VS_PAPER', 'LOW'] };
    const json = async (name) => JSON.parse(await ex[name]({ format: 'json' }));
    for (const name of ['exportStations', 'exportAnalysisLongitudinal', 'exportAnalysisMain']) {
        const rows = await json(name);
        assert.equal(rows.length, 4, name);
        for (const r of rows) {
            const [condition, study, level] = want[r.student_id];
            assert.deepEqual([r.condition, r.medium, r.mechanism, r.study_type], [condition, 'AR', 'ASYMMETRIC', study], `${name}, ${r.student_id}`);
            if ('scaffolding_level' in r) assert.equal(r.scaffolding_level, level, `${name}, ${r.student_id}`);
            assert.equal(Object.keys(r).pop(), 'study_type', name + ': the last column');
        }
    }
    for (const r of await json('exportSessions')) {
        assert.equal(r.scaffolding_level, want['S00' + r.session_id.slice(1)][2], 'sessions, ' + r.session_id);
    }
    const sessionsCsv = (await ex.exportSessionsCSV()).split('\n').map((l) => l.split(','));
    const col = (name) => sessionsCsv[0].indexOf(name);
    assert.deepEqual(sessionsCsv.slice(1).map((c) => [c[col('condition')], c[col('study_type')], c[col('scaffolding_level')]]), Object.values(want));
    const check = ex.buildManipulationCheckRows({ sessions: [session(1, WITH, 'tourism-05', 5)], events: [] })[0];
    assert.deepEqual([check.condition, check.study_type], ['AR_SCAFFOLDED', 'SAME_TOOL'], 'manipulation check');
    const code = ex.buildObserverCodeRows([{ teacherUid: 'u', classId: 'C01', teamId: 'T001', week: 5, station: 1, coder: 'teacher',
        updatedAt: '2027-02-02T10:00:00.000Z', condition: WITHOUT, scenarioId: 'tourism-05' }])[0];
    assert.deepEqual([code.condition, code.study_type, code.scaffolding_level], ['AR_UNSCAFFOLDED', 'SAME_TOOL', 'NONE'], 'observer codes');
});

test('16b. the export\'s own check accepts the help of a "Same tool" class and nothing else', async () => {
    const verdict = async (edit) => {
        const ex = researchExport([session(1, WITH, 'tourism-05', 5), session(2, WITHOUT, 'tourism-02', 2), session(4, 'AR_SYMMETRIC', 'tourism-04', 4)]);
        const csv = edit(await ex.exportStationsCSV());
        const out = await ex.validateExportData({ 'stations_export_x.csv': csv });
        return [...out.failed].some((line) => /Scaffolding level mismatch/.test(line)) ? 'mismatch' : 'fits';
    };
    assert.equal(await verdict((csv) => csv), 'fits');
    assert.equal(await verdict((csv) => csv.replace(/NONE/, 'HIGH')), 'mismatch', 'a class without scaffolding that had it');
    assert.equal(await verdict((csv) => csv.replace(/,LOW,/, ',HIGH,')), 'mismatch', 'the other study still follows the week');
});

test('16c. SPSS labels the study, both conditions and "none"', () => {
    const ex = researchExport();
    for (const table of ['analysis_main', 'analysis_longitudinal']) {
        const syntax = ex.exportSpssSyntax(table);
        assert.match(syntax, /^\s+study_type "[^"]+"/m, table);
        assert.match(syntax, /'AR_SCAFFOLDED' '[^']+' 'AR_UNSCAFFOLDED' '[^']+'/, table);
        assert.match(syntax, /\/study_type 'AR_VS_PAPER' '[^']+' 'SAME_TOOL' '[^']+'/, table);
        assert.match(syntax, /Keep study_type = 'AR_VS_PAPER'/, table);
    }
    assert.match(ex.exportSpssSyntax('analysis_longitudinal'), /'NONE' 'No scaffolding \(Same tool study\)'/);
});

test('17. the analytics files keep both groups\' sharing, and the help of each lesson', () => {
    const DE = repoSource('ar-app/analytics/data-export.js');
    const asym = loadFn(DE, 'MARSVET_isAsymmetricAr'), arm = loadFn(DE, 'MARSVET_helpArm');
    assert.deepEqual(SIX.map((c) => asym(c)), [true, false, false, false, true, true]);
    const level = (condition, scenarioId, week) => loadMethod(DE, '_getScaffoldingLevel', { window: { ResearchConfig: RC }, ResearchConfig: RC })
        .call({}, week, arm({ condition, scenarioId }));
    assert.equal(level(WITH, 'hvac-refrigeration-05', 5), 'HIGH');
    assert.equal(level(WITHOUT, 'hvac-refrigeration-01', 1), 'NONE');
    assert.equal(level(WITHOUT, 'week0-ministry-01', 0), 'HIGH');
    assert.equal(level('AR_ASYMMETRIC', 'hvac-refrigeration-05', 5), 'LOW');
    assert.equal(level('not_assigned', 'hvac-refrigeration-05', 5), 'LOW');
});

test('18. the analytics page counts "none" and shows its bar only when there is one', () => {
    const SRC = repoSource('ar-app/js/pages/analytics-dashboard/controller.js');
    const draw = (levels) => {
        const els = Object.fromEntries(['scaffold-none-row', 'scaffold-high', 'scaffold-medium', 'scaffold-low', 'scaffold-none']
            .map((id) => [id, { style: {}, hidden: true, textContent: '' }]));
        loadFn(SRC, 'updateScaffolding', { document: { getElementById: (id) => els[id] } })(
            [{ events: levels.map((level) => ({ eventType: 'scaffolding_selection', data: { level } })) }]);
        return els;
    };
    const mixed = draw(['none', 'none', 'high', 'low']);
    assert.deepEqual([mixed['scaffold-none'].textContent, mixed['scaffold-high'].textContent, mixed['scaffold-none-row'].hidden], ['50%', '25%', false]);
    assert.equal(draw(['high', 'low'])['scaffold-none-row'].hidden, true);
    assert.match(repoSource('ar-app/analytics/teacher-dashboard.html'), /id="scaffold-none-row" hidden/);
});

test('19. the register that goes with every export explains the second study', () => {
    const { MARSVET_exportSeams } = loadUmd(['ar-app/analytics/export-seams.js']);
    const seam = MARSVET_exportSeams().knownDiscontinuities.find((s) => s.id === 'SAME-TOOL-STUDY');
    assert.ok(seam);
    assert.deepEqual([...seam.affectedConditions], SAME);
    assert.match(seam.notFolded, /study_type AR_VS_PAPER/);
    assert.match(seam.notFolded, /compare the grades and the questionnaires/);
    assert.match(seam.summary, /After sending, AR_SCAFFOLDED reads how many of its checked answers match/);
});
