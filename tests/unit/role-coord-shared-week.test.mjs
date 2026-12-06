/**
 * Two teammates could both take Recorder.
 *
 * The role-claim coordination doc was
 *
 *     db.collection('roleRotationHistory').doc(this.teamId + '_w' + week)
 *
 * with `week = this.getCurrentWeek()`, which is purely device-local:
 *
 *     return parseInt(localStorage.getItem('marsvet-current-week') || '1');
 *
 * refreshClassWeek() is wrapped in try/catch and silently keeps the cached
 * week on ANY miss — a classId or teamName mismatch, an offline blip, a class
 * record without a specId. So two teammates on the same team could hold
 * different cached weeks: a fresh device defaults to '1' while a returning one
 * cached '2'. They then claimed into {teamId}_w1 and {teamId}_w2.
 *
 * The transactional uniqueness guard
 *
 *     if (roles[role] && roles[role] !== myId) throw new Error('role-taken');
 *
 * only protects claims WITHIN one document. Nothing reconciles two _wN docs.
 * Each teammate saw the other's role as free, and both could take Recorder —
 * so the one-role-per-teammate invariant the whole research design rests on
 * failed silently, and that team's role telemetry was corrupted.
 *
 * The code comment above the call acknowledged exactly the risk and leaned
 * entirely on refreshClassWeek() converging. It does not always converge; that
 * is the finding.
 *
 * The fix: a week may key the doc only when it came from the SHARED class
 * record. Otherwise every device falls back to one fixed doc per team —
 * teammates who cannot agree on the week can still agree on each other, which
 * is what the guard needs.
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
const ROTATION = read('ar-app/js/role-rotation.js');

// Code only — the fix quotes the old doc id in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real _roleCoordDocId, lifted and bound to a given device state. */
function docIdFor(self, week) {
    const start = APP.indexOf('\n    _roleCoordDocId(week) {');
    assert.notEqual(start, -1, '_roleCoordDocId must still exist');
    // app.js is a CLASS, so methods close on `\n    }` — no comma. The object
    // literal end-anchor the dashboard suites use finds nothing here.
    const end = APP.indexOf('\n    }', start);
    assert.notEqual(end, -1, '_roleCoordDocId must close');
    const body = APP.slice(APP.indexOf('{', start) + 1, end);
    // eslint-disable-next-line no-new-func
    return new Function('week', body).call(self, week);
}

const device = (over = {}) => Object.assign({
    teamId: 'T007',
    studentId: 'S001',
    _classWeekConfirmed: false,
}, over);

// ---------------------------------------------------------------------------
// The finding.
// ---------------------------------------------------------------------------

test('teammates who disagree about the week still share ONE doc', () => {
    // The finding. A fresh device defaults to week 1; a returning one cached 2.
    const fresh = docIdFor(device(), 1);
    const returning = docIdFor(device(), 2);
    assert.equal(fresh, returning, 'both must land in the same coordination doc');
});

test('they really did split — demonstrated', () => {
    // The old doc id, in full.
    const teamId = 'T007';
    const a = teamId + '_w' + 1;
    const b = teamId + '_w' + 2;
    assert.notEqual(a, b);
    // And the uniqueness guard, in full, run over the two separate docs.
    const docs = { [a]: { roles: {} }, [b]: { roles: {} } };
    const claim = (doc, role, myId) => {
        const roles = docs[doc].roles;
        if (roles[role] && roles[role] !== myId) throw new Error('role-taken');
        roles[role] = myId;
    };
    claim(a, 'recorder', 'S001');
    assert.doesNotThrow(() => claim(b, 'recorder', 'S002'),
        'the second Recorder sailed straight through');
});

test('and the guard now catches the second claim', () => {
    // Same two teammates, one doc.
    const docs = { [docIdFor(device(), 1)]: { roles: {} } };
    const claim = (doc, role, myId) => {
        const roles = docs[doc].roles;
        if (roles[role] && roles[role] !== myId) throw new Error('role-taken');
        roles[role] = myId;
    };
    claim(docIdFor(device(), 1), 'recorder', 'S001');
    assert.throws(() => claim(docIdFor(device(), 2), 'recorder', 'S002'), /role-taken/);
});

