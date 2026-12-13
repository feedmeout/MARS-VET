// The handlers of scene-viewer.html's markup (js/event-actions.js explains the scheme):
// each key is the text of a data-on-<event> attribute on the page, and the
// function under it runs that text, with `this` the element and `event`
// the event, as the on<event> attribute it replaced did.
MVActions.define({
    "goBackSmart()": function (event) {
        goBackSmart()
    },
    "toggleLanguage('el')": function (event) {
        toggleLanguage('el')
    },
    "toggleLanguage('en')": function (event) {
        toggleLanguage('en')
    },
    "window.showPlaceholder && window.showPlaceholder()": function (event) {
        window.showPlaceholder && window.showPlaceholder()
    },
    "goToReport()": function (event) {
        goToReport()
    },
    "toggleInfoPanel()": function (event) {
        toggleInfoPanel()
    },
    "closeDialogue()": function (event) {
        closeDialogue()
    },
    "toggleAgentsPanel()": function (event) {
        toggleAgentsPanel()
    },
    "continueAfterDecision()": function (event) {
        continueAfterDecision()
    },
    "toggleMoreMenu()": function (event) {
        toggleMoreMenu()
    },
    "triggerDecisionPoint()": function (event) {
        triggerDecisionPoint()
    },
    "openFromMore('info')": function (event) {
        openFromMore('info')
    },
    "openFromMore('characters')": function (event) {
        openFromMore('characters')
    },
});
