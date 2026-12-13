// Part of index.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        // The ONE place index.html reads the consent record. The login gate
        // further down delegates here rather than keeping its own copy.
        window.MARSVET_hasDecidedConsent = function () {
            try {
                return !!(localStorage.getItem('marsvet_research_consent')
                    || localStorage.getItem('marsvet_guest_mode'));
            } catch (e) { return false; }   // storage blocked — show the form
        };
        (function () {
            try {
                if (window.MARSVET_hasDecidedConsent()) {
                    document.documentElement.classList.add('consent-already-given');
                }
            } catch (e) { /* fall through and show it */ }
        }());
