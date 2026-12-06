/**
 * Role coordination stayed pointed at the team the student left.
 *
 * _initRoleCoordination holds an onSnapshot on
 * roleRotationHistory/{teamId}_w{week}, keyed on the team id captured when it
 * was armed. After _healTeamIdFromRoster adopts the canonical team, the
 * device keeps watching claims for a team it is no longer in.
 *
 * The fix re-armed the other three channels and deliberately left the fourth alone,
 * and that caution was RIGHT: _initRoleCoordination CLAIMS a role, and
 * claiming mid-writing-task can flip the device's recorder gate — taking the
 * response away from whoever is typing, mid-sentence. Re-arming
 * unconditionally trades a stale listener for a student losing their work.
 *
 * So the resolution is neither "leave it" nor "always re-arm": re-arm when it
 * is safe, DEFER when it is not, and flush the deferral the moment the writing
 * screen is left — the earliest point at which claiming can disturb nobody.
 *
 * FAILS SAFE. _writingTaskInProgress() returns TRUE when it cannot tell. A
 * stale listener is a far smaller harm than claiming a role while someone is
 * typing, so "don't know" must behave like "yes, leave it alone".
 *
 * BEHAVIOURAL: the real predicate, deferral and flush are lifted and run
 * against a stubbed DOM, so the assertions are about whether a claim actually
 * happens.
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
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function member(sig) {
    const at = APP.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = APP.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return APP.slice(at, i + 1).trim();
}

/**
 * @param writingActive  is #writing-screen carrying .active
 * @param noDom          make getElementById throw, to exercise the fail-safe
 */
function app({ writingActive = false, noDom = false } = {}) {
    const claims = [];
    // CLASS body — members are NOT comma-separated.
    const src = [member('_writingTaskInProgress()'), member('_flushDeferredRoleCoord()')].join('\n');
    const document = {
        getElementById: (id) => {
            if (noDom) throw new Error('no dom');
            if (id !== 'writing-screen') return null;
            return { classList: { contains: (c) => c === 'active' && writingActive } };
        },
    };
    const C = new Function('document', 'claims', 'return class A {\n' +
        '  constructor() { this._roleCoordStaleAfterHeal = false; }\n' +
        '  _initRoleCoordination() { claims.push("claimed"); }\n' +
        src + '\n}')(document, claims);
    return { a: new C(), claims };
}

// ---------------------------------------------------------------------------
// The safety predicate.
// ---------------------------------------------------------------------------

test('a writing task on screen is detected', () => {
    assert.equal(app({ writingActive: true }).a._writingTaskInProgress(), true);
});

test('no writing task is detected', () => {
    assert.equal(app({ writingActive: false }).a._writingTaskInProgress(), false);
});

test('an unreadable DOM reports TRUE, not false', () => {
    // The whole direction of the fail-safe. Reporting false here would claim a
    // role during a writing task the code could not see.
    assert.equal(app({ noDom: true }).a._writingTaskInProgress(), true);
});

// ---------------------------------------------------------------------------
// Deferral and flush.
// ---------------------------------------------------------------------------

test('a pending re-arm runs once the writing screen is gone', () => {
    const { a, claims } = app({ writingActive: false });
    a._roleCoordStaleAfterHeal = true;
    a._flushDeferredRoleCoord();
    assert.deepEqual(claims, ['claimed']);
    assert.equal(a._roleCoordStaleAfterHeal, false, 'the flag must clear');
});

test('it does NOT run while a writing task is on screen', () => {
    // The reason the fix left role coordination alone. Claiming here can flip
    // the recorder gate under someone mid-sentence.
    const { a, claims } = app({ writingActive: true });
    a._roleCoordStaleAfterHeal = true;
    a._flushDeferredRoleCoord();
    assert.deepEqual(claims, []);
    assert.equal(a._roleCoordStaleAfterHeal, true, 'and the deferral must survive');
});

