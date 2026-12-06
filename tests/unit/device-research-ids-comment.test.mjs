/**
 * _deviceResearchIds' header described a "second code" the id module
 * no longer mints.
 *
 * The forward hop in app.js's _deviceResearchIds was justified, in the
 * present tense, by paper-micro-survey.js calling
 * getStudentPseudoId(marsvet-participant-id) with "the participant id used as
 * a map KEY, yielding a second code". That was the roster-adopt bug the fix corrected
 * in pseudonymised-ids.js: adoptStudentId now writes the identity mapping and
 * assignStudentId returns a final S### unchanged, so on any device carrying
 * the fix the call yields the SAME code — observed by running the real module
 * in node:vm (case 1). The hop still matters, but only for mapping stores
 * written by builds before the fix, and a reader taking the comment at its
 * word could have removed it or "fixed" the module again.
 *
 * Fixed by rewording the header: the hop covers older stores where the
 * second code was minted; the live module resolves a final S### to itself.
 * Nothing executable changed.
 *
 * Fails against the unmodified tree: 1 of 2 (case 2; case 1 is the module
 * behaviour the new wording describes, fixed earlier).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');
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
