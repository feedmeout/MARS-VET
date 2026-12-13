/**
 * A teammate who joined after you was invisible, all lesson.
 *
 * Measured on the emulator. A teacher places a second student on a team; that
 * student joins, claims a role and goes live. Server-side the team document
 * now reads roster:[2 items] members:[2 items]. On the FIRST student's device:
 *
 *   shell blob ....... {members: 1, rosterSize: 1, maxSize: 3}
 *   TeamSize ......... present 1, assigned 1, capacity 3, forGating 1
 *   decisionSystem ... teamSize 1
 *
 * team-size.js states the project's rule as "CAPACITY FOR SCORING. PRESENCE
 * FOR GATING", and the presence side was answering 1 for a two-person team.
 * Every gate sized by presence therefore ran as if the student were alone:
 * the discuss hold never engaged (it is gated on teamSize > 1), the consensus
 * majority cleared on a single vote, the recorder gate had nobody to wait for,
 * and the role picker sized itself for one.
 *
 * WHY NOTHING NOTICED. The device's roster mirror is written by saveTeamData()
 * from TeamManager's local cache, which is populated at join and never
 * refreshed. The one post-join listener on the team doc had grown from "read
 * nothing but condition" to also catch a student REMOVED from the team — it
 * never learned the other direction. So the mirror was correct exactly once,
 * at the moment the student joined, and a class where students arrive over a
 * couple of minutes is the normal case, not an edge one.
 *
 * The document that listener already holds carries both arrays, so the
 * refresh reads them rather than re-deriving through the cache that is itself
 * the stale thing.
 *
 * After, same journey: blob {members: 2, rosterSize: 2}, forGating 2,
 * decisionSystem.teamSize 2, and the discuss clock runs — 28s, 27s, 25s
 * across the minimise/Vocab/reopen sequence.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();
const TS = read('ar-app/js/team-size.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
const CODE = code(APP);

/** The real _refreshTeamMirrorFromDoc, run against a fake device. */
function device({ blob, stored = { teams: [] }, teamId = 'T001' }) {
    const at = APP.indexOf('\n    _refreshTeamMirrorFromDoc(data) {');
    assert.notEqual(at, -1, 'the method must still be defined');
    const open = APP.indexOf('{', at);
    let depth = 0, end = -1;
    for (let i = open; i < APP.length; i++) {
        if (APP[i] === '{') depth++;
        else if (APP[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    const store = new Map();
    if (blob !== undefined) store.set('marsvet-team', JSON.stringify(blob));
    let teamManagerData = JSON.parse(JSON.stringify(stored));
    const ctx = {
        console: { warn() {}, error() {}, log() {} },
        JSON, Array, Number, Object, String, isFinite,
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        TeamManager: {
            getStoredData: () => JSON.parse(JSON.stringify(teamManagerData)),
            setStoredData: (d) => { teamManagerData = JSON.parse(JSON.stringify(d)); },
        },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    const fn = vm.runInContext(
        '(function (data) {' + APP.slice(open + 1, end) + '})', ctx);
    let startButtonRepaints = 0;
    const self = {
        teamId,
        updateStartButton() { startButtonRepaints++; },
    };
    return {
        run: (data) => fn.call(self, data),
        blob: () => (store.has('marsvet-team') ? JSON.parse(store.get('marsvet-team')) : null),
        teams: () => teamManagerData,
        repaints: () => startButtonRepaints,
    };
}

const BLOB = {
    teamId: 'T001', teamName: 'Team Cosmos', teamCode: 'MARS-J6GG',
    teamMembers: ['s1@test.com'], teamRosterSize: 1, teamMaxSize: 3,
    role: 'navigator', roleWeek: 1, specialization: 'hvac', isCaptain: true,
};

// ── the behaviour ────────────────────────────────────────────────────────

test('a teammate who joins later reaches the device', () => {
    const d = device({ blob: BLOB });
    assert.equal(d.run({ members: ['s1@test.com', 's2@test.com'],
                         roster: ['s1@test.com', 's2@test.com'], maxSize: 3 }), true);
    assert.equal(d.blob().teamMembers.length, 2);
    assert.equal(d.blob().teamRosterSize, 2);
});

test('and this device\'s OWN state is not clobbered by the team doc', () => {
    // role, roleWeek and specialization live in the same blob and are not in
    // the team document. Rewriting it wholesale would silently drop the
    // student's role mid-lesson.
    const d = device({ blob: BLOB });
    d.run({ members: ['s1@test.com', 's2@test.com'], roster: ['s1@test.com', 's2@test.com'] });
    const b = d.blob();
    assert.equal(b.role, 'navigator');
    assert.equal(b.roleWeek, 1);
    assert.equal(b.specialization, 'hvac');
    assert.equal(b.isCaptain, true);
    assert.equal(b.teamCode, 'MARS-J6GG');
});

test('TeamManager\'s cache is refreshed too, or the next save undoes it', () => {
    // saveTeamData() re-derives the mirror from that cache. Leaving it stale
    // would put the old numbers straight back on the next role change.
    const d = device({
        blob: BLOB,
        stored: { teams: [{ id: 'T001', members: ['s1@test.com'], roster: ['s1@test.com'], maxSize: 3 }] },
    });
    d.run({ members: ['s1@test.com', 's2@test.com'], roster: ['s1@test.com', 's2@test.com'], maxSize: 3 });
    const t = d.teams().teams[0];
    assert.equal(t.members.length, 2);
    assert.equal(t.roster.length, 2);
});

test('an unchanged document is not a write', () => {
    // The listener fires on every team-doc change, including the condition
    // writes it was originally added for.
    const d = device({ blob: BLOB });
    assert.equal(d.run({ members: ['s1@test.com'], roster: ['s1@test.com'], maxSize: 3 }), false);
    assert.equal(d.repaints(), 0, 'and no repaint either');
});

test('an EMPTY roster never overwrites a real count', () => {
    // "The teacher has not placed anyone" must not become teamRosterSize 0,
    // which would deadlock every gate from the other direction.
    const d = device({ blob: { ...BLOB, teamRosterSize: 3 } });
    d.run({ members: ['s1@test.com'], roster: [], maxSize: 3 });
    assert.equal(d.blob().teamRosterSize, 3);
});

test('another team\'s blob is left alone', () => {
    // A device that has moved on to a different team must not have the old
    // team's roster written into it.
    const d = device({ blob: { ...BLOB, teamId: 'T999' } });
    assert.equal(d.run({ members: ['a', 'b'], roster: ['a', 'b'] }), false);
    assert.equal(d.blob().teamMembers.length, 1);
});

test('nothing to mirror into is not an error', () => {
    const d = device({ blob: undefined });
    assert.equal(d.run({ members: ['a', 'b'], roster: ['a', 'b'] }), false);
});

test('junk in the document cannot corrupt the mirror', () => {
    for (const bad of [null, undefined, {}, { members: 'two' }, { roster: 7 },
                       { maxSize: 'big' }, { members: null, roster: null }]) {
        const d = device({ blob: BLOB });
        assert.doesNotThrow(() => d.run(bad), 'bad doc: ' + JSON.stringify(bad));
        assert.equal(d.blob().teamMembers.length, 1, 'bad doc: ' + JSON.stringify(bad));
    }
});

test('the role picker is repainted when the team grows', () => {
    // A teammate arriving mid-setup must free up the seats they do not hold.
    const d = device({ blob: BLOB });
    d.run({ members: ['s1@test.com', 's2@test.com'], roster: ['s1@test.com', 's2@test.com'] });
    assert.equal(d.repaints(), 1);
});

// ── the wiring ───────────────────────────────────────────────────────────

test('the refresh is called from the ONE post-join team listener', () => {
    const at = CODE.indexOf("firebase.firestore().collection('teams').doc(this.teamId)");
    assert.notEqual(at, -1, 'the listener must still be there');
    const region = CODE.slice(at, CODE.indexOf('}, (err) =>', at));
    assert.match(region, /this\._refreshTeamMirrorFromDoc\(data\);/);
    // After the removal checks — a student who is gone has no roster to sync.
    const gone = region.indexOf('this._onTeamMembershipLost');
    const refresh = region.indexOf('_refreshTeamMirrorFromDoc');
    assert.ok(gone !== -1 && gone < refresh,
        'membership loss is decided first');
});

test('the premise — gating really does read the mirror', () => {
    // If TeamSize ever stops reading the blob, refreshing it becomes
    // pointless and the test should be what says so.
    const b = code(TS);
    assert.match(b, /var STORAGE_KEY = 'marsvet-team';/);
    assert.match(b, /var members = b && b\.teamMembers;/, 'present() reads it');
    assert.match(b, /var stored = b && parseInt\(b\.teamRosterSize, 10\);/, 'assigned() reads it');
    assert.match(b, /return Math\.max\(p, a\);/, 'forGating takes the larger');
});

test('and the decision system sizes its gates from that answer', () => {
    const ds = code(read('ar-app/js/decision-system.js'));
    assert.match(ds, /window\.TeamSize\.forGating\(\s*Array\.isArray\(this\.teamMembers\) \? this\.teamMembers : null, this\.teamId\)/);
    assert.match(ds, /this\.teamSize > 1/, 'the discuss hold is gated on it');
});
