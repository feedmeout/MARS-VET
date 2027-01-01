/**
 * MARS-VET — scenario shape normaliser.
 * ---------------------------------------------------------------------------
 *
 * Four locations in the shipped catalogue still use the ORIGINAL authoring
 * shape: hvac-refrigeration-05 (both stations) and hvac-refrigeration-06 (both
 * stations). They put vocabulary and role instructions at the LOCATION level
 * rather than under `content`, and they write `writingTask.prompt` instead of
 * `.instruction` and the hints of weeks 4-6 as `.promptQuestions`. A copy that
 * a teacher saved earlier may still hold `.lowScaffolding` / `.highScaffolding`
 * instead of `.scaffolding.{low,high}`.
 *
 * WHY A FILE AND NOT A METHOD. It lived on the app class, so only
 * index.html got the repair — and hub.html, which generates the PAPER arm's
 * printed station kit, does not load app.js. It reads the modern keys straight
 * off the catalogue and finds nothing, so a paper HVAC team in weeks 5 and 6
 * received a kit with no writing task, no scaffolding hints, no role task
 * steps and no vocabulary word bank. That is the last third of the
 * intervention, on one of the two independent variables: the AR arm got the
 * full material and the paper arm got a blank sheet, which is a manipulation
 * failure rather than a formatting bug.
 *
 * The same legacy shape is already special-cased in three other places
 * (condition-system.js twice, briefing-v2.js once). Those stay: they are
 * harmless defensive fallbacks, and removing them widens the blast radius for
 * no gain. What must not happen is a FIFTH inline copy — that drift is what
 * produced the defect in the first place.
 *
 * Idempotent by construction: every branch is `if (!modern && legacy)`, so
 * running it twice, or over an already-modern scenario, changes nothing.
 * Mutates in place and returns the same object, matching how app.js used it.
 */
(function (global) {
    'use strict';

    function normalizeScenarioShape(scenario) {

        if (!scenario || !Array.isArray(scenario.locations)) return scenario;
        scenario.locations.forEach(location => {
            const content = location.content = location.content || {};

            // Move location-level content fields into content.
            if (!content.vocabulary && location.vocabulary) {
                content.vocabulary = location.vocabulary;
            }
            if (!content.roleInstructions && location.roleSpecificInstructions) {
                content.roleInstructions = location.roleSpecificInstructions;
            }

            // Normalise writing task to canonical shape.
            const task = location.writingTask;
            if (task) {
                if (!task.type && task.genre) {
                    task.type = task.genre.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
                }
                if (!task.type) {
                    task.type = 'writing_task';
                }
                if (!task.instruction && task.prompt) {
                    task.instruction = task.prompt;
                }
                if (!task.scaffolding) {
                    const scaffolding = {};
                    if (task.lowScaffolding) scaffolding.low = task.lowScaffolding;
                    if (task.highScaffolding) scaffolding.high = task.highScaffolding;
                    if (Object.keys(scaffolding).length > 0) {
                        task.scaffolding = scaffolding;
                    }
                }
                // promptQuestions from legacy scaffolding blocks are not
                // otherwise surfaced by the renderer; adopt them as hints so
                // students still see them in the hints panel.
                ['low', 'high'].forEach(level => {
                    const sc = task.scaffolding && task.scaffolding[level];
                    if (sc && !sc.hints && Array.isArray(sc.promptQuestions)) {
                        sc.hints = sc.promptQuestions;
                    }
                });
            }
        });
        return scenario;

    }

    global.MARSVET_normalizeScenarioShape = normalizeScenarioShape;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = normalizeScenarioShape;
    }
})(typeof window !== 'undefined' ? window : globalThis);
