# The object pool's 3D models

The models in this folder are drawn in the 3D view of the scenes teachers build
in the Scene Builder (js/scene-3d.js, with js/ar-models.js), after the student
taps "See in 3D". Each was made with Meshy (https://www.meshy.ai) on a paid
plan, with its Image to 3D service, from one object of the object pool
(assets/object-pool/marsvet-stem), drawn without its shadow, its glows and its
floating marks, in December 2026, then lightened for phones: simplified to
4,000 triangles, its colours baked onto a 512 px WebP texture and compressed
with meshopt. Eight of them (dolphin, drill, excavator, oil lamp, sea turtle,
telescope, toolbox, watering can) were turned half round, since Meshy made them
facing away from their drawing.

Under Meshy's terms for paid plans the models are private to the account that
made them, with no attribution licence attached; they belong to the project and
are covered by the repository's licence (LICENSE).

models.json lists, for each pool object that has a model (its pack and id), the
model's file, where the model stands in the object's own picture (x, y, width,
height, as fractions of the object file's viewBox) and how deep the model is per
unit of its width. Each file name carries a hash of its content, so a changed
model is a new file and the browser may keep every file for a year.
