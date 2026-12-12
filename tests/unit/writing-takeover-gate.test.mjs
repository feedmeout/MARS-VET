/**
 * Exactly one writer per station: the writer is whoever holds the Recorder's seat.
 *
 * The app must not offer a control that loses a teammate's work. A banner that rendered "No Recorder in your team? Write the response yourself." unconditionally, to
 * every non-Recorder, would let an impatient teammate (or one unaware their teammate held the Recorder seat) designate a second writer, and both would type into the same
 * shared teamDraft and clobber each other's draft and submission (HIGH, data-loss, reachable by a normal student pressing a control the app itself put in front of them).
 *
 * The signal that someone is writing was already arriving: the Recorder broadcasts their draft as they type (_publishDraft -> _applyDraftToReadOnlyForm) and every payload
 * carries `updatedAt`. But a Recorder who reads the task before typing broadcasts nothing, so a broadcast-based link would come back over their work. The banner has no link.
 * The writer is whoever holds the Recorder's seat (js/recorder-seat.js): the Recorder, or, once the station's record says the Recorder was away for the grace window,
 * the first present of the Critic, the Narrator and the Navigator, for the rest of the station. The data-loss guarantee holds on the seat: exactly one writer per station, a
 * Recorder whose phone comes back watches, and the heir starts from the Recorder's last broadcast. Presence, not enrolment: keying the hatch on "a Recorder is claimed" would
 * leave a team whose Recorder is absent or whose phone died.
 *
 * Behavioural: the real seat logic and the real visibility sync are lifted out and run, so the assertions are about who is the writer and whether the button is shown.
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
function writer({ role, roles = [role], seat = null, channel = 'T1' }) {
    const win = { MARSVET_RecorderSeat: seat ? { state: () => ({ holder: seat }) } : undefined };
    const C = new Function('window', 'return class MARSVETApp {\n'
        + member('_isDesignatedWriter() {') + '\n' + member('_seatHolder() {') + '\n}')(win);
    const app = new C();
    Object.assign(app, {
        currentRole: role,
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

test('a solo session is never gated; the demo\'s visitor is gated as in class', () => {
    assert.equal(writer({ role: 'critic', channel: 'noteam' }), true);
    // The demo follows the class rule (owner, 12 December 2026): a visitor in
    // another role watches the simulated Recorder write (js/demo-mode.js 7.).
    // Its Recorder's seat is never handed on (js/recorder-seat.js stands aside).
    assert.equal(writer({ role: 'critic', channel: 'T001' }), false);
    assert.equal(writer({ role: 'recorder', channel: 'T001' }), true);
    assert.ok(!/_writerUnlocked/.test(code(APP)), 'nothing unlocks the form');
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
    assert.match(gate, /const seated = !!\(seat && seat !== 'recorder'\);/);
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
