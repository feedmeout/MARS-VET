/**
 * Three teacher surfaces, three different answers to the same
 * question. Fixed together because the bug in each is the other's mirror.
 *
 * hub.html failed CLOSED. Its teachers-doc read sat inside a try whose
 * catch redirected to the login page, so an activated teacher opening the hub
 * on flaky school Wi-Fi — the hub requests IndexedDB persistence through
 * analytics/firebase-service.js but cannot rely on it taking, so the read can
 * simply reject offline — was ejected to login and told to re-activate
 * an account that was already activated. Mid-lesson, when they most need the
 * orchestration view, and it only self-healed on a manual reload because
 * onAuthStateChanged does not re-fire.
 *
 * Every sibling already failed OPEN on the identical read:
 * analytics/teacher-dashboard.html reveals in its catch, index.html's student
 * gate has a fail-open budget, teacher-login treats a failed read as data={}.
 * The hub was the outlier.
 *
 * Teacher-dashboard/dashboard.js failed OPEN too far. Its gate rejected
 * only `!user || user.isAnonymous`; the teachers doc was read solely to
 * resolve isAdmin and never to require activation. So an unapproved teacher —
 * or any signed-in STUDENT account — opening the URL directly got the full
 * live orchestration UI: Start/Lock session, Send Hint, interventions. Every
 * one of those writes is gated to activated teachers by firestore.rules, so
 * they all failed silently: a stranded dashboard that looked functional and
 * did nothing, with no gate to explain why.
 *
 * The principle both now follow: a SUCCESSFUL read is a definitive answer and
 * is enforced; a FAILED read is ambiguous and reveals, because firestore.rules
 * is the boundary that actually holds and locking out a real teacher during a
 * lesson costs more than showing a page whose every action is denied.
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
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const ANALYTICS = read('ar-app/analytics/teacher-dashboard.html');

// Code only — both fixes quote the old gates in their comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ── The hub gate ───────────────────────────────────────────────────────

/**
 * The hub's decision block, lifted and executed. `result` is the redirect
 * target when it bounced, or 'continue' on the activated happy path.
 */
function hubGate({ readFails = false, doc = null } = {}) {
    const start = HUB.indexOf('let doc = null;');
    assert.notEqual(start, -1, 'the split read must still exist');
    const end = HUB.indexOf('// User is activated teacher - show the page', start);
    assert.notEqual(end, -1);
    // The slice stops inside the second try (the happy path continues past
    // it), so close it. Rethrowing keeps the semantics honest: nothing in the
    // extracted region throws, and if that changes the test should fail loudly
    // rather than swallow it.
    const body = HUB.slice(start, end) + '\n} catch (e) { throw e; }\n';
    assert.ok(body.length > 400, 'the extracted gate must not be truncated');

    const out = { redirected: false, revealed: false, scope: null, teacher: null };
    const win = {
        // The gates now use location.replace() so a bounced teacher's
        // Back button does not land them back on the page that bounced them.
        // Both forms record the same destination here: the harness is about
        // WHERE the gate sends people, and the push-vs-replace distinction has
        // its own coverage in navigation-dead-ends.test.mjs.
        location: {
            set href(v) { out.redirected = v; },
            get href() { return out.redirected; },
            replace(v) { out.redirected = v; },
        },
        get MARSVET_TEACHER_SCOPE() { return out.scope; },
        set MARSVET_TEACHER_SCOPE(v) { out.scope = v; },
        get currentTeacher() { return out.teacher; },
        set currentTeacher(v) { out.teacher = v; },
    };
    const ctx = {
        db: { collection: () => ({ doc: () => ({ get: async () => {
            if (readFails) throw new Error('offline');
            return doc;
        } }) }) },
        user: { uid: 'teacher-1' },
        document: { documentElement: { style: { set visibility(v) { out.revealed = v === 'visible'; } } } },
        console: { warn() {}, error() {} },
        window: win,
        displayTeacherInfo: undefined,
    };
    // eslint-disable-next-line no-new-func
    const fn = new Function('db', 'user', 'document', 'console', 'window', 'displayTeacherInfo',
        `return (async function () { ${body} return 'continue'; })();`);
    return fn(ctx.db, ctx.user, ctx.document, ctx.console, ctx.window, ctx.displayTeacherInfo)
        // The redirect TARGET, not just the fact of one — a gate that bounced
        // to the wrong page would otherwise pass.
        .then((r) => ({ ...out, result: out.redirected || r }));
}

const teacherDoc = (data) => ({ exists: true, data: () => data });
const noDoc = { exists: false, data: () => ({}) };

test('a network blip no longer ejects an activated teacher', async () => {
    // The finding.
    const r = await hubGate({ readFails: true });
    assert.equal(r.redirected, false, 'they must stay on the hub');
    assert.equal(r.revealed, true);
});

test('the degraded reveal still publishes a scope', async () => {
    // attention-queue.js waits on MARSVET_TEACHER_SCOPE before attaching its
    // listeners; without it the page renders with no attention queue at all.
    const r = await hubGate({ readFails: true });
    assert.deepEqual(r.scope, { uid: 'teacher-1', isAdmin: false });
    assert.deepEqual(r.teacher, { uid: 'teacher-1', isAdmin: false });
});

test('a degraded reveal assumes NON-admin', async () => {
    // The least privilege we can assume when we could not read the doc.
    const r = await hubGate({ readFails: true });
    assert.equal(r.scope.isAdmin, false);
});

