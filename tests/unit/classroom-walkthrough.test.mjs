// Learner presentation at submission, completion and in the scene viewer.
// Fails against the unmodified tree: 12 of 12.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { appSource, fn, loadUmd, MV_CORE, repoSource } from './source.mjs';

const data = loadUmd(['ar-app/scenarios-data.js', 'ar-app/js/scenario-normalize.js']);
const scenarios = vm.runInContext('Object.values(SCENARIOS_DATA).flatMap(s => s.scenarios)', data);
const hotel = scenarios.find(s => s.id === 'tourism-x1');
const appScript = new vm.Script(appSource() + '\nObject.create(MARSVETApp.prototype)');

function node() {
    const classes = new Set();
    return {
        style: {}, dataset: {}, children: [], textContent: '', innerHTML: '', value: '',
        classList: { contains: c => classes.has(c), remove: c => classes.delete(c),
            toggle: (c, on) => on ? classes.add(c) : classes.delete(c) },
        appendChild(el) { this.children.push(el); }, setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; },
        querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
    };
}

function page(ids) {
    const els = Object.fromEntries(ids.map(id => [id, node()]));
    const document = { ...node(), readyState: 'loading', documentElement: node(), body: node(), head: node(),
        createElement: node, getElementById: id => els[id] || null };
    return { els, document, addEventListener() {}, location: { search: '' }, navigator: {}, URLSearchParams,
        localStorage: { getItem: () => null, setItem() {} }, setTimeout() {}, clearTimeout() {} };
}

function writing(scenario = hotel) {
    const ctx = loadUmd([MV_CORE, 'ar-app/js/login-i18n.js', 'ar-app/js/answer-match.js',
        'ar-app/js/answer-key.js', 'ar-app/js/collaboration-ui.js'], page([
        'team-response', 'structured-response', 'guided-freeform', 'scaffold-content', 'sentence-starters',
        'writing-checklist', 'checklist-items', 'task-instruction', 'scene-observations',
        'feedback-section', 'completion-message', 'responses-summary',
    ]));
    const app = ctx.app = appScript.runInContext(ctx);
    ctx.i18nT = (k, fallback) => ctx.LoginI18n.map[k]?.[app.currentLanguage] ?? fallback;
    ctx.els['structured-response'].style.display = 'none';
    ctx.CASES = { exportResearchData: () => ({ summary: {} }) };
    ctx.NarrativeBranch = { getNarrativeSummary: () => ({ optimalDecisions: 1, scoredDecisions: 2 }) };
    Object.assign(app, {
        currentScenario: scenario, currentLocationIndex: 0, currentLanguage: 'en', responses: {},
        casesEnabled: true, collaborationEnabled: true, teamId: 'test',
        _isDesignatedWriter: () => true, _collectionWithdrawn: () => false,
        _isScenarioCompleted: () => false, _revisionReadOnly: () => false,
        _getDb: () => ({ collection: () => ({ doc: () => ({ async set(payload) { ctx.sent = payload; } }) }) }),
        _draftWriterUid: () => null, _readCasesTileSnapshot: () => null,
        _resolveWritingSupports: null, _updateFillCount: null, _reportSentHere: null,
        _completionTileMetrics: () => ({ integration: 87, interdependence: 72, sharingEvents: 2, contributions: 3 }),
    });
    return ctx;
}

