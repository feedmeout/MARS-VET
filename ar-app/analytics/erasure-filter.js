/**
 * erasure-filter.js — the single place that decides whether a Firestore doc
 * is mid-erasure and must be kept out of exports.
 *
 * The right-to-erasure processor works in two phases: MARK tags every matching
 * doc with `_erasurePending: true` and sets a grace deadline, and PURGE deletes
 * them once it expires (7 days). Between the two, the docs are still in
 * Firestore and every export helper issued a bare collection query — so an
 * export taken during the grace window shipped the rows of a participant who
 * had already withdrawn.
 *
 * ⚠ The erasure check MUST stay a post-fetch filter. The tempting one-liner —
 *
 *     query.where('_erasurePending', '!=', true)
 *
 * — is wrong in a way that is easy to miss and catastrophic in production: a
 * Firestore `!=` query matches only documents where the field EXISTS and
 * differs. Normal docs never carry `_erasurePending` at all, so that query
 * would silently return an empty export.
 *
 * It lives in its own file because two modules need it and neither can import
 * the other; the tests assert the predicate is written exactly once.
 */
(function (root) {
    'use strict';

    const MarsErasure = {
        /**
         * Is the document tagged for erasure?
         * Accepts a Firestore QueryDocumentSnapshot (uses .get()) or a plain
         * object, so callers can filter either before or after mapping.
         *
         * @param {object} doc - Snapshot or plain object
         * @returns {boolean} true when the doc is mid-erasure
         */
        isErasing(doc) {
            if (!doc) return false;
            const value = (typeof doc.get === 'function')
                ? doc.get('_erasurePending')
                : doc._erasurePending;
            // Strict === true: anything else (absent, false, null) is a normal
            // doc and must be exported.
            return value === true;
        },

        /**
         * Drop the docs that are mid-erasure.
         *
         * @param {Array} docs - Snapshot docs or plain objects
         * @returns {Array} the docs that may be exported
         */
        keep(docs) {
            if (!Array.isArray(docs)) return [];
            return docs.filter((d) => !MarsErasure.isErasing(d));
        },

        /**
         * The query for the tagged docs alone, for a caller that keeps a copy
         * of what it read and asks which of its docs were tagged since. It
         * finds docs to leave out; it never stands in for keep().
         *
         * @param {object} query - Firestore query or collection
         * @returns {object} the query for the docs that are mid-erasure
         */
        tagged(query) {
            return query.where('_erasurePending', '==', true);
        },
    };

    root.MarsErasure = MarsErasure;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = MarsErasure;
    }
})(typeof window !== 'undefined' ? window : globalThis);
