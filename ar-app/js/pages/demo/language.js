// Part of demo.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
// The start page in English or Greek. The choice follows the browser's language until the visitor picks
// one; it is kept for the tab, and written to the demo's own copy of the key
// the student app reads, so the student demo opens in the same language. Real
// keys are not touched. Both the teacher and camera demos follow the choice.
(function () {
    var T = {
        en: {
            docTitle: 'MARS-VET demo',
            title: 'A team game for vocational English classes',
            pitch: 'Four students each hold a different part of a workplace story on their phones, such as a broken cold room or a hotel complaint. They tell each other what they know and write one report together. The teacher runs the lesson and follows every team live.',
            sceneAlt: 'An illustrated station from a lesson: a walk-in cold room',
            p1h: 'Play a lesson as a student',
            p1p: 'About 5 minutes. You take one role; your three teammates are simulated.',
            p1b: 'Enter as a student',
            p2h: 'See the teacher’s side',
            p2p: 'About 3 minutes. A class of four teams is in a lesson: watch the teams live, send one a hint, grade a report.',
            p2b: 'Enter as a teacher',
            p3h: 'Camera mode',
            p3p: 'Needs a phone. The printed card of a station comes alive in the phone’s camera, with the clues on it.',
            p3b: 'Open the camera demo',
            fine1: 'Everything runs on sample data in your browser. Nothing is saved to the real system.',
            fine2: 'In the student demo, each role sees shared evidence and some clues that only that role can see, as in the study.',
            consentLink: 'What students agree to',
            close: 'Close',
            busy: 'Setting up the sample class…',
            blocked: 'The browser blocks the storage the demo needs. Open the page in an ordinary (not private) window.',
            consentLoading: 'Loading…',
            consentError: 'The consent text could not be loaded. Check your connection, then try again.'
        },
        el: {
            docTitle: 'MARS-VET · δοκιμή',
            title: 'Ένα ομαδικό παιχνίδι για τα αγγλικά στην επαγγελματική εκπαίδευση',
            pitch: 'Τέσσερις μαθητές έχουν ο καθένας στο κινητό του ένα διαφορετικό κομμάτι μιας ιστορίας από τον χώρο εργασίας, όπως έναν χαλασμένο ψυκτικό θάλαμο ή ένα παράπονο σε ξενοδοχείο. Λένε ο ένας στον άλλον ό,τι ξέρουν και γράφουν μαζί μία αναφορά. Ο εκπαιδευτικός τρέχει το μάθημα και βλέπει κάθε ομάδα ζωντανά.',
            sceneAlt: 'Εικονογραφημένος σταθμός μαθήματος: ψυκτικός θάλαμος',
            p1h: 'Παίξε ένα μάθημα ως μαθητής',
            p1p: 'Περίπου 5 λεπτά. Παίρνεις έναν ρόλο· οι τρεις συμπαίκτες σου είναι εικονικοί.',
            p1b: 'Μπες ως μαθητής',
            p2h: 'Δες την πλευρά του εκπαιδευτικού',
            p2p: 'Περίπου 3 λεπτά. Μια τάξη με τέσσερις ομάδες κάνει μάθημα: δες τις ομάδες ζωντανά, στείλε βοήθεια σε μία, βαθμολόγησε μια αναφορά.',
            p2b: 'Μπες ως εκπαιδευτικός',
            p3h: 'Λειτουργία κάμερας',
            p3p: 'Θέλει κινητό. Η τυπωμένη κάρτα ενός σταθμού ζωντανεύει στην κάμερα του κινητού, με τα στοιχεία πάνω της.',
            p3b: 'Άνοιξε τη δοκιμή κάμερας',
            fine1: 'Όλα τρέχουν με δοκιμαστικά δεδομένα μόνο στη συσκευή σου. Τίποτα δεν αποθηκεύεται στο πραγματικό σύστημα.',
            fine2: 'Στη δοκιμή, όπως και στην έρευνα, οι μαθητές βλέπουν κοινά στοιχεία αλλά και στοιχεία μόνο για τον ρόλο τους.',
            consentLink: 'Τι αποδέχονται οι μαθητές',
            close: 'Κλείσιμο',
            busy: 'Ετοιμάζεται η δοκιμαστική τάξη…',
            blocked: 'Ο περιηγητής εμποδίζει την αποθήκευση. Άνοιξε τη σελίδα σε κανονικό παράθυρο, εκτός ιδιωτικής περιήγησης.',
            consentLoading: 'Φόρτωση…',
            consentError: 'Το κείμενο δεν φόρτωσε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.'
        }
    };
    var browserLang = /^el\b/i.test(navigator.language || '') ? 'el' : 'en';
    var lang = browserLang;
    try {
        var chosen = sessionStorage.getItem('marsvet-demo-lang') || localStorage.getItem('demo-open:marsvet_language');
        if (chosen === 'el' || chosen === 'en') lang = chosen;
    } catch (e) { /* storage unavailable: the browser's language */ }

    function t(key) { return (T[lang] && T[lang][key]) || T.en[key] || ''; }
    window.MVDemoT = t;

    function paint() {
        document.documentElement.lang = lang;
        document.title = t('docTitle');
        document.querySelectorAll('[data-t]').forEach(function (el) {
            var v = t(el.getAttribute('data-t'));
            if (v) el.textContent = v;
        });
        document.querySelectorAll('[data-t-alt]').forEach(function (el) {
            var v = t(el.getAttribute('data-t-alt'));
            if (v) el.setAttribute('alt', v);
        });
        // The shared «ΕΛ | EN» switch marks the option in use (js/lang-switch.js).
        if (window.MarsvetLangSwitch) window.MarsvetLangSwitch.paint(lang);
        if (window.LoginI18n && consentShown) window.LoginI18n.apply(lang);
    }
    function remember() {
        try {
            sessionStorage.setItem('marsvet-demo-lang', lang);
            sessionStorage.setItem('camera-demo-lang', lang);
            // The demos' own copies of the app's language key (js/demo-storage.js
            // keeps a demo tab's keys under its prefix). Written raw unless this
            // page already runs inside the open demo's namespace.
            var api = window.MARSVET_DEMO_STORAGE;
            if (api && api.isolated) {
                localStorage.setItem('marsvet_language', lang);
            } else {
                localStorage.setItem('demo-open:marsvet_language', lang);
                localStorage.setItem('demo-cam:marsvet_language', lang);
            }
        } catch (e) { /* storage unavailable: the page only */ }
    }
    document.querySelectorAll('.mv-lang-switch .mv-lang-opt').forEach(function (b) {
        b.addEventListener('click', function () { lang = b.getAttribute('data-lang'); paint(); remember(); });
    });
    // Entering a demo carries the language over.
    document.querySelectorAll('.paths a').forEach(function (a) { a.addEventListener('click', remember); });

    // "What students agree to": the consent screen's sections from index.html,
    // in the page's language through the student app's own texts.
    var dlg = document.getElementById('consent-dialog');
    var body = document.getElementById('consent-body');
    var consentShown = false;
    function loadScript(src) {
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = src;
            s.onload = resolve;
            s.onerror = function () { reject(new Error('could not load ' + src)); };
            document.head.appendChild(s);
        });
    }
    var restore;
    function open() {
        if (window.LoginI18n) window.LoginI18n.apply(lang);
        if (!dlg.hidden) return;
        dlg.hidden = false;
        restore = MV.html.focusCard(dlg, dlg, document.getElementById('consent-open'));
        document.addEventListener('keydown', onKey);
    }
    function close() {
        if (dlg.hidden) return;
        document.removeEventListener('keydown', onKey);
        dlg.hidden = true;
        restore();
    }
    function onKey(e) {
        if (e.key === 'Escape') close();
    }
    document.getElementById('consent-open').addEventListener('click', function () {
        if (consentShown) { open(); return; }
        body.textContent = t('consentLoading');
        open();
        fetch('index.html').then(function (r) {
            if (!r.ok) throw new Error('consent ' + r.status);
            return r.text();
        }).then(function (html) {
            var doc = new DOMParser().parseFromString(html, 'text/html');
            var screen = doc.getElementById('consent-screen');
            var parts = screen ? [screen.querySelector('.consent-header h1'), screen.querySelector('.consent-subtitle')]
                .concat(Array.prototype.slice.call(screen.querySelectorAll('.consent-body .consent-section'))) : [];
            parts = parts.filter(Boolean);
            if (!parts.length) throw new Error('no consent text');
            body.textContent = '';
            parts.forEach(function (n) { body.appendChild(document.importNode(n, true)); });
            var h = body.querySelector('h1');
            if (h) h.id = 'consent-title';
            consentShown = true;
            return window.LoginI18n ? null : loadScript('js/login-i18n.js');
        }).then(function () {
            if (window.LoginI18n) window.LoginI18n.apply(lang);
        }).catch(function () {
            body.textContent = t('consentError');
        });
    });
    document.getElementById('consent-close').addEventListener('click', close);
    paint();
})();
