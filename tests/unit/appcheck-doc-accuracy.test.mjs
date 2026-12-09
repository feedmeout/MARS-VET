/**
 * docs/APPCHECK.md states a restore gate that can be passed and a call-site
 * inventory that matches the tree.
 *
 * (1) The rollback block treats the probe, `node scripts/appcheck-traffic.mjs`
 * printing `TOKEN: yes`, as the VERIFICATION of a short round-trip (re-paste
 * the secret, un-park with enforcement still off, deploy, run the probe,
 * re-park in the same sitting on TOKEN: NO), not as a gate to clear before
 * un-parking. The probe refuses any origin but the two hosts the key is
 * registered for, so it can only ever examine the deployed production bundle,
 * and its in-page check returns `APP_CHECK_SITE_KEY is empty` before asking for
 * a token whenever the page carries no key. With the key parked and deployed as
 * '', the probe therefore always prints TOKEN: NO, so a gate that required
 * TOKEN: yes before un-parking could only be cleared by first doing the thing
 * it gated (scripts/appcheck-traffic.mjs: KEYED_HOSTS check, PAGE_TOKEN_STATUS
 * short-circuit, against firebase-config.js).
 *
 * (2) "Files involved" lists every `MARSVET_initAppCheck()` call site:
 * `grep -rln 'MARSVET_initAppCheck()' ar-app` (firebase-config.js excluded)
 * finds thirteen files, and the command is recorded beside the list. Its
 * accuracy is load-bearing, because a checklist skips whatever the list omits.
 *
 * Case 1 derives the file list from the tree; case 2 checks the doc states
 * the probe's actual short-circuit instead of an unsatisfiable gate.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const DOC = read('docs/APPCHECK.md');
const PROBE = read('scripts/appcheck-traffic.mjs');

/** Files under ar-app/ that call MARSVET_initAppCheck(), relative to ar-app/. */
function callSites() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { if (name !== 'vendor') walk(full); continue; }
            if (!/\.(js|html)$/.test(name) || name === 'firebase-config.js') continue;
            if (readFileSync(full, 'utf8').includes('MARSVET_initAppCheck()')) {
                out.push(relative(resolve(repo, 'ar-app'), full).replace(/\\/g, '/'));
            }
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out.sort();
}

test('case 1: the call-site inventory names every file that calls MARSVET_initAppCheck()', () => {
    const at = DOC.indexOf('- Call sites (one line after `initializeApp`)');
    assert.notEqual(at, -1, 'the inventory bullet moved');
    const bullet = DOC.slice(at, DOC.indexOf('\n\n', at));
    const sites = callSites();
    assert.ok(sites.length >= 10, `only ${sites.length} call sites found — re-check the walk`);
    for (const rel of sites) {
        assert.ok(bullet.includes('`' + rel + '`'), `APPCHECK.md's inventory omits ${rel}`);
    }
    assert.match(bullet, /grep -rln 'MARSVET_initAppCheck\(\)' ar-app/, 'the regenerating command must travel with the list');
});

test('case 2: the restore procedure states the short-circuit that makes a parked probe say NO', () => {
    // The premise, from the script: origin pinned to the keyed hosts, and an
    // empty key answered before getToken() is ever called.
    assert.match(PROBE, /KEYED_HOSTS = \['ar-vet\.web\.app', 'ar-vet\.firebaseapp\.com'\]/);
    assert.match(PROBE, /if \(!window\.APP_CHECK_SITE_KEY\) return \{ ok: false, why: 'APP_CHECK_SITE_KEY is empty' \}/);
    const block = DOC.slice(DOC.indexOf('## History: rolled back on 2026-07-27'), DOC.indexOf('## Where the rollout has got to'));
    assert.match(block, /The probe cannot pass while the key is parked/);
    assert.match(block, /`APP_CHECK_SITE_KEY is empty`/, 'the doc must quote the short-circuit the script prints');
    assert.match(block, /Run the probe against the deployed site/, 'the probe is the verification step, after the deploy');
    assert.ok(!/\*\*The one condition that restores it\.\*\*/.test(block),
        'the doc must not present TOKEN: yes as a precondition of un-parking');
    // Enforcement stays a separate, later step.
    assert.match(block, /\*\*Do not enable enforcement in the same change\*\*/);
});