test('with nothing pending it claims nothing', () => {
    // showScreen calls the flush on EVERY screen change; it must be free.
    const { a, claims } = app({ writingActive: false });
    a._flushDeferredRoleCoord();
    assert.deepEqual(claims, []);
});

test('it claims at most once', () => {
    const { a, claims } = app({ writingActive: false });
    a._roleCoordStaleAfterHeal = true;
    a._flushDeferredRoleCoord();
    a._flushDeferredRoleCoord();
    a._flushDeferredRoleCoord();
    assert.deepEqual(claims, ['claimed']);
});

test('a deferral survives until it is safe, then runs', () => {
    // The full sequence: heal during writing, stay deferred across a flush,
    // then flush once the screen changes.
    const claims = [];
    let active = true;
    const src = [member('_writingTaskInProgress()'), member('_flushDeferredRoleCoord()')].join('\n');
    const document = { getElementById: (id) => (id === 'writing-screen'
        ? { classList: { contains: (c) => c === 'active' && active } } : null) };
    const C = new Function('document', 'claims', 'return class A {\n' +
        '  constructor() { this._roleCoordStaleAfterHeal = false; }\n' +
        '  _initRoleCoordination() { claims.push("claimed"); }\n' +
        src + '\n}')(document, claims);
    const a = new C();
    a._roleCoordStaleAfterHeal = true;
    a._flushDeferredRoleCoord();            // still writing
    assert.deepEqual(claims, []);
    active = false;                          // student leaves the writing screen
    a._flushDeferredRoleCoord();
    assert.deepEqual(claims, ['claimed']);
});

test('a failing claim clears the flag rather than retrying forever', () => {
    // showScreen calls the flush on every screen change; a permanently-failing
    // claim that kept the flag set would retry on each one.
    const src = [member('_writingTaskInProgress()'), member('_flushDeferredRoleCoord()')].join('\n');
    const document = { getElementById: () => null };
    const C = new Function('document', 'return class A {\n' +
        '  constructor() { this._roleCoordStaleAfterHeal = false; }\n' +
        '  _initRoleCoordination() { throw new Error("offline"); }\n' +
        src + '\n}')(document);
    const a = new C();
    a._roleCoordStaleAfterHeal = true;
    assert.doesNotThrow(() => a._flushDeferredRoleCoord());
    assert.equal(a._roleCoordStaleAfterHeal, false);
});

// ---------------------------------------------------------------------------
// Wiring.
// ---------------------------------------------------------------------------

test('the heal defers instead of skipping outright', () => {
    const src = code(APP);
    assert.match(src, /if \(this\._writingTaskInProgress\(\)\) \{\s*this\._roleCoordStaleAfterHeal = true;/);
    assert.match(src, /\} else \{\s*try \{ this\._initRoleCoordination\(\);/);
});

test('showScreen flushes, AFTER the class flip', () => {
    // Before the flip it would read the OUTGOING screen and think a writing
    // task is still up — the deferral would never clear.
    const src = code(APP);
    const iFlip = src.indexOf("screen.classList.add('active');");
    const iFlush = src.indexOf('this._flushDeferredRoleCoord()', iFlip);
    assert.ok(iFlip !== -1 && iFlush !== -1 && iFlush > iFlip,
        'the flush must follow the class flip');
    assert.ok(iFlush - iFlip < 500, 'and follow it directly');
});

test('the other three channels are still re-armed unconditionally', () => {
    // The earlier fix. Only role coordination is conditional, because only it claims.
    assert.match(code(APP), /try \{ this\._initPendingSubmissionsListener\(\); \} catch \(e\) \{/);
});

test('the heal still adopts the canonical team', () => {
    const h = code(member('async _healTeamIdFromRoster()'));
    assert.match(h, /this\.teamId = team\.id;/);
    assert.match(h, /team_id_healed/, 'the research event must survive');
});
