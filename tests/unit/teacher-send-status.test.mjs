/**
 * Teacher message sends reported success they did not have.
 *
 * TWO ROWS, ONE CHOKEPOINT. `sendMessageToGroup` is the only path by which a
 * teacher's words reach a student, and it did the following:
 *
 *     this.db.collection('hints').doc(docId).set({…})
 *         .catch(err => console.warn(…));          // rejection swallowed
 *
 *     this.addActivityItem({ message: `Message sent to ${groupId}…` });
 *
 * The activity item ran UNCONDITIONALLY and SYNCHRONOUSLY — before the write
 * had even been attempted over the network. A teacher watching the feed saw
 * confirmation of a delivery that never happened.
 *
 * That is one finding. The other ("no toast, no disable, no spinner") is the same moment
 * seen from the button: nothing changed when pressed, and the natural response
 * to a control that looks dead is to press it again.
 *
 * Same class as an earlier finding (a message written where no student could read it) and
 * an earlier fix's dead Submit. One branch of sendMessageToGroup already refuses to
 * claim delivery it cannot make — the fix is making the OTHER exit behave like
 * the one that was already right.
 *
 * BROADCAST WAS WORSE. It fired N writes and logged one flat "Broadcast sent
 * to all groups", so a broadcast that reached nobody read identically to one
 * that reached everyone.
 *
 * ENGLISH STRINGS, DELIBERATELY. teacher-dashboard/ has zero i18n wiring and
 * the teacher tier is English-only by decision. Adding Greek
 * here would render nowhere and rebuild the partial-translation blend that
 * decision removed.
 *
 * BEHAVIOURAL: the real send and the real busy-marker run against a stubbed
 * Firestore and DOM, so the assertions are about what the teacher is told.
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

const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const IDX = read('ar-app/teacher-dashboard/index.html');

/** Brace-matched object-literal member. */
function member(sig) {
    const at = DASH.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = DASH.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < DASH.length; i++) {
        const c = DASH[i], next = DASH[i + 1];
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
    return DASH.slice(at, i + 1).trim();
}

/** A dashboard with the real send wired to a controllable Firestore. */
function dash({ writeFails = false, noDb = false, teamId = 'T1' } = {}) {
    const feed = [];
    const db = {
        collection: () => ({
            doc: () => ({
                set: () => (writeFails
                    ? Promise.reject(new Error('permission-denied'))
                    : Promise.resolve()),
            }),
        }),
    };
    // The send now deadlines its write through _withTimeout, so the
    // helper and its budget are lifted alongside it.
    const src = [
        member('sendMessageToGroup(groupId, message, type = \'info\', playSound = false)'),
        member('_withTimeout(promise, ms)'),
    ].join(',\n');
    const C = new Function('console', 'Date_', 'return ({\n'
        + '  db: null, _team: null, WRITE_TIMEOUT_MS: 10000,\n'
        + '  addActivityItem(item) { this.__feed.push(item); },\n'
        + '  _realTeamId() { return this._team; },\n'
        + '  __feed: null,\n'
        + src + '\n})')({ warn: () => {}, log: () => {} }, Date);
    C.__feed = feed;
    C.db = noDb ? null : db;
    C._team = teamId;
    return { d: C, feed };
}

/** The real _beginBusy over a stubbed DOM. */
function busy() {
    const btn = { textContent: 'Send Message', disabled: false, dataset: {} };
    const document_ = { getElementById: (id) => (id === 'b' ? btn : null) };
    const C = new Function('document', 'return ({\n' + member('_beginBusy(buttonId)') + '\n})')(document_);
    return { C, btn };
}

// ---------------------------------------------------------------------------
// The feed tells the truth.
// ---------------------------------------------------------------------------

