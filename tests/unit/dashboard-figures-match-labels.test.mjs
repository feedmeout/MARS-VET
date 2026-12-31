/**
 * Two numbers the orchestration dashboard shows a teacher say what their labels
 * say.
 *
 * 1. "TURN BALANCE" MEASURES TURNS, NOT ATTENDANCE.
 *
 *    updateCollaborationChart must not read session.collaborationMetrics.turnTaking:
 *    no writer puts it on a session document (la-module stamps collaborationMetrics
 *    as { interdependenceScore, infoSharingEvents, interdependenceComponents } and
 *    nothing else; turnTaking lives only in cases-framework's in-memory state). A
 *    dead first branch would make every session fall through to `+= 1`, one per
 *    member present, so a four-member team would ALWAYS read 100% and a
 *    25/25/25/25 doughnut however lopsided the real collaboration was. Turn balance
 *    is the figure a teacher uses to decide which team to walk over to.
 *
 *    It counts the canonical contribution events, the same set the research export
 *    and the leaderboard count, so the live impression and the published number
 *    cannot disagree, and shows a dash when nobody has taken a measurable turn yet,
 *    the house rule for Info Integration on the same panel.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const PAGE = read('ar-app/teacher-dashboard/index.html');
const CSS = read('ar-app/teacher-dashboard/dashboard.css');
const CT = read('ar-app/js/contribution-types.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

/** Balanced-brace extraction of one object-literal method. */
function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' must still be defined');
    const open = src.indexOf('{', at + sig.length);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/** A dashboard stub carrying the REAL counting methods. */
function board() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, Object, Number, Set, Math, String, Date };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(CT, ctx, { filename: 'contribution-types.js' });
    const src = [
        method(DASH, '_lessonEvents(groupId) {'),
        method(DASH, '_teamTurnCounts(groupId) {'),
        method(DASH, '_teamEventStats(groupId) {'),
        method(DASH, '_recordTeamEvent(event) {'),
        method(DASH, '_countForTeam(groupId, record) {'),
    ].join('\n');
    // Parenthesised: a class DECLARATION evaluates to undefined, so
    // runInContext would hand back nothing to construct.
    const Board = vm.runInContext(
        '(class B {\n'
        + '  constructor() { this._teamEvents = []; this.groups = {}; }\n'
        + '  _eventGroupId(r) { return r.teamName || r.sessionId || null; }\n'
        + '  _eventTimestampMs() { return 1000; }\n'
        + src.replace(/^\s{4}/gm, '  ') + '\n})',
        ctx);
    return new Board();
}

/**
 * Objects built inside the vm realm carry that realm's Object.prototype, and
 * assert.deepEqual (strict) compares prototypes — so a structurally identical
 * result fails with "same structure but not reference-equal". Copy out first.
 */
const plain = (o) => JSON.parse(JSON.stringify(o));

const ev = (over = {}) => Object.assign({
    eventId: 'e' + Math.random().toString(36).slice(2),
    sessionId: 's1', teamName: 'Team Cosmos',
    eventType: 'cases_collaborative_contribution',
    data: { role: 'navigator' },
}, over);

// ── 1. turn balance ──────────────────────────────────────────────────────

test('turns are counted per role from the contribution stream', () => {
    const b = board();
    b._recordTeamEvent(ev());
    b._recordTeamEvent(ev());
    b._recordTeamEvent(ev({ data: { role: 'recorder' } }));
    assert.deepEqual(plain(b._teamTurnCounts('Team Cosmos')),
        { navigator: 2, narrator: 0, recorder: 1, critic: 0 });
});

test('merely being present is no longer a turn', () => {
    // The defect in one assertion: an event with a role but no contribution
    // (a location_visit, say) must not put a slice on the doughnut.
    const b = board();
    b._recordTeamEvent(ev({ eventType: 'location_visit' }));
    b._recordTeamEvent(ev({ eventType: 'session_start' }));
    assert.deepEqual(plain(b._teamTurnCounts('Team Cosmos')),
        { navigator: 0, narrator: 0, recorder: 0, critic: 0 });
});

test('it counts the SAME set the export and the leaderboard count', () => {
    const b = board();
    for (const t of ['cases_collaborative_contribution', 'cases_info_sharing', 'decision_vote']) {
        b._recordTeamEvent(ev({ eventType: t }));
    }
    assert.equal(b._teamTurnCounts('Team Cosmos').navigator, 3);
    assert.match(code(DASH), /const CT = window\.MARSVET_ContributionTypes;/);
    assert.match(code(DASH), /if \(CT && !CT\.has\(ev\.eventType\)\) continue;/);
});

test('another team\'s turns stay on that team', () => {
    const b = board();
    b._recordTeamEvent(ev());
    b._recordTeamEvent(ev({ teamName: 'Team Orion', data: { role: 'critic' } }));
    assert.equal(b._teamTurnCounts('Team Cosmos').navigator, 1);
    assert.equal(b._teamTurnCounts('Team Cosmos').critic, 0);
    assert.equal(b._teamTurnCounts('Team Orion').critic, 1);
});

