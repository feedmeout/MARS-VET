/**
 * The drift audit's git commands work on Windows as well as POSIX.
 *
 * compareToLive asks whether the local clone contains the commit the live site
 * stamps, with
 *     git cat-file -e <sha>
 * and not `git cat-file -e <sha>^{commit}`. The repo's scripts run git through
 * execSync, which uses a shell, and on Windows that shell is cmd.exe, where `^` is
 * the ESCAPE character: the argument would arrive as `<sha>{commit}` and git would
 * answer "fatal: Not a valid object name 7f19cd9{commit}". Every live commit would
 * then classify as 'unknown' and the audit would print "[drift] 115/115 match
 * origin/main" and "DRIFT — something on main is not what is serving" in the same
 * breath, a false alarm that points the operator at the deploy when the deploy is
 * fine.
 *
 * `cat-file -e` alone answers the question being asked (does the local clone have
 * that object) with the same exit-code contract and no character a shell wants to
 * interpret. A build stamp is always a commit sha, never a tag needing a peel. The
 * test pins the rule across every script that shells out.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const testsDir = resolve(here, '..');
const scriptsDir = resolve(here, '..', '..', 'scripts');

const collect = (dir) => {
    let names = [];
    try { names = readdirSync(dir).filter((f) => f.endsWith('.mjs')); } catch (e) { return []; }
    return names.map((f) => ({ name: f, src: readFileSync(join(dir, f), 'utf8') }));
};
const files = [...collect(testsDir), ...collect(scriptsDir)];

/** Lines that build a git command inside a template literal or string. */
const gitCommandLines = (src) =>
    src.split('\n').filter((l) => /(?:`|['"])git [a-z-]+/.test(l));

test('there are git-invoking scripts to check', () => {
    const withGit = files.filter((f) => gitCommandLines(f.src).length > 0);
    assert.ok(withGit.length >= 1, 'expected at least one script that shells out to git');
});

test('no git command contains ^, which cmd.exe eats as an escape', () => {
    // The exact defect. On POSIX `^` is inert, so the bug only ever showed up on
    // the researcher's own machine.
    const offenders = [];
    for (const f of files) {
        for (const line of gitCommandLines(f.src)) {
            if (line.includes('^')) offenders.push(`${f.name}: ${line.trim()}`);
        }
    }
    assert.deepEqual(offenders, [],
        'cmd.exe treats ^ as an escape character — drop the ^{commit} peel or avoid the shell');
});

test('compareToLive still asks whether the clone has the object', () => {
    // Guard the fix: the caret went, the question must not.
    const src = files.find((f) => f.name === 'audit-deployment-drift.mjs').src;
    assert.match(src, /run\(`git cat-file -e \$\{liveShort\}`\)/,
        'the existence check must still run, without the peel');
    assert.match(src, /git merge-base --is-ancestor \$\{ref\} \$\{liveShort\}/,
        'and the ancestry check that distinguishes stale-deploy from checkout-behind must remain');
});

test('an unknown live commit is still "unknown", not a guess', () => {
    // The three-way answer is the point of the function: guessing here sends
    // the operator to the wrong system, which is what the caret bug did.
    const src = files.find((f) => f.name === 'audit-deployment-drift.mjs').src;
    for (const verdict of ["'unknown'", "'checkout-behind'", "'stale-deploy'"]) {
        assert.ok(src.includes(verdict), `compareToLive must still be able to return ${verdict}`);
    }
});
