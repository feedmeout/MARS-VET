/**
 * The achievement engine and four LeaderboardUI entry points are not
 * wired, and their comments said otherwise.
 *
 * LeaderboardSystem.checkAchievements / saveAchievements have no caller in
 * the app; the only writer of stored.achievements is loadMockData (demo), so
 * getTeamAchievements returns [] for every real team and the ACHIEVEMENTS
 * conditions never run. LeaderboardUI.compareTeams (no page renders the
 * lb-compare-team1/2 selects), viewTeam and markAddressed (log-only stubs)
 * and showSessionSummary (the "Session Complete!" modal, which also lacks
 * role="dialog", a focus trap and Escape handling) have no caller either —
 * hub.html only carries the modal's CSS. Their doc comments read as live
 * ("Check achievements for a team", "Save new achievements", "SESSION
 * SUMMARY MODAL").
 *
 * Observed by grepping ar-app (html onclick attributes included) for each
 * name: no hit outside the two leaderboard files.
 *
 * Fixed by correcting the comments: each is now marked NOT WIRED with the
 * consequence stated. Deliberately NOT deleted — the project rule is
 * no destruction; ACHIEVEMENTS is referenced by renderStudentDashboard's
 * badge card (though the only shipped caller, student-progress.html, passes
 * showAchievements:false and draws its own static badge grid on the Growth
 * tab, so the card never renders in real mode — the fix corrected the comment
 * that claimed otherwise), getTeamAchievements is live, _renderComparison and
 * closeModal are reachable through the unwired methods, and hub.html's
 * .lb-modal-* / .lb-summary-* CSS is markup the fix does not touch.
 * Wiring showSessionSummary is a product decision that first needs the
 * dialog semantics above.
 *
 * Fails against the unmodified tree: 2 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const SYS = read('ar-app/js/leaderboard-system.js');
const UI = read('ar-app/js/leaderboard-ui.js');

/** Every .js/.html under ar-app except vendor bundles and the two files themselves. */
function appSources() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const p = join(dir, name);
            if (name === 'vendor' || name === 'node_modules') continue;
            if (statSync(p).isDirectory()) { walk(p); continue; }
            if (!/\.(js|html)$/.test(name)) continue;
            if (/leaderboard-(system|ui)\.js$/.test(name)) continue;
            out.push(p);
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out;
}

/** A method's leading comment block: the text between the previous `},` and its signature. */
function commentBefore(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    const prevEnd = src.lastIndexOf('\n    },', at);
    return src.slice(prevEnd, at);
}

test('the premise — nothing in the app calls any of the six', () => {
    // Pin the premise, not just the comments: if a caller ever appears, the
    // premise test is what says the NOT WIRED notes need revisiting.
    const names = ['checkAchievements', 'saveAchievements', 'compareTeams',
                   'viewTeam(', 'markAddressed(', 'showSessionSummary'];
    for (const file of appSources()) {
        const src = readFileSync(file, 'utf8');
        for (const n of names) {
            assert.ok(!src.includes(n), file + ' now references ' + n);
        }
    }
});

test('the system comments say the engine is not wired', () => {
    assert.match(commentBefore(SYS, '    checkAchievements(metrics, history = []) {'), /NOT WIRED/);
    assert.match(commentBefore(SYS, '    saveAchievements(teamId, achievements) {'), /NOT WIRED/);
    assert.match(commentBefore(SYS, '    async getTeamAchievements(teamId) {'), /always \[\]/);
    // And the premise the note rests on: the system file itself never calls
    // saveAchievements either (comments stripped, definition excluded).
    const code = SYS.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')
        .replace('saveAchievements(teamId, achievements) {', '');
    assert.ok(!/saveAchievements\(/.test(code),
        'the only mention of saveAchievements( is its own definition');
});

test('the UI comments say the four entry points are not wired', () => {
    assert.match(commentBefore(UI, '    compareTeams() {'), /NOT WIRED/);
    assert.match(commentBefore(UI, '    viewTeam(teamId) {'), /NOT WIRED/);
    assert.match(commentBefore(UI, '    showSessionSummary(metrics, achievements) {'), /NOT WIRED/);
    assert.match(commentBefore(UI, '    showSessionSummary(metrics, achievements) {'), /role="dialog"/);
});