test('an unknown role is not silently made a fifth slice', () => {
    // It is a bug upstream, and widening the chart would hide it.
    const b = board();
    b._recordTeamEvent(ev({ data: { role: 'observer' } }));
    assert.deepEqual(plain(b._teamTurnCounts('Team Cosmos')),
        { navigator: 0, narrator: 0, recorder: 0, critic: 0 });
});

test('with no turns measured, the bar shows a dash rather than 100%', () => {
    const fn = code(method(DASH, 'updateCollaborationChart(group) {'));
    assert.match(fn, /const turnCounts = this\._teamTurnCounts\(group\.id\);/);
    assert.match(fn, /balanceValue\.textContent = balance == null \? '—' : `\$\{balance\}%`/);
    assert.ok(!/collaborationMetrics\?\.turnTaking/.test(fn),
        'the field no writer has ever set must be gone');
});

test('the premise — nothing writes turnTaking onto a session doc', () => {
    // If a writer ever appears, the fix above should be revisited rather
    // than left as a stale assumption.
    const la = code(read('ar-app/analytics/la-module.js'));
    const at = la.indexOf('out.collaborationMetrics = {');
    assert.notEqual(at, -1);
    const stamped = la.slice(at, la.indexOf('};', at));
    assert.ok(!/turnTaking/.test(stamped),
        'la-module now stamps turnTaking — the dashboard could read it directly');
});

// ── 2. the tiles that could shrink ───────────────────────────────────────

test('the tiles accumulate instead of being summed over the buffer', () => {
    const b = board();
    b._recordTeamEvent(ev({ eventType: 'writing_submission', data: { role: 'recorder', wordCount: 40 } }));
    b._recordTeamEvent(ev({ eventType: 'hint_usage' }));
    assert.deepEqual(plain(b._teamEventStats('Team Cosmos')), { wordsSubmitted: 40, hintsUsed: 1 });
});

test('and they SURVIVE the buffer evicting the events they came from', () => {
    // The defect, reproduced: fill past the 500 cap and the early submission
    // is gone from _teamEvents. The total must not move.
    const b = board();
    b._recordTeamEvent(ev({ eventType: 'writing_submission', data: { role: 'recorder', wordCount: 40 } }));
    for (let i = 0; i < 600; i++) b._recordTeamEvent(ev({ teamName: 'Team Orion' }));
    assert.ok(b._teamEvents.length <= 500, 'the buffer really did evict');
    assert.ok(!b._teamEvents.some((r) => r.wordCount === 40), 'and the submission really is gone');
    assert.equal(b._teamEventStats('Team Cosmos').wordsSubmitted, 40,
        'a figure labelled as a total must never go down');
});

test('one event delivered twice is counted once', () => {
    const b = board();
    const e = ev({ eventType: 'writing_submission', data: { role: 'recorder', wordCount: 25 } });
    b._recordTeamEvent(e);
    b._recordTeamEvent(e);
    assert.equal(b._teamEventStats('Team Cosmos').wordsSubmitted, 25);
});

test('an event with no eventId is still counted', () => {
    // Records from before that field existed must not be silently dropped by
    // the dedupe.
    const b = board();
    b._recordTeamEvent(ev({ eventId: undefined, eventType: 'hint_usage' }));
    assert.equal(b._teamEventStats('Team Cosmos').hintsUsed, 1);
});

test('the label says which window the figure covers', () => {
    // Both count from the lesson's start, also after a reload
    // (attention-queue.js eventsSince, _readHintsSent), and hold no other lesson.
    // Each word in its own span for the teacher language layer (data-i18n).
    assert.match(PAGE, /Words Submitted(?:<\/span>)?\s*\n\s*<span class="stat-qualifier"[^>]*>in the lesson<\/span>/);
    assert.match(PAGE, /Hints Used(?:<\/span>)?\s*\n\s*<span class="stat-qualifier"[^>]*>in the lesson<\/span>/);
    assert.match(CSS, /\.stat-qualifier \{/, 'and it is styled to read as a qualifier');
});

test('the qualifier is visible text, not a tooltip', () => {
    // title= never surfaces on a tablet, which is what a teacher runs a
    // lesson from.
    assert.ok(!/title="[^"]*in the lesson/i.test(PAGE));
    const rule = CSS.slice(CSS.indexOf('.stat-qualifier {'));
    assert.match(rule.slice(0, 200), /display: block;/);
});

test('the dashboard loads the canonical list, before dashboard.js', () => {
    // Anchored on the SCRIPT TAGS. `dashboard.js` is named in four comments
    // higher up the page, and matching the first mention put the comparison
    // hundreds of lines above either tag.
    const canon = PAGE.indexOf('<script src="../js/contribution-types.js">');
    const dash = PAGE.indexOf('<script src="dashboard.js">');
    assert.ok(canon > 0, 'without it the turn counter falls back to counting everything');
    assert.ok(dash > 0, 'the dashboard script tag must still be there');
    assert.ok(dash > canon, 'the canon must be defined before dashboard.js runs');
});
