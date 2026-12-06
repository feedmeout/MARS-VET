/**
 * createCollabStatusPanel was presented as a live surface; it is not.
 *
 * collaboration-ui.js createCollabStatusPanel builds a "Team sharing /
 * Perspectives" status row, and updateCollabStatusPanel replaces it in the
 * DOM when a perspective is shared. But updateCollabStatusPanel is the ONLY
 * caller of the builder, it runs only from the perspective-shared listener,
 * and that listener fires it only when document.getElementById(
 * 'collab-status-panel') already returns something. Nothing in ar-app —
 * no page, script or template — ever creates an element with that id, so
 * the panel has never rendered on a student device, yet
 * docs/architecture/04-collab-realtime.md listed it among the status panels
 * a student sees.
 *
 * Observed by grepping ar-app for 'collab-status-panel',
 * 'createCollabStatusPanel' and 'updateCollabStatusPanel': every hit is
 * inside collaboration-ui.js, and the only call to the builder is the
 * element-guarded update.
 *
 * Fixed: the truth is written down — a note on the builder and in the
 * architecture doc. The code is kept intact (by design:
 * no deletions of feature surfaces); the guarded branch is
 * inert and costs nothing. Whoever mounts the panel has to rewrite the note,
 * and will find its hard-coded English labels ("Team sharing:",
 * "Perspectives:", "you") beside the localised timeframe chips.
 *
 * Fails against the unmodified tree: 2 of 4
 * (cases 1 and 2 establish the premise; they pass either way).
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const COLLAB_PATH = resolve(repo, 'ar-app/js/collaboration-ui.js');
const COLLAB = read('ar-app/js/collaboration-ui.js');

function* walk(dir) {
    for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === 'lib' || name.startsWith('.')) continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) yield* walk(p);
        else if (/\.(js|html)$/.test(name)) yield p;
    }
}

test('case 1: no surface mounts #collab-status-panel (the premise)', () => {
    for (const p of walk(resolve(repo, 'ar-app'))) {
        if (p === COLLAB_PATH) continue;
        const s = readFileSync(p, 'utf8');
        assert.ok(!/collab-status-panel|CollabStatusPanel/.test(s),
            p + ' references the status panel — if it now mounts it, rewrite the note on createCollabStatusPanel');
    }
});

test('case 2: the only path to the builder is guarded on the element already existing', () => {
    const calls = COLLAB.match(/this\.createCollabStatusPanel\(/g) || [];
    assert.equal(calls.length, 1, 'exactly one call, inside updateCollabStatusPanel');
    assert.match(COLLAB, /updateCollabStatusPanel\(locationIndex\) \{\n\s+const panel = document\.getElementById\('collab-status-panel'\);\n\s+if \(panel\) \{/);
    assert.match(COLLAB, /if \(document\.getElementById\('collab-status-panel'\)\) \{[\s\S]{0,300}this\.updateCollabStatusPanel\(locIdx\);/);
});

test('case 3: the builder says it is not mounted', () => {
    const idx = COLLAB.indexOf('    createCollabStatusPanel(locationIndex) {');
    assert.ok(idx > 0);
    const note = COLLAB.slice(Math.max(0, idx - 700), idx);
    assert.match(note, /Not mounted by any surface/);
    assert.match(note, /'collab-status-panel'/);
    assert.match(note, /localise the English labels/);
});

test('case 4: the labels the note says need localising are bare English, and the architecture doc no longer presents the panel as live', () => {
    const idx = COLLAB.indexOf('    createCollabStatusPanel(locationIndex) {');
    const fn = COLLAB.slice(idx, COLLAB.indexOf('\n    }\n', idx));
    assert.match(fn, /<span[^>]*>Team sharing:<\/span>/, 'the sharing label is a bare English literal');
    assert.match(fn, /<span[^>]*>Perspectives:<\/span>/, 'so is the perspectives label');
    assert.match(fn, /'<strong>you<\/strong>'/, 'and the current-role marker');
    const DOC = read('docs/architecture/04-collab-realtime.md');
    assert.match(DOC, /`createCollabStatusPanel\(locationIndex\)` \(never mounted/);
});
