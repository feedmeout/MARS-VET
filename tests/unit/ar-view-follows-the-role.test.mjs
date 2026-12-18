/**
 * The AR view follows the student's role claim. Codex QA on cbcdaba: one
 * student, the app in two tabs; tab A sat in the AR view as the Recorder
 * while tab B took the Navigator and a teammate took the Recorder. Tab A
 * kept the Recorder's private clue and answered the team's decision; a
 * Confirm left open saved the old answer after the change.
 *
 * scene-viewer.html loads no app.js, so the app names the claim record
 * (marsvet-role-claim) and ar-session-guard.js follows it: when the record
 * holds the student in another role, or gives the page's role to a teammate,
 * the page closes for work behind an opaque overlay.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, loadUmd } from './source.mjs';

const APP = appSource();

function guard({ role = 'recorder', claim = { docId: 'T001_w2', studentId: 'S001' }, lesson = true, demo = false } = {}) {
    const store = new Map([['marsvet-team', JSON.stringify({ role })]]);
    // A class lesson on its clock (the live cache the app keeps while it runs).
    if (lesson) store.set('marsvet-live-cache', JSON.stringify({ endMs: Date.now() + 60000, sessionId: 'sess-1' }));
    if (claim) store.set('marsvet-role-claim', JSON.stringify(claim));
    const appended = [];
    const listeners = [];
    const seat = { left: 0, leave() { this.left++; } };
    const el = () => ({ style: {}, setAttribute() {}, appendChild() {}, textContent: '' });
    const ctx = loadUmd('ar-app/js/ar-session-guard.js', {
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
        sessionStorage: { getItem: (k) => (demo && k === 'marsvet-demo-mode' ? '1' : null) },
        location: { search: '?scenario=tourism-02&role=recorder', replace() {} },
        URLSearchParams,
        document: { body: { appendChild: (n) => appended.push(n) }, createElement: el, addEventListener() {} },
        setInterval: () => 1, clearInterval() {}, setTimeout: (f) => f(),
        navigator: { language: 'en' },
        IS_FIREBASE_CONFIGURED: true,
        FirebaseService: { isInitialized: true },
        MARSVET_RecorderSeat: seat,
        MV: { fb: { ensure: () => ({ auth: { onAuthStateChanged: (cb) => cb({ uid: 'u1' }) } }) } },
        firebase: {
            firestore: () => ({
                collection: (c) => ({
                    doc: (id) => ({
                        onSnapshot: (cb) => { listeners.push({ path: c + '/' + id, cb }); return () => {}; },
                    }),
                }),
            }),
        },
    });
    const watch = listeners.find((l) => l.path === 'roleRotationHistory/T001_w2');
    const send = (roles) => watch.cb({ exists: true, data: () => ({ roles }) });
    return { ctx, appended, watch, send, seat };
}

test('the AR view follows the claim record the app named', () => {
    const g = guard();
    assert.ok(g.watch, 'roleRotationHistory/T001_w2 is followed');
});

test('the student now the Navigator, a teammate the Recorder: the Recorder\'s page closes for work, opaque, and leaves the seat', () => {
    const g = guard();
    g.send({ navigator: 'S001', recorder: 'S003' });
    assert.equal(g.ctx.MARSVET_ROLE_MOVED, true);
    assert.equal(g.ctx.MARSVET_SESSION_OVER, true, 'the decision page and the event log refuse');
    assert.equal(g.appended.length, 1);
    assert.match(g.appended[0].style.cssText, /background: #0D141C;/, 'nothing of the clue shows through');
    assert.equal(g.seat.left, 1);
});

test('a teammate holds the page\'s role (the student cleared theirs): the page closes too', () => {
    const g = guard();
    g.send({ recorder: 'S003' });
    assert.equal(g.ctx.MARSVET_ROLE_MOVED, true);
});

test('the record holds the role, or nothing of the student\'s: the page stays open', () => {
    for (const roles of [{ recorder: 'S001' }, {}, { navigator: 'S002' }]) {
        const g = guard();
        g.send(roles);
        assert.notEqual(g.ctx.MARSVET_ROLE_MOVED, true, JSON.stringify(roles));
        assert.equal(g.appended.length, 0);
    }
});

test('no record named (a guest, an older app), no class lesson on its clock, or the demo: nothing is followed', () => {
    assert.equal(guard({ claim: null }).watch, undefined);
    assert.equal(guard({ lesson: false }).watch, undefined, 'practice and revision open any role');
    assert.equal(guard({ demo: true }).watch, undefined, 'the camera demo opens any role from the address');
});

test('the app names the record and the id the student holds it under, and writes only a change', () => {
    const store = new Map();
    let writes = 0;
    const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { writes++; store.set(k, v); } };
    const note = loadMethod(APP, '_noteRoleClaimRecord', { localStorage });
    const app = { _roleCoordRef: { id: 'T001_w2' }, studentId: 'S001-oppsxp71l' };
    note.call(app);
    note.call(app);
    assert.deepEqual(JSON.parse(store.get('marsvet-role-claim')), { docId: 'T001_w2', studentId: 'S001-oppsxp71l' });
    assert.equal(writes, 1);
});
