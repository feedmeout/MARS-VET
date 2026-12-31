/**
 * Whose classes a paper page offers (ar-app/js/paper-classes.js).
 *
 * The class is half of a paper student's code. On a device where a teacher is
 * signed in to the hub it is chosen from their own paper classes; a list that
 * somebody left behind, a colleague's class, a class that uses the app and one
 * without an arm are not offered. The pages themselves are driven in
 * tests/e2e/paper-classes.spec.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../../ar-app/js/paper-classes.js', import.meta.url), 'utf8');
const IDS = readFileSync(new URL('../../ar-app/js/pseudonymised-ids.js', import.meta.url), 'utf8');

function device(store) {
    const ctx = vm.createContext({ console, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem() {}, removeItem() {} }, document: { getElementById: () => null, documentElement: {} } });
    ctx.window = ctx;
    vm.runInContext(IDS, ctx);
    vm.runInContext(SRC, ctx);
    return ctx.MARSVET_PaperClasses;
}
const CLASSES = JSON.stringify([
    { name: 'Β2', ownerUid: 'me' }, { name: 'Γ1' }, { name: 'A1', ownerUid: 'me' }, { name: 'New', ownerUid: 'me' },
    { name: 'Theirs', ownerUid: 'colleague' }, { name: ' ' }, null,
]);
const ARMS = JSON.stringify({ 'Β2': { condition: 'PAPER_SYMMETRIC' }, 'Γ1': 'PAPER_ASYMMETRIC', A1: { condition: 'AR_SYMMETRIC' }, Theirs: { condition: 'PAPER_SYMMETRIC' }, Gone: { condition: 'PAPER_SYMMETRIC' } });
const signedIn = { 'marsvet-classes': CLASSES, 'marsvet-condition-assignments': ARMS, 'marsvet-classes-owner-uid': 'me' };
const plain = (v) => JSON.parse(JSON.stringify(v));

test('the paper classes of the teacher who is signed in, and no other class', () => {
    assert.deepEqual(plain(device(signedIn).paper()), [{ name: 'Β2', arm: 'PAPER_SYMMETRIC' }, { name: 'Γ1', arm: 'PAPER_ASYMMETRIC' }]);
});

test('without the hub\'s sign-in, or with nothing readable, there is no list and the class is typed', () => {
    for (const store of [{ ...signedIn, 'marsvet-classes-owner-uid': '' }, { ...signedIn, 'marsvet-classes': '{broken' },
        { ...signedIn, 'marsvet-condition-assignments': 'null' }, {}]) {
        assert.deepEqual(plain(device(store).paper()), []);
        assert.equal(device(store).armOf('Β2') && store['marsvet-classes-owner-uid'], '');
    }
});

test('a typed class has the arm of the class it names, however it is written', () => {
    const classes = device(signedIn);
    assert.equal(classes.armOf('Β2'), 'PAPER_SYMMETRIC');
    assert.equal(classes.armOf('b 2'), 'PAPER_SYMMETRIC', 'a Latin b and a space');
    assert.equal(classes.armOf('a-1'), 'AR_SYMMETRIC');
    for (const unknown of ['Theirs', 'New', 'Δ4', '', null]) assert.equal(classes.armOf(unknown), '', String(unknown));
});
