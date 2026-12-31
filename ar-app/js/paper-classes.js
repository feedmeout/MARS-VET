/**
 * paper-classes.js — the class field of the two paper pages
 * (paper-survey.html, research-questionnaire.html) on a teacher's device.
 *
 * WHY: the class is half of a paper student's research code
 * (PseudonymisedIds.resolveFreeTextStudentId) and half of the station id. Typed
 * anew at every station and wave, it came out in as many ways as there were
 * hands, and the name of a class that uses the app was taken too. Where a
 * teacher is signed in to the hub, the device holds their class list: there the
 * field is a list of their paper classes, and the class's own name goes in the
 * code. With no such class on the device it stays the text box.
 *
 * No dependency, and no network: paper-survey.html loads it before Firebase,
 * so that the field is right while a slow line holds the rest.
 */
(function () {
    'use strict';

    var KEYS = ['marsvet-classes', 'marsvet-classes-owner-uid', 'marsvet-condition-assignments'];
    var typed = null;   // the page's own text box, while the list stands in its place

    function stored(key) {
        try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
    }

    // The classes of the teacher signed in to the hub on this device, each with
    // its study arm, '' where it has none. The hub sets the owner's mark at
    // sign-in and takes it away at log-out: a list without it is a left-over.
    function own() {
        var owner = null;
        try { owner = localStorage.getItem(KEYS[1]); } catch (e) { owner = null; }
        var list = owner ? stored(KEYS[0]) : null;
        var pins = stored(KEYS[2]) || {};
        return (Array.isArray(list) ? list : []).filter(function (c) {
            return c && typeof c.name === 'string' && c.name.trim() && (!c.ownerUid || c.ownerUid === owner);
        }).map(function (c) {
            var pin = pins[c.name];
            return { name: c.name, specId: c.specId, arm: String((pin && pin.condition) || (typeof pin === 'string' ? pin : '')) };
        });
    }

    function paper() {
        return own().filter(function (c) { return c.arm.indexOf('PAPER_') === 0; });
    }

    // The arm of a class by its name; a typed name counts as the survey's code
    // counts it, without capitals, accents and spaces. '' when it is not known.
    function armOf(name) {
        var ids = window.PseudonymisedIds;
        var key = function (text) { return ids && ids.typedClassKey ? ids.typedClassKey(text) : String(text || '').trim(); };
        var arms = own().filter(function (c) { return c.name === name || (key(name) && key(c.name) === key(name)); });
        return arms.length === 1 ? arms[0].arm : '';
    }

    // The page's class field as the device stands now, under the same id in
    // both forms, so that its label and every reader find it.
    function field() {
        var now = document.getElementById('class-name');
        if (!now) return null;
        var classes = paper();
        if (now !== typed && now.tagName === 'INPUT') typed = now;
        if (!classes.length) {
            if (now === typed) return now;
            now.replaceWith(typed);
            return typed;
        }
        var list = now.tagName === 'SELECT' ? now : document.createElement('select');
        var chosen = now.value;
        list.id = 'class-name';
        var first = document.createElement('option');
        first.value = '';
        first.setAttribute('data-en', 'Choose the class');
        first.setAttribute('data-el', 'Επιλογή τάξης');
        first.textContent = first.getAttribute(document.documentElement.lang === 'en' ? 'data-en' : 'data-el');
        list.replaceChildren(first);
        classes.forEach(function (c) {
            var option = document.createElement('option');
            option.value = option.textContent = c.name;
            list.appendChild(option);
        });
        list.value = '';
        if (list !== now) now.replaceWith(list);
        choose(chosen);
        return list;
    }

    // Puts a class in the field. A list takes one that it offers and no other;
    // with one class to offer there is nothing to choose.
    function choose(name) {
        var now = document.getElementById('class-name');
        if (!now) return;
        if (now.tagName !== 'SELECT') { now.value = name || ''; return; }
        var offered = Array.prototype.map.call(now.options, function (o) { return o.value; }).filter(Boolean);
        now.value = offered.indexOf(name) !== -1 ? name : (offered.length === 1 ? offered[0] : '');
    }

    // Is the typed student the one whose app code is on the device? Their team
    // is among the teams the hub keeps here, with the code and the name. Used
    // where a refusal is on the device: it is that student's, and nobody else's.
    function isAppStudent(cls, name) {
        var ids = window.PseudonymisedIds;
        try {
            var code = localStorage.getItem('marsvet-participant-id') || localStorage.getItem('marsvet-student-id');
            var key = ids && cls && ids.freeTextIdentityKey(cls, name);
            if (!code || !key) return false;
            var one = function (id) { return ids.translate(String(id)) || String(id); };
            var classes = own();
            return ((stored('marsvet_teams') || {}).teams || []).some(function (team) {
                var home = classes.filter(function (c) { return c.specId && c.specId === team.classId; })[0];
                return !!home && (team.members || []).some(function (m) {
                    return m && m.id && one(m.id) === one(code) && ids.freeTextIdentityKey(home.name, m.name) === key;
                });
            });
        } catch (e) { return false; }
    }

    window.MARSVET_PaperClasses = {
        paper: paper,
        armOf: armOf,
        isAppStudent: isAppStudent,
        field: field,
        choose: choose,
        // Does a change in another tab (a `storage` event) concern the field?
        concerns: function (e) { return !e || e.key === null || KEYS.indexOf(e.key) !== -1; }
    };
})();
