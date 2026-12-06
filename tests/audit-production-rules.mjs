#!/usr/bin/env node
/**
 * Production rules audit — asks the LIVE database what an anonymous stranger
 * can read, and checks the answer against what firestore.rules says.
 *
 * WHY THE AUDIT EXISTS
 * --------------------
 * `npm run test:rules` runs several hundred test cases against the emulator
 * (recount: `grep -c '^test(' tests/firestore-rules/*.test.mjs`), loading the
 * rules file out of the repo. It proves the rules are RIGHT. It cannot prove
 * they are DEPLOYED — and the project has already shipped a six-hour window
 * where they were not: three security fixes sat green on `main` while
 * Firestore went on enforcing the previous rules, because the deploy workflow
 * is push-triggered, path-filtered, and had died at runner allocation.
 *
 * One of those fixes was `help-requests`. Its read rule had been
 * `allow read: if true`, so the free-text note a student types when they are
 * stuck — in a study with minors — was readable by any anonymous client with
 * the shipped web config. Everything a person would normally look at was
 * green the entire time.
 *
 * So the audit does not read the rules and reason about them. It fetches, as
 * an UNAUTHENTICATED client with no App Check token, one page of each
 * collection from the real project, and reports what actually came back.
 *
 * HOW THE EXPECTATION IS DERIVED
 * ------------------------------
 * From `firestore.rules` itself, not a hand-maintained list that would go
 * stale the first time someone added a collection: a collection is expected to
 * be publicly readable if and only if its read condition is literally `true`.
 * Every other condition — isTeacher(), isExistingAdmin(), an owner check, even
 * a bare `request.auth != null` — must deny a caller carrying no token.
 *
 * KNOWN-EXPOSED IS REPORTED EVERY RUN, NOT WAIVED
 * -----------------------------------------------
 * A collection open BY RULE that cannot be closed by rules would be listed in
 * KNOWN_EXPOSED. The list is empty: the three it held (pendingSubmissions,
 * teamDrafts, teamDecisions) are team-scoped now, against the teacher-written
 * roster on /teams.
 *
 * They are not waived into silence. They are printed as an exposure on every
 * run, with the decision that would close them — and if one of them ever comes
 * back DENIED, that is reported too, because it means the mitigation landed
 * and the known-open list is now lying about the state of the system.
 *
 * A successful anonymous read of the three is also the most direct evidence
 * available, without console access, that App Check enforcement is still OFF.
 *
 * WHEN APP CHECK IS ENFORCED FOR CLOUD FIRESTORE
 * ----------------------------------------------
 * The probes carry no App Check token, and that does not change: the audit
 * stands where a stranger stands, and it holds no debug token or other secret.
 * With enforcement on, App Check refuses such a request before the rules run,
 * so a denial no longer says anything about the rules. A collection the rules
 * make public then reads as "not checkable from outside", not as MISMATCH.
 *
 * What still means something:
 *   - a probe that comes back READABLE. Nothing should be readable without a
 *     token, so a readable collection the rules do not make public is still a
 *     LEAK and still fails the run.
 *   - the ruleset production has released. With Google credentials (the
 *     job's keyless sign-in, or gcloud's application-default sign-in on a
 *     computer), the audit reads it through the Firebase Rules API and
 *     compares it with this checkout's firestore.rules. That replaces the
 *     deploy check the denials can no longer give.
 *
 * The enforcement mode is read with the same credentials, through the App
 * Check API that scripts/app-check.mjs uses. Without credentials the audit
 * cannot tell, behaves as before and says so.
 *
 * Usage:
 *   node audit-production-rules.mjs
 *   FIREBASE_PROJECT_ID=ar-vet node audit-production-rules.mjs
 *
 * Never prints document CONTENT — only whether documents came back. The point
 * is to detect the exposure, not to widen it. Never prints a token either.
 */

import { execSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const PROJECT = process.env.FIREBASE_PROJECT_ID || 'ar-vet';
const HOST = 'https://firestore.googleapis.com/v1';

/**
 * Collections that rules cannot close, with the decision that would.
 * Reported as an exposure every run — never folded into a pass.
 */
// Empty since the team-scoped rules (onTeamRoster in firestore.rules): the
// three collections it listed — pendingSubmissions, teamDrafts, teamDecisions —
// were open on the premise that students are anonymous and cannot be bound to
// a team. Only e-mail and Google students are ever placed on a team, against a
// teacher-written roster, so the rules now check that roster and the three are
// closed. Anything added back here must say why it cannot be closed by rule.
const KNOWN_EXPOSED = new Map([]);

/** Strip // and /* *​/ comments so a rule quoted in prose is not read as a rule. */
function stripComments(src) {
    let out = '';
    let i = 0, inLine = false, inBlock = false, inStr = null;
    while (i < src.length) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') { inLine = false; out += c; } i++; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i += 2; continue; } i++; continue; }
        if (inStr) { out += c; if (c === inStr) inStr = null; i++; continue; }
        if (c === '/' && n === '/') { inLine = true; i += 2; continue; }
        if (c === '/' && n === '*') { inBlock = true; i += 2; continue; }
        if (c === '"' || c === "'") { inStr = c; out += c; i++; continue; }
        out += c; i++;
    }
    return out;
}

/** Top-level collections and whether their read rule is literally `true`. */
function intendedReadability(rulesSrc) {
    const src = stripComments(rulesSrc);
    const out = [];
    const header = /^ {4}match \/([A-Za-z0-9_-]+)\/\{[^}]*\} \{/gm;
    let m;
    while ((m = header.exec(src)) !== null) {
        const name = m[1];
        let depth = 1, i = m.index + m[0].length;
        for (; i < src.length && depth; i++) {
            if (src[i] === '{') depth++;
            else if (src[i] === '}') depth--;
        }
        const body = src.slice(m.index + m[0].length, i);
        const clauses = [...body.matchAll(/allow ([a-z, ]*):\s*if\s*([^;]+);/g)]
            .filter((c) => /\b(read|list|get)\b/.test(c[1]));
        if (!clauses.length) continue;
        // Public (LISTABLE by anyone) only if a `read` or `list` clause is
        // unconditionally true. The audit probes with a list, and a `get: if
        // true` alone (classLeaderboards: by id, for the signed-out paper
        // arm) is not a public list: production refusing that list is the
        // rules working, not drift.
        const isPublic = clauses.some((c) => c[2].trim() === 'true' &&
            c[1].split(',').some((v) => ['read', 'list'].includes(v.trim())));
        out.push({ name, isPublic, conditions: clauses.map((c) => c[2].trim().replace(/\s+/g, ' ')) });
    }
    return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The ONLY two error statuses that mean "the rules said no".
 *
 * Treating every error as `denied` is wrong: a run that trips Firestore's
 * rate limiter then reports ten public collections as MISMATCH — a throttle
 * read as a security posture. Anything that is not one
 * of the two is transient or unknown, and unknown must surface as
 * unverified rather than be scored either way.
 */
const DENIED_STATUSES = new Set(['PERMISSION_DENIED', 'UNAUTHENTICATED']);

async function probeOnce(collection) {
    const url = `${HOST}/projects/${PROJECT}/databases/(default)/documents/${collection}?pageSize=1`;
    let res;
    try {
        res = await fetch(url);
    } catch (e) {
        return { state: 'transient', why: String((e && e.message) || e) };
    }
    let body = null;
    try { body = await res.json(); } catch (e) { /* falls through to status */ }

    if (body && body.error) {
        const status = body.error.status || String(res.status);
        if (DENIED_STATUSES.has(status)) return { state: 'denied', status };
        return { state: 'transient', why: status };
    }
    if (body && Array.isArray(body.documents)) return { state: 'readable', docs: body.documents.length };
    // 200 with no `documents` key: readable, collection empty.
    if (res.ok) return { state: 'readable', docs: 0 };
    return { state: 'transient', why: `HTTP ${res.status}` };
}

async function probe(collection) {
    let last = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await sleep(500 * 2 ** attempt);
        last = await probeOnce(collection);
        if (last.state !== 'transient') return last;
    }
    return { state: 'unreachable', why: last ? last.why : 'unknown' };
}

// ---------------------------------------------------------------------------
// Google credentials — used ONLY for the two admin reads below (App Check mode
// and the released ruleset), never for the probes. Keyless only: the CI job's
// external_account file (scripts/ci-google-auth.sh) or gcloud's
// application-default sign-in. A service-account key file is refused.
// ---------------------------------------------------------------------------

const CLOUD_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';

/** Where gcloud keeps the application-default sign-in on this computer. */
function defaultAdcPath(env = process.env) {
    if (env.CLOUDSDK_CONFIG) return join(env.CLOUDSDK_CONFIG, 'application_default_credentials.json');
    if (process.platform === 'win32' && env.APPDATA) {
        return join(env.APPDATA, 'gcloud', 'application_default_credentials.json');
    }
    return join(homedir(), '.config', 'gcloud', 'application_default_credentials.json');
}

