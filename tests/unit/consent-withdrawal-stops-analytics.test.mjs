/**
 * Withdrawing consent never stopped the live analytics instance.
 *
 * `window.LearningAnalytics` was never assigned. `LearningAnalytics` is the
 * CLASS; the instance has only ever been `window.LA`. So all four consent kill
 * switches were guarded on an object that did not exist:
 *
 *     if (window.LearningAnalytics) {
 *         window.LearningAnalytics.isActive = false;   // never ran
 *     }
 *
 * in revokeConsent(), on declining consent, on a page load that finds stored
 * guest/revoked state, and in the consent-management UI's revoke.
 *
 * SCOPE, stated precisely. startSession() checks guest mode itself, so a
 * student who declined BEFORE starting was already protected. The live gap was
 * withdrawal against a RUNNING session: isActive stayed true on window.LA until
 * endSession, so a student who withdrew mid-lesson kept being tracked for the
 * rest of it. Nothing else in the app sets LA.isActive = false, so there was no
 * second mechanism covering for the broken kill switches.
 *
 * The same missing global also made 19 logEvent calls and 23 isActive reads no-
 * ops across six other modules — the shape, at scale.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const LA_SRC = read('ar-app/analytics/la-module.js');
const APP = read('ar-app/app.js');

/** Load la-module.js and hand back the realm's globals. */
function loadLA() {
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        sessionStorage: { getItem: () => null, setItem() {} },
        setInterval: () => 0, clearInterval: () => {},
        setTimeout: () => 0, clearTimeout: () => {},
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite,
        CustomEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i); } },
        document: { addEventListener() {}, dispatchEvent() {} },
        navigator: { userAgent: 'test', onLine: true },
        module: undefined,
    };
    ctx.window = ctx;
    ctx.window.addEventListener = () => {};
    ctx.window.dispatchEvent = () => true;
    vm.createContext(ctx);
    vm.runInContext(LA_SRC, ctx);
    return ctx;
}

test('window.LearningAnalytics now resolves to the live instance', () => {
    const ctx = loadLA();
    assert.ok(ctx.window.LA, 'window.LA must exist');
    assert.equal(ctx.window.LearningAnalytics, ctx.window.LA,
        'the name the consent code uses must point at the same object');
});

test('the kill switch actually stops the running instance now', () => {
    // The finding, exercised: the block below is literally what revokeConsent does.
    const ctx = loadLA();
    ctx.window.LA.isActive = true;
    if (ctx.window.LearningAnalytics) {
        ctx.window.LearningAnalytics.isActive = false;
    }
    assert.equal(ctx.window.LA.isActive, false, 'the live instance must be stopped');
});

test('the OLD guard could never fire — demonstrated', () => {
    // Nothing assigned the name, so the `if` was always false and the body
    // never ran. No error, no console line, nothing to notice.
    const win = {};
    let ran = false;
    if (win.LearningAnalytics) { win.LearningAnalytics.isActive = false; ran = true; }
    assert.equal(ran, false);
});

test('a stopped instance refuses to log', () => {
    // The property the kill switch depends on. If logEvent stopped honouring
    // isActive, flipping it would be theatre.
    const ctx = loadLA();
    const la = ctx.window.LA;
    la.isActive = false;
    const before = la.events.length;
    la.logEvent('post_withdrawal_event', { x: 1 });
    assert.equal(la.events.length, before, 'nothing may be recorded after withdrawal');
});

test('analytics is stopped by ONE mechanism, and it is the instance', () => {
    // The assertion below has INVERTED, and the inversion is the row.
    //
    // It used to read: "no code path sets window.LA.isActive = false directly —
    // the alias is the only route." That was the earlier state, where every call
    // site said window.LearningAnalytics and the alias forwarded them.
    //
    // The fix converted all 62 call sites, so window.LA IS the route now and the
    // alias is a deprecated shim. What the test is actually for is unchanged:
    // there must be exactly ONE mechanism for stopping analytics, so a second
    // one cannot appear and be missed. So it now asserts the other direction —
    // nothing stops analytics by the deprecated name.
    const files = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name === 'vendor' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            // Comments stripped. la-module.js QUOTES the old broken line to
            // explain that finding, and a raw scan reported that explanation as a live
            // kill switch — a fact about prose, read as a fact about code.
            if (/\.(js|html)$/.test(name)) {
                files.push(readFileSync(full, 'utf8')
                    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, ''));
            }
        }
    };
    walk(resolve(repo, 'ar-app'));
    const all = files.join('\n');

    const viaAlias = all.match(/window\.LearningAnalytics\.isActive\s*=\s*false/g) || [];
    assert.deepEqual(viaAlias, [],
        'a kill switch left on the deprecated name still works today, through the shim — ' +
        'and stops working silently the day the shim goes');

    // And the mechanism that does exist is the four kill switches, all on the
    // instance. Counted so a fifth cannot appear unnoticed.
    const viaInstance = all.match(/window\.LA\.isActive\s*=\s*false/g) || [];
    assert.equal(viaInstance.length, 4,
        `expected exactly the four kill switches, found ${viaInstance.length}`);
});

