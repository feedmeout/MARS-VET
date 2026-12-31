// Part of index.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        (function () {
            function lang() {
                if (window.app && window.app.currentLanguage) return window.app.currentLanguage;
                try { return localStorage.getItem('marsvet_language') || 'en'; } catch (_) { return 'en'; }
            }
            function t(en, el) { return lang() === 'el' ? el : en; }
            // MV.html.escape: every use is element text, so the &#39; it adds reads the same.
            function esc(s) { return MV.html.escape(s); }
            function row(label, value, sub) {
                return '<div style="margin-bottom:14px;">'
                    + '<div style="font-size:max(0.75rem, 0.72rem); letter-spacing:0.06em; text-transform:uppercase; color:#11657D; font-weight:700; margin-bottom:3px;">' + esc(label) + '</div>'
                    + '<div style="font-size:1.05rem; color:#1F2A37; font-weight:600;">' + esc(value) + '</div>'
                    + (sub ? '<div style="font-size:0.82rem; color:#5C6672; margin-top:2px;">' + esc(sub) + '</div>' : '')
                    + '</div>';
            }
            function applyMeLang() {
                var lbl = document.getElementById('me-btn-label'); if (lbl) lbl.textContent = t('Me', 'Εγώ');
                var ti = document.getElementById('me-title'); if (ti) ti.textContent = t('Your profile', 'Το προφίλ σου');
            }
            // Wait until the server has everything the phone wrote. False when
            // it has not within `ms`: no connection, or a very slow one.
            function allSent(ms) {
                try {
                    if (!window.firebase || !firebase.apps || !firebase.apps.length) return Promise.resolve(true);
                    var db = firebase.firestore();
                    if (typeof db.waitForPendingWrites !== 'function') return Promise.resolve(true);
                    return Promise.race([
                        db.waitForPendingWrites().then(function () { return true; }, function () { return false; }),
                        new Promise(function (resolve) { setTimeout(function () { resolve(false); }, ms); })
                    ]);
                } catch (_) { return Promise.resolve(true); }
            }
            var loggingOut = false;
            window.logoutStudent = function () {
                if (loggingOut) return Promise.resolve();
                loggingOut = true;
                var btn = document.querySelector('#me-body [data-on-click*="logoutStudent"]');
                if (btn) btn.disabled = true;
                // The sign-out below deletes the drafts and Firestore's queue,
                // so what was typed or sent a moment ago goes out first. With
                // no connection it cannot, and the student decides.
                var app = window.app;
                try { if (app) { app._flushDraftAutosave(); app._flushDraftPublish(); } } catch (_) {}
                return allSent(5000).then(function (sent) {
                    if (sent || typeof window.mvConfirm !== 'function') return true;
                    if (window.closeMePanel) window.closeMePanel();
                    // At the database's limit for the day the connection is fine (js/offline-manager.js).
                    var atLimit = !!(window.OfflineManager && window.OfflineManager.limit);
                    return window.mvConfirm(
                        atLimit ? t('Your latest work has not been sent yet. If you log out now, it is lost. Do not log out: open the app here in the morning, after 10:00.',
                            'Η τελευταία δουλειά σου δεν έχει σταλεί ακόμα. Αν αποσυνδεθείς τώρα, θα χαθεί. Μην αποσυνδεθείς και άνοιξε εδώ την εφαρμογή το πρωί, μετά τις 10:00.')
                            : t('Your latest work has not been sent yet. If you log out now, it is lost. Check your connection first.',
                                'Η τελευταία δουλειά σου δεν έχει σταλεί ακόμα. Αν αποσυνδεθείς τώρα, θα χαθεί. Έλεγξε πρώτα τη σύνδεσή σου.'),
                        { title: t('Log out now?', 'Αποσύνδεση τώρα;'), okText: t('Log out anyway', 'Αποσύνδεση παρ’ όλα αυτά'),
                          cancelText: t('Cancel', 'Ακύρωση'), danger: true })
                        .then(function (yes) { return yes && 'unsent'; });
                }).then(function (leave) {
                    if (!leave) { loggingOut = false; if (btn) btn.disabled = false; return; }
                    // The lesson session closes under its own student: the
                    // rules refuse its end from the next one on the phone.
                    try { if (window.LA && window.LA.isActive) window.LA.endSession(); } catch (_) {}
                    // The analytics writes start a tick after endSession.
                    return new Promise(function (resolve) { setTimeout(resolve, 50); })
                        .then(function () { return leave === 'unsent' || allSent(2000); })
                        .then(signOutAndGo);
                });
            };
            function signOutAndGo() {
                var go = function () {
                    try { sessionStorage.removeItem('marsvet-entered'); } catch (_) {}
                    // Shared classroom device: drop the departing student's team, S###
                    // pseudonym, completed weeks and drafts so the next student
                    // to sign in here does not inherit them.
                    try { if (window.MARSVET_clearStudentState) window.MARSVET_clearStudentState(); } catch (_) {}
                    window.location.replace('student-login.html');
                };
                // Clear Firestore's IndexedDB cache too. On a shared
                // classroom tablet the team drafts and session docs otherwise
                // outlive the student who typed them. `go` navigates away, so
                // the clear must finish first — it terminates Firestore, and
                // nothing may use it afterwards.
                var goCleared = function () {
                    var clear = (window.MARSVET_clearFirestoreCache
                        ? window.MARSVET_clearFirestoreCache() : Promise.resolve());
                    Promise.resolve(clear).catch(function () {}).then(go);
                };
                window.MARSVET_SIGNING_OUT = true;   // MARSVET_leaveOnAccountChange
                try {
                    if (window.firebase && firebase.auth && firebase.auth().currentUser) {
                        firebase.auth().signOut().then(goCleared).catch(goCleared);
                    } else { goCleared(); }
                } catch (_) { goCleared(); }
            }
            window.renderMePanel = function () {
                var app = window.app || {};
                var team = {}; try { team = JSON.parse(localStorage.getItem('marsvet-team') || '{}'); } catch (_) {}
                // Logged-in identity (real account name/email when present).
                var fbUser = null; try { fbUser = (window.firebase && firebase.auth) ? firebase.auth().currentUser : null; } catch (_) {}
                var studentName = (fbUser && (fbUser.displayName || fbUser.email))
                    || localStorage.getItem('marsvet-student-name') || '';
                var studentEmail = (fbUser && fbUser.email) || '';
                var teamName = app.teamName || team.teamName || t('Not set', 'Δεν ορίστηκε');
                var teamCode = app.teamCode || team.teamCode || '';
                var role = app.currentRole || team.role || '';
                var roleMap = { navigator: t('Navigator', 'Πλοηγός'), narrator: t('Narrator', 'Αφηγητής'), recorder: t('Recorder', 'Καταγραφέας'), critic: t('Critic', 'Κριτικός') };
                var roleLabel = roleMap[role] || (role ? role.charAt(0).toUpperCase() + role.slice(1) : t('Not set', 'Δεν ορίστηκε'));
                var done = []; try { done = JSON.parse(localStorage.getItem('marsvet-completed-scenarios') || '[]'); } catch (_) {}
                // The training mission counts in no other figure; with it the
                // panel said one scenario more than the progress page it links to.
                done = done.filter(function (id) { return !(window.ConditionSystem && window.ConditionSystem.isPracticeScenario(id)); });
                var week = (app && typeof app.getCurrentWeek === 'function') ? app.getCurrentWeek() : null;
                var weekStr = (week != null && week < 900) ? (t('Week ', 'Εβδομάδα ') + week) : t('Testing sandbox', 'Δοκιμαστικό περιβάλλον');
                // The list is this device's own. The team's record is read on
                // the progress page alone, so the line says what it counts.
                var progress = done.length + ' ' + (done.length === 1
                    ? t('scenario completed on this device', 'σενάριο ολοκληρωμένο σε αυτή τη συσκευή')
                    : t('scenarios completed on this device', 'σενάρια ολοκληρωμένα σε αυτή τη συσκευή'));
                applyMeLang();
                var body = document.getElementById('me-body');
                if (body) body.innerHTML =
                      (studentName ? row(t('Name', 'Όνομα'), studentName, (studentEmail && studentEmail !== studentName) ? studentEmail : '') : '')
                    + row(t('Team', 'Ομάδα'), teamName, (teamCode && teamName.indexOf(teamCode) === -1) ? teamCode : '')
                    + row(t('Your role', 'Ο ρόλος σου'), roleLabel)
                    + row(t('Progress', 'Πρόοδος'), progress, weekStr)
                    // Direct link to the full progress & standings page. Lived
                    // only behind the lobby's "View standings" button before, so
                    // students browsing courses couldn't find it — surface it in
                    // the profile menu where they look for "my stuff".
                    + '<a href="student-progress.html" style="display:flex; align-items:center; justify-content:center; gap:8px; margin-top:4px; padding:12px 16px; background:#11657D; color:#fff; border-radius:10px; text-decoration:none; font-weight:700; font-size:0.95rem;">'
                    + '<span class="micon micon-chart-column" aria-hidden="true"></span>'
                    + esc(t('View full progress & leaderboard', 'Πλήρης πρόοδος & κατάταξη'))
                    + '</a>'
                    // Log out — lets a bugged / auto-signed-in browser be reset to
                    // the student login screen (Firebase sign-out + clear the
                    // session gate, then redirect).
                    + '<button type="button" data-on-click="window.logoutStudent && window.logoutStudent()" style="display:flex; align-items:center; justify-content:center; gap:8px; width:100%; margin-top:10px; padding:11px 16px; background:#fff; color:#B3261E; border:1.5px solid #E2C3C1; border-radius:10px; font-weight:700; font-size:0.92rem; cursor:pointer;">'
                    + '<span class="micon micon-log-out" aria-hidden="true"></span>'
                    + esc(t('Log out', 'Αποσύνδεση'))
                    + '</button>';
            };
            // The markup has said role="dialog" aria-modal="true" since it
            // was written, but the JavaScript never delivered any of it: open
            // left focus on the button behind the overlay, Tab walked out into
            // the scenario list that aria-modal declares inert, and close
            // dropped the student's place entirely.
            //
            // Note the panel has THREE close paths (the X button, the backdrop click
            // and the Escape handler below). Restoring focus in only one of them would
            // fix the X and leave Escape — the fastest way out, and the one a keyboard
            // user reaches for — losing focus. They all route through
            // closeMePanel(), which is the only reason one restore works.
            var meReturnTo = null;

            function meFocusables() {
                var p = document.getElementById('me-panel');
                if (!p) return [];
                return Array.prototype.slice.call(p.querySelectorAll(
                    'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'));
            }

            window.openMePanel = function () {
                var p = document.getElementById('me-panel');
                if (!p) return;
                window.renderMePanel();
                p.style.display = 'flex';
                // Whichever button opened it — there are two, in the landing
                // header and the scenario header.
                meReturnTo = (document.activeElement && document.activeElement !== document.body)
                    ? document.activeElement : null;
                var f = meFocusables();
                if (f.length) { f[0].focus(); }
                else { p.setAttribute('tabindex', '-1'); p.focus(); }
            };

            window.closeMePanel = function () {
                var p = document.getElementById('me-panel');
                if (!p || p.style.display === 'none') return;
                p.style.display = 'none';
                // Only if focus is still inside the panel that just closed —
                // never drag it back from somewhere the student has moved on to.
                if (meReturnTo && meReturnTo.focus &&
                    (!document.activeElement || document.activeElement === document.body ||
                     p.contains(document.activeElement))) {
                    meReturnTo.focus();
                }
                meReturnTo = null;
            };

            document.addEventListener('click', function (e) { var p = document.getElementById('me-panel'); if (p && e.target === p) window.closeMePanel(); });

            // Keep Tab inside the dialog. Without the trap, Tab walks straight into
            // the scenario list behind the overlay.
            document.addEventListener('keydown', function (e) {
                if (e.key !== 'Tab') return;
                var p = document.getElementById('me-panel');
                if (!p || p.style.display === 'none') return;
                var f = meFocusables();
                if (!f.length) { e.preventDefault(); return; }
                var first = f[0], last = f[f.length - 1];
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
                else if (!p.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
            }, true);
            // Through closeMePanel(), not a bare display flip, so Escape
            // restores focus like the other two exits.
            document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { var p = document.getElementById('me-panel'); if (p && p.style.display !== 'none') window.closeMePanel(); } });
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(applyMeLang, 300); });
            else setTimeout(applyMeLang, 300);
        })();
