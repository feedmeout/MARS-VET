/**
 * Five smaller findings. Four are residue (code and prose
 * describing machinery that was never wired), one is a real behavioural gap.
 *
 * 1.  THE AR CALLOUT SOLVER THAT NEVER RAN.
 *     ~135 lines of collision solving (placeCallout + visibleTagRects) with no
 *     caller in ANY revision of the file. What ships instead is deliberate: the
 *     diagnosis card is a fixed, foot-docked panel below the scene, positioned
 *     by CSS from --arov-dock-bottom. The playbook, 26 scene files and five
 *     in-file comments all still credited the solver, so the docs described an
 *     engine the app does not have.
 *
 * 2.  "NEXT →" DID NOT MOVE THE STORY LAYER.  (behavioural)
 *     scene-viewer's goToLocation updated decisionSystem.locationIndex but not
 *     RashomonNarrative, and the teamShares listener — keyed
 *     <team>_<scenario>_loc<index> — was built once in initSubsystems, whose
 *     only callers are in boot(). So after Next the page still held station 1's
 *     shares while a teammate's station-2 share landed in a doc nobody here
 *     watched. LivingStory weights sharing at 0.70, so it read a healthy score
 *     at a station where nobody had shared.
 *
 * 3.  AUTHORED NPC CONTENT NOBODY COULD REACH.
 *     Bilingual per-role perspective prompts and timeline reactions for two
 *     NPCs, read by three methods with zero callers. Deleted rather than wired:
 *     the study is live, and adding role-targeted prompts to AR_ASYMMETRIC
 *     partway through would change the manipulation for later cohorts only.
 *
 * 4.  A LEADERBOARD ARGUMENT FED FROM A KEY NOTHING WRITES.
 *     student-progress passed classId: localStorage['marsvet-class'] — one read
 *     and no writer anywhere in the repo, so the value was always the literal
 *     'default-class', and the receiving field is only ever logged.
 *
 * 5.  THE LOW SCAFFOLDING BOX WAS A DEAD INPUT.
 *     Story Creator collected it and storyToScenario dropped it, so prose a
 *     teacher wrote for the LOW condition reached neither Firestore, the
 *     exported JSON, students, nor the paper kit — silently.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const OVERLAY = read('ar-app/js/ar-overlay.js');
const VIEWER = read('ar-app/scene-viewer.html');
const DIALOGUE = read('ar-app/js/dialogue-system.js');
const RASHOMON = read('ar-app/js/rashomon-narrative.js');
const PROGRESS = read('ar-app/student-progress.html');
const HUB = read('ar-app/hub.html');
const PLAYBOOK = read('docs/AR_SCENE_PLAYBOOK.md');

// LINE comments first, then block comments — the usual order is wrong for
// the sources above. ar-overlay.js contains `// ... js/ar-scenes/*.js ...`,
// whose `/*` opens a fake block comment that swallows 100k characters and
// makes any later assertion pass vacuously.
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

// ---------------------------------------------------------------------------
// The solver, and everything that pointed at it.
// ---------------------------------------------------------------------------

test('the never-called callout solver is gone', () => {
    const body = code(OVERLAY);
    for (const dead of ['placeCallout', 'visibleTagRects', '_coDirty', 'arov-bar', 'trAlt']) {
        assert.ok(!body.includes(dead), dead + ' still present in ar-overlay.js');
    }
});

test('the placement passes that DO run are untouched', () => {
    // faultExtents feeds placeCTA and the ring/chip deconfliction. Deleting it
    // with the solver would have been the opposite mistake.
    const body = code(OVERLAY);
    assert.match(body, /function faultExtents\(f\)/);
    assert.match(body, /function placeCTA\(/);
    assert.match(body, /function deconflictTags\(/);
    assert.match(body, /function deconflictRings\(/);
    assert.match(body, /faultExtents\(/g);
    // And the card is still docked by CSS, which is what replaced the solver.
    assert.match(OVERLAY, /\.arov-callout\{position:fixed[^']*--arov-dock-bottom/);
});

test('the leader line died with the endpoint it pointed at', () => {
    // An SVG <line> created at build and only ever set to opacity 0 — it was
    // never given endpoints once the solver stopped being called.
    assert.ok(!/leader/.test(code(OVERLAY)));
});

test('nothing anywhere still names the solver', () => {
    // Docs and scene comments were the actual harm here: they told the next
    // author the app collision-solves the card, which it does not.
    const files = [OVERLAY, VIEWER, PLAYBOOK, HUB];
    for (const f of files) {
        const hits = f.split('\n').filter((l) => l.includes('placeCallout'));
        // The one allowed mention is the removal note that says it is gone.
        const stale = hits.filter((l) => !/\(Removed\)/.test(l));
        assert.deepEqual(stale, [], 'stale reference: ' + stale.join(' | '));
    }
});

test('every scene file describes the passes that really read keepClear', () => {
    const dir = resolve(repo, 'ar-app/js/ar-scenes');
    const scenes = readdirSync(dir).filter((f) => f.endsWith('.js'));
    assert.ok(scenes.length > 20, 'the scene set is still there');
    for (const f of scenes) {
        const src = readFileSync(join(dir, f), 'utf8');
        if (!src.includes('keepClear:')) continue;
        assert.ok(!/info card must not bury/.test(src),
            f + ' still says the info card is placed around keepClear');
        assert.ok(!/placeCallout/.test(src), f + ' still names the dead solver');
    }
});

test('the playbook describes a docked card, not a solved one', () => {
    assert.match(PLAYBOOK, /diagnosis card is foot-docked, not collision-solved/);
    assert.ok(!/callout solver/.test(PLAYBOOK));
});

// ---------------------------------------------------------------------------
// The station change.
// ---------------------------------------------------------------------------

/** The body of a named function declaration in the viewer's inline script. */
function fnBody(src, name) {
    const at = src.indexOf('function ' + name + '(');
    assert.ok(at > 0, name + ' not found');
    const open = src.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(open + 1, i); }
    }
    throw new Error(name + ' braces unbalanced');
}

