/**
 * A 3-member team's Rashomon story could never complete on the AR
 * screen.
 *
 *     const size = (window.app && typeof window.app._getTeamSize === 'function')
 *         ? window.app._getTeamSize() : 4;
 *     this._allRoles = (size === 3)
 *         ? ['navigator', 'narrator', 'recorder']
 *         : ['navigator', 'narrator', 'recorder', 'critic'];
 *
 * The size came ONLY from window.app — and scene-viewer.html does not load
 * app.js. On the AR surface, reachable by QR or direct URL, window.app is
 * undefined, the fallback 4 applied, and a 3-member team (TeamComposition's
 * CONTINGENCY configuration, which plays without a Critic) was graded against
 * a Critic it never had.
 *
 * Completeness capped at 3/4 = 75%, isComplete stayed false forever,
 * LivingStory's info-sharing metric capped with it, and getWritingPrompt kept
 * returning the PARTIAL prompt telling the team to collect the missing
 * viewpoint from «ο Κριτικός» — a teammate who does not exist.
 *
 * The comment directly above that code says the shrink exists to stop exactly
 * that. It just never ran where the AR scene does.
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
const RASH = read('ar-app/js/rashomon-narrative.js');
const SV = read('ar-app/scene-viewer.html');

// Code only — the fix quotes the old resolution in its comment.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * The real role-set resolution, lifted from init() and executed. Returns the
 * roles a team of the given shape would be graded against.
 */
function resolve4({ options = undefined, appTeamSize = undefined } = {}) {
    const start = RASH.indexOf('const passed = options && Number(options.teamSize);');
    assert.notEqual(start, -1, 'the size resolution must still exist');
    const open = RASH.lastIndexOf('try {', start);
    const tail = "} catch (e) {\n            this._allRoles = ['navigator', 'narrator', 'recorder', 'critic'];\n        }";
    const end = RASH.indexOf(tail, start);
    assert.notEqual(end, -1);
    const body = RASH.slice(open, end + tail.length);
    assert.ok(body.length > 300, 'the extracted resolution must not be truncated');

    const self = {};
    const win = appTeamSize === undefined ? {} : { app: { _getTeamSize: () => appTeamSize } };
    // eslint-disable-next-line no-new-func
    new Function('options', 'window', 'Number', `${body}`).call(self, options, win, Number);
    return self;
}
const rolesFor = (o) => resolve4(o)._allRoles;
const sizeFor = (o) => resolve4(o)._teamSize;

const QUARTET = ['navigator', 'narrator', 'recorder', 'critic'];

// The cases below pinned the rule that graded a team of three against THREE
// roles (it ran without a Critic). The study design puts four roles in every
// team — a team of three seats one student on Navigator+Narrator, who shares
// both — so every team is graded against all four, and the size resolution
// the file fought for still runs (it is kept on the instance as _teamSize).

test('a 3-member team is graded against all four roles on the AR screen', () => {
    // window.app is absent here — the size still resolves from the option.
    assert.deepEqual(rolesFor({ options: { teamSize: 3 } }), QUARTET);
    assert.equal(sizeFor({ options: { teamSize: 3 } }), 3);
});

test('without the passed size it really did fall back to four — demonstrated', () => {
    // What shipped on scene-viewer: no window.app, no option, so 4.
    assert.equal(sizeFor({}), 4);
    assert.deepEqual(rolesFor({}), QUARTET);
});

test('and a phantom Critic capped completeness at 75%', () => {
    // The original finding, for the old trio that held no Critic: three
    // viewpoints out of a graded four, so isComplete could never be true.
    // A team of three holds the Critic now, so its four shares complete.
    const shared = new Set(['navigator', 'narrator', 'recorder']);
    const missing = QUARTET.filter(r => !shared.has(r));
    assert.deepEqual(missing, ['critic']);
    assert.equal(Math.round((shared.size / QUARTET.length) * 100), 75);
    assert.equal(missing.length === 0, false, 'isComplete, forever false');
});

test('a 4-member team is unaffected', () => {
    assert.deepEqual(rolesFor({ options: { teamSize: 4 } }), QUARTET);
});

test('a dyad still covers all four — deliberately', () => {
    // Dyads COMBINE roles and still cover the four viewpoints — the rule a
    // team of three now follows too (TeamComposition.seatsFor).
    assert.deepEqual(rolesFor({ options: { teamSize: 2 } }), QUARTET);
});

test('window.app still wins when there is no passed size', () => {
    // index.html's path is unchanged — app.js is loaded there and knows the
    // real team size. The set is four roles either way.
    assert.equal(sizeFor({ appTeamSize: 3 }), 3);
    assert.deepEqual(rolesFor({ appTeamSize: 3 }), QUARTET);
    assert.deepEqual(rolesFor({ appTeamSize: 4 }), QUARTET);
});

