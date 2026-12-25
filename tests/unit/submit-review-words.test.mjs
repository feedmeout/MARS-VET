/**
 * The review before sending counts the vocabulary words of a report and names
 * at most three. "Used 5 vocabulary words" over three names read as a wrong
 * count, so the line says when there are more.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();

/** The words line of the review for a report that uses `words`. */
async function wordsLine(words) {
    let shown = null;
    const el = () => ({ dataset: {}, style: {}, value: '', textContent: '', focus() {}, closest: () => null, querySelectorAll: () => [], setAttribute() {}, classList: { contains: () => true, add() {}, remove() {} } });
    const scope = {
        window: {
            i18nT: (_key, fallback) => fallback,
            MarsStates: { showSubmitReview: async (options) => { shown = options; return 'edit'; } }
        },
        document: { activeElement: null, body: {}, querySelector: () => null, querySelectorAll: () => [], getElementById: el },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        MARSVETApp: { OFFLINE_SUBMIT_TIMEOUT_MS: 6000 }, navigator: { onLine: true }, firebase: undefined,
        setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: run => run(),
        mvAlert() {}, console: { warn() {}, error() {}, log() {} }
    };
    const app = {
        teamId: 'T1', studentId: 'S1', currentRole: 'recorder', currentLanguage: 'en',
        currentScenario: { id: 'hvac-refrigeration-06', locations: [{ writingTask: {} }, {}] }, currentLocationIndex: 0,
        _revisionReadOnly: () => false, _isScenarioCompleted: () => false, _isDesignatedWriter: () => true,
        _outsideTheLesson: () => false, _writerNotInResearch: () => false, _reportClosed: () => false,
        _getWritingResponseStats: () => ({ mode: 'freeform', userText: 'the report', filledFields: 1, checkedChecks: 0, totalFields: 0 }),
        collectWritingResponse: () => 'the report', _vocabularyUsed: () => words, saveDraft() {}, _hidePhaseNotice() {},
        _teamDraftId: () => 'T1__hvac-refrigeration-06__loc0', _refreshLocationNav() {}
    };
    for (const name of ['submitWritingTask', '_submitWritingTaskInner', '_writingSubmitKey', '_writingSubmitKeyFor']) {
        app[name] = loadMethod(APP, name, scope);
    }
    await app.submitWritingTask();
    return shown.checklist[0];
}

test('up to three words are all named', async () => {
    assert.equal((await wordsLine(['cable tray', 'hot spot', 'rerouting'])).note, 'cable tray · hot spot · rerouting');
    assert.equal((await wordsLine([])).note, '');
});

test('more than three words: three are named and the line says there are more', async () => {
    const line = await wordsLine(['cable tray', 'hot spot', 'rerouting', 'server', 'breaches']);
    assert.match(line.label, /vocabulary words/);
    assert.equal(line.note, 'cable tray · hot spot · rerouting · …');
});
