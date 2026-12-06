/**
 * Do Not Track is honoured, and honoured NARROWLY.
 *
 * The judgement encoded here: DNT (and Global Privacy Control) is a request not
 * to be TRACKED, not a request to be locked out of the lesson. Read too widely
 * it would refuse to save what a child just wrote in the name of their privacy,
 * which is an absurd reading of the signal and costs them the lesson.
 *
 * So it suppresses PASSIVE TELEMETRY — the analytics event stream, the session
 * records built from it, and crash reports — and nothing else. The student's own
 * work goes to Firestore through session-lock.js and app.js, which never pass
 * through the gate the fix touches, so honouring DNT costs them nothing they were
 * doing.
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
const CONFIG = read('ar-app/firebase-config.js');
const FS_SRC = read('ar-app/analytics/firebase-service.js');
const ERR = read('ar-app/js/error-reporting.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * The seams an export actually publishes — the shared module, loaded the way
 * a page loads it. The C1 gap is asserted through loadSeams() rather than by grepping
 * a source file, because grepping a source file is what let it sit for weeks in
 * a module nobody loaded.
 */
function loadSeams() {
    const ctx = {};
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/analytics/export-seams.js'), ctx);
    return ctx.MARSVET_exportSeams();
}

/** Load the detector with a supplied navigator/window. */
function detector({ navigator: nav = {}, windowDnt } = {}) {
    const ctx = { window: {}, navigator: nav, console };
    if (windowDnt !== undefined) ctx.window.doNotTrack = windowDnt;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(CONFIG, ctx);
    return ctx.window.MARSVET_doNotTrack;
}

test('C1: the signals that mean "do not track me"', () => {
    const on = [
        [{ doNotTrack: '1' }, 'navigator.doNotTrack = "1"'],
        [{ doNotTrack: 'yes' }, 'navigator.doNotTrack = "yes"'],
        [{ msDoNotTrack: '1' }, 'legacy IE/Edge'],
        [{ globalPrivacyControl: true }, 'Global Privacy Control'],
    ];
    for (const [nav, what] of on) {
        assert.equal(detector({ navigator: nav })(), true, `${what} must be honoured`);
    }
    assert.equal(detector({ navigator: {}, windowDnt: '1' })(), true,
        'window.doNotTrack is where some browsers put it');
});

test('C1: "unspecified" is NOT a request, and must not be read as one', () => {
    // The failure that would matter most. Treating absence or "0" as opt-out
    // silently drops most of the cohort's data and looks like a quiet study
    // rather than a bug.
    for (const nav of [{}, { doNotTrack: '0' }, { doNotTrack: 'unspecified' },
                       { doNotTrack: null }, { globalPrivacyControl: false }]) {
        assert.equal(detector({ navigator: nav })(), false,
            `${JSON.stringify(nav)} is not a request not to be tracked`);
    }
});

