# Firebase JS SDK (compat builds)

Self-hosted copy of the Firebase JS SDK's compat browser builds, which every
page that uses Firebase loads by `<script>` tag (the namespaced `firebase.*`
API). The site serves them from its own origin, so a school network that
blocks or stalls Google's CDN no longer stops the pages from starting.

- Package: `firebase@12.14.0` from the npm registry, the exact version
  `tests/package.json` pins (its registry integrity is in
  `12.14.0/manifest.json`).
- Files: the package's own CDN builds `firebase-app-compat.js`,
  `firebase-app-check-compat.js`, `firebase-auth-compat.js`,
  `firebase-firestore-compat.js` and `firebase-storage-compat.js` (Storage is
  loaded on demand by `firebase-config.js`), copied byte for byte. They are
  the same bytes as `https://www.gstatic.com/firebasejs/12.14.0/` (checked
  with `node scripts/vendor-firebase.mjs --check-gstatic`). Source maps are
  not included.
- `12.14.0/manifest.json` holds each file's SHA-384, the value of the
  `integrity` attribute on every tag. `tests/unit/firebase-sdk-vendored.test.mjs`
  checks the files against it, and every page's tags and `firebase-config.js`
  against the files.
- Licence: Apache-2.0 (with the BSD-3-Clause protobuf licence), in `LICENSE`
  beside this file, from the firebase-js-sdk repository at `firebase@12.14.0`.
- Served with a one-year immutable cache header (`firebase.json`), so each
  version lives in its own folder and a folder's files never change.

## Why 12.14.0, and not later

12.14.0 is the last 12.x release whose builds all parse as ES2020. From 12.15.0
the Firestore build carries a regular-expression engine written with public
static class fields (ES2022), and later releases add BigInt literals; Safari
before 14.1 and iOS before 14.5 cannot parse that file at all, so Firestore
would be missing on devices the app supports today (its own code needs only
Safari 13.1 / iOS 13.4). `tests/unit/firebase-sdk-vendored.test.mjs` parses
every vendored build as ES2020 and refuses BigInt, so a later version fails
there until the supported browsers are raised on purpose.

To upgrade, follow the steps at the top of `scripts/vendor-firebase.mjs`, and
check the browser floor first.
