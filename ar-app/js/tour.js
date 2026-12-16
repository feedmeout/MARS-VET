/* ============================================================
   MARS-VET — First-time student tour controller
   Vanilla JS · no dependencies · works alongside ms-states.js.

   Usage from the host page (e.g. ar-app/index.html) — the tour styles
   live in app-styles.css (see the "tour.css" section there):

     <script src="js/tour.js" defer></script>

   The controller exposes a tiny API on `window.MarsTour`:

     MarsTour.start({ steps, t })   — open the tour
     MarsTour.skip()                — close, mark seen
     MarsTour.reset()               — clear the "seen" flag (for QA)
     MarsTour.isSeen()              — boolean

   Auto-start on page load happens elsewhere — typically:

     if (!MarsTour.isSeen() && consentAccepted) {
        MarsTour.start({ steps: DEFAULT_STEPS, t: i18n.t });
     }

   The host provides the steps array AND the i18n translator
   so we never hard-code English text in the controller.
   ============================================================ */

(function () {
    'use strict';

    const SEEN_KEY = 'mars-vet:tour-seen-v1';

    let state = null;   // populated when a tour is active

    // ────────────────────────────────────────────────────────
    //  Public API
    // ────────────────────────────────────────────────────────

    function isSeen() {
        try { return !!localStorage.getItem(SEEN_KEY); } catch (e) { return false; }
    }

    function markSeen() {
        try { localStorage.setItem(SEEN_KEY, String(Date.now())); } catch (e) {}
    }

    function reset() {
        try { localStorage.removeItem(SEEN_KEY); } catch (e) {}
    }

    function start(options) {
        options = options || {};
        const steps = options.steps || [];
        const t = options.t || ((key, fallback) => fallback || key);
        if (!steps.length) return;

        // Bail if a tour is already running.
        if (state && state.active) return;

        state = {
            active: true,
            steps,
            t,
            i: 0,
            els: buildDom(t),
            previousFocus: document.activeElement,
        };

        // Hook keyboard
        state.onKeyDown = onKeyDown;
        document.addEventListener('keydown', state.onKeyDown);

        // Re-render the current step when the language flips.
        state.onLangChange = () => { if (state && state.active) show(state.i); };
        document.addEventListener('marsvet-language-changed', state.onLangChange);

        show(0);
    }

    function skip() {
        if (!state || !state.active) return;
        teardown();
        markSeen();
    }

    function finish() {
        if (!state || !state.active) return;
        teardown();
        markSeen();
    }

    // ────────────────────────────────────────────────────────
    //  DOM construction
    // ────────────────────────────────────────────────────────

    function buildDom(t) {
        const tooltip = el('section', {
            class: 'ms-tour-tooltip',
            'aria-labelledby': 'ms-tour-title', 'aria-describedby': 'ms-tour-body',
            tabindex: '-1',
        });
        const eyebrow = el('p', { class: 'ms-tour-eyebrow' });
        const h3 = el('h3', { id: 'ms-tour-title' });
        const body = el('p', { id: 'ms-tour-body' });
        const actions = el('div', { class: 'ms-tour-actions' });
        const progress = el('div', { class: 'ms-tour-progress' });
        const btnRow = el('div', { class: 'ms-tour-btn-row' });
        const btnBack = el('button', { class: 'ms-tour-btn ghost', type: 'button' });
        btnBack.textContent = t('tour.back', 'Back');
        const btnNext = el('button', { class: 'ms-tour-btn primary', type: 'button' });
        btnNext.textContent = t('tour.next', 'Next');

        btnRow.appendChild(btnBack);
        btnRow.appendChild(btnNext);
        actions.appendChild(progress);
        actions.appendChild(btnRow);
        tooltip.appendChild(eyebrow);
        tooltip.appendChild(h3);
        tooltip.appendChild(body);
        tooltip.appendChild(actions);

        const skipAll = el('button', { class: 'ms-tour-skip-all', type: 'button' });
        skipAll.textContent = t('tour.skip-all', 'Skip tour');

        tooltip.appendChild(skipAll);

        btnBack.addEventListener('click', () => show(state.i - 1));
        btnNext.addEventListener('click', () => onNext());
        skipAll.addEventListener('click', () => skip());

        return { tooltip, eyebrow, h3, body, progress, btnBack, btnNext, btnRow, skipAll };
    }

    function onNext() {
        const step = state.steps[state.i];
        if (state.i >= state.steps.length - 1) return finish();
        show(state.i + 1);
    }

    function el(tag, attrs) {
        const node = document.createElement(tag);
        if (attrs) for (const k in attrs) node.setAttribute(k, attrs[k]);
        return node;
    }


    // ────────────────────────────────────────────────────────
    //  Show step `i`
    // ────────────────────────────────────────────────────────

    function show(i) {
        if (!state) return;
        if (i < 0) return;
        if (i >= state.steps.length) return finish();
        state.i = i;
        // Unhook any interactive listener from the step we are LEAVING.
        // It was cleaned only on a target hit or in teardown(), so Back-then-
        // Next over the interactive step bound a second document-level capture
        // handler while the first stayed live and unreferenced. After teardown
        // `state` is null and every orphan throws on any click anywhere; those
        // land in client_errors until the 25-per-session cap, after which
        // GENUINE field crashes are silently dropped. The tour still worked,
        // which is why nothing noticed — a throwing capture listener does not
        // cancel the event.
        cleanInteractive();

        const step = state.steps[i];
        const t = state.t;

        // text content
        state.els.eyebrow.textContent = t('tour.eyebrow', 'Quick tour') + ' · ' + (i + 1) + ' / ' + state.steps.length;
        state.els.h3.textContent = t(step.titleKey, step.title);
        state.els.body.textContent = t(step.bodyKey, step.body);

        // progress pips
        renderProgress(state.els.progress, state.steps.length, i);

        // back button: hidden on first step
        state.els.btnBack.style.visibility = (i === 0) ? 'hidden' : 'visible';

        // next button: label
        const isLast = i === state.steps.length - 1;
        state.els.btnNext.textContent = isLast
            ? t('tour.done', 'Done')
            : t('tour.next', 'Next');

        // Back and Skip are re-stamped here too, not only in buildDom.
        state.els.btnBack.textContent = t('tour.back', 'Back');
        state.els.skipAll.textContent = t('tour.skip-all', 'Skip tour');

        const targetEl = step.target ? document.querySelector(step.target) : null;
        const targetRect = targetEl ? targetEl.getBoundingClientRect() : null;
        const targetUsable = !!(targetRect && (targetRect.width > 0 || targetRect.height > 0));
        const landing = document.querySelector('.landing-content') || document.body;
        if (targetUsable && step.target !== '#language-toggle-btn') {
            targetEl.before(state.els.tooltip);
        } else {
            landing.prepend(state.els.tooltip);
        }
        state.els.btnNext.style.visibility = 'visible';
        if (targetUsable) {
            // Done stays available even when Start is disabled.
            if (step.interactive) {
                state.els.btnNext.style.visibility = isLast ? 'visible' : 'hidden';
                state.interactiveHandler = function (ev) {
                    // An orphaned listener that outlived its tour must
                    // do nothing rather than throw on every click in the app.
                    if (!state || !state.active || !state.els) return;
                    if (ev.target === targetEl || targetEl.contains(ev.target)) {
                        cleanInteractive();
                        // brief celebratory tap → advance after 350 ms.
                        // Re-check: the student can press Skip or Esc
                        // inside that window, and onNext() into a null state
                        // throws.
                        setTimeout(() => { if (state && state.active) onNext(); }, 350);
                    }
                };
                document.addEventListener('click', state.interactiveHandler, true);
            }
        }

        // focus. Same re-check as the advance timer: a tour torn down
        // inside the 60ms window would throw on state.els.
        setTimeout(() => { if (state && state.els) state.els.tooltip.focus(); }, 60);
    }

    function renderProgress(host, total, currentI) {
        host.innerHTML = '';
        for (let n = 0; n < total; n++) {
            const dot = document.createElement('span');
            if (n < currentI) dot.className = 'done';
            else if (n === currentI) dot.className = 'on';
            host.appendChild(dot);
        }
    }

    function cleanInteractive() {
        if (!state) return;
        if (state.interactiveHandler) {
            document.removeEventListener('click', state.interactiveHandler, true);
            state.interactiveHandler = null;
        }
    }

    function onKeyDown(e) {
        if (!state || !state.active) return;
        if (e.key === 'Escape')      { e.preventDefault(); skip();              return; }
        if (!state.els.tooltip.contains(e.target)) return;
        if (e.key === 'ArrowRight')  { e.preventDefault(); onNext();            return; }
        if (e.key === 'ArrowLeft')   { e.preventDefault(); show(state.i - 1);   return; }
        // Enter advances the tour ONLY when the focus is not already on
        // a button. onKeyDown is a
        // document-level listener, so advancing unconditionally would let its
        // preventDefault() cancel the browser's synthesised click: Enter on the
        // focused "Back" would go FORWARD, and Enter on "Skip tour" would
        // advance instead of leaving.
        if (e.key === 'Enter' && !(e.target && e.target.closest && e.target.closest('button'))) {
            e.preventDefault(); onNext(); return;
        }
    }


    // ────────────────────────────────────────────────────────
    //  Teardown
    // ────────────────────────────────────────────────────────

    function teardown() {
        if (!state) return;
        cleanInteractive();
        document.removeEventListener('keydown', state.onKeyDown);
        document.removeEventListener('marsvet-language-changed', state.onLangChange);
        state.els.tooltip.remove();
        try { state.previousFocus && state.previousFocus.focus && state.previousFocus.focus(); } catch (e) {}
        state.active = false;
        state = null;
    }


    // ────────────────────────────────────────────────────────
    //  Export
    // ────────────────────────────────────────────────────────

    window.MarsTour = { start, skip, reset, isSeen };
}());
