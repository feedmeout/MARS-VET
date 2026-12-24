/**
 * boot-watchdog.js — say something when a blocked third party freezes the page.
 *
 * THE PROBLEM, MEASURED. Every page loaded the Firebase SDK as ordinary
 * synchronous <script src> tags from www.gstatic.com, none deferred. A
 * synchronous script in the head blocks the HTML parser until it arrives. If
 * it never arrives, the parser never resumes.
 *
 * The SDK is now served from this site (vendor/firebase/), which leaves
 * synchronous third-party <script src> tags — 0 of them across the app's HTML
 * (not counting the CDN fallbacks three teacher pages write only when a vendored
 * library is missing).
 * The watchdog stays: the same SDK tags still block the parser, and a network
 * that stalls rather than refuses (a captive portal, a half-open socket, a
 * first load of the SDK's 540 KB on a slow school connection) holds this
 * site's own files as well, with the same blank page as the result.
 *
 * With every third-party origin left HANGING (a request that is dropped rather
 * than refused — the ordinary school-firewall configuration), nine of eleven
 * pages sat in readyState "loading" for as long as they were watched, and four
 * of them rendered NOTHING AT ALL: zero characters of text, zero controls. The
 * teacher hub, the AR scene viewer and both dashboards were blank white
 * screens with no explanation and no way to act.
 *
 * A refused request is not the dangerous case — it fails in milliseconds and
 * the page carries on. A dropped one is, and that is the case a classroom
 * network produces: EU schools routinely block Google origins on data-protection
 * grounds, and content filters drop rather than reject.
 *
 * WHAT THE WATCHDOG DOES, AND WHAT IT DELIBERATELY DOES NOT. It does not try to
 * make the app work without Firebase — it cannot, and is not expected to. It makes
 * the page explain itself instead of showing nothing. After a grace period, if
 * the document is still stuck mid-parse, it paints a plain panel saying the
 * page cannot reach Google's servers, that the cause is usually a blocked or slow
 * network, and offering a retry.
 *
 * WHY A TIMER WORKS HERE, which is the whole basis of the approach and was
 * verified before writing it rather than assumed: the parser stalls on the
 * script, but the EVENT LOOP does not. A timer registered before the blocking
 * tag still fires on schedule, and a node appended from that callback is
 * rendered. Measured on a page whose only script was a hung gstatic tag: the
 * callback ran at 1501ms with readyState "loading", appended to
 * documentElement (there is no body yet — the parser never reached it), and the
 * element had a non-zero painted width.
 *
 * WHY IT IS SHAPED AS A WATCHDOG rather than as the "real" fix. The real fix is to
 * defer the SDK and restructure every consumer to boot from a callback. That is
 * an architectural change across eleven pages and every script that touches
 * `firebase` at parse time, and getting it subtly wrong breaks the app on a
 * healthy network — trading a rare failure for a constant one. The watchdog adds
 * no ordering constraint, changes no existing script, and cannot affect a page
 * that loads normally: the only thing it does on a healthy load is clear its
 * own timer. The deeper fix stays worth doing; the watchdog stops the worst symptom
 * without betting the platform on it.
 *
 * Must be loaded SYNCHRONOUSLY and BEFORE the first third-party script tag, or
 * its timer is never registered in time to matter. Same-origin on purpose: a
 * watchdog fetched from the origin that is down would be pointless.
 */

