/**
 * A reload during team placement gets the roster from cache first. A server
 * confirmation with identical members changes only the snapshot metadata.
 * Wait for that confirmation before joining, even when nobody edits the team.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const src = appSource();

function returningStudent() {
    const email = 'student@example.org';
    const team = { id: 'T001', captainId: 'teacher', roster: [email], members: [] };
    const docs = [{ data: () => team }];
    let next, metadata;
    const query = {
        where: () => query,
        onSnapshot(first, second) {
            metadata = first.includeMetadataChanges;
            next = typeof first === 'function' ? first : second;
            return () => { next = null; };
        }
    };
    const scope = {
        firebase: { firestore: () => ({ collection: () => query }), auth: () => ({ currentUser: { email } }) },
        window: {}, AMBIGUOUS: {}
    };
    const joins = [];
    const app = { joinTeamAsNonCaptain: t => joins.push(t.id) };
    for (const name of ['_armRosterWatch', '_teardownRosterWatch', '_onRosterSnapshot', '_pickRosterTeam']) {
        app[name] = loadMethod(src, name, scope);
    }
    app._armRosterWatch(email);
    next({ docs, metadata: { fromCache: true } });
    return { joins, confirm(unchanged) {
        if (next && (metadata || !unchanged)) next({ docs: unchanged ? docs : [], metadata: { fromCache: false } });
    } };
}

test('the same roster confirmed by the server places the student exactly once', () => {
    const student = returningStudent();
    assert.deepEqual(student.joins, []);
    student.confirm(true);
    student.confirm(true);
    assert.deepEqual(student.joins, ['T001']);
});

test('a cached placement that the teacher removed never joins', () => {
    const student = returningStudent();
    student.confirm(false);
    assert.deepEqual(student.joins, []);
});
