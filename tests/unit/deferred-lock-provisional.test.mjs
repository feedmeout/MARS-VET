/**
 * The questionnaire's deferred wave lock skipped exactly the students
 * who had submitted offline.
 *
 * AUTO_ID deliberately accepts a device-provisional id
 * (/^S\d{3}(-[a-z0-9]{4,})?$/), and submitQuestionnaire stamps
 * `doc.studentId = AUTO_ID` at submit time, so a response queued while the
 * central reservation was unreachable carries e.g. 'S001-ab12'.
 * PseudonymisedIds._adoptReservedStudentId later rewrites
 * 'marsvet-participant-id' to the final 'S017' and forward-maps the
 * provisional in the pseudonym map — but touches neither the questionnaire
 * queue nor doneMap. On the next load AUTO_ID is 'S017'; flushQueue sends
 * the doc, and then `doc.studentId === AUTO_ID` is false, so markDone never
 * runs. The wave that had just been filed stayed unlocked, and a student
 * who returned to it minted a second row (the id carries Date.now()) for one
 * participant at one timepoint — the duplicate two earlier fixes exist to prevent.
 *
 * Observed by lifting withTimeout/saveDoc/consentWithdrawn/flushQueue the
 * way questionnaire-save-status does, seeding the queue with a provisional
 * doc and AUTO_ID 'S017': queue drained, markDone calls [].
 *
 * Fixed inside flushQueue: "mine" is also true when the pseudonym map's
 * translate() forward-maps the doc's id to AUTO_ID. A final id translates to
 * itself, so a classmate's response on a shared kiosk still locks nothing,
 * and with no PseudonymisedIds on the page the check is simply the old
 * exact match.
 *
 * DELIBERATELY NOT DONE: rewriting the queued doc's studentId to the final
 * id. The row is joinable as written (the export accepts provisionals and
 * the mapping records provisional → final); only the lock was lost.
 *
 * Fails against the unmodified tree: 1 of 5
 * (cases 2-5 pin the guards the fix must not loosen)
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'research-questionnaire.html'), 'utf8');

function extractFunction(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — renamed?`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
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
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

/**
 * The real flushQueue over a queue of one doc, with the server accepting
 * everything. `pseudo` is the PseudonymisedIds the page would see (or
 * nothing, for a page without the module).
 */
async function flush({ doc, autoId, pseudo }) {
    const marks = [];
    let renders = 0;
    const ctx = vm.createContext({
        console: { log() {}, warn() {} },
        localStorage: {
            _v: JSON.stringify([doc]),
            getItem(k) { return k === 'marsvet_questionnaire_queue' ? this._v : null; },
            setItem(k, v) { this._v = v; },
        },
        firebase: { firestore: () => ({ collection: () => ({ doc: () => ({ set: () => Promise.resolve() }) }) }) },
        dbReady: true,
        AUTO_ID: autoId,
        markDone: (w) => marks.push(w),
        formUntouched: () => true,
        renderForm: () => { renders++; },
        Promise, Error, JSON, Array, Object, String, Date, Math, setTimeout, clearTimeout,
    });
    if (pseudo !== undefined) ctx.window = { PseudonymisedIds: pseudo };
    vm.runInContext(`const QUEUE_KEY = 'marsvet_questionnaire_queue';`, ctx);
    vm.runInContext(SRC.match(/const SAVE_TIMEOUT_MS = \d+;/)[0], ctx);
    for (const sig of ['function withTimeout(promise, ms)', 'async function saveDoc(doc)',
                       'function consentWithdrawn()', 'async function flushQueue()']) {
        vm.runInContext(extractFunction(SRC, sig), ctx);
    }
    await ctx.flushQueue();
    return { marks, renders, left: JSON.parse(ctx.localStorage._v).length };
}

/** What the map looks like after the upgrade: provisional → final. */
const upgraded = { translate: (id) => (id === 'S001-ab12' ? 'S017' : id) };
const provisionalDoc = { id: 'q_T1_S001-ab12_1', timepoint: 'T1', studentId: 'S001-ab12' };

test('case 1: a wave queued under the provisional id locks once it lands', async () => {
    const r = await flush({ doc: provisionalDoc, autoId: 'S017', pseudo: upgraded });
    assert.equal(r.left, 0, 'the response was sent');
    assert.deepEqual(r.marks, ['T1'], 'and the wave it filed must lock, or it is offered again');
    assert.equal(r.renders, 1, 'and the form re-renders so it stops offering itself');
});

test('case 2: an exact match still locks', async () => {
    const r = await flush({ doc: { id: 'q_T2_S042_1', timepoint: 'T2', studentId: 'S042' }, autoId: 'S042', pseudo: upgraded });
    assert.deepEqual(r.marks, ['T2']);
});

test('case 3: a classmate\'s response on a shared kiosk still locks nothing', async () => {
    const r = await flush({ doc: { id: 'q_T2_S099_1', timepoint: 'T2', studentId: 'S099' }, autoId: 'S042', pseudo: upgraded });
    assert.deepEqual(r.marks, [], 'a final id translates to itself, never to this student');
});

test('case 4: a provisional that maps to someone ELSE does not lock either', async () => {
    const other = { translate: (id) => (id === 'S001-ab12' ? 'S099' : id) };
    const r = await flush({ doc: provisionalDoc, autoId: 'S017', pseudo: other });
    assert.deepEqual(r.marks, []);
});

test('case 5: no pseudonym module, no window — the exact match is all there is', async () => {
    // A throwing translate must not re-queue a response the server took.
    const hostile = { translate: () => { throw new Error('storage unavailable'); } };
    const a = await flush({ doc: provisionalDoc, autoId: 'S017', pseudo: hostile });
    assert.deepEqual(a.marks, []);
    assert.equal(a.left, 0, 'the sent response must not be re-queued by a bookkeeping throw');
    const b = await flush({ doc: provisionalDoc, autoId: 'S017' });
    assert.deepEqual(b.marks, []);
    assert.equal(b.left, 0);
});
