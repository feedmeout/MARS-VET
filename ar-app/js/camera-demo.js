/**
 * The camera AR demo (camera-demo.html): every built-in station, each one in
 * the phone's camera, with its card to show on a second screen or print.
 *
 * A permanent demonstration of the camera
 * AR mode (for a viva or a visit) that needs no account and saves nothing.
 *
 * The page makes its tab a demonstration tab:
 *   - 'marsvet-demo-mode' (sessionStorage): firebase-config.js swaps the
 *     backend for the in-browser stand-in (js/demo-mode.js), so the stations
 *     run on sample data and nothing reaches the study's database;
 *   - 'marsvet-camera-demo': the camera mode turns on for this tab only
 *     (CameraARConfig.cameraDemo) and js/demo-storage.js gives it its own
 *     storage namespace, 'demo-cam:'.
 * Students' app keeps the camera switch as it is; the ordinary demo's
 * student and teacher entries clear the camera flag.
 *
 * Views, by address:
 *   camera-demo.html                 what the camera mode is, three steps and
 *                                    one station to start with (FEATURED);
 *                                    every station, by subject and scenario,
 *                                    folds under "All stations", the research
 *                                    team's settings under "Advanced options"
 *   camera-demo.html?station=<key>   one station (where a card's QR leads)
 *   camera-demo.html?card=<key>      the station's card, full screen
 * <key> is <scenarioId>_<locationId>, as in assets/mind/manifest.json.
 *
 * The page is a demonstration surface, not a research control panel (no
 * long list of settings, no 30 stations with four role buttons each and no
 * steps): the camera mode needs a phone and the page says so, and "← Back"
 * from a station opened here must not land on the student app's research
 * consent form.
 *
 * The way back. Each link to a station or a card carries the address of the
 * view to come back to (data-back); following it keeps that address in
 * sessionStorage 'camera-demo-return'. In a camera-demo tab the scene
 * viewer's exits lead there (CameraARConfig.demoReturn), and so does the
 * card's back link. The report button is the exception: the report opens in
 * the student app, as a student's does, in Team Demo with the station's role,
 * so the Recorder writes it and another role watches the simulated Recorder
 * write it (js/demo-mode.js), and once the team has sent it the tab comes
 * back here with a note (index.html's head guard, app.js
 * _leaveCameraDemoReport).
 */
