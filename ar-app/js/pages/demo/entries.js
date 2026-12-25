// Part of demo.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
// Back on the demo page, the tab leaves the camera AR demo (camera-demo.html):
// the student and teacher entries below run the ordinary demo, in the open
// demo's namespace, with the camera switch as it is.
try { sessionStorage.removeItem('marsvet-camera-demo'); } catch (e) { /* storage unavailable */ }

// A new visit starts the open demo afresh. The open demo lives in this browser's storage under its own
// prefix (js/demo-storage.js), so no other visitor and nothing real is ever
// touched, but it stayed there after a visitor closed the tab without "Exit":
// the next visit in the same browser found the students they had removed or
// moved. A tab that does not carry the demo flag yet is a new visit, and its
// first entry empties the open demo's keys, the visitor's language kept; the
// entry then seeds the sample again. A tab already in the demo (back on this
// page during a visit) keeps its demo, so the student and the teacher side
// still share one class. Capturing, so the flag is read before the entry
// links' own handlers set it. The camera demo sets the same flag for its own
// stations (js/camera-demo.js): a tab that has only been there has not entered
// the open demo, and its first entry is a new visit too.
(function () {
    var PREFIX = 'demo-open:';
    function freshStart() {
        var api = window.MARSVET_DEMO_STORAGE;
        if (api && api.isolated) {
            // This page already runs inside a demo namespace.
            if (api.prefix !== PREFIX) return;
            var kept = localStorage.getItem('marsvet_language');
            api.wipe();
            if (kept === 'el' || kept === 'en') localStorage.setItem('marsvet_language', kept);
            return;
        }
        // A demo tab still open starts again with it (js/demo-mode.js,
        // RESTART_KEY); the key goes with the others.
        localStorage.setItem(PREFIX + 'marsvet-demo-restart', String(Date.now()));
        var keep = localStorage.getItem(PREFIX + 'marsvet_language');
        var gone = [];
        for (var i = 0; i < localStorage.length; i++) {
            var k = localStorage.key(i);
            if (k && k.indexOf(PREFIX) === 0) gone.push(k);
        }
        gone.forEach(function (k) { localStorage.removeItem(k); });
        if (keep === 'el' || keep === 'en') localStorage.setItem(PREFIX + 'marsvet_language', keep);
    }
    document.addEventListener('click', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('a.student, a.teacher') : null;
        if (!a) return;
        // A browser that blocks the page's storage cannot hold the demo flag:
        // the door would open the real app, the student one on the study's
        // consent form. The page says so and stays.
        try {
            sessionStorage.setItem('demo-entry-check', '1');
            sessionStorage.removeItem('demo-entry-check');
            void localStorage.length;
        } catch (err) {
            e.preventDefault();
            e.stopImmediatePropagation();
            var note = document.getElementById('open-note');
            note.className = 'note error';
            note.textContent = window.MVDemoT ? window.MVDemoT('blocked') : 'The browser blocks the storage the demo needs.';
            // Below the doors, so off the screen on a phone.
            note.scrollIntoView({ block: 'center' });
            return;
        }
        try {
            var cameraOnly = sessionStorage.getItem('camera-demo-only') === '1';
            sessionStorage.removeItem('camera-demo-only');
            if (sessionStorage.getItem('marsvet-demo-mode') === '1' && !cameraOnly) return;
            freshStart();
        } catch (err) { /* storage unavailable: the demo as it is */ }
    }, true);
})();