test('a FAILED write is reported as not delivered', async () => {
    // The finding. The old send logged "Message sent to …" and moved on.
    const { d, feed } = dash({ writeFails: true });
    const ok = await d.sendMessageToGroup('Group A', 'Try harder');
    assert.equal(ok, false);
    assert.equal(feed.length, 1);
    assert.equal(feed[0].type, 'alert');
    assert.match(feed[0].message, /Could not deliver to Group A/);
    // Matched on the SUCCESS phrasing, not on the word "sent": the failure
    // copy legitimately reads "the message was not sent", and a bare /sent/i
    // ban rejected correct copy.
    assert.ok(!/Message sent to/.test(feed[0].message), 'nothing may claim delivery');
});

test('a successful write is still reported as sent', async () => {
    const { d, feed } = dash();
    assert.equal(await d.sendMessageToGroup('Group A', 'Nice work'), true);
    assert.equal(feed.length, 1);
    assert.equal(feed[0].type, 'message');
    assert.match(feed[0].message, /Message sent to Group A/);
});

test('nothing is logged BEFORE the write resolves', async () => {
    // The synchronous half of the bug: the feed used to be written before the
    // network had been touched at all.
    let release;
    const gate = new Promise((r) => { release = r; });
    const feed = [];
    const src = [
        member("sendMessageToGroup(groupId, message, type = 'info', playSound = false)"),
        member('_withTimeout(promise, ms)'),
    ].join(',\n');
    const C = new Function('console', 'return ({\n'
        + '  db: null, _team: "T1", __feed: null, WRITE_TIMEOUT_MS: 10000,\n'
        + '  addActivityItem(i) { this.__feed.push(i); },\n'
        + '  _realTeamId() { return this._team; },\n'
        + src + '\n})')({ warn: () => {} });
    C.__feed = feed;
    C.db = { collection: () => ({ doc: () => ({ set: () => gate }) }) };
    const p = C.sendMessageToGroup('Group A', 'hello');
    await Promise.resolve();
    assert.equal(feed.length, 0, 'the feed must stay silent while the write is in flight');
    release();
    await p;
    assert.equal(feed.length, 1);
});

test('no database means NOT delivered, not "sent"', async () => {
    // The old code fell straight through to the success log when this.db was
    // null — offline dev, or an unconfigured deployment.
    const { d, feed } = dash({ noDb: true });
    assert.equal(await d.sendMessageToGroup('Group A', 'x'), false);
    assert.equal(feed[0].type, 'alert');
    assert.match(feed[0].message, /not connected/);
});

test('the no-recipient branch still refuses, and now returns false', async () => {
    // It already told the truth; what it lacked was a value the caller could
    // read. A bare `return` reads as "not a failure" to an awaiting caller.
    const { d, feed } = dash({ teamId: null });
    assert.equal(await d.sendMessageToGroup('Group A', 'x'), false);
    assert.equal(feed[0].type, 'alert');
    assert.match(feed[0].message, /no team id yet/);
});

test('exactly ONE feed entry per send, whatever happens', async () => {
    // Two entries for one action would make the feed unreadable during a
    // lesson, which is the surface a teacher actually watches.
    for (const opts of [{}, { writeFails: true }, { noDb: true }, { teamId: null }]) {
        const { d, feed } = dash(opts);
        await d.sendMessageToGroup('G', 'm');
        assert.equal(feed.length, 1, JSON.stringify(opts));
    }
});

// ---------------------------------------------------------------------------
// The broadcast, which was worse.
// ---------------------------------------------------------------------------

test('a partial broadcast says how many it reached', () => {
    const src = member('async sendBroadcast()');
    assert.match(src, /const ok = results\.filter\(Boolean\)\.length;/);
    // "teams", the dashboard's word everywhere else (2 Dec user test); the
    // count is still the number the writes reached.
    assert.match(src, /Broadcast reached \$\{ok\} of \$\{teams\(total\)\}/);
});

test('a full broadcast still reads as a success', () => {
    const src = member('async sendBroadcast()');
    assert.match(src, /} else if \(ok === total\) \{/);
    assert.match(src, /Broadcast sent to all \$\{teams\(total\)\}/);
});