test('MV-WALK-01: actual textarea mode gives the same receipt at both extremes and preserves the submitted score', async () => {
    // Even text pasted from a completed form is open when typed in the textarea.
    const pasted = hotel.locations[0].writingTask.scaffolding.high.template.replace(/___+/g, 'sample');
    for (const [score, text] of [[1, 'Internal notes for room 123'], [0, 'Dear guest, we are sorry for the delay.'], [1, pasted]]) {
        const ctx = writing();
        const { app, els } = ctx;
        els['team-response'].value = text;
        ctx.CASES.validateInfoIntegration = (idx, response, stats) => {
            assert.equal(stats.mode, 'textarea');
            return { score, feedback: [{ type: 'success', message: 'verdict' }, { type: 'missing', message: 'verdict' }] };
        };
        await app._submitWritingTaskInner();
        assert.equal(ctx.sent.integrationScore, score);
        assert.equal(ctx.sent.text, text);
        const [receipt, next] = els['feedback-section'].children;
        assert.match(receipt.innerHTML, /Response submitted[\s\S]*teacher/);
        assert.doesNotMatch(receipt.innerHTML, /%|verdict|score-circle|Report check/);
        assert.equal(typeof next.onclick, 'function');
        app._renderCompletionSummary({ drafts: [ctx.sent] });
        assert.doesNotMatch(els['completion-message'].textContent, /%|Great work/);
        assert.match(els['responses-summary'].innerHTML, /teacher/);
        assert.doesNotMatch(els['responses-summary'].innerHTML, /Excellent teamwork|Most of the report/);
    }
});

test('MV-WALK-01: unvalidated textarea stays neutral in Greek, mixed structured blanks keep their checks', () => {
    const ctx = writing();
    ctx.app.currentLanguage = 'el';
    const result = { score: 0.41, breakdown: { factualCorrect: 1, factualTotal: 2, openTotal: 2 }, feedback: [] };
    const html = ctx.CollabUI.createIntegrationFeedback(result, { mode: 'structured',
        blanks: [{ label: 'Time', status: 'wrong', expected: '12' }] }).innerHTML;
    assert.match(html, /41%[\s\S]*blank-wrong[\s\S]*12/);
    const open = ctx.CollabUI.createIntegrationFeedback({ score: 1, unvalidated: true }, { mode: 'textarea' }).innerHTML;
    assert.match(open, /υποβλήθηκε[\s\S]*εκπαιδευτικός/);
    assert.doesNotMatch(open, /%|score-circle/);
});

test('MV-WALK-01: a filled template pasted in LOW stays ungraded on a fresh teammate and a local reload', async () => {
    const writer = writing();
    writer.app.currentScaffolding = hotel.locations[0].writingTask.scaffolding;
    writer.app.switchScaffoldLevel('low');
    const text = writer.app.currentScaffolding.high.template.replace(/___+/g, 'sample  entry');
    writer.els['team-response'].value = text;
    writer.CASES.validateInfoIntegration = () => ({ score: 1, feedback: [] });
    await writer.app._submitWritingTaskInner();
    assert.equal(writer.sent.wordCount, text.trim().split(/\s+/).length);
    assert.ok(writer.AnswerKey.reconstructBlanks(writer.app.currentScaffolding.high.template, text)?.length);
    for (const local of [false, true]) {
        const { app, els } = writing();
        if (local) app.responses = structuredClone(writer.app.responses);
        else app._isDesignatedWriter = () => false;
        app._renderCompletionSummary(local ? { degraded: true, drafts: [] } : { drafts: [structuredClone(writer.sent)] });
        assert.doesNotMatch(els['completion-message'].textContent, /%|Great work/);
        assert.match(els['responses-summary'].innerHTML, /Your teacher will assess/);
        assert.doesNotMatch(els['responses-summary'].innerHTML, /Excellent teamwork/);
    }
});

