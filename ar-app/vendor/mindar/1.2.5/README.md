# MindAR 1.2.5 (image tracking only)

Self-hosted copy of the image-tracking build of MindAR, used only by the
camera AR mode of `scene-viewer.html` (`js/camera-mode.js`). It is loaded with a
dynamic `import()` when a station starts the camera, so with the camera switch
off (`js/camera-ar-config.js`) no page loads it.

- Package: `mind-ar@1.2.5` from the npm registry
  (`https://registry.npmjs.org/mind-ar/-/mind-ar-1.2.5.tgz`,
  integrity `sha512-YsbiNYaNbI/AMSXYfL+c/vJaFD/RB8uKtAOhmMyOkGZ0vBnEM8+KPh3ee8BH35ldtVudziJpv62qqV6dns/Evw==`).
- Files: `dist/mindar-image.prod.js` and the two chunks it imports
  (`dist/controller-mGt1s8dJ.js`, `dist/ui-fBadYuor.js`), copied byte for
  byte. The face-tracking, A-Frame and three.js builds are not included.
- Licence: MIT, in `LICENSE` beside this file (copied from the package).
- Pinned by `tests/unit/camera-ar-vendor.test.mjs`, which checks each file's
  SHA-384. To upgrade, copy the new version into its own folder, update the
  import path in `js/camera-mode.js` and the hashes in that test, and recompile
  the station targets (`node scripts/compile-mind-targets.mjs`), since a
  `.mind` file is tied to the compiler that wrote it.
