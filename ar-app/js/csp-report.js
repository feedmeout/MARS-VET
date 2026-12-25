/**
 * csp-report.js: report Content-Security-Policy violations.
 *
 * firebase.json enforces a script policy (script-src, without
 * 'unsafe-inline') and keeps the rest of the policy report-only. Either way
 * the browser fires a `securitypolicyviolation` event on the document for each
 * violation. The project is on the Spark plan, with no Cloud Functions, so
 * there is no server to name in report-uri or report-to: the page reports the
 * violation itself, through the app's error reports (js/error-reporting.js,
 * the client_errors collection), whose rules already take this shape.
 *
 * What a report holds, and nothing else:
 *   message  the directive, what it blocked (an origin only, or the browser's
 *            word for it: inline, eval, wasm-eval, data, blob) and whether the
 *            policy was enforced or report-only;
 *   stack    the file that caused it (origin and path, no query string or
 *            fragment) with line and column;
 *   url      the page's origin and path, no query string or fragment;
 *   and, as on every error report, the browser, the time, the page language
 *   and the build. No session id, no teacher id, no code sample, nothing the
 *   student typed.
 *
 * A violation is reported once per page load, at most PAGE_CAP of them per
 * page load, and once per tab per day (sessionStorage remembers what was
 * sent). Violations caused by a browser extension are not reported.
 *
 * The page's error reporter takes the report where the page has one; it
 * applies the consent, guest-mode and Do Not Track rules and the sign-in wait
 * as for any error. A page without one (student-progress.html, the
 * questionnaire, the paper kiosk, the analytics dashboard, the demo pages)
 * leaves the report in the reporter's own offline buffer, only for a device
 * whose student has consented, and the next page with the reporter sends it.
 *
 * Loaded as a classic script near the top of every page, before anything
 * that could be refused, and never throws.
 */
