/**
 * The live page counts a team's students, not their phones.
 *
 * A student's phone died in the lesson and the student signed in on another
 * one. The first phone had never closed its session, so the team's card on the
 * live page read four members for a team of three until the lesson ended.
 *
 * Fails against the unmodified tree: 2 of 2 (the count was made in the card).
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMethod, method, repoSource } from './source.mjs';

const JS = repoSource('ar-app/teacher-dashboard/dashboard.js');

test('a second phone of the same student adds no member', () => {
    const count = loadMethod(JS, '_memberCount', {});
    const team = [
        { id: 'sess_1', userId: 'uid-1' }, { id: 'sess_2', userId: 'uid-2' }, { id: 'sess_3', userId: 'uid-3' },
        { id: 'sess_4', userId: 'uid-2' }
    ];
    assert.equal(count({ sessions: team }), 3);
    // A record without an account still counts, one by one.
    assert.equal(count({ sessions: [{ id: 'sess_1' }, { id: 'sess_2' }] }), 2);
    assert.equal(count({ sessions: [{}] }), 1);
    assert.equal(count({ sessions: [] }), 0);
});

test('the card shows that count', () => {
    assert.match(method(JS, 'createGroupCardHTML'), /const memberCount = this\._memberCount\(group\);/);
});
