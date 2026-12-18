/**
 * The Recorder's seat replaces the old Recorder gate hatch, and its two failure
 * directions stay pinned.
 *
 * The old hatch ("No Recorder in your team? Submit the answer yourself.") opened at the wrong moments
 * in both directions, because the writer and the reader used different document ids
 * ({teamId}_w{week} against {teamId}_wpending when the class week was unconfirmed) and hiding the
 * hatch did not arm its reveal. It, its reveal and the claim lookup are gone (seam RECORDER-SEAT). Who
 * sends is decided by the Recorder's seat (js/recorder-seat.js) from the scenario's check-in record,
 * not from role claims, so the two document ids cannot disagree about anything that matters, and the
 * two directions are pinned on the seat:
 *
 *   Too early: never inside the grace window, measured on the server's clock from the Recorder's last
 *   check-in at any station, or from the scenario's first check-in when the Recorder never came,
 *   however often the others check in; the rules refuse an early seat by request.time; and a takeover
 *   that is due is not real on any device until the heir has written it.
 *
 *   Too late: a team whose Recorder is away gets its sender without anyone tapping anything.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const DS = read('ar-app/js/decision-system.js');
const SEAT = read('ar-app/js/recorder-seat.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

/** decide(), with the grace window the real DecisionSystem declares. */
function decide() {
    const m = /RECORDER_QUIET_MS\(\)\s*\{\s*return\s+([^;]+);/.exec(DS);
    assert.ok(m, 'RECORDER_QUIET_MS must still be declared');
    const ctx = { DecisionSystem: { RECORDER_QUIET_MS: Function('return ' + m[1])() } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SEAT, ctx);
    return { decide: ctx.MARSVET_RecorderSeat.decide, quiet: ctx.DecisionSystem.RECORDER_QUIET_MS };
}
const s = (n) => n * 1000;

// ── never too early ────────────────────────────────────────────────────────

test('inside the grace window the Recorder keeps the seat, however quiet at the keys', () => {
    const { decide: d, quiet } = decide();
    assert.equal(d({ firstAt: 0, beats: { recorder: 0 } }, 0, quiet - 1).holder, 'recorder');
    assert.equal(d({ firstAt: 0, beats: { recorder: 0 } }, 0, quiet - 1).reason, 'present');
    // One check-in later, from any station, the Recorder is still there.
    assert.equal(d({ firstAt: 0, beats: { recorder: s(30), critic: s(100) } }, 3, s(100)).reason, 'present');
});

test('a Recorder who has not arrived yet has the same window, from the scenario\'s first check-in, whoever else checks in', () => {
    const { decide: d, quiet } = decide();
    const r = d({ firstAt: 0, beats: { critic: quiet - 2, navigator: quiet - 1 } }, 0, quiet - 1);
    assert.deepEqual([r.holder, r.reason], ['recorder', 'grace']);
});

test('the clock is the server\'s, never the device\'s', () => {
    const src = code(SEAT);
    const body = src.slice(src.indexOf('function decide('), src.indexOf('function heirOf('));
    assert.ok(!/Date\.now\(\)/.test(body), 'decide() compares server times only');
    // The device's sense of "now" is the record's newest server time plus the
    // time since it arrived, on the page's own monotonic clock.
    assert.match(src, /return c\.anchor\.server \+ \(clock\(\) - c\.anchor\.local\);/);
    // The rules make every check-in the server's time and refuse an early seat.
    const rules = read('firestore.rules');
    assert.match(rules, /\(!\('recorder' in changed\) \|\| beats\.recorder == request\.time\)/);
    assert.match(rules, /request\.time > beats\.recorder \+ duration\.value\(90, 's'\)/);
    assert.match(rules, /request\.time > before\.firstAt \+ duration\.value\(90, 's'\)/);
});

test('a takeover that is due is not real on any device until the heir has written it', () => {
    const b = code(SEAT);
    assert.match(b, /publish\(d\.reason === 'seated' \? \{ holder: d\.holder, reason: 'seated' \} : \{ holder: 'recorder', reason: d\.reason \}\);/);
    // Written once, in a transaction that decides again on the server's record.
    assert.match(b, /store\.runTransaction\(function \(tx\) \{/);
    assert.match(b, /if \(!data \|\| now\.reason !== 'due'\) return null;/);
});

test('role claims decide nothing any more', () => {
    // The claims documents ({teamId}_w{week} / _wpending) were where the two
    // ids disagreed; neither the gate nor the seat reads them now.
    // Rewritten on purpose (Codex QA on cbcdaba): the decision page reads the
    // claim record for one thing only, to stop a page whose role moved to
    // another tab or a teammate (_roleClaimRef, with every id the device
    // knows the student by), never to decide who may submit.
    const ds = code(DS);
    const at = ds.indexOf('static _roleClaimRef(db) {');
    const own = ds.slice(at, ds.indexOf('\n    }\n', at));
    assert.ok(at > 0 && /roleRotationHistory/.test(own));
    assert.ok(!/roleRotationHistory|_wpending|_recorderClaimed/.test(ds.replace(own, '')), 'decision-system.js, outside _roleClaimRef');
    const gate = ds.slice(ds.indexOf('_canSubmit() {'), ds.indexOf('\n    }\n', ds.indexOf('_canSubmit() {')));
    assert.ok(!/_roleClaimRef|_roleMovedAway|roleRotationHistory/.test(gate), 'the gate');
    assert.ok(!/roleRotationHistory|_wpending/.test(code(SEAT)), 'recorder-seat.js');
});

// ── never too late ─────────────────────────────────────────────────────────

test('once the window has passed the seat falls due, and a teammate takes it: the last stand-in, else the Critic, the Narrator, the Navigator', () => {
    const { decide: d, quiet } = decide();
    const late = quiet + 1;
    const silent = d({ firstAt: 0, beats: { recorder: 0, critic: late, narrator: late } }, 0, late);
    assert.deepEqual([silent.reason, silent.why], ['due', 'silent']);
    const absent = d({ firstAt: 0, beats: { critic: late, narrator: late, navigator: late } }, 0, late);
    assert.deepEqual([absent.reason, absent.why], ['due', 'absent']);
    const ctx = { DecisionSystem: { RECORDER_QUIET_MS: quiet } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SEAT, ctx);
    const S = ctx.MARSVET_RecorderSeat;
    assert.deepEqual(['critic', 'narrator', 'navigator'].map((h) => S.heirDelay(h, {})), [0, s(15), s(30)]);
    assert.equal(S.heirDelay('navigator', { seats: { 0: { role: 'navigator' } }, newSeat: '0' }), 0);
    assert.equal(S.heirOf(['recorder', 'critic']), null, 'never the Recorder\'s own phone');
});
