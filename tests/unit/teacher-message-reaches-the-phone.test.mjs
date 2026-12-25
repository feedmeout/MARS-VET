/**
 * What the teacher sends reaches every phone of the team.
 *
 * A message counted as old when its time, by the teacher's computer, was before
 * the page's opening, by the phone. On a phone that ran four minutes fast every
 * message of the first four minutes after each page load was dropped, and the
 * live page said "Sent". So was every message sent while the student was in the
 * AR view, a page of its own that hears no teacher: "Get attention" to a team
 * in AR reached nobody. A tab now remembers what it has had, and shows the rest
 * as the student comes back.
 *
 * Fails against the unmodified tree: 4 of 5 (the first page's backlog passes).
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, method } from './source.mjs';

const APP = appSource();
const NINE = new Date(2026, 10, 19, 9, 0, 0).getTime();
const min = (n) => n * 60000;
const iso = (at) => new Date(at).toISOString();

/** A phone's tab: its pages come and go, its sessionStorage stays. `fast`: its clock is ahead by so much. */
function tab({ fast = 0 } = {}) {
    let now = NINE;                    // the right time, and the teacher's
    const sent = [];
    const kept = new Map();
    const sessionStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) };
    const Clock = class extends Date { constructor(...a) { super(...(a.length ? a : [now + fast])); } static now() { return now + fast; } };
    let page = null;
    const answer = (l, docs, fromCache = false) => {
        const added = docs.filter((d) => d.c === l.c && !l.has.has(d.id));
        added.forEach((d) => l.has.add(d.id));
        l.next({ metadata: { fromCache }, docChanges: () => added.map((d) => ({ type: 'added', doc: { id: d.id, data: () => d.data } })) });
    };
    return {
        /** A page of the tab opens: the listeners start, with the copy the device held first. */
        open(team = 'T001', { lang = 'en', cached = [] } = {}) {
            const listens = [];
            const db = { collection: (c) => { const q = { where: () => q, onSnapshot: (...a) => {
                const l = { c, next: a.find((f) => typeof f === 'function'), has: new Set() };
                listens.push(l);
                return () => {};
            } }; return q; } };
            const body = ['_initTeacherHintsListener', '_teardownTeacherHintsListener', '_teacherChannelSinceIso', '_listenTeacherChannel',
                '_initTeacherInterventionsListener', '_teardownTeacherInterventionsListener', '_orderInterventions', '_isCurrentLessonDay']
                .map((m) => method(APP, m)).join(',\n');
            const app = new Function('firebase', 'Date', 'sessionStorage', 'console', `return ({ ${body} });`)(
                { firestore: () => db, auth: () => ({ currentUser: {} }) }, Clock, sessionStorage, { warn() {} });
            page = { listens, shown: [], chimes: 0, support: [] };
            const here = page;
            Object.assign(app, { teamId: team, currentLanguage: lang, _showTeacherHint: (t) => here.shown.push(t),
                _playAttentionChime: () => { here.chimes++; }, _hasScaffoldOverrideState: () => false,
                _applyScaffoldingBump: (live) => here.support.push(live) });
            app._initTeacherHintsListener();
            app._initTeacherInterventionsListener();
            if (cached.length) listens.forEach((l) => answer(l, sent.filter((d) => cached.includes(d.id)), true));
            listens.forEach((l) => answer(l, sent));
            return here;
        },
        close() { page = null; },
        /** The teacher sends; a page that listens hears it at once. */
        send(id, text, more = {}, c = 'hints') {
            sent.push({ id, c, data: { teamId: 'T001', text, createdAt: iso(now), ...more } });
            if (page) page.listens.forEach((l) => l.c === c && answer(l, sent));
        },
        pass(ms) { now += ms; },
    };
}

test('a phone whose clock is four minutes fast shows a message sent a minute after its page opened', () => {
    const t = tab({ fast: min(4) });
    const page = t.open();
    t.pass(min(1));
    t.send('h1', 'Look again at the coil');
    assert.deepEqual(page.shown, ['Look again at the coil']);
});

test('so does one that starts from the copy it held, when the server has nothing to add', () => {
    const t = tab({ fast: min(4) });
    t.send('h0', 'Good morning');
    t.pass(min(20));
    const page = t.open('T001', { cached: ['h0'] });
    t.pass(min(1));
    t.send('h1', 'Look again at the coil');
    assert.deepEqual(page.shown, ['Look again at the coil']);
});

test('what was sent while the student was in the AR view is shown on the way back, together and once', () => {
    const t = tab();
    t.open();
    t.pass(min(2));
    t.close();                                   // the AR view
    t.pass(min(1));
    t.send('h1', 'Look at the gauge', { textEl: 'Κοιτάξτε το μανόμετρο' });
    t.pass(min(2));
    t.send('h2', 'Five minutes left', { textEl: 'Πέντε λεπτά ακόμα', sound: true });
    t.send('n1', 'Keep going', { textEl: 'Συνεχίστε' }, 'nudges');
    t.pass(min(1));
    const back = t.open('T001', { lang: 'el' });
    assert.equal(back.shown.at(-1), 'Κοιτάξτε το μανόμετρο\nΠέντε λεπτά ακόμα\nΣυνεχίστε', 'one notice stands at a time');
    assert.equal(back.chimes, 1);
    t.close();
    t.pass(min(1));
    assert.deepEqual(t.open().shown, [], 'not a second time');
});

test('a page that opens for the first time, or for another team, shows nothing from before', () => {
    const t = tab();
    t.send('h1', 'Look at the gauge');
    t.pass(min(3));
    assert.deepEqual(t.open('T002').shown, []);
    assert.deepEqual(t.open().shown, []);
    t.close();
    t.send('h2', 'Good work');
    t.pass(min(60));                             // the next lesson, in the same tab
    assert.deepEqual(t.open().shown, []);
});

test('extra support sent to a fast phone shows on the open report, not on the next one only', () => {
    const t = tab({ fast: min(4) });
    const page = t.open();
    t.pass(min(1));
    t.send('i1', undefined, { kind: 'scaffolding-bump', delta: 1 }, 'interventions');
    assert.deepEqual(page.support, [true]);
});
