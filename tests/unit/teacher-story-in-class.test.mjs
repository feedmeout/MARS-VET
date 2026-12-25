/**
 * A teacher's own story works in class from the first station to the last.
 *
 * It differs from the built-in stories in four ways the student pages did not allow for: it reaches the device after the
 * page has started, it has no authored perspectives (only what each role is told), it has no answer key, and its report is
 * at the last station alone. So the way back from the AR view read "Scenario not found", the team's panel stood at "0 of 4
 * told", a full report read "0%: few answers match", and the stations before the last offered a Writing Task that was not
 * there. tests/e2e/teacher-story-in-class.spec.mjs plays one through in the page.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { appSource, hubSource, fn, loadMethod, loadUmd, methodBody, MV_CORE, repoSource } from './source.mjs';

const APP = appSource();
const plain = (v) => JSON.parse(JSON.stringify(v));

// ── The way back ────────────────────────────────────────────────────────────

function device({ lands = null, again = null, pointer = null, delays = [] } = {}) {
    const SCENARIOS_DATA = { tourism: { scenarios: [{ id: 'tourism-01' }] }, 'subj-lab': { scenarios: [] } };
    const log = [];
    const put = (id) => {
        if (id === 'tourism-01') SCENARIOS_DATA.tourism.scenarios[0] = { id, ownerUid: 't' };
        else if (id) SCENARIOS_DATA['subj-lab'].scenarios.push({ id, ownerUid: 't' });
    };
    const self = {
        _teacherStories: new Promise((ok) => setTimeout(() => { log.push('stories'); put(lands); ok(); }, 5)),
        loadCustomScenarios: async () => { log.push('again'); put(again); },
        _readActiveScenario: () => pointer,
    };
    const when = loadMethod(APP, '_whenScenarioHere', { SCENARIOS_DATA, setTimeout: (fn, ms) => { delays.push({ fn, ms }); } }).bind(self);
    return { when, log, self, words: () => (SCENARIOS_DATA.tourism.scenarios[0].ownerUid ? 'edited' : 'original') };
}

test('a built-in scenario is entered at once, and nothing is loaded for it', () => {
    const { when, log } = device();
    when('tourism-01', () => log.push('in'));
    assert.deepEqual(log, ['in']);
});

test('a teacher’s story is entered when the stories the page started loading have landed', async () => {
    const { when, log } = device({ lands: 'custom-x' });
    await new Promise((ok) => when('custom-x', () => { log.push('in'); ok(); }));
    assert.deepEqual(log, ['stories', 'in'], 'with no second read');
});

test('it looks once more when the first load ran before the class link, and goes on whatever comes', async () => {
    const late = device({ again: 'custom-x' });
    await new Promise((ok) => late.when('custom-x', () => { late.log.push('in'); ok(); }));
    assert.deepEqual(late.log, ['stories', 'again', 'in']);

    const gone = device();
    gone.self._teacherStories = Promise.reject(new Error('offline'));
    gone.self.loadCustomScenarios = async () => { throw new Error('offline'); };
    await new Promise((ok) => gone.when('custom-x', () => { gone.log.push('in'); ok(); }));
    assert.deepEqual(gone.log, ['in'], 'a story that is really gone still gets its message');
});

test('a ready-made story the teacher edited is waited for, so the student comes back to the teacher’s words', async () => {
    const pointer = { scenarioId: 'tourism-01', teacherCopy: true };
    const back = device({ lands: 'tourism-01', pointer });
    await new Promise((ok) => back.when('tourism-01', () => { back.log.push(back.words()); ok(); }));
    assert.deepEqual(back.log, ['stories', 'edited']);

    // A pointer of another story says nothing about the one asked for.
    const other = device({ lands: 'tourism-01', pointer: { scenarioId: 'hvac-01', teacherCopy: true } });
    other.when('tourism-01', () => other.log.push(other.words()));
    assert.deepEqual(other.log, ['original']);
});

test('with the original to fall back on, a slow network holds the student up for five seconds at most', async () => {
    const delays = [];
    const slow = device({ pointer: { scenarioId: 'tourism-01', teacherCopy: true }, delays });
    slow.self._teacherStories = new Promise(() => {});
    const went = new Promise((ok) => slow.when('tourism-01', () => { slow.log.push(slow.words()); ok(); }));
    assert.deepEqual(delays.map((d) => d.ms), [5000]);
    delays[0].fn();
    await went;
    assert.deepEqual(slow.log, ['original']);

    // A story that is not on the device has nothing to fall back on, so no clock runs.
    const none = [];
    const mine = device({ lands: 'custom-x', pointer: { scenarioId: 'custom-x', teacherCopy: true }, delays: none });
    await new Promise((ok) => mine.when('custom-x', ok));
    assert.deepEqual(none, []);
});

// The rest of a lesson showed the original after such a wait: the station, the report and "Scenario Complete" with the title
// the teacher had changed. Fails with app.js as it was before the copy took the original's place.
test('a copy that comes after the five seconds takes the original’s place, and never a report in hand', () => {
    const copy = { id: 'tourism-01', ownerUid: 't', name: 'Mine', locations: [{}, {}] };
    const late = ({ screen, edited = false, submitted = '', here = [copy], open = { id: 'tourism-01', locations: [{}, {}] } }) => {
        const done = [];
        const scope = {
            SCENARIOS_DATA: { tourism: { scenarios: here } },
            document: { querySelector: () => ({ id: screen }), getElementById: () => ({ dataset: { submitted } }) },
        };
        const app = {
            currentScenario: open, currentLocationIndex: 1, _editedSinceOpen: edited,
            _normalizeScenarioShape: (x) => x, _initCasesForScenario() {},
            renderCurrentLocation() { done.push('station' + (this._retranslating ? '' : ' entered anew')); },
            showWritingTask() { done.push('form' + (this._openingForCapture ? '' : ' logged')); },
            _takeTeachersCopy: loadMethod(APP, '_takeTeachersCopy', scope),
            _showTeachersCopy: loadMethod(APP, '_showTeachersCopy', scope),
        };
        app._showTeachersCopy();
        return [app.currentScenario.name || 'original', ...done];
    };
    assert.deepEqual(late({ screen: 'ar-screen' }), ['Mine', 'station']);
    assert.deepEqual(late({ screen: 'writing-screen' }), ['Mine', 'station', 'form']);
    assert.deepEqual(late({ screen: 'writing-screen', edited: true }), ['original']);
    assert.deepEqual(late({ screen: 'writing-screen', submitted: 'true' }), ['original']);
    assert.deepEqual(late({ screen: 'completion-screen' }), ['original']);
    assert.deepEqual(late({ screen: 'ar-screen', here: [{ id: 'tourism-01' }] }), ['original'], 'no copy, nothing drawn');
    assert.deepEqual(late({ screen: 'ar-screen', open: copy }), ['Mine'], 'already the copy, nothing drawn');
    // It is asked for when the stories are in, and at the next station.
    assert.match(methodBody(APP, 'loadCustomScenarios'), /restore\(\);[\s\S]*this\._showTeachersCopy\?\.\(\);/);
    assert.match(methodBody(APP, 'renderCurrentLocation'), /if \(!this\._retranslating\) this\._takeTeachersCopy\?\.\(\);/);
});

test('the pointer says when the device shows a teacher’s copy, and is unchanged for a story as shipped', () => {
    const write = (currentScenario) => {
        let kept = null;
        loadMethod(APP, '_persistActiveScenario', { localStorage: { setItem: (k, v) => { kept = JSON.parse(v); } } })
            .call({ currentScenario, currentLocationIndex: 1, currentRole: 'critic' });
        return kept;
    };
    assert.equal(write({ id: 'tourism-01', ownerUid: 't' }).teacherCopy, true);
    assert.deepEqual(Object.keys(write({ id: 'tourism-01' })), ['scenarioId', 'locationIndex', 'role', 'ts']);
});

// ── The way in ───────────────────────────────────────────────────────────────

/** A device whose class's record is `record`. `read` answers each reading of the lesson's story, from the device's own point of view. */
function waiting({ read = async () => {}, listens = true } = {}) {
    const log = [], timers = [];
    const SCENARIOS_DATA = { tourism: { scenarios: [{ id: 'tourism-01' }] } };
    const scope = {
        SCENARIOS_DATA, console,
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
        clearTimeout: (n) => { if (n) timers[n - 1].fn = () => {}; },
    };
    const app = {
        loadCustomScenarios(live) { app._storiesFor = live.sessionId; log.push('reads ' + live.scenarioId); return read(app); },
        _renderWaitingRoom() {}, showScreen: (id) => log.push(id),
        _readActiveScenario: () => null, _isScenarioCompleted: () => false,
        loadScenarioById: (id) => log.push('opens ' + id + ' in ' + app._liveSession.sessionId),
        _liveSessionUnsub: listens ? () => {} : null,
        _dropIntoLiveScenario: loadMethod(APP, '_dropIntoLiveScenario', scope),
        _openLiveScenario: loadMethod(APP, '_openLiveScenario', scope),
        // As the real one treats a record: an active one admits the device once, any other keeps it out.
        _onLiveSessionSnapshot(record) {
            app._liveSnap = record;
            if (record.state !== 'active') { Object.assign(app, { _inLiveScenario: false, _liveSession: null }); log.push(record.state); return; }
            if (app._inLiveScenario && app._liveSession.sessionId === record.sessionId) return;
            Object.assign(app, { _inLiveScenario: true, _liveSession: record });
            app._dropIntoLiveScenario(record);
        },
    };
    const says = (sessionId, state = 'active', scenarioId = 'tourism-01') => { app._onLiveSessionSnapshot({ sessionId, state, scenarioId }); return later(); };
    /** The clock moves on to the wait of `ms` that began last. */
    const after = (ms) => { timers.filter((t) => t.ms === ms).at(-1).fn(); return later(); };
    return { app, log, timers, says, after, brings: (id) => SCENARIOS_DATA.tourism.scenarios.push({ id, ownerUid: 't' }) };
}
const later = () => new Promise((ok) => setImmediate(ok));