test('C1: a detector that throws does not decide the question either way', () => {
    const ctx = {
        window: {},
        get navigator() { throw new Error('blocked by policy'); },
        console,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(CONFIG, ctx);
    assert.equal(ctx.window.MARSVET_doNotTrack(), false);
});

// ─── What it suppresses, and what it must not ────────────────────────────

test('C1: DNT blocks the telemetry writes', () => {
    const body = code(FS_SRC);
    const at = body.indexOf('_isWriteBlocked()');
    assert.notEqual(at, -1);
    const fn = body.slice(at, body.indexOf('\n    }', at));
    assert.match(fn, /window\.MARSVET_doNotTrack && window\.MARSVET_doNotTrack\(\)/,
        'the telemetry gate must consult the signal');
    assert.match(fn, /return true;/);
});

test('C1: the gate it uses covers exactly the passive telemetry', () => {
    // The premise. If _isWriteBlocked ever gated a functional write, honouring
    // DNT there would cost a student their work — so which methods it guards
    // is part of the fix, not an incidental detail.
    const body = code(FS_SRC);
    const guarded = [];
    let from = 0;
    for (;;) {
        const at = body.indexOf('this._isWriteBlocked()', from);
        if (at === -1) break;
        from = at + 1;
        // Walk back to the enclosing method signature.
        const head = body.lastIndexOf('async ', at);
        guarded.push(body.slice(head, body.indexOf('(', head)).replace('async ', '').trim());
    }
    // syncLocalStorageToFirebase is the localStorage replay of the same
    // sessions and events: telemetry too, gated so that nothing is marked as
    // uploaded (and later pruned) while nothing could be uploaded.
    assert.deepEqual(guarded.sort(),
        ['createUserProfile', 'saveEvent', 'saveEventsBatch', 'saveSession',
         'syncLocalStorageToFirebase', 'updateRoleHistory'],
        'the DNT gate must cover exactly these — a functional write here would cost a student their work');
});

test('C1: the student\'s own work does NOT go through that gate', () => {
    // pendingSubmissions / teamDrafts / teamDecisions are written directly
    // against Firestore elsewhere. If they ever moved into FirebaseService,
    // DNT would start refusing to save a child's writing.
    for (const rel of ['ar-app/js/session-lock.js', 'ar-app/app.js']) {
        const src = code(read(rel));
        assert.ok(!/FirebaseService\.(saveSession|saveEvent)\s*\([^)]*pendingSubmission/i.test(src));
    }
    assert.ok(!/pendingSubmissions|teamDrafts|teamDecisions/.test(code(FS_SRC)),
        'firebase-service.js must not be the writer for the student\'s work');
});

test('C1: DNT is re-read, never cached into guestMode', () => {
    // Guest mode is a decision the student made once. DNT is a browser setting
    // they can change mid-session, and caching it would ignore them turning it
    // ON — the direction that matters.
    const body = code(FS_SRC);
    const at = body.indexOf('_isWriteBlocked()');
    const fn = body.slice(at, body.indexOf('\n    }', at));
    const dntAt = fn.indexOf('MARSVET_doNotTrack');
    assert.notEqual(dntAt, -1);
    assert.ok(!/this\.guestMode = true;/.test(fn.slice(dntAt)),
        'the DNT branch must not latch guestMode');
});

test('C1: crash reports are suppressed too, on both paths', () => {
    const body = code(ERR);
    const hits = body.match(/window\.MARSVET_doNotTrack && window\.MARSVET_doNotTrack\(\)/g) || [];
    assert.equal(hits.length, 2, 'both send() and the queue flush must honour it');
});

test('C1: the buffered reports are kept, not dropped', () => {
    // DNT can be turned off again. Discarding what a student already buffered
    // is a decision the signal did not ask for.
    const body = code(ERR);
    const at = body.indexOf('MARSVET_doNotTrack');
    const after = body.slice(at, at + 400);
    assert.ok(!/removeItem\(QUEUE_KEY\)/.test(after),
        'honouring DNT must not delete the local buffer');
});

// ─── The gap is disclosed where an analyst will see it ────────────────────

test('C1: the hole travels with the data', () => {
    // Precedent: the info-sharing dedupe seam lives in the export metadata because a
    // discontinuity recorded only in a repo markdown file is one nobody
    // analysing the CSV will ever see. Same reasoning.
    //
    // THE TEST WAS REWRITTEN, AND THE REASON MATTERS. It used to read
    // `research-data-export.js` and assert `/id: 'C1-DNT'/` was present in the
    // text. It passed for weeks — while NO PAGE LOADED THAT FILE, so the gap
    // reached no analyst at all. Presence in a source file is not reachability;
    // the test now asserts what an export actually carries.
    const seams = read('ar-app/analytics/export-seams.js');
    assert.match(seams, /id: 'C1-DNT'/);
    assert.match(seams, /doesNotAffect: \['pendingSubmissions'/,
        'it must say what is UNaffected too — a DNT student still shows submissions');

    const gap = loadSeams().knownGaps.find((g) => g.id === 'C1-DNT');
    assert.ok(gap, 'the C1 gap must survive into the object an export publishes');
    assert.equal(gap.affects.join(','), 'sessions,events,client_errors,analysis_main');
});

test('C1: the gap is disclosed rather than counted, and says why', () => {
    // Counting suppressed sessions requires the suppressed device to report
    // itself, which is the collection the signal refuses. That reasoning has
    // to survive in the artefact, or someone will "fix" the missing number.
    const gap = loadSeams().knownGaps.find((g) => g.id === 'C1-DNT');
    assert.equal(gap.quantified, false);
    assert.match(gap.whyNotQuantified, /^Counting suppressed sessions would require/);
});

test('C1: the detector ships where every Firebase page already loads it', () => {
    assert.match(code(CONFIG), /window\.MARSVET_doNotTrack = /);
    for (const page of ['ar-app/index.html', 'ar-app/scene-viewer.html', 'ar-app/hub.html']) {
        assert.match(read(page), /<script src="[^"]*firebase-config\.js"><\/script>/,
            `${page} must load firebase-config.js`);
    }
});
