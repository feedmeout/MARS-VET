// Part of offline.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        // The app stores its language under marsvet_language and defaults to
        // ENGLISH (app.js / scene-viewer both read `… || 'en'`); the script mirrors
        // that exactly rather than guessing from the browser, so the fallback
        // never speaks a different language from the page the student was
        // trying to reach. The markup ships Greek, so only an explicit stored
        // 'el' keeps it — anything else (including empty storage) swaps to
        // English. Wrapped because storage can throw in a locked-down
        // browser, and a fallback page that throws is no fallback at all.
        (function () {
            var lang = 'en';
            try {
                // A demo tab keeps its language under the demo's own prefix,
                // chosen as js/demo-storage.js chooses it.
                var demo = sessionStorage.getItem('marsvet-demo-mode') !== '1' ? null
                    : sessionStorage.getItem('marsvet-demo-walkthrough') ? 'demo-walk:'
                    : sessionStorage.getItem('marsvet-camera-demo') === '1' ? 'demo-cam:' : 'demo-open:';
                var kept = demo ? localStorage.getItem(demo + 'marsvet_language') : localStorage.getItem('marsvet_language');
                if (kept === 'el') lang = 'el';
            } catch (e) {}
            if (lang !== 'en') return;   // the markup already ships Greek
            document.documentElement.lang = 'en';
            var EN = {
                't-title': 'You are offline',
                't-body': 'The page is not saved on your device, so it cannot open without a connection.',
                't-note': 'Work you have already saved stays on your device. When you are back online, open the app again to check what was sent.',
                't-retry': 'Try again',
                't-home': 'Back to the app'
            };
            Object.keys(EN).forEach(function (id) {
                var el = document.getElementById(id);
                if (el) el.textContent = EN[id];
            });
        })();
