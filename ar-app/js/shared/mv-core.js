/**
 * mv-core.js — the small helpers every page shares, on one namespace:
 * window.MV.
 *
 * The pages have no module system: each <script> tag publishes what it offers
 * on window, and the order of the tags is the dependency graph
 * (docs/ARCHITECTURE.md). Helpers that several files needed were therefore
 * copied into each of them, and the copies drifted. This file holds one copy
 * of each, and every page loads it near the top, right after its CSP reporter
 * and its handlers file, before any script that uses it. Nothing here runs at
 * load beyond defining the functions, one click listener (MV.html.opener) and,
 * in a browser that does not know `inert`, what stands in for it,
 * and nothing here reads another script's global except at call time.
 *
 *   MV.html.opener()
 *       The control a card should hand focus back to: the focused element, or,
 *       when focus is on the page itself (Safari does not focus a button it
 *       clicks or taps), the control clicked in the last 3 seconds.
 *
 *   MV.json.parseStored(key, fallback)
 *       Read a JSON value from localStorage without ever throwing. Invalid
 *       JSON gives the fallback, and so does valid JSON of the wrong shape:
 *       JSON.parse('42') succeeds and the caller's .forEach throws one line
 *       later, so the parsed value is checked against the fallback's shape (an
 *       array for an array, a plain object for an object). A missing key, an
 *       empty string and JSON null give the fallback too.
 *       Also published as the global function safeParseStored, the name the
 *       pages call it by.
 *
 *   MV.html.escape(value, opts)
 *       Text made safe for innerHTML: & < > " ' become &amp; &lt; &gt; &quot;
 *       &#39;, and null or undefined becomes ''. A few callers have always
 *       escaped less, and their output is kept exactly as it was by options:
 *         apostrophe: false   leave ' as it is
 *         quote: false        leave " as it is
 *         nullText: true      write null and undefined as String() does
 *                             ("null", "undefined")
 *       Anything that is not an object in the place of opts is ignored, so
 *       the function can be handed to .map().
 *
 *   MV.csv.cell(value, opts)
 *       One cell of an export's CSV. Text that starts with = + - @, a tab or a
 *       CR gets a leading apostrophe, so a spreadsheet does not run it as a
 *       formula; a cell holding a comma, a quote, a LF or a CR is quoted, with
 *       its quotes doubled (RFC 4180). By default null and undefined are blank,
 *       a finite number is written as a number, NaN and the infinities are
 *       blank, and a boolean is "true" or "false". The writers that differ say
 *       so with options:
 *         numbers: 'text'     a number is text like any other (so -3 is
 *                             guarded as '-3, NaN is "NaN")
 *         booleans: [t, f]    the words for true and false
 *         nullText: true      null and undefined as String() writes them
 *         quote: 'always'     quote every cell
 *         quoteCR: false      a lone CR does not make the cell quoted
 *         numericOnly: true   a numeric column: a finite number, or text that
 *                             is a plain decimal number (spaces around it
 *                             allowed), written as that number; anything else
 *                             is blank
 *       The research archive's CSV writer (js/research-archive.js,
 *       scripts/research-archive-lib.mjs) is NOT one of these and must never
 *       use this: its output is checked against the study files' checksums.
 *
 *   MV.i18n.makeT(table, opts)
 *       A translator t(key, fallback) over a table of { en, el, … } entries.
 *       `table` is the table, or a function returning it at each call (for a
 *       table that loads later, such as LoginI18n's). For a key the table has,
 *       the entry's value in opts.lang() is returned, or its English value
 *       when that one counts as missing:
 *         missing: 'nullish'  null or undefined (the default, as with ??)
 *         missing: 'empty'    also ''
 *         missing: 'falsy'    anything falsy (as with ||)
 *         fallbackLast: true  and when the English one is falsy too, the
 *                             caller's fallback
 *       For a key the table lacks, opts.onMissingKey(key, fallback) is
 *       returned when given, else the fallback. MV.i18n.keyIfNoFallback is the
 *       common onMissingKey: the fallback, or the key itself when there is
 *       none. opts.lang is read only once a key is found.
 *       MV.i18n.loginMap() and MV.i18n.loginLang() read js/login-i18n.js's
 *       window.LoginI18n at call time, and MV.i18n.loginT is the translator
 *       over it that several student modules share.
 *
 * Run in Node, the file exports the same object (module.exports), for the
 * unit tests.
 */
