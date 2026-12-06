/**
 * Two module headers described behaviour the app does not have.
 *
 * team-composition.js said it "Shows team composition on session start",
 * "Warns if team has fewer than 4 members" and "Logs team size as metadata".
 * Across ar-app the only member any CODE reads is getCombinedRoles (plus
 * init at load); CONTINGENCY appears outside the module only in comments
 * saying role-rotation.js and team-size.js "mirror" it — the test once
 * counted those comment mentions as reads, and the header it approved
 * listed CONTINGENCY as consumed by both files. The fix tightened the count to
 * non-comment lines and the header now says CONTINGENCY is read only inside
 * the module. registerMember is the sole writer of the
 * localStorage key init() loads, and nothing calls it, so teamMembers is
 * always {} and no banner, warning, `team_composition` or
 * `team_member_registered` event is ever produced. The analytics doc listed
 * both events as produced by the module, and DATA_MODEL credited the key to
 * app.js, which never touches it.
 *
 * session-join.js opened with a three-step flow in which "Student types the
 * MARS-XXXX code" and "SessionJoin.join(code)" is the entry point. The
 * code-entry box was removed from student-login.html; join() has no caller
 * in any page (the module's own linkFromLiveSession note says so), and the
 * only writer of the linkage record is linkFromLiveSession, called from
 * app.js's admission path.
 *
 * FIX: both headers now describe what the app consumes and mark the rest as
 * kept-but-uncalled; the two doc rows say the same. Deliberately NOT done:
 * deleting the uncalled methods or join()/ensureAuth (the project keeps code;
 * join()'s expiry gate is pinned by session-autolock-expiry.test.mjs, whose
 * header now states the function's status).
 *
 * Fails against the unmodified tree: 4 of 6.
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
const TC = read('ar-app/js/team-composition.js');
const SJ = read('ar-app/js/session-join.js');

/** The file's opening block comment. */
const header = (src) => src.slice(0, src.indexOf('*/') + 2);

function appFiles(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) { if (name !== 'node_modules' && name !== 'vendor') appFiles(p, out); }
        else if (/\.(js|html)$/.test(name)) out.push(p);
    }
    return out;
}
const OTHERS = appFiles(resolve(repo, 'ar-app'))
    .filter((p) => !p.endsWith('js/team-composition.js') && !p.endsWith('js/session-join.js'))
    .map((p) => [p, readFileSync(p, 'utf8')]);

// ── the premise: what the app actually calls ─────────────────────────────────

test('the app reads only getCombinedRoles from TeamComposition', () => {
    // Code lines only: the "Mirrors TeamComposition.CONTINGENCY" comments in
    // role-rotation.js and team-size.js describe a copy, not a read.
    const used = new Set();
    for (const [, s] of OTHERS) {
        for (const line of s.split('\n')) {
            if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
            for (const m of line.matchAll(/TeamComposition\.([A-Za-z_]+)/g)) used.add(m[1]);
        }
    }
    assert.deepEqual([...used].sort(), ['getCombinedRoles']);
    for (const [p, s] of OTHERS) {
        assert.ok(!/marsvet-team-composition/.test(s), p + ' touches the composition key');
    }
});

test('join() has no caller; linkFromLiveSession is the writer the app uses', () => {
    let links = 0;
    for (const [p, s] of OTHERS) {
        assert.ok(!/SessionJoin\.join\(/.test(s), p + ' calls SessionJoin.join');
        links += (s.match(/SessionJoin\.linkFromLiveSession\(/g) || []).length;
    }
    assert.ok(links >= 1, 'app.js must still write the linkage on admission');
});

// ── the headers ──────────────────────────────────────────────────────────────

test('team-composition.js no longer claims a banner, a warning or a logged event', () => {
    const h = header(TC);
    assert.ok(!/Shows team composition on session start/.test(h));
    assert.ok(!/Warns if team has fewer than 4 members/.test(h));
    assert.ok(!/Logs team size as metadata/.test(h));
    assert.match(h, /getCombinedRoles/);
    assert.match(h, /CONTINGENCY/);
    assert.match(h, /NO caller/);
    assert.match(h, /never emitted|no `team_composition`|no .team_composition./);
});

test('session-join.js is described around linkFromLiveSession', () => {
    const h = header(SJ);
    assert.ok(!/1\. Student types the MARS-XXXX code/.test(h));
    assert.match(h, /linkFromLiveSession\(doc\)/);
    assert.match(h, /join\(\) has NO[\s*]+caller in the app/);
    assert.match(h, /expiry gate — a session past its own end is refused/, 'it says why join() stays exported');
});

// ── the doc rows ─────────────────────────────────────────────────────────────

test('the analytics doc no longer lists the two events as produced', () => {
    const doc = read('docs/architecture/06-research-analytics.md');
    const row = doc.split('\n').find((l) => /`team_composition`, `team_member_registered`/.test(l));
    assert.ok(row, 'the row is still there');
    assert.match(row, /never emitted/);
});

test('DATA_MODEL credits the composition key to its real (uncalled) writer', () => {
    const doc = read('docs/DATA_MODEL.md');
    const row = doc.split('\n').find((l) => /^\| `marsvet-team-composition`/.test(l));
    assert.ok(row, 'the key has its own row');
    assert.match(row, /registerMember/);
    assert.match(row, /never written/);
    assert.ok(!/\| `app\.js` \|\s*$/.test(row), 'app.js does not write it');
});
