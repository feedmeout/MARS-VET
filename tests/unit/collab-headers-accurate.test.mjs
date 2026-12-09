/**
 * Two module headers describe only behaviour the app has.
 *
 * team-composition.js: across ar-app the only member any CODE reads is
 * getCombinedRoles (plus init at load); CONTINGENCY is read only inside the
 * module (outside it, only comments say role-rotation.js and team-size.js
 * "mirror" it, and the count here ignores comment lines). registerMember is the
 * sole writer of the localStorage key init() loads, and nothing calls it, so
 * teamMembers is always {} and no banner, warning, `team_composition` or
 * `team_member_registered` event is ever produced. The analytics doc and
 * DATA_MODEL say the same.
 *
 * session-join.js: the code-entry box is gone from student-login.html; join() has
 * no caller in any page (the module's own linkFromLiveSession note says so), and
 * the only writer of the linkage record is linkFromLiveSession, called from
 * app.js's admission path.
 *
 * Both headers describe what the app consumes and mark the rest as
 * kept-but-uncalled; the two doc rows say the same. The uncalled methods and
 * join()/ensureAuth are kept (join()'s expiry gate is pinned by
 * session-autolock-expiry.test.mjs, whose header states the function's status).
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
    .filter((p) => !/js[\\/](team-composition|session-join)\.js$/.test(p))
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