test('MV-WALK-01: adjacent teacher blanks retain their structured result even when the key cannot separate them', async () => {
    const template = 'Name: ___ ___';
    // With a key of its own since 20 Dec 2026: without one a teacher's report
    // is not scored at all (teacher-story-in-class.test.mjs), and the score is
    // what shows here that the form was not taken for free writing.
    const scenario = { id: 'custom-test', name: 'Form', locations: [{ name: 'Desk',
        writingTask: { scaffolding: { high: { template, answers: ['Sample', 'Entry'] } } } }] };
    const writer = writing(scenario);
    const form = writer.els['structured-response'];
    const fields = ['Sample', 'Entry'].map(value => ({ value, getAttribute: () => 'Name' }));
    form.style.display = 'block';
    form.querySelector = () => form;
    form.querySelectorAll = selector => selector === 'input.template-field' ? fields : [];
    writer.app.collectWritingResponse = () => 'Name: Sample Entry';
    writer.CASES.validateInfoIntegration = () => ({ score: 0.9, feedback: [] });
    await writer.app._submitWritingTaskInner();
    assert.equal(writer.sent.wordCount, 2);
    const { app, els, AnswerKey } = writing(scenario);
    assert.equal(AnswerKey.reconstructBlanks(template, writer.sent.text), null);
    const truth = { drafts: [structuredClone(writer.sent)] };
    app._renderCompletionSummary(truth);
    assert.match(els['completion-message'].textContent, /Great work!.*Station 1: 90%/);
    assert.match(els['responses-summary'].innerHTML, /Excellent teamwork/);
    app.currentLanguage = 'el';
    app._renderCompletionSummary(truth);
    assert.match(els['completion-message'].textContent, /Σταθμός 1: 90%/);
    assert.match(els['responses-summary'].innerHTML, /Εξαιρετική ομαδική δουλειά/);
    app._renderCompletionSummary({ drafts: [{ ...writer.sent, wordCount: 3 }] });
    assert.doesNotMatch(els['completion-message'].textContent, /%/);
    assert.match(els['responses-summary'].innerHTML, /εκπαιδευτικός/);

    // The local writer has saved fields but no shared count. A stale
    // snapshot must not turn a different response into a checked form.
    app.responses = structuredClone(writer.app.responses);
    app._renderCompletionSummary(null);
    assert.match(els['responses-summary'].innerHTML, /Εξαιρετική ομαδική δουλειά/);
    app.responses[scenario.id][scenario.id + '-loc0'] = 'Name: Different Entry';
    app._renderCompletionSummary(null);
    assert.match(els['responses-summary'].innerHTML, /εκπαιδευτικός/);
});

test('MV-WALK-01: teammate reload separates prose and a real filled form, retaining team and decision measures', () => {
    const { app, els } = writing();
    const form = i => {
        const tpl = hotel.locations[i].writingTask.scaffolding.high.template;
        // One typed word per field, excluding the printed labels.
        return { text: tpl.replace(/___+/g, 'sample'), wordCount: tpl.match(/___+/g).length };
    };
    const drafts = [{ submitted: true, text: 'Dear guest, we apologise.', wordCount: 4, integrationScore: 1 },
        { submitted: true, ...form(1), integrationScore: 0.94 }];
    app._renderCompletionSummary({ drafts });
    const line = els['completion-message'].textContent;
    assert.match(line, /Station 2: 94%/);
    assert.doesNotMatch(line, /100%|Great work/);
    const summary = els['responses-summary'].innerHTML;
    assert.match(summary, /87%[\s\S]*Bringing information together/);
    assert.match(summary, /teacher[\s\S]*1\/2/);
    assert.doesNotMatch(summary, /Excellent teamwork|Solid work/);
    drafts[0].integrationScore = 0;
    app.currentLanguage = 'el';
    app._renderCompletionSummary({ drafts });
    assert.doesNotMatch(els['completion-message'].textContent, /0%/);
    assert.match(els['responses-summary'].innerHTML, /εκπαιδευτικός/);
    Object.assign(drafts[0], form(0));
    app.currentLanguage = 'en';
    app._renderCompletionSummary({ drafts });
    assert.match(els['completion-message'].textContent, /Station 1: 0%/);
});

test('MV-WALK-01: local open text on a degraded read cannot get an outcome from teamwork alone', () => {
    const { app, els } = writing();
    app.responses[hotel.id] = { [hotel.id + '-loc0']: 'A note for our guest' };
    app._renderCompletionSummary({ degraded: true, drafts: [] });
    assert.match(els['responses-summary'].innerHTML, /teacher/);
    assert.doesNotMatch(els['responses-summary'].innerHTML, /Excellent teamwork/);
});

