/**
 * MARS-VET — Designed moments & states
 * --------------------------------------------------------
 * Companion JS for the .ms-* CSS components in app-styles.css.
 *
 * Each public function below renders one of the .ms-* surfaces from an
 * existing live-state hook (offline, marker-lost, completion, undo
 * window, vocabulary-mastered). The CSS does the visual work; the
 * module just produces the markup, wires accessibility (aria-live,
 * role="dialog", focus trap), and hides itself when the underlying
 * state clears.
 *
 *   MarsStates.renderStateCard(target, variant, { title, body, cta, … })
 *   MarsStates.showVocabRibbon(term)
 *   MarsStates.showTrackingStrip(parent) / hideTrackingStrip()
 *   MarsStates.showSubmitReview({ checklist, meta }) → Promise<'submit'|'cancel'>
 *   MarsStates.showUndoWindow({ seconds, onExpire, onUndo })
 *   MarsStates.showCompletionScreen(target, { title, locations, roles, … })
 *   MarsStates.markUnlockSeal(card, scenarioId)
 *
 * The module is intentionally framework-free — no React, no template
 * library. It uses the same i18n hook as session-resume.js (LoginI18n
 * with fallback) so EN/EL strings come through.
 */
(function () {
    'use strict';

    function t(key, fallback) {
        if (window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key]) {
            const lang = window.LoginI18n.getLanguage();
            return window.LoginI18n.map[key][lang] ?? window.LoginI18n.map[key].en;
        }
        return fallback;
    }

    function escapeHtml(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function formatStr(str, values) {
        if (!values) return str;
        return String(str).replace(/\{(\w+)\}/g, (m, k) => (values[k] != null ? values[k] : m));
    }

    // A change to the page that leaves what the student is reading where it
    // is (window.mvKeepView, js/ui-dialogs.js), or the change alone where
    // that is not loaded.
    function keepView(change) {
        return (typeof window.mvKeepView === 'function') ? window.mvKeepView(change) : change();
    }

    /**
     * Put an undo strip in the page, never over it (the owner's phone test of
     * 8 Dec 2026, one layer at a time). On the writing page it goes right
     * after the Submit bar, where the report was just sent, ahead of the
     * feedback and its Continue; on any other screen right under the
     * header, where the coaching notes stand. Until then it was fixed over
     * the screen's foot, on top of the page's own buttons.
     */
    function placeInPage(strip) {
        keepView(() => {
            const screen = (typeof document.querySelector === 'function')
                ? document.querySelector('.screen.active') : null;
            const find = (sel) => (screen && typeof screen.querySelector === 'function') ? screen.querySelector(sel) : null;
            const bar = find('#writing-actions');
            const head = bar ? null : find(':scope > [role="banner"], :scope > .screen-topbar');
            const after = bar || head;
            if (after && typeof after.insertAdjacentElement === 'function') after.insertAdjacentElement('afterend', strip);
            else if (screen && typeof screen.insertBefore === 'function') screen.insertBefore(strip, screen.firstChild);
            else document.body.appendChild(strip);
        });
    }

    // Take a strip out of the page, what the student is reading staying put.
    function takeOut(strip) {
        if (strip.parentNode) keepView(() => strip.remove());
    }

    function illusPath() {
        // Resolve the path to assets/illustrations.svg relative to whatever
        // page is loading us (ar-app/index.html, ar-app/student-login.html, etc.)
        const base = (document.querySelector('script[src*="ms-states.js"]')?.src || '')
            .replace(/js\/ms-states\.js.*$/, '');
        return base + 'assets/illustrations.svg';
    }

    /**
     * Render a .ms-state card into a target element.
     *
     * @param {HTMLElement|string} target — element or selector
     * @param {string} variant — empty / not-found / permission / tracking / offline / completed
     * @param {object} options — { eyebrow, title, body, ctaLabel, ctaHandler,
     *                              secondaryLabel, secondaryHandler, asideHtml,
     *                              illustration (symbol id), onDark (boolean) }
     */
    function renderStateCard(target, variant, options = {}) {
        const el = typeof target === 'string' ? document.querySelector(target) : target;
        if (!el) return null;
        const card = document.createElement('div');
        card.className = 'ms-state ms-state-' + variant + (options.onDark ? ' on-dark' : '');
        const illusId = options.illustration || defaultIllustration(variant);
        const safe = (s) => s == null ? '' : escapeHtml(s);
        const safeHtml = (s) => s == null ? '' : s; // raw HTML — caller is trusted (i18n strings)
        card.innerHTML = `
            ${options.eyebrow ? `<span class="ms-state-eyebrow">${safe(options.eyebrow)}</span>` : ''}
            ${illusId ? `<svg class="ms-state-illus" viewBox="0 0 320 220" aria-hidden="true"><use href="${illusPath()}#${illusId}" /></svg>` : ''}
            <h2 class="ms-state-title">${safe(options.title || '')}</h2>
            ${options.body ? `<p class="ms-state-body">${safeHtml(options.body)}</p>` : ''}
            ${options.ctaLabel ? `<button type="button" class="ms-state-cta" data-ms-cta>${safe(options.ctaLabel)}</button>` : ''}
            ${options.secondaryLabel ? `<button type="button" class="ms-state-cta ms-state-cta-secondary" data-ms-secondary>${safe(options.secondaryLabel)}</button>` : ''}
            ${options.asideHtml ? `<p class="ms-state-aside">${safeHtml(options.asideHtml)}</p>` : ''}
        `;
        if (options.ctaHandler) {
            card.querySelector('[data-ms-cta]')?.addEventListener('click', options.ctaHandler);
        }
        if (options.secondaryHandler) {
            card.querySelector('[data-ms-secondary]')?.addEventListener('click', options.secondaryHandler);
        }
        // Replace existing content unless caller asked us to append
        if (options.append) {
            el.appendChild(card);
        } else {
            el.innerHTML = '';
            el.appendChild(card);
        }
        return card;
    }

    function defaultIllustration(variant) {
        return ({
            'empty':      'illus-notebook-locked',
            'not-found':  'illus-magnifier-card',
            'permission': 'illus-camera-blocked',
            'tracking':   'illus-target-drift',
            'offline':    'illus-cloud-storage',
            'completed':  'illus-finished-book'
        })[variant] || null;
    }

    // ===== §4  Vocab ribbon =================================================

    const _ribbonShown = new Set(); // debounce per-word within a session

    function showVocabRibbon(term, opts = {}) {
        if (!term) return;
        const key = String(term).toLowerCase();
        if (!opts.force && _ribbonShown.has(key)) return;
        _ribbonShown.add(key);

        // Clean up any in-flight ribbon (rare; we only show one at a time)
        document.querySelectorAll('.ms-vocab-ribbon').forEach(el => el.remove());

        const label = t('vocab-ribbon.label', 'added to your glossary');
        const see = t('vocab-ribbon.see', 'See');
        const el = document.createElement('div');
        el.className = 'ms-vocab-ribbon';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.innerHTML = `
            <span class="check" aria-hidden="true">&#10003;</span>
            <span class="term">${escapeHtml(term)}</span>
            <span class="label">${escapeHtml(label)}</span>
            <button type="button" class="see" data-ms-see>${escapeHtml(see)}</button>
        `;
        document.body.appendChild(el);
        // Trigger the slide-in via the data attribute the CSS keys on.
        requestAnimationFrame(() => el.setAttribute('data-show', ''));

        const seeBtn = el.querySelector('[data-ms-see]');
        if (seeBtn && typeof opts.onSee === 'function') {
            seeBtn.addEventListener('click', () => opts.onSee(term));
        } else if (seeBtn) {
            seeBtn.addEventListener('click', () => _scrollToTermInWritingArea(term));
        }

        // Hold 4s then slide out, then remove.
        setTimeout(() => {
            el.removeAttribute('data-show');
            setTimeout(() => el.remove(), 320);
        }, 4000);
    }

    function _scrollToTermInWritingArea(term) {
        const area = document.querySelector('#writing-textarea, textarea.writing-area, .writing-area textarea');
        if (!area) return;
        const idx = area.value.toLowerCase().indexOf(String(term).toLowerCase());
        if (idx < 0) return;
        area.focus();
        try { area.setSelectionRange(idx, idx + term.length); } catch (_) { /* noop */ }
    }

    function resetVocabRibbonDebounce() { _ribbonShown.clear(); }

    // ===== §5  Tracking-lost HUD strip ======================================
    // No caller today: the AR view is a 2D scene and tracks nothing, so the
    // message (tracking-strip.msg) points the student back to AR View rather
    // than at a marker.

    let _trackingStripEl = null;
    let _trackingParent = null;

    function showTrackingStrip(parent) {
        const host = parent || document.querySelector('#ar-screen, .ar-view, body');
        if (!host) return;
        if (_trackingStripEl && _trackingStripEl.isConnected) return; // already shown
        const el = document.createElement('div');
        el.className = 'ms-tracking-strip';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'assertive');
        el.innerHTML = `
            <span class="dot" aria-hidden="true"></span>
            <span class="msg">${escapeHtml(t('tracking-strip.msg', 'View interrupted · open AR View again'))}</span>
        `;
        host.appendChild(el);
        _trackingStripEl = el;
        _trackingParent = host;
        // Apply absolute positioning relative to host — needs `position`
        // on the host. If host is body, the strip uses position:absolute
        // which falls back to viewport coordinates, which is fine.
        requestAnimationFrame(() => el.setAttribute('data-show', ''));
    }

    function hideTrackingStrip() {
        if (!_trackingStripEl) return;
        const el = _trackingStripEl;
        el.removeAttribute('data-show');
        _trackingStripEl = null;
        setTimeout(() => { if (el && el.parentNode) el.remove(); }, 320);
    }

    // ===== §2  Submit-review modal ===========================================

    /**
     * Render the pre-submit review modal. Returns a Promise that resolves
     * to 'submit' (user confirmed) or 'cancel' (user backed out / Esc).
     *
     * @param {object} options
     *   .checklist  — Array<{ ok: boolean, label: string, note?: string }>
     *   .meta       — Array<{ label: string, value: string, pulse?: boolean }>
     *   .title      — the question, when it is not the plain one ("6 blanks
     *                 are still empty. Send anyway?")
     *   .submitLabel — the send button's words to match it ("Send anyway")
     *
     * The eyebrow names no role: it read "Recorder · review before sending"
     * to a Navigator who wrote the report (user test of 2 Dec 2026, p3, p4).
     */
    function showSubmitReview(options = {}) {
        return new Promise((resolve) => {
            // Backdrop scrim — reuse the legacy session-locked overlay class
            // (it already exists in app-styles.css) and overlay the modal on top.
            const overlay = document.createElement('div');
            overlay.className = 'ms-modal-scrim';
            // The scrim's styles are INLINE, so they beat any `.ms-modal-scrim`
            // rule a stylesheet could add; the scroll behaviour has to be set
            // here or not at all.
            //
            // `align-items:flex-start` + `overflow-y:auto` rather than
            // `center`: a flex item centred by `align-items` overflows its
            // container equally at both ends, and the top half of that
            // overflow cannot be scrolled to. The modal carries `margin:auto`,
            // which still centres it whenever there is room. Belt and braces
            // for the modal's own `max-height` — that is expressed in `dvh`,
            // and on a browser old enough to ignore `dvh` the `vh` fallback
            // can still exceed the visible area on iOS.
            overlay.style.cssText =
                'position:fixed; inset:0; background:rgba(15,22,38,0.72); z-index:10000;' +
                ' display:flex; align-items:flex-start; justify-content:center; padding:24px;' +
                ' overflow-y:auto;';

            const titleId = 'ms-review-title-' + Date.now();
            const modal = document.createElement('div');
            modal.className = 'ms-submit-review';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.setAttribute('aria-labelledby', titleId);

            const checklist = (options.checklist || []).map((row) => {
                const ok = row.ok !== false;
                return `
                    <li>
                        <span class="tick${ok ? '' : ' miss'}" aria-hidden="true">${ok ? '✓' : '!'}</span>
                        <span>${escapeHtml(row.label || '')}</span>
                        <span class="note">${escapeHtml(row.note || '')}</span>
                    </li>`;
            }).join('');

            const meta = (options.meta || []).map((row) => `
                <div>
                    <div class="label">${escapeHtml(row.label || '')}</div>
                    <div class="value">${row.pulse ? '<span class="pulse" aria-hidden="true"></span> ' : ''}${escapeHtml(row.value || '')}</div>
                </div>`).join('');

            modal.innerHTML = `
                <header>
                    <span class="eyebrow">${escapeHtml(t('submit-review.eyebrow', 'Review before sending'))}</span>
                    <h3 id="${titleId}">${escapeHtml(options.title || t('submit-review.title', "Submit your team's response?"))}</h3>
                </header>
                <ul class="ms-review-checklist">${checklist}</ul>
                ${meta ? `<div class="ms-review-meta">${meta}</div>` : ''}
                <footer>
                    <button type="button" class="ms-review-cancel" data-ms-cancel>${escapeHtml(t('submit-review.cancel', 'Keep editing'))}</button>
                    <button type="button" class="ms-review-submit" data-ms-submit>${escapeHtml(options.submitLabel || t('submit-review.submit', 'Submit response'))}</button>
                </footer>
            `;
            overlay.appendChild(modal);
            document.body.appendChild(overlay);

            // Focus trap — gather the focusable nodes inside the modal and cycle
            // Tab / Shift+Tab between first and last. Stash the previously
            // focused element so we can restore on close.
            const previouslyFocused = document.activeElement;
            const focusables = () => modal.querySelectorAll(
                'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
            );
            const first = () => focusables()[0];
            const last = () => {
                const list = focusables();
                return list[list.length - 1];
            };
            const onKeyDown = (e) => {
                if (e.key === 'Escape') { e.preventDefault(); close('cancel'); return; }
                if (e.key !== 'Tab') return;
                const focusableList = focusables();
                if (focusableList.length === 0) return;
                if (e.shiftKey && document.activeElement === first()) {
                    e.preventDefault(); last().focus();
                } else if (!e.shiftKey && document.activeElement === last()) {
                    e.preventDefault(); first().focus();
                }
            };
            document.addEventListener('keydown', onKeyDown);

            const close = (result) => {
                document.removeEventListener('keydown', onKeyDown);
                overlay.remove();
                if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
                    try { previouslyFocused.focus(); } catch (_) { /* noop */ }
                }
                resolve(result);
            };

            modal.querySelector('[data-ms-submit]').addEventListener('click', () => close('submit'));
            modal.querySelector('[data-ms-cancel]').addEventListener('click', () => close('cancel'));
            // Click on scrim (outside modal) cancels
            overlay.addEventListener('click', (e) => { if (e.target === overlay) close('cancel'); });

            // Focus the primary action on next paint (gives screen readers
            // time to announce the dialog title first).
            requestAnimationFrame(() => {
                modal.querySelector('[data-ms-submit]')?.focus();
            });
        });
    }

    /**
     * Render the 30-second undo strip after a submission. Returns the strip
     * element (so the caller can dismiss it manually) and the timer handle.
     *
     * @param {object} options
     *   .seconds   — countdown duration (default 30)
     *   .onExpire  — called when the timer runs out without an undo
     *   .onUndo    — called if the user taps Undo
     */
    function showUndoWindow(options = {}) {
        const seconds = options.seconds || 30;
        const strip = document.createElement('div');
        strip.className = 'ms-review-undo';
        // In the page, right after the Submit bar (placeInPage).

        const announce = document.createElement('div');
        announce.setAttribute('role', 'status');
        announce.setAttribute('aria-live', 'polite');
        announce.setAttribute('aria-atomic', 'true');
        announce.className = 'sr-only';
        announce.style.cssText = 'position:absolute; left:-9999px; top:auto; width:1px; height:1px; overflow:hidden;';

        strip.innerHTML = `
            <span class="label"><strong>${escapeHtml(t('submit-review.sent-label', 'Response sent · your team can still undo').split(' · ')[0])}</strong> · ${escapeHtml(t('submit-review.sent-label', 'Response sent · your team can still undo').split(' · ')[1] || '')}</span>
            <span class="countdown" data-ms-countdown>${seconds}${escapeHtml(t('submit-review.countdown-suffix', 's'))}</span>
            <button type="button" data-ms-undo>${escapeHtml(t('submit-review.undo', 'Undo'))}</button>
        `;
        strip.appendChild(announce);
        placeInPage(strip);

        const countdownEl = strip.querySelector('[data-ms-countdown]');
        let remaining = seconds;
        // Drain the progress bar across the seconds duration via the
        // --undo-progress custom property the CSS keys on.
        strip.style.setProperty('--undo-progress', '100%');
        const start = performance.now();
        function tickBar(now) {
            const t = Math.min((now - start) / (seconds * 1000), 1);
            strip.style.setProperty('--undo-progress', ((1 - t) * 100).toFixed(1) + '%');
            if (t < 1 && remaining > 0 && strip.parentNode) requestAnimationFrame(tickBar);
        }
        requestAnimationFrame(tickBar);

        const announceTime = (s) => {
            const key = s <= 5 ? 'submit-review.announce-final' : 'submit-review.announce-time';
            const fallback = s <= 5
                ? `Submission will be final in ${s} seconds`
                : `${s} seconds remaining to undo`;
            announce.textContent = formatStr(t(key, fallback), { seconds: s });
        };

        // The window runs until it expires, is undone or is disposed, on
        // screen or not (hide() below).
        let live = true;
        const interval = setInterval(() => {
            remaining--;
            if (remaining <= 0) {
                countdownEl.textContent = '0' + t('submit-review.countdown-suffix', 's');
                clearInterval(interval);
                live = false;
                takeOut(strip);
                if (typeof options.onExpire === 'function') options.onExpire();
                return;
            }
            countdownEl.textContent = remaining + t('submit-review.countdown-suffix', 's');
            // Per the spec: announce every 5s, AND under 5s.
            if (remaining % 5 === 0 || remaining < 5) {
                announceTime(remaining);
            }
        }, 1000);

        strip.querySelector('[data-ms-undo]').addEventListener('click', () => {
            clearInterval(interval);
            live = false;
            takeOut(strip);
            if (typeof options.onUndo === 'function') options.onUndo();
        });

        // expose a dispose hook so a remote signal (e.g. a
        // teammate's Undo arriving via the Firestore listener) can tear
        // the strip down without firing onUndo a second time. Returns
        // true if the dispose actually ended a live window; false
        // if it was already over (idempotent).
        strip.dispose = function () {
            if (!live) return false;
            live = false;
            clearInterval(interval);
            takeOut(strip);
            return true;
        };

        // The student moved on to the next station: the strip leaves the
        // screen, where it covered that page's buttons ("Mark shared with my
        // team", re-test of 3 Dec 2026, R12), but the window does not end
        // early. The countdown runs on unseen, so the commit still comes on
        // expiry (onExpire), and dispose() still stops it.
        strip.hide = function () {
            takeOut(strip);
        };

        return strip;
    }

    /**
     * render the .ms-review-undo strip driven by a server-
     * computed deadline rather than a local timer, so all four teammates'
     * devices stay in sync even with clock skew. Same strip element + CSS
     * the Recorder's own showUndoWindow uses, but the label flips based
     * on role and the countdown is `pendingUntil - Date.now()` each frame.
     *
     * @param {object} opts
     *   .host          — container to append the strip to (by default it
     *                    stands in the page: placeInPage)
     *   .role          — 'recorder' | other — picks the label key
     *   .pendingUntil  — ms-since-epoch deadline. Strip auto-dismisses when
     *                    Date.now() >= pendingUntil. Use the doc's
     *                    `pendingUntilMs` field (client-computed at submit).
     *   .onUndo        — fired when the Undo button is tapped
     *
     * @returns { dismiss() } — handle the caller can call when the strip
     *   should disappear (e.g. when the Firestore listener sees the doc
     *   removed by another teammate, or status='final').
     */
    function renderUndoStrip(opts = {}) {
        const host = opts.host || null;
        const pendingUntil = Number(opts.pendingUntil) || (Date.now() + 30_000);

        // Say who submitted, not what seat the reader is in.
        //
        // `opts.role` used to be the LOCAL device's role, so each teammate
        // decided the wording from their own seat: a team using the
        // no-Recorder fallback saw "Recorder submitted" on every screen —
        // including the screen of the student who had just pressed the
        // button, about a Recorder absent by construction. It is now the
        // submitter's role off the pending doc, and `mine` is a student-id
        // comparison rather than a role one, because a dyad can hold two
        // seats with one person.
        //
        // Three cases, three true sentences: I sent it; the Recorder sent it;
        // a named teammate sent it. The third is new — before, it did not
        // exist, and its case was misreported as the second.
        const submitterRole = (opts.role || '').toLowerCase();
        const roleLabel = submitterRole
            ? t('role.' + submitterRole, submitterRole.charAt(0).toUpperCase() + submitterRole.slice(1))
            : '';
        let labelKey, labelFallback;
        if (opts.mine) {
            labelKey = 'submit-review.sent';
            labelFallback = 'Response sent · your team can still undo';
        } else if (submitterRole === 'recorder') {
            labelKey = 'submit-review.sent-team';
            labelFallback = 'Recorder submitted · your team has 30 s to undo';
        } else if (submitterRole) {
            labelKey = 'submit-review.sent-by';
            labelFallback = '{role} submitted · your team has 30 s to undo';
        } else {
            // No role on the doc: a submission written by a build from before
            // the role field existed. "Someone on your team" is vaguer than the
            // old wording and truer than it.
            labelKey = 'submit-review.sent-teammate';
            labelFallback = 'A teammate submitted · your team has 30 s to undo';
        }
        const undoLabel = t('submit-review.undo', 'Undo');
        const suffix = t('submit-review.countdown-suffix', 's');

        const strip = document.createElement('div');
        strip.className = 'ms-review-undo';
        strip.id = 'ms-review-undo-strip';
        // No aria-live on the strip itself. It used to be
        // role="status" aria-live="polite", and the countdown inside it is
        // rewritten on every animation frame: ~1800 mutations over the 30-second
        // window, each one queuing an announcement. The message that matters
        // ("Response sent · your team can still undo") and the Undo button it
        // exists to offer were drowned by a machine-gun of numbers. The
        // announcements now come from a dedicated sr-only region, on a human
        // cadence — the same shape showUndoWindow above already uses.
        // In the page (placeInPage), as showUndoWindow's.

        // {role} is substituted AFTER translation, so the Greek string can put
        // the role wherever Greek wants it.
        const labelText = t(labelKey, labelFallback).replace('{role}', roleLabel);
        const parts = labelText.split(' · ');
        const labelHtml = parts.length === 2
            ? `<strong>${escapeHtml(parts[0])}</strong> · ${escapeHtml(parts[1])}`
            : escapeHtml(labelText);

        const initialRemaining = Math.max(0, Math.round((pendingUntil - Date.now()) / 1000));
        strip.innerHTML = `
            <span class="label">${labelHtml}</span>
            <span class="countdown" data-ms-countdown>${initialRemaining}${escapeHtml(suffix)}</span>
            <button type="button" data-ms-undo>${escapeHtml(undoLabel)}</button>
        `;
        // The announcer, identical to showUndoWindow's, so the two undo paths
        // say the same things in the same language.
        const announce = document.createElement('div');
        announce.setAttribute('role', 'status');
        announce.setAttribute('aria-live', 'polite');
        announce.setAttribute('aria-atomic', 'true');
        announce.className = 'sr-only';
        announce.style.cssText = 'position:absolute; left:-9999px; top:auto; width:1px; height:1px; overflow:hidden;';
        strip.appendChild(announce);

        if (host) host.appendChild(strip);
        else placeInPage(strip);

        const countdownEl = strip.querySelector('[data-ms-countdown]');
        const undoBtn = strip.querySelector('[data-ms-undo]');

        const announceTime = (s) => {
            const key = s <= 5 ? 'submit-review.announce-final' : 'submit-review.announce-time';
            const fallback = s <= 5
                ? `Submission will be final in ${s} seconds`
                : `${s} seconds remaining to undo`;
            announce.textContent = formatStr(t(key, fallback), { seconds: s });
        };

        let disposed = false;
        let rafId = null;

        const totalMs = 30_000;
        const initialFraction = Math.max(0, Math.min(1, (pendingUntil - Date.now()) / totalMs));
        strip.style.setProperty('--undo-progress', (initialFraction * 100).toFixed(1) + '%');

        // Single requestAnimationFrame loop drives both the visible
        // countdown text AND the CSS progress bar. Reads `Date.now()`
        // each frame so the strip stays in sync with the server-set
        // deadline even if the user's tab was throttled or the system
        // clock skewed during the pending window.
        let lastSec = -1;
        function tick() {
            if (disposed) return;
            const now = Date.now();
            const remainingMs = Math.max(0, pendingUntil - now);
            const remainingSec = Math.ceil(remainingMs / 1000);
            // Text only when the SECOND changes — the bar still animates per
            // frame below. Writing the same string 60 times a second was
            // pointless DOM churn even before it reached a live region.
            if (remainingSec !== lastSec) {
                lastSec = remainingSec;
                countdownEl.textContent = remainingSec + suffix;
                // Same cadence as showUndoWindow: every 5s, then every second
                // under 5, so the last chance to undo is not a surprise.
                if (remainingSec % 5 === 0 || remainingSec < 5) announceTime(remainingSec);
            }
            const fraction = Math.max(0, Math.min(1, remainingMs / totalMs));
            strip.style.setProperty('--undo-progress', (fraction * 100).toFixed(1) + '%');
            if (remainingMs <= 0) {
                // Strip stays in place — caller dismisses on the
                // status='final' listener event so the UI flicker is
                // co-ordinated across all four devices.
                return;
            }
            rafId = requestAnimationFrame(tick);
        }
        rafId = requestAnimationFrame(tick);

        if (undoBtn && typeof opts.onUndo === 'function') {
            undoBtn.addEventListener('click', () => {
                if (disposed) return;
                opts.onUndo();
            });
        }

        return {
            dismiss() {
                if (disposed) return false;
                disposed = true;
                if (rafId) cancelAnimationFrame(rafId);
                takeOut(strip);
                return true;
            },
            isDisposed() { return disposed; }
        };
    }

    // ===== §3  Completion screen ============================================

    /**
     * The route's decorative line: one ticked stop per station, joined by
     * dashes, in the sprite's look (assets/illustrations.svg
     * #completion-route). The sprite always drew three stops, so a
     * two-station scenario showed three (user test of 2 Dec 2026, p1, p4).
     * aria-hidden: the station names under it are what a screen reader reads.
     */
    function routeSvg(count) {
        const n = Math.max(1, Math.min(6, Number(count) || 1));
        const w = 280, y = 25, pad = 32;
        const xs = n === 1 ? [w / 2] : Array.from({ length: n }, (_, i) => Math.round(pad + i * (w - 2 * pad) / (n - 1)));
        let s = '';
        for (let i = 0; i < n - 1; i++) {
            s += `<line x1="${xs[i] + 10}" y1="${y}" x2="${xs[i + 1] - 10}" y2="${y}" stroke="#1B2540" stroke-width="1.5" stroke-dasharray="3 4" />`;
        }
        xs.forEach((x) => {
            s += `<circle cx="${x}" cy="${y}" r="10" stroke="#1B2540" stroke-width="1.5" fill="#FCFAF5" />`
                + `<path d="M ${x - 4} ${y} L ${x - 1} ${y + 3} L ${x + 4} ${y - 3}" stroke="#2A6F7C" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round" />`;
        });
        return `<svg class="ms-completion-route-line" viewBox="0 0 ${w} 50" style="width:100%; height:auto;" aria-hidden="true">${s}</svg>`;
    }

    /**
     * Render the scenario-complete stamp into a target.
     *
     * @param {HTMLElement|string} target — container element / selector
     * @param {object} opts
     *   .title          — scenario title (string)
     *   .locations      — count
     *   .minutes        — count
     *   .vocab          — count
     *   .roles          — Array<{ role: 'navigator'|… , studentLabel: string }>
     *   .route          — Array<string> route labels (3 max for the SVG)
     *   .onReview / .onContinue — handlers
     */
    function showCompletionScreen(target, opts = {}) {
        const el = typeof target === 'string' ? document.querySelector(target) : target;
        if (!el) return null;
        // The role's mark is its initial in the page's language (Π, Α, Κ,
        // Κρ in Greek); a Greek card showed the English N.
        const roleMark = { navigator: 'N', narrator: 'Na', recorder: 'R', critic: 'C' };
        const roles = (opts.roles || []).map((r) => {
            const roleName = t('completion.role.' + r.role, r.role);
            const mark = t('completion.mark.' + r.role, roleMark[r.role] || '?');
            return `
                <li>
                    <div class="role-mark">${escapeHtml(mark)}</div>
                    <div class="role-name">${escapeHtml(roleName)}</div>
                    <div class="role-student">${escapeHtml(r.studentLabel || '')}</div>
                </li>`;
        }).join('');

        const card = document.createElement('div');
        card.className = 'ms-completion';
        card.innerHTML = `
            <svg class="ms-completion-seal" viewBox="0 0 100 100" aria-hidden="true">
                <use href="${illusPath()}#${escapeHtml(t('completion.sealSymbol', 'seal-completion'))}" />
            </svg>
            <p class="eyebrow">${escapeHtml(t('completion.eyebrow', 'Scenario complete'))}</p>
            <h2>${escapeHtml(opts.title || '')}</h2>
            <p class="subtitle">${escapeHtml(formatStr(t('completion.summary', '{locations} locations · {minutes} minutes · {vocab} vocabulary words'),
                { locations: opts.locations ?? '', minutes: opts.minutes ?? '', vocab: opts.vocab ?? '' }))}</p>
            ${roles ? `<ul class="ms-completion-roles">${roles}</ul>` : ''}
            ${opts.route && opts.route.length ? `
                <div class="ms-completion-route">
                    <span class="route-label">${escapeHtml(t('completion.route-label', 'Your route'))}</span>
                    ${routeSvg(opts.route.length)}
                    <!-- The caller computes the first three LOCATION NAMES
                         (app.js: locations.slice(0,3).map(getText(loc.name))) and
                         this panel used the array only as a truthiness check to
                         decide whether to draw the squiggle above. The names
                         were discarded, so "Your route" showed every student the
                         same generic line whichever scenario they had just
                         finished — a heading with nothing under it.
                         The SVG stays: it is the visual thread. The names go
                         beneath it, which is the part that was actually about
                         THEIR route, and which a screen reader can read (the
                         decorative SVG is aria-hidden). -->
                    <ol class="ms-completion-route-stops">
                        ${opts.route.map((stop) => `<li>${escapeHtml(stop)}</li>`).join('')}
                    </ol>
                </div>
            ` : ''}
            <footer>
                ${opts.onReview ? `<button type="button" class="ms-state-cta ms-state-cta-secondary" data-ms-review>${escapeHtml(t('completion.review', 'Review submissions'))}</button>` : ''}
                ${opts.onContinue ? `<button type="button" class="ms-state-cta" data-ms-continue>${escapeHtml(t('completion.continue', 'Continue'))}</button>` : ''}
            </footer>
        `;
        el.appendChild(card);
        if (opts.onReview) card.querySelector('[data-ms-review]')?.addEventListener('click', opts.onReview);
        if (opts.onContinue) card.querySelector('[data-ms-continue]')?.addEventListener('click', opts.onContinue);
        return card;
    }

    // ===== §6  Unlock seal ==================================================

    const SEAL_SEEN_PREFIX = 'mars-vet:seen-unlock:';

    function markUnlockSeal(card, scenarioId) {
        if (!card || !scenarioId) return;
        if (localStorage.getItem(SEAL_SEEN_PREFIX + scenarioId)) return; // already seen
        // Prepend the seal as the first child of the card so the .ms-unlock-seal
        // CSS positions it at top-right via absolute positioning.
        const seal = document.createElement('span');
        seal.className = 'ms-unlock-seal';
        seal.setAttribute('data-fresh', '');
        seal.setAttribute('aria-label', t('unlock-seal.label', 'Unlocked'));
        seal.textContent = t('unlock-seal.label', 'Unlocked');
        // Make sure the card itself can host an absolutely-positioned child.
        const pos = getComputedStyle(card).position;
        if (pos === 'static') card.style.position = 'relative';
        card.prepend(seal);
        // Mark "seen" once the student taps into the card.
        card.addEventListener('click', () => {
            localStorage.setItem(SEAL_SEEN_PREFIX + scenarioId, '1');
            seal.removeAttribute('data-fresh');
        }, { once: true });
    }

    // ===== Export ===========================================================
    window.MarsStates = {
        renderStateCard,
        showVocabRibbon,
        resetVocabRibbonDebounce,
        showTrackingStrip,
        hideTrackingStrip,
        showSubmitReview,
        showUndoWindow,
        renderUndoStrip,
        showCompletionScreen,
        markUnlockSeal,
        // expose for testing / power use
        _t: t,
        _illusPath: illusPath
    };
})();
