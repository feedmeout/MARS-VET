/**
 * answer-key.js — turn an authored writing template + a submitted report back
 * into a per-blank answer key the teacher can grade against.
 *
 * WHY THE MODULE EXISTS
 * ---------------------
 * The grading pane showed the team's report as one block of prose and, next to
 * it, a percentage. Nothing on the screen said what the RIGHT answers were. A
 * teacher grading eight teams across six scenarios would have to hold every
 * scenario's answer key in their head — twelve to twenty-five blanks each,
 * across two specialisations. That is not a thing anyone can do, so the
 * suggested score was in practice the only grade, and a teacher who disagreed
 * with it had no way to check.
 *
 * The answers already exist: every HIGH-scaffolding location carries
 * `writingTask.scaffolding.high.answers`, one entry per `___` blank, in
 * template order. They were only ever used to compute a score — never shown.
 *
 * NOTHING NEW IS COLLECTED
 * ------------------------
 * The key is derived in the teacher Hub from data it already loads
 * (SCENARIOS_DATA) plus the report text the submission already carries. No new
 * event field, no schema change, no extra write — and it therefore works
 * RETROACTIVELY on every report submitted before answer-key.js existed.
 *
 * THE THREE PIECES
 * ----------------
 *   blankLabels(template)                 what each blank is called
 *   shownLabels(labels, template)         the same, ended cleanly for the result list
 *   expectedText(spec, lang)              what the right answer is
 *   reconstructBlanks(template, report)   what the team actually wrote in it
 *
 * The first is a port of app.js's aria-label derivation, so the label the
 * teacher reads is character-for-character the label the student heard.
 *
 * The third is the load-bearing one, and it is deliberately fail-closed: it
 * returns null rather than a guess. A grading screen that pairs one team's
 * answer with the wrong blank is worse than one that shows no pairing at all,
 * so every static run of template prose must be found, in order, and the
 * recovered count must equal the blank count — otherwise the caller falls back
 * to showing the key without the team's values beside it.
 */
