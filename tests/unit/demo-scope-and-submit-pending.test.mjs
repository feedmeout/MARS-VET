/**
 * Two defects found while chasing a report of "the demo does nothing".
 *
 * 1. THE DEMO READ NOTHING BACK, FOREVER.
 *    The demonstration environment runs both roles on one stand-in account
 *    (js/demo-mode.js: FAKE_USER is uid 'fake-teacher-uid', isAnonymous:false)
 *    and seeds /teachers/fake-teacher-uid so the hub's auth gate passes.
 *    resolveTeacherScope() asks exactly that: non-anonymous AND has a teachers
 *    doc. So a demo STUDENT resolved a TEACHER scope, and every read went out
 *    as `where('teacherUid','==','fake-teacher-uid')` — while the demo's own
 *    writes stamp teacherUid:null, because _activeClassTeacherUid() reads
 *    'marsvet-active-class-session', a key only a real class join writes and
 *    a sandbox never does. Reads and writes disagreed on every record: a
 *    document written one moment was invisible the next, so the demo progress
 *    page and the demo teacher hub stayed empty no matter what the visitor did.
 *
 * 2. A STUCK "PENDING" FLAG KILLED SUBMIT FOR THE REST OF THE LESSON.
 *    showWritingTask's reset block exists to hand the button back on a new
 *    location. It cleared dataset.submitted and carried a comment asserting
 *    that dataset.pending was "cleared the same way everywhere else in this
 *    file" — but it never cleared it here, and here is the place that matters.
 *    dataset.pending is set while a submission awaits its confirmation
 *    listener and cleared in only two spots; if neither runs (an offline
 *    submit whose confirmation never arrives, a tab closed mid-flight) the
 *    flag survives into the next location, where the arming guard reads
 *    `!btn.dataset.pending` and refuses to re-enable the button — Submit is
 *    dead for the rest of the lesson, on a screen the student can still type
 *    into, with nothing in the console.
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
const FS_SRC = read('ar-app/analytics/firebase-service.js');
const APP_SRC = read('ar-app/app.js');

/** Brace-match a method out of the source, skipping strings AND comments. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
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
 * The real resolveTeacherScope, on an object standing in for the service, with
 * a controllable sessionStorage. Returns whatever the method returns.
 */
async function resolveScope({ demo, teacherDocExists = true, isAnonymous = false }) {
    const body = lift(FS_SRC, 'async resolveTeacherScope()');
    const store = demo ? { 'marsvet-demo-mode': '1' } : {};
    const sessionStorage = { getItem: (k) => (k in store ? store[k] : null) };
    const service = {
        db: {
            collection: () => ({
                doc: () => ({
                    get: async () => ({
                        exists: teacherDocExists,
                        data: () => ({ isAdmin: false }),
                    }),
                }),
            }),
        },
        auth: { currentUser: { uid: 'fake-teacher-uid', isAnonymous } },
        _authReady: Promise.resolve(),
        _teacherScopePromise: null,
    };
    // eslint-disable-next-line no-new-func
    const install = new Function('sessionStorage', 'console', `return ({ ${body} });`);
    const holder = install(sessionStorage, console);
    return holder.resolveTeacherScope.call(service);
}

test('a DEMO visitor resolves NO teacher scope, so demo reads are not filtered', async () => {
    // The finding: with a scope, every read filtered on a teacherUid the
    // demo's own writes never stamp, and the demo showed an empty world.
    assert.equal(await resolveScope({ demo: true }), null);
});

test('a real signed-in teacher still resolves their scope', async () => {
    // The guard must not disarm per-teacher isolation for real accounts —
    // that scope is what keeps one teacher out of another teacher's data.
    const scope = await resolveScope({ demo: false });
    assert.deepEqual(scope, { uid: 'fake-teacher-uid', isAdmin: false });
});

test('a real anonymous student still resolves no scope', async () => {
    assert.equal(await resolveScope({ demo: false, isAnonymous: true }), null);
});

test('a real signed-in non-teacher still resolves no scope', async () => {
    assert.equal(await resolveScope({ demo: false, teacherDocExists: false }), null);
});

test('the demo check cannot be defeated by a missing sessionStorage', async () => {
    // Privacy modes throw on sessionStorage access; the guard must fall
    // through to the normal path rather than taking the page down.
    const body = lift(FS_SRC, 'async resolveTeacherScope()');
    const hostile = { getItem: () => { throw new Error('SecurityError'); } };
    const service = {
        db: { collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => ({ isAdmin: false }) }) }) }) },
        auth: { currentUser: { uid: 'u1', isAnonymous: false } },
        _authReady: Promise.resolve(),
        _teacherScopePromise: null,
    };
    // eslint-disable-next-line no-new-func
    const holder = new Function('sessionStorage', 'console', `return ({ ${body} });`)(hostile, console);
    assert.deepEqual(await holder.resolveTeacherScope.call(service), { uid: 'u1', isAdmin: false });
});

// ── The submit button's pending flag ────────────────────────────────────────

/** The reset block inside showWritingTask that hands the button back. */
function resetBlock() {
    const at = APP_SRC.indexOf("const submitBtnReset = document.getElementById('submit-btn');");
    assert.notEqual(at, -1, 'the submit-button reset must still exist in showWritingTask');
    return APP_SRC.slice(at, APP_SRC.indexOf('\n        }', at));
}

test('re-opening the writing screen clears BOTH submit flags', () => {
    // The finding. Clearing only `submitted` left `pending` to poison every
    // later location.
    const block = resetBlock();
    assert.match(block, /dataset\.submitted\s*=\s*''/, 'submitted must still be cleared');
    assert.match(block, /dataset\.pending\s*=\s*''/, 'pending must be cleared here too');
});

test('the arming guard still refuses on a pending flag — the reason clearing it matters', () => {
    // The guard and the clear are a pair: the guard below is what turns a stale
    // `pending` into a permanently dead button, so it is pinned alongside the clear.
    assert.match(APP_SRC, /!btn\.dataset\.pending\s*&&\s*!btn\.dataset\.submitted/,
        'the re-arm guard must still consult dataset.pending');
});

test('both flags are cleared with the empty string, never the string "false"', () => {
    // The original bug in the family: dataset.x = 'false' is TRUTHY, so a
    // guard written as !dataset.x can never fire.
    const block = resetBlock();
    assert.doesNotMatch(block, /dataset\.(submitted|pending)\s*=\s*'false'/,
        "'false' is truthy — it would re-create the dead-button bug");
});
