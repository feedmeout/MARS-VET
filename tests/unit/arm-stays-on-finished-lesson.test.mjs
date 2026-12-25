/**
 * A class that changes its study arm between two lessons keeps the arm of the
 * finished lesson.
 *
 * The phone follows the team's record, so the change reaches every page still
 * open after the lesson. ConditionSystem wrote the new arm on "the session" as
 * well, and the analytics module keeps the id of the last one after its end: the
 * lesson just finished stood in the data under the arm of the next.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { repoSource, withMV } from './source.mjs';

async function changeArm(LA) {
    const writes = [];
    const collection = (name) => ({
        doc: (id) => ({ set: async (data) => { writes.push([name, id, data]); } }),
        add: async (data) => { writes.push([name, null, data]); }
    });
    const firestore = Object.assign(() => ({ collection }), { FieldValue: { serverTimestamp: () => 'now' } });
    const ctx = {
        console, setTimeout, addEventListener() {}, dispatchEvent() {},
        CustomEvent: class { constructor(type, init) { Object.assign(this, { type }, init); } },
        document: { readyState: 'complete', addEventListener() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        firebase: { firestore }, LA,
        FirebaseService: { isInitialized: true, ensureAuth: async () => ({ uid: 'student' }) }
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(repoSource('ar-app/js/condition-system.js'), ctx);
    ctx.ConditionSystem.setCondition('AR_SYMMETRIC', { setBy: 'team_doc_watch', teamId: 'team1' });
    await new Promise((r) => setTimeout(r, 5));
    return writes;
}

test('after the lesson has ended, the change is noted and the finished session is left alone', async () => {
    const writes = await changeArm({ sessionId: 'session_1', isActive: false, logEvent() {} });
    assert.deepEqual(writes.map(([name]) => name), ['conditions']);
    assert.equal(writes[0][2].condition, 'AR_SYMMETRIC');
    assert.equal(writes[0][2].sessionId, null, 'Firestore takes null and refuses undefined');
});

test('in a running lesson the session takes the new arm', async () => {
    const writes = await changeArm({ sessionId: 'session_1', isActive: true, logEvent() {} });
    assert.deepEqual(writes.map(([name, id]) => [name, id]), [['sessions', 'session_1'], ['conditions', null]]);
    assert.equal(writes[0][2].condition, 'AR_SYMMETRIC');
});
