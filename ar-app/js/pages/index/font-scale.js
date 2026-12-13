// Part of index.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        (function () {
            var ALLOWED = ['1', '1.25', '1.5'];
            function applyFontScale(scale) {
                if (ALLOWED.indexOf(scale) === -1) scale = '1';
                document.documentElement.setAttribute('data-font-scale', scale);
                try { localStorage.setItem('marsvet-font-scale', scale); } catch (e) {}
                // Update pressed state on the control buttons if present.
                var btns = document.querySelectorAll('.a11y-font-size-btn');
                for (var i = 0; i < btns.length; i++) {
                    btns[i].setAttribute('aria-pressed',
                        btns[i].getAttribute('data-font-scale') === scale ? 'true' : 'false');
                }
            }
            window.setFontScale = applyFontScale;

            var saved = '1';
            try { saved = localStorage.getItem('marsvet-font-scale') || '1'; } catch (e) {}
            applyFontScale(saved);
        })();