test('a SUCCESSFUL read is still enforced', async () => {
    // Failing open on an error must not become failing open on an answer.
    assert.equal((await hubGate({ doc: noDoc })).result, 'teacher-login.html');
    assert.equal((await hubGate({ doc: teacherDoc({ activated: false }) })).result,
        'teacher-login.html');
});

test('an activated teacher still proceeds normally', async () => {
    const r = await hubGate({ doc: teacherDoc({ activated: true }) });
    assert.equal(r.redirected, false);
    assert.equal(r.result, 'continue');
});

test('post-auth setup failures no longer eject a confirmed teacher', () => {
    // Class hydration, the dual-role check and admin stamping all run AFTER
    // activation is confirmed. A failure there is not an auth failure, and
    // redirecting over one was the same defect in a second place.
    const body = code(HUB);
    const at = body.indexOf("console.error('[hub] post-auth setup failed:'");
    assert.notEqual(at, -1, 'the post-auth catch must exist');
    const fn = body.slice(at, at + 300);
    assert.ok(!/teacher-login\.html/.test(fn), 'it must not redirect');
    assert.match(fn, /visibility = 'visible'/, 'and must leave them on the page');
});

test('the old blanket redirect is gone', () => {
    const body = code(HUB);
    assert.ok(!/console\.error\('Auth check error:', error\);\s*window\.location\.href = 'teacher-login\.html';/.test(body),
        'the catch-everything redirect must not survive');
});

test('the sibling that was already right is unchanged', () => {
    // analytics/teacher-dashboard.html has revealed in its catch all along —
    // it is the reference, not a casualty.
    assert.match(ANALYTICS, /\.catch\(function \(\) \{ reveal\(\); \}\)/);
});

// ── The orchestration dashboard gate ───────────────────────────────────

/**
 * The dashboard's scope block, lifted and executed. Reports 'redirect' or the
 * resolved scope.
 */
function dashGate({ readFails = false, doc = null } = {}) {
    const start = DASH.indexOf('const tDoc = await this.db.collection(\'teachers\').doc(user.uid).get();');
    assert.notEqual(start, -1, 'the teachers read must still exist');
    const end = DASH.indexOf('window.MARSVET_TEACHER_SCOPE = this.teacherScope;', start);
    assert.notEqual(end, -1);
    // Include the enclosing try/catch by walking back to it.
    const tryAt = DASH.lastIndexOf('try {', start);
    const body = DASH.slice(tryAt, end);
    assert.ok(body.length > 400, 'the extracted gate must not be truncated');

    let redirected = false;
    const self = {
        db: { collection: () => ({ doc: () => ({ get: async () => {
            if (readFails) throw new Error('offline');
            return doc;
        } }) }) },
        teacherScope: null,
    };
    const win = { location: {
        set href(v) { redirected = v; },
        get href() { return redirected; },
        replace(v) { redirected = v; },
    } };
    // eslint-disable-next-line no-new-func
    const fn = new Function('user', 'window', 'console',
        `return (async function () { ${body} return 'continue'; }).bind(this)();`);
    return fn.call(self, { uid: 'u1' }, win, { warn() {}, error() {} })
        .then((r) => ({ result: redirected || r, scope: self.teacherScope }));
}

test('an unapproved teacher is now bounced', async () => {
    // The finding: they used to get the full orchestration UI whose every
    // write then failed silently against firestore.rules.
    const r = await dashGate({ doc: teacherDoc({ activated: false }) });
    assert.equal(r.result, '../teacher-login.html');
});

test('a signed-in STUDENT account is bounced too', async () => {
    // A student has no teachers doc. A successful read that finds none is a
    // definitive "not a teacher" — the same thing hub.html's `!doc.exists ||`
    // has always said.
    assert.equal((await dashGate({ doc: noDoc })).result, '../teacher-login.html');
});

test('the OLD gate admitted both — demonstrated', () => {
    const user = { uid: 'u1', isAnonymous: false };
    let rejected = false;
    if (!user || user.isAnonymous) rejected = true;   // the entire old check
    assert.equal(rejected, false, 'activation was never consulted');
});

test('an activated teacher still gets in, with the right scope', async () => {
    const r = await dashGate({ doc: teacherDoc({ activated: true }) });
    assert.equal(r.result, 'continue');
    assert.deepEqual(r.scope, { uid: 'u1', isAdmin: false });
});

test('an admin gets in even without activated, and is scoped as admin', async () => {
    // Matches analytics/teacher-dashboard.html: `activated === true || isAdmin === true`.
    const r = await dashGate({ doc: teacherDoc({ isAdmin: true }) });
    assert.equal(r.result, 'continue');
    assert.equal(r.scope.isAdmin, true);
});

test('a FAILED read reveals rather than bouncing — same rule as the sign-in gate', async () => {
    const r = await dashGate({ readFails: true });
    assert.equal(r.result, 'continue');
    assert.deepEqual(r.scope, { uid: 'u1', isAdmin: false });
});

test('all three surfaces now ask the same question', () => {
    // The point of doing them together. If one drifts again, the test fails.
    assert.match(code(HUB), /!doc\.exists \|\| doc\.data\(\)\.activated !== true/);
    assert.match(code(DASH), /tData\.activated !== true && tData\.isAdmin !== true/);
    assert.match(ANALYTICS, /t\.activated === true \|\| t\.isAdmin === true/);
});

test('and all three fail OPEN on a read error', () => {
    assert.match(code(HUB), /readFailed = true;/);
    assert.match(code(DASH), /Could not resolve teacher status, assuming non-admin/);
    assert.match(ANALYTICS, /\.catch\(function \(\) \{ reveal\(\); \}\)/);
});