(function (global) {
    'use strict';

    // Sentinels for the skeleton walk. Chosen from C0 controls so no template
    // and no student value can contain them.
    const BLANK = '\u0001';
    const CHECK = '\u0002';
    // A checkbox serializes to exactly three characters — '[X]' or '[ ]' —
    // whichever way the student left it, so its width is known even though its
    // state is not.
    const CHECK_WIDTH = 3;

    // =====================================================================
    // Labels — ported verbatim from app.js renderStructuredTemplate().
    // =====================================================================

    /**
     * The aria-label app.js gives each blank, in template order.
     *
     * Kept deliberately in lockstep with the renderer: the label is the prose
     * immediately before the blank on its own line, else the most recent label
     * seen anywhere in the template, else a numbered fallback. Any drift here
     * shows the teacher a different field name from the one the student read.
     *
     * @param {string} template
     * @returns {string[]}
     */
    function blankLabels(template) {
        const labels = [];
        let lastLabel = '';
        let lastHeading = '';
        let ordinal = 0;
        String(template == null ? '' : template).split('\n').forEach((rawLine) => {
            // The RAW line, as app.js parses it: a '═' rule on a
            // blank's line stays '═' in the label, never a literal '<hr>'.
            const line = rawLine;
            const controlRe = /(___+|\[ \]|\[X\])/g;
            let cursor = 0;
            let m;
            while ((m = controlRe.exec(line)) !== null) {
                const prefix = line.slice(cursor, m.index);
                if (m[1].charAt(0) === '_') {
                    const labelSrc = prefix
                        .replace(/^\s*[•\-\*]\s*/, '')
                        .replace(/[:\-]\s*$/, '')
                        .replace(/^[\s"'«»„“”]+|[\s"'«»„“”]+$/g, '')
                        .replace(/\s+/g, ' ')
                        .trim();
                    // A list number alone ("1.") names nothing: it goes behind
                    // the heading of its list.
                    const onlyNumber = !!lastHeading && /^\d+\.$/.test(labelSrc);
                    const label = onlyNumber ? lastHeading + ' ' + labelSrc : labelSrc;
                    labels.push(label || lastLabel || ('Fill in the blank ' + (ordinal + 1)));
                    if (label) lastLabel = label;
                    ordinal++;
                }
                cursor = m.index + m[1].length;
            }
            // A prose-only line becomes the label context for the next blank,
            // so a blank standing alone under a heading inherits the heading.
            if (cursor === 0) {
                const proseLabel = line
                    .replace(/<[^>]*>/g, '')
                    .replace(/═+/g, ' ')
                    .replace(/^\s*[•\-\*]\s*/, '')
                    .replace(/^(SECTION|ΕΝΟΤΗΤΑ)\s+\d+\s*[—–\-:]\s*/i, '')
                    .replace(/[:\-–—]\s*$/, '')
                    .replace(/\s+/g, ' ')
                    .trim();
                if (proseLabel) lastLabel = lastHeading = proseLabel;
            }
        });
        return labels;
    }

    /**
     * The same labels as the student's result list shows them. A label is the
     * words before its blank, so it can stop in the middle of a sentence or of
     * a bracket ("Lower electricity bills (estimated"). Here an open bracket
     * goes, with the words in it, and a phrase the blank cuts ends in "…"; a
     * name that ended in a colon, a dash or a full stop stands as it is.
     * For the screen only: nothing is matched, stored or graded by it.
     *
     * @param {string[]} labels    one for each blank, in template order
     * @param {string} [template]  tells which labels a blank cuts
     * @returns {string[]}
     */
    function shownLabels(labels, template) {
        const cut = [];
        String(template == null ? '' : template).split('\n').forEach((line) => {
            const pieces = line.split(/(___+|\[ \]|\[X\])/);
            for (let i = 1; i < pieces.length; i += 2) {
                if (pieces[i].charAt(0) !== '_') continue;
                cut.push(/[^\s:|.–—-]$/.test(pieces[i - 1].replace(/[\s"'«»„“”]+$/, '')));
            }
        });
        const known = cut.length === labels.length;
        return labels.map((raw, i) => {
            const label = String(raw || '');
            const open = /\s*[([][^)\]]*$/.exec(label);
            const kept = !open ? label : (label.slice(0, open.index) || label.replace(/[([]/g, '')).trim();
            return known && cut[i] && kept ? kept.replace(/[\s,;:]+$/, '') + '…' : kept;
        });
    }

    // =====================================================================
    // Grading — a faithful port of CASESFramework.gradeAnswerBlank.
    // =====================================================================
    //
    // cases-framework.js is not loaded in the Hub (it is a ~1500-line student
    // runtime), so the comparison is reimplemented here. The two must never
    // disagree — a mirror that marks a blank correct while the auto-grade
    // marked it wrong is worse than no mirror. A unit test
    // runs BOTH implementations over the whole authored corpus plus generated
    // near-misses and asserts they agree on every case.

    // Normalisation and matching moved to js/answer-match.js, shared with
    // cases-framework.js. The two files held byte-for-byte duplicate copies and
    // ran on different pages (hub.html vs index.html), so nothing but a unit
    // test stopped them drifting apart. See that file for the matching rule and
    // why a plain substring test graded wrong answers correct.
    const AM = (typeof window !== 'undefined' && window.MARSVET_AnswerMatch) ||
               (typeof globalThis !== 'undefined' && globalThis.MARSVET_AnswerMatch);

    const normalize = (s) => AM.normalizeAnswerText(s);
    const firstNumber = (s) => AM.firstNumber(s);
    const acceptAlternatives = (spec) => AM.acceptAlternatives(spec);

    /**
     * Grade one blank: 'correct' | 'wrong' | 'empty'.
     * Open blanks (spec == null) have no single right answer - 'open'.
     */
    function gradeBlank(spec, rawValue) {
        if (spec === null || spec === undefined) return 'open';
        const verdict = AM.gradeAgainstSpec(spec, rawValue);
        // An unknown spec shape (no num/range/accept) is nothing the mirror
        // can grade; it reads as an unfilled blank, as it always did.
        return verdict === null ? 'empty' : verdict;
    }

    // =====================================================================
    // Expected-answer rendering.
    // =====================================================================

    // The report is written in English, so the key shows the English answer,
    // in whole words, whatever language the hub is in. The accept lists are
    // MATCHING data, not display text: answer-match.js reads a longer
    // alternative by its start, so an author writes the stem "allerg" to
    // catch "allergy" and "allergies", and the Greek list holds stems such as
    // «παγο / παγωμ / παγετ». A Greek hub showed exactly those beside an
    // English report. What the matcher accepts is
    // untouched; only what the teacher READS is cleaned up here:
    //   - Greek alternatives are left out: the report is checked in English;
    //   - a stem is spelt out as the word the location's own texts use
    //     ("allerg" → "allergy");
    //   - a name or a code has the capitals those texts give it ("ma-45" →
    //     "MA-45");
    //   - spelling variants show once ("wi-fi" / "wifi", "09:15" / "9:15",
    //     "18,500" / "18.500" / "18500").
    const GREEK = /[Ͱ-Ͽἀ-῿]/;

    /** One key for the spellings of one answer, so each shows once. */
    function variantKey(s) {
        let k = String(s).toLowerCase().replace(/[\s\-]+/g, '').replace(/^0(?=\d)/, '');
        if (/^\d{1,2}[.:]\d{2}$/.test(k)) k = k.replace('.', ':');
        if (/^\d{1,3}([.,]\d{3})+$/.test(k)) k = k.replace(/[.,]/g, '');
        return k.replace(/,/g, '.');
    }

    /** Every text of a location except its answer lists, for spelling out stems. */
    function locationWords(location) {
        const out = [];
        const walk = (v, key) => {
            if (key === 'answers' || key === 'accept') return;
            if (typeof v === 'string') out.push(v);
            else if (Array.isArray(v)) v.forEach((x) => walk(x, ''));
            else if (v && typeof v === 'object') Object.keys(v).forEach((k) => walk(v[k], k));
        };
        walk(location, '');
        return out.join('\n');
    }

    // Endings that make a stem its word ("allerg" + "y", "approv" + "ed").
    // Longer endings would turn a real word into another one ("test" →
    // "testimony", "short" → "shortage"), so those stay as written.
    const WORD_ENDING = /^(?:e|s|es|d|ed|ing|y|ies|ic|al|ion|ions)$/;

    /**
     * The whole word a stem stands for: the commonest word in `words` that is
     * the stem plus a word ending ("allerg" → "allergy"). null when the
     * alternative is a word there itself, is not a single Latin stem, or no
     * word fits.
     */
    function spellOut(alt, words) {
        if (!words || alt.length < 4 || !/^[a-z][a-z\-]*$/i.test(alt)) return null;
        const esc = alt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        let re;
        try { re = new RegExp('(^|[^\\p{L}\\p{N}])(' + esc + ')(\\p{L}*)(?![\\p{L}\\p{N}\\-])', 'giu'); } catch (e) { return null; }
        const counts = new Map();
        let m;
        while ((m = re.exec(words)) !== null) {
            const ending = m[3].toLowerCase();
            if (!ending) return null;
            if (!WORD_ENDING.test(ending)) continue;
            const w = alt.toLowerCase() + ending;
            counts.set(w, (counts.get(w) || 0) + 1);
        }
        if (!counts.size) return null;
        return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
    }

    /**
     * A name or a code as `words` write it: "brennan" → "Brennan". Every word
     * has a capital at the start of a line, a label, a quotation or beside a
     * tick box ("Fan speed: Reduced"), so there it tells nothing: it counts
     * inside a sentence, and anywhere for a code with a digit ("MA-45") and
     * for a name of several words ("Guest Relations"). In small letters where
     * the texts have it so, or do not have it at all.
     */
    function asWritten(word, words) {
        if (!words || !/[a-z]/.test(word)) return word;
        const esc = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp('(^|[^\\p{L}\\p{N}])(' + esc + ')(?![\\p{L}\\p{N}])', 'giu');
        const counts = new Map();
        let m;
        while ((m = re.exec(words)) !== null) {
            const form = m[2];
            if (form === word) return word;
            if (/\b(NO|NOT|ALL|ONLY)\b/.test(form)) continue; // stressed ("NO ice"), not a name
            const start = m.index + m[1].length;
            const inSentence = /[\p{L}\p{N},] $/u.test(words.slice(Math.max(0, start - 2), start));
            const parts = form.split(' ');
            const isName = /\d/.test(form) || (parts.length > 1 && parts.every((w) => /^\p{Lu}/u.test(w)));
            if (inSentence || isName) counts.set(form, (counts.get(form) || 0) + 1);
        }
        return counts.size ? [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0] : word;
    }

    /**
     * The accepted answers as the teacher reads them: English, whole words,
     * each spelling once. `words` (locationWords) lets a stem be spelt out.
     */
    function readableAlternatives(spec, words) {
        const acc = (spec && spec.accept) || {};
        const english = (acc.en || []).map((s) => String(s == null ? '' : s).trim())
            .filter((s) => s && !GREEK.test(s) && /[\p{L}\p{N}]/u.test(s));
        const out = [];
        const seen = new Set();
        english.forEach((alt) => {
            const word = spellOut(alt, words) || asWritten(alt, words);
            const k = variantKey(word);
            if (seen.has(k)) return;
            seen.add(k);
            out.push(word);
        });
        return out;
    }

    /**
     * Human-readable expected answer for one blank: the English answer in
     * whole words, values with their units. `lang` is kept for the callers;
     * the key stays English in a Greek hub because the report it checks is
     * English. `location` (optional) lets a stem be spelt out from the
     * location's own texts. Returns '' for an open blank — the caller decides
     * how to say "no single correct answer", because that phrasing is a
     * translated UI string and answer-key.js holds none.
     */
    function expectedText(spec, lang, location) {
        if (spec === null || spec === undefined) return '';
        // "8 minutes", but "6°C", "15%" and "4/10".
        const unit = spec.unit ? (/^[%/°]/.test(String(spec.unit)) ? '' : ' ') + spec.unit : '';
        if (spec.num) {
            const tol = typeof spec.num.tol === 'number' ? spec.num.tol : 0;
            return String(spec.num.value) + unit + (tol > 0 ? ' (±' + tol + ')' : '');
        }
        if (spec.range) return spec.range.min + '–' + spec.range.max + unit;
        if (spec.accept) {
            const words = location ? locationWords(location) : '';
            const list = readableAlternatives(spec, words);
            if (list.length) return list.join(' / ');
            // Nothing readable in English (an authoring slip): the raw lists
            // rather than an empty cell where an answer exists.
            const acc = spec.accept || {};
            return ((acc.en && acc.en.length) ? acc.en : (acc.el || [])).join(' / ');
        }
        return '';
    }

    /**
     * One answer the key accepts, for the student's result screen.
     * English, as the report is written in every class: the number with its
     * unit, the range, or the key's first wording, and the whole word when
     * that first wording is a stem of the second ("comm", "communication").
     * With the station it is written as the station writes it, like the
     * teacher's key: "Harrington", and "oxidised" for the stem "oxid".
     * '' for an open blank.
     */
    function firstAnswer(spec, location) {
        if (spec === null || spec === undefined) return '';
        // "8 minutes", but "6°C", "15%" and "4/10", as in expectedText.
        const unit = spec.unit ? (/^[%/°]/.test(String(spec.unit)) ? '' : ' ') + spec.unit : '';
        if (spec.num) return String(spec.num.value) + unit;
        if (spec.range) return spec.range.min + '–' + spec.range.max + unit;
        const acc = spec.accept || {};
        const list = (acc.en && acc.en.length) ? acc.en : (acc.el || []);
        const first = String(list[0] == null ? '' : list[0]);
        const second = String(list[1] == null ? '' : list[1]);
        const word = first && second.length > first.length && second.startsWith(first) ? second : first;
        const words = location ? locationWords(location) : '';
        return spellOut(word, words) || asWritten(word, words);
    }

    /** The authored hint for one blank in `lang`, or ''. */
    function hintText(spec, lang) {
        const h = spec && spec.hint;
        if (!h) return '';
        return (lang === 'el' ? h.el : h.en) || h.en || h.el || '';
    }

    // =====================================================================
    // Reconstruction — recovering each blank's value from the report text.
    // =====================================================================
    //
    // app.js serializes the filled template by replacing every <input> with its
    // value (or '___' when empty), every checkbox with '[X]'/'[ ]', <br> with a
    // newline and the <hr> that a run of '═' became with '\n---\n', then
    // collapsing runs of 3+ newlines and trimming.
    //
    // So the report is the template with known static runs of prose between
    // unknown values. Walking those static runs left to right recovers the
    // values between them.

    /**
     * Per-blank values in template order, or null when the report cannot be
     * aligned with the template with certainty.
     *
     * Returns null (never a guess) when the report came from a different
     * version of the template, from a custom scenario, or from the freeform
     * textarea — all of which are normal, and all of which the caller handles
     * by showing the key alone.
     *
     * @param {string} template
     * @param {string} responseText
     * @returns {string[]|null}
     */
    function reconstructBlanks(template, responseText) {
        const spans = reconstructBlankSpans(template, responseText);
        return spans ? spans.map((s) => s.value) : null;
    }

    /**
     * The same alignment, WITH the character positions it walks anyway.
     *
     * The grading pane numbers the key's rows, but the report beside them was
     * one undifferentiated block of prose: a teacher matching "3. System
     * pressure" to whatever the team typed had to count blanks by eye across
     * both columns at once (reported from use as "very hard, if not
     * impossible"). The walker below always knew where each value sits in the
     * report text; returning the spans lets the pane mark the report inline
     * with the SAME row numbers, so the two columns finally read in parallel.
     *
     * One walker for both callers — a second copy of the walker loop would be the
     * off-by-one drift answer-key.js exists to prevent.
     *
     * @returns {Array<{start:number,end:number,value:string}>|null}
     *   start/end index the ORIGINAL responseText (trimmed of the serializer's
     *   surrounding whitespace); value matches reconstructBlanks exactly,
     *   i.e. '' for a blank the team left as '___'.
     */
    function reconstructBlankSpans(template, responseText) {
        const tpl = String(template == null ? '' : template);
        const text = String(responseText == null ? '' : responseText);
        if (!tpl || !text) return null;

        let blanks = 0;
        const skeleton = tpl.split('\n').map((rawLine) => (
            rawLine.replace(/═+/g, '\n---\n').replace(/(___+|\[ \]|\[X\])/g, (tok) => {
                if (tok.charAt(0) === '_') { blanks++; return BLANK; }
                return CHECK;
            })
        )).join('\n');
        if (blanks === 0) return null;

        // Splitting on the sentinel must yield exactly one part more than there
        // are blanks. It will not if the template itself contains the sentinel
        // character — vanishingly unlikely in authored prose, but the cost of
        // being wrong here is a key rendered one row out of step, so it is
        // checked rather than assumed.
        const parts = skeleton.split(BLANK);
        if (parts.length - 1 !== blanks) return null;

        const spans = [];
        let pos = 0;
        for (let i = 0; i < parts.length; i++) {
            const found = findStatic(text, parts[i], pos, i === parts.length - 1);
            if (!found) return null;
            if (i > 0) {
                const raw = text.slice(pos, found.start);
                const lead = raw.length - raw.replace(/^\s+/, '').length;
                const trail = raw.length - raw.replace(/\s+$/, '').length;
                const value = raw.trim();
                spans.push({
                    start: pos + lead,
                    end: found.start - (value === '' ? 0 : trail),
                    // An empty input serialized to '___'; give the caller ''
                    // back so it never renders three underscores as if the
                    // team had typed them. The span still covers the '___'
                    // so an inline marker has somewhere to land.
                    value: value === '___' ? '' : value,
                });
            }
            pos = found.end;
        }
        return spans;
    }

    /**
     * Locate one static run of template prose in the report at or after
     * `from`, returning where it starts and ends. null when it is not there.
     */
    function findStatic(text, segment, from, isLast) {
        if (segment.replace(/\s+/g, '') === '') {
            // No prose to anchor on. At the very end of the template that just
            // means the last blank runs to the end of the report.
            if (isLast) return { start: text.length, end: text.length };
            // In the middle it means two blanks with nothing but whitespace
            // between them. A text input's value can never contain a newline,
            // so when that whitespace spans a line break the split is still
            // unambiguous — the value ends at the break.
            if (segment.indexOf('\n') !== -1) {
                const nl = text.indexOf('\n', from);
                return nl === -1 ? null : { start: nl, end: nl + 1 };
            }
            // Two blanks side by side on one line: genuinely ambiguous.
            return null;
        }

        const chunks = segment.split(CHECK);
        let cursor = from;
        let start = null;
        for (let i = 0; i < chunks.length; i++) {
            const chunk = chunks[i];
            if (chunk.replace(/\s+/g, '') === '') {
                if (i < chunks.length - 1) cursor += CHECK_WIDTH;
                continue;
            }
            const hit = looseIndexOf(text, chunk, cursor);
            if (!hit) return null;
            if (start === null) start = hit.start;
            cursor = hit.end;
            if (i < chunks.length - 1) cursor += CHECK_WIDTH;
        }
        if (start === null) start = cursor;
        return { start, end: cursor };
    }

    /**
     * indexOf that tolerates the whitespace the serializer normalised away
     * (the 3+ newline collapse, the trailing trim). Returns the match's start
     * AND end — the loose match can be a different length from the needle, and
     * assuming otherwise walks the cursor into the middle of the next value.
     */
    function looseIndexOf(hay, needle, from) {
        const direct = hay.indexOf(needle, from);
        if (direct !== -1) return { start: direct, end: direct + needle.length };
        const pattern = needle
            .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            .replace(/\s+/g, '\\s+');
        let re;
        try { re = new RegExp(pattern, 'g'); } catch (e) { return null; }
        re.lastIndex = from;
        const m = re.exec(hay);
        return m ? { start: m.index, end: m.index + m[0].length } : null;
    }

    // =====================================================================
    // The one call the Hub makes.
    // =====================================================================

    /**
     * Build the full mirror for one submitted report.
     *
     * @param {object} location  a scenario location (needs writingTask.scaffolding.high)
     * @param {string} responseText  the submitted report, or ''
     * @param {string} lang  'en' | 'el'
     * @returns {{rows: Array, aligned: boolean, counts: object}|null}
     *          null when the location has no authored answer key at all.
     */
    function buildMirror(location, responseText, lang) {
        const high = location
            && location.writingTask
            && location.writingTask.scaffolding
            && location.writingTask.scaffolding.high;
        const answers = high && high.answers;
        const template = high && high.template;
        if (!Array.isArray(answers) || !answers.length || typeof template !== 'string') return null;

        const labels = blankLabels(template);
        // A template whose blank count no longer matches its answers array has
        // been edited without its key. Showing a key that is off by one is the
        // exact failure the whole module is built to avoid.
        if (labels.length !== answers.length) return null;

        const spans = reconstructBlankSpans(template, responseText);
        const values = spans && spans.map((s) => s.value);
        const aligned = Array.isArray(values) && values.length === answers.length;

        const counts = { correct: 0, wrong: 0, empty: 0, open: 0, factual: 0 };
        const rows = answers.map((spec, i) => {
            const value = aligned ? values[i] : null;
            const status = aligned ? gradeBlank(spec, value) : (spec == null ? 'open' : 'unknown');
            if (spec != null) counts.factual++;
            if (counts[status] !== undefined) counts[status]++;
            return {
                index: i,
                label: labels[i] || '',
                expected: expectedText(spec, lang, location),
                hint: hintText(spec, lang),
                open: spec == null,
                value: value,
                status: status,
            };
        });
        // Spans ride along only when the alignment is certain, for the
        // same reason the team's values do: an inline marker on the wrong
        // stretch of prose would mislead worse than no marker.
        return { rows, aligned, counts, spans: aligned ? spans : null };
    }

    const api = {
        blankLabels,
        shownLabels,
        gradeBlank,
        expectedText,
        readableAlternatives,
        firstAnswer,
        hintText,
        reconstructBlanks,
        reconstructBlankSpans,
        buildMirror,
    };

    global.AnswerKey = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
