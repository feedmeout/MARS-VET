# Getting started

How to install the test tooling, run the test suites and view the app on your
own computer without touching the live study.

Read the warning under "Running the app locally" before you open any page.

## Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| Node.js | 22 (the version CI uses) | Everything under `tests/` and `scripts/` |
| Java | 21 | The Firestore emulator (Firestore rules tests) |
| Python | 3 | A static file server for the browser tests |
| firebase-tools | 15.x | Starting emulators by hand and deploying. CI deploys with 15.35.0. |
| git | any recent | `scripts/bump-version.mjs` reads the current commit |

`npm run test:rules` uses the `firebase-tools` copy that `npm ci` installs in
`tests/node_modules`. That copy is older than the one used for deploys. See
[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

On Windows, set `core.autocrlf` to `false` or `input` before you clone. With
`autocrlf=true`, some unit tests fail because of CRLF line endings and path
separators. The Linux CI run is the reference.

## Install

```bash
cd tests
npm ci
```

Install the browser for the Playwright tests once:

```bash
cd tests
npm run test:e2e:install
```

There is no root `package.json`. Scripts that talk to Firebase need
`firebase-admin` installed on its own. See [DEPLOY.md](DEPLOY.md).

## Run the tests

Run these from `tests/` unless the table says otherwise.

| Suite | Command | Needs |
|---|---|---|
| Unit | `npm run test:unit` | Node only |
| Copy lint | `npm run test:copy` | Node only |
| Adversarial grading agreement | `npm run test:adversarial` | Node only |
| Scenario files up to date | `node scripts/build-scenarios.mjs --check` (from the repository root) | Node only |
| Firestore rules | `npm run test:rules` | Java 21. Starts its own emulator. |
| Browser (Playwright) | see below | A local server and a browser |

The first four suites gate every pull request. The rules and browser suites
run on a pull request only when it has the `full-ci` label, and on every push
to `main`.

## Running the app locally

Warning: the pages in `ar-app/` ship with the real Firebase configuration. If
you serve them as they are, they talk to the live project (`ar-vet`) and write
into the study's data.

There are two safe ways to run them.

1. Disable the API key in a copy of the app. The pages then run in their
   local-only mode with no backend traffic. CI does this, and the recipe
   below follows it.
2. Opt in to the Firestore and Auth emulators. This works only on pages served
   from `127.0.0.1` or `localhost`, and the pages then use the project
   `demo-ar-vet-px`. Set `window.MARSVET_USE_EMULATOR` before
   `firebase-config.js` runs, or set `sessionStorage['px-emulator']`. The
   emulator rig is described in [px/PX_RUNBOOK.md](px/PX_RUNBOOK.md) and
   [OPERATIONS.md](OPERATIONS.md).

If neither applies, assume the page talks to the live project.

### Serve a copy with the key disabled

Run these from the repository root. The steps stamp a version file, copy
`ar-app/` to a temporary folder, restore the stamped files in your checkout,
replace the Firebase `apiKey` in the copy with `YOUR_API_KEY`, check the
replacement and serve the copy on port 5050.

Bash (Git Bash, macOS, Linux):

```bash
ALLOW_STALE_DEPLOY=1 node scripts/bump-version.mjs
rm -rf /tmp/marsvet-site && cp -r ar-app /tmp/marsvet-site
node scripts/restore-stamps.mjs
sed -i 's/apiKey: "[^"]*"/apiKey: "YOUR_API_KEY"/' /tmp/marsvet-site/firebase-config.js
grep -q 'apiKey: "YOUR_API_KEY"' /tmp/marsvet-site/firebase-config.js || echo "key not replaced: do not continue"
cd /tmp/marsvet-site && python3 -m http.server 5050 --bind 127.0.0.1
```

PowerShell:

```powershell
$env:ALLOW_STALE_DEPLOY = '1'; node scripts/bump-version.mjs
$site = Join-Path $env:TEMP 'marsvet-site'
if (Test-Path $site) { Remove-Item -Recurse -Force $site }
Copy-Item -Recurse ar-app $site
node scripts/restore-stamps.mjs
$cfg = Join-Path $site 'firebase-config.js'
$text = [IO.File]::ReadAllText($cfg) -replace 'apiKey: "[^"]*"', 'apiKey: "YOUR_API_KEY"'
[IO.File]::WriteAllText($cfg, $text, (New-Object Text.UTF8Encoding($false)))
if (-not (Select-String -Path $cfg -Pattern 'apiKey: "YOUR_API_KEY"' -Quiet)) { Write-Warning 'key not replaced: do not continue' }
Set-Location $site; python -m http.server 5050 --bind 127.0.0.1
```

Leave the server running and open http://127.0.0.1:5050 in a browser. Make
sure the key check passed before you use the pages. If the config file ever
changes shape and the replacement stops matching, your test traffic would go to
the live project.

`ALLOW_STALE_DEPLOY=1` lets `bump-version.mjs` run on a checkout that is
behind `origin/main`. Here it only writes a local version file.

### Run the browser tests against the copy

Open a second terminal. From `tests/`:

Bash:

```bash
BASE_URL=http://127.0.0.1:5050 npx playwright test --project=chromium --workers=2
```

PowerShell:

```powershell
$env:BASE_URL = 'http://127.0.0.1:5050'; npx playwright test --project=chromium --workers=2
```

If `BASE_URL` is not set, `tests/playwright.config.mjs` uses
`http://127.0.0.1:5050`. It refuses any address that is not a local server
unless `E2E_ALLOW_LIVE=1` is also set, because the specs would write to the
real Firebase project. The full suite takes a long time. To run one spec, add its path,
for example `e2e/smoke.spec.mjs`.

After the specs, CI also runs `node audit-live-surfaces.mjs` with the same
`BASE_URL`.

## Scenario content

`ar-app/scenarios-data.js` is the only file to edit. The three files
`scenarios-shared.js`, `scenarios-hvac.js` and `scenarios-tourism.js` are
generated from it. After an edit, from the repository root:

```bash
node scripts/build-scenarios.mjs
```

CI runs the same script with `--check` and fails if the generated files are
out of date. For how to write a scenario, see
[architecture/10-i18n-content.md](architecture/10-i18n-content.md).

## Where to read next

- [ARCHITECTURE.md](ARCHITECTURE.md): the map of the system
- [OPERATIONS.md](OPERATIONS.md): the test rig and engineering conventions
- [architecture/09-testing-ops.md](architecture/09-testing-ops.md): the test layers, CI workflows and scripts
- [DEPLOY.md](DEPLOY.md): deployment, backups and administration scripts
- [../CONTRIBUTING.md](../CONTRIBUTING.md): working rules while the study is live
