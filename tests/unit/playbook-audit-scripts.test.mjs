/**
 * The AR scene playbook cited scripts and a document that are not in
 * the repo as if they were live guards.
 *
 * docs/AR_SCENE_PLAYBOOK.md said the pause-on-pin behaviour is "Guarded by
 * `audit-pin-animation.mjs`", listed `BASE_URL=… node audit-pin-animation.mjs`
 * (with `audit-reticle-fit.mjs`, `audit-overlay-config.mjs`,
 * `audit-jigsaw.mjs` and `measure-geometry.mjs`) under "run all four after
 * touching scene art", and pointed authors at `docs/AUTHORING_MODEL.md` for
 * the scenario model. None of those files exists anywhere in the tree —
 * tests/ holds only the copy, drift, live-surfaces and production-rules
 * audits — while the guard that does exist, the "a pinned fault must keep
 * its motion alive" case in tests/e2e/ar-overlay.spec.mjs, went unnamed.
 * Observed with find/grep across the repo (node_modules excluded).
 *
 * Fixed by crediting the ar-overlay.spec regression for pin animation,
 * stating that the audit scripts are not in the tree (their descriptions
 * are kept so the checks can be rebuilt), and pointing the authoring-model
 * reference at docs/architecture/05-ar-runtime.md's scenario-shape sections.
 * Case 1 checks every `docs/*.md` the playbook links to exists; case 2 that
 * no script is presented as a guard unless it exists; case 3 that the
 * guard it credits for pin animation is real.
 *
 * NOT changed: the descriptions of what each missing script checked — they
 * are the only record of those checks.
 *
 * Fails against the unmodified tree: cases 1, 2 and 3 (3 of 3).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const PLAYBOOK = read('docs/AR_SCENE_PLAYBOOK.md');
const OVERLAY_SPEC = read('tests/e2e/ar-overlay.spec.mjs');

test('case 1: every docs/*.md the playbook refers to exists', () => {
    const refs = [...new Set([...PLAYBOOK.matchAll(/`(docs\/[A-Za-z0-9_./-]+\.md)`/g)].map((m) => m[1]))];
    assert.ok(refs.length >= 1, 'the playbook must still point at the architecture docs');
    for (const rel of refs) {
        assert.ok(existsSync(resolve(repo, rel)), `playbook refers to ${rel}, which does not exist`);
    }
});

test('case 2: no script is presented as a live guard unless it is in the tree', () => {
    // "Guarded by `x.mjs`" and "(`x.mjs`)" after a behaviour are the live-guard
    // forms; the "Static + runtime audits" list is explicitly marked as not in
    // the repo, so it is excluded from the check.
    const auditsAt = PLAYBOOK.indexOf('**Static + runtime audits.**');
    assert.notEqual(auditsAt, -1, 'the audits paragraph must say the scripts are not in the tree');
    assert.match(PLAYBOOK.slice(auditsAt, auditsAt + 600), /NOT in the tree/);
    const prose = PLAYBOOK.slice(0, auditsAt);
    for (const m of prose.matchAll(/Guarded by `([a-z0-9-]+\.mjs)`|\(`([a-z0-9-]+\.mjs)`\)/g)) {
        const script = m[1] || m[2];
        const found = ['tests', 'scripts', '.'].some((d) => existsSync(resolve(repo, d, script)));
        assert.ok(found, `playbook presents ${script} as a guard but it is not in the repo`);
    }
});

test('case 3: the pin-animation guard it credits is the e2e regression that exists', () => {
    assert.match(OVERLAY_SPEC, /pinned fault must keep its motion alive/,
        'the ar-overlay.spec pinned-animation regression moved — update the playbook and this test');
    assert.match(PLAYBOOK, /Guarded by the ar-overlay\.spec regression/);
    assert.ok(!/Guarded by `audit-pin-animation\.mjs`/.test(PLAYBOOK));
});
