/**
 * The minutes on the end page and scenario_completion's totalTimeSeconds count
 * from the opening of the story to its end.
 *
 * The start was held in memory, and every return from the AR view is a new
 * page: a Recorder who spent 288 s and 79 s at two stations read "3 minutes",
 * and the study's event said 150 seconds. The minutes also went on growing on
 * the end page, which is painted again on a language switch.
 *
 * Fails against the unmodified tree: 3 of 4. The fourth holds the kept start
 * to its own lesson.
 *
 * An Undo of the last report opens a finished story again. Its second end said
 * the minutes of the first one, without the time the team went on writing. That
 * case fails without its own change.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();
const MIN = 60 * 1000;
const STORIES = { hvac: { scenarios: ['one', 'two'].map((id) => ({ id, name: { en: id }, locations: [{ name: 'A' }, { name: 'B' }] })) } };
const NAMES = ['loadScenarioById', 'startScenario', 'showCompletion', '_renderCompletionStamp', '_onLiveSessionSnapshot',
    '_retractTeamSubmission', '_openStoryClock', '_readStoryClock', '_clearStoryClock', '_storyElapsedSec'];

/** A phone: one storage and one clock; page() is a page load on it. */
function phone() {
    const store = new Map();
    let now = 1_800_000_000_000;
    const events = [];
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
    };
    function page() {
        const shown = [];
        const node = new Proxy({}, { get: (t, k) => (k === 'querySelector' ? () => null : k === 'querySelectorAll' ? () => [] : t[k] ?? (() => {})), set: (t, k, v) => { t[k] = v; return true; } });
        const window = {
            LA: { trackSessionStart() {}, trackScenarioCompletion: (id, sec) => events.push([id, sec]) },
            MarsStates: { showCompletionScreen: (host, o) => shown.push(o.summary ?? o.totals ?? JSON.stringify(o)) },
            i18nT: (k, f) => f,
        };
        const document = { getElementById: () => null, querySelector: () => node, querySelectorAll: () => [], createElement: () => node };
        const FakeDate = class extends Date { static now() { return now; } };
        const scope = { window, document, localStorage, Date: FakeDate, SCENARIOS_DATA: STORIES, setTimeout: () => 0, clearTimeout() {}, clearInterval() {},
            MV_STORY_CLOCK_KEY: 'marsvet-story-clock', MV_STATION_CLOCK_MAX_AGE_MS: 4 * 60 * MIN, console: { warn() {}, log() {} }, mvAlert() {} };
        const own = { currentRole: 'recorder', currentLanguage: 'en', responses: {}, currentScenario: null, currentLocationIndex: 0, casesEnabled: false,
            _normalizeScenarioShape: (s) => s, _isPaperStudent: () => false, _teamChannelKey: () => 'noteam', _readActiveScenario: () => null,
            getText: (x) => (x && x.en) || x, _isScenarioCompleted: () => false, _getEffectiveRoles: () => ['recorder'] };
        for (const name of NAMES) { try { own[name] = loadMethod(APP, name, scope); } catch (e) { /* not in the unmodified tree */ } }
        // Everything else the app does on these paths is not under test.
        const app = new Proxy(own, { get: (t, k) => (k in t ? t[k] : (typeof k === 'string' && /^(_[a-z]|render|show|update|save|load|is[A-Z])/.test(k)
            && !/^_(story|timed|live|pending|session|later|active|last|submitted|completion|class|role|team[A-Z])/.test(k) ? () => undefined : undefined)) });
        return { app, minutes: () => /(\d+) minutes?/.exec(JSON.stringify(shown.at(-1)))?.[1] };
    }
    return { page, events, wait: (ms) => { now += ms; }, now: () => now };
}

test('a return from the AR view goes on with the story\'s time', async () => {
    const p = phone();
    p.page().app.loadScenarioById('one');
    p.wait(5 * MIN);
    const back = p.page();
    back.app.loadScenarioById('one', 1);
    p.wait(MIN);
    await back.app.showCompletion();
    assert.deepEqual(p.events, [['one', 360]]);
    assert.equal(back.minutes(), '6');
});

test('the end page painted again keeps the minutes', async () => {
    const p = phone();
    const page = p.page();
    page.app.startScenario(STORIES.hvac.scenarios[0]);
    p.wait(4 * MIN);
    await page.app.showCompletion();
    p.wait(10 * MIN);
    page.app._renderCompletionStamp();
    assert.equal(page.minutes(), '4');
});

test('another story has its own time, and so has the same one started anew', async () => {
    const p = phone();
    const page = p.page();
    page.app.loadScenarioById('one');
    p.wait(20 * MIN);
    page.app.loadScenarioById('two');
    p.wait(3 * MIN);
    await page.app.showCompletion();
    p.wait(30 * MIN);
    page.app.startScenario(STORIES.hvac.scenarios[1]);
    p.wait(2 * MIN);
    await page.app.showCompletion();
    assert.deepEqual(p.events, [['two', 180], ['two', 120]]);
});

test('an Undo after the end goes on with the story\'s time, on a new page too', async () => {
    for (const reload of [false, true]) {
        const p = phone();
        let page = p.page();
        page.app.startScenario(STORIES.hvac.scenarios[0]);
        p.wait(10 * MIN);
        await page.app.showCompletion();
        p.wait(0.5 * MIN);
        page.app._retractTeamSubmission({ scenarioId: 'one', locationIndex: 1 });
        p.wait(4 * MIN);
        if (reload) { page = p.page(); page.app.loadScenarioById('one', 1); }
        p.wait(1.5 * MIN);
        await page.app.showCompletion();
        assert.deepEqual(p.events, [['one', 600], ['one', 960]]);
        assert.equal(page.minutes(), '16');
    }
});

test('the next lesson with the same story starts from zero', async () => {
    const p = phone();
    const first = p.page();
    first.app.loadScenarioById('one');
    p.wait(20 * MIN);
    const second = p.page();
    Object.assign(second.app, { _liveSession: { sessionId: 'lesson-1' }, _dropIntoLiveScenario() {} });
    second.app._onLiveSessionSnapshot([{ data: () => ({ sessionId: 'lesson-2', state: 'active', scenarioId: 'one', liveStartTimeMs: p.now(), durationMs: 45 * MIN }) }]);
    second.app.loadScenarioById('one');
    p.wait(7 * MIN);
    await second.app.showCompletion();
    assert.deepEqual(p.events, [['one', 420]]);
    assert.equal(second.minutes(), '7');
});
