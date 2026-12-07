/**
 * The device Back button walked students back INTO the AR view.
 *
 * Reported alongside the consent flash: "and in general the back
 * button etc to be working properly".
 *
 * Every way out of scene-viewer.html navigates FORWARD to index.html and uses
 * the URL to restore the right screen — goBackSmart's own note explains why
 * history.back() was not enough (the browser rebuilds index.html from scratch
 * and lands the student on team setup instead of the station). That part was
 * right. What was wrong is that `location.href =` also PUSHES a history entry,
 * so the viewer stayed on the stack behind the shell.
 *
 * Measured on a phone, with a rostered student in a live session, pressing the
 * device Back button one press at a time after the AR round trip:
 *
 *     press 1  ar-screen      -> scenario-screen
 *     press 2  scenario-screen -> landing-screen
 *     press 3  (nothing)
 *     press 4  -> scene-viewer.html?scenario=…&location=0   <- back INSIDE
 *
 * location.replace() drops the viewer entry as the student leaves, so Back
 * from the shell reaches the page they were on BEFORE the AR view. Re-measured
 * after the fix: five presses, the viewer never returns.
 *
 * The paper-arm redirects at the top of the same file already replaced; the fix
 * only makes the intentional exits agree with them.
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
const VIEWER = readFileSync(resolve(repo, 'ar-app/scene-viewer.html'), 'utf8');

/** The file with every comment removed, so prose about `location.href` in the
 *  notes below cannot pass or fail an assertion about the code. */
function codeOnly(src) {
    return src
        .replace(/^[ \t]*\/\/.*$/gm, '')          // LINE comments first: a //
        .replace(/\/\*[\s\S]*?\*\//g, '')          // inside a block is not a nest
        .replace(/<!--[\s\S]*?-->/g, '');
}
const CODE = codeOnly(VIEWER);

/** Brace-match a function assigned to window, out of the inline script. */
function lift(name) {
    const sig = `window.${name} = function`;
    const start = CODE.indexOf(sig);
    assert.notEqual(start, -1, `${sig} must still exist`);
    const open = CODE.indexOf('{', start);
    let depth = 0, i = open;
    for (; i < CODE.length; i++) {
        if (CODE[i] === '{') depth++;
        else if (CODE[i] === '}') { depth--; if (depth === 0) break; }
    }
    return CODE.slice(start, i + 1);
}

test('no exit from the AR view pushes a history entry', () => {
    // The whole defect in one line. If the assignment reappears, the viewer goes back
    // onto the stack and Back walks the student into it again.
    const pushes = CODE.match(/location\.href\s*=/g) || [];
    assert.deepEqual(pushes, [],
        'scene-viewer must leave via location.replace(), never location.href =');
});

test('each exit button routes through the one helper', () => {
    // The bar's "Scenario" (backToScenarios) went on 7 Dec 2026: ← Back
    // leads to the station page, and the scenario list is reached from there.
    assert.doesNotMatch(CODE, /backToScenarios/, 'no Scenario exit left');
    for (const fn of ['backToApp', 'goBackSmart']) {
        const body = lift(fn);
        assert.match(body, /leaveViewer\(/, `${fn} must exit through leaveViewer`);
        assert.doesNotMatch(body, /location\.href/, `${fn} must not push`);
    }
    // goToReport is a plain declaration, not a window assignment.
    const at = CODE.indexOf('function goToReport()');
    assert.notEqual(at, -1, 'goToReport must still exist');
    const body = CODE.slice(at, CODE.indexOf('\n        }', at));
    assert.match(body, /leaveViewer\('index\.html\?'/,
        'the report hand-off leaves the viewer too, so it replaces as well');
});

test('the helper replaces', () => {
    const at = CODE.indexOf('function leaveViewer(');
    assert.notEqual(at, -1, 'the single exit helper must exist');
    const body = CODE.slice(at, CODE.indexOf('\n        }', at));
    assert.match(body, /window\.location\.replace\(url\)/);
});

test('the exits still carry the context index.html needs to restore', () => {
    // Replacing must not cost the resume information — without it the student
    // lands on team setup, which is the failure goBackSmart exists to prevent.
    const back = lift('goBackSmart');
    assert.match(back, /p\.set\('resume', 'ar'\)/);
    assert.match(back, /p\.set\('scenario', scenarioId\)/);
    assert.match(back, /p\.set\('location', String\(currentLocation\)\)/);
});

test('the paper-arm redirects were already replacing — unchanged', () => {
    // The precedent the fix follows. A paper student who reaches the viewer
    // is bounced out, and must not be able to walk back in either.
    const paper = (VIEWER.match(
        /window\.location\.replace\('student-progress\.html\?tab=research&paper=1'\)/g) || []);
    assert.equal(paper.length, 2, 'both paper-arm bounces still replace');
});

test('in-page location changes still use replaceState, not new entries', () => {
    // Walking between stations inside the viewer rewrites ?location= so a
    // refresh or a shared link lands in the right place. That has always used
    // replaceState — if it ever pushed, every station would become a Back stop.
    assert.ok((CODE.match(/history\.replaceState\(/g) || []).length >= 2,
        'the in-viewer URL sync must keep using replaceState');
    assert.deepEqual(CODE.match(/history\.pushState\(/g) || [], [],
        'nothing in the viewer should be pushing history entries');
});
