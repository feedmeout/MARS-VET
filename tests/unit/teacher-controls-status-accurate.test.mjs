/**
 * Two teacher controls, one that acted without asking and one that
 * claimed a result it had not got.
 *
 * ── Changing a class's research arm was a bare onchange ─────────────────────
 *
 * `<select onchange="mcSettingsAssignCondition(this.value)">` applied a new
 * cell of the 2x2 with no confirmation: saveConditionAssignments writes the
 * pin, TeamManager.setClassCondition restamps every team doc and pushes it to
 * Firestore, and each live student device applies it within seconds through
 * _initConditionWatch, with no defer-until-run-end. One arrow-key on a focused
 * select re-allocated a whole class. An AR->PAPER mis-tap covers every screen
 * with the paper notice and routes the class off the AR shell mid-lesson.
 *
 * Both neighbouring controls already confirm for less. The week handler
 * confirms during a live session — and a week change is a curriculum switch,
 * not a re-allocation. The CLEAR branch of the same function confirms when
 * teams are stamped — and clearing does not move anyone at all.
 *
 * MEASURED in a real browser against the emulator, a class pinned
 * AR_ASYMMETRIC with one team, changed to PAPER_SYMMETRIC:
 *
 *   before                after
 *   no dialog             "Change this class's research arm? This moves the
 *                          class to Paper + Symmetric. 1 team(s) already in
 *                          another arm will be restamped …"
 *   team doc restamped    cancel -> team still AR_ASYMMETRIC, select snapped
 *   on the mis-tap         back; confirm -> team PAPER_SYMMETRIC
 *
 * A FIRST assignment on a class with nothing stamped and no live session is
 * the ordinary setup path and stays silent. The guard is for a CHANGE.
 *
 * ── "Unlock now" announced a write it had not made ──────────────────────────
 *
 * The attention rail's toast fired synchronously, before the Firestore update
 * was even attempted, and hub.html's unlockClassSession() resolved `undefined`
 * on every path — the `!currentSession` return, the failed-write return and
 * the success fall-through alike — so there was nothing to key off.
 *
 * The hub's own failure line is honest but unreachable from here: it goes to
 * #mc-session-message, which lives inside #mc-sub-session, `display: none`
 * unless that sub-tab is active, and not in the DOM at all until it has been
 * rendered once. The rail is visible from every My Classes sub-tab. So a
 * teacher on Teams tapped Unlock now, read "Unlocked", and the class stayed
 * frozen with the one contradicting sentence in a hidden div.
 *
 * unlockClassSession now returns a boolean and the rail waits for it.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource, fnBody, loadFn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const HUB = hubSource();
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const I18N = read('ar-app/js/hub-i18n.js');

// ── the arm change asks first ───────────────────────────────────────────────

test('the arm select still runs through the guarded handler', () => {
    assert.match(HUB, /<select data-on-change="mcSettingsAssignCondition\(this\.value\)"/,
        'the control was re-wired — re-point this test at the new handler');
});

test('assigning an arm confirms before it moves anyone', () => {
    const fn = fnBody(HUB, 'mcSettingsAssignCondition');
    const iConfirm = fn.indexOf('hub.mc.settings.condChangeConfirm');
    const iSave = fn.indexOf('saveConditionAssignments(assignments, [selected])');
    const iStamp = fn.indexOf('TeamManager.setClassCondition(selected, conditionValue)');
    assert.notEqual(iConfirm, -1, 'the assign branch confirms nothing');
    assert.ok(iConfirm < iSave, 'it has to ask BEFORE the pin is saved');
    assert.ok(iConfirm < iStamp, 'and before any team doc is restamped');
});

test('cancelling repaints and applies nothing', () => {
    const fn = fnBody(HUB, 'mcSettingsAssignCondition');
    const at = fn.indexOf('hub.mc.settings.condChangeConfirm');
    const branch = fn.slice(at, fn.indexOf('assignments[selected] = {', at));
    assert.match(branch, /if \(!ok\) \{/);
    assert.match(branch, /mcRenderSettingsSubtab\(\)/,
        'the select must snap back to the arm that is actually saved');
    assert.match(branch, /condKept/);
    assert.match(branch, /return;/);
});

test('the three triggers are a real change, stamped teams, or a live session', () => {
    const fn = fnBody(HUB, 'mcSettingsAssignCondition');
    const at = fn.indexOf('const _prevPin');
    assert.notEqual(at, -1, 'the guard no longer computes the previous pin');
    const guard = fn.slice(at, fn.indexOf('assignments[selected] = {', at));
    assert.match(guard, /_prevPin && _prevPin !== conditionValue/, 'a real change');
    assert.match(guard, /_movers\.length/, 'teams already in another arm');
    assert.match(guard, /_liveHere/, 'a live session on this class');
    // Only teams in a DIFFERENT arm count as movers — restamping a team that
    // is already in the target arm moves nobody.
    assert.match(guard, /t\.condition !== conditionValue/);
});

test('a first assignment on a quiet class stays silent', () => {
    // The setup path. If the first assignment ever becomes a confirm, every class creation
    // grows a modal for no reason.
    const fn = fnBody(HUB, 'mcSettingsAssignCondition');
    const at = fn.indexOf('const _prevPin');
    const guard = fn.slice(at, fn.indexOf('assignments[selected] = {', at));
    assert.match(guard, /if \(\(_prevPin && _prevPin !== conditionValue\) \|\| _movers\.length \|\| _liveHere\)/,
        'the condition must be a disjunction of the three, not an unconditional ask');
});

// In a live lesson the first condition of a class changes every team in it. The
// question said "Teams that will change condition: 0", and then all of them did.
// Found 25 Dec 2026; fails without the change.
test('the confirm counts the teams that have no condition yet', async () => {
    const asked = [];
    const ask = loadFn(HUB, 'mcSettingsAssignCondition', {
        window: { AppState: { getSelectedClassName: () => 'A1', getClassSpecId: () => 'C01' },
            TeamManager: { getAllTeams: () => teams } },
        AppState: { getSelectedClassName: () => 'A1', getClassSpecId: () => 'C01' },
        TeamManager: { getAllTeams: () => teams },
        CONDITION_LABELS: { AR_SYMMETRIC: 'AR + Symmetric' }, mcConditionLabel: () => 'AR + Symmetric',
        SESSION_STATES: { ACTIVE: 'active' }, currentSession: { className: 'A1', state: 'active' },
        getConditionAssignments: () => ({}), hubT: (key, english) => english,
        mvConfirm: async (message) => { asked.push(message); return false; },
        mcRenderSettingsSubtab() {}, mcSettingsShowStatus() {},
    });
    const teams = [{ id: 'T1' }, { id: 'T2', condition: null }, { id: 'T3', condition: 'AR_ASYMMETRIC' }, { id: 'T4', condition: 'AR_SYMMETRIC' }];
    await ask('AR_SYMMETRIC');
    assert.match(asked[0], /Teams that will change condition: 3\./);
});

test('the confirm names the scope, in both languages', () => {
    for (const key of ['condChangeTitle', 'condChangeOk', 'condChangeConfirm', 'condChangeLive']) {
        const at = I18N.indexOf("'hub.mc.settings." + key + "'");
        assert.notEqual(at, -1, key + ' has no translation entry');
        const entry = I18N.slice(at, at + 700);
        assert.match(entry, /\ben:/, key + ' has no English');
        assert.match(entry, /\bel:/, key + ' has no Greek');
    }
    const at = I18N.indexOf("'hub.mc.settings.condChangeConfirm'");
    const entry = I18N.slice(at, at + 900);
    assert.match(entry, /Teams that will change condition: \{n\}/, 'the teacher must be told how many teams move');
    assert.match(entry, /\{to\}/, 'and which arm they move to');
});

// ── the unlock tells the truth ──────────────────────────────────────────────

test('unlockClassSession reports whether it worked', () => {
    const fn = fnBody(HUB, 'unlockClassSession');
    // Every exit must carry a verdict. Previously all three were bare returns.
    assert.match(fn, /if \(!currentSession\) return false;/);
    assert.match(fn, /unlockFailed[\s\S]{0,200}?return false;/,
        'the failed-write path must resolve false');
    assert.match(fn, /unlockedMsg[\s\S]{0,200}?return true;/,
        'and the success path true');
    assert.ok(!/\n            return;\n/.test(fn),
        'a bare return is back — the caller cannot tell success from failure');
});

test('the rail waits for that verdict before it claims anything', () => {
    const at = AQ.indexOf("case 'unlock-now':");
    assert.notEqual(at, -1);
    const arm = AQ.slice(at, AQ.indexOf('var uSession = getCurrentSession();', at));
    const iThen = arm.indexOf('.then(function (ok)');
    const iToast = arm.indexOf("toast(lang === 'el' ? 'Ξεκλειδώθηκε'");
    assert.notEqual(iThen, -1, 'the toast is not waiting on a verdict');
    assert.ok(iThen < iToast, 'the success toast must be inside the then, not before it');
    assert.match(arm, /if \(ok\) \{/);
    assert.match(arm, /'error'\);/, 'and a failure must be announced as one');
});

test('the failure says what is still true for the students', () => {
    const at = AQ.indexOf("case 'unlock-now':");
    const arm = AQ.slice(at, AQ.indexOf("case '", at + 10));
    assert.match(arm, /NOT unlocked — students still cannot submit/);
    assert.match(arm, /ΔΕΝ ξεκλειδώθηκε/, 'and says it in Greek too');
    // Both branches — the hub one and the standalone-dashboard one.
    assert.equal((arm.match(/NOT unlocked — students still cannot submit/g) || []).length, 2,
        'the standalone dashboard branch must be as honest as the hub branch');
    assert.ok(!/\}\).catch\(function \(\) \{ stubbed\(actionId\); \}\);/.test(arm),
        'a failed write is not an unavailable action');
});

test('an error toast is an alert, and stays long enough to read', () => {
    const fn = fnBody(AQ, 'toast');
    assert.match(fn, /isError \? 'alert' : 'status'/,
        'a polite status is held by screen readers until the user is idle');
    assert.match(fn, /isError \? 7000 : 3200/);
    assert.match(fn, /#96201A/, 'and it must not look like a success');
});