test('goToLocation advances the story layer, not just the decision layer', () => {
    const body = fnBody(code(VIEWER), 'goToLocation');
    assert.match(body, /decisionSystem\.locationIndex = currentLocation/, 'the half that worked');
    assert.match(body, /RashomonNarrative\.advanceLocation\(currentLocation\)/, 'the half that did not');
});

test('it re-keys the teamShares listener too', () => {
    const body = fnBody(code(VIEWER), 'goToLocation');
    assert.match(body, /armTeamShareSync\(\)/);
    // advanceLocation clears the shared-perspective map, so it must run BEFORE
    // the re-subscribe that repopulates it from the new station's doc.
    assert.ok(body.indexOf('advanceLocation') < body.indexOf('armTeamShareSync'),
        'advance first, then re-subscribe');
});

test('both only run on an actual station change', () => {
    // loadLocation(currentLocation) is also how the EN/EL toggle repaints the
    // same station — re-arming there would churn the listener on every tap.
    const body = fnBody(code(VIEWER), 'goToLocation');
    const guard = body.indexOf('if (currentLocation !== from)');
    assert.ok(guard > 0);
    assert.ok(body.indexOf('advanceLocation') > guard);
    assert.ok(body.indexOf('armTeamShareSync') > guard);
});

test('the share doc id is built in exactly one place', () => {
    // Two builders is how the share doc id drifts back apart.
    const body = code(VIEWER);
    const hits = body.split('\n').filter((l) => l.includes('shareDocId ='));
    assert.equal(hits.length, 1, 'one construction site');
    const arm = fnBody(body, 'armTeamShareSync');
    // `__` between the parts, the id app.js builds and the rules split on.
    assert.match(arm, /shareDocId = shareTeamId \+ '__' \+ currentScenario\.id \+ '__loc' \+ currentLocation/);
});

test('re-arming tears the previous listener down', () => {
    // Without the unsubscribe, four stations means four live snapshots all
    // calling applyRemoteShare for stations the team has left.
    const arm = fnBody(code(VIEWER), 'armTeamShareSync');
    assert.match(arm, /typeof teamShareUnsub === 'function'/);
    assert.match(arm, /teamShareUnsub = null;/);
    assert.match(arm, /teamShareUnsub = firebase\.firestore\(\)/, 'and keeps the new handle');
});

test('the boot path arms through the same function', () => {
    const init = fnBody(code(VIEWER), 'initSubsystems');
    assert.match(init, /shareTeamId = gateTeamId;/);
    assert.match(init, /armTeamShareSync\(\);/);
    assert.ok(!/onSnapshot/.test(init), 'no second inline listener left behind');
});

// ---------------------------------------------------------------------------
// The unreachable NPC content.
// ---------------------------------------------------------------------------

test('the unreachable Rashomon dialogue surface is gone', () => {
    const body = code(DIALOGUE);
    for (const dead of ['showPerspectivePrompt', 'showTimelineProgress', 'getModifiedDialogue',
                        'perspectives', 'timeline_partial', 'timeline_complete']) {
        assert.ok(!body.includes(dead), dead + ' survives in dialogue-system.js');
    }
});

