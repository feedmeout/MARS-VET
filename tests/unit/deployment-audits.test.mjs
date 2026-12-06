/**
 * The two audits that answer "is it actually SHIPPED?".
 *
 * ── Why they exist ────────────────────────────────────────────────────────
 *
 * A green `main` is not a shipped fix, and the repo has already paid for
 * confusing the two. Three security fixes to firestore.rules sat merged,
 * tested and green while Firestore went on enforcing the OLD rules, because
 * every `Deploy Firestore rules and indexes` run that would have shipped them
 * died at runner allocation during an Actions-minutes outage. That workflow is
 * push-triggered and path-filtered, so a failed run waits for the next edit to
 * `firestore.rules` — a coincidence, not a retry. One of those fixes was
 * `help-requests` being world-readable: the free-text note a student types
 * when they are stuck, in a study with minors, readable by any anonymous
 * client. Nothing was red anywhere a person would normally look.
 *
 * ── What the tests are for ────────────────────────────────────────────────
 *
 * NOT the network behaviour — that is the audits' own job, and both were
 * verified against production by mutation (`REF=origin/main~6` produced 19
 * drifted files; loosening one rule produced a MISMATCH).
 *
 * The tests pin the PARSING, because that is where an audit fails SILENTLY. The
 * drift audit's first run printed "0 text assets" and would have gone on to
 * report CLEAN: `git ls-tree … ar-app` takes a pathspec relative to the
 * current directory, and it was being run from `tests/`. An audit whose
 * silence is supposed to mean something must not be able to check nothing.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { unstamp, stampedCommit, compareToLive } from '../audit-deployment-drift.mjs';
import { stripComments, intendedReadability } from '../audit-production-rules.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const RULES = read('firestore.rules');
const DEPLOY_WF = read('.github/workflows/firebase-deploy.yml');
const RULES_WF = read('.github/workflows/firebase-rules.yml');
const DRIFT_SRC = read('tests/audit-deployment-drift.mjs');
const PROD_SRC = read('tests/audit-production-rules.mjs');

// ---------------------------------------------------------------------------
// Importing an audit must not touch the network.
// ---------------------------------------------------------------------------

test('neither audit runs on import', () => {
    // The imports at the top of the file already prove it — a module that
    // fired one request per collection at production on import would have done so before the
    // first test ran. The test pins the guard that makes it true, so it cannot be
    // dropped in a refactor.
    for (const [name, src] of [['drift', DRIFT_SRC], ['prod-rules', PROD_SRC]]) {
        assert.match(src, /import\.meta\.url === pathToFileURL\(process\.argv\[1\]\)\.href/,
            `${name} would run its network pass on import`);
    }
});

// ---------------------------------------------------------------------------
// unstamp — the one place a real difference could be normalised away.
// ---------------------------------------------------------------------------

test('unstamp neutralises the build stamp the deploy writes', () => {
    const live = '<meta name="marsvet-build" content="2026-07-26T18:24:43Z-df2ea6f">';
    const local = '<meta name="marsvet-build" content="dev">';
    assert.equal(unstamp(live, 'index.html'), unstamp(local, 'index.html'));
});

test('unstamp changes nothing else on the page', () => {
    // The failure that matters: a normaliser broad enough to hide a real
    // difference. Two pages that differ in their CONTENT must stay different
    // even when their stamps match.
    const a = '<meta name="marsvet-build" content="X-aaaaaaa"><script src="js/answer-key.js"></script>';
    const b = '<meta name="marsvet-build" content="X-bbbbbbb">';
    assert.notEqual(unstamp(a, 'index.html'), unstamp(b, 'index.html'));
});

test('unstamp handles the service worker cache name', () => {
    const live = "const CACHE_NAME = 'marsvet-df2ea6f';\nconst PRECACHE = ['/offline.html'];";
    const local = "const CACHE_NAME = 'marsvet-dev';\nconst PRECACHE = ['/offline.html'];";
    assert.equal(unstamp(live, 'sw.js'), unstamp(local, 'sw.js'));
});

test('but a changed precache list is still drift', () => {
    // sw.js is normalised rather than skipped precisely so the drift is caught: a
    // stale precache list ships old JS to every returning student.
    const live = "const CACHE_NAME = 'marsvet-df2ea6f';\nconst PRECACHE = [];";
    const local = "const CACHE_NAME = 'marsvet-dev';\nconst PRECACHE = ['/offline.html'];";
    assert.notEqual(unstamp(live, 'sw.js'), unstamp(local, 'sw.js'));
});

test('the CACHE_NAME rewrite only applies to sw.js', () => {
    // Applying it everywhere would silently normalise any file that happens
    // to mention a cache name.
    const s = "const CACHE_NAME = 'something-real';";
    assert.equal(unstamp(s, 'app.js'), s);
});

test('stampedCommit reads the commit a live page reports', () => {
    assert.equal(stampedCommit('<meta name="marsvet-build" content="2026-07-26T18:24:43Z-df2ea6f">'), 'df2ea6f');
    assert.equal(stampedCommit('<meta name="marsvet-build" content="dev">'), null,
        'an un-deployed page must not be mistaken for a deployed one');
    assert.equal(stampedCommit('<p>no stamp here</p>'), null);
});

test('every page that carries a stamp is one the audit will check', () => {
    // The stamp check is only as good as its coverage. If a page gains a
    // stamp it must be a .html file under ar-app/, which is what the audit
    // enumerates.
    const stamped = ['index.html', 'hub.html', 'scene-viewer.html',
                     'student-login.html', 'student-progress.html'];
    for (const p of stamped) {
        assert.match(read('ar-app/' + p), /<meta name="marsvet-build" content="dev">/,
            `${p} lost its build stamp — the deploy can no longer be traced on it`);
    }
});

// ---------------------------------------------------------------------------
// The rules parser — an audit that parses nothing must not report OK.
// ---------------------------------------------------------------------------

test('the rules parser finds the real collections', () => {
    const found = intendedReadability(RULES);
    assert.ok(found.length >= 40,
        `only ${found.length} collections parsed — the audit would check almost nothing`);
    const names = found.map((f) => f.name);
    for (const expected of ['help-requests', 'pendingSubmissions', 'consents',
                            'questionnaires', 'secureSettings', 'gradingDecisions']) {
        assert.ok(names.includes(expected), `${expected} is missing from the parse`);
    }
});

test('and the audit refuses to pass when it parsed almost nothing', () => {
    // The drift audit's "0 text assets" failure, pre-empted here. Both audits
    // carry a floor; the test pins the one on the rules side.
    assert.match(PROD_SRC, /intended\.length < 30[\s\S]{0,220}process\.exit\(2\)/,
        'a parse that found nothing could report OK');
    assert.match(DRIFT_SRC, /files\.length < 50[\s\S]{0,220}process\.exit\(2\)/,
        'an enumeration that found nothing could report CLEAN');
});

test('a rule quoted in a COMMENT is not read as a rule', () => {
    // help-requests is the live example: the comment above its rule quotes the
    // old `allow read: if true` that the fix removed. A parser that read
    // comments would call the collection public and never notice it exposed.
    const hr = intendedReadability(RULES).find((c) => c.name === 'help-requests');
    assert.ok(hr, 'help-requests vanished from the parse');
    assert.equal(hr.isPublic, false,
        'the parser is reading the old rule out of the comment above the new one');
    assert.ok(hr.conditions.some((c) => /ownsResponseOrAdmin\(\)/.test(c)));

    // The real file's comment happens to run the quoted rule into prose, so it
    // does not parse as a bare `true` even without stripping — which means the
    // assertion above passes whether comments are stripped or not. The crafted
    // rule below is the sharp version: a comment that WOULD parse cleanly.
    const crafted = [
        '    match /crafted/{id} {',
        '      // Was: allow read: if true;',
        '      /* also: allow read: if true; */',
        '      allow read: if isTeacher();',
        '    }',
    ].join('\n');
    const parsed = intendedReadability(crafted).find((c) => c.name === 'crafted');
    assert.ok(parsed, 'the crafted block did not parse at all');
    assert.equal(parsed.isPublic, false,
        'a commented-out `allow read: if true` is being read as the live rule');
});