test('a lesson opens once its story has been read for it: the class’s first one on a device too', async () => {
    let lands;
    const w = waiting({ read: () => new Promise((ok) => { lands = ok; }) });
    await w.says('L1');
    assert.deepEqual(w.log, ['reads tourism-01', 'waiting-room-screen'], 'the station does not open in the ready story’s words');
    lands();
    await later();
    assert.deepEqual(w.log.splice(0), ['reads tourism-01', 'waiting-room-screen', 'opens tourism-01 in L1']);

    await w.says('L1', 'locked');
    await w.says('L1');
    assert.deepEqual(w.log.splice(0), ['locked', 'opens tourism-01 in L1'], 'an Unlock needs no second reading');

    await w.says('L2');                          // the page stayed open until the next lesson
    lands();
    await later();
    assert.deepEqual(w.log, ['reads tourism-01', 'waiting-room-screen', 'opens tourism-01 in L2'], 'what the teacher changed since is read');
});

test('a slow or failed reading holds a ready story up for five seconds at most', async () => {
    const slow = waiting({ read: () => new Promise(() => {}) });
    await slow.says('L1');
    assert.deepEqual(slow.timers.map((t) => t.ms), [5000]);
    await slow.after(5000);
    assert.equal(slow.log.at(-1), 'opens tourism-01 in L1');

    const none = waiting({ read: async () => { throw new Error('offline'); } });
    await none.says('L1');
    assert.equal(none.log.at(-1), 'opens tourism-01 in L1');
});

