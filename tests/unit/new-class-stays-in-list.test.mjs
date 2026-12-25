/**
 * A class made while the hub still reads the teacher's list stays in it.
 *
 * The hub shows itself before the list of classes has come from the server. On
 * a slow line a teacher could create a class in that time: it was saved, and
 * then the first answer arrived, asked for before the save, and put the old
 * list back. The new class was gone from the list until the page was loaded
 * again, while its header stayed on the page. A list the server confirmed after
 * the question was asked is newer, so it stays.
 *
 * Fails against the unmodified tree: 2 of 4 (the other two hold what stays).
 * The last test fails without its own fix: a teacher with no list on the server
 * yet had the first class overwritten there by the old shared list.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource } from './source.mjs';

const HUB = hubSource();
const KEY = 'marsvet-classes';
const A = { name: 'Class A', week: 1, specId: 'C01' };
const B = { name: 'Class B', week: 1, specId: 'C02' };

/** The hub's real reading of the list; `during` runs before the answer lands. */
async function read({ kept, answer, during = () => {}, shared = null, written = [] }) {
    const from = HUB.indexOf('const localEmpty = localClasses.length === 0;');
    const src = HUB.slice(from, HUB.indexOf('// Hydrate the class→arm pins too.', from));
    const store = new Map(kept ? [[KEY, JSON.stringify(kept)]] : []);
    const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    const db = { collection: (name) => ({ doc: () => ({
        get: async () => {
            if (name === 'settings') return { exists: !!shared, data: () => ({ classes: shared }) };
            during(localStorage);
            return { exists: !!answer, data: () => ({ classes: answer }) };
        },
        set: async (doc) => { written.push(doc.classes); },
    }) }) };
    // eslint-disable-next-line no-new-func
    await new Function('localClasses', 'localStorage', 'db', 'user', 'mcRenderClassList', 'mcRenderSettingsSubtab',
        'mcRenderDetailHeader', 'gateWriteWithTimeout', `return (async () => { ${src} })();`)(kept || [], localStorage, db, { uid: 't1' }, () => {}, () => {}, () => {}, (p) => p);
    return JSON.parse(store.get(KEY) || 'null');
}
const save = (list) => (ls) => ls.setItem(KEY, JSON.stringify(list));

test('a class created before the answer landed stays in the list', async () => {
    assert.deepEqual(await read({ kept: [A], answer: [A], during: save([A, B]) }), [A, B]);
});

test('so does the first class made on a new computer', async () => {
    assert.deepEqual(await read({ kept: null, answer: [A], during: save([A, B]) }), [A, B]);
});

test('without a save the answer replaces the list kept on the computer', async () => {
    assert.deepEqual(await read({ kept: [A], answer: [A, B] }), [A, B]);
    assert.deepEqual(await read({ kept: null, answer: [A, B] }), [A, B]);
});

test('a list cleared meanwhile is filled from the answer', async () => {
    assert.deepEqual(await read({ kept: [A], answer: [A, B], during: (ls) => ls.removeItem(KEY) }), [A, B]);
});

test('a first class made before the answer is not overwritten by the old shared list', async () => {
    const written = [];
    assert.deepEqual(await read({ kept: null, answer: null, shared: [A], during: save([B]), written }), [B]);
    assert.deepEqual(written, []);
    assert.deepEqual(await read({ kept: null, answer: null, shared: [A], written }), [A], 'without one the old list is still brought over');
    assert.deepEqual(written, [[A]]);
});
