# MindAR 1.2.5 (image tracking only)

Self-hosted copy of the image-tracking build of MindAR, used by the
camera AR mode of `scene-viewer.html` (`js/camera-mode.js`). It is loaded with a
dynamic `import()` when a station starts the camera, so with the camera switch
off (`js/camera-ar-config.js`) no page of the student app loads it.

The three.js build of the same image tracking (`mindar-image-three.prod.js`)
serves only the 3D test page, `test-3d-cooler.html` (9 December 2026), which
no student or teacher page links to. It imports the same two chunks as the
image build, and three.js from `vendor/three/0.160.1` through the page's
import map.

- Package: `mind-ar@1.2.5` from the npm registry
  (`https://registry.npmjs.org/mind-ar/-/mind-ar-1.2.5.tgz`,
  integrity `sha512-YsbiNYaNbI/AMSXYfL+c/vJaFD/RB8uKtAOhmMyOkGZ0vBnEM8+KPh3ee8BH35ldtVudziJpv62qqV6dns/Evw==`).
- Files: `dist/mindar-image.prod.js`, `dist/mindar-image-three.prod.js` and the
  two chunks they import (`dist/controller-mGt1s8dJ.js`, `dist/ui-fBadYuor.js`),
  copied byte for byte. The face-tracking and A-Frame builds are not included.
- Licence: MIT, in `LICENSE` beside this file (copied from the package).
- Copied by `scripts/vendor-libs.mjs` from the version
  `scripts/vendor-libs/package.json` pins, with a `manifest.json` of each
  file's SHA-384 (the same bytes as jsDelivr's and unpkg's copies, checked with
  `--check-cdn`). Pinned by `tests/unit/vendor-libs.test.mjs`, which checks the
  files against the manifest, and by `tests/unit/camera-ar-vendor.test.mjs`,
  which checks each file's SHA-384.
- Served with a one-year immutable cache header (`firebase.json`): an upgrade
  is a new folder, never a changed file.

To upgrade, follow the steps at the top of `scripts/vendor-libs.mjs`: copy
the new version into its own folder with it, update the import path in
`js/camera-mode.js` and the hashes in `camera-ar-vendor.test.mjs`, and
recompile the station targets (`node scripts/compile-mind-targets.mjs`), since
a `.mind` file is tied to the compiler that wrote it.