test('a lesson that ended while its story was read stays closed, and another one opens instead', async () => {
    const lands = [];
    const w = waiting({ read: () => new Promise((ok) => lands.push(ok)) });
    await w.says('L1');
    await w.says('L1', 'ended');
    lands[0]();
    await later();
    await w.says('L2');
    await w.says('L3');
    lands[1]();
    await later();
    lands[2]();
    await later();
    assert.deepEqual(w.log.filter((l) => l.startsWith('opens')), ['opens tourism-01 in L3']);
});

test('a story of the teacher’s own that takes longer opens the lesson when it comes, as the record stands by then', async () => {
    const late = async (meanwhile = () => {}) => {
        let lands;
        const w = waiting({ read: () => new Promise((ok) => { lands = ok; }) });
        await w.says('L1', 'active', 'custom-x');
        await w.after(5000);
        assert.deepEqual(w.log.splice(0), ['reads custom-x', 'waiting-room-screen', 'waiting-room-screen']);
        await meanwhile(w);
        w.brings('custom-x');
        lands();
        await later();
        return w.log;
    };
    assert.deepEqual(await late(), ['opens custom-x in L1'], 'with no second reading, which began the wait again');
    assert.deepEqual(await late((w) => w.says('L1', 'locked')), ['locked', 'locked'], 'paused meanwhile');
    assert.deepEqual(await late((w) => { w.app._liveSessionUnsub = null; }), [], 'the student left the team, or went back to choose a role');
    assert.deepEqual(await late((w) => { w.app._liveSessionUnsub = () => {}; }), [], 'and follows another class since');
});

