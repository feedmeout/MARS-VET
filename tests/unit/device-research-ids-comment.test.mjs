/**
 * _deviceResearchIds' header describes the id module as it behaves now.
 *
 * The forward hop in app.js's _deviceResearchIds covers mapping stores written by
 * older builds, where paper-micro-survey.js calling
 * getStudentPseudoId(marsvet-participant-id) minted a second code. The live
 * module writes the identity mapping in adoptStudentId and returns a final S###
 * unchanged from assignStudentId, so the same call yields the SAME code (case 1,
 * run in node:vm against the real module). The header must say that, so that a
 * reader does not remove the hop or "fix" the module again (case 2).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP = appSource();
const PSEUDO = readFileSync(resolve(repo, 'ar-app', 'js', 'pseudonymised-ids.js'), 'utf8');

/** The JSDoc directly above _deviceResearchIds. */
const header = (() => {
    const at = APP.indexOf('    _deviceResearchIds() {');
    assert.notEqual(at, -1, '_deviceResearchIds must still exist');
    return APP.slice(APP.lastIndexOf('/**', at), at);
})();

/** The real id module over a Map-backed localStorage and a silent Firestore. */
function realm() {
    const store = new Map();
    const db = { collection: () => ({ doc: () => ({ set: async () => {} }) }) };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        setTimeout: () => 0, clearTimeout: () => {},
        db,
        firebase: { auth: () => ({ currentUser: { uid: 'u1', isAnonymous: false } }) },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(PSEUDO, ctx);
    return ctx.window.PseudonymisedIds;
}

test('case 1: the live module resolves a roster-adopted S### to itself', () => {
    const P = realm();
    assert.equal(P.adoptStudentId('S007'), true);
    assert.equal(P.getStudentPseudoId('S007'), 'S007', 'the same code, not a second one');
});

test('case 2: the header describes the hop as covering older stores, not a live second code', () => {
    assert.ok(!/as a map KEY, yielding a second code/.test(header),
        'the header still presents the second code as current behaviour');
    assert.match(header, /stores written by builds before/i, 'it must scope the hop to pre-fix stores');
    assert.match(header, /returns a final S### \(or a provisional\) unchanged/,
        'and state what the live module does');
});
