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
    let resizeRaf = null;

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

        // Mark the body so page chrome that lives in the same fixed corner as
        // the tour's "Skip tour" pill (e.g. the floating language toggle) can
        // hide itself for the duration — otherwise the two overlap top-right.
        document.body.classList.add('ms-tour-running');

        // Hook resize for re-positioning
        state.onResize = onResize;
        window.addEventListener('resize', state.onResize, { passive: true });
        window.addEventListener('scroll', state.onResize, { passive: true });

        // Re-render the current step when the language flips.
        //
        // tour-steps.js resolves every string through the host translator
        // "so EN/EL toggle works without re-rendering the step definitions" —
        // true of the lookup, but nothing ever re-ran show(), so the card sat
        // in the old language: title, body, and all three buttons. That is not
        // an edge case here. Step 2 spotlights the language toggle and asks the
        // student to press it, so the tour's own script walks them into it.
        state.onLangChange = () => { if (state && state.active) show(state.i); };
        document.addEventListener('marsvet-language-changed', state.onLangChange);

        // The spotlight only ever re-measured on resize and scroll, so
        // any reflow the page did on its own left the ring behind. Measured:
        // insert 120px of content above the spotlit control and the ring
        // stays put, 124px adrift, circling empty space while the card talks
        // about something else. The tour runs on the landing screen during a student's
        // first launch — precisely when a team-assignment snapshot lands and
        // grows the panel above. Both observers feed the SAME debounced rAF
        // as onResize, so a burst of mutations costs one reposition.
        try {
            if (typeof ResizeObserver === 'function') {
                state.resizeObs = new ResizeObserver(() => state.onResize());
                state.resizeObs.observe(document.body);
            }
            // A same-height swap does not resize the body, so watch the
            // landing panel's structure too.
            const landing = document.querySelector('.landing-content');
            if (landing && typeof MutationObserver === 'function') {
                state.mutationObs = new MutationObserver(() => state.onResize());
                state.mutationObs.observe(landing, { childList: true, subtree: true });
            }
        } catch (e) { /* observers are an enhancement, never a hard dependency */ }

        // Show scrim, then step 0
        requestAnimationFrame(() => {
            state.els.scrim.setAttribute('data-show', '');
            show(0);
        });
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
        const scrim = el('div', { class: 'ms-tour-scrim' });

        const spot = el('div', { class: 'ms-tour-spotlight hidden', 'aria-hidden': 'true' });

        const tooltip = el('div', {
            class: 'ms-tour-tooltip', role: 'dialog', 'aria-modal': 'true',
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

        const finger = el('div', { class: 'ms-tour-finger', 'aria-hidden': 'true' });
        finger.innerHTML = `
            <svg viewBox="0 0 56 56" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="28" cy="28" r="16" stroke="currentColor" stroke-width="2.5" fill="rgba(252,250,245,0.92)" />
              <circle cx="28" cy="28" r="6"  fill="currentColor" />
            </svg>
        `;
        finger.style.display = 'none';

        document.body.appendChild(scrim);
        document.body.appendChild(spot);
        document.body.appendChild(tooltip);
        // The Skip pill goes INSIDE the dialog, not beside it.
        //
        // The tooltip carries aria-modal="true", which tells assistive tech to
        // ignore everything outside it. With the pill appended to <body> the
        // only way out of the tour for a screen-reader user was the Escape
        // key, which nothing announces — the one control whose whole job is
        // "let me out" was the one control they could not perceive.
        //
        // It stays `position: fixed`, so it still paints in the top-right and
        // the language-step offset rule (a descendant selector) still matches.
        // The one case DOM position would matter is `.ms-tour-tooltip.centred`,
        // whose transform makes it the containing block for fixed children —
        // handled by a scoped rule in app-styles.css.
        tooltip.appendChild(skipAll);
        document.body.appendChild(finger);

        btnBack.addEventListener('click', () => show(state.i - 1));
        btnNext.addEventListener('click', () => onNext());
        skipAll.addEventListener('click', () => skip());

        return { scrim, spot, tooltip, eyebrow, h3, body, progress, btnBack, btnNext, btnRow, skipAll, finger };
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

        // Per-step body class FIRST — page CSS can adapt to the step that is
        // up (e.g. re-show the tour-hidden language toggle for the step that
        // spotlights it). Must precede target measurement: the class change
        // can be what makes the target visible.
        if (state.stepBodyClass) {
            document.body.classList.remove(state.stepBodyClass);
            state.stepBodyClass = null;
        }
        if (step.bodyClass) {
            document.body.classList.add(step.bodyClass);
            state.stepBodyClass = step.bodyClass;
        }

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
        // The tour has a step that spotlights the language toggle and invites
        // the student to press it, so a mid-tour flip is a designed path, not
        // an edge case — and the Back and Skip labels were the only text on the card
        // that stayed in the old language afterwards.
        state.els.btnBack.textContent = t('tour.back', 'Back');
        state.els.skipAll.textContent = t('tour.skip-all', 'Skip tour');

        // target placement. A selector that resolves to a hidden element
        // (zero-size rect — e.g. display:none) must take the same centred
        // fallback as a missing one: anchoring to an empty rect at (0,0)
        // pins the tooltip to the top-left corner of the viewport.
        const targetEl = step.target ? document.querySelector(step.target) : null;
        const targetRect = targetEl ? targetEl.getBoundingClientRect() : null;
        const targetUsable = !!(targetRect && (targetRect.width > 0 || targetRect.height > 0));
        if (!targetEl || !targetUsable || step.centred) {
            // welcome / exit card — no spotlight, centred tooltip
            state.els.spot.classList.add('hidden');
            state.els.tooltip.classList.add('centred');
            state.els.tooltip.removeAttribute('data-arrow');
            state.els.tooltip.style.top = '';
            state.els.tooltip.style.left = '';
            state.els.finger.style.display = 'none';
        } else {
            // On small screens a later step's target can sit below the fold —
            // bring it into view before measuring, instantly (a smooth scroll
            // would race the rect measurements below).
            if (targetRect.top < 0 || targetRect.bottom > window.innerHeight) {
                targetEl.scrollIntoView({ block: 'center', behavior: 'instant' });
            }
            state.els.tooltip.classList.remove('centred');
            positionSpotlight(targetEl, !!step.square);
            positionTooltip(targetEl, step.placement || 'auto');

            // interactive step — show finger pulse on the target, and
            // hide the Next button (advance by clicking the target).
            // EXCEPT on the last step: its target can legitimately refuse
            // the tap (e.g. the Start button is disabled until a team code
            // verifies), and a tour whose only exits are Skip/Esc is a trap
            // — so the Done button stays visible as the guaranteed close.
            if (step.interactive) {
                state.els.btnNext.style.visibility = isLast ? 'visible' : 'hidden';
                showFingerOver(targetEl);
                state.interactiveHandler = function (ev) {
                    // An orphaned listener that outlived its tour must
                    // do nothing rather than throw on every click in the app.
                    if (!state || !state.active || !state.els) return;
                    let hit = (ev.target === targetEl || targetEl.contains(ev.target));
                    let forward = false;
                    // The full-viewport scrim (pointer-events: auto — it must
                    // swallow background clicks) also swallowed the very tap
                    // the interactive step invites: over the spotlighted target the
                    // event's target IS the scrim, so the invited tap did
                    // nothing. Accept scrim taps whose coordinates fall
                    // inside the target's rect and forward the click.
                    if (!hit && ev.target === state.els.scrim && !targetEl.disabled) {
                        const r = targetEl.getBoundingClientRect();
                        if (ev.clientX >= r.left && ev.clientX <= r.right &&
                            ev.clientY >= r.top && ev.clientY <= r.bottom) {
                            hit = true;
                            forward = true;
                        }
                    }
                    if (hit) {
                        // Unhook BEFORE forwarding — the synthetic click
                        // dispatches synchronously and would re-enter the same
                        // handler, double-advancing past teardown.
                        cleanInteractive();
                        if (forward) targetEl.click();
                        // brief celebratory tap → advance after 350 ms.
                        // Re-check: the student can press Skip or Esc
                        // inside that window, and onNext() into a null state
                        // throws.
                        setTimeout(() => { if (state && state.active) onNext(); }, 350);
                    }
                };
                document.addEventListener('click', state.interactiveHandler, true);
            } else {
                state.els.btnNext.style.visibility = 'visible';
                state.els.finger.style.display = 'none';
            }
        }

        state.els.spot.classList.remove('hidden');
        state.els.tooltip.setAttribute('data-show', '');
        if (step.square) state.els.spot.classList.add('square');
        else state.els.spot.classList.remove('square');
        const spotlit = !(!targetEl || !targetUsable || step.centred);
        if (!spotlit) state.els.spot.classList.add('hidden');
        // Hand the dimming to the spotlight alone while it is up.
        //
        // Both the scrim and the spotlight's ring shadow dim with the SAME
        // rgba(11,16,24,.68). Stacked, the surround transmits .32 × .32 ≈ 10%
        // of the page — but the target inside the cut-out still sat under the
        // scrim's single layer at 32%. So the control the tour is pointing at
        // was itself two-thirds obscured; it read as "less dark than the rest"
        // rather than as lit. With the scrim transparent for the duration of a
        // spotlight step the target is fully legible and the surround dims to
        // the same 32% a centred card already uses. The scrim element stays in
        // place and keeps swallowing background clicks either way.
        state.els.scrim.classList.toggle('no-dim', spotlit);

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

    function showFingerOver(targetEl) {
        const rect = targetEl.getBoundingClientRect();
        state.els.finger.style.left = (rect.left + rect.width / 2) + 'px';
        state.els.finger.style.top  = (rect.top  + rect.height / 2) + 'px';
        state.els.finger.style.display = 'block';
    }

    function cleanInteractive() {
        // Everything here is inside the null check. The finger reset sat
        // outside it, so calling cleanInteractive() after teardown threw on `state.els` —
        // including from teardown's own call path.
        if (!state) return;
        if (state.interactiveHandler) {
            document.removeEventListener('click', state.interactiveHandler, true);
            state.interactiveHandler = null;
        }
        if (state.els && state.els.finger) state.els.finger.style.display = 'none';
    }


    // ────────────────────────────────────────────────────────
    //  Positioning helpers
    // ────────────────────────────────────────────────────────

    function positionSpotlight(targetEl, square) {
        const r = targetEl.getBoundingClientRect();
        const pad = square ? 4 : 8;
        const spot = state.els.spot;
        spot.style.top    = (r.top - pad) + 'px';
        spot.style.left   = (r.left - pad) + 'px';
        spot.style.width  = (r.width + pad * 2) + 'px';
        spot.style.height = (r.height + pad * 2) + 'px';
    }

    function positionTooltip(targetEl, preferredPlacement) {
        const tt = state.els.tooltip;
        // measure tooltip
        tt.style.top = '0px';
        tt.style.left = '0px';
        tt.style.visibility = 'hidden';
        tt.setAttribute('data-show', '');
        const ttRect = tt.getBoundingClientRect();
        tt.style.visibility = '';

        const r = targetEl.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const gap = 14;

        const placements = (preferredPlacement === 'auto')
            ? ['bottom', 'top', 'right', 'left']
            : [preferredPlacement, 'bottom', 'top', 'right', 'left'];

        for (const p of placements) {
            let top, left, arrow;
            if (p === 'bottom') {
                top = r.bottom + gap;
                left = clamp(r.left + r.width / 2 - 36, 14, vw - ttRect.width - 14);
                arrow = 'up';
                if (top + ttRect.height + 14 <= vh) {
                    return apply(top, left, arrow);
                }
            } else if (p === 'top') {
                top = r.top - ttRect.height - gap;
                left = clamp(r.left + r.width / 2 - 36, 14, vw - ttRect.width - 14);
                arrow = 'down';
                if (top >= 14) return apply(top, left, arrow);
            } else if (p === 'right') {
                top = clamp(r.top + r.height / 2 - 36, 14, vh - ttRect.height - 14);
                left = r.right + gap;
                arrow = 'left';
                if (left + ttRect.width + 14 <= vw) return apply(top, left, arrow);
            } else if (p === 'left') {
                top = clamp(r.top + r.height / 2 - 36, 14, vh - ttRect.height - 14);
                left = r.left - ttRect.width - gap;
                arrow = 'right';
                if (left >= 14) return apply(top, left, arrow);
            }
        }
        // Fallback: centre over scrim
        tt.classList.add('centred');
        tt.removeAttribute('data-arrow');

        function apply(top, left, arrow) {
            tt.classList.remove('centred');
            tt.style.top  = top + 'px';
            tt.style.left = left + 'px';
            tt.setAttribute('data-arrow', arrow);
        }
    }

    function clamp(n, min, max) {
        return Math.max(min, Math.min(max, n));
    }


    // ────────────────────────────────────────────────────────
    //  Keyboard + resize handlers
    // ────────────────────────────────────────────────────────

    /**
     * The dialog's focusable controls, in tab order, as they stand RIGHT NOW.
     *
     * Recomputed per keystroke rather than cached: Back is hidden on step 0
     * and Next is hidden for the duration of an interactive step, both via
     * `visibility`, which removes them from the tab order. A cached list would
     * trap focus onto a control the user cannot see.
     */
    function focusables() {
        if (!state || !state.els) return [];
        return [state.els.btnBack, state.els.btnNext, state.els.skipAll]
            .filter(n => {
                if (!n || n.disabled) return false;
                // NOT offsetParent: it is null for a position:fixed element,
                // which is exactly what the Skip pill is — testing it dropped
                // Skip from the cycle on every step whose card is not
                // transformed, i.e. all of them but welcome and exit.
                // getClientRects() is honest about both display:none and
                // detachment, and the visibility check catches the two
                // buttons the step logic hides that way.
                if (!n.getClientRects().length) return false;
                return getComputedStyle(n).visibility !== 'hidden';
            });
    }

    function onKeyDown(e) {
        if (!state || !state.active) return;
        if (e.key === 'Escape')      { e.preventDefault(); skip();              return; }
        if (e.key === 'ArrowRight')  { e.preventDefault(); onNext();            return; }
        if (e.key === 'ArrowLeft')   { e.preventDefault(); show(state.i - 1);   return; }
        // Enter advances the tour ONLY when the focus is not already on
        // a button. It used to advance unconditionally, and because onKeyDown is a
        // document-level listener its preventDefault() also cancelled the
        // browser's synthesised click — so Enter on the focused "Back" went
        // FORWARD, and Enter on "Skip tour" advanced instead of leaving.
        // Confirmed in Chromium: step 3, focus Back, press Enter, land on
        // step 4. Adding the Tab trap above is what makes those buttons
        // reliably reachable by keyboard, so Enter on a button stops being a corner case.
        if (e.key === 'Enter' && !(e.target && e.target.closest && e.target.closest('button'))) {
            e.preventDefault(); onNext(); return;
        }
        // Trap Tab inside the dialog.
        //
        // The card declares aria-modal="true" but nothing held focus in it, so
        // Tab walked straight out into the page behind the scrim: a keyboard
        // user landed on controls they could not see, that their screen reader
        // had been told to ignore, with no way back. The tour also drives the
        // page underneath (interactive steps forward a real click), so those
        // stray controls are live, not merely invisible.
        if (e.key !== 'Tab') return;
        const items = focusables();
        if (!items.length) {
            // Nothing to land on — keep focus on the card rather than letting
            // it escape to the page.
            e.preventDefault();
            state.els.tooltip.focus();
            return;
        }
        const at = items.indexOf(document.activeElement);
        // Focus sits on the card itself between steps (tabindex="-1"), so
        // `at` is -1 on the first Tab: forward starts at the first control,
        // backward wraps to the last.
        const next = e.shiftKey
            ? (at <= 0 ? items.length - 1 : at - 1)
            : (at === -1 || at === items.length - 1 ? 0 : at + 1);
        e.preventDefault();
        items[next].focus();
    }

    function onResize() {
        if (!state || !state.active) return;
        cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => {
            const step = state.steps[state.i];
            const target = step.target ? document.querySelector(step.target) : null;
            const rect = target ? target.getBoundingClientRect() : null;
            if (target && rect && (rect.width > 0 || rect.height > 0) && !step.centred) {
                positionSpotlight(target, !!step.square);
                positionTooltip(target, step.placement || 'auto');
                if (step.interactive) showFingerOver(target);
            }
        });
    }


    // ────────────────────────────────────────────────────────
    //  Teardown
    // ────────────────────────────────────────────────────────

    function teardown() {
        if (!state) return;
        document.body.classList.remove('ms-tour-running');
        if (state.stepBodyClass) {
            document.body.classList.remove(state.stepBodyClass);
            state.stepBodyClass = null;
        }
        cleanInteractive();
        document.removeEventListener('keydown', state.onKeyDown);
        window.removeEventListener('resize', state.onResize);
        window.removeEventListener('scroll', state.onResize);
        document.removeEventListener('marsvet-language-changed', state.onLangChange);
        // Both observers hold a reference to state.onResize; leaving either
        // connected would keep repositioning a torn-down tour on every reflow.
        try { state.resizeObs && state.resizeObs.disconnect(); } catch (e) {}
        try { state.mutationObs && state.mutationObs.disconnect(); } catch (e) {}
        const { scrim, spot, tooltip, skipAll, finger } = state.els;
        [scrim, spot, tooltip, skipAll, finger].forEach(n => n && n.parentNode && n.parentNode.removeChild(n));
        try { state.previousFocus && state.previousFocus.focus && state.previousFocus.focus(); } catch (e) {}
        state.active = false;
        state = null;
    }


    // ────────────────────────────────────────────────────────
    //  Export
    // ────────────────────────────────────────────────────────

    window.MarsTour = { start, skip, reset, isSeen };
}());