test('a passed size takes precedence over window.app', () => {
    // The caller that passes one knows the page's team; app.js may not even
    // be the same session.
    assert.equal(sizeFor({ options: { teamSize: 3 }, appTeamSize: 4 }), 3);
});

test('a nonsense passed size falls through rather than corrupting the set', () => {
    for (const teamSize of [0, -1, NaN, null, 'three', undefined]) {
        assert.deepEqual(rolesFor({ options: { teamSize }, appTeamSize: 4 }), QUARTET,
            `teamSize=${String(teamSize)} must not be trusted`);
        assert.equal(sizeFor({ options: { teamSize }, appTeamSize: 4 }), 4);
    }
});

test('scene-viewer passes a real team size, resolved not guessed', () => {
    // INTENT DEEPENED by an earlier fix, not reversed. The case used to pin the
    // literal `teamSize: gateTeamSize` — the page's own read of
    // `marsvet-team`. That mechanism is now one of two duplicate readers the
    // cluster collapsed into js/team-size.js, so the assertion moves from the
    // plumbing to the guarantee the fix actually cares about: RashomonNarrative
    // gets a team-derived size on a page where window.app does not exist.
    //
    // Strictly stronger than before: an unreadable roster now falls back to
    // CAPACITY rather than to the hardcoded 4 inside RashomonNarrative, which
    // is the same deadlock the fix corrected reached by another route.
    // The fix added sessionNumber to the same options object (the week was null
    // on every rashomon_sharing row from every surface). The three keys are
    // matched individually so the next addition moves the test rather than
    // breaking it, while still pinning that teamSize is the resolved value
    // and not a guess.
    const body = code(SV);
    const at = body.indexOf('window.RashomonNarrative.init(currentScenario, currentRole, currentLocation,');
    assert.notEqual(at, -1, 'the init call must still be there');
    const args = body.slice(at, body.indexOf(');', at));
    assert.match(args, /teamId: gateTeamId/);
    assert.match(args, /teamSize: rashomonTeamSize/);
    assert.match(body, /rashomonTeamSize = window\.TeamSize\s*\?\s*window\.TeamSize\.forGating\(null, gateTeamId\)/);
    assert.match(body, /:\s*gateTeamSize;/,
        'and the page keeps its own read as the fallback when the module is absent');
});

test('the team blob is read ONCE, outside the decisionSystem block', () => {
    // It used to be resolved inside `if (window.decisionSystem)`, so
    // RashomonNarrative could not see it at all — that is how the size went
    // missing. A page without a decision system must still grade correctly.
    const body = code(SV);
    const readAt = body.indexOf("var teamBlob = JSON.parse(localStorage.getItem('marsvet-team')");
    assert.notEqual(readAt, -1);
    // Anchored on the block that FOLLOWS the read. `if (window.decisionSystem)`
    // appears earlier in the file too (a hide() call and an init guard), and
    // matching the first one compared the read against unrelated code.
    const dsAt = body.indexOf('if (window.decisionSystem) {', readAt);
    assert.notEqual(dsAt, -1, 'the decisionSystem block must still follow it');
    assert.ok(readAt < dsAt, 'the blob must be read before the decisionSystem block');
    // And the read must not be INSIDE an earlier decisionSystem guard.
    const initGuard = body.indexOf('window.decisionSystem.init(decisions);');
    assert.ok(initGuard === -1 || readAt < initGuard,
        'the read must precede the decision-system setup entirely');
    // And exactly once.
    const reads = (body.match(/var teamBlob = JSON\.parse\(localStorage\.getItem\('marsvet-team'\)/g) || []).length;
    assert.equal(reads, 1);
});

test('decisionSystem is still told to size itself', () => {
    // Same intent change as above. The fix pinned `setTeamSize(gateTeamSize)`;
    // handing over the page's early read was the bug —
    // it could predate the async team join and had no capacity fallback, so a
    // four-person team ran its consensus maths against a default of 3. The
    // call remains, and now means "resolve it" rather than "here is my guess".
    const body = code(SV);
    assert.match(body, /window\.decisionSystem\.setTeamSize\(\);/);
    assert.match(body, /window\.decisionSystem\.setTeamContext\(\{ teamId: gateTeamId,/);
    assert.ok(!/setTeamSize\(gateTeamSize\)/.test(body),
        'the page must not hand over its own reading any more');
});

test('scene-viewer really does not load app.js — the premise', () => {
    // If it ever does, window.app exists and the original resolution would
    // have worked. The row is worth re-reading at that point.
    assert.ok(!/<script src="app\.js"><\/script>/.test(SV));
    assert.match(read('ar-app/index.html'), /<script src="app\.js"><\/script>/,
        'whereas index.html does — which is why the bug was invisible there');
});

test('a missing team blob leaves the old behaviour, not a broken set', () => {
    // Solo or guest on the AR screen: gateTeamSize is null, so the resolution
    // falls through to window.app and then to four.
    assert.deepEqual(rolesFor({ options: { teamId: null, teamSize: null } }), QUARTET);
});
