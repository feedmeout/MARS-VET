/**
 * Docs/SECURITY_MODEL.md described a repo that no longer exists, and
 * the architecture drift table still reported a drift that had been fixed.
 *
 * Three claims in the operator-facing security document were false against
 * the tree: (1) "libraries load from CDNs … SRI … Covered: aframe, AR.js,
 * chart.js, lucide, html5-qrcode" — nothing under ar-app/ references aframe,
 * AR.js or html5-qrcode; chart.js and lucide are self-hosted in
 * ar-app/vendor/ with SRI-pinned CDN copies only as document.write
 * fallbacks; (2) the rules invariants are "covered by emulator tests in
 * tests/firestore-rules/rules.test.mjs" — the directory holds seven suites;
 * (3) "Deletion requests are processed by an operator run of
 * scripts/process-deletion-requests.mjs" — .github/workflows/
 * erasure-processor.yml runs MARK and PURGE daily. Separately,
 * docs/architecture/07-security-privacy.md's drift table said
 * SECURITY_MODEL.md names the student app as `ar-viewer.html`; the doc had
 * already been corrected to `scene-viewer.html`, so the row itself was the
 * stale one. Observed by grepping ar-app/ for the library names, listing
 * tests/firestore-rules/ and .github/workflows/, and reading both docs.
 *
 * Fixed by rewriting the three passages from the tree and removing the four
 * drift-table rows that no longer describe a drift (the ar-viewer row, and
 * the three that tabulated exactly the claims corrected here). The trust
 * boundary list also gained `student-progress.html`, which the ar-viewer row
 * had pointed out was missing.
 *
 * NOT changed: the drift rows that still describe real gaps (`teams` create,
 * `writingSubmissions`, keyField mappings, the App Check rollback) — those
 * remain true and remain listed. The unauthenticated-creates row was removed
 * later, by kiosk sign-in step two, which closed the last two such creates;
 * case 4 now pins it as gone.
 *
 * Fails against the unmodified tree: cases 1, 2, 3 and 4 (4 of 4).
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

const SEC = read('docs/SECURITY_MODEL.md');
const DRIFT = read('docs/architecture/07-security-privacy.md');

/** Every .html/.js file under ar-app/ except the vendored bundles. */
function appSources() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { if (name !== 'vendor') walk(full); continue; }
            if (/\.(js|html)$/.test(name)) out.push(full);
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out;
}

test('case 1: the supply-chain section names only libraries the app loads', () => {
    const section = SEC.slice(SEC.indexOf('## Third-party scripts'), SEC.indexOf('## ', SEC.indexOf('## Third-party scripts') + 5));
    const corpus = appSources().map((f) => readFileSync(f, 'utf8')).join('\n');
    const LIBS = { aframe: /\baframe\b/i, 'AR.js': /\bAR\.js\b/i, 'html5-qrcode': /\bhtml5-qrcode\b/i };
    for (const [lib, re] of Object.entries(LIBS)) {
        assert.equal(re.test(corpus), false, `${lib} is loaded somewhere under ar-app/ — re-check this test's premise`);
        assert.ok(!new RegExp(`Covered:[^\\n]*${lib.replace('.', '\\.')}`).test(section),
            `SECURITY_MODEL.md still claims SRI coverage for ${lib}, which nothing loads`);
    }
    assert.match(section, /ar-app\/vendor\//, 'the section must say the libraries are self-hosted');
    for (const f of ['chart.umd.min.js', 'lucide.min.js', 'qrcode.min.js']) {
        assert.ok(existsSync(resolve(repo, 'ar-app/vendor', f)), `vendor/${f} must still exist`);
    }
    assert.match(section, /document\.write/, 'and describe the SRI-pinned fallbacks that remain');
});

test('case 2: the rules section credits the whole emulator directory, not one file', () => {
    const suites = readdirSync(resolve(repo, 'tests/firestore-rules')).filter((f) => f.endsWith('.test.mjs'));
    assert.ok(suites.length >= 5, 'tests/firestore-rules/ shrank — re-check the doc wording');
    assert.ok(!/covered\s+by emulator tests in `tests\/firestore-rules\/rules\.test\.mjs`/.test(SEC),
        'SECURITY_MODEL.md must not present rules.test.mjs as the only suite');
    assert.match(SEC, /emulator suites in `tests\/firestore-rules\/`/);
});

test('case 3: the erasure cadence names the daily workflow, with the script as fallback', () => {
    const wf = read('.github/workflows/erasure-processor.yml');
    assert.match(wf, /cron:\s*'15 3 \* \* \*'/, 'the workflow still runs daily at 03:15 UTC');
    assert.match(SEC, /erasure-processor\.yml/, 'SECURITY_MODEL.md must name the workflow');
    assert.ok(!/processed by an operator run of/.test(SEC),
        'the cadence is automated, not operator-driven');
    assert.match(SEC, /process-deletion-requests\.mjs/, 'the script stays documented as the manual path');
});

test('case 4: the drift table reports no drift the security document no longer has', () => {
    assert.ok(!/ar-viewer\.html/.test(SEC), 'SECURITY_MODEL.md names scene-viewer.html, not ar-viewer.html');
    assert.match(SEC, /`scene-viewer\.html`,\s*`student-progress\.html`/, 'the trust boundary lists all four student pages');
    for (const stale of [
        /\| §Trust boundaries names the student app as/,
        /\| §Third-party scripts: "Subresource Integrity/,
        /\| "The invariants below are covered by emulator tests in `tests\/firestore-rules\/rules\.test\.mjs`"/,
        /\| "Deletion requests are processed by an operator run of/,
        // Closed by kiosk sign-in step two: the last two unauthenticated
        // creates (questionnaires, paper_micro_surveys) need a sign-in now,
        // so "fully unauthenticated writes fall to deny" is simply true.
        /\| "fully unauthenticated writes fall to deny"/,
    ]) {
        assert.ok(!stale.test(DRIFT), `07-security-privacy.md still tabulates a corrected drift: ${stale}`);
    }
    // The rows that still describe real gaps must not have been swept away.
    assert.match(DRIFT, /\| "Keep the two processor implementations in sync\."/);
});
