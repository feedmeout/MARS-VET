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
 * The authored catalogue contains 2811 accept alternatives; 348 of the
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
 *   - Purely numeric alternatives match a complete number, so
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

    // Units may be omitted on the form. An explicit one must agree with the blank.
    const OTHER_TEMPERATURE = /^(?:(?:[°º]|degrees?|deg\.?|βαθμοι)?\s*(?:f|fahrenheit|φαρεναιτ|k|kelvin|κελβιν)|℉)(?!\p{L})/u;
    const UNITS = [
        ['other', OTHER_TEMPERATURE],
        ['°C', /^(?:(?:[°º]|degrees?)\s*(?:c|celsius)?|℃|celsius|c|βαθμοι κελσιου)(?!\p{L})/u],
        ['bar', /^(?:bars?|μπαρ)(?!\p{L})/u],
        ['months', /^(?:months?|mths?|μηνεσ|μηνων|μηνα)(?!\p{L})/u],
        ['%', /^(?:%|percent|τοισ εκατο)/],
        ['m', /^(?:m|metres?|meters?|μετρα|μ)(?!\p{L})/u],
        ['microns', /^(?:microns?|μm|μικρον)(?!\p{L})/u],
        ['kg', /^(?:kg|kilograms?|kilos?|κιλα)(?!\p{L})/u],
        ['g', /^(?:g|grams?|γραμμαρια)(?!\p{L})/u],
        ['rolls', /^(?:rolls?|ρολα)(?!\p{L})/u],
        ['nights', /^(?:nights?|days?|ημερεσ|μερεσ|διανυκτερευσεισ|νυχτεσ)(?!\p{L})/u],
        ['€', /^(?:€|eur|euros?|ευρω)(?!\p{L})/u],
        ['other', /^(?:mbar|atm|psi|[km]?pa|[cmdk]m|inches|in$|ft|feet|mg|tonnes?|lbs?|pounds?|days?|weeks?|years?|yrs?|hours?|min(?:utes?)?|ημερεσ|εβδομαδεσ|χρονια|λεπτα|ωρεσ|dollars?|usd|gbp|[$£])(?!\p{L})/u]
    ];

    // Written counts on the form, in either classroom language.
    const COUNTS = {
        two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
        eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, eighteen: 18, thirty: 30,
        δυο: 2, τρεισ: 3, τρια: 3, τεσσερισ: 4, τεσσερα: 4, πεντε: 5, εξι: 6, επτα: 7,
        οκτω: 8, εννεα: 9, δεκα: 10, δεκατεσσερισ: 14, δεκαπεντε: 15, δεκαοκτω: 18, τριαντα: 30
    };

    function writtenCount(v) {
        const digits = v.replace(/^(?:twenty[- ]two|εικοσι δυο)(?= |$)/, '22')
            .replace(/^(?:forty[- ]six|σαραντα εξι)(?= |$)/, '46')
            .replace(/\p{L}+/gu, word =>
                Object.prototype.hasOwnProperty.call(COUNTS, word) ? String(COUNTS[word]) : word);
        const match = /^(?:every |καθε )?\d+(?:\s*(?:to|εωσ|με|[-–])\s*\d+)?\s*(.*)$/.exec(digits);
        if (!match) return v;
        const rest = match[1].replace(/[.!]$/, '');
        return !rest || /^(?:rooms?|complete|δωματια)$/.test(rest) ||
            UNITS.some(pair => pair[1].exec(rest)?.[0] === rest) ? digits : v;
    }

    function measurement(v, unit, endpoint) {
        // Keep a labelled reading ahead of incidental times, codes and room numbers.
        if (!/\d/.test(v)) v = writtenCount(v);
        if (unit && unit[0] === '/') {
            v = v.replace(/^(\d+ (?:out of|of|στα|απο) )(\p{L}+)[.!]?$/u,
                (full, start, word) => COUNTS[word] ? start + COUNTS[word] : full);
        }
        const text = v.replace(/^target\b.*?\bactual\b/, '').replace(/\b\d{1,2}:\d\d\b/g, ' ')
            .replace(/\bbetween (\d+(?:[.,]\d+)?[^\d,]*?) and (?=\d)/g, '$1 to ')
            .replace(/\bminus\s+|μειον\s+/g, '-')
            .replace(/(\d)[., ](?=\d{3}\s*g\b)/g, '$1')
            .replace(/(\d+)\s*kg\s*(\d{1,3})\s*g\b/g, (_, kg, g) => (Number(kg) * 1000 + Number(g)) + ' g');
        const number = /([−–—+-]?)\s*([€$£]?)\s*(\d+(?:[.,]\d+)?)/g;
        let m, first = null;
        while ((m = number.exec(text))) {
            const tail = text.slice(number.lastIndex).trimStart();
            const before = text.slice(0, m.index).trimEnd();
            const scale = /^(?:\/|out of|στα)\s*(\d+)/.exec(tail) ||
                (unit && unit[0] === '/' && /^(?:of|απο) (\d+)/.exec(tail));
            const suffix = UNITS.find(pair => pair[1].test(tail));
            const currency = /\b(?:usd|gbp)$/.test(before) ? 'other' : null;
            const label = m[2] || currency || (scale ? '/' + scale[1] : suffix && suffix[0]);
            let n = Number(m[3].replace(',', '.'));
            // "- 22 bar" opens a list. Only a temperature can be below zero.
            const listMark = unit !== '°C' && !before && /^[–—-]\s/.test(m[0]);
            if (m[1] && m[1] !== '+' && !listMark) n = -n;
            const grams = label === 'g' && unit === 'kg';
            const named = !!unit && (label === unit || grams);
            const end = suffix ? tail.slice(suffix[1].exec(tail)[0].length).trimStart() : tail;
            const unfinished = /^(?:[-–—−]|(?:to|εωσ|μεχρι)(?!\p{L}))\s*(.*)$/u.exec(end);
            if (unfinished && (!unfinished[1] || UNITS.some(pair => pair[1].exec(unfinished[1])?.[0] === unfinished[1]))) return null;
            const range = /^(?:[-–—−]|to|up to|through|εωσ|μεχρι|με)\s*(?=[€$£+\d−-])/.exec(end);
            const bounds = [grams ? n / 1000 : n];
            if (range) {
                if (endpoint) return null;
                const last = measurement(end.slice(range[0].length), unit, true);
                if (!last) return null;
                bounds.push(last[0]);
            }
            if (named) return first && first.length ? first : bounds;
            if (endpoint) return unit && label ? null : bounds;
            // Keep a bare reading before a comparison, e.g. "6, not 4 °C".
            const reference = /\d/.test(tail) &&
                /(?:\b(?:room|floor|unit|odu|cabinet|gauge|r)|δωματιο|μοναδα|οροφοσ|θαλαμο)\s*#?$/.test(before);
            if (first === null) first = (unit && label) || reference ? [] : bounds;
            if (range) break;
        }
        return first && first.length ? first : null;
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

    function numericTokenMatches(a, v) {
        const tokens = /[−–-]?\d+(?:[.,:/]\d+)*/g;
        let m;
        while ((m = tokens.exec(v))) {
            if (OTHER_TEMPERATURE.test(v.slice(tokens.lastIndex).trimStart())) continue;
            // Keep the hyphen in a room label separate from a minus sign.
            const label = m.index > 0 && /\p{L}/u.test(v[m.index - 1]);
            const value = m[0].replace(/^[−–-]/, label ? '' : '-');
            if (value === a) return true;
            if (a.includes(':')) {
                const time = value.replace(/:(\d\d):[0-5]\d$/, ':$1').replace('.', ':');
                if (time.replace(/^0(?=\d)/, '') === a.replace(/^0(?=\d)/, '')) return true;
            }
            if (a.includes('/')) {
                const date = value.replace(/^(\d{1,2})\/(\d{1,2})\/(?:\d{2}|\d{4})$/, '$1/$2');
                if (date === a) return true;
                if (/^\d{2}\/\d$/.test(a) &&
                    value.replace(/^(\d\d)[./]0(\d)(?:[./](?:\d\d|\d{4}))?$/, '$1/$2') === a) return true;
            }
            // Trailing zeroes in readings, marks and prices do not change the value.
            if (value.replace(/[.,]0+$/, '') === a) return true;
            if (/^\d+[.,]\d$/.test(a) && value.replace(/0*(?:\/10)?$/, '') === a) return true;
            if (value === a + '/' + a || (a === '0' && /^0\/\d+$/.test(value))) return true;
            if (/^\d{4}$/.test(a) && value.startsWith(a + '/')) return true;
        }
        return false;
    }

    /**
     * Does one already-normalised alternative match an already-normalised
     * student value? See the rule in the file header.
     */
    function alternativeMatches(a, v) {
        if (!a || a.length < 1) return false;
        if (v === a) return true;
        if (/^\d+([.,:/]\d+)*$/.test(a)) {
            // Match the complete token. In 09:45 the minutes are not a 45-minute delay.
            return numericTokenMatches(a, v);
        }
        if (/^-\d+$/.test(a)) return numericTokenMatches(a, v);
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

    // A Greek keyboard can leave identical-looking capitals in an English answer.
    function latinVariant(value) {
        const greek = 'ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ';
        return normalizeAnswerText(String(value).replace(/[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ]/g,
            letter => 'ABEZHIKMNOPTYX'[greek.indexOf(letter)])
            .replace(/[‐‑]/g, '-').replace(/₂/g, '2'));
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
            // The same pressure log has two timed readings.
            const at = spec.num.at;
            const timed = at && v.includes(at) && v.split(/\b\d{1,2}:\d\d\b/).length > 2
                ? v.split(at)[1].split(/\b\d{1,2}:\d\d\b/)[0] : '';
            const bounds = measurement(/\d/.test(timed) ? timed : v, spec.unit);
            const tol = typeof spec.num.tol === 'number' ? spec.num.tol : 0;
            // Subtracting decimals can put an endpoint a rounding error outside the band.
            const rounding = tol > 0 ? Number.EPSILON * Math.max(Math.abs(spec.num.value), tol) : 0;
            return (bounds && bounds.every(n => Math.abs(n - spec.num.value) <= tol + rounding)) ? 'correct' : 'wrong';
        }
        if (spec && spec.range) {
            const bounds = measurement(v, spec.unit);
            return (bounds && bounds.every(n => n >= spec.range.min && n <= spec.range.max)) ? 'correct' : 'wrong';
        }
        if (spec && spec.accept) {
            const alternatives = acceptAlternatives(spec);
            const found = alternatives.some((alt) => {
                const a = normalizeAnswerText(alt);
                // A key with a negative reading may also allow an unsigned shorthand.
                if (alternatives.includes('-' + a) && (/\+\s*\d/.test(v) || v.includes('above zero'))) return false;
                return alternativeMatches(a, v);
            });
            if (found) return 'correct';
            // Answers of the key side by side, as in rooms 301/302.
            const row = /(?:^|[^\d.,:\/])(\d+(?:\/\d+)+)(?![\d.,:\/])/.exec(v);
            if (row && row[1].split('/').every(n => alternatives.includes(n))) return 'correct';
            const variant = latinVariant(rawValue);
            return variant !== v && alternatives.some(alt => normalizeAnswerText(alt) === variant)
                ? 'correct' : 'wrong';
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
        version: 7,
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
