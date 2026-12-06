/**
 * Two headline subsystems were inert on the AR screen because the
 * modules they depend on were never loaded there. Same root cause, one script
 * list, so they are fixed together.
 *
 * The LIVING STORY engine. LivingStory.init() and startSession() both
 * begin with `if (!this.isEnabled()) return;`, and isEnabled() is
 * `window.ConditionSystem && window.ConditionSystem.isAsymmetric()`.
 * condition-system.js was never included on scene-viewer.html, so that global
 * did not exist and both calls returned immediately. The treatment-condition
 * mechanic the study is built around — NPCs reacting to the team's
 * collaboration — never ran on the exact surface where AR interaction and
 * perspective-sharing happen. The two 'living-story-intervention' handlers in
 * dialogue-system.js are gated on the same global and bailed for the same
 * reason.
 *
 * window.LA. decision-system.js logVoteEvent, the recorder-gate unlock,
 * and rashomon-narrative.js's sharing event are all
 * `if (window.LA && window.LA.logEvent) window.LA.logEvent(...)` with no
 * fallback. analytics/la-module.js was never included, so all three no-opped.
 * Decisions and perspective-sharing happen ONLY here, so that telemetry was
 * captured nowhere at all.
 *
 * Distinct from an earlier fix, which used the WRONG global name. Here the call sites are
 * correct; the module was simply absent.
 *
 * THE PART THE FINDING DOES NOT SAY. Adding the script tag is necessary but
 * not sufficient. A fresh LearningAnalytics has `isActive = false`, and
 * logEvent's first line is `if (!this.isActive) return;`. With the tag alone,
 * window.LA would exist and every event would STILL be dropped — silently, and
 * looking exactly like a fix. The session has to be armed too.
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
const SV = read('ar-app/scene-viewer.html');
const INDEX = read('ar-app/index.html');
const LIVING = read('ar-app/js/living-story.js');
const COND = read('ar-app/js/condition-system.js');
const LA_SRC = read('ar-app/analytics/la-module.js');

// Code only — the fix's comments quote the broken guards to explain them.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

/** Position of a script tag in the page, or -1. */
const tag = (src) => SV.indexOf(`<script src="${src}"></script>`);

// ── condition-system.js ─────────────────────────────────────────────────────────────────────

test('scene-viewer now loads condition-system.js', () => {
    assert.notEqual(tag('js/condition-system.js'), -1);
});

