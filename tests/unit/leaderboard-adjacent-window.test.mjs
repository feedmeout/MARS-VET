/**
 * Students see only the two pseudonymised teams adjacent to their own.
 *
 * Paper 3 (Competency cultivation): "a deliberate ethical-visibility choice:
 * students see only the two pseudonymised teams adjacent to their own,
 * whereas educators see the full standings."
 *
 * What the platform did instead:
 *
 *   - LeaderboardSystem.getAdjacentTeams(teamId, range = 2) gave an AR
 *     student a ±2 window — up to FOUR other teams;
 *   - the paper-arm view (LeaderboardUI.renderClassStandings, reached from
 *     student-progress.html) listed the WHOLE class, every other team
 *     pseudonymised but every rank and score shown — the teacher's view.
 *
 * Now both arms show the same window: the student's own team and the one
 * team on either side (range 1). A paper student whose team is not in the
 * published list has no position to centre on and sees no other team.
 *
 * The engine and the UI run in node:vm; the published snapshot is stubbed at
 * getAllTeams, which is what both views read.
 *
 * Fails against the unmodified tree: 7 of 7.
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
const LBS = read('ar-app/js/leaderboard-system.js');
const LBUI = read('ar-app/js/leaderboard-ui.js');
const PROGRESS = read('ar-app/student-progress.html');

/** Seven ranked teams, as the published snapshot hands them over. */
const TEAMS = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Indigo', 'Violet']
    .map((name, i) => ({ teamId: name, teamName: name, rank: i + 1, compositeScore: 90 - i * 10,
        breakdown: {}, progressDelta: 0 }));

function load() {
    const store = new Map();
    const ls = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const elements = new Map();
    const win = {};
    const ctx = {
        window: win,
        localStorage: ls,
        document: {
            readyState: 'complete', addEventListener() {},
            getElementById: (id) => {
                if (!elements.has(id)) elements.set(id, { id, innerHTML: '' });
                return elements.get(id);
            },
        },
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    win.localStorage = ls;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(LBS, ctx, { filename: 'leaderboard-system.js' });
    vm.runInContext(LBUI, ctx, { filename: 'leaderboard-ui.js' });
    vm.runInContext('globalThis.LeaderboardSystem = window.LeaderboardSystem;', ctx);
    const LB = win.LeaderboardSystem;
    LB.getAllTeams = async () => TEAMS.map((t) => ({ ...t }));
    return { LB, UI: win.LeaderboardUI, el: (id) => ctx.document.getElementById(id) };
}

const rowsOf = (html) => [...html.matchAll(/<span class="lb8-rank-name">([^<]*)<\/span>/g)].map((m) => m[1]);
const ranksOf = (html) => [...html.matchAll(/<span class="lb8-rank-num">#(\d+)<\/span>/g)].map((m) => Number(m[1]));

test('the student window is ±1 by default — two adjacent teams, not four', async () => {
    const { LB } = load();
    assert.match(LBS, /async getAdjacentTeams\(teamId, range = 1\)/);
    const mid = await LB.getAdjacentTeams('Green');
    assert.deepEqual(mid.adjacentTeams.map((t) => t.teamId), ['Yellow', 'Blue'],
        'exactly the team above and the team below');
    assert.deepEqual({ ...mid.visibleRange }, { start: 3, end: 5 });
    assert.equal(mid.totalTeams, 7, 'the class size is still stated');
    // Every other team is pseudonymised, never its real name.
    for (const t of mid.adjacentTeams) {
        assert.ok(LB.ANONYMOUS_NAMES.includes(t.displayName));
        assert.notEqual(t.displayName, t.teamName);
    }
    // At the edges the window is clipped, never widened to make up the count.
    const top = await LB.getAdjacentTeams('Red');
    assert.deepEqual(top.adjacentTeams.map((t) => t.teamId), ['Orange']);
    const bottom = await LB.getAdjacentTeams('Violet');
    assert.deepEqual(bottom.adjacentTeams.map((t) => t.teamId), ['Indigo']);
});

test('the header comment no longer promises a ±2 window', () => {
    assert.ok(!/±2/.test(LBS), 'leaderboard-system.js still describes ±2');
    assert.ok(!/±2/.test(LBUI), 'leaderboard-ui.js still describes ±2');
    assert.match(LBS.slice(0, 600), /two teams adjacent to their own \(±1\)/);
});

test('the paper-arm view shows the same ±1 window, not the whole class', async () => {
    const { UI, el } = load();
    await UI.renderClassStandings('box', { teamName: 'Green' });
    const html = el('box').innerHTML;
    const rows = rowsOf(html);
    assert.equal(rows.length, 3, 'own team plus the two adjacent ones:\n' + html);
    assert.deepEqual(ranksOf(html), [3, 4, 5]);
    assert.ok(rows[1].startsWith('Green'), 'the own team is named, in the middle');
    // The two neighbours are pseudonymised; no other team's real name appears.
    for (const name of ['Red', 'Orange', 'Yellow', 'Blue', 'Indigo', 'Violet']) {
        assert.ok(!html.includes('>' + name), `${name} leaked into the paper view`);
    }
    assert.match(html, /\(Teams 3-5 of 7\)/, 'the window is stated the way the AR view states it');
});

test('at the top of the table the paper window is clipped, as the AR one is', async () => {
    const { UI, el } = load();
    await UI.renderClassStandings('box', { teamName: 'Red' });
    assert.deepEqual(ranksOf(el('box').innerHTML), [1, 2]);
    await UI.renderClassStandings('box', { teamName: 'Violet' });
    assert.deepEqual(ranksOf(el('box').innerHTML), [6, 7]);
});

test('a paper team missing from the published list sees no other team', async () => {
    const { UI, el } = load();
    await UI.renderClassStandings('box', { teamName: 'Not Published Yet' });
    const html = el('box').innerHTML;
    assert.deepEqual(rowsOf(html), [], 'no rows: the full standings are the teacher\'s view');
    assert.match(html, /once your teacher publishes it/);
    assert.ok(!/lb8-empty-box--error/.test(html), 'a calm empty state, not an error');
    // And no team name at all.
    await UI.renderClassStandings('box', {});
    assert.deepEqual(rowsOf(el('box').innerHTML), []);
});

test('the new empty-state key exists in both tables, in both languages', () => {
    for (const rel of ['ar-app/js/login-i18n.js', 'ar-app/js/hub-i18n.js']) {
        assert.match(read(rel), /'paper\.standings\.notListed':\s*\{ en: "[^"]+",\s*el: '[^']+' \}/, rel);
    }
});

test('student-progress.html still routes paper students to the class-standings view', () => {
    assert.match(PROGRESS, /LeaderboardUI\.renderClassStandings\('student-leaderboard-container', \{ teamName: teamName \}\)/);
    assert.ok(!/±2/.test(PROGRESS));
});
