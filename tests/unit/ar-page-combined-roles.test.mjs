/**
 * The combined-role fix never ran on the page it was written for.
 *
 * The fix taught the decision gate to resolve the Recorder seat through
 * TeamComposition.getCombinedRoles, so a 2-member dyad's critic-seat holder —
 * who getCombinedRoles reports as ['recorder','critic'] — stops being blocked
 * behind "Waiting for your Recorder…" waiting for themselves. Both guards it
 * added open the same way:
 *
 *     const TC = (typeof window !== 'undefined') && window.TeamComposition;
 *     if (!TC || typeof TC.getCombinedRoles !== 'function') return false;
 *
 * Decisions happen on scene-viewer.html and nowhere else. That page did not
 * load js/team-composition.js, so window.TeamComposition was undefined, both
 * guards took the early return, and the bare `role === 'recorder'` comparison
 * the fix replaced was still what decided the seat. Measured on the running page
 * before the fix: hasTeamComposition false, _canSubmit() false for the dyad's
 * critic-seat holder, _recorderClaimedFromLocalTeam() false. After: true,
 * true, true, with the teammate and a full team's critic still gated.
 *
 * The consequence was not a dead end — _applyGateUnlockState shows the "no
 * Recorder in your team? submit it yourself" hatch whenever the claim is not
 * confirmed, so every dyad reached its answer through the manual bypass, and
 * logged decision_recorder_gate_unlocked for every decision. A team that had a
 * Recorder was recorded as a team that had none, on every decision it made.
 *
 * REWRITTEN 7 Dec 2026 with the Recorder's seat (js/recorder-seat.js): the
 * hatch and its claim scan (_recorderClaimedFromLocalTeam) are gone, and the
 * second half of the fix is now _heldRoles, the roles the gate compares with
 * the seat's holder: a dyad's critic-seat holder holds the Recorder's role,
 * so its device is the Recorder at the station and never a teammate the seat
 * passes to. Both halves still need the global, and flip together.
 *
 * WHY THE EXISTING TEST COULD NOT SEE IT: decision-gate-combined-roles.test.mjs
 * lifts the real getCombinedRoles out of source — the logic under test is
 * genuine — but it supplies `window.TeamComposition` itself, in its own vm
 * context. A test that provides the global can never notice that the page does
 * not. So the first half here is behavioural on exactly that axis: the same
 * lifted functions, run with and WITHOUT the global, to show it is
 * load-bearing; the second half checks the wiring that supplies it, on every
 * page that consumes it rather than on scene-viewer alone.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const DS = read('ar-app/js/decision-system.js');
const TC_SRC = read('ar-app/js/team-composition.js');

/** A class method, brace-matched from its DEFINITION, strings and comments aware. */
function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    let depth = 0, i = src.indexOf('{', at), inStr = null, inLine = false, inBlock = false;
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
    assert.equal(depth, 0, sig + ' braces did not balance');
    const out = src.slice(at, i + 1).trim();
    assert.ok(out.length > 40, sig + ' extracted suspiciously short');
    return out;
}

/** The REAL getCombinedRoles, lifted rather than reimplemented. */
function realTeamComposition() {
    const at = TC_SRC.indexOf('getCombinedRoles(primaryRole, teamSize = null) {');
    assert.notEqual(at, -1, 'getCombinedRoles not found');
    let depth = 0, i = TC_SRC.indexOf('{', at);
    for (; i < TC_SRC.length; i++) {
        if (TC_SRC[i] === '{') depth++;
        else if (TC_SRC[i] === '}') { depth--; if (depth === 0) break; }
    }
    // getCombinedRoles reads the seat table (seatsFor) since four roles
    // operate in every team, so the realm carries it too.
    const sAt = TC_SRC.indexOf('seatsFor(teamSize) {');
    assert.notEqual(sAt, -1, 'seatsFor not found');
    let sDepth = 0, j = TC_SRC.indexOf('{', sAt);
    for (; j < TC_SRC.length; j++) {
        if (TC_SRC[j] === '{') sDepth++;
        else if (TC_SRC[j] === '}') { sDepth--; if (sDepth === 0) break; }
    }
    const ctx = { Object, Array };
    ctx.globalThis = ctx;
    ctx.window = {};                       // no TeamSize — the size is passed in
    vm.createContext(ctx);
    vm.runInContext('var TC = { teamMembers: {}, ' + TC_SRC.slice(sAt, j + 1) + ', '
        + TC_SRC.slice(at, i + 1) + ' };', ctx);
    return ctx.TC;
}

/**
 * The four real gate methods over a stubbed page. `composition` is what
 * window.TeamComposition holds — undefined models the page as it shipped.
 */
