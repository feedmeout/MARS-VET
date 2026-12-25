/**
 * A stored team that is valid JSON but no record ('null') does not stop the start.
 *
 * loadSavedData() dropped a record that could not be parsed, but read the
 * fields of whatever parsed: `null` threw out of init(), and the class watch,
 * the roster watch and the resume after it never ran.
 *
 * Fails against the unmodified tree: 1 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, method } from './source.mjs';

// eslint-disable-next-line no-new-func
const proto = new Function(`return ({ ${method(appSource(), 'loadSavedData')} });`)();

function load(stored) {
    const store = new Map([['marsvet-team', stored]]);
    const had = { ls: globalThis.localStorage, warn: console.warn };
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, removeItem: (k) => store.delete(k) };
    console.warn = () => {};
    try { ({ ...proto }).loadSavedData(); } finally { globalThis.localStorage = had.ls; console.warn = had.warn; }
    return store.has('marsvet-team');
}

test('null, a number or a string is dropped, and the start goes on', () => {
    for (const stored of ['null', '5', '"x"']) assert.equal(load(stored), false, stored);
});

test('and so is a record cut off half-way', () => {
    assert.equal(load('{"teamName":"Mom'), false);
});