test('MV-WALK-01: no report evidence means no verdict or submission claim, even with a high team tile', () => {
    for (const scenario of [hotel, ...scenarios.filter(s => /hvac-refrigeration-0[56]$/.test(s.id))]) {
        const ctx = writing(scenario);
        const { app, els } = ctx;
        app._isDesignatedWriter = () => false;
        for (const lang of ['en', 'el']) {
            app.currentLanguage = lang;
            for (const truth of [null, { degraded: true, drafts: [null, null] }]) {
                app._renderCompletionSummary(truth);
                const html = els['responses-summary'].innerHTML;
                assert.match(html, /72%[\s\S]*87%[\s\S]*1\/2/);
                assert.ok(html.includes(ctx.i18nT('comp.notCompleted')));
                for (const [key, copy] of Object.entries(ctx.LoginI18n.map)) {
                    if (key.startsWith('comp.outcome.') || key === 'comp.teamSubmitted' || key === 'writing.open.received') {
                        assert.ok(!html.includes(copy[lang]), key);
                    }
                }
            }
        }
    }
});

test('MV-WALK-02: repeated visits keep original tick indices and displaced headings are text only', () => {
    const ctx = writing();
    const { app, els } = ctx;
    const ticks = [];
    ctx.LA = { trackScaffoldingSelection() {}, trackChecklistTick: (...args) => ticks.push(args) };
    for (const i of [0, 1, 0]) {
        app.currentLocationIndex = i;
        app.currentScaffolding = hotel.locations[i].writingTask.scaffolding;
        app.switchScaffoldLevel('low');
        const html = els['checklist-items'].innerHTML;
        assert.doesNotMatch(html, /<span>\s*_+\s*<\/span>/);
        const indices = [...html.matchAll(/data-index="(\d+)"/g)].map(m => +m[1]);
        // The report's title and its ready-made lines (Location, To) are no items.
        assert.deepEqual(indices, i ? [3, 4, 6, 7] : [2, 3, 4, 6]);
        app.trackChecklistItem(indices.at(-1), true);
        if (!i) assert.match(html.slice(html.lastIndexOf('</label>')), /INVITATION TO RETURN/);
    }
    assert.deepEqual(ticks, [[0, 6, true], [1, 7, true], [0, 6, true]]);
    const html = app.extractChecklistFromTemplate('_____\nSECTION:\n- ______\nAFTER:');
    assert.deepEqual([...html.matchAll(/data-index="(\d+)"/g)].map(m => +m[1]), [1, 3]);
});

// The list stopped after eight rows, in the middle of the second of three
// outdoor units, so it left out the warning, the materials and the priorities.
// Fails against the unmodified tree: 1 of 1.
test('the list of what to include names every part of the handover, not the first eight', () => {
    const { app, els } = writing();
    const handover = data.MARSVET_normalizeScenarioShape(scenarios.find(s => s.id === 'hvac-refrigeration-04'));
    app.currentScenario = handover;
    const parts = [['ODU-3 (Floors 7-9 + Restaurant)', 'WARNING', 'MATERIALS NEEDED', 'PRIORITIES FOR NIGHT SHIFT'],
        ['TOOL LOCATIONS', 'RECOMMENDED WORK ORDER FOR NIGHT SHIFT']];
    handover.locations.forEach((loc, i) => {
        app.currentLocationIndex = i;
        app.currentScaffolding = loc.writingTask.scaffolding;
        app.switchScaffoldLevel('low');
        const html = els['checklist-items'].innerHTML;
        for (const part of parts[i]) assert.ok(html.includes('>' + part + '<'), part);
        assert.deepEqual([...html.matchAll(/data-index="(\d+)"/g)].map(m => +m[1]), i ? [3, 4, 5, 6, 7] : [4, 5, 7], 'only the original first eight have a tick');
    });
});

