/**
 * The registry is shared. A background read can finish after the teacher's
 * change, and two teachers can start from different lists.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadUmd } from './source.mjs';

const file = 'ar-app/js/subjects-registry.js';
const subject = (id, name = id) => ({
    id, name: { en: name, el: 'ΕΛ ' + name }, active: true,
    shortCode: 'EN', trackColor: '#1F7A4D', createdBy: 'teacher', updatedAt: 'one'
});
const cache = 'marsvet-subjects-cache';

function registry(initial) {
    const storage = new Map([[cache, JSON.stringify(initial)]]);
    let release;
    const get = () => new Promise(ok => { release = ok; });
    const ctx = loadUmd(file, {
        firebase: { apps: [{}], firestore: () => ({ collection: () => ({ get }) }) },
        localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) }
    });
    const reply = (rows, fromCache = false) => release({
        metadata: { fromCache },
        forEach: fn => rows.forEach(row => fn({ id: row.id, data: () => ({ ...row }) }))
    });
    return { subjects: ctx.SubjectsRegistry, reply, cached: () => JSON.parse(storage.get(cache)) };
}

test('a late list keeps a confirmed creation, rename and deletion while adding other subjects', async () => {
    const lab = subject('subj-lab'), hotel = subject('subj-hotel');
    const { subjects, reply, cached } = registry([lab, hotel]);
    const reading = subjects.load();
    subjects.upsertCached(subject(lab.id, 'Workshop'));
    subjects.upsertCached(subject('subj-shop'));
    subjects.removeCached(hotel.id);
    reply([lab, hotel, subject('subj-school')]);
    await reading;
    assert.equal(subjects.get(lab.id).name.en, 'Workshop');
    assert.ok(subjects.get('subj-shop'));
    assert.equal(subjects.get(hotel.id), null);
    assert.deepEqual(cached().map(s => s.id).sort(), ['subj-lab', 'subj-school', 'subj-shop']);
    const again = subjects.load();
    reply([hotel]);
    await again;
    assert.deepEqual(cached().map(s => s.id), ['subj-hotel'], 'a new confirmed list is authoritative');
});

test('an incomplete offline subject list keeps the last confirmed choices on the phone', async () => {
    const lab = subject('subj-lab');
    const { subjects, reply, cached } = registry([lab]);
    const reading = subjects.load();
    reply([], true);
    await reading;
    assert.ok(subjects.get(lab.id));
    assert.deepEqual(cached(), [lab]);
    const again = subjects.load();
    reply([]);
    await again;
    assert.equal(subjects.get(lab.id), null);
});
