/**
 * The hub's first-sign-in migration writes stalled the whole auth gate.
 *
 * Inside the activated-teacher branch of hub.html's auth gate two Firestore
 * writes were `await`ed with no deadline: the legacy settings/classes →
 * teacherClasses/{uid} migration, and the legacy conditionAssignments →
 * teacherConditions/{uid} migration. OPERATIONS.md is explicit — "An offline
 * Firestore write never settles. Any write that gates UI must be raced against
 * a timeout" — and a `.catch` cannot help, because a promise that never settles
 * never rejects either.
 *
 * Everything after those awaits gates the page: the `finally` that sets
 * `window.__mcConditionsHydrated` (team-manager-ui.js keeps the Teams condition
 * picker disabled on "Loading condition…" until it is true, and a locked
 * picker is how createTeams mints condition:null teams — the wrong-arm defect
 * three earlier fixes exist to prevent), the admin verdict and `marsvet-admin`,
 * `MARSVET_TEACHER_SCOPE` (attention-queue.js waits on it before attaching its
 * listeners, so the rail never mounted), the post-auth session recovery and
 * `displayTeacherInfo()` (which reveals the Admin tab).
 *
 * OBSERVED by slicing the `auth.onAuthStateChanged(async (user) => {…})`
 * callback out of hub.html and running it in node:vm with teachers/T1
 * activated, no teacherClasses/T1, one legacy class in settings/classes, and a
 * teacherClasses.set() that never settles: after 2 s the page was visible but
 * `__mcConditionsHydrated`, `MARSVET_TEACHER_SCOPE`, `currentTeacher.isAdmin`
 * and `marsvet-admin` were all unset, and nothing had been logged.
 *
 * FIXED: the gate now carries its own `gateWriteWithTimeout` — a mirror of the
 * TEACHER CONTROLS script's hubWithTimeout/HUB_SAVE_TIMEOUT_MS, which the gate's
 * earlier script cannot rely on being parsed yet — and both migration writes
 * go through it. On timeout it RESOLVES with a console warning: the write
 * stays queued in the SDK. The classes migration re-runs on the next sign-in,
 * since the per-teacher doc still does not exist; the pin migration does NOT
 * (its result is merged into localStorage on the same sign-in and the
 * legacy read is gated on an empty local map), so the cloud copy of the pins
 * depends on the queued write flushing. gate-migration-rerun-comment
 * demonstrates both and pins the helper's comment to that.
 *
 * DELIBERATELY NOT CHANGED: a REJECTED classes write still propagates to the
 * hydration catch exactly as before (case 4 pins it), so the fix touches
 * nothing but the never-settling case. The deadline is the same 10 s figure
 * as HUB_SAVE_TIMEOUT_MS (case 3) — a slow-but-working school connection must
 * not be treated as offline. The harness compresses the timer, not the code.
 *
 * Fails against the unmodified tree: 4 of 5.
 * (Cases 1, 2, 3 and 5. Case 4 is the preservation check and passes either
 *  way.)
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

/** The gate-local deadline helper, if the tree has one (post-fix). */
function gateHelper() {
    const at = HUB.indexOf('function gateWriteWithTimeout(');
    if (at === -1) return '';
    const start = HUB.lastIndexOf('const GATE_WRITE_TIMEOUT_MS', at);
    const { close } = braced(HUB, at);
    return HUB.slice(start, close + 1);
}

/**
 * Run the real callback against a fake Firestore. Timers are compressed so a
 * 10 s deadline elapses in tens of milliseconds; the ms each timer asked for
 * is recorded so the deadline itself can be asserted.
 */
async function runGate({ docs, neverSettle, reject = [], localPins = null, waitMs = 1500 }) {
    const store = new Map([['marsvet-classes', '[]']]);
    if (localPins) store.set('marsvet-condition-assignments', JSON.stringify(localPins));
    const log = [];
    const writes = [];
    const timerMs = [];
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
                        if (reject.includes(path)) return Promise.reject(new Error('permission-denied'));
                        docs[path] = v;
                        return Promise.resolve();
                    },
                    update: async () => {},
                };
            },
        }),
    };
    const window = {
        location: { replace: (u) => log.push('replace ' + u) },
        addEventListener: () => {},
    };
    const document = { documentElement: { style: { visibility: 'hidden' } } };
    const ctx = {
        db, window, document,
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
        setTimeout: (fn, ms) => { timerMs.push(ms); return setTimeout(fn, Math.min(ms, 30)); },
        clearTimeout,
        JSON, Array, Object, Date, Promise, Set, String,
    };
    vm.createContext(ctx);
    const fn = vm.runInContext(gateHelper() + '\n(async function (user) {' + callbackBody() + '\n})', ctx);
    const done = fn({ uid: 'T1', email: 'teacher@example.org', emailVerified: false })
        .then(() => 'settled', (e) => 'threw ' + e.message);
    const outcome = await Promise.race([done, new Promise((r) => setTimeout(() => r('stalled'), waitMs))]);
    return { outcome, log, writes, timerMs, store, window, document };
}

