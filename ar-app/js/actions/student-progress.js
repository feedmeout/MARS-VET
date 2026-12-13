// The handlers of student-progress.html's markup (js/event-actions.js explains the scheme):
// each key is the text of a data-on-<event> attribute on the page, and the
// function under it runs that text, with `this` the element and `event`
// the event, as the on<event> attribute it replaced did.
MVActions.define({
    "location.reload()": function (event) {
        location.reload()
    },
    "this.parentElement.classList.remove('show')": function (event) {
        this.parentElement.classList.remove('show')
    },
    "return marsvetProgressBack();": function (event) {
        return marsvetProgressBack();
    },
});

// The markup the page's own scripts write (js/pages/student-progress/).
MVActions.define({
    "toggleChapterReports(this.dataset.reports, this)": function (event) {
        toggleChapterReports(this.dataset.reports, this)
    },
});