test('a CONFIRMED week still keys the doc by week', () => {
    // The behaviour that must survive: rotation history across the 6-week
    // cycle depends on one doc per team per week.
    const d = device({ _classWeekConfirmed: true });
    assert.equal(docIdFor(d, 3), 'T007_w3');
    assert.equal(docIdFor(d, 4), 'T007_w4');
});

test('the fallback is per TEAM, not per device or per student', () => {
    // A per-device fallback would be the same bug with a new name.
    const a = docIdFor(device({ studentId: 'S001' }), 1);
    const b = docIdFor(device({ studentId: 'S002' }), 5);
    assert.equal(a, b);
    assert.equal(a, 'T007_wpending');
    // And two different teams still get different docs.
    assert.notEqual(docIdFor(device({ teamId: 'T008' }), 1), a);
});

// ---------------------------------------------------------------------------
// The rotation history must not be polluted.
// ---------------------------------------------------------------------------

test('an unconfirmed doc writes week:null, so it counts for no week', () => {
    // The cost of one shared doc is that it has no single week. Rather than
    // stamp a guess — which would mark roles as "already played in week N" on
    // the strength of a device's localStorage — the week is written null.
    const body = code(APP);
    assert.match(body, /const confirmed = this\._classWeekConfirmed === true;/);
    assert.match(body, /this\._roleCoordWeek = confirmed \? week : null;/);
    assert.match(body, /week: this\._roleCoordWeek,/, 'and that is what the claim writes');
});

test('buildRoleHistory skips a null week — the same treatment Week 0 gets', () => {
    // Driven against the real function.
    const ctx = {};
    // eslint-disable-next-line no-new-func
    new Function('window', 'module', ROTATION)(ctx, undefined);
    const RR = ctx.RoleRotation;
    assert.ok(RR && typeof RR.buildRoleHistory === 'function');

    const held = RR.buildRoleHistory([
        { week: null, roles: { recorder: 'S001' } },
        { week: 1, roles: { navigator: 'S001' } },
    ], 'S001', 3);
    assert.deepEqual(held, ['navigator'], 'the pending doc contributes nothing');
});

test('a real earlier week is still marked out', () => {
    const ctx = {};
    // eslint-disable-next-line no-new-func
    new Function('window', 'module', ROTATION)(ctx, undefined);
    const held = ctx.RoleRotation.buildRoleHistory([
        { week: 1, roles: { recorder: 'S001' } },
        { week: 2, roles: { critic: 'S001' } },
    ], 'S001', 3);
    assert.deepEqual(held.sort(), ['critic', 'recorder']);
});

// ---------------------------------------------------------------------------
// Moving from the fallback to a real week.
// ---------------------------------------------------------------------------

