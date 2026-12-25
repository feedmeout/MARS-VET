// Part of index.html, loaded by its <script> tag (the Content-Security-Policy
// in firebase.json refuses inline script).
//
// A page's address typed without its ending: /demo, /camera-demo/, /hub.
// Hosting has no such file and answers with this page (the "**" rewrite in
// firebase.json), so a visitor who meant the demo would meet the study's real
// consent form, and what they typed would go to the live database. The address
// goes on to the page it names, with what follows it (?station=..., ?lang=el).
// sw.js answers the same addresses for a device that has the worker; the two
// lists are the same (tests/unit/short-address.test.mjs).
        (function () {
            var m = /^\/(demo|camera-demo|hub|teacher-login|student-login)\/?$/.exec(window.location.pathname);
            if (!m) return;
            document.documentElement.style.visibility = 'hidden';
            // The parser stops here, so that nothing below this tag is drawn or
            // run while the browser is on its way. Before replace(): after it,
            // stop() would call off the move as well.
            if (window.stop) window.stop();
            window.location.replace('/' + m[1] + '.html' + window.location.search + window.location.hash);
        }());
