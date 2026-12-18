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
import { appSource, method } from './source.mjs';

const APP = appSource();

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real _isDesignatedWriter and _seatHolder, with the seat module saying who holds the seat. */
function writer({ role, roles = [role], seat = null, channel = 'T1' }) {
    const win = { MARSVET_RecorderSeat: seat ? { state: () => ({ holder: seat }) } : undefined };
    const C = new Function('window', 'return class MARSVETApp {\n'
        + method(APP, '_isDesignatedWriter') + '\n' + method(APP, '_seatHolder') + '\n}')(win);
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
    const gate = code(method(APP, '_applyWritingRoleGate'));
    assert.match(gate, /const seated = !!\(seat && seat !== 'recorder'\);/);
    assert.match(gate, /this\._seedFallbackFromRecorder\(writingArea, el\);/);
    // Said without a reason (18 Dec 2026): the seat also passes from a
    // Recorder who is there but not in the research, which is theirs to keep.
    assert.match(APP, /"You write the team's report here, in place of the Recorder\."/);
    assert.ok(!/The Recorder is away/.test(APP));
    // Everyone else is told who writes.
    assert.match(gate, /'The ' \+ who \+ ' is writing\. Tell them what you found\.'/);
});

test('the writing page follows the seat, and repaints when it moves', () => {
    const show = code(method(APP, 'showWritingTask'));
    assert.ok(show.indexOf('this._enterSeat(true);') !== -1 && show.indexOf('this._enterSeat(true);') < show.lastIndexOf('this._applyWritingRoleGate();'),
        'the seat is followed before the gate is drawn');
    assert.match(code(method(APP, '_enterSeat')), /document\.addEventListener\('recorder-seat-changed'/);
});
