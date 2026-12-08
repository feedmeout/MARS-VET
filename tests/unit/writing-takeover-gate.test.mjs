/**
 * The app offered a button that loses a teammate's work.
 *
 * The writing banner rendered "No Recorder in your team? Write the response
 * yourself." UNCONDITIONALLY, on every writing task, to every non-Recorder.
 * A teammate who was impatient — or simply unaware their teammate held the
 * Recorder seat — tapped it, and now two devices were designated writers.
 * Both typed into the same shared teamDraft and clobbered each other's draft
 * and submission. HIGH, data-loss, and reachable by a normal student pressing
 * a control the app itself put in front of them.
 *
 * THE SIGNAL WAS ALREADY ARRIVING. The Recorder broadcasts their draft as
 * they type (_publishDraft → _applyDraftToReadOnlyForm) and every payload
 * carries `updatedAt`. Recent broadcast means present and working; silence
 * past a grace window means the fallback is a genuine fallback again. No new
 * listener, no new collection, and no timer — the broadcasts are the clock.
 *
 * DELIBERATELY NOT KEYED ON "a Recorder is claimed". That is exactly the
 * decision-surface mistake, where hiding the hatch whenever a
 * Recorder is claimed strands a team whose Recorder is absent or whose phone
 * died. Presence, not enrolment.
 *
 * BEHAVIOURAL: the real predicate and the real visibility sync are lifted out
 * and run, so the assertions are about whether the button is actually shown.
 *
 * REWRITTEN 7 Dec 2026 (owner's decision, seam RECORDER-SEAT): the link is
 * gone, and with it the broadcast predicate. A Recorder who reads the task
 * before typing broadcast nothing, and the link came back over their work;
 * the owner asked for no link at all. The writer is now whoever holds the
 * Recorder's seat (js/recorder-seat.js): the Recorder, or, once the
 * station's record says the Recorder was away for the grace window, the
 * first present of the Critic, the Narrator and the Navigator, for the rest
 * of the station. The data-loss guarantee this pin exists for holds on the
 * seat: exactly one writer per station, a Recorder whose phone comes back
 * watches, and the heir starts from the Recorder's last broadcast.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A member of the app class, brace-matched on its DEFINITION. */
function member(sig) {
    const at = APP.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = APP.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return APP.slice(at, i + 1).trim();
}

/** The real _isDesignatedWriter and _seatHolder, with the seat module saying who holds the seat. */
function writer({ role, roles = [role], seat = null, channel = 'T1', unlocked = false }) {
    const win = { MARSVET_RecorderSeat: seat ? { state: () => ({ holder: seat }) } : undefined };
    const C = new Function('window', 'return class MARSVETApp {\n'
        + member('_isDesignatedWriter() {') + '\n' + member('_seatHolder() {') + '\n}')(win);
    const app = new C();
    Object.assign(app, {
        currentRole: role, _writerUnlocked: unlocked,
        _teamChannelKey: () => channel, _getEffectiveRoles: () => roles,
    });
    return app._isDesignatedWriter();
}

// ---------------------------------------------------------------------------
// Exactly one writer per station.
// ---------------------------------------------------------------------------

test('with the Recorder there, only the Recorder writes', () => {
    assert.equal(writer({ role: 'recorder', seat: 'recorder' }), true);
    assert.equal(writer({ role: 'critic', seat: 'recorder' }), false);
    // Before the station's record is read at all: the Recorder, as before.
    assert.equal(writer({ role: 'recorder' }), true);
    assert.equal(writer({ role: 'critic' }), false);
});

test('once the seat has passed, the heir writes and a Recorder whose phone comes back watches', () => {
    assert.equal(writer({ role: 'critic', seat: 'critic' }), true);
    assert.equal(writer({ role: 'recorder', seat: 'critic' }), false);
    assert.equal(writer({ role: 'navigator', seat: 'critic' }), false);
    // A paired seat holding the heir's role writes as a whole.
    assert.equal(writer({ role: 'navigator', roles: ['navigator', 'narrator'], seat: 'narrator' }), true);
});

test('a solo session and the open demo\'s visitor are never gated', () => {
    assert.equal(writer({ role: 'critic', channel: 'noteam' }), true);
    assert.equal(writer({ role: 'critic', seat: 'recorder', unlocked: true }), true);
});

// ---------------------------------------------------------------------------
// No link, and nothing lost.
// ---------------------------------------------------------------------------

test('nothing on the writing page asks the team to take the report over', () => {
    assert.ok(!/writing-unlock-btn|_unlockWriting|_syncWritingUnlockVisibility|_recorderRecentlyActive/.test(code(APP)));
    assert.ok(!/No Recorder in your team\?/.test(APP));
});

test('the heir starts from the Recorder\'s last broadcast, with one line saying why', () => {
    const gate = code(member('_applyWritingRoleGate() {'));
    assert.match(gate, /const seated = !!\(seat && seat !== 'recorder' && !demoWrites\);/);
    assert.match(gate, /this\._seedFallbackFromRecorder\(writingArea, el\);/);
    assert.match(APP, /"The Recorder is away\. You write the team's report\."/);
    // Everyone else is told who writes.
    assert.match(gate, /'The ' \+ who \+ ' is writing\. Tell them what you found\.'/);
});

test('the writing page follows the seat, and repaints when it moves', () => {
    const show = code(member('showWritingTask() {'));
    assert.ok(show.indexOf('this._enterSeat(true);') !== -1 && show.indexOf('this._enterSeat(true);') < show.lastIndexOf('this._applyWritingRoleGate();'),
        'the seat is followed before the gate is drawn');
    assert.match(code(member('_enterSeat(listen) {')), /document\.addEventListener\('recorder-seat-changed'/);
});
