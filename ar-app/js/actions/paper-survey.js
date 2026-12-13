// The handlers of paper-survey.html's markup (js/event-actions.js explains the scheme):
// each key is the text of a data-on-<event> attribute on the page, and the
// function under it runs that text, with `this` the element and `event`
// the event, as the on<event> attribute it replaced did.
MVActions.define({
    "toggleLang('el')": function (event) {
        toggleLang('el')
    },
    "toggleLang('en')": function (event) {
        toggleLang('en')
    },
    "startSurvey()": function (event) {
        startSurvey()
    },
});
