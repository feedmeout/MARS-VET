# Chart.js 4.4.1 (the UMD build)

Self-hosted copy of Chart.js for the charts of the two teacher dashboards,
`teacher-dashboard/index.html` and `analytics/teacher-dashboard.html`, which
load it by `<script>` tag with an `integrity` attribute. It defines the global
`Chart`.

- Package: `chart.js@4.4.1` from the npm registry, the exact version
  `scripts/vendor-libs/package.json` pins (its registry integrity is in
  `manifest.json`).
- Files: `dist/chart.umd.js`, the package's minified UMD build, kept here as
  `chart.umd.js` (the repository ignores every `dist/` folder), copied byte for
  byte. It is the same file jsDelivr and unpkg serve at
  `chart.js@4.4.1/dist/chart.umd.js` (checked with
  `node scripts/vendor-libs.mjs --check-cdn`). The copy this replaced,
  `vendor/chart.umd.min.js`, was jsDelivr's generated `chart.umd.min.js`: this
  file with a comment of jsDelivr's put in front, the code unchanged.
- `manifest.json` holds each file's SHA-384; the dashboards' tags carry the
  build's as `integrity`. `tests/unit/vendor-libs.test.mjs` checks the files
  against it and the tags against the files.
- Licence: MIT, in `LICENSE.md` beside this file (copied from the package).
- Served with a one-year immutable cache header (`firebase.json`): an upgrade
  is a new folder, never a changed file.

To upgrade, follow the steps at the top of `scripts/vendor-libs.mjs`.
