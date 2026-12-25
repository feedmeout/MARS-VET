/**
 * The registry is shared. A background read can finish after the teacher's
 * change, and two teachers can start from different lists.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadUmd, MV_CORE } from './source.mjs';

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

function subjectsPage(initial = []) {
    const noop = () => {};
    const fields = {};
    const field = id => fields[id] || (fields[id] = { style: {}, dataset: {}, value: '', focus: noop });
    const data = new Map(initial.map(row => [row.id, { ...row }]));
    const db = {
        collection: () => ({ doc: id => ({
            get: async () => ({ exists: data.has(id), data: () => ({ ...data.get(id) }) }),
            set: async value => data.set(id, JSON.parse(JSON.stringify(value))),
            delete: async () => data.delete(id)
        }) }),
        async runTransaction(work) {
            let write;
            const result = await work({
                get: ref => ref.get(), set: (ref, value) => { write = () => ref.set(value); },
                delete: ref => { write = () => ref.delete(); }
            });
            if (write) await write();
            return result;
        }
    };
    const ctx = loadUmd([MV_CORE, file, 'ar-app/js/pages/hub/controller.js'], {
        document: { readyState: 'loading', addEventListener: noop, getElementById: field, querySelectorAll: () => [],
            querySelector: key => key.includes('subject-color') ? { value: '#1F7A4D' } : null },
        currentTeacher: { uid: 'teacher' }, CSS: { escape: id => id }, mvConfirm: async () => true,
        setTimeout: noop, clearTimeout: noop, console: { warn: noop, error: noop, log: noop },
        localStorage: { getItem: key => key === cache ? JSON.stringify(initial) : null, setItem: noop }, store: db
    });
    vm.runInContext('db = store', ctx);
    ctx.renderSubjectsManager = ctx.populateSpecializationDropdown = ctx.renderSubjectColorSwatches = noop;
    const enter = name => {
        field('subject-name-en').value = name;
        field('subject-name-el').value = 'ΕΛ ' + name;
        field('subject-short-code').value = 'EN';
    };
    return { ctx, data, field, enter, db };
}

test('creating a shared subject on an old list cannot overwrite a colleague’s subject with the same id', async () => {
    const { ctx, data, field, enter } = subjectsPage();
    ctx.openSubjectEditor();
    enter('Lab');
    data.set('subj-lab', { ...subject('subj-lab', 'Lab'), createdBy: 'colleague', shortCode: 'ZZ' });
    await ctx.saveSubject();
    assert.equal(data.get('subj-lab').createdBy, 'colleague');
    assert.equal(data.get('subj-lab').shortCode, 'ZZ');
    assert.match(field('subject-editor-error').textContent, /already exists/i);
    assert.equal(field('subject-editor').style.display, 'block');
    assert.equal(ctx.SubjectsRegistry.get('subj-lab').shortCode, 'ZZ');
});

test('saving from an old subject form neither revives a deleted subject nor undoes another teacher’s change', async () => {
    for (const removed of [false, true]) {
        const { ctx, data, field, enter } = subjectsPage([subject('subj-lab')]);
        ctx.openSubjectEditor('subj-lab');
        enter('Workshop');
        if (removed) data.delete('subj-lab');
        else {
            const newer = { ...subject('subj-lab'), active: false, updatedAt: 'two' };
            data.set('subj-lab', newer);
            ctx.SubjectsRegistry.upsertCached(newer);
        }
        await ctx.saveSubject();
        assert.equal(data.get('subj-lab')?.name.en, removed ? undefined : 'subj-lab');
        assert.equal(field('subject-editor').style.display, 'block');
        assert.match(field('subject-editor-error').textContent, /changed|deleted/i);
        assert.equal(field('subject-name-en').value, 'Workshop');
    }
});

test('the delete confirmation for a subject cannot delete its replacement', async () => {
    const { ctx, data, field } = subjectsPage([subject('subj-lab')]);
    ctx.mvConfirm = async () => {
        data.set('subj-lab', { ...subject('subj-lab', 'Workshop'), updatedAt: 'two' });
        return true;
    };
    await ctx.deleteSubject('subj-lab');
    assert.equal(data.get('subj-lab')?.name.en, 'Workshop');
    assert.equal(ctx.SubjectsRegistry.get('subj-lab')?.name.en, 'Workshop');
    assert.match(field('subjects-status').textContent, /changed/i);
});

// A class keeps the subject it was made with. With the subject gone its lessons
// opened on the refrigeration scenario of week 1, and the confirmation had not
// said that any class used it. Found 25 Dec 2026; fails without the change.
test('the delete confirmation names the teacher’s classes with the subject', async () => {
    const { ctx } = subjectsPage([subject('subj-lab')]);
    const asked = [];
    ctx.mvConfirm = async (message) => { asked.push(message); return false; };
    ctx.rows = [{ name: 'B2 morning', track: 'subj-lab' }, { name: 'C1', track: 'tourism' }, { name: 'B3', track: 'subj-lab' }];
    vm.runInContext('getClasses = () => rows', ctx);
    await ctx.deleteSubject('subj-lab');
    vm.runInContext('rows = [rows[1]]', ctx);
    await ctx.deleteSubject('subj-lab');
    assert.match(asked[0], /^Delete the subject\?\n\nClasses with the subject: B2 morning, B3\. /);
    assert.equal(asked[1], 'Delete the subject?', 'no class of theirs: the question as it was');
});

test('teachers can still edit and delete another teacher’s unchanged shared subject', async () => {
    const { ctx, data, enter } = subjectsPage([{ ...subject('subj-lab'), createdBy: 'colleague' }]);
    ctx.openSubjectEditor('subj-lab');
    enter('Shared workshop');
    await ctx.saveSubject();
    assert.equal(data.get('subj-lab').name.en, 'Shared workshop');
    assert.equal(data.get('subj-lab').createdBy, 'colleague');
    await ctx.deleteSubject('subj-lab');
    assert.equal(data.size, 0);
});

test('a late subject save cannot close a different subject or put its error on the new form', async () => {
    for (const fail of [false, true]) {
        const { ctx, field, enter, db } = subjectsPage([subject('subj-lab'), subject('subj-hotel')]);
        let release;
        const wait = new Promise(ok => { release = ok; });
        const run = db.runTransaction;
        db.runTransaction = async fn => {
            await wait;
            if (fail) throw new Error('Try later');
            return run(fn);
        };
        ctx.openSubjectEditor('subj-lab');
        enter('Workshop');
        const saving = ctx.saveSubject();
        await ctx.openSubjectEditor('subj-hotel');
        enter('Hotel services');
        release();
        await saving;
        assert.equal(field('subject-editor').style.display, 'block');
        assert.equal(field('subject-name-en').value, 'Hotel services');
        assert.equal(field('subject-editor-error').style.display, 'none');
        if (fail) assert.match(field('subjects-status').textContent, /Workshop.*Try later/);
    }
});

test('words typed after a new subject is sent are kept and Save updates the same subject', async () => {
    const { ctx, field, data, enter } = subjectsPage();
    ctx.openSubjectEditor();
    enter('Lab');
    const saved = ctx.saveSubject();
    enter('Workshop');
    await saved;
    assert.equal(field('subject-editor').style.display, 'block');
    assert.match(field('subjects-status').textContent, /save again/i);
    assert.equal(data.get('subj-lab').name.en, 'Lab');
    await ctx.saveSubject();
    assert.equal(data.get('subj-lab').name.en, 'Workshop');
    assert.equal(data.size, 1);
    assert.equal(field('subject-editor').style.display, 'none');
});

test('opening another subject respects a teacher who decides to keep unsaved work', async () => {
    const { ctx, field, enter } = subjectsPage([subject('subj-lab'), subject('subj-hotel')]);
    ctx.openSubjectEditor('subj-lab');
    assert.equal(ctx.hubUnsaved().length, 0);
    enter('Workshop');
    assert.ok(ctx.hubUnsaved().includes('Subjects'));
    ctx.mvConfirm = async () => false;
    await ctx.openSubjectEditor('subj-hotel');
    assert.equal(field('subject-name-en').value, 'Workshop');
    await ctx.saveSubject();
    assert.equal(ctx.hubUnsaved().length, 0);
});

test('a subject save or delete whose answer was lost is known as this hub\u2019s own', async () => {
    const twice = db => {
        const run = db.runTransaction;
        db.runTransaction = async work => { await run(work); return run(work); };
    };
    const made = subjectsPage();
    twice(made.db);
    made.ctx.openSubjectEditor();
    made.enter('Lab');
    await made.ctx.saveSubject();
    assert.equal(made.field('subject-editor').style.display, 'none');
    assert.equal(made.data.get('subj-lab').name.en, 'Lab');

    const gone = subjectsPage([subject('subj-lab')]);
    twice(gone.db);
    await gone.ctx.deleteSubject('subj-lab');
    assert.equal(gone.data.size, 0);
    assert.equal(gone.ctx.SubjectsRegistry.get('subj-lab'), null);
    assert.match(gone.field('subjects-status').textContent, /deleted\.$/);
});

test('Save pressed again after an unconfirmed save finds its own words, and the next change is no conflict', async () => {
    const { ctx, data, field, enter, db } = subjectsPage([subject('subj-lab')]);
    const run = db.runTransaction;
    db.runTransaction = async work => { await run(work); throw new Error('timeout'); };
    ctx.openSubjectEditor('subj-lab');
    enter('Workshop');
    await ctx.saveSubject();
    assert.match(field('subject-editor-error').textContent, /unconfirmed/);
    db.runTransaction = run;
    await ctx.saveSubject();
    assert.equal(field('subject-editor').style.display, 'none');
    ctx.openSubjectEditor('subj-lab');
    enter('Workshop 2');
    await ctx.saveSubject();
    assert.equal(field('subject-editor').style.display, 'none');
    assert.equal(data.get('subj-lab').name.en, 'Workshop 2');
});
