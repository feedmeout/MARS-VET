/**
 * "The Low scaffolding button never reaches students."
 *
 * The premise is stale. The fix already gave Low its own kind: the
 * dashboard's Low button writes `kind: 'scaffolding-reset'`, and app.js
 * routes that to `_clearScaffoldingBump`. `scaffolding-intervention.test.mjs`
 * and `scaffold-override-clearable.test.mjs` pin all of it. (The attention
 * queue's idle-writer action wrote the reset too for a while, as
 * `lower-scaffolding`; it is "Add scaffolding" and writes the bump now, so
 * the backlog this file replays holds both kinds from both writers.)
 *
 * What is NOT fixed is the BACKLOG. `_initTeacherInterventionsListener` opens
 * a query with no `orderBy`, so every intervention doc the team has ever
 * received is replayed as an `added` change on the next page load. Two
 * separate defects came out of that, and each one undoes a landed fix:
 *
 *  1. **Replay order is random.** A query with no orderBy is returned in
 *     document-id order and `.add()` mints random ids, so a bump and the reset
 *     that took it back off land in either order. About half the time the bump
 *     lands last and the teacher's "back to normal" is silently undone by the
 *     student's next reload — the Low button reaching the device and then
 *     being overwritten by a doc from before it.
 *
 *  2. **A replayed bump re-stamps its own week.** `_applyScaffoldingBump`
 *     writes `_writeScaffoldOverride('high', this.getCurrentWeek())` — the
 *     week it is being REPLAYED in, not the week it was sent in. So a week-2
 *     bump rewrote itself as a week-5 bump on every load and an earlier fix's expiry
 *     never fired. The team stayed on HIGH through weeks 4-6, whose assigned
 *     level is LOW. Scaffolding level IS the study's manipulation, so that is
 *     the exact corruption the finding was written to remove, arriving by another door.
 *
 * Fixed at the one chokepoint: `_orderInterventions` sorts each batch by
 * `createdAt`, and `_isCurrentLessonDay` bounds a BACKLOG bump to the lesson
 * happening now. Resets are deliberately NOT bounded — clearing returns the
 * team to the level their condition assigns, so it is safe in every direction
 * a bump is not.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');

/** Brace-match a CLASS method out of app.js, string- and comment-aware. */
function lift(signature) {
    const at = APP.indexOf('\n    ' + signature);
    assert.notEqual(at, -1, `${signature} must still exist`);
    const start = at + 5;
    let i = APP.indexOf('{', start);
    let depth = 0, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], n = APP[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return APP.slice(start, i + 1);
}

// ---------------------------------------------------------------------------
// A fixed clock, built from LOCAL date parts so the "same calendar day"
// comparison means the same thing in every timezone the suite might run in.
// Local noon can never be on the previous or next local day.
// ---------------------------------------------------------------------------
const NOW = new Date(2026, 6, 27, 12, 0, 0);                 // Mon 27 Jul, local noon
const EARLIER_TODAY = new Date(2026, 6, 27, 9, 30, 0).toISOString();
const LATER_TODAY = new Date(2026, 6, 27, 12, 45, 0).toISOString();
const IN_A_MOMENT = new Date(2026, 6, 27, 12, 0, 30).toISOString();  // after the listener attaches
const YESTERDAY = new Date(2026, 6, 26, 12, 0, 0).toISOString();
const THREE_WEEKS_AGO = new Date(2026, 6, 6, 10, 0, 0).toISOString();  // a week-2 lesson

function fixedClock() {
    const fixed = NOW.getTime();
    return class FakeDate extends Date {
        constructor(...args) {
            if (args.length === 0) super(fixed); else super(...args);
        }
        static now() { return fixed; }
    };
}

/**
 * A student device with the real listener, the real override read/write/clear
 * methods, and a Firestore stub that hands the snapshot callback back so a
 * batch of `added` changes can be delivered in a chosen order.
 */