test('stripComments removes both comment forms and keeps the code', () => {
    const src = [
        'match /a/{id} {',
        '  // allow read: if true;',
        '  /* allow read: if true; */',
        '  allow read: if isTeacher();',
        '}',
    ].join('\n');
    const out = stripComments(src);
    assert.ok(!out.includes('if true'), 'a commented-out rule survived');
    assert.match(out, /allow read: if isTeacher\(\);/);
});

test('a genuinely public collection is still recognised as public', () => {
    // The negative test above would also pass if the parser called EVERYTHING
    // private. interventions and customScenarios are public by design
    // (hints and nudges were, until they were scoped to their team).
    const found = intendedReadability(RULES);
    for (const name of ['interventions', 'customScenarios']) {
        const c = found.find((x) => x.name === name);
        assert.ok(c, `${name} vanished from the parse`);
        assert.equal(c.isPublic, true, `${name} is public by rule and must parse that way`);
    }
});

test('the three once-unclosable collections parse as PRIVATE now', () => {
    // pendingSubmissions, teamDrafts and teamDecisions were open by rule
    // ("students are anonymous"); they are team-scoped now (onTeamRoster). The
    // audit must expect an anonymous probe to be denied — and production
    // denying them is what proves the new rules are live.
    const found = intendedReadability(RULES);
    for (const name of ['pendingSubmissions', 'teamDrafts', 'teamDecisions']) {
        assert.equal(found.find((x) => x.name === name).isPublic, false, name);
    }
});

