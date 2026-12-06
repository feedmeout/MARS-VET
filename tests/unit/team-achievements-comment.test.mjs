/**
 * getTeamAchievements' doc comment said "the callers render the locked
 * badge set"; the only shipped caller switches that card off.
 *
 * The fix rewrote the comment to admit the function returns [] outside demo
 * mode, and justified keeping the ACHIEVEMENTS engine on the grounds that
 * the student view renders the locked badges from it. It does not: the
 * callers are LeaderboardUI.renderStudentDashboard and getWeeklySnapshot
 * (which feeds the same renderer), the badge card there is gated by
 * `showAchievements`, and the one page that calls renderStudentDashboard —
 * student-progress.html — passes `showAchievements: false` because the
 * Growth tab draws its own static achievements-grid (data-achv ids that are
 * not LeaderboardSystem.ACHIEVEMENTS). So in real mode no caller renders the
 * badge set, locked or otherwise.
 *
 * Observed by grepping ar-app for getTeamAchievements and
 * renderStudentDashboard: two callers in the leaderboard files, one page,
 * one options object, showAchievements:false.
 *
 * Fixed by correcting the comment (and the r43 test header that repeated
 * the claim). Deliberately NOT changed: the ACHIEVEMENTS table, the badge
 * card in leaderboard-ui.js and the Growth tab grid — the project rule is
 * no destruction, and wiring the card is a product decision.
 *
 * Fails against the unmodified tree: case 1 (1 of 2).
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

const SYS = read('ar-app/js/leaderboard-system.js');
const UI = read('ar-app/js/leaderboard-ui.js');
const PAGE = read('ar-app/student-progress.html');

/** The block comment immediately preceding `signature`. */
function commentBefore(src, signature) {
    const at = src.indexOf(signature);
    assert.ok(at !== -1, signature + ' not found');
    const open = src.lastIndexOf('/**', at);
    return src.slice(open, at);
}

test('case 1: the comment no longer claims a caller renders the badge set', () => {
    const c = commentBefore(SYS, '    async getTeamAchievements(teamId) {');
    assert.match(c, /always \[\]/);
    assert.ok(!/callers render the locked badge set/.test(c), 'the disproved claim is back');
    assert.match(c, /showAchievements:false/);
    assert.match(c, /never\s*\n?\s*\*?\s*rendered in real mode/);
});

test('case 2: the premise — the only page caller suppresses the card, and the renderer honours it', () => {
    const calls = PAGE.match(/LeaderboardUI\.renderStudentDashboard\(/g) || [];
    assert.equal(calls.length, 1, 'student-progress.html is the one page caller');
    const at = PAGE.indexOf('LeaderboardUI.renderStudentDashboard(');
    const opts = PAGE.slice(at, PAGE.indexOf('});', at));
    assert.match(opts, /showAchievements:\s*false/);
    assert.match(UI, /const showAchievements = !options \|\| options\.showAchievements !== false;/);
    assert.match(UI, /\$\{showAchievements \? `/);
    // The Growth tab's badges are the page's own markup, not ACHIEVEMENTS.
    assert.match(PAGE, /id="achievements-grid"/);
    assert.ok(!/LeaderboardSystem\.ACHIEVEMENTS/.test(PAGE));
});
