/**
 * One missing index, three symptoms.
 *
 * Both the hub (`loadActiveSession`) and the orchestration dashboard
 * (`_initClassSession`) run the identical query:
 *
 *     .where('teacherId', '==', uid)
 *     .where('state', 'in', ['active', 'locked'])
 *     .orderBy('startTime', 'desc')
 *     .limit(1)
 *
 * Equality filters plus an orderBy on a DIFFERENT field require a composite
 * index. `firestore.indexes.json` carried no `classSessions` entry at all — not
 * a wrong one, none — so in production the query failed FAILED_PRECONDITION every
 * time.
 *
 * The fallback is what made it invisible. Both call sites caught the error and carried
 * on with the localStorage mirror, which works on the device that started the
 * session and nowhere else. That is precisely the case the dashboard's own
 * comment claims to cover — "a fresh device where the hub never ran" — so the
 * feature silently did not exist. Worse, the UI then rendered the no-session
 * state, offering a Start button: a teacher could open a SECOND class session
 * while their real one was still live, because the dashboard presented "we
 * could not check" as "there is no session".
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
const INDEXES = JSON.parse(read('firestore.indexes.json'));
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const HUB = read('ar-app/hub.html');
const FIREBASE_JSON = JSON.parse(read('firebase.json'));

const classSessionIndexes = () =>
    INDEXES.indexes.filter((i) => i.collectionGroup === 'classSessions');

test('a classSessions composite index exists at all', () => {
    // The finding: there were zero.
    assert.ok(classSessionIndexes().length >= 1,
        'firestore.indexes.json had no classSessions entry whatsoever');
});

test('the index matches the query the code actually runs', () => {
    // Field ORDER matters to Firestore: equalities first, then the ordered
    // field, with the same direction as the orderBy. An index with the right
    // fields in the wrong order serves nothing.
    const idx = classSessionIndexes().find((i) =>
        i.fields.map((f) => f.fieldPath).join(',') === 'teacherId,state,startTime');
    assert.ok(idx, 'expected (teacherId, state, startTime)');
    assert.deepEqual(idx.fields.map((f) => f.order),
        ['ASCENDING', 'ASCENDING', 'DESCENDING'],
        'startTime must be DESCENDING to serve orderBy("startTime","desc")');
    assert.equal(idx.queryScope, 'COLLECTION');
});

test('both call sites still run the query the index was built for', () => {
    // If a call site changes its filters, the index stops covering it — and
    // the failure is silent again. Pinned on both surfaces.
    // Anchored on the FUNCTION, not on the first `collection('classSessions')`
    // in the file — hub.html runs several classSessions queries and the first
    // one is the unrelated className lookup, so an unanchored locator checked
    // the wrong query and failed against correct code.
    const sites = [
        ['dashboard.js', DASH, DASH.indexOf('async _initClassSession()')],
        ['hub.html', HUB, HUB.indexOf('async function loadActiveSession()')],
    ];
    for (const [name, src, fnAt] of sites) {
        assert.notEqual(fnAt, -1, `${name}: the recovery function must still exist`);
        const at = src.indexOf("collection('classSessions')", fnAt);
        assert.notEqual(at, -1, `${name} must still query classSessions`);
        const q = src.slice(at, at + 400);
        assert.match(q, /\.where\('teacherId', '==', /, `${name}: teacherId equality`);
        assert.match(q, /\.where\('state', 'in', /, `${name}: state membership`);
        assert.match(q, /\.orderBy\('startTime', 'desc'\)/, `${name}: ordered by startTime desc`);
    }
});

test('the index file is actually deployed', () => {
    // An index committed to a file nothing deploys is the same as no index.
    assert.equal(FIREBASE_JSON.firestore.indexes, 'firestore.indexes.json');
});

test('no duplicate classSessions index was introduced', () => {
    // Redundant indexes cost write throughput on every classSessions write.
    const sigs = classSessionIndexes().map((i) =>
        i.fields.map((f) => `${f.fieldPath}:${f.order}`).join('|'));
    assert.equal(new Set(sigs).size, sigs.length, 'duplicate index definitions');
});

test('the pure-equality query was NOT given an index it does not need', () => {
    // hub.html also runs className + teacherId with no orderBy. Firestore
    // serves multiple equality filters by merging single-field indexes, so a
    // composite there would be dead weight on every write.
    assert.match(HUB, /\.where\('className', '==', selected\)/,
        'the equality-only query must still exist for this to be the right call');
    const hasClassName = classSessionIndexes().some((i) =>
        i.fields.some((f) => f.fieldPath === 'className'));
    assert.equal(hasClassName, false, 'no composite index should have been added for it');
});

test('a failed recovery is recorded, not swallowed', () => {
    const at = DASH.indexOf('async _initClassSession()');
    assert.notEqual(at, -1);
    const body = DASH.slice(at, DASH.indexOf('_watchClassSessionDoc() {', at));
    assert.match(body, /this\._classSessionRecoveryFailed = true;/,
        'the failure must be observable to the UI');
    assert.match(body, /console\.error/, 'and logged as an error, not a warning');
    assert.ok(!/console\.warn\('\[Dashboard\] Could not load class session/.test(body),
        'the old swallow must be gone');
});

test('the missing-index case names itself', () => {
    // FAILED_PRECONDITION is the one failure a developer can fix in one step,
    // so it should not read like a generic outage on either surface.
    for (const [name, src] of [['dashboard.js', DASH], ['hub.html', HUB]]) {
        assert.match(src, /error\.code === 'failed-precondition'/,
            `${name} must distinguish the missing-index failure`);
        assert.match(src, /composite index/i, `${name} must say what is missing`);
        assert.match(src, /firestore\.indexes\.json/, `${name} must say what to deploy`);
    }
});

test('"could not check" no longer renders as "no session"', () => {
    // The half that reaches a teacher. Offering Start here invites a second
    // live class session alongside the real one.
    const at = DASH.indexOf('updateSessionLockUI() {');
    assert.notEqual(at, -1);
    const body = DASH.slice(at, DASH.indexOf('exportSession() {', at));
    assert.match(body, /\} else if \(this\._classSessionRecoveryFailed\) \{/,
        'the unknown state must be its own branch');
    const branch = body.slice(body.indexOf('} else if (this._classSessionRecoveryFailed) {'));
    // The words go through the page's language layer (dashT, aliased T).
    assert.match(branch, /statusBadge\.textContent = (?:T\('dash\.status\.unknown', )?'Session unknown/,
        'it must say the state is unknown');
    assert.match(branch.slice(0, branch.indexOf('} else {')),
        /startBtn\.style\.display = 'none';/,
        'and must NOT offer to start a second session');
});

test('the flag clears when recovery later succeeds', () => {
    // A sticky failure badge would outlive the problem and become noise.
    assert.match(DASH, /this\._classSessionRecoveryFailed = false;\n            try \{/,
        'each attempt must reset the flag before running');
    assert.match(DASH, /if \(next\) this\._classSessionRecoveryFailed = false;/,
        'adopting a session from a hub tab also resolves the unknown');
});

test('the normal no-session path is untouched', () => {
    // A teacher who genuinely has no session must still get the Start button.
    const at = DASH.indexOf('updateSessionLockUI() {');
    const body = DASH.slice(at, DASH.indexOf('exportSession() {', at));
    const finalElse = body.slice(body.lastIndexOf('} else {'));
    // Beside an end summary (2 Dec 2026) the summary's "Start a new session"
    // stands in for it; with no summary on the page the button shows as
    // before.
    assert.match(finalElse, /startBtn\.style\.display = this\._endSummary \? 'none' : 'inline-flex';/);
    assert.match(finalElse, /statusBadge\.title = '';/,
        'and the unknown-state tooltip must be cleared, not left behind');
});