// The demonstration environment's own localStorage (js/demo-storage.js), set
// up before any page script reads a key. boot-watchdog.js is the first script on
// every page that loads firebase-config.js, which is why the install sits
// here: index.html reads the consent record and writes the font scale in its
// head, long before firebase-config.js runs. Same-origin, so document.write
// adds it straight after boot-watchdog.js.
(function () {
    try {
        if (window.sessionStorage.getItem('marsvet-demo-mode') === '1' && !window.MARSVET_DEMO_STORAGE) {
            document.write('<script src="/js/demo-storage.js"><\/script>');
        }
    } catch (e) { /* no sessionStorage: never a demo */ }
})();
(function () {
    'use strict';

    // Long enough that a slow-but-working load is not interrupted for no
    // reason, short enough that nobody sits in front of a blank screen
    // wondering. A load that completes after the panel appears removes it.
    var GRACE_MS = 9000;
    var PANEL_ID = 'mv-boot-watchdog';

    var COPY = {
        en: {
            title: 'Loading is taking longer than usual',
            // States BOTH candidate causes. A 9s timer cannot tell a
            // blocked third party from a healthy-but-slow 4MB first load on a
            // school tablet, and asserting "cannot reach" as fact sent that
            // second student to fight a network that was working.
            body: 'The page has not been able to reach the servers it needs to '
                + 'start — or the network is just very slow today. School and '
                + 'workplace connections often block or slow them down.',
            hint: 'If you are on school wifi, trying mobile data usually works.',
            retry: 'Try again'
        },
        el: {
            title: 'Αυτό παίρνει περισσότερο χρόνο από το συνηθισμένο',
            body: 'Η σελίδα δεν έχει καταφέρει να συνδεθεί με τους διακομιστές '
                + 'που χρειάζεται για να ξεκινήσει — ή το δίκτυο είναι απλώς '
                + 'πολύ αργό σήμερα. Οι συνδέσεις σχολείων και χώρων εργασίας '
                + 'συχνά τους μπλοκάρουν ή τους καθυστερούν.',
            hint: 'Αν είσαι σε σχολικό wifi, τα δεδομένα κινητής συνήθως δουλεύουν.',
            retry: 'Δοκίμασε ξανά'
        }
    };

    /**
     * The reader's language, without the translation modules — they are behind
     * the same blocked parser. Falls back to English rather than guessing.
     *
     * The BROWSER's language outranks the page attribute. Eight of the
     * ten shipping pages hardcode lang="en", so with the attribute second a
     * first-time Greek visitor (no stored choice yet) could never reach the
     * Greek copy: the one reader the panel most needs to speak to, on the
     * one page load where no in-app preference exists yet.
     */
    function pickLang() {
        var lang = '';
        try { lang = localStorage.getItem('marsvet_language') || ''; } catch (e) { /* private mode */ }
        if (!lang) {
            try { lang = (navigator.language || '').slice(0, 2); } catch (e) {}
        }
        if (!lang) {
            try { lang = (document.documentElement.getAttribute('lang') || ''); } catch (e) {}
        }
        return String(lang).toLowerCase().indexOf('el') === 0 ? 'el' : 'en';
    }

    function remove() {
        try {
            var el = document.getElementById(PANEL_ID);
            if (el && el.parentNode) el.parentNode.removeChild(el);
        } catch (e) { /* nothing sensible to do */ }
    }

    function show() {
        // If the parser got through, the scripts arrived and the load is not our
        // case — whatever happens next is the page's own business.
        if (document.readyState !== 'loading') return;
        if (document.getElementById(PANEL_ID)) return;

        var lang = pickLang();
        var t = COPY[lang];

        // Built with DOM calls and inline styles on purpose. The stylesheet may
        // not have applied, innerHTML with translated copy invites escaping
        // mistakes, and document.write during a stalled parse is not something
        // to rely on.
        var wrap = document.createElement('div');
        wrap.id = PANEL_ID;
        wrap.lang = lang;
        var style = document.createElement('style');
        style.textContent = '#' + PANEL_ID + ' p{text-align:justify;text-align-last:center}' +
            '#' + PANEL_ID + ' p:lang(el){-webkit-hyphens:auto;hyphens:auto}';
        wrap.appendChild(style);
        wrap.setAttribute('role', 'alert');
        wrap.style.cssText = [
            'position:fixed', 'inset:0', 'z-index:2147483647',
            'display:flex', 'align-items:center', 'justify-content:center',
            'padding:24px', 'background:#F4F6F9', 'color:#121A24',
            'font-family:system-ui,-apple-system,"Segoe UI",sans-serif',
            'line-height:1.55', '-webkit-font-smoothing:antialiased'
        ].join(';');

        var card = document.createElement('div');
        card.style.cssText = 'max-width:30rem;width:100%;text-align:center';

        var h = document.createElement('h1');
        h.textContent = t.title;
        h.style.cssText = 'font-size:1.35rem;font-weight:700;margin:0 0 12px';

        var p = document.createElement('p');
        p.textContent = t.body;
        p.style.cssText = 'margin:0 0 10px;color:#3E4A57';

        var hint = document.createElement('p');
        hint.textContent = t.hint;
        hint.style.cssText = 'margin:0 0 22px;color:#3E4A57;font-size:0.92rem';

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = t.retry;
        btn.style.cssText = [
            'font:inherit', 'font-weight:600', 'cursor:pointer',
            'padding:11px 22px', 'border-radius:8px', 'border:0',
            'background:#11657D', 'color:#fff'
        ].join(';');
        btn.onclick = function () { try { location.reload(); } catch (e) {} };

        card.appendChild(h);
        card.appendChild(p);
        card.appendChild(hint);
        card.appendChild(btn);
        wrap.appendChild(card);

        // There is usually no <body> yet — the parser never got past the head —
        // so documentElement is the only available parent. Appending to <html>
        // is unusual but renders, which was verified.
        (document.body || document.documentElement).appendChild(wrap);

        // Give the retry button focus so a keyboard or screen-reader user is
        // not hunting for the one thing on the page that does something.
        try { btn.focus(); } catch (e) {}
    }

    var timer = null;
    var poll = null;

    /**
     * The page got there — the request finally answered, or it was refused fast
     * and the page carried on. Cancel the panel and take down one already
     * showing; from here the page's own offline handling owns the problem, and
     * it is what should be talking to the user.
     */
    function stand_down() {
        if (timer !== null) { try { clearTimeout(timer); } catch (e) {} timer = null; }
        if (poll !== null) { try { clearInterval(poll); } catch (e) {} poll = null; }
        remove();
    }

    /**
     * THE STAND-DOWN CONDITION IS readyState, NOT DOMContentLoaded, and the
     * difference is a bug the watchdog had on its first draft.
     *
     * DOMContentLoaded waits for DEFERRED scripts. index.html at the time
     * deferred a third-party scanner library, so with that origin hung the
     * document reached "interactive" — parsed, every one of its own scripts
     * run, fully usable — while DOMContentLoaded never fired at all. Standing
     * down on that event left the "cannot reach the servers" panel covering a
     * page that had recovered and worked. Measured: panel still up seventeen
     * seconds in, on a page that became interactive at twelve.
     *
     * That is worse than the blank screen the watchdog exists to fix, because it
     * breaks a page that was FINE. "interactive" is the honest bar — it is the
     * same one the third-party-outage suite asserts — so the watchdog watches
     * readyState directly. The deferred tag has since been removed
     * (index.html loads no deferred script today; teacher-dashboard/index.html
     * defers only same-origin scripts — the scenario catalogues and
     * attention-queue.js — which no third-party outage
     * can hang), but the gate stays: the next deferred third party would
     * recreate the hazard exactly. The interval is
     * belt-and-braces for the same reason: the watchdog must never be the thing
     * standing between a student and a working page, so it does not depend
     * on a single event arriving.
     */
    function checkReady() { if (document.readyState !== 'loading') stand_down(); }

    try {
        timer = setTimeout(show, GRACE_MS);
        poll = setInterval(checkReady, 400);
    } catch (e) { return; }

    document.addEventListener('readystatechange', checkReady);
    document.addEventListener('DOMContentLoaded', stand_down);
    window.addEventListener('load', stand_down);

    // Exposed for the tests, and for a page that wants to stand the watchdog
    // down itself once it knows it has booted.
    window.MVBootWatchdog = {
        graceMs: GRACE_MS,
        panelId: PANEL_ID,
        _show: show,
        standDown: stand_down
    };
})();

