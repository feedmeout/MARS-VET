#!/usr/bin/env node
/**
 * Deployment-drift audit — answers "is what we fixed actually SERVING?"
 *
 * WHY THE AUDIT EXISTS
 * --------------------
 * A green `main` is not a shipped fix, and the project has already paid for
 * confusing the two. Three security fixes to firestore.rules sat merged,
 * tested and green on `main` while Firestore went on enforcing the OLD rules,
 * because the three `Deploy Firestore rules and indexes` runs that would have
 * shipped them all died at runner allocation during an Actions-minutes outage.
 * That workflow is push-triggered and path-filtered, so a failed run waits for
 * the next edit to `firestore.rules` — a coincidence, not a retry. Nothing was
 * red anywhere a person would normally look. One of those fixes was
 * `help-requests` being world-readable: students' free-text notes, in a study
 * with minors, readable by any anonymous client.
 *
 * `index.html` carries a `marsvet-build` stamp, so "is the LIVE SITE current?"
 * has always been one curl away. That is not the same question. The stamp is
 * written by the deploy, so it proves a deploy RAN — not that it copied every
 * file, and not that a partial or interrupted deploy did not leave older
 * copies of individual assets behind.
 *
 * WHAT IT CHECKS
 * --------------
 * Every text asset Firebase Hosting serves out of `ar-app/`, byte for byte,
 * against that file's content at `origin/main`. Any file whose live copy
 * differs is drift, and the exit code says so.
 *
 * THREE THINGS THE DEPLOY ITSELF REWRITES
 * ---------------------------------------
 * `bump-version.mjs` runs as hosting.predeploy and stamps the commit into
 * `version.json`, `sw.js`'s CACHE_NAME, and every page's `marsvet-build` meta.
 * Those are normalised before comparison rather than skipped, so the rest of
 * each of those files is still checked — a stale `sw.js` precache list is
 * exactly the kind of drift worth catching, and skipping the file to avoid its
 * one stamped line would hide it.
 *
 * The stamps are also USED: the commit they name is reported, and a stamp
 * that does not match `origin/main` is itself reported as drift, because that
 * is the "the deploy never ran" case.
 *
 * Usage:
 *   node audit-deployment-drift.mjs                     # against production
 *   BASE_URL=https://<channel>.web.app node audit-deployment-drift.mjs
 *   REF=origin/main node audit-deployment-drift.mjs     # compare against another ref
 */

import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const BASE = (process.env.BASE_URL || 'https://ar-vet.web.app').replace(/\/+$/, '');
const REF = process.env.REF || 'origin/main';
const CONCURRENCY = Number(process.env.DRIFT_CONCURRENCY || 8);

// Text assets only. The 61 SVGs and 3 PNGs are authored art that no fix has
// ever turned on; fetching them would triple the runtime to re-verify files
// nothing changes. Logic lives in the four extensions below.
const CHECKED = /\.(html|js|css|json)$/;

