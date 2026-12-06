/**
 * Two Living Story surfaces that could not run. Both resolved,
 * in opposite directions, and the tests below record the reversals.
 *
 * Both were found and pinned as dead: getARModifications computed five AR
 * visual keys nothing read (its comment claimed a consumer in ar-scene.js, a
 * file that has never existed here), and the collaboration-health indicator
 * could never render because its one call site only REPLACED an element with
 * an id nothing ever inserted. Neither was wired or deleted then, because
 * changing what the AR_ASYMMETRIC arm shows a student "partway through a
 * running study" was a product decision, not a bug fix.
 *
 * A recorded project decision then unblocked the whole category: there is no
 * live study — the project is still building toward production — and the
 * convention is no dead code presented as live. So:
 *
 *   (a) getARModifications is DELETED, on the story-flow.js precedent: maths
 *       for a renderer never written is design work in git history, not a
 *       shipping surface. A tombstone comment marks where it was.
 *
 *   (b) createHealthIndicator is WIRED: the living-story-update handler now
 *       INSERTS the first indicator (after #role-actions, a stable element
 *       whose children re-render but which itself persists) and replaces it
 *       in place thereafter.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const LS = read('ar-app/js/living-story.js');
const CU = read('ar-app/js/collaboration-ui.js');

/** Code only — the tombstone comment names the deleted keys on purpose. */
const code = (s) => s
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

function appSources(dir = resolve(repo, 'ar-app'), out = []) {
    for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === 'assets' || name.startsWith('.')) continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) appSources(full, out);
        else if (/\.(js|html)$/.test(name)) out.push(full);
    }
    return out;
}

// ── (a) the AR modifications are gone, not dormant ──────────────────────────

test('ar-scene.js still does not exist — the renderer was never built', () => {
    assert.equal(existsSync(resolve(repo, 'ar-app/js/ar-scene.js')), false);
    assert.equal(existsSync(resolve(repo, 'ar-app/ar-scene.js')), false);
});

test('getARModifications is deleted, with a tombstone where it stood', () => {
    assert.ok(!/getARModifications/.test(code(LS)),
        'the producer is back — either build its renderer or re-delete it');
    assert.match(LS, /getARModifications is DELETED/,
        'the deletion must be recorded where the function stood, so the next '
        + 'reader is not left wondering whether it was lost by accident');
});

test('no file produces or reads the five AR modification keys', () => {
    const KEYS = ['sceneRichness', 'colorSaturation', 'ambientMood'];
    const hits = [];
    for (const file of appSources()) {
        const src = code(readFileSync(file, 'utf8'));
        for (const k of KEYS) if (src.includes(k)) hits.push(file.slice(repo.length + 1) + ':' + k);
    }
    assert.deepEqual(hits, [],
        'the keys are back in live code: ' + JSON.stringify(hits));
});

test('the update payload no longer carries a dead modifications field', () => {
    assert.ok(!/modifications:\s*this\.getARModifications/.test(LS));
    assert.ok(!/detail\.modifications/.test(code(CU)),
        'no listener may quietly start depending on a field nothing sends');
});

// ── (b) the health indicator is live, not replaced-only ─────────────────────

test('the first health indicator is INSERTED, later ones replace in place', () => {
    const at = CU.indexOf("addEventListener('living-story-update'");
    assert.notEqual(at, -1);
    const handler = CU.slice(at, at + 1600);
    assert.match(handler, /this\.createHealthIndicator\(/);
    assert.match(handler, /indicator\.replaceWith\(newIndicator\)/,
        'an existing indicator updates in place');
    assert.match(handler, /getElementById\('role-actions'\)/,
        'and the FIRST one mounts after the stable #role-actions element');
    assert.match(handler, /insertAdjacentElement\('afterend', newIndicator\)/,
        "the gap: nothing ever inserted the first indicator");
});

test('the mount point exists on the page the handler runs on', () => {
    const INDEX = read('ar-app/index.html');
    assert.match(INDEX, /id="role-actions"/,
        'the insertion anchor must exist on index.html');
});

test('the indicator stays AR_ASYMMETRIC-only', () => {
    // Wiring it must not have widened the arm it shows in — the treatment
    // boundary is the one thing the finding was protecting.
    const at = CU.indexOf("addEventListener('living-story-update'");
    const handler = CU.slice(at, at + 600);
    assert.match(handler, /isAsymmetric\(\)\) return;/);
    const def = CU.indexOf('createHealthIndicator(healthData) {');
    assert.notEqual(def, -1);
    assert.match(CU.slice(def, def + 700), /isAsymmetric/,
        'the builder itself also refuses outside the arm');
});
