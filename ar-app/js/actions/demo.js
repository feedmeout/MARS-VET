// The handlers of demo.html's markup (js/event-actions.js explains the scheme):
// each key is the text of a data-on-<event> attribute on the page, and the
// function under it runs that text, with `this` the element and `event`
// the event, as the on<event> attribute it replaced did.
MVActions.define({
    "try{sessionStorage.setItem('marsvet-demo-mode','1');sessionStorage.removeItem('marsvet-demo-walkthrough')}catch(e){}": function (event) {
        try{sessionStorage.setItem('marsvet-demo-mode','1');sessionStorage.removeItem('marsvet-demo-walkthrough')}catch(e){}
    },
});
