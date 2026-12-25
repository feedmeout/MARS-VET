/**
 * Starting a session for one class asks before it ends another class's.
 *
 * startClassSession ends the prior class in the same batch as the new lesson.
 *
 * Ending that doc locks the other class's students out immediately (app.js's _lockOutLiveSession fires the moment the doc flips
 * to ended), and the hub cannot resume it. So the teacher confirms first, naming the class that will be ended. The single-slot
 * model stays: leaving the prior doc ACTIVE would leave a silent orphan that keeps admitting that class's students with no
 * way to stop it.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, appSource, hubSource } from './source.mjs';
import { startLesson } from './session-start.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const I18N = read('ar-app/js/hub-i18n.js');
const APP = appSource();

// Code only — the fix quotes the old silent path in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * The real supersede block, lifted and run. Returns whether the prior session
 * was ended and what the teacher was shown.
 */
async function supersede({ confirms, priorClass = 'Β2 Τουρισμός', newClass = 'Β3 Ψύξη', prior }) {
    const { p, updates, messages, confirmsAsked, published } = startLesson({ confirms, priorClass, newClass, prior });
    await p;
    return { updates, messages, confirmsAsked, reached: published.length > 0 };
}

// ---------------------------------------------------------------------------

test('the teacher is asked before another class is ended', async () => {
    // Confirmed.
    const r = await supersede({ confirms: true });
    assert.equal(r.confirmsAsked.length, 1, 'exactly one question');
    assert.equal(r.updates.length, 1, 'and then it ends');
    assert.equal(r.updates[0].data.state, 'ended');
    assert.equal(r.updates[0].data.endedReason, 'superseded-by-other-class');
});

test('declining leaves the other class running', async () => {
    const r = await supersede({ confirms: false });
    assert.deepEqual(r.updates, [], 'nothing was ended');
    assert.equal(r.reached, false, 'and the new session does not start either');
});

test('and says so, rather than failing silently', async () => {
    const r = await supersede({ confirms: false });
    assert.equal(r.messages.length, 1);
    assert.match(r.messages[0].msg, /Kept the live session running/);
    assert.match(r.messages[0].msg, /Nothing was started/);
});

test('the question NAMES both classes', async () => {
    // "End the other session?" with no names is unanswerable for a teacher
    // with several classes open.
    const r = await supersede({ confirms: true, priorClass: 'Β2 Τουρισμός', newClass: 'Β3 Ψύξη' });
    const { msg, opts } = r.confirmsAsked[0];
    assert.match(msg, /Β3 Ψύξη/, 'the class they are starting');
    assert.match(msg, /Β2 Τουρισμός/, 'and the one they would end');
    assert.ok(!/\{new\}|\{prior\}/.test(msg), 'placeholders must be substituted');
    assert.equal(opts.danger, true, 'styled as the destructive action it is');
});

test('the question says what happens to the students', async () => {
    // The consequence is not obvious from "end the session": app.js locks
    // them out the moment the doc flips. The question
    // says so calmly ("locked out straight away, in the middle of
    // whatever they are doing" alarmed every tester); it still says it.
    const r = await supersede({ confirms: true });
    assert.match(r.confirmsAsked[0].msg, /ends that lesson: its students can no longer send work/);
    assert.match(APP, /_lockOutLiveSession/, 'which is a real thing that happens');
});

test('the OLD path ended it with no question — demonstrated', () => {
    // The unconfirmed block: an update and a status message, nothing else.
    const body = code(HUB);
    const at = body.indexOf("endedReason: 'superseded-by-other-class'");
    assert.notEqual(at, -1);
    const before = body.slice(body.lastIndexOf('if (currentSession &&', at), at);
    assert.match(before, /mvConfirm/, 'the confirm must come BEFORE the update');
    assert.match(before, /if \(!supersedeOk\) \{/);
    assert.match(before, /return;/, 'and declining must abort, not fall through');
});

test('the same class starting again is NOT gated', async () => {
    // Re-starting your own class is not a cross-class action, and gating it
    // would put a dialog in front of an ordinary restart.
    const body = code(HUB);
    assert.match(body, /currentSession\.className !== className/);
});

// A paused lesson of another class: with the ACTIVE-only gate Start asked
// nothing and left it locked, its phones waiting for an Unlock that no page
// offered any more (FAIL before the fix on the first of the two, PASS after).
const paused = (minutesAgo) => ({ state: 'locked', startTime: new Date(Date.now() - minutesAgo * 60000).toISOString(),
    liveStartTimeMs: Date.now() - minutesAgo * 60000, durationMs: 45 * 60000 });

test('a paused lesson with time left is asked about and ended, like a running one', async () => {
    const no = await supersede({ confirms: false, prior: paused(10) });
    assert.equal(no.confirmsAsked.length, 1);
    assert.equal(no.reached, false);
    const yes = await supersede({ confirms: true, prior: paused(10) });
    assert.deepEqual(yes.updates.map((u) => [u.id, u.data.state]), [['sess_prior', 'ended']]);
    assert.equal(yes.reached, true);
});

test('a lesson that locked at its end is not gated', async () => {
    const r = await supersede({ confirms: true, prior: paused(50) });
    assert.deepEqual([r.confirmsAsked.length, r.updates.length, r.reached], [0, 0, true]);
});

test('the single-slot model is unchanged', () => {
    // Not the bug. Leaving the prior doc ACTIVE would strand a silent orphan
    // that keeps admitting that class's students with no way to stop it.
    const body = code(HUB);
    assert.match(body, /state: SESSION_STATES\.ENDED, endTime: new Date\(\)\.toISOString\(\), endedReason: 'superseded-by-other-class'/);
    assert.match(body, /clearTimeout\(sessionAutoLockTimer\);\s*if \(session.durationMs\)/,
        'and the prior auto-lock still goes with it');
});

test('every string is in the shared table in both languages', () => {
    // A Greek-first teacher has to be able to read the question before
    // answering it — and the supersede question ends a live lesson.
    for (const key of ['hub.mc.session.supersedeTitle', 'hub.mc.session.supersedeMsg',
                       'hub.mc.session.supersedeOk', 'hub.mc.session.supersedeCancelled']) {
        const at = I18N.indexOf("'" + key + "':");
        assert.notEqual(at, -1, key + ' must be defined');
        const entry = I18N.slice(at, at + 400);
        assert.match(entry, /en: '/, key + ' needs English');
        assert.match(entry, /el: '/, key + ' needs Greek — that is the whole point');
    }
});

test('the Greek keeps both placeholders', () => {
    // A translation that drops {prior} produces a question naming only one
    // class, which is the failure the row is about in a new form.
    const at = I18N.indexOf("'hub.mc.session.supersedeMsg':");
    const entry = I18N.slice(at, at + 600);
    const el = entry.slice(entry.indexOf('el:'));
    assert.match(el, /\{new\}/);
    assert.match(el, /\{prior\}/);
});

test('the confirm uses the same helper the rest of the hub does', () => {
    // mvConfirm, awaited, with okText/cancelText — the established shape.
    const body = code(HUB);
    const at = body.indexOf('const supersedeOk = await mvConfirm(');
    assert.notEqual(at, -1);
    const call = body.slice(at, at + 700);
    assert.match(call, /okText: hubT\('hub\.mc\.session\.supersedeOk'/);
    assert.match(call, /cancelText: hubT\('hub\.common\.cancel'/);
});
