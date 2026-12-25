/**
 * The wipe of the live project says how it ended.
 *
 * A page of the app that was still open wrote its lesson back while the wipe
 * ran, and the run ended with "Wipe complete": the next class starts at S001
 * again, so its first student would have shared a code with that lesson. A run
 * that the free quota of the day stopped said "The last delete failed with:"
 * and no reason.
 *
 * The script's own main runs here over a stand-in for the project; nothing
 * connects.
 *
 * Fails against the unmodified tree: 3 of 4. Passes with the fix: 4 of 4.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repoSource } from './source.mjs';
import * as guard from '../../scripts/project-guard.mjs';

const SRC = repoSource('scripts/wipe-firebase.mjs');

/** Runs main() with the arguments of the "Wipe live data" workflow. */
async function wipe(seed, { archive = false, confirm = true, onDelete = () => {}, refuse = null } = {}) {
    const docs = { ...seed };
    const said = [];
    const deletedAccounts = [];
    const db = {
        collection: (id) => ({ id, count: () => ({ get: async () => ({ data: () => ({ count: docs[id] || 0 }) }) }) }),
        listCollections: async () => Object.keys(docs).sort().map((id) => ({ id })),
        recursiveDelete: async (col) => {
            if (refuse) throw refuse;
            delete docs[col.id];
            onDelete(col.id, docs);
        },
    };
    const users = [{ uid: 'owner', customClaims: { admin: true } }, { uid: 'pupil' }];
    const auth = {
        listUsers: async () => ({ users }),
        deleteUsers: async (uids) => { deletedAccounts.push(...uids); return { successCount: uids.length, failureCount: 0, errors: [] }; },
    };
    const fakes = {
        'firebase-admin/app': { initializeApp() {}, cert() {}, applicationDefault() {} },
        'firebase-admin/firestore': { getFirestore: () => db },
        'firebase-admin/auth': { getAuth: () => auth },
    };
    const argv = ['node', 'wipe', '--project', 'ar-vet', '--all', '--keep-admin',
        ...(archive ? ['--include-archive'] : []), ...(confirm ? ['--confirm=ar-vet'] : [])];
    const process = { argv, env: {}, exit: (code) => { throw Object.assign(new Error('exit'), { exit: code }); } };
    const say = (...words) => said.push(words.join(' '));
    // The script without its imports and without the part that starts it.
    const body = SRC.replace(/^#!.*/, '').replace(/^import .*$/gm, '').replace(/^export /gm, '')
        .replace(/await import\('([^']+)'\)/g, (_, name) => `fakes['${name}']`);
    const start = body.indexOf('// Only run when executed directly');
    assert.ok(start > 0, 'the part that starts the script is where the test cuts');
    const handler = /main\(\)\.catch\((err => \{[\s\S]*?\n {4}\})\)/.exec(body.slice(start));
    assert.ok(handler, 'the script still says why it failed');
    const run = new Function('process', 'console', 'fakes', ...Object.keys(guard),
        `${body.slice(0, start)}\nconst failed = ${handler[1]};\nreturn main().catch((e) => { if ('exit' in e) throw e; failed(e); });`);
    const code = await run(process, { log: say, warn: say, error: say }, fakes, ...Object.values(guard)).catch((e) => e.exit);
    return { code, said: said.join('\n'), docs, deletedAccounts };
}

const LIVE = { events: 900, researchArchive: 1, researchStages: 1, sessions: 12, teachers: 2 };

test('a full wipe ends with what Firestore holds, and keeps the administrator', async () => {
    const all = await wipe(LIVE, { archive: true });
    assert.equal(all.code, 0, all.said);
    assert.deepEqual(all.docs, {});
    assert.deepEqual(all.deletedAccounts, ['pupil']);
    assert.match(all.said, /Wipe complete\. Firestore holds nothing\./);

    const kept = await wipe(LIVE);
    assert.equal(kept.code, 0, kept.said);
    assert.match(kept.said, /Wipe complete\. Firestore holds researchArchive and researchStages\./);
});

test('a lesson written back during the wipe is not a finished wipe', async () => {
    const r = await wipe(LIVE, { archive: true, onDelete: (id, docs) => { if (id === 'teachers') docs.sessions = 1; } });
    assert.equal(r.code, 1, r.said);
    assert.doesNotMatch(r.said, /Wipe complete/);
    assert.match(r.said, /Firestore holds sessions again/);
});

test('a wipe that the quota of the day stopped says so, and leaves the accounts', async () => {
    // The Admin SDK's own error after a recursive delete that failed.
    const refuse = Object.assign(new Error('312 deletes failed. The last delete failed with: '), { code: 8 });
    const r = await wipe(LIVE, { refuse });
    assert.equal(r.code, 1);
    assert.deepEqual(r.deletedAccounts, []);
    assert.match(r.said, /free quota of the day is used up/);
    const other = await wipe(LIVE, { refuse: Object.assign(new Error('1 delete failed. The last delete failed with: '), { code: 7 }) });
    assert.match(other.said, /\(code 7\)/);
});

test('a dry run deletes nothing', async () => {
    const r = await wipe(LIVE, { archive: true, confirm: false });
    assert.equal(r.code, 0, r.said);
    assert.deepEqual(r.docs, LIVE);
    assert.deepEqual(r.deletedAccounts, []);
    assert.match(r.said, /Dry run complete/);
});
