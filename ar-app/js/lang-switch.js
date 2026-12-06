/**
 * The language switch of the student pages: «ΕΛ | EN».
 *
 * The student pages had a 45 x 29 px button that showed the CURRENT language
 * as a code ("EN" / "ΕΛ", and "EL" in Latin letters on the AR page). A Greek
 * student on an English screen saw "EN" and did not know it was the way to
 * Greek (user test of 2 Dec 2026). The switch now shows both options, Greek
 * first, the one in use marked; each option is a button at least 44 px high
 * and wide (lang-switch.css), named in its own language ("Ελληνικά",
 * "English"), and the group is named "Language" / «Γλώσσα» in the page's
 * language.
 *
 * The markup is on each page (index.html, scene-viewer.html,
 * student-login.html, paper-survey.html, research-questionnaire.html):
 *
 *   <div class="mv-lang-switch" role="group" aria-label="Language">
 *     <button type="button" class="mv-lang-opt" data-lang="el" lang="el"
 *             aria-label="Ελληνικά" aria-pressed="false" onclick="…('el')">ΕΛ</button>
 *     <button type="button" class="mv-lang-opt" data-lang="en" lang="en"
 *             aria-label="English" aria-pressed="true" onclick="…('en')">EN</button>
 *   </div>
 *
 * Each page keeps its own switching function (it logs the switch for the
 * research record and repaints its own copy); a tap on the option already in
 * use changes nothing. This file only marks the option in use: paint(lang).
 * Pages call it when their language changes; on load it follows <html lang>,
 * which every page stamps.
 */
(function () {
    'use strict';

    var GROUP_NAME = { en: 'Language', el: 'Γλώσσα' };

    function norm(lang) { return lang === 'el' ? 'el' : 'en'; }

    /** Mark the option in use on every switch of the page. */
    function paint(lang) {
        var l = norm(lang);
        var groups = document.querySelectorAll('.mv-lang-switch');
        Array.prototype.forEach.call(groups, function (g) {
            g.setAttribute('aria-label', GROUP_NAME[l]);
            Array.prototype.forEach.call(g.querySelectorAll('.mv-lang-opt'), function (b) {
                b.setAttribute('aria-pressed', b.getAttribute('data-lang') === l ? 'true' : 'false');
            });
        });
        return l;
    }

    /** The language the page declares on <html>. */
    function pageLang() {
        return norm(document.documentElement && document.documentElement.getAttribute('lang'));
    }

    function boot() { paint(pageLang()); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();

    window.MarsvetLangSwitch = { paint: paint, pageLang: pageLang, GROUP_NAME: GROUP_NAME };
})();
