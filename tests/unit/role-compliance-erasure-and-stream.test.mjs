/**
 * "Delete my data" is not undone by the next tap on Write, and the role compliance
 * stream is pinned to what the app really logs.
 *
 * ── 1. THE ERASURE IS NOT REVERSIBLE ────────────────────────────────
 *
 * `ConsentManager.revokeConsent(true)` sweeps every `^marsvet` key, which includes
 * `marsvet-role-compliance`, and then tells the student "Your consent has been withdrawn." It deliberately does
 * NOT reload (the message promises the app keeps working), so every module keeps its in-memory copy.
 *
 * RoleCompliance is a singleton object holding `actionLog` in memory. `logAction()` refuses in guest mode, and
 * `setRole()` calls `saveState()`, which writes `actionLog` back to localStorage; app.js's `showWritingTask()`
 * calls `setRole()` on every open of the writing panel. Unguarded, the student withdraws and asks for deletion,
 * is told it is done, taps Write on the next station, and their entire pre-withdrawal action log, original
 * timestamps intact, is written back to the device.
 *
 * It is closed at BOTH ends, because either alone leaves a hole: `saveState()` refuses in guest mode (closing
 * every present and future caller, not just `setRole`), and the withdrawal clears the live in-memory copy (so
 * "delete" actually deletes instead of merely failing to re-persist). The test runs the real module in a VM
 * against a fake localStorage.
 *
 * ── 2. THE STREAM IS WHAT IT SAYS IT IS ─────────────────────────────
 *
 * The module declares expected actions per role and scores role compliance from their weights. The declared set
 * is exactly what the app logs: `type_response`, a recorder action, at the single call site in app.js, logged in
 * `_noteWritingInput()` (the real typing hook, wired to the input listeners) once per writing session, not in
 * `showWritingTask()` when the panel is OPENED, which would credit a Recorder who opened the task, read it and
 * typed nothing.
 *
 * The never-logged declarations are dropped instead of wired up: Navigator/Narrator/Critic process compliance
 * is deliberately not measured in the study, and instrumenting some roles better than others would put a
 * SYSTEMATIC bias into a between-roles comparison, worse for the study than a uniformly empty field (a recorded
 * project decision, docs/OPERATIONS.md). Declared constants that no code logs would be a constant wearing a
 * measure's clothes, the thing the project removed from the progress page for being "worse than no value,
 * because it looks like a measurement". The test file pins the count so the declared set cannot drift from the
 * logged one.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * A brace-matched method body. NOT a fixed byte window: a slice truncates the
 * moment a comment grows inside the method and then fails while the property
 * it guards is still perfectly true. That has bitten the suite twice.
 */
function methodBody(src, opener) {
    const at = src.indexOf(opener);
    assert.notEqual(at, -1, `no longer present: ${opener}`);
    let depth = 0;
    const start = src.indexOf('{', at);
    for (let j = start; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1);
    }
    assert.fail(`unbalanced braces after ${opener}`);
}

const KEY = 'marsvet-role-compliance';

/** The real module, run for real, over a fake localStorage. */
function loadRC() {
    const store = new Map();
    const ctx = {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        document: { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] },
        console: { log() {}, warn() {}, error() {} },
        Date, JSON, Object, Array, String, Number, Math, Promise,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/role-compliance.js'), ctx, { filename: 'role-compliance.js' });
    return { RC: ctx.window.RoleCompliance, store, ctx };
}

// ── 1. the erasure holds ────────────────────────────────────────────────────

test('a full device cannot interrupt the first input before draft autosave', () => {
    const { RC, ctx } = loadRC();
    RC.init('recorder');
    const events = [];
    ctx.window.LA = { isActive: true, logEvent: type => events.push(type) };
    ctx.localStorage.setItem = () => { throw new Error('quota'); };
    assert.equal(RC.setRole('recorder'), true);
    assert.equal(RC.logAction('type_response', { locationIndex: 0 }), true);
    assert.equal(RC.actionLog.length, 1);
    assert.deepEqual(events, ['role_action']);
});

test('a wiped action log is NOT written back by the next setRole()', () => {
    const { RC, store, ctx } = loadRC();
    RC.init('recorder');
    RC.logAction('type_response', { locationIndex: 0 });
    RC.logAction('type_response', { locationIndex: 1 });
    assert.equal(JSON.parse(store.get(KEY)).actionLog.length, 2, 'setup: two actions logged');

    // What revokeConsent's ^marsvet sweep does to the key, followed by the
    // guest flag it sets. The page is NOT reloaded — the module stays live.
    store.delete(KEY);
    ctx.window.ConsentManager = { isGuestMode: () => true };

    // The next tap on Write. app.js:showWritingTask() calls setRole() unconditionally.
    RC.setRole('recorder');
    assert.equal(store.has(KEY), false,
        'the deleted action log came back — a withdrawal the app promised was permanent');
});

