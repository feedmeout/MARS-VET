/**
 * The erasure job (scripts/process-deletion-requests.mjs) on a Firestore of
 * plain objects: `docs` is { collection: { id: data } }, read and changed in
 * place. `beforeWrite(collection, id, data)` runs before each write (data is
 * null for a delete) and may throw, as a lost connection does. A batch is
 * written whole or not at all.
 */
import { strict as assert } from 'node:assert';
import { repoSource } from './source.mjs';
import { deleteAuthAccount } from '../../scripts/erasure-auth-account.mjs';
import * as teamRecord from '../../scripts/team-record.mjs';

const source = repoSource('scripts/process-deletion-requests.mjs');
const body = source.slice(source.indexOf('const CASCADE ='), source.indexOf('async function main()'));
const removed = Symbol('delete');
const FieldValue = { delete: () => removed, serverTimestamp: () => 'now', increment: () => 1 };

// A dotted field reaches into a map, as in Firestore.
const walk = (row, path, step) => {
    const keys = path.split('.');
    const last = keys.pop();
    const map = keys.reduce((m, k) => m?.[k], row);
    return map ? step(map, last) : undefined;
};
const field = (row, path) => walk(row, path, (m, k) => m[k]);

export function processor(request, docs, dryRun = false, beforeWrite = () => {}) {
    const logs = [];
    const deleted = [];
    const log = (...args) => logs.push(args.join(' '));
    docs.deletionRequests = { ...docs.deletionRequests, req: { status: 'approved', ...request } };
    const req = docs.deletionRequests.req;
    const db = {
        collection(name) {
            const rows = docs[name] ||= {};
            function doc(id) {
                const ref = {
                    get: async () => ({
                        id, ref, exists: !!rows[id], data: () => ({ ...rows[id] }), get: (k) => field(rows[id], k),
                    }),
                    update(data) {
                        beforeWrite(name, id, data);
                        assert.ok(rows[id]);
                        for (const [k, v] of Object.entries(data)) {
                            walk(rows[id], k, (m, at) => { if (v === removed) delete m[at]; else m[at] = v; });
                        }
                    },
                    set(data, opts) {
                        if (!opts?.merge || !rows[id]) rows[id] = {};
                        ref.update(data);
                    },
                    delete() { beforeWrite(name, id, null); delete rows[id]; },
                    // How a failed batch leaves the document: as it was.
                    held() {
                        const was = structuredClone(rows[id]);
                        return () => { if (was) rows[id] = was; else delete rows[id]; };
                    },
                };
                return ref;
            }
            const filters = [];
            let limit = Infinity;
            return {
                doc,
                where(k, op, v) {
                    assert.ok(['==', '<='].includes(op));
                    filters.push((id) => op === '==' ? field(rows[id], k) === v : field(rows[id], k) <= v);
                    return this;
                },
                orderBy() { return this; },
                limit(n) { limit = n; return this; },
                startAfter(cursor) { filters.push((id) => id > cursor.id); return this; },
                async get() {
                    const ids = Object.keys(rows).sort().filter((id) => filters.every((f) => f(id))).slice(0, limit);
                    return { empty: !ids.length, size: ids.length, docs: await Promise.all(ids.map((id) => doc(id).get())) };
                },
            };
        },
        batch() {
            const ops = [];
            return {
                update: (ref, data) => ops.push([ref, () => ref.update(data)]),
                set: (ref, data, opts) => ops.push([ref, () => ref.set(data, opts)]),
                delete: (ref) => ops.push([ref, () => ref.delete()]),
                commit: async () => {
                    const undo = ops.map(([ref]) => ref.held());
                    try { ops.forEach(([, op]) => op()); } catch (err) {
                        undo.forEach((back) => back());
                        throw err;
                    }
                },
            };
        },
    };
    const load = new Function('db', 'FieldValue', 'auth', 'deleteAuthAccount', 'dryRun', 'console', 'GRACE_DAYS', 'process', ...Object.keys(teamRecord),
        body + '\nreturn { autoReview, markRequest, markApproved, purgeExpired, cancelRequest };');
    const api = load(db, FieldValue, { deleteUser: (uid) => deleted.push(uid) }, deleteAuthAccount, dryRun,
        { log, warn: log, error: log }, 7, { env: {} }, ...Object.values(teamRecord));
    return {
        req, deleted, logs,
        review: () => api.autoReview(),
        run: () => api.markApproved(),
        mark: async () => api.markRequest(await db.collection('deletionRequests').doc('req').get()),
        // The days of grace are over, for every request that is marked.
        purge: () => {
            for (const r of Object.values(docs.deletionRequests)) if (r === req || r.status === 'marked') r.purgeAfter = new Date(0);
            return api.purgeExpired();
        },
        cancel: (id = 'req') => api.cancelRequest(id),
    };
}
