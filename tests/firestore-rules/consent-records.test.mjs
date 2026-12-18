/**
 * Firestore rules: `consentRecords`, a student's own consent choice kept with
 * the account (js/consent-record.js).
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { useRulesTestEnv, testEnv, authed, anonymous, authedEmail, seedTeacher } from './helpers.mjs';

useRulesTestEnv('demo-rules-consent-records');

const student = (uid = 'stu1') => authedEmail(uid, `${uid}@school.test`);
const record = (over = {}) => ({
    status: 'consented', dataCollection: true, publication: true, noticeVersion: 2,
    updatedAt: serverTimestamp(), ...over,
});

test('consentRecords: a signed-in student writes their own choice', async () => {
    await assertSucceeds(setDoc(doc(student(), 'consentRecords', 'stu1'), record()));
    await assertSucceeds(setDoc(doc(student(), 'consentRecords', 'stu1'),
        record({ status: 'withdrawn', dataCollection: false, publication: false })));
    await assertSucceeds(setDoc(doc(student(), 'consentRecords', 'stu1'),
        record({ status: 'declined', dataCollection: false, publication: false, noticeVersion: null })));
});

test('consentRecords: a student cannot write another account\'s choice', async () => {
    await assertFails(setDoc(doc(student('stu1'), 'consentRecords', 'stu2'),
        record({ status: 'withdrawn', dataCollection: false, publication: false })));
});

test('consentRecords: an anonymous session has no account to carry a choice', async () => {
    await assertFails(setDoc(doc(anonymous('anon1'), 'consentRecords', 'anon1'), record()));
});

test('consentRecords: the status and the data-collection flag must agree', async () => {
    await assertFails(setDoc(doc(student(), 'consentRecords', 'stu1'), record({ status: 'withdrawn' })));
    await assertFails(setDoc(doc(student(), 'consentRecords', 'stu1'), record({ dataCollection: false })));
    await assertFails(setDoc(doc(student(), 'consentRecords', 'stu1'),
        record({ status: 'declined', dataCollection: false, publication: true })), 'publication needs consent');
    await assertFails(setDoc(doc(student(), 'consentRecords', 'stu1'), record({ status: 'maybe' })));
});

test('consentRecords: the shape is fixed and the time is the server\'s', async () => {
    await assertFails(setDoc(doc(student(), 'consentRecords', 'stu1'), record({ extra: 'x' })));
    await assertFails(setDoc(doc(student(), 'consentRecords', 'stu1'), record({ updatedAt: '2026-12-18T00:00:00Z' })));
    const { updatedAt, ...noTime } = record();
    await assertFails(setDoc(doc(student(), 'consentRecords', 'stu1'), noTime));
    await assertFails(setDoc(doc(student(), 'consentRecords', 'stu1'), record({ noticeVersion: 'two' })));
    await assertFails(setDoc(doc(student(), 'consentRecords', 'stu1'), record({ dataCollection: 'yes' })));
});

test('consentRecords: the student and an admin read it; another student and a teacher do not', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'consentRecords', 'stu1'), { status: 'withdrawn', dataCollection: false, publication: false, updatedAt: new Date() });
    });
    await seedTeacher('teacher1', { activated: true });
    await seedTeacher('admin1', { activated: true, isAdmin: true });
    await assertSucceeds(getDoc(doc(student('stu1'), 'consentRecords', 'stu1')));
    await assertSucceeds(getDoc(doc(authed('admin1'), 'consentRecords', 'stu1')));
    await assertFails(getDoc(doc(student('stu2'), 'consentRecords', 'stu1')));
    await assertFails(getDoc(doc(authed('teacher1'), 'consentRecords', 'stu1')));
});

test('consentRecords: only an admin deletes one; the student cannot remove a withdrawal', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), 'consentRecords', 'stu1'), { status: 'withdrawn', dataCollection: false, publication: false, updatedAt: new Date() });
    });
    await seedTeacher('admin1', { activated: true, isAdmin: true });
    await assertFails(deleteDoc(doc(student('stu1'), 'consentRecords', 'stu1')));
    await assertSucceeds(deleteDoc(doc(authed('admin1'), 'consentRecords', 'stu1')));
});
