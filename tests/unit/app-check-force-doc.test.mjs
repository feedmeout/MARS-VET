/**
 * 07-security-privacy.md described `--force` on scripts/app-check.mjs
 * as inert, after the flag had been made real.
 *
 * The fix added `&& !args.force` to the ENFORCED refusal in scripts/app-check.mjs,
 * so a forced run now skips the refusal and falls through to the
 * "[app-check] --force: enforcing with NO live site key. Expect total
 * outage." warning (app-check-force.test.mjs executes that block). The
 * same change left the paragraph in docs/architecture/07-security-privacy.md
 * that documented the OLD dead branch: "`--force` does **not** currently
 * override that refusal … the guard condition is `args.set === 'ENFORCED'
 * && !live.ok` with no `args.force` term … the `--force` warning branch …
 * is unreachable". Every clause was false, and it quoted a condition string
 * the script no longer contains. Observed by grepping the doc for the
 * quoted condition and the script for the real one.
 *
 * Fixed by rewriting the paragraph to say what the guard does now: --force
 * skips the refusal and prints the outage warning before applying. NOT
 * changed: the script, or the neighbouring paragraph on the refusal itself
 * and on OFF / UNENFORCED never being gated.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 2).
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
const DOC = readFileSync(resolve(repo, 'docs/architecture/07-security-privacy.md'), 'utf8');
const SRC = readFileSync(resolve(repo, 'scripts/app-check.mjs'), 'utf8');

const WARNING = 'enforcing with NO live site key. Expect total outage.';

/**
 * The paragraphs on the ENFORCED pre-flight, up to the traffic generator,
 * with whitespace collapsed so a quote wrapped over a line break still reads.
 */
function preflightSection() {
    const at = DOC.indexOf('`--set ENFORCED` **refuses**');
    const end = DOC.indexOf('The traffic generator is **structurally read-only**', at);
    assert.ok(at !== -1 && end > at, 'the pre-flight paragraphs moved — re-anchor');
    return DOC.slice(at, end).replace(/\s+/g, ' ');
}

test('case 1: the doc no longer says the --force override is dead', () => {
    const s = preflightSection();
    assert.doesNotMatch(s, /does \*\*not\*\* currently override/,
        'the paragraph describing the old unreachable branch is still there');
    assert.doesNotMatch(s, /unreachable/);
    assert.doesNotMatch(s, /with no `args\.force` term/,
        'the guard condition has carried `&& !args.force` since r43');
});

test('case 2: the doc describes the override the script actually has', () => {
    const s = preflightSection();
    assert.match(s, /`--force` overrides that refusal/);
    assert.ok(s.includes(WARNING), 'the doc should quote the warning a forced run prints');
    // And the script really does behave that way — the doc is not ahead of it.
    assert.match(SRC, /if \(args\.set === 'ENFORCED' && !live\.ok && !args\.force\)/,
        'the refusal no longer carries the --force escape — re-check the doc');
    assert.ok(SRC.includes(WARNING), 'the warning string the doc quotes is gone from the script');
});
