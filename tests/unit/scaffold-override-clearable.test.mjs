/**
 * A teacher's "Add scaffolding" click pinned a team to HIGH for the rest
 * of the six-week study, and nothing could undo it.
 *
 * _applyScaffoldingBump wrote
 *
 *     localStorage.setItem('marsvet-scaffold-override-<teamId>', 'high')
 *
 * and loadScaffolding forced it over the week default:
 *
 *     const scaffoldOverride = this._getScaffoldOverride();
 *     if (scaffoldOverride) { defaultLevel = scaffoldOverride; }
 *
 * A repo-wide grep for `scaffold-override` returned ONLY the key builder.
 * There was no removeItem anywhere, no expiry, no timestamp. So a team bumped
 * in week 2 kept full support through weeks 4-6, whose assigned level is LOW.
 *
 * Scaffolding level IS the study's manipulation. That team's condition was
 * silently changed for the remainder of the study, and the exported
 * scaffolding_level stopped describing what they actually received.
 *
 * There was no way back, either. BOTH lowering controls emitted a bump:
 * attention-queue's `lower-scaffolding` case wrote `kind: 'scaffolding-bump'`
 * and toasted "Scaffolding bumped", and the dashboard's Low button wrote
 * nothing at all and told the teacher so in an activity item. The control
 * labelled "lower" RAISED support.
 *
 * Two halves:
 *   a reset intervention the teacher can actually send, and
 *   an override that carries the week it was made in, so it stops applying
 *   outside that lesson even if nobody sends one.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = read('ar-app/app.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const QUEUE = read('ar-app/teacher-dashboard/attention-queue.js');

// Code only — the fix quotes the old bare-'high' write in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a CLASS method out of app.js (closes on `\n    }`, no comma). */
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

/**
 * A student device: the real override read/write/clear methods over a
 * Map-backed localStorage, composed onto one object.
 */
function student({ teamId = 'T007', week = 5, seed = null } = {}) {
    const store = new Map();
    if (seed !== null) store.set('marsvet-scaffold-override-' + teamId, seed);
    const localStorage_ = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const hints = [];
    const self = {
        teamId,
        currentLanguage: 'en',
        currentScaffolding: null,
        currentScenario: { week },
        _scaffoldOverride: null,
        _weekNow: week,
        getCurrentWeek() { return this._weekNow; },
        _showTeacherHint(msg) { hints.push(msg); },
        switchScaffoldLevel() {},
    };
    const obj = new Function('localStorage', 'window', 'document', 'Date',
        'Number', 'JSON', 'console',
        `return ({
            ${lift('_scaffoldOverrideKey() {')},
            ${lift('_getScaffoldOverride() {')},
            ${lift('_writeScaffoldOverride(level, week) {')},
            ${lift('_clearScaffoldingBump(live) {')},
            ${lift('_applyScaffoldingBump(live) {')}
        });`)(localStorage_, {}, { getElementById: () => null }, Date,
        Number, JSON, { log() {}, warn() {} });
    for (const k of Object.keys(obj)) self[k] = obj[k];
    return {
        s: self,
        hints,
        stored: () => store.get('marsvet-scaffold-override-' + teamId) ?? null,
        setWeek: (w) => { self._weekNow = w; self._scaffoldOverride = null; },
    };
}

// ---------------------------------------------------------------------------
// The override expires with its lesson.
// ---------------------------------------------------------------------------

test('a bump applies in the week it was made', () => {
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    assert.equal(d.s._getScaffoldOverride(), 'high');
});

test('and stops applying in a later week', () => {
    // The finding. Weeks 4-6 are LOW by assignment; a week-2 bump used to
    // survive into all of them.
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    d.setWeek(5);
    assert.equal(d.s._getScaffoldOverride(), null, 'the team is back on their condition');
});

test('the OLD value carried no week at all — demonstrated', () => {
    // localStorage.setItem(key, 'high'), in full. Nothing to expire on.
    const raw = 'high';
    assert.equal(raw.charAt(0) === '{', false);
    assert.equal(/week/.test(raw), false);
});

test('the expired override is dropped, not merely ignored', () => {
    // Left in place it would be re-parsed on every read, and would come back
    // if the team ever cycled through that week number again.
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    assert.notEqual(d.stored(), null);
    d.setWeek(5);
    d.s._getScaffoldOverride();
    assert.equal(d.stored(), null);
});

test('a legacy bare-string override is adopted into THIS week', () => {
    // Its week is unknown. Treating unknown as expired would silently undo a
    // bump a teacher made minutes ago; adopting it bounds a stale one from
    // here rather than forever.
    const d = student({ week: 5, seed: 'high' });
    assert.equal(d.s._getScaffoldOverride(), 'high', 'a live intervention survives');
    assert.match(String(d.stored()), /"week":5/, 'and is re-written with a week');
    d.setWeek(6);
    assert.equal(d.s._getScaffoldOverride(), null, 'bounded from now on');
});

test('a corrupt override is treated as absent', () => {
    for (const seed of ['{not json', '{}', '{"week":3}']) {
        const d = student({ week: 3, seed });
        assert.equal(d.s._getScaffoldOverride(), null, seed);
    }
});

test('unavailable storage cannot break the writing screen', () => {
    const self = { teamId: 'T007', _scaffoldOverride: null, getCurrentWeek: () => 3 };
    const obj = new Function('localStorage', 'JSON', 'Number', 'Date', 'console',
        `return ({
            ${lift('_scaffoldOverrideKey() {')},
            ${lift('_getScaffoldOverride() {')},
            ${lift('_writeScaffoldOverride(level, week) {')}
        });`)({ getItem() { throw new Error('denied'); },
                setItem() { throw new Error('denied'); },
                removeItem() { throw new Error('denied'); } },
        JSON, Number, Date, { log() {}, warn() {} });
    for (const k of Object.keys(obj)) self[k] = obj[k];
    assert.doesNotThrow(() => self._getScaffoldOverride());
    assert.equal(self._getScaffoldOverride(), null);
});