// Every git call is anchored at the repo root. `git ls-tree … ar-app` takes a
// pathspec relative to the CURRENT directory, so running the audit from tests/ (the
// obvious place, next to the other audits) silently matched nothing and the
// script cheerfully reported "0 text assets" as a finished audit.
const ROOT = execSync('git rev-parse --show-toplevel', { encoding: 'utf8' }).trim();
const git = (cmd) => execSync(cmd, { encoding: 'utf8', cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);

/**
 * Undo everything hosting.predeploy stamps, so a file that differs ONLY by its
 * deploy stamp compares equal and a file that differs anywhere else does not.
 *
 * Deliberately narrow: each pattern names the exact line bump-version.mjs
 * rewrites. A broad normaliser is how a real difference gets normalised away.
 */
function unstamp(text, rel) {
    let out = text.replace(
        /(<meta name="marsvet-build" content=")[^"]*(">)/g,
        '$1dev$2');
    if (rel === 'sw.js') {
        out = out.replace(/(CACHE_NAME\s*=\s*['"`])[^'"`]*(['"`])/, '$1STAMP$2');
    }
    if (rel === 'version.json') {
        // The keys bump-version.mjs actually writes: v, build, sha, builtAt
        // (strings) and ts (a number). The old list (version/commit/deployedAt/
        // timestamp) matched nothing bump-version emits, so four fields would
        // have reported permanent false drift had the path ever run.
        out = out.replace(/"(v|build|sha|builtAt)":\s*"[^"]*"/g, '"$1":"STAMP"')
            .replace(/"ts":\s*\d+/g, '"ts":0');
    }
    return out;
}

/**
 * Which way round is the mismatch?
 *
 *   'checkout-behind'  the live commit descends from REF — the deploy is
 *                      AHEAD, and the local clone needs a pull. Not a deploy fault.
 *   'stale-deploy'     REF descends from the live commit, or they diverge —
 *                      production really is serving something older.
 *   'unknown'          the local clone does not contain the live commit at all, so
 *                      the question cannot be answered without fetching.
 *
 * Never guesses: a clone that has not fetched is exactly the case that would
 * make a guess wrong, and a wrong answer here points the operator at the
 * wrong system.
 *
 * `ref` and `run` are injectable so the check can be tested on its own. The first
 * version of its test built fixtures out of REAL history (origin/main and
 * origin/main~1) and passed locally and failed in CI — actions/checkout@v4
 * clones at depth 1, so `origin/main~1` does not exist there. A function whose
 * only job is to interpret two git exit codes should not need a repository to
 * be tested.
 */
function compareToLive(liveShort, ref = REF, run = git) {
    try {
        // No `^{commit}` peel here, deliberately. `git` runs through a shell,
        // and on Windows that shell is cmd.exe, where `^` is the ESCAPE
        // character — so the argument arrived as `<sha>{commit}` and git
        // answered "fatal: Not a valid object name". Every live commit was
        // therefore 'unknown' on Windows, and the audit reported DRIFT while
        // simultaneously reporting that all assets matched: a false alarm
        // that points at the wrong system, which is the one thing the
        // function exists to avoid.
        //
        // `cat-file -e` alone answers the question actually being asked —
        // does the local clone have that object — with the same exit-code
        // contract and no character any shell wants to interpret. A build
        // stamp is always a commit sha, never a tag needing a peel.
        run(`git cat-file -e ${liveShort}`);
    } catch (e) {
        return 'unknown';
    }
    try {
        // Exit 0 when REF is an ancestor of the live commit → deploy is ahead.
        run(`git merge-base --is-ancestor ${ref} ${liveShort}`);
        return 'checkout-behind';
    } catch (e) {
        return 'stale-deploy';
    }
}

/** The commit a live page's build stamp names, or null. */
function stampedCommit(text) {
    const m = text.match(/<meta name="marsvet-build" content="([^"]*)">/);
    if (!m || m[1] === 'dev') return null;
    const parts = m[1].split('-');
    return parts[parts.length - 1] || null;
}

// hosting.ignore entries that name one file (no glob): never deployed, so
// never compared.
const HOSTING_IGNORED = (() => {
    try {
        const fb = JSON.parse(readFileSync(new URL('../firebase.json', import.meta.url), 'utf8'));
        return new Set((fb.hosting.ignore || []).filter((g) => !/[*?]/.test(g)));
    } catch (e) { return new Set(); }
})();

async function main() {
    const head = git(`git rev-parse ${REF}`).trim();
    const shortHead = head.slice(0, 7);

    const files = git(`git ls-tree -r --name-only ${REF} ar-app`)
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .filter((p) => CHECKED.test(p))
        // Never served: hosting.ignore drops dotfiles.
        .filter((p) => !p.split('/').some((seg) => seg.startsWith('.')))
        // ...and the files it names outright (scenarios-data.js, the 2.5 MB
        // source the build splits; no page loads it).
        .filter((p) => !HOSTING_IGNORED.has(p.replace(/^ar-app\//, '')));

    console.log(`[drift] ${BASE}  vs  ${REF} (${shortHead})`);
    console.log(`[drift] ${files.length} text assets`);
    // An empty file list is a broken audit, not a clean one. The script's
    // whole value is that its silence means something; a run that checked
    // nothing must never be able to print CLEAN.
    if (files.length < 50) {
        console.error(`[drift] only ${files.length} assets enumerated — the audit is broken, not the deploy.`);
        process.exit(2);
    }

    const drift = [];
    const missing = [];
    const unreachable = [];
    const stamps = new Map();

    let cursor = 0;
    async function worker() {
        for (;;) {
            const i = cursor++;
            if (i >= files.length) return;
            const abs = files[i];
            const rel = abs.replace(/^ar-app\//, '');
            let res;
            try {
                res = await fetch(`${BASE}/${rel}`, {
                    headers: { 'Cache-Control': 'no-cache' },
                    redirect: 'follow',
                });
            } catch (e) {
                unreachable.push({ rel, why: String(e && e.message || e) });
                continue;
            }
            if (res.status === 404) { missing.push(rel); continue; }
            if (!res.ok) { unreachable.push({ rel, why: `HTTP ${res.status}` }); continue; }
            const live = await res.text();

            // hosting.rewrites sends every unmatched path to /index.html, so a
            // file that is NOT deployed answers 200 with the app shell instead
            // of 404. Treating that as "served, but different" would bury a
            // missing file in the drift list; it is its own finding.
            if (rel !== 'index.html' && /<meta name="marsvet-build"/.test(live)
                && live.includes('id="app"') && !/\.html$/.test(rel)) {
                missing.push(rel + '  (rewrite fallback — the file is not deployed)');
                continue;
            }

            const s = stampedCommit(live);
            if (s) stamps.set(rel, s);

            const local = git(`git show ${REF}:${abs}`);
            if (unstamp(live, rel) !== unstamp(local, rel)) {
                drift.push({ rel, live: sha(live), want: sha(local),
                             liveBytes: live.length, wantBytes: local.length });
            }
        }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    // ── report ──────────────────────────────────────────────────────────
    let failed = false;
    let checkoutBehind = false;
    // Set when the live commit is one the local clone has never seen. Every
    // content difference below is then unexplained rather than damning: the
    // ref being compared against may simply be older than what is deployed.
    let stampUnknown = false;

    const stale = [...stamps.entries()].filter(([, c]) => !head.startsWith(c));
    if (stamps.size === 0) {
        console.log('\n[stamp] no page carried a build stamp — cannot tell which commit is live');
        failed = true;
    } else if (stale.length) {
        // WHICH WAY ROUND? "The stamp does not match" has two causes with
        // opposite meanings, and the first version of the audit reported them
        // identically — it told an operator running from a clone that was one
        // merge behind that "something on main is not what is serving", which
        // reads as a production problem. It was their `git pull`.
        //
        // If the live commit is a DESCENDANT of the ref being compared, the
        // deploy is ahead of the checkout: production is fine and the clone
        // is stale. Only the other direction is a deployment problem.
        const liveCommit = stale[0][1];
        const direction = compareToLive(liveCommit);
        if (direction === 'checkout-behind') {
            checkoutBehind = true;
            console.log(`\n[stamp] YOUR CHECKOUT IS BEHIND — production is serving ${liveCommit},`);
            console.log(`        which is NEWER than ${shortHead}. Nothing is wrong with the deploy.`);
            console.log('        Run:  git pull origin main    then re-run this audit.');
            failed = true;
        } else if (direction === 'unknown') {
            stampUnknown = true;
            console.log(`\n[stamp] live reports ${liveCommit}, which this clone does not contain.`);
            console.log('        Cannot tell whether the deploy or the checkout is behind.');
            console.log('        Run:  git fetch origin main    then re-run this audit.');
            failed = true;
        } else {
            console.log('\n[stamp] STALE DEPLOY — these pages were deployed from an OLDER commit:');
            stale.forEach(([rel, c]) => console.log(`  ${rel}  live=${c}  want=${shortHead}`));
            failed = true;
        }
    } else {
        console.log(`\n[stamp] OK — ${stamps.size} stamped page(s) all report ${shortHead}`);
    }

    if (missing.length) {
        console.log('\n[missing] on main but NOT served:');
        missing.forEach((m) => console.log(`  ${m}`));
        failed = true;
    }

    if (drift.length) {
        console.log('\n[drift] served copy differs from ' + REF + ':');
        drift.forEach((d) => console.log(
            `  ${d.rel}\n      live ${d.live} (${d.liveBytes}b)   want ${d.want} (${d.wantBytes}b)`));
        failed = true;
    }

    // Unreachable is reported but never passes as OK: a check that cannot see
    // a file has not verified it, and silence there is the failure mode the
    // whole script exists to remove.
    if (unreachable.length) {
        console.log(`\n[unreachable] ${unreachable.length} file(s) could not be fetched:`);
        unreachable.slice(0, 10).forEach((u) => console.log(`  ${u.rel} — ${u.why}`));
        if (unreachable.length > 10) console.log(`  … and ${unreachable.length - 10} more`);
        failed = true;
    }

    const clean = files.length - drift.length - missing.length - unreachable.length;
    console.log(`\n[drift] ${clean}/${files.length} match ${REF}`);
    if (failed) {
        // Name the system that is actually behind. Saying "something on main
        // is not what is serving" when the operator's CLONE is the stale one
        // sends them to look at the deploy, which is fine.
        //
        // The 'unknown' stamp needs its own verdict, and used to fall through
        // to DRIFT. That contradicted the [stamp] block printed moments
        // earlier, which correctly says it CANNOT tell which side is behind:
        // an operator saw "Cannot tell whether the deploy or the checkout is
        // behind" and then, four lines later, "something on main is not what
        // is serving". The second sentence answers the question the first
        // just declined to answer, and answers it by accusing production.
        //
        // When the live commit is one the local clone has never seen, the listed
        // differences are not evidence of anything: the ref being compared
        // against may simply be older than what is deployed. Still a failure —
        // an audit that could not verify has not passed — but an inconclusive
        // one, with the fetch that would settle it.
        console.log(stampUnknown
            ? '[drift] INCONCLUSIVE — this clone does not contain the live commit, so the '
              + 'differences above may just be its age. git fetch origin main, then re-run.'
            : checkoutBehind && !drift.length && !missing.length && !unreachable.length
                ? '[drift] Your checkout is behind the deploy. Content matches; only the stamp differs. git pull.'
                : '[drift] DRIFT — something on main is not what is serving.');
        process.exit(1);
    }
    console.log('[drift] CLEAN — every checked asset on ' + REF + ' is live.');
}

// unstamp() is the one place a real difference could be normalised away, and
// stampedCommit() is what turns "a deploy ran" into "which commit is live".
// Exported so unit tests can pin both without fetching anything.
export { unstamp, stampedCommit, compareToLive };

// Only fetch when run as a script — importing must not hit the CDN.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((e) => { console.error('[drift] audit itself failed:', e); process.exit(2); });
}
