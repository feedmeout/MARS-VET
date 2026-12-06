/**
 * Unit tests for scripts/wipe-firestore.mjs collection selection.
 *
 * The live delete path needs real Firebase credentials, but the *selection*
 * logic (which collections each mode touches) is pure and must be correct —
 * a demo reset that accidentally drops `teachers` would lock everyone out,
 * and one that drops `deletionRequests` would destroy a GDPR audit trail.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const scriptUrl = pathToScriptUrl();
function pathToScriptUrl() {
    const p = resolve(here, '..', '..', 'scripts', 'wipe-firestore.mjs');
    return new URL(`file://${p}`).href;
}

const { selectCollections, parseArgs } = await import(scriptUrl);

// Login + class structure + compliance must survive a demo reset.
const MUST_PRESERVE_IN_DEMO = [
    'teachers', 'users', 'students', 'schools', 'classes',
    'secureSettings', 'settings', 'diagnosticQuizzes', 'customScenarios',
    'consents', 'deletionRequests',
];
// The "fresh / unopened" feel comes from clearing the collections below.
const MUST_CLEAR_IN_DEMO = [
    'sessions', 'events', 'teams', 'classSessions', 'sessionControl',
    'learnerProfiles', 'gradingDecisions', 'writingSubmissions',
    'hints', 'nudges', 'help-requests', 'pendingSubmissions',
];

test('demo preset clears session/progress state', () => {
    const { collections } = selectCollections({ preset: 'demo' });
    for (const c of MUST_CLEAR_IN_DEMO) {
        assert.ok(collections.includes(c), `demo reset must clear ${c}`);
    }
});

test('demo preset preserves login, classes and compliance', () => {
    const { collections, preserved } = selectCollections({ preset: 'demo' });
    for (const c of MUST_PRESERVE_IN_DEMO) {
        assert.ok(!collections.includes(c), `demo reset must NOT delete ${c}`);
        assert.ok(preserved.includes(c), `demo reset should list ${c} as preserved`);
    }
});

test('--only selects exactly one collection', () => {
    const { collections, preserved } = selectCollections({ only: 'events' });
    assert.deepEqual(collections, ['events']);
    assert.deepEqual(preserved, []);
});

test('default wipe includes the previously-missing orchestration collections', () => {
    const { collections } = selectCollections({});
    for (const c of ['hints', 'nudges', 'help-requests', 'pendingSubmissions']) {
        assert.ok(collections.includes(c), `default wipe should include ${c}`);
    }
});

test('parseArgs rejects an unknown preset', () => {
    // parseArgs calls process.exit(2) on a bad preset; stub it.
    const realExit = process.exit;
    let code = null;
    process.exit = (c) => { code = c; throw new Error('exit'); };
    try {
        assert.throws(() => parseArgs(['node', 'wipe', '--preset=nuke']));
    } finally {
        process.exit = realExit;
    }
    assert.equal(code, 2);
});