test('all four consent kill switches are still present', () => {
    // The alias is worthless if the call sites are removed. All four must
    // survive: revoke, decline, stored-guest-on-load, and the management UI.
    //
    // The fix renamed them to window.LA. The GUARANTEE is unchanged — four kill
    // switches, reaching the live instance — and the assertion firing on that
    // rename is exactly what the fix built it for: it refuses to let the alias go
    // without the call sites being converted first.
    const switches = APP.match(/window\.LA\.isActive = false;/g) || [];
    assert.equal(switches.length, 4, `expected four kill switches, found ${switches.length}`);
});

test('the name is never used as a constructor', () => {
    // Why aliasing to an INSTANCE is safe. `new window.LearningAnalytics()`
    // anywhere would break under the alias.
    const all = ['ar-app/app.js', 'ar-app/analytics/la-module.js',
                 'ar-app/js/session-timer.js', 'ar-app/js/offline-manager.js']
        .map(read).join('\n');
    assert.ok(!/new window\.LearningAnalytics/.test(all));
});

test('startSession already refused guest mode — the gap was withdrawal', () => {
    // Scoping the claim honestly. Declining BEFORE starting was already safe;
    // what leaked was withdrawal against a session already running.
    const at = LA_SRC.indexOf('startSession(teamName, role, scenarioId');
    assert.notEqual(at, -1);
    // To the method's closing brace, not a fixed 500 bytes: the fix added a
    // comment above the guard and the window stopped short of it, failing a
    // test whose subject had not changed. Same trap, several times now.
    const end = LA_SRC.indexOf('\n    }', at);
    assert.notEqual(end, -1, 'startSession must still be a class method');
    const body = LA_SRC.slice(at, end);
    assert.match(body, /window\.ConsentManager\.isGuestMode\(\)/);
    assert.match(body, /this\.isActive = false;/);
});

test('the alias also revives the dropped logEvent calls', () => {
    // 19 of them across six modules were silently doing nothing. Safe to
    // switch on: logEvent gates on isActive, its localStorage write is
    // quota-guarded and its Firestore write re-queues.
    const modules = ['ar-app/js/session-timer.js', 'ar-app/js/writing-task-timer.js',
                     'ar-app/js/team-composition.js', 'ar-app/js/role-compliance.js',
                     'ar-app/js/session-lock.js', 'ar-app/js/offline-manager.js']
        .map(read).join('\n');
    const calls = modules.match(/window\.LA\.logEvent\(/g) || [];
    assert.ok(calls.length >= 10,
        `expected the previously-dead call sites, found ${calls.length}`);

    const ctx = loadLA();
    ctx.window.LA.isActive = true;
    ctx.window.LA.participantId = 'S001';
    const before = ctx.window.LA.events.length;
    // Through the DEPRECATED ALIAS on purpose: the fix converted the call sites
    // but kept the shim for one release, and the alias call below is what
    // proves the shim still works for anything that was missed.
    ctx.window.LearningAnalytics.logEvent('revived', { via: 'alias' });
    assert.equal(ctx.window.LA.events.length, before + 1,
        'an event logged through the alias reaches the real instance');
});

test('the alias is defined AFTER the instance exists', () => {
    // Ordering: assigning it before `new LearningAnalytics()` would alias
    // undefined and change nothing.
    const inst = LA_SRC.indexOf('window.LA = new LearningAnalytics();');
    const alias = LA_SRC.indexOf('window.LearningAnalytics = window.LA;');
    assert.ok(inst !== -1 && alias !== -1);
    assert.ok(inst < alias);
});