test('a phone that cannot read the teacher’s own story asks again; one that was told there is none does not', async () => {
    let online = false;
    const w = waiting({ read: async (app) => { if (online) w.brings('custom-x'); else app._storiesFor = null; } });
    await w.says('L1', 'active', 'custom-x');
    await w.after(10000);
    online = true;
    await w.after(10000);
    assert.deepEqual(w.log.filter((l) => l !== 'waiting-room-screen'), ['reads custom-x', 'reads custom-x', 'reads custom-x', 'opens custom-x in L1']);

    const none = waiting();
    await none.says('L1', 'active', 'custom-x');
    assert.deepEqual(none.timers.map((t) => t.ms), [5000], 'an AR class: the student waits, and nothing is read again');
    assert.ok(!none.log.some((l) => l.startsWith('opens')));
});

/** loadCustomScenarios over the stories that each teacher has `saved`; a teacher who is not in it gives no answer. */
function reader(saved, { registry = {}, link = { teacherUid: 'one' } } = {}) {
    const asked = [];
    const ready = { id: 'tourism-01' };
    const SCENARIOS_DATA = { tourism: { scenarios: [{ id: 'week0' }, ready] }, hvac: { scenarios: [{ id: 'week0' }] } };
    const doc = (story) => ({ exists: !!story, data: () => ({ ...story }) });
    const metadata = (uid) => ({ fromCache: !saved[uid] });      // the phone's own store, which holds nothing
    const app = { loadScenarioList() {}, _renderResumeBanner() {} };
    const load = loadMethod(APP, 'loadCustomScenarios', {
        SCENARIOS_DATA, console: { warn() {} }, document: { getElementById: () => null }, localStorage: { getItem: () => JSON.stringify(link) },
        window: { CustomScenes: { forStudent: (story) => story }, SubjectsRegistry: {
            get: (id) => registry[id], labelFor: (id) => registry[id].name, load: async () => { asked.push('subjects'); registry['subj-lab'] ||= { name: 'Laboratory' }; },
        } },
        firebase: { apps: [{}], firestore: () => ({ collection: () => ({
            doc: (key) => ({ get: async () => {
                asked.push(key);
                const [uid, id] = key.split('__');
                return { ...doc((saved[uid] || []).find((s) => s.id === id)), metadata: metadata(uid) };
            } }),
            where: (field, op, uid) => ({ get: async () => { asked.push('all of ' + uid); return { docs: (saved[uid] || []).map(doc), metadata: metadata(uid) }; } }),
        }) }) },
    }).bind(app);
    const shown = () => Object.fromEntries(Object.entries(SCENARIOS_DATA).map(([k, d]) => [k, d.scenarios.map((s) => s.id + (s.ownerUid ? ' by ' + s.ownerUid : ''))]));
    return { app, load, shown, asked, registry, link, SCENARIOS_DATA, ready };
}
// A ready story names its subject in words, which no list of subjects knows.
const by = (ownerUid, ...ids) => ids.map((id) => ({ id, ownerUid, specialization: id === 'custom-x' ? 'subj-lab' : 'Tourism & Hospitality Management', locations: [] }));

