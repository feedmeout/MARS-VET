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
 * The authored catalogue contains 5466 accept alternatives; 451 of the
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
 *   - A hyphen between two letters reads as a space, in the key and in the
 *     answer: "wake-up" is "wake up". A hyphenated key also takes its words
 *     joined ("wakeup").
 *   - Purely numeric alternatives match a complete number, so
 *     "4" still does not match "45". A wording that ends in a digit ends the
 *     number too: "joint 4" is not "joint 40".
 *   - An everyday wording (accept.also) may ask for its place in the answer:
 *     "^planning" opens a clause, "it works$" closes one, so that "good
 *     planning" and "it works badly" do not count.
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
        // Optional factors convert a reported quantity to the form's unit.
        ['bar', /^mpa(?!\p{L})/u, 10],
        ['bar', /^kpa(?!\p{L})/u, 0.01],
        ['bar', /^pa(?!\p{L})/u, 0.00001],
        ['bar', /^mbar(?!\p{L})/u, 0.001],
        ['microns', /^(?:torr|mm\s*hg)(?!\p{L})/u, 1000],
        ['microns', /^mtorr(?!\p{L})/u],
        ['m', /^cm(?!\p{L})/u, 0.01],
        ['m', /^mm(?!\p{L})/u, 0.001],
        ['other', OTHER_TEMPERATURE],
        ['°C', /^(?:(?:[°º]|degrees?)\s*(?:c|celsius)?|℃|celsius|c|βαθμοι κελσιου)(?!\p{L})/u],
        ['bar', /^(?:bars?|μπαρ)(?!\p{L})/u],
        ['months', /^(?:months?|mths?|μηνεσ|μηνων|μηνα)(?!\p{L})/u],
        ['%', /^(?:%|percent|τοισ εκατο)/],
        ['m', /^(?:m|metres?|meters?|μετρα|μ)(?!\p{L})/u],
        ['microns', /^(?:microns?|μm|μικρον)(?!\p{L})/u],
        ['kg', /^(?:kg|kilograms?|kilos?|κιλα)(?!\p{L})/u],
        ['kg', /^(?:g|grams?|γραμμαρια)(?!\p{L})/u, 0.001],
        ['rolls', /^(?:rolls?|ρολα)(?!\p{L})/u],
        ['nights', /^(?:nights?|days?|ημερεσ|μερεσ|διανυκτερευσεισ|νυχτεσ)(?!\p{L})/u],
        ['€', /^(?:€|eur|euros?|ευρω)(?!\p{L})/u],
        ['other', /^(?:atm|psi|[dk]m|inches|in$|ft|feet|mg|tonnes?|lbs?|pounds?|days?|weeks?|years?|yrs?|hours?|min(?:utes?)?|ημερεσ|εβδομαδεσ|χρονια|λεπτα|ωρεσ|dollars?|usd|gbp|[$£])(?!\p{L})/u]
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
        const match = /^(?:(?:every|about|over|only|just|καθε|περιπου) )?\d+(?:\s*(?:to|εωσ|με|[-–])\s*\d+)?\s*(.*)$/.exec(digits);
        if (!match) return v;
        const rest = match[1].replace(/[.!]$/, '')
            .replace(/^(\S+) (?:ago|late|overdue|left|remaining|πριν)$/, '$1');
        return !rest || /^(?:rooms?|complete|δωματια)$/.test(rest) ||
            UNITS.some(pair => pair[1].exec(rest)?.[0] === rest) ? digits : v;
    }

    function readingAt(v, at) {
        const log = v.replace(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g,
            (_, hour, minute) => hour.padStart(2, '0') + ':' + minute);
        const parts = log.split(/\b(\d\d:\d\d)\b/);
        const i = parts.indexOf(at);
        if (i < 0) return v;
        // The labels can follow the values, e.g. 30 (08:00), 27.5 (09:00).
        const after = /\d\s*(?:bar|μπαρ)?\s*(?:at|στισ|\()\s*$/.test(parts[0]);
        const reading = parts[after ? i - 1 : i + 1];
        return /\d/.test(reading) ? reading.replace(/^\s+[-–—]\s+/, '') : v;
    }

    function measurement(v, unit, endpoint) {
        // Keep a labelled reading ahead of incidental times, codes and room numbers.
        if (!/\d/.test(v)) v = writtenCount(v);
        if (unit && unit[0] === '/') {
            const ratio = /^(\d+|\p{L}+)(?: (?:rooms?|δωματια))? (?:out of|of|στα|απο) (\d+|\p{L}+)(?: (?:rooms?|δωματια|complete))?[.!]?$/u;
            v = v.replace(ratio, (full, top, bottom) => {
                const value = (COUNTS[top] || top) + '/' + (COUNTS[bottom] || bottom);
                return /^\d+\/\d+$/.test(value) ? value : full;
            });
        }
        // A target or set point can lead the sentence.
        if (/^(?:(?:the )?(?:target|set ?point)\b|it should be\b|στοχοσ)/.test(v)) {
            v = v.replace(/^.*?(?:\b(?:actual|current|reading|now|measured|reads|but)\b|τωρα|δειχνει|αλλα)(?=.*\d)/, '');
        }
        // Keep a marker so “4.2 kg - R-448A” cannot look like an unfinished interval.
        const values = v.replace(/\b\d{1,2}:\d\d\b/g, '#')
            .replace(/\b(?:tr-\d+|e\d\d|r-?\d{3}a|afg-hr-\d+)\b/g, '#')
            .replace(/\b\d{1,2} (?:january|february|march|april|may(?! be)|june|july|august|september|october|november|december)\b(?:,? \d{4}\b)?/g, '#')
            .replace(/#\s+[-–—]\s+/g, '# ')
            .replace(/\bbetween (\d+(?:[.,]\d+)?[^\d,]*?) and (?=\d)/g, '$1 to ')
            .replace(/\bminus\s+|μειον\s+/g, '-')
            .replace(/(\d)\s*(?:grams?|γραμμαρια)(?!\p{L})/gu, '$1 g')
            .replace(/(\d)[., ](?=\d{3}(?:[., ]\d{3})*\s*(?:g|cm|mm|k?pa|mbar)\b)/g, '$1')
            .replace(/(\d+)\s*(?:kg|kilograms?|κιλα)\s*(?:and|και|\+)?\s*(\d{1,3})\s*g\b/g,
                (_, kg, g) => (Number(kg) * 1000 + Number(g)) + ' g');
        // In “6 °C – 2 °C above normal” the second figure is a difference.
        const reading = values.replace(
            /[-–—]?\s*\d+(?:[.,]\d+)?\s*(?:°\s*c?|degrees?(?: celsius)?|c|bar)?\s*(?:too (?:warm|hot|cold|high|low)|(?:above|below) (?:normal|target))\b/g, ' ');
        const text = /\d/.test(reading) ? reading : values;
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
            const named = !!unit && label === unit;
            const factor = named && suffix && suffix[0] === label ? suffix[2] || 1 : 1;
            const end = suffix ? tail.slice(suffix[1].exec(tail)[0].length).trimStart() : tail;
            const unfinished = /^(?:[-–—−]|(?:to|εωσ|μεχρι)(?!\p{L}))\s*(.*)$/u.exec(end);
            if (unfinished && (!unfinished[1] || UNITS.some(pair => pair[1].exec(unfinished[1])?.[0] === unfinished[1]))) return null;
            const range = /^(?:[-–—−]|to|up to|through|εωσ|μεχρι|με)\s*(?=[€$£+\d−-])/.exec(end);
            if (endpoint) {
                if (range || (unit && label && !named)) return null;
                return { n, factor: label && factor };
            }
            const bounds = [n * factor];
            if (range) {
                const last = measurement(end.slice(range[0].length), unit, true);
                if (!last) return null;
                // A single unit applies to both ends of a range.
                if (!label && last.factor) bounds[0] *= last.factor;
                bounds.push(last.n * (last.factor || factor));
            }
            if (named) return first && first.length ? first : bounds;
            if (unit && label && !first && /^(?:instead of|rather than|[,;]?\s*target)\b/.test(end)) return null;
            // Keep a bare reading before a comparison, e.g. "6, not 4 °C".
            const reference = /\d/.test(tail) && (
                /(?:\b(?:room|floor|unit|odu|cabinet|gauge|sensor|display|item|line|r)|δωματιο|μοναδα|οροφοσ|θαλαμο)\s*#?$/.test(before) ||
                /\b(?:charged|billed) to$/.test(before) ||
                (/\breading$/.test(before) && /^(?::|was\b)/.test(tail)) ||
                /^(?:st|nd|rd|th) (?:floor|gauge)\b/.test(tail) ||
                (/(?:\bat|στισ)$/.test(before) && /^\d\d?\.[0-5]\d$/.test(m[3])));
            if (reference) continue;
            if (first === null) first = unit && label ? [] : bounds;
            if (range) break;
        }
        return first && first.length ? first : null;
    }

    /**
     * Every accept alternative, EN + EL — students may mix languages — and
     * `also`, the everyday wordings of the same fact that the teacher's key and
     * the hub's editor leave out. A wording of that list may start with ^ or end
     * with $, see anchoredMatches.
     */
    function acceptAlternatives(spec) {
        const acc = (spec && spec.accept) || {};
        return [].concat(acc.en || [], acc.el || [], acc.also || []);
    }

    function escapeRe(s) {
        return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    // Greek and Coptic, plus Greek Extended. An alternative carrying any
    // Greek character is treated as inflectable, so prefix matching stays
    // available to it however short it is.
    const GREEK = /[Ͱ-Ͽἀ-῿]/;

    function numericTokenMatches(a, v) {
        if (a.includes('/')) v = v.replace(/\b(\d\d?)-(\d\d?)-(\d\d(?:\d\d)?)\b/g, '$1/$2/$3');
        if (a.includes(':')) {
            v = v.replace(/\b(\d\d?)h(\d\d)\b/g, '$1:$2').replace(/^(\d\d?) (\d\d)$/, '$1:$2')
                .replace(/^(\d\d?)\s*πμ$/, '$1:00');
        }
        if (/^\d{1,3},\d{3}$/.test(a)) v = v.replace(/\b(\d{1,3}) (?=\d{3}\b)/g, '$1,');
        const tokens = /[−–-]?\d+(?:[.,:/]\d+)*/g;
        let m;
        while ((m = tokens.exec(v))) {
            if (OTHER_TEMPERATURE.test(v.slice(tokens.lastIndex).trimStart())) continue;
            // Dashes can separate a room label or two times. A minus can touch the preceding word.
            const prefix = v.slice(0, m.index);
            const label = (m[0][0] !== '−' && /\p{L}$/u.test(prefix)) ||
                /(?:\b(?:room|rm\.?)|δωματιο)(?: (?:no|νο)\.?)?\s*$/.test(prefix) ||
                (a.includes(':') && /\b\d\d?[:.][0-5]\d\s*$/.test(prefix));
            const value = m[0].replace(/^[−–-]/, label ? '' : '-');
            if (value === a || (a === '24' && value === '24/7')) return true;
            // A delay of 00:45 names a duration. A service time of 09:45 does not.
            if (/^0?0:\d\d$/.test(value) && value.slice(-2) === a &&
                (/(?:\bdelay(?: was| of)?|\blate by|καθυστερηση)\s*[:=]?\s*$/.test(prefix) ||
                /^\s*(?:late\b|delay\b|καθυστερηση)/.test(v.slice(tokens.lastIndex)))) return true;
            // A list such as 32/24 °C gives two readings, not a fraction.
            if (/^\d{2}(\/\d{2})+$/.test(value) && /^\s*(?:°|℃|c\b)/.test(v.slice(tokens.lastIndex)) &&
                value.split('/').includes(a)) return true;
            if (a.includes(':')) {
                const time = value.replace(/([:.]\d\d)[:.][0-5]\d$/, '$1').replace('.', ':');
                if (time.replace(/^0(?=\d)/, '') === a.replace(/^0(?=\d)/, '')) return true;
            }
            if (a.includes('/')) {
                // A year or a two-digit day distinguishes dotted dates from pipe sizes and ratings.
                const date = /^(\d\d?)([./])(\d\d?)(?:\2(\d\d(?:\d\d)?))?$/.exec(value);
                if (date && (date[2] === '/' || date[4] || /^\d\d\//.test(a)) &&
                    Number(date[1]) + '/' + Number(date[3]) === a) return true;
            }
            // Trailing zeroes in readings, marks and prices do not change the value.
            if (value.replace(/[.,]0+$/, '') === a) return true;
            // Students also write 22,000 as 22000 or 22.000.
            if (/^\d{1,3}[.,]\d{3}$/.test(a) &&
                value.replace(/[.,]00?$/, '').replace(/[.,](?=\d{3}$)/, '') === a.replace(/[.,]/, '')) return true;
            if (/^\d+[.,]\d$/.test(a) && value.replace(/0*(?:\/10)?$/, '') === a) return true;
            if (value === a + '/' + a || (a === '0' && /^0\/\d+$/.test(value))) return true;
            if (/^\d{4}$/.test(a) && value.startsWith(a + '/')) return true;
        }
        return false;
    }

    // A hyphen inside words. Ranges, minus signs and codes such as MA-45 have a
    // digit beside it and stay as they are.
    function replaceWordHyphens(text, by) {
        return String(text == null ? '' : text).replace(/(\p{L})[-‐‑](?=\p{L})/gu, '$1' + by);
    }

    // "ή" (or) loses its accent and would look like the article "η".
    const ARTICLES = new Set(('the a an its their his her our your ' +
        'ο οι το τον την τη του τησ των τα τουσ τισ').split(' '));

    function withoutArticles(text) {
        return text.split(' ').filter(word => !ARTICLES.has(word)).join(' ');
    }

    const CLAUSE_START = '(?:(?:^|[.,;:!?()"«»“”])\\s?|(?:^|\\s)(?:and|but|that|because|so|και|αλλα|οτι|[-–—])\\s)';
    const CLAUSE_END = '(?=\\s?(?:$|[.,;:!?()"«»“”])|\\s(?:[-–—]|(?:and|but|because|as|so|yet|now|too|also|again|already|' +
        'there|here|then|και|αλλα|γιατι|επειδη|τωρα|πια)(?!\\p{L})))';

    function withoutAnchors(alt) {
        return alt.replace(/^\^|\$$/g, '');
    }

    // ^ asks that the wording opens a clause of the answer, $ that it closes one.
    // "it works$" does not take "it works badly", "^planning$" not "good planning".
    function anchoredMatches(a, v) {
        const phrase = withoutArticles(replaceWordHyphens(withoutAnchors(a), ' '));
        return new RegExp((a[0] === '^' ? CLAUSE_START : '(?:^|[^\\p{L}\\p{N}])') + escapeRe(phrase) +
            (a.endsWith('$') ? CLAUSE_END : ''), 'u').test(withoutArticles(replaceWordHyphens(v, ' ')));
    }

    /**
     * Does one already-normalised alternative match an already-normalised
     * student value? See the rule in the file header. "Reject the heat" also
     * gives the phrase "reject heat".
     */
    function alternativeMatches(a, v) {
        if (/^\^|.\$$/.test(a)) return anchoredMatches(a, v);
        const authored = a;
        a = replaceWordHyphens(a, ' ');
        v = replaceWordHyphens(v, ' ');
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
            if (new RegExp(
                '(^|[^\\p{L}\\p{N}])' + escapeRe(a) + (wholeWordOnly ? '($|[^\\p{L}\\p{N}])' : /\d$/.test(a) ? '(?!\\d)' : ''),
                'u'
            ).test(v)) return true;
        } catch (e) {
            // No Unicode property escapes (very old engine) — fall back to the
            // permissive behaviour rather than grading everyone wrong.
            return v.indexOf(a) !== -1;
        }
        const phrase = withoutArticles(a), answer = withoutArticles(v);
        if (phrase.includes(' ') && (phrase !== a || answer !== v) && alternativeMatches(phrase, answer)) return true;
        const joined = replaceWordHyphens(authored, '');
        return joined !== authored && alternativeMatches(joined, v);
    }

    // A Greek keyboard can leave identical-looking capitals in an English answer.
    function latinVariant(value) {
        const greek = 'ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ';
        return normalizeAnswerText(String(value).replace(/[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ]/g,
            letter => 'ABEZHIKMNOPTYX'[greek.indexOf(letter)])
            .replace(/[‐‑]/g, '-').replace(/₂/g, '2'));
    }

    const MONTHS = ('january february march april may june july august september october november december ' +
        'ιανουαριου φεβρουαριου μαρτιου απριλιου μαιου ιουνιου ιουλιου αυγουστου σεπτεμβριου οκτωβριου ' +
        'νοεμβριου δεκεμβριου').split(' ');
    const MONTH = '(' + MONTHS.concat('jan feb mar apr jun jul aug sept sep oct nov dec'.split(' ')).join('|') + ')';
    // No lookbehind: iPads before iOS 16.4 cannot read it. The first group holds what stands before.
    const DAY = "(^|[^\\d.,:/])(\\d{1,2})(?: ?(?:st|nd|rd|th|ησ?)(?!\\p{L}))?";
    const DAY_MONTH = new RegExp(DAY + '[ -](?:(?:of|the|month|του|μηνοσ|στισ) )*' + MONTH + '(?!\\p{L})\\.?', 'gu');
    // "15. March", "15/March", "15 (March)": read after "March 15", so that visit 2, March 15 stays the 15th.
    const DAY_MARK_MONTH = new RegExp(DAY + ' ?[.,/(-] ?' + MONTH + '(?!\\p{L})\\.?', 'gu');
    const MONTH_DAY = new RegExp('(^|\\P{L})' + MONTH + '[.,]?[ -](?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?![\\d.,:/]*\\d)', 'gu');
    const HOURS = 'one two three four five six seven eight nine ten eleven twelve'.split(' ');
    const HOUR = '(\\d{1,2}|' + HOURS.join('|') + ')';
    const HALF = '([ap]\\.? ?m|[πμ]\\.? ?μ)(?!\\p{L})';
    const PAST_TO = new RegExp('\\b(half|quarter) (past|to) ' + HOUR + '\\b', 'g');
    const OCLOCK = new RegExp('\\b' + HOUR + " ?o'?clock\\b", 'g');
    // "At 3" is an hour before a stop or a word that no quantity takes. "At 3 metres" is not.
    const AT_HOUR = new RegExp('\\bat ' + HOUR + '(?=$|[.,;!?)](?!\\d)| (?:in the|at night|on|and|or|but|because|when|while|after|before|' +
        'until|as|so|then|sharp|exactly|today|tonight|tomorrow|yesterday|every|he|she|it|we|they|the)\\b)', 'g');
    const BARE_TIME = new RegExp('(^|[^\\d.,:/€$£-])([1-9]|1[01]):([0-5]\\d)(?![\\d:]| ?' + HALF + ')', 'gu');
    const HALF_DAY_TIME = new RegExp('(^|[^\\p{L}\\d.,:/€$£-])' + HOUR + '(?:[:.]([0-5]\\d))? ?' + HALF + '\\.?', 'gu');
    // From one time to another. No single time answers for it.
    const TIME_SPAN = new RegExp('\\d\\d:\\d\\d ?(?:to|till|until|[-–—]) ?\\d\\d:\\d\\d|' +
        '\\b(?:from|between) ' + HOUR + '(?::\\d\\d)?(?: \\d\\d:\\d\\d)? ?(?:to|till|until|and|[-–—]) ?\\d\\d:\\d\\d');

    /**
     * The same answer with its dates, clock times and short forms written as the
     * keys write them: "the 15th of March" is 15 march, "3.50 p.m." and "3:50" are
     * 15:50, "wasn't" is was not. Only an answer that failed as typed is read so.
     * "Between 2 and 3 p.m." stays as typed, unless `bothEnds` asks for its two times.
     */
    function plainForm(value, bothEnds) {
        const month = name => MONTHS.find(m => m.startsWith(name));
        const hour = h => HOURS.indexOf(h) + 1 || Number(h);
        const clock = (h, minute) => String(h).padStart(2, '0') + ':' + (minute || '00');
        const words = replaceWordHyphens(value, ' ').replace(/[’‘´`]/g, "'")
            .replace(/\bcan(?:'?t| not)\b/g, 'cannot').replace(/\bwon'?t\b/g, 'will not')
            .replace(/\b(did|does|do|was|were|is|are|has|have|had|could|would|should)n'?t\b/g, '$1 not')
            .replace(/(?:minus|μειον) (?=\d)/g, '-').replace(/^[-−–] (?=\d)/, '-')
            .replace(DAY_MONTH, (_, before, day, name) => before + Number(day) + ' ' + month(name))
            .replace(MONTH_DAY, (_, before, name, day) => before + Number(day) + ' ' + month(name))
            .replace(DAY_MARK_MONTH, (_, before, day, name) => before + Number(day) + ' ' + month(name));
        const timed = words
            .replace(PAST_TO, (_, part, side, h) => side === 'past' ? hour(h) + (part === 'half' ? ':30' : ':15')
                : (hour(h) + 10) % 12 + 1 + ':45')
            .replace(OCLOCK, (_, h) => hour(h) + ':00')
            .replace(AT_HOUR, (_, h) => 'at ' + hour(h) + ':00')
            // Six to eleven at night is before midnight, the other hours after it.
            .replace(/\b(\d{1,2})((?:[:.][0-5]\d)?) (?:in the (morning|afternoon|evening)|at night)\b/g, (_, h, minute, part) =>
                h + minute + (part === 'morning' || (!part && (Number(h) < 6 || h === '12')) ? ' am' : ' pm'))
            // Without a.m. or p.m. an hour up to 11 can name the afternoon too.
            .replace(BARE_TIME, (_, before, h, minute) => before + clock(h, minute) + ' ' + clock(Number(h) + 12, minute))
            .replace(HALF_DAY_TIME, (full, before, h, minute, half) => Number(h) > 12 ? full
                : before + clock(hour(h) % 12 + (/[pμ]/.test(half[0]) ? 12 : 0), minute));
        return !bothEnds && TIME_SPAN.test(timed) ? words : timed;
    }

    // "I do not know if it works" gives no answer. The phrase goes, and with it the
    // clause that it opens (if, whether, about, what, the …), up to a full stop, a
    // comma, a dash or a "but". A guess after it stays ("not sure, 22 bar"), and so does
    // what comes with "why": who asks why it stopped says that it stopped. What a
    // guest or the staff did not know is an answer and stays.
    const NOT = '(?: ?not| ?n? ?[\'’‘´`]? ?t)(?!\\p{L})';
    const HOW = '(?: (?:\\p{L}+ly|still|just|also|even|quite|very|so|too|that|100 ?%|yet|now|at all))*';
    const WE = '(?:i|we|(?:my|our) (?:team|group))';
    const MAYBE = '(?: (?:το|τα|τον|την|τισ|και|τοσο|πολυ|ακομα|ακομη|καθολου|μπορω|μπορουμε|να|\\p{L}+(?:ωσ|υτα)))*';
    const NO_ANSWER = [
        WE + HOW + ' (?:do|does|can|could|will|would|wo|ca)' + NOT + HOW +
            ' (?:know|remember|recall|say|tell|understand|find (?:it|out|the answer)|have (?:an?|any|the) (?:\\p{L}+ )?(?:idea|clue|answer))',
        WE + '(?: (?:am|are|is)|[\'’‘´`]?m|[\'’‘´`]?re)' + HOW + ' (?:not' + HOW + ' (?:sure|certain)|unsure|uncertain)',
        WE + '(?: have|[\'’‘´`]ve)?' + HOW + '(?: got)? no (?:idea|clue)',
        WE + ' have' + NOT + '(?: got)? (?:an?|any|the) (?:\\p{L}+ )?(?:idea|clue|answer)',
        '(?:δεν|δε)' + MAYBE + ' (?:ξερω|ξερουμε|γνωριζω|γνωριζουμε|θυμαμαι|θυμομαστε|θυμηθω|θυμηθουμε|καταλαβαινω|καταλαβαινουμε|πω|πουμε)',
        '(?:δεν|δε) (?:ειμαι|ειμαστε)' + MAYBE + ' (?:σιγουρ|βεβαι)\\p{L}+',
        '(?:δεν|δε) (?:εχω|εχουμε)(?: καμια| καμμια| την παραμικρη| την)? (?:ιδεα|απαντηση)',
        'ιδεα δεν (?:εχω|εχουμε)'
    ].join('|');
    // The same without its subject, at the start of a clause.
    const NO_ANSWER_START = '(?:(?:do|can|could)' + NOT + HOW + ' (?:know|remember|say|tell|understand)|dunno|idk|' +
        'not' + HOW + ' sure|unsure|no[ -](?:idea|clue)|καμια ιδεα)';
    const CLAUSE = '(?: (?:exactly|for sure|for certain|really|yet|at all|ακριβωσ|σιγουρα|ακομα|ακομη|καθολου)(?!\\p{L}))?(?:(?: ?[,(:])? ?(?:if|whether|αν|εαν|μηπωσ)|' +
        ' (?:about|of|what|which|who|whose|when|where|how|that|the|this|these|those|it|its|his|her|their|our|any\\p{L}*|because|since|' +
        'για|τι|ποι\\p{L}+|που|ποτε|πωσ|ποσ\\p{L}+|οτι|το|τη|την|τον|τα|τισ|τουσ|η|ο|οι|επειδη|διοτι))(?!\\p{L})' +
        '(?:(?! (?:but|however|αλλα|ομωσ|ωστοσο) | [-–—] |,(?! (?:if|or|whether|αν|εαν|η) )|[;!?)]|[.:](?!\\d)).)*';
    const noAnswer = clause => [
        new RegExp('(^|[^\\p{L}\\p{N}\'’])(?:' + NO_ANSWER + ')(?!\\p{L})' + clause, 'gu'),
        new RegExp('((?:^|[.,;:!?(]|\\s[-–—]) ?)' + NO_ANSWER_START + '(?!\\p{L})' + clause, 'gu')
    ];
    const OPEN_CLAUSE = noAnswer('(?:' + CLAUSE + ')?');
    const OPEN_PHRASE = noAnswer('');

    // A key with asksUnknown belongs to a blank for what is not known yet. There only
    // the phrase goes: "we do not know what happened to the Wi-Fi" names the Wi-Fi.
    function withoutOpenClauses(v, spec) {
        return (spec && spec.asksUnknown ? OPEN_PHRASE : OPEN_CLAUSE)
            .reduce((text, pattern) => text.replace(pattern, '$1'), v).trim();
    }

    /**
     * Grade a blank whose spec is present.
     * Returns 'empty' | 'correct' | 'wrong', or null when the spec carries
     * none of num/range/accept — the caller decides what an unknown shape means.
     */
    function gradeAgainstSpec(spec, rawValue) {
        let v = normalizeAnswerText(rawValue).replace(/(\d)(?:[oο]|[˚⁰◦]\s*)(?=[cf]\b)/g, '$1°');
        if (!v) return 'empty';
        v = withoutOpenClauses(v, spec);
        if (spec && (spec.num || spec.range)) {
            // Mark the hour as a clock before looking for a measurement.
            v = v.replace(/\b(1[0-2]|0?[1-9])(?:[:.]([0-5]\d))?\s*([apπμ])\.?\s*[mμ]\.?(?!\p{L})/gu,
                (_, h, minute, half) => String(Number(h) % 12 + (/[pμ]/.test(half) ? 12 : 0)).padStart(2, '0') +
                    ':' + (minute || '00'));
        }
        if (spec && spec.num) {
            // The same pressure log has two timed readings.
            const at = spec.num.at;
            const bounds = measurement(at ? readingAt(v, at) : v, spec.unit);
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
            const matches = (text, asTyped) => alternatives.some((alt) => {
                const a = normalizeAnswerText(alt).replace(/\bcan not\b/g, 'cannot');
                // A key of the bare word "not" takes the word itself, not every "wasn't".
                if (!asTyped && (a === 'not' || a === 'δεν')) return false;
                // A key with a negative reading may also allow an unsigned shorthand.
                if (alternatives.includes('-' + a) && (/\+\s*\d/.test(text) || text.includes('above zero'))) return false;
                // "The staff had no idea" is not the answer "no".
                return alternativeMatches(a, a === 'no' ? text.replace(/\bno[ -](?:idea|clue)\b/g, '') : text);
            });
            if (matches(v, true)) return 'correct';
            const plain = plainForm(v);
            if (plain !== v && matches(plain, false)) return 'correct';
            // Answers of the key side by side, as in rooms 301/302.
            const row = /(?:^|[^\d.,:\/])(\d+(?:\/\d+)+)(?![\d.,:\/])(.*)$/.exec(v);
            if (row && !OTHER_TEMPERATURE.test(row[2].trimStart()) &&
                row[1].split('/').every(n => alternatives.includes(n))) return 'correct';
            const variant = latinVariant(rawValue);
            return variant !== v && alternatives.some(alt => withoutAnchors(normalizeAnswerText(alt)) === variant)
                ? 'correct' : 'wrong';
        }
        return null;
    }

    // The word beside a number on a role card (6°C, 18m, 3-month, 5-night) by its unit on the forms,
    // and the other ways to write a noun that no form asks for.
    const CARD_UNITS = { '°c': '°C', m: 'm', month: 'months', night: 'nights' };
    const CARD_NOUNS = { minute: 'min|λεπτ\\p{L}*', mm: 'millimet\\p{L}*|χιλιοστ\\p{L}*', km: 'kilomet\\p{L}*|χλμ|χιλιομετρ\\p{L}*' };

    function isCounted(noun, rest) {
        if (CARD_UNITS[noun]) {
            return UNITS.some(([unit, words, factor]) => unit === CARD_UNITS[noun] && !factor && words.test(rest));
        }
        return new RegExp('^(?:' + escapeRe(noun) + '(?:e?s)?' + (CARD_NOUNS[noun] ? '|' + CARD_NOUNS[noun] : '') +
            ')(?!\\p{L})', 'u').test(rest);
    }

    // A second number before the unit that both share: "28/36 °C", "1.5 and 2.5 mm".
    const NEXT_NUMBER = /^(?:\s*(?:[-–—/,]|(?:and|or|to|not|και|η|εωσ|με)\s)\s*\d+(?:[.,]\d+)?)+/;
    // Not inside a longer number, a code or a clock time.
    const NUMBER_START = '(?:^|[^\\p{L}\\p{N}.,:]|(?:^|[^\\p{N}])[.,:])';
    const NUMBER_END = '(?!\\p{N}|[.,:]\\d| ?(?:[ap]\\.? ?m|[πμ]\\.? ?μ)(?!\\p{L}))';

    /**
     * Does a report use one detail of a role card? A name or a code counts whole
     * ("TES 12" is TES-12). A number counts in every form that the keys accept: "6 °C"
     * and "six degrees" for 6°C, "8 minutes" for 8-minute, "9:15" and "9.15 am" for
     * 09:15, "4700" and "4.700" for 4,700.
     */
    function usesDetail(detail, text) {
        const d = normalizeAnswerText(detail).replace(/\/10$/, ''), v = normalizeAnswerText(text);
        if (d.length < 2 || !v) return false;
        if (/^\d\d?:\d\d$/.test(d)) return numericTokenMatches(d, v) || numericTokenMatches(d, plainForm(v, true));
        const inDigits = v.replace(/\p{L}+/gu, word =>
            Object.prototype.hasOwnProperty.call(COUNTS, word) ? String(COUNTS[word]) : word);
        const range = /^(\d+)-(\d+)$/.exec(d);
        if (range) {
            return new RegExp(NUMBER_START + range[1] + ' ?(?:%|\\p{L}+)? ?(?:[-–—]|to|and|εωσ|με|και) ?' + range[2] +
                NUMBER_END, 'u').test(inDigits);
        }
        const counted = /^(\d+(?:[.,]\d+)?)-?(°c|\p{L}+)$/u.exec(d);
        if (counted) {
            const same = counted[1].replace(',', '.'), numbers = /\d+(?:[.,]\d+)?/g;
            let m;
            while ((m = numbers.exec(inDigits))) {
                const rest = inDigits.slice(numbers.lastIndex).replace(NEXT_NUMBER, '').replace(/^[\s-]+/, '');
                if (m[0].replace(',', '.') === same && isCounted(counted[2], rest)) return true;
            }
            return false;
        }
        if (/^\d+(?:[.,]\d+)*$/.test(d)) {
            // 4,700 is 4700 and 4.700, and 1.5 is 1,5.
            const thousands = /^(\d{1,3})[.,]?(\d{3})$/.exec(d);
            return new RegExp(NUMBER_START + (thousands ? thousands[1] + '[., ]?' + thousands[2] : d.replace(/[.,]/g, '[.,]')) +
                '(?:[.,]0+)?' + NUMBER_END, 'u').test(inDigits);
        }
        const words = d.split(/[^\p{L}\p{N}]+/u).filter(Boolean).join('[^\\p{L}\\p{N}]{0,3}');
        return !!words && new RegExp('(?:^|[^\\p{L}\\p{N}])' + words + '(?:e?s)?(?![\\p{L}\\p{N}])', 'u').test(v);
    }

    /**
     * Does the student's text use any of the given key terms? Same boundary rule,
     * for the same reason: a term buried inside an unrelated word is not
     * evidence the student used it.
     */
    function mentionsAnyTerm(terms, normalizedValue) {
        return (terms || []).some(t => {
            const term = normalizeAnswerText(t);
            if (usesDetail(term, normalizedValue)) return true;
            // Open explanations can list several room numbers or parts of an amount.
            if (/^\d+([.,:/]\d+)*$/.test(term)) {
                return new RegExp('(^|[^\\d])' + escapeRe(term) + '($|[^\\d])').test(normalizedValue);
            }
            return alternativeMatches(term, normalizedValue);
        });
    }

    global.MARSVET_AnswerMatch = {
        version: 25,
        normalizeAnswerText,
        firstNumber,
        acceptAlternatives,
        alternativeMatches,
        gradeAgainstSpec,
        usesDetail,
        mentionsAnyTerm,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = global.MARSVET_AnswerMatch;
    }
})(typeof window !== 'undefined' ? window : globalThis);