test('the known-exposed list is empty', () => {
    // A list that grows quietly is how a real exposure gets waived. Any
    // addition should have to change the test and say why. A stale entry is
    // worse than none: the audit fails STALE WAIVER on it after the deploy.
    assert.match(PROD_SRC, /const KNOWN_EXPOSED = new Map\(\[\]\);/);
});

// ---------------------------------------------------------------------------
// Both audits are wired into the workflow that would otherwise fail silently.
// ---------------------------------------------------------------------------

test('the deploy verifies the live site is the commit it deployed', () => {
    assert.match(DEPLOY_WF, /audit-deployment-drift\.mjs/,
        'the deploy still reports success without checking what is serving');
    // It must run AFTER the promote, or it verifies the previous build.
    assert.ok(DEPLOY_WF.indexOf('hosting:clone') < DEPLOY_WF.indexOf('audit-deployment-drift.mjs'),
        'the drift check runs before the promote and would pass on the old build');
});

test('and it checks the commit under test, not whatever main points at', () => {
    // A workflow_run deploy is pinned to the tested SHA; comparing against
    // origin/main instead would go green on a later merge's content.
    const at = DEPLOY_WF.indexOf('audit-deployment-drift.mjs');
    const block = DEPLOY_WF.slice(DEPLOY_WF.lastIndexOf('- name:', at), at);
    assert.match(block, /REF: \$\{\{ github\.event\.workflow_run\.head_sha \|\| github\.sha \}\}/);
});

test('the rules deploy verifies production enforces what it just deployed', () => {
    assert.match(RULES_WF, /audit-production-rules\.mjs/,
        'the rules deploy still reports success without asking the live database');
    // Anchored on the STEP DEFINITION, not on the command string: the header
    // comment names `firebase deploy --only firestore:rules` too, and matching
    // that made the ordering check pass with the audit moved ahead of the
    // deploy — verifying the rules that were already live.
    const deployStep = RULES_WF.indexOf('- name: Deploy Firestore rules and indexes');
    const verifyStep = RULES_WF.indexOf('- name: Verify production enforces these rules');
    assert.notEqual(deployStep, -1, 'the deploy step was renamed');
    assert.notEqual(verifyStep, -1, 'the verification step was renamed');
    assert.ok(deployStep < verifyStep,
        'the production check runs before the deploy and would pass on the old rules');
});

test('both wired checks retry before failing, and fail rather than warn', () => {
    // Propagation is not instant on either surface; a check that goes red on
    // a race gets ignored within a week. One that never goes red is worse.
    for (const [name, wf, step] of [['deploy', DEPLOY_WF, '- name: Verify the live site is this commit'],
                                    ['rules', RULES_WF, '- name: Verify production enforces these rules']]) {
        // Anchored on the step's DEFINITION, not on the script name — the
        // script name first appears inside the retry loop's body, so slicing
        // from it starts below the `for` line and the assertion reads nothing.
        const at = wf.indexOf(step);
        assert.notEqual(at, -1, `${name}'s verification step was renamed`);
        const block = wf.slice(at, wf.indexOf('\n      - name:', at + 1));
        assert.ok(block.length > 200, `${name}'s step body extracted suspiciously short`);
        assert.match(block, /for attempt in 1 2 3/, `${name} does not retry`);
        assert.match(block, /exit 1/, `${name} warns instead of failing`);
    }
});