test('each reading starts from the ready stories: a copy that was taken back goes, and so does another teacher’s', async () => {
    const saved = { one: by('one', 'tourism-01', 'week0', 'custom-x'), two: [] };
    const r = reader(saved, { registry: { tourism: {}, 'subj-lab': { name: 'Laboratory' } } });
    await r.load();
    assert.deepEqual(r.shown(), { tourism: ['week0 by one', 'tourism-01 by one'], hvac: ['week0 by one'], 'subj-lab': ['custom-x by one'] });
    assert.equal(r.app._storiesFor, undefined, 'a lesson that opens still reads its own');

    saved.one.shift();                            // “Back to the original”
    await r.load();
    assert.deepEqual(r.shown().tourism, ['week0 by one', 'tourism-01']);
    assert.equal(r.SCENARIOS_DATA.tourism.scenarios[1], r.ready);

    const { one } = saved;
    delete saved.one;                             // the connection is gone
    await r.load();
    assert.deepEqual(r.shown(), { tourism: ['week0 by one', 'tourism-01'], hvac: ['week0 by one'], 'subj-lab': ['custom-x by one'] }, 'what was there stays');
    saved.one = one;

    r.link.teacherUid = 'two';
    await r.load();
    assert.deepEqual(r.shown(), { tourism: ['week0', 'tourism-01'], hvac: ['week0'] }, 'a class of a teacher without stories');
});

test('for a lesson that opens the phone reads its story alone, and the others it has read stay', async () => {
    const saved = { one: by('one', 'week0', 'custom-x'), two: by('two', 'tourism-01') };
    const r = reader(saved, { registry: { tourism: {} } });
    await r.load();
    saved.one.push(...by('one', 'tourism-01'));   // changed after the page was opened
    r.asked.length = 0;
    await r.load({ sessionId: 'L1', scenarioId: 'tourism-01' });
    assert.deepEqual(r.asked, ['one__tourism-01'], 'one document, for a whole class asks at the same moment');
    assert.equal(r.app._storiesFor, 'L1');
    assert.deepEqual(r.shown(), { tourism: ['week0 by one', 'tourism-01 by one'], hvac: ['week0 by one'], 'subj-lab': ['custom-x by one'] });

    saved.one.pop();                              // and taken back before the next lesson
    await r.load({ sessionId: 'L2', scenarioId: 'tourism-01' });
    assert.deepEqual(r.shown().tourism, ['week0 by one', 'tourism-01']);

    r.link.teacherUid = 'two';                    // the tablet's next class, of another teacher
    await r.load({ sessionId: 'L3', scenarioId: 'tourism-01' });
    assert.deepEqual(r.shown(), { tourism: ['week0', 'tourism-01 by two'], hvac: ['week0'] });

    delete saved.two;
    await r.load({ sessionId: 'L4', scenarioId: 'tourism-01' });
    assert.equal(r.app._storiesFor, null, 'a reading that failed is not counted as one');
    assert.deepEqual(r.shown().tourism, ['week0', 'tourism-01 by two'], 'what was there stays');
});

test('the page\u2019s own reading and a lesson\u2019s can run side by side: the lesson keeps its story and the list gets the rest', async () => {
    const link = { teacherUid: 'one' }, lesson = { sessionId: 'L1', scenarioId: 'tourism-01' };
    const start = () => reader({ one: by('one', 'week0', 'tourism-01', 'custom-x') }, { registry: { tourism: {}, 'subj-lab': { name: 'Laboratory' } }, link });
    const all = { tourism: ['week0 by one', 'tourism-01 by one'], hvac: ['week0 by one'], 'subj-lab': ['custom-x by one'] };

    const late = start();                         // the lesson is on its way when the page's reading begins
    late.app._lessonStory = late.load(lesson);
    const page = late.load();
    await late.app._lessonStory;
    assert.deepEqual(late.shown().tourism, ['week0', 'tourism-01 by one'], 'the lesson opens on its own answer');
    await page;
    assert.deepEqual(late.shown(), all);

    const early = start();                        // and the other way round
    const list = early.load();
    early.app._lessonStory = early.load(lesson);
    await Promise.all([list, early.app._lessonStory]);
    assert.deepEqual(early.shown(), all);
    assert.equal(early.app._storiesFor, 'L1');
});

