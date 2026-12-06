/**
 * Vocab Popup
 * -----------
 * Lightweight, self-contained styled overlay for vocabulary definitions,
 * so a lookup does not interrupt the scene with a browser `alert()`.
 *
 * The only caller is the Vocab panel's term chips in `scene-viewer.html`.
 * The header used to name `ar-scene.js` and `story-flow.js` as the
 * callers whose alerts it replaced. `ar-scene.js` has never existed, and
 * `story-flow.js` was a dead orchestrator no page could reach; it is gone.
 *
 * Usage:
 *   window.VocabPopup.show('CFM', 'Cubic feet per minute — a measure of airflow.');
 *
 * Dismisses on:
 *   - clicking the close button
 *   - clicking the backdrop
 *   - pressing Escape
 *
 * When MarsVocab is loaded and the term matches an entry in the
 * dictionary, delegate to the tap-to-translate popover (Speak /
 * Mark known / 0.75× toggle) anchored to the centre of the viewport.
 * The modal below serves every other term.
 *
 * The traffic INVERTED, the contract stays. When the modal was hardened it
 * was the majority path: a 16-word curated dictionary against 161
 * authored terms meant almost every lookup landed here. Full coverage was
 * then adopted and the dictionary now carries every authored catalogue
 * term, so those lookups route to the MarsVocab popover
 * (Speak / slow / Mark known) and the modal really is the fallback — for
 * teacher-authored custom-scene terms and anything not yet in the
 * dictionary. It keeps the full modal focus contract regardless: a focus
 * promise does not lapse with traffic, and the students who reach a
 * fallback are still the ones looking words up — see `show()`.
 */
