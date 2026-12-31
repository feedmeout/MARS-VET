// The handlers of research-questionnaire.html's markup (js/event-actions.js explains the scheme):
// each key is the text of a data-on-<event> attribute on the page, and the
// function under it runs that text, with `this` the element and `event`
// the event, as the on<event> attribute it replaced did.
MVActions.define({
    "return marsvetLeaveQuestionnaire();": function (event) {
        return marsvetLeaveQuestionnaire();
    },
    "toggleLang('el')": function (event) {
        toggleLang('el')
    },
    "toggleLang('en')": function (event) {
        toggleLang('en')
    },
    "submitQuestionnaire()": function (event) {
        submitQuestionnaire()
    },
    "resetForNextStudent()": function (event) {
        resetForNextStudent()
    },
    "marsvetLeaveQuestionnaire()": function (event) {
        marsvetLeaveQuestionnaire()
    },
    "answerRefusal('no')": function (event) {
        answerRefusal('no')
    },
    "answerRefusal('yes')": function (event) {
        answerRefusal('yes')
    },
});