// The list named the report's own title and lines that come filled in
// ("Location: Guest Arrival and Welcome"), as if the team had to write them.
// Fails against the unmodified tree: 1 of 1.
test('the list of what to include names only what the team writes', () => {
    const { app, els } = writing();
    const listed = (scenario, i) => {
        app.currentScenario = scenario;
        app.currentLocationIndex = i;
        app.currentScaffolding = scenario.locations[i].writingTask.scaffolding;
        app.switchScaffoldLevel('low');
        return [...els['checklist-items'].innerHTML.matchAll(/<(?:span|div [^>]*)>([^<]*)<\/(?:span|div)>/g)].map(m => m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
    };
    const of = (id) => data.MARSVET_normalizeScenarioShape(scenarios.find(s => s.id === id));
    assert.deepEqual(listed(of('tourism-01'), 0), ['GUEST DETAILS', 'Guest status', 'SPECIAL NEEDS AND REQUESTS IDENTIFIED',
        'ROOM ASSIGNMENT CHECK', 'PRE-ARRIVAL QUALITY CHECK', 'LATE CHECK-IN PROTOCOL', 'RECOMMENDATIONS TO THE FRONT DESK']);
    for (const lang of ['en', 'el']) {
        app.currentLanguage = lang;
        for (const s of scenarios.map(x => of(x.id))) {
            s.locations.forEach((loc, i) => {
                const template = loc.writingTask?.scaffolding?.high?.template;
                if (!template) return;
                const items = listed(s, i);
                assert.ok(items.length >= 3, `${s.id} ${i}: ${items}`);
                assert.ok(!items.includes(template.split('\n')[0].trim()), `${s.id} ${i}: the title`);
                assert.deepEqual(items.filter(x => /^(?:Location|Case|Client|Site|To)\b|: \S|^"/.test(x)), [], `${s.id} ${i}`);
            });
        }
    }
    // A teacher's form that opens with a part, not a title, keeps it.
    assert.match(app.extractChecklistFromTemplate('PLAN\n___\n\nCOSTS\n___'), /PLAN[\s\S]*COSTS/);
    assert.match(app.extractChecklistFromTemplate('PLAN\nCOSTS'), /PLAN[\s\S]*COSTS/);
});

// The new cold room's list read "Result: [ ] Pass [ ] Fail" beside a tick box of
// its own. Fails against the unmodified tree: 1 of 1.
test('the list of what to include shows no empty brackets of the form', () => {
    const { app, els } = writing();
    const coldRoom = data.MARSVET_normalizeScenarioShape(scenarios.find(s => s.id === 'hvac-refrigeration-x1'));
    app.currentScenario = coldRoom;
    app.currentLocationIndex = 0;
    app.currentScaffolding = coldRoom.locations[0].writingTask.scaffolding;
    app.switchScaffoldLevel('low');
    const html = els['checklist-items'].innerHTML;
    assert.match(html, /<span>Result<\/span>/);
    assert.match(html, />Repeat the pressure test</);
    assert.doesNotMatch(html, /\[ ?\]/);
});

test('MV-WALK-02: a prompt without a form keeps its full instruction without a dummy checklist', () => {
    const { app, els } = writing();
    for (const authored of scenarios.filter(s => /hvac-refrigeration-0[56]$/.test(s.id))) {
        // As a teacher's own story: a full prompt and questions, and no form.
        const s = JSON.parse(JSON.stringify(authored));
        for (const loc of s.locations) delete loc.writingTask.scaffolding.high;
        app.currentScenario = data.MARSVET_normalizeScenarioShape(s);
        for (const [i, loc] of s.locations.entries()) {
            app.currentLocationIndex = i;
            app.currentLanguage = i ? 'el' : 'en';
            app.currentScaffolding = loc.writingTask.scaffolding;
            app.switchScaffoldLevel('low');
            app._renderTaskInstruction();
            app._applyResponsePlaceholder(true);
            assert.equal(els['task-instruction'].textContent, loc.writingTask.prompt[app.currentLanguage]);
            assert.equal(els['writing-checklist'].style.display, 'none');
            assert.doesNotMatch(els['team-response'].placeholder, /checklist|λίστα/i);
        }
    }
    app.currentScaffolding = hotel.locations[0].writingTask.scaffolding;
    app.switchScaffoldLevel('low');
    assert.notEqual(els['writing-checklist'].style.display, 'none');
});

test('MV-WALK-02: the reader reminder follows the input surface and keeps the observation intact', () => {
    const { app, els, localStorage } = writing();
    localStorage.getItem = () => JSON.stringify({ findings: [{ text: 'Visible <finding>' }] });
    const observations = () => { app.renderSceneObservations(); return els['scene-observations'].innerHTML; };
    assert.match(observations(), /Visible &lt;finding&gt;[\s\S]*reader/);
    app.currentLanguage = 'el';
    assert.match(observations(), /παραλήπτη|διαβάσει/);
    els['structured-response'].style.display = 'block';
    assert.match(observations(), /Χρησιμοποίησέ τες/);
});

const viewer = repoSource('ar-app/js/pages/scene-viewer/controller.js');
function scene() {
    const ctx = loadUmd(['ar-app/js/decision-text.js', 'ar-app/js/decision-system.js'], page([
        'lbl-decide', 'decide-btn', 'decide-cue', 'decide-state', 'agents-list', 'agents-panel', 'agents-help',
    ]));
    ctx.els['lbl-decide'].closest = () => ctx.els['decide-btn'];
    Object.assign(ctx, {
        currentScenario: hotel, currentLocation: 0, currentLang: 'en', titleEl: null,
        locations: hotel.locations.map(l => ({ id: l.id, nameI18n: l.name, name: l.name.en })),
        escC: String, i18nT: (k, fallback) => fallback, closeAllPanels() {},
        // The viewer's own station change, as Next and the way back use it.
        goToLocation(i) { ctx.wentTo = (ctx.wentTo || []).concat(i); ctx.currentLocation = i; },
    });
    vm.runInContext(viewer.slice(viewer.indexOf('var UI_STRINGS ='), viewer.indexOf('function t(key)')) +
        ['t', 'applyChromeLang', 'decisionLeftOpen', 'sendsForRecorder', 'stationOf', 'decideTarget', 'updateDecideButtonState',
            'triggerDecisionPoint', 'continueAfterDecision', 'populateAgentsPanel', 'presentScenarioCharacterGreeting']
            .map(name => fn(viewer, name)).join(';\n'), ctx);
    return ctx;
}

test('MV-WALK-03: a decision opens only at its own station, in both directions, with a way back to a missed one, in EN and EL', () => {
    // The owner's test of 18 Dec 2026: at station 1, Decide after the
    // station's answer opened station 2's decision. Codex's check of the
    // first fix: a team that skipped station 1's decision got it at station 2
    // and logged it there. Both directions are bound now.
    const ctx = scene();
    const ds = ctx.decisionSystem;
    const cue = ctx.els['decide-cue'];
    const btn = ctx.els['decide-btn'];
    const label = () => ctx.els['lbl-decide'].textContent;
    const points = [{ id: 'a', location: ctx.locations[0].id, options: [{ id: 'yes' }] },
        { id: 'b', location: ctx.locations[1].id, question: { en: 'future question' }, options: [{ id: 'no' }] }];
    ds.decisionPoints = ds.normalizeScenarioDecisionPoints(points);
    const opened = [];
    ds.triggerDecision = id => opened.push(id);
    ds.continue = () => { ds.currentDecision = null; };
    ctx.applyChromeLang();

    // Forward: station 1's opens; then station 2's opens nothing at station 1.
    assert.equal(cue.textContent, '');
    ctx.triggerDecisionPoint();
    assert.deepEqual(opened, ['a']);
    ds.decisionHistory.push({ decisionId: 'a', selectedOption: 'yes' });
    ctx.continueAfterDecision();
    assert.match(cue.textContent, /Station 2[\s\S]*opens at that station/);
    assert.ok(cue.textContent.includes(ctx.locations[1].name));
    assert.doesNotMatch(cue.textContent, /future question/);
    assert.equal(btn['aria-disabled'], 'true', 'the button opens nothing here');
    ctx.triggerDecisionPoint();
    assert.deepEqual(opened, ['a']);
    ctx.currentLang = 'el';
    ctx.applyChromeLang();
    assert.match(cue.textContent, /Σταθμός 2[\s\S]*ανοίγει σε εκείνον τον σταθμό/);
    ctx.currentLang = 'en';
    ctx.applyChromeLang();

    // Reverse: a team that skipped station 1's decision gets station 2's
    // own at station 2, never station 1's.
    ds.decisionHistory.length = 0;
    ctx.currentLocation = 1;
    ctx.updateDecideButtonState();
    assert.equal(cue.textContent, '');
    ctx.triggerDecisionPoint();
    assert.deepEqual(opened, ['a', 'b'], 'station 2 opens its own decision');
    ds.decisionHistory.push({ decisionId: 'b', selectedOption: 'no' });
    ctx.continueAfterDecision();
    // The missed one: the button is the way back, and says so.
    assert.equal(label(), 'Go to Station 1');
    assert.match(cue.textContent, /Station 1[\s\S]*still has a decision to make/);
    assert.equal(btn['aria-disabled'], undefined);
    ctx.triggerDecisionPoint();
    assert.deepEqual(opened, ['a', 'b'], 'nothing opens at station 2');
    assert.deepEqual(ctx.wentTo, [0], 'the button goes back to station 1');
    ctx.updateDecideButtonState();
    assert.equal(cue.textContent, '');
    ctx.triggerDecisionPoint();
    assert.deepEqual(opened, ['a', 'b', 'a'], 'station 1 opens it');
    ctx.currentLang = 'el';
    ctx.currentLocation = 1;
    ctx.applyChromeLang();
    assert.equal(label(), 'Πήγαινε στον Σταθμό 1');
    assert.match(cue.textContent, /Σταθμός 1[\s\S]*ακόμα μια απόφαση/);
    ctx.currentLang = 'en';

    // Opened at station 1 and left: at station 2 the button goes back to it;
    // at station 1 it reopens. An answered one is read-only feedback and
    // reopens anywhere.
    ds.currentDecision = ds.decisionPoints.a;
    ds.answerSelected = false;
    ctx.currentLocation = 1;
    ctx.applyChromeLang();
    assert.equal(label(), 'Go to Station 1');
    assert.match(cue.textContent, /still open/);
    ctx.currentLocation = 0;
    ctx.updateDecideButtonState();
    assert.equal(cue.textContent, '');
    ds.answerSelected = true;
    ctx.currentLocation = 1;
    ctx.updateDecideButtonState();
    assert.equal(cue.textContent, '');
    assert.equal(label(), 'See answer');
    ds.decisionHistory.push({ decisionId: 'a', selectedOption: 'yes' });
    ctx.continueAfterDecision();
    assert.equal(label(), 'Done');

    // The first decision itself can belong to station two.
    ds.decisionHistory.length = 0;
    ds.answerSelected = false;
    ctx.currentLocation = 0;
    ctx.currentScenario = { decisionPoints: [{ id: 'x', locationId: ctx.locations[1].id, options: [{}] }] };
    ds.decisionPoints = ds.normalizeScenarioDecisionPoints(ctx.currentScenario.decisionPoints);
    ctx.updateDecideButtonState();
    assert.match(cue.textContent, /Station 2/);
    ctx.triggerDecisionPoint();
    assert.deepEqual(opened, ['a', 'b', 'a']);
});

test('decisions answered before the page loaded are marked answered, without logging, and only real ones', async () => {
    const ctx = scene();
    const ds = ctx.decisionSystem;
    ds.decisionPoints = ds.normalizeScenarioDecisionPoints([
        { id: 'a', location: ctx.locations[0].id, options: [{ id: 'yes', points: 10, isOptimal: true }, { id: 'no' }] },
        { id: 'b', location: ctx.locations[1].id, options: [{ id: 'no' }] }]);
    assert.equal(ds.markAnswered('a', 'yes'), true);
    assert.equal(ds.markAnswered('a', 'no'), false, 'once');
    assert.equal(ds.markAnswered('zz', 'yes'), false, 'unknown id');
    assert.equal(ds.isDecisionAnswered('a'), true);
    assert.equal(ds.getTotalPoints(), 10);
    // The team's record, read once per page.
    const queries = [];
    ds._getDb = () => ({ collection: (c) => ({ where: (f, op, v) => { queries.push([c, f, v]); const q = { where: (f2, op2, v2) => { queries.push([c, f2, v2]); return q; },
        get: async () => ({ docs: [{ data: () => ({ decisionId: 'b', optionId: 'no' }) }, { data: () => ({ decisionId: 'a', suggestions: {} }) }] }) }; return q; } }) });
    ds.teamId = 'T1';
    ds.scenarioId = 'S1';
    assert.equal(await ds.loadTeamAnswers(), 1);
    assert.deepEqual(queries, [['teamDecisions', 'teamId', 'T1'], ['teamDecisions', 'scenarioId', 'S1']]);
    assert.equal(ds.isDecisionAnswered('b'), true);
    ds.teamId = null;
    assert.equal(await ds.loadTeamAnswers(), 0, 'no team, nothing read');
});

test('MV-WALK-04: Characters describes reading and team discussion, keyboard opens the original line once', () => {
    const ctx = scene();
    const lines = [], events = [];
    ctx.dialogueSystem = { show() {}, displayDialogue: line => lines.push(line) };
    ctx.LA = { logEvent: (type, payload) => events.push([type, payload.character_id]) };
    ctx.currentScenario = { characters: [{ id: 'speaker', name: 'A', line: { en: 'Ready?', el: 'Έτοιμοι;' } }] };
    for (const lang of ['en', 'el']) {
        ctx.currentLang = lang;
        ctx.populateAgentsPanel();
        const card = ctx.els['agents-list'].children.at(-1);
        assert.match(card['aria-label'], lang === 'en' ? /Read/ : /Διάβασε/);
        assert.match(ctx.els['agents-help'].textContent, lang === 'en' ? /discuss.*team/i : /συζήτησέ τη.*ομάδα/i);
        card.onkeydown({ key: 'Enter', preventDefault() {} });
    }
    assert.deepEqual(lines, ['Ready?', 'Έτοιμοι;']);
    assert.deepEqual(events, Array(2).fill(['character_line_opened', 'speaker']));
});

// A team of four that has lost two students goes on as a team of two, and its
// Critic is the Recorder too. The report went out as the Critic's, and sent
// without a connection it was refused once the seat had passed to a teammate:
// firestore.rules (currentReportWriter) takes a late report of the Recorder only.
test('the report of a student who holds the Critic and the Recorder is sent as the Recorder\'s', async () => {
    const sentAs = async (currentRole, roles) => {
        const ctx = writing();
        let report;
        ctx.SessionLock = { writePendingSubmission: (r) => { report = r; return new Promise(() => {}); } };
        ctx.els['team-response'].value = 'Dear guest, we are sorry for the delay.';
        ctx.CASES.validateInfoIntegration = () => ({ score: 1, feedback: [] });
        Object.assign(ctx.app, { studentId: 'S001', currentRole, _getEffectiveRoles: () => roles });
        await ctx.app._submitWritingTaskInner();
        return report.submittedByRole;
    };
    assert.equal(await sentAs('critic', ['critic', 'recorder']), 'recorder');
    assert.equal(await sentAs('recorder', ['recorder', 'critic']), 'recorder');
    // A teammate in the seat still sends under their own role.
    assert.equal(await sentAs('critic', ['critic']), 'critic');
    assert.equal(await sentAs('narrator', ['navigator', 'narrator']), 'narrator');
});
