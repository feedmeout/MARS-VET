/**
 * _courseComplete's fallback read a localStorage key nothing writes.
 *
 * When `currentSpecialization` was empty, _courseComplete looked the track up
 * in localStorage under 'marsvet-specialization'. No file in the repository
 * has ever written that key: the student's subject is persisted inside the
 * marsvet-team blob and restored from it by loadSavedData() at init, before
 * any caller can reach _courseComplete. The fallback therefore always answered
 * null and the method returned false — a recovery path presented as live
 * that could never recover anything. (It is only a dead branch, not a wrong
 * answer: every reachable caller has currentSpecialization set.)
 *
 * FIXED by removing the fallback. Eligibility is computed, as the method's
 * own header says, from the completed-scenario list and the catalogue's week
 * numbers — with the track taken from `currentSpecialization`, the one place
 * the subject actually lives.
 *
 * NOT changed: student-progress.html reads the same phantom key for its
 * header; that page is outside the fix and is noted for a follow-up.
 *
 * Fails against the unmodified tree: 2 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP_DIR = resolve(repo, 'ar-app');
const APP = readFileSync(resolve(APP_DIR, 'app.js'), 'utf8');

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

function sources(dir = APP_DIR, out = []) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
            if (['node_modules', 'vendor', 'images', 'assets', 'icons'].includes(name)) continue;
            sources(p, out);
        } else if (/\.(js|html|mjs)$/.test(name)) out.push(p);
    }
    return out;
}

test('app.js no longer reads marsvet-specialization', () => {
    assert.equal(APP.indexOf('marsvet-specialization'), -1);
    assert.match(lift('_courseComplete() {'), /const track = this\.currentSpecialization;/);
});

test('a stray value under that key cannot change course eligibility', () => {
    // Two real weeks, both finished — eligible IF a track can be found. With
    // no currentSpecialization there is no track, whatever localStorage says.
    const fn = new Function(`return ({ ${lift('_courseComplete() {')} });`)(); // eslint-disable-line no-new-func
    const store = {
        'marsvet-specialization': 'hvac',
        'marsvet-completed-scenarios': JSON.stringify(['h1', 'h2']),
    };
    const priorLS = globalThis.localStorage, priorSD = globalThis.SCENARIOS_DATA;
    globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null) };
    globalThis.SCENARIOS_DATA = { hvac: { scenarios: [{ id: 'h1', week: 1 }, { id: 'h2', week: 2 }] } };
    try {
        const s = { ...fn, currentSpecialization: '', _isGuestSolo: () => false };
        assert.equal(s._courseComplete(), false, 'no track without a specialization');
        s.currentSpecialization = 'hvac';
        assert.equal(s._courseComplete(), true, 'the real track still answers');
    } finally { globalThis.localStorage = priorLS; globalThis.SCENARIOS_DATA = priorSD; }
});

test('why it was dead: nothing under ar-app/ writes the key', () => {
    for (const p of sources()) {
        const src = readFileSync(p, 'utf8');
        assert.doesNotMatch(src, /setItem\(\s*['"]marsvet-specialization['"]/, p);
    }
});