test('that is exactly what LivingStory gates on — the premise', () => {
    // Both entry points return immediately without it, so the engine was not
    // "degraded" on the AR screen; it never ran at all.
    // Anchored on the DEFINITION. `isEnabled()` by bare name finds the first
    // CALL site (`if (!this.isEnabled())` at the top of init), so the slice
    // came back as init's body and matched nothing.
    const at = LIVING.indexOf('\n    isEnabled() {');
    assert.notEqual(at, -1, 'isEnabled must still be defined');
    assert.match(LIVING.slice(at, at + 300),
        /window\.ConditionSystem && window\.ConditionSystem\.isAsymmetric\(\)/);
    for (const entry of ['init()', 'startSession(']) {
        const i = LIVING.indexOf(`\n    ${entry}`);
        assert.notEqual(i, -1, `${entry} must still exist`);
        // The guard is a BLOCK with a console line, not a one-line return.
        assert.match(LIVING.slice(i, i + 300), /if \(!this\.isEnabled\(\)\) \{/);
        assert.match(LIVING.slice(i, i + 300), /\n *return;/);
    }
});

test('the OLD page really had no such global — demonstrated', () => {
    const win = {};
    const isEnabled = () => !!(win.ConditionSystem && win.ConditionSystem.isAsymmetric());
    assert.equal(isEnabled(), false, 'undefined && ... — the engine never started');
});

test('loading it is side-effect free — it assigns no condition', () => {
    // The risk worth checking before adding it to a student-facing page: if
    // init() could MINT or randomise a condition, loading it on a second page
    // would be a research-integrity problem, not a fix.
    const at = COND.indexOf('async init() {');
    assert.notEqual(at, -1);
    const body = COND.slice(at, COND.indexOf('setCondition(condition, metadata = {})', at));
    assert.ok(!/Math\.random/.test(body), 'init must not randomise');
    assert.ok(!/localStorage\.setItem/.test(body), 'init must not write');
    assert.match(body, /const stored = this\.getStoredCondition\(\);/, 'it only reads');
});

test('it loads before the subsystems, so its init runs before boot()', () => {
    // DOMContentLoaded listeners fire in registration order, and registration
    // order is script order. condition-system.js registers its init listener;
    // the inline script registers boot. The tag must come first.
    const cond = tag('js/condition-system.js');
    for (const dep of ['js/dialogue-system.js', 'js/decision-system.js', 'js/living-story.js']) {
        const at = tag(dep);
        assert.notEqual(at, -1, `${dep} must still be loaded`);
        assert.ok(cond < at, `condition-system.js must precede ${dep}`);
    }
    assert.ok(cond < SV.indexOf("document.addEventListener('DOMContentLoaded', boot)"),
        'and precede the boot registration');
});

test('init resolves the condition synchronously despite being async', () => {
    // `async init()` runs synchronously up to its first await, and the stored
    // path has none — so currentCondition is set before boot() reads it. If an
    // await is ever added ahead of that return, the ordering above stops being
    // enough.
    const at = COND.indexOf('async init() {');
    const body = COND.slice(at, COND.indexOf('this.isInitialized = true;', at));
    assert.ok(!/await /.test(body), 'nothing may await before the condition is set');
});

test('the intervention handlers were gated on the same global', () => {
    // Confirms the blast radius: it is not only the engine.
    const DIALOGUE = read('ar-app/js/dialogue-system.js');
    const hits = DIALOGUE.match(/!window\.ConditionSystem \|\| !window\.ConditionSystem\.isAsymmetric\(\)/g) || [];
    assert.ok(hits.length >= 2, `expected both handlers, found ${hits.length}`);
});

// ── la-module.js and its dependencies ─────────────────────────────────────────────────────────────────────

test('scene-viewer now loads la-module.js and its dependencies', () => {
    for (const src of ['analytics/firebase-service.js', 'js/pseudonymised-ids.js',
                       'analytics/la-module.js']) {
        assert.notEqual(tag(src), -1, `${src} must be loaded`);
    }
});

test('pseudonymised-ids loads BEFORE la-module, as on index.html', () => {
    // index.html carries an explicit comment about the order: the LA module must
    // have spec-format ids available from the moment the participant id is
    // initialised, and init() runs in the constructor.
    assert.ok(tag('js/pseudonymised-ids.js') < tag('analytics/la-module.js'));
    assert.match(INDEX, /PseudonymisedIds MUST load before la-module\.js/);
});

test('the three call sites use the correct global — the premise', () => {
    // Not the wrong-name bug. The call sites were right all along; the file was absent.
    const DEC = read('ar-app/js/decision-system.js');
    const RASH = read('ar-app/js/rashomon-narrative.js');
    assert.match(DEC, /window\.LA && window\.LA\.logEvent/);
    assert.match(DEC, /logEvent\('decision_vote'/);
    assert.match(RASH, /logEvent\('rashomon_sharing'/);
    assert.match(LA_SRC, /^window\.LA = new LearningAnalytics\(\);/m);
});

test('the script tag ALONE would not have fixed it — the trap', () => {
    // A fresh instance has isActive=false and logEvent bails on the first
    // line. window.LA would exist, every event would still be dropped, and it
    // would look exactly like a working fix.
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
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

    assert.ok(ctx.window.LA, 'the module loads and the global exists');
    assert.equal(ctx.window.LA.isActive, false, 'but the session is not active');
    const before = ctx.window.LA.events.length;
    ctx.window.LA.logEvent('decision_vote', { option: 'a' });
    assert.equal(ctx.window.LA.events.length, before,
        'so the event is still dropped — the tag alone is not the fix');
});

test('boot arms the session, which is what makes the events land', () => {
    const body = code(SV);
    assert.match(body, /window\.LA\.trackSessionStart\(/);
    assert.match(body, /_team\.teamName, _team\.role \|\| currentRole, scenarioId,/);
});

test('arming is guarded exactly the way app.js guards its resume path', () => {
    // Only when the device knows its team and role, and never re-arming for a
    // scenario already running — so a location jump inside one AR visit
    // cannot split the session in two.
    const body = code(SV);
    const at = body.indexOf('window.LA.trackSessionStart(');
    const guard = body.slice(Math.max(0, at - 400), at);
    assert.match(guard, /_team\.teamName && \(_team\.role \|\| currentRole\)/);
    assert.match(guard, /!window\.LA\.isActive \|\| !window\.LA\.sessionData \|\|/);
    assert.match(guard, /window\.LA\.sessionData\.scenarioId !== scenarioId/);
    // The same shape app.js uses, so the two resume paths cannot diverge.
    assert.match(code(read('ar-app/app.js')),
        /!window\.LA\.isActive \|\|\s*!window\.LA\.sessionData \|\|\s*window\.LA\.sessionData\.scenarioId !== scenarioId/);
});

test('a device with no team blob still renders the scene', () => {
    // The AR viewer must never be taken down by telemetry setup — a student
    // who deep-linked in has no team blob.
    const body = code(SV);
    const at = body.indexOf('window.LA.trackSessionStart(');
    const around = body.slice(Math.max(0, at - 500), at + 700);
    assert.match(around, /try \{/);
    assert.match(around, /catch \(e\) \{/);
});

test('trackSessionStart refuses a nameless session rather than half-arming', () => {
    // The guard above and the module agree: without a team name and role there
    // is no session to attribute anything to.
    const at = LA_SRC.indexOf('trackSessionStart(teamName, role, scenarioId');
    assert.notEqual(at, -1);
    assert.match(LA_SRC.slice(at, at + 300), /if \(!teamName \|\| !role\) \{/);
});

test('the condition is resolved from ConditionSystem, now that it is loaded', () => {
    // The fix compose: the session doc's `condition` field is the study
    // arm, and it would have been null had the two been fixed separately.
    const body = code(SV);
    const at = body.indexOf('window.LA.trackSessionStart(');
    assert.match(body.slice(at, at + 400),
        /window\.ConditionSystem \? window\.ConditionSystem\.getCondition\(\) : null/);
    assert.ok(tag('js/condition-system.js') < SV.indexOf('window.LA.trackSessionStart('));
});
