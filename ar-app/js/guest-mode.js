/**
 * MARS-VET — "has the student declined data collection?", answerable anywhere.
 *
 * ConsentManager is defined in app.js, and app.js is loaded by index.html
 * alone. Four analytics guards asked it anyway:
 *
 *     analytics/la-module.js       startSession    — whether to collect at all
 *     analytics/firebase-service.js _isWriteBlocked — whether to write
 *     js/rashomon-narrative.js     (x2)
 *     js/living-story.js
 *
 * All four are shaped `if (window.ConsentManager && ...isGuestMode())`, so on
 * scene-viewer.html — the AR surface, where most of a lesson happens — the
 * condition was false for everyone and the guest branch was unreachable.
 * Measured on the running page with a declined student in storage:
 * index.html gave isActive false and writes blocked; scene-viewer.html gave
 * isActive true, writes unblocked, and three research events already recorded
 * before anything was asked of it.
 *
 * The module is the rule itself, with no dependencies, so any page can load
 * it and any module can ask. ConsentManager delegates to it rather than
 * keeping a second copy.
 *
 * FAIL DIRECTION: only a POSITIVE record of refusal counts. Absent or
 * unreadable storage answers false — a student who has not decided yet is not
 * a guest, and the consent wall, not isGuestMode(), is what stops collection
 * before they choose.
 *
 * Three other modules still read both storage keys directly, and deliberately:
 *   js/error-reporting.js   its _excludesCollection is narrower in one
 *                           direction and wider in another, on purpose — see
 *                           the note there.
 *   js/session-lock.js      already prefers ConsentManager and falls back to
 *                           storage, so it was never broken.
 *   research-questionnaire.html  a kiosk page that loads no app.js by design.
 * Each already answers correctly; folding them in is tidying, not a fix, and
 * is left for a change that is only tidying.
 */
(function (global) {
    'use strict';

    var GUEST_MODE_KEY = 'marsvet_guest_mode';
    var CONSENT_KEY = 'marsvet_research_consent';

    /**
     * @returns {boolean} true only when the student has positively declined.
     */
    function isGuestMode() {
        try {
            // The dedicated flag, set the moment "Continue as Guest" is pressed.
            if (global.localStorage.getItem(GUEST_MODE_KEY) === 'true') return true;
            // Then the consent record, which a withdrawal also writes.
            var raw = global.localStorage.getItem(CONSENT_KEY);
            if (!raw) return false;
            var c = JSON.parse(raw);
            return !!c && (c.declined === true || c.dataCollection === false);
        } catch (e) {
            return false;   // unreadable is not refused
        }
    }

    global.MARSVET_isGuestMode = isGuestMode;
    global.MARSVET_setGuestMode = function () {
        global.localStorage.setItem(GUEST_MODE_KEY, 'true');
        global.localStorage.setItem(CONSENT_KEY, JSON.stringify({
            dataCollection: false,
            anonymizedPublication: false,
            audioRecording: false,
            declined: true,
            timestamp: new Date().toISOString(),
            version: '1.0'
        }));
    };
})(typeof window !== 'undefined' ? window : this);