test('the production probe never prints document content', () => {
    // It reads collections that hold student free text. The audit exists to
    // detect the exposure, not to widen it into a CI log.
    assert.ok(!/JSON\.stringify\((body|d)\.documents/.test(PROD_SRC),
        'the audit serialises the documents it fetched');
    assert.ok(!/console\.log\([^)]*\.documents\b/.test(PROD_SRC),
        'the audit logs the documents it fetched');
    assert.match(PROD_SRC, /docs: body\.documents\.length/,
        'it should keep the COUNT and drop the content');
});

// ---------------------------------------------------------------------------
// Which way round is the mismatch? Found in real use, on a Windows clone.
// ---------------------------------------------------------------------------

test('a stamp mismatch says WHICH system is behind', () => {
    // The first version reported both directions identically. Running the
    // audit from a clone that was one merge behind printed "STALE — these
    // pages were deployed from another commit" and "something on main is not
    // what is serving" — sending the operator to inspect a deploy that was
    // perfectly healthy. Their `git pull` was the fix.
    //
    // Driven by an INJECTED git runner, not by real history. Fixtures built
    // from origin/main and origin/main~1 pass locally and fail in CI, because actions/checkout@v4 clones at
    // depth 1 and origin/main~1 does not exist there. A function that only
    // interprets two git exit codes should not need a repository to test.
    const fake = ({ known = true, ancestor = true }) => (cmd) => {
        if (cmd.includes('cat-file')) {
            if (!known) throw new Error('not a valid object name');
            return '';
        }
        if (cmd.includes('merge-base --is-ancestor')) {
            if (!ancestor) throw new Error('exit 1');
            return '';
        }
        throw new Error('unexpected command: ' + cmd);
    };

    assert.equal(compareToLive('abc1234', 'origin/main', fake({ ancestor: true })),
        'checkout-behind',
        'a live commit at or ahead of REF must not be reported as a stale deploy');
    assert.equal(compareToLive('abc1234', 'origin/main', fake({ ancestor: false })),
        'stale-deploy',
        'a live commit BEHIND REF is a real stale deploy and must still be caught');
    assert.equal(compareToLive('abc1234', 'origin/main', fake({ known: false })),
        'unknown',
        'a commit this clone does not have cannot be classified');
});

test('the ref it compares against is the one it was given', () => {
    // The injected runner also pins that REF actually reaches the git call —
    // a version that hardcoded HEAD would pass every assertion above while
    // comparing against the wrong thing entirely.
    let seen = null;
    compareToLive('abc1234', 'refs/heads/some-ref', (cmd) => {
        if (cmd.includes('merge-base')) seen = cmd;
        return '';
    });
    assert.ok(seen && seen.includes('refs/heads/some-ref'),
        'the ref argument never reached the merge-base call');
    assert.ok(seen.includes('abc1234'), 'the live commit never reached it either');
});

test('a live commit this clone has never seen is "unknown", not a guess', () => {
    // The clone that has not fetched is exactly the case where guessing is
    // wrong, and a wrong answer points at the wrong system.
    assert.equal(compareToLive('0123456789abcdef0123456789abcdef01234567'), 'unknown');
});

test('the checkout-behind branch tells the operator to pull, and still fails', () => {
    const at = DRIFT_SRC.indexOf("if (direction === 'checkout-behind')");
    assert.notEqual(at, -1, 'the direction branch is gone');
    const block = DRIFT_SRC.slice(at, DRIFT_SRC.indexOf("} else if (direction === 'unknown')", at));
    assert.ok(block.length > 150, 'the extracted branch is suspiciously short');
    assert.match(block, /git pull origin main/, 'it does not say how to fix it');
    assert.match(block, /Nothing is wrong with the deploy/,
        'it still implies production is at fault');
    // Still non-zero: "could not compare like for like" is not a pass.
    assert.match(block, /failed = true/);
});

test('the final verdict names the right system too', () => {
    // Fixing the stamp line alone left the summary still saying "something on
    // main is not what is serving" — the same defect one level up.
    assert.match(DRIFT_SRC, /Your checkout is behind the deploy\. Content matches; only the stamp differs\. git pull\./);
    // And it only says that when content genuinely matched — a real content
    // difference must still read as DRIFT even from a behind checkout.
    const at = DRIFT_SRC.indexOf('checkoutBehind && !drift.length');
    assert.notEqual(at, -1, 'the summary no longer checks that content matched');
    const line = DRIFT_SRC.slice(at, at + 200);
    assert.match(line, /!missing\.length/);
    assert.match(line, /!unreachable\.length/);
});

test('a get-only public rule is not a public LIST, which is what the audit probes', () => {
    // classLeaderboards is `allow get: if true` (by id, for the signed-out
    // paper arm) with a scoped list. Calling it public made the post-deploy
    // audit report production's refused list as drift, so the rules workflow
    // failed on correct rules.
    const crafted = [
        '    match /byid/{id} {',
        '      allow get: if true;',
        '      allow list: if isExistingAdmin();',
        '    }',
        '    match /listed/{id} {',
        '      allow get, list: if true;',
        '    }',
    ].join('\n');
    const parsed = intendedReadability(crafted);
    assert.equal(parsed.find((c) => c.name === 'byid').isPublic, false);
    assert.equal(parsed.find((c) => c.name === 'listed').isPublic, true);
    const real = intendedReadability(RULES).find((c) => c.name === 'classLeaderboards');
    assert.ok(real, 'classLeaderboards vanished from the parse');
    assert.equal(real.isPublic, false, 'production refuses the list, and it should');
});