test('broadcasting to NO groups is not a success either', () => {
    // Object.keys({}) is empty, so `ok === total` is trivially true — a
    // session with no groups would have logged a clean "sent to all".
    const src = member('async sendBroadcast()');
    const iZero = src.indexOf('if (total === 0)');
    const iAll = src.indexOf('} else if (ok === total)');
    assert.ok(iZero !== -1 && iAll !== -1, 'both branches must exist');
    assert.ok(iZero < iAll, 'the empty case must be tested FIRST');
    assert.match(src, /there are no teams in the session yet/);
});

test('the broadcast awaits every write before reporting', () => {
    const src = member('async sendBroadcast()');
    assert.match(src, /await Promise\.all\(groupIds\.map\(/);
    const iAwait = src.indexOf('await Promise.all');
    const iReport = src.indexOf('const ok = results.filter');
    assert.ok(iAwait < iReport);
});

// ---------------------------------------------------------------------------
// The button.
// ---------------------------------------------------------------------------

test('a send disables its button and says what is happening', () => {
    const { C, btn } = busy();
    const done = C._beginBusy('b');
    assert.equal(btn.disabled, true);
    assert.equal(btn.textContent, 'Sending…');
    done();
    assert.equal(btn.disabled, false);
    assert.equal(btn.textContent, 'Send Message', 'the original label must come back');
});

test('releasing twice does not corrupt the label', () => {
    // A `finally` plus an error path can both release. The second must be a
    // no-op, or it restores a label a later press already changed.
    const { C, btn } = busy();
    const done = C._beginBusy('b');
    done();
    btn.textContent = 'Something Else';
    done();
    assert.equal(btn.textContent, 'Something Else');
});

test('a missing button is tolerated, not thrown on', () => {
    // Called from paths with no control of their own; the caller must never
    // have to guard.
    const { C } = busy();
    assert.doesNotThrow(() => C._beginBusy('nope')());
    assert.doesNotThrow(() => C._beginBusy(null)());
});

test('every send path releases in a finally', () => {
    // A throw mid-send must not strand the control disabled — that turns a
    // failed message into a dead dashboard.
    for (const sig of ['async sendBroadcast()', 'async sendModalGroupMessage()', 'async sendGroupMessage()']) {
        const src = member(sig);
        assert.match(src, /const done = this\._beginBusy\(/, sig);
        assert.match(src, /\} finally \{\s*\n\s*done\(\);\s*\n\s*\}/, sig + ' must release in a finally');
    }
});

test('the three send buttons carry the ids the code looks up', () => {
    // A typo'd id degrades silently to "no feedback at all" — the original bug.
    for (const id of ['group-send-btn', 'broadcast-send-btn', 'modal-group-send-btn']) {
        assert.ok(IDX.includes(`id="${id}"`), id + ' is missing from the markup');
        assert.ok(DASH.includes(`'${id}'`), id + ' is not used by the code');
    }
});

// ---------------------------------------------------------------------------
// The teacher's words are not thrown away on failure.
// ---------------------------------------------------------------------------

test('a failed send KEEPS the typed message', () => {
    // The textarea used to be cleared unconditionally, so a failed write left
    // the teacher with nothing to retry from.
    const src = member('async sendGroupMessage()');
    assert.match(src, /if \(sent\) textarea\.value = '';/);
    assert.ok(!/^\s*textarea\.value = '';/m.test(src), 'no unconditional clear may remain');
});

// ---------------------------------------------------------------------------
// The teacher tier stays English — stated so it is not read as an oversight.
// ---------------------------------------------------------------------------

test('no i18n was added to a surface that has none', () => {
    // teacher-dashboard/ has zero i18n wiring and the teacher tier is
    // English-only by decision. Greek here would render nowhere
    // and rebuild the blend that decision removed.
    assert.ok(!/i18nT\(|hubT\(|tdT\(/.test(DASH),
        'dashboard.js must stay i18n-free until the tier is un-pinned');
});
