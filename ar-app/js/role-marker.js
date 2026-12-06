/**
 * MARS-VET — the "NAVIGATOR ONLY:" markers, and who is allowed to see them.
 * ---------------------------------------------------------------------------
 *
 * The authored roleExclusiveInfo strings open with a role-scoping heading:
 *
 *     NAVIGATOR ONLY: Your torn piece of the calibration report reads: …
 *     ΜΟΝΟ ΠΛΟΗΓΟΣ:   Το κομμάτι της αναφοράς σας γράφει: …
 *
 * Counted over the shipped catalogue: 272 of them across 224 authored strings,
 * four roles times two languages. 136 sit at the head of a string; the other
 * 136 are INTERIOR — several locations concatenate two role blocks, so a
 * second heading appears mid-text after a blank line.
 *
 * TWO RULES, ONE PER ARM, AND THE DIFFERENCE IS THE STUDY.
 *
 *   stripLeading()  ASYMMETRIC. The card already names the role in its header,
 *                   so the opening heading is redundant — but the material is
 *                   genuinely role-private and the interior headings separate
 *                   its parts. Take the first, leave the rest.
 *
 *   stripAll()      SYMMETRIC. Every card carries the UNION of all four roles'
 *                   evidence, because symmetry is the manipulation. A heading
 *                   that says NAVIGATOR ONLY on a card held by the Narrator
 *                   contradicts the sheet and re-imposes the very scoping the
 *                   arm is defined by removing.
 *
 * WHY A SEPARATE FILE. Four copies of the regex existed — app.js twice (the
 * asymmetric and symmetric panels), js/condition-system.js, and hub.html's
 * printed kit — and they had already drifted. The three in the app used the
 * global/multiline form for the symmetric case and the head-only form for the
 * asymmetric one, which is right. The printed kit used head-only for BOTH, so
 * paper SYMMETRIC teams read "NAVIGATOR ONLY:" on their own slips while AR
 * SYMMETRIC teams did not — a difference between the arms of a 2x2 introduced
 * by a missing regex flag. Same reasoning, and the same remedy, as
 * js/answer-match.js and js/decision-text.js.
 */
(function (root) {
    'use strict';

    // The role words are spelled out rather than matched loosely: an all-caps
    // run ending in a colon is a common enough shape in authored prose (form
    // headings, "WARNING:", "ODU-1 STATUS:") that a general pattern would eat
    // scenario content. Ordinary lowercase "only" is never touched.
    var MARKER = '((NAVIGATOR|NARRATOR|RECORDER|CRITIC)\\s+ONLY'
        + '|ΜΟΝΟ\\s+(ΠΛΟΗΓΟΣ|ΑΦΗΓΗΤΗΣ|ΚΑΤΑΓΡΑΦΕΑΣ|ΚΡΙΤΙΚΟΣ)):\\s*';

    // Leading punctuation or an emoji is allowed before the heading (some
    // strings open "🎤 NARRATOR ONLY:"), but not letters or digits — that is
    // what keeps the match to a heading rather than the middle of a sentence.
    var LEADING = new RegExp('^[^\\p{L}\\p{N}]*' + MARKER, 'iu');
    var ANYWHERE = new RegExp('^[^\\p{L}\\p{N}\\n]*' + MARKER, 'gimu');

    /** Drop the opening role heading only. */
    function stripLeading(text) {
        return String(text == null ? '' : text).replace(LEADING, '');
    }

    /** Drop every role heading, wherever it starts a line. */
    function stripAll(text) {
        return String(text == null ? '' : text).replace(ANYWHERE, '');
    }

    root.MARSVET_RoleMarker = {
        stripLeading: stripLeading,
        stripAll: stripAll,
        PATTERN: MARKER
    };
}(typeof window !== 'undefined' ? window : globalThis));
