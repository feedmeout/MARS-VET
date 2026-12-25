/**
 * A join waits eight seconds for the student's number, then goes on under a
 * provisional id. A number that came later was stored without its link to that
 * id. After the next page load, such as the way back from the AR page, the
 * student's own seat read as a teammate's: the lesson closed with "Role
 * changed" and Start stayed off.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadUmd } from './source.mjs';

test('a number that arrives after the join went on keeps its link to the id the team knows', async () => {
    const store = new Map();
    const ctx = loadUmd('ar-app/js/pseudonymised-ids.js', {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
    });
    const P = ctx.PseudonymisedIds || ctx.window.PseudonymisedIds;
    let answer;
    P.reserveStudentId = () => new Promise((ok) => { answer = ok; });
    const reserving = P.ensureReservedStudentId();
    await new Promise((ok) => setImmediate(ok));
    const published = P.mintStudentId();
    assert.ok(P.isProvisionalStudentId(published));
    answer('S003');
    assert.equal(await reserving, 'S003');
    assert.equal(P.ownProvisionalFor('S003'), published);
    assert.equal(P.mintStudentId(), 'S003', 'the device has its number');
});
