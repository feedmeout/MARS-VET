/**
 * The supersede path told the teacher "Ended the previous live
 * session" for an update that never landed.
 *
 * An earlier fix raced the cross-class supersede update in startClassSession against
 * HUB_SAVE_TIMEOUT_MS so an offline Start no longer hangs. On timeout the
 * rejection was swallowed by the enclosing "best effort" catch (and a real
 * rejection by the inner `.catch(() => {})`), and control fell
 * through to the unconditional
 *
 *     mcShowSessionMessage(hubT('hub.mc.session.endedPriorMsg', …), 'info')
 *
 * The ENDED update was merely queued in the SDK — or rejected — so the prior
 * class's doc stayed ACTIVE and its students were NOT locked out, yet the
 * teacher was told they were, in the words the confirm used ("Its
 * students are locked out straight away"). Before that fix the line was
 * unreachable offline (the await never settled), so the timeout created a new reachable
 * state whose copy was never adapted; start-sweep-bounded test 2 pinned
 * the misleading message as "unchanged".
 *
 * OBSERVED by lifting the supersede block with a never-settling update and
 * a short budget: messages = ["Ended the previous live session for B2."],
 * kind 'info'. Same with an update that rejects permission-denied.
 *
 * FIXED: the block tracks whether the bounded update landed (the inner
 * `.catch` is gone so a rejection is seen too) and, when it did not, shows
 * hub.mc.session.endedPriorUnconfirmed as an error — mirroring the
 * startUnconfirmed treatment of the publish below it. The r43 pin is
 * rewritten to the honest copy.
 *
 * DELIBERATELY NOT CHANGED: the flow still goes on to publish the new
 * session (the single-slot model), the settled path shows exactly what
 * it showed before (case 3), and with no cloud configured the local slot is
 * all there is, so that still reads as ended (case 4).
 *
 * Fails against the unmodified tree: 4 of 6.
 * (Cases 1, 2, 5 and 6. Cases 3 and 4 are the preservation checks.)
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

/** A function body, brace-matched from its signature (no regex literals inside). */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

const BUDGET_MS = 60;
// eslint-disable-next-line no-new-func
const hubWithTimeout = new Function('promise', 'ms', body(HUB, 'function hubWithTimeout(promise, ms) {').slice(1, -1));
const never = () => new Promise(() => {});

/** The supersede block, lifted as session-supersede-confirm does. */
function supersedeSource() {
    const start = HUB.indexOf('            if (currentSession && currentSession.className && currentSession.className !== className');
    assert.notEqual(start, -1, 'the supersede block must still exist');
    const msgAt = HUB.indexOf("hubT('hub.mc.session.endedPriorMsg'", start);
    assert.notEqual(msgAt, -1);
    const closeMarker = '\n            }';
    const end = HUB.indexOf(closeMarker, msgAt);
    assert.notEqual(end, -1);
    return HUB.slice(start, end + closeMarker.length);
}

async function supersede({ update, db: dbOverride }) {
    const src = supersedeSource() + '\nreturn { completed: true };';
    const messages = [];
    const db = dbOverride !== undefined ? dbOverride : { collection: () => ({ doc: () => ({ update }) }) };
    // eslint-disable-next-line no-new-func
    const fn = new Function('currentSession', 'className', 'SESSION_STATES', 'db',
        'sessionAutoLockTimer', 'clearTimeout', 'mvConfirm', 'mcShowSessionMessage',
        'hubT', 'Date', 'hubWithTimeout', 'HUB_SAVE_TIMEOUT_MS', 'console',
        `return (async function () { ${src} })();`);
    const out = await Promise.race([
        fn({ className: 'B2', sessionId: 'sess_prior', state: 'active' }, 'B3',
            { ACTIVE: 'active', ENDED: 'ended' }, db, null, () => {}, async () => true,
            (msg, kind) => messages.push({ msg, kind }), (_k, fb) => fb, Date, hubWithTimeout, BUDGET_MS,
            { warn() {}, error() {}, log() {} }),
        new Promise((r) => setTimeout(() => r('hung'), 1500)),
    ]);
    return { out, messages };
}

const ENDED = /Ended the previous live session/;
const UNCONFIRMED = /Could not confirm the previous live session for B2 was ended/;

test('case 1: an update that never settles is NOT reported as "Ended"', async () => {
    const { out, messages } = await supersede({ update: never });
    assert.deepEqual(out, { completed: true }, 'the flow still carries on to the publish');
    assert.ok(!messages.some((m) => ENDED.test(m.msg)), 'the prior doc is still ACTIVE on the server');
    const honest = messages.find((m) => UNCONFIRMED.test(m.msg));
    assert.ok(honest, 'the teacher is told the end was not confirmed');
    assert.equal(honest.kind, 'error', 'an error interrupts — the teacher is about to walk away');
    assert.match(honest.msg, /students may still be able to join and submit/i, 'what the CLASS can do right now');
});

test('case 2: an update that REJECTS is seen too', async () => {
    const { messages } = await supersede({ update: () => Promise.reject(new Error('permission-denied')) });
    assert.ok(!messages.some((m) => ENDED.test(m.msg)));
    assert.ok(messages.some((m) => UNCONFIRMED.test(m.msg) && m.kind === 'error'));
});

test('case 3 (preserved): an update that lands still says "Ended …" as info', async () => {
    const patches = [];
    const { messages } = await supersede({ update: async (p) => { patches.push(p); } });
    assert.equal(patches.length, 1);
    assert.equal(patches[0].endedReason, 'superseded-by-other-class');
    assert.deepEqual(messages.map((m) => [ENDED.test(m.msg), m.kind]), [[true, 'info']]);
});

test('case 4 (preserved): with no cloud configured the local slot is all there is', async () => {
    const { messages } = await supersede({ update: never, db: null });
    assert.deepEqual(messages.map((m) => [ENDED.test(m.msg), m.kind]), [[true, 'info']]);
});

test('case 5: the honest copy is in the shared table, English byte-for-byte, and in Greek', () => {
    const src = supersedeSource();
    const call = /hubT\('hub\.mc\.session\.endedPriorUnconfirmed',\s*'((?:\\.|[^'\\])*)'\)/.exec(src);
    assert.ok(call, 'the unconfirmed message must go through hubT');
    const at = I18N.indexOf("'hub.mc.session.endedPriorUnconfirmed':");
    assert.notEqual(at, -1, 'key must be defined in hub-i18n.js');
    const entry = I18N.slice(at, at + 900);
    const en = /en: '((?:\\.|[^'\\])*)'/.exec(entry);
    assert.ok(en && en[1] === call[1], 'the table\'s English is the call site\'s fallback');
    assert.match(entry, /el: '[^']*[Ͱ-Ͽ]/, 'and it carries Greek');
    assert.match(en[1], /\{name\}/, 'it names the class');
});

test('case 6: the supersede update no longer hides a rejection behind an inner catch', () => {
    const src = supersedeSource();
    const at = src.indexOf("endedReason: 'superseded-by-other-class'");
    assert.notEqual(at, -1);
    const stmt = src.slice(src.lastIndexOf('await hubWithTimeout(', at), src.indexOf(';', at) + 1);
    assert.ok(!/\.catch\(\(\) => \{\}\)/.test(stmt), 'a real rejection must reach the outcome tracking');
    assert.match(stmt, /, HUB_SAVE_TIMEOUT_MS\);/, 'still on the shared budget');
});
