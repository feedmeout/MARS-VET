/**
 * Grading names the student for their own teacher in a class without a
 * research arm; a study class keeps the pseudonym (review/REPORT.md,
 * decision 15).
 *
 * What was wrong: a team report's card said "Submitted by: S903", the
 * submitter's research pseudonym. A teacher grading their own class could not
 * tell who that was (user test of 2 Dec 2026: p1, p5 "a code, not a name").
 *
 * How it was seen: the user test (sessions/p1-partner and p5-teacher-phone,
 * Grading tab) and the decision taken on it.
 *
 * The fix: mcGradingStudentName(pseudonym, teamId, className) finds the
 * submitter on their team (members carry the pseudonym and the e-mail) and
 * names them from the class's student list, else from the member's own name;
 * it keeps the pseudonym for a class pinned to a research arm, for a team
 * carrying an arm, and whenever no name is known. The Grading tab reads the
 * class's student list itself when no Teams tab has, then draws the cards
 * again.
 *
 * Fails against the unmodified tree: 3 of 3.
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
const HUB = readFileSync(resolve(repo, 'ar-app/hub.html'), 'utf8');

function fn(sig) {
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, `${sig} must be in hub.html`);
    let depth = 0, i = HUB.indexOf('{', at), inStr = null, inLine = false;
    for (; i < HUB.length; i++) {
        const c = HUB[i];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (!inStr && c === '/' && HUB[i + 1] === '/') { inLine = true; i++; continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return HUB.slice(at, i + 1);
}

function namer({ pins = {}, teams = [], students = null }) {
    const window = {
        TeamManager: { getAllTeams: () => teams },
        MCStudentRoster: { _students: students },
    };
    const ctx = { window, TeamManager: window.TeamManager, MCStudentRoster: window.MCStudentRoster, getConditionAssignments: () => pins, String, Array };
    vm.createContext(ctx);
    vm.runInContext(fn('function mcGradingStudentName(pid, teamId, className) {') + ';window.name = mcGradingStudentName;', ctx);
    return window.name;
}

const team = (over = {}) => Object.assign({
    id: 'T005', name: 'Team A', classId: 'C01', condition: null,
    members: [{ id: 'S903', name: 'Student S903', email: 'maria@school.gr' }, { id: 'S904', name: 'Nikos P.', email: 'nikos@school.gr' }],
}, over);

test('a class without an arm: the student\'s name, from the class\'s list, else the member\'s own', () => {
    const name = namer({ teams: [team()], students: [{ email: 'maria@school.gr', name: 'Maria Papadaki' }] });
    assert.equal(name('S903', 'T005', 'HVAC 2B'), 'Maria Papadaki');
    assert.equal(name('S904', 'T005', 'HVAC 2B'), 'Nikos P.', 'not on the list: the name the member carries');
    // The app's own placeholder name is no name: the pseudonym stays.
    assert.equal(namer({ teams: [team()], students: [] })('S903', 'T005', 'HVAC 2B'), 'S903');
    assert.equal(name('S999', 'T005', 'HVAC 2B'), 'S999', 'nobody on the team carries it');
});

test('a study class keeps the pseudonym', () => {
    const students = [{ email: 'maria@school.gr', name: 'Maria Papadaki' }];
    assert.equal(namer({ teams: [team()], students, pins: { 'HVAC 2B': { condition: 'AR_ASYMMETRIC' } } })('S903', 'T005', 'HVAC 2B'), 'S903', 'a class pinned to an arm');
    assert.equal(namer({ teams: [team({ condition: 'PAPER_SYMMETRIC' })], students })('S903', 'T005', 'HVAC 2B'), 'S903', 'a team carrying an arm');
});

test('the Grading card uses it, and reads the teams and the student list when no Teams tab has', () => {
    assert.match(HUB, /const contributors = \[\.\.\.new Set\(g\.subs\.map\(s => mcGradingStudentName\(s\.who, s\.teamId, selected\)\)\.filter\(Boolean\)\)\];/);
    // Once per class, outside a study, and only while a submitter is shown by
    // a pseudonym; drawn again only when a name came in (a card the teacher
    // reads is not redrawn for nothing).
    assert.match(HUB, /const _unnamed = enriched\.filter\(s => s && s\.who && s\.who !== _unknown\s*&& mcGradingStudentName\(s\.who, s\.teamId, selected\) === s\.who\);/);
    assert.match(HUB, /if \(!_asked\[selected\] && !_pins\[selected\] && _unnamed\.length\) \{/);
    assert.match(HUB, /jobs\.push\(MCStudentRoster\._load\(\)\);/);
    assert.match(HUB, /jobs\.push\(TeamManager\.refreshClassTeamsFromCloud\(_spec\)\);/);
    assert.match(HUB, /const named = _unnamed\.some\(s => mcGradingStudentName\(s\.who, s\.teamId, selected\) !== s\.who\);\s*if \(named && still === selected && mcActiveSubtab === 'grading' && !_stale\(\)\) mcLoadPendingSubmissions\(\{ reuseReads: true \}\);/);
});
