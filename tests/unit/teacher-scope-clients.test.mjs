/**
 * The client half of scoping teachers to their own teams: every reader and
 * writer the tightened rules touch still asks the question the rules can
 * answer.
 *
 * firestore.rules now reach a team's records through the team's owner
 * (teacherOwnsTeam), read help requests by a `teacherUid` stamp, and let a
 * team's hints and nudges be read only by the team. Pinned:
 *   1. the help request carries the class's teacher (never the hub's
 *      'unknown' fallback), and the attention queue asks for its own uid;
 *   2. the student's hints/nudges listener waits for a restored user (a
 *      refused listener is cancelled for good), and arms once it has one;
 *   3. the attention queue's `in` chunk fits the rules' 10-document limit,
 *      and the number in the rule's comment is the number in the code.
 *
 * Fails against the unmodified tree: 3 of 3 (no stamp, a listener armed
 * before sign-in, chunks of 30).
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
const IDX = read('ar-app/index.html');
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const APP = read('ar-app/app.js');
const RULES = read('firestore.rules');

function method(src, signature) {
    const at = src.indexOf(signature);
    assert.notEqual(at, -1, `${signature} moved`);
    let depth = 0, i = src.indexOf('{', at);
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}' && --depth === 0) break;
    }
    return src.slice(at, i + 1);
}

test('the help request carries its class\'s teacher, and the queue asks for its own', () => {
    const ctx = method(IDX, 'function getContext() {');
    assert.match(ctx, /var teacherUid = \(live && live\.teacherId\) \|\| \(joined && joined\.teacherUid\) \|\| null;/);
    assert.match(ctx, /if \(teacherUid === 'unknown' \|\| typeof teacherUid !== 'string'\) teacherUid = null;/);
    assert.match(IDX, /if \(ctx\.teacherUid\) doc\.teacherUid = ctx\.teacherUid;/);
    const sub = method(AQ, 'function subscribeAll() {');
    assert.match(sub, /\.where\('classCode', '==', session\.classCode \|\| '__none__'\)\s*\n\s*\.where\('teacherUid', '==', authUid\(\) \|\| '__none__'\)/);
    const rule = RULES.slice(RULES.indexOf('match /help-requests/{requestId} {'));
    const block = rule.slice(0, rule.indexOf('\n    }'));
    assert.match(block, /allow read: if ownsResponseOrAdmin\(\);/);
    assert.match(block, /'resolved', 'teacherUid'\]/);
});

test('the hints listener waits for a restored user, then arms', () => {
    const src = method(APP, '_initTeacherHintsListener() {');
    const teardown = method(APP, '_teardownTeacherHintsListener() {');
    const since = method(APP, '_teacherChannelSinceIso(nowMs) {');
    const listen = method(APP, '_listenTeacherChannel(db, collection, teamId, sinceIso, onSnap, onErr) {');
    let authCb = null, user = null, queried = [];
    const firebase = {
        auth: () => ({ get currentUser() { return user; }, onAuthStateChanged: (cb) => { authCb = cb; return () => { authCb = null; }; } }),
        firestore: () => ({ collection: (c) => { const q = { where: () => q, onSnapshot: () => { queried.push(c); return () => {}; } }; return q; } }),
    };
    // eslint-disable-next-line no-new-func
    const Klass = new Function('firebase', `return class { ${src} ${teardown} ${since} ${listen} _showTeacherHint() {} _playAttentionChime() {} };`)(firebase);
    const app = new Klass();
    app.teamId = 'T001';
    app._initTeacherHintsListener();
    assert.deepEqual(queried, [], 'no query before there is a user: the rules would refuse it, and Firestore cancel it');
    assert.equal(typeof authCb, 'function', 'it waits on the sign-in');
    authCb(null);
    assert.deepEqual(queried, [], 'a signed-out callback is not a user');
    user = { uid: 'stu-1' };
    authCb(user);
    assert.deepEqual(queried.sort(), ['hints', 'nudges']);
});

test('the attention queue chunks to fit the rules\' 10-document limit', () => {
    const limit = Number(AQ.match(/var IN_LIMIT = (\d+);/)[1]);
    assert.equal(limit, 9, 'the caller\'s teachers doc plus one team doc per value');
    const fn = RULES.slice(RULES.indexOf('function teacherOwnsTeam(teamId) {') - 1200, RULES.indexOf('function teacherOwnsTeam(teamId) {'));
    assert.match(fn, /passes for at most 9 teams at once/);
    assert.match(fn, /attention-queue\.js chunks by 9/);
});