// ---------------------------------------------------------------------------
// The teacher can take it back off.
// ---------------------------------------------------------------------------

test('a reset clears the override', () => {
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    d.s._clearScaffoldingBump(true);
    assert.equal(d.s._getScaffoldOverride(), null);
    assert.equal(d.stored(), null);
});

test('the student is told, once', () => {
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    d.hints.length = 0;
    d.s._clearScaffoldingBump(true);
    assert.equal(d.hints.length, 1);
    assert.match(d.hints[0], /back to normal/i);
    // A reset with nothing to reset says nothing — a backlog doc replayed on
    // reload must not toast at a student who never had a bump.
    d.hints.length = 0;
    d.s._clearScaffoldingBump(true);
    assert.equal(d.hints.length, 0);
});

test('a backlog reset applies silently', () => {
    const d = student({ week: 2 });
    d.s._applyScaffoldingBump(true);
    d.hints.length = 0;
    d.s._clearScaffoldingBump(false);
    assert.equal(d.s._getScaffoldOverride(), null, 'still applied');
    assert.equal(d.hints.length, 0, 'just not announced');
});

test('the listener routes the reset kind', () => {
    const body = code(APP);
    assert.match(body, /\} else if \(data\.kind === 'scaffolding-reset'\) \{\s*\n[\s\S]{0,80}?this\._clearScaffoldingBump\(isLive\);/);
    assert.match(body, /if \(data\.kind === 'scaffolding-bump'\) \{/, 'and the bump still works');
});

test('the reset re-renders at the ASSIGNED level, not a hardcoded one', () => {
    const fn = code(lift('_clearScaffoldingBump(live) {'));
    assert.match(fn, /window\.ResearchConfig\.getScaffoldingLevel\(week\)\.toLowerCase\(\)/);
    assert.match(fn, /level = \(week <= 3\) \? 'high' : 'low';/);
    // And it must not cost the team what they have written.
    assert.match(fn, /this\.switchScaffoldLevel\(level, \{ preserveWork: true \}\)/);
});

// ---------------------------------------------------------------------------
// Both teacher controls.
// ---------------------------------------------------------------------------

test('the dashboard Low button sends a reset instead of nothing', () => {
    const body = code(DASH);
    assert.match(body, /const kind = \(level === 'high'\) \? 'scaffolding-bump' : 'scaffolding-reset';/);
    // The old branch told the teacher it had not been delivered — accurate at
    // the time, which is why it had to change rather than be deleted.
    assert.ok(!/Lowering scaffolding is not yet delivered/.test(body));
    assert.ok(!/lowering is not yet sent to student devices/.test(body));
});

// REWRITTEN. The case pinned the attention queue's `lower-scaffolding`
// action sending a reset. That control is the idle-writer card's button,
// labelled "Add scaffolding" ("Αύξησε υποστήριξη"), and a reset gave a
// stalled team nothing. It is `add-scaffolding` now and sends the bump the
// dashboard's HIGH button sends; the dashboard's LOW button is the reset
// (above), so the teacher can still take the support back off.
// tests/unit/idle-writer-add-scaffolding.test.mjs runs both writers.
test('the attention queue\'s "Add scaffolding" control raises, as the dashboard\'s HIGH does', () => {
    const body = code(QUEUE);
    // The old id survives only as an alias that falls into the same branch,
    // for a spec a browser cached before the rename.
    assert.match(body, /case 'lower-scaffolding':\s*case 'add-scaffolding':/,
        'the old id must run the "Add" branch, never a branch of its own');
    const at = body.indexOf("case 'add-scaffolding':");
    assert.notEqual(at, -1);
    const branch = body.slice(at, body.indexOf("case '", at + 1));
    assert.match(branch, /kind: 'scaffolding-bump',/);
    assert.match(branch, /delta: 1,/);
    assert.ok(!/kind: 'scaffolding-reset'/.test(branch), 'the "Add" control sent a reset');
    assert.match(branch, /Writing support raised for the current lesson/);
    assert.match(branch, /Η βοήθεια στο γράψιμο αυξήθηκε για το τρέχον μάθημα/, 'in Greek too');
});

test('"lower" means back to ASSIGNED, never below it', () => {
    // The research constraint. A teacher may add support beyond the assigned
    // level and take it away again; forcing a team BELOW their condition would
    // be changing the manipulation mid-study.
    assert.match(APP, /pushing a team BELOW their assigned level/);
    assert.match(DASH, /Low is `scaffolding-reset`, not "force LOW"/);
    // Nothing anywhere writes an override of 'low'.
    const everywhere = [APP, DASH, QUEUE].map(code).join('\n');
    assert.ok(!/_writeScaffoldOverride\('low'/.test(everywhere));
});

test('the interventions rule needs no change for the new kind', () => {
    // It is key-free, so a new kind writes without a rules deploy — worth
    // pinning, because a key-locked rule would have made the fix silently
    // file nothing.
    const rules = read('firestore.rules');
    const at = rules.indexOf('match /interventions/{interventionId} {');
    assert.notEqual(at, -1);
    const block = rules.slice(at, rules.indexOf('\n    }', at));
    // The team's own teacher (teamStaff), still with no key list.
    assert.match(block, /allow create: if teamStaff\(request\.resource\.data\.get\('teamId', ''\)\);/);
    assert.ok(!/hasOnly/.test(block));
});
