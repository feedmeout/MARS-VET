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

/**
 * Build a live class carrying the REAL predicate, sync and constant.
 * The class name is referenced inside the predicate, so it must match the
 * real one — a mismatch throws at call time and `node --check` never sees it.
 */
function makeApp({ button = null } = {}) {
    const src = [member('static get RECORDER_QUIET_MS()'),
                 member('_recorderRecentlyActive()'),
                 member('_syncWritingUnlockVisibility()')].join('\n');
    const doc = { getElementById: (id) => (id === 'writing-unlock-btn' ? button : null) };
    const C = new Function('document', 'return class MARSVETApp {\n' + src + '\n}')(doc);
    return new C();
}

const btn = () => ({ style: { display: '' } });
const QUIET_MS = 90 * 1000;

// ---------------------------------------------------------------------------
// The predicate.
// ---------------------------------------------------------------------------

test('a Recorder who just broadcast counts as active', () => {
    const a = makeApp();
    a._lastDraftData = { updatedAt: Date.now() };
    assert.equal(a._recorderRecentlyActive(), true);
});

test('a Recorder who has gone quiet does not', () => {
    const a = makeApp();
    a._lastDraftData = { updatedAt: Date.now() - (QUIET_MS + 5000) };
    assert.equal(a._recorderRecentlyActive(), false);
});

test('a Recorder who never broadcast does not', () => {
    // The genuinely recorder-less team. They must keep their fallback — the fallback
    // is what stops the fix becoming the decision-surface deadlock on the writing surface.
    const a = makeApp();
    a._lastDraftData = null;
    assert.equal(a._recorderRecentlyActive(), false);
});

test('a malformed payload does not count as active', () => {
    // Missing or non-numeric updatedAt must not silently read as "present",
    // which would hide the fallback from a team that needs it.
    const a = makeApp();
    for (const bad of [{}, { updatedAt: null }, { updatedAt: 'soon' }, { updatedAt: undefined }]) {
        a._lastDraftData = bad;
        assert.equal(a._recorderRecentlyActive(), false, JSON.stringify(bad));
    }
});

test('clock skew counts as ACTIVE, not as a way in', () => {
    // A future timestamp is nonsense, but the safe reading is "someone is
    // there" — skew must never hand out the writer seat.
    const a = makeApp();
    a._lastDraftData = { updatedAt: Date.now() + 60000 };
    assert.equal(a._recorderRecentlyActive(), true);
});

test('the boundary is the stated grace window', () => {
    const a = makeApp();
    a._lastDraftData = { updatedAt: Date.now() - (QUIET_MS - 3000) };
    assert.equal(a._recorderRecentlyActive(), true, 'just inside must be active');
    a._lastDraftData = { updatedAt: Date.now() - (QUIET_MS + 3000) };
    assert.equal(a._recorderRecentlyActive(), false, 'just outside must not be');
});

// ---------------------------------------------------------------------------
// What the student actually sees.
// ---------------------------------------------------------------------------

test('the takeover link is HIDDEN while the Recorder is typing', () => {
    // The finding, as the student experiences it.
    const b = btn();
    const a = makeApp({ button: b });
    a._lastDraftData = { updatedAt: Date.now() };
    a._syncWritingUnlockVisibility();
    assert.equal(b.style.display, 'none');
});

test('it comes BACK when the Recorder goes quiet', () => {
    // Otherwise the fix would trade one deadlock for another on the writing surface.
    const b = btn();
    const a = makeApp({ button: b });
    a._lastDraftData = { updatedAt: Date.now() };
    a._syncWritingUnlockVisibility();
    assert.equal(b.style.display, 'none');
    a._lastDraftData = { updatedAt: Date.now() - (QUIET_MS + 5000) };
    a._syncWritingUnlockVisibility();
    assert.equal(b.style.display, '', 'a stranded team must get its fallback back');
});

test('a recorder-less team sees it from the start', () => {
    const b = btn();
    const a = makeApp({ button: b });
    a._lastDraftData = null;
    a._syncWritingUnlockVisibility();
    assert.equal(b.style.display, '');
});

test('no button on screen is not an error', () => {
    // The sync runs on every broadcast, including on surfaces where the
    // banner is not rendered (the Recorder's own device).
    const a = makeApp({ button: null });
    a._lastDraftData = { updatedAt: Date.now() };
    assert.doesNotThrow(() => a._syncWritingUnlockVisibility());
});

// ---------------------------------------------------------------------------
// Wiring.
// ---------------------------------------------------------------------------

test('the button carries the id the sync targets', () => {
    // A renamed id would leave the sync a silent no-op and the link always
    // visible — the original bug, with tests still passing.
    assert.match(code(APP), /id="writing-unlock-btn"/);
    assert.match(code(member('_syncWritingUnlockVisibility()')),
        /getElementById\('writing-unlock-btn'\)/);
});

test('visibility is synced when the banner is built', () => {
    const at = code(APP).indexOf('id="writing-unlock-btn"');
    const near = code(APP).slice(at, at + 900);
    assert.match(near, /this\._syncWritingUnlockVisibility\(\)/);
});

test('and again on every broadcast', () => {
    // The broadcasts are the clock; without the re-sync the link never updates
    // after first render.
    const at = code(APP).indexOf('this._lastDraftData = data || null;');
    assert.notEqual(at, -1);
    assert.match(code(APP).slice(at, at + 260), /_syncWritingUnlockVisibility\(\)/);
});

test('the takeover itself still works when offered', () => {
    // The row narrows WHEN the fallback appears. It must not remove it.
    const u = code(member('_unlockWriting()'));
    assert.match(u, /this\._writerUnlocked = true;/);
    assert.match(u, /_applyWritingRoleGate\(\)/);
    assert.match(u, /writing_recorder_gate_unlocked/, 'the research event must survive');
});

test('the gate is keyed on presence, NOT on a claimed role', () => {
    // Keying on "a Recorder is claimed" is the mistake: it strands a
    // team whose Recorder is absent. Pin the distinction.
    const p = code(member('_recorderRecentlyActive()'));
    assert.ok(!/recorderClaimed|hasRecorder|=== 'recorder'/.test(p),
        'presence, not enrolment');
    assert.match(p, /_lastDraftData/);
});

test('the class reference in the predicate resolves', () => {
    // It reads MARSVETApp.RECORDER_QUIET_MS. A wrong class name parses fine
    // and throws only when a student is standing there — which is exactly
    // what happened while the fix was being written.
    const p = code(member('_recorderRecentlyActive()'));
    const m = p.match(/([A-Za-z_$][\w$]*)\.RECORDER_QUIET_MS/);
    assert.ok(m, 'the constant must be referenced by class name');
    assert.match(APP, new RegExp('class ' + m[1] + '\\b'), m[1] + ' is not the class name');
});