(function () {
    'use strict';

    const ROOT_ID = 'vocab-popup-root';
    const STYLE_ID = 'vocab-popup-style';

    function findSlugForTerm(term) {
        const spec = window.__vocabSpec;
        if (!spec || !spec.dict || !term) return null;
        const t = String(term).trim().toLowerCase();
        for (const slug in spec.dict) {
            const entry = spec.dict[slug];
            if (entry && entry.en && entry.en.toLowerCase() === t) return slug;
        }
        return null;
    }

    // Try the MarsVocab popover first; return true when it took the call
    // so the legacy modal stays out of the way.
    function tryMarsVocabShow(term) {
        if (!window.MarsVocab || typeof window.MarsVocab.showForTerm !== 'function') return false;
        const slug = findSlugForTerm(term);
        if (!slug) return false;
        return window.MarsVocab.showForTerm(slug) === true;
    }

    function ensureStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            #${ROOT_ID} {
                position: fixed;
                inset: 0;
                z-index: 10000;
                display: flex;
                align-items: center;
                justify-content: center;
                background: rgba(0, 0, 0, 0.55);
                backdrop-filter: blur(2px);
                -webkit-backdrop-filter: blur(2px);
                animation: vocabPopupFadeIn 120ms ease-out;
            }
            /* The overlay takes focus on open so the dialog is announced. It
               is a container, not a control, so it shows no ring — the close
               button inside keeps its own. */
            #${ROOT_ID}:focus { outline: none; }
            #${ROOT_ID} .vocab-popup-card {
                background: #ffffff;
                color: #1a1a1a;
                max-width: 420px;
                width: calc(100% - 32px);
                border-radius: 12px;
                box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35);
                padding: 20px 22px 18px;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI',
                    Roboto, sans-serif;
                animation: vocabPopupSlideIn 160ms ease-out;
            }
            #${ROOT_ID} .vocab-popup-header {
                display: flex;
                align-items: center;
                gap: 10px;
                margin-bottom: 10px;
            }
            #${ROOT_ID} .vocab-popup-icon {
                font-size: 22px;
                line-height: 1;
            }
            #${ROOT_ID} .vocab-popup-term {
                font-size: 18px;
                font-weight: 600;
                color: #0066cc;
                flex: 1;
                word-break: break-word;
            }
            #${ROOT_ID} .vocab-popup-close {
                background: transparent;
                border: none;
                font-size: 24px;
                line-height: 1;
                color: #666;
                cursor: pointer;
                padding: 4px 8px;
                border-radius: 6px;
            }
            #${ROOT_ID} .vocab-popup-close:hover {
                background: rgba(0, 0, 0, 0.06);
                color: #1a1a1a;
            }
            #${ROOT_ID} .vocab-popup-definition {
                font-size: 15px;
                line-height: 1.5;
                color: #333;
                white-space: pre-wrap;
            }
            @keyframes vocabPopupFadeIn {
                from { opacity: 0; }
                to   { opacity: 1; }
            }
            @keyframes vocabPopupSlideIn {
                from { transform: translateY(8px); opacity: 0; }
                to   { transform: translateY(0);   opacity: 1; }
            }
        `;
        document.head.appendChild(style);
    }

    // Whatever had focus when the modal opened, so it can be handed back on
    // close. Module-level because close() is public and is also reached from
    // the backdrop, the button and Escape.
    let returnTo = null;

    // True while the host page's dialog stack owns the card's keys.
    let managed = false;

    // `restoreFocus: false` is for the replacement close inside show() — that
    // call is tearing down a previous popup on the way to opening a new one,
    // and handing focus back mid-flight would fight the focus we are about to
    // set.
    function close(restoreFocus) {
        const root = document.getElementById(ROOT_ID);
        // Hand the dialog back before it leaves the DOM, so the host stack is
        // never left holding a detached node.
        const dialogs = window.MarsArDialogs;
        if (root && dialogs && dialogs.popTransient) dialogs.popTransient(root);
        managed = false;
        if (root) root.remove();
        document.removeEventListener('keydown', onKeyDown, true);
        const back = returnTo;
        returnTo = null;
        if (restoreFocus === false) return;
        try {
            if (back && back.isConnected && typeof back.focus === 'function') back.focus();
        } catch (e) { /* focus restore is best-effort */ }
    }

    /** Everything inside the card a keyboard can land on. */
    function focusables(root) {
        return Array.prototype.slice.call(root.querySelectorAll(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        )).filter((el) => !el.disabled && el.offsetParent !== null);
    }

    // Escape and Tab for pages with NO dialog manager of their own — today
    // index.html. Bound in the capture phase and swallowing the two keys it
    // handles, so the card is the layer that answers while it is open.
    //
    // Where a manager does exist (scene-viewer.html's MarsArDialogs) it drives
    // instead, and `managed` keeps onKeyDown out of the way. That split is not a
    // preference: MarsArDialogs binds on document/CAPTURE at page start, i.e.
    // before the popup's listener is ever added, so it always answers first and no
    // amount of stopPropagation here can pre-empt it. Registering with it —
    // see show() — is what actually puts the card on top.
    function onKeyDown(e) {
        if (managed) return;
        const root = document.getElementById(ROOT_ID);
        if (!root) return;

        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
            return;
        }
        if (e.key !== 'Tab') return;

        // Keep Tab inside the modal. Without the trap the very first Tab left the
        // card — measured, the fifth landed in the consent form behind the
        // overlay — while `aria-modal="true"` told a screen reader that
        // everything out there was inert.
        e.stopPropagation();
        const items = focusables(root);
        if (!items.length) { e.preventDefault(); return; }
        const first = items[0];
        const last = items[items.length - 1];
        const at = document.activeElement;
        if (!root.contains(at)) { first.focus(); e.preventDefault(); }
        else if (e.shiftKey && at === first) { last.focus(); e.preventDefault(); }
        else if (!e.shiftKey && at === last) { first.focus(); e.preventDefault(); }
    }

    function show(term, definition) {
        if (!term) return;
        // prefer the MarsVocab popover when the term lives in
        // the dictionary — that surface adds pronunciation, slow playback,
        // and the "mark known" affordance. Fall back to the legacy modal
        // when the term isn't catalogued.
        if (tryMarsVocabShow(term)) return;
        ensureStyles();
        // Read the opener BEFORE the teardown below, and tell that teardown not
        // to restore — otherwise re-opening from inside an open popup hands
        // focus back to the first opener and loses the current one.
        const opener = document.activeElement;
        close(false);
        returnTo = (opener && opener !== document.body) ? opener : null;

        const root = document.createElement('div');
        root.id = ROOT_ID;
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-label', term);
        // Focusable so the dialog itself takes focus: a screen reader then
        // announces the term and its definition. Focusing the close button
        // instead would announce only "Close".
        root.setAttribute('tabindex', '-1');

        const card = document.createElement('div');
        card.className = 'vocab-popup-card';

        const header = document.createElement('div');
        header.className = 'vocab-popup-header';

        const icon = document.createElement('span');
        icon.className = 'vocab-popup-icon';
        icon.innerHTML = '<span class="micon micon-book-open" aria-hidden="true"></span>';

        const termEl = document.createElement('span');
        termEl.className = 'vocab-popup-term';
        termEl.textContent = term;

        const closeBtn = document.createElement('button');
        closeBtn.className = 'vocab-popup-close';
        const closeLabel = (typeof window.i18nT === 'function')
            ? window.i18nT('vocab.close', 'Close')
            : 'Close';
        closeBtn.setAttribute('aria-label', closeLabel);
        closeBtn.textContent = '×';
        // Wrapped: a bare `close` would receive the click Event as its
        // restoreFocus argument.
        closeBtn.addEventListener('click', () => close());

        header.append(icon, termEl, closeBtn);

        const def = document.createElement('div');
        def.className = 'vocab-popup-definition';
        def.textContent = definition || '';

        card.append(header, def);
        root.appendChild(card);

        root.addEventListener('click', (e) => {
            if (e.target === root) close();
        });
        document.addEventListener('keydown', onKeyDown, true);

        document.body.appendChild(root);

        // Hand the card to the host page's dialog stack where there is one.
        // scene-viewer.html runs MarsArDialogs, which owns Escape and the Tab
        // trap for every layer on the page; registering makes the card the
        // TOP of that stack, so Escape closes it and leaves the Vocab panel
        // underneath open. Racing it instead — the obvious fix — cannot work:
        // it binds on document/capture at page start, so it always answers
        // first. Same idiom as decision-system.js's confirm card.
        // index.html loads vocab-popup.js with no MarsArDialogs at all, which is
        // why the local handler above still exists.
        const dialogs = window.MarsArDialogs;
        if (dialogs && dialogs.pushTransient) {
            dialogs.pushTransient(root, () => close());
            managed = true;
        }

        // After the push — pushTransient's focusInto lands on the close
        // button, and the dialog itself is the better target: a screen reader
        // then reads the term and its definition, not just "Close".
        setTimeout(() => {
            const live = document.getElementById(ROOT_ID);
            if (live) { try { live.focus(); } catch (e) { /* best-effort */ } }
        }, 0);
    }

    window.VocabPopup = { show, close };
})();
