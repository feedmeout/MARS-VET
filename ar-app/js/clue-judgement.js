/**
 * MARS-VET — a clue's judgement as the Inspection Loupe asks it, for paper.
 * ---------------------------------------------------------------------------
 *
 * The AR scene's finding card (scene-viewer.html, the Findings IIFE:
 * renderJudgment, pickCall, renderBuild) asks a student two things about each
 * clue they can see, and never shows the clue's expectedDiagnosis:
 *
 *   1. the judgement: the clue's observed and expected values, then a
 *      question with two calls. A wrong call shows that option's `why` and
 *      the student tries again; the right one opens step two.
 *   2. the Finding Builder: a finding sentence with its key word missing,
 *      the word's meaning as the clue, and three words. A wrong word shows
 *      its `why`; the right one completes the sentence, which is the finding
 *      the student carries to the report.
 *
 * The printed kit (hub.html, generateCaseMats) asks the same two things on
 * the team's sheets, with the answers printed upside down. This module reads
 * the content for it out of the scene configs (js/ar-scenes/*.js, which
 * self-register into window.AR_SCENES), so the paper and the card take every
 * string from the same place. The scene viewer keeps its own reading; this is the paper side's.
 *
 * Pure: no DOM, no network. The kit loads the configs (they register
 * themselves and call nothing else, so they need no ar-overlay.js) and this
 * module reads them.
 *
 * THE CARD'S RULES, AS READ IN scene-viewer.html, AND KEPT HERE
 *
 *   Order. The card shows the judgement's options and the cloze's words in
 *   js/option-order.js's fixed order for the clue (window.MarsOptionOrder),
 *   keyed by [scenarioId, locationId, clueId, part] joined by "|", part
 *   'call' for the judgement and 'cloze' for the words, since the configs
 *   list the right option first at nearly every clue. forClue orders both
 *   lists through it with the same keys (the kit loads it with the configs),
 *   so the paper prints the card's order; without it, the authored order.
 *   Each option carries its `ok`, so the answers are named by their text in
 *   any order.
 *
 *   The observed value. The card's "observed" line prints the config's
 *   `reading` when one is authored, else its `observed`
 *   (pick(m.reading) || pick(m.observed)). Most clues author both, worded
 *   differently, so `observed` below is the value the card shows, not the
 *   config's `observed` field as such.
 *
 *   The clue's name. The card calls a clue by its number and never by its
 *   label, "the answer the student is there to find" (ar-overlay.js ringName).
 *   So the kit prints the number, on the picture and at the question, and the
 *   label with the answers. placeOf gives the number and its place.
 *
 *   Language. A field is { en, el }; the card picks the language asked for,
 *   then English, then Greek (pick). So does forClue, with one rule on top:
 *   in Greek, what a student copies into the report stays in English, the
 *   report's language (REPORT_LANG). So the cloze's words, the sentence around the gap, the
 *   right word, the finished sentence and the term are English in every
 *   language; the question, its calls, every `why`, the word's meaning
 *   (gloss) and the observed and expected values are the instructions and
 *   help around them, and follow `lang`. One language per text: nothing is
 *   given in both.
 *
 * WHAT IT RETURNS
 *
 *   forClue(scenarioId, locId, hotspotId, lang[, scenes]) ->
 *     {
 *       observed, expected,             // the card's comparison line ('' when not authored)
 *       question,                       // the judgement's question ('' when the clue has none)
 *       options: [{ label, ok, why }],  // the calls, in the card's order; why is '' for the right one
 *       cloze: {                        // null when the clue has no Finding Builder
 *         pre, post, term,              // in REPORT_LANG
 *         gloss,                        // in `lang`
 *         words: [{ word, ok, why }],   // the card's order; word in REPORT_LANG, why in `lang`
 *         answer,                       // the right word
 *         sentence                      // pre + answer + post: the finding the card logs
 *       }
 *     }
 *   or null when the clue has neither a judgement nor a cloze: a teacher-made
 *   scene (Scene Builder scenes author neither), a clue with no visuals entry,
 *   or a scenario whose configs are not loaded. The kit then prints the clue's
 *   label and observation alone, as it always did for teacher-made scenes.
 *
 *   `locId` is the location's id or its index: each config registers under
 *   both. `scenes` defaults to window.AR_SCENES; tests pass their own.
 *
 *   placeOf(scenarioId, locId, hotspotId[, scenes]) -> { order, x, y }
 *   where the scene's ring for the clue stands on the station's picture
 *   (ar-overlay.js buildFaults: `anchor` moved by `ringOff`), in percent of
 *   the picture, and the rank its number comes from (`order`); null when the
 *   clue has no ring.
 *
 *   configSrc(scenarioId, locId) is the path of a built-in scene config, for
 *   the kit to load.
 */