test('a story in a subject that was made after the page was opened reaches the phone', async () => {
    const r = reader({ one: by('one', 'custom-x') }, { registry: { tourism: {} } });
    await r.load({ sessionId: 'L1', scenarioId: 'custom-x' });
    assert.deepEqual(r.asked, ['one__custom-x', 'subjects']);
    assert.deepEqual(r.shown()['subj-lab'], ['custom-x by one']);
    assert.equal(r.SCENARIOS_DATA['subj-lab'].name, 'Laboratory');
});

test('an answer that comes when the tablet is already in another teacher’s class is left out', async () => {
    const r = reader({ one: by('one', 'tourism-01'), two: [] });
    const started = r.load();                     // the page's own reading, for the class of last time
    r.link.teacherUid = 'two';
    await r.load({ sessionId: 'L1', scenarioId: 'tourism-01' });
    await started;
    assert.deepEqual(r.shown().tourism, ['week0', 'tourism-01']);

    const s = reader({ one: by('one', 'tourism-01') });
    const opening = s.load({ sessionId: 'L1', scenarioId: 'tourism-01' });
    s.link.teacherUid = null;                     // the class left while its lesson opened
    await opening;
    assert.equal(s.app._storiesFor, null, 'the lesson has not been read for');
});

test('the closing line leaves out the stations of a teacher’s story that had no report', () => {
    const line = (id) => {
        const el = { textContent: '' };
        loadMethod(APP, '_renderClosingLine', { document: { getElementById: () => el }, window: { i18nT: (k, f) => f } }).call({
            currentScenario: { id, name: { en: 'The burner' }, locations: [{}, { writingTask: { type: 'incident_report' } }] },
            _safeTeamDrafts: () => [null, { submitted: true, integrationScore: 0.9 }], _reportInputMode: () => 'structured', getText: (t) => t.en,
        });
        return el.textContent;
    };
    assert.equal(line('custom-x'), 'You completed "The burner". Report scores: Station 2: 90%.');
    assert.match(line('tourism-01'), /Station 1: – · Station 2: 90%/, 'a built-in story lists every station, as before');
});

