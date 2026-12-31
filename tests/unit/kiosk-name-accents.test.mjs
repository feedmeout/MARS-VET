/**
 * A Greek name typed with and without its accents is one paper student.
 *
 * The kiosk pages make a student's P_ code from the class and the name they
 * type, at every station and every questionnaire. The code ignored capitals
 * and spaces but not accents. Greek capitals carry no accent, and phones often
 * leave it out, so "Μαρία Ντούλα" at station 1 and "ΜΑΡΙΑ ΝΤΟΥΛΑ" at station 2
 * were two participants in the exports, with half the answers each. Accents
 * are ignored too now, in the name and in the class.
 *
 * Fails against the unmodified tree: 3 of 4.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { loadUmd, REPO } from './source.mjs';

function kiosk() {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: (k) => { store.delete(k); }
    };
    return loadUmd(resolve(REPO, 'ar-app/js/pseudonymised-ids.js'), { localStorage }).PseudonymisedIds;
}

test('capitals, small letters and a missing accent give one code', () => {
    const P = kiosk();
    const code = P.resolveFreeTextStudentId('Β2 Τουρισμός', 'Μαρία Ντούλα');
    assert.match(code, /^P_[0-9a-f]{8}$/);
    for (const [cls, name] of [['Β2 Τουρισμός', 'ΜΑΡΙΑ ΝΤΟΥΛΑ'], ['Β2 Τουρισμός', 'μαρια ντουλα'],
        ['Β2 ΤΟΥΡΙΣΜΟΣ', 'Μαρία Ντούλα'], ['β2 τουρισμος', ' μαρία  ντουλα ']]) {
        assert.equal(P.resolveFreeTextStudentId(cls, name), code, `${cls} / ${name}`);
    }
});

test('another device makes the same code from either spelling', () => {
    assert.equal(kiosk().resolveFreeTextStudentId('Β2', 'ΓΙΑΝΝΗΣ'), kiosk().resolveFreeTextStudentId('Β2', 'Γιάννης'));
});

test('two students of one class keep two codes', () => {
    const P = kiosk();
    const codes = ['Μαρία', 'Μάρθα', 'Μάριος', "O'Brien", 'OBrien'].map((n) => P.resolveFreeTextStudentId('Β2', n));
    assert.equal(new Set(codes).size, 5);
});

test('a device keeps the code it gave before accents were ignored', () => {
    const P = kiosk();
    const before = P.getStudentPseudoIdForFreeText('β2::μαρία', [], { paperArm: true });
    assert.equal(P.resolveFreeTextStudentId('Β2', 'Μαρία'), before);
    assert.equal(P.resolveFreeTextStudentId('Β2', 'ΜΑΡΙΑ'), before);
});

// ─── The codes a teacher's deletion request looks under (hub, mcPpdFind) ────

test('the deletion form looks under the code the survey makes, however the name is typed, and leaves nothing behind', () => {
    const store = new Map();
    const P = loadUmd(resolve(REPO, 'ar-app/js/pseudonymised-ids.js'), {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => { store.set(k, String(v)); },
            removeItem: (k) => { store.delete(k); }
        }
    }).PseudonymisedIds;
    const code = kiosk().resolveFreeTextStudentId('Β2 Τουρισμός', 'Μαρία Ντούλα');
    for (const [cls, name] of [['Β2 Τουρισμός', 'Μαρία Ντούλα'], ['β2-τουρισμος', ' ΜΑΡΙΑ  ΝΤΟΥΛΑ ']]) {
        assert.equal(P.paperCodesFor(cls, name)[0], code, `${cls} / ${name}`);
    }
    assert.ok(!P.paperCodesFor('Β2 Τουρισμός', 'Μαρίνα Ντούλα').includes(code));
    assert.ok(!P.paperCodesFor('Β3 Τουρισμός', 'Μαρία Ντούλα').includes(code));
    assert.equal(store.size, 0, 'no name and no code is kept on the teacher\'s device');
});

test('the deletion form also looks under the codes of the time when accents counted', () => {
    const P = kiosk();
    const before = P.getStudentPseudoIdForFreeText('β2::μαρία', [], { paperArm: true });
    const codes = kiosk().paperCodesFor('Β2', 'Μαρία');
    assert.ok(codes.includes(before));
    assert.equal(new Set(codes).size, codes.length);
    // The computer that gave a code goes on using it, so its hub looks there too.
    assert.ok(P.paperCodesFor('Β2', 'Μαρία').includes(P.resolveFreeTextStudentId('Β2', 'Μαρία')));
});

test('the deletion form asks for both the class and the name', () => {
    for (const [cls, name] of [['', 'Μαρία'], ['Β2', ''], ['Β2', '  '], ['  ', 'Μαρία'], [null, null]]) {
        assert.deepEqual([...kiosk().paperCodesFor(cls, name)], [], `${cls} / ${name}`);
    }
});
