// Part of scene-viewer.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        (function () {
            var ALLOWED = ['1', '1.25', '1.5'];
            var scale = '1';
            try { scale = localStorage.getItem('marsvet-font-scale') || '1'; } catch (e) { /* storage blocked */ }
            if (ALLOWED.indexOf(scale) === -1) scale = '1';
            document.documentElement.setAttribute('data-font-scale', scale);
        })();
