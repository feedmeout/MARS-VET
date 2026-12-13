/**
 * event-actions.js: event handlers without inline code.
 *
 * The Content-Security-Policy in firebase.json enforces a script-src without
 * 'unsafe-inline', so the browser runs no on…= attribute and no inline
 * <script>. Markup names its handler in a data-on-<event> attribute instead,
 * holding the code its on<event> attribute used to hold:
 *
 *     <button data-on-click="gotoTab('classes')">
 *
 * The attribute is never evaluated. It is a key: a script registers, under
 * that exact text, a function whose body is that same code, and that function
 * is what runs:
 *
 *     MVActions.define({
 *         "gotoTab('classes')": function (event) {
 *             gotoTab('classes')
 *         }
 *     });
 *
 * The page's own handlers are registered by its file in js/actions/, and a
 * module that writes markup with handlers registers them itself.
 * tests/unit/csp-no-inline-code.test.mjs checks that every data-on-* value in
 * the app has a registered function and that each function's body is its key,
 * word for word. A data-on-* value with no function does nothing (and says so
 * in the console).
 *
 * The function runs the way the inline handler ran: as a listener on the
 * element itself, with `this` the element, `event` the event, and a return
 * value of false cancelling the event. The listener is added the first time
 * an event of its type travels towards the element: a capturing listener on
 * the document sees the event before the element does and adds the element's
 * listener in time for the same event. Markup written later (innerHTML, a
 * re-render) needs nothing more, and stopPropagation() in a handler stops the
 * event at the element, as it did. Two differences from an attribute remain,
 * neither used by the app: an element outside the document gets no handler,
 * and the handler sees names (the element's own properties, the form's, the
 * document's) only through `this`, never as bare names.
 *
 * Loaded as a classic script before any element that carries a data-on-load
 * or data-on-error attribute, so no load or error event can happen before the
 * capturing listeners exist.
 */
(function () {
    'use strict';

    if (window.MVActions) return;

    // The event types the app's markup uses. A data-on-<type> attribute for a
    // type that is not listed here does nothing; the unit test above refuses
    // one.
    var TYPES = [
        'click', 'change', 'input', 'submit', 'keydown', 'mousedown',
        'mouseover', 'mouseout', 'focus', 'blur', 'load', 'error'
    ];

    var handlers = Object.create(null);
    var bound = typeof WeakMap === 'function' ? new WeakMap() : null;
    var warned = Object.create(null);

    function define(map) {
        if (!map || typeof map !== 'object') return;
        Object.keys(map).forEach(function (key) {
            if (typeof map[key] === 'function') handlers[key] = map[key];
        });
    }

    function warnMissing(type, key) {
        var id = type + ':' + key;
        if (warned[id]) return;
        warned[id] = true;
        try { console.warn('[MVActions] no handler registered for data-on-' + type + '="' + key + '"'); } catch (e) { /* no console */ }
    }

    // The listener every bound element gets. It reads the attribute when the
    // event arrives, so changing or removing the attribute later changes or
    // removes the handler, as with an on…= attribute.
    function run(event) {
        var el = event.currentTarget;
        var key = el.getAttribute('data-on-' + event.type);
        if (key === null) return;
        var fn = handlers[key];
        if (!fn) { warnMissing(event.type, key); return; }
        if (fn.call(el, event) === false) event.preventDefault();
    }

    function isBound(el, type) {
        if (bound) {
            var types = bound.get(el);
            return !!(types && types[type]);
        }
        return !!(el.__mvActions && el.__mvActions[type]);
    }

    function markBound(el, type) {
        var types;
        if (bound) {
            types = bound.get(el);
            if (!types) { types = Object.create(null); bound.set(el, types); }
        } else {
            types = el.__mvActions || (el.__mvActions = Object.create(null));
        }
        types[type] = true;
    }

    // Capturing listener on the document: before the event reaches its target,
    // give the target and its ancestors that ask for this type their listener.
    // A listener added to an element during the capture phase still hears the
    // same event when it gets there (the DOM collects an element's listeners
    // when the event reaches that element).
    function prepare(event) {
        var type = event.type;
        var attr = 'data-on-' + type;
        for (var node = event.target; node && node.nodeType === 1; node = node.parentNode) {
            if (node.hasAttribute(attr) && !isBound(node, type)) {
                markBound(node, type);
                node.addEventListener(type, run);
            }
        }
    }

    TYPES.forEach(function (type) {
        document.addEventListener(type, prepare, true);
    });

    window.MVActions = {
        define: define,
        types: TYPES.slice(),
        has: function (key) { return typeof handlers[key] === 'function'; }
    };

    // The non-blocking webfont link every page carries (media="print",
    // promoted to all once it has loaded) is registered here rather than in
    // each page's file: its load event can come before any later script.
    define({
        "this.media='all'": function (event) {
            this.media='all'
        }
    });
})();