async function postJson(fetchImpl, url, body, headers = {}) {
    const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${new URL(url).host} answered HTTP ${res.status}`);
    return json;
}

/**
 * An access token from keyless credentials, or null when there are none.
 * Returns { token, via, quotaProject }. Throws when credentials exist but
 * cannot be used, so a broken sign-in is not mistaken for "no sign-in".
 */
async function googleAccessToken({ env = process.env, fetchImpl = fetch,
    readFile = (p) => readFileSync(p, 'utf8'), exists = existsSync } = {}) {
    const path = env.GOOGLE_APPLICATION_CREDENTIALS || defaultAdcPath(env);
    if (!exists(path)) return null;
    return tokenFor(JSON.parse(readFile(path)), fetchImpl);
}

async function tokenFor(cred, fetchImpl) {
    // `gcloud auth application-default login --impersonate-service-account`:
    // the person's own sign-in, exchanged for a short-lived token of the
    // service account. Keyless, like the CI path.
    if (cred.type === 'impersonated_service_account') {
        if (!cred.source_credentials || !cred.service_account_impersonation_url) {
            throw new Error('impersonated_service_account credentials are incomplete');
        }
        const source = await tokenFor(cred.source_credentials, fetchImpl);
        const sa = await postJson(fetchImpl, cred.service_account_impersonation_url,
            { scope: [CLOUD_SCOPE], delegates: cred.delegates || [] },
            { Authorization: `Bearer ${source.token}` });
        const who = cred.service_account_impersonation_url.split('/').pop().split(':')[0];
        return { token: sa.accessToken, via: `gcloud sign-in impersonating ${who}`, quotaProject: null };
    }

    if (cred.type === 'external_account') {
        const src = cred.credential_source || {};
        if (!src.url) throw new Error('external_account credentials without a credential_source.url are not supported');
        const subRes = await fetchImpl(src.url, { headers: src.headers || {} });
        if (!subRes.ok) throw new Error(`the OIDC token request answered HTTP ${subRes.status}`);
        const field = (src.format && src.format.subject_token_field_name) || 'value';
        const subjectToken = (await subRes.json())[field];
        if (!subjectToken) throw new Error('the OIDC token response had no token');
        const sts = await postJson(fetchImpl, cred.token_url || 'https://sts.googleapis.com/v1/token', {
            grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
            audience: cred.audience,
            scope: CLOUD_SCOPE,
            requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
            subjectTokenType: cred.subject_token_type,
            subjectToken,
        });
        if (!cred.service_account_impersonation_url) {
            return { token: sts.access_token, via: 'workload identity federation', quotaProject: null };
        }
        const sa = await postJson(fetchImpl, cred.service_account_impersonation_url,
            { scope: [CLOUD_SCOPE] }, { Authorization: `Bearer ${sts.access_token}` });
        const who = cred.service_account_impersonation_url.split('/').pop().split(':')[0];
        return { token: sa.accessToken, via: `workload identity federation as ${who}`, quotaProject: null };
    }

    if (cred.type === 'authorized_user') {
        const res = await fetchImpl('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'refresh_token',
                client_id: cred.client_id,
                client_secret: cred.client_secret,
                refresh_token: cred.refresh_token,
            }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.access_token) throw new Error(`the gcloud sign-in could not be refreshed (HTTP ${res.status}); run gcloud auth application-default login`);
        // User credentials need a project to bill the API call to.
        return { token: json.access_token, via: 'gcloud application-default sign-in', quotaProject: cred.quota_project_id || PROJECT };
    }

    throw new Error(`credentials of type "${cred.type}" are not used here; this project signs in without key files`);
}

async function getJson(fetchImpl, url, auth) {
    const headers = { Authorization: `Bearer ${auth.token}` };
    if (auth.quotaProject) headers['x-goog-user-project'] = auth.quotaProject;
    const res = await fetchImpl(url, { headers });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
        const e = new Error((json.error && json.error.status) || `HTTP ${res.status}`);
        e.httpStatus = res.status;
        throw e;
    }
    return json;
}

/** App Check enforcement mode for Cloud Firestore: OFF | UNENFORCED | ENFORCED. */
async function appCheckEnforcement(auth, { fetchImpl = fetch, project = PROJECT } = {}) {
    const svc = await getJson(fetchImpl,
        `https://firebaseappcheck.googleapis.com/v1/projects/${project}/services/firestore.googleapis.com`, auth);
    return svc.enforcementMode || 'OFF';
}

