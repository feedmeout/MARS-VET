// Part of student-progress.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        (function () {
            const VALID = ['growth', 'journey', 'standings', 'feedback', 'research'];

            function lang() {
                return (window.LoginI18n && window.LoginI18n.getLanguage && window.LoginI18n.getLanguage()) || 'en';
            }

            // Tab + back-button labels. Kept inline (EN/EL) so the page doesn't
            // depend on extra i18n dictionary keys being present.
            const LABELS = {
                en: { growth: 'Growth', journey: 'Journey', standings: 'Leaderboard', feedback: 'Feedback', research: 'Research', back: 'Back' },
                el: { growth: 'Πρόοδος', journey: 'Πορεία', standings: 'Κατάταξη', feedback: 'Σχόλια', research: 'Έρευνα', back: 'Πίσω' }
            };

            function applyTabLang() {
                const L = LABELS[lang()] || LABELS.en;
                document.querySelectorAll('.tab').forEach(btn => {
                    const key = btn.getAttribute('data-tab');
                    const lbl = btn.querySelector('.tab-label');
                    if (lbl && L[key]) lbl.textContent = L[key];
                });
                const backLbl = document.getElementById('header-back-label');
                if (backLbl) backLbl.textContent = L.back;
                // The wave badges carry a translated word and a localised
                // date built in script, not a data-i18n node, so the generic
                // apply pass cannot reach them. Rendering them here rather
                // than at the call site covers both entry points at once:
                // DOMContentLoaded, and the marsvet-language-changed listener
                // at the foot of the file that re-runs applyTabLang when the
                // language flips while the page is open.
                applyQuestionnaireWaveState();
            }

            window.showProgressTab = function (name) {
                if (VALID.indexOf(name) === -1) name = 'growth';
                document.querySelectorAll('.tab').forEach(btn => {
                    const on = btn.getAttribute('data-tab') === name;
                    btn.classList.toggle('on', on);
                    btn.setAttribute('aria-selected', on ? 'true' : 'false');
                });
                document.querySelectorAll('.tab-panel').forEach(panel => {
                    panel.hidden = (panel.getAttribute('data-panel') !== name);
                });
                // Keep the active tab in the URL so a reload / share stays put.
                try {
                    const u = new URL(window.location.href);
                    u.searchParams.set('tab', name);
                    history.replaceState(null, '', u);
                } catch (e) { /* no-op */ }
            };

            document.addEventListener('DOMContentLoaded', function () {
                applyTabLang();
                const params = new URLSearchParams(window.location.search);
                // PAPER-arm students only need Research (surveys) + Leaderboard
                // (rankings): Growth/Journey/Feedback are AR-progress views with
                // no data for them. Hide those tabs and default to Research.
                const paperArm = isPaperArmStudent();
                // The three header KPIs are AR-only in exactly the same way.
                applyPaperArmHeader();
                if (paperArm) {
                    ['growth', 'journey', 'feedback'].forEach(function (k) {
                        const t = document.querySelector('.tab[data-tab="' + k + '"]');
                        if (t) t.style.display = 'none';
                    });
                    showPaperConsent();
                }
                document.querySelectorAll('.tab').forEach(btn => {
                    btn.addEventListener('click', () => window.showProgressTab(btn.getAttribute('data-tab')));
                });
                // Initial tab: explicit ?tab=, then ?focus=leaderboard, else
                // Research for paper students / Growth for AR students.
                let initial = params.get('tab');
                if (VALID.indexOf(initial) === -1) {
                    // "Review submissions" on a completed scenario card
                    // linked here with `?scenario=<id>`, and the progress page has
                    // never read that parameter. The student pressed a button
                    // promising their submissions and landed on the default
                    // Growth tab, which shows none. `?scenario=` now means
                    // what the CTA implied: open the Journey tab, where the
                    // per-scenario chapters actually live.
                    initial = params.get('scenario') ? 'journey'
                            : params.get('focus') === 'leaderboard' ? 'standings'
                            : (paperArm ? 'research' : 'growth');
                }
                // Never leave a paper student on a hidden AR tab.
                if (paperArm && ['growth', 'journey', 'feedback'].indexOf(initial) !== -1) initial = 'research';
                window.showProgressTab(initial);
                // And take them to the chapter they asked for. Best
                // effort by design: the chapter list renders asynchronously,
                // and a scenario with no chapter yet (or a stale link) simply
                // leaves them on the Journey tab, which is still the right
                // place. Never worse than before, often exactly right.
                const wanted = params.get('scenario');
                if (wanted && initial === 'journey') {
                    let tries = 0;
                    const seek = setInterval(function () {
                        const el = document.querySelector(
                            '.chapter-item[data-scenario="' + wanted.replace(/"/g, '') + '"]');
                        if (el) {
                            clearInterval(seek);
                            try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
                            el.style.outline = '2px solid var(--primary)';
                            el.style.outlineOffset = '2px';
                            // The CTA said "Review submissions" — open them.
                            try {
                                const t = el.querySelector('.chapter-reports-toggle');
                                if (t && t.getAttribute('aria-expanded') !== 'true') t.click();
                            } catch (e) { /* toggle stays available by hand */ }
                        } else if (++tries > 20) {
                            clearInterval(seek);   // give up quietly after ~4s
                        }
                    }, 200);
                }
            });

            // Re-localize if the language flips while the page is open.
            document.addEventListener('marsvet-language-changed', applyTabLang);
        })();
