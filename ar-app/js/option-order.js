/**
 * option-order.js — the fixed, shuffled order of a clue's answer options.
 *
 * The scene configs (js/ar-scenes/*.js) list each clue's options with the
 * right one first: the right word first at all 144 cloze steps, the right
 * call first at 135 of 144 judgements, so a student could score by always
 * picking the first button (user test of 3 Dec 2026). Every place that shows
 * the options (the scene viewer's findings card, the printed kit) puts them
 * in the order this module gives for the clue: shuffled, and the same on
 * every visit, device and print, because it depends only on the key.
 *
 * The recipe, so any copy can reproduce it:
 *   key   = [scenarioId, locationId, clueId, part].join('|')
 *           part 'cloze' for the word choices, 'call' for the judgement
 *           ('call:<n>' if a clue ever has several), e.g.
 *           'week0-ministry-01|calibration_office|inspectors_clipboard|cloze'
 *   seed  = FNV-1a 32-bit over the key's UTF-16 code units
 *           (offset 0x811c9dc5, prime 0x01000193)
 *   rng   = mulberry32(seed)
 *   order = Fisher-Yates over [0 .. count-1], from the last index down:
 *           j = floor(rng() * (i + 1)), swap i and j
 * permutation(count, key)[k] is the AUTHORED index of the option shown k-th.
 * Answers are logged by authored index (or the word), never by position.
 *
 * Pure: no DOM, no storage. window.MarsOptionOrder in a browser,
 * module.exports in Node.
 */
(function () {
    'use strict';

    /** FNV-1a, 32 bit, over the string's UTF-16 code units. */
    function fnv1a(str) {
        var h = 0x811c9dc5;
        for (var i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        return h >>> 0;
    }

    /** mulberry32: a small seeded generator, floats in [0, 1). */
    function mulberry32(seed) {
        var a = seed | 0;
        return function () {
            a = (a + 0x6D2B79F5) | 0;
            var t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    /** The authored indices 0..count-1 in display order for `key`. */
    function permutation(count, key) {
        var n = Math.max(0, Math.floor(Number(count) || 0));
        var out = [];
        for (var i = 0; i < n; i++) out.push(i);
        var rnd = mulberry32(fnv1a(String(key == null ? '' : key)));
        for (var j = n - 1; j > 0; j--) {
            var k = Math.floor(rnd() * (j + 1));
            var tmp = out[j]; out[j] = out[k]; out[k] = tmp;
        }
        return out;
    }

    /** A reordered copy of `list` for `key`. */
    function apply(list, key) {
        var src = Array.isArray(list) ? list : [];
        return permutation(src.length, key).map(function (i) { return src[i]; });
    }

    /** The key for a clue's options: part 'cloze', 'call' or 'call:<n>'. */
    function key(scenarioId, locationId, clueId, part) {
        return [scenarioId, locationId, clueId, part].join('|');
    }

    var api = { permutation: permutation, apply: apply, key: key, fnv1a: fnv1a };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.MarsOptionOrder = api;
})();
