/**
 * gateWriteWithTimeout's comment said a timed-out migration "re-runs
 * on the next sign-in"; the condition-pin migration does not.
 *
 * The fix bounded the hub gate's two first-sign-in migration writes and
 * justified resolving on timeout with: "the write stays queued in the SDK
 * and the migration re-runs on the next sign-in". True of the classes write
 * — the per-teacher doc is still absent, so the else branch re-sets it.
 * False of the teacherConditions write: after the timeout the hydrated pins
 * are merged into localStorage['marsvet-condition-assignments'] on the same
 * sign-in, so next time `localEmpty` is false, the `if (!hydrated &&
 * localEmpty)` guard skips the legacy read, and no second write is
 * attempted. The only thing that can land the doc is the queued write
 * flushing. Not a regression — pre-fix the page hung — but a comment
 * describing behaviour the code does not have, on the safety-relevant
 * decision the next reader will consult.
 *
 * OBSERVED by running the real onAuthStateChanged callback twice against
 * one shared localStorage store with a never-settling teacherConditions
 * write: sign-in 1 wrote teacherConditions/T1 and merged the pins locally;
 * sign-in 2 wrote nothing. The same probe on the classes path wrote
 * teacherClasses/T1 both times.
 *
 * FIXED: the helper's comment (and the r43 test header) now say which
 * migration re-runs and which does not, and why. No behaviour change: the
 * local merge on timeout is what keeps the pins usable on the teacher's device.
 *
 * Fails against the unmodified tree: 1 of 3.
 * (Case 3. Cases 1 and 2 are the premise, demonstrated on the real code.)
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
const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

/** Brace-match a block starting at the first `{` at or after `from`. */
function braced(src, from) {
    const open = src.indexOf('{', from);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
            depth--;
            if (depth === 0) return { open, close: i };
        }
    }
    throw new Error('unbalanced braces');
}

/** The auth callback body, as it ships. */
function callbackBody() {
    const sig = 'auth.onAuthStateChanged(async (user) => {';
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, 'the auth gate callback must still exist');
    const { open, close } = braced(HUB, at + sig.length - 1);
    return HUB.slice(open + 1, close);
}

/** The gate-local deadline helper with the comment above it. */
function gateHelperWithComment() {
    const at = HUB.indexOf('function gateWriteWithTimeout(');
    assert.notEqual(at, -1, 'gateWriteWithTimeout must still exist');
    const start = HUB.lastIndexOf('const GATE_WRITE_TIMEOUT_MS', at);
    const { close } = braced(HUB, at);
    const lines = HUB.slice(0, start).split('\n');
    lines.pop();
    const out = [];
    while (lines.length && /^\s*\/\//.test(lines[lines.length - 1])) out.unshift(lines.pop());
    return {
        code: HUB.slice(start, close + 1),
        comment: out.map((l) => l.replace(/^\s*\/\/\s?/, '')).join(' ').replace(/\s+/g, ' '),
    };
}

/**
 * Run the real callback once against a fake Firestore and a localStorage
 * store the caller owns, so two sign-ins can share one device.
 */
async function signIn({ docs, store, neverSettle }) {
    const log = [];
    const writes = [];
    const db = {
        collection: (c) => ({
            doc: (id) => {
                const path = c + '/' + id;
                return {
                    get: async () => {
                        const d = docs[path];
                        return { exists: !!d, data: () => d };
                    },
                    set: (v) => {
                        writes.push(path);
                        if (neverSettle.includes(path)) return new Promise(() => {});
                        docs[path] = v;
                        return Promise.resolve();
                    },
                    update: async () => {},
                };
            },
        }),
    };
    const ctx = {
        db,
        window: { location: { replace: (u) => log.push('replace ' + u) }, addEventListener: () => {} },
        document: { documentElement: { style: { visibility: 'hidden' } } },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        console: {
            log: (...a) => log.push(a.join(' ')),
            warn: (...a) => log.push('WARN ' + a.join(' ')),
            error: (...a) => log.push('ERR ' + a.join(' ')),
        },
        setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 30)),
        clearTimeout,
        JSON, Array, Object, Date, Promise, Set, String,
    };
    vm.createContext(ctx);
    const fn = vm.runInContext(gateHelperWithComment().code + '\n(async function (user) {' + callbackBody() + '\n})', ctx);
    const done = fn({ uid: 'T1', email: 'teacher@example.org', emailVerified: false })
        .then(() => 'settled', (e) => 'threw ' + e.message);
    const outcome = await Promise.race([done, new Promise((r) => setTimeout(() => r('stalled'), 1500))]);
    return { outcome, log, writes };
}

const ACTIVATED = { 'teachers/T1': { activated: true } };

test('case 1 (premise): a timed-out pin migration does NOT re-run on the next sign-in', async () => {
    const store = new Map([['marsvet-classes', '[]']]);
    const docs = {
        ...ACTIVATED,
        'teacherClasses/T1': { classes: [{ name: 'A1' }] },
        'settings/conditionAssignments': { assignments: {
            A1: { condition: 'AR_ASYM', assignedBy: 'teacher@example.org' },
        } },
    };
    const first = await signIn({ docs, store, neverSettle: ['teacherConditions/T1'] });
    assert.equal(first.outcome, 'settled');
    assert.deepEqual(first.writes, ['teacherConditions/T1'], 'sign-in 1 attempts the migration write');
    assert.ok(first.log.some((l) => /WARN .*did not settle/.test(l)));
    assert.deepEqual(JSON.parse(store.get('marsvet-condition-assignments')),
        { A1: { condition: 'AR_ASYM', assignedBy: 'teacher@example.org' } },
        'and the pins are merged locally on the same sign-in');
    assert.ok(!docs['teacherConditions/T1'], 'the per-teacher doc never landed');

    const second = await signIn({ docs, store, neverSettle: ['teacherConditions/T1'] });
    assert.equal(second.outcome, 'settled');
    assert.deepEqual(second.writes, [], 'sign-in 2: the local map is no longer empty, so the legacy path is skipped');
});

test('case 2 (premise): a timed-out classes migration DOES re-run on the next sign-in', async () => {
    const store = new Map([['marsvet-classes', '[]']]);
    const docs = { ...ACTIVATED, 'settings/classes': { classes: [{ name: 'Legacy A' }] } };
    const first = await signIn({ docs, store, neverSettle: ['teacherClasses/T1'] });
    assert.equal(first.outcome, 'settled');
    assert.ok(first.writes.includes('teacherClasses/T1'));
    const second = await signIn({ docs, store, neverSettle: ['teacherClasses/T1'] });
    assert.equal(second.outcome, 'settled');
    assert.ok(second.writes.includes('teacherClasses/T1'), 'the per-teacher doc is still absent, so it is re-set');
});

test('case 3: the helper\'s comment says which migration re-runs and which does not', () => {
    const { comment } = gateHelperWithComment();
    assert.ok(!/the migration re-runs on the next sign-in/.test(comment),
        'a blanket "re-runs on the next sign-in" is false for the pin migration');
    assert.match(comment, /classes migration re-runs on the next sign-in/i);
    assert.match(comment, /pin migration does NOT/i);
    assert.match(comment, /queued write flushing/i, 'what the cloud copy of the pins actually depends on');
});