// ONE OF THE SITE'S OWN SCRIPTS FAILED TO LOAD.
//
// Codex QA of 18 Dec 2026: one start in eleven (HVAC Week 4, Navigator)
// logged "MVActions is not defined": js/actions/*.js ran while
// js/event-actions.js, the tag right before it, had not. That file has no
// dependency and defines MVActions at once, so on that load it never ran: its
// fetch failed. A page started without one of its own files has controls
// that answer nothing, and nothing says so. While the page is starting, the
// first such failure reloads it once; a session flag, cleared once a load
// completes, keeps a file that is really missing from reloading for ever.
// Only the app's own code counts: third-party and data requests do not, and
// neither does the vendored SDK under vendor/ (the stall panel above covers
// a network that keeps it from loading; the e2e harness blocks it on purpose).
(function () {
    'use strict';

    var KEY = 'mv-boot-script-retry';
    var reloading = false;

    function ownScript(el) {
        try {
            if (!el || el.tagName !== 'SCRIPT' || !el.src) return false;
            var u = new URL(el.src, window.location.href);
            return u.origin === window.location.origin && u.pathname.indexOf('/vendor/') === -1;
        } catch (e) { return false; }
    }

    try {
        window.addEventListener('error', function (e) {
            if (!ownScript(e && e.target)) return;
            if (document.readyState === 'complete') return;
            try {
                if (window.sessionStorage.getItem(KEY)) return;
                window.sessionStorage.setItem(KEY, '1');
            } catch (err) { return; }   // no flag to stop a loop: no reload
            reloading = true;
            try { window.location.reload(); } catch (err) { /* a frame that may not reload */ }
        }, true);
        window.addEventListener('load', function () {
            // Safari finishes the page it is leaving: its load would clear the
            // flag, and a missing file would reload the page again and again.
            if (reloading) return;
            try { window.sessionStorage.removeItem(KEY); } catch (e) { /* nothing to clear */ }
        });
    } catch (e) { /* no listeners: the page starts as before */ }
})();