(function () {
    'use strict';

    if (window.MarsvetCspReport) return;

    var PAGE_CAP = 5;
    var DAY_MS = 24 * 60 * 60 * 1000;
    var SENT_KEY = 'marsvet_csp_sent';
    var SENT_MAX = 50;
    // js/error-reporting.js: its offline buffer and the cap it keeps on it.
    var QUEUE_KEY = 'marsvet_error_queue';
    var QUEUE_MAX = 50;
    var KEYWORDS = ['inline', 'eval', 'wasm-eval', 'self', 'data', 'blob', 'trusted-types-policy', 'trusted-types-sink'];

    var seen = Object.create(null);
    var sentThisPage = 0;
    var waiting = [];

    function cut(str, max) {
        var s = String(str == null ? '' : str);
        return s.length > max ? s.slice(0, max) : s;
    }

    // An address reduced to its origin, or the browser's keyword for what was
    // blocked. Anything else becomes "other", never the address itself.
    function blockedOf(uri) {
        var s = String(uri || '').trim();
        if (!s) return 'none';
        var word = s.replace(/:$/, '').toLowerCase();
        if (KEYWORDS.indexOf(word) !== -1) return word;
        try {
            var u = new URL(s, location.href);
            if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin;
            return u.protocol.replace(/:$/, '');
        } catch (e) {
            return 'other';
        }
    }

    // An address without its query string and fragment. A file of the page's
    // own origin, or any http(s) address, keeps its path; anything else keeps
    // only its scheme.
    function fileOf(uri) {
        var s = String(uri || '').trim();
        if (!s) return '';
        try {
            var u = new URL(s, location.href);
            if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin + u.pathname;
            return u.protocol;
        } catch (e) {
            return '';
        }
    }

    function fromExtension(event) {
        var re = /^(chrome|moz|safari|safari-web|ms-browser)-extension:/i;
        return re.test(String(event.sourceFile || '')) || re.test(String(event.blockedURI || ''));
    }

    function pageAddress() {
        try { return location.origin + location.pathname; } catch (e) { return ''; }
    }

    function sentRecently(key) {
        try {
            var map = JSON.parse(sessionStorage.getItem(SENT_KEY) || '{}');
            var at = map && typeof map === 'object' ? map[key] : 0;
            return typeof at === 'number' && Date.now() - at < DAY_MS;
        } catch (e) {
            return false;
        }
    }

    function rememberSent(key) {
        try {
            var map = JSON.parse(sessionStorage.getItem(SENT_KEY) || '{}');
            if (!map || typeof map !== 'object' || Array.isArray(map)) map = {};
            map[key] = Date.now();
            var keys = Object.keys(map).sort(function (a, b) { return map[a] - map[b]; });
            while (keys.length > SENT_MAX) delete map[keys.shift()];
            sessionStorage.setItem(SENT_KEY, JSON.stringify(map));
        } catch (e) { /* storage unavailable: the per-page limits still hold */ }
    }

    function describe(event) {
        var directive = cut(event.effectiveDirective || event.violatedDirective || 'unknown', 64).split(' ')[0];
        var disposition = event.disposition === 'report' ? 'report-only' : 'enforced';
        var blocked = blockedOf(event.blockedURI);
        var file = fileOf(event.sourceFile);
        var line = Number(event.lineNumber) || 0;
        var column = Number(event.columnNumber) || 0;
        return {
            key: [directive, blocked, file, line].join('|'),
            message: cut('CSP ' + directive + ' blocked ' + blocked + ' (' + disposition + ')', 300),
            stack: cut((file || 'unknown source') + ':' + line + ':' + column, 600)
        };
    }

    // The same fields js/error-reporting.js writes, less the session and
    // teacher ids, for a page without the reporter.
    function payloadFor(report) {
        var payload = {
            errorType: 'csp-violation',
            message: report.message,
            stack: report.stack,
            url: cut(pageAddress(), 500),
            userAgent: cut(navigator.userAgent, 400),
            timestamp: new Date().toISOString(),
            language: cut(document.documentElement.lang || 'en', 16),
            appVersion: build()
        };
        return payload;
    }

    // The build that scripts/bump-version.mjs stamps on the page.
    function build() {
        try {
            return cut(document.querySelector('meta[name="marsvet-build"]').content || 'unknown', 64);
        } catch (e) { return 'unknown'; }
    }

    function consentedForBuffer() {
        try {
            if (localStorage.getItem('marsvet_guest_mode') === 'true') return false;
            if (window.MARSVET_doNotTrack && window.MARSVET_doNotTrack()) return false;
            var c = JSON.parse(localStorage.getItem('marsvet_research_consent') || 'null');
            return !!(c && c.dataCollection === true && !c.declined && !c.revoked);
        } catch (e) {
            return false;
        }
    }

    function buffer(report) {
        try {
            if (!consentedForBuffer()) return;
            var queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
            if (!Array.isArray(queue)) queue = [];
            queue.push(payloadFor(report));
            localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-QUEUE_MAX)));
        } catch (e) { /* storage unavailable: dropped */ }
    }

    function reporter() {
        var r = window.MarsvetErrorReporting;
        return r && typeof r.reportCsp === 'function' ? r : null;
    }

    function deliver(report) {
        var r = reporter();
        if (r) {
            try { r.reportCsp(report.message, report.stack); } catch (e) { /* never throw */ }
        } else {
            waiting.push(report);
        }
    }

    // The reporter loads after this file, so a violation from the first
    // moments of the page waits for it; once the page has loaded, a page that
    // has no reporter buffers what is waiting.
    function settle() {
        try {
            var list = waiting;
            waiting = [];
            var r = reporter();
            list.forEach(function (report) {
                if (r) {
                    try { r.reportCsp(report.message, report.stack); } catch (e) { /* never throw */ }
                } else {
                    buffer(report);
                }
            });
        } catch (e) { /* never throw */ }
    }

    function onViolation(event) {
        try {
            if (fromExtension(event)) return;
            var report = describe(event);
            if (seen[report.key]) return;
            seen[report.key] = true;
            if (sentThisPage >= PAGE_CAP) return;
            if (sentRecently(report.key)) return;
            sentThisPage++;
            rememberSent(report.key);
            try { console.warn('[CSP] ' + report.message + ' at ' + report.stack); } catch (e) { /* no console */ }
            deliver(report);
            if (document.readyState === 'complete') setTimeout(settle, 0);
        } catch (e) { /* never throw */ }
    }

    try {
        document.addEventListener('securitypolicyviolation', onViolation);
        window.addEventListener('load', function () { setTimeout(settle, 0); });
    } catch (e) { /* never throw */ }

    window.MarsvetCspReport = {
        // For the unit tests: what a violation event would be reported as.
        describe: describe,
        payloadFor: payloadFor
    };
})();
