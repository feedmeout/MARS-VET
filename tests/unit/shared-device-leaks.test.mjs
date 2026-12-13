/**
 * What a shared classroom or staff-room computer gives the next person.
 *
 *   - The Learning Analytics dashboard's public ?demo link skips the sign-in
 *     gate, and enableLADemoMode ADDS the sample sessions to whatever the
 *     device holds. It rendered a teacher's cached real sessions to anyone with
 *     the link, and, with the teacher still signed in, fetched their live data
 *     too. Signed out (window.__LA_PUBLIC_DEMO), only sample sessions show, and
 *     nothing is fetched.
 *   - The hub's sign-out swept the cached classes but not the cached teams,
 *     whose `members` hold the outgoing teacher's students' names and e-mails.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const LA = read('ar-app/analytics/teacher-dashboard.html');
const HUB = read('ar-app/hub.html');

function extract(src, signature) {
    const at = src.indexOf(signature);
    assert.notEqual(at, -1, `${signature} is gone: re-point this test`);
    let depth = 0;
    for (let i = src.indexOf('{', at); i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1);
    }
    throw new Error('unbalanced');
}

test('the public demo link marks the page as signed-out demo before skipping the gate', () => {
    assert.match(LA, /has\('demo'\)\) \{\s*(\/\/[^\n]*\n\s*)*window\.__LA_PUBLIC_DEMO = true;\s*return;\s*\}/);
});

test('signed out, the demo shows the sample sessions only', () => {
    const fn = extract(LA, 'function visibleLocalSessionIds()');
    const store = {
        la_sessions: ['real-1', 'demo-1', 'real-2', 'demo-2'],
        la_demo_session_ids: ['demo-1', 'demo-2'],
    };
    const make = (publicDemo) => new Function('window', 'safeParseStored',
        `${fn}; return visibleLocalSessionIds();`)({ __LA_PUBLIC_DEMO: publicDemo }, (k, d) => store[k] ?? d);
    assert.deepEqual(make(true), ['demo-1', 'demo-2']);
    assert.deepEqual(make(false), ['real-1', 'demo-1', 'real-2', 'demo-2'], 'a signed-in teacher sees everything');
});

test('every local read that renders goes through it, and the demo fetches nothing', () => {
    for (const sig of ['function loadData()', 'function readLocalSessionData()']) {
        const body = extract(LA, sig);
        assert.match(body, /visibleLocalSessionIds\(\)/, sig);
        assert.doesNotMatch(body, /safeParseStored\('la_sessions'/, sig);
    }
    const remote = extract(LA, 'async function loadDataFromFirestore(localAllData)');
    assert.match(remote, /^async function loadDataFromFirestore\(localAllData\) \{\s*(\/\/[^\n]*\n\s*)*if \(window\.__LA_PUBLIC_DEMO\) return;/);
});

test('the hub sign-out removes the cached teams with the cached classes', () => {
    const body = extract(HUB, 'async function handleLogout()');
    assert.match(body, /localStorage\.removeItem\('marsvet-classes'\);/);
    assert.match(body, /localStorage\.removeItem\('marsvet_teams'\);/);
    assert.ok(body.indexOf("removeItem('marsvet_teams')") < body.indexOf('signOut()'), 'swept before sign-out');
});