// The open demo's teacher entry. Before the hub loads, the walkthrough's class
// at work (four simulated teams in a running session, js/demo-walkthrough.js
// seedOpen) joins the open demo's own sample class in the open demo's
// namespace (js/demo-storage.js), so a visitor without an account reaches the
// live dashboard with teams to watch, as well as the hub and the analytics
// dashboard. Where the browser cannot keep the demo apart from a real session,
// or a file does not load, the hub opens on the sample class alone, as before.
(function () {
    var link = document.querySelector('a.teacher');
    var note = document.getElementById('open-note');
    if (!link || !note) return;

    function load(src) {
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = src;
            s.onload = resolve;
            s.onerror = function () { reject(new Error('could not load ' + src)); };
            document.head.appendChild(s);
        });
    }
    function read(key) {
        try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
    }

    var busy = false;
    link.addEventListener('click', function (e) {
        // A new tab or window opens the hub as the link does.
        if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        if (busy) return;
        busy = true;
        note.className = 'note';
        note.textContent = window.MVDemoT ? window.MVDemoT('busy') : 'Setting up the sample class…';
        var go = function () { location.href = 'hub.html'; };
        // The link's own handler has set the flags: the open demo's namespace.
        load('js/demo-storage.js').then(function () {
            var api = window.MARSVET_DEMO_STORAGE;
            if (!api || !api.isolated || api.prefix !== 'demo-open:') throw new Error('isolation');
            return Promise.all([
                load('scenarios-tourism.js'),
                load('js/demo-walkthrough.js'),
                fetch('js/vocab-spec.json').then(function (r) {
                    if (!r.ok) throw new Error('vocabulary ' + r.status);
                    return r.json();
                }),
            ]);
        }).then(function (loaded) {
            var W = window.MarsvetWalkthrough;
            var built = W.seedOpen({
                nowMs: Date.now(),
                sector: window.SCENARIOS_DATA && window.SCENARIOS_DATA.tourism,
                vocabSpec: loaded[2],
                store: read('__fakefs'),
                classes: read('marsvet-classes'),
                state: read(W.STATE_KEY),
            });
            // The student app's copy of the class list (teacherClasses), when
            // a student entry wrote one first: the class at work joins it, or
            // the hub, which adopts the cloud list, would drop the class.
            var own = built.store.teacherClasses && built.store.teacherClasses[W.TEACHER_UID];
            if (own && Array.isArray(own.classes) && !own.classes.some(function (c) { return c && c.specId === W.SPEC_ID; })) {
                var atWork = built.classes.filter(function (c) { return c && c.specId === W.SPEC_ID; })[0];
                if (atWork) own.classes.push(atWork);
            }
            localStorage.setItem('__fakefs', JSON.stringify(built.store));
            localStorage.setItem('marsvet-classes', JSON.stringify(built.classes));
            localStorage.setItem('marsvet-classes-owner-uid', W.TEACHER_UID);
            localStorage.setItem(W.STATE_KEY, JSON.stringify(built.state));
        }).catch(function () { /* the sample class alone */ }).then(go);
    });
    // Shown again from the back-forward cache: ready for another entry.
    window.addEventListener('pageshow', function (e) {
        if (!e.persisted) return;
        busy = false;
        note.textContent = '';
    });
})();

// A door opened in a new tab. The browser starts a tab opened with Ctrl+click,
// the middle button or the link's own menu without the session storage of the
// tab it came from, so the demo flag stayed behind: the student door opened the
// real app on the study's consent form, the teacher door the real hub. Each
// door's address is therefore demo.html?enter=<door>, and a tab that starts
// there goes through the door by itself. Ctrl+click and the middle button open
// that address by script, which gives the new tab a copy of the session
// storage, so it joins the visit under way instead of starting a new one.
(function () {
    var PAGE = { student: 'index.html', teacher: 'hub.html' };
    function doorOf(e) {
        var a = e.target && e.target.closest ? e.target.closest('a.student, a.teacher') : null;
        return a ? { link: a, name: a.classList.contains('student') ? 'student' : 'teacher' } : null;
    }
    ['student', 'teacher'].forEach(function (name) {
        var a = document.querySelector('a.' + name);
        if (a) a.setAttribute('href', 'demo.html?enter=' + name);
    });
    // On the way up, so the doors' own handlers have set the flags and, for a
    // plain click on the teacher door, taken the click over.
    document.addEventListener('click', function (e) {
        var door = doorOf(e);
        if (!door || e.defaultPrevented) return;
        e.preventDefault();
        if (e.ctrlKey || e.metaKey || e.shiftKey) window.open('demo.html?enter=' + door.name, '_blank');
        else location.href = PAGE[door.name];
    });
    document.addEventListener('auxclick', function (e) {
        var door = e.button === 1 ? doorOf(e) : null;
        if (!door) return;
        e.preventDefault();
        door.link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    });
    var asked = new URLSearchParams(location.search).get('enter');
    if (asked !== 'student' && asked !== 'teacher') return;
    // The plain address, so Back and a reload show the page.
    history.replaceState(null, '', location.pathname);
    // Once js/pages/demo/language.js has run: the click carries the language.
    document.addEventListener('DOMContentLoaded', function () { document.querySelector('a.' + asked).click(); });
})();

