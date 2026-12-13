/**
 * The demo's simulated Recorder writes the team's report (js/demo-mode.js,
 * installOpenDemoStudent 7.).
 *
 * There is one demo, and it follows the class rule (owner, 12 December 2026):
 * the Recorder writes the report. A visitor who holds the Recorder's role
 * writes it; a visitor in any other role watches the read-only form fill in,
 * as a teammate watches the Recorder in class, while the simulated Recorder
 * writes it through the live-draft record (teamDrafts) and sends it through
 * the pending submission every teammate's device follows, with the 30 seconds
 * in which anyone may undo it.
 *
 *   1. What it writes is what the team found, never the answer key: a scored
 *      blank takes only a word its answer accepts, found in a role's note (the
 *      visitor's own taken as told, as the banner asks them to) or a finding
 *      the visitor logged, when that note or finding is about the blank (a
 *      number beside its unit counts too), a number only as written whole, and
 *      no word twice; what a record "does not show" is never a note; the date
 *      and the team's name are filled in; a blank that is a role's name alone
 *      takes the name of its holder, and one that asks for a role's part takes
 *      that role's note, once; the boxes are left to the team.
 *   2. The report as text, as a Recorder's device sends it.
 *   3. Run, on a clock the test turns: once the visitor's form follows the
 *      draft, the simulated Recorder writes one blank a step, a teammate's
 *      piece once they have told it (and where it stays), sends the report
 *      once the whole team has told (or after a minute's wait, with what it
 *      was told), once, with the score its check gives (worked out on a copy
 *      of the check, so the visitor's own record is left as it was), and
 *      sends it again after an Undo; a report with no form is written a
 *      sentence a step.
 *   4. Left alone: a visitor who is the Recorder, another team's draft, a
 *      report already sent, a visitor who writes, and a report with nothing
 *      found to write.
 *   5. The stand-in starts it from a teamDrafts record's watch, which only a
 *      watcher's page opens (app.js _subscribeTeamDraft).
 *   6. From the station's data, not the form on screen: it goes on, and sends
 *      with its score, when the visitor leaves the report page; a visitor who
 *      moves on (Continue, app.js proceedAfterWriting) before it is sent has
 *      it write every teammate's piece and send at once (before 13 December
 *      2026 the report stayed unsent and Scenario Complete showed "–").
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const DEMO = read('ar-app/js/demo-mode.js');
const APP = read('ar-app/app.js');

function block(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, sig + ' moved');
    let depth = 0, i = src.indexOf('{', at + sig.length - 1), inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return src.slice(at, i + 1);
}

const SCEN = 'hvac-refrigeration-01';
const DRAFT = 'T001__' + SCEN + '__loc0';
// What the three teammates tell at the station (app.js _demoSaidLine).
const SAID = {
    navigator: 'My record shows an 8-minute defrost last night, not 25. It does not show what lets moisture in.',
    narrator: 'My record shows the door propped open 10 to 15 minutes daily. It does not show the door seal.',
    recorder: 'My record shows 6°C, over the 5°C food-safety limit. It does not show why ice forms.',
    critic: 'My record shows compressor runtime up 40%, nearly nonstop for 14 days. It does not show the coil.',
};
// A form like the walk-in cooler's: its blanks' names and their answers.
const LABELS = ['Date', 'Technician(s)', 'Actual temperature', 'Coil condition', 'Fan operation', 'Navigator', 'Other', 'Other', 'Other'];
const ANSWERS = [{}, {}, { num: { value: 6, tol: 0.5 }, unit: '°C' }, { accept: { en: ['ice', 'frost'] } }, { accept: { en: ['reduced', 'slow'] } },
    {}, {}, {}, {}];
// Who holds each role (the Critic's team: the visitor, then Student A, B, C).
const NAMES = { navigator: 'Student A', narrator: 'Student B', recorder: 'Student C', critic: 'Student S001' };
const TEMPLATE = 'Date: ___\nTechnician(s): ___\nActual temperature: ___ °C\n[ ] Normal\n[ ] Critical\nCoil condition: ___\n'
    + 'Fan operation: ___\nNavigator: ___\nOther: ___\nOther: ___\nOther: ___';
const T0 = Date.UTC(2026, 11, 12, 9, 30, 0);

/** installOpenDemoStudent on the report page, on a clock the test turns. */
function reportPage({ role = 'critic', writer = false, form = true, labels = LABELS, answers = ANSWERS, template = TEMPLATE,
    said = SAID, findings = [], order = null, team = null, cases = null, told = null } = {}) {
    let now = T0;
    const timers = [];
    const setTimeout = (f, ms) => { const t = { at: now + ms, f }; timers.push(t); return t; };
    const setInterval = (f, ms) => { const t = { at: now + ms, f, every: ms }; timers.push(t); return t; };
    const clearInterval = (t) => { const i = timers.indexOf(t); if (i !== -1) timers.splice(i, 1); };
    const advance = (ms) => {
        const end = now + ms;
        for (;;) {
            timers.sort((a, b) => a.at - b.at);
            const t = timers[0];
            if (!t || t.at > end) break;
            now = t.at;
            if (t.every) t.at += t.every; else timers.shift();
            t.f();
        }
        now = end;
    };
    class Clock extends Date {
        constructor(...a) { super(...(a.length ? a : [now])); }
        static now() { return now; }
    }
    const cells = new Map();
    if (team) cells.set('marsvet-team', JSON.stringify(team));
    if (findings.length) {
        cells.set(`marsvet:findings:${SCEN}::0::${role}`, JSON.stringify({
            findings: Object.fromEntries(findings.map((text, i) => ['f' + i, { text }])),
        }));
    }
    const localStorage = {
        getItem: (k) => (cells.has(k) ? cells.get(k) : null),
        setItem: (k, v) => cells.set(k, String(v)),
        removeItem: (k) => cells.delete(k),
    };
    const store = { teamShares: {}, teamDrafts: {}, pendingSubmissions: {} };
    // The teammates who have told (their shares, js/demo-mode.js 3.): all of
    // them unless the test says otherwise.
    const tell = (r) => {
        const doc = store.teamShares[DRAFT] || (store.teamShares[DRAFT] = { teamId: 'T001', shares: {} });
        doc.shares[r] = { method: 'described_it', by: 'demo-student-x' };
    };
    (told || ['navigator', 'narrator', 'recorder', 'critic'].filter((r) => r !== role)).forEach(tell);
    const page = { active: true };
    const boxes = (template.match(/\[ \]/g) || []).map(() => ({}));
    const inputs = labels.map((l) => ({ getAttribute: (k) => (k === 'aria-label' ? l : null) }));
    const structured = {
        style: { display: form ? '' : 'none' },
        querySelectorAll: (sel) => (sel === 'input.template-field' ? inputs : sel === 'input[type="checkbox"]' ? boxes : []),
    };
    const screen = { classList: { contains: (c) => c === 'active' && page.active } };
    const location = { id: 'loc0', writingTask: { scaffolding: { high: { template, answers } } } };
    const app = {
        currentRole: role, currentLocationIndex: 0, currentScenario: { id: SCEN, locations: [location] },
        _getEffectiveRoles() { return [this.currentRole]; },
        _teamDraftId: () => DRAFT,
        _isDesignatedWriter: () => writer,
        _demoSaidLine: (r) => said[r] || '',
    };
    const window = {
        location: { pathname: '/index.html', search: '' },
        MARSVET_DEMO_DB: { read: () => store, mutate: (fn) => fn(store) },
        app,
    };
    if (order) window.MARSVET_BriefModel = { order: () => order };
    if (cases) {
        // The report check. The Recorder gives it the report as a form that
        // holds it would read (app.js _getWritingResponseStats), from the
        // station's data: the page's own reading is never asked for.
        window.CASES = cases;
        app.casesEnabled = true;
        app._getWritingResponseStats = () => { throw new Error('the page\'s form was read'); };
    }
    const ctx = {
        window, localStorage, console: { log() {}, warn() {}, error() {} },
        document: {
            addEventListener() {},
            getElementById: (id) => (id === 'writing-screen' ? screen : id === 'structured-response' ? structured : null),
        },
        setTimeout, setInterval, clearInterval, clearTimeout: clearInterval, URLSearchParams,
        Object, Array, String, JSON, Date: Clock, Math, parseInt, parseFloat, Number,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(block(DEMO, 'function installOpenDemoStudent() {') + '\ninstallOpenDemoStudent();', ctx);
    const today = new Date(T0).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    return {
        window, store, page, app, advance, timers, today, tell,
        watch: (id = DRAFT) => window.MARSVET_DEMO_ON_DRAFT_WATCH(id),
        leave: (id = DRAFT) => window.MARSVET_DEMO_ON_DRAFT_LEAVE(id),
        draft: () => store.teamDrafts[DRAFT],
        pending: () => store.pendingSubmissions[DRAFT],
        filled: () => ((store.teamDrafts[DRAFT] || {}).fields || []).filter(Boolean).length,
        now: () => now,
    };
}

const R = reportPage().window.MARSVET_DEMO_RECORDER;
const LINES = ['navigator', 'narrator', 'recorder', 'critic'].filter((r) => r !== 'critic')
    .map((role) => ({ role, note: R.noteOf(SAID[role]) }));

// ── 1. What it writes ─────────────────────────────────────────────────────────
test('a teammate\'s note is what their record shows, never what it does not show', () => {
    assert.equal(R.noteOf(SAID.navigator), 'An 8-minute defrost last night, not 25.');
    assert.equal(R.noteOf(SAID.recorder), '6°C, over the 5°C food-safety limit.');
    assert.equal(R.noteOf('My record shows the Bureau-Tron beeping politely. It does not show why.'), 'The Bureau-Tron beeping politely.');
    assert.equal(R.noteOf(''), '');
    assert.equal(R.noteOf('It does not show why.'), '');
});

test('a scored blank takes only a word its answer accepts, from the team\'s notes and findings about it', () => {
    const notes = LINES.map((l) => l.note);
    const temp = { num: { value: 6, tol: 0.5 }, unit: '°C' };
    assert.equal(R.acceptedWord(temp, notes, 'Actual temperature'), '6', 'the number, within the tolerance, beside its unit');
    assert.equal(R.acceptedWord({ num: { value: 6, tol: 0.5 } }, notes, 'Actual temperature'), '',
        'no unit, and the note is not about the blank');
    assert.equal(R.acceptedWord({ num: { value: 6, tol: 0.5 } }, ['The temperature reads 6 now.'], 'Actual temperature'), '6',
        'no unit, in a text about the blank');
    assert.equal(R.acceptedWord({ num: { value: 3, tol: 0.5 }, unit: '°C' }, notes, 'Actual temperature'), '', 'no number near it');
    // The other units the forms give: before the number and after it.
    assert.equal(R.acceptedWord({ num: { value: 46, tol: 0 }, unit: '€' }, ['The room costs €46 a night.'], 'Deposit paid'), '46');
    assert.equal(R.acceptedWord({ num: { value: 4, tol: 0 }, unit: '/10' }, ['Rated 4/10 by its guests.'], 'Score given'), '4');
    // A number only as written whole: never part of a decimal, a code, a
    // form's number or a time, even in a text about the blank.
    assert.equal(R.acceptedWord({ num: { value: 4, tol: 0 } }, ['Error 4.4 on the error panel.'], 'Error count'), '');
    assert.equal(R.acceptedWord({ num: { value: 4, tol: 0 } }, ['Form 4-4 filed at 09:15.'], 'Form number'), '');
    assert.equal(R.acceptedWord({ num: { value: 45, tol: 0 } }, ['Our route code: MA-45.'], 'Route code'), '');
    assert.equal(R.acceptedWord({ num: { value: 10, tol: 0 } }, ['An error at 09:10.'], 'Error minute'), '');
    assert.equal(R.acceptedWord({ num: { value: 4, tol: 0 } }, ['Four errors: 4 in the log.'], 'Errors logged'), '4');

    const coil = { accept: { en: ['ice', 'frost'] } };
    assert.equal(R.acceptedWord(coil, notes, 'Coil condition'), '', 'only the record\'s "does not show" part says ice');
    const frost = 'A thick layer of frost has accumulated on the evaporator coil.';
    assert.equal(R.acceptedWord(coil, [frost], 'Coil condition'), 'frost');
    assert.equal(R.acceptedWord(coil, [frost], 'Fan operation'), '', 'a finding about another part of the form');
    assert.equal(R.acceptedWord({ accept: { en: ['perish'] } }, ['The door gasket has perished, leaving a split.'], 'Gasket condition'),
        'perished', 'a stem, written as the whole word');
    assert.equal(R.acceptedWord({ accept: { en: ['ice'] } }, ['The service log is late.', 'A device beeps.'], 'Service device'), '',
        'at a word\'s start only');
    assert.equal(R.acceptedWord({ accept: { en: ['worn'] } }, ["The seal's worn-out edge."], 'Seal condition'), 'worn-out');
    assert.equal(R.acceptedWord({ accept: { en: ['team'] } }, ['ERROR 4.4: TEAMWORK-REQUIRED at 09:10.'],
        'The empty frame on the wall is reserved for'), '', 'an error code is no answer to what a frame is for');
    assert.equal(R.acceptedWord({ accept: { en: ['teamwork-required'] } }, ['ERROR 4.4: TEAMWORK-REQUIRED at 09:10.'],
        'The Bureau-Tron 3000 error code is'), 'TEAMWORK-REQUIRED');
    // Never a word an earlier blank was given.
    assert.equal(R.acceptedWord(coil, [frost], 'Coil condition', ['frost']), '');
    assert.equal(R.acceptedWord(temp, notes, 'Actual temperature', ['6']), '');
    assert.equal(R.acceptedWord(null, notes, 'Coil condition'), '');
});

test('the blanks: the date, the team, the found words, the holders\' names, each role\'s part once, then the rest', () => {
    const findings = ['A thick layer of frost has accumulated on the evaporator coil.'];
    assert.deepEqual(R.reportValues(LABELS, ANSWERS, LINES, findings, '12 Dec 2026', NAMES), [
        '12 Dec 2026', 'Team Demo', '6', 'frost', '', 'Student A',
        'An 8-minute defrost last night, not 25.',
        'The door propped open 10 to 15 minutes daily.',
        '6°C, over the 5°C food-safety limit.',
    ]);
    // Nothing found that a scored blank accepts: it stays empty, whatever its
    // answer is (the answer key is never written).
    const bare = R.reportValues(LABELS, ANSWERS, LINES, [], '12 Dec 2026', NAMES);
    assert.deepEqual(bare.slice(2, 5), ['6', '', '']);
    assert.ok(!bare.some((v) => /^(ice|reduced|slow)$/.test(v)));
    // A form whose answers do not line up with its blanks: nothing is scored.
    assert.deepEqual(R.reportValues(['Coil condition'], [], LINES, [], 'x', NAMES), ['An 8-minute defrost last night, not 25.']);
    // A list of who holds each role takes their names; the blanks that ask
    // for a role's part take that role's piece, once; a part no teammate told
    // stays empty.
    const critic = { role: 'critic', note: 'Compressor runtime up 40%, nearly nonstop for 14 days.' };
    assert.deepEqual(R.reportValues(['Navigator', 'Narrator', 'Recorder', 'Critic', 'Our Navigator found', 'Our Critic checked', 'Other'],
        [], LINES.concat([critic]), [], 'x', NAMES), ['Student A', 'Student B', 'Student C', 'Student S001',
        'An 8-minute defrost last night, not 25.', critic.note, 'The door propped open 10 to 15 minutes daily.']);
    assert.deepEqual(R.reportValues(['Our Navigator found', 'What the Navigator saw', 'Our Critic checked', 'Other'], [], LINES, [], 'x', NAMES),
        ['An 8-minute defrost last night, not 25.', '', '', 'The door propped open 10 to 15 minutes daily.']);
    assert.deepEqual(R.reportValues(['Critic'], [], LINES, [], 'x'), [''], 'a holder with no name');
    // A piece waits in its own blank until its teller has told it, and so
    // does a word taken from it; the visitor's findings need no telling.
    assert.deepEqual(R.reportValues(LABELS, ANSWERS, LINES, findings, '12 Dec 2026', NAMES, ['recorder']), [
        '12 Dec 2026', 'Team Demo', '6', 'frost', '', 'Student A', '', '', '6°C, over the 5°C food-safety limit.',
    ]);
    assert.deepEqual(R.reportValues(LABELS, ANSWERS, LINES, findings, '12 Dec 2026', NAMES, ['narrator']), [
        '12 Dec 2026', 'Team Demo', '', 'frost', '', 'Student A', '', 'The door propped open 10 to 15 minutes daily.', '',
    ], 'the 6 waits for the Recorder\'s piece it came from');
    // No word twice: two blanks the same finding answers.
    assert.deepEqual(R.reportValues(['Coil condition', 'Coil surface'], [{ accept: { en: ['frost'] } }, { accept: { en: ['frost'] } }],
        [], ['Frost on the coil.'], 'x', NAMES), ['Frost', '']);
    // The team's name, under each of the forms' names for it.
    for (const label of ['Technicians', 'Team members', 'Team name', 'Investigating team', 'Reporting team', 'Lead investigator',
        'Signed (team)', 'Regards,']) {
        assert.deepEqual(R.reportValues([label], [], [], [], 'x'), ['Team Demo'], label);
    }
    for (const label of ['Date', 'Date of investigation']) assert.deepEqual(R.reportValues([label], [], [], [], 'today'), ['today'], label);
});

// ── 2. The report as text ─────────────────────────────────────────────────────
test('the report as text: the template with each value, "___" for an empty blank, the boxes as they stand', () => {
    const values = ['12 Dec 2026', 'Team Demo', '6', 'frost', '', 'a', 'b', 'c', 'd'];
    assert.equal(R.reportText(TEMPLATE, values, [false, false]),
        'Date: 12 Dec 2026\nTechnician(s): Team Demo\nActual temperature: 6 °C\n[ ] Normal\n[ ] Critical\nCoil condition: frost\n'
        + 'Fan operation: ___\nNavigator: a\nOther: b\nOther: c\nOther: d');
    assert.match(R.reportText(TEMPLATE, values, [true, false]), /\[X\] Normal\n\[ \] Critical/);
    assert.equal(R.reportText(TEMPLATE, ['a', '', 'b'], [false, false]), 'a\nb', 'a template that does not fit: the values');
    assert.equal(R.reportText(undefined, ['a', 'b'], []), 'a\nb');
});

// ── 3. Run ────────────────────────────────────────────────────────────────────
test('as the visitor watches, the simulated Recorder fills one blank a step, then sends the report once', () => {
    const p = reportPage({ findings: ['A thick layer of frost has accumulated on the evaporator coil.'] });
    p.watch();
    p.advance(3999);
    assert.equal(p.draft(), undefined, 'a moment first, as a Recorder reads the task');
    p.advance(1);
    assert.equal(p.filled(), 1);
    // (Through JSON: the record's [] is the page realm's.)
    assert.deepEqual(JSON.parse(JSON.stringify({ ...p.draft(), fields: 0, text: 0, userText: 0, updatedAt: 0 })), {
        teamId: 'T001', scenarioId: SCEN, locationIndex: 0, role: 'recorder', writerUid: 'demo-student-c', demoSimulated: true,
        fields: 0, checks: [false, false], fieldCount: 9, checkCount: 2, text: 0, userText: 0, updatedAt: 0,
    }, 'the Recorder\'s draft, as a Recorder\'s device broadcasts it (the Critic\'s team: the Recorder is the third teammate)');
    assert.equal(p.draft().fields[0], p.today);
    p.advance(2499);
    assert.equal(p.filled(), 1);
    p.advance(1);
    assert.equal(p.filled(), 2, 'one more blank every 2.5 s');
    p.advance(2500 * 5);
    assert.equal(p.filled(), 7);
    // The finding gave the coil's word, the Navigator's blank its holder's
    // name, and the notes go in the open blanks in the station's order.
    const target = [p.today, 'Team Demo', '6', 'frost', '', 'Student A', 'An 8-minute defrost last night, not 25.',
        'The door propped open 10 to 15 minutes daily.', '6°C, over the 5°C food-safety limit.'];
    p.advance(2500);
    assert.deepEqual(p.draft().fields, target, 'every blank it can fill');
    assert.equal(p.pending(), undefined);
    assert.equal(p.draft().text, R.reportText(TEMPLATE, target, [false, false]));
    p.advance(4000);
    const sentAt = p.now();
    const sent = p.pending();
    assert.ok(sent, 'sent');
    // (Through JSON: the record's [] is the page realm's.)
    assert.deepEqual(JSON.parse(JSON.stringify({ ...sent, responseText: 0, userText: 0, recordedAt: 0, timeSpentSec: 0 })), {
        teamId: 'T001', recorderStudentId: 'demo-student-c', submittedByRole: 'recorder', scenarioId: SCEN, locationIndex: 0,
        responseText: 0, userText: 0, wordCount: p.draft().wordCount, timeSpentSec: 0, vocabUsed: [],
        recordedAt: 0, pendingUntilMs: sentAt + 30000, status: 'pending', version: 1, demoSimulated: true,
    });
    assert.equal(sent.responseText, p.draft().text);
    assert.equal(sent.recordedAt, new Date(sentAt).toISOString());
    assert.equal(sent.timeSpentSec, Math.round((sentAt - T0) / 1000));
    assert.ok(sent.wordCount > 20);
    assert.equal(p.draft().submitted, true, 'the draft says it was sent');
    // Once only: a second watch (a repaint) starts nothing.
    p.watch();
    p.advance(60000);
    assert.equal(p.pending().recordedAt, sent.recordedAt);
});

test('a teammate\'s piece goes in its own blank once they have told it; the report goes once the team has told', () => {
    // Nobody has told yet: the Recorder writes what it knows, its own record
    // and the visitor's piece (the Critic's, taken as told), each in the
    // blank it takes once the whole team has told.
    const p = reportPage({ told: [], findings: ['A thick layer of frost has accumulated on the evaporator coil.'] });
    p.watch();
    p.advance(4000 + 2500 * 6);
    const rec = '6°C, over the 5°C food-safety limit.';
    const nav = 'An 8-minute defrost last night, not 25.';
    const narr = 'The door propped open 10 to 15 minutes daily.';
    assert.deepEqual(p.draft().fields, [p.today, 'Team Demo', '6', 'frost', '', 'Student A', '', '', rec],
        'the told pieces, the found words and the names; the blanks of a teammate who has not told wait for them');
    const at = p.draft().updatedAt;
    p.advance(10000);
    assert.equal(p.pending(), undefined, 'it waits for the team to tell');
    assert.equal(p.draft().updatedAt, at, 'and writes nothing while it waits');
    p.tell('narrator');
    p.advance(2500);
    assert.deepEqual(p.draft().fields.slice(6), ['', narr, rec], 'the Narrator\'s piece in its own blank, the Navigator\'s still open');
    p.advance(10000);
    assert.equal(p.pending(), undefined, 'the Navigator has still to tell (within the minute)');
    p.tell('navigator');
    p.advance(2500 + 4000);
    assert.equal(p.pending().status, 'pending', 'the team has told: sent');
    assert.deepEqual(p.draft().fields, [p.today, 'Team Demo', '6', 'frost', '', 'Student A', nav, narr, rec],
        'as when the whole team had told from the start');
});

test('a team that never tells: after a minute the Recorder sends what it was told', () => {
    const p = reportPage({ told: [] });
    p.watch();
    p.advance(59000);
    assert.equal(p.pending(), undefined);
    p.advance(1000 + 2500 + 4000);
    assert.equal(p.pending().status, 'pending');
    assert.deepEqual(p.draft().fields.slice(5), ['Student A', '', '', '6°C, over the 5°C food-safety limit.'],
        'what it was told, each piece in its own blank');
});

test('with no form, the pieces come as they are told, and the findings once the team has told', () => {
    const p = reportPage({ form: false, told: ['narrator'], findings: ['The fan turns slowly'] });
    p.watch();
    p.advance(4000 + 2500 * 4);
    assert.equal(p.draft().text, 'The door propped open 10 to 15 minutes daily. 6°C, over the 5°C food-safety limit. '
        + 'Compressor runtime up 40%, nearly nonstop for 14 days.');
    p.tell('navigator');
    p.advance(2500);
    assert.equal(p.draft().text, 'The door propped open 10 to 15 minutes daily. 6°C, over the 5°C food-safety limit. '
        + 'Compressor runtime up 40%, nearly nonstop for 14 days. An 8-minute defrost last night, not 25.', 'added at the end');
    p.advance(2500);
    assert.match(p.draft().text, /not 25\. The fan turns slowly\.$/, 'the team has told: the finding');
    p.advance(4000);
    assert.equal(p.pending().responseText, p.draft().text);
});

test('the report goes with the score its check gives, worked out on a copy that leaves the visitor\'s record as it was', () => {
    const logged = [];
    const seen = [];
    const cases = {
        infoSharing: { infoIntegrationScore: 0.9 },
        collaborationMetrics: { roleContributions: { navigator: { keyInfoIncluded: [] } } },
        logResearchEvent: (name) => logged.push(name),
        // The check's own writes, as js/cases-framework.js makes them.
        validateInfoIntegration(idx, text, stats) {
            const mine = this.collaborationMetrics.roleContributions.navigator;
            if (mine) mine.keyInfoIncluded.push('defrost');
            this.infoSharing.infoIntegrationScore = 0.42;
            this.logResearchEvent('info_integration_validation', { idx });
            this._integrationEmits = (this._integrationEmits || 0) + 1;
            seen.push({ idx, text, values: JSON.stringify(stats.fieldValues) });
            return { score: 0.42 };
        },
    };
    const p = reportPage({ cases });
    p.watch();
    p.advance(60000);
    assert.equal(p.pending().status, 'pending');
    assert.equal(p.draft().integrationScore, 0.42, 'as a Recorder\'s device writes it (app.js _finalizeTeamDraft)');
    assert.deepEqual(seen, [{ idx: 0, text: p.draft().text, values: JSON.stringify(p.draft().fields) }], 'the report sent, checked once');
    // The visitor's own record: as it was.
    assert.deepEqual(logged, []);
    assert.equal(cases.infoSharing.infoIntegrationScore, 0.9);
    assert.deepEqual(cases.collaborationMetrics.roleContributions.navigator.keyInfoIncluded, []);
    assert.equal(cases._integrationEmits, undefined);
    // A page that runs no check: no score, as a Recorder's device then writes.
    const bare = reportPage();
    bare.watch();
    bare.advance(60000);
    assert.equal(bare.draft().integrationScore, null);
});

test('an Undo within the 30 seconds: the Recorder sends it again 10 s later, a few times at most', () => {
    const p = reportPage();
    p.watch();
    p.advance(60000);
    assert.equal(p.pending().status, 'pending');
    const undo = () => {
        // What a teammate's Undo does: the pending doc goes (js/session-lock.js
        // undoSubmission), and the draft is marked not sent (app.js
        // _retractTeamSubmission).
        delete p.store.pendingSubmissions[DRAFT];
        Object.assign(p.store.teamDrafts[DRAFT], { submitted: false, wordCount: 0 });
    };
    for (let n = 1; n <= 3; n++) {
        undo();
        p.advance(1000 + 9999);
        assert.equal(p.pending(), undefined, `undo ${n}: not yet`);
        p.advance(1);
        assert.equal(p.pending().status, 'pending', `undo ${n}: sent again`);
    }
    undo();
    p.advance(120000);
    assert.equal(p.pending(), undefined, 'after three resends the Recorder leaves it to the team');
});

test('a report that turns final is left as it is', () => {
    const p = reportPage();
    p.watch();
    p.advance(60000);
    p.store.pendingSubmissions[DRAFT].status = 'final';
    p.advance(5000);
    assert.equal(p.timers.filter((t) => t.every).length, 0, 'it stops watching the report');
    p.advance(120000);
    assert.equal(p.pending().status, 'final');
});

test('a report with no form is written a sentence a step: the notes, then the findings', () => {
    const p = reportPage({ form: false, findings: ['The fan turns slowly'] });
    p.watch();
    p.advance(4000);
    assert.equal(p.draft().text, 'An 8-minute defrost last night, not 25.');
    assert.equal(p.draft().fields, undefined);
    p.advance(2500);
    assert.equal(p.draft().text, 'An 8-minute defrost last night, not 25. The door propped open 10 to 15 minutes daily.');
    p.advance(2500 * 3);
    assert.equal(p.draft().text, 'An 8-minute defrost last night, not 25. The door propped open 10 to 15 minutes daily. '
        + '6°C, over the 5°C food-safety limit. Compressor runtime up 40%, nearly nonstop for 14 days. The fan turns slowly.');
    assert.equal(p.pending(), undefined);
    p.advance(4000);
    assert.equal(p.pending().responseText, p.draft().text);
});

test('a list of who holds each role names the visitor as the team record does, and the sample students', () => {
    const labels = ['Navigator', 'Narrator', 'Recorder', 'Critic'];
    const template = labels.map((l) => l + ': ___').join('\n');
    const p = reportPage({ role: 'narrator', labels, answers: [], template,
        team: { teamName: 'Team Demo', teamMembers: [{ id: 'S001', name: 'Student S001' }] } });
    p.watch();
    p.advance(4000 + 2500 * 3);
    assert.deepEqual(p.draft().fields, ['Student A', 'Student S001', 'Student B', 'Student C'],
        'the Narrator\'s team: the visitor, and the other roles in order');
    assert.equal(p.draft().writerUid, 'demo-student-b', 'its Recorder is the second sample student');
});

test('the notes come in the station\'s time order', () => {
    const p = reportPage({ form: false, order: ['recorder', 'critic', 'narrator', 'navigator'] });
    p.watch();
    p.advance(4000 + 2500 * 2);
    assert.equal(p.draft().text, '6°C, over the 5°C food-safety limit. Compressor runtime up 40%, nearly nonstop for 14 days. '
        + 'The door propped open 10 to 15 minutes daily.');
});

// ── 4. Left alone ─────────────────────────────────────────────────────────────
test('it writes nothing for a visitor who is the Recorder, another team, a sent report, or a visitor who writes', () => {
    const quiet = (p, why) => {
        p.advance(120000);
        assert.equal(p.draft(), undefined, why + ': no draft');
        assert.equal(p.pending(), undefined, why + ': nothing sent');
    };
    const rec = reportPage({ role: 'recorder' });
    rec.watch();
    assert.equal(rec.timers.length, 0, 'the visitor holds the Recorder\'s role: they write');
    quiet(rec, 'the Recorder');

    const other = reportPage();
    other.watch('T002__' + SCEN + '__loc0');
    assert.equal(other.timers.length, 0);
    quiet(other, 'another team');

    const done = reportPage();
    done.store.teamDrafts[DRAFT] = { submitted: true };
    done.watch();
    assert.equal(done.timers.length, 0, 'sent already');
    done.advance(120000);
    assert.equal(done.pending(), undefined);

    const writer = reportPage({ writer: true });
    writer.watch();
    quiet(writer, 'the visitor writes (the seat came to them)');

    // The seat comes to the visitor while the Recorder writes: it stops
    // where it was, and sends nothing.
    const taken = reportPage();
    taken.watch();
    taken.advance(4000 + 2500);
    assert.equal(taken.filled(), 2);
    taken.app._isDesignatedWriter = () => true;
    taken.advance(120000);
    assert.equal(taken.filled(), 2);
    assert.equal(taken.pending(), undefined);
});

test('nothing found that the form takes: nothing is sent', () => {
    const p = reportPage({ labels: ['Coil condition'], answers: [{ accept: { en: ['ice'] } }], template: 'Coil condition: ___' });
    p.watch();
    p.advance(120000);
    assert.deepEqual(p.draft().fields, [''], 'the draft is the empty form');
    assert.equal(p.pending(), undefined, 'an empty report is never sent, as a Recorder\'s empty Submit is refused');
});

// ── 5. Where it starts ────────────────────────────────────────────────────────
test('the stand-in starts it when a teamDrafts record is watched, which only a watcher\'s page does', () => {
    // The document's watch (the one that also starts the teammates' shares).
    const share = DEMO.indexOf("if (collection === 'teamShares' && typeof window.MARSVET_DEMO_ON_SHARE_WATCH === 'function')");
    const snap = block(DEMO.slice(DEMO.lastIndexOf('onSnapshot: function (a, b, c) {', share)), 'onSnapshot: function (a, b, c) {');
    assert.match(snap, /if \(collection === 'teamDrafts' && typeof window\.MARSVET_DEMO_ON_DRAFT_WATCH === 'function'\) \{\s*try \{ window\.MARSVET_DEMO_ON_DRAFT_WATCH\(id\); \}/);
    // In the app, the watcher's subscription is the one watch on teamDrafts.
    assert.equal((APP.match(/collection\('teamDrafts'\)\.doc\([^\n]*\)\s*\.onSnapshot\(/g) || []).length, 1);
    const gate = block(APP, '    _applyWritingRoleGate() {');
    assert.ok(gate.indexOf('this._subscribeTeamDraft();') > gate.indexOf('// Not the writer'), 'subscribed by a watcher only');
});

test('the visitor\'s Continue tells it, while the station is still the page\'s', () => {
    const out = block(APP, '    async proceedAfterWriting() {');
    const hook = out.indexOf('window.MARSVET_DEMO_ON_DRAFT_LEAVE(this._teamDraftId())');
    assert.notEqual(hook, -1, 'proceedAfterWriting, the one way out of the writing step, calls it');
    assert.ok(hook > out.indexOf('this._unsubscribeTeamDraft();'), 'after the page stops following the draft');
    assert.ok(hook < out.indexOf('this._leaveCameraDemoReport()'), 'before the camera demo leaves for its page');
    assert.ok(hook < out.indexOf('this._firstUnfinishedWritingLocation()'), 'before the last station looks for an unsent report');
    assert.ok(hook < out.indexOf('this.currentLocationIndex++'), 'before the next station');
    // A report that went: this device knows at once (the camera demo's
    // "Report sent" note reads it, app.js _reportSentHere).
    assert.match(out, /if \(window\.MARSVET_DEMO_ON_DRAFT_LEAVE\(this\._teamDraftId\(\)\) && this\.currentScenario\) \{\s*this\._noteTeamReportSent\(\{ scenarioId: this\.currentScenario\.id, locationIndex: this\.currentLocationIndex \}, true\);/);
});

// ── 6. From the station's data ────────────────────────────────────────────────
const FROST = 'A thick layer of frost has accumulated on the evaporator coil.';
const NAV = 'An 8-minute defrost last night, not 25.';
const NARR = 'The door propped open 10 to 15 minutes daily.';
const REC = '6°C, over the 5°C food-safety limit.';
const scoring = () => {
    const seen = [];
    const cases = {
        infoSharing: {}, collaborationMetrics: { roleContributions: {} }, logResearchEvent() {},
        validateInfoIntegration(idx, text, stats) { seen.push({ idx, text, stats: JSON.parse(JSON.stringify(stats)) }); return { score: 0.5 }; },
    };
    return { cases, seen };
};

test('the visitor leaves the report page: the Recorder goes on from the station\'s data, and sends with its score', () => {
    const { cases, seen } = scoring();
    const p = reportPage({ cases, findings: [FROST] });
    p.watch();
    p.advance(4000 + 2500);
    assert.equal(p.filled(), 2);
    // Back to the station, or to another screen: the form is not on screen.
    p.page.active = false;
    p.advance(2500 * 6);
    const target = [p.today, 'Team Demo', '6', 'frost', '', 'Student A', NAV, NARR, REC];
    assert.deepEqual(p.draft().fields, target, 'every blank it can fill, as when the visitor watched');
    assert.equal(p.draft().text, R.reportText(TEMPLATE, target, [false, false]));
    p.advance(4000);
    assert.equal(p.pending().status, 'pending', 'sent');
    assert.equal(p.pending().responseText, p.draft().text);
    assert.equal(p.draft().integrationScore, 0.5);
    // The check read the report as a form that holds it, from the station's
    // data (the blanks' names, the answers that line up with them).
    assert.deepEqual(seen, [{ idx: 0, text: p.draft().text, stats: {
        mode: 'structured', totalFields: 9, filledFields: 8, totalChecks: 2, checkedChecks: 0,
        fieldValues: target, fieldLabels: LABELS, userText: target.filter(Boolean).join('\n'), answers: ANSWERS,
    } }]);

    // Off the page from the start (it knows the station from the watch).
    const gone = reportPage();
    gone.watch();
    gone.page.active = false;
    gone.advance(60000);
    const first = gone.pending();
    assert.equal(first.status, 'pending');
    // Back on the page: the watch starts nothing new.
    gone.page.active = true;
    gone.watch();
    gone.advance(60000);
    assert.equal(gone.pending(), first, 'sent once');
});

test('the visitor moves on before it is sent: every teammate\'s piece goes in, and the report goes at once', () => {
    const { cases, seen } = scoring();
    // Nobody has told yet, and two blanks are in.
    const p = reportPage({ told: [], cases, findings: [FROST] });
    p.watch();
    p.advance(4000 + 2500);
    assert.equal(p.filled(), 2);
    assert.equal(p.leave(), true, 'it went');
    assert.deepEqual(p.draft().fields, [p.today, 'Team Demo', '6', 'frost', '', 'Student A', NAV, NARR, REC],
        'every blank, with the pieces of the teammates who stayed at the station');
    const sent = p.pending();
    assert.equal(sent.status, 'pending');
    assert.equal(sent.responseText, p.draft().text);
    assert.equal(sent.recorderStudentId, 'demo-student-c');
    assert.equal(sent.timeSpentSec, 7, 'from when it began');
    assert.equal(p.draft().submitted, true);
    assert.equal(p.draft().integrationScore, 0.5, 'with its score, which Scenario Complete shows');
    assert.equal(seen.length, 1);
    // The visitor's page moves on: nothing more is written, nothing sent twice.
    p.page.active = false;
    p.advance(120000);
    assert.equal(p.pending(), sent);
    assert.equal(p.draft().integrationScore, 0.5);

    // Moved on before the Recorder's first step, or with no watch at all:
    // it knows the station from the page as the visitor leaves it.
    for (const watched of [true, false]) {
        const q = reportPage({ findings: [FROST] });
        if (watched) q.watch();
        assert.equal(q.leave(), true);
        assert.deepEqual(q.draft().fields, [q.today, 'Team Demo', '6', 'frost', '', 'Student A', NAV, NARR, REC]);
        assert.equal(q.pending().status, 'pending');
        q.page.active = false;
        q.advance(120000);
        assert.equal(q.pending().recordedAt, new Date(T0).toISOString(), 'once');
    }

    // A report with no form: the sentence already written (the Recorder's
    // own, the one told), then every other piece and the findings.
    const s = reportPage({ form: false, told: [], findings: ['The fan turns slowly'] });
    s.watch();
    s.advance(4000);
    assert.equal(s.draft().text, REC);
    assert.equal(s.leave(), true);
    assert.equal(s.pending().responseText, '6°C, over the 5°C food-safety limit. An 8-minute defrost last night, not 25. '
        + 'The door propped open 10 to 15 minutes daily. Compressor runtime up 40%, nearly nonstop for 14 days. The fan turns slowly.');
});

test('moving on does nothing for the visitor\'s own report, another team\'s, one already sent, or one with nothing in it', () => {
    const rec = reportPage({ role: 'recorder' });
    assert.equal(rec.leave(), false);
    assert.equal(rec.draft(), undefined, 'the visitor is the Recorder: their report is theirs to send');
    const writer = reportPage({ writer: true });
    assert.equal(writer.leave(), false);
    assert.equal(writer.draft(), undefined, 'the seat came to the visitor');
    const other = reportPage();
    assert.equal(other.leave('T002__' + SCEN + '__loc0'), false);
    assert.equal(other.draft(), undefined);
    const done = reportPage();
    done.watch();
    done.advance(60000);
    const sent = done.pending();
    assert.equal(done.leave(), false, 'sent already');
    assert.equal(done.pending(), sent);
    const empty = reportPage({ labels: ['Coil condition'], answers: [{ accept: { en: ['ice'] } }], template: 'Coil condition: ___' });
    assert.equal(empty.leave(), false);
    assert.equal(empty.pending(), undefined, 'an empty report is never sent');
});
