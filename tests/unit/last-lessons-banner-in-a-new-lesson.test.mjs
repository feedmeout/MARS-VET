/**
 * Last week's lesson no longer says "Your class session has ended." over this week's.
 *
 * A phone comes to every lesson but the first with the link of the one before. Until the student
 * pressed Start, the class banner (js/session-resume.js) followed that link: the class was playing,
 * and the Role screen read "Your class session has ended." with a "Continue independently" button,
 * which clears the link. Found by following one class through several weeks (25 Dec 2026).
 *
 * Runs the module over a stand-in for the page and for the database.
 *
 * Fails against the unmodified tree: 3 of 5 (the others hold what stays as it was).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

const MIN = 60000, WEEK = 7 * 24 * 60 * MIN;
const lesson = (state, startedAgo, more = {}) => ({ state, className: '2A', classId: 'C01', teacherId: 'T',
    liveStartTimeMs: Date.now() - startedAgo, durationMs: 45 * MIN, ...more });

function phone(docs, team) {
    const byId = {}, watchers = new Set();
    const element = () => ({ classList: { toggle() {} }, setAttribute() {}, innerHTML: '', button: {},
        querySelector() { return /data-srb-action/.test(this.innerHTML) ? this.button : null; },
        remove() { delete byId[this.id]; } });
    const add = (el) => { byId[el.id] = el; };
    const document = { readyState: 'complete', head: { appendChild: add }, body: { firstChild: null, insertBefore: add },
        createElement: element, getElementById: (id) => byId[id] || null, addEventListener() {} };
    const store = new Map([['marsvet-active-class-session', JSON.stringify({ sessionId: 'last', className: '2A' })]]);
    if (team) store.set('marsvet-team', JSON.stringify(team));
    const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    const listen = (read) => (cb) => { const run = () => cb(read()); watchers.add(run); run(); return () => watchers.delete(run); };
    const query = (tests) => ({
        where: (field, op, value) => query([...tests, (d) => d[field] === value]),
        onSnapshot: listen(() => Object.values(docs).filter((d) => tests.every((f) => f(d))).map((d) => ({ data: () => d }))),
    });
    const firebase = { firestore: () => ({ collection: () => ({ ...query([]),
        doc: (id) => ({ onSnapshot: listen(() => ({ exists: !!docs[id], data: () => docs[id] })) }) }) }) };
    const MV = { html: { escape: String }, i18n: { loginT: (key, fallback) => fallback } };
    const window = { MV, firebase };
    vm.runInNewContext(repoSource('ar-app/js/session-resume.js'), { window, document, localStorage, MV, console, Date, JSON });
    return {
        says: () => (byId['session-resume-banner']?.innerHTML || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
        changed: () => [...watchers].forEach((run) => run()),
        link: (id) => { store.set('marsvet-active-class-session', JSON.stringify({ sessionId: id, className: '2A' })); window.SessionResume.adoptSession(); },
        press: () => byId['session-resume-banner'].button.onclick(),
        listeners: () => watchers.size,
    };
}

test('a phone that opens the app in the new lesson hears nothing of last week’s end', () => {
    const docs = { last: lesson('ended', WEEK), now: lesson('active', 5 * MIN) };
    const p = phone(docs);
    assert.equal(p.says(), '');
    p.changed();
    assert.equal(p.says(), '', 'nor when the old record is read again');
    p.link('now');                                   // Start
    assert.match(p.says(), /In class: 2A/);
    docs.now.state = 'ended';
    p.changed();
    assert.match(p.says(), /has ended\. 2A/, 'the end of its own lesson is still told');
});

test('the line goes when the teacher starts the lesson over an open Role screen', () => {
    const docs = { last: lesson('locked', WEEK) };
    const p = phone(docs);
    assert.match(p.says(), /has ended\. 2A Continue independently/, 'between lessons, as before');
    docs.now = lesson('active', 0);
    p.changed();
    assert.equal(p.says(), '');
});

test('a student whom the new term has put in another class', () => {
    const docs = { last: lesson('ended', WEEK), old: lesson('active', 0), now: lesson('active', 0, { classId: 'C02' }) };
    assert.equal(phone(docs, { teamId: 'T9', classId: 'C02' }).says(), '');
    delete docs.now;
    assert.match(phone(docs, { teamId: 'T9', classId: 'C02' }).says(), /has ended\./, 'the old class’s lesson is not theirs');
});

test('another teacher’s class, another class, and a lesson past its clock are not the next lesson', () => {
    const docs = { last: lesson('ended', WEEK), a: lesson('active', 0, { teacherId: 'U' }),
        b: lesson('active', 0, { classId: 'C02' }), c: lesson('active', 50 * MIN) };
    assert.match(phone(docs).says(), /has ended\./);
});

test('a pause and its Unlock stay with the lesson, and the button leaves no listener behind', () => {
    const docs = { last: lesson('locked', 5 * MIN) };
    const p = phone(docs);
    assert.match(p.says(), /paused the class/);
    docs.last.state = 'active';
    p.changed();
    assert.match(p.says(), /In class:/);
    docs.last.liveStartTimeMs -= WEEK;
    docs.last.state = 'ended';
    p.changed();
    p.press();
    assert.equal(p.says(), '');
    assert.equal(p.listeners(), 0);
});