test('the mood machinery that IS called survives', () => {
    // showCollaborationFeedback has a live caller and applies the mood prefix
    // itself — that is the only shipped use of moodDialogue[mood].prefix.
    const body = code(DIALOGUE);
    assert.match(body, /showCollaborationFeedback\(healthScore, mood\) \{/);
    assert.match(body, /this\.showCollaborationFeedback\(healthScore, mood\);/);
    assert.match(body, /moodDialogue: \{/);
});

test('the removal is explained where the code used to be', () => {
    // A silent deletion of authored bilingual content is worse than the dead
    // code: the next author re-adds it.
    assert.match(DIALOGUE, /\(Removed\) authored per-role perspective prompts/);
    assert.match(DIALOGUE, /\(Removed\) showPerspectivePrompt/);
});

test('rashomon no longer claims a caller it never had', () => {
    // getFullWritingPrompt's doc said "Used by AR_SYMMETRIC condition".
    // AR_SYMMETRIC never initialises rashomon-narrative.js at all.
    const body = code(RASHOMON);
    assert.ok(!body.includes('getFullWritingPrompt'));
    assert.match(body, /_getCompleteWritingPrompt\(language\);/, 'still reached the real way');
});

// ---------------------------------------------------------------------------
// The dead argument and the dead input.
// ---------------------------------------------------------------------------

test('the leaderboard is no longer fed a key nothing writes', () => {
    // code() first — the comment recording the removal names the key.
    assert.ok(!/marsvet-class'/.test(code(PROGRESS)), "'marsvet-class' is gone");
    assert.match(code(PROGRESS), /LeaderboardSystem\.init\(\{ teamId: teamName \}\);/);
});

test('nothing in the repo writes that key, which is why it went', () => {
    // Pin the premise, not just the edit — if a writer ever appears, the test
    // should be the thing that says the removal needs revisiting.
    for (const rel of ['ar-app/hub.html', 'ar-app/app.js', 'ar-app/js/leaderboard-system.js',
                       'ar-app/js/session-join.js', 'ar-app/firebase-config.js']) {
        const src = read(rel);
        assert.ok(!/setItem\('marsvet-class'/.test(src), rel + ' now writes it');
    }
});

test('the Low Scaffolding prose reaches the published scenario', () => {
    const body = code(HUB);
    // Collected...
    assert.match(body, /low: \{ template: document\.getElementById\('scaffold-low'\)\?\.value/);
    // ...and no longer dropped: its lines join the LOW hints.
    assert.match(body, /\.\.\.String\(story\.writingTask\.scaffolding\.low\.template \|\| ''\)/);
    assert.match(body, /\.split\('\\n'\)\.map\(l => l\.replace\(\/\^\[-\*•\]\\s\*\/, ''\)\.trim\(\)\)\.filter\(Boolean\)/);
});

test('LOW still never receives a structured template', () => {
    // The manipulation: a fill-in template at LOW would BE the HIGH condition.
    // The fix folds prose into hints precisely so it does not become one.
    const body = code(HUB);
    const at = body.indexOf('low: { hints: [');
    assert.ok(at > 0, 'the converted branch is there');
    const region = body.slice(at, at + 400);
    assert.ok(!/template:/.test(region), 'no template key on the LOW output');
});

// ---------------------------------------------------------------------------
// Clearing a class condition.
// ---------------------------------------------------------------------------

test('clearing a class condition warns when teams are already stamped', () => {
    const body = code(HUB);
    assert.match(body, /async function mcSettingsAssignCondition\(conditionValue\)/,
        'the handler can await a confirm now');
    assert.match(body, /hub\.mc\.settings\.condClearConfirm/);
    assert.match(body, /hub\.mc\.settings\.condClearedTeamsKeep/);
});

test('cancelling leaves the pin and the select alone', () => {
    const body = code(HUB);
    const at = body.indexOf('condClearConfirm');
    const region = body.slice(at, at + 1600);
    assert.match(region, /if \(!ok\) \{/);
    assert.match(region, /mcRenderSettingsSubtab\(\)/, 'the select is reset to the saved value');
    assert.match(region, /condKept/);
    assert.ok(region.indexOf('delete assignments[selected]') > region.indexOf('if (!ok)'),
        'the delete is after the early return, not before it');
});

test('the cleared message is a warning, not a green success', () => {
    // 'warning' also means mcSettingsShowStatus does NOT auto-clear it after
    // 3s — the teacher must be able to read what happened to their teams.
    const body = code(HUB);
    assert.match(body, /_stamped\.length \? 'warning' : 'success'/);
    assert.match(body, /type === 'warning' \? '#A05F12'/, 'the style exists');
});

test('every new hub string is bilingual', () => {
    // Greek is the classroom language; an English fallback on a warning about
    // research arms is not acceptable.
    const i18n = read('ar-app/js/hub-i18n.js');
    for (const key of ['condClearConfirm', 'condClearTitle', 'condClearOk',
                       'condKept', 'condClearedTeamsKeep']) {
        const at = i18n.indexOf("'hub.mc.settings." + key + "'");
        assert.ok(at > 0, key + ' is registered');
        const entry = i18n.slice(at, at + 900);
        assert.match(entry, /en: ['"][^'"]+['"]/, key + ' has English');
        assert.match(entry, /el: ['"][^'"]*[Ͱ-Ͽ][^'"]*['"]/, key + ' has real Greek');
    }
});

test('the confirm keeps the teams stamped on purpose', () => {
    // Wiping every team's arm to match a cleared pin would drop live students
    // out of the 2x2 mid-study. The comment states that, because the next
    // reader's instinct will be to "finish the job".
    assert.match(HUB, /[Cc]learing the pin does NOT unstamp the/);
    assert.match(HUB, /wiping every team's arm mid-study would drop live/);
});
