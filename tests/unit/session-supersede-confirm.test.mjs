/**
 * Starting a session for one class silently ended another class's.
 *
 * startClassSession enforces a single global slot:
 *
 *     if (currentSession && currentSession.className !== className
 *         && currentSession.state === SESSION_STATES.ACTIVE) {
 *         ...update({ state: ENDED, endedReason: 'superseded-by-other-class' })
 *         mcShowSessionMessage('Ended the previous live session for ' + priorName + '.')
 *     }
 *
 * There was no confirmation. Ending that doc locks the other class's students
 * out IMMEDIATELY — app.js's _lockOutLiveSession fires the moment the doc
 * flips to ended — and the teacher was told only by a transient status message
 * AFTER the fact.
 *
 * A teacher running two sections, or one who simply opened a second class to
 * prepare it and tapped Start, terminated a live lesson mid-task with no
 * warning and no way to resume it from the hub.
 *
 * The single-slot model itself is not the bug and is unchanged: leaving the
 * prior doc ACTIVE would strand a silent orphan that keeps admitting that
 * class's students with no way to stop it. The teacher just gets to decide.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');
const I18N = read('ar-app/js/hub-i18n.js');
const APP = read('ar-app/app.js');

// Code only — the fix quotes the old silent path in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * The real supersede block, lifted and run. Returns whether the prior session
 * was ended and what the teacher was shown.
 */
async function supersede({ confirms, priorClass = 'Β2 Τουρισμός', newClass = 'Β3 Ψύξη' }) {
    const start = HUB.indexOf('            if (currentSession && currentSession.className && currentSession.className !== className');
    assert.notEqual(start, -1, 'the supersede block must still exist');
    // The toast is wrapped in hubT (the harness's hubT stub returns the
    // fallback, so the block still runs verbatim).
    // The block ends at the `}` closing the supersede `if`, which follows the
    // endedPriorMsg status line (the fix put that line inside an if/else).
    const msgAt = HUB.indexOf("hubT('hub.mc.session.endedPriorMsg'", start);
    assert.notEqual(msgAt, -1);
    const closeMarker = '\n            }';
    const end = HUB.indexOf(closeMarker, msgAt);
    assert.notEqual(end, -1);
    const body = HUB.slice(start, end + closeMarker.length) + '\nreturn { completed: true };';
    assert.ok(body.length > 900, 'the extracted block must not be truncated');

    const updates = [];
    const messages = [];
    const confirmsAsked = [];
    const db = {
        collection: () => ({
            doc: (id) => ({
                update: async (data) => { updates.push({ id, data }); return true; },
            }),
        }),
    };
    const ctx = {
        currentSession: { className: priorClass, sessionId: 'sess_prior', state: 'active' },
        className: newClass,
        SESSION_STATES: { ACTIVE: 'active', ENDED: 'ended' },
        db,
        sessionAutoLockTimer: null,
        clearTimeout() {},
        mvConfirm: async (msg, opts) => { confirmsAsked.push({ msg, opts }); return confirms; },
        mcShowSessionMessage: (msg, kind) => messages.push({ msg, kind }),
        hubT: (_k, fallback) => fallback,
        Date,
    };
    // The fix bounded the supersede update with hubWithTimeout (an offline update
    // never settles). Pass-through here — the fake update settles at once;
    // start-sweep-bounded.test.mjs runs the real one.
    // eslint-disable-next-line no-new-func
    const fn = new Function('currentSession', 'className', 'SESSION_STATES', 'db',
        'sessionAutoLockTimer', 'clearTimeout', 'mvConfirm', 'mcShowSessionMessage',
        'hubT', 'Date', 'hubWithTimeout', 'HUB_SAVE_TIMEOUT_MS',
        `return (async function () { ${body} })();`);
    const out = await fn(ctx.currentSession, ctx.className, ctx.SESSION_STATES, ctx.db,
        ctx.sessionAutoLockTimer, ctx.clearTimeout, ctx.mvConfirm, ctx.mcShowSessionMessage,
        ctx.hubT, ctx.Date, (p) => p, 10000);
    return { updates, messages, confirmsAsked, reached: !!(out && out.completed) };
}

// ---------------------------------------------------------------------------

test('the teacher is asked before another class is ended', async () => {
    // The finding.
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
    // them out the moment the doc flips. Since the user test of 2 Dec 2026
    // it says so calmly ("locked out straight away, in the middle of
    // whatever they are doing" alarmed every tester); it still says it.
    const r = await supersede({ confirms: true });
    assert.match(r.confirmsAsked[0].msg, /ends that lesson: its students can no longer send work/);
    assert.match(APP, /_lockOutLiveSession/, 'which is a real thing that happens');
});

test('the OLD path ended it with no question — demonstrated', () => {
    // The block as it shipped: an update and a status message, nothing else.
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

test('a session that is not ACTIVE is not gated either', () => {
    // A locked or ended prior session locks nobody out.
    const body = code(HUB);
    assert.match(body, /&& currentSession\.state === SESSION_STATES\.ACTIVE\) \{/);
});

test('the single-slot model is unchanged', () => {
    // Not the bug. Leaving the prior doc ACTIVE would strand a silent orphan
    // that keeps admitting that class's students with no way to stop it.
    const body = code(HUB);
    assert.match(body, /state: SESSION_STATES\.ENDED, endTime: new Date\(\)\.toISOString\(\), endedReason: 'superseded-by-other-class'/);
    assert.match(body, /clearTimeout\(sessionAutoLockTimer\); sessionAutoLockTimer = null;/,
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
