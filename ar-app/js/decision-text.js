/**
 * MARS-VET — shared resolution of a decision point's prompt text.
 * ---------------------------------------------------------------------------
 *
 * WHY THE RESOLVER IS A FILE. Two surfaces have to turn the same authored
 * object into the same sentence, and they must never disagree:
 *
 *   - js/decision-system.js  buildQuestionText()  — the AR arm, on screen
 *   - hub.html               the printed classroom kit — the PAPER arm
 *
 * They run on different pages and never coexist, so nothing stopped them
 * drifting — and they did drift, in the direction that matters most.
 *
 * ---------------------------------------------------------------------------
 * THE SCHEMAS, AND WHAT THE DRIFT COST
 *
 * decisionPoints are authored four different ways across the catalogue:
 *
 *     { question: {...} }                       week 0 training
 *     { prompt:   {...} }                       weeks 1-2
 *     { title: {...}, description: {...} }      weeks 3, 5, 6 (hvac)
 *     { title: {...}, situation:   {...} }      weeks 4-6
 *
 * The AR arm handled all four. The printed kit resolved only the first two:
 *
 *     const q = tl(dp.prompt || dp.question);
 *     if (!q) return '';                        // <- silently prints nothing
 *
 * Counted over the authored catalogue: 35 decision points, of which 23 have
 * neither `prompt` nor `question`. Every single decision point in weeks 3-6,
 * in BOTH subjects — hvac 03/04/05/06 and tourism 03/04/05/06 — was dropped
 * from the paper kit without a trace. Weeks 0-2 printed fine, which is
 * precisely why it was easy to miss: the early lessons a teacher checks first
 * are the ones that work.
 *
 * That is not a print bug, it is a confound. Medium (AR vs PAPER) is one of
 * the study's two independent variables, and for two thirds of the course the
 * AR arm was making three scored decisions per scenario that the paper arm was
 * never shown. Any medium effect measured over weeks 3-6 would have been
 * partly the confound.
 *
 * ---------------------------------------------------------------------------
 * THE RULE
 *
 * A full `question`/`prompt` is used as authored. Otherwise the short `title`
 * is paired with its `situation`/`description` body, so the reader gets both
 * the label and the context — joined per language, never across languages.
 */
(function (root) {
    'use strict';

    /** Join two localized strings per language. Missing sides fall back to en. */
    function joinI18n(a, b, sep) {
        if (!a) return b || { en: '' };
        if (!b) return a;
        var langs = {};
        Object.keys(a).forEach(function (l) { langs[l] = true; });
        Object.keys(b).forEach(function (l) { langs[l] = true; });
        var out = {};
        Object.keys(langs).forEach(function (l) {
            var av = a[l] || a.en || '';
            var bv = b[l] || b.en || '';
            out[l] = [av, bv].filter(Boolean).join(sep);
        });
        return out;
    }

    /**
     * Resolve a decision point's prompt across every authored schema.
     * Returns a localized object ({ en, el }); never null, so callers can
     * hand it straight to their own translator.
     */
    function build(dp) {
        if (!dp) return { en: '', el: '' };
        if (dp.question) return dp.question;
        if (dp.prompt) return dp.prompt;
        var body = dp.situation || dp.description;
        if (dp.title && body) return joinI18n(dp.title, body, ' — ');
        return dp.title || body || { en: '', el: '' };
    }

    function rightId(dp) {
        if (typeof dp.correctAnswer === 'string') return dp.correctAnswer;
        var best = (dp.options || []).find(function (opt) { return opt.isOptimal === true; });
        return best ? best.id : null;
    }

    function feedback(dp, opt) {
        return (dp.feedbackByOptionId || {})[opt.id] || opt.consequence || opt.consequences || {};
    }

    // Plain text for the teacher's preview and the live answer sheet.
    function answerKey(dp, lang, correct, discussion) {
        function text(v) {
            return typeof v === 'string' ? v : (v && (v[lang] || v.en || v.el)) || '';
        }
        var key = rightId(dp);
        var lines = [text(build(dp)) + (key ? '' : '\n' + discussion)];
        (dp.options || []).forEach(function (opt, i) {
            var label = String.fromCharCode(65 + i) + '. ' + text(opt.text || opt.label || opt);
            if (key && key === opt.id) label += '  ✓ ' + correct;
            lines.push(label + '\n' + text(feedback(dp, opt)));
        });
        return lines.join('\n\n');
    }

    // Older copies can lack a key or a comment. Match by id, never by position.
    function withAnswers(copy, ready) {
        if (!copy || !ready || copy === ready || !ready.decisionPoints) return copy;
        var points = copy.decisionPoints || copy.collaboration?.decisionPoints || ready.decisionPoints;
        return { ...copy, decisionPoints: points.map(function (dp) {
            var base = ready.decisionPoints.find(function (q) { return q.id && q.id === dp.id; });
            if (!base || !Array.isArray(dp.options)) return dp;
            var merged = { ...dp, feedbackByOptionId: { ...dp.feedbackByOptionId } };
            var key = rightId(base);
            if (!rightId(dp) && key && dp.options.some(function (o) { return o.id === key; })) {
                merged.correctAnswer = key;
            }
            dp.options.forEach(function (opt) {
                var old = base.feedbackByOptionId?.[opt.id];
                if (old) merged.feedbackByOptionId[opt.id] = { ...old, ...merged.feedbackByOptionId[opt.id] };
            });
            return merged;
        }) };
    }

    root.MARSVET_DecisionText = { build: build, joinI18n: joinI18n, rightId: rightId, feedback: feedback, answerKey: answerKey, withAnswers: withAnswers };
}(typeof window !== 'undefined' ? window : globalThis));