test('saveState is the choke point, so no other caller can resurrect it either', () => {
    // Guarding setRole alone would leave the next caller to re-open the hole.
    const { RC, store, ctx } = loadRC();
    RC.init('recorder');
    RC.logAction('type_response', {});
    store.delete(KEY);
    ctx.window.ConsentManager = { isGuestMode: () => true };
    RC.saveState();                       // called directly, bypassing setRole
    assert.equal(store.has(KEY), false, 'saveState must refuse while consent is withdrawn');
    assert.match(code(read('ar-app/js/role-compliance.js')),
        /saveState\(\)\s*\{[\s\S]{0,220}?isGuestMode\(\)/,
        'the guard belongs in saveState, not only in its callers');
});

test('withdrawal also drops the LIVE copy, so "delete" deletes', () => {
    // Refusing to re-persist is not deletion: the log is still in memory, still
    // readable, and one bug away from being written somewhere else.
    const app = code(appSource());
    assert.match(app, /window\.RoleCompliance\.clearState\(\)/,
        'revokeConsent must clear the in-memory action log, not just the stored one');
    const at = app.indexOf('const preserve = new Set([');
    const clearAt = app.indexOf('window.RoleCompliance.clearState()');
    assert.ok(at !== -1 && clearAt !== -1 && clearAt > at,
        'the live copy must be cleared as part of the same withdrawal sweep');

    // And clearState really empties it.
    const { RC } = loadRC();
    RC.init('recorder');
    RC.logAction('type_response', {});
    assert.equal(RC.actionLog.length, 1);
    RC.clearState();
    assert.equal(RC.actionLog.length, 0, 'clearState must empty the in-memory log');
});

test('a consented student is unaffected — normal logging still persists', () => {
    // The fix must not quietly stop collecting from students who DID consent.
    const { RC, store } = loadRC();
    RC.init('recorder');                       // no ConsentManager => not guest
    RC.logAction('type_response', { locationIndex: 0 });
    RC.setRole('recorder');
    assert.ok(store.has(KEY), 'a consented student must still have state persisted');
    assert.equal(JSON.parse(store.get(KEY)).actionLog.length, 1);
});

// ── 2. the stream says what it is ───────────────────────────────────────────

test('type_response is logged when the student TYPES, not when the panel opens', () => {
    const app = code(appSource());

    // It must no longer fire from the panel-open path.
    const openBody = methodBody(app, 'showWritingTask() {');
    assert.ok(!/logAction\('type_response'/.test(openBody),
        'opening the writing panel is not typing — this credited a Recorder who typed nothing');

    // It must fire from the real input hook.
    const inputBody = methodBody(app, '_noteWritingInput() {');
    assert.match(inputBody, /logAction\('type_response'/,
        '_noteWritingInput is the hook the input listeners already call');
    assert.match(inputBody, /_typeResponseLogged/,
        'once per writing session, not once per keystroke');
});

test('the log fires once per writing session, not on every keystroke', () => {
    const app = code(appSource());
    // The flag must be reset when a new writing task opens, or the second
    // station of the lesson silently records nothing.
    const openBody = methodBody(app, 'showWritingTask() {');
    assert.match(openBody, /_typeResponseLogged = false/,
        'a new writing task must re-arm the flag');
});

test('the declared action set IS the logged action set — a recorded decision, pinned', () => {
    // The never-logged declarations are dropped, not wired up:
    // Navigator/Narrator/Critic process compliance is
    // deliberately not measured in the study. What remains declared must be
    // exactly what the app really logs, counted across BOTH logging paths:
    // direct RoleCompliance.logAction(...) calls AND the wrapper methods
    // (a count that only sees direct calls misses logRecorderSubmission via
    // the wrapper — the regex blind spot the current version closes).
    const rc = read('ar-app/js/role-compliance.js');
    const declared = [...rc.matchAll(/\{ key: '([a-z_]+)'/g)].map((m) => m[1]).sort();
    assert.deepEqual(declared, ['submit_writing', 'type_response'],
        'the declared action set changed — that is a design decision, record it');

    const app = code(appSource());
    const logged = new Set([...app.matchAll(/RoleCompliance\.logAction\('([a-z_]+)'/g)].map((m) => m[1]));
    // Wrapper paths: a wrapper counts as logged only if app code calls it.
    const rcCode = code(rc);
    [...app.matchAll(/RoleCompliance\.(log[A-Za-z]+)\(/g)]
        .map((m) => m[1])
        .filter((name) => name !== 'logAction')
        .forEach((name) => {
            const body = methodBody(rcCode, name + '(');
            const inner = body.match(/logAction\('([a-z_]+)'/);
            if (inner) logged.add(inner[1]);
        });
    assert.deepEqual([...logged].sort(), declared,
        'declared and logged diverged — either a silent declaration crept back '
        + 'in or a log path was dropped; update docs/OPERATIONS.md with the new state');
});

test('no orphan wrapper methods survive for dropped actions', () => {
    // The seven uncalled wrappers went with their declarations; a new wrapper
    // without a caller would be dead code presented as live.
    const rcCode = code(read('ar-app/js/role-compliance.js'));
    const app = code(appSource());
    const wrappers = [...rcCode.matchAll(/^\s{4}(log[A-Za-z]+)\(/gm)]
        .map((m) => m[1]).filter((n) => n !== 'logAction');
    const uncalled = wrappers.filter((n) => !app.includes('RoleCompliance.' + n + '('));
    assert.deepEqual(uncalled, [],
        'wrapper(s) with no caller: ' + uncalled.join(', '));
});

test('the module header records the design decision, not the old warning', () => {
    // The "constant wearing a measure's name" state is gone: the score now
    // measures exactly what it declares. The header must say the empty role
    // lists are a decision, so a future reader does not "fix" them.
    const rc = read('ar-app/js/role-compliance.js');
    assert.match(rc, /decided[\s\S]{0,20}2026-08-23/i,
        'the decision and its date belong where the next reader will look');
    assert.match(rc, /deliberately not measured/i);
    assert.ok(!/NOT a measure of role compliance/.test(rc),
        'the old warning described a state that no longer exists');
});

test('an unmeasured role reports null, not NaN', () => {
    const { RC } = loadRC();
    RC.init('recorder');
    const summary = RC.getComplianceSummary();
    assert.equal(summary.navigator.completionRate, null,
        '0-of-0 must read as "no measure", never as a number');
    assert.equal(typeof summary.recorder.completionRate, 'number');
});