(function () {
    'use strict';

    var note = document.getElementById('cd-note');
    var SC = window.StationCards;
    var params = new URLSearchParams(location.search);
    var browserLang = typeof navigator !== 'undefined' && /^el\b/i.test(navigator.language) ? 'el' : 'en';
    var requested = params.get('lang');
    var lang = ['en', 'el'].includes(requested) ? requested
        : pref('camera-demo-lang', pref('marsvet-demo-lang', browserLang));
    function word(en, el) { return lang === 'el' ? el : en; }
    // The hub supplies a print-language selector. Cards here follow the page.
    window.pmPrintLang = function () { return lang; };
    if (document.documentElement) document.documentElement.lang = lang;
    if (lang === 'el' && document.querySelectorAll) {
        document.querySelectorAll('[data-el]').forEach(function (node) {
            var text = node.getAttribute('data-el');
            // Labels and summaries have a live control or counter after the
            // text. Only the fixed instructions contain inline emphasis.
            if (node.querySelector('b, em')) node.innerHTML = text;
            else node.firstChild.nodeValue = text;
        });
    }
    var ROLES = [
        ['navigator', word('Navigator', 'Πλοηγός')],
        ['narrator', word('Narrator', 'Αφηγητής')],
        ['recorder', word('Recorder', 'Καταγραφέας')],
        ['critic', word('Critic', 'Κριτικός')]
    ];
    // The station the page leads with: HVAC & Refrigeration, Week 1, station 1
    // (the walk-in cooler), opened as the Critic, the role that sees four of
    // its five clues when each role sees its own.
    var FEATURED = 'hvac-refrigeration-01_walk_in_cooler';
    var FEATURED_ROLE = 'critic';

    // A message at the top of the page, brought into view.
    function showNote(info) {
        note.className = info ? 'note info' : 'note';
        try { if (note.textContent) note.scrollIntoView({ block: 'nearest' }); } catch (e) { /* stays where it is */ }
    }

    // ── the tab ─────────────────────────────────────────────────────────
    try {
        // A tab that starts here has not entered the open demo yet: its first
        // entry on demo.html is a new visit (js/pages/demo/entries.js).
        if (sessionStorage.getItem('marsvet-demo-mode') !== '1') sessionStorage.setItem('camera-demo-only', '1');
        sessionStorage.setItem('marsvet-demo-mode', '1');
        sessionStorage.setItem('marsvet-camera-demo', '1');
        sessionStorage.removeItem('marsvet-demo-walkthrough');
    } catch (e) {
        note.textContent = word('The browser blocks the storage the demo needs. Open the page in an ordinary (not private) window.',
            'Ο περιηγητής εμποδίζει την αποθήκευση. Άνοιξε τη σελίδα σε κανονικό παράθυρο, εκτός ιδιωτικής περιήγησης.');
        return;
    }

    function pref(key, fallback) { try { return sessionStorage.getItem(key) || fallback; } catch (e) { return fallback; } }
    function setPref(key, v) { try { sessionStorage.setItem(key, v); } catch (e) { /* the default stays */ } }
    setPref('camera-demo-lang', lang);
    if (['AR_ASYMMETRIC', 'AR_SYMMETRIC'].includes(params.get('condition'))) setPref('camera-demo-arm', params.get('condition'));
    var arm = pref('camera-demo-arm', 'AR_ASYMMETRIC');
    // The camera view's steady view (js/camera-mode.js), on unless the viewer
    // turns it off to compare with the view as it was.
    var steady = pref('camera-demo-steady', 'on') === 'off' ? 'off' : 'on';
    // Lively clues (js/ar-lively.js): on in the demo, as for students,
    // unless the viewer turns them off to compare.
    var lively = pref('camera-demo-lively', 'on') === 'off' ? 'off' : 'on';
    // The 3D room (js/ar-depth.js): on in the demo, drawn from the card's art
    // as for students, unless the viewer turns it off to compare with the
    // flat card, or asks for the room cut from the camera's picture (a phone
    // test: on an iPhone it flickers and shakes).
    var depth = pref('camera-demo-depth', 'on');
    if (depth !== 'off' && depth !== 'live') depth = 'on';
    var camdebug = /[?&]camdebug=1(?:&|$)/.test(location.search);
    var langSel = document.getElementById('cd-lang');
    var armSel = document.getElementById('cd-arm');
    var steadySel = document.getElementById('cd-steady');
    var livelySel = document.getElementById('cd-lively');
    var depthSel = document.getElementById('cd-depth');
    langSel.value = lang;
    armSel.value = arm;
    if (steadySel) steadySel.value = steady;
    if (livelySel) livelySel.value = lively;
    if (depthSel) depthSel.value = depth;

    // The research team's settings fold away, closed for a first visit; a
    // change reloads the page, and the fold stays open for the tab once
    // opened. Its heading counts the settings changed from the demo's own.
    var adv = document.getElementById('cd-adv');
    if (adv) {
        if (pref('camera-demo-adv', '') === 'open') adv.open = true;
        adv.addEventListener('toggle', function () { setPref('camera-demo-adv', adv.open ? 'open' : 'closed'); });
    }
    var changed = [arm !== 'AR_ASYMMETRIC', steady === 'off', lively === 'off', depth !== 'on'].filter(Boolean).length;
    var advN = document.getElementById('cd-adv-n');
    if (advN && changed) advN.textContent = changed === 1 ? word('· 1 setting changed', '· 1 αλλαγή') : '· ' + changed + word(' settings changed', ' αλλαγές');
    function reloadSetting(key, value) {
        setPref(key, value);
        var param = key === 'camera-demo-lang' ? 'lang' : key === 'camera-demo-arm' ? 'condition' : null;
        if (param && params.has(param)) {
            params.set(param, value);
            history.replaceState(null, '', '?' + params + location.hash);
        }
        location.reload();
    }
    function setting(sel, key) {
        if (!sel) return;
        sel.addEventListener('change', function () { setPref('camera-demo-adv', 'open'); reloadSetting(key, sel.value); });
    }
    langSel.addEventListener('change', function () { reloadSetting('camera-demo-lang', langSel.value); });
    setting(armSel, 'camera-demo-arm');
    setting(steadySel, 'camera-demo-steady');
    setting(livelySel, 'camera-demo-lively');
    setting(depthSel, 'camera-demo-depth');

    // The stations whose scene config has a `lively` block (js/ar-scenes/*.js;
    // every station, seam LIVELY-ALL);
    // tests/unit/ar-lively.test.mjs keeps this list and the configs in step.
    var LIVELY_STATIONS = {
        'hvac-refrigeration-01_condenser_unit': true,
        'hvac-refrigeration-01_walk_in_cooler': true,
        'hvac-refrigeration-02_compressor_unit': true,
        'hvac-refrigeration-02_freezer_interior': true,
        'hvac-refrigeration-03_customer_view': true,
        'hvac-refrigeration-03_technician_view': true,
        'hvac-refrigeration-04_indoor_units_area': true,
        'hvac-refrigeration-04_outdoor_unit_area': true,
        'hvac-refrigeration-05_repair-in-progress': true,
        'hvac-refrigeration-05_walk-in-cooler': true,
        'hvac-refrigeration-06_electrical-room': true,
        'hvac-refrigeration-06_server-room': true,
        'hvac-refrigeration-x1_condensing_unit': true,
        'hvac-refrigeration-x1_pipe_run': true,
        'tourism-01_tourism_01_loc1': true,
        'tourism-01_tourism_01_loc2': true,
        'tourism-02_tourism_02_loc1': true,
        'tourism-02_tourism_02_loc2': true,
        'tourism-03_tourism_03_loc1': true,
        'tourism-03_tourism_03_loc2': true,
        'tourism-04_tourism_04_loc1': true,
        'tourism-04_tourism_04_loc2': true,
        'tourism-05_tourism_05_loc1': true,
        'tourism-05_tourism_05_loc2': true,
        'tourism-06_tourism_06_loc1': true,
        'tourism-06_tourism_06_loc2': true,
        'tourism-x1_tourism_x1_loc1': true,
        'tourism-x1_tourism_x1_loc2': true,
        'week0-ministry-01_calibration_office': true,
        'week0-ministry-01_licensing_counter': true
    };

    // The stations whose scene config has a `depth` block (the 3D room);
    // tests/unit/ar-depth.test.mjs keeps this list and the configs in step.
    var DEPTH_STATIONS = {
        'hvac-refrigeration-01_condenser_unit': true,
        'hvac-refrigeration-01_walk_in_cooler': true,
        'hvac-refrigeration-02_compressor_unit': true,
        'hvac-refrigeration-02_freezer_interior': true,
        'hvac-refrigeration-03_customer_view': true,
        'hvac-refrigeration-03_technician_view': true,
        'hvac-refrigeration-04_indoor_units_area': true,
        'hvac-refrigeration-04_outdoor_unit_area': true,
        'hvac-refrigeration-05_repair-in-progress': true,
        'hvac-refrigeration-05_walk-in-cooler': true,
        'hvac-refrigeration-06_electrical-room': true,
        'hvac-refrigeration-06_server-room': true,
        'hvac-refrigeration-x1_condensing_unit': true,
        'hvac-refrigeration-x1_pipe_run': true,
        'tourism-01_tourism_01_loc1': true,
        'tourism-01_tourism_01_loc2': true,
        'tourism-02_tourism_02_loc1': true,
        'tourism-02_tourism_02_loc2': true,
        'tourism-03_tourism_03_loc1': true,
        'tourism-03_tourism_03_loc2': true,
        'tourism-04_tourism_04_loc1': true,
        'tourism-04_tourism_04_loc2': true,
        'tourism-05_tourism_05_loc1': true,
        'tourism-05_tourism_05_loc2': true,
        'tourism-06_tourism_06_loc1': true,
        'tourism-06_tourism_06_loc2': true,
        'tourism-x1_tourism_x1_loc1': true,
        'tourism-x1_tourism_x1_loc2': true,
        'week0-ministry-01_calibration_office': true,
        'week0-ministry-01_licensing_counter': true
    };

    // "Start again": the demo's own namespace only (clues found, findings,
    // the stand-in database). Never a key of a real session.
    var resetNote = document.getElementById('cd-reset-note');
    document.getElementById('cd-reset').addEventListener('click', function () {
        try {
            var gone = [];
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (k && k.indexOf('demo-cam:') === 0) gone.push(k);
            }
            gone.forEach(function (k) { localStorage.removeItem(k); });
            resetNote.textContent = word('The demo starts again from the beginning.', 'Η δοκιμή ξεκινά από την αρχή.');
        } catch (e) { resetNote.textContent = word('The browser would not clear the demo.', 'Το πρόγραμμα περιήγησης δεν μπόρεσε να διαγράψει τα δεδομένα της δοκιμής.'); }
    });

    // ── addresses ───────────────────────────────────────────────────────
    function stationHref(t, role) {
        var p = new URLSearchParams({
            scenario: t.scenarioId, location: String(t.locationIndex), role: role, lang: lang, condition: arm
        });
        if (steady === 'off') p.set('steady', 'off');
        if (lively === 'off') p.set('lively', 'off');
        if (depth === 'off') p.set('depth', 'off');
        if (depth === 'live') p.set('room', 'live');
        // ?camdebug=1 on the demo page: the station shows the camera view's readout too.
        if (camdebug) p.set('camdebug', '1');
        return 'scene-viewer.html?' + p.toString();
    }
    function demoUrl(view, key) {
        var url = new URL('camera-demo.html?' + view + '=' + encodeURIComponent(key), location.href);
        if (lang !== 'en') url.searchParams.set('lang', lang);
        if (arm !== 'AR_ASYMMETRIC') url.searchParams.set('condition', arm);
        return url.href;
    }

    // ── the way back ────────────────────────────────────────────────────
    // A link to a station or a card keeps the view it was followed from (its
    // data-back) for the way back. Opened in a new tab (a middle click,
    // Ctrl+click), a link would start without the tab's session storage, and
    // the station would run as the real app; such a link is opened by script
    // instead, which gives the new tab a copy, so it stays a camera-demo tab.
    function follow(e) {
        if (e.defaultPrevented || (e.type === 'auxclick' && e.button !== 1)) return;
        var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!a) return;
        var back = a.getAttribute('data-back');
        if (back) setPref('camera-demo-return', back);
        var newTab = a.target === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey || e.type === 'auxclick';
        if (!newTab) return;
        var url;
        try { url = new URL(a.getAttribute('href'), location.href); } catch (err) { return; }
        if (url.origin !== location.origin) return;
        e.preventDefault();
        window.open(url.href, '_blank');
    }
    document.addEventListener('click', follow, true);
    document.addEventListener('auxclick', follow, true);

    function el(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    }
    function link(cls, text, href, back) {
        var a = el('a', cls, text);
        a.href = href;
        if (back) a.setAttribute('data-back', back);
        return a;
    }

    // A name is a plain string or a pair { en, el } (the Week 0 stations'
    // are pairs: printed whole, a pair read "[object Object]").
    function pickName(v) { return (v && typeof v === 'object') ? (v[lang] || v.en || '') : (v || ''); }
    function locationName(scenario, index) {
        var loc = scenario && scenario.locations && scenario.locations[index];
        if (!loc) return '';
        if (loc.nameI18n && typeof loc.nameI18n === 'object') return loc.nameI18n[lang] || loc.nameI18n.en || pickName(loc.name);
        return pickName(loc.name);
    }

    // "Week 1", "Training" or "Library", as the hub's scenario lists name a
    // scenario's place in the course.
    function inLibrary(s) {
        return typeof window.isExtensionScenario === 'function' && window.isExtensionScenario(s);
    }
    function weekLabel(s) {
        if (!s) return '';
        if (inLibrary(s)) return word('Library', 'Βιβλιοθήκη');
        if (s.week === 0 || s.week === '0' || s.practice === true) return word('Training', 'Εκπαίδευση');
        var w = Number(s.week);
        return w > 0 ? word('Week ', 'Εβδ. ') + w : '';
    }
    function scenarioTitle(s) {
        var w = weekLabel(s), n = pickName(s && s.name) || (s && s.id) || '';
        return w ? w + ' · ' + n : n;
    }

    // The scenarios by subject, as the hub groups them: Training first (the
    // Week 0 scenario sits in every subject), then each subject's weeks, its
    // library scenarios last.
    var subjectOf = {};
    function groups() {
        var data = window.SCENARIOS_DATA || {};
        var out = [], seen = {};
        var training = { name: word('Training', 'Εκπαίδευση'), items: [], training: true };
        var rank = function (s) { return inLibrary(s) ? 99 : (Number(s.week) || 0); };
        Object.keys(data).forEach(function (key) {
            var name = pickName(data[key] && data[key].name) || key;
            if (key === 'hvac-refrigeration') name = word('HVAC & Refrigeration', 'Θέρμανση, Ψύξη & Κλιματισμός');
            if (key === 'tourism') name = word('Tourism & Hospitality', 'Τουρισμός & Φιλοξενία');
            var g = { name: name, items: [] };
            ((data[key] && data[key].scenarios) || []).forEach(function (s) {
                if (!s || !s.id || seen[s.id]) return;
                seen[s.id] = true;
                if (s.week === 0 || s.week === '0' || s.practice === true) { training.items.push(s); return; }
                subjectOf[s.id] = name;
                g.items.push(s);
            });
            g.items.sort(function (a, b) { return rank(a) - rank(b); });
            if (g.items.length) out.push(g);
        });
        if (training.items.length) out.unshift(training);
        return out;
    }

    function roleButtons(t, back) {
        var box = el('div', 'roles');
        ROLES.forEach(function (r) { box.appendChild(link(null, r[1], stationHref(t, r[0]), back)); });
        return box;
    }

    function stationRow(t, scenario, back) {
        var row = el('div', 'st');
        row.id = 'st-' + t.key;
        var img = el('img');
        img.src = t.art; img.alt = ''; img.loading = 'lazy';
        var right = el('div');
        var title = word('Station ', 'Σταθμός ') + (t.locationIndex + 1);
        var place = locationName(scenario, t.locationIndex);
        var head = el('div', 'st-t', place ? title + ' · ' + place : title);
        if (lively === 'on' && LIVELY_STATIONS[t.key]) head.appendChild(el('span', 'lv', word('Lively', 'Κίνηση')));
        if (depth !== 'off' && DEPTH_STATIONS[t.key]) head.appendChild(el('span', 'd3', '3D'));
        right.appendChild(head);
        right.appendChild(roleButtons(t, back));
        right.appendChild(link('card-link', word('Show card', 'Κάρτα'), demoUrl('card', t.key), back));
        row.appendChild(img); row.appendChild(right);
        return row;
    }

    // The A4 cards of one scenario, the hub's sheets with QR codes that
    // open the station here.
    function printCards(scenario, stations) {
        var win = null;
        try { win = window.open('', '_blank'); } catch (e) { win = null; }
        if (!win) {
            note.textContent = word('The browser blocked the print window. Allow pop-ups for the page, then press Print cards again.',
                'Η εκτύπωση αποκλείστηκε. Επίτρεψε τα αναδυόμενα παράθυρα και πάτα ξανά «Εκτύπωση».');
            showNote(false);
            return;
        }
        var area = document.getElementById('print-area');
        area.textContent = '';
        var built = SC.buildSheets(document, scenario, stations, function (st) { return demoUrl('station', st.key); });
        area.appendChild(built.fragment);
        built.ready.then(function () { return SC.printSheets(win, area); })
            .catch(function () {
                try { win.close(); } catch (e) { /* gone */ }
                note.textContent = word('The cards could not be prepared.', 'Δεν ήταν δυνατή η προετοιμασία των καρτών.');
                showNote(false);
            });
    }

    // What "Open here" shows on the device in hand: on a computer without a
    // camera the station opened as a picture on the screen under "The camera
    // could not start", which nothing on the page explained. Told apart by
    // the pointer, not by asking for the devices: the camera is touched only
    // in js/camera-mode.js (tests/unit/camera-ar-switch.test.mjs).
    function deviceNote(box) {
        var phone = false;
        try { phone = window.matchMedia('(pointer: coarse)').matches; } catch (e) { phone = false; }
        if (phone) box.textContent = word('On a phone, “Open here” starts the camera: point it at the card, shown on another screen or printed.',
            'Στο κινητό, το «Άνοιγμα» ανοίγει την κάμερα. Στρέψε τη στην κάρτα, τυπωμένη ή σε άλλη οθόνη.');
        else box.textContent = word('The camera mode needs a phone. On a computer, “Open here” shows the station as a picture on the screen instead, with the same clues to tap; if the computer has a webcam, the station asks for it first.',
            'Για τη λειτουργία κάμερας χρειάζεσαι κινητό. Στον υπολογιστή, πάτα «Άνοιγμα» για να δεις την εικόνα με τα ίδια στοιχεία. Αν έχεις κάμερα, η εφαρμογή θα ζητήσει πρώτα άδεια χρήσης της.');
        box.hidden = false;
    }

    // ── views ───────────────────────────────────────────────────────────
    function showCard(t, scenario) {
        document.getElementById('top').hidden = true;
        document.getElementById('cd-main').hidden = true;
        var card = el('div', 'card');
        var back = el('a', 'back', word('← Back', '← Πίσω'));
        back.href = window.CameraARConfig.demoReturn() || 'camera-demo.html';
        var art = el('img', 'art');
        art.src = t.art; art.alt = '';
        var side = el('div', 'side');
        var c = document.createElement('canvas');
        c.setAttribute('role', 'img');
        c.setAttribute('aria-label', window.CameraARConfig.copy(lang, 'cardsQrAlt').replace('{n}', t.locationIndex + 1));
        side.appendChild(c);
        side.appendChild(link('card-link', lang === 'el' ? 'Άνοιξε αυτόν τον σταθμό' : 'Open this station', demoUrl('station', t.key)));
        side.appendChild(el('strong', null, word('Station ', 'Σταθμός ') + (t.locationIndex + 1)));
        side.appendChild(el('div', null, SC.scenarioName(scenario, lang)));
        var how = el('p', 'how-card');
        how.textContent = word('Scan the QR code with a phone, then point the phone’s camera at the picture.',
            'Σάρωσε τον κωδικό QR με το κινητό και μετά στρέψε την κάμερα στην εικόνα.');
        side.appendChild(how);
        card.appendChild(back); card.appendChild(art); card.appendChild(side);
        document.body.appendChild(card);
        if (window.QRCode && typeof window.QRCode.toCanvas === 'function') {
            window.QRCode.toCanvas(c, demoUrl('station', t.key), { width: 220, margin: 1 });
        }
    }

    // Where a card's QR code leads, mostly on a phone: the station, its four
    // roles and one line on what to do.
    function showStation(t, scenario) {
        document.body.classList.add('view-station');
        var one = document.getElementById('cd-one');
        var back = 'camera-demo.html?station=' + t.key;
        one.appendChild(el('h2', null, scenarioTitle(scenario)));
        var how = el('p', 'one-how');
        if (arm === 'AR_SYMMETRIC') how.textContent = word('Choose a role, then point the phone’s camera at the card: the clues appear on it. Every role sees every clue.',
            'Διάλεξε ρόλο και στρέψε την κάμερα στην κάρτα. Όλα τα μέλη της ομάδας βλέπουν όλα τα στοιχεία.');
        else how.textContent = word('Choose a role, then point the phone’s camera at the card: the clues appear on it. Each role sees its own clues.',
            'Διάλεξε ρόλο και στρέψε την κάμερα στην κάρτα. Κάθε ρόλος βλέπει τα δικά του στοιχεία.');
        one.appendChild(how);
        one.appendChild(stationRow(t, scenario, back));
        one.appendChild(link('card-link', word('← All stations', '← Σταθμοί'), 'camera-demo.html#cd-all'));
        one.hidden = false;
    }

    // The station the page leads with: its card, "Show card" and "Open here".
    function showFeatured(t, scenario) {
        var box = document.getElementById('cd-feat-box');
        var back = 'camera-demo.html#cd-feat';
        var img = el('img', 'feat-art');
        img.src = t.art; img.alt = word('The station card: ', 'Κάρτα σταθμού: ') + locationName(scenario, t.locationIndex);
        var body = el('div', 'feat-body');
        body.appendChild(el('p', 'feat-kicker', [subjectOf[scenario.id], weekLabel(scenario), word('Station ', 'Σταθμός ') + (t.locationIndex + 1)].filter(Boolean).join(' · ')));
        body.appendChild(el('p', 'feat-title', locationName(scenario, t.locationIndex)));
        body.appendChild(el('p', 'feat-scn', pickName(scenario.name)));
        var acts = el('div', 'feat-actions');
        acts.appendChild(link('btn primary', word('Show card', 'Κάρτα'), demoUrl('card', t.key), back));
        var open = link('btn', word('Open here', 'Άνοιγμα'), stationHref(t, FEATURED_ROLE), back);
        open.id = 'cd-open-here';
        acts.appendChild(open);
        body.appendChild(acts);
        var dev = el('p', 'device');
        dev.id = 'cd-device';
        dev.hidden = true;
        body.appendChild(dev);
        var roles = el('p', 'feat-roles');
        if (arm === 'AR_SYMMETRIC') roles.textContent = word('Opens as the Critic, one of the team’s four roles; every role sees every clue. Open the station as another role:',
            'Μπαίνεις ως Κριτικός, ένας από τους τέσσερις ρόλους της ομάδας. Όλοι βλέπουν όλα τα στοιχεία. Μπορείς να μπεις και με άλλον ρόλο.');
        else roles.textContent = word('Opens as the Critic, one of the team’s four roles; each role sees its own clues. Open the station as another role:',
            'Μπαίνεις ως Κριτικός, ένας από τους τέσσερις ρόλους της ομάδας. Κάθε ρόλος βλέπει τα δικά του στοιχεία. Μπορείς να μπεις και με άλλον ρόλο.');
        body.appendChild(roles);
        var chips = el('div', 'chips');
        ROLES.forEach(function (r) {
            if (r[0] !== FEATURED_ROLE) chips.appendChild(link(null, r[1], stationHref(t, r[0]), back));
        });
        body.appendChild(chips);
        box.appendChild(img); box.appendChild(body);
        document.getElementById('cd-feat').hidden = false;
        deviceNote(dev);
    }

    // Every station, by subject and scenario, in the "All stations" fold.
    function showAll(byScenario) {
        var list = document.getElementById('cd-list');
        var scenarios = 0, stations = 0;
        groups().forEach(function (g) {
            var sections = [];
            g.items.forEach(function (s) {
                var sts = byScenario[s.id];
                if (!sts || !sts.length) return;
                scenarios += 1; stations += sts.length;
                var box = el('section', 'scn');
                var head = el('div', 'scn-h');
                // Under "Training" the heading needs no "Training ·" of its own.
                head.appendChild(el('h4', null, g.training ? pickName(s.name) : scenarioTitle(s)));
                var print = el('button', null, word('Print cards', 'Εκτύπωση'));
                print.type = 'button';
                print.addEventListener('click', function () { printCards(s, sts); });
                head.appendChild(print);
                box.appendChild(head);
                sts.forEach(function (t) { box.appendChild(stationRow(t, s, 'camera-demo.html#st-' + t.key)); });
                sections.push(box);
            });
            if (!sections.length) return;
            list.appendChild(el('h3', 'grp-h', g.name));
            sections.forEach(function (b) { list.appendChild(b); });
        });
        document.getElementById('cd-all-n').textContent = '(' + scenarios + word(' scenarios, ', ' σενάρια, ') + stations + word(' stations)', ' σταθμοί)');
    }

    // Back from a station or a card: the part of the page it was opened
    // from (#st-<key> in "All stations", which opens, or the station above).
    function reveal() {
        var id = (location.hash || '').slice(1);
        var target = id ? document.getElementById(id) : null;
        if (!target) return;
        var fold = target.tagName === 'DETAILS' ? target : (target.closest ? target.closest('details') : null);
        if (fold) fold.open = true;
        try { target.scrollIntoView({ block: /^st-/.test(id) ? 'center' : 'nearest' }); } catch (e) { /* stays at the top */ }
    }

    if (!SC || !window.CameraARConfig) { note.textContent = word('The demo could not load. Reload the page.', 'Η δοκιμή δεν άνοιξε. Ανανέωσε τη σελίδα.'); return; }

    // A station's report, written in the student app, ends here
    // (app.js _leaveCameraDemoReport); its note says the report was sent.
    var said = pref('camera-demo-said', '');
    if (said) { try { sessionStorage.removeItem('camera-demo-said'); } catch (e) { /* shown once more at most */ } }
    if (said === 'report-sent') {
        note.textContent = word('Report sent. In class, the team goes on to the next station.', 'Η αναφορά στάλθηκε. Στην τάξη η ομάδα προχωρά στον επόμενο σταθμό.');
        showNote(true);
    }

    SC.loadManifest().then(function (manifest) {
        var targets = manifest.targets || {};
        var byScenario = {};
        Object.keys(targets).forEach(function (k) {
            var t = targets[k];
            t.key = k;
            (byScenario[t.scenarioId] = byScenario[t.scenarioId] || []).push(t);
        });
        Object.keys(byScenario).forEach(function (sid) { byScenario[sid].sort(function (a, b) { return a.locationIndex - b.locationIndex; }); });
        var scenarios = SC.scenarioList();
        var find = function (key) { return targets[key] ? targets[key] : null; };
        var scenarioOf = function (t) { return scenarios.filter(function (s) { return s.id === t.scenarioId; })[0] || { id: t.scenarioId, name: t.scenarioId }; };
        var card = find(params.get('card') || ''), station = find(params.get('station') || '');
        if (card) showCard(card, scenarioOf(card));
        else if (station) showStation(station, scenarioOf(station));
        else {
            showAll(byScenario);
            // A mistyped address, or an old print's: say so, over the list.
            if (params.get('station') || params.get('card')) {
                document.getElementById('cd-how').hidden = true;
                document.getElementById('cd-all').open = true;
                note.textContent = word('This station does not exist. Choose one of the stations below.', 'Αυτός ο σταθμός δεν υπάρχει. Διάλεξε έναν από τους παρακάτω.');
                showNote(false);
                return;
            }
            var lead = find(FEATURED) || find(Object.keys(targets).sort()[0]);
            if (lead) showFeatured(lead, scenarioOf(lead));
            reveal();
        }
    }).catch(function () {
        note.textContent = word('The list of stations could not load. Check the connection, then reload the page.',
            'Η λίστα σταθμών δεν άνοιξε. Έλεγξε τη σύνδεση και ανανέωσε τη σελίδα.');
        showNote(false);
    });
})();
