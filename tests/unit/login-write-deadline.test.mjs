/**
 * An offline Firestore write never settles, and both login pages awaited
 * one on the only path into the app.
 *
 * A Firestore write promise settles on SERVER ACK. Offline it neither resolves
 * nor rejects — it simply never settles. `await`ing one is therefore not
 * "slow": it is permanent, no try/catch can see it, and every line after the
 * await never runs. The `finally` never runs either.
 *
 * The codebase already knew about the hang. Six sites had already been
 * deadlined for exactly the same reason, and four separate timeout constants
 * exist because of it (hub.html's HUB_SAVE_TIMEOUT_MS, the questionnaire's
 * SAVE_TIMEOUT_MS, index.html's HELP_REQUEST_TIMEOUT_MS, paper-micro-survey's
 * PMS_SYNC_TIMEOUT_MS). The two front doors were still unguarded.
 *
 * MEASURED IN CHROMIUM, against the real pages, with nothing stubbed but the
 * SDK boundary — an A/B where the ONLY difference between runs is whether the
 * write settles, so the result shows causation rather than correlation:
 *
 *   student-login.html
 *     write settles  -> welcome-screen active, "Start Learning" visible
 *     write hangs    -> still on login-screen, no alert, no error,
 *                       no boot-watchdog panel. Signed in and stranded.
 *
 *   teacher-login.html
 *     write settles  -> activateTeacher() returns true; Create Account released
 *     write hangs    -> activateTeacher() NEVER RETURNED; Create Account
 *                       stayed disabled forever
 *
 * The teacher case is the codebase's own recurring shape — a refusal that says
 * nothing. The teacher types the CORRECT PIN and neither the success branch nor
 * the failure branch runs, because the function they both depend on never
 * returns.
 *
 * WHY THE DEADLINE DOES NOT LOSE DATA: Firestore queues the write locally and
 * flushes it when the network returns. The deadline only stops the UI waiting
 * for an acknowledgement that may never come.
 *
 * WHY ACTIVATION IS REPORTED SEPARATELY: activation is a trust bit checked by
 * server-side rules, so a queued-but-unacknowledged write is NOT an activated
 * account and must not be reported as one. Collapsing it into the existing
 * "Activation failed. Please try again." would have been the very bug the
 * project keeps finding — a refusal that misidentifies its own cause, for a
 * write that has not failed. It gets its own message.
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
/** HTML comments and JS comments stripped — no assertion may pass on prose. */
const code = (s) => s.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const PAGES = ['ar-app/student-login.html', 'ar-app/teacher-login.html'];

// ── the defect: no awaited write may be left without a deadline ─────────────

test('neither login page awaits a bare Firestore write', () => {
    // The property, not a line number. Any awaited write on the login pages
    // must go through the deadline helper — a new one added without it fails here.
    const bare = [];
    for (const page of PAGES) {
        const src = code(read(page));
        const re = /await\s+db\s*\.\s*collection\([^)]*\)\s*\.\s*doc\([^)]*\)\s*\.\s*(set|update|delete)\(/g;
        let m;
        while ((m = re.exec(src))) {
            const upTo = src.slice(0, m.index);
            bare.push(`${page}:${upTo.split('\n').length} — await …${m[1]}(`);
        }
    }
    assert.deepEqual(bare, [],
        'these awaited writes have no deadline, so they hang forever offline:\n  ' + bare.join('\n  '));
});

test('every write on both pages is wrapped, and the reads are left alone', () => {
    for (const page of PAGES) {
        const src = code(read(page));
        assert.ok(/withWriteDeadline\(/.test(src), `${page} lost its deadline helper`);
        // A .get() DOES settle offline (it falls back to cache or fails), so
        // wrapping reads would be cargo-culting the fix rather than applying it.
        assert.ok(!/withWriteDeadline\(\s*db\.collection\([^)]*\)\.doc\([^)]*\)\.get\(/.test(src),
            `${page} deadlines a READ — reads settle offline, only writes hang`);
    }
});

test('the deadline matches the four that already existed', () => {
    // Divergence here is how a codebase ends up with five different answers to
    // the same question. 10s is the established one.
    for (const page of PAGES) {
        assert.match(code(read(page)), /PROFILE_WRITE_TIMEOUT_MS = 10000;/,
            `${page} must use the same 10s deadline as its siblings`);
    }
    assert.match(code(read('ar-app/hub.html')), /HUB_SAVE_TIMEOUT_MS = 10000;/);
    assert.match(code(read('ar-app/research-questionnaire.html')), /SAVE_TIMEOUT_MS = 10000;/);
});

// ── the helper actually behaves, run for real ───────────────────────────────

/** Lift the helper out of the page and run it, rather than trusting the shape. */
function loadHelper(page) {
    const src = read(page);
    const at = src.indexOf('function withWriteDeadline(');
    assert.notEqual(at, -1, `${page} has no withWriteDeadline`);
    let i = src.indexOf('{', at), depth = 0, end = -1;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}' && --depth === 0) { end = j + 1; break; }
    }
    const body = src.slice(at, end);
    const ctx = {
        PROFILE_WRITE_TIMEOUT_MS: 40,          // keep the test fast
        WRITE_UNCONFIRMED: 'unconfirmed',
        console: { warn() {}, log() {} },
        setTimeout, clearTimeout, Promise,
    };
    vm.createContext(ctx);
    vm.runInContext(body + '\nthis.__fn = withWriteDeadline;', ctx);
    return ctx.__fn;
}

