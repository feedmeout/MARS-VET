/**
 * The tour's interactive listener leaked past its step, and past teardown.
 *
 * The interactive step binds a DOCUMENT-LEVEL capture click listener.
 * cleanInteractive() ran only on a target hit or in teardown(), and show()
 * never unhooked when LEAVING the step — so Back-then-Next bound a second
 * handler while the first stayed live and unreferenced.
 *
 * After teardown `state` is null and every orphan throws on any click anywhere
 * in the app. error-reporting.js ships those to `client_errors` until the
 * 25-per-session cap, after which GENUINE field crashes are silently dropped.
 *
 * The tour kept working throughout, which is why nothing noticed: a throwing
 * capture listener does not cancel the event. The damage is telemetry
 * integrity during a live study — the blind spot arrives exactly when a real
 * crash needs reporting.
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
const TOUR = readFileSync(resolve(repo, 'ar-app/js/tour.js'), 'utf8');
const code = (s) => s.replace(/^\s*\/\/[^\n]*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

function fn(name) {
    const at = TOUR.indexOf('function ' + name + '(');
    assert.notEqual(at, -1, name + ' must exist');
    const open = TOUR.indexOf('{', at);
    let d = 0;
    for (let i = open; i < TOUR.length; i++) {
        if (TOUR[i] === '{') d++;
        else if (TOUR[i] === '}') { d--; if (d === 0) return TOUR.slice(at, i + 1); }
    }
    throw new Error('unbalanced ' + name);
}

test('show() unhooks the previous step before drawing the next', () => {
    const body = code(fn('show'));
    const clean = body.indexOf('cleanInteractive();');
    assert.notEqual(clean, -1,
        'without this, Back-then-Next over the interactive step leaks a listener');
    // It must run before anything can bind a new one.
    const bind = body.indexOf("addEventListener('click', state.interactiveHandler, true)");
    assert.ok(bind === -1 || clean < bind, 'unhook first, then bind');
    // And after the early returns, so it never runs on a dead tour.
    const guard = body.indexOf('if (!state) return;');
    assert.ok(guard !== -1 && guard < clean, 'after the null guard');
});

test('cleanInteractive is null-safe end to end', () => {
    const body = code(fn('cleanInteractive'));
    assert.match(body, /if \(!state\) return;/, 'the whole body is guarded now');
    // The finger reset used to sit OUTSIDE the guard and dereference state.els.
    const guardAt = body.indexOf('if (!state) return;');
    const finger = body.indexOf('finger');
    assert.ok(finger > guardAt, 'the finger reset must be inside the guard');
    assert.match(body, /state\.els && state\.els\.finger/, 'and defensive about els itself');
});

test('it really does survive being called with no state', () => {
    // Behavioural: run the extracted function with state = null and assert it
    // returns rather than throwing — the exact call teardown() makes.
    const removed = [];
    const f = new Function('state', 'document',
        fn('cleanInteractive') + '\nreturn cleanInteractive;')(
        null, { removeEventListener: (...a) => removed.push(a) });
    f();  // must not throw
    assert.deepEqual(removed, [], 'nothing to remove, nothing removed');
});

test('it unhooks exactly the listener it bound, in capture phase', () => {
    const removed = [];
    const handler = function () {};
    const st = { interactiveHandler: handler, els: { finger: { style: {} } } };
    const f = new Function('state', 'document',
        fn('cleanInteractive') + '\nreturn cleanInteractive;')(
        st, { removeEventListener: (...a) => removed.push(a) });
    f();
    assert.equal(removed.length, 1);
    assert.equal(removed[0][0], 'click');
    assert.equal(removed[0][1], handler, 'the same function reference');
    assert.equal(removed[0][2], true, 'capture — it was bound with capture');
    assert.equal(st.interactiveHandler, null, 'and the slot is cleared');
    assert.equal(st.els.finger.style.display, 'none');
});

test('the handler and both deferred callbacks refuse a dead tour', () => {
    const src = code(TOUR);
    // The handler itself.
    assert.match(src, /state\.interactiveHandler = function \(ev\) \{\s*if \(!state \|\| !state\.active \|\| !state\.els\) return;/,
        'an orphan must do nothing rather than throw on every click in the app');
    // The 350ms advance and the 60ms focus — a student can Skip or Esc inside
    // either window.
    assert.match(src, /setTimeout\(\(\) => \{ if \(state && state\.active\) onNext\(\); \}, 350\);/);
    assert.match(src, /setTimeout\(\(\) => \{ if \(state && state\.els\) state\.els\.tooltip\.focus\(\); \}, 60\);/);
});

test('no bare state dereference is left in a deferred callback', () => {
    // The class of bug, not just the instances: anything scheduled must
    // re-check, because `state` is nulled synchronously by teardown.
    const src = code(TOUR);
    const timeouts = [...src.matchAll(/setTimeout\(\(\) => ([^;]+);/g)].map((m) => m[1]);
    for (const t of timeouts) {
        if (!t.includes('state')) continue;
        assert.match(t, /if \(state/, `a deferred state use must re-check: ${t.trim().slice(0, 70)}`);
    }
});

test('teardown still removes the listener — the original contract', () => {
    // Regression pin: the leak fix must not have made teardown stop cleaning.
    assert.match(code(fn('teardown')), /cleanInteractive\(\)/);
});