(function (global) {
    'use strict';

    // ── MV.json ─────────────────────────────────────────────────────────────

    function parseStored(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return fallback;
            const parsed = JSON.parse(raw);
            if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : fallback;
            if (fallback && typeof fallback === 'object') {
                return (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
                    ? parsed : fallback;
            }
            return parsed == null ? fallback : parsed;
        } catch (e) {
            return fallback;
        }
    }

    // ── MV.html ─────────────────────────────────────────────────────────────

    const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const ESCAPED = {
        all: /[&<>"']/g,
        noApostrophe: /[&<>"]/g,
        noQuote: /[&<>']/g,
        neither: /[&<>]/g,
    };
    const NO_OPTS = {};
    const optsOf = (opts) => ((opts && typeof opts === 'object') ? opts : NO_OPTS);

    function escapeHtml(value, opts) {
        const o = optsOf(opts);
        if (value == null && !o.nullText) return '';
        const re = o.quote === false
            ? (o.apostrophe === false ? ESCAPED.neither : ESCAPED.noQuote)
            : (o.apostrophe === false ? ESCAPED.noApostrophe : ESCAPED.all);
        return String(value).replace(re, (c) => ENTITIES[c]);
    }

    // ── MV.csv ──────────────────────────────────────────────────────────────

    const FORMULA_START = /^[=+\-@\t\r]/;
    const PLAIN_NUMBER = /^\s*-?\d+(\.\d+)?(e[+-]?\d+)?\s*$/i;

    function csvCell(value, opts) {
        const o = optsOf(opts);
        if (o.numericOnly) {
            if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
            if (typeof value === 'string' && PLAIN_NUMBER.test(value)) return String(Number(value));
            return '';
        }
        if (value == null && !o.nullText) return '';
        if (typeof value === 'boolean' && o.booleans) return value ? o.booleans[0] : o.booleans[1];
        if (typeof value === 'number' && o.numbers !== 'text') return Number.isFinite(value) ? String(value) : '';
        let s = String(value);
        if (FORMULA_START.test(s)) s = "'" + s;
        const quoted = o.quote === 'always'
            || s.includes(',') || s.includes('"') || s.includes('\n')
            || (o.quoteCR !== false && s.includes('\r'));
        return quoted ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    // ── MV.i18n ─────────────────────────────────────────────────────────────

    function makeT(table, opts) {
        const o = optsOf(opts);
        const missing = o.missing || 'nullish';
        return function t(key, fallback) {
            const tbl = typeof table === 'function' ? table() : table;
            const entry = tbl && tbl[key];
            if (entry) {
                const v = entry[o.lang ? o.lang() : 'en'];
                let out;
                if (missing === 'falsy') out = v || entry.en;
                else if (missing === 'empty') out = (v != null && v !== '') ? v : entry.en;
                else out = v ?? entry.en;
                return o.fallbackLast ? (out || fallback) : out;
            }
            return o.onMissingKey ? o.onMissingKey(key, fallback) : fallback;
        };
    }

    const keyIfNoFallback = (key, fallback) => (fallback != null ? fallback : key);
    const loginMap = () => global.LoginI18n && global.LoginI18n.map;
    const loginLang = () => global.LoginI18n.getLanguage();

    // Safari does not focus a button it clicks or taps, so a card opened by a click asks for
    // the control pressed last; focus wins where there is one, and the press is kept 3 s.
    let pressed = null;
    let pressedAt = 0;
    if (global.document && typeof global.document.addEventListener === 'function') {
        global.document.addEventListener('click', (e) => {
            const el = e.target && e.target.closest
                && e.target.closest('button, a[href], summary, [role="button"], input, select, textarea');
            if (el) { pressed = el; pressedAt = Date.now(); }
        }, true);
    }
    function currentOpener() {
        const doc = global.document;
        const active = doc.activeElement;
        if (active && active !== doc.body) return active;
        return pressed && pressed.isConnected && Date.now() - pressedAt < 3000 ? pressed : active;
    }

    // Chrome before 102 and Safari before 15.5 do not know `inert`, and the
    // page behind an open card went on answering taps and the Tab key there.
    if (global.document && global.HTMLElement && !('inert' in global.HTMLElement.prototype)) {
        const rule = global.document.createElement('style');
        rule.textContent = '[inert], [inert] * { pointer-events: none !important; user-select: none !important; -webkit-user-select: none !important; }';
        global.document.head.appendChild(rule);
        global.document.addEventListener('focusin', (e) => {
            if (e.target.closest && e.target.closest('[inert]')) e.target.blur();
        }, true);
    }

    // Only undo inert attributes added by the card, including on siblings of its ancestors.
    function focusCard(card, target, opener = currentOpener()) {
        const paused = [];
        for (let node = card; node.parentElement && node !== global.document.body; node = node.parentElement) {
            for (const sibling of node.parentElement.children) {
                if (sibling === node || sibling.hasAttribute('inert') || /^(SCRIPT|STYLE|LINK)$/.test(sibling.tagName)) continue;
                if (sibling.matches('#update-banner, #build-badge, .attn-toast, .dash-toast')) continue;
                sibling.setAttribute('inert', '');
                paused.push(sibling);
            }
        }
        target.focus({ preventScroll: true });
        card.scrollIntoView({ block: 'start' });
        return () => {
            for (const sibling of paused) sibling.removeAttribute('inert');
            if (opener && opener.isConnected !== false) opener.focus();
        };
    }

    const MV = {
        json: { parseStored },
        html: { escape: escapeHtml, focusCard, opener: currentOpener },
        csv: { cell: csvCell },
        i18n: {
            makeT,
            keyIfNoFallback,
            loginMap,
            loginLang,
            loginT: makeT(loginMap, { lang: loginLang }),
        },
    };

    global.MV = MV;
    // The name the pages have always called it by.
    global.safeParseStored = parseStored;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = MV;
    }
})(typeof window !== 'undefined' ? window : globalThis);
