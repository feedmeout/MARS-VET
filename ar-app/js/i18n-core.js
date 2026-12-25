/**
 * i18n-core.js: the language layer of the teacher pages (window.MarsI18n).
 *
 * One layer for every teacher surface: the hub (hub.html and its scripts),
 * the live dashboard (teacher-dashboard/), the analytics dashboard
 * (analytics/teacher-dashboard.html) and the teacher sign-in page. The teacher
 * side is bilingual (English and Greek), and the layer is to be reused by the
 * later products for
 * primary and secondary schools (MARS-PET, MARS-SET). So nothing in this file
 * knows about MARS-VET's screens: it holds the language choice, the merged
 * string tables, the walker that swaps marked-up text, and the date and time
 * formats. The strings live in tables that each page loads after this file:
 *
 *   js/hub-i18n.js                     the hub (keys hub.*, team.*, …)
 *   teacher-dashboard/dashboard-i18n.js the live dashboard (keys dash.*)
 *   analytics/teacher-dashboard.html   the analytics dashboard (TD_I18N, td.*)
 *
 * A table is a flat object { key: { en: '…', el: '…' } } handed to
 * MarsI18n.addTable(table, name). docs/architecture/10-i18n-content.md,
 * section "The teacher language layer", says how a new product adds its own.
 *
 * WHICH LANGUAGE. The choice is stored under the key the whole app shares,
 * `marsvet_language` ('en' | 'el'), so the hub, both dashboards, the sign-in
 * page and the student app on the same device agree. With nothing stored, a
 * teacher page follows the browser's first language (Greek → 'el', anything
 * else → 'en') and stores nothing: the student app keeps English until a
 * student or teacher picks a language (docs/AR_SCENE_PLAYBOOK.md section 8),
 * so a teacher's first visit never decides a student's language.
 *
 * THE SWITCH. The same «ΕΛ | EN» switch as the student pages (lang-switch.css,
 * js/lang-switch.js), each option calling MarsI18n.choose('el' | 'en'). A
 * choice is stored, applied to the page, announced with the document event
 * `marsvet-language-changed` (pages re-render their script-built parts on
 * it), and reaches the other open teacher pages of the browser through the
 * `storage` event (the analytics dashboard in the hub's frame included).
 *
 * THE WALKER. apply(root) swaps the text of [data-i18n] (textContent),
 * [data-i18n-html] (innerHTML, for strings that carry <strong>),
 * [data-i18n-aria-label], [data-i18n-title], [data-i18n-placeholder] and the
 * document <title data-i18n>, stamps <html lang>, and marks the switch.
 * A key missing from every table leaves the element as it is; a key whose
 * Greek is missing falls back to English. Both would show English on a Greek
 * page, which the suite forbids (tests/unit/teacher-i18n-tables.test.mjs and
 * the e2e spec teacher-greek-coverage.spec.mjs).
 *
 * DATES AND TIMES. formatDate / formatTime / formatDateTime use the page's
 * language: Greek as 'el-GR' on a 24-hour clock; English in the browser's own
 * English format, or the UK's when the browser is not English ('en' alone is
 * the US's: on a Greek browser 2 December read 12/2/2026).
 */
