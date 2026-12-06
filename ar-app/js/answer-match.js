/**
 * MARS-VET — shared answer matching for authored fill-in blanks.
 * ---------------------------------------------------------------------------
 *
 * WHY THE MATCHER IS A FILE. Two graders decide whether a student's blank
 * is right, and they must never disagree:
 *
 *   - js/cases-framework.js  gradeAnswerBlank()  — the STUDENT's live grade
 *                                                  (loaded by index.html)
 *   - js/answer-key.js       gradeBlank()        — the TEACHER's mirror
 *                                                  (loaded by hub.html)
 *
 * They run on different pages and never coexist, which is exactly how they
 * came to hold byte-for-byte duplicate copies of the same matcher. A unit test
 * exists solely to assert the two agree across the whole authored corpus —
 * that test is the scar. One implementation removes the thing it guards.
 *
 * ---------------------------------------------------------------------------
 * THE MATCHING RULE, AND WHY IT IS NOT A PLAIN SUBSTRING
 *
 * Both copies previously accepted an alternative if it appeared ANYWHERE in
 * the student's text:  a.length >= 2 && value.indexOf(a) !== -1
 *
 * The authored catalogue contains 2769 accept alternatives; 341 of the
 * non-numeric ones are two to four characters long after normalisation
 * ("non-numeric" meaning not PURELY numeric — the /^\d+([.,:/]\d+)*$/ test
 * below — because only those keep their own digit-boundary rule; a mixed
 * entry such as "5th" or "1 km" takes the text rule and is counted). Short
 * entries are used two different ways:
 *
 *   STEMS, deliberately — "ζεστ" is meant to catch ζεστός/ζεστή/ζεστό, "νερ"
 *   νερό, "comm" commissioning, "spec" specification. Greek inflects heavily,
 *   so prefix matching is a real authoring tool, not an accident.
 *
 *   WHOLE WORDS AND ACRONYMS — "no", "id", "av", "hot", "spa", "vip", "mcb".
 *
 * A bare substring test cannot tell the two uses apart, so it graded wrong answers
 * correct. Measured against the real grader, before the rule change:
 *
 *     accept "no"  ->  "I know"        graded CORRECT
 *     accept "no"  ->  "nothing"       graded CORRECT
 *     accept "hot" ->  "a shot"        graded CORRECT
 *     accept "id"  ->  "he said"       graded CORRECT
 *     accept "av"  ->  "I have no idea" graded CORRECT
 *
 * That is not a cosmetic mis-grade. Blank correctness feeds the writing score,
 * which feeds the Greek grade, which is study data — so it silently inflated a
 * measure the research reports on, and did so unevenly across scenarios
 * depending on how short their authored alternatives happen to be.
 *
 * The rule below keeps stems working and stops the mid-word matches:
 *
 *   - Latin alternative of 3 characters or fewer -> must match a WHOLE WORD.
 *     Every such entry in the catalogue is a complete word or an acronym;
 *     none is a stem, because English does not need one that short.
 *   - Anything else -> must match at a WORD START. Prefix matching survives,
 *     in both scripts, which is what the stems rely on.
 *   - Purely numeric alternatives keep their existing digit-boundary rule, so
 *     "4" still does not match "45".
 *
 * Measured over the whole authored corpus when the rule landed:
 *   2505 alternatives still grade themselves correct  (0 regressions)
 *   2194 stem+suffix probes still match               (0 regressions)
 *   2454 of 2505 buried mid-word probes now correctly rejected
 *
 * KNOWN RESIDUAL, deliberately not addressed: negation. "not hot" still
 * matches an accept list containing "hot", because "hot" is a whole word
 * there. Detecting negation reliably across EN and EL is a different problem,
 * and a wrong guess would mark correct answers wrong — a worse failure than
 * the one being fixed.
 */
