# Firebase App Check rollout

App Check attests that requests come from the app (a real browser running our
code), not from a script hitting Firestore with the public web config. That
matters for the ingest collections that must accept anonymous writes
(`events`, `sessions`, `conditions`, the survey collections,
`writingSubmissions`, `pendingSubmissions`), where rules alone cannot tell a
student's browser from a bot. App Check verifies the app instance, not the
user, so it works alongside anonymous student sign-in.

## 2026-11-19: the key is restored (step 2), enforcement still off

The reCAPTCHA secret was pasted again in Firebase Console → App Check, and a
real browser on the live origin then got a token on the first attempt
(`TOKEN: yes`, 940 ms; the probe described under "a probe that needs no
deploy" below). `APP_CHECK_SITE_KEY` carries the registered key again, with the
same value kept beside it as `APP_CHECK_SITE_KEY_PARKED`, so parking it again is
one line.

Step 1 below is done: after #994 deployed, `getToken(true)` in a real browser
on the live `/student-login.html` printed `TOKEN: yes`, and the page logged
`[AppCheck] activated.` (19 November). The key stays.

Next, in order:

1. **Within a day of the deploy (done 19 November):** run the probe against the DEPLOYED site from
   a real browser (open `/student-login.html`, then in the console
   `await firebase.appCheck().getToken(true)`), or
   `node scripts/appcheck-traffic.mjs`. A data-centre headless browser can be
   refused for a low score, so a real browser decides. `TOKEN: yes`: keep it.
   `TOKEN: NO`: set `APP_CHECK_SITE_KEY` back to `''` the same day, for the
   reason in the history below.
2. **For a week:** Console → App Check → Firestore metrics. Verified requests
   should approach 100% on every surface; find any "Unverified" source first.
3. **Then:** `node scripts/app-check.mjs --set ENFORCED` (step 5 below). Until
   then, any script with the public web config can still use the database
   exactly as the app does.

## History: rolled back on 2026-07-27

**`APP_CHECK_SITE_KEY` is back to `''`.** The registered key is parked one line
above it in `firebase-config.js` as `APP_CHECK_SITE_KEY_PARKED`, so restoring it
is moving one value one line down.

**Why.** With the key live, the token exchange returns **403** and the reCAPTCHA
console reports **0 total requests**. Site key, type (v3) and authorised domains
are all confirmed correct; the remaining suspect is the **secret** key stored in
Firebase App Check not matching the key pair — neither console displays it for
comparison, so it needs re-pasting.

**Why that could not just be left running.** An activated key that cannot mint a
token is pure cost:

- **It protects nothing.** Enforcement is off, so a token nothing checks defends
  nothing.
- **It slows every request.** `activate()` runs with
  `isTokenAutoRefreshEnabled = true`, so the SDK keeps retrying a call that
  cannot succeed, and every Firestore request waits on a 403 before proceeding
  untokenised.

That second point surfaced as a user report the same day the key went live —
the hub loading with *"insane lag"*, on a build whose server response is 0.68 s
and whose scripts parse in ~0.6 s locally. The lag was the waiting, not the page.

**The one condition that keeps it restored.** Not a judgement call, a command:

```
node scripts/appcheck-traffic.mjs        # must print  TOKEN: yes
```

The probe cannot pass while the key is parked: it only runs against the two
hosts the key is registered for (`ar-vet.web.app`, `ar-vet.firebaseapp.com`),
and its in-page check returns `APP_CHECK_SITE_KEY is empty` before asking for
a token when the deployed page carries no key. So the restore is a short
round-trip, not a gate you clear first:

1. Re-paste the reCAPTCHA **secret** in Firebase Console → App Check (the
   suspect above).
2. Move `APP_CHECK_SITE_KEY_PARKED` into `APP_CHECK_SITE_KEY`, with
   enforcement still **off**, and deploy.
3. Run the probe against the deployed site. `TOKEN: yes` — keep it and
   continue from step 4 below. `TOKEN: NO` — the exchange is still broken;
   park the key again in the same sitting, because until then every Firestore
   request pays the 403 wait described above.

**Do not enable enforcement in the same change** — that is still a separate,
later step, and `--set ENFORCED` refuses while the deployed key is empty, so
it is now structurally blocked as well as inadvisable.

Three tests assert the inert state (`app-check.test.mjs`,
`app-check-readiness.test.mjs`, `app-check-enforcement-guard.test.mjs`), so
re-enabling means coming back here and saying why — the same checkpoint that
fired when the key was first set.

### 2026-11-19: still 403, and a probe that needs no deploy

The exchange still answers **403** (`exchangeRecaptchaV3Token`). Checked without
deploying anything: on the live origin, with the key still parked, activating
App Check from the page and asking for one token
(`firebase.appCheck().activate(window.APP_CHECK_SITE_KEY_PARKED, false)` then
`getToken(true)` in the browser console of `/student-login.html`). It writes
nothing, and a refusal throttles retries in that tab only, so reload before
trying again. A headless browser from a data centre can be refused for a low
reCAPTCHA score where a real one would pass, so the decisive run is from a real
browser on a school or home network.

Next, in order: re-paste the secret (step 1 above), run that probe from a real
browser, and restore the key (step 2) only on `TOKEN: yes`.

## Where the rollout has got to

| | Step | State |
|---|---|---|
| 1 | reCAPTCHA v3 key pair created, `ar-vet.web.app` + `ar-vet.firebaseapp.com` allowed | **done** |
| 2 | `APP_CHECK_SITE_KEY` set | **done** again on 2026-11-19 (rolled back 2026-07-27, see the history above); confirm on the deployed site |
| 3 | App Check SDK loaded synchronously on all ten Firebase pages | **done** |
| 3b | Local hosts skip activation unless a debug token is set | **done** — see below |
| 4 | Console metrics show verified ≈ 100% on every surface | **next**: watch for a week after the deploy |
| 5 | `node scripts/app-check.mjs --set ENFORCED` | not yet: after step 4. The pre-flight reads the DEPLOYED key, so it refuses until this change is live |

`--set ENFORCED` refuses until the site key is live, so step 5 cannot jump the
queue by accident. Step 4 is the one that needs judgement rather than a command:
if any surface sits below ~100%, find out which before enforcing.

`ar-vet.firebaseapp.com` is in the allowed domains as well as `ar-vet.web.app`
because it is the project's `authDomain` — the sign-in redirect runs there, and
a key without it would fail on login specifically.

## Current wiring

`firebase-config.js` defines `window.MARSVET_initAppCheck()`. Pages start
Firebase through `MV.fb.ensure` (`js/fb/fb-init.js`), which calls it right
after it makes the app or finds it there (student app, AR viewer, hub,
dashboard, login pages, analytics), unless the caller passes
`appCheck: false`. With no site key set the function returns
immediately and the app behaves as before. Enforcement is a separate toggle
in the Firebase Console; until you flip it, App Check only reports metrics.

The bootstrap can be called from `<head>`. The reCAPTCHA v3 provider appends a
hidden `<div>` to `document.body` inside `activate()`, so a call made before
the parser reaches `<body>` waits for it: a `MutationObserver` on `<html>`
activates App Check as soon as `<body>` exists, with `DOMContentLoaded` as the
fallback. A Firestore request made before then goes out without a token.
Activating with no body throws half way: App Check stays registered for the
page, reCAPTCHA never loads, and `getToken()` never settles. A second
`activate()` returns that same instance without an error, so the bootstrap
does not retry a failed one; a reload starts it again.

Warning: do not enable Console enforcement until the App Check metrics show
close to 100% verified requests across every surface. Enforcing while any
surface lacks a valid token makes Firestore reject those requests, which can
take the whole app down. Roll out in the order below and watch metrics at
each step.

## Rollout steps

### 1. Create a reCAPTCHA v3 site key
- Firebase Console → **App Check** → **Apps** → select the Web app → **reCAPTCHA v3**.
- (Or create the key directly at the reCAPTCHA admin console and register the
  secret in Firebase.) Add `ar-vet.web.app` (and any custom domain) to the
  allowed domains.
- Copy the **site key** (public; safe to ship in client code).

### 2. Set the site key
Edit `ar-app/firebase-config.js`:
```js
window.APP_CHECK_SITE_KEY = '6Lxxxxxxxxxxxxxxxxxxxxxxxxxxxx'; // your reCAPTCHA v3 site key
```
Deploy. The bootstrap now activates App Check on every surface. Firestore is
**not** yet enforcing, so nothing can break — but the Console starts recording
verified vs. unverified requests.

### 3. (Recommended) Load the SDK synchronously for full coverage
The bootstrap lazy-loads `firebase-app-check-compat.js` if it isn't already on
the page. That's fine for monitoring, but a few of the very first requests on a
page can fire before the token is ready. For full enforcement, add the script
tag below **before** `firebase-config.js` on each page that loads the Firebase
SDK. All ten such pages already have it, served from the site with its
hash (the manifest is `ar-app/vendor/firebase/<version>/manifest.json`):
```html
<script src="vendor/firebase/12.19.0/firebase-app-check-compat.js" integrity="sha384-…"></script>
```
reCAPTCHA itself still comes from Google: App Check loads
`https://www.google.com/recaptcha/api.js`, which loads its release script from
`https://www.gstatic.com/recaptcha/`. Both are in the CSP's `script-src` in
`firebase.json`, and `www.gstatic.com` only under `/recaptcha/`.

### 4. Watch metrics — and make the traffic on demand

Console → **App Check** → each collection/product. Wait until **Verified
requests ≈ 100%** for Firestore. Investigate any "Unverified" sources first.

Metrics only populate when requests actually arrive, and waiting for a real
class means the first evidence that tokens work arrives at the same moment
thirty students need them to. So generate the traffic yourself:

```bash
node scripts/app-check.mjs --set UNENFORCED   # collect metrics, reject NOTHING
node scripts/appcheck-traffic.mjs             # produce attested traffic
node scripts/appcheck-traffic.mjs --requests 200 --headed   # more, and watch it
```

`UNENFORCED` is not the same switch as `ENFORCED` and is not a smaller version
of it. It records what *would* have been rejected **without rejecting it** —
the only way to find a surface minting no token before that surface is a
classroom full of people who cannot work.

**The generator writes nothing.** The study's subjects are minors, so
"fake traffic" must never become "fake data": a generator that seeded
plausible-looking rows into the research collections would corrupt the dataset
it exists to protect, and afterwards nothing could tell the seeded rows from
the real ones. It issues one call only — `.doc(id).get()` — against a sentinel
document id no writer produces, in `subjects`, which holds curriculum content
and nothing about a student. A `get` on a document that does not exist still
crosses the App Check front door, which is the only thing being measured.
`tests/unit/appcheck-traffic-readonly.test.mjs` asserts the absence of every
Firestore write verb in the script, so that property survives editing.

It must run from a machine that can reach `ar-vet.web.app` — the site key is
domain-bound, so the script refuses any other origin rather than reporting a
"no token" that says nothing about the app. Playwright must be installed:

```bash
cd tests && npm ci && npx playwright install chromium
```

Read the output before moving on. `TOKEN: yes` plus a non-zero `SENT` count is
the precondition for step 6; `TOKEN: NO` names the reason, and every one of
those reasons is a thing to fix rather than a thing to retry.

### 5. Local dev / CI / Playwright — debug tokens
reCAPTCHA can't run on `localhost` or in headless CI, because a v3 site key is
**domain-bound** and those hosts are not on the key.

`MARSVET_initAppCheck()` therefore SKIPS activation on `localhost`, `127.0.0.1`
and the other loopback names when no debug token is set, and logs why. Without
that skip the SDK logs a reCAPTCHA error on every page load, which is not
cosmetic: it turned the `e2e-smoke` "page loads without console errors" gate red
on three pages, Tests then failed on `main`, and the deploy workflow — gated on
`workflow_run.conclusion == 'success'` — SKIPPED. The commit that added the key
could not ship, and neither could anything behind it.

Production is unaffected: `ar-vet.web.app` is not in that list, and a test
asserts it never can be.

To attest from a local host anyway, use a **debug token** — they work
everywhere, and setting one overrides the skip:
- In a browser on `localhost`, the SDK logs a debug token to the console on
  first load. Register it under Console → App Check → **Manage debug tokens**.
- To inject one explicitly (e.g. CI), set before init:
  ```js
  window.APP_CHECK_DEBUG_TOKEN = '<token-from-console>';
  ```
  The bootstrap forwards it to `self.FIREBASE_APPCHECK_DEBUG_TOKEN` before
  `activate()`.

**The Playwright `e2e-smoke` job is already wired for debug tokens** — you only
need to provision the token, not touch any code:
1. Generate a debug token (load any app page on `localhost` once; copy the
   token the SDK logs), and register it under Console → App Check →
   **Manage debug tokens**.
2. Add it as a GitHub Actions repo secret named **`APP_CHECK_DEBUG_TOKEN`**
   (Settings → Secrets and variables → Actions).

`tests/fixtures.mjs` reads `process.env.APP_CHECK_DEBUG_TOKEN` and injects it
into every page (via `addInitScript`, before `firebase-config.js` runs); the
`e2e-smoke` workflow step passes the secret through. It is **inert until the
secret exists**, so e2e works today and will keep passing once you enable
enforcement. No further code change is required to make CI App-Check-ready.

### 6. Enable enforcement
Only once step 4 looks clean: Console → App Check → **Firestore → Enforce**.
You can roll back instantly by switching it back to "Monitor".

The post-deploy rules audit (`tests/audit-production-rules.mjs`, the "Verify
production enforces these rules" step) keeps working: it reads the enforcement
mode, reports public collections as not checkable from outside instead of
failing, and compares the released ruleset with `firestore.rules`.

**Or do it from a terminal**, which is what `scripts/app-check.mjs` is for. The
Firebase CLI has no App Check commands (checked against 13.35.1 — `apps:*` is
app *registration* only), but the REST API does.

```bash
export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json   # or: gcloud auth login
node scripts/app-check.mjs                    # status — read-only, safe to run any time
node scripts/app-check.mjs --set UNENFORCED   # step 3: metrics only, rejects nothing
node scripts/app-check.mjs --set ENFORCED     # step 6: only after step 4 is clean
node scripts/app-check.mjs --set OFF          # instant rollback
```

`--set ENFORCED` **refuses** unless the *deployed* `firebase-config.js` carries a
non-empty `APP_CHECK_SITE_KEY`. That check reads production, not the repo: a key
committed but not yet deployed mints nothing, and enforcing against that
deployment rejects every request from every student and teacher at once, with no
partial failure to notice first. `--force` overrides it and says so out loud.

`--set OFF` and `--set UNENFORCED` are never gated — the fastest recovery from a
bad enforce must not depend on the same check that is failing.

The account needs `firebaseappcheck.services.update` (in `roles/firebase.admin`).
The Hosting/rules deploy service account often has read but not write here; the
script names that specifically rather than printing a bare `PERMISSION_DENIED`.

## Files involved
- `ar-app/firebase-config.js` — `APP_CHECK_SITE_KEY`, `APP_CHECK_DEBUG_TOKEN`,
  and the `MARSVET_initAppCheck()` bootstrap.
- Call sites (through `MV.fb.ensure`): `js/fb/fb-init.js` is the one file
  that calls `MARSVET_initAppCheck()`, right after it makes the app or finds
  it there. The files that start Firebase with App Check (`appCheck: true`,
  or `'ifCreated'`, only when that call made the app) are: on `index.html`,
  `analytics/firebase-service.js` and `js/session-lock.js`; on `hub.html`,
  `js/pages/hub/boot.js`, `js/pages/hub/controller.js` and the service; on
  `teacher-dashboard/index.html`, `teacher-dashboard/dashboard.js`; on
  `analytics/teacher-dashboard.html`, `js/pages/analytics-dashboard/gate.js`
  and the service; on `teacher-login.html`, `js/pages/teacher-login/login.js`;
  on `student-login.html`, `js/pages/student-login/login.js`; on
  `scene-viewer.html`, `js/pages/scene-viewer/controller.js`,
  `js/ar-session-guard.js` and the service; on `paper-survey.html`,
  `js/pages/paper-survey/kiosk.js`; on `research-questionnaire.html`,
  `js/pages/research-questionnaire/questionnaire.js`; and
  `js/leaderboard-system.js` (×2, `'ifCreated'`) on `student-progress.html`,
  the hub and the analytics dashboard. `js/pages/index/login-gate.js`,
  `js/decision-system.js`, `js/recorder-seat.js` and the scene viewer's
  custom-scenario overlay pass `appCheck: false`; another file on each of
  their pages starts it. The pages' own code sits in `js/pages/<page>/`
  because the Content-Security-Policy refuses inline script. Regenerate the
  list, never hand-edit it:
  `grep -rlE "MV\.fb\.ensure\(\{ appCheck: (true|'ifCreated')" ar-app --include=*.js`
  (`tests/unit/appcheck-doc-accuracy.test.mjs` checks the two agree).

- `tests/unit/app-check.test.mjs` — proves the bootstrap stays a no-op until
  configured, and activates exactly once when it is. Called from `<head>`, it
  waits for `<body>`, and it does not retry a failed `activate()`.
- `tests/fixtures.mjs` + `.github/workflows/tests.yml` (`e2e-smoke` job) —
  inject the `APP_CHECK_DEBUG_TOKEN` repo secret into Playwright pages so e2e
  stays green once enforcement is on. Inert until the secret is set.