(function (w) {
    'use strict';
    if (w.MarsI18n) return;

    var d = w.document;
    var LANGS = ['en', 'el'];
    var STORAGE_KEY = 'marsvet_language';
    var EVENT = 'marsvet-language-changed';
    var map = Object.create(null);
    var tableNames = [];

    function norm(l) { return (l === 'el' || l === 'en') ? l : null; }

    /** The language stored on this device, or null when none was chosen. */
    function stored() {
        try { return norm(w.localStorage.getItem(STORAGE_KEY)); } catch (e) { return null; }
    }

    /** The browser's first language: 'el' for Greek, 'en' for anything else. */
    function browserLang() {
        try {
            var nav = w.navigator || {};
            var prefs = (nav.languages && nav.languages.length) ? nav.languages : [nav.language || ''];
            return /^el\b/i.test(String(prefs[0] || '')) ? 'el' : 'en';
        } catch (e) { return 'en'; }
    }

    /** The page's language: the stored choice, else the browser's language. */
    function lang() { return stored() || browserLang(); }

    /** Add a table of { key: { en, el } }; a later table wins on a shared key. */
    function addTable(table, name) {
        if (!table || typeof table !== 'object') return map;
        Object.keys(table).forEach(function (k) { map[k] = table[k]; });
        if (name) tableNames.push(String(name));
        return map;
    }

    function has(key) { return Object.prototype.hasOwnProperty.call(map, key); }

    /** Put {name} values into a string; an unknown {name} stays as it is. */
    function fill(s, params) {
        if (!params || s == null) return s;
        return String(s).replace(/\{(\w+)\}/g, function (m, k) {
            return Object.prototype.hasOwnProperty.call(params, k) && params[k] != null ? String(params[k]) : m;
        });
    }

    /**
     * The string for `key` in the page's language. `fallback` (the English
     * the call site carries) is used only for a key no table defines.
     */
    function t(key, fallback, params) {
        var entry = map[key];
        var l = lang();
        var s;
        if (entry) s = (entry[l] != null && entry[l] !== '') ? entry[l] : entry.en;
        else s = (fallback != null) ? fallback : key;
        return params ? fill(s, params) : s;
    }

    /** The entry's text in `l` (default: the page's language). */
    function pick(entry, l) {
        if (!entry) return '';
        var x = norm(l) || lang();
        return (entry[x] != null && entry[x] !== '') ? entry[x] : (entry.en || '');
    }

    function each(root, sel, fn) {
        var scope = root || d;
        if (!scope || typeof scope.querySelectorAll !== 'function') return;
        Array.prototype.forEach.call(scope.querySelectorAll(sel), fn);
        if (scope !== d && scope.matches && scope.matches(sel)) fn(scope);
    }

    /** Swap the marked-up text of `root` (default: the document). */
    function apply(root, langOverride) {
        var l = norm(langOverride) || lang();
        var res = function (key) {
            var e = map[key];
            if (!e) return null;
            return (e[l] != null && e[l] !== '') ? e[l] : e.en;
        };
        if (!root || root === d) {
            if (d.documentElement) d.documentElement.lang = l;
        }
        each(root, '[data-i18n]', function (el) {
            var v = res(el.getAttribute('data-i18n'));
            if (v != null && el.tagName !== 'TITLE') el.textContent = v;
        });
        each(root, '[data-i18n-html]', function (el) {
            var v = res(el.getAttribute('data-i18n-html'));
            if (v != null) el.innerHTML = v;
        });
        each(root, '[data-i18n-aria-label]', function (el) {
            var v = res(el.getAttribute('data-i18n-aria-label'));
            if (v != null) el.setAttribute('aria-label', v);
        });
        each(root, '[data-i18n-title]', function (el) {
            var v = res(el.getAttribute('data-i18n-title'));
            if (v != null) el.title = v;
        });
        each(root, '[data-i18n-placeholder]', function (el) {
            var v = res(el.getAttribute('data-i18n-placeholder'));
            if (v != null) el.placeholder = v;
        });
        if (!root || root === d) {
            var titleEl = d.querySelector('title[data-i18n]');
            if (titleEl) {
                var tv = res(titleEl.getAttribute('data-i18n'));
                if (tv != null) d.title = tv;
            }
        }
        if (w.MarsvetLangSwitch && typeof w.MarsvetLangSwitch.paint === 'function') {
            w.MarsvetLangSwitch.paint(l);
        }
        return l;
    }

    function announce(l) {
        try {
            d.dispatchEvent(new w.CustomEvent(EVENT, { detail: { lang: l, source: 'teacher' } }));
        } catch (e) { /* an old browser: the page keeps its text until reload */ }
    }

    /** Store a language, apply it and tell the page. */
    function setLang(l) {
        var x = norm(l);
        if (!x) return lang();
        try { w.localStorage.setItem(STORAGE_KEY, x); } catch (e) { /* this page only */ }
        apply(d, x);
        announce(x);
        return x;
    }

    /**
     * The «ΕΛ | EN» switch: the option in use changes nothing (and stores
     * nothing, so a first visit that follows the browser stays unstored).
     */
    function choose(l) {
        var x = norm(l);
        if (!x || x === lang()) return lang();
        return setLang(x);
    }

    // ---- Dates and times --------------------------------------------------

    function locale(l) {
        var x = norm(l) || lang();
        if (x === 'el') return 'el-GR';
        try {
            var nav = w.navigator || {};
            var first = String((nav.languages && nav.languages[0]) || nav.language || '');
            if (/^en\b/i.test(first)) return first;
        } catch (e) { /* the default below */ }
        return 'en-GB';
    }

    function toDate(v) {
        if (v == null) return null;
        if (v instanceof Date) return v;
        if (typeof v.toDate === 'function') { try { return v.toDate(); } catch (e) { return null; } }
        if (typeof v === 'object' && typeof v.seconds === 'number') return new Date(v.seconds * 1000);
        var dt = new Date(v);
        return isNaN(dt.getTime()) ? null : dt;
    }

    function opts(base, extra) {
        var o = {};
        Object.keys(base || {}).forEach(function (k) { o[k] = base[k]; });
        Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; });
        if (lang() === 'el' && (o.hour || o.timeStyle)) o.hourCycle = 'h23';
        return o;
    }

    /** '2/12/2026' / '12/2/2026' (en-US) */
    function formatDate(v, extra) {
        var dt = toDate(v);
        if (!dt) return '';
        try { return dt.toLocaleDateString(locale(), opts({}, extra)); } catch (e) { return dt.toDateString(); }
    }

    /** '17:35' in Greek; the browser's English format in English. */
    function formatTime(v, extra) {
        var dt = toDate(v);
        if (!dt) return '';
        try { return dt.toLocaleTimeString(locale(), opts({ hour: '2-digit', minute: '2-digit' }, extra)); } catch (e) { return dt.toTimeString().slice(0, 5); }
    }

    /** '2/12/2026, 17:35:56' in Greek. */
    function formatDateTime(v, extra) {
        var dt = toDate(v);
        if (!dt) return '';
        var base = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' };
        try { return dt.toLocaleString(locale(), opts(base, extra)); } catch (e) { return dt.toString(); }
    }

    /** A number in the page's language (Greek: 1.234,5). */
    function formatNumber(n, extra) {
        try { return Number(n).toLocaleString(locale(), extra || {}); } catch (e) { return String(n); }
    }

    // ---- Keep pages in step ----------------------------------------------

    // Another teacher page of the browser (or the hub around the analytics
    // frame) stored a new choice: follow it.
    try {
        w.addEventListener('storage', function (e) {
            if (!e || e.key !== STORAGE_KEY) return;
            var l = apply(d);
            announce(l);
        });
    } catch (e) { /* no storage events: each page keeps its own */ }

    // The words every teacher page shares (the default buttons of the app's
    // dialogs, js/ui-dialogs.js), in the teacher's voice. A product's own
    // table may override them.
    addTable({
        'common.cancel':       { en: 'Cancel',         el: 'Ακύρωση' },
        'common.confirmTitle': { en: 'Please confirm', el: 'Επιβεβαίωση' },
        'common.close':        { en: 'Close',          el: 'Κλείσιμο' }
    }, 'common');

    function boot() { apply(d); }
    if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', boot);
    else boot();

    w.MarsI18n = {
        STORAGE_KEY: STORAGE_KEY,
        EVENT: EVENT,
        LANGS: LANGS.slice(),
        lang: lang,
        stored: stored,
        browserLang: browserLang,
        addTable: addTable,
        tables: function () { return tableNames.slice(); },
        map: map,
        has: has,
        t: t,
        pick: pick,
        fill: fill,
        apply: apply,
        set: setLang,
        choose: choose,
        locale: locale,
        formatDate: formatDate,
        formatTime: formatTime,
        formatDateTime: formatDateTime,
        formatNumber: formatNumber
    };
})(window);
