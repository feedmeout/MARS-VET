/**
 * The accessibility spec runs every axe rule under the WCAG 2.x A/AA tags,
 * against pages that exist.
 *
 * tests/a11y/a11y.spec.mjs builds one AxeBuilder per audited page and calls
 * .withTags([...]).analyze(). A rule exclusion would have to appear in that
 * chain as .disableRules(), .exclude() or .options(); none does, so
 * color-contrast — a wcag2aa rule — is in force on every audited page, and a
 * claim of a skipped rule anywhere would describe a configuration the spec
 * does not have. Case 1 reads the chain and checks it narrows nothing and
 * carries the four WCAG tags. Case 2 checks every entry in PAGES_TO_AUDIT is a
 * page that exists under ar-app, so the audit cannot silently run against a
 * 404, and that the principal entry points (the student app, both sign-in
 * pages, the hub, the AR scene view, the research questionnaire and the demo
 * page) stay on the list.
 *
 * Fails against the unmodified tree: 2 of 2 — case 1 with a .disableRules()
 * call added to the chain, case 2 with a path in PAGES_TO_AUDIT that has no
 * file behind it.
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
const SRC = readFileSync(resolve(repo, 'tests/a11y/a11y.spec.mjs'), 'utf8');
const body = SRC.slice(SRC.indexOf('*/') + 2);

/** The AxeBuilder chain, from construction to analyze(). */
function chain() {
    const at = body.indexOf('new AxeBuilder({ page })');
    assert.notEqual(at, -1, 'the spec must build an AxeBuilder per page');
    const end = body.indexOf('.analyze()', at);
    assert.notEqual(end, -1, 'the chain must end in analyze()');
    return body.slice(at, end + '.analyze()'.length);
}

test('case 1: the AxeBuilder chain disables no rule and carries the WCAG 2.x A/AA tags', () => {
    const c = chain();
    assert.ok(!/\.(disableRules|exclude|options|include)\(/.test(c),
        'the chain narrows the audit: a rule or a region is excluded');
    assert.ok(!body.includes('.disableRules('), 'no rule is disabled anywhere in the spec');
    for (const tag of ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']) {
        assert.ok(c.includes(`'${tag}'`), `the ${tag} tag must be audited`);
    }
});

test('case 2: every audited path is a page that exists under ar-app', () => {
    // Each entry is an object with its `path:` (and, for the AR scene view,
    // the state to audit it in). (Updated when the list moved from bare
    // strings to entries, as the scene view, the research questionnaire and
    // the demo page joined it; a path's query string names a state of the
    // page, not a file.)
    const at = body.indexOf('const PAGES_TO_AUDIT = [');
    assert.notEqual(at, -1, 'the page list moved');
    const paths = [...body.slice(at, body.indexOf('\n];', at)).matchAll(/path: '([^']+)'/g)].map((m) => m[1]);
    assert.ok(paths.length >= 7, 'the audit must cover the entry-point pages');
    const files = paths.map((p) => (p === '/' ? 'index.html' : p.replace(/^\//, '').replace(/\?.*$/, '')));
    for (const file of files) {
        assert.ok(existsSync(resolve(repo, 'ar-app', file)), `ar-app/${file} is audited but does not exist`);
    }
    for (const entry of ['index.html', 'student-login.html', 'teacher-login.html', 'hub.html',
        'scene-viewer.html', 'research-questionnaire.html', 'demo.html']) {
        assert.ok(files.includes(entry), entry + ' must stay audited');
    }
});
