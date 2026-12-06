/**
 * Team-composition.js's header listed CONTINGENCY as something the
 * app consumes "(role-rotation, team-size)"; neither file reads it.
 *
 * The fix rewrote the header to name only what the app actually uses. Its
 * companion test derived that list from a regex over source TEXT, so the
 * comments "Mirrors TeamComposition.CONTINGENCY" in role-rotation.js and
 * team-size.js counted as reads, and the header was written to match.
 * Outside team-composition.js the only code that touches TeamComposition is the
 * getCombinedRoles calls (app.js, condition-system.js, decision-system.js);
 * CONTINGENCY is read solely by getComposition inside the module, and the
 * two named files carry their own copy of the table.
 *
 * Observed by grepping ar-app for `TeamComposition.CONTINGENCY` on
 * non-comment lines: none outside team-composition.js.
 *
 * Fixed by rewording the header (CONTINGENCY is NOT consumed by the app) and
 * tightening the r43 pin to non-comment lines. Deliberately NOT changed:
 * CONTINGENCY itself, getComposition, and the mirrored tables — they are
 * behaviour, and the project rule is no destruction.
 *
 * Fails against the unmodified tree: case 1 (1 of 2).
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
const TC = readFileSync(resolve(repo, 'ar-app/js/team-composition.js'), 'utf8');
const HEADER = TC.slice(0, TC.indexOf('*/'));

function appFiles(dir, out = []) {
    for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === 'lib' || name === 'vendor') continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) appFiles(p, out);
        else if (/\.(js|html)$/.test(name)) out.push(p);
    }
    return out;
}

test('case 1: the header no longer names role-rotation / team-size as CONTINGENCY consumers', () => {
    assert.ok(!/CONTINGENCY[^\n]*\n[^\n]*\(role-rotation/.test(HEADER), 'the consumer claim is back');
    assert.match(HEADER, /CONTINGENCY[\s\S]{0,80}NOT consumed by the\s*\n?\s*\*?\s*app/);
    assert.match(HEADER, /getComposition/);
    assert.match(HEADER, /mirror the table/);
});

test('case 2: the premise — no code line outside the module reads TeamComposition.CONTINGENCY', () => {
    const readers = [];
    for (const p of appFiles(resolve(repo, 'ar-app'))) {
        if (p.endsWith('js/team-composition.js')) continue;
        const lines = readFileSync(p, 'utf8').split('\n');
        lines.forEach((line, i) => {
            if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
            if (/TeamComposition\.CONTINGENCY/.test(line)) readers.push(p + ':' + (i + 1));
        });
    }
    assert.deepEqual(readers, []);
    // ...and the module's own reader is getComposition.
    assert.match(TC, /contingency: teamSize < 4 \? this\.CONTINGENCY\[teamSize\] : null/);
});