(function (global) {
    'use strict';

    /** Case/accent/whitespace-insensitive canonical form for matching. */
    function normalizeAnswerText(s) {
        return String(s == null ? '' : s)
            .toLowerCase()
            .normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/ς/g, 'σ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    /** First number in a value ("22 bar", "περίπου 3,5" → 3.5). */
    function firstNumber(s) {
        const m = String(s == null ? '' : s).match(/-?\d+(?:[.,]\d+)?/);
        return m ? parseFloat(m[0].replace(',', '.')) : null;
    }

    /** Every accept alternative, EN + EL — students may mix languages. */
    function acceptAlternatives(spec) {
        const acc = (spec && spec.accept) || {};
        return [].concat(acc.en || [], acc.el || []);
    }

    function escapeRe(s) {
        return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    // Greek and Coptic, plus Greek Extended. An alternative carrying any
    // Greek character is treated as inflectable, so prefix matching stays
    // available to it however short it is.
    const GREEK = /[Ͱ-Ͽἀ-῿]/;

    /**
     * Does one already-normalised alternative match an already-normalised
     * student value? See the rule in the file header.
     */
    function alternativeMatches(a, v) {
        if (!a || a.length < 1) return false;
        if (v === a) return true;
        if (/^\d+([.,:/]\d+)*$/.test(a)) {
            // Standalone-number boundaries: "4" must not match "45".
            // Checked BEFORE the two-character floor, because single-digit
            // alternatives are real and are safe — the digit boundaries above
            // already do the work the floor does for text.
            try {
                return new RegExp('(^|[^\\d])' + escapeRe(a) + '($|[^\\d])').test(v);
            } catch (e) {
                return v.indexOf(a) !== -1;
            }
        }
        // One-character text alternatives are too loose to match loosely; only
        // the exact-equality case above may accept them.
        if (a.length < 2) return false;
        const wholeWordOnly = !GREEK.test(a) && a.length <= 3;
        try {
            // \p{L}\p{N} rather than \w: \w is ASCII-only and would treat every
            // Greek letter as a boundary, making every Greek stem match
            // mid-word again — the exact bug, inverted.
            return new RegExp(
                '(^|[^\\p{L}\\p{N}])' + escapeRe(a) + (wholeWordOnly ? '($|[^\\p{L}\\p{N}])' : ''),
                'u'
            ).test(v);
        } catch (e) {
            // No Unicode property escapes (very old engine) — fall back to the
            // permissive behaviour rather than grading everyone wrong.
            return v.indexOf(a) !== -1;
        }
    }

    /**
     * Grade a blank whose spec is present.
     * Returns 'empty' | 'correct' | 'wrong', or null when the spec carries
     * none of num/range/accept — the caller decides what an unknown shape means.
     */
    function gradeAgainstSpec(spec, rawValue) {
        const v = normalizeAnswerText(rawValue);
        if (!v) return 'empty';
        if (spec && spec.num) {
            const n = firstNumber(v);
            const tol = typeof spec.num.tol === 'number' ? spec.num.tol : 0;
            return (n !== null && Math.abs(n - spec.num.value) <= tol) ? 'correct' : 'wrong';
        }
        if (spec && spec.range) {
            const n = firstNumber(v);
            return (n !== null && n >= spec.range.min && n <= spec.range.max) ? 'correct' : 'wrong';
        }
        if (spec && spec.accept) {
            const found = acceptAlternatives(spec)
                .some((alt) => alternativeMatches(normalizeAnswerText(alt), v));
            return found ? 'correct' : 'wrong';
        }
        return null;
    }

    /**
     * Does the student's text use any of the given key terms? Same boundary rule,
     * for the same reason: a term buried inside an unrelated word is not
     * evidence the student used it.
     */
    function mentionsAnyTerm(terms, normalizedValue) {
        return (terms || []).some(
            (t) => alternativeMatches(normalizeAnswerText(t), normalizedValue)
        );
    }

    global.MARSVET_AnswerMatch = {
        normalizeAnswerText,
        firstNumber,
        acceptAlternatives,
        alternativeMatches,
        gradeAgainstSpec,
        mentionsAnyTerm,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = global.MARSVET_AnswerMatch;
    }
})(typeof window !== 'undefined' ? window : globalThis);
