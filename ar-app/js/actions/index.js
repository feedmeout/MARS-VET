// The handlers of index.html's markup (js/event-actions.js explains the scheme):
// each key is the text of a data-on-<event> attribute on the page, and the
// function under it runs that text, with `this` the element and `event`
// the event, as the on<event> attribute it replaced did.
MVActions.define({
    "this.style.cssText='position:fixed;left:10px;top:10px;z-index:10000;background:#fff;color: #121A24;padding:8px 14px;border:2px solid #121A24;border-radius:6px;font-weight:600;'": function (event) {
        this.style.cssText='position:fixed;left:10px;top:10px;z-index:10000;background:#fff;color: #121A24;padding:8px 14px;border:2px solid #121A24;border-radius:6px;font-weight:600;'
    },
    "this.style.cssText='position:absolute;left:-9999px;top:auto;'": function (event) {
        this.style.cssText='position:absolute;left:-9999px;top:auto;'
    },
    "declineConsent()": function (event) {
        declineConsent()
    },
    "acceptConsent()": function (event) {
        acceptConsent()
    },
    "openMePanel()": function (event) {
        openMePanel()
    },
    "handleRevokeConsent()": function (event) {
        handleRevokeConsent()
    },
    "handleGrantConsent()": function (event) {
        handleGrantConsent()
    },
    "replayTour()": function (event) {
        replayTour()
    },
    "setFontScale('1')": function (event) {
        setFontScale('1')
    },
    "setFontScale('1.25')": function (event) {
        setFontScale('1.25')
    },
    "setFontScale('1.5')": function (event) {
        setFontScale('1.5')
    },
    "window.app && window.app._resumeScenarioFromWaitingRoom()": function (event) {
        window.app && window.app._resumeScenarioFromWaitingRoom()
    },
    "window.app && window.app._startTrainingFromWaitingRoom()": function (event) {
        window.app && window.app._startTrainingFromWaitingRoom()
    },
    "window.open('student-progress.html?focus=leaderboard','_blank')": function (event) {
        window.open('student-progress.html?focus=leaderboard','_blank')
    },
    "window.app && window.app._leaveWaitingToChangeRole()": function (event) {
        window.app && window.app._leaveWaitingToChangeRole()
    },
    "showScreen('landing-screen')": function (event) {
        showScreen('landing-screen')
    },
    "window.location.href='student-progress.html'": function (event) {
        window.location.href='student-progress.html'
    },
    "closeMePanel()": function (event) {
        closeMePanel()
    },
    "window.app ? window.app._exitToScenarios() : showScreen('scenario-screen')": function (event) {
        window.app ? window.app._exitToScenarios() : showScreen('scenario-screen')
    },
    "launchARMarkerScanner()": function (event) {
        launchARMarkerScanner()
    },
    "toggleARInfo()": function (event) {
        toggleARInfo()
    },
    "toggleARVocab()": function (event) {
        toggleARVocab()
    },
    "closeARCameraView()": function (event) {
        closeARCameraView()
    },
    "closeARImage()": function (event) {
        closeARImage()
    },
    "showScreen('ar-screen')": function (event) {
        showScreen('ar-screen')
    },
    "continueAfterFeedback()": function (event) {
        continueAfterFeedback()
    },
    "viewWeeklyLeaderboard()": function (event) {
        viewWeeklyLeaderboard()
    },
    "startNewScenario()": function (event) {
        startNewScenario()
    },
    "toggleLanguage('el')": function (event) {
        toggleLanguage('el')
    },
    "toggleLanguage('en')": function (event) {
        toggleLanguage('en')
    },
    "studentRequestHelp()": function (event) {
        studentRequestHelp()
    },
});

// The markup the page's own scripts write (js/pages/index/).
MVActions.define({
    "window.logoutStudent && window.logoutStudent()": function (event) {
        window.logoutStudent && window.logoutStudent()
    },
});
