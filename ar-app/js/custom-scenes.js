// ============================================================================
// MARS-VET — Custom Scenes Loader
// ============================================================================
// Student-side access to teacher-authored AR scenes (Firestore collection
// `customScenes`): a downscaled workplace photo (JPEG data-URL embedded in
// the doc — the project has no Firebase Storage configured) plus numbered,
// role-gated observation hotspots placed in the hub's Scene Builder.
//
// Lookup contract (mirrors how built-in scenes resolve):
//   1. assets/scenes-spec.json by (specialisation, week)  — built-ins
//   2. customScenes by deterministic doc id               — custom-scenes.js
//        cs__<ownerUid>__<scenarioId>__<locationId>
//      The legacy global id `cs__<scenarioId>__<locationId>` is a READ-ONLY
//      fallback (see legacyDocIdFor): scenes published before owner-keying
//      keep resolving, and nothing writes one any more.
//   The Scene Builder also stamps subjectWeekKey '<subjectId>::w<week>' on
//   every doc, but no lookup queries it — resolution is by doc id only.
//
// The doc is rendered through the SAME renderSceneIllustration path as the
// built-in scenes (ar-hotspots.js accepts an inline scene object), so the
// student experience — numbered dots, tap-to-log observations, role
// visibility, "all observations complete → Next" — is code-identical.
//
// Doc shape (see hub.html Scene Builder + firestore.rules customScenes):
//   id, subjectId, scenarioId, locationId, week, subjectWeekKey,
//   title {en,el}, image (data-URL), imageW, imageH,
//   hotspots: [{ n, x, y,                 // percentages, centre-anchored
//                label {en,el},           // hotspot title
//                observation {en,el},     // observation prompt
//                roles: ['navigator',…]|null,  // null/empty = all roles
//                keyDetail {en,el}?, keyDetailRole?,  // role-exclusive
//                vocab?: 'term' }]
//   createdBy, createdAt, updatedAt
// ============================================================================