test('confirming the week re-keys the doc even when the NUMBER is unchanged', () => {
    // _applyClassWeek returned early on `matched.week === previous`, so a
    // device whose cached guess happened to be right would have stayed on the
    // fallback doc for the whole session while its teammates moved to _wN.
    //
    // Refinement: "confirmed" now also requires the record to have come
    // from the SERVER — a cache-served snapshot (IndexedDB persistence
    // replaying LAST week's class list) applies the week but must not
    // confirm it, or claims key into the previous week's doc and duplicate
    // roles return. The re-init accordingly fires only when confirmation
    // actually happened.
    const body = code(APP);
    const at = body.indexOf('const wasConfirmed = this._classWeekConfirmed === true;');
    assert.notEqual(at, -1);
    const region = body.slice(at, at + 1600);
    // The fix widened the guard into a block: confirmation now also stamps the
    // week high-water mark that _initRoleCoordination's retro-claim checks
    // against a teacher-side week revert.
    assert.match(region, /if \(opts\.fromCache !== true\) \{\s*\n\s*this\._classWeekConfirmed = true;/,
        'a cache-served record must never confirm the week');
    assert.match(region, /marsvet-week-highwater/,
        'confirmation is where the high-water mark is stamped');
    assert.match(region, /if \(matched\.week === previous\) \{/);
    assert.match(region, /if \(!wasConfirmed && this\._classWeekConfirmed === true &&\s*\n\s*this\._roleCoordRef && this\.teamId && this\.studentId\) \{\s*\n\s*this\._initRoleCoordination\(\);/);
});

test('the confirmation flag is set BEFORE the early return', () => {
    // Setting it after would mean a device whose guess was right never
    // confirmed at all.
    const body = code(APP);
    const flagAt = body.indexOf('this._classWeekConfirmed = true;');
    const returnAt = body.indexOf('if (matched.week === previous) {');
    assert.ok(flagAt !== -1 && returnAt !== -1 && flagAt < returnAt);
});

test('only a matched class record may set the flag', () => {
    // Every earlier return in _applyClassWeek is a case where we do NOT know
    // the week: no classes, no team, no match, a non-integer week.
    const body = code(APP);
    const fnAt = body.indexOf('_applyClassWeek(classes, opts = {}) {');
    assert.notEqual(fnAt, -1);
    const fn = body.slice(fnAt, body.indexOf('\n    }\n', fnAt));
    const flagAt = fn.indexOf('this._classWeekConfirmed = true;');
    const noMatchAt = fn.search(/if \(!matched\) \{\s*this\._applyClassSettings\(null\);/);
    assert.notEqual(noMatchAt, -1, 'the no-match return moved');
    assert.ok(flagAt > noMatchAt, 'must come after the match check');
    assert.ok(flagAt > fn.indexOf('if (!Number.isInteger(matched.week)) return;'),
        'and after the integer check');
    // Nothing else in the app may set it.
    const sets = (code(APP).match(/_classWeekConfirmed = true/g) || []).length;
    assert.equal(sets, 1, 'exactly one writer');
});

test('the week-changed re-init no longer keys off _roleCoordWeek', () => {
    // _roleCoordWeek is deliberately null on an unconfirmed device now, so it
    // can no longer double as "an init has landed" — that guard would have
    // stopped re-keying exactly the devices that need it most.
    const body = code(APP);
    assert.match(body, /if \(this\._roleCoordRef && this\._roleCoordWeek !== matched\.week &&\s*\n\s*this\.teamId && this\.studentId\) \{/);
    assert.ok(!/this\._roleCoordWeek !== null && this\._roleCoordWeek !== undefined/.test(body),
        'the old in-flight test must be gone, not merely bypassed');
});

test('_roleCoordRef really is cleared by the teardown at the top of init', () => {
    // Which is what makes it a correct in-flight signal.
    const body = code(APP);
    assert.match(body, /_teardownRoleCoord\(\) \{[\s\S]{0,400}?this\._roleCoordRef = null;/);
    const initAt = body.indexOf('async _initRoleCoordination() {');
    const fn = body.slice(initAt, body.indexOf('\n    }\n', initAt));
    assert.ok(fn.indexOf('this._teardownRoleCoord();') < fn.indexOf('this._roleCoordRef = db.collection'));
});

// ---------------------------------------------------------------------------
// The premise.
// ---------------------------------------------------------------------------

test('getCurrentWeek is still device-local — that is why this is needed', () => {
    const body = code(APP);
    assert.match(body, /getCurrentWeek\(\) \{[\s\S]{0,400}?return parseInt\(localStorage\.getItem\('marsvet-current-week'\) \|\| '1'\);/);
});

test('refreshClassWeek still swallows a miss — also why', () => {
    const body = code(APP);
    assert.match(body, /try \{ await this\.refreshClassWeek\(\); \} catch \(e\) \{/);
    // And _applyClassWeek returns on every failure to resolve, confirming no
    // week (with no team or no match it first drops the class settings).
    const fnAt = body.indexOf('_applyClassWeek(classes, opts = {}) {');
    const fn = body.slice(fnAt, body.indexOf('\n    }\n', fnAt));
    assert.match(fn, /if \(!Array\.isArray\(classes\) \|\| classes\.length === 0\) return;/);
    assert.match(fn, /if \(!this\.teamName && !this\.teamId\) \{\s*this\._applyClassSettings\(null\);\s*return;\s*\}/);
    assert.match(fn, /if \(!matched\) \{\s*this\._applyClassSettings\(null\);\s*return;\s*\}/);
});

test('the uniqueness guard is unchanged — it just gets one doc now', () => {
    const body = code(APP);
    assert.match(body, /if \(roles\[role\] && roles\[role\] !== myId\) throw new Error\('role-taken'\);/);
});