function gate({ role, blob, composition }) {
    const src = ['_canSubmit() {', '_holdsRecorderSeat() {', '_teamSizeForRoles() {',
                 '_seatHolder() {', '_heldRoles() {']
        .map((sig) => method(DS, sig)).join(',\n');
    const ctx = {
        window: { TeamComposition: composition, MARSVET_SESSION_OVER: false },
        localStorage: {
            getItem: (k) => (k === 'marsvet-team' ? JSON.stringify(blob) : null),
        },
        String, Array, Object, JSON, Error,
        console: { warn() {}, log() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var obj = { currentRole: null, teamId: "T1", teamMembers: null, ' + src + ' };', ctx);
    ctx.obj.currentRole = role;
    return ctx.obj;
}

const DYAD = { teamMembers: [{ role: 'critic' }, { role: 'navigator' }] };

// ── the global is load-bearing, and was absent ───────────────────────────────

test('WITHOUT window.TeamComposition the dyad fix does not exist', () => {
    // scene-viewer.html as it shipped. Not a paraphrase of the bug — the same
    // functions the fix wrote, run in the environment the page actually gave them.
    const g = gate({ role: 'critic', blob: DYAD, composition: undefined });
    assert.equal(g._canSubmit(), false,
        'the critic-seat holder is blocked on every decision — the combined-role fix undone');
    assert.deepEqual([...g._heldRoles()], ['critic'],
        'and the gate reads their seat as the Critic alone, a teammate the '
        + 'Recorder\'s seat could pass to while they are the Recorder');
});

test('WITH it, both halves of the combined-role fix come back', () => {
    const tc = realTeamComposition();
    const g = gate({ role: 'critic', blob: DYAD, composition: tc });
    assert.equal(g._canSubmit(), true);
    assert.ok([...g._heldRoles()].includes('recorder'),
        'both halves must flip together, or the dyad gets two submitters');
});

test('the gate still gates once the global is present', () => {
    const tc = realTeamComposition();
    assert.equal(gate({ role: 'navigator', blob: DYAD, composition: tc })._canSubmit(), false,
        'the dyad teammate holds navigator+narrator, not the Recorder seat');
    const four = { teamMembers: [{ role: 'recorder' }, { role: 'critic' },
                                 { role: 'navigator' }, { role: 'narrator' }] };
    assert.equal(gate({ role: 'critic', blob: four, composition: tc })._canSubmit(), false,
        'seats only merge below four — the study runs on four');
});

// ── the wiring that supplies it ──────────────────────────────────────────────

const PAGES = readdirSync(resolve(repo, 'ar-app'))
    .filter((f) => f.endsWith('.html'))
    .map((f) => [f, read('ar-app/' + f)]);

const loads = (page, file) =>
    new RegExp('<script src="' + file.replace(/[./]/g, '\\$&') + '"').test(page);
/** Position of a script TAG. Anchored on the tag, never the bare filename:
 *  both pages mention the modules in comments far from where they load. */
const at = (page, file) =>
    page.search(new RegExp('<script src="' + file.replace(/[./]/g, '\\$&') + '"'));

test('every page that reads combined roles also loads the module', () => {
    // Enumerated from disk rather than hardcoded, so a third decision surface
    // cannot repeat the omission by simply being new. decision-system.js
    // resolves the Recorder seat through it; condition-system.js resolves which
    // role-exclusive content a merged seat is entitled to see.
    const readers = ['js/decision-system.js', 'js/condition-system.js'];
    const consumers = PAGES.filter(([, p]) => readers.some((r) => loads(p, r)));
    assert.ok(consumers.length >= 2, 'expected index.html and scene-viewer.html at least');
    for (const [name, page] of consumers) {
        assert.ok(loads(page, 'js/team-composition.js'),
            name + ' asks TeamComposition for combined roles but never loads it');
    }
});

test('presence is the whole requirement — script order is not', () => {
    // Worth stating, because the neighbouring team-size.js DOES carry an
    // ordering rule and it would be easy to assume team-composition.js does too.
    // It does not: index.html loads team-composition.js AFTER both of its consumers
    // and works, because every read happens inside a method called long after
    // load, never at module top level. Locking an order here would invent a
    // constraint the codebase does not have — so the test pins the property that
    // makes order irrelevant instead.
    const lazy = (src, file) => {
        // Strip strings so a mention inside one is not mistaken for a read.
        const bare = src.replace(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g, "''")
            .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
        for (const line of bare.split('\n')) {
            if (!/window\.TeamComposition/.test(line)) continue;
            assert.match(line, /^\s+/,
                file + ': a top-level read would make load order matter — ' + line.trim());
        }
    };
    lazy(read('ar-app/js/decision-system.js'), 'decision-system.js');
    lazy(read('ar-app/js/condition-system.js'), 'condition-system.js');
    lazy(read('ar-app/app.js'), 'app.js');
    // index.html is the live proof, so it must stay that way to keep proving it.
    const idx = PAGES.find(([n]) => n === 'index.html')[1];
    assert.ok(at(idx, 'js/team-composition.js') > at(idx, 'js/decision-system.js'),
        'if index.html is ever reordered, this test has stopped demonstrating anything');
});

test('and every consumer still degrades if the module is missing', () => {
    // Presence is supplied by a script tag, and a script tag can 404. Each
    // read keeps the behaviour that shipped before combined roles existed,
    // which is what made the defect quiet rather than fatal.
    const guard = /if \(!TC \|\| typeof TC\.getCombinedRoles !== 'function'\) return false;/;
    assert.match(method(DS, '_holdsRecorderSeat() {'), guard);
    // _heldRoles falls back to the picked role alone.
    assert.match(method(DS, '_heldRoles() {'), /return \[role\];/);
    assert.match(read('ar-app/js/condition-system.js'),
        /\(window\.TeamComposition && userRole\)\s*\?[\s\S]{0,120}:\s*\[userRole\]/);
    assert.match(read('ar-app/app.js'), /if \(window\.TeamComposition && this\.currentRole\) \{/);
});

test('the module stays safe to load on a page with no team UI', () => {
    // It is included for one pure function. Its DOMContentLoaded init must not
    // start writing storage or emitting research events on the AR surface,
    // where window.LA is live and every event is study data.
    const init = method(TC_SRC, 'init() {');
    assert.match(init, /this\.loadTeamState\(\);/);
    assert.ok(!/logEvent|saveTeamState|registerMember/.test(init),
        'init() must stay read-only');
    // And nothing on either page calls the writers.
    for (const [name, page] of PAGES) {
        assert.ok(!/TeamComposition\.(registerMember|showCompositionBanner|logTeamComposition)\(/
            .test(page), name + ' calls a TeamComposition writer');
    }
});