/** The firestore.rules source production has released. */
async function releasedRulesSource(auth, { fetchImpl = fetch, project = PROJECT } = {}) {
    const API = 'https://firebaserules.googleapis.com/v1';
    const release = await getJson(fetchImpl, `${API}/projects/${project}/releases/cloud.firestore`, auth);
    if (!release.rulesetName) throw new Error('the cloud.firestore release names no ruleset');
    const ruleset = await getJson(fetchImpl, `${API}/${release.rulesetName}`, auth);
    const files = (ruleset.source && ruleset.source.files) || [];
    if (files.length !== 1) throw new Error(`the released ruleset has ${files.length} files, expected 1`);
    return files[0].content;
}

/** Line endings and trailing spaces are not a difference in the rules. */
function sameRules(a, b) {
    const norm = (s) => String(s).replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').trim();
    return norm(a) === norm(b);
}

/**
 * Sort the probe results into what the run reports. Pure, so the decision
 * that turns a run red can be tested without the network.
 *
 * With App Check ENFORCED, a denial is App Check refusing a tokenless request,
 * not the rules, so it proves nothing either way: it is "not checkable from
 * outside". A READABLE answer still counts, because nothing should be.
 */
function classify(intended, results, { appCheckEnforced = false, knownExposed = KNOWN_EXPOSED } = {}) {
    const out = { leaks: [], overtight: [], exposed: [], staleWaiver: [], unreachable: [],
                  notCheckable: [], ok: 0 };
    for (const entry of intended) {
        const c = entry;
        const r = results.get(c.name);
        if (!r) continue;
        if (r.state === 'unreachable') { out.unreachable.push({ ...c, ...r }); continue; }
        const isOpen = r.state === 'readable';
        if (appCheckEnforced && !isOpen) {
            if (c.isPublic || knownExposed.has(c.name)) out.notCheckable.push({ ...c, ...r });
            else out.ok++;
            continue;
        }
        if (knownExposed.has(c.name)) {
            if (isOpen) out.exposed.push({ ...c, ...r });
            else out.staleWaiver.push({ ...c, ...r });
            continue;
        }
        if (isOpen && !c.isPublic) out.leaks.push({ ...c, ...r });
        else if (!isOpen && c.isPublic) out.overtight.push({ ...c, ...r });
        else out.ok++;
    }
    return out;
}

/** Read the enforcement mode, never throwing: { mode, auth, note }. */
async function readAppCheckState() {
    let auth;
    try { auth = await googleAccessToken(); }
    catch (e) { return { mode: null, auth: null, note: `Google sign-in failed — ${e.message}` }; }
    if (!auth) return { mode: null, auth: null, note: 'no Google credentials on this machine' };
    try { return { mode: await appCheckEnforcement(auth), auth, note: auth.via }; }
    catch (e) { return { mode: null, auth, note: `could not read the App Check mode (${e.message})` }; }
}

