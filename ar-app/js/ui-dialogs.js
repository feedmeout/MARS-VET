// ============================================================================
// MARS-VET — App-native dialogs
// ============================================================================
// Styled replacements for the browser's alert() / confirm() / prompt()
// ("<site> says" boxes), matching the app's cards/buttons. Loaded by the
// student app (index.html) and the teacher hub (hub.html). Exposes:
//   window.mvConfirm(message, opts?) -> Promise<boolean> (null for otherText)
//   window.mvPrompt(message, default?, opts?) -> Promise<string|null>
//   window.mvAlert(message, opts?)   -> Promise<void>   (fire-and-forget OK)
//   window.mvToast(message)          -> transient bottom toast (3.2 s)
//   window.mvKeepView(change)        -> runs change(), what the reader looks
//                                       at, or the field they type in, staying
//                                       where it is (Safari too)
// opts: { title, okText, cancelText, danger }
// ============================================================================
(function (w, d) {
    if (w.mvConfirm) return; // already loaded (idempotent)

    function injectStyles() {
        if (d.getElementById('mv-dialog-styles')) return;
        const s = d.createElement('style');
        s.id = 'mv-dialog-styles';
        s.textContent = `
        .mv-dialog{background:#fff;border:1px solid #cdd4de;border-radius:14px;max-width:440px;width:100%;margin:16px auto;box-sizing:border-box;overflow-wrap:anywhere;grid-column:1/-1;padding:22px 22px 18px;font-family:inherit}
        @media(min-width:1101px){.dashboard-main>.mv-dialog{scroll-margin-top:calc(var(--header-height) + var(--alert-bar-height) + var(--mv-demo-bar-h,0px))}}
        .mv-dialog-title{margin:0 0 10px;font-size:1.1rem;color:var(--text,#1a2233)}
        /* The message is running text, justified; Greek breaks at syllables where the browser can. */
        .mv-dialog-body{font-size:.95rem;line-height:1.5;color:var(--text-light,#5b6470);text-align:justify}
        .mv-dialog-body:lang(el){-webkit-hyphens:auto;hyphens:auto}
        .mv-dialog-input{width:100%;margin-top:14px;padding:9px 11px;border:1px solid #cdd4de;border-radius:9px;font-size:.95rem;box-sizing:border-box}
        .mv-dialog-note-label{display:block;margin-top:14px;font-size:.9rem;color:var(--text-light,#5b6470)}
        .mv-dialog-note{width:100%;margin-top:6px;padding:9px 11px;border:1px solid #cdd4de;border-radius:9px;font-size:.95rem;font-family:inherit;box-sizing:border-box;resize:vertical}
        .mv-dialog-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:10px;margin-top:20px}
        .mv-btn{padding:9px 18px;border-radius:9px;border:1px solid transparent;font-weight:600;font-size:.9rem;cursor:pointer;font-family:inherit}
        .mv-btn-primary{background:var(--accent,#1F7A4D);color:#fff}
        .mv-btn-danger{background:#B3261E;color:#fff}
        .mv-btn-ghost{background:#fff;color:var(--text,#1a2233);border-color:#cdd4de}
        .mv-btn:focus-visible{outline:2px solid var(--accent,#1F7A4D);outline-offset:2px}
        .mv-toast{position:fixed;left:50%;bottom:28px;transform:translate(-50%,12px);background:#1a2233;color:#fff;padding:12px 18px;border-radius:10px;font-size:.9rem;z-index:100001;opacity:0;transition:opacity .25s,transform .25s;max-width:90vw;box-shadow:0 10px 30px -8px rgba(0,0,0,.5)}
        .mv-toast.above-help{width:max-content;padding:3px 12px;line-height:1.2;transform:translate(-50%,0)}
        .mv-toast.show{opacity:1;transform:translate(-50%,0)}`;
        (d.head || d.documentElement).appendChild(s);
    }
    if (d.readyState !== 'loading') injectStyles();
    else d.addEventListener('DOMContentLoaded', injectStyles);

    const cards = [];
    const blocked = new Set();

    function placeCard(entry) {
        const { card, before } = entry;
        const screen = d.querySelector('.session-locked-screen, #paper-condition-notice') || d.querySelector('.screen.active');
        const host = screen || d.querySelector('main, [role="main"], .tab-content.active, .dashboard-container, body > .container') || d.body;
        const anchor = before && (!screen || screen.contains(before)) ? before : null;
        const parent = anchor ? anchor.parentNode : host;
        if (card.parentNode === parent) return false;
        const header = host.querySelector(':scope > [role="banner"], :scope > .screen-topbar');
        parent.insertBefore(card, anchor || (header ? header.nextSibling : host.firstChild));
        return true;
    }

    function focusCard(entry) {
        const nav = d.querySelector('.tab-nav');
        if (nav) entry.card.style.scrollMarginTop = nav.offsetHeight + 'px';
        entry.initial.focus({ preventScroll: true });
        entry.card.scrollIntoView({ block: 'start' });
    }

    let shown = null;
    function refreshCards() {
        const entry = cards[cards.length - 1];
        const needed = new Set();
        let moved = false;
        if (entry) {
            if (!entry.screen) moved = placeCard(entry);
            for (let child = entry.card; child !== d.body && child.id !== 'app' && child.parentNode; child = child.parentNode) {
                for (const sibling of child.parentNode.children) {
                    if (sibling === child || /^(SCRIPT|STYLE|LINK)$/.test(sibling.tagName)) continue;
                    if (child.parentNode === d.body && sibling.matches('.mv-toast, .session-warning-card, #offline-indicator, .reconnected-message, .update-notification, #update-banner, #marsvet-demo-ribbon')) continue;
                    if (blocked.has(sibling) || !sibling.hasAttribute('inert')) needed.add(sibling);
                }
            }
        }
        for (const node of blocked) {
            if (!needed.has(node)) {
                node.removeAttribute('inert');
                blocked.delete(node);
            }
        }
        for (const node of needed) {
            if (!blocked.has(node)) {
                node.setAttribute('inert', '');
                blocked.add(node);
            }
        }
        // Only a new or moved card takes focus; later page changes leave the reader where they are.
        if (entry && (moved || entry !== shown) && !entry.card.contains(d.activeElement)) focusCard(entry);
        shown = entry || null;
    }

    function keepFocus(e) {
        const entry = cards[cards.length - 1];
        if (entry && !entry.card.contains(e.target)) entry.initial.focus();
    }

    function cardKey(e) {
        const entry = cards[cards.length - 1];
        if (!entry) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            if (entry.cancel) entry.cancel();
            return;
        }
        if (e.key !== 'Tab') return;
        const items = Array.from(entry.card.querySelectorAll('input, textarea, button, [href], select'))
            .filter(el => !el.disabled && el.getClientRects().length);
        const first = items[0], last = items[items.length - 1];
        if (!first || !items.includes(d.activeElement) || d.activeElement === (e.shiftKey ? first : last)) {
            e.preventDefault();
            ((e.shiftKey ? last : first) || entry.initial).focus();
        }
    }

    // The press of Enter that opens a card does not answer it as well: the
    // browser gives the rest of the press, and its repeats while the key is
    // down, to the button that has the focus by then, often Cancel.
    let enterOn = null;
    function enterPress(e) {
        if (e.key !== 'Enter') return;
        const entry = cards[cards.length - 1];
        if (e.type === 'keydown' && !e.repeat) enterOn = e.target;
        else if (entry && enterOn && !entry.card.contains(enterOn)) {
            e.preventDefault();
            e.stopPropagation();
        }
    }
    d.addEventListener('keydown', enterPress, true);
    d.addEventListener('keypress', enterPress, true);

    // The page under an open card does not answer, and the reader may have
    // scrolled the card out of sight (the message after Create Teams speaks of
    // the list below it): a tap on the waiting page brings the card back. The
    // browser hands such a tap to an element around the card. A scroll or a
    // drag is no tap, and the wait keeps the tap's own click off the card.
    let press = null, bringBack = 0;
    function pressBeside(e) {
        clearTimeout(bringBack);
        const from = press, entry = cards[cards.length - 1];
        press = e.type === 'pointerdown' ? e : null;
        if (press || !from || !entry || entry.screen || e.target === entry.card || !e.target.contains(entry.card)) return;
        if (Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) > 10 || from.clientX >= d.documentElement.clientWidth) return;
        bringBack = setTimeout(() => {
            if (entry !== cards[cards.length - 1]) return;
            const nav = d.querySelector('.tab-nav'), box = entry.initial.getBoundingClientRect();
            if (box.top < (nav ? nav.offsetHeight : 0) || box.bottom > w.innerHeight) focusCard(entry);
        }, 350);
    }

    // Follow screen switches and keep newly rendered controls inert while an answer is pending.
    const watch = typeof MutationObserver === 'function' ? new MutationObserver(refreshCards) : null;
    w.mvPageCard = (card, { initial = card, before, cancel, screen = false } = {}) => {
        const entry = { card, initial, before, cancel, screen, opener: w.MV && w.MV.html.opener ? w.MV.html.opener() : d.activeElement };
        if (!cards.length) {
            d.addEventListener('keydown', cardKey, true);
            d.addEventListener('focusin', keepFocus, true);
            d.addEventListener('pointerdown', pressBeside, true);
            d.addEventListener('pointerup', pressBeside, true);
            if (watch) {
                watch.observe(d.body, { childList: true, subtree: true });
                d.querySelectorAll('.screen, .tab-content').forEach(el =>
                    watch.observe(el, { attributes: true, attributeFilter: ['class'] }));
            }
        }
        cards.push(entry);
        refreshCards();
        return () => {
            const index = cards.indexOf(entry);
            if (index < 0) return;
            const next = cards[index + 1];
            if (next && card.contains(next.opener)) next.opener = entry.opener;
            cards.splice(index, 1);
            card.remove();
            if (!cards.length) {
                d.removeEventListener('keydown', cardKey, true);
                d.removeEventListener('focusin', keepFocus, true);
                d.removeEventListener('pointerdown', pressBeside, true);
                d.removeEventListener('pointerup', pressBeside, true);
                if (watch) watch.disconnect();
            }
            refreshCards();
            if (index === cards.length && entry.opener && entry.opener.isConnected) entry.opener.focus();
        };
    };

    // Cancels the card on top, as Escape does, so whoever waits for it gets an
    // answer. False when none is open. (The browser's Back button in the hub.)
    w.mvCancelCard = () => {
        const entry = cards[cards.length - 1];
        if (!entry || !entry.cancel) return false;
        entry.cancel();
        return true;
    };

    let restoreScreen;
    w.mvSessionScreen = (page) => {
        if (restoreScreen) restoreScreen();
        const app = d.getElementById('app');
        page.className = 'session-locked-screen';
        page.setAttribute('tabindex', '-1');
        page.setAttribute('aria-labelledby', 'session-screen-heading');
        app.parentNode.insertBefore(page, app);
        const close = w.mvPageCard(page, { screen: true });
        app.hidden = true;
        restoreScreen = () => {
            app.hidden = false;
            restoreScreen = null;
            close();
        };
        return restoreScreen;
    };

    const pending = [];
    let busy = false;
    function mvDialog(opts) {
        const esc = (s) => MV.html.escape(s);
        return new Promise((resolve) => {
            if (busy) {
                pending.push(() => mvDialog(opts).then(resolve));
                return;
            }
            busy = true;
            injectStyles();
            const isConfirm = opts.kind === 'confirm', isPrompt = opts.kind === 'prompt';
            const ov = d.createElement('div');
            ov.className = 'mv-dialog';
            const uid = 'mvd-' + Math.random().toString(36).slice(2, 9);
            const labelId = opts.title ? uid + '-t' : uid + '-b';
            ov.setAttribute('role', 'dialog');
            ov.setAttribute('aria-labelledby', labelId);
            ov.setAttribute('aria-describedby', uid + '-b');
            ov.innerHTML = `
                ${opts.title ? `<h3 class="mv-dialog-title" id="${uid}-t">${esc(opts.title)}</h3>` : ''}
                <div class="mv-dialog-body" id="${uid}-b">${esc(opts.message).replace(/\n/g, '<br>')}</div>
                ${isPrompt ? `<input class="mv-dialog-input" type="text" aria-labelledby="${uid}-b">` : ''}
                ${isPrompt && opts.note ? `<label class="mv-dialog-note-label" for="${uid}-n">${esc(opts.note.label)}</label><textarea class="mv-dialog-note" id="${uid}-n" rows="3"></textarea>` : ''}
                <div class="mv-dialog-actions">
                  ${(isConfirm || isPrompt) ? `<button type="button" class="mv-btn mv-btn-ghost" data-act="cancel">${esc(opts.cancelText || ((w.MarsI18n && typeof w.MarsI18n.t === 'function') ? w.MarsI18n.t('common.cancel', 'Cancel') : 'Cancel'))}</button>` : ''}
                  ${opts.otherText ? `<button type="button" class="mv-btn mv-btn-ghost" data-act="other">${esc(opts.otherText)}</button>` : ''}
                  <button type="button" class="mv-btn ${opts.danger ? 'mv-btn-danger' : 'mv-btn-primary'}" data-act="ok">${esc(opts.okText || 'OK')}</button>
                </div>`;
            const input = ov.querySelector('.mv-dialog-input');
            if (input && opts.defaultValue) input.value = opts.defaultValue;
            // A prompt with a `note` asks two things in ONE dialog (a grade
            // and its optional feedback were two pop-ups in a row over the
            // report) and resolves { value, note }.
            const note = ov.querySelector('.mv-dialog-note');
            if (note && opts.note.value) note.value = opts.note.value;
            const fin = (v) => {
                if (!ov.isConnected) return;
                close();
                resolve(v);
                busy = false;
                if (pending.length) pending.shift()();
            };
            const cancelVal = isPrompt ? null : false;
            const cancel = () => fin(isConfirm || isPrompt ? cancelVal : true);
            const ok = () => {
                if (!isPrompt) return fin(true);
                const value = input ? input.value : '';
                fin(note ? { value, note: note.value } : value);
            };
            ov.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter' || e.target !== input) return;
                e.preventDefault();
                ok();
            });
            ov.querySelector('[data-act="ok"]').addEventListener('click', ok);
            const cb = ov.querySelector('[data-act="cancel"]');
            if (cb) cb.addEventListener('click', cancel);
            if (opts.otherText) ov.querySelector('[data-act="other"]').addEventListener('click', () => fin(null));
            const initial = input
                || (opts.danger && cb ? cb : ov.querySelector('[data-act="ok"]'));
            const close = w.mvPageCard(ov, { initial, cancel });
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
    w.mvConfirm = (message, opts) => { opts = opts || {}; return mvDialog({ kind: 'confirm', message, title: opts.title || dT('dialog.confirmTitle', 'Please confirm'), okText: opts.okText || 'OK', cancelText: opts.cancelText || dT('dialog.cancel', 'Cancel'), otherText: opts.otherText, danger: opts.danger }); };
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
        // Use the gap above Help when the message would land on the button.
        const help = d.getElementById('student-help-btn');
        if (help && help.offsetHeight) {
            const button = help.getBoundingClientRect();
            if (button.right > t.getBoundingClientRect().left && button.bottom > t.offsetTop) {
                // The student can scroll to Help while the toast is still up.
                const remaining = Math.max(0, d.documentElement.scrollHeight - w.innerHeight - w.scrollY);
                t.classList.add('above-help');
                t.style.bottom = (w.innerHeight - button.top + remaining + 2) + 'px';
            }
        }
        requestAnimationFrame(() => t.classList.add('show'));
        // 3.2 s is the project's success-toast lifetime (OPERATIONS.md) — the
        // same figure the attention rail's toast uses; mvToast lived 2.8 s.
        setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 3200);
    };
    // Change the page above what the reader is looking at without moving
    // what they look at. Notices stand in the page, under a screen's header,
    // not over it (the, one layer at a
    // time), so one can come or go above a student reading further down.
    // Chrome and Firefox hold the view still by themselves (CSS scroll
    // anchoring); Safari has none, and the text jumped by the notice's
    // height. There the element at the top of the view is measured before
    // and after the change, and the page scrolled back by the difference.
    // The change itself always runs; the rest is display only.
    // A field in use and in sight is held itself, in every browser: the
    // browsers hold the top of the view, and none of them at the top of the
    // page, so a notice under the header pushed the blank from under the
    // finger of a student who was typing.
    const fieldInUse = () => {
        const field = d.activeElement;
        if (!field || !/^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName)) return null;
        const box = field.getBoundingClientRect();
        return box.bottom > 0 && box.top < w.innerHeight ? field : null;
    };
    const anchored = !!(w.CSS && typeof w.CSS.supports === 'function' && w.CSS.supports('overflow-anchor', 'auto'));
    w.mvKeepView = (change) => {
        let mark = fieldInUse();
        let before = mark ? mark.getBoundingClientRect().top : 0;
        if (!mark && !anchored && (w.scrollY || w.pageYOffset || 0) > 0) {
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
