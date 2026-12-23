/**
 * Firestore rules: `teamSeats`.
 *
 * Run via:  cd tests && npm run test:rules
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
    doc,
    setDoc,
    getDoc,
    updateDoc,
    deleteDoc,
    serverTimestamp,
    deleteField,
} from 'firebase/firestore';
import { useRulesTestEnv, testEnv, unauth, teammate, outsider, seedTeam } from './helpers.mjs';
import { loadUmd } from '../unit/source.mjs';

useRulesTestEnv('demo-rules-team-seats');

// =====================================================================
// teamSeats — the Recorder's seat (js/recorder-seat.js, seam RECORDER-SEAT).
// One record per team's scenario in a lesson: `firstAt` and each role's last check-in
// are the server's time; a station's seat, `seats.<n>`, is written once by a
// teammate and only when the record shows the Recorder's silence by the
// server's clock (90 s since the Recorder's last check-in, or since
// `firstAt` when the Recorder never checked in).
// =====================================================================

const SEAT_ID = 'T025__tourism-01';
const SEAT_BASE = { teamId: 'T025', scenarioId: 'tourism-01' };
async function seedSeat(data, id = SEAT_ID) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teamSeats/${id}`), { ...SEAT_BASE, ...data });
    });
}
async function ago(seconds) {
    const { Timestamp } = await import('firebase/firestore');
    return Timestamp.fromMillis(Date.now() - seconds * 1000);
}
function seatAt(role, reason) {
    return { role, reason, at: serverTimestamp() };
}

test('teamSeats: a fresh lesson opens with the Recorder and its own 90 s, without resetting the previous seat', async () => {
    await seedTeam('T025');
    const { docId } = loadUmd('ar-app/js/recorder-seat.js').MARSVET_RecorderSeat;
    const first = docId('T025', 'tourism-01', 'session_1');
    const next = docId('T025', 'tourism-01', 'session_2');
    const who = teammate('critic-uid');
    const old = doc(who, `teamSeats/${first}`);
    const fresh = doc(who, `teamSeats/${next}`);
    await seedSeat({ firstAt: await ago(120), beats: { critic: await ago(5) } }, first);
    await assertSucceeds(updateDoc(old, { 'seats.0': seatAt('critic', 'absent'), newSeat: '0' }));
    await assertSucceeds(setDoc(fresh, { ...SEAT_BASE, firstAt: serverTimestamp(), beats: { critic: serverTimestamp() } }));
    assert.equal((await getDoc(fresh)).data().seats, undefined);
    await assertFails(updateDoc(fresh, { 'seats.0': seatAt('critic', 'absent'), newSeat: '0' }));
    await assertSucceeds(updateDoc(fresh, { 'beats.recorder': serverTimestamp() }));
    await assertFails(getDoc(doc(outsider(), `teamSeats/${next}`)));
    await assertFails(updateDoc(doc(outsider(), `teamSeats/${next}`), { 'beats.recorder': serverTimestamp() }));
    await assertFails(updateDoc(old, { 'seats.0': deleteField() }));
    await assertFails(deleteDoc(old));
    assert.equal((await getDoc(old)).data().seats[0].role, 'critic');
});

test('teamSeats: a rostered teammate opens the record with the server\'s time, others check in, the team reads it', async () => {
    await seedTeam('T025');
    await assertSucceeds(setDoc(doc(teammate('critic-uid'), `teamSeats/${SEAT_ID}`),
        { ...SEAT_BASE, firstAt: serverTimestamp(), beats: { critic: serverTimestamp() } }));
    await assertSucceeds(setDoc(doc(teammate(), `teamSeats/${SEAT_ID}`),
        { beats: { recorder: serverTimestamp() } }, { merge: true }));
    // Two roles of a paired seat in one write.
    await assertSucceeds(setDoc(doc(teammate('pair-uid'), `teamSeats/${SEAT_ID}`),
        { beats: { navigator: serverTimestamp(), narrator: serverTimestamp() } }, { merge: true }));
    const snap = await getDoc(doc(teammate(), `teamSeats/${SEAT_ID}`));
    assert.deepEqual(Object.keys(snap.data().beats).sort(), ['critic', 'narrator', 'navigator', 'recorder']);
    await assertFails(getDoc(doc(outsider(), `teamSeats/${SEAT_ID}`)));
    await assertFails(getDoc(doc(unauth(), `teamSeats/${SEAT_ID}`)));
});

test('teamSeats: no time of the device\'s own, no unknown role or field, no other team, no change to the record\'s first time', async () => {
    await seedTeam('T025');
    const { Timestamp } = await import('firebase/firestore');
    const ref = (who = teammate()) => doc(who, `teamSeats/${SEAT_ID}`);
    // Opening the record: firstAt and the check-in are the server's time.
    await assertFails(setDoc(ref(), { ...SEAT_BASE, firstAt: Timestamp.fromMillis(Date.now() - 3600 * 1000), beats: { critic: serverTimestamp() } }));
    await assertFails(setDoc(ref(), { ...SEAT_BASE, beats: { critic: serverTimestamp() } }));
    await assertFails(setDoc(ref(), { ...SEAT_BASE, firstAt: serverTimestamp(), beats: { critic: Date.now() } }));
    // No seat can come with the record itself: nobody has been quiet yet.
    await assertFails(setDoc(ref(), { ...SEAT_BASE, firstAt: serverTimestamp(), beats: { critic: serverTimestamp() },
        seats: { 0: seatAt('critic', 'absent') }, newSeat: '0' }));
    await assertSucceeds(setDoc(ref(), { ...SEAT_BASE, firstAt: serverTimestamp(), beats: { critic: serverTimestamp() } }));
    await assertFails(setDoc(ref(), { beats: { recorder: Timestamp.fromMillis(Date.now() + 3600 * 1000) } }, { merge: true }));
    await assertFails(setDoc(ref(), { beats: { teacher: serverTimestamp() } }, { merge: true }));
    await assertFails(setDoc(ref(), { beats: { critic: serverTimestamp() }, evil: 1 }, { merge: true }));
    await assertFails(setDoc(ref(), { firstAt: serverTimestamp() }, { merge: true }));
    await assertFails(setDoc(ref(), { scenarioId: 'hvac-01' }, { merge: true }));
    await assertFails(updateDoc(ref(), { 'beats.critic': deleteField() }));
    // Off the roster, or for another team's record.
    await assertFails(setDoc(ref(outsider()), { beats: { critic: serverTimestamp() } }, { merge: true }));
    await assertFails(setDoc(doc(teammate(), 'teamSeats/T999__tourism-01'),
        { teamId: 'T025', scenarioId: 'tourism-01', firstAt: serverTimestamp(), beats: { critic: serverTimestamp() } }));
});

test('teamSeats: a station\'s seat passes only after the Recorder\'s 90 s of silence, by the server\'s clock', async () => {
    await seedTeam('T025');
    const ref = doc(teammate('critic-uid'), `teamSeats/${SEAT_ID}`);
    // The Recorder checked in 30 s ago: too soon, for any reason.
    await seedSeat({ firstAt: await ago(600), beats: { recorder: await ago(30), critic: await ago(5) } });
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'silent'), newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'absent'), newSeat: '1' }));
    // The Recorder never checked in and the scenario opened 30 s ago: too soon.
    await seedSeat({ firstAt: await ago(30), beats: { critic: await ago(5) } });
    await assertFails(updateDoc(ref, { 'seats.0': seatAt('critic', 'absent'), newSeat: '0' }));
    // ... and 120 s ago: the seat passes, as 'absent' only.
    await seedSeat({ firstAt: await ago(120), beats: { critic: await ago(5) } });
    await assertFails(updateDoc(ref, { 'seats.0': seatAt('critic', 'silent'), newSeat: '0' }));
    await assertSucceeds(updateDoc(ref, { 'seats.0': seatAt('critic', 'absent'), newSeat: '0' }));
    // The Recorder quiet for 120 s: 'silent' only.
    await seedSeat({ firstAt: await ago(600), beats: { recorder: await ago(120), critic: await ago(5) } });
    await assertFails(updateDoc(ref, { 'seats.2': seatAt('critic', 'absent'), newSeat: '2' }));
    await assertSucceeds(updateDoc(ref, { 'seats.2': seatAt('critic', 'silent'), newSeat: '2' }));
});

test('teamSeats: a station\'s seat is written once, to a teammate\'s role, at the server\'s time, and never moves', async () => {
    await seedTeam('T025');
    const ref = doc(teammate('critic-uid'), `teamSeats/${SEAT_ID}`);
    await seedSeat({ firstAt: await ago(900), beats: { recorder: await ago(300), critic: await ago(5) } });
    // Never to the Recorder's own role, another reason, a time of the device's own,
    // an unknown key, a station the write does not name, or two stations at once.
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('recorder', 'silent'), newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'bored'), newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': { role: 'critic', reason: 'silent', at: Date.now() }, newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': { ...seatAt('critic', 'silent'), note: 'x' }, newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'silent') }));
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'silent'), newSeat: '2' }));
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('critic', 'silent'), 'seats.2': seatAt('critic', 'silent'), newSeat: '1' }));
    await assertFails(updateDoc(ref, { newSeat: '3' }));
    await assertSucceeds(updateDoc(ref, { 'seats.1': seatAt('critic', 'silent'), newSeat: '1' }));
    // Once in, it stays: not moved, not removed, not written again.
    await assertFails(updateDoc(ref, { 'seats.1': seatAt('narrator', 'silent'), newSeat: '1' }));
    await assertFails(updateDoc(ref, { 'seats.1': deleteField() }));
    await assertFails(updateDoc(ref, { seats: {} }));
    // Check-ins carry on, and the next station's seat can pass too.
    await assertSucceeds(setDoc(doc(teammate(), `teamSeats/${SEAT_ID}`), { beats: { navigator: serverTimestamp() } }, { merge: true }));
    await assertSucceeds(updateDoc(ref, { 'seats.2': seatAt('narrator', 'silent'), newSeat: '2' }));
    const snap = await getDoc(ref);
    assert.deepEqual(Object.keys(snap.data().seats).sort(), ['1', '2']);
    assert.equal(snap.data().seats['1'].role, 'critic');
    // The Recorder back: no seat passes while they check in.
    await assertSucceeds(setDoc(doc(teammate(), `teamSeats/${SEAT_ID}`), { beats: { recorder: serverTimestamp() } }, { merge: true }));
    await assertFails(updateDoc(ref, { 'seats.3': seatAt('critic', 'silent'), newSeat: '3' }));
});

test('teamSeats: delete is the team staff\'s only', async () => {
    await seedTeam('T025');
    await seedSeat({ firstAt: await ago(60), beats: { critic: await ago(5) } });
    await assertFails(deleteDoc(doc(teammate(), `teamSeats/${SEAT_ID}`)));
    await assertFails(deleteDoc(doc(unauth(), `teamSeats/${SEAT_ID}`)));
});
