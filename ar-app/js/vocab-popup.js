// Inline definitions for terms outside the MarsVocab dictionary.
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
                margin: 10px 0;
                overflow-wrap: anywhere;
                grid-column: 1 / -1;
                flex-basis: 100%;
            }
            #${ROOT_ID} .vocab-popup-card {
                background: #ffffff;
                color: #1a1a1a;
                border: 1px solid #DDE3EA;
                border-radius: 6px;
                padding: 14px 16px;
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
        `;
        document.head.appendChild(style);
    }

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

        e.stopPropagation();
        const items = focusables(root);
        if (!items.length) { e.preventDefault(); return; }
        const first = items[0];
        const last = items[items.length - 1];
        const at = document.activeElement;
        if (at === root) { (e.shiftKey ? last : first).focus(); e.preventDefault(); }
        else if (!root.contains(at)) { first.focus(); e.preventDefault(); }
        else if (e.shiftKey && at === first) { last.focus(); e.preventDefault(); }
        else if (!e.shiftKey && at === last) { first.focus(); e.preventDefault(); }
    }

    function show(term, definition) {
        if (!term) return;
        if (tryMarsVocabShow(term)) return;
        ensureStyles();
        const previous = document.getElementById(ROOT_ID);
        const opener = previous && previous.contains(document.activeElement) ? returnTo : document.activeElement;
        close(false);
        returnTo = (opener && opener !== document.body) ? opener : null;

        const root = document.createElement('div');
        root.id = ROOT_ID;
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-describedby', 'vocab-popup-definition');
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
        closeBtn.type = 'button';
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
        def.id = 'vocab-popup-definition';
        def.className = 'vocab-popup-definition';
        def.textContent = definition || '';

        card.append(header, def);
        root.appendChild(card);

        document.addEventListener('keydown', onKeyDown, true);
        if (returnTo) (returnTo.closest('p') || returnTo).after(root);
        else (document.querySelector('.screen.active, main') || document.body).appendChild(root);

        const dialogs = window.MarsArDialogs;
        if (dialogs && dialogs.pushTransient) {
            dialogs.pushTransient(root, () => close());
            managed = true;
        }

        root.focus({ preventScroll: true });
        root.scrollIntoView({ block: 'nearest' });
    }

    window.VocabPopup = { show, close };
})();
