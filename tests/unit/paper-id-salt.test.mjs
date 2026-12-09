/**
 * The paper arm's exported pseudonym was a plain hash of class + name.
 *
 * opaqueLocalKey's own comment conceded that an unsalted digest of a short
 * name is recoverable against a known class roster, and scoped that
 * concession to the copy that stays on the device. But the paper arm's
 * EXPORTED pseudonym is the same value with its prefix swapped —
 * getStudentPseudoIdForFreeText promotes k_<hex8> to P_<hex8> — so the digest
 * was in the research file.
 *
 * Measured by running the real module twice over a four-name class:
 *
 *   before   Ελένη Ιωάννου -> P_75d1cc62 , roster attack -> "Ελένη Ιωάννου"
 *   after    Ελένη Ιωάννου -> P_a79d1247 , roster attack -> null
 *
 * WHAT THE SALT BUYS, EXACTLY. It defeats the realistic disclosure path: the
 * exported dataset, shared with collaborators, a supervisor, a journal or a
 * repository, WITHOUT the application source. It does not hide anything from
 * someone holding the source file — the app is a static site, so that includes
 * every student. That limit is deliberate — a recorded decision between
 * three schemes; the alternatives were teacher-issued P### slips and central
 * reservation, both of which change the classroom workflow. A test below
 * pins the limit rather than letting anyone infer a stronger claim from the
 * word "salt".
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
const SRC = readFileSync(resolve(repo, 'ar-app/js/pseudonymised-ids.js'), 'utf8');

/** The real module, optionally with the salt overridden. */
function load(salt) {
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {}, info() {} },
        JSON, Object, Array, String, Number, Math, Date, Set, Map, RegExp,
        isFinite, parseInt, parseFloat,
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        navigator: { onLine: true },
        document: { addEventListener() {}, readyState: 'complete' },
        addEventListener() {},
    };
    ctx.window = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx, { filename: 'pseudonymised-ids.js' });
    const P = ctx.window.PseudonymisedIds;
    if (salt !== undefined) P.ID_SALT = salt;
    return P;
}

const CLASS = 'Β2';
const ROSTER = ['Ελένη Ιωάννου', 'Γιάννης Παπαδόπουλος', 'Μαρία Νικολάου', 'Κώστας Δήμου'];
const TARGET = ROSTER[0];

const codeFor = (P, name, klass = CLASS) =>
    'P_' + P.opaqueLocalKey(P.freeTextIdentityKey(klass, name)).slice(2);

/** The attack: hash every name on the roster and look for the exported code. */
const reverse = (P, exported) =>
    ROSTER.find((n) => codeFor(P, n) === exported) || null;

test('the roster attack worked before the salt', () => {
    // The premise. If the attack ever stops reproducing, the test below is not
    // measuring what it claims to.
    const OLD = load('');
    assert.equal(reverse(OLD, codeFor(OLD, TARGET)), TARGET);
});

test('and it no longer recovers the name from an export alone', () => {
    const OLD = load('');       // the attacker: has the export, not the source
    const NEW = load();
    assert.equal(reverse(OLD, codeFor(NEW, TARGET)), null);
});

test('the same student gets the same code on any kiosk, in any week', () => {
    // The whole reason the derivation is deterministic rather than counter-
    // minted: T1, T2 and T3 are typed on whatever device is free, and the
    // longitudinal join is by the student's code.
    assert.equal(codeFor(load(), TARGET), codeFor(load(), TARGET));
});

test('distinct students still get distinct codes', () => {
    const P = load();
    const codes = ROSTER.map((n) => codeFor(P, n));
    assert.equal(new Set(codes).size, ROSTER.length);
});

test('the exported shape is unchanged', () => {
    // Contracted in four places: PAPER_STUDENT_ID_REGEX, the export's
    // exportable-pseudonym test, firestore.rules, and the id-namespace tests.
    // Salting the INPUT rather than the offset basis is what keeps it at
    // eight hex characters.
    assert.match(codeFor(load(), TARGET), /^P_[0-9a-f]{8}$/);
    assert.match(SRC, /PAPER_STUDENT_ID_REGEX: \/\^P_\[0-9a-f\]\{8\}\$\//);
});

test('the email fold is salted too', () => {
    // An unresolvable identifier — an email — is folded through the same
    // digest by the callers of opaqueLocalKey. An unsalted hash of an email is
    // reversible by anyone who can guess the address format.
    assert.notEqual(load().opaqueLocalKey('kid@school.gr'),
                    load('').opaqueLocalKey('kid@school.gr'));
});

test('the salt is real, not a placeholder someone forgot to set', () => {
    const m = SRC.match(/ID_SALT: '([^']*)'/);
    assert.ok(m, 'the constant must exist');
    const salt = m[1];
    assert.ok(salt.length >= 16, 'too short to be worth having');
    assert.ok(!/change|todo|xxx|placeholder|secret|salt/i.test(salt),
        'this looks like a placeholder that shipped: ' + salt);
});

test('the limit of the scheme is written down, not left to be inferred', () => {
    // Someone reading "salted" later will assume more than the salt buys. It was
    // chosen over two stronger schemes knowing the trade-off, and that
    // reasoning has to survive in the file.
    assert.match(SRC, /It does NOT hide anything from someone who has the source/);
    assert.match(SRC, /ROTATING IT RE-KEYS EVERY PAPER PARTICIPANT/);
});

test('rotating the salt really would re-key everyone', () => {
    // The warning above is only worth having if it is true. It is: re-keying
    // is why the constant must be set once, before the first collection day.
    assert.notEqual(codeFor(load('one'), TARGET), codeFor(load('two'), TARGET));
});
