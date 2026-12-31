/**
 * paper-kiosk-setup.js — the paper kiosk's teacher setup, persisted.
 *
 * WHY the module exists: the class, week and station live only in
 * three controls, the stationId they stamp (`paper_<class>_W<week>_S<station>`)
 * is the only record of when a response was collected, and a reload nobody
 * asked for silently brought the page back at Week 1 / Station 1 — rows that
 * look valid and name the wrong week, unrecoverable mid-study.
 *
 * WHY it is a separate file and not an inline block: the
 * inline script sits BELOW the synchronous Firebase tags. When those hang (a
 * stalled connection, the case js/boot-watchdog.js exists for; the tags came
 * from gstatic when this was written) the parser stalls before the setup code ever runs, while the form above
 * the scripts is already rendered and typeable. The teacher fills in class,
 * week and station; the watchdog panel appears over the half-filled form; its
 * only affordance is a reload; and the typed setup is gone, because the code
 * that would have saved it was behind the very scripts that hung. Loaded
 * immediately after the watchdog and before any third party, the setup now
 * persists during the stall and restores after the retry.
 *
 * localStorage, not sessionStorage: the record is TEACHER setup and must outlive
 * the tab. The student-name field is deliberately NOT persisted (a
 * student's own entry on a shared device).
 */
(function () {
    'use strict';

    var SETUP_KEY = 'marsvet_paper_kiosk_setup';
    // Where a teacher is signed in to the hub on the device, the class is one
    // of their paper classes, chosen from a list (js/paper-classes.js).
    var classes = window.MARSVET_PaperClasses;
    var setupEls = {
        cls: classes ? classes.field() : document.getElementById('class-name'),
        week: document.getElementById('week-select'),
        station: document.getElementById('station-select')
    };
    // The form precedes every script on the kiosk page, so the controls exist by
    // the time the module parses — but a future re-ordering must degrade to "no
    // persistence", never to a TypeError that kills the watchdog's page.
    if (!setupEls.cls || !setupEls.week || !setupEls.station) return;

    function paintSetupEcho() {
        var echo = document.getElementById('setup-echo');
        if (!echo) return;
        var c = (setupEls.cls.value || '').trim();
        var el = document.documentElement.lang === 'el';
        echo.textContent = c
            ? (el ? 'Τάξη ' + c + ' · Εβδομάδα ' + setupEls.week.value + ' · Σταθμός ' + setupEls.station.value
                  : 'Class ' + c + ' · Week ' + setupEls.week.value + ' · Station ' + setupEls.station.value)
            : '';
        paintQuestions(el ? 'el' : 'en');
    }

    // "I shared my unique information with my team" has an answer only where
    // each student holds other information. In a class where everybody holds
    // the same pages the survey leaves it out, and the page speaks of two
    // questions. A class whose arm the device does not know gets all three.
    function asksTwo() {
        return !!classes && classes.armOf(setupEls.cls.value) === 'PAPER_SYMMETRIC';
    }
    function paintQuestions(lang) {
        var two = asksTwo() ? '-two' : '';
        document.querySelectorAll('[data-en-two]').forEach(function (node) {
            node.textContent = node.getAttribute('data-' + lang + two);
        });
    }

    function saveSetup() {
        try {
            localStorage.setItem(SETUP_KEY, JSON.stringify({
                cls: setupEls.cls.value, week: setupEls.week.value,
                station: setupEls.station.value
            }));
        } catch (e) { /* private mode — the echo below still warns */ }
        paintSetupEcho();
    }

    (function restoreSetup() {
        var saved = null;
        try { saved = JSON.parse(localStorage.getItem(SETUP_KEY) || 'null'); } catch (e) { saved = null; }
        if (saved) {
            if (typeof saved.cls === 'string') {
                if (classes) classes.choose(saved.cls);
                else setupEls.cls.value = saved.cls;
            }
            // Only accept a value the control actually offers, so a stale
            // or hand-edited key cannot select nothing at all.
            var pick = function (sel, v) {
                if (v == null) return;
                var opts = Array.prototype.slice.call(sel.options);
                for (var i = 0; i < opts.length; i++) {
                    if (opts[i].value === String(v)) { sel.value = String(v); return; }
                }
            };
            pick(setupEls.week, saved.week);
            pick(setupEls.station, saved.station);
        }
        ['week', 'station'].forEach(function (k) {
            setupEls[k].addEventListener('change', saveSetup);
        });
        listenToClass();
        paintSetupEcho();
    })();

    function listenToClass() {
        setupEls.cls.addEventListener('change', saveSetup);
        setupEls.cls.addEventListener('input', saveSetup);
    }

    // The class field follows the device: the hub in another tab signs in or
    // out, or gives a class its arm, while the page stays open.
    function refreshClass() {
        var now = classes ? classes.field() : setupEls.cls;
        if (now !== setupEls.cls) {
            setupEls.cls = now;
            listenToClass();
        }
        paintSetupEcho();
        return now;
    }

    window.MARSVET_PaperKioskSetup = {
        save: saveSetup,
        // applyLang runs later (below the third-party tags) and rewrites the
        // page language; the echo painted at parse time follows it here.
        repaint: paintSetupEcho,
        asksTwo: asksTwo,
        refreshClass: refreshClass
    };
})();
