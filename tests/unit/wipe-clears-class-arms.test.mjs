/**
 * A wiped database holds no research arm of an earlier class.
 *
 * scripts/wipe-firestore.mjs deletes teacherConditions, the arm of each class,
 * and keeps the settings collection. The hub also writes the arms to an older
 * shared document, settings/conditionAssignments, and reads it at sign-in for a
 * teacher who has no arms yet. After a wipe, a teacher who made a class with an
 * earlier name and left its arm "Not assigned" found it on the old arm at the
 * next sign-in on another browser: a paper arm sent the students to the paper
 * page. The document now goes with teacherConditions.
 *
 * Fails against the unmodified tree: 2 of 2 (the two functions are not
 * exported there, and the document stays).
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as wipe from '../../scripts/wipe-firestore.mjs';

/** The part of the Admin SDK that the script uses, over a map of paths. */
function database(paths) {
    const docs = new Set(paths);
    const doc = (path) => ({ path, get: async () => ({ exists: docs.has(path) }), delete: async () => { docs.delete(path); } });
    const query = (name, n = Infinity) => ({
        limit: (k) => query(name, k),
        select: () => query(name, n),
        get: async () => {
            const found = [...docs].filter((p) => p.split('/')[0] === name).slice(0, n).map((p) => ({ ref: doc(p) }));
            return { docs: found, size: found.length, empty: !found.length };
        },
    });
    return {
        docs, doc, collection: (name) => query(name),
        batch: () => { const refs = []; return { delete: (r) => refs.push(r), commit: async () => { for (const r of refs) await r.delete(); } }; },
    };
}
const FULL = ['teacherConditions/t1', 'teams/T001', 'settings/conditionAssignments', 'settings/studyPeriods'];

for (const preset of [null, 'demo']) {
    test(`the arms go, the other settings stay (${preset || 'standard reset'})`, async () => {
        const db = database(FULL);
        const { collections, preserved } = wipe.selectCollections({ only: null, preset, includeSecure: false });
        assert.ok(preserved.includes('settings'));
        let counted = 0, deleted = 0;
        for (const name of collections) counted += await wipe.countCollection(db, name);
        assert.equal(db.docs.size, FULL.length, 'the dry run deletes nothing');
        for (const name of collections) deleted += await wipe.deleteCollection(db, name);
        assert.deepEqual([...db.docs], ['settings/studyPeriods']);
        assert.equal(counted, deleted, 'the dry run announces what the run deletes');
    });
}
