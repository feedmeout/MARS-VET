/**
 * A student's "Need help?" on dropped wifi is never met with silence.
 *
 * `studentRequestHelp` writes help-requests with a deadline, not a bare
 * `.add(doc)`. A Firestore write promise settles on SERVER ACK, so offline it never
 * settles at all: with persistence on (firebase-config.js enablePersistence) the
 * write parks in IndexedDB and its promise stays pending, and neither the "Teacher
 * notified" branch nor the "Send failed" branch would run. Driving the real button
 * on the real page, offline:
 *                            without bound   with bound
 *   messages shown           0 in 20s        1 at 10.06s
 *   what it says             (nothing)       saved, not yet sent, ask in person
 *   online path              "Teacher notified", 1 doc in Firestore (unchanged)
 * A student on school wifi that has dropped would otherwise type a note, press OK,
 * and get no confirmation, no error, and no hint that their teacher had not been
 * told; "Need help?" is the one control a stuck student reaches for.
 *
 * The `if (!db)` guard above it does not cover this: it catches an SDK that never
 * loaded, and the case here is an SDK that loaded and has no network. A TIMEOUT IS
 * NOT A FAILURE, so the message is not "Send failed": persistence means the write
 * really will go out when the connection returns. What is untrue is that the
 * teacher has been alerted, and a student who is stuck right now needs that part.
 * The `.catch` still says "Send failed" for a real rejection (a rules denial),
 * which deserves the different sentence.
 *
 * The same trap is documented at five other write sites (data-erasure.js's header
 * carries the list: app.js OFFLINE_SUBMIT_TIMEOUT_MS, research-questionnaire's
 * withTimeout, hub.html HUB_SAVE_TIMEOUT_MS, the paper survey's _withTimeout, and
 * data-erasure itself); the help path is the sixth.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const IDX = read('ar-app/index.html');

/** studentRequestHelp's body, brace-matched from its assignment. */
function handler() {
    const sig = 'window.studentRequestHelp = async function () {';
    const at = IDX.indexOf(sig);
    assert.notEqual(at, -1, 'studentRequestHelp moved — re-point this test');
    let i = at + sig.length - 1;
    while (IDX[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < IDX.length; j++) {
        if (IDX[j] === '{') depth++;
        else if (IDX[j] === '}') { depth--; if (depth === 0) return IDX.slice(at, j + 1); }
    }
    throw new Error('unbalanced');
}

/** Strip comments — the prose here describes the bug in its own words. */
function code(s) {
    return s.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

test('the help-request write is deadlined', () => {
    const fn = code(handler());
    assert.match(fn, /var HELP_REQUEST_TIMEOUT_MS = 10000;/,
        'the deadline is gone — offline this write never settles');
    assert.match(fn, /Promise\.race\(\[/,
        'the write must race the deadline');
    assert.match(fn, /db\.collection\('help-requests'\)\.add\(doc\)/,
        'the write itself must still be there');
});

test('the deadline matches the other user-facing writes', () => {
    // Five other sites use the same budget for the same reason. A help
    // request that waits longer than a questionnaire submission would be an
    // odd thing to have decided.
    assert.match(hubSource(), /HUB_SAVE_TIMEOUT_MS = 10000;/);
    assert.match(read('ar-app/research-questionnaire.html'), /SAVE_TIMEOUT_MS = 10000;/);
    assert.match(read('ar-app/components/paper-micro-survey.js'), /PMS_SYNC_TIMEOUT_MS = 10000;/);
});

test('the timer is cleared on both settle paths', () => {
    // A pending 10s timer that fires after a successful write would reject an
    // already-resolved race — harmless — but it also keeps the page alive and
    // is exactly the leak the other sites' .finally() avoids.
    const fn = code(handler());
    assert.equal((fn.match(/clearTimeout\(_helpTimer\)/g) || []).length, 2,
        'clear the timer on resolve AND on reject');
});

test('a timeout is reported as queued, not as a failure', () => {
    const fn = code(handler());
    assert.match(fn, /e\.__helpQueued = true;/,
        'the timeout must be distinguishable from a real rejection');
    assert.match(fn, /if \(err && err\.__helpQueued\) \{/,
        'the catch must branch on it');
    // Both languages, and both must carry the two things that are true:
    // it is saved, and the teacher has NOT been alerted.
    const at = fn.indexOf('__helpQueued) {');
    const branch = fn.slice(at, at + 900);
    assert.match(branch, /not been alerted yet/, 'the English must say the teacher does not know');
    assert.match(branch, /ask them in person/, 'and what to do instead');
    assert.match(branch, /δεν έχει ειδοποιηθεί ακόμη/, 'the Greek must say the same');
    assert.match(branch, /από κοντά/, 'and the same instruction');
    assert.match(branch, /return;/, 'the queued branch must not fall through to "Send failed"');
});

test('a real rejection still says Send failed', () => {
    // A rules denial is a genuine failure and must not be dressed up as a
    // queued write that will arrive later.
    const fn = code(handler());
    const at = fn.indexOf('__helpQueued) {');
    assert.notEqual(at, -1);
    assert.match(fn.slice(at), /Send failed/,
        'the honest failure message is gone');
});

test('the success path is untouched', () => {
    // The bound must be invisible when the network is fine. The two success
    // branches (with and without a live class session) are unchanged.
    const fn = code(handler());
    assert.match(fn, /if \(ctx\.classCode\) \{/,
        'the live-session distinction is gone');
    assert.match(fn, /Teacher notified/);
    assert.match(fn, /only alerted during a live class session/,
        'the no-live-session honesty is gone');
});

test('persistence really is on, which is what makes "queued" true', () => {
    // If persistence were ever disabled, an offline write would live only in
    // a volatile in-memory queue and a reload would discard it — at which
    // point "will be sent when the connection comes back" becomes a lie and
    // the message has to change with it.
    assert.match(read('ar-app/firebase-config.js'), /enablePersistence/,
        'persistence is off — the queued-write message is no longer true');
});

// The request carried the phone's own time, so a phone with a wrong clock made
// the teacher read "3 hours ago". Fails against the unmodified tree.
test('the request is stamped by the server, not by the phone', async () => {
    const sent = [], stamp = { server: 'time' };
    const window = {};
    const run = new Function('window', 'firebase', 'getLang', 'getContext', 'getDb', 'mvPrompt', 'mvToast', 'mvAlert', handler());
    run(window, { firestore: { FieldValue: { serverTimestamp: () => stamp } } }, () => 'en',
        () => ({ teamId: 'team_1', classCode: 'MARS-TEST', studentId: 'S001' }),
        () => ({ collection: (name) => ({ add: (d) => { sent.push([name, d]); return Promise.resolve(); } }) }),
        async () => 'Which valve?', () => {}, () => {});
    await window.studentRequestHelp();
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], 'help-requests');
    assert.equal(sent[0][1].createdAt, stamp);
});
