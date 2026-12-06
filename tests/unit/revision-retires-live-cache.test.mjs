/**
 * Entering revision LOCALLY now retires the spent live window too.
 *
 * An earlier fix retires a spent marsvet-live-cache in _onLiveSessionSnapshot's
 * revision branch — reachable only through a Firestore snapshot (a
 * teacher-created `revision` session doc, online). But an earlier fix's course-complete
 * path enters revision through _enterRevisionMode(), locally, possibly
 * offline, and left the cache standing with its past endMs.
 *
 * The shell shrugs that off; ar-session-guard.js does not. It reimplements
 * liveWindowSpent() for scene-viewer with none of the shell's escapes, so a
 * student who finished the course on a device whose tab closed before the
 * teacher pressed End got the non-dismissable "session time is up" overlay
 * on every AR scene they opened — for the whole revision phase, which is the
 * one phase whose entire point is re-reading the scenes.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 4).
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

/** Brace-match a method out of the class, skipping strings and comments. */
function lift(signature) {
    const start = APP.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = APP.indexOf('{', start);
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
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return APP.slice(start, i + 1);
}

const app = (() => {
    const body = lift('_enterRevisionMode() {');
    // eslint-disable-next-line no-new-func
    return new Function(`return ({ ${body} });`)();
})();

function run({ cache } = {}) {
    const store = {};
    if (cache !== undefined) store['marsvet-live-cache'] = JSON.stringify(cache);
    const priorLS = globalThis.localStorage, priorWin = globalThis.window,
        priorDoc = globalThis.document;
    globalThis.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    globalThis.window = { SessionTimer: null };
    globalThis.document = { getElementById: () => null };
    const ctx = {
        ...app,
        _endedCleared: 0,
        _clearLiveSessionEnded() { this._endedCleared++; },
        _setWritingSurfacesReadOnly() {},
        _showRevisionBanner() {},
        showScreen() {},
    };
    try { ctx._enterRevisionMode(); }
    finally {
        globalThis.localStorage = priorLS;
        globalThis.window = priorWin;
        globalThis.document = priorDoc;
    }
    return { ctx, store };
}

test('case 1: a SPENT live window is retired on the local revision entry', () => {
    const { store } = run({ cache: { endMs: Date.now() - 60 * 60 * 1000, sessionId: 's1' } });
    assert.equal(store['marsvet-live-cache'], undefined,
        'the stale cache is what locks every AR scene for the whole revision phase');
});

test('case 2: the ended-lesson marker is cleared on the same reasoning', () => {
    const { ctx } = run({ cache: { endMs: Date.now() - 1000 } });
    assert.equal(ctx._endedCleared, 1);
});

test('case 3: a still-RUNNING live window is left alone', () => {
    // Branch 1 (a live session) should have won before _enterRevisionMode()
    // runs — but if a race gets us here with a future endMs, deleting it would
    // destroy a genuinely running clock. Same guard the fix wrote.
    const cache = { endMs: Date.now() + 30 * 60 * 1000, sessionId: 's1' };
    const { store } = run({ cache });
    assert.deepEqual(JSON.parse(store['marsvet-live-cache']), cache);
});

test('case 4: an unreadable cache cannot throw the entry off course', () => {
    const store = {};
    store['marsvet-live-cache'] = '{corrupt';
    const priorLS = globalThis.localStorage, priorWin = globalThis.window,
        priorDoc = globalThis.document;
    globalThis.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: () => {}, removeItem: (k) => { delete store[k]; },
    };
    globalThis.window = { SessionTimer: null };
    globalThis.document = { getElementById: () => null };
    const ctx = {
        ...app,
        _clearLiveSessionEnded() {},
        _setWritingSurfacesReadOnly() {},
        _showRevisionBanner() {},
        showScreen() {},
    };
    try {
        assert.doesNotThrow(() => ctx._enterRevisionMode());
        assert.equal(ctx._revisionMode, true, 'revision still engages');
    } finally {
        globalThis.localStorage = priorLS;
        globalThis.window = priorWin;
        globalThis.document = priorDoc;
    }
});