async function main() {
    // A CI checkout is shallow and pinned to a SHA, so `origin/main` often is
    // not a ref there. The label is context for a human reading the log; it
    // must never be the reason the audit does not run.
    let head = 'unknown';
    for (const ref of ['origin/main', 'HEAD']) {
        try {
            head = execSync(`git rev-parse --short ${ref}`, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
            break;
        } catch (e) { /* try the next one */ }
    }
    const rules = readFileSync(resolve(repo, 'firestore.rules'), 'utf8');
    const intended = intendedReadability(rules);

    console.log(`[prod-rules] project ${PROJECT}  vs  firestore.rules in this checkout (${head})`);
    console.log(`[prod-rules] ${intended.length} collections with a read rule\n`);
    if (intended.length < 30) {
        console.error(`[prod-rules] only ${intended.length} collections parsed — the audit is broken, not the rules.`);
        process.exit(2);
    }

    const appCheck = await readAppCheckState();
    const enforced = appCheck.mode === 'ENFORCED';
    console.log(`[prod-rules] App Check for Cloud Firestore: ${appCheck.mode || 'unknown'}  (${appCheck.note})\n`);

    // Serial and paced: the loop is one unauthenticated request per collection
    // with a read rule (the count is printed above; 48 at the time of writing)
    // at a production database, and running them flat out is what tripped
    // the rate limiter the classification refuses to misread.
    // Politeness costs seconds; a false security verdict costs more.
    const results = new Map();
    for (const c of intended) {
        await sleep(120);
        const r = await probe(c.name);
        results.set(c.name, r);
    }

    const { leaks, overtight, exposed, staleWaiver, unreachable, notCheckable, ok } =
        classify(intended, results, { appCheckEnforced: enforced });

    let failed = false;

    // With enforcement on, the denials cannot show which rules are live, so
    // ask the Rules API instead. Unverified is not a pass.
    if (enforced) {
        try {
            const live = await releasedRulesSource(appCheck.auth);
            if (sameRules(live, rules)) {
                console.log('RULESET — production has released exactly the firestore.rules in this checkout.\n');
            } else {
                console.log('RULESET DIFFERS — the ruleset production has released is not this firestore.rules.');
                console.log('  Production is running rules older or newer than this file.\n');
                failed = true;
            }
        } catch (e) {
            console.log(`RULESET UNVERIFIED — could not read the released ruleset (${e.message}).`);
            console.log('  With App Check enforced, that was the only check of what is deployed. Re-run.\n');
            failed = true;
        }
    }

    if (leaks.length) {
        console.log('LEAK — readable by an anonymous client, but the rules say otherwise:');
        leaks.forEach((l) => console.log(
            `  ${l.name}  (${l.docs} doc(s) returned)   rule: ${l.conditions.join(' | ')}`));
        console.log('  These rules are NOT the rules production is enforcing.\n');
        failed = true;
    }

    if (overtight.length) {
        console.log('MISMATCH — the rules make these public, production denies them:');
        overtight.forEach((o) => console.log(`  ${o.name}  (${o.status})`));
        console.log('  Production is running rules older or newer than this file.');
        if (!appCheck.mode) {
            console.log('  (The App Check mode could not be read. If enforcement is on for Cloud');
            console.log('  Firestore, these denials are App Check, not the rules: give the audit');
            console.log('  Google credentials so it can tell.)');
        }
        console.log('');
        failed = true;
    }

    if (notCheckable.length) {
        console.log('NOT CHECKABLE FROM OUTSIDE while App Check is enforced — public by rule, but a');
        console.log('request without an App Check token is refused before the rules run:');
        notCheckable.forEach((n) => console.log(`  ${n.name}  (${n.status})`));
        console.log('  Not a failure. The ruleset comparison above is what checks the deploy.\n');
    }

    if (staleWaiver.length) {
        console.log('STALE WAIVER — listed as known-exposed, but production denies them now:');
        staleWaiver.forEach((s) => console.log(`  ${s.name} — remove it from KNOWN_EXPOSED`));
        console.log('  The list is describing a system that no longer exists.\n');
        failed = true;
    }

    if (exposed.length) {
        console.log('OPEN BY RULE — closable only outside the rules file:');
        exposed.forEach((e) => console.log(`  ${e.name}  (${e.docs} doc(s) returned)\n      ${KNOWN_EXPOSED.get(e.name)}`));
        console.log('  A successful read here also means App Check enforcement is OFF:');
        console.log('  these requests carried no App Check token and were served anyway.\n');
    }

    if (unreachable.length) {
        console.log(`UNREACHABLE — ${unreachable.length} collection(s) could not be probed:`);
        unreachable.forEach((u) => console.log(`  ${u.name} — ${u.why}`));
        console.log('  Not verified is not the same as verified. Re-run.\n');
        failed = true;
    }

    console.log(`[prod-rules] ${ok}/${intended.length} collections enforce what the rules file says`);
    if (notCheckable.length) console.log(`[prod-rules] ${notCheckable.length} not checkable from outside while App Check is enforced`);
    if (exposed.length) console.log(`[prod-rules] ${exposed.length} open by rule (see above — not a pass, not a regression)`);
    if (failed) { console.log('[prod-rules] FAILED'); process.exit(1); }
    console.log(enforced
        ? '[prod-rules] OK — nothing is readable without an App Check token, and production runs the rules in this repo.'
        : '[prod-rules] OK — production enforces the rules in this repo.');
}

// The rules PARSER is the part that can fail silently: a header regex that
// stops matching reports "0 collections" and, before the floor check below,
// would have called that a pass. It and the classification are exported so
// unit tests can pin them without touching the network.
export { stripComments, intendedReadability, classify, googleAccessToken,
    appCheckEnforcement, releasedRulesSource, sameRules, defaultAdcPath };

// Only probe production when run as a script — importing the module must never
// fire a request per collection at the live database.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((e) => { console.error('[prod-rules] audit itself failed:', e); process.exit(2); });
}