test('every way back goes through it', () => {
    for (const name of ['maybeResumeARScene', '_resumeSavedScenario']) {
        const body = loadMethod(APP, name, {}).toString();
        assert.match(body, /this\._whenScenarioHere\(/, name);
    }
});

// ── The team's pieces ───────────────────────────────────────────────────────

function rashomon() {
    const ctx = loadUmd([MV_CORE, 'ar-app/js/rashomon-narrative.js'], {
        document: { dispatchEvent() {}, addEventListener() {} },
        CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
        console: { log() {}, warn() {}, error() {} },
    });
    return ctx.RashomonNarrative;
}

test('a role of a teacher’s story counts as told, though the story has no authored perspectives', () => {
    const rn = rashomon();
    rn.init({ id: 'custom-x', locations: [{ id: 'loc_1', content: { roleExclusiveInfo: { recorder: { en: 'The last entry is from 08:40.' } } } }] }, 'recorder', 0, { teamSize: 4 });
    assert.deepEqual(plain(rn.assemblePerspectives('en').timeline), []);
    rn.applyRemoteShare('recorder', 'described_it', 1);
    rn.applyRemoteShare('navigator', 'described_it', 2);
    const told = plain(rn.assemblePerspectives('en').timeline);
    assert.deepEqual(told.map((t) => t.role).sort(), ['navigator', 'recorder']);
    assert.equal(told[0].keyDetail, '', 'nothing is invented for it');
});

// ── The report ──────────────────────────────────────────────────────────────

function cases() {
    const events = [];
    const ctx = loadUmd(['ar-app/js/answer-match.js', 'ar-app/js/cases-framework.js'], {
        document: { addEventListener() {}, dispatchEvent() {} }, CustomEvent: class {},
        localStorage: { getItem: () => null, setItem() {} }, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout,
    });
    const C = ctx.CASES;
    C.logResearchEvent = (type, data) => events.push({ type, data });
    C.emitEvent = () => {};
    C.initializeScenario('custom-x', {});
    C.setRequiredInfoElements(0, { recorder: [{ id: 'key_information', terms: ['08:40'] }] });
    return { C, events };
}
const form = (values, extra) => ({ mode: 'structured', totalFields: values.length, filledFields: values.filter(Boolean).length, totalChecks: 0, checkedChecks: 0, fieldValues: values, fieldLabels: values.map(() => ''), userText: values.filter(Boolean).join('\n'), ...extra });

test('a report without an answer key is not checked, however short, and is kept out of the averages', () => {
    for (const values of [['Chemistry bench', '08:45', 'the burner was lit'], ['bench', '08:45']]) {
        const { C, events } = cases();
        const r = C.validateInfoIntegration(0, values.join(' '), form(values, { noAnswerKey: true }));
        assert.equal(r.unvalidated, true, values.join(', '));
        assert.equal(events.filter((e) => e.type === 'info_integration_validation').at(-1).data.unvalidated, true);
    }
});

test('an empty form still earns its zero, and a built-in story is checked as before', () => {
    const { C } = cases();
    const empty = C.validateInfoIntegration(0, '___', form(['', ''], { noAnswerKey: true }));
    assert.equal(empty.score, 0);
    assert.notEqual(empty.unvalidated, true);
    const words = 'we met the team at the bench and wrote down what we saw there today'.split(' ');
    const checked = C.validateInfoIntegration(0, words.join(' '), form([words.join(' ')]));
    assert.notEqual(checked.unvalidated, true, 'without the flag the role information is still matched');
});

test('only a teacher’s own story without answers is marked as having no key', () => {
    const stats = (scenario) => {
        const input = { value: 'x', getAttribute: () => '' };
        const tpl = { querySelectorAll: (sel) => (sel.includes('template-field') ? [input] : []) };
        const box = { style: {}, querySelector: () => tpl };
        const self = { currentScenario: scenario, currentLocationIndex: 0 };
        self._isTeacherStory = loadMethod(APP, '_isTeacherStory', {}).bind(self);
        return loadMethod(APP, '_getWritingResponseStats', { document: { getElementById: (id) => (id === 'structured-response' ? box : null) } }).call(self);
    };
    const story = (id, answers) => ({ id, locations: [{ writingTask: { scaffolding: { high: { template: '___', answers } } } }] });
    assert.equal(stats(story('custom-x')).noAnswerKey, true);
    assert.equal(stats(story('custom-x', ['x'])).noAnswerKey, undefined, 'a key, if it has one, is used');
    assert.equal(stats(story('tourism-01')).noAnswerKey, undefined);
});

// Fails against the unmodified tree: 1 of 1.
test('Scenario Complete gives no verdict and no percentage for a report that was not checked', () => {
    const page = (id, integrationScore) => {
        const box = { innerHTML: '' };
        const window = { AnswerKey: null, NarrativeBranch: { getNarrativeSummary: () => ({}) }, i18nT: (k) => k,
            CASES: { exportResearchData: () => ({ summary: { interdependenceScore: 3, integrationScore: 5 } }) } };
        const scope = { window, document: { getElementById: () => box } };
        const app = { casesEnabled: true, currentScenario: { id, locations: [{ writingTask: {} }] }, responses: {}, _readCasesTileSnapshot: () => null,
            _hadCompanyThisRun: () => true, _renderClosingLine: () => 'structured', _resolveLocationResponse: () => null, _isDesignatedWriter: () => false, escapeHTML: (t) => t,
            getText: () => '' };
        for (const name of ['_isTeacherStory', '_safeTeamDrafts', '_completionTileMetrics', '_reportOutcomeTier', '_renderCompletionSummary']) app[name] = loadMethod(APP, name, scope);
        app._renderCompletionSummary({ drafts: [{ submitted: true, integrationScore, text: 'The plug is broken', teamMetrics: { interdependenceScore: 3, integrationScore: 5 } }] });
        return box.innerHTML;
    };
    const own = page('custom-x', null);
    assert.match(own, /comp\.outcome\.teacherReview/);
    assert.doesNotMatch(own, /comp\.outcome\.challenging/, '"Most of the report does not match the scene evidence"');
    assert.match(own, />–<\/div>\s*<div[^>]*>comp\.integration</);
    assert.match(own, />3%<\/div>\s*<div[^>]*>comp\.interdependence</, 'what the team did is still counted');
    const checked = page('custom-x', 0.9);
    assert.match(checked, /comp\.outcome\.exceptional/, 'a key, if the story has one, is used');
    assert.match(checked, />90%<\/div>\s*<div[^>]*>comp\.integration</);
    assert.match(page('tourism-01', null), /comp\.outcome\.challenging/, 'a built-in story keeps its rule');
});

test('a station without a report offers no Writing Task, and one with a report does', () => {
    const els = Object.fromEntries(['prev-location-btn', 'next-location-btn', 'writing-task-btn'].map((id) => [id, { style: {} }]));
    const nav = (index) => loadMethod(APP, '_refreshLocationNav', { document: { getElementById: (id) => els[id] || null }, window: { i18nT: (k, f) => f } }).call({
        currentScenario: { id: 'custom-x', locations: [{}, { writingTask: { type: 'incident_report' } }] }, currentLocationIndex: index,
        responses: {}, _resolveLocationResponse: () => null, _renderFinishScenarioCta() {},
    });
    nav(0);
    assert.equal(els['writing-task-btn'].style.display, 'none');
    assert.equal(els['next-location-btn'].disabled, false, 'the way on is open');
    nav(1);
    assert.equal(els['writing-task-btn'].style.display, '');
});

// ── The teacher's preview ───────────────────────────────────────────────────

test('the story preview shows everything the teacher wrote, and names the document in words', () => {
    const made = [];
    const ctx = vm.createContext({
        MV: { html: { escape: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;'), focusCard: () => () => {} } },
        hubT: (k, f) => f, scenarioSubjectLabel: () => 'Laboratory Assistant',
        collectStoryData: () => ({
            meta: { title: 'The unattended burner', specialization: 'subj-lab', week: 1 },
            characters: [{ id: 'eleni', name: 'Eleni Markou', role: 'Supervisor', description: '' }],
            scenes: [{ location: 'Chemistry bench', characterId: 'eleni', description: 'Arrive', narrative: 'It is lit' }],
            collaboration: { roleInfo: { navigator: { exclusiveInfo: 'The tap is <here>' }, critic: { exclusiveInfo: '' } }, decisionPoints: [] },
            writingTask: { type: 'incident_report', instructions: 'Write it', scaffolding: { high: { template: 'Place: ___', hints: 'Use the past tense' }, low: { template: 'Write a full report', hints: '' } } },
            media: [{ scene: 1, type: 'image', url: 'a.png', caption: 'The bench' }], vocabulary: [],
        }),
        document: {
            getElementById: (id) => ({
                'story-wizard': { insertBefore: (el) => made.push(el), firstChild: null },
                'writing-type': { options: [{ value: 'service_report', textContent: 'Service Report' }, { value: 'incident_report', textContent: 'Incident Report' }] },
            })[id] || null,
            createElement: () => ({ style: {}, setAttribute() {}, remove() {}, querySelector: () => ({ addEventListener() {} }) }),
            addEventListener() {}, removeEventListener() {},
        },
    });
    vm.runInContext(fn(hubSource(), 'hubRoleNames') + fn(hubSource(), 'previewFullStory') + '\npreviewFullStory();', ctx);
    const html = made[0].innerHTML;
    for (const part of ['Chemistry bench', '· Eleni Markou', 'The tap is &lt;here>', 'Incident Report', 'Place: ___', 'Use the past tense', 'Write a full report', 'The bench']) {
        assert.ok(html.includes(part), 'shows ' + part);
    }
    assert.ok(!html.includes('incident_report'), 'never the code it is stored as');
    assert.ok(!/Critic/.test(html), 'a role with nothing of its own is left out');
});

test('the labels of the Scenario editor say where the student meets each thing', () => {
    const table = repoSource('ar-app/js/hub-i18n.js');
    assert.match(table, /'hub\.ce\.f\.introArrival':\s*\{ en: 'Introduction \(students open it in the AR view\)'/);
    assert.match(table, /'hub\.ce\.i\.writingTask':\s*\{ en: '[^']*Students write it at the last station\.'/);
});