function device({ teamId = 'T007', week = 5, seed = null } = {}) {
    const store = new Map();
    if (seed !== null) store.set('marsvet-scaffold-override-' + teamId, seed);
    const localStorage_ = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };

    const hints = [];
    const switched = [];
    let onSnap = null;
    let unsubscribed = 0;

    const firebase_ = {
        firestore: function () {
            return {
                // where() chains: the listener may add a createdAt bound
                // (_listenTeacherChannel), which this stub ignores — it
                // delivers whatever batch the test hands it.
                collection: () => {
                    const q = {
                        where: () => q,
                        onSnapshot: (cb) => { onSnap = cb; return () => { unsubscribed++; }; },
                    };
                    return q;
                },
            };
        },
    };

    const self = {
        teamId,
        currentLanguage: 'en',
        currentScaffolding: null,
        currentScenario: { week },
        _scaffoldOverride: null,
        _weekNow: week,
        getCurrentWeek() { return this._weekNow; },
        _showTeacherHint(msg) { hints.push(msg); },
        switchScaffoldLevel(level) { switched.push(level); },
    };

    const FakeDate = fixedClock();
    const obj = new Function(
        'firebase', 'localStorage', 'window', 'document', 'Date', 'Number',
        'JSON', 'console', 'Array', 'Set',
        `return ({
            ${lift('_initTeacherInterventionsListener() {')},
            ${lift('_hasScaffoldOverrideState() {')},
            ${lift('_teacherChannelSinceIso(nowMs) {')},
            ${lift('_listenTeacherChannel(db, collection, teamId, sinceIso, onSnap, onErr) {')},
            ${lift('_teardownTeacherInterventionsListener() {')},
            ${lift('_orderInterventions(changes) {')},
            ${lift('_isCurrentLessonDay(createdAt) {')},
            ${lift('_scaffoldOverrideKey() {')},
            ${lift('_getScaffoldOverride() {')},
            ${lift('_writeScaffoldOverride(level, week) {')},
            ${lift('_clearScaffoldingBump(live) {')},
            ${lift('_applyScaffoldingBump(live) {')}
        });`
    )(firebase_, localStorage_, {}, { getElementById: () => null }, FakeDate,
        Number, JSON, { log() {}, warn() {} }, Array, Set);
    for (const k of Object.keys(obj)) self[k] = obj[k];

    self._initTeacherInterventionsListener();
    assert.ok(onSnap, 'the listener must have subscribed');

    /** Hand Firestore's answer back in the given array order. */
    const deliver = (docs) => onSnap({
        docChanges: () => docs.map((d, i) => ({
            type: d.type || 'added',
            doc: { id: d.id || ('doc-' + i), data: () => d.data },
        })),
    });

    return {
        s: self,
        hints,
        switched,
        deliver,
        stored: () => (store.has('marsvet-scaffold-override-' + teamId)
            ? store.get('marsvet-scaffold-override-' + teamId) : null),
    };
}

const bump = (createdAt, id) => ({ id, data: { kind: 'scaffolding-bump', delta: 1, createdAt } });
const reset = (createdAt, id) => ({ id, data: { kind: 'scaffolding-reset', delta: 0, createdAt } });

// ---------------------------------------------------------------------------
// 1. The backlog replays in the order the teacher made it.
// ---------------------------------------------------------------------------

test('a reset is not undone by an older bump replayed after it', () => {
    // The finding. Firestore returns the batch in document-id order, which is
    // random — here the reset happens to come back first. Applied in arrival
    // order the team ends on HIGH, i.e. the teacher pressed Low and the next
    // reload put the support straight back.
    const d = device({ week: 5 });
    d.deliver([reset(LATER_TODAY, 'zzz'), bump(EARLIER_TODAY, 'aaa')]);
    assert.equal(d.s._getScaffoldOverride(), null, 'the last thing the teacher did was Low');
    assert.equal(d.stored(), null, 'and nothing is left in storage to re-apply it');
});

test('the same batch in the other arrival order agrees', () => {
    const d = device({ week: 5 });
    d.deliver([bump(EARLIER_TODAY, 'aaa'), reset(LATER_TODAY, 'zzz')]);
    assert.equal(d.s._getScaffoldOverride(), null);
});

test('a bump made AFTER a reset still wins', () => {
    // The sort must not simply favour resets — the teacher may add support
    // back, and the last thing they did is what the team gets.
    const d = device({ week: 5 });
    d.deliver([bump(LATER_TODAY, 'aaa'), reset(EARLIER_TODAY, 'zzz')]);
    assert.equal(d.s._getScaffoldOverride(), 'high');
});

test('_orderInterventions is stable and survives junk', () => {
    const d = device();
    const mk = (createdAt, id) => ({ doc: { id, data: () => ({ createdAt }) } });
    const order = (list) => d.s._orderInterventions(list).map((c) => c.doc.id);

    assert.deepEqual(order([mk(LATER_TODAY, 'b'), mk(EARLIER_TODAY, 'a')]), ['a', 'b']);
    // No createdAt sorts first (oldest), and ties keep their arrival order.
    assert.deepEqual(
        order([mk(EARLIER_TODAY, 'c'), mk(undefined, 'a'), mk(undefined, 'b')]),
        ['a', 'b', 'c']
    );
    // A doc whose data() throws must not take the whole snapshot down.
    const exploding = { doc: { id: 'x', data: () => { throw new Error('offline'); } } };
    assert.deepEqual(order([mk(EARLIER_TODAY, 'c'), exploding]), ['x', 'c']);
    assert.deepEqual(order(null), []);
});

// ---------------------------------------------------------------------------
// 2. A replayed bump cannot outlive its lesson.
// ---------------------------------------------------------------------------