(function (global) {
    'use strict';

    var ALL_ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    var cache = new Map();   // cacheKey -> Promise<doc|null>

    function firestoreReady() {
        return typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length > 0;
    }

    // OWNER-KEYED, for the same reason customScenarios already is.
    //
    // scenarioId and locationId are shipped constants shared by every teacher,
    // so the old id `cs__<scenarioId>__<locationId>` was GLOBAL: two teachers
    // authoring a scene for the same built-in location resolved to one
    // document, and the Scene Builder writes it with a full .set(). One
    // teacher's publish silently replaced the other's — image, hotspots, role
    // gating and all — and their unpublish deleted it. The scenario doc saved
    // in the same function is owner-keyed (`${uid}__${baseId}`); only the scene
    // beside it was not. `createdBy` was stamped on the payload and never
    // enforced by anything.
    //
    // Legacy ids stay READABLE (see getForLocation) so scenes already
    // published keep rendering; nothing new is written under one.
    function docIdFor(scenarioId, locationId, ownerUid) {
        var base = 'cs__' + String(scenarioId) + '__' + String(locationId);
        return ownerUid ? ('cs__' + String(ownerUid) + '__' + String(scenarioId) +
            '__' + String(locationId)) : base;
    }

    /** The legacy global id, kept for reading scenes published before the fix. */
    function legacyDocIdFor(scenarioId, locationId) {
        return 'cs__' + String(scenarioId) + '__' + String(locationId);
    }

    /**
     * The teacher whose scenes the current client should see.
     *
     * In the hub that is the signed-in teacher. In the student app it is the
     * JOINED CLASS's teacher, read from the same link record app.js already
     * uses to scope customScenarios overlays — so a student only ever sees
     * their own teacher's scenes, and the built-ins stay pristine for
     * everyone else.
     */
    function resolveOwnerUid() {
        try {
            if (global.currentTeacher && global.currentTeacher.uid) return global.currentTeacher.uid;
        } catch (e) { /* not the hub */ }
        try {
            var link = JSON.parse(global.localStorage.getItem('marsvet-active-class-session') || 'null');
            if (link && link.teacherUid) return link.teacherUid;
        } catch (e) { /* no class link */ }
        return null;
    }

    /**
     * The scene of a scenario location, or null where there is none. Rejects
     * when it cannot be read, for a caller that must know the difference (the
     * printed set); every view asks getForLocation, below.
     *
     * The owner's scene first, then the pre-fix global id. The fallback
     * is what keeps already-published scenes rendering; it is deliberately
     * second, so once a teacher re-publishes, their own copy wins for their
     * own classes and can no longer be overwritten by anyone else.
     */
    function readForLocation(scenarioId, locationId, ownerUid) {
        if (!scenarioId || !locationId) return Promise.resolve(null);
        var owner = ownerUid || resolveOwnerUid();
        var key = 'loc:' + (owner || '-') + ':' + legacyDocIdFor(scenarioId, locationId);
        if (cache.has(key)) return cache.get(key);
        var col = function () { return firebase.firestore().collection('customScenes'); };
        var p = (function () {
            if (!firestoreReady()) return Promise.resolve(null);
            var first = owner
                ? col().doc(docIdFor(scenarioId, locationId, owner)).get()
                    .then(function (snap) { return snap.exists ? withId(snap) : null; })
                : Promise.resolve(null);
            return first.then(function (found) {
                if (found) return found;
                return col().doc(legacyDocIdFor(scenarioId, locationId)).get()
                    .then(function (snap) { return snap.exists ? withId(snap) : null; });
            });
        })().then(function (doc) {
            if ((!doc || !doc.image) && cache.get(key) === p) cache.delete(key);
            return doc;
        }, function (err) {
            if (cache.get(key) === p) cache.delete(key);
            throw err;
        });
        cache.set(key, p);
        return p;
    }

    /** The same, null on any miss or error: the view then shows the ready scene. */
    function getForLocation(scenarioId, locationId, ownerUid) {
        return readForLocation(scenarioId, locationId, ownerUid).catch(function (err) {
            console.warn('[CustomScenes] lookup failed:', err && err.message);
            return null;
        });
    }

    function withId(snap) {
        var data = snap.data() || {};
        data.id = snap.id;
        return onPicture(data);
    }

    // Width over height of the picture, or 0 when the scene does not say.
    function shapeOf(doc) {
        var shape = Number(doc && doc.imageW) / Number(doc && doc.imageH);
        return (shape > 0 && isFinite(shape)) ? shape : 0;
    }

    function percent(v) { return Math.round(Math.min(100, Math.max(0, v)) * 10) / 10; }

    /**
     * A point's x and y are percent of the PICTURE, and a scene that says so
     * carries `pointsOn: 'picture'`. Scenes saved before that hold percent of
     * the builder's 800 x 500 frame, in which the picture sits with bars beside
     * or above it: a point put on a gauge in a 4:3 photo stood up to 8 % beside
     * it in print, and one on an upright photo a quarter of the page. They are
     * turned into the same here, once, for everyone who reads a scene.
     */
    function onPicture(doc) {
        var shape = shapeOf(doc);
        if (!shape || doc.pointsOn === 'picture' || !Array.isArray(doc.hotspots)) return doc;
        var frame = 800 / 500, w = Math.min(1, shape / frame), h = Math.min(1, frame / shape);
        doc.hotspots = doc.hotspots.map(function (p) {
            return { ...p, x: percent(50 + (Number(p.x) - 50) / w), y: percent(50 + (Number(p.y) - 50) / h) };
        });
        doc.pointsOn = 'picture';
        return doc;
    }

    /**
     * Where the points stand in the AR view: percent of its 3:2 stage, which
     * shows the picture whole, in the middle and at the top (.scene-image).
     * Keyed by the runtime hotspot id. null when the picture's shape is not
     * known, and the story's own numbers stay.
     */
    function toStage(doc) {
        var shape = shapeOf(doc);
        if (!shape || !Array.isArray(doc.hotspots)) return null;
        var w = Math.min(1, shape / 1.5), h = Math.min(1, 1.5 / shape), points = {};
        doc.hotspots.forEach(function (p) {
            points[doc.id + '__h' + p.n] = { x: 50 + (Number(p.x) - 50) * w, y: Number(p.y) * h };
        });
        return points;
    }

    /**
     * Convert a customScenes doc into the inline scene object
     * renderSceneIllustration consumes (same fields a scenes-spec.json
     * entry carries: path, title, hotspots[{n,x,y,label}]), with the shape of
     * the picture, which the frame takes.
     */
    function toSpecScene(doc) {
        if (!doc || !doc.image) return null;
        return {
            id: doc.id,
            path: doc.image,
            shape: shapeOf(doc),
            title: doc.title || { en: '', el: '' },
            caption: doc.caption || null,
            hotspots: (doc.hotspots || []).map(function (h) {
                return {
                    n: h.n,
                    x: (typeof h.x === 'number') ? h.x + '%' : h.x,
                    y: (typeof h.y === 'number') ? h.y + '%' : h.y,
                    label: h.label || { en: '', el: '' }
                };
            })
        };
    }

    /**
     * Derive the location.content.hotspots[] array (built-in schema) from a
     * scene doc — the derived array is what the hub writes into the customScenarios doc
     * at publish so observation logging, role gating, and the writing-task
     * gate run through the exact code paths the built-ins use.
     */
    function toScenarioHotspots(doc) {
        if (!doc) return [];
        return (doc.hotspots || []).map(function (h) {
            var roles = (Array.isArray(h.roles) && h.roles.length) ? h.roles.slice() : ALL_ROLES.slice();
            return {
                id: doc.id + '__h' + h.n,
                label: h.label || { en: '', el: '' },
                observationPrompt: h.observation || { en: '', el: '' },
                sceneX: Number(h.x),
                sceneY: Number(h.y),
                visualStyle: 'warning',
                roleVisibility: roles,
                required: true,
                vocabularyLink: h.vocab || null,
                expectedDiagnosis: (h.keyDetail && (h.keyDetail.en || h.keyDetail.el)) ? h.keyDetail : null,
                reportFieldKey: null
            };
        });
    }

    // The four severity palettes the AR overlay engine ships (STATUS in
    // ar-overlay.js). The Scene Builder offers exactly the four so an authored
    // animation never references a colour the engine can't draw.
    var ANIM_STATUS = ['danger', 'info', 'beacon', 'success'];
    // The animation primitives safe for teacher authoring (position-relative,
    // reusable as-is per AR_SCENE_PLAYBOOK §5b). Walk-in-Cooler-specific
    // primitives (ice/timer/gasket/gauge) are intentionally excluded.
    var ANIM_TYPES = ['mark', 'thermal', 'electrical', 'leak', 'vibration', 'airflow'];

    /**
     * Build a runtime AR-overlay scene config from a customScenes doc, IF any
     * hotspot carries an animation (`hotspot.anim`). Returns null otherwise so
     * the caller leaves the scene as a plain photo + standard dots.
     *
     * The shape matches what the built-in js/ar-scenes/*.js files self-register
     * (targetImg + visuals map keyed by the runtime hotspot id), so the engine
     * renders authored animations through exactly the same path — see
     * AROverlay.registerScene.
     */
    function toEngineScene(doc) {
        if (!doc || !doc.scenarioId || !doc.locationId || !Array.isArray(doc.hotspots)) return null;
        var animated = doc.hotspots.filter(function (h) {
            return h && h.anim && h.anim.type && ANIM_TYPES.indexOf(h.anim.type) !== -1;
        });
        if (!animated.length) return null;

        // Coordinate space = the image's natural pixels, so the % anchors of the
        // scene (percent of the picture) map 1:1 onto it and stay aspect-true.
        var W = Number(doc.imageW) || 1000;
        var H = Number(doc.imageH) || 1000;
        // Default reticle/effect radius scales with the image (the engine's own
        // fallbacks are tuned for the 1200×800 built-in space).
        var defR = Math.max(28, Math.round(Math.min(W, H) * 0.08));

        var visuals = {};
        animated.forEach(function (h) {
            var a = h.anim || {};
            var status = ANIM_STATUS.indexOf(a.status) !== -1 ? a.status : 'danger';
            var mark = { r: defR };
            if (a.text && (a.text.en || a.text.el)) mark.text = a.text;  // bilingual {en,el}
            if (a.dir) mark.dir = a.dir;                                  // airflow/leak direction
            visuals[doc.id + '__h' + h.n] = {
                anim: a.type,
                status: status,
                order: Number(h.n) || 1,
                anchor: { x: (Number(h.x) || 50) / 100 * W, y: (Number(h.y) || 50) / 100 * H },
                ringOff: { x: 0, y: 0 },
                mark: mark
            };
        });

        return {
            scenarioId: doc.scenarioId,
            locationId: doc.locationId,
            targetImg: null,           // keep the teacher's photo
            coordinateSpace: { width: W, height: H },
            visuals: visuals
        };
    }

    // A class in either study arm uses the complete ready story.
    function usesReadyStories(lesson) {
        if (lesson?.readyOnly) return true;
        try {
            var stored = key => JSON.parse(global.localStorage.getItem(key) || 'null');
            if (!lesson && stored('marsvet-active-class-session')?.readyOnly) return true;
            var team = stored('marsvet-team');
            // The testing class's ready team has an arm, but is in no study
            // (AppState.usesReadyStories; a class pinned to one is readyOnly).
            if (team?.teamCode === 'MARS-1234') return false;
            if (/^(AR|PAPER)_/.test(stored('marsvet-condition')?.condition)) return true;
            return /^(AR|PAPER)_/.test(team?.condition || global.TeamManager?.getTeamById?.(team?.teamId)?.condition);
        } catch (e) { return false; }
    }

    function forStudent(custom, original) {
        if (usesReadyStories()) return original || null;
        return original?.decisionPoints ? global.MARSVET_DecisionText.withAnswers(custom, original) : custom;
    }

    function clearCache() { cache.clear(); }

    global.CustomScenes = {
        docIdFor: docIdFor,
        getForLocation: getForLocation,
        readForLocation: readForLocation,
        forStudent: forStudent,
        usesReadyStories: usesReadyStories,
        onPicture: onPicture,
        toStage: toStage,
        toSpecScene: toSpecScene,
        toScenarioHotspots: toScenarioHotspots,
        toEngineScene: toEngineScene,
        clearCache: clearCache,
        ANIM_STATUS: ANIM_STATUS,
        ANIM_TYPES: ANIM_TYPES,
        ALL_ROLES: ALL_ROLES
    };
})(typeof window !== 'undefined' ? window : this);