(function (root) {
    'use strict';

    // The language of the report, which a Greek class writes in English too:
    // the cloze's words and sentence are picked in it (see "Language" above).
    var REPORT_LANG = 'en';

    function pick(v, lang) {
        if (!v) return '';
        if (typeof v === 'string') return v;
        return v[lang] || v.en || v.el || '';
    }

    function hasJudge(v) {
        var j = v && v.judge;
        return !!(j && j.q && Array.isArray(j.opts) && j.opts.length);
    }

    function hasNote(v) {
        var n = v && v.note;
        return !!(n && Array.isArray(n.options) && n.options.length);
    }

    function visualsFor(scenarioId, locId, hotspotId, scenes) {
        var all = scenes || root.AR_SCENES;
        var byScenario = all && all[scenarioId];
        var scene = byScenario && byScenario[locId];
        var vis = scene && scene.visuals;
        return (vis && Object.prototype.hasOwnProperty.call(vis, hotspotId)) ? vis[hotspotId] : null;
    }

    // The card's display order (js/option-order.js) when the page has it,
    // else the authored order. A result of another length is not an order.
    function ordered(list, scene, hotspotId, part) {
        var oo = root.MarsOptionOrder;
        if (!oo || typeof oo.apply !== 'function' || !scene) return list;
        var out = oo.apply(list, [scene.scenarioId, scene.locationId, hotspotId, part].join('|'));
        return (Array.isArray(out) && out.length === list.length) ? out : list;
    }

    function forClue(scenarioId, locId, hotspotId, lang, scenes) {
        var all = scenes || root.AR_SCENES;
        var scene = all && all[scenarioId] && all[scenarioId][locId];
        var v = visualsFor(scenarioId, locId, hotspotId, scenes);
        if (!v || !(hasJudge(v) || hasNote(v))) return null;
        var j = hasJudge(v) ? v.judge : null;
        var n = hasNote(v) ? v.note : null;
        var cloze = null;
        if (n) {
            var words = ordered(n.options.map(function (o) {
                var ok = !!(o && o.ok);
                return { word: pick(o && o.word, REPORT_LANG), ok: ok, why: ok ? '' : pick(o && o.why, lang) };
            }), scene, hotspotId, 'cloze');
            var right = words.filter(function (w) { return w.ok; })[0];
            var pre = pick(n.pre, REPORT_LANG), post = pick(n.post, REPORT_LANG);
            cloze = {
                pre: pre,
                post: post,
                gloss: pick(n.gloss, lang),
                term: pick(n.term, REPORT_LANG),
                words: words,
                answer: right ? right.word : '',
                sentence: right ? pre + right.word + post : ''
            };
        }
        return {
            observed: pick(v.reading, lang) || pick(v.observed, lang),
            expected: pick(v.expected, lang),
            question: j ? pick(j.q, lang) : '',
            options: j ? ordered(j.opts.map(function (o) {
                var ok = !!(o && o.ok);
                return { label: pick(o && o.label, lang), ok: ok, why: ok ? '' : pick(o && o.why, lang) };
            }), scene, hotspotId, 'call') : [],
            cloze: cloze
        };
    }

    function placeOf(scenarioId, locId, hotspotId, scenes) {
        var v = visualsFor(scenarioId, locId, hotspotId, scenes);
        if (!v || !v.anchor || !(v.order > 0)) return null;
        var space = (scenes || root.AR_SCENES)[scenarioId][locId].coordinateSpace || { width: 1200, height: 800 };
        var off = v.ringOff || { x: 0, y: 0 };
        return { order: v.order, x: (v.anchor.x + off.x) / space.width * 100, y: (v.anchor.y + off.y) / space.height * 100 };
    }

    function configSrc(scenarioId, locId) {
        return 'js/ar-scenes/' + encodeURIComponent(String(scenarioId)) + '_'
            + encodeURIComponent(String(locId)) + '.js';
    }

    var api = { forClue: forClue, placeOf: placeOf, configSrc: configSrc, pick: pick, REPORT_LANG: REPORT_LANG };
    root.MARSVET_ClueJudgement = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
}(typeof window !== 'undefined' ? window : globalThis));