test('a week-2 bump does not re-pin the team to HIGH in week 5', () => {
    // An earlier fix's expiry lives in localStorage; the intervention doc outlives it and
    // was re-stamped with getCurrentWeek() on every replay, so the expiry could
    // never fire — the study's manipulation being changed silently.
    const d = device({ week: 5 });
    d.deliver([bump(THREE_WEEKS_AGO, 'old')]);
    assert.equal(d.s._getScaffoldOverride(), null, 'the team is on their assigned LOW');
    assert.equal(d.stored(), null, 'and no week-5 override was minted from a week-2 doc');
    assert.deepEqual(d.switched, [], 'nothing was re-rendered at HIGH');
});

test('yesterday is already another lesson', () => {
    const d = device({ week: 5 });
    d.deliver([bump(YESTERDAY, 'old')]);
    assert.equal(d.s._getScaffoldOverride(), null);
});

test('a bump from THIS lesson is still replayed', () => {
    // The case the backlog replay exists for: a student who joins on another
    // device after the teacher has already added support. Bounding the backlog
    // must not cost the late joiner.
    const d = device({ week: 5 });
    d.deliver([bump(EARLIER_TODAY, 'today')]);
    assert.equal(d.s._getScaffoldOverride(), 'high', 'the active bump reaches the new device');
    assert.match(String(d.stored()), /"week":5/);
    assert.equal(d.hints.length, 0, 'silently — it is not news to this lesson');
});

test('a live bump is unaffected by the day bound', () => {
    // Live docs deliberately skip the date test: it is the TEACHER\'s clock in
    // createdAt, and a bump the teacher just sent must never be suppressed
    // because their device disagrees about the date.
    const d = device({ week: 5 });
    d.deliver([bump(IN_A_MOMENT, 'live')]);
    assert.equal(d.s._getScaffoldOverride(), 'high');
    assert.equal(d.hints.length, 1, 'and the student is told');
    assert.match(d.hints[0], /added more writing support/i);
});

test('a stale RESET still clears — lowering is safe in every direction', () => {
    // Asymmetry on purpose. Clearing returns the team to the level their
    // condition assigns, so replaying an old one can only ever restore the
    // study default; replaying an old bump changes the manipulation.
    const d = device({ week: 5, seed: JSON.stringify({ level: 'high', week: 5, at: 1 }) });
    assert.equal(d.s._getScaffoldOverride(), 'high', 'precondition: a live override');
    d.s._scaffoldOverride = 'high';
    d.deliver([reset(THREE_WEEKS_AGO, 'old')]);
    assert.equal(d.s._getScaffoldOverride(), null);
    assert.equal(d.stored(), null);
});

test('_isCurrentLessonDay refuses everything it cannot date', () => {
    const d = device();
    assert.equal(d.s._isCurrentLessonDay(EARLIER_TODAY), true);
    assert.equal(d.s._isCurrentLessonDay(LATER_TODAY), true);
    assert.equal(d.s._isCurrentLessonDay(YESTERDAY), false);
    assert.equal(d.s._isCurrentLessonDay(THREE_WEEKS_AGO), false);
    for (const junk of [undefined, null, '', 'yesterday', {}, 0, { seconds: 1 }, new Date()]) {
        assert.equal(d.s._isCurrentLessonDay(junk), false, String(junk));
    }
});

// ---------------------------------------------------------------------------
// 3. Nothing the listener already guaranteed was traded away.
// ---------------------------------------------------------------------------

test('a doc delivered twice is applied once', () => {
    const d = device({ week: 5 });
    d.deliver([bump(IN_A_MOMENT, 'live')]);
    d.deliver([bump(IN_A_MOMENT, 'live')]);
    assert.equal(d.hints.length, 1, 'the seen-id guard still holds through the sort');
});

test('non-added changes and unknown kinds are ignored', () => {
    const d = device({ week: 5 });
    d.deliver([
        { id: 'm', type: 'modified', data: { kind: 'scaffolding-bump', createdAt: IN_A_MOMENT } },
        { id: 'h', data: { kind: 'hint', createdAt: IN_A_MOMENT } },
    ]);
    assert.equal(d.s._getScaffoldOverride(), null);
    assert.equal(d.hints.length, 0);
});

test('the listener is what orders the batch, not the caller', () => {
    // A behavioural test above catches a reverted sort, but only while the
    // wiring goes through _orderInterventions. Pin the wiring too, so removing
    // the call cannot leave the behaviour tests passing against a copy.
    // The snapshot handler is handed to _listenTeacherChannel, which
    // attaches it to whichever query (bounded or whole-channel) it arms.
    assert.match(
        APP,
        /_listenTeacherChannel\(db, 'interventions', this\.teamId, dayIso,\s*\(snap\) => this\._orderInterventions\(snap\.docChanges\(\)\)\.forEach\(handle\), onErr\)/,
        'the interventions snapshot must be ordered before it is applied'
    );
});
