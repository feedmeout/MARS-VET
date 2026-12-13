# Lucide 0.469.0 (the UMD build)

Self-hosted copy of the Lucide icon set, which draws the icons of the teacher
attention queue in `hub.html` and `teacher-dashboard/index.html`. Both load it
by `<script>` tag with an `integrity` attribute; it defines the global
`lucide`.

- Package: `lucide@0.469.0` from the npm registry, the exact version
  `scripts/vendor-libs/package.json` pins (its registry integrity is in
  `manifest.json`).
- Files: `dist/umd/lucide.min.js`, kept here as `lucide.min.js` (the
  repository ignores every `dist/` folder), copied byte for byte. It is the same
  file jsDelivr and unpkg serve at `lucide@0.469.0/dist/umd/lucide.min.js`
  (checked with `node scripts/vendor-libs.mjs --check-cdn`), and the same bytes
  as the copy this replaced, `vendor/lucide.min.js`.
- `manifest.json` holds each file's SHA-384; the pages' tags carry the build's
  as `integrity`. `tests/unit/vendor-libs.test.mjs` checks the files against it
  and the tags against the files.
- Licence: ISC (portions from Feather, MIT), in `LICENSE` beside this file
  (copied from the package). ISC allows copying and redistribution as long as
  the notice ships with the code.
- Served with a one-year immutable cache header (`firebase.json`): an upgrade
  is a new folder, never a changed file.

To upgrade, follow the steps at the top of `scripts/vendor-libs.mjs`.
