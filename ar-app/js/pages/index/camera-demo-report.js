// Part of index.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        (function () {
            try {
                var ss = window.sessionStorage;
                if (ss.getItem('marsvet-demo-mode') !== '1' || ss.getItem('marsvet-camera-demo') !== '1') return;
                var p = new URLSearchParams(window.location.search);
                var role = p.get('role') || '';
                if (ss.getItem('camera-demo-report') === '1' && p.get('resume') === 'ar' && p.get('writing') === '1'
                    && p.get('scenario') && /^(navigator|narrator|recorder|critic)$/.test(role)
                    && window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.prefix === 'demo-cam:') {
                    // Written whole, never read here: the head script below
                    // stays the page's one reader of the record.
                    var ls = window.localStorage;
                    ls.setItem('marsvet_research_consent', JSON.stringify({
                        dataCollection: true, anonymizedPublication: true, audioRecording: false,
                        timestamp: new Date().toISOString(), version: '1.0'
                    }));
                    ls.removeItem('marsvet_guest_mode');
                    var lang = p.get('lang');
                    if (lang === 'el' || lang === 'en') ls.setItem('marsvet_language', lang);
                    return;
                }
                document.documentElement.style.visibility = 'hidden';
                window.location.replace('camera-demo.html');
            } catch (e) { /* storage blocked: not a demo tab */ }
        }());