// The walkthrough: build its starting store here, before the hub loads, so
// the hub opens on the session already set up. js/demo-storage.js keeps all
// of it in the demo's own storage namespace, apart from any real session in
// the same browser; js/demo-walkthrough.js builds it.
(function () {
    var params = new URLSearchParams(location.search);
    if (params.get('walkthrough') !== 'teacher-evaluation') return;
    document.body.className = 'walk';
    // One address however the page was reached: the short link
    // (/teacher-evaluation) arrives through a Hosting redirect that may add
    // the visitor's own query, and ?start=1 must not start the walkthrough
    // again on a reload.
    if (location.search !== '?walkthrough=teacher-evaluation') {
        history.replaceState(null, '', location.pathname + '?walkthrough=teacher-evaluation');
    }
    var button = document.getElementById('walk-start');
    var note = document.getElementById('walk-note');

    function load(src) {
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = src;
            s.onload = resolve;
            s.onerror = function () { reject(new Error('could not load ' + src)); };
            document.head.appendChild(s);
        });
    }
    function fail(text) {
        try { sessionStorage.removeItem('marsvet-demo-walkthrough'); } catch (e) { /* storage unavailable */ }
        note.textContent = text;
        note.className = 'note error';
        button.disabled = false;
    }

    function start() {
        button.disabled = true;
        note.className = 'note';
        note.textContent = 'Setting up the session…';
        // The flag first: js/demo-storage.js reads it to choose the
        // walkthrough's own namespace, apart from the open demo's.
        try { sessionStorage.setItem('marsvet-demo-walkthrough', 'teacher-evaluation'); } catch (e) { /* caught below */ }
        load('js/demo-storage.js').then(function () {
            if (!window.MARSVET_DEMO_STORAGE || !window.MARSVET_DEMO_STORAGE.isolated) {
                throw new Error('isolation');
            }
            return Promise.all([
                load('scenarios-tourism.js'),
                load('js/demo-walkthrough.js'),
                fetch('js/vocab-spec.json').then(function (r) {
                    if (!r.ok) throw new Error('vocabulary ' + r.status);
                    return r.json();
                }),
            ]);
        }).then(function (loaded) {
            var W = window.MarsvetWalkthrough;
            var sector = window.SCENARIOS_DATA && window.SCENARIOS_DATA.tourism;
            var built = W.seed({ nowMs: Date.now(), sector: sector, vocabSpec: loaded[2] });
            window.MARSVET_DEMO_STORAGE.wipe();
            localStorage.setItem('__fakefs', JSON.stringify(built.store));
            localStorage.setItem('marsvet-classes', JSON.stringify(built.classes));
            localStorage.setItem('marsvet-classes-owner-uid', W.TEACHER_UID);
            localStorage.setItem(W.STATE_KEY, JSON.stringify(built.state));
            // The teachers' evaluation saw the research controls (the class's
            // research ID and condition row): the walkthrough's hub opens in
            // research mode, in the walkthrough's own namespace.
            localStorage.setItem('mvet-research-mode', '1');
            // The evaluation ran in English and the guide quotes its English
            // labels, so the walkthrough's teacher pages open in English,
            // whatever the browser's language (the open demo follows it).
            localStorage.setItem('marsvet_language', 'en');
            sessionStorage.setItem('marsvet-demo-mode', '1');
            sessionStorage.removeItem('marsvet-walkthrough-guide-collapsed');
            // replace, not href: Back from the hub must not land on a page
            // that sets the walkthrough up again over the presenter's work.
            location.replace('hub.html');
        }).catch(function (e) {
            if (e && e.message === 'isolation') {
                fail('The browser cannot keep the walkthrough apart from a signed-in session. Open the page in a private window instead.');
            } else {
                fail('The walkthrough could not be set up. Check your connection, then try again.');
            }
        });
    }

    button.addEventListener('click', start);
    // Shown again from the back-forward cache: ready for another Start.
    window.addEventListener('pageshow', function (e) {
        if (!e.persisted) return;
        button.disabled = false;
        note.className = 'note';
        note.textContent = 'Best on a computer. The Exit link in the bar at the top ends it.';
    });
    if (params.get('start') === '1') start();
})();