const ACTIVATED = { 'teachers/T1': { activated: true } };

test('case 1: a never-settling classes migration write no longer holds the gate', async () => {
    const r = await runGate({
        docs: { ...ACTIVATED, 'settings/classes': { classes: [{ name: 'Legacy A' }] } },
        neverSettle: ['teacherClasses/T1'],
    });
    assert.ok(r.writes.includes('teacherClasses/T1'), 'the migration write must still be attempted');
    assert.equal(r.outcome, 'settled', 'the callback must run to completion');
    assert.equal(r.window.__mcConditionsHydrated, true,
        'the Teams condition picker must be released — a locked picker mints condition:null teams');
    // Compared field-wise: the object was made in the vm realm, whose Object
    // prototype is not the test realm's, and deepStrictEqual checks prototypes.
    assert.deepEqual(JSON.parse(JSON.stringify(r.window.MARSVET_TEACHER_SCOPE)), { uid: 'T1', isAdmin: false },
        'attention-queue.js waits on the scope before mounting the rail');
    assert.equal(r.window.currentTeacher.isAdmin, false, 'the admin verdict must be reached');
    assert.equal(r.store.get('marsvet-admin'), '0', 'and persisted for the LA dashboard');
    assert.ok(r.log.some((l) => /WARN .*did not settle/.test(l)),
        'the console must say why the page took 10 s to come alive');
});

test('case 2: a never-settling condition-pin migration write no longer holds the gate', async () => {
    // First-run pin migration: no per-teacher pins doc, no local pins, a
    // legacy global map holding a pin for a class the signed-in teacher owns.
    const r = await runGate({
        docs: {
            ...ACTIVATED,
            'teacherClasses/T1': { classes: [{ name: 'A1' }] },
            // Pins carry assignedBy; the migration takes only the signed-in teacher's.
            'settings/conditionAssignments': { assignments: {
                A1: { condition: 'AR_ASYM', assignedBy: 'teacher@example.org' },
                B2: { condition: 'AR_SYM', assignedBy: 'other@example.org' },
            } },
        },
        neverSettle: ['teacherConditions/T1'],
    });
    assert.ok(r.writes.includes('teacherConditions/T1'), 'the pin migration write must still be attempted');
    assert.equal(r.outcome, 'settled');
    assert.equal(r.window.__mcConditionsHydrated, true);
    assert.deepEqual(JSON.parse(JSON.stringify(r.window.MARSVET_TEACHER_SCOPE)), { uid: 'T1', isAdmin: false });
    // The pin itself was hydrated locally before the write, and only the signed-in
    // teacher's class came across — unchanged by the fix.
    assert.deepEqual(JSON.parse(r.store.get('marsvet-condition-assignments')),
        { A1: { condition: 'AR_ASYM', assignedBy: 'teacher@example.org' } });
});

test('case 3: the deadline is the hub\'s 10 s save timeout, not something shorter', async () => {
    // A slow-but-working school connection must not be reported as offline —
    // the figure is HUB_SAVE_TIMEOUT_MS's, deliberately.
    const m = HUB.match(/const HUB_SAVE_TIMEOUT_MS = (\d+);/);
    assert.ok(m, 'HUB_SAVE_TIMEOUT_MS must still exist in the TEACHER CONTROLS script');
    const r = await runGate({
        docs: { ...ACTIVATED, 'settings/classes': { classes: [{ name: 'Legacy A' }] } },
        neverSettle: ['teacherClasses/T1'],
    });
    assert.ok(r.timerMs.includes(Number(m[1])),
        'the migration write must be raced against a ' + m[1] + ' ms deadline; timers seen: ' + r.timerMs.join(','));
});

test('case 4: a REJECTED classes write still reaches the hydration catch (preserved)', async () => {
    // The fix bounds the never-settling case only. A rejection propagates
    // exactly as before: logged by the hydration catch, page still revealed,
    // latch still set in the finally.
    const r = await runGate({
        docs: { ...ACTIVATED, 'settings/classes': { classes: [{ name: 'Legacy A' }] } },
        neverSettle: [],
        reject: ['teacherClasses/T1'],
    });
    assert.equal(r.outcome, 'settled');
    assert.ok(r.log.some((l) => /Class hydration from Firestore failed/.test(l)),
        'the rejection must still surface in the hydration catch');
    assert.equal(r.document.documentElement.style.visibility, 'visible');
    assert.equal(r.window.__mcConditionsHydrated, true);
});

test('case 5: no migration write in the gate is awaited unbounded', () => {
    const body = callbackBody();
    const unbounded = [...body.matchAll(/await\s+db\.collection\([^\n]*\)\.set\(/g)];
    assert.deepEqual(unbounded.map((m) => m[0]), [],
        'every awaited set() in the gate must go through gateWriteWithTimeout');
    const bounded = [...body.matchAll(/await gateWriteWithTimeout\(db\.collection\('(teacherClasses|teacherConditions)'\)/g)]
        .map((m) => m[1]);
    assert.deepEqual(bounded.sort(), ['teacherClasses', 'teacherConditions'],
        'both migration writes must be raced against the deadline');
});
