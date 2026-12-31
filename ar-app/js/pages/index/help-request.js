// Part of index.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        (function () {
            function getLang() {
                if (window.LoginI18n && typeof window.LoginI18n.getLanguage === 'function') {
                    return window.LoginI18n.getLanguage();
                }
                try { return localStorage.getItem('marsvet_language') || 'en'; } catch (_) { return 'en'; }
            }

            // Real student state. The old gate read marsvet_student /
            // marsvet_current_team / marsvet_session keys that NOTHING writes,
            // so the button could never appear. The actual sources are:
            //   - the marsvet-team blob (written by the student shell) or the
            //     live window.app team fields → team context;
            //   - window.app.studentId / marsvet-student-id → student id;
            //   - window.app._liveSession (live), the session-join blob
            //     (marsvet-active-class-session) or the live cache
            //     (marsvet-live-cache) → classCode/classId, which is what the
            //     teacher attention queue filters help-requests on.
            function getContext() {
                var app = window.app || {};
                var team = null;
                try { team = JSON.parse(localStorage.getItem('marsvet-team') || 'null'); } catch (_) {}
                var teamId = app.teamId || (team && team.teamId) || null;
                var teamCode = app.teamCode || (team && team.teamCode) || null;
                var role = app.currentRole || (team && team.role) || null;
                var studentId = app.studentId || null;
                if (!studentId) {
                    try { studentId = localStorage.getItem('marsvet-student-id') || null; } catch (_) {}
                }
                var classCode = null;
                var classId = null;
                var live = app._liveSession || null;
                if (live) {
                    classCode = live.classCode || null;
                    classId = live.classId || null;
                }
                var joined = null;
                try { joined = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null'); } catch (_) {}
                if (!classCode && joined) classCode = joined.classCode || null;
                // The class's teacher, who alone may read the request
                // (firestore.rules help-requests). 'unknown' is the hub's
                // legacy fallback, never a uid.
                var teacherUid = (live && live.teacherId) || (joined && joined.teacherUid) || null;
                if (teacherUid === 'unknown' || typeof teacherUid !== 'string') teacherUid = null;
                var cache = null;
                try { cache = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null'); } catch (_) {}
                if (cache) {
                    if (!classCode) classCode = cache.classCode || null;
                    if (!classId) classId = cache.classId || null;
                }
                if (!classId && typeof app._getTeamClassId === 'function') {
                    try { classId = app._getTeamClassId(); } catch (_) {}
                }
                return {
                    teamId: teamId, teamCode: teamCode, role: role,
                    studentId: studentId, classCode: classCode, classId: classId,
                    teacherUid: teacherUid
                };
            }

            function updateButtonVisibility() {
                var btn = document.getElementById('student-help-btn');
                if (!btn) return;
                var ctx = getContext();
                // Show as soon as the student has a team — that's when
                // teacher follow-up is meaningful.
                btn.style.display = (ctx.teamId || ctx.teamCode) ? 'flex' : 'none';
                var label = document.getElementById('student-help-label');
                if (label) label.textContent = getLang() === 'el' ? 'Χρειάζεσαι βοήθεια;' : 'Need help?';
            }

            function getDb() {
                if (window.db) return window.db;
                try {
                    if (window.firebase && firebase.apps && firebase.apps.length) {
                        return firebase.firestore();
                    }
                } catch (_) {}
                return null;
            }

            // Prompt the student for a one-line note, then write the
            // help-requests doc. Both languages are stored so the teacher
            // hub renders in whichever toggle the teacher has set.
            window.studentRequestHelp = async function () {
                var lang = getLang();
                var ctx = getContext();
                if (!ctx.teamId && !ctx.teamCode) {
                    mvAlert(lang === 'el'
                        ? 'Συνδέσου πρώτα σε ομάδα'
                        : 'Join a team first');
                    return;
                }
                var promptLabel = lang === 'el'
                    ? 'Πες με λίγα λόγια τι χρειάζεσαι:'
                    : 'In one line, what do you need?';
                var note = await mvPrompt(promptLabel, '');
                if (note == null) return; // cancelled
                note = String(note).trim();
                if (!note) return;

                var db = getDb();
                if (!db) {
                    mvAlert(lang === 'el' ? 'Χωρίς σύνδεση — δοκίμασε ξανά' : 'Offline — try again');
                    return;
                }
                // firestore.rules require a signed-in caller (an anonymous
                // one will do). A guest, or a student whose sign-in has not
                // restored yet, is signed in here first, the same way the
                // app signs in before its other writes (app.js _ensureAuth).
                try {
                    if (window.firebase && firebase.auth && !firebase.auth().currentUser &&
                        window.app && typeof window.app._ensureAuth === 'function') {
                        await window.app._ensureAuth();
                    }
                } catch (_) { /* the write below reports the failure */ }

                // Doc shape matches the attention queue's help-requests
                // listener (it filters on classCode and renders teamId /
                // studentId / role / note / createdAt).
                //
                // Some size-checked string fields are not always strings: teamCode,
                // classId and role are `x || null`. The rules cap them, and `.size()` on
                // null is an evaluation error that denies the whole write — so a student
                // not yet in a live class session, or without a claimed role, would get
                // "Send failed" and could not reach their teacher at all. The caps go
                // through firestore.rules' strUnder(), which tolerates null
                // without giving up the limit. Left as `|| null` and not
                // coerced to '': the reader and the erasure cascade both
                // distinguish absent from empty, and the rule accepts what
                // studentRequestHelp() actually writes.
                var doc = {
                    teamId: String(ctx.teamId || ctx.teamCode || ''),
                    teamCode: ctx.teamCode || null,
                    classCode: String(ctx.classCode || ''),
                    classId: ctx.classId || null,
                    studentId: String(ctx.studentId || ''),
                    role: ctx.role || null,
                    note: {
                        en: lang === 'en' ? note : '',
                        el: lang === 'el' ? note : '',
                    },
                    // The server's time: the teacher reads "3 min ago", and
                    // this phone's clock may be wrong.
                    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                    resolved: false,
                };
                if (ctx.teacherUid) doc.teacherUid = ctx.teacherUid;
                doc.note[lang] = note; // make sure the active-lang field is filled

                // DEADLINED. A Firestore write promise settles on server
                // ack, so offline it never settles at all: with persistence on
                // the help-request add() parks in IndexedDB and its promise simply
                // stays pending. Neither branch below ran. A student on dropped
                // school wifi typed their note, pressed OK and got COMPLETE
                // SILENCE — no confirmation, no error, no hint that their
                // teacher had not been told. The help request is the one control a
                // stuck student reaches for.
                //
                // The trap is documented at five other write sites in the
                // codebase (app.js OFFLINE_SUBMIT_TIMEOUT_MS,
                // research-questionnaire's withTimeout, hub.html
                // HUB_SAVE_TIMEOUT_MS, the paper survey's _withTimeout, and
                // data-erasure.js — whose header carries the list). The help request
                // was the sixth, and the only one with no bound.
                //
                // The `if (!db)` check above does NOT cover it: that catches
                // an SDK that never loaded, not an SDK that loaded fine and
                // has no network — which is the ordinary state of school wifi
                // that has dropped.
                //
                // 10s matches the other user-facing writes.
                var HELP_REQUEST_TIMEOUT_MS = 10000;
                var _helpTimer;
                var _helpWrite = Promise.race([
                    db.collection('help-requests').add(doc)
                        .then(function (r) { clearTimeout(_helpTimer); return r; },
                              function (e) { clearTimeout(_helpTimer); throw e; }),
                    new Promise(function (_, reject) {
                        _helpTimer = setTimeout(function () {
                            var e = new Error('timeout');
                            e.__helpQueued = true;
                            reject(e);
                        }, HELP_REQUEST_TIMEOUT_MS);
                    })
                ]);

                _helpWrite.then(function () {
                    // "Teacher notified" is only true with a live class
                    // session: the attention queue subscribes to
                    // help-requests scoped to the ACTIVE session's classCode,
                    // and no other teacher surface reads them. A request
                    // written without a classCode (team joined, no live
                    // session yet) reaches nobody — say so instead of
                    // claiming a notification that never fires.
                    if (ctx.classCode) {
                        mvToast(lang === 'el'
                            ? 'Ο/Η εκπαιδευτικός σου ειδοποιήθηκε'
                            : 'Teacher notified');
                    } else {
                        mvAlert(lang === 'el'
                            ? 'Η σημείωση αποθηκεύτηκε, αλλά ο/η εκπαιδευτικός σου ειδοποιείται μόνο κατά τη διάρκεια ζωντανού μαθήματος. Αν χρειάζεσαι βοήθεια τώρα, ζήτησέ τη από κοντά.'
                            : 'Your note was saved, but your teacher is only alerted during a live class session. If you need help now, ask them in person.');
                    }
                }).catch(function (err) {
                    console.warn('[student-help] write failed:', err);
                    // A TIMEOUT IS NOT A FAILURE, and saying "Send failed"
                    // here would be its own lie. Persistence is on, so
                    // the write is sitting in IndexedDB and really will go out
                    // when the connection returns — see firebase-config.js.
                    // What is NOT true is that the teacher has been told, and
                    // a student who is stuck right now needs to hear that
                    // part, not a reassurance.
                    if (err && err.__helpQueued) {
                        mvAlert(lang === 'el'
                            ? 'Η σημείωσή σου αποθηκεύτηκε και θα σταλεί μόλις επανέλθει η σύνδεση. Ο/Η εκπαιδευτικός σου δεν έχει ειδοποιηθεί ακόμη — αν χρειάζεσαι βοήθεια τώρα, ζήτησέ τη από κοντά.'
                            : 'Your note is saved and will be sent when the connection comes back. Your teacher has not been alerted yet — if you need help now, ask them in person.');
                        return;
                    }
                    mvAlert(lang === 'el' ? 'Αποτυχία αποστολής' : 'Send failed');
                });
            };

            document.addEventListener('DOMContentLoaded', updateButtonVisibility);
            document.addEventListener('marsvet-language-changed', updateButtonVisibility);
            // Re-check periodically in case the team is joined after first paint.
            setInterval(updateButtonVisibility, 4000);
        })();
