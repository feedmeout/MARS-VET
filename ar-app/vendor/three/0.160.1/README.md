# three.js 0.160.1 (the parts the 3D test page and the stations' models use)

Self-hosted copy of three.js for the 3D test page, `test-3d-cooler.html`
(9 December 2026), which no student or teacher page links to, and for the
stations' 3D models in the camera view (`js/ar-models.js`, 10 December 2026).
The import maps of both pages point `three` and `three/addons/` here, and
MindAR's three.js build (`vendor/mindar/1.2.5/mindar-image-three.prod.js`)
imports both names.

- Package: `three@0.160.1` from the npm registry
  (`https://registry.npmjs.org/three/-/three-0.160.1.tgz`,
  integrity `sha512-Bgl2wPJypDOZ1stAxwfWAcJ0WQf7QzlptsxkjYiURPz+n5k4RBDLsq+6f9Y75TYxn6aHLcWz+JNmwTOXWrQTBQ==`).
- Files, copied byte for byte: `build/three.module.min.js` (kept here as
  `three.module.min.js`, since the repository ignores every `build/` folder),
  `examples/jsm/loaders/GLTFLoader.js` with the one file it imports
  (`examples/jsm/utils/BufferGeometryUtils.js`), and
  `examples/jsm/renderers/CSS3DRenderer.js`, which MindAR's three.js build imports,
  and `examples/jsm/libs/meshopt_decoder.module.js`, which unpacks the
  stations' meshopt-compressed models.
- Licence: MIT, in `LICENSE` beside this file (copied from the package).
- Pinned by `tests/unit/three-vendor.test.mjs`, which checks each file's SHA-384.