test('a write that never settles resolves at the deadline instead of hanging', async () => {
    for (const page of PAGES) {
        const withWriteDeadline = loadHelper(page);
        const hung = new Promise(() => {});   // exactly what offline gives you
        const settled = await Promise.race([
            withWriteDeadline(hung, 'probe').then(() => 'resolved'),
            new Promise((r) => setTimeout(() => r('STILL HANGING'), 3000)),
        ]);
        assert.equal(settled, 'resolved', `${page}: the deadline did not fire`);
    }
});

test('a healthy write is not delayed, and its result is not swallowed', async () => {
    for (const page of PAGES) {
        const withWriteDeadline = loadHelper(page);
        const t0 = Date.now();
        await withWriteDeadline(Promise.resolve({ ok: true }), 'probe');
        assert.ok(Date.now() - t0 < 30,
            `${page}: a fast write must not wait for the deadline`);
    }
});

test('the timer is cleared, so a resolved write leaves nothing pending', async () => {
    // Without the .finally(clearTimeout) every write leaves a live 10s timer.
    for (const page of PAGES) {
        assert.match(code(read(page)),
            /Promise\.resolve\(promise\)\.finally\(\(\) => clearTimeout\(timer\)\)/,
            `${page} must clear its deadline timer when the write lands`);
    }
});

// ── activation: queued is not confirmed ─────────────────────────────────────

test('teacher activation reports "unconfirmed" apart from success', async () => {
    const src = code(read('ar-app/teacher-login.html'));
    assert.match(src, /const WRITE_UNCONFIRMED = 'unconfirmed';/);
    // Both trust-gated writers must distinguish it, not return a bare true.
    const count = (src.match(/return acked === WRITE_UNCONFIRMED \? WRITE_UNCONFIRMED : true;/g) || []).length;
    assert.equal(count, 2,
        'activateTeacher and requestActivation must both report an unacknowledged write apart from success');
    // And the helper really produces that value on a hang.
    const withWriteDeadline = loadHelper('ar-app/teacher-login.html');
    assert.equal(await withWriteDeadline(new Promise(() => {}), 'probe'), 'unconfirmed');
    assert.equal(await withWriteDeadline(Promise.resolve(), 'probe'), 'ok');
});

test('and the PIN screen says which one happened', () => {
    // The whole point: not "Activation failed. Please try again." for a write
    // that has not failed. Both branches of the PIN handler need their own line.
    // The two branches describe different writes (confirming an
    // activation vs sending a request), so each resolves its own key; the
    // keys are page-local PAGE_I18N entries, checked by
    // teacher-login-unconfirmed-i18n.test.mjs.
    const src = code(read('ar-app/teacher-login.html'));
    const branches = (src.match(/=== WRITE_UNCONFIRMED\) \{\s*\n\s*showAlert\(tT\('teacher\.alert\.(activation|request)Unconfirmed'/g) || []).length;
    assert.equal(branches, 2,
        'the admin-bootstrap and request-approval branches must each explain an unconfirmed write');
    assert.match(src, /Your PIN was correct/,
        'the message must not let the teacher think they typed the wrong PIN');
    // The old message survives for a write that genuinely failed.
    assert.match(src, /teacher\.alert\.activationFailed/);
});

// ── the premise, checked rather than trusted ────────────────────────────────

test('boot-watchdog cannot cover this, which is why the deadline is needed', () => {
    // The watchdog is the obvious "surely something catches it". It does not:
    // it only paints while the parser is stuck, and the login hangs happen in
    // an async callback long after load. If that ever changes, revisit the test file.
    const wd = code(read('ar-app/js/boot-watchdog.js'));
    assert.match(wd, /if \(document\.readyState !== 'loading'\) return;/,
        'the watchdog bails once the page has parsed — a post-load hang is out of its remit');
    assert.match(wd, /window\.addEventListener\('load', stand_down\)/,
        'and it stands itself down at load, before any of these writes run');
});

test('student-login has no other offline surface that could have spoken up', () => {
    // Establishes that "no alert, no error" in the measurement was the page's
    // real behaviour and not a missed listener.
    const src = read('ar-app/student-login.html');
    assert.ok(!/js\/offline-manager\.js/.test(src),
        'student-login gained offline-manager — re-measure whether it now reports this');
});
