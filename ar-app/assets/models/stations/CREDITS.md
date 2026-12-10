# The stations' 3D models

The models in this folder are drawn in the camera view's 3D room at every
station (js/ar-models.js, behind the models' switch in js/camera-ar-config.js).
Each was made with Meshy (https://www.meshy.ai) on a paid plan, with its Image to
3D service, from one object of a station card's own art
(images/scenes/*_target.svg), in December 2026, then lightened for phones:
simplified to a few thousand triangles, its colours baked onto a 256 or 512 px
WebP texture and compressed with meshopt.

Under Meshy's terms for paid plans the models are private to the account that
made them, with no attribution licence attached; they belong to the project and
are covered by the repository's licence (LICENSE). The five models of the 3D
test page (assets/models/cooler) were made on Meshy's free plan and keep their
own CC BY 4.0 credit.

models.json lists, for each station (its scenario and location) and each part
of its room that has a model, the model's file, the object's box on the card
(x, y, width, height, in the card art's units of 1200 by 800) and how far the
model reaches back from its front (the same units). Each file name carries a
hash of its content, so a changed model is a new file and the browser may keep
every file for a year.
