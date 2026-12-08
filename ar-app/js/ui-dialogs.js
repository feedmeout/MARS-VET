// ============================================================================
// MARS-VET — App-native dialogs
// ============================================================================
// Styled replacements for the browser's alert() / confirm() / prompt()
// ("<site> says" boxes), matching the app's cards/buttons. Loaded by the
// student app (index.html) and the teacher hub (hub.html). Exposes:
//   window.mvConfirm(message, opts?) -> Promise<boolean>
//   window.mvPrompt(message, default?, opts?) -> Promise<string|null>
//   window.mvAlert(message, opts?)   -> Promise<void>   (fire-and-forget OK)
//   window.mvToast(message)          -> transient bottom toast (3.2 s)
//   window.mvKeepView(change)        -> runs change(), what the reader looks
//                                       at staying where it is (Safari too)
// opts: { title, okText, cancelText, danger }
// ============================================================================
(function (w, d) {
    if (w.mvConfirm) return; // already loaded (idempotent)

    function injectStyles() {
        if (d.getElementById('mv-dialog-styles')) return;
        const s = d.createElement('style');
        s.id = 'mv-dialog-styles';
        s.textContent = `
        /* A tall dialog put its own buttons out of reach.
           There was no max-height here and no overflow on the scrim, and a
           flex item centred by align-items overflows its container equally at
           BOTH ends — inside a position:fixed box with overflow:visible, which
           contributes nothing to document scroll. So the overflow was
           unreachable by touch, and .mv-dialog-actions is the last child: the
           bottom half of it ate the buttons.
           The dialog this matters for is the consent WITHDRAWAL confirm
           (~500 characters over four paragraphs in both languages). On a phone
           in landscape, or with Android font scaling up, "Delete my data" and
           "Keep my data" were simply off-screen.
           Same shape ms-states.js settled on for its own modal — flex-start
           plus overflow-y on the scrim, margin:auto to keep it centred when
           there IS room, and a dvh max-height with a vh fallback for browsers
           that ignore dvh. */
        .mv-dialog-overlay{position:fixed;inset:0;background:rgba(15,22,38,.55);display:flex;align-items:flex-start;justify-content:center;z-index:100000;padding:20px;overflow-y:auto;animation:mvFade .12s ease}
        @keyframes mvFade{from{opacity:0}to{opacity:1}}
        .mv-dialog{background:#fff;border-radius:14px;max-width:440px;width:100%;margin:auto;max-height:90vh;max-height:90dvh;overflow-y:auto;box-shadow:0 18px 50px -12px rgba(0,0,0,.45);padding:22px 22px 18px;font-family:inherit}
        .mv-dialog-title{margin:0 0 10px;font-size:1.1rem;color:var(--text,#1a2233)}
        /* The message is running text, justified as the owner asked on 8 Dec
           2026; Greek breaks at syllables where the browser can. */
        .mv-dialog-body{font-size:.95rem;line-height:1.5;color:var(--text-light,#5b6470);text-align:justify}
        .mv-dialog-body:lang(el){-webkit-hyphens:auto;hyphens:auto}
        .mv-dialog-input{width:100%;margin-top:14px;padding:9px 11px;border:1px solid #cdd4de;border-radius:9px;font-size:.95rem;box-sizing:border-box}
        .mv-dialog-note-label{display:block;margin-top:14px;font-size:.9rem;color:var(--text-light,#5b6470)}
        .mv-dialog-note{width:100%;margin-top:6px;padding:9px 11px;border:1px solid #cdd4de;border-radius:9px;font-size:.95rem;font-family:inherit;box-sizing:border-box;resize:vertical}
        .mv-dialog-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:20px}
        .mv-btn{padding:9px 18px;border-radius:9px;border:1px solid transparent;font-weight:600;font-size:.9rem;cursor:pointer;font-family:inherit}
        .mv-btn-primary{background:var(--accent,#1F7A4D);color:#fff}
        .mv-btn-danger{background:#B3261E;color:#fff}
        .mv-btn-ghost{background:#fff;color:var(--text,#1a2233);border-color:#cdd4de}
        .mv-btn:focus-visible{outline:2px solid var(--accent,#1F7A4D);outline-offset:2px}
        .mv-toast{position:fixed;left:50%;bottom:28px;transform:translate(-50%,12px);background:#1a2233;color:#fff;padding:12px 18px;border-radius:10px;font-size:.9rem;z-index:100001;opacity:0;transition:opacity .25s,transform .25s;max-width:90vw;box-shadow:0 10px 30px -8px rgba(0,0,0,.5)}
        .mv-toast.show{opacity:1;transform:translate(-50%,0)}`;
        (d.head || d.documentElement).appendChild(s);
    }
    if (d.readyState !== 'loading') injectStyles();
    else d.addEventListener('DOMContentLoaded', injectStyles);

    function mvDialog(opts) {
        const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        return new Promise((resolve) => {
            injectStyles();
            const isConfirm = opts.kind === 'confirm', isPrompt = opts.kind === 'prompt';
            const ov = d.createElement('div');
            ov.className = 'mv-dialog-overlay';
            // An accessible NAME and DESCRIPTION. role="dialog" alone
            // announced only "dialog": the teacher heard neither the title
            // ("Delete class?") nor the body, and the prompt's input —
            // which asks the grading question — had no label at all. Ids are
            // per-dialog so nested/rapid dialogs can't cross-reference.
            const uid = 'mvd-' + Math.random().toString(36).slice(2, 9);
            const labelId = opts.title ? uid + '-t' : uid + '-b';
            ov.innerHTML = `
              <div class="mv-dialog" role="dialog" aria-modal="true"
                   aria-labelledby="${labelId}" aria-describedby="${uid}-b">
                ${opts.title ? `<h3 class="mv-dialog-title" id="${uid}-t">${esc(opts.title)}</h3>` : ''}
                <div class="mv-dialog-body" id="${uid}-b">${esc(opts.message).replace(/\n/g, '<br>')}</div>
                ${isPrompt ? `<input class="mv-dialog-input" type="text" aria-labelledby="${uid}-b">` : ''}
                ${isPrompt && opts.note ? `<label class="mv-dialog-note-label" for="${uid}-n">${esc(opts.note.label)}</label><textarea class="mv-dialog-note" id="${uid}-n" rows="3"></textarea>` : ''}
                <div class="mv-dialog-actions">
                  ${(isConfirm || isPrompt) ? `<button type="button" class="mv-btn mv-btn-ghost" data-act="cancel">${esc(opts.cancelText || ((w.MarsI18n && typeof w.MarsI18n.t === 'function') ? w.MarsI18n.t('common.cancel', 'Cancel') : 'Cancel'))}</button>` : ''}
                  <button type="button" class="mv-btn ${opts.danger ? 'mv-btn-danger' : 'mv-btn-primary'}" data-act="ok">${esc(opts.okText || 'OK')}</button>
                </div>
              </div>`;
            d.body.appendChild(ov);
            const input = ov.querySelector('.mv-dialog-input');
            if (input && opts.defaultValue) input.value = opts.defaultValue;
            // A prompt with a `note` asks two things in ONE dialog (a grade
            // and its optional feedback were two pop-ups in a row over the
            // report, user test 3 Dec 2026) and resolves { value, note }.
            const note = ov.querySelector('.mv-dialog-note');
            if (note && opts.note.value) note.value = opts.note.value;
            // Restore focus to whatever opened the dialog; without it
            // every dismissal dropped the teacher on <body> and they had to
            // tab back through the whole hub.
            const returnTo = d.activeElement;
            const fin = (v) => {
                d.removeEventListener('keydown', onKey);
                ov.remove();
                try {
                    if (returnTo && returnTo.isConnected && typeof returnTo.focus === 'function') {
                        returnTo.focus();
                    }
                } catch (e) { /* focus restore is best-effort */ }
                resolve(v);
            };
            const cancelVal = isPrompt ? null : false;
            const ok = () => {
                if (!isPrompt) return fin(true);
                const value = input ? input.value : '';
                fin(note ? { value, note: note.value } : value);
            };
            // Enter used to call ok() from a DOCUMENT listener whatever had
            // focus. Because a document keydown handler runs before the
            // browser activates the focused button, pressing Enter while
            // Cancel was focused resolved TRUE — on "Delete All Teams?" and
            // "Delete class?" that confirms the thing the user was
            // reaching for Cancel to avoid. A focused action button now
            // activates itself; Enter stays a shortcut only from elsewhere
            // (notably the prompt input, where submitting is the point).
            const onKey = (e) => {
                // An alert could not be dismissed at all.
                //
                // Escape and the backdrop were wired for confirm and prompt
                // only, on the reasoning that an alert has an OK button and
                // needs no second way out. That holds right up until the OK
                // button is the thing you cannot reach — which is exactly the
                // overflow case the scrim CSS above was just fixed for, and
                // mvAlert carries scenario and teacher-authored text of
                // unbounded length (showHotspotInfo passes it straight
                // through). A confirm at least resolved to its safe default;
                // an alert was a page reload.
                //
                // For an alert there is no cancel semantics to get wrong:
                // both buttons mean "I have read it", so Escape resolving the
                // same value the OK button resolves is not a decision made on
                // the user's behalf.
                if (e.key === 'Escape') { fin(isConfirm || isPrompt ? cancelVal : true); return; }
                if (e.key !== 'Enter') return;
                const onActionBtn = e.target && typeof e.target.closest === 'function'
                    && e.target.closest('.mv-dialog-actions button');
                if (onActionBtn) return;
                if (e.target === note) return;   // a new line in the note, not "save"
                ok();
            };
            // Keep Tab inside the modal. Without a trap, tabbing off
            // the last button walked into the page behind an aria-modal
            // dialog, where a screen reader announces nothing.
            const trapKey = (e) => {
                if (e.key !== 'Tab') return;
                const items = Array.prototype.slice.call(
                    ov.querySelectorAll('input, textarea, button')).filter((el) => !el.disabled);
                if (!items.length) return;
                const first = items[0], last = items[items.length - 1];
                if (e.shiftKey && d.activeElement === first) { last.focus(); e.preventDefault(); }
                else if (!e.shiftKey && d.activeElement === last) { first.focus(); e.preventDefault(); }
            };
            ov.addEventListener('keydown', trapKey);
            ov.querySelector('[data-act="ok"]').addEventListener('click', ok);
            const cb = ov.querySelector('[data-act="cancel"]');
            if (cb) cb.addEventListener('click', () => fin(cancelVal));
            // The backdrop matters more than Escape here, because the device
            // an alert gets stuck on is a phone and a phone has no Escape key.
            // An alert dismisses to the same value its OK button gives, for
            // the reason in onKey; a confirm or prompt still takes the safe
            // default, which is the pre-existing behaviour.
            //
            // The overlay is appended synchronously by the click that opens
            // the dialog, so the SECOND click of a double-click on that
            // button lands on the backdrop (e.detail 2) and closed a confirm
            // as Cancel before it could be read. Only a deliberate click
            // (detail 1) dismisses.
            ov.addEventListener('click', (e) => {
                if (e.detail > 1) return;
                if (e.target !== ov) return;
                fin(isConfirm || isPrompt ? cancelVal : true);
            });
            d.addEventListener('keydown', onKey);
            // A destructive dialog opens with CANCEL focused, not the button
            // that does the destroying. The safe choice should be the one a
            // stray Enter or Space lands on; the user has to travel to reach
            // "Delete". Prompts still focus their input, and ordinary
            // dialogs still focus OK.
            const initial = input
                || (opts.danger && cb ? cb : ov.querySelector('[data-act="ok"]'));
            setTimeout(() => initial && initial.focus(), 0);
        });
    }
    // Default chrome localizes through i18nT when a table is loaded (student
    // app), so a Greek question never ships English buttons. "OK" is kept —
    // it reads the same in both languages. A teacher page (one that loads the
    // teacher layer, js/i18n-core.js) takes the layer's common words instead,
    // in the teacher's voice: the student table's are written to a student.
    const dT = (key, fallback) => {
        const core = w.MarsI18n;
        const common = 'common.' + String(key).split('.').pop();
        if (core && typeof core.has === 'function' && core.has(common)) return core.t(common, fallback);
        return (typeof w.i18nT === 'function') ? w.i18nT(key, fallback) : fallback;
    };
    w.mvConfirm = (message, opts) => { opts = opts || {}; return mvDialog({ kind: 'confirm', message, title: opts.title || dT('dialog.confirmTitle', 'Please confirm'), okText: opts.okText || 'OK', cancelText: opts.cancelText || dT('dialog.cancel', 'Cancel'), danger: opts.danger }); };
    w.mvAlert = (message, opts) => { opts = opts || {}; return mvDialog({ kind: 'alert', message, title: opts.title || '', okText: opts.okText || 'OK' }); };
    w.mvPrompt = (message, defaultValue, opts) => { opts = opts || {}; return mvDialog({ kind: 'prompt', message, title: opts.title || '', defaultValue: defaultValue || '', okText: opts.okText || 'OK', cancelText: opts.cancelText || dT('dialog.cancel', 'Cancel'), note: opts.note || null }); };
    // A toast is the ONLY feedback several hub actions give, and it was
    // silent to a screen reader. Order matters as much as the attribute: a
    // live region has to be in the document BEFORE its text is set, or the
    // text is simply part of the element when it is inserted and nothing is
    // announced. So: create, mark, append, and only then write.
    w.mvToast = (message) => {
        const t = d.createElement('div');
        t.className = 'mv-toast';
        t.setAttribute('role', 'status');
        t.setAttribute('aria-live', 'polite');
        t.setAttribute('aria-atomic', 'true');
        d.body.appendChild(t);
        t.textContent = message;
        requestAnimationFrame(() => t.classList.add('show'));
        // 3.2 s is the project's success-toast lifetime (OPERATIONS.md) — the
        // same figure the attention rail's toast uses; mvToast lived 2.8 s.
        setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 3200);
    };
    // Change the page above what the reader is looking at without moving
    // what they look at. Notices stand in the page, under a screen's header,
    // not over it (the owner's phone test of 8 Dec 2026, one layer at a
    // time), so one can come or go above a student reading further down.
    // Chrome and Firefox hold the view still by themselves (CSS scroll
    // anchoring); Safari has none, and the text jumped by the notice's
    // height. There the element at the top of the view is measured before
    // and after the change, and the page scrolled back by the difference.
    // The change itself always runs; the rest is display only.
    const anchored = !!(w.CSS && typeof w.CSS.supports === 'function' && w.CSS.supports('overflow-anchor', 'auto'));
    w.mvKeepView = (change) => {
        let mark = null;
        let before = 0;
        if (!anchored && (w.scrollY || w.pageYOffset || 0) > 0) {
            try {
                mark = d.elementFromPoint(Math.round((w.innerWidth || 0) / 2), 2);
                if (mark) before = mark.getBoundingClientRect().top;
            } catch (e) { mark = null; }
        }
        const out = change();
        if (mark && mark.isConnected) {
            try {
                const moved = mark.getBoundingClientRect().top - before;
                if (Math.abs(moved) >= 1) w.scrollBy(0, moved);
            } catch (e) { /* display only */ }
        }
        return out;
    };
})(window, document);
