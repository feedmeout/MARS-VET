/* ============================================================
   MARS-VET — Per-vocabulary controller
   Vanilla JS · no dependencies.

   Two responsibilities:
     (a) inline `.vocab-word` taps → popover with translation,
         pronunciation, "mark as known" toggle.
     (b) per-word familiarity state (new → seen → known)
         persisted in localStorage and synced with the existing
         vocab-popup.js detection.

   Exposes `window.MarsVocab.{init, setLang, mark, reset}`.
   ============================================================ */

(function () {
    'use strict';

    const STATE_KEY = 'mars-vet:vocab-state-v1';
    let state = {
        lang: 'en',
        dict: {},          // termSlug → { en, el, ipa, def: {en, el} }
        known: new Set(),  // termSlugs the student has marked known
        seen:  new Set(),  // termSlugs the student has tapped
        slow:  false,      // slow-playback toggle
        popover: null,
    };

    // ────────────────────────────────────────────────────────
    //  Public API
    // ────────────────────────────────────────────────────────

    function init(options) {
        options = options || {};
        state.dict = options.dict || {};
        state.lang = options.lang || 'en';
        loadPersisted();
        applyStatesToInlineWords(document);

        // delegate clicks on inline .vocab-word
        document.addEventListener('click', (ev) => {
            // Clicks inside the popover itself (Speak, Mark known, …) must
            // not dismiss it — the per-button listeners attached in
            // openPopover() need a chance to run.
            if (state.popover && state.popover.contains(ev.target)) return;
            const w = ev.target.closest('.vocab-word');
            if (!w) {
                hidePopover();
                return;
            }
            const slug = w.dataset.term;
            if (!slug) return;
            ev.preventDefault();
            ev.stopPropagation();
            state.lastTrigger = w;
            markSeen(slug);
            applyStatesToInlineWords(document);
            openPopover(w, slug);
        });

        // Keyboard activation (Enter / Space) on the inline .vocab-word
        // (tabindex=0 in the markup). Escape closes the popover and
        // returns focus to the originating word.
        document.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape') {
                if (state.popover && state.popover.hasAttribute('data-show')) {
                    hidePopover();
                    if (state.lastTrigger && typeof state.lastTrigger.focus === 'function') {
                        try { state.lastTrigger.focus(); } catch (e) {}
                    }
                }
                return;
            }
            if (ev.key !== 'Enter' && ev.key !== ' ') return;
            const w = ev.target.closest && ev.target.closest('.vocab-word');
            if (!w) return;
            const slug = w.dataset.term;
            if (!slug) return;
            ev.preventDefault();
            state.lastTrigger = w;
            markSeen(slug);
            applyStatesToInlineWords(document);
            openPopover(w, slug);
        });
        window.addEventListener('scroll', hidePopover, { passive: true });
        window.addEventListener('resize', hidePopover, { passive: true });

        // Stay in sync with LoginI18n's language-changed event so callers
        // that flip the language outside app.setLanguage (login flows,
        // teacher hub language toggle, etc.) still translate the popover
        // and tray heading.
        document.addEventListener('marsvet-language-changed', (ev) => {
            const next = ev && ev.detail && ev.detail.lang;
            if (next && next !== state.lang) setLang(next);
        });
    }

    function setLang(next) {
        state.lang = next;
        applyStatesToInlineWords(document);
        hidePopover();
    }

    function mark(slug, status) {
        if (status === 'known')    state.known.add(slug);
        if (status === 'unknown')  state.known.delete(slug);
        if (status === 'seen')     state.seen.add(slug);
        persist();
        applyStatesToInlineWords(document);
    }

    function reset() {
        state.known.clear();
        state.seen.clear();
        persist();
        applyStatesToInlineWords(document);
    }


    // ────────────────────────────────────────────────────────
    //  Persistence
    // ────────────────────────────────────────────────────────

    function loadPersisted() {
        try {
            const raw = localStorage.getItem(STATE_KEY);
            if (!raw) return;
            const obj = JSON.parse(raw);
            (obj.known || []).forEach(s => state.known.add(s));
            (obj.seen  || []).forEach(s => state.seen.add(s));
        } catch (e) {}
    }
    function persist() {
        try {
            localStorage.setItem(STATE_KEY, JSON.stringify({
                known: Array.from(state.known),
                seen:  Array.from(state.seen),
            }));
        } catch (e) {}
    }


    // ────────────────────────────────────────────────────────
    //  Inline word state
    // ────────────────────────────────────────────────────────

    function applyStatesToInlineWords(root) {
        const words = root.querySelectorAll('.vocab-word');
        words.forEach(w => {
            const slug = w.dataset.term;
            if (!slug) return;
            if (state.known.has(slug))      w.dataset.state = 'known';
            else if (state.seen.has(slug))  w.dataset.state = 'seen';
            else                            w.dataset.state = 'new';
        });
    }
    function markSeen(slug) {
        if (!state.known.has(slug)) state.seen.add(slug);
        persist();
        // Log the lookup so 'Terms Viewed' / hints_used count
        // tap-to-translate use (mirrors openPopover's audio_play emission).
        // markSeen is the one choke point shared by the click delegate, the
        // keyboard delegate and showForTerm — and NOT reached by the
        // mark-as-known toggle's popover refresh, which would otherwise log
        // a phantom tap on every toggle. The dict guard keeps the event
        // scoped to taps where the popover actually opens.
        const entry = state.dict[slug];
        if (entry) {
            try {
                if (window.LA && typeof window.LA.trackVocabularyInteraction === 'function') {
                    window.LA.trackVocabularyInteraction(entry.en || slug, 'tap');
                }
            } catch (e) { /* analytics is best-effort */ }
        }
    }


    // ────────────────────────────────────────────────────────
    //  Popover
    // ────────────────────────────────────────────────────────

    function ensurePopover() {
        if (state.popover) return state.popover;
        const pop = document.createElement('div');
        pop.className = 'vocab-popover';
        pop.setAttribute('role', 'dialog');
        pop.setAttribute('aria-live', 'polite');
        document.body.appendChild(pop);
        ensurePopoverStyles(pop);
        state.popover = pop;
        return pop;
    }

    // The designed .vocab-popover rules live in app-styles.css. Host pages
    // that don't ship that stylesheet (the scene viewer) rendered the card as
    // raw block text jammed into the page flow — permanently visible,
    // squeezing the flex layout. Detect the miss at runtime (an unstyled
    // card is position:static) and inject the same rules, values inlined
    // since those pages define none of the theme variables.
    function ensurePopoverStyles(pop) {
        if (document.getElementById('vocab-popover-fallback-style')) return;
        let styled = false;
        try { styled = getComputedStyle(pop).position === 'absolute'; } catch (_) {}
        if (styled) return;
        const st = document.createElement('style');
        st.id = 'vocab-popover-fallback-style';
        st.textContent = `
            .vocab-popover { position: absolute; z-index: 9000; width: min(280px, calc(100vw - 28px)); background: #FFFFFF; border: 1px solid #DDE3EA; border-radius: 6px; box-shadow: 0 12px 32px rgba(11,16,24,0.22); padding: 14px 16px 12px; color: #121A24; opacity: 0; transform: translateY(-4px); transition: opacity 240ms ease, transform 240ms cubic-bezier(.2,.8,.2,1); pointer-events: none; }
            .vocab-popover[data-show] { opacity: 1; transform: translateY(0); pointer-events: auto; }
            .vocab-popover .term-row { display: flex; align-items: baseline; gap: 10px; margin-bottom: 6px; }
            .vocab-popover .term { font-weight: 600; font-size: 1.1rem; color: #0B1018; }
            .vocab-popover .ipa { font-family: 'JetBrains Mono', monospace; font-size: 0.78rem; color: #57626E; letter-spacing: 0.02em; }
            .vocab-popover .translation { font-style: italic; font-weight: 500; color: #0C4759; font-size: 0.98rem; margin-bottom: 6px; }
            .vocab-popover .definition { font-size: 0.85rem; line-height: 1.5; color: #3E4A57; margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px dotted #DDE3EA; }
            .vocab-popover .controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
            .vocab-popover .controls .right { margin-left: auto; display: inline-flex; gap: 6px; }
            .vocab-popover::before { content: ""; position: absolute; top: -7px; left: var(--arrow-x, 24px); width: 14px; height: 14px; background: #FFFFFF; border: 1px solid #DDE3EA; border-right: none; border-bottom: none; transform: rotate(45deg); }
            .vocab-popover[data-arrow="below"]::before { top: auto; bottom: -7px; border: 1px solid #DDE3EA; border-left: none; border-top: none; }
            .vocab-mark-known { font-weight: 700; font-size: 0.78rem; color: #0C4759; background: transparent; border: 1px solid #6FA0B8; border-radius: 4px; padding: 5px 12px; cursor: pointer; }
            .vocab-mark-known:hover { background: #D8E6ED; }
            .vocab-mark-known[data-active] { background: #11657D; border-color: #11657D; color: #F7F9FB; }
            .vocab-speak { display: inline-flex; align-items: center; gap: 0; background: #121A24; color: #F7F9FB; border-radius: 4px; overflow: hidden; border: 1px solid #121A24; }
            .vocab-speak button { background: transparent; color: inherit; border: none; padding: 6px 10px; font-family: 'JetBrains Mono', monospace; font-weight: 700; font-size: 0.76rem; cursor: pointer; letter-spacing: 0.04em; display: inline-flex; align-items: center; gap: 5px; }
            .vocab-speak button:hover { background: rgba(247,249,251,0.12); }
            .vocab-speak .play-btn svg { width: 14px; height: 14px; }
            .vocab-speak .speed-btn { border-left: 1px solid rgba(247,249,251,0.2); }
            .vocab-speak .speed-btn[data-slow] { background: #0D5DC1; color: #fff; }
            @media (prefers-reduced-motion: reduce) { .vocab-popover { transition: none; } }
        `;
        (document.head || document.documentElement).appendChild(st);
    }

    function openPopover(anchor, slug) {
        const entry = state.dict[slug];
        if (!entry) { hidePopover(); return; }
        const pop = ensurePopover();
        const lang = state.lang;
        const term  = entry.en || slug;
        const trans = entry.el || '—';
        const ipa   = entry.ipa || '';
        const def   = (entry.def && entry.def[lang]) || (entry.def && entry.def.en) || '';
        const known = state.known.has(slug);

        pop.innerHTML = `
            <div class="term-row">
                <span class="term">${term}</span>
                <span class="ipa">${ipa}</span>
            </div>
            <div class="translation">${trans}</div>
            <div class="definition">${def}</div>
            <div class="controls">
                ${('speechSynthesis' in window) ? `<span class="vocab-speak" role="group" aria-label="${lang === 'el' ? 'Προφορά' : 'Pronunciation'}">
                    <button class="play-btn" type="button" data-action="speak" aria-label="${lang === 'el' ? 'Εκφώνηση' : 'Speak'}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
                            <path d="M15 9a3 3 0 0 1 0 6"/>
                        </svg>
                        ${lang === 'el' ? 'Εκφώνηση' : 'Speak'}
                    </button>
                    <button class="speed-btn" type="button" data-action="toggle-slow" ${state.slow ? 'data-slow' : ''} aria-pressed="${state.slow}">
                        ${state.slow ? '0.75×' : '1×'}
                    </button>
                </span>` : ''}
                <span class="right">
                    <button class="vocab-mark-known" type="button" data-action="toggle-known" ${known ? 'data-active' : ''}>
                        ${known
                            ? (lang === 'el' ? 'Το ξέρω ✓' : 'Known ✓')
                            : (lang === 'el' ? 'Σήμανε ως γνωστή' : 'Mark as known')}
                    </button>
                </span>
            </div>
        `;

        // position
        //
        // getBoundingClientRect returns VIEWPORT coordinates, but the
        // popover is appended to document.body and styled `position: absolute`
        // (app-styles.css .vocab-popover), so left/top are DOCUMENT-relative.
        // With the page scrolled by S px the word sits at document-y
        // scrollY + r.top while the popover was placed at r.top — S px above
        // it, and off the top of the viewport entirely once S exceeds the
        // word's offset. Tap-to-translate looked dead exactly when students
        // are reading, which is the only time they scroll a long Read tab.
        //
        // The `window scroll -> hidePopover` listener does not cover the case: it
        // dismisses on ACTIVE scrolling, and a tap after scrolling does not
        // re-scroll, so the mispositioned popover renders and stays.
        const r = anchor.getBoundingClientRect();
        const scrollX = window.pageXOffset || window.scrollX || 0;
        const scrollY = window.pageYOffset || window.scrollY || 0;
        const popWidth = 280;
        // Measure the REAL height (content is already assigned and the card
        // is laid out — opacity:0, not display:none). The old 180px guess
        // under-measured the Greek card (~240-250px with its wrapped
        // controls row), so cards near the bottom edge rendered clipped —
        // and scrolling to reach the cut-off "mark as known" row fired the
        // scroll listener, which dismisses the popover. Accessibility font
        // scales widened the failure band further.
        const h = pop.offsetHeight;
        // Clamping stays in VIEWPORT space — it is about what is on screen —
        // and the scroll offset is added once, at the end, to convert.
        const leftVp = clamp(r.left + r.width / 2 - 30, 14, window.innerWidth - popWidth - 14);
        const above = r.bottom + 14 + h > window.innerHeight;
        let topVp;
        if (above) {
            pop.setAttribute('data-arrow', 'below');
            topVp = r.top - 14 - h;
            if (topVp < 14) topVp = 14;
        } else {
            pop.removeAttribute('data-arrow');
            topVp = r.bottom + 14;
        }
        pop.style.left = (leftVp + scrollX) + 'px';
        pop.style.top  = (topVp + scrollY) + 'px';
        // The arrow offset is a difference between two viewport values, so it
        // is scroll-independent and must NOT be shifted.
        pop.style.setProperty('--arrow-x', Math.max(8, (r.left + r.width / 2) - leftVp - 7) + 'px');

        // show
        requestAnimationFrame(() => pop.setAttribute('data-show', ''));

        // wire actions
        // Speak controls exist only when speechSynthesis does — an
        // unsupported browser used to render a dead Speak button whose
        // handler still logged audio_play for pronunciations that never
        // happened. The analytics now fire from the utterance's onstart
        // (see speak()), so only real playback counts.
        const speakBtn = pop.querySelector('[data-action="speak"]');
        if (speakBtn) speakBtn.addEventListener('click', () => { speak(term); });
        const slowBtn = pop.querySelector('[data-action="toggle-slow"]');
        if (slowBtn) slowBtn.addEventListener('click', () => {
            state.slow = !state.slow;
            const btn = pop.querySelector('[data-action="toggle-slow"]');
            if (state.slow) btn.setAttribute('data-slow', '');
            else btn.removeAttribute('data-slow');
            btn.setAttribute('aria-pressed', state.slow);
            btn.textContent = state.slow ? '0.75×' : '1×';
        });
        pop.querySelector('[data-action="toggle-known"]').addEventListener('click', () => {
            if (state.known.has(slug)) mark(slug, 'unknown');
            else                       mark(slug, 'known');
            // Re-open to refresh the button — but only against a LIVE
            // anchor. A showForTerm anchor is dropped a frame after opening,
            // and re-measuring a detached element yields a zero rect that
            // teleported the card to the page's top-left corner. For a dead
            // anchor, refresh the button in place instead.
            if (anchor.isConnected) { openPopover(anchor, slug); return; }
            const btn = pop.querySelector('[data-action="toggle-known"]');
            const nowKnown = state.known.has(slug);
            if (nowKnown) btn.setAttribute('data-active', '');
            else btn.removeAttribute('data-active');
            btn.textContent = nowKnown
                ? (state.lang === 'el' ? 'Το ξέρω ✓' : 'Known ✓')
                : (state.lang === 'el' ? 'Σήμανε ως γνωστή' : 'Mark as known');
        });
    }

    function hidePopover() {
        if (state.popover) state.popover.removeAttribute('data-show');
    }

    // Public helper for callers that go through VocabPopup.show(term, def)
    // — in practice the Vocab panel's term chips in scene-viewer.html.
    // (The comment used to name `ar-scene.js` and `story-flow.js`: the first has
    // never existed, the second was dead and is deleted.) When the term is in
    // the dictionary, anchor the popover to the centre of the viewport
    // with a tiny invisible reference rect so the existing positioning
    // logic works unchanged. Returns true iff the popover took the call.
    function showForTerm(slug) {
        if (!slug || !state.dict[slug]) return false;
        // Escape hands focus back to state.lastTrigger. Only the two inline
        // `.vocab-word` handlers ever set it, so opening from here — a Vocab
        // panel chip, via VocabPopup — used to leave whatever word the student
        // tapped earlier on record, and Escape yanked focus across the page to
        // it. The opener of the CURRENT popover is whatever holds focus now.
        const opener = document.activeElement;
        state.lastTrigger = (opener && opener !== document.body) ? opener : null;
        const anchor = document.createElement('span');
        anchor.style.cssText =
            'position:fixed; top:50%; left:50%; width:1px; height:1px;' +
            ' transform:translate(-50%,-50%); pointer-events:none; opacity:0;';
        document.body.appendChild(anchor);
        markSeen(slug);
        applyStatesToInlineWords(document);
        openPopover(anchor, slug);
        // Drop the anchor on the next frame — the popover already cached
        // its absolute position.
        requestAnimationFrame(() => anchor.remove());
        return true;
    }

    function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }


    // ────────────────────────────────────────────────────────
    //  Pronunciation (Web Speech API)
    // ────────────────────────────────────────────────────────

    function speak(text) {
        if (!('speechSynthesis' in window)) return;
        try {
            window.speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(text);
            u.lang = 'en-GB';                       // English vocab → English voice
            u.rate = state.slow ? 0.72 : 1.0;
            u.pitch = 1.0;
            // Log the play from onstart — it fires only when the engine
            // ACTUALLY begins speaking, so a voiceless engine (speak()
            // silently no-ops) can no longer inflate the dashboard's
            // "Audio Plays" and the hints_used research columns.
            u.onstart = () => {
                try {
                    if (window.LA && typeof window.LA.trackVocabularyInteraction === 'function') {
                        window.LA.trackVocabularyInteraction(text, 'audio_play');
                    }
                } catch (e) { /* analytics is best-effort */ }
            };
            window.speechSynthesis.speak(u);
        } catch (e) {}
    }


    // ────────────────────────────────────────────────────────
    //  Export
    // ────────────────────────────────────────────────────────

    window.MarsVocab = { init, setLang, mark, reset, showForTerm };
}());
