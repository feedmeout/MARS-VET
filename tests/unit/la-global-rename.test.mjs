/**
 * One object, one name.
 *
 * `LearningAnalytics` is the CLASS; the instance is `window.LA`. Seven files
 * reference `window.LA` by that one name (62 call sites, found by a mechanical
 * count, not by eye), including four consent kill switches: a student who
 * withdraws consent mid-session must stop being tracked by the live instance.
 *
 * THE SHIM STAYS, deliberately: `window.LearningAnalytics = window.LA` keeps an
 * unconverted call site (in a file nobody thought to grep, or a page served from a
 * stale service-worker cache) working instead of silently doing nothing. This
 * suite makes removing it a decision instead of a tidy-up.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const LA = read('ar-app/analytics/la-module.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Every `.js`/`.html` under ar-app/, as [relative path, source]. */
function appFiles() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (!/\.(js|html)$/.test(name)) continue;
            out.push([relative(repo, full).replace(/\\/g, '/'), readFileSync(full, 'utf8')]);
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out;
}

test('no call site uses the class name as the instance any more', () => {
    const offenders = [];
    for (const [rel, src] of appFiles()) {
        // la-module.js DEFINES the shim; that is the one legitimate mention.
        if (rel === 'ar-app/analytics/la-module.js') continue;
        const n = (code(src).match(/window\.LearningAnalytics/g) || []).length;
        if (n) offenders.push(`${rel} (${n})`);
    }
    assert.deepEqual(offenders, [],
        `these still reach the instance by the class's name:\n  ${offenders.join('\n  ')}`);
});

test('and the module itself only mentions it to define the shim', () => {
    const uses = (code(LA).match(/window\.LearningAnalytics/g) || []).length;
    assert.equal(uses, 1, 'exactly one occurrence: the alias assignment');
    assert.match(code(LA), /window\.LearningAnalytics = window\.LA;/);
});

test('the deprecated shim is STILL THERE — removing it is a separate decision', () => {
    // The rename is done, and the alias stays as the safety net for one release.
    assert.match(LA, /window\.LearningAnalytics = window\.LA;/);
    assert.match(LA, /DEPRECATED SHIM, kept on purpose/,
        'the shim must say it is deprecated, or it reads as the real name');
});

test('the four consent kill switches survived the rename', () => {
    // A typo here silences a GDPR path, and it fails silently, so the count is pinned.
    const app = code(appSource());
    const kills = (app.match(/window\.LA\.isActive = false;/g) || []).length;
    assert.equal(kills, 4, `expected 4 consent kill switches, found ${kills}`);
    assert.ok(!/window\.LearningAnalytics\.isActive/.test(app),
        'a kill switch left on the old name would silently stop working again');
});

test('the rename moved 62 sites, and the row said 46', () => {
    // Not pedantry: "46" appeared in the rename's comment AND in the follow-up row,
    // hand-counted, for weeks. It is recorded because it is the reason the
    // rename was done by substitution rather than by eye — and because the
    // next person to trust a number in the docs should know they are counts
    // somebody made once.
    const RENAMED = {
        'ar-app/app.js': 14,
        'ar-app/js/offline-manager.js': 6,
        'ar-app/js/writing-task-timer.js': 9,
        'ar-app/js/session-lock.js': 3,
        'ar-app/js/session-timer.js': 21,
        'ar-app/js/team-composition.js': 6,
        'ar-app/js/role-compliance.js': 3,
    };
    let total = 0;
    for (const [rel, expected] of Object.entries(RENAMED)) {
        const n = (code(read(rel)).match(/window\.LA\b/g) || []).length;
        assert.ok(n >= expected,
            `${rel} should reach window.LA at least ${expected} times, found ${n}`);
        total += expected;
    }
    assert.equal(total, 62);
    assert.notEqual(total, 46, 'the documented count was wrong — see this row');
});

test('the alias is never used as a constructor, which is what makes it safe', () => {
    // The rename's own justification, still true and now load-bearing for the shim.
    for (const [rel, src] of appFiles()) {
        assert.ok(!/new\s+window\.LearningAnalytics/.test(code(src)),
            `${rel} constructs via the alias — it points at an INSTANCE`);
        assert.ok(!/new\s+window\.LA\b/.test(code(src)),
            `${rel} constructs via window.LA — it is an instance, not the class`);
    }
});
