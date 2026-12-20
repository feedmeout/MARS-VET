// Part of hub.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        // i18n helper for JS-generated UI — resolves a hub-i18n key to the
        // active language, falling back to the supplied English string if the
        // applier isn't loaded yet. Static markup inside generated rows still
        // carries data-i18n attributes (translated by HubI18n.apply()); hubT()
        // is for the dynamic bits (counts, names) that can't be a static key.
        function hubT(key, fallback) {
            return (typeof window.i18nT === 'function') ? window.i18nT(key, fallback) : fallback;
        }

        // A scenario's name in the teacher's language (the scenario data
        // carries both); English when the Greek is missing.
        function hubScenarioName(scenario) {
            const n = scenario && scenario.name;
            if (!n) return '';
            if (typeof n === 'string') return n;
            return (window.MarsI18n && typeof MarsI18n.pick === 'function') ? MarsI18n.pick(n) : (n.en || '');
        }
        // A sector of the catalogue (SCENARIOS_DATA key) by its subject's name
        // in Greek; in English the catalogue's own name, as before.
        function hubSectorLabel(specId, specData) {
            const lang = (window.HubI18n && HubI18n.getLanguage) ? HubI18n.getLanguage() : 'en';
            if (lang === 'el' && window.SubjectsRegistry && SubjectsRegistry.get(specId)) {
                return SubjectsRegistry.labelFor(specId, 'el');
            }
            return (specData && specData.name) || specId;
        }
        // A bilingual value ({ en, el }) in the teacher's language; a plain
        // string as it is.
        function hubText(v) {
            if (v == null) return '';
            if (typeof v === 'string') return v;
            const picked = (window.MarsI18n && typeof MarsI18n.pick === 'function') ? MarsI18n.pick(v) : (v.en || '');
            return picked || v.en || v.el || '';
        }
        // A date in the teacher's language (Greek: el-GR).
        function hubDate(d) {
            return (window.MarsI18n && typeof MarsI18n.formatDate === 'function')
                ? MarsI18n.formatDate(d) : new Date(d).toLocaleDateString();
        }
        // What is printed for the class reads in the print language (the
        // "Print language" control, English unless the teacher picks Greek),
        // like the station kit; the screen around it follows the teacher.
        function pmPrintLang() {
            const sel = document.getElementById('print-lang-select');
            return (sel && sel.value === 'el') ? 'el' : 'en';
        }
        function pmPrintText(key, en, lang) {
            const entry = window.HubI18n && HubI18n.map && HubI18n.map[key];
            if (!entry) return en;
            return (lang === 'el' && entry.el) ? entry.el : entry.en;
        }
        // A story template's name or description in the teacher's language.
        function hubTemplateText(template, field) {
            if (!template) return '';
            const defs = (typeof TEMPLATE_DEFINITIONS === 'object' && TEMPLATE_DEFINITIONS) || {};
            const id = Object.keys(defs).find((k) => defs[k] === template);
            return id ? hubT(`hub.tpl.${id}.${field}`, template[field]) : template[field];
        }

        // A bound on a Firestore write, because Firestore does not give
        // you one.
        //
        // A write promise settles on SERVER ACK. Offline it neither resolves
        // nor rejects — it simply never settles. `await`ing one is therefore
        // not "slow": it is a permanent stall that no try/catch can see, so
        // the success toast never fires and the catch block never runs.
        //
        // 10s matches the student questionnaire's SAVE_TIMEOUT_MS and is
        // deliberately generous for the same reason: a slow-but-working
        // school connection must not be reported as offline, because the
        // offline copy tells the teacher their work is at risk when it is not.
        const HUB_SAVE_TIMEOUT_MS = 10000;
        // The read of a class's teams that Start makes before it decides
        // whether to warn "the class has no teams" (startClassSession). Shorter
        // than a save: it only decides a warning, and the teacher is waiting
        // on the button.
        const HUB_TEAMS_CHECK_TIMEOUT_MS = 5000;

        function hubWithTimeout(promise, ms) {
            let timer;
            return Promise.race([
                promise.finally(() => clearTimeout(timer)),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error('timeout')), ms);
                })
            ]);
        }

        // Helper function to extract text from bilingual objects
        // Returns English text by default, or the string itself if not an object
        function getText(obj) {
            if (!obj) return '';
            if (typeof obj === 'string') return obj;
            if (typeof obj === 'object' && obj.en) return obj.en;
            if (typeof obj === 'object' && obj.el) return obj.el;
            return '';
        }

        // Logout function
        async function handleLogout() {
            // Stop following the class→arm pins (the gate's
            // watchConditionPins) first: the sweep below empties them, and a
            // snapshot after it would put the outgoing teacher's pins back.
            try { if (typeof window.__mcConditionsUnsub === 'function') window.__mcConditionsUnsub(); } catch (_) {}
            // Drop the persisted admin verdict so the next (possibly non-admin)
            // user on the same browser doesn't inherit the Clear Data button.
            try { localStorage.removeItem('marsvet-admin'); } catch (_) {}
            // And the tab's teacher-entered marker: the LA dashboard's
            // auth gate early-returns on it, and nothing else ever cleared
            // it, so the next person in the same tab could open
            // analytics/teacher-dashboard.html with the auth round-trip
            // skipped after the outgoing teacher signed out.
            try { sessionStorage.removeItem('marsvet-teacher-entered'); } catch (_) {}
            // And the cached classes, which are the outgoing teacher's roster
            // data. Leaving them let the next teacher on a shared staff-room
            // computer open "My Classes" and read another teacher's students.
            //
            // Safe to drop: they are a cache of teacherClasses/{uid}, which the
            // hub re-hydrates on the next sign-in. The owner marker goes with
            // them so a stale claim cannot outlive the data it described.
            try {
                localStorage.removeItem('marsvet-classes');
                localStorage.removeItem('marsvet-classes-owner-uid');
                localStorage.removeItem('marsvet-selected-class');
                // And the class→arm pins. They are keyed by class NAME
                // only, names collide across teachers by design, and the pin
                // is authoritative: on the next teacher's first Teams paint,
                // mcReconcileClassCondition restamps every team of a matching
                // name and pushes the arm to the doc their students read. Safe
                // to drop — team.condition in Firestore already carries the
                // arm for students, and the teacher re-pins from Settings.
                localStorage.removeItem('marsvet-condition-assignments');
                // And the cached teams: their `members` carry the outgoing
                // teacher's students' names and e-mail addresses. A cache of
                // teams/{id}, re-hydrated per class from Firestore when the
                // Teams tab opens (TeamManager.refreshClassTeamsFromCloud).
                localStorage.removeItem('marsvet_teams');
            } catch (_) {}
            // The gate reveals the page with the SDK missing (behind the
            // "Cannot reach the sign-in service" banner) and with Firebase not
            // configured (local development), and the Logout button is live in
            // both. Reading firebase.auth() there threw — ReferenceError with
            // no SDK, "No Firebase App" with no app — so the button did nothing
            // and never navigated. With nothing to sign out of, only the sweep
            // above and the navigation below apply.
            //
            // The gate has a THIRD reveal: app-compat loaded but
            // auth-compat not (the partial load). The TEACHER CONTROLS
            // init still creates the app there, so firebase.apps.length is 1
            // while firebase.auth is undefined, and an apps-only probe reached
            // firebase.auth() and threw the same way. Probe the surface the
            // function calls, as the gate's SDK_READY does.
            const sdkReady = !!(typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length
                && typeof firebase.auth === 'function');
            if (sdkReady) {
                await firebase.auth().signOut();
                // The localStorage sweep above does not touch Firestore's
                // IndexedDB cache, which on a staff-room browser holds the outgoing
                // teacher's class data for the next person to sit down. Runs
                // AFTER signOut and immediately before the navigation, because
                // it terminates Firestore: nothing may use it afterwards.
                try { await window.MARSVET_clearFirestoreCache(); } catch (_) {}
            }
            // After signing out, Back must not offer the hub again.
            // It would only bounce through the gate above, and a page that
            // reappears after "sign out" reads like the sign-out failed.
            window.location.replace('teacher-login.html');
        }

        // Display teacher info when page loads
        function displayTeacherInfo() {
            if (window.currentTeacher) {
                const nameEl = document.getElementById('teacher-name');
                if (nameEl) {
                    // For a dual-role account the stored name is the student's
                    // display name, so show the verified email instead.
                    nameEl.textContent = window.currentTeacherIsDualRole
                        ? (window.currentTeacher.email || hubT('hub.teacher.fallbackName', 'Teacher'))
                        : (window.currentTeacher.name || window.currentTeacher.email || hubT('hub.teacher.fallbackName', 'Teacher'));
                }
                const schoolBtn = document.getElementById('teacher-school-btn');
                const schoolLabel = document.getElementById('teacher-school-label');
                if (schoolBtn && schoolLabel) {
                    const school = typeof window.currentTeacher.school === 'string' ? window.currentTeacher.school : '';
                    schoolLabel.textContent = school
                        ? hubT('hub.profile.schoolIs', 'School: {name}').replace('{name}', () => school)
                        : hubT('hub.profile.schoolSet', 'Set your school');
                    schoolBtn.title = hubT('hub.profile.schoolTitle',
                        'Your school, on your own profile. Research exports carry only a code for it (SCH1, SCH2…), never the name.');
                    schoolBtn.style.display = window.currentTeacher.uid ? '' : 'none';
                }

                // Show Admin tab only for admins — and put a count on it when
                // activation requests are waiting. The pending list renders
                // only INSIDE the (hidden) Admin tab, so an admin who worked
                // in other tabs all day never learned a teacher was sitting on
                // the "you'll be let in as soon as they approve" screen.
                const adminTabBtn = document.getElementById('admin-tab-btn');
                if (adminTabBtn && window.currentTeacher.isAdmin) {
                    adminTabBtn.style.display = '';
                    if (typeof refreshAdminPendingBadge === 'function') refreshAdminPendingBadge();
                }
            }
        }

        // The teacher's school — the owner's decision: "School
        // level: a School field on the teacher profile". The name is stored
        // as typed on the teacher's own doc (self-or-admin readable), and the
        // school's research pseudonym is reserved in the shared registry by
        // PseudonymisedIds.ensureSchoolId — the same SCH# for every teacher
        // who names the same school, on any device — and stamped beside it
        // (pseudonymousSchoolId). Only the SCH# reaches an export
        // (analysis_main.school_id, the schools table). A blank entry removes
        // both fields.
        async function hubEditSchool() {
            const t = window.currentTeacher;
            if (!t || !t.uid || !db) return;
            const typed = await mvPrompt(
                hubT('hub.profile.schoolPrompt', 'The name of the school you teach at. Research exports carry only a code for it (SCH1, SCH2…), never the name. Leave it empty to remove it.'),
                typeof t.school === 'string' ? t.school : '',
                { title: hubT('hub.profile.schoolDialogTitle', 'Your school') });
            if (typed === null || typed === undefined) return;      // cancelled
            const school = String(typed).replace(/\s+/g, ' ').trim().slice(0, 120);
            const del = firebase.firestore.FieldValue.delete();
            const ref = db.collection('teachers').doc(t.uid);
            try {
                if (!school) {
                    await hubWithTimeout(ref.set({ school: del, pseudonymousSchoolId: del }, { merge: true }),
                        HUB_SAVE_TIMEOUT_MS);
                    delete t.school;
                    delete t.pseudonymousSchoolId;
                    if (window.MARSVET_TEACHER_SCOPE) window.MARSVET_TEACHER_SCOPE.pseudonymousSchoolId = null;
                    displayTeacherInfo();
                    mvAlert(hubT('hub.profile.schoolCleared', 'Your school was removed from your profile.'));
                    return;
                }
                const P = window.PseudonymisedIds;
                const sch = (P && typeof P.ensureSchoolId === 'function') ? await P.ensureSchoolId(school) : null;
                await hubWithTimeout(ref.set({ school, pseudonymousSchoolId: sch || del }, { merge: true }),
                    HUB_SAVE_TIMEOUT_MS);
                t.school = school;
                if (sch) t.pseudonymousSchoolId = sch; else delete t.pseudonymousSchoolId;
                if (window.MARSVET_TEACHER_SCOPE) window.MARSVET_TEACHER_SCOPE.pseudonymousSchoolId = sch || null;
                displayTeacherInfo();
                mvAlert(sch
                    ? hubT('hub.profile.schoolSaved', 'School saved. Research exports carry it as {code}, never by name.').replace('{code}', sch)
                    : hubT('hub.profile.schoolSavedNoCode', 'School saved. Its research code could not be reserved just now; the hub tries again at your next sign-in.'));
            } catch (e) {
                console.warn('[hub] school not saved:', e);
                mvAlert(hubT('hub.profile.schoolFail', 'Your school was not saved. Check your connection and try again.'));
            }
        }
        window.hubEditSchool = hubEditSchool;

        // Tab navigation
        function showTab(tabId, clickedBtn) {
            // Prevent non-admins from accessing admin tab
            if (tabId === 'admin' && !window.currentTeacher?.isAdmin) {
                mvAlert((typeof window.i18nT === 'function') ? window.i18nT('hub.admin.accessRequired', 'Admin access required') : 'Admin access required');
                return;
            }

            // Get the tab content
            const tabContent = document.getElementById(tabId);
            if (!tabContent) {
                console.error('Tab not found:', tabId);
                return;
            }

            // Hide all tabs
            document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));

            // Show selected tab
            tabContent.classList.add('active');

            // Highlight clicked button (use event.target if available, or passed button)
            const btn = clickedBtn || (typeof event !== 'undefined' && event.target);
            if (btn) {
                btn.classList.add('active');
            }

            // The Content Library always opens on its first sub-tab (Subjects).
            // clSwitchSubtab also runs that pane's renderer, which would
            // otherwise never fire on first view and leave the list empty.
            if (tabId === 'content-library') clSwitchSubtab('subjects-manager');
            if (tabId === 'students' && window.MCAllStudents) MCAllStudents.render();
            if (tabId === 'admin') {
                if (typeof loadTeacherList === 'function') loadTeacherList();
                if (typeof mcLoadTeacherPinStatus === 'function') mcLoadTeacherPinStatus();
                if (window.MARSVET_ResearchArchive) window.MARSVET_ResearchArchive.open();
                // The study list comes from researchStages, which only the
                // designated admin reads: an admin the owner promoted reads
                // none of the research programme.
                if (typeof loadExportStudies === 'function' && window.currentTeacher?.isDesignatedAdmin === true) loadExportStudies();
            }
            // The embedded LA dashboard iframe is deferred until the teacher
            // actually opens Analytics (it starts Firestore listeners on load).
            if (tabId === 'analytics-hub') ensureDashboardFrameLoaded();
        }

        // First-activation loader for the LA dashboard iframe (#dashboard-frame).
        // The iframe ships with data-src only; copying it to src here starts the
        // embedded page — and its Firestore listeners — on first open instead of
        // on every hub load. Idempotent: once src is set, later calls no-op.
        function ensureDashboardFrameLoaded() {
            const frame = document.getElementById('dashboard-frame');
            if (frame && !frame.getAttribute('src') && frame.dataset.src) {
                // The embedded dashboard seeds its built-in sample data
                // only when ?demo is on ITS OWN url, and the iframe was loaded
                // without one. So a teacher who followed the advertised demo
                // link met every LA panel in its empty state, with the sample
                // dataset one undiscoverable header toggle away.
                //
                // An iframe does not inherit the parent's query string, and
                // sessionStorage IS shared across same-origin frames — but the
                // dashboard reads ?demo, not the flag, so the flag has to be
                // translated into the URL here rather than read over there.
                // Passing it explicitly also keeps the dashboard's own
                // behaviour unchanged when opened directly.
                let src = frame.dataset.src;
                try {
                    if (sessionStorage.getItem('marsvet-demo-mode') === '1') {
                        src += (src.indexOf('?') === -1 ? '?' : '&') + 'demo=1';
                    }
                } catch (e) { /* storage unavailable — load the plain url */ }
                frame.src = src;
            }
        }
        window.ensureDashboardFrameLoaded = ensureDashboardFrameLoaded;

        // Navigate to a top-level tab by id, finding and activating the nav button.
        // Called from outside hub.html — the attention rail's Fix-it action
        // (teacher-dashboard/attention-queue.js) and the e2e specs — so the nav
        // highlights as if the button had been clicked.
        function gotoTab(tabId) {
            const navBtn = document.querySelector(
                '.tab-nav .tab-btn[data-on-click*="showTab(\'' + tabId + '\'"]'
            );
            showTab(tabId, navBtn);
        }
        window.gotoTab = gotoTab;

        // ---------- Students tab — all students + remove ----------
        // A cross-class roster of every logged-in student (the class-scoped
        // assignment list lives in My Classes › Teams). Live onSnapshot
        // listeners over the students + deletedStudents collections
        // (teacher-only list per firestore.rules) keep the list current
        // without a manual refresh — accounts created while the teacher is
        // on another tab appear the moment the doc lands. Two sub-tabs keep
        // the noise down: Active (the real roster) and Removed (sign-in
        // blocked tombstones, with Restore — plus a permanent delete for
        // admins).
        /**
         * The two questions a teacher is now allowed to ask about
         * `students`, and the one chokepoint that asks both.
         *
         * `allow list` is scoped: were it plain `if isTeacher()`, any teacher
         * could enumerate EVERY student in the study — and `students` is the
         * one collection holding real names and email addresses. Firestore refuses a list whose results could include a document
         * the rule denies, so an unfiltered read is a hard permission-denied.
         *
         * TWO QUERIES, BECAUSE FIRESTORE CANNOT EXPRESS IT AS ONE:
         *
         *     where('teacherUids', 'array-contains', <me>)   students I own
         *     where('teacherUids', '==', [])                 nobody owns yet,
         *       .where('lastSeen', '>=', <14 days ago>)      seen lately
         *
         * There is no OR across two fields' worth of conditions in a single
         * Firestore query, so the panel merges two.
         *
         * THE SECOND ONE IS NOT OPTIONAL. Teachers build teams BEFORE students
         * join a class (owner-confirmed), and the owning teacher is stamped at
         * JOIN time — so at team-building time a student has an empty
         * `teacherUids`. Drop that query and the panel that feeds team-building
         * by email goes blank exactly when it is needed, in a classroom rather
         * than in CI.
         *
         * `== []` matches an empty array but NOT a document missing the field,
         * which is why student-login.html initialises `teacherUids: []` when it
         * creates the doc. Without that, an unclaimed student is invisible.
         *
         * A partial answer is refused rather than shown: if one query fails the
         * caller gets the error, not the other query's rows. A list silently
         * missing exactly the unclaimed students is worse than a list that says
         * it could not load, because the teacher cannot tell it is incomplete.
         */
        window.MCStudentQuery = {
            _uid() {
                try { return (window.currentTeacher && window.currentTeacher.uid) || null; }
                catch (e) { return null; }
            },

            // Unclaimed students only while recently seen: the rules allow
            // 30 days (studentSeenRecently), and asking for 14 keeps a list
            // the hub holds open inside that window.
            _queries(db, uid) {
                const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
                return [
                    db.collection('students').where('teacherUids', 'array-contains', uid),
                    db.collection('students').where('teacherUids', '==', []).where('lastSeen', '>=', since),
                ];
            },

            /**
             * Merge the buckets into one snapshot-shaped object, deduped by
             * doc id — and drop anyone mid-erasure on the way through.
             *
             * The erasure filter lives HERE, not in the two panels, for the
             * reason `firebase-service.js` learned the hard way:
             * guarding the consumers is what leaves the hole, because the next
             * consumer added does not know it has to. _merge is where the
             * snapshot stops being a snapshot, so it is where the guard
             * belongs. `students` is the one collection carrying a real name
             * and email, and it is erasure-tagged, so an unfiltered doc here
             * is a withdrawn learner's identity in front of a teacher for the
             * whole 7-day grace window.
             *
             * Fails CLOSED: no MarsErasure means an empty panel and a console
             * error, never an unfiltered one. Both panels' own guards are kept
             * as well — they are idempotent, and defence in depth on a
             * withdrawn minor's name is worth two lines.
             */
            _merge(buckets) {
                const seen = Object.create(null);
                const docs = [];
                (buckets || []).forEach(bucket => window.MarsErasure.keep(bucket || []).forEach(doc => {
                    if (!doc || seen[doc.id]) return;
                    seen[doc.id] = true;
                    docs.push(doc);
                }));
                // `.docs` and `.forEach` so callers can treat it exactly like the
                // QuerySnapshot of a single query, MarsErasure.keep() included.
                return { docs: docs, size: docs.length, forEach: (fn) => docs.forEach(fn) };
            },

            // Resolves once the hub knows the signed-in teacher (boot.js sets
            // currentTeacher after reading their record), or after `ms` all
            // the same, so the caller then asks and is refused as before. The
            // class list is restored from the device before sign-in resolves,
            // so a panel can be drawn before the hub knows whose list to ask
            // for; asking then was refused at once ("your account isn't
            // allowed to see it") and not tried again.
            whenTeacher(ms = 15000) {
                if (this._uid()) return Promise.resolve();
                return new Promise((resolve) => {
                    const started = Date.now();
                    const tick = () => ((this._uid() || Date.now() - started >= ms)
                        ? resolve() : setTimeout(tick, 250));
                    setTimeout(tick, 250);
                });
            },

            _requireUid() {
                const uid = this._uid();
                if (!uid) {
                    // Thrown, not swallowed: the caller's catch leaves nothing
                    // subscribed, so the next render retries once the teacher
                    // record has resolved.
                    const err = new Error('no signed-in teacher to scope the student list to');
                    err.code = 'permission-denied';
                    throw err;
                }
                return uid;
            },

            /** Live. Calls onSnap only once BOTH queries have answered. */
            subscribe(db, onSnap, onErr) {
                const uid = this._requireUid();
                const buckets = [null, null];
                const unsubs = this._queries(db, uid).map((q, i) => q.onSnapshot((snap) => {
                    buckets[i] = snap.docs;
                    if (buckets.some(b => b === null)) return;   // still incomplete
                    onSnap(this._merge(buckets));
                }, onErr));
                return function unsubscribeAll() {
                    unsubs.forEach(u => { try { u(); } catch (e) {} });
                };
            },

            /** One-shot. Rejects if either query does. */
            fetch(db) {
                const uid = this._requireUid();
                return Promise.all(this._queries(db, uid).map(q => q.get()))
                    .then(snaps => this._merge(snaps.map(s => s.docs)));
            },
        };

        window.MCAllStudents = {
            _containerId: 'mc-all-students-container',
            _students: null,
            _removed: null,
            _error: null,
            _filter: '',
            _view: 'active',          // 'active' | 'removed'
            _unsubStudents: null,
            _unsubRemoved: null,

            _esc(s) {
                return MV.html.escape(s);
            },

            _db() {
                return (window.firebase && firebase.apps && firebase.apps.length) ? firebase.firestore() : null;
            },

            // Attach the live listeners exactly once. onSnapshot fires
            // immediately with the current state and again on every change,
            // so the listeners replace the old one-shot get() + manual Refresh.
            //
            // The subscription was ONE listener on the whole `students` collection,
            // and `allow list: if isTeacher()` let it through, so every teacher
            // held a live subscription to every student in the study. Those
            // documents carry real names and email addresses.
            //
            // The rule is scoped now, and Firestore refuses a list whose
            // results could include a document the rule denies — so the panel
            // has to ask two questions instead of one. See MCStudentQuery for
            // why it cannot be one, and why the second one is mandatory.
            _subscribe(waited) {
                if (this._unsubStudents || this._unsubRemoved) return;
                const db = this._db();
                if (!db) { this._students = []; this._removed = []; return; }
                // Drawn before the hub knows the teacher: wait once, then
                // subscribe (MCStudentQuery.whenTeacher says why).
                if (!waited && !window.MCStudentQuery._uid()) {
                    if (this._waitingForTeacher) return;
                    this._waitingForTeacher = true;
                    window.MCStudentQuery.whenTeacher().then(() => {
                        this._waitingForTeacher = false;
                        this._subscribe(true);
                        this.paint();
                    });
                    return;
                }
                try {
                    this._unsubStudents = window.MCStudentQuery.subscribe(db, snap => {
                        const list = [];
                        // `students` is erasure-tagged, and it is the one
                        // collection holding real names and emails. Without
                        // filtering here a withdrawn learner's NAME would be in
                        // front of a teacher for the whole grace window — the
                        // same filtering the attention rail and
                        // firebase-service apply.
                        window.MarsErasure.keep(snap.docs).forEach(doc => {
                            const d = doc.data() || {};
                            list.push({ docId: doc.id, uid: d.uid || doc.id, name: (d.name || '').trim(), email: (d.email || '').trim().toLowerCase(), teacherUids: d.teacherUids });
                        });
                        const seen = Object.create(null);
                        this._students = list
                            .filter(s => s.email ? (seen[s.email] ? false : (seen[s.email] = true)) : true)
                            .sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || ''));
                        this._error = null;
                        this.paint();
                    }, e => {
                        console.warn('[MCAllStudents] students listener failed:', e);
                        this._error = (e && e.code === 'permission-denied') ? 'permission' : 'network';
                        if (this._students === null) this._students = [];
                        if (this._removed === null) this._removed = [];
                        this.paint();
                    });
                    // Removal tombstones → the "Removed" sub-tab. The tombstone
                    // doc id IS the student's auth uid (that is what remove()
                    // keys on), so restore()/purge() key on doc.id too. Purged
                    // tombstones stay in Firestore (they must keep blocking
                    // sign-in) but leave the list for good.
                    // SCOPED, and split in two because rules are not
                    // filters. The tombstone listener was unfiltered, so every teacher's
                    // Removed tab showed every other teacher's removed students
                    // by real name and email — the same PII that made /students
                    // teacher-scoped — with Restore and Purge offered on them.
                    //
                    // Scoped to the SIGNED-IN teacher. deletedBy has been stamped on
                    // every tombstone since the initial commit, so there is no
                    // unowned population to also fetch — and a second
                    // `where('deletedBy','==',null)` query could not find one
                    // anyway: Firestore does not match a MISSING field against
                    // null.
                    const _myUid = (firebase.auth().currentUser || {}).uid || null;
                    this._unsubRemoved = db.collection('deletedStudents')
                        .where('deletedBy', '==', _myUid)
                        .onSnapshot(snap => {
                            const removed = [];
                            snap.forEach(doc => {
                                const d = doc.data() || {};
                                if (d.purged) return;
                                removed.push({ docId: doc.id, name: (d.name || '').trim(), email: (d.email || '').trim().toLowerCase() });
                            });
                            this._removed = removed.sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || ''));
                            this.paint();
                        }, e => {
                            console.warn('[MCAllStudents] tombstone listener failed:', e);
                            if (this._removed === null) this._removed = [];
                            this.paint();
                        });
                } catch (e) {
                    console.warn('[MCAllStudents] subscribe failed:', e);
                    this._error = 'network';
                    this._students = this._students || [];
                    this._removed = this._removed || [];
                }
            },

            _teardown() {
                if (typeof this._unsubStudents === 'function') { try { this._unsubStudents(); } catch (e) {} }
                if (typeof this._unsubRemoved === 'function') { try { this._unsubRemoved(); } catch (e) {} }
                this._unsubStudents = null;
                this._unsubRemoved = null;
            },

            render() {
                const el = document.getElementById(this._containerId);
                if (!el) return;
                this._bindDelegation(el);
                this._subscribe();
                this._loadTeams();
                this.paint();
            },

            // Single delegated click handler on the (persistent) container.
            // Row buttons carry their target as data-* attributes read via
            // dataset — NEVER interpolated into inline onclick JS. The student
            // name/email/uid are attacker-controlled (the students write rule
            // pins only the doc id, not the field values), and an inline
            // onclick with an HTML-escaped-but-not-JS-escaped value executes
            // in the teacher's hub session — a stored-XSS foothold. dataset
            // values are decoded literals that never reach a JS parser.
            _bindDelegation(el) {
                if (this._delegated) return;
                this._delegated = true;
                el.addEventListener('click', (ev) => {
                    const btn = ev.target && ev.target.closest ? ev.target.closest('[data-mcs-act]') : null;
                    if (!btn || !el.contains(btn)) return;
                    const act = btn.getAttribute('data-mcs-act');
                    const docId = btn.getAttribute('data-mcs-docid') || '';
                    const email = btn.getAttribute('data-mcs-email') || '';
                    if (act === 'remove') this.remove(docId, email);
                    else if (act === 'restore') this.restore(docId);
                    else if (act === 'purge') this.purge(docId);
                    else if (act === 'refresh') this.refresh();
                    else if (act === 'view') this.setView(btn.getAttribute('data-mcs-view') || 'active');
                });
            },
            refresh() {
                // With live listeners a refresh is a reconnect: tear down and
                // re-subscribe (useful after a network error).
                this._teardown();
                this._students = null; this._removed = null; this._error = null;
                this.render();
            },
            filter(v) {
                this._filter = v || '';
                // Repaint only the row list. Repainting the whole pane
                // rebuilds the search input mid-typing, which drops keyboard
                // focus after every keystroke.
                const rows = document.getElementById('mcs-rows');
                if (rows) { rows.innerHTML = this._rowsHtml(); return; }
                this.paint();
            },
            setView(v) { this._view = (v === 'removed') ? 'removed' : 'active'; this.paint(); },

            _isAdmin() {
                try { return window.currentTeacher && window.currentTeacher.isAdmin === true; } catch (e) { return false; }
            },

            // Every team of the teacher's: one read of the owned teams, with
            // this device's copy winning for each team it holds (as in the
            // Teams tab, MCStudentRoster._knownTeams). The copy alone holds
            // only the classes opened on this device, so placed students read
            // "Unassigned" here until each class's Teams tab had been opened.
            _cloudTeams: null,
            _teamsLoading: false,
            _loadTeams() {
                if (this._teamsLoading) return;
                const db = this._db();
                if (!db || !window.TeamManager || typeof TeamManager._ownedTeamDocs !== 'function') return;
                this._teamsLoading = true;
                Promise.resolve()
                    .then(() => TeamManager._ownedTeamDocs(db))
                    .then(docs => { this._cloudTeams = docs.map(d => Object.assign({ id: d.id }, d.data() || {})); })
                    .catch(() => { /* keep the device's copy */ })
                    .then(() => { this._teamsLoading = false; this.paint(); });
            },
            _knownTeams() {
                const local = (window.TeamManager ? TeamManager.getAllTeams() : []) || [];
                if (!Array.isArray(this._cloudTeams)) return local;
                const byId = new Map();
                this._cloudTeams.forEach(t => { const k = t && (t.id || t.code); if (k) byId.set(k, t); });
                local.forEach(t => { const k = t && (t.id || t.code); if (k) byId.set(k, t); });
                return [...byId.values()];
            },
            _assignment(email) {
                const e = (email || '').toLowerCase();
                const teams = this._knownTeams();
                for (const t of teams) if ((t.members || []).some(m => (m.email || '').toLowerCase() === e)) return { kind: 'member', team: t };
                for (const t of teams) if ((t.roster || []).some(x => (x || '').toLowerCase() === e)) return { kind: 'roster', team: t };
                return { kind: 'none', team: null };
            },
            _classNameFor(team) {
                if (!team) return '';
                try {
                    const classes = (typeof getClasses === 'function') ? (getClasses() || []) : [];
                    for (const c of classes) {
                        const sid = c.specId || (window.PseudonymisedIds ? PseudonymisedIds.lookupClassroomPseudoId(c.name) : null);
                        if (sid && sid === team.classId) return c.name;
                    }
                } catch (e) { /* ignore */ }
                // Not the research ID ("C02"), which the ordinary view does not show.
                return hubT('hub.roster.unknownClass', 'a class not in your list');
            },

            _subTabsHtml() {
                const nActive = Array.isArray(this._students) ? this._students.length : 0;
                const nRemoved = Array.isArray(this._removed) ? this._removed.length : 0;
                const tab = (view, label, count) => {
                    const on = this._view === view;
                    return '<button data-mcs-act="view" data-mcs-view="' + view + '" style="padding:8px 16px;border:none;border-radius:8px;font-size:0.85rem;font-weight:600;cursor:pointer;'
                        + (on ? 'background:#fff;color:#1E2936;box-shadow:0 1px 2px rgba(20,30,40,0.12);' : 'background:transparent;color:#5B6470;')
                        + '">' + this._esc(label) + ' <span style="opacity:0.65;">' + count + '</span></button>';
                };
                return '<div style="display:inline-flex;gap:4px;background:#EEF2F6;padding:4px;border-radius:10px;margin-bottom:14px;">'
                    + tab('active', hubT('hub.students.tab.active', 'Active'), nActive)
                    + tab('removed', hubT('hub.students.tab.removed', 'Removed'), nRemoved)
                    + '</div>';
            },

            paint() {
                const el = document.getElementById(this._containerId);
                if (!el) return;
                let body;
                if (this._error) {
                    body = this._error === 'permission'
                        ? '<p style="color:#C22D23;">' + this._esc(hubT('hub.students.err.permission', "You don't have permission to list students.")) + '</p>'
                        : '<p style="color:#C22D23;">' + this._esc(hubT('hub.students.err.network', "Couldn't load students (network). Try Refresh.")) + '</p>';
                    body += '<button data-mcs-act="refresh" style="padding:6px 12px;border:1px solid #D0D7DE;background:#F7F9FB;border-radius:6px;font-size:0.78rem;cursor:pointer;">↻ ' + this._esc(hubT('hub.students.refresh', 'Refresh')) + '</button>';
                    el.innerHTML = body;
                    return;
                }
                if (this._students === null || this._removed === null) {
                    el.innerHTML = '<div style="padding:14px 4px;color:#57626E;">' + this._esc(hubT('hub.students.loading', 'Loading students…')) + '</div>';
                    return;
                }
                body = this._subTabsHtml();
                body += (this._view === 'removed') ? this._paintRemoved() : this._paintActive();
                el.innerHTML = body;
            },

            _paintActive() {
                if (this._students.length === 0) {
                    return '<div style="padding:14px 4px;color:#57626E;font-style:italic;">' + this._esc(hubT('hub.students.empty', 'No students have logged in.')) + '</div>';
                }
                const n = this._students.length;
                const countTxt = hubT(n === 1 ? 'hub.students.count.one' : 'hub.students.count.other', n + (n === 1 ? ' student' : ' students')).replace('{n}', n);
                return '<div style="display:flex;gap:8px;margin-bottom:12px;align-items:center;flex-wrap:wrap;">'
                    + '<span style="font-size:0.82rem;color:#5B6470;">' + this._esc(countTxt) + '</span>'
                    + '<input type="text" placeholder="' + this._esc(hubT('hub.students.search', 'Search name or email')) + '" value="' + this._esc(this._filter) + '" data-on-input="MCAllStudents.filter(this.value)" style="margin-left:auto;flex:0 1 220px;padding:6px 9px;border:1px solid #D0D7DE;border-radius:6px;font-size:0.82rem;" />'
                    + '</div><div id="mcs-rows">' + this._rowsHtml() + '</div>';
            },

            // Filtered row list, shared by the full pane paint and the
            // keystroke-time filter() repaint above.
            _rowsHtml() {
                const f = this._filter.trim().toLowerCase();
                const visible = this._students.filter(s => !f || ((s.name || '') + ' ' + (s.email || '')).toLowerCase().includes(f));
                const noMatch = '<div style="padding:12px;color:#57626E;">' + this._esc(hubT('hub.students.noMatch', 'No match.')) + '</div>';
                return visible.map(s => this._row(s)).join('') || noMatch;
            },

            // Removed accounts (tombstoned) — sign-in blocked until a teacher
            // restores them. Their own sub-tab keeps the Active list clean;
            // an accidental removal is still one click from recovery. Admins
            // additionally get a permanent delete (purge) that drops the
            // account from the Removed list for good while keeping sign-in blocked.
            _paintRemoved() {
                if (this._removed.length === 0) {
                    return '<div style="padding:14px 4px;color:#57626E;font-style:italic;">' + this._esc(hubT('hub.students.removed.none', 'No removed students.')) + '</div>';
                }
                return '<div style="font-size:0.78rem;color:#57626E;margin-bottom:10px;">' + this._esc(hubT('hub.students.removed.hint', 'Removed accounts are blocked from signing in. Restore an account to let the student back in.')) + '</div>'
                    + this._removed.map(s => this._removedRow(s)).join('');
            },

            _removedRow(s) {
                const name = s.name ? this._esc(s.name) : '<span style="color:#57626E;font-style:italic;">' + this._esc(hubT('hub.students.noName', '(no name)')) + '</span>';
                const purgeBtn = this._isAdmin()
                    ? '<button data-mcs-act="purge" data-mcs-docid="' + this._esc(s.docId) + '" title="' + this._esc(hubT('hub.students.purge', 'Delete forever')) + '" style="flex:none;padding:6px 11px;border:1px solid #E2C3C1;background:#fff;color:#B3261E;border-radius:7px;font-size:0.78rem;font-weight:600;cursor:pointer;">' + this._esc(hubT('hub.students.purge', 'Delete forever')) + '</button>'
                    : '';
                return '<div style="display:flex;align-items:center;gap:12px;padding:11px 12px;border:1px solid #ECEFF3;border-radius:9px;margin-bottom:8px;background:#FAFBFC;opacity:0.85;">'
                    + '<div style="min-width:0;flex:1;"><div style="font-weight:600;color:#57626E;text-decoration:line-through;">' + name + '</div>'
                    + '<div style="font-size:0.8rem;color:#57626E;overflow:hidden;text-overflow:ellipsis;">' + (this._esc(s.email) || '—') + '</div></div>'
                    + '<span style="background:#FBEAE9;border:1px solid #E2C3C1;color:#B3261E;border-radius:12px;padding:3px 10px;font-size:0.75rem;font-weight:600;white-space:nowrap;">' + this._esc(hubT('hub.students.badge.removed', 'Sign-in blocked')) + '</span>'
                    + '<button data-mcs-act="restore" data-mcs-docid="' + this._esc(s.docId) + '" title="' + this._esc(hubT('hub.students.restore', 'Restore')) + '" style="flex:none;padding:6px 11px;border:1px solid #BFE0C4;background:#fff;color:#1F7A4D;border-radius:7px;font-size:0.78rem;font-weight:600;cursor:pointer;">' + this._esc(hubT('hub.students.restore', 'Restore')) + '</button>'
                    + purgeBtn
                    + '</div>';
            },

            _row(s) {
                const a = this._assignment(s.email);
                let badge;
                if (a.kind === 'member') badge = '<span class="mcs-badge" style="background:#E7F1E3;border:1px solid #BFE0C4;color:#1F7A4D;border-radius:12px;padding:3px 10px;font-size:0.75rem;font-weight:600;white-space:normal;overflow-wrap:anywhere;">' + this._esc(hubT('hub.students.badge.in', 'In {team} · {cls}').replace('{team}', a.team.name).replace('{cls}', this._classNameFor(a.team))) + '</span>';
                else if (a.kind === 'roster') badge = '<span class="mcs-badge" style="background:#EAF0FB;border:1px solid #C3D6F2;color:#1A4F9C;border-radius:12px;padding:3px 10px;font-size:0.75rem;font-weight:600;white-space:normal;overflow-wrap:anywhere;">' + this._esc(hubT('hub.students.badge.assigned', 'Assigned · {team}').replace('{team}', a.team.name)) + '</span>';
                else badge = '<span class="mcs-badge" style="background:#F3F4F6;border:1px solid #DDE1E6;color:#57626E;border-radius:12px;padding:3px 10px;font-size:0.75rem;white-space:nowrap;">' + this._esc(hubT('hub.students.badge.unassigned', 'Unassigned')) + '</span>';
                const name = s.name ? this._esc(s.name) : '<span style="color:#57626E;font-style:italic;">' + this._esc(hubT('hub.students.noName', '(no name)')) + '</span>';
                // flex-wrap and a 140 px basis for the name: at 390 px the
                // badge and Remove left the name 3 px ("Student" / "E").
                return '<div class="mcs-row" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:11px 12px;border:1px solid #ECEFF3;border-radius:9px;margin-bottom:8px;background:#fff;">'
                    + '<div class="mcs-who" style="min-width:0;flex:1 1 140px;"><div style="font-weight:600;color:#1E2936;overflow-wrap:anywhere;">' + name + '</div>'
                    + '<div style="font-size:0.8rem;color:#57626E;overflow:hidden;text-overflow:ellipsis;">' + (this._esc(s.email) || '—') + '</div></div>'
                    + badge
                    + '<button data-mcs-act="remove" data-mcs-docid="' + this._esc(s.docId) + '" data-mcs-email="' + this._esc(s.email) + '" title="' + this._esc(hubT('hub.students.remove', 'Remove')) + '" style="flex:none;padding:6px 11px;border:1px solid #E2C3C1;background:#fff;color:#B3261E;border-radius:7px;font-size:0.78rem;font-weight:600;cursor:pointer;">' + this._esc(hubT('hub.students.remove', 'Remove')) + '</button>'
                    + '</div>';
            },

            async remove(docId, email) {
                const e = (email || '').trim().toLowerCase();
                const rec = (this._students || []).find(s => s.docId === docId) || {};
                const uid = (firebase.auth().currentUser || {}).uid;
                const shared = s => Array.isArray(s.teacherUids) && s.teacherUids.some(id => id !== uid);
                const msg = shared(rec)
                    ? hubT('hub.students.unlinkConfirm', 'Remove the student from your list? They can still sign in and work with their other teachers.')
                    : hubT('hub.students.removeConfirm', 'Remove the student? Removal blocks the account from signing in, deletes their record, and unassigns them from any team. You can restore the account from the "Removed" tab.');
                const ok = await mvConfirm(msg, { title: hubT('hub.students.remove', 'Remove'), okText: hubT('hub.students.remove', 'Remove'), cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true });
                if (!ok) return;
                const db = this._db();
                if (!db || !docId) return;

                // Tombstone + record delete in ONE transaction, both keyed on the
                // student's Firestore DOC ID — which is their auth uid (the
                // login page writes students/{user.uid}). The tombstone MUST
                // be keyed on the doc id, NOT the doc's `uid` field: that
                // field is student-writable (the students write rule pins only
                // the doc path), and firestore.rules blocks the resurrecting
                // upsert by checking deletedStudents/{sameDocPath}. Keying on
                // a spoofable field would tombstone the wrong path and leave
                // the account un-removable.
                // set(..., {merge:true}) so re-removing an already-tombstoned
                // student (stale tab / second teacher) is an idempotent update,
                // not a create that the batch would reject — and never fails
                // the accompanying students delete.
                try {
                    const ref = db.collection('students').doc(docId);
                    const unlinked = await hubWithTimeout(db.runTransaction(async batch => {
                        const student = (await batch.get(ref)).data() || {};
                        if (shared(student) || shared(rec)) {
                            if (uid && (student.teacherUids || []).includes(uid)) {
                                batch.update(ref, { teacherUids: firebase.firestore.FieldValue.arrayRemove(uid) });
                            }
                            return true;
                        }
                        batch.set(db.collection('deletedStudents').doc(docId), {
                            uid: docId,
                            email: e || null,
                            name: rec.name || '',
                            deletedAt: firebase.firestore.FieldValue.serverTimestamp(),
                            deletedBy: (firebase.auth().currentUser || {}).uid || null
                        }, { merge: true });
                        batch.delete(ref);
                        return false;
                    }), HUB_SAVE_TIMEOUT_MS);
                    if (unlinked) return;
                    // No manual list surgery here: the live listeners repaint
                    // both sub-tabs from the post-commit snapshots.
                } catch (err) {
                    console.warn('[MCAllStudents] remove failed:', err);
                    mvAlert(hubT('hub.students.removeFail', 'Could not remove the student record: ') + ((err && err.message) || err));
                    return;
                }

                // Unassign everywhere the email appears. Strip the CLOUD
                // rosters directly — that is what the student app's auto-join
                // listener watches. (A local-cache-only strip would miss
                // teams the browser had never hydrated and silently drop
                // failed syncs, so removed students would keep their assignment.)
                if (e) {
                    // The strips run against fresh cloud reads, but a lost
                    // write must not vanish into console.warn: the student
                    // disappears from the Students panel (their record is deleted, so
                    // there is nothing left to retry from) while the cloud
                    // team keeps their seat: isFull stays true and the
                    // replacement student waits forever on "your teacher will
                    // free a spot". Collect the failures and SAY so.
                    let stripLost = false;
                    const touchedTeamIds = new Set();
                    const seatFreedTeamIds = new Set();
                    const goneMemberIds = new Set([docId]);
                    try {
                        // Own and legacy teams only: firestore.rules let a
                        // teacher read (and write) no others, so another
                        // teacher's team could not have been changed anyway.
                        // The roster is matched here rather than in the
                        // query: array-contains next to the owner filter
                        // would need a composite index that does not exist.
                        const snap = { docs: ((window.TeamManager && TeamManager._ownedTeamDocs)
                            ? await TeamManager._ownedTeamDocs(db) : [])
                            .filter((d) => ((d.data() || {}).roster || []).includes(e)) };
                        snap.docs.forEach(d => touchedTeamIds.add(d.id));
                        await Promise.all(snap.docs.map(d => d.ref.update({
                            roster: firebase.firestore.FieldValue.arrayRemove(e),
                            updatedAt: new Date().toISOString()
                        })));
                    } catch (err) {
                        console.warn('[MCAllStudents] cloud roster strip failed:', err);
                        stripLost = true;
                    }
                    // Also free any MEMBER seat the student had already
                    // claimed by joining. roster[] is only the pre-assignment
                    // list; members[] is the seat that counts toward "team is
                    // full" — stripping the roster alone left a ghost member
                    // holding the seat, so a replacement student could never
                    // join and the confirm dialog's "unassigns them from any
                    // team" was untrue. members[] entries are objects, which
                    // array-contains cannot match by field — read the
                    // teacher-visible teams (own and legacy, as the rules
                    // allow) and filter client-side.
                    try {
                        const all = { docs: (window.TeamManager && TeamManager._ownedTeamDocs)
                            ? await TeamManager._ownedTeamDocs(db) : [] };
                        await Promise.all(all.docs.map(d => {
                            const t = d.data() || {};
                            const members = Array.isArray(t.members) ? t.members : [];
                            const keep = members.filter(m => !(m && (
                                (m.email || '').toLowerCase() === e ||
                                m.id === docId || m.studentId === docId)));
                            if (keep.length === members.length) return null;
                            touchedTeamIds.add(d.id);
                            seatFreedTeamIds.add(d.id);
                            members.forEach(m => {
                                if (m && m.id && ((m.email || '').toLowerCase() === e ||
                                    m.id === docId || m.studentId === docId)) {
                                    goneMemberIds.add(m.id);
                                }
                            });
                            const upd = { members: keep, updatedAt: new Date().toISOString() };
                            if (t.isFull && (!t.maxSize || keep.length < t.maxSize)) upd.isFull = false;
                            return d.ref.update(upd);
                        }));
                    } catch (err) {
                        console.warn('[MCAllStudents] member seat strip failed:', err);
                        stripLost = true;
                    }
                    // A freed seat means a device that joined the team keys
                    // its events, sessions and drafts on the team's T###, so
                    // retire the id now, as TeamManager.stripMemberFromTeamCloud
                    // does. Deleting the team later would otherwise depend on
                    // the captainId the removal leaves behind to see that anyone
                    // ever sat on it. A mark on a team that still exists changes
                    // nothing; best effort, after the strip.
                    for (const tid of seatFreedTeamIds) {
                        try {
                            if (window.PseudonymisedIds && typeof PseudonymisedIds.retireTeamId === 'function') {
                                await PseudonymisedIds.retireTeamId(tid);
                            }
                        } catch (err) {
                            console.warn('[MCAllStudents] could not retire team id ' + tid + ' (seat is freed):', err);
                        }
                    }
                    // Release the removed student's weekly role claims on
                    // every team they held a seat in — the freed seat is
                    // useless to a replacement if the role stays "taken by a
                    // teammate" who no longer exists. Best-effort after the
                    // seats are freed.
                    try {
                        // The CURRENT week only, same as
                        // stripMemberFromTeamCloud. The rotation query has no week
                        // filter and the ids are `{teamId}_w{week}`, so it used
                        // to erase the departing student from every completed
                        // week's rotation record — retained research data, not
                        // scratch state. The live week is the highest one
                        // present; a doc with no parseable week is the
                        // unconfirmed-week coordination doc, also live.
                        const _weekOf = (docId) => {
                            const m = /_w(\d+)$/.exec(String(docId || ''));
                            return m ? Number(m[1]) : null;
                        };
                        for (const tid of touchedTeamIds) {
                            const claims = await db.collection('roleRotationHistory')
                                .where('teamId', '==', tid).get();
                            let _liveWeek = -1;
                            claims.docs.forEach((cd) => {
                                const w = _weekOf(cd.id);
                                if (w !== null && w > _liveWeek) _liveWeek = w;
                            });
                            await Promise.all(claims.docs.map(cd => {
                                const w = _weekOf(cd.id);
                                if (w !== null && w !== _liveWeek) return null;
                                const roles = Object.assign({}, (cd.data() || {}).roles || {});
                                let changed = false;
                                Object.keys(roles).forEach(r => {
                                    if (goneMemberIds.has(roles[r])) { delete roles[r]; changed = true; }
                                });
                                return changed ? cd.ref.update({ roles }) : null;
                            }));
                        }
                    } catch (err) {
                        console.warn('[MCAllStudents] role-claim release failed:', err);
                    }
                    if (stripLost) {
                        mvAlert(hubT('hub.students.stripFailed',
                            'The account was removed, but their team seat could not be freed online. Use the team card\'s × to remove them from the team once your connection recovers.'));
                    }
                    // Keep the hub's local team cache coherent with the cloud.
                    try {
                        if (window.TeamManager) {
                            const teams = (TeamManager.getAllTeams() || []).filter(t =>
                                (t.roster || []).some(x => (x || '').toLowerCase() === e) ||
                                (t.members || []).some(m => m && (m.email || '').toLowerCase() === e));
                            teams.forEach(t => {
                                try { TeamManager.removeFromRoster(t.code, e); } catch (_) {}
                                try { TeamManager.removeMemberByEmail(t.code, e); } catch (_) {}
                            });
                        }
                    } catch (err) { /* local cache only */ }
                }
            },

            // Undo an accidental removal: drop the tombstone so the account
            // can sign in again. Their students/{uid} record self-heals on
            // the student's next login (the login page upserts it). Keyed on
            // the tombstone doc id (== the student's auth uid).
            async restore(docId) {
                const msg = hubT('hub.students.restoreConfirm', 'Restore the student? They will be able to sign in again, and will reappear in the list above the next time they log in.');
                const ok = await mvConfirm(msg, { title: hubT('hub.students.restore', 'Restore'), okText: hubT('hub.students.restore', 'Restore'), cancelText: hubT('hub.common.cancel', 'Cancel') });
                if (!ok) return;
                const db = this._db();
                if (!db || !docId) return;
                try {
                    await db.collection('deletedStudents').doc(docId).delete();
                } catch (err) {
                    console.warn('[MCAllStudents] restore failed:', err);
                    mvAlert(hubT('hub.students.restoreFail', 'Could not restore the student: ') + ((err && err.message) || err));
                }
            },

            // Permanent delete (admin only): hide the tombstone from the
            // Removed list for good. The tombstone doc itself is KEPT (with a
            // `purged` marker) — deleting it would let the account sign in
            // and reappear, which is exactly what a permanent delete must
            // prevent. A purge is only undoable from the Firebase console.
            async purge(docId) {
                if (!this._isAdmin()) return;
                const msg = hubT('hub.students.purgeConfirm', 'Permanently delete the student from the list? Sign-in stays blocked and the account cannot be restored from here. The deletion cannot be undone.');
                const ok = await mvConfirm(msg, { title: hubT('hub.students.purge', 'Delete forever'), okText: hubT('hub.students.purge', 'Delete forever'), cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true });
                if (!ok) return;
                const db = this._db();
                if (!db || !docId) return;
                try {
                    await db.collection('deletedStudents').doc(docId).set({
                        purged: true,
                        // PII scrub: after a permanent delete the tombstone
                        // only needs the uid to keep the OLD account blocked
                        // — the name and email have no remaining purpose, so
                        // they are erased rather than kept forever.
                        // (scripts/purge-auth-accounts.mjs bulk mode still
                        // works — it deletes Auth users by the doc-id uid.)
                        name: firebase.firestore.FieldValue.delete(),
                        email: firebase.firestore.FieldValue.delete(),
                        purgedAt: firebase.firestore.FieldValue.serverTimestamp(),
                        purgedBy: (firebase.auth().currentUser || {}).uid || null
                    }, { merge: true });
                } catch (err) {
                    console.warn('[MCAllStudents] purge failed:', err);
                    mvAlert(hubT('hub.students.purgeFail', 'Could not delete the student permanently: ') + ((err && err.message) || err));
                }
            }
        };

        // "At a glance" card for the Overview tab, which was removed (the hub
        // lands on My Classes). Nothing renders #overview-glance any more, so
        // the function returns at its first guard on every call. Kept only because the
        // DOMContentLoaded init handler below still calls it and it is
        // exported on window.
        function renderOverviewGlance() {
            const el = document.getElementById('overview-glance');
            if (!el) return;
            // MV.html.escape: every use is element text, so the &#39; it adds reads the same.
            const esc = (s) => MV.html.escape(s);

            let classCount = 0, teamCount = 0;
            try { classCount = ((typeof getClasses === 'function') ? (getClasses() || []) : []).length; } catch (e) {}
            try { teamCount = (window.TeamManager ? (TeamManager.getAllTeams() || []) : []).length; } catch (e) {}

            let live = null;
            try {
                const raw = localStorage.getItem('marsvet-active-session');
                if (raw) {
                    const s = JSON.parse(raw);
                    const end = (s.liveStartTimeMs && s.durationMs) ? (s.liveStartTimeMs + s.durationMs) : 0;
                    if (s.state === 'active' && end > Date.now()) live = { name: s.className || '', scenario: s.scenarioId || '', end: end };
                }
            } catch (e) {}

            const fmtTime = (ms) => { try { return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
            const sessionCard = live
                ? '<div style="flex:1 1 240px;background:#E7F1E3;border:1px solid #BFE0C4;border-radius:10px;padding:14px 16px;">'
                    + '<div style="display:flex;align-items:center;gap:8px;font-weight:700;color:#1F7A4D;font-size:0.92rem;"><span style="width:9px;height:9px;border-radius:50%;background:#1F7A4D;"></span> Live session</div>'
                    + '<div style="margin-top:6px;color:#1E2936;font-weight:600;">' + esc(live.name) + '</div>'
                    + '<div style="font-size:0.82rem;color:#4B5563;margin-top:2px;">' + esc(live.scenario) + ' · ends ' + fmtTime(live.end) + '</div></div>'
                : '<div style="flex:1 1 240px;background:#F3F4F6;border:1px solid #E1E5EA;border-radius:10px;padding:14px 16px;">'
                    + '<div style="display:flex;align-items:center;gap:8px;font-weight:700;color:#57626E;font-size:0.92rem;"><span style="width:9px;height:9px;border-radius:50%;background:#B6BDC6;"></span> No live session</div>'
                    + '<div style="font-size:0.82rem;color:#57626E;margin-top:6px;">Start one from a class\'s Session tab.</div></div>';

            const stat = (n, label) => '<div style="flex:1 1 110px;text-align:center;background:#fff;border:1px solid #E2E8F0;border-radius:10px;padding:14px;">'
                + '<div style="font-size:1.9rem;font-weight:700;color:#11657D;font-variant-numeric:tabular-nums;">' + n + '</div>'
                + '<div style="font-size:0.75rem;letter-spacing:0.05em;text-transform:uppercase;color:#57626E;font-weight:600;margin-top:2px;">' + label + '</div></div>';

            el.innerHTML = '<div style="display:flex;gap:12px;flex-wrap:wrap;align-items:stretch;">'
                + sessionCard
                + stat(classCount, 'Classes')
                + stat(teamCount, 'Teams')
                + '<div style="flex:1 1 160px;display:flex;align-items:center;justify-content:center;"><button type="button" class="btn btn-primary" style="width:100%;" data-on-click="gotoTab(\'my-classes\')">Open My Classes</button></div>'
                + '</div>';
        }
        window.renderOverviewGlance = renderOverviewGlance;

        // System Statistics counters for the Overview tab, which was removed;
        // no element carries #stat-scenarios any more, so the function returns at its
        // guard on every call. Kept only because the DOMContentLoaded init
        // handler below still calls it.
        function updateSystemStatistics() {
            if (typeof SCENARIOS_DATA === 'undefined') return;
            // The System Statistics panel went with the Overview tab, so
            // there is nothing to update.
            if (!document.getElementById('stat-scenarios')) return;

            const entries = Object.entries(SCENARIOS_DATA);
            const specCount = entries.length;
            let totalScenarios = 0;
            let maxWeek = 0;
            let totalLocations = 0;

            const statSeen = new Set();
            for (const [, specData] of entries) {
                for (const s of (specData.scenarios || [])) {
                    if (statSeen.has(s.id)) continue;   // Week 0 lives in every bucket
                    statSeen.add(s.id);
                    totalScenarios += 1;
                    if (s.week && s.week > maxWeek) maxWeek = s.week;
                    totalLocations += (s.locations || []).length;
                }
            }

            document.getElementById('stat-scenarios').textContent = totalScenarios;
            document.getElementById('stat-specializations').textContent = specCount;
            document.getElementById('stat-weeks').textContent = maxWeek;
            document.getElementById('stat-locations').textContent = totalLocations;
        }

        // Display label for the subject a scenario belongs to. Built-ins
        // carry a display string in scenario.specialization; custom
        // scenarios carry the registry id — resolve it to the (bilingual)
        // registry name.
        //
        // A built-in's display string is not the registry's name, though:
        // the Tourism scenarios say "Tourism & Hospitality Management" while
        // the New class form (and every other subject picker) says
        // "Tourism & Hospitality". So a built-in is named by the
        // SCENARIOS_DATA bucket it sits in, whose key is its registry id
        // (subjects-registry.js BUILTINS). Only when it sits in exactly one:
        // the Week 0 training scenario is in every bucket and keeps its own
        // "Onboarding". The output is a label only — scenario.specialization is
        // untouched, so printed sheets and exports read what they always did.
        function scenarioSubjectLabel(scenario) {
            const raw = scenario && scenario.specialization;
            const lang = (window.HubI18n && HubI18n.getLanguage) ? HubI18n.getLanguage() : 'en';
            if (window.SubjectsRegistry && SubjectsRegistry.get(raw)) {
                return SubjectsRegistry.labelFor(raw, lang);
            }
            const id = scenario && scenario.id;
            if (id && window.SubjectsRegistry && typeof SCENARIOS_DATA !== 'undefined') {
                const homes = Object.keys(SCENARIOS_DATA).filter(key =>
                    Array.isArray(SCENARIOS_DATA[key] && SCENARIOS_DATA[key].scenarios)
                    && SCENARIOS_DATA[key].scenarios.some(s => s && s.id === id));
                if (homes.length === 1 && SubjectsRegistry.get(homes[0])) {
                    return SubjectsRegistry.labelFor(homes[0], lang);
                }
            }
            // The training scenario's own subject, outside the registry.
            if (raw === 'Onboarding') return hubT('hub.subj.onboarding', 'Onboarding');
            return raw || '';
        }

        // The label a scenario list prints in place of "Week n" for a library
        // extension scenario (scenarios-shared.js isExtensionScenario): content
        // outside the six-week sequence, with no week to print. Null for every
        // sequence scenario, so the caller keeps its own week wording.
        function scenarioLibraryLabel(scenario) {
            return (typeof window.isExtensionScenario === 'function' && window.isExtensionScenario(scenario))
                ? hubT('hub.cl.library', 'Library') : null;
        }

        // Populate scenario dropdown
        function populateScenarioDropdown() {
            const select = document.getElementById('scenario-select');
            if (!select) return;

            // Clear existing options
            select.innerHTML = `<option value="">${(typeof window.i18nT === 'function') ? window.i18nT('hub.pm.opt.selectScenario', '-- Select Scenario --') : '-- Select Scenario --'}</option>`;

            if (typeof SCENARIOS_DATA !== 'undefined') {
                // The Week 0 training scenario is duplicated across every
                // subject bucket — one option per scenario ID is enough.
                const seen = new Set();
                for (const [, specData] of Object.entries(SCENARIOS_DATA)) {
                    specData.scenarios.forEach(scenario => {
                        if (seen.has(scenario.id)) return;
                        seen.add(scenario.id);
                        const option = document.createElement('option');
                        option.value = JSON.stringify(scenario);
                        option.textContent = `${scenarioSubjectLabel(scenario)} - ${scenarioLibraryLabel(scenario) || hubT('hub.mc.cls.weekN', 'Week {n}').replace('{n}', scenario.week)}: ${hubScenarioName(scenario)}`;
                        select.appendChild(option);
                    });
                }
            }
        }

        // Populate specialization dropdown from the Subjects registry —
        // built-ins plus every ACTIVE teacher-created subject. The last
        // option deep-links to the Subjects manager so "my subject isn't
        // listed" has a zero-code path. (Pre-registry the dropdown listed the
        // SCENARIOS_DATA keys plus a free-text "Other" that could never
        // reach students; the registry closes that gap.)
        function populateSpecializationDropdown() {
            const select = document.getElementById('story-specialization');
            if (!select) return;
            const lang = (window.HubI18n && HubI18n.getLanguage) ? HubI18n.getLanguage() : 'en';
            const previous = select.value;
            select.innerHTML = '';

            if (window.SubjectsRegistry) {
                SubjectsRegistry.list().forEach(s => {
                    const option = document.createElement('option');
                    option.value = s.id;
                    option.textContent = (s.name && (s.name[lang] || s.name.en)) || s.id;
                    select.appendChild(option);
                });
            } else if (typeof SCENARIOS_DATA !== 'undefined') {
                for (const [specId, specData] of Object.entries(SCENARIOS_DATA)) {
                    const option = document.createElement('option');
                    option.value = specId;
                    option.textContent = specData.name;
                    select.appendChild(option);
                }
            }

            const createOption = document.createElement('option');
            createOption.value = '__create__';
            createOption.textContent = (typeof window.i18nT === 'function')
                ? window.i18nT('hub.ce.opt.createSubject', '+ Create new subject…')
                : '+ Create new subject…';
            select.appendChild(createOption);

            if (previous && previous !== '__create__' &&
                select.querySelector(`option[value="${CSS.escape(previous)}"]`)) {
                select.value = previous;
            }
            applyStoryExamples();
        }

        // The "+ Create new subject…" option jumps to the Subjects manager
        // instead of accepting free text that the student app could never
        // resolve. Wired from the select's onchange (handleOtherOption).
        function handleCreateSubjectOption(select) {
            if (!select || select.value !== '__create__') return false;
            select.selectedIndex = 0;
            clSwitchSubtab('subjects-manager');
            openSubjectEditor();
            return true;
        }

        // Populate week/difficulty dropdown and scaffolding labels dynamically
        function populateWeekDropdown() {
            const select = document.getElementById('story-week');
            if (typeof SCENARIOS_DATA === 'undefined') return;
            // Find max week across all scenarios
            let maxWeek = 0;
            for (const [, specData] of Object.entries(SCENARIOS_DATA)) {
                for (const s of specData.scenarios || []) {
                    if (s.week > maxWeek) maxWeek = s.week;
                }
            }
            if (!maxWeek) maxWeek = 6;
            // Scaffolding follows the study rule, not an even thirds split:
            // ResearchConfig.getScaffoldingLevel (week <= 3 HIGH, else LOW). Only
            // HIGH and LOW are assigned by week — MEDIUM is not used in the study.
            const levelOf = (w) => (window.ResearchConfig && ResearchConfig.getScaffoldingLevel)
                ? String(ResearchConfig.getScaffoldingLevel(w)).toUpperCase()
                : (w <= 3 ? 'HIGH' : 'LOW');
            if (select) {
                select.innerHTML = '';
                for (let w = 1; w <= maxWeek; w++) {
                    const option = document.createElement('option');
                    option.value = w;
                    option.textContent = `${hubT('hub.mc.cls.weekN', 'Week {n}').replace('{n}', w)} (${levelOf(w) === 'HIGH' ? hubT('hub.ce.weekFullHelp', 'full writing help') : hubT('hub.ce.weekLightHelp', 'light writing help')})`;
                    select.appendChild(option);
                }
            }
            // Update scaffolding labels with the real per-week ranges.
            const highWeeks = [], lowWeeks = [];
            for (let w = 1; w <= maxWeek; w++) (levelOf(w) === 'HIGH' ? highWeeks : lowWeeks).push(w);
            const range = (a) => a.length
                ? hubT('hub.mc.cls.weekN', 'Week {n}').replace('{n}', `${a[0]}${a.length > 1 ? '-' + a[a.length - 1] : ''}`) : '';
            const highLabel = document.getElementById('scaffold-high-label');
            const lowLabel = document.getElementById('scaffold-low-label');
            // innerHTML (not textContent) so the .status-dot span renders; the
            // interpolated values are app-computed week numbers, so safe.
            if (highLabel) highLabel.innerHTML = `<span class="status-dot" aria-hidden="true"></span>${hubT('hub.ce.s5.high', 'Full writing help')} (${range(highWeeks)})`;
            if (lowLabel) lowLabel.innerHTML = `<span class="status-dot" aria-hidden="true"></span>${hubT('hub.ce.s5.low', 'Light writing help')} (${range(lowWeeks)})`;
        }

        // Per-teacher scenario copies. A teacher's edit / scene / published
        // scenario is stored as customScenarios/`${ownerUid}__${baseId}` and
        // stamped `ownerUid`, so built-in stock scenarios are NEVER mutated and
        // one teacher's copy never clobbers another's. Overlays are scoped by
        // ownerUid (the signed-in teacher in the hub; the joined class's
        // teacher in the student app), so only the owning teacher's classes
        // ever see their version. Declared as globals so every authoring path
        // in hub.html (edit save, Scene Builder, publishStory, reset) agrees
        // on the doc id.
        function customScenarioOwnerUid() {
            return (window.currentTeacher && window.currentTeacher.uid) || null;
        }
        function customScenarioDocId(scenarioId) {
            const uid = customScenarioOwnerUid();
            return uid ? (uid + '__' + scenarioId) : null;
        }

        // Overlay published customScenarios into the hub's SCENARIOS_DATA —
        // same merge the student app does at boot (replace-by-id, append into
        // the subject's bucket, create the bucket for registry subjects).
        // Without the overlay, the print-materials selector, the Edit Existing
        // picker, and the class screens only ever saw the built-ins. Scoped to
        // the SIGNED-IN teacher's own copies so the hub never shows another teacher's
        // edits (and the built-ins stay pristine).
        async function hubOverlayCustomScenarios() {
            try {
                if (typeof SCENARIOS_DATA === 'undefined' || !db) return false;
                const ownerUid = customScenarioOwnerUid();
                if (!ownerUid) return false;
                const snap = await db.collection('customScenarios')
                    .where('ownerUid', '==', ownerUid).get();
                if (snap.empty) return false;
                let merged = 0;
                snap.forEach(docSnap => {
                    const custom = docSnap.data();
                    if (!custom || !custom.id || !Array.isArray(custom.locations)) return;
                    let placed = false;
                    for (const specData of Object.values(SCENARIOS_DATA)) {
                        if (!specData || !Array.isArray(specData.scenarios)) continue;
                        const idx = specData.scenarios.findIndex(s => s.id === custom.id);
                        // No break: replace every bucket copy (Week 0 lives in all subjects).
                        if (idx !== -1) { specData.scenarios[idx] = custom; if (!placed) merged++; placed = true; }
                    }
                    if (!placed && custom.specialization) {
                        if (!SCENARIOS_DATA[custom.specialization] &&
                            window.SubjectsRegistry && SubjectsRegistry.get(custom.specialization)) {
                            SCENARIOS_DATA[custom.specialization] = {
                                name: SubjectsRegistry.labelFor(custom.specialization, 'en'),
                                scenarios: []
                            };
                        }
                        if (SCENARIOS_DATA[custom.specialization] &&
                            Array.isArray(SCENARIOS_DATA[custom.specialization].scenarios)) {
                            SCENARIOS_DATA[custom.specialization].scenarios.push(custom);
                            merged++;
                        }
                    }
                });
                return merged > 0;
            } catch (err) {
                console.warn('[hub customScenarios] overlay skipped:', err && err.message);
                return false;
            }
        }

        // Initialize on page load
        document.addEventListener('DOMContentLoaded', () => {
            // Block builder over the fill-in scaffolding templates (opt-in via a
            // "Text / Blocks" toggle; default Text = unchanged). Low scaffolding
            // is freeform prose, so it's left as a plain textarea.
            if (window.TemplateBlockEditor) {
                ['scaffold-high', 'edit-scaffold-high'].forEach(id => {
                    const ta = document.getElementById(id);
                    if (ta) { try { TemplateBlockEditor.attach(ta); } catch (e) {} }
                });
            }

            // Re-render JS-built views when the language flips. HubI18n.apply()
            // re-translates static data-i18n markup, but dynamically-rendered
            // content (subject list, students roster, the active class subtab,
            // the leaderboard) must be re-run to pick up the new language —
            // otherwise switching to Greek left those panels in English.
            document.addEventListener('marsvet-language-changed', () => {
                try { if (typeof renderSubjectsManager === 'function' && document.getElementById('subjects-list')) renderSubjectsManager(); } catch (e) {}
                try { sbRenderNoStory(); if (!document.getElementById('sb-next').hidden) sbRenderNext(); } catch (e) {}
                try { if (window.MCAllStudents && document.getElementById('mc-all-students-container') && document.getElementById('mc-all-students-container').innerHTML.trim()) MCAllStudents.render(); } catch (e) {}
                try { if (typeof mcActiveSubtab !== 'undefined' && mcActiveSubtab && typeof mcRenderActiveSubtab === 'function') mcRenderActiveSubtab(); } catch (e) {}
                try { if (window.LeaderboardUI && document.getElementById('teacher-leaderboard-container') && document.getElementById('teacher-leaderboard-container').children.length) LeaderboardUI.renderTeacherDashboard('teacher-leaderboard-container'); } catch (e) {}
            });

            // Populate scenario dropdown (with example filter by default)
            populateScenarioDropdown();
            populateCardsScenarioDropdown();

            // Populate dynamic dropdowns
            populateSpecializationDropdown();
            populateWeekDropdown();

            // Registry + published-scenario overlay, then re-render every
            // selector that lists subjects or scenarios. Fire-and-forget so
            // a slow/missing Firestore never blocks the hub.
            const refreshAfterOverlay = () => {
                populateSpecializationDropdown();
                populateScenarioDropdown();
                populateCardsScenarioDropdown();
                if (typeof populateEditScenarioSelect === 'function') populateEditScenarioSelect();
                // The teacher's stories decide each subject's next step. Only a
                // list already drawn is drawn again: its first drawing also
                // reads the subjects, and a hub nobody opens it in need not.
                if (renderSubjectsManager._subscribed) renderSubjectsManager();
            };
            if (window.SubjectsRegistry) {
                SubjectsRegistry.load()
                    .then(() => hubOverlayCustomScenarios())
                    .then(refreshAfterOverlay);
            } else {
                hubOverlayCustomScenarios().then(merged => { if (merged) refreshAfterOverlay(); });
            }

            // Base URL: prefer a teacher's saved override, otherwise
            // auto-detect from the current location. Without persistence a
            // teacher's edit was silently overwritten by the auto-detect on
            // every reload, so deployments served from a different host than
            // the QR target had to be re-typed each session.
            const baseUrlInput = document.getElementById('base-url');
            if (baseUrlInput) {
                const savedBaseUrl = (function () {
                    try { return localStorage.getItem('marsvet_hub_base_url'); } catch (_) { return null; }
                })();
                if (savedBaseUrl) {
                    baseUrlInput.value = savedBaseUrl;
                } else {
                    const currentUrl = window.location.href;
                    const baseUrl = currentUrl.substring(0, currentUrl.lastIndexOf('/'));
                    // In a demonstration tab the QR leads to the demo's own
                    // student entry (demo.html, "Enter as a student"), so a
                    // phone that scans it stays in the demo instead of opening
                    // the real student app.
                    baseUrlInput.value = baseUrl + '/' + (hubIsDemoTab() ? 'demo.html' : '');
                }
                // Persist teacher edits (on commit, not per keystroke) so they
                // survive a reload. Clearing the field falls back to auto-detect.
                baseUrlInput.addEventListener('change', function () {
                    try {
                        const v = baseUrlInput.value.trim();
                        if (v) localStorage.setItem('marsvet_hub_base_url', v);
                        else localStorage.removeItem('marsvet_hub_base_url');
                    } catch (_) {}
                });
            }

            // Update statistics from loaded scenarios
            updateSystemStatistics();
            renderOverviewGlance();

            // Populate template badges from TEMPLATE_DEFINITIONS (if available)
            if (typeof TEMPLATE_DEFINITIONS !== 'undefined') {
                const guidedBadge = document.getElementById('template-guided-scenes');
                if (guidedBadge && TEMPLATE_DEFINITIONS['guided-protocol']) {
                    const sceneCount = TEMPLATE_DEFINITIONS['guided-protocol'].scenes;
                    const scenesFmt = (typeof window.i18nT === 'function') ? window.i18nT('hub.tpl.scenesFmt', '{n} Scenes') : '{n} Scenes';
                    guidedBadge.textContent = scenesFmt.replace('{n}', sceneCount);
                }
            }
        });

        // A demonstration tab (entered through demo.html): the per-tab flag the
        // demo sets, which a page opened from it carries.
        function hubIsDemoTab() {
            try { return sessionStorage.getItem('marsvet-demo-mode') === '1'; } catch (e) { return false; }
        }

        // Generate QR codes
        async function generateQRs() {
            const baseUrl = document.getElementById('base-url').value.trim();

            if (!baseUrl) {
                mvAlert(hubT('hub.pm.err.baseUrl', 'Please enter the base URL'));
                return;
            }

            // Check if QRCode library is loaded
            if (typeof QRCode === 'undefined') {
                mvAlert(hubT('hub.pm.err.qrLoading', 'QR Code library is still loading. Please wait a moment and try again.'));
                console.error('QRCode library not loaded. Check that vendor/qrcode.min.js is served.');
                return;
            }

            // ONE front-page QR for the whole class. Students scan it to open
            // MARS-VET, then sign in (returning students — progress restored) or
            // continue as a guest. Per-location/per-scenario deep-link QRs were
            // not offered: a camera scan can't carry a student through team/role
            // setup to a specific scenario, so those QRs would land on the wrong
            // place.
            const qrUrl = baseUrl;
            const output = document.getElementById('qr-output');
            output.innerHTML = '';

            // In the demo the code leads to the demo's start page (the field's
            // default there), and the card says so.
            // The card is printed for the class, so it reads in the print
            // language (Print language, English unless the teacher chose
            // Greek), like the station kit; the screen around it follows the
            // teacher's language.
            const demoQr = hubIsDemoTab();
            const qrLang = pmPrintLang();
            const qrTitle = demoQr ? pmPrintText('hub.pm.qr.scanDemo', 'Scan to open the MARS-VET demo', qrLang) : pmPrintText('hub.pm.qr.scanApp', 'Scan to open MARS-VET', qrLang);
            const qrHint = demoQr
                ? pmPrintText('hub.pm.qr.hintDemo', 'On the phone, choose “Enter as a student”. Everything runs on sample data.', qrLang)
                : pmPrintText('hub.pm.qr.hintApp', 'Sign in to continue your progress, or start as a guest.', qrLang);
            const card = document.createElement('div');
            card.className = 'qr-card';
            card.setAttribute('lang', qrLang);
            card.innerHTML = `
                <div class="qr-card-header">
                    <div class="loc-num"><span class="micon micon-smartphone" aria-hidden="true"></span> MARS-VET</div>
                </div>
                <div class="qr-card-body">
                    <div class="qr-container" id="qr-frontpage"></div>
                    <div style="font-weight: 600;">${qrTitle}</div>
                    <div style="font-size: 0.85rem; color: var(--text-light); margin-top: 4px;">${qrHint}</div>
                    <div class="qr-url">${qrUrl}</div>
                </div>
            `;
            output.appendChild(card);

            try {
                const canvas = document.createElement('canvas');
                document.getElementById('qr-frontpage').appendChild(canvas);
                await QRCode.toCanvas(canvas, qrUrl, { width: 220, margin: 2 });
            } catch (err) {
                console.error('Error generating QR code:', err);
                document.getElementById('qr-frontpage').innerHTML = '<p style="color: red; padding: 10px;">' + hubT('hub.pm.err.qrFailed', 'Error generating QR code') + '</p>';
            }
        }

        function printQRs() {
            const qrOutput = document.getElementById('qr-output');
            if (!qrOutput || qrOutput.children.length === 0) {
                mvAlert(hubT('hub.pm.err.qrFirst', 'Please generate QR codes first before printing.'));
                return;
            }

            const printWindow = window.open('', '_blank');
            // window.open returns NULL when a pop-up blocker stops it,
            // and the next line dereferences it. Without a check, the teacher
            // presses Print, nothing happens, and the only trace is a TypeError
            // in a console they will never open. As with the questionnaire's
            // Submit, a control that appears to do nothing must say why.
            if (!printWindow) {
                mvAlert(hubT('hub.print.popupBlocked',
                    'Your browser blocked the print window. Allow pop-ups for the hub, then press Print again.'));
                return;
            }
            // 'noopener' in the features would make window.open return null,
            // so the link back to this page is cut here instead.
            printWindow.opener = null;
            // Same trick as printPhysicalCards so any micon
            // icons that get spliced into the QR sheet (header crests,
            // role chips) resolve in the print window's about:blank
            // context. The QR sheet doesn't currently use micons in
            // its body, but the page title/heading area sometimes
            // gains one and the missing CSS produces blank squares.
            const iconsCssUrl = new URL('icons.css', window.location.href).href;
            printWindow.document.write(`
                <!DOCTYPE html>
                <html>
                <head>
                    <title>MARS-VET QR Codes</title>
                    <link rel="stylesheet" href="${iconsCssUrl}">
                    <style>
                        * { margin: 0; padding: 0; box-sizing: border-box; }
                        body {
                            font-family: 'Commissioner', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                            padding: 30px;
                            color: #121A24;
                        }
                        h1 {
                            text-align: center;
                            color: #121A24;
                            margin-bottom: 8px;
                            font-size: 1.5rem;
                        }
                        .subtitle {
                            text-align: center;
                            color: #3E4A57;
                            margin-bottom: 30px;
                            font-size: 0.9rem;
                        }
                        .qr-grid {
                            display: grid;
                            grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
                            gap: 20px;
                        }
                        .qr-print-card {
                            border: 2px solid #121A24;
                            border-radius: 6px;
                            padding: 20px;
                            text-align: center;
                            page-break-inside: avoid;
                        }
                        .qr-print-card .location-label {
                            font-size: 0.85rem;
                            color: #121A24;
                            margin-bottom: 4px;
                        }
                        .qr-print-card .location-name {
                            font-weight: 600;
                            font-size: 1.1rem;
                            margin-bottom: 12px;
                        }
                        .qr-print-card canvas {
                            display: block;
                            margin: 0 auto 12px;
                        }
                        .qr-print-card .qr-url {
                            font-size: 0.7rem;
                            color: #57626E;
                            word-break: break-all;
                        }
                        @media print {
                            body { padding: 15px; }
                            .qr-print-card { break-inside: avoid; }
                        }
                    </style>
                </head>
                <body>
                    <h1>${pmPrintText('hub.pm.qr.printTitle', 'MARS-VET QR Codes', pmPrintLang())}</h1>
                    <p class="subtitle">${hubIsDemoTab()
                        ? pmPrintText('hub.pm.qr.printDemo', 'The QR opens the MARS-VET demo on sample data: on the phone, choose “Enter as a student”.', pmPrintLang())
                        : pmPrintText('hub.pm.qr.printApp', 'Post one copy where the class can see it. The QR opens the MARS-VET student app — scenarios and stations are chosen inside the app.', pmPrintLang())}</p>
                    <div class="qr-grid">
                        ${Array.from(qrOutput.querySelectorAll('.qr-card')).map(card => {
                            const header = card.querySelector('.qr-card-header .loc-num')?.textContent || '';
                            const specLabel = card.querySelector('.qr-card-header div')?.textContent || '';
                            const name = card.querySelector('.qr-card-body div[style*="font-weight"]')?.textContent || '';
                            const url = card.querySelector('.qr-url')?.textContent || '';
                            const canvas = card.querySelector('canvas');
                            const canvasDataUrl = canvas ? canvas.toDataURL() : '';
                            return `
                                <div class="qr-print-card">
                                    <div class="location-label">${mcV2Escape(header)}</div>
                                    <div class="location-name">${mcV2Escape(name)}</div>
                                    ${canvasDataUrl ? `<img src="${canvasDataUrl}" style="display:block;width:45mm;height:45mm;margin:0 auto 12px;image-rendering:pixelated;" alt="QR code for ${mcV2Escape(name)}">` : ''}
                                    <div class="qr-url">${mcV2Escape(url)}</div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </body>
                </html>
            `);

            printWindow.document.close();
            setTimeout(() => printWindow.print(), 300);
        }

        // ==========================================
        // INSTRUCTIONAL MATERIALS - Sub-tab switching
        // ==========================================

        function switchMaterialsTab(sectionId, clickedBtn) {
            document.querySelectorAll('.materials-section').forEach(s => s.classList.remove('active'));
            document.querySelectorAll('.materials-sub-tab').forEach(b => b.classList.remove('active'));
            document.getElementById(sectionId).classList.add('active');
            if (clickedBtn) clickedBtn.classList.add('active');
        }

        // Populate Physical Cards scenario dropdown
        function populateCardsScenarioDropdown() {
            const select = document.getElementById('cards-scenario-select');
            if (!select) return;

            select.innerHTML = `<option value="">${(typeof window.i18nT === 'function') ? window.i18nT('hub.pm.opt.selectScenario', '-- Select Scenario --') : '-- Select Scenario --'}</option>`;

            if (typeof SCENARIOS_DATA !== 'undefined') {
                // Grouped and named the way the Session tab's list names them:
                // "Training · Title", then each subject's weeks as
                // "Week 4 · Title" under the subject's name, then the Library
                // as "Subject · Title". The Week 0 training scenario is in
                // every subject bucket: one option per scenario id.
                const training = [], library = [], subjects = [];
                const seen = new Set();
                const option = (scenario, text) => ({ value: JSON.stringify(scenario), text });
                for (const [key, specData] of Object.entries(SCENARIOS_DATA)) {
                    ((specData && specData.scenarios) || []).forEach(scenario => {
                        if (!scenario || seen.has(scenario.id)) return;
                        seen.add(scenario.id);
                        const title = hubScenarioName(scenario) || scenario.id;
                        if (scenarioLibraryLabel(scenario)) {
                            const subject = scenarioSubjectLabel(scenario) || key;
                            library.push(option(scenario, `${subject} · ${title}`));
                            // A class in weeks 4-6 runs a library scenario at the
                            // lighter support (getScaffoldingWeekForScenario), so its
                            // paper teams need the sheets its AR teams write on: a
                            // second entry prints them (printLevel, read by the kit).
                            library.push(option(Object.assign({}, scenario, { printLevel: 'low' }),
                                `${subject} · ${title} (${hubT('hub.pm.opt.libraryLighter', 'weeks 4–6, lighter support')})`));
                        } else if (Number(scenario.week) === 0 || scenario.practice === true) {
                            training.push(option(scenario, `${hubT('hub.mc.session.training', 'Training')} · ${title}`));
                        } else {
                            const label = scenarioSubjectLabel(scenario) || key;
                            let g = subjects.find(x => x.label === label);
                            if (!g) { g = { label, items: [] }; subjects.push(g); }
                            g.items.push(Object.assign(option(scenario,
                                `${hubT('hub.mc.session.weekN', 'Week {n}').replace('{n}', scenario.week)} · ${title}`),
                                { week: Number(scenario.week) || 0 }));
                        }
                    });
                }
                const group = (label, items) => {
                    if (!items.length) return;
                    const og = document.createElement('optgroup');
                    og.label = label;
                    items.forEach(o => {
                        const el = document.createElement('option');
                        el.value = o.value;
                        el.textContent = o.text;
                        og.appendChild(el);
                    });
                    select.appendChild(og);
                };
                group(hubT('hub.mc.session.trainingGroup', 'Training'), training);
                subjects.forEach(g => group(g.label, g.items.sort((a, b) => a.week - b.week)));
                group(hubT('hub.mc.session.libraryGroupShort', 'Library'), library);
            }
            if (typeof pmSyncPrintButtons === 'function') pmSyncPrintButtons();
        }

        // The print kit's Information options in the view's words (decision
        // 24): "Role-divided" and "Shared" in the ordinary view, and research
        // mode's "Role-divided (asymmetric)" and "Shared (symmetric)". Run at
        // start-up and whenever the research-mode class changes on <body>.
        function pmApplyMechLabels() {
            const research = !!(document.body && document.body.classList.contains('mv-research-mode'));
            const text = {
                asym: research
                    ? hubT('hub.pm.mech.asym', 'Role-divided (asymmetric) — private evidence per role')
                    : hubT('hub.pm.mech.asymPlain', 'Role-divided — private evidence per role'),
                sym: research
                    ? hubT('hub.pm.mech.sym', 'Shared (symmetric) — same evidence for every role')
                    : hubT('hub.pm.mech.symPlain', 'Shared — same evidence for every role'),
            };
            document.querySelectorAll('#print-mech-select option[data-pm-mech]').forEach(o => {
                const t = text[o.getAttribute('data-pm-mech')];
                if (t && o.textContent !== t) o.textContent = t;
            });
        }
        window.pmApplyMechLabels = pmApplyMechLabels;
        document.addEventListener('DOMContentLoaded', () => {
            pmApplyMechLabels();
            try {
                new MutationObserver(pmApplyMechLabels).observe(document.body, { attributes: true, attributeFilter: ['class'] });
            } catch (e) { /* no observer: the start-up labels stay */ }
        });

        // The three print buttons show only once a scenario is chosen
        // Run on every change of the
        // scenario select and after the list is rebuilt.
        function pmSyncPrintButtons() {
            const select = document.getElementById('cards-scenario-select');
            const actions = document.getElementById('cards-print-actions');
            if (!actions) return;
            actions.style.display = (select && select.value) ? 'inline-flex' : 'none';
        }
        window.pmSyncPrintButtons = pmSyncPrintButtons;

        // Print the generated station case mats. They print through a
        // dedicated window (own @page size + the mat stylesheet); the
        // on-page preview is the same markup.
        // Which sheets belong to which print run.
        //
        // Taken from the kit's OWN assembly guide rather than invented here, so
        // the buttons and the cover page can never disagree:
        //   "Print ONCE per class (reusable): The ROLE DECK sheet."
        //   "[EVERY week] The WORD BANK for the week’s scenario … for each station:
        //    the case mat … the report sheet … the EVIDENCE SLIPS."
        //
        // The guide page itself goes with `once` and the full kit, but NOT with
        // the weekly run: the teacher laminated it on the first print, and
        // reprinting a full cover page every week is precisely the waste the
        // `week` row is about.
        // The word bank moved from `once` to `week`. It sat on the deck
        // sheet, which the guide says to laminate and reuse, but it carries
        // the SELECTED SCENARIO's vocabulary and the weeks teach almost
        // disjoint sets — so "reuse it every week" meant paper teams saw week
        // one's terms all study long.
        // The observer coding sheet (js/observer-codes.js) is weekly too: one
        // per team per station, filled in during the lesson by the teacher or
        // an observer — a teacher page, not handed out, so it sits at the end
        // of the stack and carries no SHEET n / N counter.
        // A station's check pages (one per role, the loupe's judgement on
        // paper) are `slips` sheets too (data-part="checks"): they go with
        // the slips, every week.
        const CM_SUBSETS = {
            all:  null,                                   // everything, unfiltered
            once: ['guide', 'deck'],
            week: ['mat', 'desk', 'report', 'wordbank', 'slips', 'observer']
        };

        function printPhysicalCards(subset) {
            const cardsOutput = document.getElementById('physical-cards-output');
            if (!cardsOutput || cardsOutput.querySelectorAll('.cm-sheet').length === 0) {
                mvAlert(hubT('hub.pm.print.generateFirst',
                    'Please generate the cards first before printing.'));
                return;
            }
            printCaseMatsWindow(cardsOutput, subset);
        }

        // ==========================================
        // STATION CASE MAT (control-condition print kit)
        // ==========================================
        // One station = one mat (the team sits around it) + a report side +
        // a print-once role deck with per-station evidence slips. The
        // field-by-field parity mapping is guarded by the case-mat e2e
        // spec. The case mat is the only control-condition print format (the
        // legacy multi-page packet was removed).

        // Dispatcher for the Generate button — the case mat prints as an A4 set
        // (A3 was dropped; teachers print in-house on A4).
        function generatePrintKit() {
            const mechSel = document.getElementById('print-mech-select');
            return generateCaseMats('a4',
                (mechSel && mechSel.value === 'SYMMETRIC') ? 'SYMMETRIC' : 'ASYMMETRIC');
        }
        window.generatePrintKit = generatePrintKit;

        // Bilingual chrome for the mat. Greek strings reviewed against the
        // register the scenario data uses (formal plural for the team).
        const CM_LABELS = {
            // ── Kit assembly guide + per-sheet ordering footer ──
            kitGuideTitle:  { en: 'HOW TO ASSEMBLE THE KIT — read me first', el: 'ΠΩΣ ΣΥΝΑΡΜΟΛΟΓΕΙΤΑΙ ΤΟ ΚΙΤ — διαβάστε πρώτα αυτό' },
            kitGuideIntro:  { en: 'Every sheet in the kit carries a "SHEET n / total" footer so the stack can always be re-sorted. Print order = use order.', el: 'Κάθε φύλλο του κιτ έχει υποσέλιδο «ΦΥΛΛΟ n / σύνολο», ώστε η στοίβα να ξαναμπαίνει πάντα στη σειρά. Σειρά εκτύπωσης = σειρά χρήσης.' },
            kitGuideOnceHdr:{ en: 'Print ONCE per class (reusable)', el: 'Εκτυπώνεται ΜΙΑ φορά ανά τάξη (επαναχρησιμοποιείται)' },
            kitGuideOnce:   { en: 'The ROLE DECK sheet. Cut the four role cards, laminate if you can, and reuse them every week. (The word bank used to be on the same sheet — it is a weekly page now, because each scenario teaches different terms.)', el: 'Το φύλλο ΚΑΡΤΕΣ ΡΟΛΩΝ. Κόψτε τις τέσσερις κάρτες ρόλων, πλαστικοποιήστε αν μπορείτε, και επαναχρησιμοποιήστε τις κάθε εβδομάδα. (Η τράπεζα λέξεων ήταν σε αυτό το φύλλο — τώρα είναι εβδομαδιαία σελίδα, γιατί κάθε σενάριο διδάσκει άλλους όρους.)' },
            kitGuideWeekHdr:{ en: 'Print for EVERY team, EVERY week', el: 'Εκτυπώνεται για ΚΑΘΕ ομάδα, ΚΑΘΕ εβδομάδα' },
            kitGuideWeek:   { en: 'The WORD BANK for the week’s scenario — cut it into four and tuck a quarter into each laminated role card; next week’s terms are different, so the page is reprinted. Then, for each station, in order: ① the case mat (stays on the table for the whole team) ② the report sheet (filled in at step ④ REPORT, handed in at the bell). After the stations come the EVIDENCE SLIPS — cut along the dashed lines: one slip per role per station. Each slip carries that role’s own tasks and their private evidence.', el: 'Η ΤΡΑΠΕΖΑ ΛΕΞΕΩΝ αυτού του σεναρίου — κόψτε τη στα τέσσερα και βάλτε ένα τέταρτο σε κάθε πλαστικοποιημένη κάρτα ρόλου· οι όροι της επόμενης εβδομάδας είναι άλλοι, γι’ αυτό η σελίδα ξανατυπώνεται. Έπειτα, για κάθε σταθμό, με αυτή τη σειρά: ① το πλάνο σταθμού (μένει στο τραπέζι για όλη την ομάδα) ② το φύλλο αναφοράς (συμπληρώνεται στο βήμα ④ ΑΝΑΦΟΡΑ, παραδίδεται στο κουδούνι). Μετά τους σταθμούς ακολουθούν τα ΔΕΛΤΙΑ ΣΤΟΙΧΕΙΩΝ — κόψτε στις διακεκομμένες: ένα δελτίο ανά ρόλο ανά σταθμό. Κάθε δελτίο έχει τις εργασίες του ρόλου και τα προσωπικά του στοιχεία.' },
            kitGuideWeekA3: { en: 'For each station: the combined case mat (stays on the table — it holds the scene, the evidence and all four role task-boxes) and the report sheet (filled in at step ④ REPORT, handed in at the bell). After the stations come the EVIDENCE SLIPS — cut along the dashed lines: one private evidence slip per role per station.', el: 'Για κάθε σταθμό: το συνδυασμένο πλάνο σταθμού (μένει στο τραπέζι — περιέχει τη σκηνή, τα στοιχεία και τα τέσσερα πλαίσια εργασιών ρόλων) και το φύλλο αναφοράς (συμπληρώνεται στο βήμα ④ ΑΝΑΦΟΡΑ, παραδίδεται στο κουδούνι). Μετά τους σταθμούς ακολουθούν τα ΔΕΛΤΙΑ ΣΤΟΙΧΕΙΩΝ — κόψτε στις διακεκομμένες: ένα προσωπικό δελτίο στοιχείων ανά ρόλο ανά σταθμό.' },
            kitGuideHandHdr:{ en: 'Who gets what', el: 'Ποιος παίρνει τι' },
            kitGuideHand:   { en: 'Each student: their role card + their word-bank quarter + their Station 1 slip tucked behind the card. When the team moves station, swap in the next station\'s slips. The mat and report sheet belong to the whole team.', el: 'Κάθε μαθητής: την κάρτα ρόλου του + το τέταρτο λεξιλογίου του + το δελτίο του Σταθμού 1 πίσω από την κάρτα. Όταν η ομάδα αλλάζει σταθμό, βάλτε τα δελτία του επόμενου σταθμού. Το πλάνο και το φύλλο αναφοράς ανήκουν σε όλη την ομάδα.' },
            // All four roles operate in every team, so a smaller team holds
            // two roles' cards and slips in one hand (TeamComposition.seatsFor).
            kitGuidePairs:  { en: 'Teams of 3: one student holds the Navigator AND Narrator cards and slips (a different student each week); the others hold the Recorder and the Critic. Teams of 2: one student holds Navigator + Narrator, the other Recorder + Critic. Every role card is used in every team.', el: 'Ομάδες των 3: ένας μαθητής κρατά τις κάρτες και τα δελτία του Πλοηγού ΚΑΙ του Αφηγητή (άλλος μαθητής κάθε εβδομάδα)· οι άλλοι κρατούν τον Καταγραφέα και τον Κριτικό. Ομάδες των 2: ο ένας κρατά Πλοηγό + Αφηγητή, ο άλλος Καταγραφέα + Κριτικό. Κάθε κάρτα ρόλου χρησιμοποιείται σε κάθε ομάδα.' },
            kitSheet:       { en: 'SHEET',  el: 'ΦΥΛΛΟ' },
            kitGuideTab:    { en: 'Assembly guide (teacher — do not hand out)', el: 'Οδηγός συναρμολόγησης (εκπαιδευτικός — δεν μοιράζεται)' },
            kitMat:         { en: 'Case mat — stays on the team table', el: 'Πλάνο σταθμού — μένει στο τραπέζι της ομάδας' },
            kitDesk:        { en: 'Case mat — evidence desk (stays on the table)', el: 'Πλάνο σταθμού — στοιχεία (μένει στο τραπέζι)' },
            kitQuads:       { en: 'Role tasks — place next to the mat', el: 'Εργασίες ρόλων — δίπλα στο πλάνο' },
            kitReport:      { en: 'Team report — write, sign, hand in', el: 'Αναφορά ομάδας — γράψτε, υπογράψτε, παραδώστε' },
            kitDeck:        { en: 'Role deck — print ONCE, laminate, reuse', el: 'Κάρτες ρόλων — εκτυπώνεται ΜΙΑ φορά, πλαστικοποιήστε' },
            kitWordBank:    { en: 'Word bank — the CURRENT week’s terms; cut into four and tuck into the role cards', el: 'Τράπεζα λέξεων — οι όροι ΑΥΤΗΣ της εβδομάδας· κόψτε στα τέσσερα και βάλτε τα στις κάρτες ρόλων' },
            kitSlips:       { en: 'Evidence slips — cut; one per role, tucked behind the role card', el: 'Δελτία στοιχείων — κόψτε· ένα ανά ρόλο, πίσω από την κάρτα ρόλου' },
            kitObserver:    { en: 'Observer coding sheet (teacher — do not hand out)', el: 'Φύλλο κωδικοποίησης παρατήρησης (εκπαιδευτικός — δεν μοιράζεται)' },
            kitGuideObsHdr: { en: 'Observer coding (teacher or observer)', el: 'Κωδικοποίηση παρατήρησης (εκπαιδευτικός ή παρατηρητής)' },
            kitGuideObs:    { en: 'The last pages are the OBSERVER CODING SHEETS: one per station for each team. Keep them; do not hand them out. During the station, tally what the team does in the boxes; after the lesson, count the words of the report and type every sheet into the hub (My Classes → Grading). Each code is the paper version of a measure the app logs for the AR classes.', el: 'Οι τελευταίες σελίδες είναι τα ΦΥΛΛΑ ΚΩΔΙΚΟΠΟΙΗΣΗΣ ΠΑΡΑΤΗΡΗΣΗΣ: ένα ανά σταθμό για κάθε ομάδα. Κρατήστε τα· δεν μοιράζονται. Στη διάρκεια του σταθμού, σημειώστε στα κουτιά τι κάνει η ομάδα· μετά το μάθημα, μετρήστε τις λέξεις της αναφοράς και περάστε κάθε φύλλο στον χώρο εκπαιδευτικού (Οι τάξεις μου → Βαθμολόγηση). Κάθε κωδικός είναι η έντυπη μορφή ενός μέτρου που η εφαρμογή καταγράφει για τις τάξεις AR.' },
            obsTitle:       { en: 'OBSERVER CODING SHEET', el: 'ΦΥΛΛΟ ΚΩΔΙΚΟΠΟΙΗΣΗΣ ΠΑΡΑΤΗΡΗΣΗΣ' },
            obsIntro:       { en: 'One sheet per team per station. Tally during the station; count the report\'s words after the lesson; then type the sheet into the hub (My Classes → Grading). Leave a box empty if you did not observe it — empty is “not coded”, not zero.', el: 'Ένα φύλλο ανά ομάδα ανά σταθμό. Σημειώστε στη διάρκεια του σταθμού· μετρήστε τις λέξεις της αναφοράς μετά το μάθημα· έπειτα περάστε το φύλλο στον χώρο εκπαιδευτικού (Οι τάξεις μου → Βαθμολόγηση). Αφήστε ένα κουτί κενό αν δεν το παρατηρήσατε — κενό σημαίνει «δεν κωδικοποιήθηκε», όχι μηδέν.' },
            obsCoder:       { en: 'Coded by: ☐ teacher ☐ observer', el: 'Κωδικοποίηση από: ☐ εκπαιδευτικό ☐ παρατηρητή' },
            obsYes:         { en: 'yes', el: 'ναι' },
            obsNo:          { en: 'no', el: 'όχι' },
            obsTotal:       { en: 'total', el: 'σύνολο' },
            obsCounterpart: { en: 'App counterpart', el: 'Αντίστοιχο στην εφαρμογή' },
            workOrder:   { en: 'WORK ORDER',          el: 'ΕΝΤΟΛΗ ΕΡΓΑΣΙΑΣ' },
            shiftFile:   { en: 'SHIFT HANDOVER FILE', el: 'ΦΑΚΕΛΟΣ ΠΑΡΑΔΟΣΗΣ ΒΑΡΔΙΑΣ' },
            caseFile:    { en: 'CASE FILE',           el: 'ΦΑΚΕΛΟΣ ΥΠΟΘΕΣΗΣ' },
            situation:   { en: 'SITUATION',           el: 'ΚΑΤΑΣΤΑΣΗ' },
            action:      { en: 'ACTION',              el: 'ΕΝΕΡΓΕΙΑ' },
            evidence:    { en: 'EVIDENCE ON THE DESK — log each item you check', el: 'ΣΤΟΙΧΕΙΑ ΣΤΟ ΓΡΑΦΕΙΟ — καταγράψτε κάθε στοιχείο που ελέγχετε' },
            logged:      { en: 'LOGGED',              el: 'ΚΑΤΑΓΡΑΦΗΚΕ' },
            allRoles:    { en: 'ALL ROLES',           el: 'ΟΛΟΙ ΟΙ ΡΟΛΟΙ' },
            only:        { en: 'ONLY',                el: 'ΜΟΝΟ' },
            seeSlip:     { en: 'Details on the role slip', el: 'Λεπτομέρειες στο δελτίο ρόλου' },
            myNotes:     { en: 'MY NOTES — write before you speak', el: 'ΟΙ ΣΗΜΕΙΩΣΕΙΣ ΜΟΥ — γράψτε πριν μιλήσετε' },
            yourSlip:    { en: 'YOUR EVIDENCE → your slip, on your role card', el: 'ΤΑ ΣΤΟΙΧΕΙΑ ΣΑΣ → στο δελτίο σας, στην κάρτα ρόλου' },
            yourTasks:   { en: 'YOUR TASKS', el: 'ΟΙ ΕΡΓΑΣΙΕΣ ΣΟΥ' },
            step1: { en: 'CHECK',   el: 'ΕΛΕΓΧΟΣ' },   step1d: { en: 'Each role reads their slip + the desk. Notes in YOUR zone.', el: 'Κάθε ρόλος διαβάζει το δελτίο του + το γραφείο. Σημειώσεις στη ζώνη ΣΑΣ.' },
            step2: { en: 'SHARE',   el: 'ΜΟΙΡΑΣΜΑ' },  step2d: { en: 'Navigator runs the round. One speaks, all listen.', el: 'Ο Πλοηγός συντονίζει τον κύκλο. Ένας μιλά, όλοι ακούν.' },
            step3: { en: 'CONNECT', el: 'ΣΥΝΔΕΣΗ' },   step3d: { en: 'Critic challenges gaps. Tick every LOGGED box you covered.', el: 'Ο Κριτικός εντοπίζει κενά. Τσεκάρετε κάθε πλαίσιο ΚΑΤΑΓΡΑΦΗΚΕ.' },
            step4: { en: 'REPORT',  el: 'ΑΝΑΦΟΡΑ' },   step4d: { en: 'Flip the sheet. Recorder writes, team dictates, all sign.', el: 'Γυρίστε το φύλλο. Ο Καταγραφέας γράφει, η ομάδα υπαγορεύει, όλοι υπογράφουν.' },
            yourTask:    { en: 'YOUR TASK', el: 'Η ΕΡΓΑΣΙΑ ΣΑΣ' },
            beforeWrite: { en: 'BEFORE YOU WRITE', el: 'ΠΡΙΝ ΓΡΑΨΕΤΕ' },
            starters:    { en: 'SENTENCE STARTERS', el: 'ΓΙΑ ΝΑ ΞΕΚΙΝΗΣΕΤΕ' },
            quality:     { en: 'QUALITY CHECK — Critic reads aloud before signing', el: 'ΕΛΕΓΧΟΣ ΠΟΙΟΤΗΤΑΣ — ο Κριτικός διαβάζει δυνατά πριν τις υπογραφές' },
            q1: { en: 'Every LOGGED box on the mat ticked?', el: 'Όλα τα πλαίσια ΚΑΤΑΓΡΑΦΗΚΕ τσεκαρισμένα;' },
            q2: { en: "Every role's key detail appears in the report?", el: 'Η βασική λεπτομέρεια κάθε ρόλου υπάρχει στην αναφορά;' },
            q3: { en: 'Could someone act on the report without asking questions?', el: 'Θα μπορούσε κάποιος να ενεργήσει χωρίς επιπλέον ερωτήσεις;' },
            rules:       { en: 'STATION RULES', el: 'ΚΑΝΟΝΕΣ ΣΤΑΘΜΟΥ' },
            ruleTime:    { en: 'min per station', el: 'λεπτά σε αυτόν τον σταθμό' },
            ruleSign:    { en: 'everyone signs', el: 'όλοι υπογράφουν' },
            ruleHand:    { en: 'Hand the file to your teacher at the bell', el: 'Παραδώστε τον φάκελο στον/στην εκπαιδευτικό στο κουδούνι' },
            deckTitle:   { en: 'ROLE DECK — print once per class, laminate, reuse every week', el: 'ΚΑΡΤΕΣ ΡΟΛΩΝ — εκτυπώστε μία φορά ανά τάξη, πλαστικοποιήστε, επαναχρησιμοποιήστε κάθε εβδομάδα' },
            deckNote:    { en: 'Each student keeps their role card for the session. The week’s evidence slip tucks behind the card: possession of the slip IS the information asymmetry.', el: 'Κάθε μαθητής/τρια κρατά την κάρτα ρόλου του/της στη συνεδρία. Το δελτίο στοιχείων της εβδομάδας μπαίνει πίσω από την κάρτα: η κατοχή του δελτίου ΕΙΝΑΙ η ασυμμετρία πληροφορίας.' },
            tuck:        { en: 'TUCK THE WEEK’S SLIP HERE', el: 'ΤΟΠΟΘΕΤΗΣΤΕ ΕΔΩ ΤΟ ΔΕΛΤΙΟ ΤΗΣ ΕΒΔΟΜΑΔΑΣ' },
            slipsTitle:  { en: 'EVIDENCE SLIPS', el: 'ΔΕΛΤΙΑ ΣΤΟΙΧΕΙΩΝ' },
            slipsCut:    { en: 'cut the dashed lines — one slip per role, your eyes only', el: 'κόψτε τις διακεκομμένες γραμμές — ένα δελτίο ανά ρόλο, μόνο για τα μάτια σας' },
            keyDetail:   { en: 'KEY DETAIL', el: 'ΒΑΣΙΚΟ ΣΤΟΙΧΕΙΟ' },
            sceneOnlyYou:{ en: 'Scene points only YOUR role checks', el: 'Σημεία σκηνής που ελέγχει ΜΟΝΟ ο ρόλος σας' },
            // ── The SYMMETRIC twins ──────────────────────────────────────
            // The kit above is written throughout for the asymmetric arm —
            // "your eyes only", "possession of the slip IS the information
            // asymmetry", "only YOUR role checks". Printing that wording over
            // symmetric contents would contradict the sheet the student is
            // holding, so the symmetric kit gets its own strings rather than
            // silently reusing the asymmetric ones.
            symSlipsCut:  { en: 'cut the dashed lines — one card per role; every card carries the same evidence', el: 'κόψτε τις διακεκομμένες γραμμές — μία κάρτα ανά ρόλο· κάθε κάρτα έχει τα ίδια στοιχεία' },
            symSceneAll:  { en: 'Scene points — shared by the whole team', el: 'Σημεία σκηνής — τα έχει όλη η ομάδα' },
            symDeckNote:  { en: 'Each student keeps their role card for the session. The week’s card tucks behind it: every role holds the SAME evidence, so the work is in organising it together, not in trading it.', el: 'Κάθε μαθητής/τρια κρατά την κάρτα ρόλου του/της στη συνεδρία. Η κάρτα της εβδομάδας μπαίνει πίσω της: κάθε ρόλος έχει ΤΑ ΙΔΙΑ στοιχεία, οπότε η δουλειά είναι να τα οργανώσετε μαζί, όχι να τα ανταλλάξετε.' },
            symYourSlip:  { en: 'THE TEAM’S EVIDENCE → on your card, and on everyone else’s', el: 'ΤΑ ΣΤΟΙΧΕΙΑ ΤΗΣ ΟΜΑΔΑΣ → στην κάρτα σας, και σε όλων των άλλων' },
            symSlipsTitle:{ en: 'EVIDENCE CARDS', el: 'ΚΑΡΤΕΣ ΣΤΟΙΧΕΙΩΝ' },
            symKitSlips:  { en: 'Evidence cards — cut; one per role, identical contents', el: 'Κάρτες στοιχείων — κόψτε· μία ανά ρόλο, ίδιο περιεχόμενο' },
            symKitGuideWeek: { en: 'For each station, in order: ① the case mat (stays on the table for the whole team) ② the report sheet (filled in at step ④ REPORT, handed in at the bell). After the stations come the EVIDENCE CARDS — cut along the dashed lines: one card per role per station. Each card carries the SAME evidence as every other card, and every role’s tasks with its own marked.', el: 'Για κάθε σταθμό, με αυτή τη σειρά: ① το πλάνο σταθμού (μένει στο τραπέζι για όλη την ομάδα) ② το φύλλο αναφοράς (συμπληρώνεται στο βήμα ④ ΑΝΑΦΟΡΑ, παραδίδεται στο κουδούνι). Μετά τους σταθμούς ακολουθούν οι ΚΑΡΤΕΣ ΣΤΟΙΧΕΙΩΝ — κόψτε στις διακεκομμένες: μία κάρτα ανά ρόλο ανά σταθμό. Κάθε κάρτα έχει ΤΑ ΙΔΙΑ στοιχεία με όλες τις άλλες και τις εργασίες όλων των ρόλων, με σημειωμένες τις εργασίες του δικού της ρόλου.' },
            symKitGuideWeekA3: { en: 'For each station: the combined case mat (stays on the table — it holds the scene, the evidence and all four role task-boxes) and the report sheet (filled in at step ④ REPORT, handed in at the bell). After the stations come the EVIDENCE CARDS — cut along the dashed lines: one card per role per station, all carrying the same evidence.', el: 'Για κάθε σταθμό: το συνδυασμένο πλάνο σταθμού (μένει στο τραπέζι — περιέχει τη σκηνή, τα στοιχεία και τα τέσσερα πλαίσια εργασιών ρόλων) και το φύλλο αναφοράς (συμπληρώνεται στο βήμα ④ ΑΝΑΦΟΡΑ, παραδίδεται στο κουδούνι). Μετά τους σταθμούς ακολουθούν οι ΚΑΡΤΕΣ ΣΤΟΙΧΕΙΩΝ — κόψτε στις διακεκομμένες: μία κάρτα ανά ρόλο ανά σταθμό, όλες με τα ίδια στοιχεία.' },
            symKitGuideHand: { en: 'Each student: their role card + their word-bank quarter + their Station 1 evidence card tucked behind the card. When the team moves station, swap in the next station\'s cards. The mat and report sheet belong to the whole team.', el: 'Κάθε μαθητής/τρια: την κάρτα ρόλου του/της + το τέταρτο λεξιλογίου + την κάρτα στοιχείων του Σταθμού 1 πίσω από την κάρτα ρόλου. Όταν η ομάδα αλλάζει σταθμό, βάλτε τις κάρτες του επόμενου σταθμού. Το πλάνο και το φύλλο αναφοράς ανήκουν σε όλη την ομάδα.' },
            wordBank:    { en: 'WORD BANK — cut into four, each role keeps their quarter with the role card', el: 'ΤΡΑΠΕΖΑ ΛΕΞΕΩΝ — κόψτε στα τέσσερα, κάθε ρόλος κρατά το τέταρτό του με την κάρτα ρόλου' },
            // The bank is the current WEEK's terms, not a permanent set. Each
            // scenario teaches a different vocabulary (week 1's words cover at
            // most one of any other week's), so a bank kept from an earlier
            // week is the wrong one.
            wordBankNote:{ en: 'Terms for the CURRENT scenario only — the next week teaches different ones, so print the sheet fresh each week. The role cards themselves are the reusable part.', el: 'Αυτοί είναι οι όροι ΑΥΤΟΥ του σεναρίου — η επόμενη εβδομάδα διδάσκει άλλους, γι’ αυτό εκτυπώστε αυτό το φύλλο κάθε εβδομάδα. Οι κάρτες ρόλων είναι το επαναχρησιμοποιήσιμο μέρος.' },
            station:     { en: 'STATION', el: 'ΣΤΑΘΜΟΣ' },
            week:        { en: 'WEEK', el: 'ΕΒΔΟΜΑΔΑ' },
            library:     { en: 'LIBRARY', el: 'ΒΙΒΛΙΟΘΗΚΗ' },
            team:        { en: 'TEAM', el: 'ΟΜΑΔΑ' },
            date:        { en: 'DATE', el: 'ΗΜΕΡΟΜΗΝΙΑ' },
            min:         { en: 'MIN', el: 'ΛΕΠΤΑ' },
            decision:    { en: 'DECISION POINT', el: 'ΣΗΜΕΙΟ ΑΠΟΦΑΣΗΣ' },
            decideCue:   { en: 'Discuss the evidence and circle your team’s choice:', el: 'Συζητήστε τα στοιχεία και κυκλώστε την επιλογή της ομάδας σας:' },
            missionNav:  { en: 'You steer the team. You open the sharing round, keep the time, and make sure every role gets heard before the report is written.', el: 'Κατευθύνετε την ομάδα. Ανοίγετε τον κύκλο μοιράσματος, κρατάτε τον χρόνο και φροντίζετε να ακουστεί κάθε ρόλος πριν γραφτεί η αναφορά.' },
            missionNarr: { en: 'You give voice to the evidence. You read your slip carefully and retell it so the whole team understands what it means.', el: 'Δίνετε φωνή στα στοιχεία. Διαβάζετε προσεκτικά το δελτίο σας και το αφηγείστε ώστε όλη η ομάδα να καταλάβει τι σημαίνει.' },
            missionRec:  { en: 'You hold the pen. You capture what each member shares and write the team’s report — the team dictates, you verify.', el: 'Κρατάτε το στυλό. Καταγράφετε ό,τι μοιράζεται κάθε μέλος και γράφετε την αναφορά — η ομάδα υπαγορεύει, εσείς επαληθεύετε.' },
            missionCrit: { en: 'You stress-test the story. You hunt for gaps and contradictions and refuse to sign until every key detail is in the report.', el: 'Δοκιμάζετε την ιστορία. Ψάχνετε κενά και αντιφάσεις και δεν υπογράφετε μέχρι κάθε βασική λεπτομέρεια να μπει στην αναφορά.' },
            // ── The slip's text, from js/brief-model.js as the AR card draws it ──
            // The symmetric card carries the team brief: every role's piece
            // and every role's tasks, the holder's own marked.
            allJobs:     { en: 'EVERYONE’S TASKS', el: 'ΟΙ ΕΡΓΑΣΙΕΣ ΟΛΩΝ' },
            yourRole:    { en: 'YOUR ROLE', el: 'Ο ΡΟΛΟΣ ΣΟΥ' },
            // ── The check pages: the loupe's judgement (js/clue-judgement.js) ──
            // Student-facing, so the Greek speaks in the singular, as the AR
            // card it mirrors does. True in both arms, so no symmetric twins.
            // In a Greek kit these frame English words: what a student copies
            // into the report stays English (the owner's decision).
            checksTitle: { en: 'CHECK PAGES', el: 'ΣΕΛΙΔΕΣ ΕΛΕΓΧΟΥ' },
            checksCut:   { en: 'one page per role, handed out whole', el: 'μία σελίδα για κάθε ρόλο, δίνεται ολόκληρη' },
            checksCutA3: { en: 'cut down the middle — one page per role', el: 'κόψτε στη μέση — μία σελίδα για κάθε ρόλο' },
            kitChecks:   { en: 'Check page — one per role; the answer strip folds back', el: 'Σελίδα ελέγχου — μία ανά ρόλο· η λωρίδα απαντήσεων διπλώνει προς τα πίσω' },
            clueHead:    { en: 'YOUR CHECKS — tick one answer, then fill the gap', el: 'ΟΙ ΕΛΕΓΧΟΙ ΣΟΥ — βάλε ✓ σε μία απάντηση και μετά συμπλήρωσε το κενό' },
            seeNow:      { en: 'You see', el: 'Βλέπεις' },
            seeExp:      { en: 'Expected', el: 'Κανονικά' },
            clozeMeans:  { en: 'Choose the word that means:', el: 'Διάλεξε τη λέξη που σημαίνει:' },
            clozeCircle: { en: 'Circle one:', el: 'Κύκλωσε μία:' },
            // Capitals as written: CSS uppercase would keep the Greek tonos in
            // the print window, which sets no language.
            foldHere:    { en: 'FOLD BACK HERE — DO NOT CUT', el: 'ΔΙΠΛΩΣΕ ΕΔΩ ΠΡΟΣ ΤΑ ΠΙΣΩ — ΜΗΝ ΤΟ ΚΟΨΕΙΣ' },
            checkHead:   { en: 'Tick first. Then fold back and check.', el: 'Πρώτα απάντησε. Μετά δίπλωσε προς τα πίσω και έλεγξε.' },
            kitGuideCheck: { en: 'After each station’s slips come its CHECK PAGES: one page per role, handed out with the role’s slip. The answers are on a strip printed upside down below the dotted line. The strip stays on: students answer first, then fold it back and check.', el: 'Μετά τα δελτία κάθε σταθμού ακολουθούν οι ΣΕΛΙΔΕΣ ΕΛΕΓΧΟΥ: μία σελίδα για κάθε ρόλο, που δίνεται μαζί με το δελτίο του ρόλου. Οι απαντήσεις είναι σε μια λωρίδα τυπωμένη ανάποδα, κάτω από τη διάστικτη γραμμή. Η λωρίδα δεν κόβεται: οι μαθητές απαντούν πρώτα και μετά τη διπλώνουν προς τα πίσω για να ελέγξουν τις απαντήσεις τους.' },
            // A kit file that would not load (js/brief-model.js): no kit
            // rather than slips with nothing on them.
            kitLoadFailed: { en: 'The kit could not load all of its files. Check the connection and try again.', el: 'Το κιτ δεν φόρτωσε όλα τα αρχεία του. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.' }
        };

        const CM_ROLE_META = {
            navigator: { label: { en: 'Navigator', el: 'Πλοηγός' },     icon: '\u{1F9ED}', color: '#1F7A4D', mission: 'missionNav' },
            narrator:  { label: { en: 'Narrator',  el: 'Αφηγητής' },    icon: '\u{1F3A4}', color: '#A05F12', mission: 'missionNarr' },
            recorder:  { label: { en: 'Recorder',  el: 'Καταγραφέας' }, icon: '\u{1F4DD}', color: '#0D5DC1', mission: 'missionRec' },
            critic:    { label: { en: 'Critic',    el: 'Κριτικός' },    icon: '\u{1F50D}', color: '#B3261E', mission: 'missionCrit' }
        };
        const CM_ROLE_ORDER = ['navigator', 'narrator', 'recorder', 'critic'];

        // Shared screen+print stylesheet for the mat sheets. Sizes are in mm
        // so the print output is deterministic; the on-screen preview shows
        // the same sheets scaled by the container.
        const CM_CSS = `
            /* The on-screen preview container is a grid for the classic
               cards — mat sheets stack vertically instead. */
            #physical-cards-output.cm-a4, #physical-cards-output.cm-a3 { display: block; }
            .cm-sheet { background: #fdfcf8; color: #18222e; font-family: "Segoe UI", Roboto, Arial, sans-serif;
                        page-break-after: always; break-after: page; border: 1px solid #d8d2c0; margin: 0 auto 14px;
                        position: relative; overflow: hidden; display: flex; flex-direction: column; }
            .cm-sheet .cm-protocol { margin-top: auto; }
            /* min-height < printable area (A4 @8mm margin ≈ 281mm tall) so a
               nominally one-page sheet never spills a few mm onto a second
               page. Print CSS resets min-height to 0 anyway; this governs the
               on-screen preview. */
            .cm-a4 .cm-sheet { width: 200mm; min-height: 272mm; padding: 7mm; }
            .cm-a3 .cm-sheet { width: 404mm; min-height: 270mm; padding: 8mm; }
            .cm-filebar { display: flex; align-items: center; gap: 12px; border-bottom: 2.2px solid #18222e; padding-bottom: 4px; margin-bottom: 5mm; flex-wrap: wrap; }
            .cm-filebar .cm-tab { background: #18222e; color: #fff; padding: 5px 14px 4px; font-weight: 800; letter-spacing: .12em; font-size: 11.5px; }
            .cm-filebar .cm-meta { flex: 1; display: flex; gap: 14px; align-items: center; font-size: 10.5px; flex-wrap: wrap; }
            .cm-filebar b { font-size: 12px; }
            .cm-blank { border-bottom: 1.3px solid #18222e; min-width: 34mm; display: inline-block; }
            .cm-stamp { border: 2.4px solid #b3261e; color: #b3261e; font-weight: 900; letter-spacing: .08em;
                        padding: 2px 8px; transform: rotate(-4deg); font-size: 10.5px; border-radius: 3px; }
            .cm-brief { font-size: 12px; line-height: 1.5; border-left: 4px solid #0d5dc1; padding: 4px 9px; background: #f1f4f8; margin-bottom: 4mm; }
            .cm-h2 { font-size: 12.5px; letter-spacing: .12em; margin: 0 0 2.5mm; display: flex; align-items: center; gap: 8px; font-weight: 800;
                     break-after: avoid; page-break-after: avoid; break-inside: avoid; }
            .cm-h2::after { content: ""; flex: 1; border-top: 1.5px solid #18222e; }
            /* Keep a grid glued to the heading that introduces it — defence in
               depth against an orphaned heading even when sheets are split. */
            .cm-slips-grid, .cm-deck-grid, .cm-wb-grid { break-before: avoid; page-break-before: avoid; }
            /* Scenes are vector SVG, so scaling never pixelates. The sheet is a
               flex column, so an auto side-margin would shrink the figure to its
               intrinsic size and centre it — width:100% (not just max-width)
               forces it to span the FULL sheet content width (A4 ≈ 186mm; A3
               desk column its own width). height:auto keeps aspect ratio. */
            .cm-scene { position: relative; width: 100%; margin: 0 0 4mm; }
            .cm-scene img { width: 100%; height: auto; display: block; border: 1.5px solid #18222e; border-radius: 4px; }
            .cm-scene-dot { position: absolute; transform: translate(-50%, -50%); width: 7mm; height: 7mm; border-radius: 50%;
                            background: #0d5dc1; color: #fff; border: 2px solid #fff; font-weight: 800; font-size: 10.5px;
                            display: flex; align-items: center; justify-content: center; box-shadow: 0 1px 3px rgba(0,0,0,.4); }
            /* The evidence list grows to fill the sheet between the header
               and the CHECK→SHARE→CONNECT→REPORT strip, and the boxes share
               the surplus height evenly — no dead gap above the strip on a
               short station. When content already fills the page the boxes
               keep their intrinsic height (flex only distributes surplus). */
            .cm-ev-list { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 5mm; margin-bottom: 5mm; }
            .cm-ev { display: flex; gap: 8px; border: 1.4px solid #18222e; border-radius: 6px; padding: 7px 10px; margin-bottom: 0; flex: 1 1 auto;
                     background: #fff; box-shadow: 2px 2px 0 #d8d2c0; position: relative; page-break-inside: avoid; break-inside: avoid; }
            .cm-ev .cm-n { flex: 0 0 auto; width: 6.5mm; height: 6.5mm; border-radius: 50%; background: #0d5dc1; color: #fff;
                           font-weight: 800; font-size: 11px; display: flex; align-items: center; justify-content: center; margin-top: 1px; }
            .cm-ev .cm-t { flex: 1; min-width: 0; display: flex; flex-direction: column; }
            .cm-ev .cm-t .cm-vchip { align-self: flex-start; }
            /* Ruled writing zone inside each evidence box — soaks up the
               box's grown height so the space is usable for observations,
               not blank (same rule pattern as .cm-notes). */
            .cm-ev-notes { flex: 1; min-height: 6mm; margin-top: 2mm;
                           background: repeating-linear-gradient(transparent, transparent 6.8mm, #ddd6c4 6.8mm, #ddd6c4 calc(6.8mm + 1px)); }
            .cm-ev .cm-t b { font-size: 12.5px; }
            .cm-ev .cm-t p { font-size: 11px; line-height: 1.4; margin: 1.5px 0 0; }
            .cm-gate { position: absolute; top: -3.2mm; right: 8px; font-size: 9.5px; font-weight: 800; letter-spacing: .05em;
                       background: #fdfcf8; border: 1.2px solid #18222e; border-radius: 8px; padding: 1px 7px; }
            .cm-log { flex: 0 0 auto; align-self: center; text-align: center; font-size: 9px; font-weight: 800; color: #555; }
            .cm-log-box { width: 7.5mm; height: 7.5mm; border: 1.7px solid #18222e; border-radius: 3px; margin: 0 auto 1px; background: #fff; }
            .cm-vchip { display: inline-block; font-size: 10px; background: #eee8d8; border: 1px solid #c9c2b2; border-radius: 8px;
                        padding: 1px 6px; margin: 2px 4px 0 0; line-height: 1.35; }
            .cm-vchip b { color: #5c4a12; }
            .cm-protocol { border-top: 1.6px solid #18222e; padding-top: 3mm; margin-top: 2mm; display: flex; gap: 5px; align-items: stretch; }
            .cm-protocol .cm-step { flex: 1; border: 1.3px solid #18222e; border-radius: 6px; padding: 3px 6px; font-size: 10.5px; line-height: 1.35; background: #fff; }
            .cm-protocol .cm-step b { font-size: 11px; display: block; }
            .cm-protocol .cm-arr { align-self: center; font-size: 13px; font-weight: 900; }
            .cm-quads { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; flex: 1; grid-auto-rows: 1fr; }
            /* The mat grid grows to fill its sheet so the desk column and the
               role quadrants share the full A3 height (no dead bottom half);
               single-column quad stacks split their column's height evenly
               and the MY NOTES zones absorb the extra room. */
            .cm-a3-mat { display: grid; grid-template-columns: 84mm 1fr 84mm; gap: 6mm; flex: 1 1 auto; min-height: 0; }
            .cm-a3-mat .cm-quads { grid-template-columns: 1fr; }
            /* The A3 mat's middle column reuses the desk markup — make it a
               flex column so the evidence list distributes height there too. */
            .cm-desk-col { display: flex; flex-direction: column; min-height: 0; }
            .cm-quad { border: 1.4px solid #c9c2b2; border-radius: 7px; padding: 4mm; display: flex; flex-direction: column;
                       min-height: 0; page-break-inside: avoid; break-inside: avoid; background: #fff; }
            .cm-quad h3 { font-size: 14px; letter-spacing: .06em; margin: 0 0 2px; display: flex; align-items: center; gap: 6px; }
            .cm-quad .cm-roledot { width: 13px; height: 13px; border-radius: 4px; display: inline-block; }
            .cm-quad ol { font-size: 11.5px; line-height: 1.45; margin: 2px 0 4px; padding-left: 14px; }
            .cm-slipline { font-size: 10px; border: 1.2px dashed #18222e; border-radius: 4px; padding: 2.5px 6px; font-weight: 700; }
            .cm-notes { flex: 1; margin-top: 4px; border: 1.3px solid #c9c2b2; border-radius: 5px; position: relative; min-height: 22mm;
                        background: repeating-linear-gradient(transparent, transparent 6.8mm, #ddd6c4 6.8mm, #ddd6c4 calc(6.8mm + 1px)); }
            .cm-notes::before { content: attr(data-label); position: absolute; top: -7px; left: 7px; background: #fff;
                                font-size: 7.6px; letter-spacing: .1em; color: #8a8470; padding: 0 4px; font-weight: 700; }
            .cm-task { font-size: 12px; line-height: 1.5; border-left: 4px solid #a05f12; background: #faf4e8; padding: 4px 9px; margin-bottom: 4mm; }
            .cm-report-grid { display: grid; grid-template-columns: 1fr 52mm; gap: 6mm; }
            .cm-a3 .cm-report-grid { grid-template-columns: 1fr 64mm; }
            .cm-tpl { font-size: 11.5px; line-height: 1.9; white-space: pre-line; }
            .cm-tpl .cm-tpl-block { page-break-inside: avoid; break-inside: avoid; margin-bottom: 2.5mm; }
            .cm-fill { display: inline-block; min-width: 52mm; border-bottom: 1.2px solid #b9b2a0; height: 1em; vertical-align: bottom; }
            .cm-line { border-bottom: 1.2px solid #b9b2a0; height: 8mm; }
            .cm-panel { border: 1.4px solid #18222e; border-radius: 7px; padding: 4px 8px 6px; background: #fff; margin-bottom: 4mm; page-break-inside: avoid; break-inside: avoid; }
            .cm-panel h4 { font-size: 10.5px; letter-spacing: .11em; margin: 2px 0 3px; }
            .cm-panel ul { font-size: 10.5px; line-height: 1.5; margin: 0; padding-left: 13px; }
            .cm-signrow { display: flex; gap: 5mm; margin-top: 5mm; }
            .cm-sig { flex: 1; text-align: center; font-size: 9.5px; font-weight: 700; letter-spacing: .06em; color: #666; }
            .cm-sig .cm-sigline { border-bottom: 1.3px solid #18222e; height: 8mm; margin-bottom: 2px; }
            .cm-decision { border: 1.4px solid #a05f12; border-radius: 7px; padding: 4px 9px 6px; margin: 0 0 4mm; background: #fffbf2; page-break-inside: avoid; break-inside: avoid; }
            .cm-decision h4 { font-size: 9.4px; letter-spacing: .1em; color: #a05f12; margin: 2px 0 3px; }
            .cm-decision p { font-size: 10px; line-height: 1.45; margin: 0 0 2px; }
            .cm-decision ol { list-style: none; font-size: 10px; line-height: 1.55; margin: 0; padding: 0; }
            .cm-decision .cm-opt { display: inline-flex; width: 5.5mm; height: 5.5mm; border: 1.4px solid #18222e; border-radius: 50%;
                                   align-items: center; justify-content: center; font-weight: 800; font-size: 9px; margin-right: 6px; }
            /* Deck + word-bank grids size to content (no full-page stretch)
               so both fit on ONE shared sheet instead of a page each. */
            .cm-deck-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; margin-bottom: 6mm; }
            .cm-rcard { border: 1.7px solid #18222e; border-radius: 8px; overflow: hidden; min-height: 44mm; display: flex; flex-direction: column; background: #fff; page-break-inside: avoid; break-inside: avoid; }
            .cm-rcard .cm-rhead { color: #fff; font-weight: 900; letter-spacing: .1em; font-size: 12.5px; padding: 3px 9px; display: flex; justify-content: space-between; }
            .cm-rcard .cm-rbody { font-size: 11px; line-height: 1.45; padding: 4px 9px 6px; }
            .cm-rcard .cm-pocket { margin-top: auto; border-top: 1.4px dashed #18222e; font-size: 8px; font-weight: 800; letter-spacing: .06em; padding: 2.5px 9px 4px; color: #555; background: #f4f1e8; }
            .cm-slips-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; margin-bottom: 6mm; flex: 1; grid-auto-rows: 1fr; }
            .cm-slip { border: 1.4px dashed #18222e; border-radius: 5px; padding: 3.5mm 4mm; background: #fffdf4; page-break-inside: avoid; break-inside: avoid; }
            .cm-slip .cm-sh { display: flex; justify-content: space-between; align-items: center; font-weight: 900; font-size: 11px; letter-spacing: .08em; margin-bottom: 2px; }
            .cm-slip p { font-size: 11px; line-height: 1.45; margin: 0 0 2px; }
            .cm-slip .cm-kd { font-size: 10.5px; background: #fff3cd; border: 1px solid #e3cf8f; border-radius: 4px; padding: 2.5px 6px; margin-top: 2px; }
            .cm-slip-tasks { margin: 0 0 3px; }
            .cm-slip-tasks > b { font-size: 9.5px; letter-spacing: .06em; color: #3E4A57; }
            .cm-slip-tasks ol { margin: 1px 0 2px 15px; padding: 0; font-size: 10.5px; line-height: 1.4; }
            /* The slip's text (js/brief-model.js, as the AR card draws it). */
            .cm-slip .cm-sl-when, .cm-slip .cm-sl-who { font-size: 10.5px; margin: 0 0 2px; }
            .cm-sl-clock { font-weight: 700; color: #3E4A57; }
            .cm-slip .cm-sl-lead { font-weight: 700; margin: 2px 0 0; }
            .cm-slip .cm-sl-clue { margin: 1px 0 2px 15px; padding: 0; font-size: 10.5px; line-height: 1.4; }
            .cm-sl-piece + .cm-sl-piece { border-top: 1px solid #e3dccb; padding-top: 1.5mm; margin-top: 1.5mm; }
            .cm-slip .cm-sl-role { font-size: 10px; letter-spacing: .06em; margin: 0 0 1px; }
            .cm-sl-jobs { list-style: none; margin: 1px 0 2px; padding: 0; font-size: 10.5px; line-height: 1.4; }
            .cm-sl-jobs li { margin: 0 0 2px; }
            .cm-sl-jobs li.is-mine { border-left: 3px solid #18222e; padding-left: 5px; }
            .cm-sl-jobs b { font-size: 9.5px; letter-spacing: .05em; display: block; }
            .cm-slip .cm-sl-job { font-size: 10.5px; }
            /* A symmetric card is the team brief: every role's piece and
               every role's tasks. Measured with the shortened pre-scene texts
               it needs 160-210 mm of a full A4 width, more than a quarter or a
               half page, so it takes a whole A4 page (two per A3 sheet). */
            .cm-slips-grid.cm-slips-full { grid-template-rows: 1fr; }
            .cm-a4 .cm-slips-grid.cm-slips-full { grid-template-columns: 1fr; }
            /* The check page (js/clue-judgement.js): one per role at each
               station, a whole A4 page (two per A3 sheet). It carries every
               clue the role sees, which takes up to a page for the five clues
               of a symmetric station, more in Greek, so the evidence slips
               keep four to a sheet. The count is set by the roles, not by the
               length of the text, so a station prints the same sheets whatever
               its prose says. On A4 the page is handed out whole, so its edge
               is a plain line, not a dashed cut line. */
            .cm-checks-grid { display: grid; grid-template-columns: 1fr; grid-template-rows: 1fr; gap: 4mm; flex: 1; margin-bottom: 6mm;
                              break-before: avoid; page-break-before: avoid; }
            .cm-a3 .cm-checks-grid { grid-template-columns: 1fr 1fr; }
            .cm-checkpage { border: 1.4px dashed #18222e; border-radius: 5px; padding: 3.5mm 4mm; background: #fffdf4; display: flex; flex-direction: column;
                            page-break-inside: avoid; break-inside: avoid; }
            .cm-a4 .cm-checkpage { border-style: solid; }
            .cm-checkpage .cm-ch { display: flex; justify-content: space-between; align-items: center; font-weight: 900; font-size: 11px; letter-spacing: .08em; margin-bottom: 2px; }
            .cm-clues-h { font-size: 9.5px; font-weight: 800; letter-spacing: .06em; color: #3E4A57; margin: 3px 0 1px; }
            .cm-clues { display: grid; grid-template-columns: 1fr 1fr; gap: 1mm 5mm; margin-bottom: 2mm; }
            .cm-clue { border-top: 1px solid #d8d2c0; padding-top: 1mm; break-inside: avoid; page-break-inside: avoid; }
            .cm-clue p { font-size: 9.5px; line-height: 1.32; margin: 0 0 .8px; text-align: left; }
            .cm-clue .cm-vchip { font-size: 9px; margin: 0; line-height: 1.25; }
            .cm-clue .cm-clue-see { color: #3E4A57; }
            .cm-clue .cm-clue-means { color: #3E4A57; }
            .cm-tick { display: inline-block; width: 3.2mm; height: 3.2mm; border: 1.3px solid #18222e; border-radius: .7mm;
                       vertical-align: -.6mm; margin: 0 1.1mm 0 2.2mm; background: #fff; }
            .cm-gap { display: inline-block; min-width: 20mm; border-bottom: 1.2px solid #18222e; height: 1em; vertical-align: bottom; }
            .cm-word { display: inline-block; border: 1px solid #b9b2a0; border-radius: 8px; padding: 0 5px; margin-left: 3px; background: #fff; line-height: 1.25; }
            .cm-optw { white-space: nowrap; }
            /* The fold line: dotted, and labelled, because the cut lines are
               dashed and the strip must stay on. */
            .cm-fold { margin-top: auto; border-top: 1.3px dotted #18222e; position: relative; min-height: 2mm; }
            .cm-fold span { position: absolute; top: -1.9mm; left: 50%; transform: translateX(-50%); background: #fffdf4; white-space: nowrap;
                            font-size: 7.6px; font-weight: 800; letter-spacing: .07em; color: #555; padding: 0 5px; }
            /* The answers, upside down: read by turning the page, or from the
               back once the strip is folded back. */
            .cm-check { transform: rotate(180deg); }
            .cm-check h5 { font-size: 9.5px; letter-spacing: .04em; margin: 0 0 1px; }
            .cm-check-list { display: grid; grid-template-columns: 1fr 1fr; gap: .5mm 5mm; }
            .cm-check-list p { font-size: 8.5px; line-height: 1.28; margin: 0 0 1px; text-align: left; }
            .cm-deck-note { font-size: 9.6px; color: #555; line-height: 1.45; margin: 0 0 4mm; }
            .cm-wb-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
            .cm-wb { border: 1.4px dashed #18222e; border-radius: 5px; padding: 3mm 4mm; page-break-inside: avoid; break-inside: avoid; background: #fff; }
            .cm-wb h4 { font-size: 11px; letter-spacing: .08em; margin: 0 0 2px; }
            .cm-wb dl { font-size: 10.5px; line-height: 1.4; margin: 0; }
            .cm-wb dt { font-weight: 800; display: inline; }
            .cm-wb dd { display: inline; margin: 0 0 0 3px; }
            .cm-wb .cm-wbterm { margin-bottom: 1.5px; }
            /* Observer coding sheet (js/observer-codes.js). */
            .cm-obs-intro { font-size: 10px; line-height: 1.45; margin: 0 0 3mm; color: #3E4A57; }
            .cm-obs-code { border: 1.4px solid #18222e; border-radius: 7px; padding: 3mm 4mm; margin-bottom: 3.5mm; background: #fff;
                           page-break-inside: avoid; break-inside: avoid; }
            .cm-obs-code h4 { font-size: 11.5px; letter-spacing: .06em; margin: 0 0 1px; }
            .cm-obs-code .cm-obs-hint { font-size: 9.5px; color: #555; margin: 0 0 2mm; }
            .cm-obs-code .cm-obs-cp { font-size: 8px; letter-spacing: .06em; color: #8a8470; text-transform: uppercase; }
            .cm-obs-roles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
            .cm-obs-role { font-size: 10px; font-weight: 700; }
            .cm-obs-box { border: 1.3px solid #b9b2a0; border-radius: 4px; height: 13mm; margin-top: 1mm; position: relative; }
            .cm-obs-box.cm-obs-small { height: 8mm; }
            .cm-obs-box .cm-obs-total { position: absolute; right: 1.5mm; bottom: 0.8mm; font-size: 7.5px; color: #8a8470; }
            .cm-obs-tick { display: inline-block; width: 4.5mm; height: 4.5mm; border: 1.4px solid #18222e; border-radius: 1mm; vertical-align: middle; margin-right: 1.5mm; }
            .cm-obs-yn { font-size: 10.5px; }
            .cm-obs-yn span { margin-right: 6mm; }
            /* Kit-order footer: bottom-right of every sheet. */
            .cm-kitbadge { position: absolute; bottom: 1.4mm; right: 7mm; font-size: 8px; font-weight: 800;
                           letter-spacing: .08em; color: #8a8470; text-transform: uppercase; }
            /* Full justification for the prose blocks (teacher request —
               matches the app's justified content panels). */
            .cm-brief, .cm-task, .cm-ev .cm-t p, .cm-slip p, .cm-slip .cm-kd,
            .cm-rcard .cm-rbody, .cm-decision p, .cm-panel ul, .cm-deck-note { text-align: justify; }
        `;

        function cmEnsureStyle() {
            if (document.getElementById('cm-style')) return;
            const s = document.createElement('style');
            s.id = 'cm-style';
            s.textContent = CM_CSS;
            document.head.appendChild(s);
        }

        // The slips ask each clue's judgement as the AR scene's loupe does,
        // from the scene configs (js/ar-scenes/<scenarioId>_<locationId>.js)
        // read through js/clue-judgement.js. The hub loads neither at page
        // load, so the kit loads them for the chosen scenario before it
        // builds a sheet. A config registers itself into window.AR_SCENES and
        // calls nothing else, so it needs none of the scene viewer's modules.
        // Each script loads once per page. A load that fails or stalls
        // settles after a timeout rather than holding the kit, and the slips
        // then print the label and observation alone, as for a teacher-made
        // scene.
        const cmScriptLoads = {};
        function cmLoadScript(src) {
            if (!cmScriptLoads[src]) {
                cmScriptLoads[src] = new Promise((resolve) => {
                    const s = document.createElement('script');
                    let settled = false;
                    const done = (ok) => {
                        if (settled) return;
                        settled = true;
                        clearTimeout(timer);
                        if (!ok) delete cmScriptLoads[src];   // a later Generate tries again
                        resolve(ok);
                    };
                    const timer = setTimeout(() => done(false), 8000);
                    s.src = src;
                    s.onload = () => done(true);
                    s.onerror = () => done(false);
                    document.head.appendChild(s);
                });
            }
            return cmScriptLoads[src];
        }
        async function cmLoadSceneConfigs(scenario) {
            if (!(await cmLoadScript('js/clue-judgement.js')) || !window.MARSVET_ClueJudgement) return;
            // Built-in scenarios only: a teacher's own scenario has no config file.
            const builtIn = Object.values(window.SCENARIOS_DATA || {}).some((entry) =>
                (Array.isArray(entry) ? entry : ((entry && entry.scenarios) || [])).some((s) => s && s.id === scenario.id));
            if (!builtIn) return;
            const have = (window.AR_SCENES && window.AR_SCENES[scenario.id]) || {};
            // With the configs, the card's option order (js/option-order.js,
            // window.MarsOptionOrder) when the app ships it: clue-judgement.js
            // then prints the calls and the words in the order the card shows
            // them, else in the authored order. A missing file is no error.
            await Promise.all((scenario.locations || [])
                .filter((loc) => loc && loc.id && !loc.customSceneId && !have[loc.id])
                .map((loc) => cmLoadScript(MARSVET_ClueJudgement.configSrc(scenario.id, loc.id)))
                .concat(window.MarsOptionOrder ? [] : [cmLoadScript('js/option-order.js')]));
        }

        // `mechanism` is the class's arm within the PAPER medium: 'ASYMMETRIC'
        // (each role holds private evidence) or 'SYMMETRIC' (every role holds
        // the same evidence). It mirrors what the AR arm already does in
        // ar-overlay.js visibleToRole
        // — symmetry is about INFORMATION, not about roles, so the four roles
        // and their distinct tasks survive in both arms.
        async function generateCaseMats(paper, mechanism) {
            const symmetric = mechanism === 'SYMMETRIC';
            const scenarioJson = document.getElementById('cards-scenario-select').value;
            if (!scenarioJson) { mvAlert(hubT('hub.pm.err.selectScenario', 'Please select a scenario')); return; }
            const scenario = JSON.parse(scenarioJson);
            // Repair the legacy shape first. hvac-refrigeration-05 and
            // -06 (both stations each) author vocabulary and role instructions
            // at the location level, and writingTask.prompt/.lowScaffolding
            // rather than .instruction/.scaffolding. app.js normalises that for
            // the AR arm; the hub does not load app.js, so every read below
            // missed and the PAPER arm's kit for weeks 5-6 printed with no
            // writing task, no scaffolding hints, no role task steps and no
            // word bank. Safe on modern scenarios — the normaliser only fills
            // what is absent, and JSON.parse above already gave us our own
            // copy, so the catalogue is untouched.
            if (typeof window.MARSVET_normalizeScenarioShape === 'function') {
                window.MARSVET_normalizeScenarioShape(scenario);
            }
            const output = document.getElementById('physical-cards-output');
            cmEnsureStyle();
            output.innerHTML = '';
            output.dataset.layout = 'mat';
            output.dataset.paper = paper;
            output.classList.remove('cm-a3', 'cm-a4');
            output.classList.add(paper === 'a3' ? 'cm-a3' : 'cm-a4');

            // Teacher-authored scenes, same best-effort fetch as the classic
            // kit, and, alongside, the built-in scene configs the check pages
            // read each clue's judgement from (cmLoadSceneConfigs) and the
            // model the slips take their text from (js/brief-model.js, the
            // AR station page's; checked once the kit's language is known).
            const [sceneDocs] = await Promise.all([
                Promise.all((scenario.locations || []).map(loc =>
                    (loc && loc.customSceneId && window.CustomScenes && db)
                        ? CustomScenes.getForLocation(scenario.id, loc.id).catch(() => null)
                        : Promise.resolve(null)
                )),
                cmLoadSceneConfigs(scenario),
                window.MARSVET_BriefModel ? null : cmLoadScript('js/brief-model.js')
            ]);

            // Kit language comes from the explicit "Print language" control in
            // the Print Materials pane (default EN), NOT from the hub UI
            // language — the hub is pinned to the teacher's UI preference,
            // which said nothing about what language the class prints in.
            // Fall back to the hub language only if the control is missing.
            const printLangSel = document.getElementById('print-lang-select');
            const cardLang = (printLangSel && (printLangSel.value === 'el' || printLangSel.value === 'en'))
                ? printLangSel.value
                : ((window.HubI18n && HubI18n.getLanguage) ? HubI18n.getLanguage() : 'en');
            const tl = (obj) => {
                // Escaped at the tl choke point: every teacher-authored
                // field the kit prints (names, briefs, vocab, hotspots,
                // instructions, decision options) flows through tl/tlx into
                // the print document, and none of the interpolation sites
                // escaped. An ampersand or angle bracket printed mangled or
                // broke the sheet layout.
                let v = '';
                if (typeof obj === 'string') v = obj;
                else if (obj && typeof obj === 'object') v = obj[cardLang] || obj.en || obj.el || '';
                return mcV2Escape(v);
            };
            const L = (k) => (CM_LABELS[k] && (CM_LABELS[k][cardLang] || CM_LABELS[k].en)) || '';
            // Every slip's text comes from the brief model: without it there
            // is no kit to print, so say so (a later Generate loads it again).
            if (!window.MARSVET_BriefModel) { mvAlert(L('kitLoadFailed')); return; }
            // Role labels print in all-caps, but String.toUpperCase
            // keeps the Greek tonos (ΠΛΟΗΓΌΣ), a misspelling in all-caps
            // Greek. CSS text-transform applies the locale rule instead.
            const upper = (s) => `<span style="text-transform:uppercase">${s}</span>`;
            // The kit serves the PAPER conditions — swap AR-app phrasing in
            // the shared narrative text for its printed-scene equivalent so
            // paper teams are never told to open a view they don't have.
            const deAR = (t) => String(t || '')
                .replace(/Open the AR view/gi, 'Study the printed scene')
                .replace(/Use AR view/gi, 'Use the printed scene')
                .replace(/in the AR view/gi, 'in the printed scene')
                .replace(/the AR view/gi, 'the printed scene')
                .replace(/AR view/g, 'printed scene')
                .replace(/Ανοίξτε την προβολή AR/g, 'Μελετήστε την τυπωμένη σκηνή')
                .replace(/Χρησιμοποιήστε την προβολή AR/g, 'Χρησιμοποιήστε την τυπωμένη σκηνή')
                .replace(/στην προβολή AR/g, 'στην τυπωμένη σκηνή')
                .replace(/την προβολή AR/g, 'την τυπωμένη σκηνή')
                .replace(/προβολή AR/g, 'τυπωμένη σκηνή');
            const tlx = (obj) => deAR(tl(obj));

            // specialization carries the display name ("Tourism & Hospitality
            // Management"), so match case-insensitively and fall back to the
            // scenario id ("tourism-04"). Custom subjects get the neutral skin.
            const spec = (String(scenario.specialization || '') + ' ' + String(scenario.id || '')).toLowerCase();
            const skin = spec.indexOf('hvac') !== -1 ? 'workOrder'
                : spec.indexOf('tourism') !== -1 ? 'shiftFile' : 'caseFile';
            const stationCount = scenario.locations.length || 1;
            const perStationMinutes = Math.round((scenario.estimatedDuration || 40) / stationCount);
            const stepMins = [0.25, 0.4, 0.2, 0.15].map(f => Math.max(1, Math.round(perStationMinutes * f)));
            // A library extension scenario has no week: the kit is not tied to
            // a class, so it prints the fuller support (getScaffoldingWeekForScenario),
            // unless the teacher picked the library's lighter entry, for a class
            // in weeks 4-6 (populateCardsScenarioDropdown): the level the app
            // serves that class's AR teams.
            const scaffoldWeek = (typeof window.getScaffoldingWeekForScenario === 'function')
                ? (scenario.printLevel === 'low' && scenarioLibraryLabel(scenario)
                    ? window.getScaffoldingWeekForScenario(scenario, 4)
                    : window.getScaffoldingWeekForScenario(scenario, null))
                : scenario.week;
            const scaffoldLevel = ((window.ResearchConfig && ResearchConfig.getScaffoldingLevel)
                ? ResearchConfig.getScaffoldingLevel(scaffoldWeek)
                : (scaffoldWeek <= 3 ? 'high' : 'low')).toString().toLowerCase();

            const filebar = (tabKey, stationIdx, stampText) => `
                <div class="cm-filebar">
                    <span class="cm-tab">${L(tabKey)}</span>
                    <span class="cm-meta">
                        <b>${tl(scenario.name)}</b>
                        <span>${scenarioLibraryLabel(scenario) ? L('library') : L('week') + ' ' + scenario.week} · ${L('station')} ${stationIdx + 1}/${stationCount} · ⏱ ${perStationMinutes} ${L('min')}</span>
                        <span>${L('team')} <span class="cm-blank"></span></span>
                        <span>${L('date')} <span class="cm-blank" style="min-width:22mm"></span></span>
                    </span>
                    ${stampText ? `<span class="cm-stamp">${stampText}</span>` : ''}
                </div>`;

            // A gated point's tag names every role whose slip carries it, in
            // the authoring order: each role that sees the point in the AR arm
            // judges it on their own slip (see `sees` below). Each name keeps
            // its own icon and the names are a list (" · "), not a pair joined
            // by "+", which would read as one student holding two roles.
            const roleTag = (roles) => (roles || []).filter((r) => CM_ROLE_META[r])
                .map((r) => `${CM_ROLE_META[r].icon} ${upper(tl(CM_ROLE_META[r].label))}`).join(' · ');

            const sheets = [];
            // Evidence slips become their OWN sheet(s) — not appended to the
            // role-deck sheet — so a long deck can never push a slips heading
            // across a page break (orphaned-heading bug). Collected here,
            // pushed right after the deck so the "deck + slips to tuck in"
            // grouping is preserved.
            const slipSheets = [];
            // Whether any slip asks the loupe's judgement (the guide then
            // says how the fold-back strip works).
            let kitHasLoupe = false;
            // The observer coding sheets, one per station, appended after
            // everything students handle (see CM_SUBSETS).
            const observerSheets = [];

            // ── The kit's vocabulary corpus, pooled ONCE for the whole
            // scenario. The printed word bank has always pooled every
            // location's terms (the team keeps one laminated set for the
            // session), so resolving an evidence chip against its OWN
            // location's list alone omitted glosses that were sitting on the
            // sheet in front of the team. One corpus, one lookup — the chip
            // and the bank cannot drift apart. ──
            const kitVocab = [];
            const kitVocabByTerm = {};
            (scenario.locations || []).forEach(loc => {
                (((loc.content || {}).vocabulary) || []).forEach(v => {
                    const t = (tl(v.term)) || '';
                    if (t && !kitVocabByTerm[t.toLowerCase()]) {
                        kitVocabByTerm[t.toLowerCase()] = v;
                        kitVocab.push(v);
                    }
                });
            });

            for (let i = 0; i < scenario.locations.length; i++) {
                const location = scenario.locations[i];
                const content = location.content || {};
                const sceneDoc = sceneDocs[i] && sceneDocs[i].image ? sceneDocs[i] : null;

                // Normalised evidence items. Custom scenes carry their own
                // hotspots (n/x/y/label/observation/roles) and no judgement.
                // Built-ins use content.hotspots: the label and the
                // observationPrompt print, and so does the judgement the AR
                // card asks about the clue, read from its scene config by
                // js/clue-judgement.js: the observed and expected values, the
                // question and its calls, the finding sentence with its gap,
                // and the answers.
                //
                // The expectedDiagnosis does not print. The AR card never shows
                // it (scene-viewer.html renderJudgment; ar-overlay.js
                // suppresses its callout there), so paper students would read
                // a finding AR students never saw (the owner's decision).
                // See seam PAPER-KIT-LOUPE. The data comes from the
                // config's observed and expected values whatever the art shows,
                // and the finished sentence on the slip's check strip is the
                // finding an AR student carries to the report.
                const judgementOf = (h) => {
                    const fc = window.MARSVET_ClueJudgement
                        ? MARSVET_ClueJudgement.forClue(scenario.id, location.id, h.id, cardLang)
                        : null;
                    if (!fc) return null;
                    return {
                        observed: tlx(fc.observed), expected: tlx(fc.expected), question: tlx(fc.question),
                        options: fc.options.map(o => ({ label: tlx(o.label), ok: o.ok, why: tlx(o.why) })),
                        cloze: fc.cloze ? {
                            pre: tlx(fc.cloze.pre), post: tlx(fc.cloze.post), gloss: tlx(fc.cloze.gloss),
                            words: fc.cloze.words.map(w => ({ word: tlx(w.word), ok: w.ok, why: tlx(w.why) })),
                            answer: tlx(fc.cloze.answer)
                        } : null
                    };
                };
                const items = sceneDoc
                    ? (sceneDoc.hotspots || []).map(h => ({
                        n: h.n, id: h.id || '', label: tlx(h.label), prompt: tlx(h.observation), judge: null,
                        roles: (Array.isArray(h.roles) && h.roles.length) ? h.roles : null,
                        vocab: h.vocab || null,
                        x: Number(h.x), y: Number(h.y)
                    }))
                    : (content.hotspots || []).map((h, idx) => ({
                        n: idx + 1, id: h.id, label: tlx(h.label), prompt: tlx(h.observationPrompt), judge: judgementOf(h),
                        roles: (Array.isArray(h.roleVisibility) && h.roleVisibility.length
                            && h.roleVisibility.length < CM_ROLE_ORDER.length) ? h.roleVisibility : null,
                        vocab: h.vocabularyLink || null,
                        x: null, y: null
                    }));

                // SYMMETRIC collapses the gating at the single point that
                // creates it. With `roles` null every item takes the `shared`
                // branch below (label and prompt on the team mat), every slip
                // asks every clue's judgement, and `gatedLines` on the slips
                // comes out empty, so no evidence is withheld from anyone.
                // Doing it here rather than in each consumer is what keeps the
                // two in step.
                if (symmetric) items.forEach((it) => { it.roles = null; });

                // 43 of the catalogue's 132 vocabularyLink values name a term
                // no station's word bank defines (tourism-05 "occupancy rate",
                // hvac-06 "load rating", …); four more resolve only in the
                // scenario's OTHER station, which the pooled corpus below
                // covers. The AR arm shows the link as
                // plain text regardless — it treats vocabularyLink as a
                // display string, not a key (scene-viewer.html findingText and
                // renderJudgment; ar-overlay.js) — so dropping the chip left a
                // paper team with strictly less of the target vocabulary than
                // an AR team on the SAME evidence item. That is a medium
                // asymmetry on one of the two independent variables, not a
                // formatting nicety. Print the term either way; add the gloss
                // when the scenario actually defines one.
                const chipFor = (item) => {
                    if (!item.vocab) return '';
                    const v = kitVocabByTerm[String(item.vocab).toLowerCase()];
                    const term = v ? tl(v.term) : tl(item.vocab);
                    if (!term) return '';
                    const gloss = v ? tl(v.definition) : '';
                    return `<span class="cm-vchip"><b>${term}</b>${gloss ? ` — ${gloss}` : ''}</span>`;
                };

                const evidenceHtml = items.map(item => {
                    const shared = !item.roles;
                    if (shared) {
                        // Number, label and prompt. A clue with a judgement
                        // carries its target vocabulary on the slips, beside
                        // the gap it may fill; one without (a teacher-made
                        // scene) keeps its chip here.
                        return `<div class="cm-ev"><span class="cm-gate">${L('allRoles')}</span>
                            <span class="cm-n">${item.n}</span>
                            <div class="cm-t"><b>${item.label}</b>${item.prompt ? `<p>${item.prompt}</p>` : ''}${item.judge ? '' : chipFor(item)}<div class="cm-ev-notes"></div></div>
                            <div class="cm-log"><div class="cm-log-box"></div>${L('logged')}</div>
                        </div>`;
                    }
                    // Role-gated: the mat shows THAT a numbered point exists and
                    // who checks it — meaning stays on the slips of the roles
                    // that see it (same SHEET A / SHEET C separation the
                    // classic kit keeps).
                    return `<div class="cm-ev cm-ev-gated"><span class="cm-gate">${roleTag(item.roles)} ${L('only')}</span>
                        <span class="cm-n">${item.n}</span>
                        <div class="cm-t"><p style="margin-top:3px">${L('seeSlip')}.</p><div class="cm-ev-notes"></div></div>
                        <div class="cm-log"><div class="cm-log-box"></div>${L('logged')}</div>
                    </div>`;
                }).join('');

                // Scene picture on the mat. Custom (teacher-authored) scenes
                // carry 2D hotspot coordinates, so they get numbered dots.
                // Built-ins had NO picture at all — paper teams saw only text
                // while the AR arm saw the illustrated scene, breaking medium
                // parity. Fall back to the location's own illustrated SVG
                // (the SAME art the AR arm sees, e.g. the licensing counter).
                // Built-in hotspots use AR 3D coordinates that don't map onto
                // the flat print, so no dots are overlaid — the scene's own
                // baked-in labels pair with the numbered evidence list below.
                const builtinScene = (!sceneDoc && location.sceneImage) ? String(location.sceneImage) : '';
                const sceneHtml = sceneDoc ? `
                    <div class="cm-scene">
                        <img src="${sceneDoc.image}" alt="">
                        ${(sceneDoc.hotspots || []).map(h =>
                            `<span class="cm-scene-dot" style="left:${Number(h.x)}%;top:${Number(h.y)}%;">${h.n}</span>`).join('')}
                    </div>`
                    : builtinScene ? `
                    <div class="cm-scene">
                        <img src="${builtinScene}" alt="">
                    </div>` : '';

                const brief = tlx(content.scenario) || tlx(content.introduction) || '';
                const protocolHtml = `
                    <div class="cm-protocol">
                        <div class="cm-step"><b>① ${L('step1')} (${stepMins[0]}′)</b>${L('step1d')}</div><span class="cm-arr">→</span>
                        <div class="cm-step"><b>② ${L('step2')} (${stepMins[1]}′)</b>${L('step2d')}</div><span class="cm-arr">→</span>
                        <div class="cm-step"><b>③ ${L('step3')} (${stepMins[2]}′)</b>${L('step3d')}</div><span class="cm-arr">→</span>
                        <div class="cm-step"><b>④ ${L('step4')} (${stepMins[3]}′)</b>${L('step4d')}</div>
                    </div>`;

                const deskCore = `
                    ${brief ? `<p class="cm-brief"><b>${L('situation')} —</b> ${brief}</p>` : ''}
                    ${sceneHtml}
                    <h4 class="cm-h2">${L('evidence')}</h4>
                    <div class="cm-ev-list">${evidenceHtml}</div>`;

                const roleInstructions = content.roleInstructions || {};
                const quadHtml = (role) => {
                    const meta = CM_ROLE_META[role];
                    const stepsRaw = tlx(roleInstructions[role]);
                    const steps = stepsRaw
                        ? stepsRaw.split(/\s*\d+\.\s*/).filter(Boolean).map(s => `<li>${s.trim()}</li>`).join('')
                        : '';
                    return `<div class="cm-quad">
                        <h3 style="color:${meta.color}"><span class="cm-roledot" style="background:${meta.color}"></span>${meta.icon} ${upper(tl(meta.label))}</h3>
                        ${steps ? `<ol>${steps}</ol>` : ''}
                        <div class="cm-slipline">${L(symmetric ? 'symYourSlip' : 'yourSlip')}</div>
                        <div class="cm-notes" data-label="${L('myNotes')}"></div>
                    </div>`;
                };
                const quadsAll = CM_ROLE_ORDER.map(quadHtml).join('');

                // ── Report side (the writing task printed as the form) ──
                const task = location.writingTask || {};
                const taskInstruction = tlx(task.instruction);
                const taskHints = (task.scaffolding && task.scaffolding[scaffoldLevel] && Array.isArray(task.scaffolding[scaffoldLevel].hints))
                    ? task.scaffolding[scaffoldLevel].hints
                    : ((task.scaffolding && task.scaffolding.high && task.scaffolding.high.hints) || []);
                const templateText = task.scaffolding && task.scaffolding.high && task.scaffolding.high.template;
                const formHtml = (scaffoldLevel === 'high' && templateText)
                    ? `<div class="cm-tpl">${String(templateText).split(/\n\s*\n/).map(b =>
                        `<div class="cm-tpl-block">${b.replace(/_{3,}/g, '<span class="cm-fill"></span>')}</div>`).join('')}</div>`
                    : Array.from({ length: 18 }, () => '<div class="cm-line"></div>').join('');
                // The task's language aim (writingTask.languageAim) under the
                // task wherever the form prints, as the app keeps it under the
                // task's first sentence over the form (app.js
                // _renderTaskInstruction). An aim that is a sentence of the
                // printed instruction already is not printed twice.
                const taskAim = (scaffoldLevel === 'high' && templateText) ? tlx(task.languageAim) : '';
                const aimLine = (taskAim && taskInstruction.indexOf(taskAim) === -1) ? taskAim : '';
                // The sentence starters the app offers for the task's genre at
                // every level (scenarios-shared.js getSentenceStartersForTask).
                // English, the report's language: marked so on a Greek kit.
                const taskStarters = (typeof window.getSentenceStartersForTask === 'function')
                    ? window.getSentenceStartersForTask(task) : [];

                const allDecisions = Array.isArray(scenario.decisionPoints) ? scenario.decisionPoints
                    : (Array.isArray(content.decisionPoints) ? content.decisionPoints : []);
                const locDecisions = allDecisions.filter(dp => {
                    const dpLoc = dp.location || dp.locationId;
                    return !dpLoc || dpLoc === location.id || dpLoc === (i + 1) || String(dpLoc) === String(i + 1);
                });
                const decisionsHtml = locDecisions.map(dp => {
                    // The decision text was `tl(dp.prompt || dp.question)`, which
                    // resolves only two of the four authored schemas. The
                    // other two (title + situation / title + description) are
                    // what weeks 3-6 use, in both subjects, so 23 of the
                    // catalogue's 35 decision points printed as nothing at
                    // all — and the paper arm spent two thirds of the course
                    // without the decisions the AR arm was scoring. The shared
                    // resolver in js/decision-text.js is the same one the AR
                    // runtime uses. tlx, like every other narrative field on
                    // the sheet, so a decision can never tell a paper team to
                    // open the AR view.
                    const q = tlx(MARSVET_DecisionText.build(dp));
                    if (!q) return '';
                    const opts = (Array.isArray(dp.options) ? dp.options : []).map((opt, oi) => {
                        const t = typeof opt === 'object' ? tl(opt.text || opt.label || opt) : tl(opt);
                        return t ? `<li><span class="cm-opt">${String.fromCharCode(65 + oi)}</span>${t}</li>` : '';
                    }).join('');
                    return `<div class="cm-decision"><h4>⚖ ${L('decision')}</h4><p>${q}</p>
                        ${opts ? `<p style="font-size:9px;color:#a05f12">${L('decideCue')}</p><ol>${opts}</ol>` : ''}</div>`;
                }).join('');

                const reportHtml = `
                    ${filebar(skin, i, L('action'))}
                    <div class="cm-report-grid">
                        <div>
                            ${taskInstruction ? `<p class="cm-task"><b>${L('yourTask')} —</b> ${taskInstruction}${aimLine ? `<br>${aimLine}` : ''}</p>` : ''}
                            ${decisionsHtml}
                            ${formHtml}
                            <div class="cm-signrow">${CM_ROLE_ORDER.map(r =>
                                `<div class="cm-sig"><div class="cm-sigline"></div>${CM_ROLE_META[r].icon} ${upper(tl(CM_ROLE_META[r].label))}</div>`).join('')}
                            </div>
                        </div>
                        <div>
                            ${taskHints.length ? `<div class="cm-panel"><h4>✎ ${L('beforeWrite')}</h4><ul>${taskHints.map(h => `<li>${tlx(h)}</li>`).join('')}</ul></div>` : ''}
                            ${taskStarters.length ? `<div class="cm-panel"><h4>❝ ${L('starters')}</h4><ul${cardLang === 'en' ? '' : ' lang="en"'}>${taskStarters.map(t => `<li>${tl(t)}</li>`).join('')}</ul></div>` : ''}
                            <div class="cm-panel"><h4>☑ ${L('quality')}</h4><ul><li>${L('q1')}</li><li>${L('q2')}</li><li>${L('q3')}</li></ul></div>
                            <div class="cm-panel"><h4>⏱ ${L('rules')}</h4><ul>
                                <li>${perStationMinutes} ${L('ruleTime')}</li>
                                <li>${(() => {
                                    // The platform's rule (teams of two, three or four in
                                    // every arm), not the catalogue's older groupSize.
                                    const sizes = (window.TeamManager && TeamManager.getAllowedSizes) ? TeamManager.getAllowedSizes() : [2, 3, 4];
                                    return `${Math.min(...sizes)}–${Math.max(...sizes)} · `;
                                })()}${L('ruleSign')}</li>
                                <li>${L('ruleHand')}</li>
                            </ul></div>
                        </div>
                    </div>`;

                if (paper === 'a3') {
                    sheets.push(`<div class="cm-sheet" data-cm="mat" data-station="${i + 1}">
                        ${filebar(skin, i, tl(location.name))}
                        <div class="cm-a3-mat">
                            <div class="cm-quads">${quadHtml('navigator')}${quadHtml('narrator')}</div>
                            <div class="cm-desk-col">${deskCore}${protocolHtml}</div>
                            <div class="cm-quads">${quadHtml('recorder')}${quadHtml('critic')}</div>
                        </div>
                    </div>`);
                } else {
                    // Compact A4: mat + report only. The role-tasks (quads)
                    // sheet is gone — each role's task-steps ride on their own
                    // evidence slip below, cutting one sheet per station.
                    sheets.push(`<div class="cm-sheet" data-cm="desk" data-station="${i + 1}">
                        ${filebar(skin, i, tl(location.name))}
                        ${deskCore}
                        ${protocolHtml}
                    </div>`);
                }
                sheets.push(`<div class="cm-sheet" data-cm="report" data-station="${i + 1}">${reportHtml}</div>`);

                // ── Evidence slips for the station ──
                // Compact A4: the standalone role-tasks (quads) sheet is
                // dropped and each role's job prints on that role's own slip,
                // so a student holds ONE private card. On A3 the job stays on
                // the combined mat (quadHtml), so slips must NOT repeat it.
                const showTasksOnSlip = paper !== 'a3';
                // The slip's text comes from js/brief-model.js, the model the
                // AR station page draws (js/briefing-v3.js), so the card and
                // the slip carry the same authored items in the same order
                // (plan addendum 3.1b). ASYMMETRIC: the role's card (forRole,
                // the role marker stripped from the head only): the clock,
                // who and scene, the clue (its lead-in, then its lines as a
                // list), the key detail and the job. SYMMETRIC: the team
                // brief, in the station's time order (forStation): every
                // role's piece with every role marker stripped (marker
                // 'all', the shared brief's rule: a heading that says
                // NAVIGATOR ONLY on a card the Narrator holds would re-impose
                // the scoping the arm removes; js/role-marker.js), then every
                // role's job, this card's own piece and job marked. Symmetry
                // removes the information asymmetry, not the roles, so the
                // cards stay one per role. Every string goes through tlx at
                // the sink. (The A3 mat's role boxes keep the job, quadHtml.)
                const BM = window.MARSVET_BriefModel;
                const pieceHtml = (m, labelled, mine) => {
                    const meta = CM_ROLE_META[m.role];
                    const clock = m.when ? `<span class="cm-sl-clock">⏱ ${tlx(m.when)}</span>` : '';
                    let h = labelled
                        ? `<p class="cm-sl-role" style="color:${meta.color}"><b>${meta.icon} ${upper(tl(meta.label))}${mine ? ` · ${L('yourRole')}` : ''}</b>${clock ? ' ' + clock : ''}</p>`
                        : (clock ? `<p class="cm-sl-when">${clock}</p>` : '');
                    const who = [m.who, m.scene].filter(Boolean).map(tlx).join(' ');
                    if (who) h += `<p class="cm-sl-who">${who}</p>`;
                    h += m.clueBlocks.map(b => (b.head ? `<p class="cm-sl-lead">${tlx(b.head)}</p>` : '')
                        + (b.lines.length > 1
                            ? `<ul class="cm-sl-clue">${b.lines.map(l => `<li>${tlx(l)}</li>`).join('')}</ul>`
                            : (b.lines.length === 1 ? `<p class="cm-sl-clue-line">${tlx(b.lines[0])}</p>` : ''))).join('');
                    if (m.keyDetail) h += `<div class="cm-kd">\u{1F511} ${L('keyDetail')}: <span class="cm-kd-text">${tlx(m.keyDetail)}</span></div>`;
                    return labelled ? `<div class="cm-sl-piece${mine ? ' is-mine' : ''}" data-role="${m.role}">${h}</div>` : h;
                };
                const jobHtml = (m) => (m.jobSteps.length > 1
                    ? `<ol>${m.jobSteps.map(s => `<li>${tlx(s)}</li>`).join('')}</ol>`
                    : (m.job ? `<p class="cm-sl-job">${tlx(m.job)}</p>` : ''));
                const teamOrder = BM.forStation(location, cardLang).order;
                const slipTextHtml = (role) => {
                    if (symmetric) {
                        const models = teamOrder.map(r => BM.forRole(location, r, cardLang, { marker: 'all' }))
                            .filter(m => !BM.isEmpty(m));
                        const taskSteps = showTasksOnSlip ? models.filter(m => m.job).map(m =>
                            `<li class="cm-sl-jobrole${m.role === role ? ' is-mine' : ''}"><b style="color:${CM_ROLE_META[m.role].color}">${CM_ROLE_META[m.role].icon} ${upper(tl(CM_ROLE_META[m.role].label))}${m.role === role ? ` · ${L('yourRole')}` : ''}</b>${jobHtml(m)}</li>`).join('') : '';
                        return `${models.map(m => pieceHtml(m, true, m.role === role)).join('')}
                            ${taskSteps ? `<div class="cm-slip-tasks"><b>${L('allJobs')}</b><ul class="cm-sl-jobs">${taskSteps}</ul></div>` : ''}`.trim();
                    }
                    const m = BM.forRole(location, role, cardLang);
                    const taskSteps = showTasksOnSlip ? jobHtml(m) : '';
                    return `${BM.isEmpty(m) ? '' : pieceHtml(m, false)}
                        ${taskSteps ? `<div class="cm-slip-tasks"><b>${L('yourTasks')}</b>${taskSteps}</div>` : ''}`.trim();
                };
                // A clue whose chip names the gap's own answer: the AR card
                // hides that word until it is found, so the check page keeps
                // the chip for its strip.
                const chipIsAnswer = (it) => {
                    const c = it.judge && it.judge.cloze;
                    if (!c || !c.answer || !it.vocab) return false;
                    const v = kitVocabByTerm[String(it.vocab).toLowerCase()];
                    const term = v ? tl(v.term) : tl(it.vocab);
                    return term.trim().toLowerCase() === c.answer.trim().toLowerCase();
                };
                // One clue as the AR card asks it (scene-viewer.html
                // renderJudgment, renderBuild): its label and prompt, the
                // observed and expected values, the question with its calls
                // as tick boxes, then the finding sentence with its gap, the
                // word's meaning as the clue and the words to circle, in the
                // order the card shows them (js/clue-judgement.js). Then the chip.
                // The words and the sentence are English in every kit, the
                // report's language (clue-judgement.js REPORT_LANG): marked
                // so on a Greek kit, around Greek instructions.
                const enLang = cardLang === 'en' ? '' : ' lang="en"';
                const clueHtml = (it) => {
                    const j = it.judge;
                    const c = j.cloze;
                    const chip = chipIsAnswer(it) ? '' : chipFor(it);
                    // A value can end in its own stop ("8 μ.", "ROOM: ???").
                    const stop = (v) => (/[.!?…]$/.test(v) ? '' : '.');
                    const see = (j.observed || j.expected)
                        ? `<p class="cm-clue-see">${L('seeNow')}: <b class="cm-clue-obs">${j.observed || '—'}</b>${stop(j.observed)} ${L('seeExp')}: <b class="cm-clue-exp">${j.expected || '—'}</b>${stop(j.expected)}</p>`
                        : '';
                    const question = j.question
                        ? `<p class="cm-clue-qline">① <b class="cm-clue-q">${j.question}</b>${j.options.map(o =>
                            `<span class="cm-optw"><span class="cm-tick"></span><span class="cm-clue-opt">${o.label}</span></span>`).join(' ')}</p>`
                        : '';
                    const cloze = c
                        ? `<p class="cm-clue-means">${j.question ? '② ' : ''}${L('clozeMeans')} “<span class="cm-cloze-gloss">${c.gloss}</span>” ${L('clozeCircle')}${c.words.map(w => `<span class="cm-word"${enLang}>${w.word}</span>`).join('')}</p>
                            <p class="cm-cloze"${enLang}><span class="cm-cloze-pre">${c.pre}</span><span class="cm-gap"></span><span class="cm-cloze-post">${c.post}</span></p>`
                        : '';
                    return `<div class="cm-clue" data-clue="${mcV2Escape(it.id)}">
                        <p class="cm-clue-h"><b>#${it.n} ${it.label}</b>${it.prompt ? ' — ' + it.prompt : ''}${chip ? ' ' + chip : ''}</p>
                        ${see}${question}${cloze}
                    </div>`;
                };
                // The answers, as the card gives them: the right call and the
                // `why` of each wrong one, then the finished sentence (the
                // finding the AR student carries to the report) and the `why`
                // of each wrong word. Named by their text, so any order holds.
                const checkHtml = (it) => {
                    const j = it.judge;
                    const c = j.cloze;
                    const calls = j.question
                        ? `✓ <b class="cm-check-ok">${j.options.filter(o => o.ok).map(o => o.label).join(' / ')}</b>${j.options.filter(o => !o.ok).map(o =>
                            ` · ✗ <span class="cm-check-opt">${o.label}</span>${o.why ? ` — <span class="cm-check-why">${o.why}</span>` : ''}`).join('')}`
                        : '';
                    const words = c
                        ? ` ✓ <span class="cm-check-sentence"${enLang}>${c.pre}<b class="cm-check-ok">${c.answer}</b>${c.post}</span>${c.words.filter(w => !w.ok).map(w =>
                            ` · ✗ <span class="cm-check-word"${enLang}>${w.word}</span>${w.why ? ` — <span class="cm-check-why">${w.why}</span>` : ''}`).join('')}`
                        : '';
                    return `<p class="cm-check-clue" data-clue="${mcV2Escape(it.id)}"><b>#${it.n}</b> ${calls}${words}${chipIsAnswer(it) ? ' ' + chipFor(it) : ''}</p>`;
                };
                // The AR arm's visibility predicate (js/ar-hotspots.js), asked
                // with this paper arm's condition: in ASYMMETRIC a role holds
                // the clues all roles see and every gated clue its role is
                // among; in SYMMETRIC `roles` is null for every item, so every
                // role holds every clue.
                const armCondition = symmetric ? 'PAPER_SYMMETRIC' : 'PAPER_ASYMMETRIC';
                const sees = (it, role) => window.ARHotspots.isVisibleTo({ roleVisibility: it.roles || [] }, role, armCondition);
                const slips = CM_ROLE_ORDER.map(role => {
                    const meta = CM_ROLE_META[role];
                    const text = slipTextHtml(role);
                    // A role-gated clue with no judgement (a teacher-made
                    // scene) prints its label, prompt and target vocabulary
                    // on the slip of each role that sees it.
                    //
                    // The chip belongs here for the same reason it belongs on
                    // the mat: in ASYMMETRIC the mat prints "see slip" for a
                    // gated point, so without the chip its term would reach no
                    // paper student. It stays inside the gate: the slip goes
                    // only to the roles that see the point, so the asymmetry
                    // manipulation is untouched. (In SYMMETRIC every item is
                    // un-gated above, gatedLines is empty, and such chips print
                    // on the shared mat instead — never both.)
                    const gatedLines = items
                        .filter(it => !it.judge && it.roles && sees(it, role))
                        .map(it => {
                            const chip = chipFor(it);
                            return `<b>#${it.n} ${it.label}</b>${it.prompt ? ' — ' + it.prompt : ''}${chip ? ' ' + chip : ''}`;
                        });
                    if (!text && !gatedLines.length) return '';
                    return `<div class="cm-slip" data-role="${role}">
                        <div class="cm-sh" style="color:${meta.color}"><span>✂ ${meta.icon} ${upper(tl(meta.label))}</span><span>${L('station')} ${i + 1}</span></div>
                        ${text}
                        ${gatedLines.length ? `<p><b>${L(symmetric ? 'symSceneAll' : 'sceneOnlyYou')}:</b><br>${gatedLines.join('<br>')}</p>` : ''}
                    </div>`;
                }).filter(Boolean);
                // Four slips to a sheet. A symmetric card carries the whole
                // team brief, so it takes a whole A4 page (two per A3 sheet,
                // CM_CSS .cm-slips-full). The arm and the paper set the count,
                // not the length of the text, so a station prints the same
                // sheets whatever its prose says, in either language.
                const perSlipSheet = symmetric ? (paper === 'a3' ? 2 : 1) : 4;
                for (let k = 0; k < slips.length; k += perSlipSheet) {
                    slipSheets.push(`<div class="cm-sheet" data-cm="slips" data-station="${i + 1}" data-mech="${symmetric ? 'SYMMETRIC' : 'ASYMMETRIC'}">
                        <h4 class="cm-h2">${L('station')} ${i + 1} · ${L(symmetric ? 'symSlipsTitle' : 'slipsTitle')} <span style="font-weight:400;text-transform:none">(${L(symmetric ? 'symSlipsCut' : 'slipsCut')})</span></h4>
                        <div class="cm-slips-grid${symmetric ? ' cm-slips-full' : ''}">${slips.slice(k, k + perSlipSheet).join('')}</div>
                    </div>`);
                }

                // ── Check pages for the station: one per role with a clue
                // to judge, a whole A4 page each (two per A3 sheet), so the
                // evidence slips keep four to a sheet. Each student judges
                // each clue they can see, alone, as on the AR card: every
                // clue with a judgement that the role sees, shared ones
                // included, in the mat's numbering; the answers on an
                // upside-down strip below a fold line at the page's foot. ──
                const checkPages = CM_ROLE_ORDER.map(role => {
                    const clueItems = items.filter(it => it.judge && sees(it, role));
                    if (!clueItems.length) return '';
                    const meta = CM_ROLE_META[role];
                    return `<div class="cm-checkpage" data-role="${role}">
                        <div class="cm-ch" style="color:${meta.color}"><span>${meta.icon} ${upper(tl(meta.label))}</span><span>${L('station')} ${i + 1}</span></div>
                        <div class="cm-clues-h">${L('clueHead')}</div>
                        <div class="cm-clues">${clueItems.map(clueHtml).join('')}</div>
                        <div class="cm-fold"><span>${L('foldHere')}</span></div>
                        <div class="cm-check"><h5>${L('checkHead')}</h5><div class="cm-check-list">${clueItems.map(checkHtml).join('')}</div></div>
                    </div>`;
                }).filter(Boolean);
                if (checkPages.length) kitHasLoupe = true;
                const perCheckSheet = paper === 'a3' ? 2 : 1;
                for (let k = 0; k < checkPages.length; k += perCheckSheet) {
                    slipSheets.push(`<div class="cm-sheet" data-cm="slips" data-station="${i + 1}" data-part="checks">
                        <h4 class="cm-h2">${L('station')} ${i + 1} · ${L('checksTitle')} <span style="font-weight:400;text-transform:none">(${L(paper === 'a3' ? 'checksCutA3' : 'checksCut')})</span></h4>
                        <div class="cm-checks-grid">${checkPages.slice(k, k + perCheckSheet).join('')}</div>
                    </div>`);
                }

                // ── Observer coding sheet for the station: the codes, hints
                // and layout come from js/observer-codes.js, the module the
                // hub's entry form and the research export also read. ──
                const OC = window.MARSVET_ObserverCodes;
                if (OC) {
                    const codesHtml = OC.CODES.map(c => {
                        const roleCells = (inner) => `<div class="cm-obs-roles">${CM_ROLE_ORDER.map(r =>
                            `<div class="cm-obs-role" style="color:${CM_ROLE_META[r].color}">${CM_ROLE_META[r].icon} ${upper(tl(CM_ROLE_META[r].label))}${inner}</div>`).join('')}</div>`;
                        const body = c.kind === 'tally-role'
                            ? roleCells(`<div class="cm-obs-box"><span class="cm-obs-total">${L('obsTotal')}: ___</span></div>`)
                            : c.kind === 'check-role'
                                ? roleCells(`<div><span class="cm-obs-tick"></span></div>`)
                                : c.kind === 'yesno'
                                    ? `<div class="cm-obs-yn"><span><span class="cm-obs-tick"></span>${L('obsYes')}</span><span><span class="cm-obs-tick"></span>${L('obsNo')}</span></div>`
                                    : c.kind === 'tally'
                                        ? `<div class="cm-obs-box"><span class="cm-obs-total">${L('obsTotal')}: ___</span></div>`
                                        : `<div class="cm-obs-box cm-obs-small"></div>`;
                        return `<div class="cm-obs-code" data-code="${c.id}">
                            <h4>${tl(c.label)}</h4>
                            <p class="cm-obs-hint">${tl(c.hint)} <span class="cm-obs-cp">· ${L('obsCounterpart')}: ${mcV2Escape(c.counterpart.column)}</span></p>
                            ${body}
                        </div>`;
                    }).join('');
                    observerSheets.push(`<div class="cm-sheet" data-cm="observer" data-station="${i + 1}">
                        ${filebar(skin, i, L('obsTitle'))}
                        <p class="cm-obs-intro">${L('obsIntro')}</p>
                        <p class="cm-obs-intro"><b>${L('obsCoder')}</b></p>
                        ${codesHtml}
                    </div>`);
                }
            }

            // ── Word bank: the pooled scenario vocabulary (kitVocab, built
            // above and shared with the evidence chips), split across four
            // quarters that tuck into the role cards' pockets.
            //
            // Its OWN sheet, in the WEEKLY run, not on the role-deck sheet,
            // which the kit's assembly guide tells the teacher to "laminate
            // if you can, and reuse them every week" — and kitVocab is pooled
            // from the SELECTED SCENARIO only. Terms a later week shares with
            // week 1 are almost none (hvac 0/8, tourism 0/16 to 1/16), so a
            // reusable bank would hand paper teams week one's vocabulary for
            // the whole six-week study, while the AR arm gets each week's
            // terms from its vocab popups — a content difference along the
            // study's medium variable.
            //
            // A run can only include or exclude whole sheets, so the bank
            // lives outside the deck to be weekly. The physical design is
            // unchanged — the quarters are still cut out and tucked into the
            // laminated cards — and a third of an A4 per team per week is
            // what it costs for the paper arm to have the week's words at
            // all. ──
            let wordBankHtml = '';
            if (kitVocab.length) {
                const quarters = CM_ROLE_ORDER.map(() => []);
                kitVocab.forEach((v, idx) => quarters[idx % 4].push(v));
                const wbHtml = CM_ROLE_ORDER.map((role, qi) => {
                    const meta = CM_ROLE_META[role];
                    return `<div class="cm-wb"><h4 style="color:${meta.color}">✂ ${meta.icon} ${upper(tl(meta.label))}</h4>
                        <dl>${quarters[qi].map(v => {
                            const term = (tl(v.term));
                            return `<div class="cm-wbterm"><dt>${term}</dt><dd>${tl(v.definition)}</dd></div>`;
                        }).join('')}</dl>
                    </div>`;
                }).join('');
                wordBankHtml = `
                    <h4 class="cm-h2">${L('wordBank')}</h4>
                    <div class="cm-wb-grid">${wbHtml}</div>`;
            }

            // ── Deck sheet: the four role cards, and nothing that changes
            //    week to week. The deck is the sheet the guide says to laminate.
            //    Slips follow on their own sheets. ──
            const deckCards = CM_ROLE_ORDER.map(role => {
                const meta = CM_ROLE_META[role];
                return `<div class="cm-rcard">
                    <div class="cm-rhead" style="background:${meta.color}"><span>${meta.icon} ${upper(tl(meta.label))}</span><span>MARS-VET</span></div>
                    <div class="cm-rbody">${L(meta.mission)}</div>
                    <div class="cm-pocket">▼ ${L('tuck')}</div>
                </div>`;
            }).join('');
            sheets.push(`<div class="cm-sheet" data-cm="deck">
                <h4 class="cm-h2">${L('deckTitle')}</h4>
                <p class="cm-deck-note">${L(symmetric ? 'symDeckNote' : 'deckNote')}</p>
                <div class="cm-deck-grid">${deckCards}</div>
            </div>`);
            // The word bank next, so the "cut the quarters and tuck them into the
            // cards" pair still comes off the printer together on a whole-kit
            // run — it is simply a separate sheet, and a weekly one.
            if (wordBankHtml) {
                sheets.push(`<div class="cm-sheet" data-cm="wordbank">
                    <p class="cm-deck-note">${L('wordBankNote')}</p>
                    ${wordBankHtml}
                </div>`);
            }
            // Per-station evidence-slip sheets, right after the deck.
            slipSheets.forEach(s => sheets.push(s));
            // The observer coding sheets last: teacher pages, not handed out.
            observerSheets.forEach(s => sheets.push(s));

            // ── Assembly guide as page 1: teachers reported the loose stack
            // was chaotic — no way to tell what order the pages go in, what
            // prints once vs weekly, or who gets what. ──
            sheets.unshift(`<div class="cm-sheet" data-cm="guide">
                <h4 class="cm-h2">${L('kitGuideTitle')}</h4>
                <p class="cm-brief">${L('kitGuideIntro')}</p>
                <div class="cm-panel"><h4>1 · ${L('kitGuideOnceHdr')}</h4><ul><li>${L('kitGuideOnce')}</li></ul></div>
                <div class="cm-panel"><h4>2 · ${L('kitGuideWeekHdr')}</h4><ul><li>${paper === 'a3'
                    ? L(symmetric ? 'symKitGuideWeekA3' : 'kitGuideWeekA3')
                    : L(symmetric ? 'symKitGuideWeek' : 'kitGuideWeek')}</li></ul></div>
                <div class="cm-panel"><h4>3 · ${L('kitGuideHandHdr')}</h4><ul><li>${L(symmetric ? 'symKitGuideHand' : 'kitGuideHand')}</li><li>${L('kitGuidePairs')}</li>${kitHasLoupe ? `<li>${L('kitGuideCheck')}</li>` : ''}</ul></div>
                ${observerSheets.length ? `<div class="cm-panel"><h4>4 · ${L('kitGuideObsHdr')}</h4><ul><li>${L('kitGuideObs')}</li></ul></div>` : ''}
            </div>`);

            // Kit-order footer on every sheet ("SHEET n / total · what it is")
            // so a dropped or shuffled stack can always be re-sorted.
            const KIT_SHEET_LABELS = {
                guide: L('kitGuideTab'), mat: L('kitMat'), desk: L('kitDesk'),
                quads: L('kitQuads'), report: L('kitReport'), deck: L('kitDeck'),
                wordbank: L('kitWordBank'),
                slips: L(symmetric ? 'symKitSlips' : 'kitSlips'),
                checks: L('kitChecks'),
                observer: L('kitObserver')
            };
            // The assembly guide is a TEACHER instruction sheet, not part of
            // the numbered student kit — it keeps its label but carries no
            // "SHEET n / N" counter. The real kit sheets are numbered 1..N
            // over the non-guide sheets only.
            // The observer coding sheets are teacher pages too, so they are
            // left out of the count like the guide.
            const kitTotal = sheets.filter(h => !/data-cm="(guide|observer)"/.test(h)).length;
            let seq = 0;
            output.innerHTML = sheets.map((html) => {
                const m = html.match(/data-cm="(\w+)"(?:\s+data-station="(\d+)")?/);
                // A part of a run (the check pages among the slips) has a label of its own.
                const part = (html.match(/^<div class="cm-sheet"[^>]*\sdata-part="(\w+)"/) || [])[1];
                const kind = m ? m[1] : '';
                const st = (m && m[2]) ? `${L('station')} ${m[2]} · ` : '';
                const badge = (kind === 'guide' || kind === 'observer')
                    ? `<div class="cm-kitbadge">${kind === 'observer' ? st : ''}${KIT_SHEET_LABELS[kind] || ''}</div>`
                    : `<div class="cm-kitbadge">${L('kitSheet')} ${++seq} / ${kitTotal} · ${st}${KIT_SHEET_LABELS[part || kind] || ''}</div>`;
                return html.replace(/(<div class="cm-sheet"[^>]*>)/, `$1${badge}`);
            }).join('');
        }
        window.generateCaseMats = generateCaseMats;

        // Print window for the mat layout — own @page size per paper choice.
        function printCaseMatsWindow(output, subset) {
            const paper = output.dataset.paper === 'a3' ? 'a3' : 'a4';
            // Print the requested run, not always the whole kit.
            //
            // Selected from a CLONE, so filtering can never mutate what the
            // teacher is looking at on screen: a "Print weekly pages" that emptied
            // the preview would look like it had deleted their kit.
            const want = CM_SUBSETS[subset] || null;
            let bodyHtml = output.innerHTML;
            if (want) {
                const scratch = document.createElement('div');
                scratch.innerHTML = output.innerHTML;
                Array.from(scratch.querySelectorAll('.cm-sheet')).forEach((sheet) => {
                    if (want.indexOf(sheet.getAttribute('data-cm')) === -1) sheet.remove();
                });
                if (!scratch.querySelector('.cm-sheet')) {
                    // Nothing in the run — say so rather than opening a blank
                    // print window, which reads as the browser having failed.
                    mvAlert(hubT('hub.pm.print.nothingInRun',
                        'The kit has no pages for that print run. Generate the cards again, or use Print whole kit.'));
                    return;
                }
                bodyHtml = scratch.innerHTML;
            }
            const printWindow = window.open('', '_blank');
            // window.open returns NULL when a pop-up blocker stops it,
            // and the next line dereferences it. Without a check, the teacher
            // presses Print, nothing happens, and the only trace is a TypeError
            // in a console they will never open. As with the questionnaire's
            // Submit, a control that appears to do nothing must say why.
            if (!printWindow) {
                mvAlert(hubT('hub.print.popupBlocked',
                    'Your browser blocked the print window. Allow pop-ups for the hub, then press Print again.'));
                return;
            }
            printWindow.opener = null;
            printWindow.document.write(`
                <!DOCTYPE html>
                <html>
                <head>
                    <title>MARS-VET Station Case Mats${(typeof mcResearchModeOn === 'function' && mcResearchModeOn()) ? ' (Paper Conditions)' : ''}</title>
                    <style>
                        * { margin: 0; padding: 0; box-sizing: border-box; }
                        @page { size: ${paper === 'a3' ? 'A3 landscape' : 'A4 portrait'}; margin: 8mm; }
                        body { background: #fff; }
                        ${CM_CSS}
                        /* Keep the full-page sheet height at print time (was
                           min-height:0, which collapsed each sheet to its short
                           content inside a full A4 — the lead's "huge empty space"
                           / wasted-paper report). The 272mm/270mm floors are < the
                           ~281mm printable area, so a one-page sheet never spills. */
                        .cm-sheet { border: none; margin: 0; }
                    </style>
                </head>
                <body class="${paper === 'a3' ? 'cm-a3' : 'cm-a4'}">${bodyHtml}</body>
                </html>
            `);
            printWindow.document.close();
            setTimeout(() => printWindow.print(), 300);
        }

        // ==========================================
        // TEACHER CONTROLS FUNCTIONS
        // ==========================================

        // Initialize Firebase for hub
        let db = null;
        if (typeof firebase !== 'undefined' && window.IS_FIREBASE_CONFIGURED) {
            db = MV.fb.ensure({ appCheck: true, onMissingConfig: 'throw' }).db;
        }

        // ==================== CLASS-BASED WEEK SETTINGS ====================

        // Get classes from localStorage. The synthesised default class
        // carries `isDefault: true` so the testing-sandbox detection
        // doesn't fire on a teacher's real class that happens to be
        // named "Default Class".
        function getClasses() {
            const stored = localStorage.getItem('marsvet-classes');
            if (!stored) {
                // Default class if none exist
                return [{ name: 'Default Class', week: 1, isDefault: true }];
            }
            try {
                const parsed = JSON.parse(stored);
                // A stored-but-EMPTY list (e.g. the last class was deleted, or
                // a sync wrote []) must behave like "no classes": the Default
                // Class testing sandbox is always available, otherwise the
                // sidebar shows "No classes" forever and the sandbox can
                // never be selected or reset again.
                if (!Array.isArray(parsed) || parsed.length === 0) {
                    return [{ name: 'Default Class', week: 1, isDefault: true }];
                }
                // Defensive migration: a legacy install that wrote the
                // default without the flag should still be treated as
                // the testing sandbox — but only when the array starts
                // with a single bare "Default Class" entry. A teacher
                // who later created additional classes and renamed the
                // default doesn't keep the flag forever.
                if (parsed.length === 1
                    && parsed[0] && parsed[0].name === 'Default Class'
                    && parsed[0].isDefault === undefined) {
                    parsed[0].isDefault = true;
                }
                return parsed;
            } catch (e) {
                console.warn('[getClasses] localStorage parse failed:', e);
                return [{ name: 'Default Class', week: 1, isDefault: true }];
            }
        }

        // Save classes to localStorage
        function saveClasses(classes, changed, removed = false, previousName = null) {
            // Stamp each class with its pseudonymised C## spec id BEFORE
            // persisting. The student app uses cls.specId to match its
            // team.classId without needing the teacher's local pseudonym
            // mapping. lookupClassroomPseudoId is read-only; if no mapping
            // exists yet, fall back to getClassroomPseudoId which assigns
            // one (idempotent — same name always returns the same id).
            const ownerUid = window.currentTeacher?.uid || null;
            const stamped = (Array.isArray(classes) ? classes : []).map(c => {
                if (!c || typeof c !== 'object' || !c.name) return c;
                // firestore.rules range-checks the per-class settings, and one
                // bad value refuses the WHOLE list.
                let out = mcSanitiseClassSettings(c);
                // Stamp ownership so a future merge/repair can tell whose
                // class an entry is (the per-teacher doc already implies it,
                // but entries get copied into localStorage and exports).
                if (!out.ownerUid && ownerUid) {
                    out = Object.assign({}, out, { ownerUid });
                }
                // The Default Class sandbox is pinned to a fixed reserved id
                // (C00). Force it here so any class object persisted with a
                // STALE allocation-order specId (from before the id was pinned)
                // is healed — otherwise startClassSession would prefer that
                // stale specId and the live session would never match the
                // student's team. Done before the `out.specId` short-circuit.
                if (typeof PseudonymisedIds !== 'undefined' && PseudonymisedIds
                    && out.isDefault === true
                    && out.name === PseudonymisedIds.DEFAULT_CLASSROOM_NAME) {
                    if (out.specId !== PseudonymisedIds.DEFAULT_CLASSROOM_ID) {
                        out = Object.assign({}, out, { specId: PseudonymisedIds.DEFAULT_CLASSROOM_ID });
                    }
                    return out;
                }
                if (out.specId) return out;
                let specId = null;
                if (typeof PseudonymisedIds !== 'undefined' && PseudonymisedIds) {
                    try {
                        if (typeof PseudonymisedIds.lookupClassroomPseudoId === 'function') {
                            specId = PseudonymisedIds.lookupClassroomPseudoId(c.name);
                        }
                        if (!specId && typeof PseudonymisedIds.getClassroomPseudoId === 'function') {
                            mcBumpClassIds(classes); specId = PseudonymisedIds.getClassroomPseudoId(c.name);
                        }
                    } catch (e) { /* ignore */ }
                }
                return specId ? Object.assign({}, out, { specId }) : out;
            });

            localStorage.setItem('marsvet-classes', JSON.stringify(stamped));
            // Also sync to the teacher's OWN Firestore doc. The sync used to
            // write the single global settings/classes doc, which made class
            // storage single-tenant: every save overwrote the WHOLE shared
            // array, so one teacher's save clobbered every other teacher's
            // classes (and their next-device login hydrated the clobbered
            // list). teacherClasses/{uid} is owner-writable only — see
            // firestore.rules. Merge only the changed class into the latest list.
            if (!db || !ownerUid) return Promise.resolve(true);
            const ref = db.collection('teacherClasses').doc(ownerUid);
            const entry = removed ? changed : stamped.find(c => c && c.name === changed.name);
            const payload = list => ({ classes: list, ownerUid, updatedAt: new Date().toISOString() });
            const write = db.runTransaction(async tx => {
                const snap = await tx.get(ref);
                const remote = snap.exists && snap.data().classes;
                if (!Array.isArray(remote)) {
                    tx.set(ref, payload(stamped));
                    return;
                }
                const list = remote.slice();
                const index = list.findIndex(c => c && (entry.specId && c.specId
                    ? c.specId === entry.specId : c.name === (previousName || entry.name)));
                if (removed) {
                    if (index >= 0) list.splice(index, 1);
                } else if (index >= 0) list[index] = entry;
                else list.push(entry);
                tx.set(ref, payload(list));
            }).catch(err => {
                if (err.code === 'unavailable' || (typeof navigator !== 'undefined' && navigator.onLine === false && err.code !== 'permission-denied')) {
                    return ref.set(payload(stamped));
                }
                throw err;
            });
            return hubWithTimeout(write, HUB_SAVE_TIMEOUT_MS).then(() => true, err => {
                if (err.message === 'timeout') mvToast(hubT('hub.mc.settings.syncing', 'Saved on the device, syncing…'));
                else mvAlert(hubT('hub.mc.settings.saveFailed', 'Could not save the class online. Please try again.'));
                return err.message === 'timeout' ? null : false;
            });
        }

        // Raise the device's C## mint counter past every in-range id the
        // class list carries, before saveClasses mints one. Ids minted on
        // another browser of the same teacher arrive through teacherClasses with
        // no entry in the local device's name → C## map, and the local counter
        // restarts at 1 — so a class created here took an id the list already
        // carried, and its Teams tab listed the other class's teams. Reserved
        // ids above the device range (the PX Demo class's C90) are ignored:
        // the counter can never reach them.
        function mcBumpClassIds(classes) {
            try {
                if (typeof PseudonymisedIds === 'undefined' || !PseudonymisedIds
                    || typeof PseudonymisedIds.bumpClassroomCounterTo !== 'function') return;
                let maxNum = 0;
                (Array.isArray(classes) ? classes : []).forEach((c) => {
                    const m = /^C(\d+)$/.exec((c && typeof c === 'object' && c.specId) || '');
                    const n = m ? parseInt(m[1], 10) : 0;
                    if (n > maxNum && n <= PseudonymisedIds.MAX_CLASSROOMS) maxNum = n;
                });
                if (maxNum) PseudonymisedIds.bumpClassroomCounterTo(maxNum + 1);
            } catch (e) { /* no mapping store — minting below still works */ }
        }

        // ==================== MY CLASSES (class-centric view) ====================
        //
        // Shell for the new class-centric teacher UX. Phase 1 only renders the
        // sidebar, the selection header, and empty sub-tab placeholders.
        // Subsequent phases will fill in each sub-tab.

        // The class detail view is a tab strip (Teams · Session · Grading ·
        // Settings) with no separate "overview". A class opens on Teams, or on
        // Session while its lesson runs (mcDefaultTabFor); Settings comes last
        // (a class that opened on its settings form, research and scoring
        // jargon first, is the wrong first impression).
        let mcActiveSubtab = 'teams';
        // True once the teacher has picked a tab: a lesson found after the
        // page loaded then does not take them away from it.
        let mcTabChosen = false;
        let mcInitialized = false;

        function mcIsVerificationClass(cls) {
            if (!cls || !cls.name) return false;
            if (cls.name === 'verification') return true;
            // Also filter by pseudonymised spec id if an existing mapping
            // resolves to 'verification'. Use the lookup-only path so the
            // hot sidebar-render function never triggers a fresh allocation
            // (which would spam the console with "Maximum classroom count
            // exceeded" once the research cap of 4 classrooms is reached).
            if (typeof PseudonymisedIds !== 'undefined' &&
                PseudonymisedIds &&
                typeof PseudonymisedIds.lookupClassroomPseudoId === 'function') {
                try {
                    const id = PseudonymisedIds.lookupClassroomPseudoId(cls.name);
                    if (id === 'verification') return true;
                } catch (e) { /* ignore */ }
            }
            return false;
        }

        // ---- One rule for naming a class, wherever it is shown ------------
        // The class list, the class header, and the Session and Grading
        // headers each printed the name their own way: an ellipsis cut
        // "Demo class (Tourism)" to "Demo class (Touri…", the header said
        // "— Week 1" where the list said "W1", and nothing showed the sector
        // unless the teacher had typed it into the name. Display only: the
        // name stays the class's key (condition pins, the session slot, track
        // inference), so nothing here renames a class.
        function mcClassRecord(name) {
            try {
                return (getClasses() || []).find(c => c && c.name === name) || null;
            } catch (e) { return null; }
        }
        function mcIsSandboxClass(cls) {
            return !!(cls && cls.isDefault === true && cls.name === 'Default Class');
        }
        // The class's subject, as the registry knows it: the stored track,
        // else the one the name implies (mcV2InferTrack), with the legacy
        // 'hvac' key mapped to the built-in subject's id.
        function mcClassSubjectId(cls) {
            if (!cls) return null;
            const track = cls.track || (typeof mcV2InferTrack === 'function' ? mcV2InferTrack(cls.name) : null);
            if (!track) return null;
            return track === 'hvac' ? 'hvac-refrigeration' : track;
        }
        function mcClassSectorLabel(cls) {
            const id = mcClassSubjectId(cls);
            if (!id || !window.SubjectsRegistry || !SubjectsRegistry.get(id)) return '';
            const lang = (window.HubI18n && HubI18n.getLanguage) ? HubI18n.getLanguage() : 'en';
            return SubjectsRegistry.labelFor(id, lang);
        }
        // The sector line under a name that does not already say it.
        function mcClassSectorNote(cls) {
            const label = mcClassSectorLabel(cls);
            if (!label) return '';
            const s = SubjectsRegistry.get(mcClassSubjectId(cls)) || {};
            const names = [label, s.name && s.name.en, s.name && s.name.el]
                .filter(Boolean).map(n => String(n).toLowerCase());
            const lower = String(cls.name || '').toLowerCase();
            return names.some(n => lower.indexOf(n) !== -1) ? '' : label;
        }
        function mcClassWeekBadge(cls, opts) {
            // ' stays as it is, as it always has: the badge goes to other functions' markup.
            const esc = (s) => MV.html.escape(s, { apostrophe: false });
            // The badge is read out by its full name ("Week 1"), not "W 1".
            if (mcIsSandboxClass(cls)) {
                const t = hubT('hub.mc.cls.sandboxBadge', 'Testing sandbox');
                // Words in a header (the first class screen a new teacher sees),
                // the compact glasses in the class list.
                if (opts && opts.long) {
                    return `<span class="mc-week-badge"><span class="micon micon-glasses" aria-hidden="true"></span> ${esc(t)}</span>`;
                }
                return `<span class="mc-week-badge" role="img" aria-label="${esc(t)}" title="${esc(t)}"><span class="micon micon-glasses" aria-hidden="true"></span></span>`;
            }
            const week = cls && Number.isInteger(cls.week) ? cls.week : 1;
            const full = week === 0
                ? hubT('hub.mc.cls.week0', 'Training')
                : hubT('hub.mc.cls.weekN', 'Week {n}').replace('{n}', week);
            // Week 0 reads "Training", in the badge too.
            return `<span class="mc-week-badge" role="img" aria-label="${esc(full)}" title="${esc(full)}">${week === 0 ? esc(full) : esc(hubT('hub.mc.cls.weekShort', 'W{n}').replace('{n}', week))}</span>`;
        }
        // The name (escaped), its sector note, and the week badge, as HTML.
        function mcClassLabelHtml(name, opts) {
            const o = opts || {};
            // ' stays as it is, as it always has: the label goes to other functions' markup.
            const esc = (s) => MV.html.escape(s, { apostrophe: false });
            const cls = mcClassRecord(name) || { name: name };
            const note = o.sector === false ? '' : mcClassSectorNote(cls);
            const label = `<span class="mc-class-label">${o.icon ? '<span class="micon micon-book-open" aria-hidden="true"></span> ' : ''}${esc(name)}`
                + (note ? `<span class="mc-class-sector">${esc(note)}</span>` : '') + '</span>';
            return o.badge === false ? label : label + ' ' + mcClassWeekBadge(cls, { long: o.longBadge === true });
        }

        function mcRenderClassList() {
            const container = document.getElementById('mc-class-list');
            if (!container) return;

            const all = getClasses() || [];
            const classes = all.filter(c => !mcIsVerificationClass(c));

            if (classes.length === 0) {
                container.innerHTML = '<p style="color: var(--text-light); font-style: italic; font-size: 0.9rem;">No classes — click <strong>+ New class</strong> below to create your first one.</p>';
                return;
            }

            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            container.innerHTML = classes.map(cls => {
                const isActive = cls.name === selected;
                const bg = isActive ? 'var(--primary)' : '#F7F9FB';
                const fg = isActive ? 'white' : 'var(--text)';
                const weight = isActive ? '600' : '500';
                // The name reaches mcSelectClass through a data attribute,
                // HTML-escaped, and is never spliced into the handler's code:
                // the browser decodes the attribute, so a name holding a quote
                // or the text &#39; cannot end a string and run as script.
                // The name in full (it wraps), its sector when the name does
                // not hold it, and the week badge every header shares
                // (mcClassLabelHtml). Sandbox rows show a glasses badge
                // instead of "W1" — the week pointer doesn't gate the student
                // app there (MARS-1234).
                const labelHtml = mcClassLabelHtml(cls.name, { icon: true, badge: false });
                const rowTag = mcClassWeekBadge(cls);
                return `
                    <button
                        type="button"
                        class="mc-class-btn${isActive ? ' active' : ''}"
                        data-class-name="${mcV2Escape(cls.name)}" data-on-click="mcSelectClass(this.dataset.className)"
                        style="
                            text-align: left;
                            padding: 10px 12px;
                            border: 1px solid ${isActive ? 'var(--primary)' : '#E1E7ED'};
                            background: ${bg};
                            color: ${fg};
                            border-radius: 8px;
                            cursor: pointer;
                            font-size: 0.9rem;
                            font-weight: ${weight};
                            display: flex;
                            justify-content: space-between;
                            align-items: center;
                            gap: 8px;
                        "
                    >
                        ${labelHtml}
                        ${rowTag}
                    </button>
                `;
            }).join('');
        }

        // The tab a class opens on: Session while its lesson runs, else Teams.
        function mcDefaultTabFor(name) {
            try {
                if (name && currentSession && currentSession.className === name
                    && currentSession.state !== SESSION_STATES.ENDED) return 'session';
            } catch (e) { /* no session slot yet: Teams */ }
            return 'teams';
        }

        function mcSelectClass(name) {
            if (!window.AppState) return;
            // Another class opens on its own first tab; a click on the class
            // already open keeps the tab the teacher is on.
            if (name !== AppState.getSelectedClassName()) {
                mcActiveSubtab = mcDefaultTabFor(name);
                mcTabChosen = false;
            }
            AppState.setSelectedClass(name);
            // Listeners re-render header + active sub-tab; explicitly refresh the
            // sidebar so the newly-selected item picks up the active style.
            mcRenderClassList();
            // On a phone the class opens below its list: bring it into view
            // (otherwise only the button turns dark and nothing seems to happen).
            try {
                if (window.matchMedia && window.matchMedia('(max-width: 699px)').matches) {
                    const detail = document.getElementById('mc-detail');
                    if (detail && typeof detail.scrollIntoView === 'function') detail.scrollIntoView({ block: 'start' });
                }
            } catch (e) { /* the page stays where it is */ }
        }

        // #my-classes carries .mc-has-class while a class is open. On a phone
        // it decides what the page leaves out: with a class open, the
        // introduction that asks for one; with none, the class column, whose
        // "Select a class to begin" and empty card repeated that introduction.
        function mcMarkClassOpen(selected) {
            const root = document.getElementById('my-classes');
            if (root) root.classList.toggle('mc-has-class', !!selected);
        }

        function mcRenderDetailHeader() {
            const titleEl = document.getElementById('mc-detail-title');
            const subtitleEl = document.getElementById('mc-detail-subtitle');
            if (!titleEl || !subtitleEl) return;

            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            mcMarkClassOpen(selected);

            if (!selected) {
                titleEl.textContent = hubT('hub.mc.detailPlaceholder', 'Select a class to begin');
                titleEl.style.color = 'var(--text-light)';
                titleEl.style.fontWeight = '500';
                subtitleEl.textContent = '';
                mcV2RenderClassTabs();
                return;
            }

            const specId = (window.AppState && AppState.getSelectedClassSpecId) ? AppState.getSelectedClassSpecId() : null;

            // The class list's own rule: full name, sector, week badge (the
            // sandbox's badge is the glasses, since it ignores the week
            // pointer on the student app).
            titleEl.innerHTML = mcClassLabelHtml(selected, { longBadge: true });
            titleEl.style.color = 'var(--text)';
            titleEl.style.fontWeight = '600';
            // The research ID is a study control: research mode only. Its inline
            // & < escape is left as written (element text needs no more).
            subtitleEl.innerHTML = specId && specId !== selected
                ? `<span class="mv-research-only">${hubT('hub.mc.detail.researchId', 'Research ID: {id}').replace('{id}', String(specId).replace(/&/g, '&amp;').replace(/</g, '&lt;'))}</span>`
                : '';
            mcV2RenderClassTabs();
        }

        // Shows a single section pane. Driven by the class-view tab strip
        // (mcV2ShowTab → mcV2DeepLinkToSubtab); keeps the pane-rendering
        // side effects centralised.
        function mcSwitchSubtab(name) {
            if (!name) return;
            mcActiveSubtab = name;

            document.querySelectorAll('#my-classes .mc-subtab-content').forEach(pane => {
                pane.classList.remove('active');
                pane.style.display = 'none';
            });
            const active = document.getElementById(`mc-sub-${name}`);
            if (active) {
                active.classList.add('active');
                active.style.display = '';
            }

            mcRenderActiveSubtab();
        }

        // ---------- Analytics Hub sub-tab switcher ----------
        // Panes: '#analytics' (LA Dashboard), '#leaderboard', '#data' (Data Collection).
        // On first view of the leaderboard pane, lazily initialise LeaderboardSystem.
        let leaderboardInitialized = false;
        function ahSwitchSubtab(name, btn) {
            if (!name) return;

            document.querySelectorAll('#analytics-hub .ah-subtabs [data-ah-tab]').forEach(b => {
                b.classList.toggle('active', b.dataset.ahTab === name);
            });

            document.querySelectorAll('#analytics-hub .ah-subtab-content').forEach(pane => {
                pane.style.display = 'none';
            });
            const active = document.getElementById(name);
            if (active) active.style.display = '';

            // Belt-and-braces for callers that reach the LA pane without going
            // through showTab('analytics-hub') — the iframe is lazy-loaded.
            if (name === 'analytics') ensureDashboardFrameLoaded();

            if (name === 'leaderboard') {
                // Re-init on every open so the board reflects the CURRENTLY
                // selected class (the old one-time latch meant switching classes
                // never re-scoped or re-rendered the leaderboard).
                if (window.LeaderboardSystem && window.LeaderboardUI) {
                    const lbName = (window.AppState && AppState.getSelectedClassName) ? AppState.getSelectedClassName() : null;
                    const lbSpec = (window.AppState && AppState.getSelectedClassSpecId) ? AppState.getSelectedClassSpecId() : null;
                    // The class's Leaderboard scoring preset; Standard while
                    // a research condition is pinned (the Settings row's lock).
                    LeaderboardSystem.init({ classId: lbSpec || 'default-class', className: lbName,
                        weights: mcLeaderboardPresetFor(lbName) });
                    LeaderboardUI.renderTeacherDashboard('teacher-leaderboard-container');
                    leaderboardInitialized = true;
                }
            }
        }
        window.ahSwitchSubtab = ahSwitchSubtab;

        // ---------- Content Library sub-tab switcher ----------
        // Panes: '#content-editor' (Scenarios), '#subjects-manager' (Subjects),
        // '#instructional-materials' (Print Materials).
        function clSwitchSubtab(name, btn) {
            if (!name) return;

            document.querySelectorAll('#content-library .cl-subtabs [data-cl-tab]').forEach(b => {
                b.classList.toggle('active', b.dataset.clTab === name);
            });

            document.querySelectorAll('#content-library .cl-subtab-content').forEach(pane => {
                pane.style.display = 'none';
            });
            const active = document.getElementById(name);
            if (active) active.style.display = '';

            if (name === 'content-editor') renderStoryDrafts();
            if (name === 'subjects-manager') renderSubjectsManager();
            if (name === 'scene-builder') renderSceneBuilder();
        }
        window.clSwitchSubtab = clSwitchSubtab;

        // ==========================================
        // SUBJECTS MANAGER (registry of specializations)
        // ==========================================
        // CRUD UI over js/subjects-registry.js. Any teacher can create a
        // subject (owner-stamped via createdBy); the two built-ins render
        // locked. With Firestore unavailable (local/demo mode) subjects are
        // kept in the registry's localStorage cache so the authoring flow
        // stays demonstrable offline.

        let subjectEditingId = null; // null = creating a new subject

        function subjT(key, fallback) {
            return (typeof window.i18nT === 'function') ? window.i18nT(key, fallback) : fallback;
        }

        function subjLang() {
            return (window.HubI18n && typeof HubI18n.getLanguage === 'function')
                ? HubI18n.getLanguage() : 'en';
        }

        function subjectsStatus(msg, kind) {
            const el = document.getElementById('subjects-status');
            if (!el) return;
            el.textContent = msg || '';
            el.style.color = kind === 'error' ? '#96201A' : kind === 'success' ? '#1F7A4D' : 'var(--text-light)';
        }

        function renderSubjectsManager() {
            const listEl = document.getElementById('subjects-list');
            if (!listEl || !window.SubjectsRegistry) return;

            const lang = subjLang();
            const esc = mcV2Escape; // hoisted in the same script
            const subjects = SubjectsRegistry.list({ includeInactive: true });

            // The Week 0 training course is a scenario inside every subject
            // bucket, not a subject of its own — surface it here as a locked
            // row so teachers can see it exists, without making it pickable
            // for classes or publishable from the wizard.
            const w0 = (typeof SCENARIOS_DATA !== 'undefined' && SCENARIOS_DATA['hvac-refrigeration'])
                ? (SCENARIOS_DATA['hvac-refrigeration'].scenarios || []).find(s => s && s.id === 'week0-ministry-01')
                : null;
            const w0Name = esc((w0 && w0.name && (w0.name[lang] || w0.name.en)) || 'The Ministry of Augmentation');
            const trainingRow = `
                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; border: 1px solid #E1E7ED; border-radius: 8px; padding: 12px 16px; background: white;">
                        <span style="display: inline-flex; align-items: center; gap: 10px; min-width: 0;">
                            <span style="display: inline-flex; align-items: center; gap: 6px; background: #3E4A57; color: white; border-radius: 4px; padding: 3px 10px; font-family: 'Roboto Condensed', 'Arial Narrow', sans-serif; font-weight: 700; font-size: 0.75rem; letter-spacing: 0.07em;">${esc(subjT('hub.subj.trainingChip', 'Training'))}</span>
                            <span style="min-width: 0;">
                                <strong style="display: block; font-size: 0.95rem;">${w0Name}</strong>
                            </span>
                        </span>
                        <span style="display: inline-flex; align-items: center; gap: 10px; flex-shrink: 0;"><span style="display: inline-flex; align-items: center; gap: 4px; border: 1px solid #B6C0CA; color: #3E4A57; border-radius: 4px; padding: 2px 8px; font-size: 0.75rem; font-family: 'Roboto Condensed', 'Arial Narrow', sans-serif; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;"><span class="micon micon-lock" aria-hidden="true"></span> ${esc(subjT('hub.subj.tag.builtin', 'Built-in'))}</span></span>
                    </div>`;

            listEl.innerHTML = trainingRow + subjects.map(s => {
                const name = esc((s.name && (s.name[lang] || s.name.en)) || s.id);
                const inactive = s.active === false;
                // A colour only: the value lands in a style attribute, where any
                // other text could add declarations (a background image that
                // calls out to another site).
                const trackColor = /^#[0-9A-Fa-f]{3,8}$/.test(String(s.trackColor || '')) ? s.trackColor : '#3E4A57';
                const chip = `<span style="display: inline-flex; align-items: center; gap: 6px; background: ${trackColor}; color: white; border-radius: 4px; padding: 3px 10px; font-family: 'Roboto Condensed', 'Arial Narrow', sans-serif; font-weight: 700; font-size: 0.75rem; letter-spacing: 0.07em;" translate="no">${esc(SubjectsRegistry.shortCodeFor(s.id))}</span>`;
                const tag = s.builtin
                    ? `<span style="display: inline-flex; align-items: center; gap: 4px; border: 1px solid #B6C0CA; color: #3E4A57; border-radius: 4px; padding: 2px 8px; font-size: 0.75rem; font-family: 'Roboto Condensed', 'Arial Narrow', sans-serif; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;"><span class="micon micon-lock" aria-hidden="true"></span> ${esc(subjT('hub.subj.tag.builtin', 'Built-in'))}</span>`
                    : inactive
                        ? `<span style="display: inline-flex; align-items: center; gap: 4px; border: 1px solid #B6C0CA; color: #3E4A57; border-radius: 4px; padding: 2px 8px; font-size: 0.75rem; font-family: 'Roboto Condensed', 'Arial Narrow', sans-serif; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;">${esc(subjT('hub.subj.tag.hidden', 'Hidden from students'))}</span>`
                        : '';
                const actions = s.builtin ? '' : `
                    <span style="display: inline-flex; gap: 6px;">
                        <button type="button" class="btn btn-outline" style="padding: 5px 10px; font-size: 0.8rem;" data-subject-action="edit" data-subject-id="${esc(s.id)}"><span class="micon micon-pencil-line" aria-hidden="true"></span> ${esc(subjT('hub.subj.btn.edit', 'Edit'))}</button>
                        <button type="button" class="btn btn-outline" style="padding: 5px 10px; font-size: 0.8rem; color: #96201A; border-color: #E7B9B5;" data-subject-action="delete" data-subject-id="${esc(s.id)}"><span class="micon micon-trash-2" aria-hidden="true"></span> ${esc(subjT('hub.subj.btn.delete', 'Delete'))}</button>
                    </span>`;
                const next = subjectOnPath(s) ? subjectNextWords(s.id) : null;
                const nextLine = !next ? '' : `
                        <div class="hub-next">
                            <span>${esc(next.text)}</span>${next.button ? `
                            <button type="button" class="btn btn-primary" data-subject-action="next" data-subject-id="${esc(s.id)}">${esc(next.button)} <span aria-hidden="true">→</span></button>` : ''}
                        </div>`;
                return `
                    <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; border: 1px solid #E1E7ED; border-radius: 8px; padding: 12px 16px; background: ${inactive ? '#F7F9FB' : 'white'};${inactive ? ' opacity: 0.75;' : ''}">
                        <span style="display: inline-flex; align-items: center; gap: 10px; min-width: 0;">
                            ${chip}
                            <span style="min-width: 0;">
                                <strong style="display: block; font-size: 0.95rem;">${name}</strong>
                            </span>
                        </span>
                        <span style="display: inline-flex; align-items: center; gap: 10px; flex-shrink: 0;">${tag}${actions}</span>${nextLine}
                    </div>`;
            }).join('');

            // Listeners, not an inline handler with the id spliced into a
            // quoted string: a subject id is
            // whatever the teacher who created it typed, and the browser
            // decodes HTML escapes in an attribute BEFORE running it as script,
            // so no escaping makes an id safe inside that string. Any activated
            // teacher could otherwise run script in another teacher's (or the
            // admin's) hub with an id like  x');alert(1);('
            listEl.querySelectorAll('button[data-subject-action]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-subject-id');
                    const action = btn.getAttribute('data-subject-action');
                    if (action === 'delete') deleteSubject(id);
                    else if (action === 'next') subjectGoNext(id);
                    else openSubjectEditor(id);
                });
            });

            // Refresh from Firestore in the background; re-render on change.
            if (!renderSubjectsManager._subscribed) {
                renderSubjectsManager._subscribed = true;
                SubjectsRegistry.subscribe(() => renderSubjectsManager());
                SubjectsRegistry.load();
            }
        }
        window.renderSubjectsManager = renderSubjectsManager;

        // ==========================================
        // THE PATH OF A TEACHER'S OWN SUBJECT
        // ==========================================
        // A new subject needs four things, made on four screens: the subject
        // (Subjects), a story (Scenario editor), the story's scene (Scene
        // Builder) and a class that teaches it (My Classes; a class keeps the
        // subject it was created with). No screen used to name the next one,
        // and the Scene Builder listed only stories that exist, so a teacher
        // with a new subject found HVAC and Tourism there and nothing else.
        // Each screen now offers the next one as a single button, worked out
        // from what the teacher already has.

        /** The teacher's stories in a subject (never the training scenario every subject shares). */
        function subjectStories(id) {
            const bucket = typeof SCENARIOS_DATA !== 'undefined' ? SCENARIOS_DATA[id] : null;
            return ((bucket && bucket.scenarios) || []).filter(s => s && s.specialization === id);
        }

        /** A subject the teacher works on: one they made, or have a story in. Every teacher sees every subject, and another teacher's is not theirs to finish. */
        function subjectOnPath(s) {
            if (!s || s.builtin || s.active === false) return false;
            return (!!s.createdBy && s.createdBy === customScenarioOwnerUid()) || subjectStories(s.id).length > 0;
        }

        /** A scene made in the Scene Builder leaves its id on the story's station. */
        function storyHasScene(story) {
            return ((story && story.locations) || []).some(l => l && l.customSceneId);
        }

        /** What a teacher-made subject still needs: step 'story', 'scene', 'class' or 'done'. */
        function subjectNextStep(id) {
            const stories = subjectStories(id);
            if (!stories.length) return { step: 'story' };
            if (!stories.some(storyHasScene)) return { step: 'scene', story: stories[stories.length - 1] };
            return { step: (getClasses() || []).some(c => mcClassSubjectId(c) === id) ? 'done' : 'class' };
        }

        /** The next step in words: the line of text and, until the path is complete, its button. */
        function subjectNextWords(id) {
            const next = subjectNextStep(id);
            const at = (n) => subjT('hub.subj.next.at', 'Step {n} of 4.').replace('{n}', n) + ' ';
            if (next.step === 'story') return {
                text: at(2) + subjT('hub.subj.next.story', 'Students need a story in it first.'),
                button: subjT('hub.subj.next.storyBtn', 'Write its first story') };
            if (next.step === 'scene') return {
                text: at(3) + subjT('hub.subj.next.scene', 'The story “{title}” has no scene yet.')
                    .replace('{title}', () => hubText(next.story.name)),
                button: subjT('hub.subj.next.sceneBtn', 'Build its scene') };
            if (next.step === 'class') return {
                text: at(4) + subjT('hub.subj.next.class', 'No class teaches the subject yet.'),
                button: subjT('hub.subj.next.classBtn', 'Create a class for it') };
            return { text: subjT('hub.subj.next.done',
                'Ready. Start a lesson in its class, and the students who join get your story.'), button: '' };
        }

        function subjectGoNext(id) {
            const next = subjectNextStep(id);
            if (next.step === 'story') startStoryFor(id);
            else if (next.step === 'scene') openSceneBuilderFor(next.story.id);
            else if (next.step === 'class') openClassFor(id);
        }

        /** The Scenario editor on a new story, its subject chosen. A draft the teacher decides to keep stays as it is. */
        async function startStoryFor(subjectId) {
            clSwitchSubtab('content-editor');
            await showStoryMode('create');
            if (storyDraftId && storyWizardState() !== savedStoryState) { showStoryMode('create', true); return; }
            const select = document.getElementById('story-specialization');
            if (select && [...select.options].some(o => o.value === subjectId)) select.value = subjectId;
            applyStoryExamples();
            goToStep(1);
            document.getElementById('story-title')?.focus();
        }

        /** The Scene Builder on a story, and on one of its stations when given. */
        function openSceneBuilderFor(scenarioId, locationId) {
            clSwitchSubtab('scene-builder');
            const story = document.getElementById('sb-scenario-select');
            if (!story || ![...story.options].some(o => o.value === scenarioId)) return;
            story.value = scenarioId;
            sbSelectScenario();
            const place = document.getElementById('sb-location-select');
            if (locationId && place && [...place.options].some(o => o.value === locationId)) {
                place.value = locationId;
                sbSelectLocation();
            }
            document.getElementById('sb-library-btn')?.focus();
        }

        /** The New class form with the subject chosen. */
        function openClassFor(subjectId) {
            gotoTab('my-classes');
            mcV2OpenCreateClassModal();
            const subject = [...document.getElementsByName('mc-v2-track')].find(r => r.value === subjectId);
            if (subject) subject.checked = true;
        }

        /** The buttons of Help's "A new subject in 4 steps". */
        function subjHelpGo(step) {
            if (step === 'class') { gotoTab('my-classes'); mcV2OpenCreateClassModal(); return; }
            gotoTab('content-library');
            if (step === 'subject') openSubjectEditor();
            else if (step === 'story') { clSwitchSubtab('content-editor'); showStoryMode('create'); }
            else if (step === 'scene') clSwitchSubtab('scene-builder');
        }
        window.subjHelpGo = subjHelpGo;

        /** A line of text with the one button that follows from it; no text empties the box. */
        function hubNextStep(hostId, text, button, go) {
            const host = document.getElementById(hostId);
            if (!host) return;
            host.textContent = '';
            host.hidden = !text;
            if (!text) return;
            const line = document.createElement('span');
            line.textContent = text;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-primary';
            btn.textContent = button + ' ';
            const arrow = document.createElement('span');
            arrow.setAttribute('aria-hidden', 'true');
            arrow.textContent = '→';
            btn.appendChild(arrow);
            btn.addEventListener('click', go);
            host.appendChild(line);
            host.appendChild(btn);
        }

        // The examples in the story steps suit the chosen subject: HVAC keeps
        // its own, and every other subject gets examples from no one trade.
        // The field's key is swapped, not its text alone, so a change of
        // language keeps the right example.
        const STORY_EXAMPLES = {
            'hub.ce.ph.scenarioTitle': 'hub.ce.ph.any.scenarioTitle',
            'hub.ce.ph.charDesc': 'hub.ce.ph.any.charDesc',
            'hub.ce.row.ph.charDesc': 'hub.ce.ph.any.charDesc',
            'hub.ce.ph.locName1': 'hub.ce.ph.any.locName1',
            'hub.ce.ph.locName2': 'hub.ce.ph.any.locName2',
            'hub.ce.ph.decisionOptions': 'hub.ce.ph.any.decisionOptions',
            'hub.ce.ph.instructions': 'hub.ce.ph.any.instructions',
            'hub.ce.ph.scaffHigh': 'hub.ce.ph.any.scaffHigh',
            'hub.ce.ph.scaffHighHints': 'hub.ce.ph.any.scaffHighHints',
            'hub.ce.ph.scaffLow': 'hub.ce.ph.any.scaffLow'
        };
        function applyStoryExamples() {
            const chosen = document.getElementById('story-specialization')?.value;
            const hvac = !chosen || chosen === 'hvac-refrigeration';
            document.querySelectorAll('#story-wizard [data-i18n-placeholder]').forEach(el => {
                const own = el.dataset.example || el.getAttribute('data-i18n-placeholder');
                if (!STORY_EXAMPLES[own]) return;
                el.dataset.example = own;
                const key = hvac ? own : STORY_EXAMPLES[own];
                el.setAttribute('data-i18n-placeholder', key);
                el.placeholder = hubT(key, el.placeholder);
            });
        }

        function renderSubjectColorSwatches(selectedHex) {
            const host = document.getElementById('subject-color-swatches');
            if (!host || !window.SubjectsRegistry) return;
            const lang = subjLang();
            host.innerHTML = SubjectsRegistry.TRACK_PALETTE.map((c, i) => {
                const checked = selectedHex ? c.hex === selectedHex : i === 2; // default engineer-blue
                const cname = (c.name && (c.name[lang] || c.name.en)) || c.id;
                return `
                    <label style="display: inline-flex; align-items: center; gap: 6px; border: 1px solid ${checked ? c.hex : '#B6C0CA'}; border-radius: 6px; padding: 6px 10px; cursor: pointer; background: white;">
                        <input type="radio" name="subject-color" value="${c.hex}" ${checked ? 'checked' : ''} style="position: absolute; opacity: 0; pointer-events: none;" aria-label="${cname}">
                        <span aria-hidden="true" style="width: 16px; height: 16px; border-radius: 50%; background: ${c.hex}; display: inline-block;"></span>
                        <span style="font-size: 0.8rem;">${cname}</span>
                    </label>`;
            }).join('');
            // Re-render on change so the selected border highlights.
            host.querySelectorAll('input[name="subject-color"]').forEach(input => {
                input.addEventListener('change', () => renderSubjectColorSwatches(input.value));
            });
        }

        function openSubjectEditor(id) {
            if (!window.SubjectsRegistry) return;
            const editor = document.getElementById('subject-editor');
            const heading = document.getElementById('subject-editor-heading');
            const errEl = document.getElementById('subject-editor-error');
            if (!editor) return;

            subjectEditingId = id || null;
            const existing = id ? SubjectsRegistry.get(id) : null;
            if (id && (!existing || existing.builtin)) return; // built-ins are locked

            document.getElementById('subject-name-en').value = existing ? (existing.name.en || '') : '';
            document.getElementById('subject-name-el').value = existing ? (existing.name.el || '') : '';
            document.getElementById('subject-short-code').value = existing ? (existing.shortCode || '') : '';
            document.getElementById('subject-active').checked = existing ? existing.active !== false : true;
            document.getElementById('subject-active-row').style.display = existing ? 'flex' : 'none';
            renderSubjectColorSwatches(existing ? existing.trackColor : null);
            if (heading) heading.textContent = existing
                ? subjT('hub.subj.editor.editTitle', 'Edit subject')
                : subjT('hub.subj.editor.createTitle', 'New subject');
            if (errEl) errEl.style.display = 'none';

            editor.style.display = 'block';
            document.getElementById('subject-name-en').focus();
        }
        window.openSubjectEditor = openSubjectEditor;

        function closeSubjectEditor() {
            const editor = document.getElementById('subject-editor');
            if (editor) editor.style.display = 'none';
            subjectEditingId = null;
        }
        window.closeSubjectEditor = closeSubjectEditor;

        // Auto-suggest the short code from the English name while creating.
        document.addEventListener('DOMContentLoaded', () => {
            const nameEn = document.getElementById('subject-name-en');
            const code = document.getElementById('subject-short-code');
            if (nameEn && code) {
                nameEn.addEventListener('input', () => {
                    if (!subjectEditingId && !code.dataset.touched) {
                        code.value = SubjectsRegistry ? SubjectsRegistry.suggestShortCode(nameEn.value) : '';
                    }
                });
                code.addEventListener('input', () => { code.dataset.touched = '1'; });
            }
        });

        async function saveSubject() {
            if (!window.SubjectsRegistry) return;
            const errEl = document.getElementById('subject-editor-error');
            const colorInput = document.querySelector('input[name="subject-color"]:checked');
            const draft = {
                name: {
                    en: document.getElementById('subject-name-en').value.trim(),
                    el: document.getElementById('subject-name-el').value.trim()
                },
                shortCode: SubjectsRegistry.normalizeShortCode(document.getElementById('subject-short-code').value),
                trackColor: colorInput ? colorInput.value : '',
                active: document.getElementById('subject-active').checked
            };

            const errors = SubjectsRegistry.validateDraft(draft);
            if (errors.length) {
                const msgs = {
                    nameEn: subjT('hub.subj.err.nameEn', 'English name is required.'),
                    nameEl: subjT('hub.subj.err.nameEl', 'Greek name is required — students see both languages.'),
                    shortCode: subjT('hub.subj.err.shortCode', 'Short code needs 2–6 letters/numbers.'),
                    trackColor: subjT('hub.subj.err.trackColor', 'Pick a track color.')
                };
                if (errEl) {
                    errEl.textContent = errors.map(e => msgs[e]).filter(Boolean).join(' ');
                    errEl.style.display = 'block';
                }
                return;
            }

            const id = subjectEditingId || SubjectsRegistry.slugifyId(draft.name.en);
            // Two different refusals, two different reasons.
            //
            // Each refusal needs its own message: a teacher who types a Greek
            // name into the ENGLISH name field — "Τουρισμός", "Ηλεκτρολογία" —
            // must not be told the name "clashes with a
            // built-in subject". It clashes with nothing. slugifyId is
            // Latin-only (it reads the English field), so a Greek name yields
            // no id at all, and a wrong message would send them hunting through
            // the built-ins for a conflict that does not exist.
            //
            // A refusal must not misidentify its own cause and point the user
            // at something they cannot fix. See the PIN gate ("check your
            // connection", when the account was a student account) and the offline
            // help request (silence).
            if (!id) {
                if (errEl) {
                    errEl.textContent = subjT('hub.subj.err.nameEnLatin',
                        'The English name needs Latin letters — it is what builds the subject id. Keep the Greek name in the Greek field.');
                    errEl.style.display = 'block';
                }
                return;
            }
            if (SubjectsRegistry.isBuiltinId(id)) {
                if (errEl) {
                    errEl.textContent = subjT('hub.subj.err.reserved', 'That name clashes with a built-in subject. Choose another.');
                    errEl.style.display = 'block';
                }
                return;
            }
            if (!subjectEditingId && SubjectsRegistry.get(id)) {
                if (errEl) {
                    errEl.textContent = subjT('hub.subj.err.exists', 'A subject with the same name already exists.');
                    errEl.style.display = 'block';
                }
                return;
            }

            const existing = subjectEditingId ? SubjectsRegistry.get(subjectEditingId) : null;
            const isNew = !existing;
            const subject = {
                id,
                name: draft.name,
                shortCode: draft.shortCode,
                trackColor: draft.trackColor,
                active: draft.active,
                builtin: false,
                createdBy: (existing && existing.createdBy) || (window.currentTeacher && currentTeacher.uid) || 'local',
                createdAt: (existing && existing.createdAt) || new Date().toISOString(),
                updatedAt: new Date().toISOString()
            };

            try {
                if (db) {
                    // Bounded like the team-grade commit. Offline, a
                    // Firestore write promise never settles, so the await
                    // would stall forever: no error, no status, and every extra
                    // click on Save would queue another write.
                    await hubWithTimeout(db.collection('subjects').doc(id).set(subject), HUB_SAVE_TIMEOUT_MS);
                }
                SubjectsRegistry.upsertCached(subject);
                closeSubjectEditor();
                renderSubjectsManager();
                populateSpecializationDropdown();
                subjectsStatus(db
                    ? subjT('hub.subj.saved', 'Subject saved.')
                    : subjT('hub.subj.savedLocal', 'Subject saved locally (cloud not configured).'), 'success');
                setTimeout(() => subjectsStatus(''), 5000);
                // The form has closed, so the next step takes the focus.
                if (isNew) document.querySelector(`#subjects-list button[data-subject-action="next"][data-subject-id="${CSS.escape(id)}"]`)?.focus();
            } catch (err) {
                if (err && err.message === 'timeout') {
                    // Deliberately NOT "could not save" — the write may still
                    // land, and keeping the tab open is what guarantees it.
                    // (analytics/firebase-service.js asks for IndexedDB
                    // persistence, but the SDK refuses it once a read has
                    // started Firestore — the gate's teachers read races it —
                    // so the queued write may live only in memory and closing
                    // the tab may discard it.)
                    console.warn('[subjects] save timed out:', id);
                    if (errEl) {
                        errEl.textContent = subjT('hub.subj.err.saveTimeout', 'Not saved yet — the connection is not responding. Keep the tab open and it will finish saving once you are back online; if you close the tab now the subject may be lost.');
                        errEl.style.display = 'block';
                    }
                    return;
                }
                console.error('[subjects] save failed:', err);
                if (errEl) {
                    errEl.textContent = subjT('hub.subj.err.save', 'Could not save: ') + (err && err.message);
                    errEl.style.display = 'block';
                }
            }
        }
        window.saveSubject = saveSubject;

        // ==========================================
        // SCENE BUILDER (low-code AR observation scenes)
        // ==========================================
        // A teacher turns a workplace photo into the same interactive scene
        // students get for the built-ins: numbered .scene-hotspot dots that
        // log observations, role-gated visibility, and a role-exclusive
        // "key detail". Persistence:
        //   customScenes/{cs__<ownerUid>__<scenarioId>__<locationId>}
        //                                                 — image + hotspots
        //     (the legacy global `cs__<scenarioId>__<locationId>` is read-only
        //      now: resolved as a fallback, never written, and retired to the
        //      owned copy the first time its author re-publishes)
        //   customScenarios/{scenarioId}                  — location wiring:
        //     customSceneId, content.hotspots (built-in schema, drives the
        //     observation tracker + role gating in scene-viewer), and
        //     content.narrativePerspectives[role].keyDetail (drives the AR
        //     key-detail display and the SHEET C 🔑 line).
        // The image is a client-side downscaled JPEG data-URL (≤200 KB)
        // embedded in the scene doc — the project has no Firebase Storage
        // configured, and the embedded form means deleting the scene doc
        // deletes the image (GDPR retention in one move). Tradeoff: the doc
        // is read by every student device, so the cap keeps it light.

        const SB_MAX_HOTSPOTS = 8;
        const SB_IMAGE_BUDGET = 200 * 1024;   // bytes, before base64 expansion
        const SB_ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
        // Scene library packs (see sbOpenLibrary). Paths are page-relative.
        const SB_LIBRARY_PACKS = ['assets/scene-library/marsvet-stem/pack.json'];
        const SB_LIBRARY_PREFIX = 'assets/scene-library/';
        // Object pool packs (see the Objects section below). Paths are page-relative.
        const SB_OBJECT_PACKS = ['assets/object-pool/marsvet-stem/pack.json'];

        // { scenarioId, locationId, image, imageW, imageH, hotspots[], selected, existing,
        //   objects[], selectedObj, composed, composedKey }
        // `image` is the background the teacher picked (a photo or a library
        // scene). With objects placed, the saved picture is `composed`: the
        // background, the objects and their motions joined into one SVG.
        let sbState = null;
        let sbMode = 'hotspots';   // what a click and a drag on the picture change: 'hotspots' | 'objects'

        function sbT(key, fallback) {
            return (typeof window.i18nT === 'function') ? window.i18nT(key, fallback) : fallback;
        }

        function sbStatus(msg, kind) {
            const el = document.getElementById('sb-status');
            if (!el) return;
            el.textContent = msg || '';
            el.style.color = kind === 'error' ? '#96201A' : kind === 'success' ? '#1F7A4D' : 'var(--text-light)';
        }

        function sbError(msg) {
            const el = document.getElementById('sb-error');
            if (!el) return;
            if (msg) { el.textContent = msg; el.style.display = 'block'; }
            else { el.style.display = 'none'; }
        }

        function renderSceneBuilder() {
            const select = document.getElementById('sb-scenario-select');
            if (!select || typeof SCENARIOS_DATA === 'undefined') return;
            const previous = select.value;
            select.innerHTML = `<option value="">${mcV2Escape(sbT('hub.sb.opt.selectScenario', '-- Select scenario --'))}</option>`;
            // The teacher's own stories lead; they stood last, after every built-in one.
            const own = [], builtIn = new Map();
            const sbSeen = new Set();
            for (const [, specData] of Object.entries(SCENARIOS_DATA)) {
                if (!specData || !Array.isArray(specData.scenarios)) continue;
                specData.scenarios.forEach(sc => {
                    if (sbSeen.has(sc.id)) return;   // Week 0 lives in every bucket
                    sbSeen.add(sc.id);
                    const option = document.createElement('option');
                    option.value = sc.id;
                    option.textContent = `${scenarioSubjectLabel(sc)} — ${scenarioLibraryLabel(sc) || (Number(sc.week) === 0 ? hubT('hub.sb.week0Short', 'W0') : hubT('hub.mc.cls.weekShort', 'W{n}').replace('{n}', sc.week))}: ${hubScenarioName(sc) || sc.id}`;
                    if (String(sc.id).indexOf('custom-') === 0) { own.push(option); return; }
                    const subject = scenarioSubjectLabel(sc);
                    if (!builtIn.has(subject)) builtIn.set(subject, []);
                    builtIn.get(subject).push(option);
                });
            }
            const addGroup = (label, options) => {
                const group = document.createElement('optgroup');
                group.label = label;
                options.forEach(o => group.appendChild(o));
                select.appendChild(group);
            };
            if (own.length) addGroup(sbT('hub.sb.opt.yours', 'Your stories'), own);
            builtIn.forEach((options, subject) => addGroup(subject, options));
            if (previous && select.querySelector(`option[value="${CSS.escape(previous)}"]`)) {
                select.value = previous;
            }
            sbSelectScenario();
            sbRenderNoStory();
        }

        // A subject of the teacher's that has no story is not in the list. It
        // is said here, with the way to write one, since a scene belongs to a story.
        function sbRenderNoStory() {
            const bare = (window.SubjectsRegistry ? SubjectsRegistry.list() : [])
                .filter(s => subjectOnPath(s) && !subjectStories(s.id).length)
                .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
            hubNextStep('sb-no-story', bare
                ? sbT('hub.sb.noStory', '“{subject}” is not in the list, because it has no story yet.')
                    .replace('{subject}', () => SubjectsRegistry.labelFor(bare.id, subjLang())) : '',
                sbT('hub.subj.next.storyBtn', 'Write its first story'), () => startStoryFor(bare.id));
        }

        // After a scene is published: the story's next station without a
        // scene, then the class a teacher-made subject still needs.
        function sbRenderNext() {
            const scenario = sbState && sbFindScenario(sbState.scenarioId);
            if (!scenario || String(scenario.id).indexOf('custom-') !== 0) { hubNextStep('sb-next', ''); return; }
            const places = (scenario.locations || []).map((l, i) => ({ id: l.id || `loc_${i + 1}`, name: hubText(l.name), done: !!l.customSceneId }));
            const bare = places.find(p => !p.done && p.id !== sbState.locationId);
            if (bare) {
                hubNextStep('sb-next', sbT('hub.sb.next.station', 'The station “{place}” has no scene yet.').replace('{place}', () => bare.name || bare.id),
                    sbT('hub.subj.next.sceneBtn', 'Build its scene'), () => openSceneBuilderFor(scenario.id, bare.id));
                return;
            }
            const subject = window.SubjectsRegistry ? SubjectsRegistry.get(scenario.specialization) : null;
            if (subject && !subject.builtin && subjectNextStep(subject.id).step === 'class') {
                hubNextStep('sb-next', sbT('hub.subj.next.class', 'No class teaches the subject yet.'),
                    sbT('hub.subj.next.classBtn', 'Create a class for it'), () => openClassFor(subject.id));
                return;
            }
            hubNextStep('sb-next', '');
        }
        window.renderSceneBuilder = renderSceneBuilder;

        function sbFindScenario(id) {
            if (typeof SCENARIOS_DATA === 'undefined' || !id) return null;
            for (const specData of Object.values(SCENARIOS_DATA)) {
                const hit = (specData.scenarios || []).find(s => s && s.id === id);
                if (hit) return hit;
            }
            return null;
        }

        function sbSelectScenario() {
            const scenarioId = document.getElementById('sb-scenario-select')?.value || '';
            const locSelect = document.getElementById('sb-location-select');
            if (!locSelect) return;
            locSelect.innerHTML = '';
            const scenario = sbFindScenario(scenarioId);
            (scenario?.locations || []).forEach((loc, idx) => {
                const option = document.createElement('option');
                option.value = loc.id || `loc_${idx + 1}`;
                option.textContent = `${idx + 1}: ${hubText(loc.name) || option.value}`;
                locSelect.appendChild(option);
            });
            sbSelectLocation();
        }
        window.sbSelectScenario = sbSelectScenario;

        async function sbSelectLocation() {
            const scenarioId = document.getElementById('sb-scenario-select')?.value || '';
            const locationId = document.getElementById('sb-location-select')?.value || '';
            const editor = document.getElementById('sb-editor');
            sbError('');
            sbStatus('');
            hubNextStep('sb-next', '');
            if (!scenarioId || !locationId) {
                sbState = null;
                if (editor) editor.style.display = 'none';
                document.getElementById('sb-image-meta').textContent = '';
                return;
            }

            // Same target re-selected (e.g. the teacher toured another subtab
            // and came back): keep the in-progress state instead of
            // re-hydrating from the saved doc, which would discard unsaved
            // hotspot edits.
            if (sbState && sbState.scenarioId === scenarioId && sbState.locationId === locationId) {
                sbRefreshEditor();
                return;
            }

            sbState = {
                scenarioId, locationId,
                image: '', imageW: 0, imageH: 0,
                hotspots: [], selected: null, existing: false,
                objects: [], selectedObj: null, composed: null, composedKey: ''
            };

            // Hydrate from an existing scene doc so re-opening a scene
            // resumes editing instead of starting blank.
            if (window.CustomScenes && db) {
                try {
                    CustomScenes.clearCache();
                    const doc = await CustomScenes.getForLocation(scenarioId, locationId);
                    // The teacher may have switched target while we awaited.
                    if (!sbState || sbState.scenarioId !== scenarioId || sbState.locationId !== locationId) return;
                    if (doc && doc.image) {
                        sbState.image = doc.image;
                        sbState.imageW = doc.imageW || 0;
                        sbState.imageH = doc.imageH || 0;
                        sbState.existing = true;
                        sbState.hotspots = (doc.hotspots || []).map(h => ({
                            n: h.n,
                            x: Number(h.x), y: Number(h.y),
                            label: { en: h.label?.en || '', el: h.label?.el || '' },
                            observation: { en: h.observation?.en || '', el: h.observation?.el || '' },
                            roles: (Array.isArray(h.roles) && h.roles.length && h.roles.length < SB_ROLES.length) ? h.roles.slice() : null,
                            keyDetail: { en: h.keyDetail?.en || '', el: h.keyDetail?.el || '' },
                            keyDetailRole: h.keyDetailRole || '',
                            vocab: h.vocab || '',
                            anim: {
                                type: (h.anim && h.anim.type) || 'none',
                                status: (h.anim && h.anim.status) || 'danger',
                                text: { en: h.anim?.text?.en || '', el: h.anim?.text?.el || '' },
                                dir: (h.anim && h.anim.dir) || 'up'
                            }
                        }));
                        sbHydrateObjects(doc);
                    }
                } catch (_) { /* treat as new scene */ }
            }
            sbRefreshEditor();
        }
        window.sbSelectLocation = sbSelectLocation;

        function sbRefreshEditor() {
            const editor = document.getElementById('sb-editor');
            const meta = document.getElementById('sb-image-meta');
            const delBtn = document.getElementById('sb-delete-btn');
            if (!editor || !sbState) return;
            if (!sbState.image) {
                editor.style.display = 'none';
                if (meta) meta.textContent = '';
                return;
            }
            editor.style.display = 'block';
            if (delBtn) delBtn.style.display = sbState.existing ? '' : 'none';
            if (meta) {
                // The byte estimate only means something for an embedded
                // data-URL. A library scene is a short path to a shipped file.
                if (sbState.image.indexOf('data:') === 0) {
                    const kb = Math.round((sbState.image.length * 3 / 4) / 1024);
                    meta.textContent = `${sbState.imageW}×${sbState.imageH} · ~${kb} KB`;
                } else if (sbState.image.indexOf(SB_LIBRARY_PREFIX) === 0) {
                    meta.textContent = `${sbState.imageW}×${sbState.imageH} · ${sbT('hub.sb.libraryMeta', 'scene library')}`;
                } else {
                    meta.textContent = `${sbState.imageW}×${sbState.imageH}`;
                }
            }
            document.getElementById('sb-canvas-img').src = sbState.image;
            sbRenderCanvas();
            sbRenderObjects();
            sbRenderHotspotList();
            sbRenderPreview();
            if (sbState.objects && sbState.objects.length) sbScheduleCompose();
        }

        // Downscale to a JPEG data-URL within the byte budget: cap the long
        // side at 1280 px, then walk quality down until it fits.
        function sbDownscaleImage(file) {
            return new Promise((resolveImg, rejectImg) => {
                const url = URL.createObjectURL(file);
                const img = new Image();
                img.onload = () => {
                    URL.revokeObjectURL(url);
                    try {
                        const MAX_SIDE = 1280;
                        const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
                        const w = Math.max(1, Math.round(img.naturalWidth * scale));
                        const h = Math.max(1, Math.round(img.naturalHeight * scale));
                        const canvas = document.createElement('canvas');
                        canvas.width = w; canvas.height = h;
                        const ctx = canvas.getContext('2d');
                        ctx.fillStyle = '#FFFFFF'; // JPEG has no alpha — flatten on white
                        ctx.fillRect(0, 0, w, h);
                        ctx.drawImage(img, 0, 0, w, h);
                        let quality = 0.85;
                        let dataUrl = canvas.toDataURL('image/jpeg', quality);
                        while ((dataUrl.length * 3 / 4) > SB_IMAGE_BUDGET && quality > 0.35) {
                            quality -= 0.1;
                            dataUrl = canvas.toDataURL('image/jpeg', quality);
                        }
                        if ((dataUrl.length * 3 / 4) > SB_IMAGE_BUDGET) {
                            rejectImg(new Error('image-too-complex'));
                            return;
                        }
                        resolveImg({ dataUrl, w, h });
                    } catch (err) { rejectImg(err); }
                };
                img.onerror = () => { URL.revokeObjectURL(url); rejectImg(new Error('image-load-failed')); };
                img.src = url;
            });
        }

        async function sbHandleImageUpload(input) {
            const file = input && input.files && input.files[0];
            if (!file) return;
            // The Upload control is visible and enabled from the moment
            // the Scene Builder opens, but sbState is null until a scenario and
            // location are picked. The handler returned in silence: no message, and —
            // because the `input.value = ''` reset lives in the finally of the
            // try BELOW — the file input kept the chosen file, so re-picking
            // the SAME file after selecting a scenario fired no change event.
            // The teacher's second attempt did nothing either, with still
            // nothing said.
            if (!sbState) {
                sbStatus(sbT('hub.sb.err.pickTarget',
                    'Select a scenario and a location first, then upload the image.'), 'error');
                input.value = '';
                return;
            }
            sbStatus(sbT('hub.sb.processing', 'Processing image…'));
            try {
                const { dataUrl, w, h } = await sbDownscaleImage(file);
                // Upload to Firebase Storage when enabled (returns a download
                // URL); otherwise the call is a no-op that returns the same base64
                // data URL, so behavior is unchanged until Storage is turned on.
                sbState.image = (typeof window.MARSVET_uploadImageAsset === 'function')
                    ? await window.MARSVET_uploadImageAsset(dataUrl, { kind: 'scene-image', w, h })
                    : dataUrl;
                sbState.imageW = w;
                sbState.imageH = h;
                sbStatus('');
                sbRefreshEditor();
            } catch (err) {
                console.error('[sceneBuilder] image processing failed:', err);
                sbStatus(sbT('hub.sb.err.image',
                    'Could not process the image. Use a JPEG/PNG photo or diagram (very detailed images may not compress small enough).'), 'error');
            } finally {
                input.value = ''; // allow re-selecting the same file
            }
        }
        window.sbHandleImageUpload = sbHandleImageUpload;

        // ── Scene library ──────────────────────────────────────────────
        // A teacher can pick a whole drawn scene (normal or with a fault)
        // in place of uploading a photo. The scene doc then stores the
        // scene's page-relative path as `image`, the same form the built-in
        // scenes use, and the student pages render it through the code that
        // already draws the uploaded photo: scene-viewer sets img.src from
        // doc.image, renderSceneIllustration uses it as the path, and the
        // print kit puts it in the mat's <img>. Hotspots are placed exactly
        // as on a photo. The picker (js/scene-library.js) knows nothing of
        // these packs, so other apps can reuse it with their own.
        async function sbOpenLibrary(opener) {
            if (!window.SceneLibrary) return;
            if (!sbState) {
                sbStatus(sbT('hub.sb.err.pickTargetLib',
                    'Select a scenario and a location first, then choose a scene.'), 'error');
                return;
            }
            const target = sbState;
            const lang = (window.HubI18n && typeof HubI18n.getLanguage === 'function') ? HubI18n.getLanguage() : 'en';
            const picked = await SceneLibrary.open({
                packs: SB_LIBRARY_PACKS,
                lang,
                opener,
                labels: {
                    title: sbT('hub.sb.lib.title', 'Scene library'),
                    hint: sbT('hub.sb.lib.hint', 'Pick a scene. You place the hotspots yourself, as on a photo.'),
                    version: sbT('hub.sb.lib.version', 'Version'),
                    normal: sbT('hub.sb.lib.normal', 'Normal'),
                    fault: sbT('hub.sb.lib.fault', 'With a fault'),
                    close: sbT('hub.sb.lib.close', 'Close'),
                    loading: sbT('hub.sb.lib.loading', 'Loading scenes…'),
                    error: sbT('hub.sb.lib.error', 'The scene library could not be loaded. Check the connection and try again.'),
                    groups: sbT('hub.sb.obj.groups', 'Subjects'),
                    groupAll: sbT('hub.sb.obj.groupAll', 'All')
                }
            });
            // The teacher may have closed the dialog, or the target changed
            // while it was open.
            if (!picked || sbState !== target) return;
            sbState.image = picked.path;
            sbState.imageW = picked.width;
            sbState.imageH = picked.height;
            sbStatus('');
            sbRefreshEditor();
        }
        window.sbOpenLibrary = sbOpenLibrary;

        // ── Objects ────────────────────────────────────────────────────
        // In Objects mode the teacher drags objects from the pool strip onto
        // the picture (or clicks one to put it in the middle), moves and
        // resizes them, and gives each a motion. While editing, each object
        // is its own <img> over the background, playing its motion. On save
        // (and for the student preview) js/object-pool.js joins the
        // background, the objects and their motions into ONE SVG, stored as
        // the scene's `image`: the student pages show it through the same
        // <img> as any scene picture, and an SVG's own CSS animations play
        // there. `objects` and `base` are stored beside it so the scene can
        // be reopened and edited.
        let sbPoolsPromise = null;
        let sbObjDefs = {};      // 'pack/id' -> object definition
        const sbObjSvg = {};     // 'pack/id' -> the object's SVG text, once loaded
        const sbObjPreview = {}; // 'pack/id|motion' -> preview data URL
        let sbObjUid = 0;
        let sbComposeTimer = null;
        const SB_MOTION_LABELS = () => ({
            none: sbT('hub.sb.obj.m.none', 'No motion'),
            blink: sbT('hub.sb.obj.m.blink', 'Blink'),
            pulse: sbT('hub.sb.obj.m.pulse', 'Pulse'),
            spin: sbT('hub.sb.obj.m.spin', 'Spin'),
            sway: sbT('hub.sb.obj.m.sway', 'Sway'),
            drip: sbT('hub.sb.obj.m.drip', 'Drip'),
            steam: sbT('hub.sb.obj.m.steam', 'Steam'),
            bubbles: sbT('hub.sb.obj.m.bubbles', 'Bubbles')
        });

        function sbObjName(def) {
            return (def && def.name && hubText(def.name)) || '';
        }

        // The objects that have a 3D model (js/scene-3d.js reads the same list
        // when a student taps "See in 3D"). They are marked in the strip and
        // have a button of their own; without the list there are no marks.
        const SB_MODELS_LIST = 'assets/models/stock/models.json';
        let sbModelKeys = new Set();
        function sbLoadModelKeys() {
            return fetch(SB_MODELS_LIST)
                .then(r => (r.ok ? r.json() : Promise.reject(new Error('models ' + r.status))))
                .then(list => { sbModelKeys = new Set(Object.keys(list.objects || {})); })
                .catch(err => console.warn('[sceneBuilder] 3D marks skipped:', err && err.message));
        }

        function sbEnsurePools() {
            if (!window.ObjectPool) return Promise.resolve([]);
            if (!sbPoolsPromise) {
                sbPoolsPromise = Promise.all([ObjectPool.loadPools(SB_OBJECT_PACKS), sbLoadModelKeys()]).then(([pools]) => {
                    pools.forEach(p => p.objects.forEach(d => { sbObjDefs[d.key] = d; }));
                    if (!pools.length) sbPoolsPromise = null;   // try again next time
                    return pools;
                });
            }
            return sbPoolsPromise;
        }

        function sbSetMode(mode) {
            sbMode = mode === 'objects' ? 'objects' : 'hotspots';
            document.querySelectorAll('[data-sb-mode]').forEach(b => {
                const on = b.getAttribute('data-sb-mode') === sbMode;
                b.setAttribute('aria-checked', String(on));
                b.tabIndex = on ? 0 : -1;
            });
            const objects = sbMode === 'objects';
            document.getElementById('sb-hint-hotspots').style.display = objects ? 'none' : '';
            document.getElementById('sb-hint-objects').style.display = objects ? '' : 'none';
            document.getElementById('sb-pool').style.display = objects ? '' : 'none';
            const canvas = document.getElementById('sb-canvas');
            canvas.classList.toggle('sb-objects', objects);
            canvas.style.cursor = objects ? 'default' : 'crosshair';
            if (objects) sbRenderPool();
            sbRenderObjects();
        }
        window.sbSetMode = sbSetMode;

        // Arrow keys move between the two radio buttons, as in any radio group.
        function sbModeKey(e) {
            if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key) === -1) return;
            e.preventDefault();
            sbSetMode(sbMode === 'objects' ? 'hotspots' : 'objects');
            document.querySelector(`[data-sb-mode="${sbMode}"]`)?.focus();
        }
        window.sbModeKey = sbModeKey;

        async function sbRenderPool() {
            const strip = document.getElementById('sb-pool-strip');
            if (!strip) return;
            if (!strip.children.length) {
                strip.innerHTML = `<p style="margin: 6px 2px; font-size: 0.85rem; color: var(--text-light);">${mcV2Escape(sbT('hub.sb.obj.loading', 'Loading objects…'))}</p>`;
            }
            const pools = await sbEnsurePools();
            if (!pools.length) {
                strip.innerHTML = `<p style="margin: 6px 2px; font-size: 0.85rem; color: #96201A;">${mcV2Escape(sbT('hub.sb.obj.error', 'The objects could not be loaded. Check the connection and try again.'))}</p>`;
                return;
            }
            if (strip.querySelector('.sbo-tile')) return;   // already drawn
            strip.innerHTML = '';
            sbRenderPoolGroups(pools);
            pools.forEach(p => p.objects.forEach(def => {
                const tile = document.createElement('button');
                tile.type = 'button';
                tile.className = 'sbo-tile';
                tile.dataset.key = def.key;
                if (def.group) tile.dataset.group = def.pack + '/' + def.group;
                const img = document.createElement('img');
                img.src = def.path;
                img.alt = '';
                const label = document.createElement('span');
                label.textContent = sbObjName(def);
                tile.appendChild(img);
                tile.appendChild(label);
                if (sbModelKeys.has(def.key)) {
                    const mark = document.createElement('b');
                    mark.className = 'sbo-3d';
                    mark.textContent = '3D';
                    tile.appendChild(mark);
                }
                sbWireTile(tile, def);
                strip.appendChild(tile);
            }));
            sbSetPoolGroup(sbPoolGroup);
        }

        // Subject buttons above the strip (All, Physics, Chemistry, …), from
        // the packs' own groups, so a teacher finds an object fast. A pack
        // without groups shows only under All.
        let sbPoolGroup = 'all';
        function sbRenderPoolGroups(pools) {
            const host = document.getElementById('sb-pool-groups');
            if (!host) return;
            host.innerHTML = '';
            const groups = [];
            pools.forEach(p => (p.groups || []).forEach(g => groups.push({ key: p.id + '/' + g.id, name: g.name })));
            if (!groups.length) return;
            const with3d = sbModelKeys.size ? [{ key: '3d', name: { en: '3D', el: '3D' } }] : [];
            [{ key: 'all', name: null }].concat(with3d, groups).forEach(g => {
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'sbo-chip';
                chip.dataset.group = g.key;
                chip.textContent = g.name ? hubText(g.name) : sbT('hub.sb.obj.groupAll', 'All');
                chip.addEventListener('click', () => sbSetPoolGroup(g.key));
                host.appendChild(chip);
            });
        }

        function sbSetPoolGroup(key) {
            const chips = document.querySelectorAll('#sb-pool-groups .sbo-chip');
            if (![...chips].some(c => c.dataset.group === key)) key = 'all';
            sbPoolGroup = key;
            chips.forEach(c => c.setAttribute('aria-pressed', String(c.dataset.group === key)));
            sbApplyPoolFilter();
        }
        window.sbSetPoolGroup = sbSetPoolGroup;

        // The search box above the strip: as the teacher types, the strip
        // keeps the objects whose English or Greek name holds every word
        // typed (accents and case do not matter), within the chosen subject.
        let sbPoolQuery = '';
        function sbSetPoolQuery(q) {
            sbPoolQuery = String(q || '');
            sbApplyPoolFilter();
        }
        window.sbSetPoolQuery = sbSetPoolQuery;

        function sbApplyPoolFilter() {
            const key = sbPoolGroup;
            const q = sbPoolQuery.trim();
            const match = (window.ObjectPool && ObjectPool.matchesQuery) || (() => true);
            let shown = 0;
            document.querySelectorAll('#sb-pool-strip .sbo-tile').forEach(t => {
                const out = key === '3d' ? !sbModelKeys.has(t.dataset.key) : key !== 'all' && t.dataset.group !== key;
                const hide = out || !match(sbObjDefs[t.dataset.key], q);
                t.hidden = hide;
                if (!hide) shown++;
            });
            const strip = document.getElementById('sb-pool-strip');
            if (strip) strip.scrollLeft = 0;
            const empty = document.getElementById('sb-pool-empty');
            if (!empty) return;
            let msg = '';
            if (q && !shown && strip && strip.querySelector('.sbo-tile')) {
                msg = key === 'all'
                    ? sbT('hub.sb.obj.searchNone', 'No object matches “{q}”. Try another word.')
                    : sbT('hub.sb.obj.searchNoneGroup', 'No object in the chosen subject matches “{q}”. Choose All to search every subject.');
                msg = msg.replace('{q}', q);
            }
            if (empty.textContent !== msg) empty.textContent = msg;
        }

        // Keys in the search box: Down arrow or Enter go to the first object
        // found, Escape clears the search (and stays in the box).
        function sbPoolSearchKey(e) {
            const box = e.target;
            if (e.key === 'Escape') {
                if (!box.value) return;
                e.preventDefault();
                e.stopPropagation();
                box.value = '';
                sbSetPoolQuery('');
            } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
                const first = document.querySelector('#sb-pool-strip .sbo-tile:not([hidden])');
                e.preventDefault();
                if (first) {
                    first.focus();
                    first.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }
            }
        }
        window.sbPoolSearchKey = sbPoolSearchKey;

        // A tile is dragged onto the picture, or clicked (or Enter / Space)
        // to put its object in the middle. The drag uses pointer events so it
        // works with a mouse, a pen and a finger alike.
        function sbWireTile(tile, def) {
            tile.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                const sx = e.clientX, sy = e.clientY;
                let ghost = null;
                try { tile.setPointerCapture(e.pointerId); } catch (_) { /* older browsers */ }
                const done = () => {
                    tile.removeEventListener('pointermove', onMove);
                    tile.removeEventListener('pointerup', onUp);
                    tile.removeEventListener('pointercancel', onCancel);
                    if (ghost) ghost.remove();
                };
                const onMove = (ev) => {
                    if (!ghost) {
                        if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 8) return;
                        ghost = document.createElement('img');
                        ghost.className = 'sbo-ghost';
                        ghost.src = def.path;
                        ghost.alt = '';
                        document.body.appendChild(ghost);
                    }
                    ghost.style.left = ev.clientX + 'px';
                    ghost.style.top = ev.clientY + 'px';
                };
                const onUp = (ev) => {
                    const dragged = !!ghost;
                    done();
                    if (!dragged) return;   // a plain click: the click handler adds it
                    // The click that follows this pointerup is the drop, not a
                    // second add; the flag clears itself if no click comes.
                    tile.__sbDragged = true;
                    setTimeout(() => { tile.__sbDragged = false; }, 0);
                    const pt = sbPointOnPicture(ev.clientX, ev.clientY);
                    if (pt) sbAddObject(def.key, pt.x, pt.y);
                };
                const onCancel = () => done();
                tile.addEventListener('pointermove', onMove);
                tile.addEventListener('pointerup', onUp);
                tile.addEventListener('pointercancel', onCancel);
            });
            tile.addEventListener('click', () => {
                if (tile.__sbDragged) { tile.__sbDragged = false; return; }
                sbAddObject(def.key);
            });
        }

        // A screen point as percent of the picture (not of the frame around
        // it: the picture is letterboxed inside the 800 × 500 frame), or null
        // when the point is outside the frame.
        function sbPointOnPicture(clientX, clientY) {
            const canvas = document.getElementById('sb-canvas');
            const layer = document.getElementById('sb-canvas-objects');
            if (!canvas || !layer) return null;
            const c = canvas.getBoundingClientRect();
            if (clientX < c.left || clientX > c.right || clientY < c.top || clientY > c.bottom) return null;
            const r = layer.getBoundingClientRect();
            if (!r.width || !r.height) return null;
            return {
                x: Math.round(Math.min(100, Math.max(0, (clientX - r.left) / r.width * 100)) * 10) / 10,
                y: Math.round(Math.min(100, Math.max(0, (clientY - r.top) / r.height * 100)) * 10) / 10
            };
        }

        async function sbAddObject(key, x, y) {
            if (!sbState || !sbState.image) return;
            if (sbState.objects.length >= ObjectPool.MAX_OBJECTS) {
                sbError(sbT('hub.sb.err.maxObjects', 'A scene can hold at most 12 objects.'));
                return;
            }
            sbError('');
            const target = sbState;
            await sbEnsurePools();
            const def = sbObjDefs[key];
            if (!def) return;
            // The drawing first, so the new object shows (and takes the focus) at once.
            try {
                if (!sbObjSvg[def.key]) sbObjSvg[def.key] = await ObjectPool.loadSvg(def.path);
            } catch (_) {
                sbError(sbT('hub.sb.obj.error', 'The objects could not be loaded. Check the connection and try again.'));
                return;
            }
            if (sbState !== target || sbState.objects.length >= ObjectPool.MAX_OBJECTS) return;
            // Clicked in: the middle, stepped so several do not stack exactly.
            const step = (sbState.objects.length % 5) * 4;
            const obj = {
                uid: ++sbObjUid,
                pack: def.pack,
                id: def.id,
                x: (typeof x === 'number') ? x : 40 + step,
                y: (typeof y === 'number') ? y : 40 + step,
                w: Math.round(def.size * 1000) / 10,
                motion: def.motion
            };
            sbState.objects.push(obj);
            sbState.selectedObj = obj.uid;
            sbObjectsChanged();
            document.querySelector(`.sbo-item[data-uid="${obj.uid}"]`)?.focus();
        }

        function sbObjectsChanged() {
            sbRenderObjects();
            sbScheduleCompose();
        }

        // The objects layer covers exactly the picture inside the frame.
        function sbLayoutObjectLayer(layer) {
            const canvas = document.getElementById('sb-canvas');
            const W = sbState.imageW, H = sbState.imageH;
            let lw = 100, lh = 100;
            if (W > 0 && H > 0) {
                const fw = canvas.clientWidth, fh = canvas.clientHeight;
                const frame = (fw > 0 && fh > 0) ? fw / fh : 800 / 500;
                const pic = W / H;
                if (pic > frame) lh = frame / pic * 100; else lw = pic / frame * 100;
            }
            layer.style.left = ((100 - lw) / 2) + '%';
            layer.style.top = ((100 - lh) / 2) + '%';
            layer.style.width = lw + '%';
            layer.style.height = lh + '%';
        }

        function sbObjPreviewUrl(def, motion) {
            const key = def.key + '|' + motion;
            if (!sbObjPreview[key] && sbObjSvg[def.key]) {
                sbObjPreview[key] = ObjectPool.toDataUrl(ObjectPool.composePreview(def, sbObjSvg[def.key], motion));
            }
            return sbObjPreview[key] || '';
        }

        function sbRenderObjects() {
            const layer = document.getElementById('sb-canvas-objects');
            if (!layer || !sbState || !window.ObjectPool) return;
            if (!Array.isArray(sbState.objects)) sbState.objects = [];
            sbLayoutObjectLayer(layer);
            layer.innerHTML = '';
            const editing = sbMode === 'objects';
            let waiting = false;
            sbState.objects.forEach(obj => {
                const def = sbObjDefs[obj.pack + '/' + obj.id];
                if (!def) { waiting = true; return; }
                if (!sbObjSvg[def.key]) {
                    waiting = true;
                    ObjectPool.loadSvg(def.path).then(t => { sbObjSvg[def.key] = t; sbRenderObjects(); }, () => {});
                    return;
                }
                const item = document.createElement('div');
                item.className = 'sbo-item' + (editing && sbState.selectedObj === obj.uid ? ' selected' : '');
                item.dataset.uid = String(obj.uid);
                if (editing) {
                    item.tabIndex = 0;
                    item.setAttribute('role', 'button');
                    item.setAttribute('aria-label', sbT('hub.sb.obj.aria',
                        '{name}: drag to move it, arrow keys move it, + and − resize it, Delete removes it').replace('{name}', sbObjName(def)));
                }
                sbPlaceItem(item, obj, def);
                const pad = ObjectPool.PREVIEW_PAD * Math.max(def.width, def.height);
                const img = document.createElement('img');
                img.alt = '';
                img.src = sbObjPreviewUrl(def, obj.motion);
                img.style.left = (-pad / def.width * 100) + '%';
                img.style.top = (-pad / def.height * 100) + '%';
                img.style.width = ((def.width + 2 * pad) / def.width * 100) + '%';
                img.style.height = ((def.height + 2 * pad) / def.height * 100) + '%';
                item.appendChild(img);
                if (editing) {
                    const handle = document.createElement('span');
                    handle.className = 'sbo-handle';
                    handle.setAttribute('aria-hidden', 'true');
                    item.appendChild(handle);
                    sbWireObject(item, obj, def, handle);
                }
                layer.appendChild(item);
            });
            if (waiting && Object.keys(sbObjDefs).length === 0) {
                sbEnsurePools().then(pools => { if (pools.length) sbRenderObjects(); });
            }
            sbRenderObjectTools();
        }

        function sbPlaceItem(item, obj, def) {
            const W = sbState.imageW || 1, H = sbState.imageH || 1;
            item.style.left = obj.x + '%';
            item.style.top = obj.y + '%';
            item.style.width = obj.w + '%';
            // Height in percent of the picture's height, from the object's shape.
            item.style.height = (obj.w * (W / H) * (def.height / def.width)) + '%';
        }

        function sbWireObject(item, obj, def, handle) {
            item.addEventListener('pointerdown', (e) => {
                if (sbMode !== 'objects' || e.button !== 0 || e.target === handle) return;
                e.preventDefault();
                sbSelectObject(obj.uid);
                item.focus();
                const r = document.getElementById('sb-canvas-objects').getBoundingClientRect();
                const sx = e.clientX, sy = e.clientY, ox = obj.x, oy = obj.y;
                let moved = false;
                item.setPointerCapture(e.pointerId);
                item.classList.add('dragging');
                const onMove = (ev) => {
                    const dx = ev.clientX - sx, dy = ev.clientY - sy;
                    if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
                    moved = true;
                    obj.x = Math.round(Math.min(100, Math.max(0, ox + dx / r.width * 100)) * 10) / 10;
                    obj.y = Math.round(Math.min(100, Math.max(0, oy + dy / r.height * 100)) * 10) / 10;
                    sbPlaceItem(item, obj, def);
                };
                const onUp = () => {
                    item.classList.remove('dragging');
                    item.removeEventListener('pointermove', onMove);
                    item.removeEventListener('pointerup', onUp);
                    item.removeEventListener('pointercancel', onUp);
                    if (moved) sbScheduleCompose();
                };
                item.addEventListener('pointermove', onMove);
                item.addEventListener('pointerup', onUp);
                item.addEventListener('pointercancel', onUp);
            });
            // The blue corner: its distance from the object's centre sets the width.
            handle.addEventListener('pointerdown', (e) => {
                if (sbMode !== 'objects' || e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                const r = document.getElementById('sb-canvas-objects').getBoundingClientRect();
                const cx = r.left + obj.x / 100 * r.width;
                handle.setPointerCapture(e.pointerId);
                const onMove = (ev) => {
                    const half = Math.abs(ev.clientX - cx);
                    obj.w = Math.round(Math.min(ObjectPool.MAX_W, Math.max(ObjectPool.MIN_W, 2 * half / r.width * 100)) * 10) / 10;
                    sbPlaceItem(item, obj, def);
                    const size = document.getElementById('sb-obj-size');
                    if (size) size.value = String(Math.round(obj.w));
                };
                const onUp = () => {
                    handle.removeEventListener('pointermove', onMove);
                    handle.removeEventListener('pointerup', onUp);
                    handle.removeEventListener('pointercancel', onUp);
                    sbScheduleCompose();
                };
                handle.addEventListener('pointermove', onMove);
                handle.addEventListener('pointerup', onUp);
                handle.addEventListener('pointercancel', onUp);
            });
            item.addEventListener('keydown', (e) => {
                if (sbMode !== 'objects') return;
                const step = e.shiftKey ? 5 : 1;
                const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
                if (moves[e.key]) {
                    obj.x = Math.min(100, Math.max(0, Math.round((obj.x + moves[e.key][0]) * 10) / 10));
                    obj.y = Math.min(100, Math.max(0, Math.round((obj.y + moves[e.key][1]) * 10) / 10));
                } else if (e.key === '+' || e.key === '=') {
                    obj.w = Math.min(ObjectPool.MAX_W, obj.w + step);
                } else if (e.key === '-' || e.key === '_') {
                    obj.w = Math.max(ObjectPool.MIN_W, obj.w - step);
                } else if (e.key === 'Delete' || e.key === 'Backspace') {
                    e.preventDefault();
                    sbRemoveObject(obj.uid);
                    return;
                } else if (e.key === 'Escape') {
                    sbSelectObject(null);
                    return;
                } else {
                    return;
                }
                e.preventDefault();
                sbSelectObject(obj.uid);
                sbPlaceItem(item, obj, def);
                const size = document.getElementById('sb-obj-size');
                if (size) size.value = String(Math.round(obj.w));
                sbScheduleCompose();
            });
            item.addEventListener('focus', () => { if (sbState.selectedObj !== obj.uid) sbSelectObject(obj.uid); });
        }

        // Selection changes only the outline and the tools: the items stay
        // in place, so a drag that is under way keeps its pointer.
        function sbSelectObject(uid) {
            if (!sbState) return;
            sbState.selectedObj = uid;
            document.querySelectorAll('#sb-canvas-objects .sbo-item').forEach(el => {
                el.classList.toggle('selected', uid !== null && el.dataset.uid === String(uid));
            });
            sbRenderObjectTools();
        }

        function sbRenderObjectTools() {
            const host = document.getElementById('sb-object-tools');
            if (!host || !sbState) return;
            if (sbMode !== 'objects') { host.style.display = 'none'; host.innerHTML = ''; return; }
            host.style.display = '';
            const esc = mcV2Escape;
            const obj = sbState.objects.find(o => o.uid === sbState.selectedObj);
            const def = obj && sbObjDefs[obj.pack + '/' + obj.id];
            const note = `<p>${esc(sbT('hub.sb.obj.note', 'The motion is part of the picture, so every class sees it. Devices set to reduce motion, and printouts, show it still.'))}</p>`;
            if (!obj || !def) {
                host.innerHTML = `<p style="flex-basis: auto;">${esc(sbT('hub.sb.obj.pick', 'Click an object on the picture to change its motion or size.'))}</p>` + note;
                return;
            }
            const labels = SB_MOTION_LABELS();
            host.innerHTML = `
                <strong>${esc(sbObjName(def))}</strong>
                <span style="display: inline-flex; align-items: center; gap: 6px;">
                    <label class="sb-field-label" for="sb-obj-motion" style="margin: 0;">${esc(sbT('hub.sb.obj.motion', 'Motion'))}</label>
                    <select id="sb-obj-motion" class="sb-input" style="width: auto;" data-on-change="sbSetObjectMotion(this.value)">
                        ${ObjectPool.MOTIONS.map(m => `<option value="${m}" ${obj.motion === m ? 'selected' : ''}>${esc(labels[m] || m)}</option>`).join('')}
                    </select>
                </span>
                <span style="display: inline-flex; align-items: center; gap: 6px;">
                    <label class="sb-field-label" for="sb-obj-size" style="margin: 0;">${esc(sbT('hub.sb.obj.size', 'Size'))}</label>
                    <input type="range" id="sb-obj-size" min="${ObjectPool.MIN_W}" max="${ObjectPool.MAX_W}" step="1" value="${Math.round(obj.w)}" data-on-input="sbSetObjectSize(this.value)">
                </span>
                <button type="button" class="btn btn-outline" style="padding: 4px 10px; font-size: 0.8rem; color: #96201A; border-color: #E7B9B5;" data-on-click="sbRemoveObject()">${esc(sbT('hub.sb.obj.remove', 'Remove object'))}</button>
                ${note}`;
        }

        function sbSelectedObject() {
            return sbState ? sbState.objects.find(o => o.uid === sbState.selectedObj) : null;
        }

        function sbSetObjectMotion(value) {
            const obj = sbSelectedObject();
            if (!obj || ObjectPool.MOTIONS.indexOf(value) === -1) return;
            obj.motion = value;
            const def = sbObjDefs[obj.pack + '/' + obj.id];
            const img = document.querySelector(`.sbo-item[data-uid="${obj.uid}"] > img`);
            if (img && def) img.src = sbObjPreviewUrl(def, value);
            sbScheduleCompose();
        }
        window.sbSetObjectMotion = sbSetObjectMotion;

        function sbSetObjectSize(value) {
            const obj = sbSelectedObject();
            const w = Number(value);
            if (!obj || !isFinite(w)) return;
            obj.w = Math.min(ObjectPool.MAX_W, Math.max(ObjectPool.MIN_W, w));
            const def = sbObjDefs[obj.pack + '/' + obj.id];
            const item = document.querySelector(`.sbo-item[data-uid="${obj.uid}"]`);
            if (item && def) sbPlaceItem(item, obj, def);
            sbScheduleCompose();
        }
        window.sbSetObjectSize = sbSetObjectSize;

        function sbRemoveObject(uid) {
            if (!sbState) return;
            const target = (typeof uid === 'number') ? uid : sbState.selectedObj;
            sbState.objects = sbState.objects.filter(o => o.uid !== target);
            if (sbState.selectedObj === target) sbState.selectedObj = null;
            sbObjectsChanged();
        }
        window.sbRemoveObject = sbRemoveObject;

        // ── Joining the picture ────────────────────────────────────────
        // A cheap fingerprint of everything the joined picture depends on.
        function sbObjectsKey() {
            const img = sbState.image || '';
            return [img.length, img.slice(0, 80), img.slice(-80), sbState.imageW, sbState.imageH,
                JSON.stringify(sbState.objects.map(o => [o.pack, o.id, o.x, o.y, o.w, o.motion]))].join('|');
        }

        async function sbBaseForCompose() {
            const img = sbState.image || '';
            if (img.indexOf(SB_LIBRARY_PREFIX) === 0) return { svg: await ObjectPool.loadSvg(img), src: img };
            if (/^data:image\/(jpeg|png|webp);base64,/.test(img)) return { href: img };
            throw new Error('base-not-embeddable');
        }

        async function sbComposeNow() {
            for (let attempt = 0; attempt < 3; attempt++) {
                const key = sbObjectsKey();
                if (sbState.composed && sbState.composedKey === key) return sbState.composed;
                await sbEnsurePools();
                const base = await sbBaseForCompose();
                const placed = [];
                for (const o of sbState.objects) {
                    const def = sbObjDefs[o.pack + '/' + o.id];
                    if (!def) throw new Error('object-missing: ' + o.pack + '/' + o.id);
                    placed.push({ def, svg: await ObjectPool.loadSvg(def.path), x: o.x, y: o.y, w: o.w, motion: o.motion });
                }
                const url = ObjectPool.toDataUrl(ObjectPool.composeScene({
                    width: sbState.imageW, height: sbState.imageH, base, objects: placed
                }));
                // The teacher may have moved something while the files loaded.
                if (sbObjectsKey() === key) {
                    sbState.composed = url;
                    sbState.composedKey = key;
                    return url;
                }
            }
            throw new Error('the objects kept changing');
        }

        function sbScheduleCompose() {
            clearTimeout(sbComposeTimer);
            if (!sbState || !sbState.objects || !sbState.objects.length) {
                sbRenderPreview();
                return;
            }
            const target = sbState;
            sbComposeTimer = setTimeout(() => {
                if (sbState !== target) return;
                sbComposeNow().then(() => { if (sbState === target) sbRenderPreview(); },
                    (err) => console.warn('[sceneBuilder] objects not joined for the preview:', err && err.message));
            }, 300);
        }

        // Reopening a scene with objects: the background comes back from
        // `base` (a library scene) or out of the joined picture (a photo),
        // and the objects from `objects`. A picture that cannot be split
        // again stays as one flat picture.
        function sbHydrateObjects(doc) {
            if (!window.ObjectPool) return;
            const placed = ObjectPool.tidyPlaced(doc.objects);
            if (!placed.length) return;
            const svg = ObjectPool.fromDataUrl(doc.image);
            const libraryPath = (p) => (typeof p === 'string' && p.indexOf(SB_LIBRARY_PREFIX) === 0 && /\.svg$/.test(p)) ? p : '';
            const base = libraryPath(doc.base) || ObjectPool.baseHref(svg) || libraryPath(ObjectPool.baseSrc(svg));
            if (!base) return;
            sbState.image = base;
            sbState.objects = placed.map(o => Object.assign({ uid: ++sbObjUid }, o));
            sbState.composed = doc.image;
            sbState.composedKey = sbObjectsKey();
        }

        function sbNextN() {
            let n = 1;
            const used = new Set(sbState.hotspots.map(h => h.n));
            while (used.has(n)) n++;
            return n;
        }

        function sbRenderCanvas() {
            const dotsHost = document.getElementById('sb-canvas-dots');
            const canvas = document.getElementById('sb-canvas');
            if (!dotsHost || !canvas || !sbState) return;
            dotsHost.innerHTML = '';
            sbState.hotspots.forEach(h => {
                const dot = document.createElement('button');
                dot.type = 'button';
                dot.className = 'scene-hotspot'
                    + (h.roles ? ' role-gated' : '')
                    + (sbState.selected === h.n ? ' selected' : '');
                dot.style.left = h.x + '%';
                dot.style.top = h.y + '%';
                dot.dataset.n = String(h.n);
                dot.setAttribute('aria-label',
                    sbT('hub.sb.aria.hotspot', 'Hotspot {n} — drag to move, click to edit').replace('{n}', h.n));
                const num = document.createElement('span');
                num.className = 'num';
                num.textContent = String(h.n);
                dot.appendChild(num);
                sbWireDotDrag(dot, h);
                dotsHost.appendChild(dot);
            });

            if (!canvas.__sbWired) {
                canvas.__sbWired = true;
                canvas.addEventListener('click', (e) => {
                    if (e.target.closest('.scene-hotspot')) return;
                    if (!sbState || !sbState.image) return;
                    // In Objects mode a click on the picture only drops the
                    // object selection; hotspots are placed in Hotspots mode,
                    // where the objects let clicks through to the picture.
                    if (sbMode === 'objects') {
                        if (!e.target.closest('.sbo-item')) sbSelectObject(null);
                        return;
                    }
                    if (sbState.hotspots.length >= SB_MAX_HOTSPOTS) {
                        sbError(sbT('hub.sb.err.maxHotspots', 'A scene can hold at most 8 hotspots — built-in scenes use 4–6.'));
                        return;
                    }
                    sbError('');
                    const rect = canvas.getBoundingClientRect();
                    const x = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10;
                    const y = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10;
                    const n = sbNextN();
                    sbState.hotspots.push({
                        n, x, y,
                        label: { en: '', el: '' },
                        observation: { en: '', el: '' },
                        roles: null,
                        keyDetail: { en: '', el: '' },
                        keyDetailRole: '',
                        vocab: '',
                        // AR animation (optional). type 'none' = a plain pulsing
                        // dot (default); any other type renders an overlay effect.
                        anim: { type: 'none', status: 'danger', text: { en: '', el: '' }, dir: 'up' }
                    });
                    sbState.selected = n;
                    sbRenderCanvas();
                    sbRenderHotspotList();
                    sbRenderPreview();
                    document.getElementById(`sb-hs-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    document.getElementById(`sb-hs-${n}-label-en`)?.focus();
                });
            }
        }

        // Drag-to-adjust with pointer events; a press without movement is a
        // select-click (opens the hotspot's editor card).
        function sbWireDotDrag(dot, h) {
            dot.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                const canvas = document.getElementById('sb-canvas');
                const rect = canvas.getBoundingClientRect();
                let moved = false;
                dot.setPointerCapture(e.pointerId);
                dot.classList.add('dragging');

                const onMove = (ev) => {
                    const dx = Math.abs(ev.clientX - e.clientX);
                    const dy = Math.abs(ev.clientY - e.clientY);
                    if (dx + dy > 4) moved = true;
                    if (!moved) return;
                    h.x = Math.min(99, Math.max(1, ((ev.clientX - rect.left) / rect.width) * 100));
                    h.y = Math.min(99, Math.max(1, ((ev.clientY - rect.top) / rect.height) * 100));
                    h.x = Math.round(h.x * 10) / 10;
                    h.y = Math.round(h.y * 10) / 10;
                    dot.style.left = h.x + '%';
                    dot.style.top = h.y + '%';
                };
                const onUp = () => {
                    dot.classList.remove('dragging');
                    dot.removeEventListener('pointermove', onMove);
                    dot.removeEventListener('pointerup', onUp);
                    dot.removeEventListener('pointercancel', onUp);
                    if (moved) {
                        sbRenderPreview();
                    } else {
                        sbState.selected = h.n;
                        sbRenderCanvas();
                        sbRenderHotspotList();
                        document.getElementById(`sb-hs-${h.n}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }
                };
                dot.addEventListener('pointermove', onMove);
                dot.addEventListener('pointerup', onUp);
                dot.addEventListener('pointercancel', onUp);
            });
        }

        function sbRenderHotspotList() {
            const host = document.getElementById('sb-hotspot-list');
            if (!host || !sbState) return;
            const esc = mcV2Escape;
            if (!sbState.hotspots.length) {
                host.innerHTML = `<p style="color: var(--text-light); font-size: 0.9rem; margin: 4px 0;">${esc(sbT('hub.sb.noHotspots', 'No hotspots — click the image above to place the first one.'))}</p>`;
                return;
            }
            const roleOptions = (sel) => ['', ...SB_ROLES].map(r =>
                `<option value="${r}" ${sel === r ? 'selected' : ''}>${r ? esc(r.charAt(0).toUpperCase() + r.slice(1)) : esc(sbT('hub.sb.opt.noRole', '—'))}</option>`).join('');

            host.innerHTML = sbState.hotspots
                .slice().sort((a, b) => a.n - b.n)
                .map(h => `
                <div class="sb-hotspot-card${sbState.selected === h.n ? ' selected' : ''}" id="sb-hs-${h.n}">
                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px;">
                        <strong style="font-family: 'JetBrains Mono', monospace;">#${h.n}</strong>
                        <span style="display: inline-flex; align-items: center; gap: 8px;">
                            <label class="sb-field-label" style="margin: 0;" for="sb-hs-${h.n}-roles">${esc(sbT('hub.sb.f.visibleTo', 'Visible to'))}</label>
                            <select id="sb-hs-${h.n}-roles" class="sb-input" style="width: auto;" data-hotspot="${h.n}" data-on-change="sbSetHotspotRoles(Number(this.dataset.hotspot), this.value)">
                                <option value="all" ${!h.roles ? 'selected' : ''}>${esc(sbT('hub.sb.opt.allRoles', 'All roles'))}</option>
                                ${SB_ROLES.map(r => `<option value="${r}" ${h.roles && h.roles[0] === r && h.roles.length === 1 ? 'selected' : ''}>${esc(sbT('hub.sb.opt.onlyRole', 'Only {role}').replace('{role}', r.charAt(0).toUpperCase() + r.slice(1)))}</option>`).join('')}
                            </select>
                            <button type="button" class="btn btn-outline" style="padding: 4px 10px; font-size: 0.8rem; color: #96201A; border-color: #E7B9B5;" data-hotspot="${h.n}" data-on-click="sbRemoveHotspot(Number(this.dataset.hotspot))">${esc(sbT('hub.sb.btn.remove', 'Remove'))}</button>
                        </span>
                    </div>
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
                        <div>
                            <label class="sb-field-label" for="sb-hs-${h.n}-label-en">${esc(sbT('hub.sb.f.titleEn', 'Title (English)'))}</label>
                            <input type="text" id="sb-hs-${h.n}-label-en" class="sb-input" value="${esc(h.label.en)}" data-hotspot="${h.n}" data-on-input="sbSetHotspotField(Number(this.dataset.hotspot), 'label', 'en', this.value)">
                        </div>
                        <div>
                            <label class="sb-field-label" for="sb-hs-${h.n}-label-el">${esc(sbT('hub.sb.f.titleEl', 'Title (Greek)'))}</label>
                            <input type="text" id="sb-hs-${h.n}-label-el" class="sb-input" value="${esc(h.label.el)}" data-hotspot="${h.n}" data-on-input="sbSetHotspotField(Number(this.dataset.hotspot), 'label', 'el', this.value)">
                        </div>
                        <div>
                            <label class="sb-field-label" for="sb-hs-${h.n}-obs-en">${esc(sbT('hub.sb.f.obsEn', 'Observation prompt (English)'))}</label>
                            <textarea id="sb-hs-${h.n}-obs-en" class="sb-input" rows="2" data-hotspot="${h.n}" data-on-input="sbSetHotspotField(Number(this.dataset.hotspot), 'observation', 'en', this.value)">${esc(h.observation.en)}</textarea>
                        </div>
                        <div>
                            <label class="sb-field-label" for="sb-hs-${h.n}-obs-el">${esc(sbT('hub.sb.f.obsEl', 'Observation prompt (Greek)'))}</label>
                            <textarea id="sb-hs-${h.n}-obs-el" class="sb-input" rows="2" data-hotspot="${h.n}" data-on-input="sbSetHotspotField(Number(this.dataset.hotspot), 'observation', 'el', this.value)">${esc(h.observation.el)}</textarea>
                        </div>
                    </div>
                    <details ${(h.keyDetail.en || h.keyDetail.el || h.vocab) ? 'open' : ''}>
                        <summary style="font-size: 0.82rem; font-weight: 600; cursor: pointer; color: #3E4A57;">${esc(sbT('hub.sb.f.advanced', 'Role-exclusive key detail & vocabulary (optional)'))}</summary>
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px;">
                            <div>
                                <label class="sb-field-label" for="sb-hs-${h.n}-kd-en">${esc(sbT('hub.sb.f.kdEn', 'Key detail (English)'))}</label>
                                <textarea id="sb-hs-${h.n}-kd-en" class="sb-input" rows="2" data-hotspot="${h.n}" data-on-input="sbSetHotspotField(Number(this.dataset.hotspot), 'keyDetail', 'en', this.value)">${esc(h.keyDetail.en)}</textarea>
                            </div>
                            <div>
                                <label class="sb-field-label" for="sb-hs-${h.n}-kd-el">${esc(sbT('hub.sb.f.kdEl', 'Key detail (Greek)'))}</label>
                                <textarea id="sb-hs-${h.n}-kd-el" class="sb-input" rows="2" data-hotspot="${h.n}" data-on-input="sbSetHotspotField(Number(this.dataset.hotspot), 'keyDetail', 'el', this.value)">${esc(h.keyDetail.el)}</textarea>
                            </div>
                            <div>
                                <label class="sb-field-label" for="sb-hs-${h.n}-kd-role">${esc(sbT('hub.sb.f.kdRole', 'Key detail goes to role'))}</label>
                                <select id="sb-hs-${h.n}-kd-role" class="sb-input" data-hotspot="${h.n}" data-on-change="sbSetHotspotScalar(Number(this.dataset.hotspot), 'keyDetailRole', this.value)">${roleOptions(h.keyDetailRole)}</select>
                            </div>
                            <div>
                                <label class="sb-field-label" for="sb-hs-${h.n}-vocab">${esc(sbT('hub.sb.f.vocab', 'Vocabulary term (links the dictionary)'))}</label>
                                <input type="text" id="sb-hs-${h.n}-vocab" class="sb-input" value="${esc(h.vocab)}" placeholder="e.g. compressor" data-hotspot="${h.n}" data-on-input="sbSetHotspotScalar(Number(this.dataset.hotspot), 'vocab', this.value)">
                            </div>
                        </div>
                    </details>
                    ${sbAnimBlock(h, esc)}
                </div>`).join('');
        }

        // Animation authoring block for one hotspot. Effect 'none' = the
        // default pulsing dot; the six listed primitives render an AR overlay
        // (see CustomScenes.ANIM_TYPES). The direction control only appears for
        // primitives that use it. Tag text is bilingual (validated on save).
        function sbAnimBlock(h, esc) {
            const a = h.anim || { type: 'none', status: 'danger', text: { en: '', el: '' }, dir: 'up' };
            const TYPES = [
                ['none', sbT('hub.sb.anim.none', 'None (plain dot)')],
                ['mark', sbT('hub.sb.anim.mark', 'Scan / flag evidence')],
                ['thermal', sbT('hub.sb.anim.thermal', 'Heat / thermal')],
                ['electrical', sbT('hub.sb.anim.electrical', 'Electrical / arcing')],
                ['leak', sbT('hub.sb.anim.leak', 'Leak / drip')],
                ['vibration', sbT('hub.sb.anim.vibration', 'Vibration / strain')],
                ['airflow', sbT('hub.sb.anim.airflow', 'Airflow / obstruction')]
            ];
            const STATUSES = [
                ['danger', sbT('hub.sb.anim.danger', 'Danger (red)')],
                ['beacon', sbT('hub.sb.anim.beacon', 'Highlight (blue)')],
                ['info', sbT('hub.sb.anim.info', 'Info (teal)')],
                ['success', sbT('hub.sb.anim.success', 'OK (green)')]
            ];
            const DIRS = [['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→']];
            const opt = (pairs, sel) => pairs.map(([v, lbl]) => `<option value="${v}" ${sel === v ? 'selected' : ''}>${esc(lbl)}</option>`).join('');
            const on = a.type && a.type !== 'none';
            const usesDir = a.type === 'airflow' || a.type === 'leak';
            return `
                <details ${on ? 'open' : ''} style="margin-top: 8px;">
                    <summary style="font-size: 0.82rem; font-weight: 600; cursor: pointer; color: #3E4A57;">${esc(sbT('hub.sb.f.anim', 'AR animation (optional — AR condition only)'))}</summary>
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px;">
                        <div>
                            <label class="sb-field-label" for="sb-hs-${h.n}-anim-type">${esc(sbT('hub.sb.f.animType', 'Effect'))}</label>
                            <select id="sb-hs-${h.n}-anim-type" class="sb-input" data-hotspot="${h.n}" data-on-change="sbSetHotspotAnim(Number(this.dataset.hotspot), 'type', this.value)">${opt(TYPES, a.type || 'none')}</select>
                        </div>
                        ${on ? `
                        <div>
                            <label class="sb-field-label" for="sb-hs-${h.n}-anim-status">${esc(sbT('hub.sb.f.animColour', 'Colour'))}</label>
                            <select id="sb-hs-${h.n}-anim-status" class="sb-input" data-hotspot="${h.n}" data-on-change="sbSetHotspotAnim(Number(this.dataset.hotspot), 'status', this.value)">${opt(STATUSES, a.status || 'danger')}</select>
                        </div>
                        <div>
                            <label class="sb-field-label" for="sb-hs-${h.n}-anim-en">${esc(sbT('hub.sb.f.animTagEn', 'Label on the effect (English)'))}</label>
                            <input type="text" id="sb-hs-${h.n}-anim-en" class="sb-input" value="${esc(a.text?.en || '')}" placeholder="${esc(sbT('hub.sb.ph.animTag', 'e.g. 6°C · TOO WARM'))}" data-hotspot="${h.n}" data-on-input="sbSetHotspotAnimText(Number(this.dataset.hotspot), 'en', this.value)">
                        </div>
                        <div>
                            <label class="sb-field-label" for="sb-hs-${h.n}-anim-el">${esc(sbT('hub.sb.f.animTagEl', 'Label on the effect (Greek)'))}</label>
                            <input type="text" id="sb-hs-${h.n}-anim-el" class="sb-input" value="${esc(a.text?.el || '')}" data-hotspot="${h.n}" data-on-input="sbSetHotspotAnimText(Number(this.dataset.hotspot), 'el', this.value)">
                        </div>
                        ${usesDir ? `
                        <div>
                            <label class="sb-field-label" for="sb-hs-${h.n}-anim-dir">${esc(sbT('hub.sb.f.animDir', 'Direction'))}</label>
                            <select id="sb-hs-${h.n}-anim-dir" class="sb-input" style="width: auto;" data-hotspot="${h.n}" data-on-change="sbSetHotspotAnim(Number(this.dataset.hotspot), 'dir', this.value)">${opt(DIRS, a.dir || 'up')}</select>
                        </div>` : ''}` : ''}
                    </div>
                    ${on ? `<p style="font-size: 0.76rem; color: var(--text-light); margin: 8px 0 0;">${esc(sbT('hub.sb.anim.note', 'Animations appear only in the AR condition. The observation prompt must carry the meaning on its own; the effect only draws attention.'))}</p>` : ''}
                </details>`;
        }

        function sbSetHotspotField(n, field, lang, value) {
            const h = sbState?.hotspots.find(x => x.n === n);
            if (!h) return;
            h[field][lang] = value;
            sbSchedulePreview();
        }
        window.sbSetHotspotField = sbSetHotspotField;

        function sbSetHotspotScalar(n, field, value) {
            const h = sbState?.hotspots.find(x => x.n === n);
            if (!h) return;
            h[field] = value;
            sbSchedulePreview();
        }
        window.sbSetHotspotScalar = sbSetHotspotScalar;

        function sbSetHotspotRoles(n, value) {
            const h = sbState?.hotspots.find(x => x.n === n);
            if (!h) return;
            h.roles = (value === 'all') ? null : [value];
            sbRenderCanvas();
            sbRenderPreview();
        }
        window.sbSetHotspotRoles = sbSetHotspotRoles;

        // Animation fields live under hotspot.anim. Changing the effect type
        // re-renders the card so the direction control shows only for the
        // primitives that use it (airflow/leak).
        function sbSetHotspotAnim(n, field, value) {
            const h = sbState?.hotspots.find(x => x.n === n);
            if (!h) return;
            if (!h.anim) h.anim = { type: 'none', status: 'danger', text: { en: '', el: '' }, dir: 'up' };
            h.anim[field] = value;
            if (field === 'type') sbRenderHotspotList();
            sbSchedulePreview();
        }
        window.sbSetHotspotAnim = sbSetHotspotAnim;

        function sbSetHotspotAnimText(n, lang, value) {
            const h = sbState?.hotspots.find(x => x.n === n);
            if (!h) return;
            if (!h.anim) h.anim = { type: 'none', status: 'danger', text: { en: '', el: '' }, dir: 'up' };
            if (!h.anim.text) h.anim.text = { en: '', el: '' };
            h.anim.text[lang] = value;
            sbSchedulePreview();
        }
        window.sbSetHotspotAnimText = sbSetHotspotAnimText;

        function sbRemoveHotspot(n) {
            if (!sbState) return;
            sbState.hotspots = sbState.hotspots.filter(h => h.n !== n);
            if (sbState.selected === n) sbState.selected = null;
            sbRenderCanvas();
            sbRenderHotspotList();
            sbRenderPreview();
        }
        window.sbRemoveHotspot = sbRemoveHotspot;

        let sbPreviewTimer = null;
        function sbSchedulePreview() {
            clearTimeout(sbPreviewTimer);
            sbPreviewTimer = setTimeout(sbRenderPreview, 350);
        }

        function sbBuildSceneDoc() {
            const scenario = sbFindScenario(sbState.scenarioId);
            const subjectId = scenario?.specialization || '';
            const week = scenario?.week ?? 1;
            return {
                // Owner-keyed. scenarioId/locationId are shipped constants
                // shared by every teacher, so the old global id meant one
                // teacher's publish (a full .set()) silently replaced another's
                // scene, and their delete removed it. The scenario doc saved a
                // few lines below has been owner-keyed all along.
                id: CustomScenes.docIdFor(sbState.scenarioId, sbState.locationId,
                    (window.currentTeacher || {}).uid || null),
                subjectId,
                scenarioId: sbState.scenarioId,
                locationId: sbState.locationId,
                week,
                subjectWeekKey: `${subjectId}::w${week}`,
                title: (() => {
                    const loc = (scenario?.locations || []).find(l => (l.id || '') === sbState.locationId);
                    return (loc && loc.name) || { en: '', el: '' };
                })(),
                // With objects, the joined picture (sbComposeNow keeps it
                // current; sbSaveScene joins it afresh before writing).
                image: ((sbState.objects && sbState.objects.length) ? sbState.composed : '') || sbState.image,
                imageW: sbState.imageW,
                imageH: sbState.imageH,
                // Placed objects, kept beside the joined picture so the
                // teacher can reopen the scene and move them again. Written
                // only when there are some, so a scene without objects stays
                // exactly as before.
                ...((sbState.objects && sbState.objects.length) ? {
                    objects: sbState.objects.map(o => ({ pack: o.pack, id: o.id, x: o.x, y: o.y, w: o.w, motion: o.motion })),
                    base: sbState.image.indexOf(SB_LIBRARY_PREFIX) === 0 ? sbState.image : 'photo'
                } : {}),
                hotspots: sbState.hotspots.slice().sort((a, b) => a.n - b.n).map(h => ({
                    n: h.n, x: h.x, y: h.y,
                    label: h.label,
                    observation: h.observation,
                    roles: h.roles || null,
                    keyDetail: (h.keyDetail.en || h.keyDetail.el) ? h.keyDetail : null,
                    keyDetailRole: h.keyDetailRole || null,
                    vocab: h.vocab || null,
                    // Persist the animation only when one is chosen, so a scene
                    // with no animations stays byte-identical to before and
                    // CustomScenes.toEngineScene returns null for it.
                    anim: (h.anim && h.anim.type && h.anim.type !== 'none') ? {
                        type: h.anim.type,
                        status: h.anim.status || 'danger',
                        text: (h.anim.text && (h.anim.text.en || h.anim.text.el)) ? h.anim.text : null,
                        dir: (h.anim.type === 'airflow' || h.anim.type === 'leak') ? (h.anim.dir || 'up') : null
                    } : null
                })),
                // The author, and the rules check it against the writer's
                // uid as well as against the doc id — so it must be the real
                // uid or nothing. A `|| 'local'` placeholder would produce a
                // doc whose stamp disagreed with its own key; the
                // publish guard in sbSaveScene rejects that case before the
                // write, and an empty string here makes the disagreement
                // impossible rather than merely unreachable.
                createdBy: (window.currentTeacher && window.currentTeacher.uid) || '',
                updatedAt: new Date().toISOString()
            };
        }

        function sbRenderPreview() {
            const host = document.getElementById('sb-preview');
            if (!host || !sbState || !sbState.image || !window.ARHotspots || !window.CustomScenes) return;
            const lang = document.getElementById('sb-preview-lang')?.value || 'en';
            const role = document.getElementById('sb-preview-role')?.value || 'all';
            const doc = sbBuildSceneDoc();
            // Role filter mirrors ARHotspots.visibleForRole in the
            // asymmetric condition: a hotspot with a role list is hidden
            // from everyone else.
            if (role !== 'all') {
                doc.hotspots = doc.hotspots.filter(h => !h.roles || h.roles.indexOf(role) !== -1);
            }
            const inline = CustomScenes.toSpecScene(doc);
            if (inline) ARHotspots.renderSceneIllustration(host, inline, { lang });
        }
        window.sbRenderPreview = sbRenderPreview;

        function sbValidate() {
            const missing = [];
            if (!sbState.image) missing.push(sbT('hub.sb.err.noImage', 'Upload an image or choose a library scene first.'));
            if (!sbState.hotspots.length) missing.push(sbT('hub.sb.err.noHotspots', 'Place at least one hotspot.'));
            sbState.hotspots.forEach(h => {
                if (!h.label.en.trim() || !h.label.el.trim() ||
                    !h.observation.en.trim() || !h.observation.el.trim()) {
                    missing.push(sbT('hub.sb.err.bilingual', 'Hotspot #{n} needs its title and observation prompt in BOTH languages.').replace('{n}', h.n));
                }
                const hasKd = h.keyDetail.en.trim() || h.keyDetail.el.trim();
                if (hasKd && (!h.keyDetail.en.trim() || !h.keyDetail.el.trim())) {
                    missing.push(sbT('hub.sb.err.kdBilingual', 'Hotspot #{n}: the key detail needs both languages.').replace('{n}', h.n));
                }
                if (hasKd && !h.keyDetailRole) {
                    missing.push(sbT('hub.sb.err.kdRole', 'Hotspot #{n}: pick which role receives the key detail.').replace('{n}', h.n));
                }
                // Animation tag text is bilingual-or-blank, same one-language
                // -at-a-time research invariant as every other authored pair.
                const at = h.anim && h.anim.text;
                const hasTag = at && (at.en.trim() || at.el.trim());
                if (hasTag && (!at.en.trim() || !at.el.trim())) {
                    missing.push(sbT('hub.sb.err.animBilingual', 'Hotspot #{n}: the animation label needs both languages (or leave both blank).').replace('{n}', h.n));
                }
            });
            return missing;
        }

        async function sbSaveScene() {
            if (!sbState || !window.CustomScenes) return;
            const problems = sbValidate();
            if (problems.length) {
                sbError(problems.join(' '));
                return;
            }
            sbError('');
            sbStatus(sbT('hub.sb.saving', 'Saving scene…'));

            // Objects are drawn into the picture now, so what is saved is
            // exactly what the preview shows.
            let joined = '';
            if (sbState.objects && sbState.objects.length) {
                try {
                    joined = await sbComposeNow();
                } catch (err) {
                    console.warn('[sceneBuilder] objects not joined:', err && err.message);
                    sbStatus('');
                    sbError((err && err.message === 'base-not-embeddable')
                        ? sbT('hub.sb.err.objBase', 'Objects can be added to library scenes and to photos uploaded here.')
                        : sbT('hub.sb.err.objCompose', 'The objects could not be added to the picture. Check the connection and try again.'));
                    return;
                }
                if (joined.length >= ObjectPool.MAX_IMAGE_CHARS) {
                    sbStatus('');
                    sbError(sbT('hub.sb.err.objTooBig', 'The picture is too large to save with its objects. Remove an object or use a smaller photo.'));
                    return;
                }
            }

            const sceneDoc = sbBuildSceneDoc();
            if (joined) sceneDoc.image = joined;
            try {
                if (!db) throw new Error(sbT('hub.sb.err.noCloud', 'Cloud not configured — scenes cannot be published from the hub.'));

                // The owner is part of the scene's IDENTITY now
                // (sbBuildSceneDoc keys the doc `cs__<uid>__…`), so it has to be
                // checked HERE rather than beside the scenario write forty lines
                // below. With no owner the id degrades to the legacy GLOBAL
                // shape, and the `.set()` is a full overwrite — it would replace
                // whatever another teacher published for the same built-in
                // location, which is the precise defect the owner-keying closes.
                //
                // Unreachable today: the hub keeps the document hidden until auth
                // resolves and redirects signed-out visitors, and the rules deny
                // an unauthenticated write. That is exactly why it is pinned at
                // the write instead of argued from three files away — an
                // invariant that depends on a reader reconstructing the auth gate
                // is one refactor away from being false.
                const sbOwnerUid = customScenarioOwnerUid();
                const sbSaveDocId = customScenarioDocId(sbState.scenarioId);
                if (!sbOwnerUid || !sbSaveDocId ||
                    String(sceneDoc.id).indexOf('cs__' + sbOwnerUid + '__') !== 0) {
                    throw new Error(sbT('hub.sb.err.signedOut',
                        'You must be signed in to publish a scene.'));
                }

                // Bounded like the subject save and the team-grade commit:
                // offline, a Firestore write promise never settles, so the
                // await would stall on "Saving scene…" forever and every extra
                // click on Publish would queue another full copy of the image doc.
                await hubWithTimeout(db.collection('customScenes').doc(sceneDoc.id).set(sceneDoc), HUB_SAVE_TIMEOUT_MS);

                // MIGRATE, don't duplicate. The builder hydrates from the
                // legacy global doc too (sbLoadExistingScene → getForLocation's
                // fallback), so an ordinary edit-and-save of a legacy scene
                // would leave BOTH documents standing — and then Delete
                // would remove only the owned one while the legacy copy went
                // on resolving through that same fallback. The teacher is told
                // "the image is deleted with it (permanently)" and the photo
                // would keep rendering for their students.
                //
                // Gated on createdBy, which is not optional: a legacy doc is
                // SHARED ground, and teacher B hydrating and re-publishing
                // must not delete teacher A's scene. Only the publishing
                // teacher's own legacy copy is collapsed into their owned one.
                await sbRetireOwnLegacyScene(sbOwnerUid);

                // Wire the scenario doc: the location carries the scene
                // reference + the derived built-in-schema hotspots (which
                // drive the observation tracker and role gating through the
                // exact code paths the built-ins use), and the per-role key
                // details land in narrativePerspectives (AR display + the
                // print kit's SHEET C 🔑 line).
                const scenario = sbFindScenario(sbState.scenarioId);
                if (!scenario) throw new Error('scenario missing from SCENARIOS_DATA');
                const full = JSON.parse(JSON.stringify(scenario));
                const loc = (full.locations || []).find(l => (l.id || '') === sbState.locationId);
                if (!loc) throw new Error('location missing from scenario');
                loc.customSceneId = sceneDoc.id;
                if (!loc.content) loc.content = {};
                // The scene REPLACES the location's built-in observation
                // points, so keep them beside it (once — a re-publish finds
                // only scene-derived ids here and leaves the copy alone) for
                // sbDeleteScene to put back. Scene-derived ids carry the
                // `cs__` doc-id prefix; built-in ids never do.
                const sbBuiltinHotspots = (loc.content.hotspots || []).filter(h =>
                    !(h && typeof h.id === 'string' && h.id.indexOf('cs__') === 0));
                if (sbBuiltinHotspots.length && !Array.isArray(loc.content.builtinHotspots)) {
                    loc.content.builtinHotspots = sbBuiltinHotspots;
                }
                loc.content.hotspots = CustomScenes.toScenarioHotspots(sceneDoc);
                const persp = loc.content.narrativePerspectives || {};
                // Rebuild scene-derived key details from scratch on every
                // save (idempotent re-publish), preserving any non-scene
                // fields a perspective already carries.
                SB_ROLES.forEach(role => {
                    const lines = sceneDoc.hotspots
                        .filter(h => h.keyDetail && h.keyDetailRole === role)
                        .map(h => ({
                            en: `${h.label.en}: ${h.keyDetail.en}`,
                            el: `${h.label.el}: ${h.keyDetail.el}`
                        }));
                    if (lines.length) {
                        persp[role] = persp[role] || {};
                        persp[role].keyDetail = {
                            en: lines.map(l => l.en).join('\n'),
                            el: lines.map(l => l.el).join('\n')
                        };
                        persp[role].keyDetailSource = 'customScene';
                    } else if (persp[role] && persp[role].keyDetailSource === 'customScene') {
                        delete persp[role].keyDetail;
                        delete persp[role].keyDetailSource;
                    }
                });
                if (Object.keys(persp).length) loc.content.narrativePerspectives = persp;

                // Owner resolved and checked above, before the scene write.
                await hubWithTimeout(db.collection('customScenarios').doc(sbSaveDocId).set({
                    ...full,
                    ownerUid: sbOwnerUid,
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    updatedBy: sbOwnerUid
                }), HUB_SAVE_TIMEOUT_MS);

                // Mirror into the hub's SCENARIOS_DATA so print materials
                // pick the scene up without a reload.
                for (const specData of Object.values(SCENARIOS_DATA)) {
                    const idx = (specData.scenarios || []).findIndex(s => s.id === full.id);
                    if (idx !== -1) { specData.scenarios[idx] = full; }
                }
                populateScenarioDropdown();
                if (typeof populateCardsScenarioDropdown === 'function') populateCardsScenarioDropdown();
                CustomScenes.clearCache();

                sbState.existing = true;
                document.getElementById('sb-delete-btn').style.display = '';
                sbStatus(sbT('hub.sb.saved', 'Scene published. Students see it at the location after a reload; the print kit picks it up on the next generation.'), 'success');
                // A help for what comes next, never a reason to call a saved scene unsaved.
                try { sbRenderNext(); } catch (e) { console.warn('[sceneBuilder] next step skipped:', e && e.message); }
            } catch (err) {
                if (err && err.message === 'timeout') {
                    // Deliberately NOT "could not save" — the queued write may
                    // still land, but only while the tab stays open, and the
                    // scenario wiring after it only happens on a re-publish.
                    console.warn('[sceneBuilder] save timed out:', sceneDoc.id);
                    sbStatus(sbT('hub.sb.err.saveTimeout', 'Not published yet — the connection is not responding. Keep the tab open and press Publish again once you are back online; if you close the tab now the scene is lost.'), 'error');
                    return;
                }
                console.error('[sceneBuilder] save failed:', err);
                sbStatus((sbT('hub.sb.err.save', 'Could not save: ')) + (err && err.message), 'error');
            }
        }
        window.sbSaveScene = sbSaveScene;

        /**
         * Delete the legacy GLOBAL scene doc for the location currently open
         * in the builder, but only when the signed-in teacher authored it.
         *
         * `createdBy` is the discriminator the legacy id cannot provide: the
         * old `cs__<scenarioId>__<locationId>` key was shared by every teacher
         * who published for that built-in location, so an ungated delete would
         * destroy a colleague's scene. A doc with no `createdBy` at all is left
         * alone for the same reason — unknown authorship is not the signed-in teacher's.
         *
         * Best-effort throughout: the retirement is cleanup, and a failure here must
         * never fail the publish or the delete that called it.
         */
        async function sbRetireOwnLegacyScene(ownerUid) {
            try {
                if (!db || !ownerUid || !sbState) return false;
                const legacyId = CustomScenes.docIdFor(sbState.scenarioId, sbState.locationId);
                // Nothing to do when owner-keying is off (no uid) — the ids
                // would be the same document.
                if (legacyId === CustomScenes.docIdFor(sbState.scenarioId, sbState.locationId, ownerUid)) return false;
                // Bounded like the writes in sbSaveScene / sbDeleteScene that
                // await the retirement: offline the delete never settles, and a bare
                // await here stalled both callers past their own timeouts. A
                // timeout lands in the catch below as "cleanup skipped".
                const snap = await hubWithTimeout(db.collection('customScenes').doc(legacyId).get(), HUB_SAVE_TIMEOUT_MS);
                if (!snap || !snap.exists) return false;
                if (((snap.data() || {}).createdBy || '') !== ownerUid) return false;
                await hubWithTimeout(db.collection('customScenes').doc(legacyId).delete(), HUB_SAVE_TIMEOUT_MS);
                CustomScenes.clearCache();
                return true;
            } catch (err) {
                console.warn('[sceneBuilder] legacy scene cleanup skipped:', err && err.message);
                return false;
            }
        }

        async function sbDeleteScene() {
            if (!sbState || !sbState.existing || !window.CustomScenes) return;
            if (!await mvConfirm(sbT('hub.sb.confirmDelete',
                'Delete the scene? The image is deleted with it (permanently). Students keep the text content of the location.'), { title: sbT('hub.sb.confirmDeleteTitle', 'Delete scene?'), okText: sbT('hub.sb.delete', 'Delete'), cancelText: sbT('hub.common.cancel', 'Cancel'), danger: true })) return;
            // Delete only OUR copy. `sbState.existing` may have been
            // loaded from a legacy global doc, so fall back to that id when
            // the signed-in teacher has no owned scene — a teacher must still be able to
            // remove a scene they themselves published under the legacy id.
            const _sbOwner = (window.currentTeacher || {}).uid || null;
            const sceneId = CustomScenes.docIdFor(sbState.scenarioId, sbState.locationId, _sbOwner);
            try {
                if (db) {
                    const _ownedSnap = await db.collection('customScenes').doc(sceneId).get()
                        .catch(() => null);
                    const _targetId = (_ownedSnap && _ownedSnap.exists)
                        ? sceneId
                        : CustomScenes.docIdFor(sbState.scenarioId, sbState.locationId);
                    // Bounded: offline the delete never settles (see sbSaveScene).
                    await hubWithTimeout(db.collection('customScenes').doc(_targetId).delete(), HUB_SAVE_TIMEOUT_MS);
                    // And the signed-in teacher's legacy copy, if one is still standing beside
                    // it. Choosing ONE id would make the dialog's "deleted with it
                    // (permanently)" false whenever both existed: the legacy
                    // doc would keep resolving through getForLocation's fallback, so
                    // the teacher and their students would both go on seeing the
                    // photo — and firestore.rules calls deleting the doc "the
                    // GDPR retention story". Gated on createdBy so a
                    // colleague's scene is never collateral.
                    if (_targetId === sceneId) await sbRetireOwnLegacyScene(_sbOwner);
                    // Unwire the scenario doc if it references the deleted scene.
                    const sbUnwireDocId = customScenarioDocId(sbState.scenarioId);
                    const snap = sbUnwireDocId
                        ? await db.collection('customScenarios').doc(sbUnwireDocId).get()
                        : { exists: false };
                    if (snap.exists) {
                        const full = snap.data();
                        const loc = (full.locations || []).find(l => (l.id || '') === sbState.locationId);
                        // Unwire whichever id the scenario actually
                        // references: _targetId is the doc we just deleted, and
                        // for a scene published under the legacy id that is the
                        // legacy global id, not the owned one.
                        if (loc && loc.customSceneId === _targetId) {
                            delete loc.customSceneId;
                            if (loc.content) {
                                // Only remove scene-derived content.
                                loc.content.hotspots = (loc.content.hotspots || []).filter(h =>
                                    !(typeof h.id === 'string' && h.id.indexOf(_targetId + '__h') === 0));
                                // Put back the built-in observation points the
                                // scene replaced at publish (kept by sbSaveScene);
                                // without them the location had NO hotspots and
                                // the observation gate became vacuous. A scene
                                // published without that copy has nothing
                                // to restore, and stays as it is.
                                if (Array.isArray(loc.content.builtinHotspots)) {
                                    const kept = loc.content.hotspots;
                                    loc.content.hotspots = kept.concat(loc.content.builtinHotspots.filter(b =>
                                        !kept.some(h => h && b && h.id === b.id)));
                                }
                                delete loc.content.builtinHotspots;
                                const persp = loc.content.narrativePerspectives || {};
                                Object.keys(persp).forEach(role => {
                                    if (persp[role] && persp[role].keyDetailSource === 'customScene') {
                                        delete persp[role].keyDetail;
                                        delete persp[role].keyDetailSource;
                                    }
                                });
                            }
                            full.ownerUid = customScenarioOwnerUid() || full.ownerUid;
                            await hubWithTimeout(db.collection('customScenarios').doc(customScenarioDocId(full.id)).set(full), HUB_SAVE_TIMEOUT_MS);
                            for (const specData of Object.values(SCENARIOS_DATA)) {
                                const idx = (specData.scenarios || []).findIndex(s => s.id === full.id);
                                if (idx !== -1) { specData.scenarios[idx] = full; }
                            }
                        }
                    }
                }
                CustomScenes.clearCache();
                sbState.existing = false;
                sbState.image = '';
                sbState.hotspots = [];
                sbState.objects = [];
                sbState.selectedObj = null;
                sbState.composed = null;
                sbState.composedKey = '';
                sbRefreshEditor();
                document.getElementById('sb-editor').style.display = 'none';
                sbStatus(sbT('hub.sb.deleted', 'Scene and its image deleted.'), 'success');
            } catch (err) {
                if (err && err.message === 'timeout') {
                    // The queued delete may still land while the tab stays
                    // open; the scenario unwiring after it needs another Delete.
                    console.warn('[sceneBuilder] delete timed out:', sceneId);
                    sbStatus(sbT('hub.sb.err.deleteTimeout', 'Not deleted yet — the connection is not responding. Keep the tab open and press Delete again once you are back online; if you close the tab now the scene stays.'), 'error');
                    return;
                }
                console.error('[sceneBuilder] delete failed:', err);
                sbStatus((sbT('hub.sb.err.delete', 'Could not delete: ')) + (err && err.message), 'error');
            }
        }
        window.sbDeleteScene = sbDeleteScene;

        async function deleteSubject(id) {
            if (!window.SubjectsRegistry || SubjectsRegistry.isBuiltinId(id)) return;
            const subject = SubjectsRegistry.get(id);
            if (!subject) return;

            // A subject with published scenarios should be deactivated, not
            // deleted — deleting would orphan its scenarios in the student
            // app. We can only check the buckets loaded in the CURRENT hub.
            const hasScenarios = typeof SCENARIOS_DATA !== 'undefined' &&
                SCENARIOS_DATA[id] && Array.isArray(SCENARIOS_DATA[id].scenarios) &&
                SCENARIOS_DATA[id].scenarios.length > 0;
            const warn = hasScenarios
                ? subjT('hub.subj.confirmDeleteWithScenarios',
                    'The subject has published scenarios — students will lose access to them. Consider unticking "Visible in the student app" instead. Delete anyway?')
                : subjT('hub.subj.confirmDelete', 'Delete the subject?');
            if (!await mvConfirm(warn, { title: subjT('hub.subj.deleteTitle', 'Delete subject?'), okText: subjT('hub.subj.deleteOk', 'Delete'), danger: true })) return;

            try {
                // Bounded like saveSubject: offline, the delete promise never
                // settles, so the await would stall with no status at all.
                if (db) await hubWithTimeout(db.collection('subjects').doc(id).delete(), HUB_SAVE_TIMEOUT_MS);
                SubjectsRegistry.removeCached(id);
                renderSubjectsManager();
                populateSpecializationDropdown();
                subjectsStatus(subjT('hub.subj.deleted', 'Subject deleted.'), 'success');
                setTimeout(() => subjectsStatus(''), 4000);
            } catch (err) {
                if (err && err.message === 'timeout') {
                    // The queued delete may still land while the tab stays open.
                    console.warn('[subjects] delete timed out:', id);
                    subjectsStatus(subjT('hub.subj.err.deleteTimeout', 'Not deleted yet — the connection is not responding. Keep the tab open and the delete will finish once you are back online; if you close the tab now the subject stays.'), 'error');
                    return;
                }
                console.error('[subjects] delete failed:', err);
                subjectsStatus(subjT('hub.subj.err.delete', 'Could not delete: ') + (err && err.message), 'error');
            }
        }
        window.deleteSubject = deleteSubject;

        function mcRenderActiveSubtab() {
            // Route to the per-subtab renderer. Each renderer is
            // responsible for its own "pick a class first" empty state.
            switch (mcActiveSubtab) {
                case 'teams':
                    mcRenderTeamsSubtab();
                    break;
                case 'session':
                    mcRenderSessionSubtab();
                    break;
                case 'grading':
                    mcRenderGradingSubtab();
                    break;
                case 'settings':
                    mcRenderSettingsSubtab();
                    break;
            }
        }

        // ---------- Teams sub-tab ----------
        function mcRenderTeamsSubtab() {
            const container = document.getElementById('mc-teams-container');
            if (!container) return;

            const selected = window.AppState ? AppState.getSelectedClassName() : null;

            // Weekly role rotation is automatic — say so up front, so teachers
            // don't search the pane for a manual "reassign roles" control.
            const roleHintEl = document.getElementById('mc-teams-role-hint');
            if (roleHintEl) {
                if (selected) {
                    roleHintEl.textContent = hubT('hub.mc.teams.roleRotationHint',
                        'Team roles (Navigator, Narrator, Recorder, Critic) rotate automatically each week — every student takes every role across the cycle, so there is nothing to reassign by hand.');
                    roleHintEl.style.display = '';
                } else {
                    roleHintEl.style.display = 'none';
                }
            }

            if (!selected) {
                container.innerHTML = `
                    <div style="padding: 40px 20px; text-align: center; color: var(--text-light);">
                        <p style="font-style: italic;">${hubT('hub.mc.teams.pickClass', 'Pick a class on the left to manage its teams.')}</p>
                    </div>
                `;
                if (window.MCStudentRoster) MCStudentRoster.render(null);
                return;
            }

            if (!window.TeamManager || !window.TeamManagerUI) {
                container.innerHTML = `<p style="color: #C22D23;">${hubT('hub.mc.teams.notLoaded', 'Team manager not loaded.')}</p>`;
                if (window.MCStudentRoster) MCStudentRoster.render(null);
                return;
            }

            // Teams persist to Firebase but the hub reads them from localStorage.
            // On a fresh browser/device/preview-origin localStorage is empty, so
            // the carousel + "Logged-in students" assignment would show no teams
            // and addToRoster would fail "Team not found". Hydrate the selected class's
            // teams from Firebase whenever the teacher lands on it (once per
            // class selection — the __mcTeamsHydrated latch stops hot re-renders
            // from refetching). refreshClassTeamsFromCloud makes the CLOUD
            // authoritative for the class: it replaces the local cache (teams
            // deleted elsewhere disappear too) and advances the T### mint
            // counter so a create on the local device can never overwrite a cloud
            // team. _specId comes from AppState.getClassSpecId — the SYNCED
            // cls.specId, identical on every device (a device-local
            // pseudonym lookup resolves to nothing on a fresh browser, so
            // hydration would never run and re-creating would clobber teams/T001…).
            const _specId = (window.AppState && AppState.getSelectedClassSpecId) ? AppState.getSelectedClassSpecId() : null;
            const _willHydrate = _specId
                && typeof TeamManager.refreshClassTeamsFromCloud === 'function'
                && window.__mcTeamsHydrated !== _specId;
            if (_willHydrate) {
                window.__mcTeamsHydrated = _specId;
                window.__mcTeamsHydrating = _specId;   // in-flight guard (see below)
                TeamManager.refreshClassTeamsFromCloud(_specId).then(() => {
                    window.__mcTeamsHydrating = null;
                    // The class pin is authoritative — restamp any hydrated
                    // team whose condition contradicts it (and sync the change
                    // back to the cloud). The restamp closes the gap where the pin
                    // was set while the device's team cache was empty/stale,
                    // so setClassCondition had nothing to walk and cloud teams
                    // kept their old (e.g. AR_ASYMMETRIC) condition — which
                    // the student app trusts.
                    mcReconcileClassCondition(selected);
                    // After hydration, seed the sandbox team if the cloud had
                    // none either — so the Default Class is never team-less.
                    mcMaybeSeedSandboxTeam(_specId, selected);
                    // Re-render only if the teacher is still on the same class.
                    const stillSel = window.AppState ? AppState.getSelectedClassName() : null;
                    if (stillSel === selected && document.getElementById('mc-teams-container')) {
                        // The redraw replaces a panel the teacher can already
                        // be typing in: it was painted from the local cache a
                        // moment ago, and the cloud answers seconds later on
                        // classroom Wi-Fi. A number typed into "Teams" went
                        // back to 1, and "Create Teams" then made one team.
                        // Carry the count (and its focus) across. Only the
                        // count: the condition picker is redrawn from the
                        // class pin, which is the authority.
                        const typedCountEl = document.getElementById('tm-team-count');
                        const typedCount = typedCountEl ? typedCountEl.value : null;
                        const countHadFocus = !!typedCountEl && document.activeElement === typedCountEl;
                        TeamManagerUI.renderTeacherPanel('mc-teams-container', selected);
                        const countEl = document.getElementById('tm-team-count');
                        if (countEl && typedCount !== null) {
                            countEl.value = typedCount;
                            if (countHadFocus) countEl.focus();
                        }
                        if (window.MCStudentRoster) MCStudentRoster.render(selected);
                    }
                }).catch(() => { window.__mcTeamsHydrating = null; /* offline / missing index → localStorage only */ });
            } else if (window.__mcTeamsHydrating !== _specId) {
                // Not hydrating the class right now → safe to seed if it has
                // none. The guard matters: a re-render WHILE the first hydration
                // is still in flight would otherwise seed a duplicate sandbox
                // team (local is still empty, but the real team is about to
                // arrive from Firebase). That race produced two identically
                // named "Test Team (MARS-1234)" teams.
                mcMaybeSeedSandboxTeam(_specId, selected);
            }

            // Cheap idempotent guard on every paint: teams must never render
            // (or sync) a condition that contradicts the class pin.
            mcReconcileClassCondition(selected);

            // Pass the raw class name — TeamManager.createTeam resolves
            // it to a spec C## internally, and renderTeacherPanel
            // normalises it on the read path.
            TeamManagerUI.renderTeacherPanel('mc-teams-container', selected);
            // Logged-in students → team assignment, above the carousel.
            if (window.MCStudentRoster) MCStudentRoster.render(selected);
        }

        // Seed the testing sandbox (Default Class) with one ready team if it
        // has none, so the teacher can assign logged-in students immediately
        // (the blocker behind "I can't assign students to the Default Class").
        // No-op for real classes and when teams already exist. Returns true
        // if it created a team.
        function mcMaybeSeedSandboxTeam(specId, className) {
            if (!specId || !window.TeamManager || typeof TeamManager.ensureSandboxTeam !== 'function') return false;
            const classes = (typeof getClasses === 'function') ? (getClasses() || []) : [];
            const cls = classes.find(c => c && c.name === className);
            const isDefault = !!(cls && cls.isDefault === true && cls.name === 'Default Class');
            if (!isDefault) return false;
            if ((TeamManager.getAllTeams(specId) || []).length > 0) return false;
            try {
                // Seed with the class's pinned condition (when set) — never
                // the hardcoded AR_ASYMMETRIC test default into a class the
                // teacher has already pinned to another arm.
                TeamManager.ensureSandboxTeam(specId, mcClassPinnedCondition(className));
                return true;
            } catch (e) {
                console.warn('[hub] ensureSandboxTeam failed:', e);
                return false;
            }
        }

        // The class's pinned research condition (Settings → Research
        // Condition; conditionAssignments is keyed by class NAME), validated
        // against the four assignable arms. Null when the class has no pin.
        function mcClassPinnedCondition(className) {
            try {
                const a = (typeof getConditionAssignments === 'function')
                    ? (getConditionAssignments() || {}) : {};
                const cond = a[className] && a[className].condition;
                return CONDITION_LABELS[cond] ? cond : null;
            } catch (e) { return null; }
        }

        // Restamp every team in the class to the pinned condition. A class has
        // ONE condition all its teams inherit, and the STUDENT app reads
        // team.condition as its authority (students cannot read the pin — the
        // conditionAssignments doc is teacher-scoped), so any team doc that
        // contradicts the pin sends students into the wrong experience — the
        // worst case being an AR experience granted to a paper-arm class.
        // setClassCondition syncs every changed team back to Firestore.
        function mcReconcileClassCondition(className) {
            const pin = mcClassPinnedCondition(className);
            if (!pin || !window.TeamManager || typeof TeamManager.setClassCondition !== 'function') return 0;
            try {
                const res = TeamManager.setClassCondition(className, pin);
                if (res.changed > 0) {
                    // The cloud copy is the one students actually read — a
                    // local-only restamp silently leaves them on the old arm.
                    // Warn the teacher ONCE per class per page load; the next
                    // hydration re-detects the mismatch and retries.
                    res.synced.then((ok) => {
                        if (ok) return;
                        console.warn('[hub] Cloud sync of the class condition failed for', className);
                        window.__mcCondSyncWarned = window.__mcCondSyncWarned || {};
                        if (window.__mcCondSyncWarned[className]) return;
                        window.__mcCondSyncWarned[className] = true;
                        try {
                            mvAlert(hubT('hub.mc.teams.condSyncFailed',
                                "Couldn't sync the class research condition to some teams in the cloud — students may still get the OLD condition. Check your connection, then reopen the class's Teams tab to retry."));
                        } catch (e) { /* alert helper unavailable — console warning above */ }
                    });
                }
                return res.changed;
            } catch (e) { return 0; }
        }

        // A team size in plain words: "Pair", "Team of 3", "Team of 4"
        // (display only, every class).
        function mcTeamSizeLabel(n) {
            const v = parseInt(n, 10);
            if (v === 2) return hubT('hub.team.size.2', 'Pair');
            if (v === 3) return hubT('hub.team.size.3', 'Team of 3');
            return hubT('hub.team.size.4', 'Team of 4');
        }
        window.mcTeamSizeLabel = mcTeamSizeLabel;

        // ---------- Logged-in students → team assignment (Problem 2) ----------
        // Students log in first at student-login.html, which writes
        // {uid,name,email,role:'student'} to the Firestore 'students' collection.
        // The panel lists those students and lets the teacher drop each into a
        // team in the selected class. Assigning writes the student's email into
        // that team's roster (TeamManager.addToRoster) — the exact field the
        // student app's Stage-2 auto-placement reads, so the student joins on
        // their next load with no code typed. No pre-typed emails, no codes.
        window.MCStudentRoster = {
            _containerId: 'mc-student-roster-container',
            _students: null,     // cache: [{uid,name,email}] | null = not loaded yet
            _loading: false,
            _error: null,        // null | 'permission' | 'network'
            _filter: '',
            _loadedAt: 0,        // when the list was last read (ms)
            // A list older than STALE_MS is read again when the panel is drawn.
            STALE_MS: 15000,

            _esc(s) {
                return MV.html.escape(s);
            },

            _className() {
                return (window.AppState && AppState.getSelectedClassName)
                    ? AppState.getSelectedClassName() : null;
            },

            // Mirror renderTeacherPanel's read-path normalisation so getAllTeams
            // returns the SAME teams the carousel shows (teams persist classId=C##).
            // Canonical: AppState.getClassSpecId (synced cls.specId — identical
            // on every device; legacy pseudonym map only as migration fallback).
            _resolveFilterId(className) {
                if (!className) return className;
                if (window.AppState && typeof AppState.getClassSpecId === 'function') {
                    try {
                        const id = AppState.getClassSpecId(className);
                        if (id) return id;
                    } catch (e) { /* fall through */ }
                }
                let filterId = className;
                if (window.PseudonymisedIds) {
                    try {
                        if (PseudonymisedIds.isSpecFormat(className)) filterId = className;
                        else if (typeof PseudonymisedIds.lookupClassroomPseudoId === 'function')
                            filterId = PseudonymisedIds.lookupClassroomPseudoId(className) || className;
                    } catch (e) { filterId = className; }
                }
                return filterId;
            },

            _teams(className) {
                const classId = this._resolveFilterId(className);
                return (window.TeamManager ? TeamManager.getAllTeams(classId) : []) || [];
            },

            // Entry point — called from mcRenderTeamsSubtab.
            render(className) {
                const el = document.getElementById(this._containerId);
                if (!el) return;
                if (!className) { el.innerHTML = ''; return; }
                // Ticks and notes belong to the class they were made in (they
                // survived a class switch as "2 selected" with nothing
                // ticked). A switch also re-reads, in the background, where
                // every student is placed, for changes made on other devices.
                if (className !== this._shownClass) {
                    this._shownClass = className;
                    this._selected.clear();
                    this._note = '';
                    this._filter = '';
                    if (this._students !== null && !this._loading) this._refreshPlacements();
                }
                // The list is read once and kept, so students who signed in
                // after the read (a new class's first lesson, a student who
                // arrives late) were missing until ↻ Refresh. A list older
                // than STALE_MS is read again in the background, so going
                // back to the Teams tab finds them.
                if (this._students !== null && !this._loading && !this._busy
                    && Date.now() - (this._loadedAt || 0) > this.STALE_MS) {
                    this._load().then(() => {
                        const still = this._className();
                        if (still) this.paint(still);
                    });
                }
                if (this._students === null && !this._loading) {
                    // Paint the class selected when the load LANDS, not the
                    // one captured here: a class switch mid-flight otherwise
                    // painted the old class's teams under the new header.
                    this._load().then(() => {
                        const still = this._className();
                        if (still) this.paint(still);
                    });
                }
                this.paint(className);   // paints loading/list/empty/error from current state
            },

            async _load() {
                if (this._loading) return;
                this._loading = true;
                this._error = null;
                try {
                    const db = (window.firebase && firebase.apps && firebase.apps.length)
                        ? firebase.firestore() : null;
                    if (!db) { this._students = []; return; }
                    await window.MCStudentQuery.whenTeacher();
                    // Was `db.collection('students').get()`, the whole
                    // collection. Same two scoped queries as the live listener,
                    // through the same chokepoint, so the two panels cannot
                    // drift into disagreeing about who a teacher may see.
                    const snap = await window.MCStudentQuery.fetch(db);
                    const list = [];
                    // Same guard as the live listener above — _load is the
                    // roster-by-email read, so an unfiltered doc here is a
                    // withdrawn learner's name AND address.
                    // `claimed`: the student's account names this teacher. The
                    // second scoped query also returns students NO teacher has
                    // claimed yet, from anywhere on the platform; bulk actions
                    // keep those apart (see selectAllShown and formTeams).
                    const me = (window.TeamManager && typeof TeamManager._currentTeacherUid === 'function')
                        ? TeamManager._currentTeacherUid() : null;
                    window.MarsErasure.keep(snap.docs).forEach(doc => {
                        const d = doc.data() || {};
                        const email = (d.email || '').trim().toLowerCase();
                        if (!email) return;   // anonymous / no-email → can't be rostered by email
                        const claimed = !!(me && Array.isArray(d.teacherUids) && d.teacherUids.indexOf(me) !== -1);
                        list.push({ uid: d.uid || doc.id, name: (d.name || '').trim(), email, claimed });
                    });
                    // Every team of every class of the teacher's, in one read, so
                    // the list can tell a student placed in ANOTHER class from one
                    // on no team at all. The local cache holds only the classes
                    // opened on this device. Best effort for the display; the bulk
                    // actions read it again and stop if that read fails.
                    try {
                        const docs = await TeamManager._ownedTeamDocs(db);
                        this._allTeams = docs.map(d => Object.assign({ id: d.id }, d.data() || {}));
                    } catch (e) { this._allTeams = null; }
                    const seen = Object.create(null);
                    this._students = list
                        .filter(s => seen[s.email] ? false : (seen[s.email] = true))
                        .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
                } catch (e) {
                    console.warn('[MCStudentRoster] load failed:', e);
                    this._error = (e && e.code === 'permission-denied') ? 'permission' : 'network';
                    this._students = [];
                } finally {
                    this._loading = false;
                    this._loadedAt = Date.now();
                }
            },

            refresh() {
                this._students = null;
                this._error = null;
                const className = this._className();
                // ↻ Refresh also re-pulls the class's TEAMS from the cloud
                // (replace semantics — see refreshClassTeamsFromCloud), so a
                // fresh device, or one where a colleague/another browser
                // changed the teams, converges on the real list here without
                // a full reload. Repaint carousel + the panel when it lands.
                const specId = className ? this._resolveFilterId(className) : null;
                if (specId && window.TeamManager
                    && typeof TeamManager.refreshClassTeamsFromCloud === 'function'
                    && window.PseudonymisedIds && PseudonymisedIds.isSpecFormat(specId)) {
                    TeamManager.refreshClassTeamsFromCloud(specId)
                        .then(() => {
                            const still = this._className();
                            if (still === className) this._repaintAll(className);
                        })
                        .catch(() => { /* offline → keep local list */ });
                }
                this._refreshOtherClasses(className);
                this.render(className);
            },

            // The other classes' teams too, into this device's copy: "In your
            // other classes" reads that copy first (_knownTeams), so a change
            // made on another device showed only after opening the class.
            _refreshOtherClasses(selectedName) {
                if (!window.TeamManager || typeof TeamManager.refreshClassTeamsFromCloud !== 'function') return;
                if (!window.PseudonymisedIds || typeof PseudonymisedIds.isSpecFormat !== 'function') return;
                let classes = [];
                try { classes = getClasses() || []; } catch (e) { classes = []; }
                const jobs = classes
                    .filter(c => c && c.name && c.name !== selectedName)
                    .map(c => this._resolveFilterId(c.name))
                    .filter(id => id && PseudonymisedIds.isSpecFormat(id))
                    .map(id => TeamManager.refreshClassTeamsFromCloud(id).catch(() => null));
                if (!jobs.length) return;
                Promise.all(jobs).then(() => {
                    const still = this._className();
                    if (still && !this._busy) this.paint(still);
                });
            },

            // Where does the student stand in the selected class?
            //   member → already joined a team (live); roster → pre-assigned; none.
            _statusFor(email, teams) {
                const e = (email || '').toLowerCase();
                for (const t of teams)
                    if ((t.members || []).some(m => (m.email || '').toLowerCase() === e))
                        return { kind: 'member', team: t };
                for (const t of teams)
                    if ((t.roster || []).some(x => (x || '').toLowerCase() === e))
                        return { kind: 'roster', team: t };
                return { kind: 'none', team: null };
            },

            paint(className) {
                const el = document.getElementById(this._containerId);
                if (!el) return;
                if (!className) { el.innerHTML = ''; return; }

                const teams = this._teams(className);
                const students = this._students || [];

                let body;
                if (this._error) {
                    body = this._errorHtml();
                } else if (this._students === null) {
                    body = `<div style="padding:14px 4px;color:#57626E;font-size:0.85rem;">${this._esc(hubT('hub.roster.loading', 'Loading students…'))}</div>`;
                } else if (students.length === 0) {
                    body = `<div style="padding:14px 4px;color:#57626E;font-size:0.85rem;font-style:italic;">${this._esc(hubT('hub.roster.none', 'No students have signed in yet. When they have, press Refresh.'))}</div>`;
                } else {
                    // Four groups instead of one flat list of everybody the
                    // teacher can see (which would count students placed in
                    // another class as "to place"): this class's students, the ones on no
                    // team yet, new sign-ins no teacher has claimed, and the
                    // ones placed in the teacher's other classes (read-only).
                    const here = [], toPlace = [], unclaimed = [], elsewhere = [];
                    // Students on the teacher's own teams of a class that is not
                    // in the list (a deleted class's teams keep their students):
                    // "Take all off" beside each one's "Take off the team".
                    let takeable = 0;
                    const specHere = this._resolveFilterId(className);
                    students.forEach(s => {
                        const st = this._statusFor(s.email, teams);
                        if (st.kind !== 'none') { here.push(this._row(s, teams, st, { selectable: st.kind !== 'member' })); return; }
                        const other = this._placementAnywhere(s.email, null, specHere);
                        if (other) {
                            elsewhere.push(this._rowElsewhere(s, other));
                            if (this._mayTakeOff(other)) takeable++;
                            return;
                        }
                        (s.claimed === false ? unclaimed : toPlace).push(this._row(s, teams, st, { selectable: true }));
                    });
                    // A selection only holds students still on screen.
                    const selectable = new Set(students.map(s => s.email));
                    this._selected.forEach(e => { if (!selectable.has(e)) this._selected.delete(e); });
                    // A single template with named slots, NOT translated
                    // fragments joined by "·". Greek does not order or punctuate
                    // the summary the same way.
                    // New sign-ins get their own count when there are any: in a
                    // new class's first lesson they are everybody, and "0 not in
                    // a team yet" alone sent the teacher nowhere. The other
                    // classes' group gives its count in its heading.
                    // The class's students only: those in its teams and those
                    // waiting for one. Counting everybody the teacher can see,
                    // the other classes' students too, would make the three
                    // numbers fail to add up.
                    const summaryTpl = unclaimed.length
                        ? hubT('hub.roster.summaryNew', '{n} students · {assigned} in teams · {toPlace} waiting · {fresh} new sign-ins')
                        : hubT('hub.roster.summary', '{n} students · {assigned} in teams · {toPlace} waiting');
                    const summary = summaryTpl
                        .replace('{n}', here.length + toPlace.length)
                        .replace('{assigned}', here.length)
                        .replace('{toPlace}', toPlace.length)
                        .replace('{fresh}', unclaimed.length);
                    // No teams → the per-student dropdowns have nothing to
                    // assign to. Tell the teacher to create teams first, or to
                    // form them in one go below.
                    const noTeamsNotice = teams.length === 0
                        ? `<div style="margin-bottom:10px;padding:10px 12px;background:#FAF6EC;border:1px solid #EBD9A8;border-radius:8px;color:#73430C;font-size:0.82rem;line-height:1.45;">${hubT('hub.roster.noTeams', 'No teams in the class yet — tick the students and press <strong>Form teams</strong>, or create teams below and pick a team for each student here.')}</div>`
                        : '';
                    const secTitle = (label, n) => `<div class="mcsr-sec" style="margin:12px 0 2px;font-size:0.75rem;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#5B6470;">${this._esc(label)} (${n})</div>`;
                    const opt = (v, label, sel) => `<option value="${this._esc(v)}"${sel ? ' selected' : ''}>${this._esc(label)}</option>`;
                    const hydrated = window.__mcConditionsHydrated === true;
                    // While Move or Form teams works (network reads, a dialog,
                    // the writes) both buttons stay disabled and the status
                    // line says what is happening: two quick presses gave two
                    // stacked dialogs and an extra empty team.
                    const busy = this._busy === true;
                    // The menus keep what the teacher picked across repaints.
                    const moveTarget = teams.some(t => t.code === this._moveTarget) ? this._moveTarget : '';
                    const formSize = ['2', '3', '4'].indexOf(this._formSize) !== -1 ? this._formSize : '4';
                    // Built here, not inside the template: tests/audit-copy.mjs
                    // reads a template's text and cannot see past "{n}" in ${…}.
                    const selectedLabel = this._esc(hubT('hub.roster.selected', '{n} selected').replace('{n}', this._selected.size));
                    const tools = `
                        <div class="mcsr-tools" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:4px 0 6px;padding:8px 10px;background:#F7F9FB;border:1px solid #E2E8F0;border-radius:8px;font-size:0.8rem;">
                            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                                <input type="checkbox" id="mcsr-select-all" aria-label="${this._esc(hubT('hub.roster.selectAll', 'Select all waiting'))}" data-on-change="MCStudentRoster.selectAllShown(this.checked)">
                                ${this._esc(hubT('hub.roster.selectAll', 'Select all waiting'))}
                            </label>
                            <span id="mcsr-selcount" style="color:#5B6470;" role="status" aria-live="polite">${selectedLabel}</span>
                            <span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                <label for="mcsr-move-target">${this._esc(hubT('hub.roster.moveTo', 'Move to'))}</label>
                                <select id="mcsr-move-target" data-on-change="MCStudentRoster._moveTarget = this.value" style="padding:4px 6px;border:1px solid #D0D7DE;border-radius:6px;font-size:0.78rem;background:#fff;">
                                    ${opt('', hubT('hub.roster.pickTeam', 'choose a team'), !moveTarget)}${teams.map(t => opt(t.code, t.name, t.code === moveTarget)).join('')}
                                </select>
                                <button type="button" class="mcsr-act" data-on-click="MCStudentRoster.moveSelected()" ${busy ? 'disabled' : ''} style="padding:4px 10px;border:1px solid #11657D;background:#fff;color:#11657D;border-radius:6px;font-size:0.78rem;font-weight:600;cursor:pointer;">${this._esc(hubT('hub.roster.moveBtn', 'Move'))}</button>
                            </span>
                            <span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                <label for="mcsr-form-size">${this._esc(hubT('hub.roster.formSize', 'Team size'))}</label>
                                <select id="mcsr-form-size" data-on-change="MCStudentRoster._formSize = this.value" style="padding:4px 6px;border:1px solid #D0D7DE;border-radius:6px;font-size:0.78rem;background:#fff;">
                                    ${['4', '3', '2'].map(v => opt(v, mcTeamSizeLabel(v), formSize === v)).join('')}
                                </select>
                                <button type="button" class="mcsr-act" data-needs-hydrated="1" data-on-click="MCStudentRoster.formTeams()" ${(hydrated && !busy) ? '' : 'disabled'}
                                    title="${this._esc(hydrated ? hubT('hub.roster.formTitle', 'Puts the ticked students into new teams of about the chosen size') : hubT('hub.roster.err.notReady', 'The class settings are still loading. Try again in a moment.'))}"
                                    style="padding:4px 10px;border:1px solid #11657D;background:#11657D;color:#fff;border-radius:6px;font-size:0.78rem;font-weight:600;cursor:pointer;">${this._esc(hubT('hub.roster.formBtn', 'Form teams'))}</button>
                            </span>
                            <span id="mcsr-status" role="status" aria-live="polite" style="flex-basis:100%;color:#11657D;font-weight:600;">${this._esc(busy ? (this._busyText || '') : (this._note || ''))}</span>
                        </div>`;
                    // New sign-ins come from the whole platform, so they are
                    // never ticked in bulk without a search (C12). The group
                    // opens when nobody else is waiting to be placed (a new
                    // class's first lesson) and while a search is typed, and
                    // says how to tick them.
                    const searching = !!(this._filter || '').trim();
                    const openNew = searching || toPlace.length === 0;
                    const newGroup = unclaimed.length
                        ? `<details class="mcsr-group" data-group="unclaimed" ${openNew ? 'open' : ''} style="margin-top:10px;"><summary style="cursor:pointer;font-size:0.8rem;font-weight:600;color:#5B6470;">${this._esc(hubT('hub.roster.sec.unclaimed', 'New sign-ins, not yet in any of your classes'))} (${unclaimed.length})</summary>`
                            + `<div class="mcsr-hint" style="margin:6px 0 4px;padding:8px 10px;background:#F7F9FB;border:1px solid #E2E8F0;border-radius:8px;font-size:0.78rem;color:#5B6470;line-height:1.45;">${this._esc(hubT('hub.roster.unclaimedHint', 'The students below signed in but are in none of your classes yet, and the list can include students of other schools. Type your students’ names or e-mails in the search box, then press “Select all waiting”, or pick a team for each one.'))}</div>`
                            + `${unclaimed.join('')}</details>`
                        : '';
                    // "Take all off": one press for every student the list
                    // offers "Take off the team" for. Outside the
                    // folded group, so the offer is in sight after a class is
                    // deleted; each student keeps their own button inside it.
                    const takeAllNote = this._esc((takeable === 1
                        ? hubT('hub.roster.takeAllNoteOne', '1 student is still on a team of a class that is not in your list (deleted, or not yours).')
                        : hubT('hub.roster.takeAllNote', '{n} students are still on teams of a class that is not in your list (deleted, or not yours).'))
                        .replace('{n}', takeable));
                    const takeAll = takeable ? `
                        <div class="mcsr-takeall" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-top:10px;padding:8px 10px;background:#F7F9FB;border:1px solid #E2E8F0;border-radius:8px;font-size:0.78rem;color:#5B6470;line-height:1.45;">
                            <span style="flex:1 1 220px;">${takeAllNote}</span>
                            <button type="button" class="mcsr-act mcsr-takeall-btn" data-on-click="MCStudentRoster.takeAllOff()" ${busy ? 'disabled' : ''}
                                style="padding:4px 10px;border:1px solid #11657D;background:#fff;color:#11657D;border-radius:6px;font-size:0.78rem;font-weight:600;cursor:pointer;">${this._esc(hubT('hub.roster.takeAllBtn', 'Take all off'))}</button>
                        </div>` : '';
                    body = `
                        ${noTeamsNotice}
                        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
                            <span style="font-size:0.78rem;color:#5B6470;">${this._esc(summary)}</span>
                            <input type="text" placeholder="${this._esc(hubT('hub.roster.search', 'Search name or email'))}" value="${this._esc(this._filter)}"
                                data-on-input="MCStudentRoster.filter(this.value)"
                                style="margin-left:auto;flex:0 1 200px;min-width:0;padding:5px 8px;border:1px solid #D0D7DE;border-radius:6px;font-size:0.78rem;" />
                        </div>
                        ${tools}
                        <div class="mcsr-list">
                            ${here.length ? secTitle(hubT('hub.roster.sec.here', 'In teams'), here.length) + here.join('') : ''}
                            ${secTitle(hubT('hub.roster.sec.toPlace', 'Waiting for a team'), toPlace.length)}${toPlace.join('')}
                            ${newGroup}
                            ${takeAll}
                            ${elsewhere.length ? `<details class="mcsr-group" data-group="elsewhere" style="margin-top:10px;"><summary style="cursor:pointer;font-size:0.8rem;font-weight:600;color:#5B6470;">${this._esc(hubT('hub.roster.sec.elsewhere', 'Placed in another class'))} (${elsewhere.length})</summary>${elsewhere.join('')}</details>` : ''}
                        </div>
                    `;
                }

                el.innerHTML = `
                    <div style="background:#fff;border:1px solid #E2E8F0;border-radius:10px;padding:14px 16px;margin-bottom:16px;">
                        <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
                            <span style="font-weight:700;color:#1E2936;font-size:0.95rem;">${this._esc(hubT('hub.roster.title', 'Logged-in students'))}</span>
                            <span class="mc-roster-sub" style="font-size:0.75rem;color:#57626E;">${this._esc(hubT('hub.roster.subtitle', 'assign to a team — they join automatically, no code'))}</span>
                            <button data-on-click="MCStudentRoster.refresh()" title="${this._esc(hubT('hub.roster.refresh.title', 'Reload the student list'))}"
                                style="margin-left:auto;padding:4px 10px;border:1px solid #D0D7DE;background:#F7F9FB;color:#1E2936;border-radius:6px;font-size:0.75rem;cursor:pointer;">↻ ${this._esc(hubT('hub.roster.refresh', 'Refresh'))}</button>
                        </div>
                        ${body}
                    </div>
                `;
                if (this._filter) this.filter(this._filter);
            },

            _row(s, teams, st, rowOpts) {
                const name = s.name ? this._esc(s.name)
                    : `<span style="color:#57626E;font-style:italic;">${this._esc(hubT('hub.roster.noName', '(no name)'))}</span>`;
                const search = this._esc(((s.name || '') + ' ' + s.email).toLowerCase());
                let control;
                // A JOINED member is movable from here too: picking another
                // team confirms, strips the old team in the cloud (seat,
                // roster, role claims) and re-rosters onto the new one — the
                // student's device follows through its membership watch. (A
                // read-only badge here would defer removal to the team card,
                // which has no such control.)
                const opts = [`<option value="">${this._esc(hubT('hub.roster.unassigned', '— Unassigned —'))}</option>`].concat(
                    teams.map(t => {
                        const sel = (st.kind !== 'none' && st.team.code === t.code) ? ' selected' : '';
                        return `<option value="${this._esc(t.code)}"${sel}>${this._esc(t.name)}</option>`;
                    })
                ).join('');
                const border = st.kind !== 'none' ? '#1F7A4D' : '#D0D7DE';
                // On the e-mail line, not beside the menu: beside it, the badge
                // and the menu needs a second line on a phone.
                const joinedBadge = st.kind === 'member'
                    ? `<span class="mcsr-joined" style="display:inline-block;vertical-align:baseline;margin-right:6px;background:#E7F1E3;border:1px solid #BFE0C4;color:#1F7A4D;border-radius:10px;padding:0 7px;font-size:0.75rem;font-weight:700;line-height:1.45;white-space:nowrap;">${this._esc(hubT('hub.roster.joinedBadge', 'joined'))}</span>`
                    : '';
                // The select had no accessible name at all: a
                // screen-reader teacher heard a column of unlabelled combo
                // boxes and had to infer which student each belonged to from
                // reading order. The name is interpolated into one key rather
                // than concatenated, so the Greek can order it naturally.
                const assignAria = this._esc(
                    hubT('hub.roster.assignAria', 'Team for {name} ({email})')
                        .replace('{name}', s.name || hubT('hub.roster.noName', '(no name)'))
                        .replace('{email}', s.email));
                control = `<select data-email="${this._esc(s.email)}" aria-label="${assignAria}" data-on-change="MCStudentRoster.queueAssign(this.dataset.email, this.value)" style="padding:5px 8px;border:1px solid ${border};border-radius:6px;font-size:0.78rem;background:#fff;max-width:180px;">${opts}</select>`;
                // A tick box for every student who has not joined a team:
                // joined members keep the move-and-confirm path of their own
                // menu and are never moved in bulk.
                const tick = (rowOpts && rowOpts.selectable)
                    ? `<label class="mcsr-tickwrap"><input type="checkbox" class="mcsr-tick" data-email="${this._esc(s.email)}" ${this._selected.has(s.email) ? 'checked' : ''}
                        aria-label="${this._esc(hubT('hub.roster.tickAria', 'Select {name}').replace('{name}', s.name || s.email))}"
                        data-on-change="MCStudentRoster.toggleSelect(this.dataset.email, this.checked)"></label>`
                    : '<span style="flex:none;width:22px;"></span>';
                // .mcsr-ctl: on a phone the menu stays beside the name at up to
                // about half the row (CSS above), so a row is about 60 px;
                // the name and e-mail keep the other half.
                return `
                    <div class="mcsr-row" data-search="${search}" style="display:flex;align-items:center;gap:10px;padding:8px 4px;border-top:1px solid #EEF1F4;">
                        ${tick}
                        <div style="min-width:0;flex:1;">
                            <div style="font-size:0.85rem;color:#1E2936;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${name}</div>
                            <div class="mcsr-mail" style="font-size:0.75rem;color:#57626E;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${joinedBadge}${this._esc(s.email)}</div>
                        </div>
                        <div class="mcsr-ctl" style="flex:0 0 auto;">${control}</div>
                    </div>
                `;
            },

            filter(q) {
                this._filter = q || '';
                const needle = this._filter.trim().toLowerCase();
                const rows = document.querySelectorAll('#' + this._containerId + ' .mcsr-row');
                // A class, not style.display: the rows are display:flex
                // inline, and putting display back to '' for a match dropped
                // that, so every matching row stacked tick, name and menu.
                rows.forEach(r => {
                    const hay = r.getAttribute('data-search') || '';
                    r.classList.toggle('mcsr-off', !!needle && hay.indexOf(needle) === -1);
                });
                // A group opens while a search finds someone in it: the new
                // sign-ins (a search can tick them, selectAllShown, and the
                // ticks must be in sight) and the other classes (a student
                // placed elsewhere was found only by opening that group).
                if (needle) {
                    document.querySelectorAll('#' + this._containerId + ' details.mcsr-group').forEach(g => {
                        if (g.querySelector('.mcsr-row:not(.mcsr-off)')) g.open = true;
                    });
                }
            },

            _pending: Object.create(null),      // email → timer id

            // Arrowing a CLOSED <select> fires `change` on every value
            // it passes through, so a keyboard teacher walking down to team 3
            // committed teams 1 and 2 on the way: two cloud writes, two
            // repaints that destroyed the element they were still arrowing,
            // and — for a student who had already joined — two move
            // confirmations for teams the teacher never chose. Let the
            // selection settle and write only the value they rest on.
            // A mouse user is unaffected: one change, then 450ms.
            queueAssign(email, newCode) {
                const k = (email || '').toLowerCase();
                if (this._pending[k]) clearTimeout(this._pending[k]);
                this._pending[k] = setTimeout(() => {
                    delete this._pending[k];
                    this.assign(email, newCode);
                }, 450);
            },

            // Assign / move / unassign a student. newCode='' means unassign.
            // Awaits the cloud write: the roster only reaches the student's
            // device through it (their app watches the team doc in real time),
            // so a failed write must warn the teacher instead of silently
            // painting an "assigned" state that exists only in the local browser.
            async assign(email, newCode) {
                const className = this._className();
                if (!className) return;
                this._note = '';   // the last bulk action's line is not about this one
                const e = (email || '').toLowerCase();
                const teams = this._teams(className);
                // A JOINED member first: moving or unassigning them means
                // stripping the old team in the CLOUD (seat + roster + role
                // claims, via the shared TeamManager strip) — their device
                // follows through its membership watch. Confirmed, because it
                // interrupts that student's current run.
                const st = this._statusFor(e, teams);
                if (st.kind === 'member') {
                    if (st.team.code === newCode) return;          // no change
                    const targetName = newCode
                        ? ((teams.find(t => t.code === newCode) || {}).name || newCode)
                        : null;
                    const ok = await mvConfirm(
                        (newCode
                            ? hubT('hub.roster.moveConfirm',
                                '{email} has already joined {from}. Move them to {to}? Their device leaves the team immediately and re-joins the new one.')
                            : hubT('hub.roster.unassignConfirm',
                                '{email} has already joined {from}. Remove them from it? Their device returns to Team Setup.'))
                            .replace('{email}', email)
                            .replace('{from}', st.team.name)
                            .replace('{to}', targetName || ''),
                        { title: hubT('hub.roster.moveTitle', 'Change the student\'s team?'),
                          okText: newCode ? hubT('hub.roster.moveOk', 'Move') : hubT('hub.students.remove', 'Remove'),
                          cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true });
                    if (!ok) { this._repaintAll(className, e); return; }   // reset the select
                    const res = await TeamManager.stripMemberFromTeamCloud(st.team.id, e);
                    if (!res || !res.success) {
                        if (typeof mvAlert === 'function') {
                            mvAlert(hubT('team.memberRemoveUnsynced',
                                "Couldn't update the team online — the student is still on it for their device. Check your connection and remove them again."));
                        }
                        this._repaintAll(className, e);
                        return;
                    }
                    if (res.rolesReleased === false && typeof mvAlert === 'function') {
                        // Seat freed but the weekly role claim wasn't
                        // (see stripMemberFromTeamCloud) — say so instead of
                        // reporting a clean move.
                        mvAlert(hubT('team.roleReleaseFailed',
                            "Removed from the team, but their weekly role couldn't be freed online — a replacement may see that role as taken. Check your connection, re-add the student to the team and remove them again to retry."));
                    }
                    try { TeamManager.removeFromRoster(st.team.code, e); } catch (_) { /* cache */ }
                    try { TeamManager.removeMemberByEmail(st.team.code, e); } catch (_) { /* cache */ }
                    // Fall through: the roster-add below places them on the
                    // target team (or leaves them unassigned).
                }
                // Exclude only a team the member-strip above just cleared —
                // its local roster copy may lag the cloud write. A plain
                // roster reassignment must still find its current team here.
                const strippedCode = (st.kind === 'member') ? st.team.code : null;
                const current = teams.find(t => t.code !== strippedCode &&
                    (t.roster || []).some(x => (x || '').toLowerCase() === e));
                if (current && current.code === newCode) return;   // no change
                const syncs = [];
                // Move/unassign: drop from the old team first so addToRoster's
                // same-class clash guard doesn't reject the new placement.
                if (current) {
                    const rem = TeamManager.removeFromRoster(current.code, e);
                    if (rem && rem.synced) syncs.push(rem.synced);
                }
                if (newCode) {
                    const res = TeamManager.addToRoster(newCode, e);
                    if (!res || !res.success) {
                        if (typeof mvAlert === 'function') mvAlert((res && res.message) || hubT('hub.roster.err.assign', 'Could not assign that student.'));
                    } else if (res.synced) {
                        syncs.push(res.synced);
                    }
                }
                // Repaint immediately (optimistic — the local copy is saved),
                // then verify the cloud writes and warn if any were lost.
                this._repaintAll(className, e);
                if (syncs.length) {
                    const results = await Promise.all(syncs.map(p => Promise.resolve(p).catch(() => false)));
                    if (results.some(ok => !ok) && typeof mvAlert === 'function') {
                        mvAlert(hubT('team.roster.syncFailed',
                            'Could not save that team assignment online — the student will not see it. Check your connection and try again.'));
                    }
                }
            },

            // ---- Bulk placement: ticked students only -------------------
            _selected: new Set(),   // e-mails
            _allTeams: null,        // every team of the teacher's, from _load / _preflight

            _studentByEmail(email) {
                const e = (email || '').toLowerCase();
                return (this._students || []).find(s => s.email === e) || null;
            },

            // The team, in any of the teacher's classes, that holds the
            // student (roster or joined), from the owned-teams read, or the
            // device's cache when that read failed.
            // `excludeClassId` leaves one class out: the list shows the
            // selected class's own placements from the live cache instead.
            _placementAnywhere(email, teamsList, excludeClassId) {
                const e = (email || '').toLowerCase();
                const all = teamsList || this._knownTeams();
                return all.find(t => t && (!excludeClassId || t.classId !== excludeClassId) && (
                    (t.members || []).some(m => ((m && m.email) || '').toLowerCase() === e)
                    || (t.roster || []).some(x => (x || '').toLowerCase() === e))) || null;
            },

            // Every team of the teacher's: the owned-teams read (every class),
            // with this device's own copy winning for each team it holds. The
            // read alone is a snapshot, so a change made here (a row menu,
            // Move, Form teams, a team card) showed in the other classes only
            // after a Refresh nobody mentioned.
            _knownTeams() {
                const local = (window.TeamManager ? TeamManager.getAllTeams() : []) || [];
                if (!Array.isArray(this._allTeams)) return local;
                const byId = new Map();
                this._allTeams.forEach(t => { const k = t && (t.id || t.code); if (k) byId.set(k, t); });
                local.forEach(t => { const k = t && (t.id || t.code); if (k) byId.set(k, t); });
                return [...byId.values()];
            },

            // Where every student is placed, compared by content: a repaint
            // only when a placement changed.
            _placementKey() {
                const low = (x) => String(x || '').toLowerCase();
                return JSON.stringify(this._knownTeams().map(t => [t.id || t.code || '', t.classId || '',
                    (t.roster || []).map(low).sort(),
                    (t.members || []).map(m => low(m && m.email)).sort()]).sort());
            },

            // Re-read every team in the background (a class switch): changes
            // made on another device, or a team deleted here, show without a
            // Refresh. Display only; the bulk actions read again before writing.
            _refreshPlacements() {
                if (this._placementsLoading) return;
                const db = (window.firebase && firebase.apps && firebase.apps.length) ? firebase.firestore() : null;
                if (!db || !window.TeamManager || typeof TeamManager._ownedTeamDocs !== 'function') return;
                this._placementsLoading = true;
                const before = this._placementKey();
                Promise.resolve()
                    .then(() => TeamManager._ownedTeamDocs(db))
                    .then(docs => { this._allTeams = docs.map(d => Object.assign({ id: d.id }, d.data() || {})); })
                    .catch(() => { /* keep what was known */ })
                    .then(() => {
                        this._placementsLoading = false;
                        const still = this._className();
                        if (still && !this._busy && this._placementKey() !== before) this.paint(still);
                    });
            },

            // The teacher's classes, by the id their teams carry (C##).
            // `complete` is false when a class did not resolve to a C##: a team
            // of that class could then read as "not in your list".
            _ownClassIds() {
                const ids = new Map();   // classId → class name
                let complete = true;
                try {
                    (getClasses() || []).forEach(c => {
                        if (!c || !c.name) return;
                        const id = c.specId || this._resolveFilterId(c.name);
                        const spec = !!id && (!window.PseudonymisedIds || typeof PseudonymisedIds.isSpecFormat !== 'function'
                            || PseudonymisedIds.isSpecFormat(id));
                        if (spec) ids.set(id, c.name); else complete = false;
                    });
                } catch (e) { complete = false; }
                ids.complete = complete;
                return ids;
            },

            // The class's name, or null for a class not in the teacher's list
            // (deleted, or a legacy team's): never the research ID, which
            // the ordinary view does not show.
            _classNameForId(classId) {
                return this._ownClassIds().get(classId) || null;
            },

            // Taking a student off a team is offered for a team of a class
            // that is not in the list (deleted), on the teacher's own teams
            // only (not a legacy team of another class), and only when every
            // class of theirs resolved to its id.
            _mayTakeOff(team) {
                if (!team) return false;
                const own = this._ownClassIds();
                const me = (window.TeamManager && typeof TeamManager._currentTeacherUid === 'function')
                    ? TeamManager._currentTeacherUid() : null;
                return !own.get(team.classId) && own.complete && !!me && team.createdBy === me;
            },

            // A student placed in another class: read-only here (change it
            // from that class's own Teams tab).
            _rowElsewhere(s, team) {
                const name = s.name ? this._esc(s.name)
                    : `<span style="color:#57626E;font-style:italic;">${this._esc(hubT('hub.roster.noName', '(no name)'))}</span>`;
                const search = this._esc(((s.name || '') + ' ' + s.email).toLowerCase());
                const teamName = team.name || team.code || '';
                const own = this._ownClassIds();
                const cls = own.get(team.classId) || null;
                const mayTakeOff = this._mayTakeOff(team);
                // A team of a class that is no longer in the list (deleting a
                // class keeps its teams, by design): named without the
                // research ID, and the student can be taken off it. Otherwise
                // they could be placed nowhere, and placing them while that
                // roster still lists them gets their device two teams, which it
                // refuses as "more than one class" (app.js _pickRosterTeam).
                const where = cls
                    ? hubT('hub.roster.elsewhereAt', '{cls} · {team}').replace('{cls}', cls).replace('{team}', teamName)
                    : hubT('hub.roster.orphanAt', '{team} · a class not in your list').replace('{team}', teamName);
                const takeOff = !mayTakeOff ? '' : `<button type="button" class="mcsr-act mcsr-takeoff" data-email="${this._esc(s.email)}" data-team="${this._esc(team.id || team.code || '')}"
                        data-on-click="MCStudentRoster.takeOffTeam(this.dataset.email, this.dataset.team)" ${this._busy ? 'disabled' : ''}
                        style="margin-top:6px;padding:4px 10px;border:1px solid #11657D;background:#fff;color:#11657D;border-radius:6px;font-size:0.76rem;font-weight:600;cursor:pointer;">${this._esc(hubT('hub.roster.takeOff', 'Take off the team'))}</button>`;
                // The class and team go UNDER the name, not beside it: beside
                // it, a label that never wrapped squeezed the name column to
                // 0 px on a phone (one letter per line).
                return `
                    <div class="mcsr-row" data-search="${search}" style="display:flex;align-items:flex-start;gap:10px;padding:8px 4px;border-top:1px solid #EEF1F4;">
                        <span style="flex:none;width:22px;"></span>
                        <div style="min-width:0;flex:1;">
                            <div style="font-size:0.85rem;color:#1E2936;font-weight:600;overflow-wrap:anywhere;">${name}</div>
                            <div style="font-size:0.75rem;color:#57626E;overflow-wrap:anywhere;">${this._esc(s.email)}</div>
                            <div class="mcsr-where" style="margin-top:2px;font-size:0.76rem;color:#5B6470;overflow-wrap:anywhere;">${this._esc(where)}</div>
                            ${takeOff}
                        </div>
                    </div>`;
            },

            // "Take off this team": a student on a team of a class that is not
            // in the list. Through the shared teacher removal
            // (TeamManager.stripMemberFromTeamCloud: transactional, and it
            // retires the team's id when a joined seat goes, so saved work
            // stays keyed to it). Then the student can be placed as usual.
            async takeOffTeam(email, teamId) {
                if (this._busy) return;
                const className = this._className();
                const e = (email || '').trim().toLowerCase();
                if (!className || !e || !teamId) return;
                const team = this._knownTeams().find(t => t && (t.id === teamId || t.code === teamId)) || null;
                const teamName = (team && (team.name || team.code)) || teamId;
                const me = (window.TeamManager && typeof TeamManager._currentTeacherUid === 'function')
                    ? TeamManager._currentTeacherUid() : null;
                if (!team || !me || team.createdBy !== me) return;   // only the teacher's own teams
                const ok = await mvConfirm(
                    hubT('hub.roster.takeOffConfirm', '{name} is on {team}, a team of a class that is not in your list (deleted, or not yours). Take them off it, so you can place them in one of your classes? The work they saved stays where it is.')
                        .replace('{name}', this._label(e)).replace('{team}', teamName),
                    { title: hubT('hub.roster.takeOffTitle', 'Take the student off the team?'),
                      okText: hubT('hub.roster.takeOffOk', 'Take off'),
                      cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true });
                if (!ok) return;
                this._note = '';
                this._setBusy(true, 'hub.roster.busy.saving', 'Saving…');
                try {
                    const res = await TeamManager.stripMemberFromTeamCloud(team ? team.id : teamId, e);
                    if (!res || !res.success) {
                        mvAlert(hubT('team.memberRemoveUnsynced',
                            "Couldn't update the team online — the student is still on it for their device. Check your connection and remove them again."));
                        return;
                    }
                    if (res.rolesReleased === false) {
                        mvAlert(hubT('team.roleReleaseFailed',
                            "Removed from the team, but their weekly role couldn't be freed online — a replacement may see that role as taken. Check your connection, re-add the student to the team and remove them again to retry."));
                    }
                    if (team && team.code) {
                        try { TeamManager.removeFromRoster(team.code, e); } catch (_) { /* not in this device's copy */ }
                        try { TeamManager.removeMemberByEmail(team.code, e); } catch (_) { /* not in this device's copy */ }
                    }
                    // And in the last read, so the list shows the student free now.
                    if (Array.isArray(this._allTeams)) {
                        const low = (x) => String(x || '').toLowerCase();
                        this._allTeams = this._allTeams.map(t => (t && (t.id === teamId || t.code === teamId))
                            ? Object.assign({}, t, {
                                roster: (t.roster || []).filter(x => low(x) !== e),
                                members: (t.members || []).filter(m => low(m && m.email) !== e),
                            })
                            : t);
                    }
                    this._note = hubT('hub.roster.tookOff', '{name} is off {team} and can be placed now.')
                        .replace('{name}', this._label(e)).replace('{team}', teamName);
                    this._finishBulk(className);
                } finally {
                    this._setBusy(false);
                }
            },

            // "Take all off": every student the list offers
            // "Take off the team" for, after one confirmation that names them,
            // through the same removal, one team write at a time. The
            // teacher's own teams only (_mayTakeOff); rosters are never emptied
            // without the teacher asking.
            async takeAllOff() {
                if (this._busy) return;
                const className = this._className();
                if (!className) return;
                const specHere = this._resolveFilterId(className);
                const teamsHere = this._teams(className);
                const jobs = [];
                (this._students || []).forEach(s => {
                    if (this._statusFor(s.email, teamsHere).kind !== 'none') return;
                    const team = this._placementAnywhere(s.email, null, specHere);
                    if (team && this._mayTakeOff(team)) jobs.push({ email: (s.email || '').toLowerCase(), team });
                });
                if (!jobs.length) return;
                const names = jobs.map(j => this._label(j.email) + ' · ' + (j.team.name || j.team.code || '')).join('\n');
                const ok = await mvConfirm(
                    hubT('hub.roster.takeAllConfirm', 'Take {n} students off the teams of a class that is not in your list (deleted, or not yours), so you can place them in your classes? The work they saved stays where it is.')
                        .replace('{n}', jobs.length) + '\n\n' + names,
                    { title: hubT('hub.roster.takeAllTitle', 'Take the students off those teams?'),
                      okText: hubT('hub.roster.takeAllBtn', 'Take all off'),
                      cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true });
                if (!ok) return;
                this._note = '';
                this._setBusy(true, 'hub.roster.busy.saving', 'Saving…');
                try {
                    const failed = [];
                    let off = 0, rolesStuck = false;
                    for (const j of jobs) {
                        const teamId = j.team.id || j.team.code;
                        let res = null;
                        try { res = await TeamManager.stripMemberFromTeamCloud(teamId, j.email); } catch (_) { res = null; }
                        if (!res || !res.success) { failed.push(j.email); continue; }
                        if (res.rolesReleased === false) rolesStuck = true;
                        if (j.team.code) {
                            try { TeamManager.removeFromRoster(j.team.code, j.email); } catch (_) { /* not in this device's copy */ }
                            try { TeamManager.removeMemberByEmail(j.team.code, j.email); } catch (_) { /* not in this device's copy */ }
                        }
                        if (Array.isArray(this._allTeams)) {
                            const low = (x) => String(x || '').toLowerCase();
                            this._allTeams = this._allTeams.map(t => (t && (t.id === teamId || t.code === teamId))
                                ? Object.assign({}, t, {
                                    roster: (t.roster || []).filter(x => low(x) !== j.email),
                                    members: (t.members || []).filter(m => low(m && m.email) !== j.email),
                                })
                                : t);
                        }
                        off++;
                    }
                    this._note = off === 0 ? ''
                        : off === 1 ? hubT('hub.roster.tookAllOffOne', '1 student is off the team and can be placed now.')
                        : hubT('hub.roster.tookAllOff', '{n} students are off those teams and can be placed now.').replace('{n}', off);
                    const lines = [];
                    if (failed.length) lines.push(hubT('hub.roster.takeAllFailed', 'Couldn’t update the teams online for: {names}. They are still on those teams for their devices. Check your connection and press Take all off again.')
                        .replace('{names}', failed.map(e => this._label(e)).join(', ')));
                    if (rolesStuck) lines.push(hubT('team.roleReleaseFailed',
                        "Removed from the team, but their weekly role couldn't be freed online — a replacement may see that role as taken. Check your connection, re-add the student to the team and remove them again to retry."));
                    this._finishBulk(className);
                    if (lines.length) mvAlert([this._note].filter(Boolean).concat(lines).join('\n\n'));
                } finally {
                    this._setBusy(false);
                }
            },

            _syncSelCount() {
                const el = document.getElementById('mcsr-selcount');
                if (el) el.textContent = hubT('hub.roster.selected', '{n} selected').replace('{n}', this._selected.size);
            },

            toggleSelect(email, on) {
                const e = (email || '').toLowerCase();
                if (!e) return;
                if (on) this._selected.add(e); else this._selected.delete(e);
                this._syncSelCount();
            },

            // "Select all" ticks every student shown in "Not in a team yet".
            // New sign-ins no teacher has claimed come from the whole
            // platform, so they are ticked in bulk only when a search narrows
            // the list; otherwise one at a time.
            selectAllShown(on) {
                const root = document.getElementById(this._containerId);
                if (!root) return;
                const searching = !!(this._filter || '').trim();
                let ticked = 0, waiting = 0;
                root.querySelectorAll('input.mcsr-tick').forEach(cb => {
                    const row = cb.closest('.mcsr-row');
                    if (!row || row.classList.contains('mcsr-off')) return;   // hidden by the search
                    const st = this._statusFor(cb.dataset.email, this._teams(this._className()));
                    if (st.kind !== 'none') return;            // only students not in a team yet
                    const inUnclaimed = !!cb.closest('details[data-group="unclaimed"]');
                    if (inUnclaimed && !searching) { waiting++; return; }
                    cb.checked = !!on;
                    this.toggleSelect(cb.dataset.email, !!on);
                    ticked++;
                });
                // Nobody ticked, and only new sign-ins are waiting: say how,
                // instead of a silent "0 selected".
                if (on && !ticked && waiting) {
                    const box = document.getElementById('mcsr-select-all');
                    if (box) box.checked = false;
                    const el = document.getElementById('mcsr-selcount');
                    if (el) el.textContent = hubT('hub.roster.searchFirst',
                        'New sign-ins are ticked only from a search: type your students’ names or e-mails in the search box first.');
                }
            },

            // Before any bulk write: read again, from the cloud, everything the
            // write depends on, and stop if any of it cannot be read.
            //   - the class's research pin (teacherConditions/{uid}), because
            //     "hydrated" is also set after a failed hydration;
            //   - every team of every class of the teacher's, so a student
            //     placed elsewhere is never placed twice;
            //   - this class's own teams, refreshed into the cache;
            //   - when teams are to be made, the T### counter (as "+ Add
            //     Teams" does), so a new id cannot overwrite another team.
            async _preflight(className, opts) {
                const fail = (key, fallback) => {
                    if (typeof mvAlert === 'function') mvAlert(hubT(key, fallback));
                    return { ok: false };
                };
                if (window.__mcConditionsHydrated !== true) {
                    return fail('hub.roster.err.notReady', 'The class settings are still loading. Try again in a moment.');
                }
                const db = (window.firebase && firebase.apps && firebase.apps.length) ? firebase.firestore() : null;
                const uid = (window.TeamManager && typeof TeamManager._currentTeacherUid === 'function')
                    ? TeamManager._currentTeacherUid() : null;
                const checkFailed = ['hub.roster.err.checkFailed',
                    'Couldn’t check your classes’ teams online, so nothing was changed. Check your connection and try again.'];
                if (!db || !uid) return fail(...checkFailed);
                // From the server only: offline, a plain get() answers from
                // the cache, which can be older than the pins and teams in
                // this browser (applyPinRecord refuses it for that reason).
                // Offline now means "nothing was changed", not a stale check.
                const SERVER = { source: 'server' };
                try {
                    const pinSnap = await db.collection('teacherConditions').doc(uid).get(SERVER);
                    const doc = (pinSnap && pinSnap.exists) ? (pinSnap.data() || {}) : {};
                    const cloud = (doc.assignments || {})[className];
                    const cleared = typeof (doc.cleared || {})[className] === 'string';
                    let local = null;
                    try { local = (getConditionAssignments() || {})[className] || null; } catch (e) { local = null; }
                    // The hub's own rule (applyPinRecord): the cloud pin, unless
                    // cleared; otherwise a local pin still waiting to upload.
                    const freshPin = cleared ? null
                        : ((cloud && cloud.condition) ? cloud.condition : (local && local.condition) || null);
                    const docs = await TeamManager._ownedTeamDocs(db, null, SERVER);
                    const allTeams = docs.map(d => Object.assign({ id: d.id }, d.data() || {}));
                    const specId = this._resolveFilterId(className);
                    const refreshed = await TeamManager.refreshClassTeamsFromCloud(specId);
                    if (!refreshed || refreshed.ok !== true) throw new Error('class teams not refreshed');
                    if (opts && opts.forming) {
                        const counted = await TeamManager.syncTeamCounterFromCloud();
                        if (counted !== true) throw new Error('team counter not synced');
                    }
                    this._allTeams = allTeams;
                    return { ok: true, freshPin, allTeams, specId, teamsHere: this._teams(className) };
                } catch (e) {
                    console.warn('[MCStudentRoster] pre-write check failed:', e);
                    return fail(...checkFailed);
                }
            },

            _teamCount(team) {
                const seen = new Set();
                (team.roster || []).forEach(x => { if (x) seen.add(String(x).toLowerCase()); });
                (team.members || []).forEach(m => { if (m && m.email) seen.add(String(m.email).toLowerCase()); });
                return seen.size;
            },

            _label(email) {
                const s = this._studentByEmail(email);
                return s && s.name ? `${s.name} <${email}>` : email;
            },

            // Team sizes for n students in teams of about `size`: as few teams
            // as fit, sizes differing by at most one, never a team of one, never
            // above 4 (10 at 4 -> 4, 3, 3; 5 at 2 -> 3, 2).
            _balancedSizes(n, size) {
                if (!(n >= 2)) return [];
                const s = Math.min(4, Math.max(2, parseInt(size, 10) || 4));
                let k = Math.ceil(n / s);
                if (Math.floor(n / k) < 2) k = Math.floor(n / 2);
                const base = Math.floor(n / k), extra = n % k;
                return Array.from({ length: k }, (_, i) => base + (i < extra ? 1 : 0));
            },

            // Busy: both bulk buttons disabled and a status line, from the
            // first network read to the last write (see paint).
            _setBusy(on, key, fallback) {
                this._busy = !!on;
                this._busyText = (on && key) ? hubT(key, fallback) : '';
                const root = document.getElementById(this._containerId);
                if (!root) return;
                const hydrated = window.__mcConditionsHydrated === true;
                root.querySelectorAll('button.mcsr-act').forEach(b => {
                    b.disabled = this._busy || (b.dataset.needsHydrated === '1' && !hydrated);
                });
                const st = document.getElementById('mcsr-status');
                if (st) st.textContent = this._busy ? this._busyText : (this._note || '');
            },

            // Why each ticked student was left as they were, one line per
            // reason. One catch-all line ("joined a team, or in another
            // class") named two reasons, and often neither was true.
            _skipLines(g) {
                const names = (list) => list.map(e => this._label(e)).join(', ');
                const out = [];
                if (g.already && g.already.length) out.push(hubT('hub.roster.skip.already', 'Already in that team: {names}').replace('{names}', names(g.already)));
                if (g.here && g.here.length) out.push(hubT('hub.roster.skip.here', 'Already in a team of the class (Move to changes it): {names}').replace('{names}', names(g.here)));
                if (g.joined && g.joined.length) out.push(hubT('hub.roster.skip.joined', 'Already joined a team (change it from their own menu): {names}').replace('{names}', names(g.joined)));
                if (g.other && g.other.length) out.push(hubT('hub.roster.skip.other', 'In a team of another of your classes: {names}').replace('{names}', names(g.other)));
                if (g.orphan && g.orphan.length) out.push(hubT('hub.roster.skip.orphan', 'On a team of a class not in your list (take them off it under “Placed in another class” first): {names}').replace('{names}', names(g.orphan)));
                return out;
            },

            // After a bulk action, repaint the class selected NOW: the teacher
            // may have switched class while the writes were on their way.
            _finishBulk(className) {
                const still = this._className();
                if (!still) return;
                if (still !== className) this._note = '';
                this._repaintAll(still);
            },

            // "Move to [team]": the ticked students who have not joined a team
            // go to one team of this class, never beyond 4 students on it.
            async moveSelected() {
                if (this._busy) return;
                const className = this._className();
                if (!className) return;
                const code = (document.getElementById('mcsr-move-target') || {}).value || '';
                const picked = [...this._selected];
                if (!picked.length) { mvAlert(hubT('hub.roster.err.noneSelected', 'Tick the students first.')); return; }
                if (!code) { mvAlert(hubT('hub.roster.err.pickTeam', 'Choose the team to move them to.')); return; }
                this._moveTarget = code;
                this._note = '';
                this._setBusy(true, 'hub.roster.busy.checking', 'Checking your classes’ teams online…');
                try {
                    const pre = await this._preflight(className, {});
                    if (!pre.ok) return;
                    const target = pre.teamsHere.find(t => t.code === code);
                    if (!target) { mvAlert(hubT('hub.roster.err.pickTeam', 'Choose the team to move them to.')); return; }
                    const skip = { already: [], joined: [], other: [], orphan: [] }, moving = [];
                    const ownIds = this._ownClassIds();
                    picked.forEach(e => {
                        const here = this._statusFor(e, pre.teamsHere);
                        if (here.kind === 'member') { skip.joined.push(e); return; }            // joined: own menu only
                        if (here.kind === 'roster' && here.team.code === code) { skip.already.push(e); return; }
                        const anywhere = this._placementAnywhere(e, pre.allTeams);
                        if (anywhere && anywhere.classId !== pre.specId) {                     // another class
                            (ownIds.has(anywhere.classId) ? skip.other : skip.orphan).push(e);
                            return;
                        }
                        moving.push({ e, from: here.kind === 'roster' ? here.team : null });
                    });
                    if (!moving.length) {
                        mvAlert([hubT('hub.roster.err.nothingToMoveTo', 'None of the ticked students can be moved to {team}.').replace('{team}', target.name)]
                            .concat(this._skipLines(skip)).join('\n\n'));
                        return;
                    }
                    const after = this._teamCount(target) + moving.length;
                    if (after > 4) {
                        mvAlert(hubT('hub.roster.err.teamFull', '{team} would have {n} students; a team holds at most 4.')
                            .replace('{team}', target.name).replace('{n}', after));
                        return;
                    }
                    this._setBusy(true, 'hub.roster.busy.saving', 'Saving…');
                    const failed = [];
                    const syncs = [];
                    moving.forEach(({ e, from }) => {
                        if (from) {
                            const rem = TeamManager.removeFromRoster(from.code, e);
                            if (rem && rem.synced) syncs.push(Promise.resolve(rem.synced).then(ok => { if (!ok) failed.push(e); }, () => failed.push(e)));
                        }
                        const res = TeamManager.addToRoster(code, e);
                        if (!res || !res.success) { failed.push(e); return; }
                        syncs.push(Promise.resolve(res.synced).then(ok => { if (!ok) failed.push(e); }, () => failed.push(e)));
                    });
                    await Promise.all(syncs);
                    this._selected.clear();
                    const lost = new Set(failed);
                    const moved = moving.filter(m => !lost.has(m.e)).length;
                    // Success is a status line under the buttons; a dialog
                    // only when something needs the teacher's attention.
                    if (moved) {
                        this._note = (moved === 1
                            ? hubT('hub.roster.movedOne', 'Moved 1 student to {team}.')
                            : hubT('hub.roster.moved', 'Moved {n} students to {team}.').replace('{n}', moved))
                            .replace('{team}', target.name);
                    }
                    const lines = this._skipLines(skip);
                    if (lost.size) lines.push(hubT('hub.roster.err.notSaved', 'Not saved online, check your connection and try again: {names}')
                        .replace('{names}', [...lost].map(e => this._label(e)).join(', ')));
                    this._finishBulk(className);
                    if (lines.length) mvAlert(lines.join('\n\n'));
                } finally {
                    this._setBusy(false);
                }
            },

            // "Form teams of N": the ticked students who are on no team in any
            // class go into NEW teams, in sizes that differ by at most one.
            // Nobody already placed is moved, and no existing team is filled:
            // an empty team may be one whose students all left after playing,
            // and its T### still carries their data (stripMemberFromTeamCloud
            // retires it), so a new group on it would share its id in every
            // export. "Move to" fills a team the teacher chooses. Teams are
            // made first, and a student is rostered only into a team that
            // reached the cloud.
            async formTeams() {
                if (this._busy) return;
                const className = this._className();
                if (!className) return;
                const size = parseInt((document.getElementById('mcsr-form-size') || {}).value, 10) || 4;
                this._formSize = String(size);
                const picked = [...this._selected];
                if (picked.length < 2) { mvAlert(hubT('hub.roster.err.tooFew', 'Tick at least two students who are not in a team yet.')); return; }
                this._note = '';
                this._setBusy(true, 'hub.roster.busy.checking', 'Checking your classes’ teams online…');
                try {
                    const pre = await this._preflight(className, { forming: true });
                    if (!pre.ok) return;
                    const skip = { here: [], joined: [], other: [], orphan: [] }, free = [];
                    const ownIds = this._ownClassIds();
                    picked.forEach(e => {
                        const here = this._statusFor(e, pre.teamsHere);
                        if (here.kind === 'member') { skip.joined.push(e); return; }
                        if (here.kind === 'roster') { skip.here.push(e); return; }
                        const anywhere = this._placementAnywhere(e, pre.allTeams);
                        if (anywhere) { (ownIds.has(anywhere.classId) ? skip.other : skip.orphan).push(e); return; }
                        free.push(e);
                    });
                    const sizes = this._balancedSizes(free.length, size);
                    if (!sizes.length) {
                        mvAlert([hubT('hub.roster.err.tooFew', 'Tick at least two students who are not in a team yet.')]
                            .concat(this._skipLines(skip)).join('\n\n'));
                        return;
                    }
                    const unclaimedN = free.filter(e => { const st = this._studentByEmail(e); return st && st.claimed === false; }).length;
                    let msg = (sizes.length === 1
                        ? hubT('hub.roster.confirmFormOne', 'Place {n} students in one new team?')
                        : hubT('hub.roster.confirmFormNew', 'Place {n} students in {k} new teams ({sizes})?'))
                        .replace('{n}', free.length).replace('{k}', sizes.length).replace('{sizes}', sizes.join(', '))
                        + '\n\n' + free.map(e => this._label(e)).join('\n');
                    if (unclaimedN) msg += '\n\n' + hubT('hub.roster.confirmUnclaimed', '{n} of them signed in but are not yet in any of your classes.').replace('{n}', unclaimedN);
                    const skipLines = this._skipLines(skip);
                    if (skipLines.length) msg += '\n\n' + skipLines.join('\n\n');
                    this._setBusy(true, null);   // the dialog says what happens next
                    const ok = await mvConfirm(msg, {
                        title: hubT('hub.roster.confirmFormTitle', 'Form teams?'),
                        okText: hubT('hub.roster.formBtn', 'Form teams'),
                        cancelText: hubT('hub.common.cancel', 'Cancel'),
                    });
                    if (!ok) return;
                    this._setBusy(true, 'hub.roster.busy.saving', 'Saving…');

                    // 1. The new teams first, with the class's arm worked out the
                    //    way "+ Add Teams" does it (TeamManagerUI._conditionForNewTeams).
                    const condition = (window.TeamManagerUI && typeof TeamManagerUI._conditionForNewTeams === 'function')
                        ? TeamManagerUI._conditionForNewTeams(pre.specId, pre.freshPin) : (pre.freshPin || null);
                    //    Each team is made at its group's size, so its first
                    //    student is not asked for one
                    //    (TeamManager.FORMED_BY_TEACHER). A team that did not
                    //    reach the cloud keeps its place (null), so every
                    //    group goes to the team made at its own size.
                    let made = TeamManager.createMultipleTeams(sizes.length, { classId: pre.specId, condition, sizes }) || [];
                    const landed = await Promise.all(made.map(t => t.synced));
                    made = made.map((t, i) => (landed[i] === true ? t : null));
                    // 2. Then the students, a team at a time.
                    const failed = [], unplaced = [], syncs = [];
                    let at = 0, teamsUsed = 0;
                    sizes.forEach((n, ti) => {
                        const group = free.slice(at, at + n);
                        at += n;
                        const team = made[ti];
                        if (!team) { unplaced.push(...group); return; }
                        teamsUsed++;
                        group.forEach(e => {
                            const res = TeamManager.addToRoster(team.code, e);
                            if (!res || !res.success) { failed.push(e); return; }
                            syncs.push(Promise.resolve(res.synced).then(okk => { if (!okk) failed.push(e); }, () => failed.push(e)));
                        });
                    });
                    await Promise.all(syncs);
                    this._selected.clear();
                    const lost = new Set(failed);
                    const placedN = free.length - unplaced.length - lost.size;
                    const done = placedN <= 0 ? hubT('hub.roster.formDoneNone', 'No student was placed.')
                        : placedN === 1 ? hubT('hub.roster.formDoneOneStudent', 'Placed 1 student in a new team.')
                        : teamsUsed === 1 ? hubT('hub.roster.formDoneOneTeam', 'Placed {n} students in one new team.').replace('{n}', placedN)
                        : hubT('hub.roster.formDoneNew', 'Placed {n} students in {k} new teams.').replace('{n}', placedN).replace('{k}', teamsUsed);
                    this._note = done;
                    const lines = [done];
                    if (unplaced.length) lines.push(hubT('hub.roster.err.teamsShort', 'Only {made} of the {needed} teams could be made (no team IDs left, or a team was not saved online), so the following students were not placed: {names}')
                        .replace('{made}', made.filter(Boolean).length).replace('{needed}', sizes.length)
                        .replace('{names}', unplaced.map(e => this._label(e)).join(', ')));
                    if (lost.size) lines.push(hubT('hub.roster.err.notSaved', 'Not saved online, check your connection and try again: {names}')
                        .replace('{names}', [...lost].map(e => this._label(e)).join(', ')));
                    lines.push(...skipLines);
                    this._finishBulk(className);
                    mvAlert(lines.join('\n\n'));
                } finally {
                    this._setBusy(false);
                }
            },

            // Re-render the carousel (roster chips changed) and the roster panel.
            //
            // `focusEmail` puts focus back on that student's select
            // after the rebuild. paint() replaces the panel's innerHTML, so
            // the element the teacher was using is destroyed and focus falls
            // to <body>: a keyboard teacher assigning a class one student at
            // a time was thrown back to the top of the page on every single
            // assignment.
            _repaintAll(className, focusEmail) {
                if (window.TeamManagerUI) {
                    try { TeamManagerUI.renderTeacherPanel('mc-teams-container', className); } catch (e) { /* no-op */ }
                }
                this.paint(className);
                if (!focusEmail) return;
                try {
                    const sel = document.querySelector(
                        `select[data-email="${String(focusEmail).replace(/"/g, '\\"')}"]`);
                    if (sel && typeof sel.focus === 'function') sel.focus();
                } catch (e) { /* focus landing is best-effort */ }
            },

            _errorHtml() {
                const msg = this._error === 'permission'
                    ? hubT('hub.roster.err.permission',
                        'Couldn’t read the student list — Firestore denied access. Check that teachers are allowed to read the “students” collection, then tap Refresh.')
                    : hubT('hub.roster.err.network',
                        'Couldn’t load the student list (network). Tap Refresh to retry.');
                return `<div style="padding:12px 14px;background:#FDECEA;border:1px solid #F5C6C0;border-radius:8px;color:#9B2C22;font-size:0.82rem;">${this._esc(msg)}</div>`;
            }
        };

        // ---------- Session sub-tab ----------
        function mcRenderSessionSubtab() {
            const pane = document.getElementById('mc-sub-session');
            if (!pane) return;

            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) {
                pane.innerHTML = `
                    <div style="padding: 40px 20px; text-align: center; color: var(--text-light);">
                        <p style="font-style: italic;">${hubT('hub.mc.session.pickClass', 'Pick a class on the left to start a session.')}</p>
                    </div>
                `;
                return;
            }


            pane.innerHTML = `
                <div class="mc-session-for" style="margin-bottom: 14px; font-size: 0.9rem; color: var(--text);">
                    <span style="display: inline-block; padding: 6px 12px; background: #F5EDDC; color: #73430C; border-radius: 6px; font-weight: 600;">
                        ${hubT('hub.mc.session.controlsFor', 'Session controls for:')} ${mcClassLabelHtml(selected, { sector: false, longBadge: true })}
                    </span>
                </div>

                <div class="tp-session-status" id="mc-session-status-box" tabindex="-1">
                    <!-- The session STATE (Active / Locked) changed only
                         inside an innerHTML rewrite, announced to nobody. This
                         sits OUTSIDE that rewritten div so it survives, and is
                         written only when the state actually changes — the
                         30-second refresh tick must not re-announce it. -->
                    <p id="mc-session-state-live" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></p>
                    <div id="mc-session-status-content">
                        <p style="color: var(--text-light);">${hubT('hub.mc.session.none', 'No active session. Start a session below.')}</p>
                    </div>
                </div>

                <div id="mc-start-session-controls">
                    <div class="tp-workflow">
                        <div class="tp-workflow-step tp-workflow-step--wide">
                            <label for="mc-session-scenario-select">${hubT('hub.mc.session.step1', '1. Select Scenario')}</label>
                            <select id="mc-session-scenario-select">
                                <option value="">${hubT('hub.mc.session.selectScenario', 'Select Scenario')}</option>
                            </select>
                            <div id="mc-session-scenario-full" style="margin-top: 6px; font-size: 0.8rem; color: var(--text-light); overflow-wrap: anywhere;"></div>
                        </div>
                        <div class="tp-workflow-step">
                            <label for="mc-session-autolock">${hubT('hub.mc.session.step2', '2. Set Timer')}</label>
                            <select id="mc-session-autolock">
                                <option value="45" selected>${hubT('hub.mc.session.default45', '45 min (default)')}</option>
                                <option value="60">60 ${hubT('hub.mc.session.min', 'min')}</option>
                                <option value="90">90 ${hubT('hub.mc.session.min', 'min')}</option>
                            </select>
                        </div>
                        <div class="tp-workflow-step" style="display: flex; align-items: flex-end;">
                            <button class="btn btn-primary" id="mc-start-session-btn" data-on-click="mcStartClassSession()" style="width: 100%; background: #A05F12; border-color: #A05F12; padding: 10px 16px;">
                                ▶️ ${hubT('hub.mc.session.start', 'Start Session')}
                            </button>
                        </div>
                    </div>
                </div>

                <div id="mc-active-session-controls" class="tp-session-actions" style="display: none;">
                    <!-- The shared clock locks the class at 0, so End is the
                         only control a teacher needs (to stop the session
                         early). The live dashboard (teacher-dashboard/index.html)
                         monitors the running session per team; it opens in this
                         tab, and its "← Back to <class>" link returns here, as a
                         new tab on a phone leaves no way back. -->
                    <button class="btn btn-primary" id="mc-open-live-dashboard-btn" type="button" data-on-click="mcV2OpenLiveDashboard()">
                        <span class="micon micon-chart-column" aria-hidden="true"></span> ${hubT('hub.mc.session.openDashboard', 'Open live lesson')}
                    </button>
                    <button class="btn btn-outline" data-on-click="endClassSession()" style="border-color: #5B6573; color: #5B6573;">
                        ⏹️ ${hubT('hub.mc.session.end', 'End Session')}
                    </button>
                </div>

                <!-- A live region, so a teacher using a screen reader hears
                     the session's start and stop confirmations and errors,
                     the failure that means the class cannot begin included. -->
                <div id="mc-session-message" role="status" aria-live="polite" aria-atomic="true" style="margin-top: 10px; font-weight: 500;"></div>

                <!-- The lesson's materials, one press from where the lesson
                     starts (mcOpenPrintForClass), so printing needs no trip to
                     the Content Library. -->
                <div class="mc-session-print" style="margin-top: 16px; padding-top: 14px; border-top: 1px solid #E1E7ED;">
                    <button type="button" class="btn btn-outline" id="mc-session-print-btn" data-on-click="mcOpenPrintForClass()" style="min-height: 44px;">
                        <span class="micon micon-printer" aria-hidden="true"></span> ${hubT('hub.mc.session.printLink', 'Print materials for the lesson')}
                    </button>
                    <span style="display: block; margin-top: 6px; font-size: 0.8rem; color: var(--text-light);">${hubT('hub.mc.session.printHint', 'Opens the station cards for the lesson, or the printed kit for a class that works on paper.')}</span>
                </div>
            `;

            // The scenario dropdown, grouped (mcV2FillScenarioSelect).
            const scenarioSelect = document.getElementById('mc-session-scenario-select');
            if (scenarioSelect && typeof SCENARIOS_DATA !== 'undefined') {
                mcV2FillScenarioSelect(scenarioSelect, selected);
            }

            // Sync the start/active controls to the current session state.
            mcUpdateSessionUI();
        }

        // Open the class's camera cards or paper kit, preset to the lesson.
        function mcOpenPrintForClass() {
            const className = window.AppState ? AppState.getSelectedClassName() : null;
            if (!className) return;
            let scenarioId = null;
            try {
                if (currentSession && currentSession.className === className
                    && currentSession.state !== SESSION_STATES.ENDED) scenarioId = currentSession.scenarioId;
            } catch (e) { /* no session slot */ }
            if (!scenarioId) {
                const s = document.getElementById('mc-session-scenario-select');
                scenarioId = (s && s.value) || null;
            }
            const cls = mcClassRecord(className) || {};
            const pins = (typeof getConditionAssignments === 'function') ? (getConditionAssignments() || {}) : {};
            const pin = pins[className];
            const arm = pin ? (typeof pin === 'string' ? pin : pin.condition) : null;
            const symmetric = arm ? /(^|_)SYMMETRIC$/.test(arm) : cls.infoMode === 'shared';

            if (typeof gotoTab === 'function') gotoTab('content-library');
            if (typeof clSwitchSubtab === 'function') clSwitchSubtab('instructional-materials');
            if (!/^PAPER_/.test(arm)) {
                if (typeof switchMaterialsTab === 'function') {
                    switchMaterialsTab('qr-section', document.querySelector('.materials-sub-tab[data-on-click*="qr-section"]'));
                }
                const select = document.getElementById('station-cards-scenario');
                if (select) {
                    select.value = scenarioId || '';
                    if (select.dataset) select.dataset.preset = scenarioId || '';
                }
                const note = document.getElementById('station-cards-preset-note');
                if (note) note.textContent = hubT('hub.pm.stationPresetFor', 'For {class}, press Station cards to print.')
                    .replace('{class}', className);
                const cards = document.getElementById('station-cards');
                if (cards && typeof cards.scrollIntoView === 'function') cards.scrollIntoView({ block: 'start' });
                return;
            }
            if (typeof switchMaterialsTab === 'function') {
                switchMaterialsTab('cards-section', document.querySelector('.materials-sub-tab[data-on-click*="cards-section"]'));
            }
            const list = document.getElementById('cards-scenario-select');
            if (list) {
                if (list.options.length < 2 && typeof populateCardsScenarioDropdown === 'function') populateCardsScenarioDropdown();
                const week = Number.isInteger(cls.week) ? cls.week : 1;
                const same = [...list.options].filter(o => {
                    try { return !!o.value && JSON.parse(o.value).id === scenarioId; } catch (e) { return false; }
                });
                // A library scenario has a second entry for a class in weeks
                // 4-6, which runs it at the lighter support.
                const pick = same.find(o => (JSON.parse(o.value).printLevel === 'low') === (week >= 4)) || same[0];
                list.value = pick ? pick.value : '';
                if (typeof pmSyncPrintButtons === 'function') pmSyncPrintButtons();
            }
            const mech = document.getElementById('print-mech-select');
            if (mech) mech.value = symmetric ? 'SYMMETRIC' : 'ASYMMETRIC';
            const note = document.getElementById('cards-preset-note');
            if (note) {
                note.textContent = hubT('hub.pm.presetFor', 'Set for {class}: choose the print language, then Generate Printable Cards.')
                    .replace('{class}', className);
                note.hidden = false;
            }
            const section = document.getElementById('cards-section');
            if (section && typeof section.scrollIntoView === 'function') section.scrollIntoView({ block: 'start' });
        }
        window.mcOpenPrintForClass = mcOpenPrintForClass;

        // Help's first-lesson steps: each opens the screen it names. A class
        // step opens the class already chosen, else the first in the list,
        // else My Classes with the New class button.
        function mcHelpGo(step) {
            if (typeof gotoTab === 'function') gotoTab('my-classes');
            if (step === 'new-class') {
                if (typeof mcV2OpenCreateClassModal === 'function') mcV2OpenCreateClassModal();
                return;
            }
            let name = window.AppState ? AppState.getSelectedClassName() : null;
            if (!name) {
                const first = (getClasses() || []).find(c => c && c.name && !mcIsVerificationClass(c));
                if (first) { mcSelectClass(first.name); name = first.name; }
            }
            if (!name) {
                const btn = document.getElementById('mc-v2-new-class-btn');
                if (btn && typeof btn.focus === 'function') btn.focus();
                return;
            }
            if (step === 'print') { mcOpenPrintForClass(); return; }
            if (['teams', 'session', 'grading', 'settings'].includes(step)) mcV2ShowTab(step);
            const tabs = document.getElementById('mc-class-tabs');
            if (tabs && typeof tabs.scrollIntoView === 'function') tabs.scrollIntoView({ block: 'start' });
        }
        window.mcHelpGo = mcHelpGo;

        // The Session tab's scenario dropdown.
        //
        // It listed the two six-week sequences one after the other, so
        // "Week 1 … Week 6" appeared twice with no sector; Week 0 sat in no
        // group; and the library used a pattern of its own ("Sector — Title").
        // Now every scenario is in a group, in this order: Training, the
        // class's own sector, the other sectors, the Library. Every option
        // reads "Week N · Title"; a library scenario, which belongs to no
        // week, reads "Sector · Title" in the same shape. The week's scenario
        // is pre-selected from the class's own sector, and a scenario the
        // teacher picked is kept when the tab is drawn again (a class switch,
        // a cloud refresh), so the field never jumps back to the default.
        const _mcScenarioChoice = Object.create(null);

        // A scenario named the way the Session dropdown names it: "Week N ·
        // Title" ("Training · Title" for Week 0), "Sector · Title" for a library
        // scenario; the id itself only when the scenario is unknown. The
        // session status and the Grading cards showed the bare id
        // ("Scenario: tourism-04").
        function mcScenarioDisplayName(id) {
            if (!id || typeof SCENARIOS_DATA === 'undefined') return id || '';
            const lang = (window.HubI18n && HubI18n.getLanguage) ? HubI18n.getLanguage() : 'en';
            for (const [key, specData] of Object.entries(SCENARIOS_DATA)) {
                const s = ((specData && specData.scenarios) || []).find(x => x && x.id === id);
                if (!s) continue;
                const title = (s.name && (s.name[lang] || s.name.en)) || s.id;
                if (scenarioLibraryLabel(s)) {
                    const sector = scenarioSubjectLabel(s) || ((window.SubjectsRegistry && SubjectsRegistry.get(key))
                        ? SubjectsRegistry.labelFor(key, lang) : key);
                    return `${sector} · ${title}`;
                }
                // Week 0 is "Training" on every ordinary screen.
                if (Number(s.week) === 0 || s.practice === true) return `${hubT('hub.mc.session.training', 'Training')} · ${title}`;
                return `${hubT('hub.mc.session.weekN', 'Week {n}').replace('{n}', s.week)} · ${title}`;
            }
            return id;
        }

        function mcV2FillScenarioSelect(scenarioSelect, className) {
            const cls = mcClassRecord(className);
            const own = mcClassSubjectId(cls);
            const pin = typeof getConditionAssignments === 'function' && (getConditionAssignments() || {})[className];
            const ar = /^AR_/.test(typeof pin === 'string' ? pin : pin && pin.condition);
            const lang = (window.HubI18n && HubI18n.getLanguage) ? HubI18n.getLanguage() : 'en';
            const title = (s) => (s && s.name && (s.name[lang] || s.name.en)) || (s && s.id) || '';
            const weekLabel = (w) => hubT('hub.mc.session.weekN', 'Week {n}').replace('{n}', w);
            const groupLabel = (key) => (window.SubjectsRegistry && SubjectsRegistry.get(key))
                ? SubjectsRegistry.labelFor(key, lang) : key;

            const training = [];
            const library = [];
            const sectors = [];          // [{ key, label, items: [] }] in SCENARIOS_DATA order
            const seen = new Set();
            for (const [key, specData] of Object.entries(SCENARIOS_DATA)) {
                for (const s of (specData && specData.scenarios) || []) {
                    if (!s || seen.has(s.id)) continue;   // Week 0 lives in every bucket
                    if (ar && /^custom-/.test(s.id)) continue;
                    seen.add(s.id);
                    if (scenarioLibraryLabel(s)) {
                        library.push({ id: s.id, text: `${scenarioSubjectLabel(s) || groupLabel(key)} · ${title(s)}` });
                    } else if (Number(s.week) === 0 || s.practice === true) {
                        training.push({ id: s.id, text: `${hubT('hub.mc.session.training', 'Training')} · ${title(s)}` });
                    } else {
                        let g = sectors.find(x => x.key === key);
                        if (!g) { g = { key, label: groupLabel(key), items: [] }; sectors.push(g); }
                        g.items.push({ id: s.id, week: Number(s.week) || 0, text: `${weekLabel(s.week)} · ${title(s)}` });
                    }
                }
            }
            sectors.forEach(g => g.items.sort((a, b) => a.week - b.week));
            // The class's own sector first among the sectors.
            sectors.sort((a, b) => (b.key === own) - (a.key === own));

            scenarioSelect.innerHTML = '';
            const placeholder = document.createElement('option');
            placeholder.value = '';
            placeholder.textContent = hubT('hub.mc.session.selectScenario', 'Select Scenario');
            scenarioSelect.appendChild(placeholder);
            const offeredIds = new Set();
            const group = (label, items) => {
                if (!items.length) return;
                const og = document.createElement('optgroup');
                og.label = label;
                items.forEach(o => {
                    const option = document.createElement('option');
                    option.value = o.id;
                    option.textContent = o.text;
                    og.appendChild(option);
                    offeredIds.add(o.id);
                });
                scenarioSelect.appendChild(og);
            };
            group(hubT('hub.mc.session.trainingGroup', 'Training'), training);
            sectors.forEach(g => group(g.label, g.items));
            group(hubT('hub.mc.session.libraryGroupShort', 'Library'), library);

            // The teacher's own pick for this class, while it is still offered;
            // otherwise the class's week, from the class's own sector (Settings
            // → Curriculum week), so the teacher does not pick the week again.
            // A pick is kept only for the week it was made in: once the class
            // moves to another week, the field pre-selects that week again.
            const week = cls && Number.isInteger(cls.week) ? cls.week : 1;
            const kept = _mcScenarioChoice[className];
            const offered = (id) => !!id && offeredIds.has(id);
            let pick = (kept && kept.week === week && offered(kept.id)) ? kept.id : null;
            // A pick made for another week is dropped, not just skipped: kept,
            // it came back when the class returned to its week (1 → 2 → 1).
            if (cls && kept && kept.week !== week) delete _mcScenarioChoice[className];
            if (!pick) {
                try {
                    if (week === 0 && training.length) pick = training[0].id;
                    if (!pick) {
                        const ownGroup = sectors.find(g => g.key === own);
                        const hit = ownGroup && ownGroup.items.find(o => o.week === week);
                        pick = hit ? hit.id : null;
                    }
                    if (!pick && typeof mcV2ResolveScenarioForWeek === 'function') {
                        const track = cls ? (cls.track || (typeof mcV2InferTrack === 'function' ? mcV2InferTrack(cls.name) : null)) : null;
                        pick = mcV2ResolveScenarioForWeek(track, week);
                    }
                } catch (e) { pick = null; /* leave unselected on any lookup failure */ }
            }
            if (offered(pick)) scenarioSelect.value = pick;
            // The whole choice in one line under the field ("Sector · Week N ·
            // Title"): the closed field cuts long titles, and a week of another
            // sector cannot be told apart by its title alone.
            const fullText = (id) => {
                const g = sectors.find(x => x.items.some(o => o.id === id));
                const o = g ? g.items.find(x => x.id === id)
                    : training.concat(library).find(x => x.id === id);
                return o ? (g ? g.label + ' · ' : '') + o.text : '';
            };
            const full = document.getElementById('mc-session-scenario-full');
            const paintFull = () => { if (full) full.textContent = fullText(scenarioSelect.value); };
            paintFull();
            if (typeof scenarioSelect.addEventListener === 'function') {
                scenarioSelect.addEventListener('change', () => {
                    if (scenarioSelect.value) _mcScenarioChoice[className] = { id: scenarioSelect.value, week };
                    else delete _mcScenarioChoice[className];
                    paintFull();
                });
            }
        }

        // Handler for the My Classes "Start Session" button — reads
        // scenario + autolock from the MC form and the class from
        // AppState, then delegates to the shared startClassSession().
        //
        // One Start at a time: startClassSession awaits the sweep before it
        // publishes, so the second click of a double-click ran it again and
        // published TWO active sessions for the class, one of which End
        // never reached. The flag is cleared when the run settles.
        let _mcStartInFlight = false;
        function mcStartClassSession() {
            if (_mcStartInFlight) return;
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) {
                mcShowSessionMessage(hubT('hub.mc.session.errPickClass', 'Please pick a class first'), 'error');
                return;
            }
            const scenarioSelect = document.getElementById('mc-session-scenario-select');
            const autolockSelect = document.getElementById('mc-session-autolock');
            const scenarioId = scenarioSelect ? scenarioSelect.value : '';
            const autoLockMinutes = autolockSelect ? autolockSelect.value : '';

            if (!scenarioId) {
                mcShowSessionMessage(hubT('hub.mc.session.errSelectScenario', 'Please select a scenario'), 'error');
                return;
            }

            _mcStartInFlight = true;
            startClassSession({
                className: selected,
                scenarioId: scenarioId,
                autoLockMinutes: autoLockMinutes
            }).finally(() => { _mcStartInFlight = false; });
        }

        // Renders the current session state into the My Classes Session
        // sub-tab. Safe to call when the MC DOM elements don't exist yet —
        // it exits early. Called by startClassSession / loadActiveSession /
        // lock/unlock/endClassSession, and by the 30-second tick.
        // The "Needs attention" rail shows while a lesson runs (active, or
        // locked within the last half hour), beside whichever class is open;
        // otherwise the class workspace has the room. The teacher can fold it
        // to a button that keeps the count (mcToggleAttnRail).
        function mcAttnRailWanted() {
            try {
                if (!currentSession || currentSession.state === SESSION_STATES.ENDED) return false;
                if (currentSession.state === SESSION_STATES.LOCKED) {
                    const t = currentSession.lockedAt ? new Date(currentSession.lockedAt).getTime()
                        : new Date(currentSession.startTime).getTime() + (currentSession.durationMs || 0);
                    if (Number.isFinite(t) && (Date.now() - t) > 30 * 60 * 1000) return false;
                }
                return true;
            } catch (e) { return false; }
        }
        function mcSyncAttnRail() {
            const aside = document.getElementById('mc-attn-aside');
            if (!aside) return;
            const want = mcAttnRailWanted();
            if (aside.hidden === want) aside.hidden = !want;
            // Folded or open as the teacher last chose; until they choose,
            // open beside the class whose lesson runs (or with no class open)
            // and folded beside any other, which then has the room.
            let choice = null;
            try { choice = localStorage.getItem('mvet-attn-folded'); } catch (e) { /* this page only */ }
            let folded;
            if (choice === '1' || choice === '0') folded = choice === '1';
            else {
                const open = window.AppState ? AppState.getSelectedClassName() : null;
                let liveClass = null;
                try { liveClass = currentSession ? currentSession.className : null; } catch (e) { liveClass = null; }
                folded = !!open && open !== liveClass;
            }
            aside.classList.toggle('mc-attn-folded', folded);
            const btn = document.getElementById('mc-attn-toggle');
            if (btn) btn.setAttribute('aria-expanded', folded ? 'false' : 'true');
            mcSyncAttnCount();
        }
        // The folded button carries the panel's count, amber when a card waits.
        function mcSyncAttnCount() {
            const out = document.getElementById('mc-attn-toggle-count');
            if (!out) return;
            const src = document.querySelector('#attn-panel .attn-count');
            const n = src ? parseInt(src.textContent, 10) : NaN;
            out.textContent = Number.isFinite(n) ? String(n) : '';
            if (Number.isFinite(n) && n > 0) out.setAttribute('data-alert', ''); else out.removeAttribute('data-alert');
        }
        function mcToggleAttnRail() {
            const aside = document.getElementById('mc-attn-aside');
            if (!aside) return;
            const fold = !aside.classList.contains('mc-attn-folded');
            try { localStorage.setItem('mvet-attn-folded', fold ? '1' : '0'); } catch (e) { /* this page only */ }
            mcSyncAttnRail();
        }
        window.mcSyncAttnRail = mcSyncAttnRail;
        window.mcToggleAttnRail = mcToggleAttnRail;
        document.addEventListener('DOMContentLoaded', () => {
            mcSyncAttnRail();
            const panel = document.getElementById('attn-panel');
            if (panel) {
                try { new MutationObserver(mcSyncAttnCount).observe(panel, { childList: true, subtree: true, characterData: true }); }
                catch (e) { /* no observer: the count follows the next session update */ }
            }
        });

        function mcUpdateSessionUI() {
            mcSyncAttnRail();
            // A lesson found after the page loaded (sign-in, a reload) opens
            // its class on Session, unless the teacher has picked a tab.
            try {
                const _open = window.AppState ? AppState.getSelectedClassName() : null;
                if (!mcTabChosen && _open && mcActiveSubtab !== 'session' && mcDefaultTabFor(_open) === 'session') {
                    mcActiveSubtab = 'session';
                    mcV2RenderClassTabs();
                    mcSwitchSubtab('session');
                    return;
                }
            } catch (e) { /* keep the tab */ }
            const statusContent = document.getElementById('mc-session-status-content');
            const startControls = document.getElementById('mc-start-session-controls');
            const activeControls = document.getElementById('mc-active-session-controls');
            const lockBtn = document.getElementById('mc-lock-session-btn');
            const unlockBtn = document.getElementById('mc-unlock-session-btn');
            if (!statusContent || !startControls || !activeControls) return;

            // currentSession is a single global slot. Only treat it as the SELECTED
            // class's session when the class matches, so the Session tab for one
            // class never shows — or lets you End — another class's live session.
            const _selectedClass = window.AppState ? AppState.getSelectedClassName() : null;

            // A session that auto-locked and was never formally ended is over
            // for the students, but the Session pane could describe it either as a
            // live LOCKED session or — once the slot moved on — as "No active
            // session", contradicting the attention panel's "Session idle"
            // footer while the locked doc still existed. Call that state what
            // it is and point the teacher at starting a new session.
            const STALE_LOCK_MS = 30 * 60 * 1000;
            const _staleLockedHTML = () => `
                <p style="color: var(--text-light);">
                    <span class="micon micon-lock" aria-hidden="true"></span>
                    ${hubT('hub.mc.session.staleLocked', 'The last session ended locked — start a new one below.')}
                </p>`;

            if (!currentSession || currentSession.className !== _selectedClass) {
                // The in-memory slot may be empty (or holding another class's
                // session) while the stored copy still records the selected class's
                // locked, never-ended session — don't claim there was none.
                let _stored = null;
                try { _stored = JSON.parse(localStorage.getItem('marsvet-active-session') || 'null'); } catch (e) { _stored = null; }
                const _storedLockedHere = _stored && _stored.state === SESSION_STATES.LOCKED && _stored.className === _selectedClass;
                statusContent.innerHTML = (_storedLockedHere
                    ? _staleLockedHTML()
                    : `<p style="color: var(--text-light);">${hubT('hub.mc.session.none', 'No active session. Start a session below.')}</p>`)
                    + mcOneLiveNoteHtml(_selectedClass);
                _mcLastAnnouncedState = null;
                if (activeControls.contains(document.activeElement)) {
                    const box = document.getElementById('mc-session-status-box');
                    if (box && typeof box.focus === 'function') box.focus();
                }
                startControls.style.display = 'block';
                activeControls.style.display = 'none';
                return;
            }

            // Locked and well past its clock (lockedAt, or start + duration):
            // a stale leftover, not a live session — show the start controls.
            if (currentSession.state === SESSION_STATES.LOCKED) {
                const _lockedTs = currentSession.lockedAt
                    ? new Date(currentSession.lockedAt).getTime()
                    : new Date(currentSession.startTime).getTime() + (currentSession.durationMs || 0);
                if (Number.isFinite(_lockedTs) && (Date.now() - _lockedTs) > STALE_LOCK_MS) {
                    statusContent.innerHTML = _staleLockedHTML();
                    _mcLastAnnouncedState = null;
                    if (activeControls.contains(document.activeElement)) {
                        const box = document.getElementById('mc-session-status-box');
                        if (box && typeof box.focus === 'function') box.focus();
                    }
                    startControls.style.display = 'block';
                    activeControls.style.display = 'none';
                    return;
                }
            }

            const startTime = new Date(currentSession.startTime);
            const elapsed = Math.floor((Date.now() - startTime.getTime()) / 1000 / 60);
            const stateColor = currentSession.state === SESSION_STATES.LOCKED ? '#C22D23' : '#1F7A4D';
            const stateText = currentSession.state === SESSION_STATES.LOCKED ? hubT('hub.mc.session.locked', 'LOCKED') : hubT('hub.mc.session.active', 'ACTIVE');
            const stateIcon = currentSession.state === SESSION_STATES.LOCKED
                ? '<span class="micon micon-lock" aria-hidden="true"></span>'
                : '<span class="micon micon-lock-open" aria-hidden="true"></span>';

            // One line for the clock ("Duration: 15 min" beside "Auto-lock in
            // 75 min" would read as two clocks that disagree): how long the
            // lesson has run, and the time of day it locks itself. Times are
            // 24-hour HH:MM, whatever the browser's language (a Greek browser
            // would print "μ.μ." in the English hub).
            const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
            let clockLine = hubT('hub.mc.session.running', 'Running {n} min').replace('{n}', Math.max(0, elapsed));
            if (currentSession.autoLockAfterMinutes && currentSession.state === SESSION_STATES.ACTIVE) {
                const lockAt = new Date(startTime.getTime() + currentSession.autoLockAfterMinutes * 60000);
                if (lockAt.getTime() > Date.now()) {
                    clockLine += ' · ' + hubT('hub.mc.session.locksAt', 'locks automatically at {time}').replace('{time}', hhmm(lockAt));
                }
            }

            statusContent.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <div>
                        <strong class="mc-session-name" style="font-size: 1.1rem;">${mcV2Escape(currentSession.className)}</strong>
                        <span class="mc-session-state" style="background: ${stateColor}; color: white; padding: 3px 10px; border-radius: 6px; font-size: 0.8rem; margin-left: 10px;">
                            ${stateIcon} ${stateText}
                        </span>
                    </div>
                </div>
                <div style="margin-top: 10px; font-size: 0.9rem; color: var(--text-light);">
                    ${hubT('hub.mc.session.lblScenario', 'Scenario:')} ${mcV2Escape(mcScenarioDisplayName(currentSession.scenarioId))} | ${hubT('hub.mc.session.lblStarted', 'Started:')} ${hhmm(startTime)}
                    <br><span class="mc-session-clock" style="font-size: 0.9rem; color: var(--text);">${mcV2Escape(clockLine)}</span>
                </div>
            `;

            if (currentSession.state !== _mcLastAnnouncedState) {
                _mcLastAnnouncedState = currentSession.state;
                const live = document.getElementById('mc-session-state-live');
                if (live) live.textContent = `${currentSession.className} — ${stateText}`;
            }

            // Hiding a container that still holds focus drops the teacher on
            // <body>. Land them on the status box, which is what just changed.
            if (startControls.contains(document.activeElement)) {
                const box = document.getElementById('mc-session-status-box');
                if (box && typeof box.focus === 'function') box.focus();
            }
            startControls.style.display = 'none';
            activeControls.style.display = 'flex';

            if (lockBtn && unlockBtn) {
                if (currentSession.state === SESSION_STATES.LOCKED) {
                    lockBtn.style.display = 'none';
                    unlockBtn.style.display = 'inline-block';
                } else {
                    lockBtn.style.display = 'inline-block';
                    unlockBtn.style.display = 'none';
                }
            }
        }

        // One live lesson at a time. The hub keeps one live session, and
        // Start in another class ends the running one after asking
        // (startClassSession). The Session tab of every other class says so
        // before any click, so the question does not alarm anyone: it names
        // the class that is running, and opens it. Display only: what Start
        // does is unaffected.
        function mcOneLiveNoteHtml(selectedClass) {
            const s = currentSession;
            if (!s || !s.className || s.className === selectedClass || s.state !== SESSION_STATES.ACTIVE) return '';
            const name = mcV2Escape(s.className);
            const line = mcV2Escape(hubT('hub.mc.session.oneLive',
                'One live lesson at a time. {prior} is running a lesson now; starting one here ends it.'))
                .replace('{prior}', () => `<strong>${name}</strong>`);
            const button = mcV2Escape(hubT('hub.mc.session.openLive', 'Open {prior}')).replace('{prior}', () => name);
            return `
                <div class="mc-one-live" id="mc-one-live" style="margin-top: 10px; padding: 10px 12px; background: #EEF6FA; border: 1px solid #B9D6E2; border-radius: 8px; color: #13384A;">
                    <p style="margin: 0 0 8px 0;">${line}</p>
                    <button type="button" class="btn btn-outline" id="mc-open-live-class-btn" data-on-click="mcOpenLiveClass()" style="border-color: #11657D; color: #11657D; padding: 8px 14px; min-height: 44px;">${button}</button>
                </div>`;
        }

        // The note's button: the running class, on its Session tab, where the
        // live dashboard opens.
        function mcOpenLiveClass() {
            const s = currentSession;
            if (!s || !s.className) return;
            mcSelectClass(s.className);
            mcV2ShowTab('session');
            const pane = document.getElementById('mc-sub-session');
            if (pane && typeof pane.scrollIntoView === 'function') {
                try { pane.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { /* the tab is open anyway */ }
            }
        }
        window.mcOpenLiveClass = mcOpenLiveClass;

        function mcShowSessionMessage(message, type) {
            const el = document.getElementById('mc-session-message');
            if (!el) return;
            // An error interrupts: the teacher is about to walk away thinking
            // the session started. A success can wait its turn.
            el.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
            el.textContent = message;
            el.style.color = type === 'success' ? '#1F7A4D' :
                             type === 'error' ? '#C22D23' :
                             type === 'warning' ? '#A05F12' : '#121A24';
            setTimeout(() => { if (el) el.textContent = ''; }, 5000);
        }

        // ---------- Settings sub-tab ----------
        //
        // Renders week/condition/rename/delete controls for the currently
        // selected class. All handlers reuse the shared helpers
        // (getClasses/saveClasses, getConditionAssignments/saveConditionAssignments)
        // so both reads and writes go through the same localStorage keys
        // that the student app and analytics code already depend on.
        // Deliberation time before group decisions: the discuss window a team
        // gets before its group-decision submit opens (decision-system.js),
        // stored per class as classes[i].deliberationSeconds and followed by
        // student devices through teacherClasses (app.js _applyClassSettings).
        // 10 to 60 seconds, the bounds firestore.rules enforces; a class
        // without the field gets the app's 30-second default.
        function mcValidDeliberationSeconds(n) {
            return Number.isInteger(n) && n >= 10 && n <= 60;
        }

        // Drop a per-class setting the rules would refuse (see saveClasses).
        function mcSanitiseClassSettings(c) {
            let out = c;
            if (out && typeof out === 'object' && ('deliberationSeconds' in out)
                && !mcValidDeliberationSeconds(out.deliberationSeconds)) {
                out = Object.assign({}, out);
                delete out.deliberationSeconds;
            }
            if (out && typeof out === 'object' && ('infoMode' in out)
                && out.infoMode !== 'role' && out.infoMode !== 'shared') {
                if (out === c) out = Object.assign({}, out);
                delete out.infoMode;
            }
            if (out && typeof out === 'object' && ('leaderboardWeights' in out)
                && !mcValidLeaderboardWeights(out.leaderboardWeights)) {
                if (out === c) out = Object.assign({}, out);
                delete out.leaderboardWeights;
            }
            if (out && typeof out === 'object' && ('cefrLevel' in out)
                && !mcValidCefrLevel(out.cefrLevel)) {
                if (out === c) out = Object.assign({}, out);
                delete out.cefrLevel;
            }
            return out;
        }

        // The deliberation-time choices, five seconds apart, with the class's
        // value selected (30 when it has none). A stored value off that grid
        // still shows as itself instead of being misreported. defaultOnly
        // offers just that value and the default; the locked row passes 30,
        // so it shows the default alone.
        function mcDeliberationOptionsHtml(selected, defaultOnly) {
            const current = mcValidDeliberationSeconds(selected) ? selected : 30;
            const values = defaultOnly ? [30] : [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60];
            if (values.indexOf(current) === -1) {
                values.push(current);
                values.sort((a, b) => a - b);
            }
            return values.map(n => `<option value="${n}" ${n === current ? 'selected' : ''}>${n === 30
                ? hubT('hub.mc.settings.delibOptDefault', '{n} seconds (default)').replace('{n}', n)
                : hubT('hub.mc.settings.delibOpt', '{n} seconds').replace('{n}', n)}</option>`).join('');
        }

        // Whether the deliberation-time row is read-only for a class. It is
        // locked while a research condition is pinned: the 30-second window is
        // part of the running study's timed manipulation. Student devices
        // enforce it themselves: any device that carries a research arm runs
        // 30 seconds whatever the class stores
        // (DecisionSystem.resolveDiscussionWindowSeconds), so the locked row
        // shows 30. A value stored before the pin is kept, not applied, and
        // shows again once the pin is cleared. Every decision_made records the
        // window it ran under (discussionWindowSeconds).
        function mcDeliberationLocked(className) {
            return !!mcClassPinnedCondition(className);
        }

        // Leaderboard scoring: the weights the class's team leaderboard scores
        // with, stored per class as classes[i].leaderboardWeights, a preset id
        // of LeaderboardSystem.WEIGHT_PRESETS ('writing' | 'collaboration';
        // absent is the default, Standard). Every surface that scores the
        // class's teams follows it: the Leaderboard pane (mcLeaderboardPresetFor),
        // the dashboard's published standings (publishClassSnapshots) and a
        // student device (app.js _applyClassSettings). The ids are the ones
        // firestore.rules accepts.
        function mcValidLeaderboardWeights(id) {
            return id === 'default' || id === 'writing' || id === 'collaboration';
        }

        // The three scoring presets as the hub names them: a short name for
        // the select (a full list of weights does not fit its width), and the
        // weights in points of 100 for the row's help, matching the engine's
        // table.
        function mcLeaderboardPresets() {
            return [
                { v: 'default', name: hubT('hub.mc.settings.weights.default', 'Standard (default)'),
                  detail: hubT('hub.mc.settings.weights.defaultDetail', 'Standard: word count 35, turn balance 25, info sharing 25') },
                { v: 'writing', name: hubT('hub.mc.settings.weights.writing', 'Writing first'),
                  detail: hubT('hub.mc.settings.weights.writingDetail', 'Writing first: word count 45, turn balance 20, info sharing 20') },
                { v: 'collaboration', name: hubT('hub.mc.settings.weights.collaboration', 'Collaboration first'),
                  detail: hubT('hub.mc.settings.weights.collaborationDetail', 'Collaboration first: word count 25, turn balance 30, info sharing 30') }
            ];
        }

        // The scoring choices, the class's preset selected (Standard when it
        // has none). defaultOnly offers Standard alone, for the locked row.
        function mcLeaderboardWeightsOptionsHtml(selected, defaultOnly) {
            const current = (!defaultOnly && mcValidLeaderboardWeights(selected)) ? selected : 'default';
            return mcLeaderboardPresets().filter(p => !defaultOnly || p.v === 'default')
                .map(p => `<option value="${p.v}" ${p.v === current ? 'selected' : ''}>${p.name}</option>`).join('');
        }

        // Whether the Leaderboard scoring row is read-only for a class. It is
        // locked while a research condition is pinned: the leaderboard is part
        // of the study design, so the class's teams score with the study's
        // default weights. The engine enforces the same for every team that
        // carries a research arm, on every surface
        // (LeaderboardSystem._presetForSession), so the locked row shows
        // Standard. A preset stored before the pin is kept, not applied.
        function mcLeaderboardWeightsLocked(className) {
            return !!mcClassPinnedCondition(className);
        }

        // The preset the Leaderboard pane scores a class with: Standard when
        // no class is selected or the class is locked, else the class's own.
        function mcLeaderboardPresetFor(className) {
            if (!className || mcLeaderboardWeightsLocked(className)) return 'default';
            const cls = (getClasses() || []).find(c => c && c.name === className);
            return (cls && mcValidLeaderboardWeights(cls.leaderboardWeights)) ? cls.leaderboardWeights : 'default';
        }

        // CEFR level: the class's operative CEFR reference level, stored per
        // class as classes[i].cefrLevel ('A1' | 'A2' | 'B1' | 'B2'; absent is
        // B1, the default). It selects the class's variant of each scenario's
        // CEFR content model (scenarios-shared.js getCEFRVariant): the word
        // bank's vocabulary tier and which writing supports start shown. A
        // student device caches it (app.js _applyClassSettings) and every LA
        // session records it (cefrLevelPerSession). The ids are the ones
        // firestore.rules accepts.
        //
        // DECISION: the row is NOT locked while a research condition is
        // pinned, unlike Information, deliberation time and leaderboard
        // scoring. The level is a class property, applied the same way in
        // every arm (it is not one of the manipulated variables), and every
        // session logs the level it ran under.
        function mcValidCefrLevel(level) {
            return level === 'A1' || level === 'A2' || level === 'B1' || level === 'B2';
        }

        // The four levels as the hub names them.
        function mcCefrLevels() {
            return [
                { v: 'A1', name: hubT('hub.mc.settings.cefr.A1', 'A1 (beginner)') },
                { v: 'A2', name: hubT('hub.mc.settings.cefr.A2', 'A2 (elementary)') },
                { v: 'B1', name: hubT('hub.mc.settings.cefr.B1', 'B1 (intermediate, default)') },
                { v: 'B2', name: hubT('hub.mc.settings.cefr.B2', 'B2 (upper intermediate)') }
            ];
        }

        // The level choices, the class's level selected (B1 when it has none
        // or an unknown one).
        function mcCefrLevelOptionsHtml(selected) {
            const current = mcValidCefrLevel(selected) ? selected : 'B1';
            return mcCefrLevels()
                .map(l => `<option value="${l.v}" ${l.v === current ? 'selected' : ''}>${l.name}</option>`).join('');
        }

        // Information: the class's information distribution while no research
        // condition is assigned, stored as classes[i].infoMode ('role' |
        // 'shared'; absent is role-divided). A class setting, NOT a research
        // condition: student devices apply it only when they have no arm
        // (app.js _sharedInformation, scene-viewer.html visibilityCondition),
        // and the hub writes nothing but the class entry for it.
        function mcClassInfoShared(cls, pin) {
            if (pin) return /_SYMMETRIC$/.test(pin);
            return !!(cls && cls.infoMode === 'shared');
        }

        // Research mode: on when this browser has switched it on. The body
        // class is set before anything paints (top of <body>) and is the one
        // source of truth, so a hidden control can never supply a value: code
        // that would read a research control asks mcResearchModeOn() first.
        function mcResearchModeOn() {
            try { return document.body.classList.contains('mv-research-mode'); } catch (e) { return false; }
        }
        function mcSetResearchMode(on) {
            try {
                if (on) localStorage.setItem('mvet-research-mode', '1');
                else localStorage.removeItem('mvet-research-mode');
            } catch (e) { /* storage unavailable: this page only */ }
            document.body.classList.toggle('mv-research-mode', !!on);
            // The same switch sits in a class's Settings and in Help.
            ['mc-research-mode-toggle', 'help-research-mode-toggle'].forEach((id) => {
                const box = document.getElementById(id);
                if (box) box.checked = !!on;
            });
            // The dashboards open inside the hub (same origin) read the key
            // only when they load: an open one is switched here too, or it
            // kept hiding (or showing) the research exports until a reload.
            document.querySelectorAll('iframe').forEach((f) => {
                try {
                    const b = f.contentDocument && f.contentDocument.body;
                    if (b) b.classList.toggle('mv-research-mode', !!on);
                } catch (e) { /* another origin: not ours to switch */ }
            });
            // Data Collection is research mode only: an open one goes back to
            // the LA Dashboard instead of staying on screen.
            if (!on) {
                const dataBtn = document.querySelector('#analytics-hub [data-ah-tab="data"]');
                if (dataBtn && dataBtn.classList.contains('active') && typeof ahSwitchSubtab === 'function') {
                    try { ahSwitchSubtab('analytics'); } catch (e) { /* non-fatal */ }
                }
            }
        }
        window.mcResearchModeOn = mcResearchModeOn;
        window.mcSetResearchMode = mcSetResearchMode;

        // Research mode on by itself for a teacher with a class in a research
        // arm: the study controls show from
        // the first page load on any browser, without the switch. Display
        // only. Called when the class pins arrive (sign-in hydration and the
        // live listener); the stored key then paints the next load at once.
        // Everybody else keeps the switch.
        function mcResearchModeForArmedClasses() {
            try {
                const pins = (typeof getConditionAssignments === 'function') ? (getConditionAssignments() || {}) : {};
                const armed = Object.keys(pins).some((k) => pins[k] && CONDITION_LABELS[pins[k].condition]);
                if (armed && !mcResearchModeOn()) mcSetResearchMode(true);
                return armed;
            } catch (e) { return false; }
        }
        window.mcResearchModeForArmedClasses = mcResearchModeForArmedClasses;
        // The sign-in hydration can finish before the rest of the page has
        // run: the pins can arrive before this script has defined the check,
        // so the call from the pins listener would find nothing to call and
        // research mode would stay off. Check again once
        // the page has run (CONDITION_LABELS below exists by then); whichever
        // comes second switches it on.
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => { mcResearchModeForArmedClasses(); });
        } else {
            setTimeout(() => { mcResearchModeForArmedClasses(); }, 0);
        }

        function mcRenderSettingsSubtab() {
            const pane = document.getElementById('mc-sub-settings');
            if (!pane) return;

            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) {
                pane.innerHTML = `
                    <div style="padding: 40px 20px; text-align: center; color: var(--text-light);">
                        <p style="font-style: italic;">${hubT('hub.mc.settings.pickClass', 'Pick a class on the left to edit its settings.')}</p>
                    </div>
                `;
                return;
            }

            const classes = getClasses() || [];
            const cls = classes.find(c => c.name === selected);
            const currentWeek = cls && Number.isInteger(cls.week) ? cls.week : 1;

            let currentCondition = null;
            try {
                const assignments = getConditionAssignments();
                if (assignments && assignments[selected]) {
                    currentCondition = assignments[selected].condition || null;
                }
            } catch (e) { /* ignore */ }

            // Quote-escaped too: the name lands in the rename input's value="…"
            // attribute, where a bare quote ended the value early. Left inline,
            // not MV.html.escape: it writes a missing name as "null".
            const safeSelected = String(selected)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');

            // Week 0 = the Ministry of Augmentation training session. With the
            // pointer at 0 only the practice scenario is unlocked, so the
            // onboarding week can't leak real Week 1 content early.
            const weekOptions = [0, 1, 2, 3, 4, 5, 6].map(w =>
                `<option value="${w}" ${w === currentWeek ? 'selected' : ''}>${w === 0
                    ? hubT('hub.mc.cls.week0', 'Training')
                    : hubT('hub.mc.cls.weekN', 'Week {n}').replace('{n}', w)}</option>`
            ).join('');

            // The sandbox follows the week pointer exactly like a real class
            // (there is no all-unlock, so testing is a
            // faithful replica); the pointer also decides which scenario a
            // one-click live session starts with (see weekHelp below).
            // The Default Class is a real, ready-to-use testing class — it
            // behaves like any teacher's class (no onboarding guide), so the
            // dev can spin up demos quickly. Its only sandbox-specific touches
            // are the helper wording and the Reset (vs Delete) below.
            const isSandboxSettings = !!(cls && cls.isDefault === true && cls.name === 'Default Class');

            // Locked, the row shows what the class's students get: the
            // study's 30 seconds, whatever was stored before the pin.
            const delibLocked = mcDeliberationLocked(selected);
            const deliberationOptions = delibLocked
                ? mcDeliberationOptionsHtml(30, true)
                : mcDeliberationOptionsHtml(cls ? cls.deliberationSeconds : null, false);
            // The same for Leaderboard scoring: locked, it shows Standard,
            // what the class's teams are scored with.
            const weightsLocked = mcLeaderboardWeightsLocked(selected);
            const weightsOptions = weightsLocked
                ? mcLeaderboardWeightsOptionsHtml('default', true)
                : mcLeaderboardWeightsOptionsHtml(cls ? cls.leaderboardWeights : null, false);
            // CEFR level: never locked, a research pin included (see
            // mcValidCefrLevel for why).
            const cefrOptions = mcCefrLevelOptionsHtml(cls ? cls.cefrLevel : null);

            // A pinned research arm decides what students see, so the
            // Information row then shows what that arm gives and is read-only.
            const infoPin = mcClassPinnedCondition(selected);
            const infoLocked = !!infoPin;
            const infoShared = mcClassInfoShared(cls, infoPin);
            // Unpinned, but teams already stamped with an arm (the Teams-tab
            // picker, or a pin since cleared, which leaves teams in their
            // arm): their students follow the arm, not the Information or
            // the deliberation setting.
            let teamsArmed = false;
            if (!infoLocked) {
                try {
                    const _sid = (window.AppState && AppState.getClassSpecId)
                        ? AppState.getClassSpecId(selected) : null;
                    const _teams = (window.TeamManager && _sid) ? (TeamManager.getAllTeams(_sid) || []) : [];
                    teamsArmed = _teams.some(t => t && t.condition);
                } catch (e) { teamsArmed = false; }
            }
            // In the ordinary view the research condition row is hidden, so a
            // note may not point at it: a fixed row says why in plain words,
            // and research mode shows the study's own note.
            const studyNote = (researchText) => '<span class="mv-ordinary-only">' + hubT('hub.mc.settings.fixedByStudy', 'Fixed because the class is part of a research study. Research mode shows the study settings.') + '</span>'
                + '<span class="mv-research-only">' + researchText + '</span>';
            const armedNote = (researchText) => ' <span class="mv-ordinary-only">' + hubT('hub.mc.settings.teamsInStudy', 'Some teams in the class are part of a research study, which decides the setting for their students.') + '</span>'
                + '<span class="mv-research-only">' + researchText + '</span>';
            const infoHelp = infoLocked
                ? studyNote(hubT('hub.mc.settings.infoHelpLocked', 'Set by the research condition above. Clear the research condition to change it here.'))
                : hubT('hub.mc.settings.infoHelp', 'Role-divided: each role sees its own briefing and scene hotspots. Shared: every student sees the whole scenario.')
                    + (teamsArmed
                        ? armedNote(hubT('hub.mc.settings.infoTeamsArmed', 'Some teams in the class already carry a research arm, and it decides what their students see.'))
                        : '');
            const delibHelp = delibLocked
                ? studyNote(hubT('hub.mc.settings.delibHelpLocked', "Set by the research condition above: while it is assigned, students use the study's 30 seconds, because the discussion window is part of the study design. Clear the research condition to change it here."))
                : hubT('hub.mc.settings.delibHelp', 'How long a team discusses before it can submit a group decision. It ends early once every teammate has suggested an answer.')
                    + (teamsArmed
                        ? armedNote(hubT('hub.mc.settings.delibTeamsArmed', "Some teams in the class already carry a research arm, so their students keep the study's 30 seconds."))
                        : '');
            // Unlocked, the help lists each preset's weights, one per line.
            const weightsHelp = weightsLocked
                ? studyNote(hubT('hub.mc.settings.weightsHelpLocked', "Set by the research condition above: while it is assigned, teams are scored with the study's standard weights, because the leaderboard is part of the study design. Clear the research condition to change it here."))
                : hubT('hub.mc.settings.weightsHelp', 'How the team leaderboard weighs its three scored metrics, in points out of 100:')
                    + mcLeaderboardPresets().map(p => `<span style="display: block;">${p.detail}</span>`).join('')
                    + hubT('hub.mc.settings.weightsHelpBonus', 'Every option adds the same +15 for consensus. Students see the weights on their Performance Breakdown.')
                    + (teamsArmed
                        ? armedNote(hubT('hub.mc.settings.weightsTeamsArmed', 'Some teams in the class already carry a research arm, so they are scored with the standard weights.'))
                        : '');

            // Compact condition picker (was five stacked radio rows). A class
            // has ONE condition that all its teams inherit, so a single select
            // is both lighter and truer to the model.
            // Only the AR arms are assignable in the app: paper classes never
            // touch the platform (kits + paper survey page carry that whole
            // workflow), so offering PAPER_* here only invited registering
            // students who could never use it. A legacy PAPER_* class keeps
            // its stored value — shown as a read-only option so the select
            // doesn't silently misreport it.
            // All four study arms are assignable: paper classes need a real
            // condition too so their students carry PAPER_* (which drives the
            // student-app paper notice + the hub's paper progress log), and so
            // their psychometrics/paper measures are tagged with the arm.
            const condItems = [
                { v: 'AR_ASYMMETRIC',    k: 'hub.mc.settings.cond.arAsym',    d: 'AR + Asymmetric' },
                { v: 'AR_SYMMETRIC',     k: 'hub.mc.settings.cond.arSym',     d: 'AR + Symmetric' },
                { v: 'PAPER_ASYMMETRIC', k: 'hub.mc.settings.cond.paperAsym', d: 'Paper + Asymmetric' },
                { v: 'PAPER_SYMMETRIC',  k: 'hub.mc.settings.cond.paperSym',  d: 'Paper + Symmetric' }
            ];
            const condOptions = `<option value="" ${!currentCondition ? 'selected' : ''}>${hubT('hub.mc.settings.cond.notAssigned', 'Not assigned')}</option>`
                + condItems.map(c => `<option value="${c.v}" ${currentCondition === c.v ? 'selected' : ''}>${hubT(c.k, c.d)}</option>`).join('');

            // One settings row: label + short helper on the left, control on
            // the right (wraps on narrow screens). Keeps the tab calm and
            // scannable instead of a stack of heavy cards.
            const row = (title, help, control, statusId) => `
                <div class="mc-set-row" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; padding: 16px;">
                    <div style="flex: 1 1 230px; min-width: 0;">
                        <div style="font-weight: 600; font-size: 0.92rem; color: var(--text);">${title}</div>
                        ${help ? `<div class="mc-set-help" style="font-size: 0.8rem; color: var(--text-light); margin-top: 2px; line-height: 1.4;">${help}</div>` : ''}
                        ${statusId ? `<div id="${statusId}" style="font-size: 0.8rem; color: var(--text-light); margin-top: 4px; min-height: 1em;"></div>` : ''}
                    </div>
                    <div class="mc-set-ctl" style="flex: 0 0 210px; width: 210px; max-width: 100%;">${control}</div>
                </div>`;
            const divider = `<div style="height: 1px; background: #EEF1F4;"></div>`;
            // Fixed-width control column (210px above) so the condition / week /
            // class-name boxes all share the same right edge.
            const selectStyle = 'width: 100%; padding: 8px 12px; border: 1px solid #D0D7DE; border-radius: 8px; font-size: 0.9rem; background: #fff;';

            const conditionHelp = isSandboxSettings
                ? hubT('hub.mc.settings.condHelpSandbox', 'All teams in the testing class share the same condition.')
                : hubT('hub.mc.settings.condHelp', 'All teams in the class share the same condition.');
            const weekHelp = isSandboxSettings
                ? hubT('hub.mc.settings.weekHelpSandbox', 'Sets which week a one-click live session opens with (the sandbox unlocks every week for students).')
                : hubT('hub.mc.settings.weekHelp', 'Which curriculum week students can access right now.');

            // Sandbox: just the Reset button, bottom-left — no heading or
            // blurb (the button label says what it does).
            const dangerZone = isSandboxSettings ? `
                    <div>
                        <button type="button" class="btn btn-outline" style="padding: 8px 14px; font-size: 0.85rem;" data-on-click="mcV2ResetDefaultClass()"><span class="micon micon-rotate-cw" aria-hidden="true"></span> ${hubT('hub.mc.cls.resetSandbox', 'Reset sandbox')}</button>
                        <div id="mc-settings-delete-status" style="font-size: 0.8rem; color: var(--text-light); margin-top: 6px; min-height: 1em;"></div>
                    </div>` : `
                    <section style="border: 1px solid #F3D2CE; border-radius: 12px; background: #FCF6F5; overflow: hidden;">
                        ${row(
                            `<span style="color: #96201A;">${hubT('hub.mc.settings.deleteHdr', 'Delete Class')}</span>`,
                            `<span style="color: #B0564E;"><span class="mv-ordinary-only">${hubT('hub.mc.settings.deleteHelpPlain', 'Remove the class from your list. The work your students have saved is not deleted.')}</span><span class="mv-research-only">${hubT('hub.mc.settings.deleteHelp', 'Remove the class from your list. Research data in Firebase is not affected.')}</span></span>`,
                            `<button type="button" class="btn btn-outline" style="padding: 8px 14px; font-size: 0.85rem; border-color: #C22D23; color: #C22D23;" data-on-click="mcSettingsDeleteClass()">${hubT('hub.mc.settings.deleteBtn', 'Delete the class')}</button>`,
                            'mc-settings-delete-status'
                        )}
                    </section>`;

            pane.innerHTML = `
                <div style="display: flex; flex-direction: column; gap: 18px; max-width: 620px;">
                    <section style="background: white; border: 1px solid #E1E7ED; border-radius: 12px; overflow: hidden;">
                        <div class="mv-research-only">
                        ${row(
                            hubT('hub.mc.settings.condHdr', 'Research condition'),
                            conditionHelp,
                            `<select data-on-change="mcSettingsAssignCondition(this.value)" id="mc-settings-condition" aria-label="${hubT('hub.mc.settings.condHdr', 'Research condition')}" style="${selectStyle}">${condOptions}</select>`,
                            'mc-settings-condition-status'
                        )}
                        ${divider}
                        </div>
                        ${row(
                            hubT('hub.mc.settings.weekHdr', 'Curriculum week'),
                            weekHelp,
                            `<select id="mc-settings-week" aria-label="${hubT('hub.mc.settings.weekHdr', 'Curriculum week')}" data-on-change="mcSettingsUpdateWeek(this.value)" style="${selectStyle}">${weekOptions}</select>`,
                            'mc-settings-week-status'
                        )}
                        ${divider}
                        ${row(
                            hubT('hub.mc.settings.cefrHdr', 'English level (CEFR)'),
                            `<span class="mv-ordinary-only">${hubT('hub.mc.settings.cefrHelpPlain', "The class's level of English. It decides which words the writing word bank offers and which writing supports open first: A1 and A2 start with the most help, B2 with the least. Students can still turn each support on or off. Every session records it.")}</span><span class="mv-research-only">${hubT('hub.mc.settings.cefrHelp', "The class's level of English. It decides which words the writing word bank offers and which writing supports open first: A1 and A2 start with the most help, B2 with the least. Students can still turn each support on or off. The level works the same way under every research condition, and every session records it.")}</span>`,
                            `<select id="mc-settings-cefr" aria-label="${hubT('hub.mc.settings.cefrHdr', 'English level (CEFR)')}" data-on-change="mcSettingsUpdateCefrLevel(this.value)" style="${selectStyle}">${cefrOptions}</select>`,
                            'mc-settings-cefr-status'
                        )}
                        ${divider}
                        ${row(
                            hubT('hub.mc.settings.infoHdr', 'Information'),
                            infoHelp,
                            `<select id="mc-settings-info" aria-label="${hubT('hub.mc.settings.infoHdr', 'Information')}" data-on-change="mcSettingsUpdateInfoMode(this.value)" ${infoLocked ? 'disabled' : ''} style="${selectStyle}">
                                <option value="role" ${!infoShared ? 'selected' : ''}>${hubT('hub.mc.settings.info.role', 'Role-divided information')}</option>
                                <option value="shared" ${infoShared ? 'selected' : ''}>${hubT('hub.mc.settings.info.shared', 'Shared information')}</option>
                            </select>`,
                            'mc-settings-info-status'
                        )}
                        ${divider}
                        ${row(
                            hubT('hub.mc.settings.delibHdr', 'Discussion time before a team decision'),
                            delibHelp,
                            `<select id="mc-settings-deliberation" aria-label="${hubT('hub.mc.settings.delibHdr', 'Discussion time before a team decision')}" data-on-change="mcSettingsUpdateDeliberation(this.value)" ${delibLocked ? 'disabled' : ''} style="${selectStyle}">${deliberationOptions}</select>`,
                            'mc-settings-deliberation-status'
                        )}
                        ${divider}
                        ${row(
                            hubT('hub.mc.settings.weightsHdr', 'Leaderboard scoring'),
                            weightsHelp,
                            `<select id="mc-settings-weights" aria-label="${hubT('hub.mc.settings.weightsHdr', 'Leaderboard scoring')}" data-on-change="mcSettingsUpdateWeights(this.value)" ${weightsLocked ? 'disabled' : ''} style="${selectStyle}">${weightsOptions}</select>`,
                            'mc-settings-weights-status'
                        )}
                        ${divider}
                        ${row(
                            hubT('hub.mc.settings.renameHdr', 'Class name'),
                            '<span class="mv-ordinary-only">' + hubT('hub.mc.settings.renameHelpPlain', 'Rename the class.') + '</span>'
                                + '<span class="mv-research-only">' + hubT('hub.mc.settings.renameHelp', 'Rename the class. Its research ID and condition are preserved.') + '</span>',
                            `<input type="text" id="mc-settings-rename-input" value="${safeSelected}" aria-label="${hubT('hub.mc.settings.renameHdr', 'Class name')}" style="width: 100%; padding: 8px 12px; border: 1px solid #D0D7DE; border-radius: 8px; font-size: 0.9rem;" data-on-keydown="if (event.key === 'Enter') mcSettingsRenameClass();" /><div style="text-align: right; margin-top: 8px;"><button type="button" class="btn btn-primary" style="padding: 8px 18px; font-size: 0.85rem;" data-on-click="mcSettingsRenameClass()">${hubT('hub.mc.settings.save', 'Save')}</button></div>`,
                            'mc-settings-rename-status'
                        )}
                    </section>

                    ${dangerZone}

                    <section style="border: 1px solid #E1E7ED; border-radius: 12px; background: #fff; padding: 14px 16px;">
                        <label style="display: flex; gap: 10px; align-items: flex-start; cursor: pointer;">
                            <input type="checkbox" id="mc-research-mode-toggle" aria-describedby="mc-research-mode-help" ${(typeof mcResearchModeOn === 'function' && mcResearchModeOn()) ? 'checked' : ''} data-on-change="mcSetResearchMode(this.checked)" style="margin-top: 3px; width: 16px; height: 16px; flex: none;">
                            <span style="font-weight: 600; font-size: 0.92rem;">${hubT('hub.mc.research.title', 'Research mode')}</span>
                        </label>
                        <span id="mc-research-mode-help" style="display: block; font-size: 0.8rem; color: var(--text-light); margin: 2px 0 0 26px; line-height: 1.4;">${hubT('hub.mc.research.help', 'Shows the study controls: research condition, research ID, condition labels, the research exports and the data collection inventory. For the MARS-VET research team. Students see no difference. It is on by itself when one of your classes has a research condition; otherwise the setting is kept in your browser only.')}</span>
                    </section>
                </div>
            `;
        }

        function mcSettingsShowStatus(elId, msg, type) {
            const el = document.getElementById(elId);
            if (!el) return;
            el.textContent = msg;
            el.style.color = type === 'success' ? '#1F7A4D' :
                             type === 'error' ? '#C22D23' :
                             type === 'warning' ? '#A05F12' : 'var(--text-light)';
            if (type === 'success' || type === 'error') {
                setTimeout(() => { if (el) el.textContent = ''; }, 3000);
            }
        }

        async function mcSettingsUpdateWeek(weekVal) {
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) return;

            // Week 0 is valid: the Ministry of Augmentation training session
            // runs with the pointer at 0, unlocking only the practice scenario.
            const week = parseInt(weekVal, 10);
            if (!Number.isInteger(week) || week < 0 || week > 6) {
                mcSettingsShowStatus('mc-settings-week-status', hubT('hub.mc.settings.invalidWeek', 'Invalid week'), 'error');
                return;
            }

            // Changing the week mid-lesson reaches every live student device
            // within seconds (they follow teacherClasses in real time) and
            // re-keys the role rotation for the running class. The devices
            // now defer that until their run ends, but the change is still a
            // curriculum switch under a class that is mid-task — make it a
            // decision, not a side effect of prepping next week early.
            if (currentSession && currentSession.className === selected &&
                currentSession.state === SESSION_STATES.ACTIVE) {
                const ok = await mvConfirm(hubT('hub.mc.settings.weekLiveConfirm',
                    'The class has a LIVE session running. Changing the curriculum week now changes what students see as soon as their current run ends. Change it anyway?'),
                    { title: hubT('hub.mc.settings.weekLiveTitle', 'Change week during a live session?'),
                      okText: hubT('hub.mc.settings.weekLiveOk', 'Change week'),
                      cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true });
                if (!ok) {
                    // Reset the select to the saved value so the UI does not
                    // show a week that was never applied.
                    try { mcRenderSettingsSubtab(); } catch (_) {}
                    mcSettingsShowStatus('mc-settings-week-status',
                        hubT('hub.mc.settings.weekKept', 'Week unchanged.'), 'info');
                    return;
                }
            }

            const classes = getClasses() || [];
            const idx = classes.findIndex(c => c.name === selected);
            if (idx === -1) {
                mcSettingsShowStatus('mc-settings-week-status', hubT('hub.mc.settings.classNotFound', 'Class not found'), 'error');
                return;
            }

            classes[idx].week = week;
            const saved = await saveClasses(classes, classes[idx]);

            // Refresh the My Classes sidebar so the W# chip updates, and
            // the detail header so its "Week N" label updates.
            mcRenderClassList();
            mcRenderDetailHeader();

            if (saved) mcSettingsShowStatus('mc-settings-week-status', hubT('hub.mc.settings.setToWeekN', 'Set to Week {n}').replace('{n}', week), 'success');
        }

        // Save the class's deliberation time. No live-session confirm, unlike
        // the week: a student device picks the value up the next time it opens
        // the AR scene, and a decision already open keeps the window it
        // started with, so nothing changes under a team mid-decision.
        async function mcSettingsUpdateDeliberation(value) {
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) return;

            // Locked by a research condition (a pin arrived after the row was
            // drawn): its students run the study's 30 seconds whatever is
            // stored, so refuse every change and snap the row back to show it.
            if (mcDeliberationLocked(selected)) {
                try { mcRenderSettingsSubtab(); } catch (_) {}
                return;
            }
            const secs = parseInt(value, 10);
            if (!mcValidDeliberationSeconds(secs)) {
                mcSettingsShowStatus('mc-settings-deliberation-status', hubT('hub.mc.settings.delibInvalid', 'Invalid discussion time'), 'error');
                return;
            }

            const classes = getClasses() || [];
            const idx = classes.findIndex(c => c.name === selected);
            if (idx === -1) {
                mcSettingsShowStatus('mc-settings-deliberation-status', hubT('hub.mc.settings.classNotFound', 'Class not found'), 'error');
                return;
            }

            classes[idx].deliberationSeconds = secs;
            if (!await saveClasses(classes, classes[idx])) return;

            mcSettingsShowStatus('mc-settings-deliberation-status', hubT('hub.mc.settings.delibSet', 'Set to {n} seconds').replace('{n}', secs), 'success');
        }

        // Save the class's Leaderboard scoring preset. It writes the class
        // entry and nothing else: no research pin, no team restamp, no
        // research event, no stored arm (no settings change except a research
        // arm is logged in the hub). Standard removes the field, so the class
        // record is again exactly that of a class that never touched the
        // setting. The Leaderboard pane scores with it the next time it opens;
        // students' standings follow on the dashboard's next publish.
        async function mcSettingsUpdateWeights(value) {
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) return;

            // Locked by a research condition (a pin arrived after the row was
            // drawn): its teams score with the default whatever is stored, so
            // refuse every change and snap the row back to show it.
            if (mcLeaderboardWeightsLocked(selected)) {
                try { mcRenderSettingsSubtab(); } catch (_) {}
                return;
            }
            if (!mcValidLeaderboardWeights(value)) {
                mcSettingsShowStatus('mc-settings-weights-status', hubT('hub.mc.settings.weightsInvalid', 'Invalid leaderboard scoring'), 'error');
                return;
            }

            const classes = getClasses() || [];
            const idx = classes.findIndex(c => c.name === selected);
            if (idx === -1) {
                mcSettingsShowStatus('mc-settings-weights-status', hubT('hub.mc.settings.classNotFound', 'Class not found'), 'error');
                return;
            }

            if (value === 'default') delete classes[idx].leaderboardWeights;
            else classes[idx].leaderboardWeights = value;
            if (!await saveClasses(classes, classes[idx])) return;

            const done = value === 'writing'
                ? hubT('hub.mc.settings.weightsSetWriting', 'Set to Writing first')
                : value === 'collaboration'
                    ? hubT('hub.mc.settings.weightsSetCollaboration', 'Set to Collaboration first')
                    : hubT('hub.mc.settings.weightsSetDefault', 'Set to Standard');
            mcSettingsShowStatus('mc-settings-weights-status', done, 'success');
        }

        // Save the class's CEFR level. It writes the class entry and nothing
        // else: no research pin, no team restamp, no research event, no stored
        // arm. B1, the default, removes the field, so the record is again
        // exactly that of a class that never touched the setting. Not refused
        // under a research pin (see mcValidCefrLevel). A student device picks
        // the level up through teacherClasses and applies it the next time the
        // writing screen opens; each session records the level it started
        // with, and each writing-support event the level it ran under.
        async function mcSettingsUpdateCefrLevel(value) {
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) return;
            if (!mcValidCefrLevel(value)) {
                mcSettingsShowStatus('mc-settings-cefr-status', hubT('hub.mc.settings.cefrInvalid', 'Invalid English level'), 'error');
                return;
            }

            const classes = getClasses() || [];
            const idx = classes.findIndex(c => c.name === selected);
            if (idx === -1) {
                mcSettingsShowStatus('mc-settings-cefr-status', hubT('hub.mc.settings.classNotFound', 'Class not found'), 'error');
                return;
            }

            if (value === 'B1') delete classes[idx].cefrLevel;
            else classes[idx].cefrLevel = value;
            if (!await saveClasses(classes, classes[idx])) return;

            mcSettingsShowStatus('mc-settings-cefr-status',
                hubT('hub.mc.settings.cefrSet', 'Set to {level}').replace('{level}', value), 'success');
        }

        // Save the class's Information setting. It writes the class entry and
        // nothing else: no condition pin (saveConditionAssignments), no team
        // restamp (setClassCondition), no research event, no stored arm. That
        // keeps it out of the research apparatus entirely, and is why the row
        // is read-only while a research condition is pinned. No settings
        // change except a research arm is logged anywhere in the hub, so the
        // Information change is not either.
        async function mcSettingsUpdateInfoMode(value) {
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) return;
            if (value !== 'role' && value !== 'shared') {
                mcSettingsShowStatus('mc-settings-info-status', hubT('hub.mc.settings.infoInvalid', 'Invalid information setting'), 'error');
                return;
            }
            if (mcClassPinnedCondition(selected)) {
                // A pin arrived after the row was drawn: snap back and say why.
                try { mcRenderSettingsSubtab(); } catch (_) {}
                mcSettingsShowStatus('mc-settings-info-status',
                    (typeof mcResearchModeOn === 'function' && mcResearchModeOn())
                        ? hubT('hub.mc.settings.infoLocked', 'Set by the research condition.')
                        : hubT('hub.mc.settings.infoLockedPlain', 'Fixed because the class is part of a research study.'), 'info');
                return;
            }

            const classes = getClasses() || [];
            const idx = classes.findIndex(c => c.name === selected);
            if (idx === -1) {
                mcSettingsShowStatus('mc-settings-info-status', hubT('hub.mc.settings.classNotFound', 'Class not found'), 'error');
                return;
            }

            classes[idx].infoMode = value;
            if (!await saveClasses(classes, classes[idx])) return;

            mcSettingsShowStatus('mc-settings-info-status', value === 'shared'
                ? hubT('hub.mc.settings.infoSetShared', 'Set to Shared information')
                : hubT('hub.mc.settings.infoSetRole', 'Set to Role-divided information'), 'success');
        }

        // The four research conditions of the 2×2 design (medium × symmetry).
        // PAPER_* teams use printed station cards (no app); AR_* teams use the
        // app. Used to validate + label condition assignments everywhere.
        const CONDITION_LABELS = {
            AR_ASYMMETRIC: 'AR + Asymmetric',
            AR_SYMMETRIC: 'AR + Symmetric',
            PAPER_ASYMMETRIC: 'Paper + Asymmetric',
            PAPER_SYMMETRIC: 'Paper + Symmetric'
        };

        // Active-language label for a research condition — keeps the Class
        // screen badge and the Settings status message in sync with the
        // radio options (all four resolve through the same i18n keys).
        const CONDITION_LABEL_KEYS = {
            AR_ASYMMETRIC: 'hub.mc.settings.cond.arAsym',
            AR_SYMMETRIC: 'hub.mc.settings.cond.arSym',
            PAPER_ASYMMETRIC: 'hub.mc.settings.cond.paperAsym',
            PAPER_SYMMETRIC: 'hub.mc.settings.cond.paperSym'
        };
        function mcConditionLabel(code) {
            return CONDITION_LABEL_KEYS[code]
                ? hubT(CONDITION_LABEL_KEYS[code], CONDITION_LABELS[code])
                : null;
        }

        // async because the CLEAR branch confirms, exactly like the week
        // handler next door. The onchange call site does not await it, which is
        // fine — both branches finish by repainting the sub-tab themselves.
        async function mcSettingsAssignCondition(conditionValue) {
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) return;

            let assignments = {};
            try { assignments = getConditionAssignments() || {}; } catch (e) { assignments = {}; }

            if (CONDITION_LABELS[conditionValue]) {
                // Assigning a new research arm must not run on a bare
                // onchange, since BOTH neighbours confirm for less: the week
                // handler above confirms during a live session, and the CLEAR
                // branch below confirms when teams are already stamped — and
                // clearing does not even move anyone. Assigning does: the pin
                // is saved, setClassCondition restamps every team doc and
                // pushes it to Firestore, and each live student device applies
                // it within seconds through _initConditionWatch, with no
                // defer-until-run-end. An AR->PAPER mis-tap covers every
                // screen in the class with the paper notice and routes them
                // off the AR shell mid-lesson. One arrow-key on a focused
                // select would do that, so the confirmation says how many
                // teams move.
                //
                // A FIRST assignment on a class with nothing stamped and no
                // live session is the ordinary setup path and stays silent —
                // the guard is for a CHANGE, which is what re-allocates
                // students between cells of the 2x2.
                const _prevPin = (assignments[selected] || {}).condition || null;
                const _liveHere = !!(currentSession && currentSession.className === selected &&
                    currentSession.state === SESSION_STATES.ACTIVE);
                let _movers = [];
                try {
                    const _sid = (window.AppState && AppState.getClassSpecId)
                        ? AppState.getClassSpecId(selected) : null;
                    const _all = (window.TeamManager && _sid)
                        ? (TeamManager.getAllTeams(_sid) || []) : [];
                    _movers = _all.filter(t => t && t.condition && t.condition !== conditionValue);
                } catch (e) { _movers = []; }

                if ((_prevPin && _prevPin !== conditionValue) || _movers.length || _liveHere) {
                    const _to = mcConditionLabel(conditionValue) || CONDITION_LABELS[conditionValue];
                    let _msg = hubT('hub.mc.settings.condChangeConfirm',
                        'The class will move to {to}. {n} team(s) already in another arm will be restamped, and their students switch as soon as their device syncs.')
                        .replace('{to}', _to)
                        .replace('{n}', _movers.length);
                    if (_liveHere) {
                        _msg += ' ' + hubT('hub.mc.settings.condChangeLive',
                            'A session is LIVE on the class right now.');
                    }
                    const ok = await mvConfirm(_msg, {
                        title: hubT('hub.mc.settings.condChangeTitle', 'Change the class’s research arm?'),
                        okText: hubT('hub.mc.settings.condChangeOk', 'Change the arm'),
                        cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true });
                    if (!ok) {
                        // Reset the select to the saved value so the UI does
                        // not show an arm that was never applied — the same
                        // repaint the week handler and the clear branch do.
                        try { mcRenderSettingsSubtab(); } catch (_) {}
                        mcSettingsShowStatus('mc-settings-condition-status',
                            hubT('hub.mc.settings.condKept', 'Condition unchanged.'), 'info');
                        return;
                    }
                }

                assignments[selected] = {
                    condition: conditionValue,
                    assignedAt: new Date().toISOString(),
                    assignedBy: (window.currentTeacher && window.currentTeacher.email) || 'unknown'
                };
                saveConditionAssignments(assignments, [selected]);

                // Propagate to the class's teams. The student app reads
                // team.condition FIRST, so without the propagation the change never reaches
                // students — and the sandbox "Test Team (MARS-1234)", hardcoded
                // AR_ASYMMETRIC at seed, stayed asymmetric no matter what was
                // picked here. Now flipping to AR_SYMMETRIC (or any condition)
                // actually switches the team card badge and the experience.
                try {
                    if (window.TeamManager && typeof TeamManager.setClassCondition === 'function') {
                        // Surface a failed cloud sync: the cloud team docs are
                        // what students read, so "Assigned" with a dead sync
                        // would be a lie that sends students the OLD arm.
                        const _warnCondSync = (res) => {
                            if (!res || !res.synced) return;
                            res.synced.then((ok) => {
                                if (ok) return;
                                mcSettingsShowStatus('mc-settings-condition-status',
                                    hubT('hub.mc.settings.condSyncFailed',
                                        'Saved, but syncing to some teams failed — students may still get the old condition. Check your connection and reopen the Teams tab to retry.'),
                                    'error');
                            });
                        };
                        const res = TeamManager.setClassCondition(selected, conditionValue);
                        _warnCondSync(res);
                        // If the Teams tab is the visible one, re-render so the
                        // condition badge on the cards updates immediately.
                        if (res.changed > 0 && typeof mcActiveSubtab !== 'undefined' && mcActiveSubtab === 'teams'
                            && typeof mcRenderActiveSubtab === 'function') {
                            try { mcRenderActiveSubtab(); } catch (e) {}
                        }
                        // The walk above only sees teams already in the LOCAL
                        // cache. If the class hasn't hydrated on the local device
                        // yet (teacher went straight to Settings), the cloud
                        // team docs — the ones the student app actually reads —
                        // would keep the old arm. Hydrate, then restamp.
                        const _condSpecId = (window.AppState && AppState.getClassSpecId)
                            ? AppState.getClassSpecId(selected) : null;
                        if (_condSpecId && typeof TeamManager.refreshClassTeamsFromCloud === 'function') {
                            TeamManager.refreshClassTeamsFromCloud(_condSpecId).then(() => {
                                const res2 = TeamManager.setClassCondition(selected, conditionValue);
                                _warnCondSync(res2);
                                if (res2.changed > 0 && typeof mcActiveSubtab !== 'undefined' && mcActiveSubtab === 'teams'
                                    && typeof mcRenderActiveSubtab === 'function') {
                                    try { mcRenderActiveSubtab(); } catch (e) {}
                                }
                            }).catch(() => { /* offline — the Teams-paint reconcile catches up */ });
                        }
                    }
                } catch (e) { /* best effort */ }

                // Log the assignment to Firebase events for research analytics.
                if (typeof db !== 'undefined' && db) {
                    try {
                        db.collection('events').add({
                            eventType: 'condition_assigned',
                            className: selected,
                            condition: conditionValue,
                            // The uid, never the email: events are what the
                            // research exports dump, and the export scrubber
                            // does not know the assignedBy field.
                            assignedBy: (window.currentTeacher && window.currentTeacher.uid) || 'unknown',
                            // Ownership stamp — without it the event would be
                            // admin-only under the teacher-scoped read rules,
                            // invisible even to the teacher who assigned it.
                            teacherUid: (window.currentTeacher && window.currentTeacher.uid) || null,
                            // The writer, which the events rule requires.
                            userId: (window.currentTeacher && window.currentTeacher.uid) || null,
                            timestamp: firebase.firestore.FieldValue.serverTimestamp()
                        }).catch(err => console.error('Error logging condition assignment:', err));
                    } catch (e) { /* ignore */ }
                }

                // Repaint first: the Information and deliberation rows lock
                // while a pin exists, and the status line lives in the pane.
                try { mcRenderSettingsSubtab(); } catch (_) {}
                mcSettingsShowStatus('mc-settings-condition-status', hubT('hub.mc.settings.assignedTo', 'Assigned to {cond}').replace('{cond}', mcConditionLabel(conditionValue) || CONDITION_LABELS[conditionValue]), 'success');
            } else {
                // Unassigned. Clearing the pin does NOT unstamp the
                // teams, and must not: the student app reads team.condition
                // first, so wiping every team's arm mid-study would drop live
                // students out of the design. What was wrong was the silence.
                // A bare green "Condition cleared" let the teacher believe the
                // class and its students had left the study, while
                // mcReconcileClassCondition went quiet (it is pin-gated) and
                // the team-creation picker unlocked — so the next team could be
                // minted into a different arm than its classmates.
                const _specId = (window.AppState && AppState.getClassSpecId)
                    ? AppState.getClassSpecId(selected) : null;
                let _teams = [];
                try {
                    _teams = (window.TeamManager && _specId)
                        ? (TeamManager.getAllTeams(_specId) || []) : [];
                } catch (e) { _teams = []; }
                const _stamped = _teams.filter(t => t && t.condition);
                if (_stamped.length) {
                    const ok = await mvConfirm(hubT('hub.mc.settings.condClearConfirm',
                        'The class has {n} team(s) already in {cond}. Clearing only removes the class setting — those teams and their students STAY in that arm, and new teams will no longer inherit a class condition. Clear it anyway?')
                            .replace('{n}', _stamped.length)
                            .replace('{cond}', mcConditionLabel(_stamped[0].condition) || _stamped[0].condition),
                        { title: hubT('hub.mc.settings.condClearTitle', 'Clear the class condition?'),
                          okText: hubT('hub.mc.settings.condClearOk', 'Clear it'),
                          cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true });
                    if (!ok) {
                        // Reset the select to the saved value so the UI does not
                        // show a condition that was never applied (same as the
                        // week handler).
                        try { mcRenderSettingsSubtab(); } catch (_) {}
                        mcSettingsShowStatus('mc-settings-condition-status',
                            hubT('hub.mc.settings.condKept', 'Condition unchanged.'), 'info');
                        return;
                    }
                }
                delete assignments[selected];
                saveConditionAssignments(assignments, [selected]);
                try { mcRenderSettingsSubtab(); } catch (_) {}
                mcSettingsShowStatus('mc-settings-condition-status',
                    _stamped.length
                        ? hubT('hub.mc.settings.condClearedTeamsKeep',
                            'Class condition cleared. {n} existing team(s) keep their arm — their students stay in it until you assign a new condition.')
                            .replace('{n}', _stamped.length)
                        : hubT('hub.mc.settings.condCleared', 'Condition cleared'),
                    _stamped.length ? 'warning' : 'success');
            }
        }

        // Rename the currently selected class. Updates the class record,
        // migrates the condition assignment, migrates the PseudonymisedIds
        // classroom mapping so teams still resolve to the same C##, and
        // updates the active session (if any) so its header stays correct.
        async function mcSettingsRenameClass() {
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) return;

            const input = document.getElementById('mc-settings-rename-input');
            if (!input) return;
            const newName = (input.value || '').trim();

            if (!newName) {
                mcSettingsShowStatus('mc-settings-rename-status', hubT('hub.mc.settings.enterName', 'Please enter a name'), 'error');
                return;
            }
            if (newName === selected) {
                mcSettingsShowStatus('mc-settings-rename-status', hubT('hub.mc.settings.nameUnchanged', 'Name is unchanged'), 'warning');
                return;
            }

            const classes = getClasses() || [];
            // Uniqueness check (same rule as mcV2SubmitCreateClass)
            if (classes.some(c => c.name && c.name.toLowerCase() === newName.toLowerCase())) {
                mcSettingsShowStatus('mc-settings-rename-status', hubT('hub.mc.settings.nameExists', 'A class with the same name already exists'), 'error');
                return;
            }
            // Same reserved-name guard as create — a rename to "Default
            // Class" would collide with the testing sandbox and surface
            // the MARS-1234 banner on a real research class.
            if (newName.toLowerCase() === 'default class') {
                mcSettingsShowStatus('mc-settings-rename-status', hubT('hub.mc.settings.nameReserved', '"Default Class" is reserved for the testing sandbox'), 'error');
                return;
            }

            const idx = classes.findIndex(c => c.name === selected);
            if (idx === -1) {
                mcSettingsShowStatus('mc-settings-rename-status', hubT('hub.mc.settings.classNotFound', 'Class not found'), 'error');
                return;
            }

            // Migrate the pseudonymised classroom mapping so the new name
            // resolves to the same C## spec id that teams and events are
            // already tagged with. Without the migration, a rename would orphan all
            // team data for the class.
            //
            // The migration has to happen BEFORE saveClasses. saveClasses stamps any
            // class lacking a specId by looking its NAME up in the very same
            // mapping, and allocates a fresh id when the lookup misses. Run
            // after the rename, the lookup asked for a name the mapping did
            // not know yet — so an unstamped class was stamped with a BRAND
            // NEW id, and the migration then pointed the name back at the
            // old one. The record and its own data ended up on different
            // ids: precisely the orphaning the migration exists to prevent,
            // plus a burnt counter value. Migrating first means the lookup
            // finds the old id and stamps it.
            try {
                const raw = localStorage.getItem('marsvet_pseudonymised_ids');
                if (raw) {
                    const mappings = JSON.parse(raw);
                    if (mappings && mappings.classrooms && mappings.classrooms[selected]) {
                        mappings.classrooms[newName] = mappings.classrooms[selected];
                        delete mappings.classrooms[selected];
                        localStorage.setItem('marsvet_pseudonymised_ids', JSON.stringify(mappings));
                    }
                }
            } catch (e) { /* ignore */ }

            classes[idx].name = newName;
            const saved = await saveClasses(classes, classes[idx], false, selected);

            // Migrate condition assignment so the new name keeps the same condition.
            // Both names change: the old one is cleared, so the teacher's
            // other browsers drop its pin, and the new one is set.
            try {
                const assignments = getConditionAssignments() || {};
                if (assignments[selected]) {
                    assignments[newName] = assignments[selected];
                    delete assignments[selected];
                    saveConditionAssignments(assignments, [selected, newName]);
                }
            } catch (e) { /* ignore */ }

            // If there's an active session for the renamed class, update its
            // in-memory + localStorage + Firebase record so the UI stays
            // consistent. Keyed by exact match on the old raw name.
            try {
                if (typeof currentSession !== 'undefined' && currentSession && currentSession.className === selected) {
                    currentSession.className = newName;
                    localStorage.setItem('marsvet-active-session', JSON.stringify(currentSession));
                    if (typeof db !== 'undefined' && db) {
                        db.collection('classSessions').doc(currentSession.sessionId)
                            .update({ className: newName })
                            .catch(err => console.error('Error renaming class on active session:', err));
                    }
                }
            } catch (e) { /* ignore */ }

            // Point AppState at the new name. setSelectedClass fires onClassChange,
            // which re-renders the detail header and the active sub-tab
            // (settings, which will reflect the new name in its controls —
            // including wiping the current pane's DOM, so any status
            // message must land AFTER the re-render).
            if (window.AppState) {
                AppState.setSelectedClass(newName);
            }

            // Refresh the sidebar so the row label updates.
            mcRenderClassList();

            if (!saved) return;
            // Defer to after the synchronous re-render so the success
            // message appears on the freshly-rendered status element.
            setTimeout(() => {
                mcSettingsShowStatus('mc-settings-rename-status', hubT('hub.mc.settings.renamedTo', 'Renamed to "{name}"').replace('{name}', newName), 'success');
            }, 0);
        }

        // Delete the currently selected class. Ends the class's live session
        // (if any), removes the class record, cleans up the condition
        // assignment, clears AppState selection, and resets the detail pane
        // back to the empty state.
        async function mcSettingsDeleteClass() {
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) return;

            // Deleting a class with a LIVE session must not orphan it. End is
            // rendered ONLY on the deleted class's own Session tab — which no
            // longer exists once the class is gone. Left alone,
            // 'marsvet-active-session' would keep a state:'active' record and
            // the classSessions doc would keep state:'active', endTime:null,
            // still admitting students and still holding the ones already in
            // it, with no control anywhere in the hub able to stop it.
            //
            // So END the session as part of the delete, and do not
            // refuse to delete while one is live. "Delete the class" already
            // means the class stops existing; refusing would make the teacher
            // walk to another tab and back for a step they plainly intended.
            // But it locks the students out mid-task, so — same reasoning as
            // the supersede prompt — the confirm has to SAY so before they
            // answer, not report it afterwards.
            const liveHere = !!(currentSession && currentSession.className === selected
                && currentSession.state !== SESSION_STATES.ENDED);

            // The ordinary view names no research, and says what happens to the
            // class's teams: they keep their students, whom another class's
            // Teams tab can take off them ("Take all off", or "Take off the
            // team" one at a time).
            const researchView = typeof mcResearchModeOn === 'function' && mcResearchModeOn();
            const keptNote = researchView ? '' : ' ' + hubT('hub.mc.settings.confirmDeleteKept',
                'Your students\u2019 saved work is kept. Its teams keep their students; to place them in another class, open that class\u2019s Teams tab and press "Take all off", or "Take off the team" for one student.');
            const confirmMsg = liveHere
                ? hubT(researchView ? 'hub.mc.settings.confirmDeleteLive' : 'hub.mc.settings.confirmDeleteLivePlain',
                    'Delete "{name}"? A session is LIVE for the class — deleting ends it now and locks its students out, in the middle of whatever they are doing. The class cannot be restored. Submitted student work and analytics are kept for research.')
                    .replace('{name}', selected)
                : hubT(researchView ? 'hub.mc.settings.confirmDelete' : 'hub.mc.settings.confirmDeletePlain', 'Delete "{name}"? The class cannot be restored. Submitted student work and analytics are kept for research.')
                    .replace('{name}', selected);
            const confirmText = confirmMsg + keptNote;
            const confirmTitle = liveHere
                ? hubT('hub.mc.settings.confirmDeleteLiveTitle', 'End the live session and delete the class?')
                : hubT('hub.mc.settings.confirmDeleteTitle', 'Delete class?');
            const confirmOk = liveHere
                ? hubT('hub.mc.settings.confirmDeleteLiveOk', 'End it and delete')
                : hubT('hub.mc.settings.deleteOk', 'Delete');

            if (!await mvConfirm(confirmText, {
                title: confirmTitle,
                okText: confirmOk,
                cancelText: hubT('hub.common.cancel', 'Cancel'),
                danger: true
            })) {
                return;
            }

            const classes = getClasses() || [];
            const idx = classes.findIndex(c => c.name === selected);
            if (idx === -1) {
                mcSettingsShowStatus('mc-settings-delete-status', hubT('hub.mc.settings.classNotFound', 'Class not found'), 'error');
                return;
            }
            // The synthesised testing sandbox is undeletable (the UI offers
            // Reset instead); the guard covers any stale code path.
            if (classes[idx].isDefault === true && classes[idx].name === 'Default Class') {
                mcSettingsShowStatus('mc-settings-delete-status',
                    hubT('hub.mc.settings.cannotDeleteSandbox', 'The Default Class is the built-in testing sandbox — use Reset sandbox instead.'), 'error');
                return;
            }

            // End the session BEFORE removing the class, and abandon the delete
            // if the server would not confirm the end. Deleting first and then
            // failing to end would recreate the exact orphan the ordering guards
            // against — the class record (and with it the Session tab that owns
            // the End button) gone, the session still ACTIVE on the server.
            // Keeping the class is recoverable: the teacher fixes their
            // connection and presses Delete again.
            if (liveHere && !await endSessionForDeletedClass(selected)) {
                mcSettingsShowStatus('mc-settings-delete-status',
                    hubT('hub.mc.settings.deleteSessionEndFailed',
                        'The live session could NOT be ended, so the class was NOT deleted — deleting it now would leave the session running with no way to stop it. Check your connection and try again.'), 'error');
                return;
            }

            const removed = classes.splice(idx, 1)[0];
            if (await saveClasses(classes, removed, true) === false) return;

            // Release the device-local name → C## mapping, mirroring the
            // rename block above. Kept, it handed a class re-created under the
            // same name the deleted class's C## — and with it the deleted
            // class's teams, rosters and any arm stamped on them. Minting is
            // from a monotonic counter, so the new class gets a fresh id; the
            // old teams and research rows stay where they are.
            try {
                const raw = localStorage.getItem('marsvet_pseudonymised_ids');
                if (raw) {
                    const mappings = JSON.parse(raw);
                    if (mappings && mappings.classrooms && mappings.classrooms[selected]) {
                        delete mappings.classrooms[selected];
                        localStorage.setItem('marsvet_pseudonymised_ids', JSON.stringify(mappings));
                    }
                }
            } catch (e) { /* ignore */ }

            // Clean up the condition assignment for the deleted class: a clear,
            // so the teacher's other browsers drop the pin too.
            try {
                const assignments = getConditionAssignments() || {};
                if (assignments[selected]) {
                    delete assignments[selected];
                    saveConditionAssignments(assignments, [selected]);
                }
            } catch (e) { /* ignore */ }

            // Clear the selection. The onClassChange listener rerenders
            // the detail header + active sub-tab into their empty states.
            if (window.AppState) {
                AppState.setSelectedClass(null);
            }

            mcRenderClassList();
        }

        // ---------- Grading sub-tab ----------
        //
        // Class-scoped grading: the student app logs writing
        // submissions as events of type 'writing_submission' in the
        // `events` collection — NOT `writingSubmissions` (which is
        // write-dead). We fetch classSessions for the selected class,
        // collect their sessionIds, then fetch events where
        // sessionId IN [chunks of 10] AND eventType === 'writing_submission'.
        // Firestore's `in` operator caps at 10 values per query so we chunk.
        // Teacher grading decisions are stored in a separate
        // `gradingDecisions` collection keyed by eventId, keeping the
        // events collection immutable as research data.
        function mcRenderGradingSubtab() {
            const pane = document.getElementById('mc-sub-grading');
            if (!pane) return;

            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) {
                pane.innerHTML = `
                    <div style="padding: 40px 20px; text-align: center; color: var(--text-light);">
                        <p style="font-style: italic;">${hubT('hub.mc.grading.pickClass', 'Pick a class on the left to grade its submissions.')}</p>
                    </div>
                `;
                return;
            }


            // PAPER classes have no app submissions to grade — their students
            // never open the app. The Grading pane is instead the teacher's
            // paper progress log: a per-student, per-week record entered by
            // hand (attendance, stations completed, note). Names stay
            // teacher-only (rules: isTeacher) and export pseudonymised.
            const ppSpecId = (window.AppState && AppState.getSelectedClassSpecId)
                ? AppState.getSelectedClassSpecId() : null;
            const ppPin = (window.TeamManagerUI && TeamManagerUI._getClassPin)
                ? TeamManagerUI._getClassPin(ppSpecId || selected) : null;
            if (ppPin === 'PAPER_ASYMMETRIC' || ppPin === 'PAPER_SYMMETRIC') {
                mcRenderPaperProgress(pane, selected, ppSpecId || selected);
                return;
            }

            pane.innerHTML = `
                <div class="mc-grading-head" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 16px;">
                    <h3 style="margin: 0;"><span class="micon micon-square-pen" aria-hidden="true"></span> ${hubT('hub.mc.grading.titleFor', 'Grading for {name}').replace('{name}', () => mcClassLabelHtml(selected, { sector: false, longBadge: true }))}</h3>
                    <button type="button" class="btn btn-outline" style="padding: 6px 12px; font-size: 0.85rem;" data-on-click="mcLoadPendingSubmissions()">
                        <span class="micon micon-rotate-cw" aria-hidden="true"></span> ${hubT('hub.mc.grading.refresh', 'Refresh')}
                    </button>
                </div>

                <p class="mc-grading-note" style="margin: 0 0 14px 0; font-size: 0.85rem; color: var(--text-light);">
                    ${hubT('hub.mc.grading.teamNote', 'Each card is one team’s report. Where the app auto-checked the answers, a suggested grade is shown — confirm or edit it. The grade is recorded once for the whole team; collaborative work is graded together, not per student.')}
                    ${hubT('hub.mc.grading.trainingNote', 'Training reports are not listed: the training scenario is excluded from all scoring.')}
                </p>

                <h4 style="margin: 12px 0 8px 0; font-size: 0.95rem;">${hubT('hub.mc.grading.pending', 'Pending')}</h4>
                <div id="mc-pending-submissions" style="margin-bottom: 20px;">
                    <p style="color: var(--text-light); font-style: italic;">${hubT('hub.mc.loading', 'Loading…')}</p>
                </div>

                <h4 style="margin: 12px 0 8px 0; font-size: 0.95rem;">${hubT('hub.mc.grading.graded', 'Graded')}</h4>
                <div id="mc-graded-submissions">
                    <p style="color: var(--text-light); font-style: italic;">${hubT('hub.mc.loading', 'Loading…')}</p>
                </div>
            `;

            mcLoadPendingSubmissions();
        }

        // ---------- Paper progress log (PAPER classes' Grading pane) ----------
        // One Firestore doc per class (paperProgress/{specId}):
        //   { classId, className, teacherUid,
        //     students: [ "S001", … ],                    // ACCOUNT CODES, not names
        //     weeks: { W1: { "S001": { att, s1, s2, grade, note } } }, updatedAt }
        //
        // Students are SEEDED FROM THE CLASS ROSTER by their account code —
        // the same spec-format S### the psychometrics questionnaire stamps
        // (member.id, set at team join = the LA participantId). So paper
        // progress, psychometrics, and study arm all join on student_id with
        // NO typed names. Display names are pulled LIVE from the roster
        // (teams collection) at render time and never persisted here, so the
        // doc itself stays pseudonymous. Teacher-only by rules.
        let _ppDoc = null;      // { classId, className, students:[ids], weeks:{} }
        let _ppDocId = null;    // owner-keyed Firestore id ({uid}__{classId})
        let _ppWeek = 'W1';
        // Weeks the pane actually edited. Save writes ONLY the edited weeks, so a
        // concurrent tab (or colleague) editing a different week survives.
        let _ppDirty = new Set();
        let _ppNames = {};      // id -> display name (from roster; NOT persisted)

        async function mcRenderPaperProgress(pane, className, specId) {
            // ' stays as it is, as it always has: mcPpPaint writes with it too.
            const esc = (s) => MV.html.escape(s, { apostrophe: false });

            // Do not re-hydrate over unsaved work.
            //
            // For a PAPER class the progress grid IS the grading surface, and the only
            // writer is the explicit Save button. This function runs on a
            // sub-tab switch, on re-clicking the already-active Grading tab
            // (mcV2ShowTab calls mcSwitchSubtab unconditionally), and on a hub
            // language toggle, so resetting _ppDoc and _ppDirty and re-reading
            // Firestore every time would silently lose a teacher's ticked
            // attendance and twelve typed writing grades the moment they clicked
            // Teams to check an absence: no prompt, no error, and a blank
            // status line. Those grades are the PAPER arm's only per-student
            // outcome measure.
            //
            // Repaint from memory rather than bailing out: the language-change
            // listener is a real caller, and returning early would leave the
            // title, week select, column headers and Save button in the old
            // language. Same shape as sbSelectLocation's guard for the scene
            // builder.
            const _ppSameClass = !!_ppDoc && _ppDoc.classId === specId;
            const _ppKeepEdits = _ppSameClass && _ppDirty && _ppDirty.size > 0;
            if (_ppKeepEdits) {
                mcPpCollect();            // fold the visible week's inputs back in
                _ppDoc.className = className;
                mcPpPaint(pane, esc);     // re-translate the chrome, keep the values
                return;
            }

            pane.innerHTML = `<p style="color: var(--text-light); font-style: italic;">${hubT('hub.mc.loading', 'Loading…')}</p>`;
            _ppDoc = { classId: specId, className: className, students: [], weeks: {} };
            _ppDirty = new Set();
            try {
                if (db) {
                    // OWNER-KEYED doc id. Both teachers' first PAPER
                    // class resolves to the same device-local C01, so the
                    // bare paperProgress/{classId} doc merged two teachers'
                    // rosters and attendance, and whoever saved last took
                    // the teacherUid stamp — freezing the other's published
                    // standings. Read the owned doc; if it does not exist
                    // yet, adopt a legacy bare-id doc ONCE (only when it is
                    // unowned or already ours), then save under the new id.
                    const _ppUid = (firebase.auth().currentUser || {}).uid || null;
                    const ownedId = _ppUid ? (_ppUid + '__' + specId) : specId;
                    _ppDocId = ownedId;
                    const snap = await db.collection('paperProgress').doc(ownedId).get();
                    if (snap.exists) {
                        _ppDoc = Object.assign(_ppDoc, snap.data() || {});
                    } else if (_ppUid) {
                        const legacy = await db.collection('paperProgress').doc(specId).get()
                            .catch(() => null);
                        const ld = (legacy && legacy.exists) ? (legacy.data() || {}) : null;
                        if (ld && (!ld.teacherUid || ld.teacherUid === _ppUid)) {
                            _ppDoc = Object.assign(_ppDoc, ld);
                        }
                    }
                }
            } catch (e) { console.warn('[paperProgress] load failed:', e); }

            // Normalise any legacy shape: `students` may have held name strings
            // or {id,name} objects — reduce to a flat list of ids.
            _ppDoc.students = (_ppDoc.students || [])
                .map(s => (s && typeof s === 'object') ? s.id : s)
                .filter(Boolean);

            await _ppSeedRoster();

            mcPpPaint(pane, esc);
        }

        // The render half, split out so the unsaved-edits guard above can
        // repaint (and re-translate) the pane WITHOUT re-reading Firestore over
        // the teacher's work. Reads only _ppDoc/_ppWeek, so it is safe to call
        // whenever those are already populated.
        function mcPpPaint(pane, esc) {
            const weekOpts = [0, 1, 2, 3, 4, 5, 6].map(w =>
                `<option value="W${w}" ${('W' + w) === _ppWeek ? 'selected' : ''}>${w === 0 ? hubT('hub.pp.week0', 'Training') : hubT('hub.pp.week', 'Week') + ' ' + w}</option>`).join('');
            const className = (_ppDoc && _ppDoc.className) || '';
            pane.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 6px;">
                    <h3 style="margin: 0;"><span class="micon micon-printer" aria-hidden="true"></span> ${hubT('hub.pp.title', 'Paper progress log — {name}').replace('{name}', esc(className))}</h3>
                    <select id="pp-week" aria-label="${esc(hubT('hub.pp.week', 'Week'))}" style="padding: 6px 10px; border: 1px solid #B6C0CA; border-radius: 6px;">${weekOpts}</select>
                </div>
                <p style="color: var(--text-light); font-size: 0.85rem; margin: 0 0 12px;">${hubT('hub.pp.intro3', 'Students come from the class roster. Tick attendance and stations for each week, and add the writing grade after you mark their paper. Only you see the names.')}</p>
                <div style="display: flex; gap: 8px; margin-bottom: 12px;">
                    <button type="button" class="btn btn-outline" style="padding: 6px 14px;" data-on-click="mcPpRefreshRoster()"><span class="micon micon-rotate-cw" aria-hidden="true"></span> ${hubT('hub.pp.refresh', 'Refresh roster')}</button>
                </div>
                <div id="pp-grid"></div>
                <div style="display: flex; align-items: center; gap: 12px; margin-top: 14px;">
                    <button type="button" class="btn btn-primary" style="padding: 8px 18px;" data-on-click="mcPpSave()">${hubT('hub.pp.save', 'Save')}</button>
                    <span id="pp-status" style="font-size: 0.85rem; color: var(--secondary);"></span>
                </div>

                <!-- Observer coding (js/observer-codes.js): the paper arm's
                     process measures, typed in from the printed observer
                     coding sheet, one record per team x station for the week
                     selected above. -->
                <section id="ppo" style="margin-top: 26px; padding-top: 16px; border-top: 1px solid #D0D7DE;" aria-labelledby="ppo-title">
                    <h4 id="ppo-title" style="margin: 0 0 4px; font-size: 1rem;"><span class="micon micon-clipboard-list" aria-hidden="true"></span> ${hubT('hub.ppo.title', 'Observer coding')}</h4>
                    <p style="color: var(--text-light); font-size: 0.85rem; margin: 0 0 10px;">${hubT('hub.ppo.intro', 'Type in the observer coding sheet from the print kit: one record per team and station, for the week selected above. Leave a box empty if it was not observed — empty means “not coded”, not zero. The research export carries the codes as OBSERVER_CODED beside the app’s own measures.')}</p>
                    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; margin-bottom: 10px;">
                        <label style="display: flex; flex-direction: column; gap: 3px; font-size: 0.82rem; font-weight: 600;">${hubT('hub.ppo.team', 'Team')}
                            <select id="ppo-team" style="padding: 6px 10px; border: 1px solid #B6C0CA; border-radius: 6px; min-width: 160px;"></select></label>
                        <label style="display: flex; flex-direction: column; gap: 3px; font-size: 0.82rem; font-weight: 600;">${hubT('hub.ppo.station', 'Station')}
                            <select id="ppo-station" style="padding: 6px 10px; border: 1px solid #B6C0CA; border-radius: 6px;"></select></label>
                        <label style="display: flex; flex-direction: column; gap: 3px; font-size: 0.82rem; font-weight: 600;">${hubT('hub.ppo.coder', 'Coded by')}
                            <select id="ppo-coder" style="padding: 6px 10px; border: 1px solid #B6C0CA; border-radius: 6px;">
                                <option value="teacher">${hubT('hub.ppo.coder.teacher', 'Teacher')}</option>
                                <option value="observer">${hubT('hub.ppo.coder.observer', 'Observer')}</option>
                            </select></label>
                    </div>
                    <div id="ppo-fields"></div>
                    <div style="display: flex; align-items: center; gap: 12px; margin-top: 12px;">
                        <button type="button" class="btn btn-primary" id="ppo-save" style="padding: 8px 18px;" data-on-click="mcPpoSave()">${hubT('hub.ppo.save', 'Save observer codes')}</button>
                        <span id="ppo-status" role="status" aria-live="polite" style="font-size: 0.85rem; color: var(--secondary);"></span>
                    </div>
                </section>
            `;
            document.getElementById('pp-week').addEventListener('change', (e) => {
                mcPpCollect();                       // keep edits when switching week
                _ppWeek = e.target.value;
                mcPpPaintGrid();
                mcPpoWeekChanged();
            });
            mcPpPaintGrid();
            mcPpoInit();
        }

        // ---------- Observer coding (PAPER classes' Grading pane) ----------
        // One observer_codes doc per team x station x week, keyed and bounded
        // by js/observer-codes.js (the module the printed sheet and the
        // research export also read; firestore.rules mirrors its key list).
        // A blank box is NOT CODED: the field is left out of the document,
        // never written as 0. Save is explicit, like the progress log's.
        let _ppoDirty = false;
        let _ppoKey = null;       // the record on screen; Save writes exactly it
        let _ppoDraft = null;     // its unsaved values, kept across a repaint

        // A week switch with unsaved codes asks first; kept, the form goes on
        // showing (and saving) the record it was loaded for.
        async function mcPpoWeekChanged() {
            if (_ppoDirty) {
                const ok = await mvConfirm(hubT('hub.ppo.discard', 'The observer codes on screen are not saved. Switch anyway and lose them?'));
                if (!ok) {
                    const status = document.getElementById('ppo-status');
                    if (status && _ppoKey) {
                        status.textContent = hubT('hub.ppo.stillShowing', 'Still showing week {w}, station {s} — not saved yet.')
                            .replace('{w}', _ppoKey.week).replace('{s}', _ppoKey.station);
                    }
                    return;
                }
            }
            mcPpoLoad();
        }

        function mcPpoTeams() {
            if (!_ppDoc || !window.TeamManager) return [];
            try { return (TeamManager.getAllTeams(_ppDoc.classId) || []).filter((t) => t && t.id); }
            catch (_) { return []; }
        }

        function mcPpoStations() {
            // The scenario of the selected week, when the class's track
            // resolves it; else the study's two stations.
            const n = (window.ResearchConfig && ResearchConfig.STATIONS_PER_SESSION) || 2;
            const sc = mcPpoScenario();
            const count = (sc && Array.isArray(sc.locations) && sc.locations.length) ? sc.locations.length : n;
            return Array.from({ length: Math.min(6, count) }, (_, i) => i + 1);
        }

        function mcPpoScenario() {
            try {
                const cls = (getClasses() || []).find((c) => c && c.name === (_ppDoc && _ppDoc.className));
                const week = Number(String(_ppWeek).slice(1));
                const track = cls ? (cls.track || mcV2InferTrack(cls.name)) : null;
                const id = track ? mcV2ResolveScenarioForWeek(track, week) : null;
                if (!id || typeof SCENARIOS_DATA === 'undefined') return null;
                for (const bucket of Object.values(SCENARIOS_DATA)) {
                    const hit = (bucket && bucket.scenarios || []).find((s) => s && s.id === id);
                    if (hit) return hit;
                }
            } catch (_) { /* no class record or no catalogue: no scenario */ }
            return null;
        }

        function mcPpoInit() {
            const OC = window.MARSVET_ObserverCodes;
            const host = document.getElementById('ppo');
            if (!host) return;
            if (!OC) {
                host.querySelector('#ppo-fields').innerHTML = `<p style="color: var(--text-light); font-style: italic;">${hubT('hub.ppo.missing', 'The observer coding scheme did not load. Reload the page.')}</p>`;
                return;
            }
            // ' stays as it is, as it always has.
            const esc = (v) => MV.html.escape(v, { apostrophe: false });
            const teamSel = document.getElementById('ppo-team');
            const teams = mcPpoTeams();
            teamSel.innerHTML = teams.length
                ? teams.map((t) => `<option value="${esc(t.id)}">${esc(t.name || t.code || t.id)}</option>`).join('')
                : `<option value="">${hubT('hub.ppo.noTeams', 'No teams in the class yet')}</option>`;
            const stSel = document.getElementById('ppo-station');
            stSel.innerHTML = mcPpoStations().map((n) => `<option value="${n}">${hubT('hub.ppo.stationN', 'Station {n}').replace('{n}', n)}</option>`).join('');
            const onSwitch = async (e) => {
                if (_ppoDirty) {
                    const ok = await mvConfirm(hubT('hub.ppo.discard', 'The observer codes on screen are not saved. Switch anyway and lose them?'));
                    if (!ok) {
                        // Put the select back on the record being edited.
                        if (_ppoKey) {
                            teamSel.value = _ppoKey.teamId;
                            stSel.value = String(_ppoKey.station);
                        }
                        return;
                    }
                }
                mcPpoLoad();
            };
            teamSel.onchange = onSwitch;
            stSel.onchange = onSwitch;
            document.getElementById('ppo-coder').onchange = () => { _ppoDirty = true; _ppoDraft = mcPpoCollect().raw; };
            // A repaint (sub-tab switch, language toggle) rebuilds the form;
            // unsaved codes for the same class come back rather than vanish.
            if (_ppoDirty && _ppoDraft && _ppoKey && _ppoKey.classId === _ppDoc.classId
                && [...teamSel.options].some((o) => o.value === _ppoKey.teamId)) {
                teamSel.value = _ppoKey.teamId;
                stSel.value = String(_ppoKey.station);
                // Painting resets the dirty state; the draft is still unsaved.
                const draft = _ppoDraft;
                mcPpoPaintFields(draft);
                _ppoDirty = true;
                _ppoDraft = draft;
                return;
            }
            mcPpoLoad();
        }

        function mcPpoCurrentKey() {
            const teamId = (document.getElementById('ppo-team') || {}).value || '';
            const station = Number((document.getElementById('ppo-station') || {}).value || 0);
            const uid = (firebase.auth().currentUser || {}).uid || '';
            return { teacherUid: uid, classId: _ppDoc ? _ppDoc.classId : '', teamId,
                week: Number(String(_ppWeek).slice(1)), station };
        }

        function mcPpoPaintFields(docData) {
            const OC = window.MARSVET_ObserverCodes;
            const host = document.getElementById('ppo-fields');
            if (!OC || !host) return;
            const d = docData || {};
            const lang = (window.HubI18n && HubI18n.getLanguage) ? HubI18n.getLanguage() : 'en';
            const tx = (o) => (o && (o[lang] || o.en)) || '';
            // ' stays as it is, as it always has.
            const esc = (v) => MV.html.escape(v, { apostrophe: false });
            const num = (field, max, label) => `<input type="number" inputmode="numeric" min="0" max="${max}" step="1" data-ppo="${field}"
                value="${Number.isInteger(d[field]) ? d[field] : ''}" aria-label="${esc(label)}"
                style="width: 76px; padding: 5px 6px; border: 1px solid #D0D7DE; border-radius: 5px; text-align: center;">`;
            const yn = (field, label) => `<select data-ppo="${field}" data-ppo-kind="bool" aria-label="${esc(label)}"
                style="padding: 5px 6px; border: 1px solid #D0D7DE; border-radius: 5px;">
                <option value="" ${typeof d[field] !== 'boolean' ? 'selected' : ''}>—</option>
                <option value="yes" ${d[field] === true ? 'selected' : ''}>${hubT('hub.ppo.yes', 'Yes')}</option>
                <option value="no" ${d[field] === false ? 'selected' : ''}>${hubT('hub.ppo.no', 'No')}</option>
            </select>`;
            host.innerHTML = OC.CODES.map((c) => {
                const label = tx(c.label);
                let inputs;
                if (c.kind === 'tally-role' || c.kind === 'check-role') {
                    inputs = `<div style="display: flex; gap: 12px; flex-wrap: wrap;">${OC.ROLES.map((r) => {
                        const rl = tx(OC.ROLE_LABELS[r]);
                        const field = c.prefix + r;
                        return `<label style="display: flex; flex-direction: column; gap: 2px; font-size: 0.78rem; color: var(--text-light);">${esc(rl)}
                            ${c.kind === 'tally-role' ? num(field, c.max, label + ' — ' + rl) : yn(field, label + ' — ' + rl)}</label>`;
                    }).join('')}</div>`;
                } else if (c.kind === 'yesno') {
                    inputs = yn(c.field, label);
                } else {
                    inputs = num(c.field, c.max, label);
                }
                return `<div style="border: 1px solid #E1E6EB; border-radius: 8px; padding: 10px 12px; margin-bottom: 8px;">
                    <div style="font-weight: 600; font-size: 0.9rem;">${esc(label)}
                        <span style="font-weight: 400; font-size: 0.75rem; color: var(--text-light);">· ${hubT('hub.ppo.counterpart', 'app counterpart')}: <code>${esc(c.counterpart.column)}</code></span></div>
                    <div style="font-size: 0.8rem; color: var(--text-light); margin: 2px 0 6px;">${esc(tx(c.hint))}</div>
                    ${inputs}
                </div>`;
            }).join('');
            const coder = document.getElementById('ppo-coder');
            if (coder) coder.value = d.coder === 'observer' ? 'observer' : 'teacher';
            host.oninput = host.onchange = () => { _ppoDirty = true; _ppoDraft = mcPpoCollect().raw; };
            _ppoDirty = false;
            _ppoDraft = null;
        }

        // The form's values as a document-shaped object (not yet sanitised):
        // a blank box is left out, a yes/no select becomes a boolean. `bad`
        // flags a count outside its box's range.
        function mcPpoCollect() {
            const raw = { coder: (document.getElementById('ppo-coder') || {}).value };
            let bad = false;
            document.querySelectorAll('#ppo-fields [data-ppo]').forEach((el) => {
                const f = el.getAttribute('data-ppo');
                if (el.getAttribute('data-ppo-kind') === 'bool') {
                    if (el.value === 'yes') raw[f] = true;
                    else if (el.value === 'no') raw[f] = false;
                } else if (String(el.value).trim() !== '') {
                    raw[f] = Number(el.value);
                    if (!Number.isInteger(raw[f]) || raw[f] < 0 || raw[f] > Number(el.max)) bad = true;
                }
            });
            return { raw, bad };
        }

        async function mcPpoLoad() {
            const OC = window.MARSVET_ObserverCodes;
            const status = document.getElementById('ppo-status');
            if (!OC || !document.getElementById('ppo-fields')) return;
            const key = mcPpoCurrentKey();
            _ppoKey = key;
            const id = OC.docId(key);
            if (!id || !db) { mcPpoPaintFields(null); return; }
            if (status) status.textContent = hubT('hub.mc.loading', 'Loading…');
            let data = null;
            try {
                const snap = await hubWithTimeout(db.collection(OC.COLLECTION).doc(id).get(), HUB_SAVE_TIMEOUT_MS);
                if (snap && snap.exists && !(window.MarsErasure && MarsErasure.isErasing && MarsErasure.isErasing(snap))) {
                    data = snap.data() || null;
                }
                if (status) status.textContent = data ? hubT('hub.ppo.loaded', 'Saved codes loaded.') : hubT('hub.ppo.none', 'Not coded yet.');
            } catch (e) {
                console.warn('[observer codes] load failed:', e);
                if (status) status.textContent = hubT('hub.ppo.loadFail', 'The saved codes could not be read — check your connection.');
            }
            // Still the record asked for (the teacher may have switched again).
            if (_ppoKey === key) mcPpoPaintFields(data);
        }

        window.mcPpoSave = async function () {
            const OC = window.MARSVET_ObserverCodes;
            const status = document.getElementById('ppo-status');
            if (!OC || !db || !_ppDoc) return;
            // The record on screen, not the selects: a kept week switch leaves
            // the form on the record it was loaded for.
            const key = _ppoKey;
            if (!key || !key.teamId) {
                if (status) status.textContent = hubT('hub.ppo.pickTeam', 'Pick a team first.');
                return;
            }
            const collected = mcPpoCollect();
            const bad = collected.bad;
            const raw = Object.assign({}, collected.raw, key, { updatedAt: new Date().toISOString() });
            const team = mcPpoTeams().find((t) => t.id === key.teamId);
            if (team && team.condition) raw.condition = team.condition;
            const sc = mcPpoScenario();
            if (sc && sc.id && Number(String(_ppWeek).slice(1)) === key.week) raw.scenarioId = sc.id;
            if (bad) {
                if (status) status.textContent = hubT('hub.ppo.badNumber', 'Each count must be a whole number within its box\'s range.');
                return;
            }
            const docData = OC.sanitize(raw);
            const id = OC.docId(key);
            if (!docData || !id) {
                if (status) status.textContent = hubT('hub.ppo.saveFail', 'The observer codes were not saved — check your connection.');
                return;
            }
            try {
                if (status) status.textContent = hubT('hub.pp.saving', 'Saving…');
                // set() without merge: a box emptied since the last save
                // leaves the document, so "not coded" stays absent.
                await hubWithTimeout(db.collection(OC.COLLECTION).doc(id).set(docData), HUB_SAVE_TIMEOUT_MS);
                _ppoDirty = false;
                _ppoDraft = null;
                if (status) status.textContent = hubT('hub.ppo.saved', 'Observer codes saved.');
            } catch (e) {
                console.warn('[observer codes] save failed:', e);
                if (status) status.textContent = (e && e.message === 'timeout')
                    ? hubT('hub.ppo.saveTimeout', 'Not saved yet — the connection is not responding. Keep the tab open and it will finish saving once you are back online.')
                    : hubT('hub.ppo.saveFail', 'The observer codes were not saved — check your connection.');
            }
        };

        function mcPpPaintGrid() {
            const host = document.getElementById('pp-grid');
            if (!host || !_ppDoc) return;
            // ' stays as it is, as it always has.
            const esc = (s) => MV.html.escape(s, { apostrophe: false });
            const students = _ppDoc.students || [];
            if (!students.length) {
                host.innerHTML = `<p style="color: var(--text-light); font-style: italic;">${hubT('hub.pp.empty2', 'No students. Roster your paper students by email in the Teams tab — once they sign in (to fill the questionnaire) they appear here automatically. Then use “Refresh roster”.')}</p>`;
                return;
            }
            const wk = (_ppDoc.weeks || {})[_ppWeek] || {};
            // Week 0 is the training session: excluded from all scoring, so
            // its grade cell is not offered (a value saved earlier is kept,
            // read-only) and the standings skip the week.
            const ppTraining = _ppWeek === 'W0';
            host.innerHTML = `
                ${ppTraining ? `<p style="color: var(--text-light); font-size: 0.85rem; margin: 0 0 8px;">${hubT('hub.pp.week0Note', 'Training is the first session: tick attendance and stations. It is not graded or scored.')}</p>` : ''}
                <table style="width: 100%; border-collapse: collapse; border: 1px solid #D0D7DE; border-radius: 8px; overflow: hidden;">
                    <tr style="background: var(--bg); font-size: 0.85rem;">
                        <th style="text-align: left; padding: 8px 12px;">${hubT('hub.pp.student', 'Student')}</th>
                        <th style="padding: 8px;">${hubT('hub.pp.attended', 'Attended')}</th>
                        <th style="padding: 8px;">${hubT('hub.pp.s1', 'Station 1')}</th>
                        <th style="padding: 8px;">${hubT('hub.pp.s2', 'Station 2')}</th>
                        <th style="padding: 8px;">${hubT('hub.pp.grade', 'Writing grade')}</th>
                        <th style="text-align: left; padding: 8px 12px;">${hubT('hub.pp.note', 'Note (e.g. quality, help needed)')}</th>
                    </tr>
                    ${students.map((id) => {
                        const r = wk[id] || {};
                        const nm = _ppNames[id];
                        const nameCell = nm
                            ? `${esc(nm)} <span style="font-weight: 400; color: var(--text-light); font-size: 0.78rem;">· ${esc(id)}</span>`
                            : `<span style="font-family: monospace;">${esc(id)}</span> <span style="font-weight: 400; color: var(--text-light); font-size: 0.75rem;">${hubT('hub.pp.notInRoster', '(not in current roster)')}</span>`;
                        return `<tr style="border-top: 1px solid #EDF1F5;" data-pp-id="${esc(id)}">
                            <td style="padding: 8px 12px; font-weight: 600;">${nameCell}</td>
                            <td style="text-align: center;"><input type="checkbox" class="pp-att" ${r.att ? 'checked' : ''}></td>
                            <td style="text-align: center;"><input type="checkbox" class="pp-s1" ${r.s1 ? 'checked' : ''}></td>
                            <td style="text-align: center;"><input type="checkbox" class="pp-s2" ${r.s2 ? 'checked' : ''}></td>
                            <td style="padding: 6px 8px; text-align: center;"><input type="text" class="pp-grade" value="${esc(r.grade || '')}" placeholder="${ppTraining ? '—' : hubT('hub.pp.gradePh', 'e.g. 8/10')}" ${ppTraining ? `disabled aria-label="${hubT('hub.pp.week0NotGraded', 'Not graded: training')}"` : ''} style="width: 84px; padding: 5px 6px; border: 1px solid #D0D7DE; border-radius: 5px; text-align: center;"></td>
                            <td style="padding: 6px 12px;"><input type="text" class="pp-note" value="${esc(r.note || '')}" style="width: 100%; padding: 5px 8px; border: 1px solid #D0D7DE; border-radius: 5px;"></td>
                        </tr>`;
                    }).join('')}
                </table>`;
            // Dirty is not stamped by mcPpCollect(), which also runs on week
            // SWITCH and roster refresh: a week the teacher merely LOOKED AT
            // would be queued for Save and re-written from the pane's
            // load-time copy, over a colleague's concurrent edit.
            // Dirty means the teacher touched an input in that week.
            // Plain assignment (not addEventListener): the grid repaints per
            // week and must not stack a handler per paint.
            host.oninput = host.onchange = () => { _ppDirty.add(_ppWeek); };
        }

        // Seed / re-seed the student list from the class roster (teams). Pulls
        // member.id (the S### account code) + display name for each placed
        // student, merges new ids into _ppDoc.students, and keeps historical
        // ids (past weeks) that have since left the roster. Mutates in place —
        // safe to call on top of unsaved in-memory edits. Uses _ppDoc.classId.
        async function _ppSeedRoster() {
            if (!_ppDoc) return;
            _ppNames = {};
            const rosterIds = [];
            try {
                if (window.TeamManager && typeof TeamManager.refreshClassTeamsFromCloud === 'function') {
                    const res = await TeamManager.refreshClassTeamsFromCloud(_ppDoc.classId);
                    ((res && res.teams) || []).forEach(t => (t.members || []).forEach(m => {
                        if (!m || !m.id) return;
                        if (!_ppNames[m.id]) { _ppNames[m.id] = m.name || m.email || m.id; rosterIds.push(m.id); }
                    }));
                }
            } catch (e) { console.warn('[paperProgress] roster load failed:', e); }

            // Roster ids first (ordered), then any historical ids still saved
            // in the doc or its weeks that have since left the roster — so a
            // past week's record never vanishes when a student is removed.
            const seen = new Set();
            const merged = [];
            const push = (id) => { if (id && !seen.has(id)) { seen.add(id); merged.push(id); } };
            rosterIds.forEach(push);
            (_ppDoc.students || []).forEach(push);
            Object.values(_ppDoc.weeks || {}).forEach(wk => Object.keys(wk || {}).forEach(push));
            _ppDoc.students = merged;
        }

        // Pull the visible grid's values into _ppDoc for the current week.
        function mcPpCollect() {
            if (!_ppDoc) return;
            const rows = document.querySelectorAll('#pp-grid tr[data-pp-id]');
            if (!rows.length) return;
            const wk = {};
            rows.forEach((tr) => {
                const id = tr.getAttribute('data-pp-id');
                wk[id] = {
                    att: tr.querySelector('.pp-att').checked,
                    s1: tr.querySelector('.pp-s1').checked,
                    s2: tr.querySelector('.pp-s2').checked,
                    grade: (tr.querySelector('.pp-grade').value || '').slice(0, 40),
                    note: (tr.querySelector('.pp-note').value || '').slice(0, 300)
                };
            });
            if (!_ppDoc.weeks) _ppDoc.weeks = {};
            _ppDoc.weeks[_ppWeek] = wk;
            // Dirty is NOT stamped here — collect() also runs when the teacher
            // merely switches weeks. The grid's input handler owns the flag.
        }

        // Re-pull the roster and repaint (a student who just signed in appears).
        // Merges into the in-memory doc — unsaved edits on the visible week are
        // preserved (no Firestore reload).
        window.mcPpRefreshRoster = async function () {
            if (!_ppDoc) return;
            mcPpCollect();                 // keep the visible week's edits
            const status = document.getElementById('pp-status');
            if (status) status.textContent = hubT('hub.pp.refreshing', 'Refreshing roster…');
            await _ppSeedRoster();
            mcPpPaintGrid();
            if (status) { status.textContent = hubT('hub.pp.refreshed', 'Roster updated.'); setTimeout(() => { status.textContent = ''; }, 2000); }
        };

        window.mcPpSave = async function () {
            const status = document.getElementById('pp-status');
            if (!_ppDoc || !db) return;
            mcPpCollect();
            try {
                // Write only what the pane changed. A whole-doc non-merge
                // set() would push every week from the pane's load-time copy,
                // so two tabs (or two teachers — rules allow any teacher
                // here) editing different weeks would erase each other's
                // saves. The header merges; each edited week goes
                // through a field-path update (set() treats dotted keys as
                // literal names, update() as paths).
                // Always the owner-keyed id (see the loader); never
                // write the colliding bare classId.
                const _saveUid = (firebase.auth().currentUser || {}).uid || null;
                const ref = db.collection('paperProgress')
                    .doc(_ppDocId || (_saveUid ? (_saveUid + '__' + _ppDoc.classId) : _ppDoc.classId));
                const batch = db.batch();
                batch.set(ref, {
                    classId: _ppDoc.classId,
                    className: _ppDoc.className,
                    teacherUid: (firebase.auth().currentUser || {}).uid || null,
                    students: _ppDoc.students || [],    // account codes only — no names
                    updatedAt: new Date().toISOString()
                }, { merge: true });
                const weekUpdate = {};
                _ppDirty.forEach((w) => { weekUpdate['weeks.' + w] = (_ppDoc.weeks || {})[w] || {}; });
                if (Object.keys(weekUpdate).length) batch.update(ref, weekUpdate);
                // Bounded like the team-grade commit: offline the commit never
                // settles, so Save gave no feedback at all.
                if (status) status.textContent = hubT('hub.pp.saving', 'Saving…');
                await hubWithTimeout(batch.commit(), HUB_SAVE_TIMEOUT_MS);
                if (status) { status.textContent = hubT('hub.pp.saved', 'Saved.'); setTimeout(() => { status.textContent = ''; }, 2500); }
            } catch (e) {
                if (e && e.message === 'timeout') {
                    // Not "failed" — the commit may still land while the tab
                    // stays open.
                    console.warn('[paperProgress] save timed out');
                    if (status) status.textContent = hubT('hub.pp.saveTimeout', 'Not saved yet — the connection is not responding. Keep the tab open and it will finish saving once you are back online; if you close the tab now the grades are lost.');
                    return;
                }
                console.warn('[paperProgress] save failed:', e);
                if (status) status.textContent = hubT('hub.pp.saveFail', 'Save failed — check your connection.');
            }
        };

        // Flip the graded list between the recent page and everything,
        // then re-render through the normal loader so both branches build the
        // list exactly one way. A second render path is how the count and the
        // rows would drift apart.
        function mcToggleGradedShowAll() {
            window._mcGradedShowAll = !window._mcGradedShowAll;
            mcLoadPendingSubmissions();
        }

        // ── The grading mirror ────────────────────────────────────────────
        //
        // The card shows more than the team's report and a suggested
        // percentage: to disagree with the percentage a teacher would have to
        // recall, unaided, the right answer to blank 7 of location 2 of
        // hvac-refrigeration-03 — twelve to twenty-five blanks per report,
        // twelve locations, two specialisations. Nobody can, so an
        // auto-check they had no way to audit would decide student marks.
        //
        // Every HIGH-scaffolding
        // location carries writingTask.scaffolding.high.answers, one entry per
        // blank, in template order. js/answer-key.js derives the key from the
        // scenario data the hub already loads plus the report text the
        // submission already carries — so the mirror works on every report submitted
        // before the code existed, and collects nothing new.
        //
        // ONE builder for the pending card and the graded card, so two
        // renderings of the same report cannot drift apart; a mirror that
        // appears on only one of the two lists would be a defect.
        function mcRenderAnswerMirror(reportText, scenarioId, locationIndex) {
            // Quotes escaped as well as angle brackets, unlike the other esc()
            // in hub.html: one of the escaped values lands in an ATTRIBUTE
            // (the mark's aria-label), where a double quote would break out of
            // it. The rest land in text nodes, where the extra escaping is
            // merely harmless. ' stays as it is, as it always has.
            const esc = (val) => MV.html.escape(val, { apostrophe: false });
            const lang = (window.HubI18n && typeof window.HubI18n.getLanguage === 'function')
                ? window.HubI18n.getLanguage() : 'en';

            // The pane is assembled AFTER the mirror resolves (below),
            // so an aligned report can carry inline numbered markers that
            // match the key's rows. Plain escaped text everywhere else.
            const plainReportBody = esc(reportText).trim()
                || `<em>${hubT('hub.mc.grading.noText', 'No text submitted')}</em>`;
            const paneFor = (body) => `
                <div>
                    <p class="mc-grading-pane-title">${hubT('hub.mc.grading.mirrorReport', "Team's report")}</p>
                    <div class="mc-grading-report" lang="en">${body}</div>
                </div>`;
            const reportPane = paneFor(plainReportBody);

            // Resolve the authored key. Any miss — a session that never
            // stamped a scenario, a teacher-authored custom scene, a location
            // with no answers array — leaves the report full-width rather than
            // showing an empty second column that implies the key is missing
            // when it simply does not exist for the scenario.
            let mirror = null;
            // Hoisted out of the try: the note below reads it, and a
            // ReferenceError there would be caught by the outer handler and
            // replace the whole grading list with "Submissions could not be
            // loaded".
            let weekLevel = null;
            try {
                const scenario = (typeof sbFindScenario === 'function') ? sbFindScenario(scenarioId) : null;
                const location = scenario && (scenario.locations || [])[locationIndex];
                // Scaffolding is WEEK-based (research-config: weeks 1-3
                // HIGH, 4-6 LOW), and at LOW the students write free prose into
                // a plain textarea — they are never shown the fill-in template.
                // buildMirror read scaffolding.high unconditionally, and
                // reconstructBlanks is fail-closed, so on weeks 4-6 every
                // factual row came back "?" above a note blaming a "template
                // mismatch". The teacher saw twelve to twenty-five unanswered
                // blanks next to a report that fully satisfied the week's task,
                // with nothing on screen saying the template was never asked
                // for. Four shipped scenarios are affected (tourism 4/5/6,
                // hvac 4); hvac 5/6 carry no HIGH key and already fell through
                // to the honest "no authored answer key" branch — which is what
                // all the LOW weeks should look like.
                if (scenario && window.ResearchConfig && ResearchConfig.getScaffoldingLevel
                    && scenario.week != null) {
                    weekLevel = String(ResearchConfig.getScaffoldingLevel(scenario.week)).toUpperCase();
                }
                // A library extension scenario has no week: it ran at the level
                // of the week the class was on, and the selected class's week is
                // the grader's record of it (getScaffoldingWeekForScenario).
                if (weekLevel === null && scenario && window.ResearchConfig && ResearchConfig.getScaffoldingLevel
                    && typeof window.isExtensionScenario === 'function' && window.isExtensionScenario(scenario)) {
                    const _cls = (window.AppState && typeof getClasses === 'function')
                        ? (getClasses() || []).find(c => c && c.name === AppState.getSelectedClassName()) : null;
                    const _week = window.getScaffoldingWeekForScenario(scenario, _cls && Number.isInteger(_cls.week) ? _cls.week : null);
                    weekLevel = String(ResearchConfig.getScaffoldingLevel(_week)).toUpperCase();
                }
                // Decide on the REPORT, not on the calendar. The week
                // rule above is the level the team was ASSIGNED, and the
                // teacher can override it mid-lesson: a "scaffolding bump"
                // (interventions collection, kind 'scaffolding-bump') puts a
                // struggling team back on the HIGH template in weeks 4-6.
                // Those teams do fill in blanks, and refusing on the week told
                // the teacher who made that very intervention that "the team
                // wrote free prose, with no template and no blanks to fill" —
                // beside a report full of them, with no key to check it
                // against.
                //
                // buildMirror already answers the real question: `aligned` is
                // true only when the report could be reconstructed against the
                // template, which is exactly "did the team use it". So build
                // it either way and let the evidence decide. A LOW week that
                // did not align is the designed case and still gets the
                // honest note rather than a wall of "?" rows.
                if (location && window.AnswerKey) {
                    mirror = window.AnswerKey.buildMirror(location, reportText || '', lang);
                    if (mirror && !mirror.aligned && weekLevel === 'LOW') mirror = null;
                }
            } catch (e) {
                console.warn('[Grading] answer key unavailable:', e);
            }
            if (!mirror) {
                return `<div class="mc-grading-split">${reportPane}
                    <div class="mc-grading-side">
                        <p class="mc-grading-pane-title">${hubT('hub.mc.grading.mirrorKey', 'Answer key')}</p>
                        <div class="mc-key"><div class="mc-key-note">${weekLevel === 'LOW'
                            ? hubT('hub.mc.grading.mirrorLowScaffold', 'The week runs with light writing help: the team wrote free prose, with no template and no blanks to fill. No answer key applies, so grade the report on its own terms.')
                            : hubT('hub.mc.grading.mirrorNoKey', 'The scenario has no authored answer key, so there is nothing to check the report against.')}</div></div>
                    </div></div>`;
            }

            const MARKS = {
                correct: { glyph: '✓', cls: 'is-correct', label: hubT('hub.mc.grading.mirrorCorrect', 'Correct') },
                wrong:   { glyph: '✗', cls: 'is-wrong',   label: hubT('hub.mc.grading.mirrorWrong', 'Does not match') },
                empty:   { glyph: '–', cls: 'is-empty',   label: hubT('hub.mc.grading.mirrorBlank', 'Left blank') },
                open:    { glyph: '○', cls: 'is-open',    label: hubT('hub.mc.grading.mirrorOpen', 'Open — no single correct answer') },
                unknown: { glyph: '?', cls: 'is-open',    label: hubT('hub.mc.grading.mirrorUnknown', 'Not checked') },
            };

            // Mark the report ITSELF. The key's rows are numbered; with the
            // report beside them as one undifferentiated block, matching
            // row 3 to what the team typed would mean counting blanks by
            // eye across both columns at once. buildMirror returns the
            // character span of every recovered value, so each one is wrapped
            // in a numbered, status-coloured marker carrying the same row
            // number and glyph as its key row. Only when aligned — a marker
            // on the wrong stretch of prose misleads worse than none.
            let annotatedPane = reportPane;
            if (mirror.aligned && Array.isArray(mirror.spans)
                && mirror.spans.length === mirror.rows.length && reportText) {
                const src = String(reportText);
                let out = '';
                let pos = 0;
                let ok = true;
                mirror.spans.forEach((s, i) => {
                    if (!ok || !(s.start >= pos && s.end >= s.start && s.end <= src.length)) { ok = false; return; }
                    const mk = MARKS[mirror.rows[i].status] || MARKS.unknown;
                    const shown = s.end > s.start
                        ? esc(src.slice(s.start, s.end))
                        : `<em>${hubT('hub.mc.grading.mirrorBlank', 'Left blank')}</em>`;
                    out += esc(src.slice(pos, s.start))
                        + `<mark class="mc-rb ${mk.cls}" aria-label="${esc((i + 1) + '. ' + mk.label)}" title="${esc((i + 1) + ' — ' + mk.label)}">`
                        + `<sup class="mc-rb-n" aria-hidden="true">${i + 1}</sup>${shown}`
                        + `<span class="mc-rb-g" aria-hidden="true">${mk.glyph}</span></mark>`;
                    pos = s.end;
                });
                if (ok) {
                    out += esc(src.slice(pos));
                    annotatedPane = paneFor(out.trim() || plainReportBody);
                }
            }

            const rows = mirror.rows.map((r) => {
                const mark = MARKS[r.status] || MARKS.unknown;
                // The team's value is only shown when the report could be
                // aligned to the template with certainty. A value paired with
                // the wrong blank would mislead a teacher into marking a
                // correct answer wrong, which is worse than showing no pairing.
                const wroteLine = mirror.aligned
                    ? `<span class="mc-key-tag">${hubT('hub.mc.grading.mirrorTeamWrote', 'Team wrote')}</span><span class="mc-key-wrote${r.value ? '' : ' is-blank'}"${r.value ? ' lang="en"' : ''}>${r.value ? esc(r.value) : hubT('hub.mc.grading.mirrorBlank', 'Left blank')}</span>`
                    : '';
                const expected = r.open
                    ? `<span class="mc-key-wrote is-blank">${hubT('hub.mc.grading.mirrorOpen', 'Open — no single correct answer')}</span>`
                    : `<span class="mc-key-expected" lang="en">${esc(r.expected)}</span>`;
                // No hint line: the hints are what the STUDENTS see while
                // writing, and printed under "Expected" they read as part of
                // the key.
                return `
                    <div class="mc-key-row ${mark.cls}">
                        <div class="mc-key-mark" role="img" aria-label="${esc(mark.label)}">${mark.glyph}</div>
                        <div>
                            <div class="mc-key-label" lang="en">${r.index + 1}. ${esc(r.label)}</div>
                            <div class="mc-key-pairs">
                                ${wroteLine}
                                <span class="mc-key-tag">${hubT('hub.mc.grading.mirrorExpected', 'Expected')}</span>${expected}
                            </div>
                        </div>
                    </div>`;
            }).join('');

            // An unaligned report is the normal outcome for a submission made
            // against an older version of the template, and it must SAY so —
            // a key with no team values beside it otherwise reads as a bug.
            const note = mirror.aligned
                ? (mirror.counts.factual > 0
                    ? `<div class="mc-key-tally">${hubT('hub.mc.grading.mirrorTally', '{correct} correct · {wrong} do not match · {blank} left blank, of {total} checked answers')
                        .replace('{correct}', String(mirror.counts.correct))
                        .replace('{wrong}', String(mirror.counts.wrong))
                        .replace('{blank}', String(mirror.counts.empty))
                        .replace('{total}', String(mirror.counts.factual))}</div>`
                    : '')
                : `<div class="mc-key-note">${hubT('hub.mc.grading.mirrorUnaligned', 'The report does not match the current template, so the team’s answers could not be lined up blank by blank. The expected answers are shown below.')}</div>`;

            return `<div class="mc-grading-split">${annotatedPane}
                <div class="mc-grading-side">
                    <p class="mc-grading-pane-title">${hubT('hub.mc.grading.mirrorKey', 'Answer key')}</p>
                    <div class="mc-key">${note}${rows}</div>
                </div></div>`;
        }

        // Load generation. Grading groups publish to the shared
        // window._mcGradingGroups under index-based gids ('g0', 'g1', …), so
        // a slow load for class A landing AFTER a newer load for class B
        // silently replaced B's groups under the same gids while B's "Grade
        // team report" buttons stayed on screen — a grade then wrote onto
        // A's eventIds. Each load takes a ticket; stale results are dropped.
        let _mcGradingLoadGen = 0;

        // The sessions and events one Grading load read, kept for the reload
        // that follows a grade: grading writes gradingDecisions only, so the
        // list re-reads the decisions and re-renders from these. Every other
        // load (tab open, class change, Refresh) reads fresh.
        let _mcGradingReads = null;
        const MC_GRADING_REUSE_MS = 10 * 60 * 1000;

        // "Submitted by" in a class without a research arm names the student,
        // for their own teacher: the pseudonym ("Submitted by: S903") is a
        // code the teacher could match to nobody. A study class keeps the pseudonym, because the grading may
        // be part of the study: a class pinned to an arm, or a team carrying
        // one. The name comes from the team's member (their e-mail) and the
        // class's student list, else the member's own name; the pseudonym
        // stays whenever neither is known.
        function mcGradingStudentName(pid, teamId, className) {
            if (!pid) return pid;
            try {
                const pins = (typeof getConditionAssignments === 'function') ? (getConditionAssignments() || {}) : {};
                const pin = pins[className];
                if (pin && (typeof pin === 'string' || pin.condition)) return pid;
                const teams = (window.TeamManager && typeof TeamManager.getAllTeams === 'function') ? (TeamManager.getAllTeams() || []) : [];
                const hasMember = (t) => (t && Array.isArray(t.members) ? t.members : []).some(m => m && m.id === pid);
                const team = teams.find(t => t && t.id === teamId && hasMember(t)) || teams.find(hasMember);
                if (!team || team.condition) return pid;
                const member = team.members.find(m => m && m.id === pid);
                const email = String((member && member.email) || '').trim().toLowerCase();
                const list = (window.MCStudentRoster && Array.isArray(MCStudentRoster._students)) ? MCStudentRoster._students : [];
                const known = email ? list.find(s => s && s.email === email && s.name) : null;
                if (known) return known.name;
                // The student app names a member "Student " and the id's last
                // characters when it knows no name: no better than the id.
                const own = String((member && member.name) || '').trim();
                if (own && own !== pid && !/^Student \S{1,6}$/.test(own)) return own;
                return pid;
            } catch (e) { return pid; }
        }
        window.mcGradingStudentName = mcGradingStudentName;

        // The signed-in teacher's uid, waited for. "Open grading" on the live
        // dashboard's end summary opens the hub straight on Grading, before
        // the sign-in has been read (boot.js sets window.currentTeacher); the
        // load then went out without the teacher scope, which the rules
        // refuse ("Property classCode is undefined on object", Codex QA on
        // 9a5aa64), and the page said the submissions could not be loaded.
        // Up to 10 s, then null (the load goes on and says so if refused).
        async function mcSignedInTeacherUid() {
            const uid = () => (window.currentTeacher && window.currentTeacher.uid) || null;
            for (let waited = 0; !uid() && waited < 10000; waited += 100) {
                await new Promise((resolve) => setTimeout(resolve, 100));
            }
            return uid();
        }

        async function mcLoadPendingSubmissions() {
            // mcLoadPendingSubmissions({ reuseReads: true }) after a grade.
            const _reuseRequested = !!(arguments[0] && arguments[0].reuseReads);
            const _gen = ++_mcGradingLoadGen;
            const pendingEl = document.getElementById('mc-pending-submissions');
            const gradedEl = document.getElementById('mc-graded-submissions');
            if (!pendingEl || !gradedEl) return;
            const _stale = () => {
                if (_gen !== _mcGradingLoadGen) return true;
                const row = pendingEl.querySelector?.('.mc-grade-row') || gradedEl.querySelector?.('.mc-grade-row');
                if (row) row.refreshAfterClose = () => mcLoadPendingSubmissions({ reuseReads: _reuseRequested });
                return !!row;
            };
            if (_stale()) return;

            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) {
                // Should not happen — mcRenderGradingSubtab handles the no-class case — but
                // guard in case mcLoadPendingSubmissions() is invoked directly.
                pendingEl.innerHTML = `<p style="color: var(--text-light); font-style: italic;">${hubT('hub.mc.grading.pickFirst', 'Pick a class first.')}</p>`;
                gradedEl.innerHTML = '';
                return;
            }

            if (typeof db === 'undefined' || !db) {
                pendingEl.innerHTML = `<p>${hubT('hub.mc.grading.cloudUnavail', 'Submissions are unavailable — cloud storage is not configured.')}</p>`;
                gradedEl.innerHTML = '';
                return;
            }

            try {
                // Step 1: resolve the class's LEARNING-ANALYTICS sessions.
                //
                // Every `events` doc carries the LA module's own sessionId
                // ('sess_<ts>_<rand>', la-module.js generateSessionId) — NOT
                // the classSessions doc id ('session_<ms>'). Joining events on
                // classSessions doc ids would cross two id namespaces that
                // never intersect, and the Grading tab would ALWAYS be empty
                // ("No writing submissions yet") whatever students submitted.
                //
                // Join through the `sessions` collection instead: classSessions
                // gives us the class codes, sessions.classCode gives us the LA
                // session ids that events actually reference (and scenarioId
                // for display).
                //
                // The scope is not waived for admins.
                //
                // The reason the scope exists is that "class NAMES are not
                // unique across teachers", and exempting the admin would
                // exempt the one account the exemption hurts. Every filter the
                // function has is a colliding one: class NAME (two teachers
                // both teach "Β2 Τουρισμός"), and class SPEC ID (the counter
                // that mints them is device-local, so every teacher's first
                // class is C01 — the same collision _applyClassWeek and the
                // revision marker guard against). The class CODE is unique, but it is read
                // out of the classSessions query above, so it inherits
                // whatever that one over-matched.
                //
                // Example: an admin and a colleague each with a class named
                // "Β2 Τουρισμός" / C01, one writing submission each. Opening
                // Grading on THEIR OWN class would show the colleague's
                // student as the FIRST row — "Submitted by: S_COLLEAGUE" —
                // with a Grade control beside it. Grading it would write a
                // mark against another teacher's pupil, and the roll-ups
                // behind the Grading tab would count it as work by the
                // admin's class.
                //
                // Nothing an admin is entitled to see here is lost. The Grading pane
                // grades ONE class picked from the sidebar, and that list is
                // hydrated from teacherClasses/{uid} — the signed-in teacher's
                // own classes, admin included (a foreign cached class is
                // dropped on sign-in, see the CLASSES_OWNER_KEY block). There
                // is no way to reach another teacher's class from
                // the sidebar picker, so scoping to self cannot hide a row the admin
                // could otherwise legitimately grade. Cross-teacher oversight
                // lives in the Admin tab.
                //
                // One helper, used by all three queries: they were three
                // copies of the same predicate, and a duplicate is how the
                // admin case came to differ in the first place.
                // The signed-in teacher, waited for (mcSignedInTeacherUid).
                const _selfUid = await mcSignedInTeacherUid();
                if (_gen !== _mcGradingLoadGen) return;
                const scopeToSelf = (q, field) =>
                    _selfUid ? q.where(field, '==', _selfUid) : q;

                const _readsKey = [selected,
                    (window.AppState && AppState.getSelectedClassSpecId) ? (AppState.getSelectedClassSpecId() || '') : '',
                    _selfUid || ''].join('|');
                const _reuse = (_reuseRequested && _mcGradingReads && _mcGradingReads.key === _readsKey &&
                    Date.now() - _mcGradingReads.at < MC_GRADING_REUSE_MS) ? _mcGradingReads : null;
                const _reads = _reuse || { key: _readsKey, at: Date.now(), sessions: null, events: {} };
                const readClassSessions = async () => {
                    let csQuery = scopeToSelf(
                        db.collection('classSessions').where('className', '==', selected),
                        'teacherId');
                    const classSnap = await csQuery.get();
                    const classCodes = [...new Set(
                        classSnap.docs.map(d => (d.data() || {}).classCode).filter(Boolean)
                    )];

                    const scopeSessions = (q) => scopeToSelf(q, 'teacherUid');
                    const CODE_CHUNK = 10;
                    const laSessionBatches = [];
                    for (let i = 0; i < classCodes.length; i += CODE_CHUNK) {
                        const codeChunk = classCodes.slice(i, i + CODE_CHUNK);
                        laSessionBatches.push(
                            scopeSessions(db.collection('sessions'))
                                .where('classCode', 'in', codeChunk)
                                .get()
                        );
                    }
                    // Union with a className match too (no OR queries in the loaded
                    // SDK): covers sessions that recorded the class name but no
                    // code, so a join-flow hiccup can't hide real submissions.
                    laSessionBatches.push(
                        scopeSessions(db.collection('sessions'))
                            .where('className', '==', selected)
                            .get()
                            .catch(() => ({ docs: [] }))
                    );
                    // Union with the roster linkage: LA sessions stamp the
                    // team's classId (spec id) from the moment the student is
                    // placed in a team, so submissions made OUTSIDE a live class
                    // session — invisible without this, since classCode /
                    // className exist only after a live-session join — surface
                    // for grading too.
                    const specId = (window.AppState && AppState.getSelectedClassSpecId)
                        ? AppState.getSelectedClassSpecId() : null;
                    if (specId) {
                        laSessionBatches.push(
                            scopeSessions(db.collection('sessions'))
                                .where('classId', '==', specId)
                                .get()
                                .catch(() => ({ docs: [] }))
                        );
                    }
                    return Promise.all(laSessionBatches);
                };
                const laSessionResults = _reuse ? _reuse.sessions : await readClassSessions();
                _reads.sessions = laSessionResults;
                const sessionIds = [];
                const sessionById = {};
                laSessionResults.forEach(snap => {
                    window.MarsErasure.keep(snap.docs).forEach(d => {
                        if (!sessionById[d.id]) sessionIds.push(d.id);
                        sessionById[d.id] = d.data() || {};
                    });
                });

                if (sessionIds.length === 0) {
                    // Load-ticket guard here too: a slow older load's EMPTY outcome
                    // must not paint over a newer load's rows.
                    if (_stale()) return;
                    pendingEl.innerHTML = `<p>${hubT('hub.mc.grading.noSubs', 'No writing submissions.')}</p>`;
                    gradedEl.innerHTML = '';
                    return;
                }

                // Step 2: fetch events of a given type for those sessions,
                // chunked by the Firestore 'in' limit of 10.
                // Combining .where('sessionId', 'in', chunk) with
                // .where('eventType', '==', type) may require a composite
                // index. We try the server-side filter first, falling back to
                // a sessionId-only query + client-side filter, then to
                // per-session equality queries (index-merge served, so they
                // can never hit failed-precondition) on 'failed-precondition'.
                // Event queries carry the teacher's own teacherUid
                // (server-side isolation; rules are not filters). The
                // admin waiver is gone from here too, through the same shared
                // helper; see the note in step 1.
                const scopeEvents = (q) => scopeToSelf(q, 'teacherUid');
                const CHUNK = 10;
                const fetchTypedEvents = async (eventType) => {
                    const perSessionFetch = (chunk) => Promise.all(
                        chunk.map(sid =>
                            scopeEvents(db.collection('events'))
                                .where('sessionId', '==', sid)
                                .where('eventType', '==', eventType)
                                .get()
                        )
                    );
                    const batches = [];
                    for (let i = 0; i < sessionIds.length; i += CHUNK) {
                        const chunk = sessionIds.slice(i, i + CHUNK);
                        batches.push(
                            scopeEvents(db.collection('events'))
                                .where('sessionId', 'in', chunk)
                                .where('eventType', '==', eventType)
                                .get()
                                .then(snap => [snap])
                                .catch(err => {
                                    if (err && err.code === 'failed-precondition') {
                                        console.warn(`[Grading] No composite index for sessionId+eventType (${eventType}); falling back to sessionId-only query.`);
                                        return scopeEvents(db.collection('events'))
                                            .where('sessionId', 'in', chunk)
                                            .get()
                                            .then(snap => [snap])
                                            .catch(err2 => {
                                                if (err2 && err2.code === 'failed-precondition') {
                                                    console.warn('[Grading] sessionId-in fallback also unindexed; using per-session queries.');
                                                    return perSessionFetch(chunk);
                                                }
                                                throw err2;
                                            });
                                    }
                                    throw err;
                                })
                        );
                    }
                    const results = (await Promise.all(batches)).flat();
                    // Dedupe by stable event identity: the live stream and the
                    // localStorage replay can both persist the same logical
                    // event (random doc ids). Keep the lexicographically-
                    // smallest doc id so the SAME copy wins on every load
                    // (gradingDecisions are keyed by doc id) — but remember
                    // EVERY copy's doc id on the kept event. A grade written
                    // while only copy X existed lives at gradingDecisions/X;
                    // if the device's later replay mints copy Y < X, the
                    // dedupe would switch to Y and the graded report silently
                    // reverted to Pending with its grade unreachable. The
                    // docIds list lets the decision join follow the logical
                    // event across every copy, whenever each was minted.
                    const byIdentity = new Map();
                    results.forEach(snap => {
                        window.MarsErasure.keep(snap.docs).forEach(doc => {
                            const e = { id: doc.id, ...doc.data() };
                            if (e.eventType !== eventType) return; // idempotent (covers fallback)
                            const key = e.eventId
                                || `${e.sessionId}:${e.data && e.data.locationIndex}:${e.timestamp}`;
                            const prev = byIdentity.get(key);
                            const docIds = prev
                                ? (prev.docIds.includes(e.id) ? prev.docIds : prev.docIds.concat(e.id))
                                : [e.id];
                            const kept = (!prev || e.id < prev.id) ? e : prev;
                            kept.docIds = docIds;
                            byIdentity.set(key, kept);
                        });
                    });
                    return [...byIdentity.values()];
                };

                // The Week-0 training scenario is excluded from all scoring,
                // so its reports never reach the grading lists. Same rule as
                // the standings (LeaderboardSystem.isPracticeScenario); the
                // research export keeps the rows, labelled week 0.
                // Copies out, so nothing downstream can change what is kept.
                const readTypedEvents = async (eventType) => {
                    if (!_reads.events[eventType]) _reads.events[eventType] = await fetchTypedEvents(eventType);
                    return _reads.events[eventType].map(e => Object.assign({}, e));
                };
                _mcGradingReads = _reads;

                const isPracticeSession = (sid) => {
                    const scen = (sessionById[sid] || {}).scenarioId;
                    return (window.LeaderboardSystem && typeof window.LeaderboardSystem.isPracticeScenario === 'function')
                        ? window.LeaderboardSystem.isPracticeScenario(scen)
                        : String(scen || '').indexOf('week0-') === 0;
                };
                const events = (await readTypedEvents('writing_submission'))
                    .filter(e => !isPracticeSession(e.sessionId));

                if (events.length === 0) {
                    // Load-ticket guard — same reason as the sessionIds empty state.
                    if (_stale()) return;
                    pendingEl.innerHTML = `<p>${hubT('hub.mc.grading.noSubs', 'No writing submissions.')}</p>`;
                    gradedEl.innerHTML = '';
                    return;
                }

                // Stable team key for a session: prefer the roster team id,
                // then a real team name, and only fall back to the individual
                // pseudonym when the session carries no team at all. Used to
                // join records that live on DIFFERENT sessions but belong to
                // the same team (see auto-grade overlay below).
                const teamKeyFor = (sess, pid) => (sess && sess.teamId)
                    || (sess && sess.teamName && sess.teamName !== 'Unknown Team' ? sess.teamName : null)
                    || pid;

                // AUTO-GRADE OVERLAY. The CASES auto-check emits one
                // `cases_info_integration_validation` event per report carrying
                // the integration score + the factual / open / integration
                // breakdown. Joining it lets the teacher confirm a suggested
                // grade instead of reading raw report templates.
                //
                // The auto-check runs on the SUBMITTER's device, but the
                // writing_submission is finalised by the transaction WINNER
                // (app.js _onPendingSubmissionFinalized) — a possibly different
                // teammate on a different session. So we key primarily by
                // TEAM+SCENARIO+location (stable across teammates) and keep a
                // session+scenario+location fallback. Latest wins. Best effort
                // — a failure here never blocks the grading list.
                //
                // Both keys carry the scenario: the team key is stable for the
                // WHOLE STUDY (teamKeyFor prefers sess.teamId, read from the
                // persistent marsvet-team blob). The validation event itself
                // carries no scenario, and the validation query spans every
                // week of the class. Every shipped scenario has locations 0
                // and 1, so without the scenario one team's 14 reports across
                // weeks 0-6 would collapse onto two keys — `t:T001::0` and
                // `t:T001::1` — each holding only the LATEST week. The
                // grouping below IS scenario-scoped, so every older card would
                // show the newest week's auto-check, and gradeTeamReport
                // passes that number as the PRE-FILLED default of the grade
                // prompt, which Enter would record and export as the older
                // week's grade.
                //
                // The raw session.scenarioId on both sides, never the display
                // value below — that one falls back to a translated "Unknown",
                // so an EN and an EL teacher would compute different keys for
                // the same session.
                const autoGrades = new Map();
                try {
                    const agEvents = await readTypedEvents('cases_info_integration_validation');
                    agEvents.forEach(e => {
                        const d = e.data || {};
                        const loc = d.locationIndex;
                        if (loc === undefined || loc === null) return;
                        const sess = sessionById[e.sessionId] || {};
                        const tMs = e.timestamp && typeof e.timestamp.toDate === 'function'
                            ? e.timestamp.toDate().getTime()
                            : (e.timestamp ? new Date(e.timestamp).getTime() : 0);
                        const entry = {
                            _tMs: tMs,
                            score: typeof d.score === 'number' ? d.score : null,
                            graded: d.graded || null,
                            // Uncheckable locations emit an event too, so the
                            // teacher gets a row and not a blank. `unvalidated`
                            // means "could not be checked", NOT "scored 50%",
                            // and the suggestion must say so rather than
                            // presenting the cap as a grade.
                            unvalidated: d.unvalidated === true,
                            factualCorrect: d.factualCorrect, factualTotal: d.factualTotal,
                            openEarned: d.openEarned, openTotal: d.openTotal,
                            integrationMatched: d.integrationMatched, integrationTotal: d.integrationTotal,
                        };
                        const scen = sess.scenarioId || '';
                        const keys = [
                            `t:${teamKeyFor(sess, e.participantId)}::${scen}::${loc}`,
                            `s:${e.sessionId}::${scen}::${loc}`,
                        ];
                        keys.forEach(key => {
                            const prev = autoGrades.get(key);
                            if (!prev || tMs >= prev._tMs) autoGrades.set(key, entry);
                        });
                    });
                } catch (agErr) {
                    console.warn('[Grading] auto-grade overlay unavailable:', agErr);
                }

                // Step 3: fetch the signed-in teacher's grading decisions, keyed by
                // the graded event's doc id. The join below looks up every
                // duplicate copy's doc id — the decision may have been written
                // under whichever copy was the kept one at grading time.
                //
                // Through the same scoper as the queries above, not by doc id.
                // firestore.rules gives a teacher only the decisions stamped
                // with their own teacherUid, and the read the scoped query replaced — the
                // event doc ids in chunks of 10 — cannot satisfy that:
                // measured on the emulator, a doc-id query is judged document
                // by document, and an ungraded report has no decision doc, so
                // any chunk holding one was refused whole and the pane showed
                // "Submissions could not be loaded". Adding the teacherUid
                // filter to it did not help; the equality on the stamp alone
                // is the shape the rule accepts, as for sessions and events.
                //
                // It reads every decision the teacher has made, in every
                // class, rather than the selected class's only; the join ignores the
                // rest. A decision saved before the stamp existed carries no
                // teacherUid and is not returned (an admin still sees it in
                // the analytics dashboard).
                const decisions = {};
                const decSnap = await scopeToSelf(db.collection('gradingDecisions'), 'teacherUid').get();
                decSnap.docs.forEach(d => { decisions[d.id] = d.data(); });

                // Step 4: merge events with decisions into a single view model.
                const enriched = events.map(e => {
                    const dec = decisions[e.id]
                        || (e.docIds || []).map(id => decisions[id]).find(Boolean)
                        || null;
                    const session = sessionById[e.sessionId] || {};
                    return {
                        id: e.id,
                        who: e.participantId || hubT('hub.mc.grading.unknown', 'Unknown'),
                        // Team identity for TEAM-LEVEL grading. The event only
                        // carries the submitter's pseudonym; the team lives on
                        // the session doc (la-module startSession). A missing or
                        // placeholder team name is treated as "no team".
                        teamName: (session.teamName && session.teamName !== 'Unknown Team')
                            ? session.teamName : null,
                        teamId: session.teamId || null,
                        timestamp: e.timestamp,
                        scenarioId: session.scenarioId || hubT('hub.mc.grading.unknown', 'Unknown'),
                        locationIndex: e.data && e.data.locationIndex,
                        // Auto-grade for the report, joined from the CASES
                        // validation event: team+scenario+location first
                        // (survives a teammate finalising on another session),
                        // else the exact session+scenario+location. The RAW
                        // scenarioId, not the translated display value above.
                        autoGrade: (() => {
                            const loc = e.data && e.data.locationIndex;
                            const scen = session.scenarioId || '';
                            return autoGrades.get(`t:${teamKeyFor(session, e.participantId)}::${scen}::${loc}`)
                                || autoGrades.get(`s:${e.sessionId}::${scen}::${loc}`) || null;
                        })(),
                        text: (e.data && e.data.responseText) || '',
                        wordCount: (e.data && e.data.wordCount) || 0,
                        graded: !!(dec && dec.graded),
                        grade: dec ? dec.grade : null,
                        feedback: dec ? dec.feedback : null,
                        gradedAt: dec ? dec.gradedAt : null,
                        gradedBy: dec && dec.teacherUid && dec.teacherUid === _selfUid
                            ? hubT('hub.mc.grading.you', 'you') : (dec ? dec.gradedBy : null),
                    };
                }).sort((a, b) => {
                    const ta = a.timestamp && typeof a.timestamp.toDate === 'function' ? a.timestamp.toDate().getTime() :
                               (a.timestamp ? new Date(a.timestamp).getTime() : 0);
                    const tb = b.timestamp && typeof b.timestamp.toDate === 'function' ? b.timestamp.toDate().getTime() :
                               (b.timestamp ? new Date(b.timestamp).getTime() : 0);
                    return tb - ta;
                });

                // Minimal HTML-escape for fields that land in innerHTML below:
                // & < > only, as it always has been.
                const esc = (val) => MV.html.escape(val, { quote: false, apostrophe: false });
                const tsMs = (ts) => ts && typeof ts.toDate === 'function'
                    ? ts.toDate().getTime()
                    : (ts ? new Date(ts).getTime() : 0);
                // In the teacher's language (js/i18n-core.js): Greek on a
                // 24-hour clock, English in the browser's English format.
                const fmtStamp = (d) => (window.MarsI18n && typeof MarsI18n.formatDateTime === 'function')
                    ? MarsI18n.formatDateTime(d) : new Date(d).toLocaleString();
                const fmtWhen = (ts) => ts && typeof ts.toDate === 'function'
                    ? fmtStamp(ts.toDate())
                    : (ts ? fmtStamp(ts) : hubT('hub.mc.grading.unknownTime', 'Unknown time'));

                // ── TEAM-LEVEL GROUPING ──────────────────────────────────
                // A collaborative report is ONE shared artifact per
                // (team, scenario, location). Whoever tapped submit stamped
                // their own pseudonym on the event, but the grade belongs to
                // the whole team — collaborative success/failure is shared.
                // We group every submission by its team's report, grade the
                // report once, and fan that one decision out to each
                // contributor's event (gradeTeamReport below).
                const groupsMap = new Map();
                enriched.forEach(s => {
                    const teamKey = s.teamId || s.teamName || s.who;
                    const gkey = `${teamKey}||${s.scenarioId}||${s.locationIndex}`;
                    let g = groupsMap.get(gkey);
                    if (!g) {
                        g = { teamName: s.teamName, teamKey, scenarioId: s.scenarioId, locationIndex: s.locationIndex, subs: [] };
                        groupsMap.set(gkey, g);
                    }
                    // A team name learned from any sibling submission wins over
                    // a null (some sessions may not have stamped the team yet).
                    if (!g.teamName && s.teamName) g.teamName = s.teamName;
                    g.subs.push(s);
                });

                // A newer load started while the current load's queries were in
                // flight: its results own the gids now; drop the stale results.
                if (_stale()) return;

                // Short, stable ids so grade buttons reference a group without
                // leaking the composite key into markup. Rebuilt every load.
                window._mcGradingGroups = {};
                const groups = [...groupsMap.values()].map((g, i) => {
                    g.subs.sort((a, b) => tsMs(b.timestamp) - tsMs(a.timestamp));
                    const canonical = g.subs[0] || {};          // latest report text
                    // Named for the class's own teacher outside a study.
                    const contributors = [...new Set(g.subs.map(s => mcGradingStudentName(s.who, s.teamId, selected)).filter(Boolean))];
                    const eventIds = g.subs.map(s => s.id);
                    const allGraded = g.subs.every(s => s.graded);
                    const gradedRef = g.subs.find(s => s.graded) || null;
                    // One auto-grade for the team report: prefer the canonical
                    // submission's, else any sibling that carries one.
                    const autoGrade = (canonical && canonical.autoGrade)
                        || g.subs.map(s => s.autoGrade).find(Boolean) || null;
                    // `unvalidated` means "could not be checked",
                    // NOT "scored N%". Its capped score (≤ 0.5) must never be
                    // pre-filled as a numeric suggestion: a custom scene with
                    // no answer key would suggest ≤ 50/100 for every report,
                    // and a teacher confirming records the cap as the grade.
                    const suggested = (autoGrade && typeof autoGrade.score === 'number' && !autoGrade.unvalidated)
                        ? String(Math.round(autoGrade.score * 100)) : '';
                    const gid = 'g' + i;
                    window._mcGradingGroups[gid] = {
                        eventIds,
                        teamName: g.teamName || null,
                        teamId: (g.teamKey && g.teamKey !== canonical.who) ? g.teamKey : null,
                        suggested,
                        // A graded report's own grade and feedback, so "Change
                        // grade" opens with them.
                        current: (allGraded && gradedRef && gradedRef.grade) ? String(gradedRef.grade) : '',
                        currentFeedback: (allGraded && gradedRef && gradedRef.feedback) ? String(gradedRef.feedback) : '',
                        // WHICH report the grade is for. The
                        // hub grades one team report per scenario+location, but
                        // the decision doc recorded only the team, so the
                        // gradebook could not tell "two reports, two grades"
                        // from "two graders, one report" and called both a
                        // conflict. Carried here because the writer reads the
                        // _mcGradingGroups entry, not the group it came from.
                        scenarioId: g.scenarioId || null,
                        locationIndex: (typeof g.locationIndex === 'number') ? g.locationIndex : null,
                    };
                    return {
                        gid, teamName: g.teamName, scenarioId: g.scenarioId, locationIndex: g.locationIndex,
                        canonical, contributors, count: g.subs.length, allGraded, autoGrade,
                        grade: gradedRef ? gradedRef.grade : null,
                        feedback: gradedRef ? gradedRef.feedback : null,
                        gradedAt: gradedRef ? gradedRef.gradedAt : null,
                        gradedBy: gradedRef ? gradedRef.gradedBy : null,
                    };
                });

                const pending = groups.filter(g => !g.allGraded);
                const graded = groups.filter(g => g.allGraded);

                const teamLabelOf = (g) => esc(g.teamName || hubT('hub.mc.grading.teamUnnamed', 'Team (unnamed)'));
                const metaLineOf = (g) => {
                    const scenario = esc(mcScenarioDisplayName(g.scenarioId));
                    // Numbers only: both come from the event's untyped data
                    // map, which any student can write, and land in innerHTML.
                    const loc = (Number.isInteger(g.locationIndex) && g.locationIndex >= 0)
                        ? (g.locationIndex + 1) : hubT('hub.mc.grading.unknown', 'Unknown');
                    const wcRaw = g.canonical ? Number(g.canonical.wordCount) : 0;
                    const wc = (Number.isFinite(wcRaw) && wcRaw > 0) ? Math.round(wcRaw) : 0;
                    return `${hubT('hub.mc.grading.lblScenario', 'Scenario:')} ${scenario} | ${hubT('hub.mc.grading.lblLocation', 'Station:')} ${loc} | ${wc} ${wc === 1 ? hubT('hub.mc.grading.word', 'word') : hubT('hub.mc.grading.words', 'words')}`;
                };
                const contribLineOf = (g) => {
                    const who = esc(g.contributors.join(', ')) || hubT('hub.mc.grading.unknown', 'Unknown');
                    const multi = g.count > 1
                        ? ` · ${g.count} ${hubT('hub.mc.grading.submissions', 'submissions')}`
                        : '';
                    return `${hubT('hub.mc.grading.submittedBy', 'Submitted by:')} ${who}${multi}`;
                };
                // The auto-check's suggestion + breakdown, shown so the teacher
                // confirms/edits a grade rather than scoring raw text by hand.
                const autoGradeBlockOf = (g) => {
                    const a = g.autoGrade;
                    if (!a || typeof a.score !== 'number') return '';
                    // An unvalidated result has no percentage to
                    // show: the auto-check had nothing to check the report
                    // against. Saying so beats anchoring the teacher to a cap.
                    if (a.unvalidated) {
                        return `
                        <div style="background: #EEF6FF; border: 1px solid #CADEF5; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
                            <div style="font-size: 0.85rem;"><strong>${hubT('hub.mc.grading.agSuggest', 'Auto-grade suggestion:')}</strong> ${hubT('hub.mc.grading.agUnvalidated', 'none — the report could not be auto-checked. Grade it by hand.')}</div>
                        </div>`;
                    }
                    const pct = Math.round(a.score * 100);
                    const parts = [];
                    if (a.factualTotal > 0) parts.push(`${hubT('hub.mc.grading.agFacts', 'Facts')} ${a.factualCorrect}/${a.factualTotal}`);
                    if (a.openTotal > 0) parts.push(`${hubT('hub.mc.grading.agOpen', 'Open')} ${a.openEarned}/${a.openTotal}`);
                    if (a.integrationTotal > 0) parts.push(`${hubT('hub.mc.grading.agRoles', 'Roles integrated')} ${a.integrationMatched}/${a.integrationTotal}`);
                    const est = (a.graded !== 'answers')
                        ? ` <span style="color: var(--text-light); font-style: italic;">${hubT('hub.mc.grading.agEstimate', '(estimate — no answer key)')}</span>`
                        : '';
                    const breakdown = parts.length
                        ? `<div style="font-size: 0.8rem; color: var(--text-light); margin-top: 2px;">${esc(parts.join(' · '))}</div>`
                        : '';
                    return `
                        <div style="background: #EEF6FF; border: 1px solid #CADEF5; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
                            <div style="font-size: 0.85rem;"><strong>${hubT('hub.mc.grading.agSuggest', 'Auto-grade suggestion:')}</strong> ${pct}/100${est}</div>
                            ${breakdown}
                        </div>`;
                };

                if (pending.length === 0) {
                    pendingEl.innerHTML = `<p>${hubT('hub.mc.grading.noPending', 'No pending submissions to grade.')}</p>`;
                } else {
                    pendingEl.innerHTML = pending.map(g => {
                        const when = fmtWhen(g.canonical && g.canonical.timestamp);
                        return `
                            <div class="mc-grade-card" style="background: white; padding: 15px; border-radius: 8px; margin-bottom: 10px; border-left: 4px solid var(--accent);">
                                <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                                    <strong>👥 ${teamLabelOf(g)}</strong>
                                    <span style="font-size: 0.8rem; color: var(--text-light);">${when}</span>
                                </div>
                                <div style="font-size: 0.82rem; color: var(--text-light); margin-bottom: 6px;">${contribLineOf(g)}</div>
                                <div style="font-size: 0.9rem; color: var(--text-light); margin-bottom: 10px;">${metaLineOf(g)}</div>
                                ${autoGradeBlockOf(g)}
                                <!-- Was max-height:100px; overflow-y:auto, which clipped
                                     the report after a few lines: "EXPLANATION FOR CUSTOMER..." and
                                     "WHY THIS MATTERS..." were unreachable without scrolling a box
                                     smaller than one section. A teacher grading the work needs to
                                     read all of it. It also lacked white-space:pre-wrap that the
                                     graded view below has, so the report's own line breaks were
                                     collapsed into a single paragraph — the sections ran together
                                     even within the sliver that was visible. -->
                                ${mcRenderAnswerMirror(g.canonical && g.canonical.text, g.scenarioId, g.locationIndex)}
                                <button class="btn btn-primary btn-sm" data-gid="${mcV2Escape(g.gid)}" data-on-click="gradeTeamReport(this.dataset.gid)">${hubT('hub.mc.grading.gradeTeamBtn', 'Grade team report')}</button>
                            </div>
                        `;
                    }).join('');
                }

                if (graded.length === 0) {
                    gradedEl.innerHTML = `<p>${hubT('hub.mc.grading.noGraded', 'No graded submissions.')}</p>`;
                } else {
                    // The list was `graded.slice(0, 10)` with nothing to
                    // say so. A class of eight teams over six weeks has
                    // ~48 graded reports; the teacher saw ten and had no
                    // indication the rest existed, let alone a way to reach
                    // them. Silently truncated data on a grading surface is
                    // the same class as the silent grade save: the screen looked
                    // complete and was not.
                    //
                    // The cap stays by default — every entry carries the full
                    // report text — but it is now VISIBLE and reversible.
                    const GRADED_PAGE = 10;
                    const showAll = !!window._mcGradedShowAll;
                    const shown = showAll ? graded : graded.slice(0, GRADED_PAGE);
                    const countLine = (graded.length > GRADED_PAGE)
                        ? `<p style="font-size:0.85rem;color:var(--text-light);margin-bottom:10px;display:flex;align-items:center;gap:10px;">
                               <span>${(showAll
                                   ? hubT('hub.mc.grading.showingAll', 'Showing all {n} graded reports.')
                                   : hubT('hub.mc.grading.showingSome', 'Showing the {shown} most recent of {n} graded reports.')
                                       .replace('{shown}', String(GRADED_PAGE))
                                 ).replace('{n}', String(graded.length))}</span>
                               <button class="btn btn-secondary btn-sm" data-on-click="mcToggleGradedShowAll()">${showAll
                                   ? hubT('hub.mc.grading.showFewer', 'Show fewer')
                                   : hubT('hub.mc.grading.showAll', 'Show all')}</button>
                           </p>`
                        : `<p style="font-size:0.85rem;color:var(--text-light);margin-bottom:10px;">${
                               (graded.length === 1
                                   ? hubT('hub.mc.grading.showingCountOne', '1 graded report.')
                                   : hubT('hub.mc.grading.showingCount', '{n} graded reports.')
                                       .replace('{n}', String(graded.length)))}</p>`;
                    gradedEl.innerHTML = countLine + shown.map(g => {
                        const grade = esc(g.grade || hubT('hub.mc.grading.gradedBadge', 'Graded'));
                        const feedback = esc(g.feedback) || `<em>${hubT('hub.mc.grading.noFeedback', 'No feedback was recorded.')}</em>`;
                        return `
                            <details class="mc-grade-card" style="background: white; padding: 15px; border-radius: 8px; margin-bottom: 10px;">
                                <summary style="cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 10px; list-style: none;">
                                    <strong>👥 ${teamLabelOf(g)}</strong>
                                    <span style="display: inline-flex; align-items: center; gap: 8px;">
                                        <span style="background: var(--secondary); color: white; padding: 2px 8px; border-radius: 6px; font-size: 0.8rem;">
                                            ${grade}
                                        </span>
                                        <span style="font-size: 0.78rem; color: var(--text-light); text-decoration: underline;">${hubT('hub.mc.grading.review', 'Review')}</span>
                                    </span>
                                </summary>
                                <div style="margin-top: 12px;">
                                    <div style="font-size: 0.82rem; color: var(--text-light); margin-bottom: 8px;">${contribLineOf(g)}</div>
                                    <div style="font-size: 0.85rem; color: var(--text-light); margin-bottom: 8px;">
                                        ${metaLineOf(g)} | ${hubT('hub.mc.grading.lblSubmitted', 'Submitted:')} ${fmtWhen(g.canonical && g.canonical.timestamp)}
                                    </div>
                                    ${autoGradeBlockOf(g)}
                                    ${mcRenderAnswerMirror(g.canonical && g.canonical.text, g.scenarioId, g.locationIndex)}
                                    <div style="font-size: 0.85rem;">
                                        <strong>${hubT('hub.mc.grading.lblFeedback', 'Feedback:')}</strong> ${feedback}
                                    </div>
                                    <div style="font-size: 0.78rem; color: var(--text-light); margin-top: 6px;">
                                        ${hubT('hub.mc.grading.lblGradedAt', 'Graded:')} ${fmtWhen(g.gradedAt)}${g.gradedBy ? ' · ' + esc(g.gradedBy) : ''}
                                    </div>
                                    <button class="btn btn-secondary btn-sm" style="margin-top: 10px;" data-gid="${mcV2Escape(g.gid)}" data-on-click="gradeTeamReport(this.dataset.gid)">${hubT('hub.mc.grading.changeGradeBtn', 'Change grade')}</button>
                                </div>
                            </details>
                        `;
                    }).join('');
                }
                // What names the students above (mcGradingStudentName), the
                // class's teams and its student list, is read when its Teams
                // tab opens. A teacher who comes straight to Grading gets both
                // read here, once per class outside a study, and only while a
                // submitter is still shown by a pseudonym; the cards are drawn
                // again only when a name has come in, so a card the teacher is
                // reading is not redrawn for nothing.
                const _asked = (window.__mcGradingNamesAsked = window.__mcGradingNamesAsked || {});
                const _pins = (typeof getConditionAssignments === 'function') ? (getConditionAssignments() || {}) : {};
                const _unknown = hubT('hub.mc.grading.unknown', 'Unknown');
                const _unnamed = enriched.filter(s => s && s.who && s.who !== _unknown
                    && mcGradingStudentName(s.who, s.teamId, selected) === s.who);
                if (!_asked[selected] && !_pins[selected] && _unnamed.length) {
                    _asked[selected] = true;
                    const jobs = [];
                    if (window.MCStudentRoster && MCStudentRoster._students === null && !MCStudentRoster._loading
                        && typeof MCStudentRoster._load === 'function') jobs.push(MCStudentRoster._load());
                    const _spec = (window.AppState && AppState.getSelectedClassSpecId) ? AppState.getSelectedClassSpecId() : null;
                    if (_spec && window.TeamManager && typeof TeamManager.refreshClassTeamsFromCloud === 'function') {
                        jobs.push(TeamManager.refreshClassTeamsFromCloud(_spec));
                    }
                    if (jobs.length) {
                        Promise.all(jobs.map(j => Promise.resolve(j).catch(() => null))).then(() => {
                            const still = window.AppState ? AppState.getSelectedClassName() : null;
                            const named = _unnamed.some(s => mcGradingStudentName(s.who, s.teamId, selected) !== s.who);
                            if (named && still === selected && mcActiveSubtab === 'grading' && !_stale()) mcLoadPendingSubmissions({ reuseReads: true });
                        });
                    }
                }
            } catch (error) {
                console.error('Error loading class submissions:', error);
                // Load-ticket guard — a slow older load's ERROR must not paint over a
                // newer load's rows either.
                if (_stale()) return;
                pendingEl.innerHTML = `<p style="color: #8E2F26;">${hubT('hub.mc.grading.loadError', 'Submissions could not be loaded. Please refresh and try again.')}</p>`;
                gradedEl.innerHTML = '';
            }
        }

        function mcInit() {
            if (mcInitialized) return;
            if (!window.AppState) return;
            mcInitialized = true;

            // Restore any persisted class selection; if that class has since
            // been deleted, restoreFromStorage silently clears it.
            try { AppState.restoreFromStorage(); } catch (e) { /* ignore */ }

            // A link back from the live dashboard names the class's tab to
            // open: hub.html#class-session ("← Back to <class>", "Start a new
            // session") or #class-grading ("Open grading" after End). The
            // dashboard has already made that class the chosen one.
            try {
                const asked = /^#class-(settings|teams|session|grading)$/.exec(window.location.hash || '');
                if (asked) mcActiveSubtab = asked[1];
            } catch (e) { /* no address to read: the default tab */ }

            // Subscribe to future selection changes so the header + Class
            // screen refresh automatically.
            AppState.onClassChange(() => {
                mcRenderDetailHeader();
                mcV2ApplyMode();
            });

            mcRenderClassList();
            mcRenderDetailHeader();
            mcV2ApplyMode();
        }

        document.addEventListener('DOMContentLoaded', () => {
            mcInit();
        });

        // ======================================================================
        // Class detail view (My Classes).
        //
        // A persistent tab strip (#mc-class-tabs, Google Classroom style)
        // navigates between Teams · Session · Grading · Settings — what a
        // lesson needs first, Settings last. There is no separate "overview"
        // dashboard; each tab is a real section pane (mc-sub-*). A class
        // opens on Teams, or on Session while its lesson runs
        // (mcDefaultTabFor).
        //
        // ======================================================================

        // Apply the current view state to the DOM. With a class selected, the
        // tab strip + active section pane own the view; the mc-v2-class-screen
        // element is used only for the no-class empty state.
        //
        // Wrapped end-to-end in try/catch so a render failure (e.g. a
        // helper that suddenly returns undefined) surfaces something
        // visible in the panel rather than leaving the teacher staring
        // at a blank page.
        function mcV2ApplyMode() {
            try { mcSyncAttnRail(); } catch (e) { /* the rail follows the next session update */ }
            try {
                const screen = document.getElementById('mc-v2-class-screen');
                const panes = document.querySelectorAll('#my-classes .mc-subtab-content');
                if (!screen) return;

                const selected = window.AppState ? AppState.getSelectedClassName() : null;
                mcMarkClassOpen(selected);

                if (!selected) {
                    screen.style.display = 'block';
                    screen.innerHTML = mcV2EmptyStateHTML();
                    panes.forEach(p => { p.style.display = 'none'; p.classList.remove('active'); });
                    mcV2RenderClassTabs();
                    return;
                }

                // Keep the revision marker in step with the class's week
                // (auto-opens free revisit once the class reaches its final
                // week). Previously done inside the dashboard renderer.
                try {
                    const cls = (typeof getClasses === 'function')
                        ? (getClasses() || []).find(c => c && c.name === selected) : null;
                    if (cls) mcSyncRevisionForClass(cls);
                } catch (e) { /* non-fatal */ }

                // A class is selected → hide the empty-state holder; the tab
                // strip drives which section pane shows.
                screen.style.display = 'none';
                if (!mcActiveSubtab) mcActiveSubtab = mcDefaultTabFor(selected);
                mcV2RenderClassTabs();
                mcSwitchSubtab(mcActiveSubtab);
            } catch (err) {
                console.error('[mcV2ApplyMode] failed:', err);
                mcV2RenderError(err);
            }
        }

        // Visible fallback when the Class screen render throws. Without
        // the fallback the panel silently goes blank (as the headline card
        // once did for newly-created classes).
        function mcV2RenderError(err) {
            const screen = document.getElementById('mc-v2-class-screen');
            if (!screen) return;
            screen.style.display = 'block';
            const msg = (err && (err.message || String(err))) || hubT('hub.common.unknownError', 'unknown error');
            screen.innerHTML = `
                <div style="padding: 20px; background: #FBF1F0; border: 1px solid #fecaca; border-radius: 6px; color: #96201A;">
                    <strong>${hubT('hub.mc.cls.renderError', 'Could not render the Class screen.')}</strong>
                    <div style="margin-top: 8px; font-size: 0.85rem; font-family: monospace; white-space: pre-wrap;">${mcV2Escape(msg)}</div>
                    <div style="margin-top: 8px; font-size: 0.8rem;">${hubT('hub.mc.cls.renderErrorHint', 'Open the browser console for the full stack trace.')}</div>
                </div>
            `;
        }

        function mcV2EmptyStateHTML() {
            return `
                <div class="mc-empty-state" style="padding: 40px 24px; text-align: center; background: white; border: 1px dashed #E1E7ED; border-radius: var(--radius); max-width: 520px; margin: 0 auto;">
                    <div style="font-size: 2.5rem; margin-bottom: 12px;"><span class="micon micon-book-open" aria-hidden="true"></span></div>
                    <h3 style="margin: 0 0 8px 0;">${hubT('hub.mc.cls.noClass', 'No class selected')}</h3>
                    <p style="color: var(--text-light); margin: 0;">
                        ${hubT('hub.mc.cls.noClassDesc', 'Weeks, sessions, teams, and grading for a class are all managed here once you select one.')}
                    </p>
                </div>
            `;
        }

        // Escape HTML for safe use inside innerHTML string interpolation. '
        // stays as it is, as it always has: forty-odd call sites use it.
        function mcV2Escape(s) {
            return MV.html.escape(s, { apostrophe: false });
        }

        // Back-compat shim. The class detail view no longer has a separate
        // "overview" dashboard (it duplicated the Teams / Session / Grading
        // tabs). The tab strip + the active section pane own the view now, so
        // the shim just refreshes whatever section is open. Kept because many
        // callers (new-class flow, week unlock, reset sandbox, language
        // change) still call it to "re-render the class screen".
        function mcV2RenderClassScreen() {
            try {
                const selected = window.AppState ? AppState.getSelectedClassName() : null;
                if (!selected) { mcV2ApplyMode(); return; }
                mcV2RenderClassTabs();
                mcRenderActiveSubtab();
            } catch (err) {
                console.error('[mcV2RenderClassScreen] failed:', err);
                mcV2RenderError(err);
            }
        }

        // (mcV2RenderClassScreenImpl + mcV2LoadGradingCount removed: the
        // overview dashboard they rendered is gone — see mcV2RenderClassScreen
        // shim above and the Settings/Teams/Session/Grading tab panes.)

        function mcV2InferTrack(className) {
            if (!className) return null;
            const lower = String(className).toLowerCase();
            if (lower.includes('hvac')) return 'hvac';
            if (lower.includes('tourism') || lower.includes('tour')) return 'tourism';
            // Teacher-created subjects: match the class name against each
            // registry subject's short code or name ("AUTO Spring" →
            // subj-automotive-service). Built-ins matched above keep their
            // legacy track keys.
            if (window.SubjectsRegistry) {
                const custom = SubjectsRegistry.list().find(s => {
                    if (s.builtin) return false;
                    const code = String(s.shortCode || '').toLowerCase();
                    const nameEn = String((s.name && s.name.en) || '').toLowerCase();
                    const nameEl = String((s.name && s.name.el) || '').toLowerCase();
                    return (code && lower.includes(code)) ||
                        (nameEn && lower.includes(nameEn)) ||
                        (nameEl && lower.includes(nameEl));
                });
                if (custom) return custom.id;
            }
            return null;
        }

        // Advance the selected class's current week by one (class-wide unlock).
        // Persists through the same saveClasses() path the Settings sub-tab
        // uses, so the Firestore mirror at settings/classes updates too.
        async function mcV2UnlockNextWeek() {
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) return;
            const classes = getClasses() || [];
            const idx = classes.findIndex(c => c && c.name === selected);
            if (idx === -1) return;
            const current = Number.isInteger(classes[idx].week) ? classes[idx].week : 1;
            if (current >= 6) return;
            classes[idx].week = current + 1;
            await saveClasses(classes, classes[idx]);
            mcRenderClassList();
            mcRenderDetailHeader();
            mcV2RenderClassScreen();
            mcSyncRevisionForClass(classes[idx]);
        }
        window.mcV2UnlockNextWeek = mcV2UnlockNextWeek;

        // Revision mode is per student now (the app opens it once a student has
        // finished every week), so no class-wide marker is published. This only
        // removes any classSessions/revision_<classId> doc an earlier build
        // left behind: such a doc opens free, untimed browsing for every class
        // that shares the id, and classroom ids are not unique across teachers.
        // Idempotent, so it is safe to call on every class render.
        async function mcSyncRevisionForClass(cls) {
            if (!cls || !db) return;
            // LOOKUP ONLY — never getClassroomPseudoId, which allocates, on a
            // path that runs on every class render.
            const classId = cls.specId || (cls.name && typeof PseudonymisedIds !== 'undefined' && PseudonymisedIds
                && typeof PseudonymisedIds.lookupClassroomPseudoId === 'function'
                ? PseudonymisedIds.lookupClassroomPseudoId(cls.name) : null);
            if (!classId) return;
            try {
                await db.collection('classSessions').doc('revision_' + classId).delete().catch(() => {});
            } catch (e) { console.warn('[revision] sync failed:', e); }
        }
        window.mcSyncRevisionForClass = mcSyncRevisionForClass;

        // App-native dialogs (mvConfirm / mvAlert / mvPrompt / mvToast) now live
        // in js/ui-dialogs.js (loaded in the head), shared with the student app.

        // Testing-sandbox reset: wipe every key the student app writes during
        // a session so the next demo cycle starts clean (no leftover team,
        // role, response, leaderboard snapshot, LA event, etc.). Guarded to
        // the synthesised Default Class so a teacher can't fat-finger it on
        // a real class. Class definitions, week pointer, language, and font
        // scale are preserved — those are workspace state, not session data.
        async function mcV2ResetDefaultClass() {
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            const classes = getClasses() || [];
            const cls = classes.find(c => c && c.name === selected);
            if (!cls || cls.isDefault !== true || cls.name !== 'Default Class') {
                mvToast(hubT('hub.sandbox.resetOnly', 'Reset is only available for the Default Class testing sandbox.'));
                return;
            }
            const ok = await mvConfirm(
                hubT('hub.sandbox.resetMsg', 'Clears all sandbox student data (responses, teams, roles, local analytics). Class settings are kept.'),
                { title: hubT('hub.sandbox.resetTitle', 'Reset the testing sandbox?'), okText: hubT('hub.sandbox.resetOk', 'Reset'), cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true }
            );
            if (!ok) return;

            // END THE LIVE SESSION FIRST. Otherwise "Reset sandbox" only
            // wipes localStorage — the classSessions doc in Firestore stays
            // ACTIVE, so the overview keeps showing the old session (e.g.
            // "MARS-DPGP · started 02:28 AM"), students stay gated to a
            // phantom session, and there's no way to stop it from here. The
            // sandbox has no research value, so we delete its session docs.
            try {
                if (typeof db !== 'undefined' && db) {
                    // Scoped for EVERYONE, admins included.
                    //
                    // Server-side the rules already protect a colleague's doc:
                    // `allow delete` on classSessions requires
                    // `resource.data.teacherId == request.auth.uid` and grants
                    // admins no exemption, so the server refuses a foreign
                    // delete and the `.catch(() => {})` below swallows it.
                    //
                    // It is still wrong to ask. 'Default Class' is the name the
                    // app SHIPS with, so an unscoped query would match every
                    // teacher who never renamed their sandbox, and the reset would fire a
                    // delete at each of them — silently, behind a confirm
                    // dialog that promises to clear "all sandbox student data"
                    // without saying whose. A client relying on a server rule
                    // to stop a request it should not have made is one rule
                    // change away from being destructive.
                    //
                    // (Contrast scopeResearchQuery in exportDataCSV, where the
                    // admin waiver is deliberate: that export IS the
                    // deployment-wide research dataset. The waiver belongs in
                    // the Admin tab, not in a per-class action.)
                    let q = db.collection('classSessions').where('className', '==', 'Default Class');
                    if (window.currentTeacher?.uid) {
                        q = q.where('teacherId', '==', window.currentTeacher.uid);
                    }
                    const snap = await q.get();
                    await Promise.all(snap.docs.map(d => d.ref.delete().catch(() => {})));
                }
            } catch (e) {
                console.warn('[sandbox reset] could not clear Firestore sessions:', e);
            }

            // Drop the in-memory session + its timers so the overview card and
            // the live dashboard immediately reflect "no session" — otherwise
            // the JS variable still holds the old session even after the
            // Firestore doc and localStorage are gone.
            //
            // Only when the session slot holds the SANDBOX's session. The hub
            // tracks one live session, and it may belong to a real class: the
            // in-memory drop was already gated on the name, but the timers
            // were cleared regardless (a stopped clock and no auto-lock for
            // that class), and the localStorage record was swept with the
            // marsvet- prefix below — which a dashboard tab in the same
            // browser reads as "session over" and the attention rail reads as
            // "no session". The stored record is judged by the same name, so
            // a real class's live session survives a sandbox reset intact.
            let _storedSessionIsSandbox = false;
            try {
                const _rec = JSON.parse(localStorage.getItem('marsvet-active-session') || 'null');
                _storedSessionIsSandbox = !!(_rec && _rec.className === 'Default Class');
            } catch (_) { /* unreadable record — leave it to loadActiveSession */ }
            try {
                const _memIsSandbox = typeof currentSession !== 'undefined' && currentSession &&
                    currentSession.className === 'Default Class';
                const _memIsRealClass = typeof currentSession !== 'undefined' && currentSession && !_memIsSandbox;
                if (_memIsSandbox) {
                    currentSession = null;
                    _mcLastAnnouncedState = null;   // Announce the next start afresh
                }
                if (!_memIsRealClass) {
                    if (typeof sessionAutoLockTimer !== 'undefined' && sessionAutoLockTimer) {
                        clearTimeout(sessionAutoLockTimer); sessionAutoLockTimer = null;
                    }
                    if (typeof sessionUpdateInterval !== 'undefined' && sessionUpdateInterval) {
                        clearInterval(sessionUpdateInterval); sessionUpdateInterval = null;
                    }
                }
                if (typeof mcUpdateSessionUI === 'function') mcUpdateSessionUI();
            } catch (e) { /* ignore */ }

            const PRESERVE = new Set([
                'marsvet-classes',
                'marsvet-classes-v2',
                'marsvet-selected-class',
                'marsvet-current-week',
                'marsvet_language',
                'marsvet-font-scale',
                // The stores below are SHARED across every class — bulk-deleting them
                // on a sandbox reset destroyed real classes' teams + research-id
                // mappings. Preserve them here; the sandbox's own teams are
                // removed selectively below.
                'marsvet_teams',
                'marsvet_pseudonymised_ids',
                'marsvet_hub_base_url',
                // The same shape as the two above. One blob keyed by class NAME
                // holding every class's cell of the 2x2, which the marsvet-
                // prefix sweep would delete on a reset the teacher is told
                // "Class settings are kept" about.
                //
                // Deleting it would cost, with no reload and no error: Settings
                // would read "Not assigned" for every real class;
                // mcClassPinnedCondition would return null so
                // mcReconcileClassCondition, which is pin-gated, would stop
                // restamping the cloud team docs students actually read; the
                // team-creation picker would unlock and offer only the two AR
                // arms, so a team made for a PAPER class right after a reset
                // would be minted into AR and its students would get the AR
                // shell.
                //
                // These consequences are local to the device that was reset.
                // They do not reach other devices: saveConditionAssignments
                // writes only the classes an action changes, so a save from a
                // device whose local map was just emptied leaves every other
                // class's pin in the cloud as it is, which is what stops a
                // device deleting a pin it never learned.
                'marsvet-condition-assignments',
                // Neither is sandbox data. The owner marker is what the
                // sign-in guard uses to tell that the cached classes (kept
                // above) belong to a different teacher on a shared browser;
                // swept, the next teacher passed the guard and inherited the
                // preserved selected class and arm pins. The admin verdict is
                // the signed-in teacher's own, and the LA dashboard reads it.
                'marsvet-classes-owner-uid',
                'marsvet-admin'
            ]);
            const SHOULD_REMOVE = (key) => {
                if (!key || PRESERVE.has(key)) return false;
                // The single session slot: swept only when the record it
                // holds is the sandbox's (judged above, by class name).
                if (key === 'marsvet-active-session') return _storedSessionIsSandbox;
                return key.startsWith('marsvet-')
                    || key.startsWith('marsvet_')
                    || key.startsWith('marsvet:')   // marsvet:findings:<scene>::<role> — the report draft
                    || key.startsWith('mvet:')      // mvet:tapped:<scene> — the green ✓ observation marks
                    || key.startsWith('mars-vet')
                    || key.startsWith('la_')
                    || key.startsWith('leaderboard_snapshot_');
            };

            const toRemove = [];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (SHOULD_REMOVE(key)) toRemove.push(key);
            }
            toRemove.forEach(k => localStorage.removeItem(k));

            // Remove ONLY the sandbox's teams from the shared teams store
            // (marsvet_teams holds EVERY class's teams and is now preserved
            // above, so the bulk wipe no longer destroys real classes' teams).
            // deleteTeam also clears the team's Firestore doc, which is what we
            // want for the sandbox.
            try {
                if (window.TeamManager && typeof TeamManager.getAllTeams === 'function') {
                    const sandboxSpec = (window.AppState && AppState.getSelectedClassSpecId) ? AppState.getSelectedClassSpecId() : null;
                    const ids = new Set();
                    [sandboxSpec, 'default', 'verification'].filter(Boolean).forEach(cid => {
                        (TeamManager.getAllTeams(cid) || []).forEach(t => { if (t && t.id) ids.add(t.id); });
                    });
                    ids.forEach(id => { try { TeamManager.deleteTeam(id); } catch (_) {} });
                }
            } catch (e) { console.warn('[sandbox reset] could not clear sandbox teams:', e); }

            // Also clear any matching sessionStorage (belt-and-braces).
            try {
                const ssRemove = [];
                for (let i = 0; i < sessionStorage.length; i++) {
                    const k = sessionStorage.key(i);
                    if (SHOULD_REMOVE(k)) ssRemove.push(k);
                }
                ssRemove.forEach(k => sessionStorage.removeItem(k));
            } catch (e) { /* sessionStorage unavailable — ignore */ }

            mcRenderClassList();
            mcRenderDetailHeader();
            mcV2RenderClassScreen();
            mvToast(toRemove.length === 1 ? hubT('hub.sandbox.resetDoneOne', 'Sandbox reset — cleared 1 key.') : hubT('hub.sandbox.resetDone', 'Sandbox reset — cleared {n} keys.').replace('{n}', toRemove.length));
        }
        window.mcV2ResetDefaultClass = mcV2ResetDefaultClass;

        // ----------------------------------------------------------------
        // Class-view tab strip (Google Classroom / Canvas style).
        //
        // The class detail pane is navigated by a persistent horizontal tab
        // strip (#mc-class-tabs). Tabs follow a lesson — Teams (make teams)
        // → Session (run it) → Grading — with Settings last (the New class
        // form sets a class up), and each maps 1:1 to an mc-sub-* section
        // pane. Every
        // section is one click away with the active tab underlined; there is
        // no separate "overview" tab (it only duplicated the others).
        // ----------------------------------------------------------------

        // Sections, in nav order: what a teacher does in a lesson first,
        // Settings last. Icons are all confirmed-present micons.
        const MC_CLASS_TABS = [
            { id: 'teams',    icon: 'micon-users',          key: 'hub.mc.tab.teams',    label: 'Teams' },
            { id: 'session',  icon: 'micon-play',           key: 'hub.mc.tab.session',  label: 'Session' },
            { id: 'grading',  icon: 'micon-clipboard-list', key: 'hub.mc.tab.grading',  label: 'Grading' },
            { id: 'settings', icon: 'micon-settings',       key: 'hub.mc.tab.settings', label: 'Settings' },
        ];

        // Render the tab strip. Active tab = the open section (mcActiveSubtab),
        // defaulting to Settings. Hidden entirely when no class is selected
        // (the empty state speaks for itself).
        function mcV2RenderClassTabs() {
            const nav = document.getElementById('mc-class-tabs');
            if (!nav) return;
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) {
                nav.style.display = 'none';
                nav.innerHTML = '';
                return;
            }
            const active = mcActiveSubtab || 'teams';
            nav.style.display = 'flex';
            nav.innerHTML = MC_CLASS_TABS.map(t => {
                const isActive = t.id === active;
                const label = mcV2Escape(hubT(t.key, t.label));
                return `<button type="button" role="tab" aria-selected="${isActive ? 'true' : 'false'}"`
                    + ` class="mc-class-tab${isActive ? ' mc-class-tab--active' : ''}"`
                    + ` data-tab="${mcV2Escape(t.id)}" data-on-click="mcV2ShowTab(this.dataset.tab)">`
                    + `<span class="micon ${t.icon}" aria-hidden="true"></span>`
                    + `<span class="mc-class-tab__label">${label}</span></button>`;
            }).join('');
        }
        window.mcV2RenderClassTabs = mcV2RenderClassTabs;

        // Tab click handler: make `name` the active section and show it.
        // Clicking the already-active tab just re-renders it (harmless).
        function mcV2ShowTab(name) {
            mcActiveSubtab = name;
            mcTabChosen = true;
            const screen = document.getElementById('mc-v2-class-screen');
            if (screen) screen.style.display = 'none';
            mcSwitchSubtab(name);
            mcV2RenderClassTabs();
        }
        window.mcV2ShowTab = mcV2ShowTab;

        // Back-compat aliases. Existing call sites (new-class flow, live-
        // session fallback) reference the two names; both now just route
        // through the tab strip. mcV2DeepLinkToSubtab opens a named section;
        // mcV2ReturnToClassScreen re-applies the current state.
        function mcV2DeepLinkToSubtab(name) {
            mcV2ShowTab(name);
        }
        window.mcV2DeepLinkToSubtab = mcV2DeepLinkToSubtab;

        function mcV2ReturnToClassScreen() {
            // Stale back banners from a pre-tab-strip cached build, if any.
            document.querySelectorAll('.mc-v2-back-banner').forEach(el => el.remove());
            mcV2ApplyMode();
        }
        window.mcV2ReturnToClassScreen = mcV2ReturnToClassScreen;

        // ======================================================================
        // Create Class form: name, track, condition and starting week.
        // ======================================================================

        // Rebuild the Subject/Track radio group from the Subjects registry.
        // Built-ins keep their legacy short values ('hvac'/'tourism') so
        // existing class records and the i18n descriptions stay valid;
        // teacher-created subjects use their registry id as the value.
        function mcV2RenderTrackOptions() {
            const host = document.getElementById('mc-v2-track-options');
            if (!host || !window.SubjectsRegistry) return;
            const lang = (window.HubI18n && HubI18n.getLanguage) ? HubI18n.getLanguage() : 'en';
            const legacyValue = { 'hvac-refrigeration': 'hvac', 'tourism': 'tourism' };
            const descKey = { 'hvac-refrigeration': 'hub.mc.modal.track.hvac', 'tourism': 'hub.mc.modal.track.tourism' };
            host.innerHTML = SubjectsRegistry.list().map((s, i) => {
                const value = legacyValue[s.id] || s.id;
                const label = mcV2Escape((s.name && (s.name[lang] || s.name.en)) || s.id);
                const desc = descKey[s.id]
                    ? `<span style="color: var(--text-light); font-size: 0.85rem;" data-i18n="${descKey[s.id]}"></span>`
                    : '';
                return `
                    <label style="display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid #E1E7ED; border-radius: 6px; cursor: pointer;">
                        <input type="radio" name="mc-v2-track" value="${mcV2Escape(value)}" ${i === 0 ? 'checked' : ''} />
                        <span aria-hidden="true" style="width: 10px; height: 10px; border-radius: 50%; background: ${/^#[0-9A-Fa-f]{3,8}$/.test(String(s.trackColor || '')) ? s.trackColor : '#3E4A57'}; flex-shrink: 0;"></span>
                        <span><strong>${label}</strong> ${desc}</span>
                    </label>`;
            }).join('');
            if (window.HubI18n) HubI18n.apply();
        }

        function mcV2OpenCreateClassModal() {
            const modal = document.getElementById('mc-v2-create-class-modal');
            if (!modal) return;

            // Reset form state.
            const nameInput = document.getElementById('mc-v2-new-name');
            if (nameInput) nameInput.value = '';

            mcV2RenderTrackOptions();
            const trackRadios = document.getElementsByName('mc-v2-track');
            trackRadios.forEach(r => { r.checked = (r.value === 'hvac'); });

            const condRadios = document.getElementsByName('mc-v2-condition');
            condRadios.forEach(r => { r.checked = (r.value === ''); });

            const weekSel = document.getElementById('mc-v2-new-week');
            if (weekSel) weekSel.value = '1';

            const cefrSel = document.getElementById('mc-v2-new-cefr');
            if (cefrSel) cefrSel.innerHTML = mcCefrLevelOptionsHtml('B1');

            const delibSel = document.getElementById('mc-v2-new-deliberation');
            if (delibSel) delibSel.innerHTML = mcDeliberationOptionsHtml(30);

            const weightsSel = document.getElementById('mc-v2-new-weights');
            if (weightsSel) weightsSel.innerHTML = mcLeaderboardWeightsOptionsHtml('default', false);

            const infoSel = document.getElementById('mc-v2-new-info');
            if (infoSel) infoSel.value = 'role';
            mcV2NewClassOwnChoice = null;
            mcV2SyncNewClassLocks();

            mcV2SetCreateClassError('');

            modal.style.display = 'flex';
            if (nameInput) {
                // Defer focus so the element is visible first.
                setTimeout(() => { try { nameInput.focus(); } catch (e) {} }, 0);
            }
        }
        window.mcV2OpenCreateClassModal = mcV2OpenCreateClassModal;

        // The teacher's own Information, deliberation and scoring choices,
        // held while a research condition locks the three fields.
        let mcV2NewClassOwnChoice = null;

        // A research condition chosen in the New class form decides the
        // information distribution and keeps the default deliberation time
        // and leaderboard scoring, exactly as a pinned class's Settings rows
        // do, so the three fields reset to their defaults and lock while one
        // is picked. Going back to "Not assigned" restores what the teacher
        // had chosen before.
        function mcV2SyncNewClassLocks() {
            // Outside research mode the condition block is hidden and the
            // form opens on "Not assigned" (mcV2OpenCreateClassModal), so
            // nothing locks; a hidden choice is never sent either
            // (mcV2SubmitCreateClass).
            const locked = !!CONDITION_LABELS[mcV2GetSelectedRadio('mc-v2-condition')];
            const infoSel = document.getElementById('mc-v2-new-info');
            const delibSel = document.getElementById('mc-v2-new-deliberation');
            const weightsSel = document.getElementById('mc-v2-new-weights');
            const note = document.getElementById('mc-v2-new-locked-note');
            if (locked && !mcV2NewClassOwnChoice && infoSel && delibSel) {
                mcV2NewClassOwnChoice = { info: infoSel.value, delib: delibSel.value,
                    weights: weightsSel ? weightsSel.value : 'default' };
            }
            if (!locked && mcV2NewClassOwnChoice) {
                if (infoSel) infoSel.value = mcV2NewClassOwnChoice.info;
                if (delibSel) delibSel.value = mcV2NewClassOwnChoice.delib;
                if (weightsSel) weightsSel.value = mcV2NewClassOwnChoice.weights;
                mcV2NewClassOwnChoice = null;
            }
            if (infoSel) {
                if (locked) infoSel.value = 'role';
                infoSel.disabled = locked;
            }
            if (delibSel) {
                if (locked) delibSel.value = '30';
                delibSel.disabled = locked;
            }
            if (weightsSel) {
                if (locked) weightsSel.value = 'default';
                weightsSel.disabled = locked;
            }
            if (note) note.style.display = locked ? 'block' : 'none';
        }
        window.mcV2SyncNewClassLocks = mcV2SyncNewClassLocks;

        function mcV2CloseCreateClassModal() {
            const modal = document.getElementById('mc-v2-create-class-modal');
            if (modal) modal.style.display = 'none';
        }
        window.mcV2CloseCreateClassModal = mcV2CloseCreateClassModal;

        function mcV2SetCreateClassError(msg) {
            const el = document.getElementById('mc-v2-new-class-error');
            if (!el) return;
            if (msg) {
                el.textContent = msg;
                el.style.display = 'block';
            } else {
                el.textContent = '';
                el.style.display = 'none';
            }
        }

        function mcV2GetSelectedRadio(groupName) {
            const radios = document.getElementsByName(groupName);
            for (const r of radios) if (r.checked) return r.value;
            return '';
        }

        // Validate inputs, persist a new class with name + track + week, and
        // write the matching condition through saveConditionAssignments, then
        // refresh the sidebar + Class screen so the new entry is visible.
        async function mcV2SubmitCreateClass() {
            const nameInput = document.getElementById('mc-v2-new-name');
            const weekSel = document.getElementById('mc-v2-new-week');
            const name = ((nameInput && nameInput.value) || '').trim();
            const track = mcV2GetSelectedRadio('mc-v2-track') || null;
            // The condition choice is a research control: hidden in the
            // ordinary view, and then never sent.
            // (A page without the hub's research-mode switch behaves as before.)
            const researchMode = typeof mcResearchModeOn !== 'function' || mcResearchModeOn();
            const condition = researchMode ? (mcV2GetSelectedRadio('mc-v2-condition') || '') : '';
            const week = parseInt((weekSel && weekSel.value) || '1', 10);
            const delibSel = document.getElementById('mc-v2-new-deliberation');
            const deliberationSeconds = parseInt((delibSel && delibSel.value) || '30', 10);
            const infoSel = document.getElementById('mc-v2-new-info');
            const infoMode = (infoSel && infoSel.value) || 'role';
            const weightsSel = document.getElementById('mc-v2-new-weights');
            const leaderboardWeights = (weightsSel && weightsSel.value) || 'default';
            const cefrSel = document.getElementById('mc-v2-new-cefr');
            const cefrLevel = (cefrSel && cefrSel.value) || 'B1';

            if (!name) {
                mcV2SetCreateClassError(hubT('hub.mc.create.errNameRequired', 'Class name is required.'));
                if (nameInput) nameInput.focus();
                return;
            }

            // "Default Class" is reserved for the built-in testing sandbox
            // that shows the MARS-1234 banner. If a teacher could create
            // their own class with that name, the testing banner would
            // appear on a real research class and students would join the
            // verification sandbox by mistake — corrupting study data.
            // Checked BEFORE the duplicate check: the sandbox is always in
            // the class list, so the generic "already exists" message used
            // to mask the sandbox explanation whenever a teacher typed the name.
            if (name.toLowerCase() === 'default class') {
                mcV2SetCreateClassError(hubT('hub.mc.create.errNameReserved', '"Default Class" is reserved for the built-in testing sandbox — pick another name.'));
                if (nameInput) nameInput.focus();
                return;
            }

            const classes = getClasses() || [];
            if (classes.some(c => c && c.name && c.name.toLowerCase() === name.toLowerCase())) {
                mcV2SetCreateClassError(hubT('hub.mc.create.errNameExists', 'A class with the same name already exists.'));
                if (nameInput) nameInput.focus();
                return;
            }

            // Week 0 allowed: a class can start on the Ministry of
            // Augmentation training week before Week 1 content unlocks.
            if (!Number.isInteger(week) || week < 0 || week > 6) {
                mcV2SetCreateClassError(hubT('hub.mc.create.errWeekRange', 'Starting week must be between 0 (training) and 6.'));
                return;
            }

            if (!mcValidDeliberationSeconds(deliberationSeconds)) {
                mcV2SetCreateClassError(hubT('hub.mc.create.errDelibRange', 'Discussion time must be between 10 and 60 seconds.'));
                return;
            }

            // Defaults are left implicit: a class without the fields gets 30
            // seconds, role-divided information and the Standard leaderboard
            // scoring, so only a different choice is stored, and none while a
            // research condition is chosen (the arm decides all three; see
            // mcV2SyncNewClassLocks).
            const newClass = { name, week, track };
            if (!CONDITION_LABELS[condition]) {
                if (deliberationSeconds !== 30) newClass.deliberationSeconds = deliberationSeconds;
                if (infoMode === 'shared') newClass.infoMode = 'shared';
                if (leaderboardWeights !== 'default' && mcValidLeaderboardWeights(leaderboardWeights)) {
                    newClass.leaderboardWeights = leaderboardWeights;
                }
            }
            // The CEFR level is stored whatever the condition (a class
            // property, the same in every arm), and only when it is not B1.
            if (cefrLevel !== 'B1' && mcValidCefrLevel(cefrLevel)) newClass.cefrLevel = cefrLevel;
            classes.push(newClass);
            const saved = await saveClasses(classes, newClass);
            if (saved === false) return;

            // Condition assignment, if chosen. Mirrors mcSettingsAssignCondition.
            if (CONDITION_LABELS[condition]) {
                let assignments = {};
                try { assignments = getConditionAssignments() || {}; } catch (e) { assignments = {}; }
                assignments[name] = {
                    condition,
                    assignedAt: new Date().toISOString(),
                    assignedBy: (window.currentTeacher && window.currentTeacher.email) || 'unknown'
                };
                saveConditionAssignments(assignments, [name]);

                // Log the assignment to Firebase events for research analytics,
                // the same event mcSettingsAssignCondition writes. Without it a
                // class given its arm here, rather than on its Settings tab,
                // had a pin but no record in the research log of when or to
                // what it was assigned. Same fields, same stamps; there are no
                // teams yet, so nothing is restamped.
                if (typeof db !== 'undefined' && db) {
                    try {
                        db.collection('events').add({
                            eventType: 'condition_assigned',
                            className: name,
                            condition,
                            // The uid, never the email: events are what the
                            // research exports dump, and the export scrubber
                            // does not know the assignedBy field.
                            assignedBy: (window.currentTeacher && window.currentTeacher.uid) || 'unknown',
                            // Ownership stamp — without it the event would be
                            // admin-only under the teacher-scoped read rules,
                            // invisible even to the teacher who assigned it.
                            teacherUid: (window.currentTeacher && window.currentTeacher.uid) || null,
                            // The writer, which the events rule requires.
                            userId: (window.currentTeacher && window.currentTeacher.uid) || null,
                            timestamp: firebase.firestore.FieldValue.serverTimestamp()
                        }).catch(err => console.error('Error logging condition assignment:', err));
                    } catch (e) { /* ignore */ }
                }
            }

            mcV2CloseCreateClassModal();

            // A new class lands on its Teams tab. The New class form
            // has just set its week and settings, and teams come next.
            mcActiveSubtab = 'teams';
            mcTabChosen = false;
            document.querySelectorAll('.mc-v2-back-banner').forEach(el => el.remove());

            mcRenderClassList();

            // Auto-select the new class so the teacher lands on its screen.
            // onClassChange fires the header + Class screen render, but we
            // also call them explicitly so a listener throw doesn't leave
            // the pane blank (mcV2ApplyMode wraps the impl in try/catch).
            if (window.AppState) {
                AppState.setSelectedClass(name);
            }
            mcRenderClassList();
            mcRenderDetailHeader();
            mcV2ApplyMode();
            mcV2RenderClassScreen();

            const statusEl = document.getElementById('mc-new-class-status');
            if (statusEl) {
                statusEl.textContent = hubT('hub.mc.newClass.created', 'Created "{name}"').replace('{name}', name);
                setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 3000);
            }
        }
        window.mcV2SubmitCreateClass = mcV2SubmitCreateClass;

        // ======================================================================
        // Live-session launcher: direct live-session launch from the Class screen.
        //
        // mcV2StartLiveSession resolves the scenario that matches the
        // class's Track + current week, then calls the existing
        // startClassSession() directly — no scenario dropdown, no intermediate
        // Session sub-tab. If a scenario can't be resolved (e.g. a class
        // created with an unknown track), it falls back to the legacy
        // deep-link so the teacher can still pick one manually.
        // mcV2OpenLiveDashboard opens the orchestration dashboard at
        // ar-app/teacher-dashboard/index.html in the same tab, where the ongoing
        // session (from Firestore) is already visible. It is wired to the
        // Session sub-tab's "Open live lesson" button
        // (#mc-open-live-dashboard-btn, mcRenderSessionSubtab), shown beside
        // End Session while the selected class has a live session.
        //
        // mcV2StartLiveSession is NOT WIRED to a control. The "Start a live
        // session" button that called it lived on the overview dashboard that
        // mcV2RenderClassScreenImpl rendered, and that overview is gone (see
        // the note under mcV2RenderClassScreen). The Session sub-tab's Start
        // Session button (mcRenderSessionSubtab) is the live path. It stays
        // exported on window so a one-click launch can be re-attached without
        // rebuilding the track/week resolution — which the Session sub-tab's
        // scenario pre-select already shares. Before re-wiring, note that
        // startClassSession returns undefined on every refused or cancelled
        // path, so the "Session started" status below would need to check its
        // outcome rather than the absence of a rejection.
        // ======================================================================

        function mcV2TrackToSpecialization(track) {
            if (!track) return null;
            const lower = String(track).toLowerCase();
            if (lower === 'hvac' || lower === 'hvac-refrigeration') return 'hvac-refrigeration';
            if (lower === 'tourism') return 'tourism';
            // Teacher-created subjects store their registry id as the track —
            // it doubles as the SCENARIOS_DATA bucket key.
            if (window.SubjectsRegistry && SubjectsRegistry.get(track)) return track;
            return null;
        }

        // Find the scenario id whose week matches `week` — the track's own
        // specialization bucket first, then any bucket (same resolution
        // order as teacher-dashboard/dashboard.js). The fallback matters
        // for teacher-created subjects: their buckets hold only published
        // scenarios, so shared weeks (the Week 0 training course lives in
        // the built-in buckets) would otherwise resolve to nothing and the
        // one-click live session would bounce to the manual picker.
        function mcV2ResolveScenarioForWeek(track, week) {
            if (typeof SCENARIOS_DATA === 'undefined' || !SCENARIOS_DATA) return null;
            // A library extension scenario is never the scenario of a week.
            const ofWeek = (s) => s && s.extension !== true && Number(s.week) === Number(week);
            const specKey = mcV2TrackToSpecialization(track);
            if (specKey) {
                const bucket = SCENARIOS_DATA[specKey];
                if (bucket && Array.isArray(bucket.scenarios)) {
                    const hit = bucket.scenarios.find(ofWeek);
                    if (hit) return hit.id;
                }
            }
            for (const bucket of Object.values(SCENARIOS_DATA)) {
                if (!bucket || !Array.isArray(bucket.scenarios)) continue;
                const hit = bucket.scenarios.find(ofWeek);
                if (hit) return hit.id;
            }
            return null;
        }

        function mcV2SetLiveStatus(msg, kind) {
            const el = document.getElementById('mc-v2-live-status');
            if (!el) return;
            el.textContent = msg || '';
            el.style.color = kind === 'error' ? '#b91c1c'
                : kind === 'success' ? '#15803d'
                : 'var(--text-light)';
        }

        async function mcV2StartLiveSession() {
            const selected = window.AppState ? AppState.getSelectedClassName() : null;
            if (!selected) {
                mcV2SetLiveStatus(hubT('hub.mc.live.pickClass', 'Pick a class first.'), 'error');
                return;
            }

            const classes = getClasses() || [];
            const cls = classes.find(c => c && c.name === selected);
            if (!cls) {
                mcV2SetLiveStatus(hubT('hub.mc.live.noRecord', 'Class record not found.'), 'error');
                return;
            }

            const week = Number.isInteger(cls.week) ? cls.week : 1;
            const track = cls.track || mcV2InferTrack(cls.name);
            const scenarioId = mcV2ResolveScenarioForWeek(track, week);

            if (!scenarioId) {
                // No scenario matches — fall back to the legacy flow so the
                // teacher can pick one manually instead of getting stuck.
                mcV2SetLiveStatus(
                    hubT('hub.mc.live.noScenario', 'No scenario is registered for the selected track/week. Opening the manual scenario picker…'),
                    'error'
                );
                mcV2DeepLinkToSubtab('session');
                return;
            }

            mcV2SetLiveStatus(hubT('hub.mc.live.starting', 'Starting session…'));
            try {
                await startClassSession({
                    className: selected,
                    scenarioId,
                    autoLockMinutes: ''
                });
                mcV2SetLiveStatus(hubT('hub.mc.live.started', 'Session started. Opening live dashboard in a new tab…'), 'success');
                // Brief pause so the toast the session starter shows isn't
                // blown away by the tab-switch.
                setTimeout(() => {
                    mcV2OpenLiveDashboard();
                    // Re-render the v2 screen so the button flips to
                    // "Open live lesson" and the session summary appears.
                    mcV2RenderClassScreen();
                }, 600);
            } catch (err) {
                console.error('[mcV2] startClassSession failed:', err);
                // The catch of `await startClassSession(...)`; it runs
                // whenever that rejects. Its copy was fixed: it told a
                // teacher to open the browser console; the raw reason still
                // reaches console.error above for whoever debugs it.
                // mcV2StartLiveSession as a whole is unreachable from the
                // page today — see the block header above.
                mcV2SetLiveStatus(hubT('hub.mc.live.startFail',
                    'Could not start the session. Check your connection and try again.'), 'error');
            }
        }
        window.mcV2StartLiveSession = mcV2StartLiveSession;

        function mcV2OpenLiveDashboard() {
            // The orchestration dashboard reads from Firestore, so opening it
            // picks up whatever session we just started. Relative path
            // resolves from /ar-app/hub.html.
            //
            // In the same tab, not a new one: on a phone a new tab would hide
            // the hub, Back would do nothing, and the dashboard would have no
            // way back. The dashboard's "← Back to <class>" link (and its
            // Open grading after End) return to the class here, on the tab its
            // address names (#class-session, #class-grading; mcInit reads it).
            window.location.href = 'teacher-dashboard/index.html';
        }
        window.mcV2OpenLiveDashboard = mcV2OpenLiveDashboard;

        // ==================== SESSION LOCKING ====================

        let currentSession = null;
        // The last session state we ANNOUNCED. mcUpdateSessionUI is also
        // driven by a 30-second refresh tick, and a live region that repeats
        // "Active" every half minute while a teacher is trying to work is
        // worse than one that never speaks. Reset to null whenever the
        // session goes away, so the next start is announced afresh.
        let _mcLastAnnouncedState = null;
        let sessionAutoLockTimer = null;
        let sessionUpdateInterval = null;
        let sessionDocUnsub = null;

        // Session states
        const SESSION_STATES = {
            NOT_STARTED: 'not_started',
            ACTIVE: 'active',
            LOCKED: 'locked',
            ENDED: 'ended'
        };

        // Initialize session controls
        document.addEventListener('DOMContentLoaded', () => {
            loadActiveSession();

            // A dashboard tab in the SAME browser drives the same session
            // (lock/unlock/end) and mirrors it to 'marsvet-active-session'
            // exactly as the hub does — adopt its changes live instead of
            // holding a stale in-memory copy until reload. (Cross-device /
            // cross-browser changes arrive via watchClassSessionDoc.)
            window.addEventListener('storage', (e) => {
                if (e.key === 'marsvet-active-session') adoptLocalSessionRecord();
            });

            // mount the teacher attention queue into the
            // right-rail aside. Safe to mount before a session is active —
            // the controller renders the empty state until evaluators fire.
            const attnPanel = document.getElementById('attn-panel');
            if (attnPanel && window.AttentionQueue && typeof window.AttentionQueue.mount === 'function') {
                window.AttentionQueue.mount(attnPanel);
            }
        });

        // Generate a unique session code
        function generateSessionCode() {
            const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            let code = 'MARS-';
            for (let i = 0; i < 4; i++) {
                code += chars.charAt(Math.floor(Math.random() * chars.length));
            }
            return code;
        }

        // Start a new class session. Called from the My Classes Session
        // sub-tab with an options object { className, scenarioId, autoLockMinutes };
        // the class is always sourced from AppState via mcStartClassSession().
        // Every session control (Start / Lock / Unlock / End) reports success
        // only when the write succeeded. Swallowing the Firestore error into a
        // console.error and announcing success unconditionally would hide two
        // distinct failures:
        //
        //   rejected (rules, quota)  the catch fires, the teacher is told it
        //                            worked, and the classSessions doc still
        //                            holds the OLD state
        //   offline                  a Firestore write promise settles on
        //                            server ack, so `await` never returns at
        //                            all and no message appears either way
        //                            (the unsettled-write mechanism)
        //
        // What the teacher would be told, against what is true:
        //   Lock   "Students can no longer submit"  - they still could
        //   Unlock "Students can submit again"      - still frozen
        //   Start  "Students join automatically"    - no doc, nobody can join
        //   End    "Session ended"                  - doc still ACTIVE, and
        //          because End also clears currentSession + localStorage, the
        //          hub would lose the only handle to that session. An orphan
        //          would keep admitting students with no way to stop it from
        //          the hub.
        //
        // Returns true only when the server acknowledged the write. Bounded by
        // the same budget the grade commit uses, so an offline control reports instead of
        // hanging.
        async function _sessionWrite(run) {
            if (!db) return false;   // no cloud configured: local-only is honest
            try {
                await hubWithTimeout(run(), HUB_SAVE_TIMEOUT_MS);
                return true;
            } catch (error) {
                if (error && error.message === 'timeout') {
                    console.error('[session] control write timed out — the session state on the ' +
                        'server is UNCONFIRMED:', error);
                } else {
                    console.error('[session] control write rejected:', error);
                }
                return false;
            }
        }

        async function startClassSession(opts) {
            const hasOpts = opts && typeof opts === 'object';
            const className = hasOpts ? (opts.className || '') : '';
            const scenarioId = hasOpts ? (opts.scenarioId || '') : '';
            const autoLockMinutes = hasOpts ? opts.autoLockMinutes : '';

            if (!className) {
                mcShowSessionMessage(hubT('hub.mc.session.errPickClass', 'Please pick a class first'), 'error');
                return;
            }
            if (!scenarioId) {
                mcShowSessionMessage(hubT('hub.mc.session.errSelectScenario', 'Please select a scenario'), 'error');
                return;
            }

            // A session on a class with ZERO teams starts fine and admits
            // nobody: students are roster-placed into teams, so with no team to
            // land in they sit on the waiting screen for the whole lesson while
            // the hub cheerfully reports "students join automatically". Warn,
            // don't block — creating teams AFTER starting is legitimate (the
            // Teams tab works during a live session), and a hard block would
            // strand that workflow.
            //
            // Deliberately BEFORE the supersede prompt below: that prompt ends
            // another class's live session, and a teacher who backs out here
            // must not have paid that price first.
            //
            // Counted through AppState.getClassSpecId — the same canonical
            // resolver the Teams tab counts with (MCStudentRoster._resolveFilterId),
            // so the warning can never disagree with the tab the teacher is
            // about to open. It is also the NON-allocating resolver: unlike
            // PseudonymisedIds.getClassroomPseudoId (used further down) it never
            // burns a C## counter value, so backing out of the warning costs
            // nothing. Unresolvable id or no TeamManager → we cannot count, so
            // we say nothing rather than nag on a guess.
            //
            // The device's copy of the class's teams is filled only by the
            // class's Teams tab (refreshClassTeamsFromCloud, once per class).
            // Counting from it alone would give 0 for a class with teams whose
            // Teams tab had not been opened on the device, and warn that
            // students had nothing to join. So the class's teams are read
            // first, the way the Teams tab reads them, within a few seconds.
            // When they cannot be
            // read, the device's copy is all there is only where no cloud is
            // configured; otherwise we cannot count, and say nothing.
            try {
                const _teamClassId = (window.AppState && typeof AppState.getClassSpecId === 'function')
                    ? AppState.getClassSpecId(className) : null;
                let _classTeams = null;
                if (_teamClassId && window.TeamManager && typeof TeamManager.getAllTeams === 'function') {
                    if (db && typeof TeamManager.refreshClassTeamsFromCloud === 'function') {
                        try {
                            const _read = await hubWithTimeout(
                                Promise.resolve(TeamManager.refreshClassTeamsFromCloud(_teamClassId)),
                                HUB_TEAMS_CHECK_TIMEOUT_MS);
                            if (_read && _read.ok) _classTeams = Array.isArray(_read.teams) ? _read.teams : [];
                        } catch (e) { _classTeams = null; }
                    } else if (!db) {
                        _classTeams = TeamManager.getAllTeams(_teamClassId) || [];
                    }
                }
                if (_classTeams !== null && _classTeams.length === 0) {
                    const noTeamsOk = await mvConfirm(
                        hubT('hub.mc.session.noTeamsMsg',
                            '{name} has no teams yet, so there is nothing for students to join — they will sit on the waiting screen. You can still add teams from the Teams tab once the session is running.')
                            .replace('{name}', className),
                        {
                            title: hubT('hub.mc.session.noTeamsTitle', 'The class has no teams'),
                            okText: hubT('hub.mc.session.noTeamsOk', 'Start anyway'),
                            cancelText: hubT('hub.common.cancel', 'Cancel'),
                        });
                    if (!noTeamsOk) {
                        mcShowSessionMessage(
                            hubT('hub.mc.session.noTeamsCancelled',
                                'Nothing was started. Make the teams in the Teams tab first.'), 'info');
                        return;
                    }
                }
            } catch (e) { /* team lookup failed — never block the session on it */ }

            // Single-slot session model: the hub tracks ONE live session at a
            // time (one currentSession / 'marsvet-active-session'). If a
            // DIFFERENT class still has an ACTIVE session, end it with the publish — once we
            // overwrite the slot its Firestore doc would otherwise stay ACTIVE
            // and keep admitting that class's students as a silent orphan with no
            // way to stop it from the hub.
            let priorName = null;
            let priorId = null;
            if (currentSession && currentSession.className && currentSession.className !== className
                && currentSession.state === SESSION_STATES.ACTIVE) {
                priorName = currentSession.className;
                priorId = currentSession.sessionId;

                // Ask first. Ending the other class's session locks its
                // students out immediately (app.js _lockOutLiveSession fires
                // the moment the doc flips to ended), so the ending must not be
                // a side effect of pressing Start for a different class,
                // announced only by a transient status message AFTER the
                // fact: a teacher running two sections, or one who opened a
                // second class to prepare it, would terminate a live lesson
                // mid-task with no warning and no way to resume it from here.
                //
                // The hub tracks one live session, and leaving the prior doc
                // ACTIVE would leave a silent orphan that keeps admitting
                // students. The teacher decides.
                // The wording is calm and plain (alarming wording such as "END
                // … locked out straight away, in the middle of whatever they
                // are doing" is avoided). It still says what
                // happens to the other class's students, and the button still
                // names the action.
                const supersedeOk = await mvConfirm(
                    hubT('hub.mc.session.supersedeMsg',
                        '{prior} is running a lesson now. Starting {new} ends that lesson: its students can no longer send work, and the work they have already sent is kept.')
                        .replace('{new}', () => className).replace('{prior}', () => priorName),
                    {
                        title: hubT('hub.mc.session.supersedeTitle', 'One live lesson at a time'),
                        okText: hubT('hub.mc.session.supersedeOk', 'End it and start'),
                        cancelText: hubT('hub.common.cancel', 'Cancel'),
                        danger: true,
                    });
                if (!supersedeOk) {
                    mcShowSessionMessage(
                        hubT('hub.mc.session.supersedeCancelled',
                            'Kept the live session running. Nothing was started.')
                            .replace('{prior}', priorName), 'info');
                    return;
                }
            }

            // Resolve the class's pseudonymised C## (cls.specId === a student's
            // team.classId) so every student device can FIND the live session by
            // the class it belongs to and sync to its shared clock.
            const _cls = (getClasses() || []).find(c => c && c.name === className);
            // The Default Class sandbox is PINNED to a fixed reserved id (C00).
            // Force it here, ignoring any stale _cls.specId — a Default Class
            // hydrated from Firestore (teacherClasses/{uid}) could still carry an
            // allocation-order C## from before the pin, and since the session resolver
            // preferred _cls.specId the session was written with that stale id
            // while the student is hardwired to C00 (app.js _getTeamClassId) →
            // the live-session query never matched and students sat on the
            // waiting screen. The header's Research-ID display uses a different
            // resolver (getClassroomPseudoId, already pinned), so it showed C00
            // and masked the divergence.
            const _isDefaultCls = (className === (typeof PseudonymisedIds !== 'undefined' && PseudonymisedIds ? PseudonymisedIds.DEFAULT_CLASSROOM_NAME : 'Default Class'))
                || !!(_cls && _cls.isDefault === true && _cls.name === 'Default Class');
            let classId;
            if (_isDefaultCls && typeof PseudonymisedIds !== 'undefined' && PseudonymisedIds && PseudonymisedIds.DEFAULT_CLASSROOM_ID) {
                classId = PseudonymisedIds.DEFAULT_CLASSROOM_ID;
            } else {
                classId = (hasOpts && opts.classId) || (_cls && _cls.specId)
                    || (_cls && _cls.name && typeof PseudonymisedIds !== 'undefined' && PseudonymisedIds
                        ? PseudonymisedIds.getClassroomPseudoId(_cls.name) : null);
            }
            // A null classId publishes a session NO student can ever match —
            // their devices query classSessions by their team's classId (the
            // note below spells it out: "unscopable, admits nobody"). The
            // old flow published anyway and toasted "students join
            // automatically" while the whole class sat on "Waiting for your
            // teacher". Refuse with the remedy instead.
            if (!classId) {
                mcShowSessionMessage(hubT('hub.mc.session.noClassId',
                    'The class has no research ID on the current device, so students could not join the session. Open Settings for the class and re-save it (or start the session from the device where the class was created), then press Start again.'), 'error');
                return;
            }
            // Start Live Session IS Go-Live: the shared clock starts now. The timer
            // is integral to a session (default 45 min); an empty "Set timer"
            // just means "use the 45-min default".
            const liveStartTimeMs = Date.now();
            const durationMinutes = autoLockMinutes ? parseInt(autoLockMinutes) : 45;

            const session = {
                sessionId: 'session_' + liveStartTimeMs,
                classCode: generateSessionCode(),
                className: className,
                classId: classId,
                scenarioId: scenarioId,
                teacherId: window.currentTeacher?.uid || 'unknown',
                // teacherEmail was here, and classSessions is readable by
                // any signed-in client (the rule dereferences no resource
                // field, so `read` covers an unfiltered list). That harvested
                // every teacher's work email in the deployment from a student
                // device — the same field the project already locked down on
                // /teachers and on settings/conditionAssignments, in its third
                // and last copy. Nothing in the tree ever read it; teacherId,
                // which the ownership rules already require, is the attribution
                // key. Existing docs need the field removed once server-side.
                startTime: new Date(liveStartTimeMs).toISOString(),
                liveStartTimeMs: liveStartTimeMs,
                durationMs: durationMinutes * 60 * 1000,
                endTime: null,
                autoLockAfterMinutes: durationMinutes,
                state: SESSION_STATES.ACTIVE,
                submissions: []
            };

            // Save to Firebase if available
            const batch = db && db.batch();
            if (batch && priorId) {
                batch.update(db.collection('classSessions').doc(priorId),
                    { state: SESSION_STATES.ENDED, endTime: new Date().toISOString(), endedReason: 'superseded-by-other-class' });
            }
            if (db) {
                try {
                    // One active session per class. End any prior ACTIVE sessions
                    // for the class first, so orphaned docs from earlier "Start
                    // Session" clicks can't keep admitting students (the student
                    // gate treats any active session with time left as live).
                    // The sweep was `where('classId','==', classId)` with NO
                    // teacher scope, and firestore.rules allowed any teacher to
                    // write any classSessions doc. Two ways that ended someone
                    // else's live class:
                    //
                    //   Classroom pseudo-ids are allocated DEVICE-LOCALLY by
                    //   nextClassroomNum, so Teacher A's first class and
                    //   Teacher B's first class are both C01. B pressing Start
                    //   ended A's ACTIVE session mid-writing-task, locking A's
                    //   whole class out with no recovery from either UI.
                    //
                    //   And classId can resolve to NULL (a class absent from
                    //   the device's localStorage, or past MAX_CLASSROOMS).
                    //   `where('classId','==', null)` matches every OTHER
                    //   null-classId session and ends all of them — while the
                    //   new session, being unscopable, admits nobody, so its
                    //   own class sits on "Waiting for your teacher".
                    //
                    // Scoped by teacherId now. Queried by teacherId alone — the
                    // narrower side, and one a teacher always has — with
                    // classId and state filtered in code, so no composite index
                    // is needed and a null classId cannot be an equality term.
                    const _ownerUid = window.currentTeacher?.uid || null;
                    if (!_ownerUid) {
                        console.warn('[startClassSession] no teacher uid — skipping the prior-session sweep rather than ending sessions we cannot attribute');
                    } else {
                        try {
                            const priorSnap = await db.collection('classSessions')
                                .where('teacherId', '==', _ownerUid).get();
                            priorSnap.docs
                                .filter(d => (d.data() || {}).state === SESSION_STATES.ACTIVE)
                                .filter(d => d.id !== session.sessionId && d.id !== priorId)
                                // Same class only. Compared in code so a null on
                                // either side never matches — two of the
                                // teacher's own unresolvable classes must not
                                // end each other either.
                                //
                                // Matched by className as well: classroom
                                // pseudo-ids are allocated device-locally, so
                                // the SAME class resolves to different C##s on
                                // different browsers and the id-only sweep
                                // missed the orphan (which then out-lived
                                // Lock/End — see app.js _onLiveSessionSnapshot).
                                // The query is already scoped to the SIGNED-IN teacher,
                                // so a name match can never end another
                                // teacher's class.
                                .filter(d => {
                                    const prior = (d.data() || {}).classId;
                                    const priorName = (d.data() || {}).className;
                                    return (prior != null && classId != null && prior === classId)
                                        || (!!priorName && priorName === className);
                                })
                                .forEach(d => batch.update(d.ref, { state: SESSION_STATES.ENDED, endedReason: 'superseded' }));
                        } catch (e) { console.warn('Could not end prior active sessions:', e); }
                    }
                } catch (error) {
                    console.error('Error saving session to Firebase:', error);
                }
            }

            // The publish that decides whether ANY student can join.
            const published = await _sessionWrite(() => {
                batch.set(db.collection('classSessions').doc(session.sessionId), session);
                return batch.commit();
            });
            if (priorName) {
                if (published || !db) {
                    mcShowSessionMessage(hubT('hub.mc.session.endedPriorMsg', 'Ended the previous live session for {name}.').replace('{name}', priorName), 'info');
                } else {
                    mcShowSessionMessage(hubT('hub.mc.session.endedPriorUnconfirmed',
                        'Could not confirm the previous live session for {name} was ended — its students may still be able to join and submit. Check your connection.').replace('{name}', priorName), 'error');
                }
            }

            // The local record is kept even when the publish failed, and
            // deliberately so: on a TIMEOUT the write may still land, and
            // dropping it here would leave a live session on the server that
            // the hub has no handle to end. Keeping it means End still works.
            // The message below is what tells the teacher which state they are
            // in — it must not claim students can join.
            localStorage.setItem('marsvet-active-session', JSON.stringify(session));
            currentSession = session;

            // Auto-lock when the shared clock runs out — no teacher action needed.
            // (Each student device ALSO locks itself off the same liveStartTimeMs,
            // so the class still ends on time even if the tab is closed; the timer just
            // keeps the teacher UI + session state in step.)
            clearTimeout(sessionAutoLockTimer);
            if (session.durationMs) {
                sessionAutoLockTimer = setTimeout(() => {
                    lockClassSession({ silent: true });
                    mcShowSessionMessage(hubT('hub.mc.session.timeUpMsg', 'Session time is up — students are locked out.'), 'info');
                }, session.durationMs);
            }

            mcUpdateSessionUI();
            startSessionUpdateInterval();
            watchClassSessionDoc();
            if (published) {
                mcShowSessionMessage(hubT('hub.mc.session.started', 'Session started — students join automatically.'), 'success');
            } else {
                mcShowSessionMessage(hubT('hub.mc.session.startUnconfirmed',
                    'The session was not published, so students cannot join yet. Check your connection and press Start again.'), 'error');
            }
        }

        /**
         * Arm the clock for a session the device has just adopted: the
         * remaining-time readout and the auto-lock.
         *
         * The arming was inline in the localStorage branch of
         * loadActiveSession, and the Firestore recovery branch below it did
         * only mcUpdateSessionUI(). So the SECOND device — the one that
         * recovers a live session from the cloud, which is the whole point of
         * that branch — showed a Duration and an "Auto-lock in N min" frozen
         * at adopt time, and never auto-locked: the doc stayed active with
         * endTime null, and the attention panel kept raising progress cards
         * for a lesson that had finished. Nothing student-facing was wrong
         * (students self-expire off liveStartTimeMs, and the join path refuses
         * a session past its clock whatever the doc says), and the next
         * startClassSession sweeps the stale doc — but the teacher was reading
         * a stopped clock.
         *
         * Shared rather than duplicated, because the duplicate is what drifted.
         * Idempotent: loadActiveSession runs at DOMContentLoaded and again when
         * auth resolves, and an overwritten timer handle would leave the first
         * one firing as an orphan.
         */
        function _armAdoptedSessionClock() {
            if (!currentSession) return;
            if (currentSession.autoLockAfterMinutes && currentSession.state === SESSION_STATES.ACTIVE) {
                if (sessionAutoLockTimer) { clearTimeout(sessionAutoLockTimer); sessionAutoLockTimer = null; }
                const elapsed = (Date.now() - new Date(currentSession.startTime).getTime()) / 1000 / 60;
                const remaining = currentSession.autoLockAfterMinutes - elapsed;
                if (!isFinite(remaining)) {
                    // NaN guard: a bare `else` for the lock branch is identical to
                    // `else if (remaining <= 0)` for every finite value and
                    // differs for exactly one input: NaN. NaN must leave the
                    // lesson alone; a bare else would silently lock a live
                    // class instead.
                    //
                    // NaN is not reachable today — every writer of
                    // marsvet-active-session stamps startTime as
                    // new Date(ms).toISOString(). The test is written out
                    // because the operator does load-bearing work that reads
                    // like a tautology.
                    console.warn('[session] startTime is unusable — auto-lock not armed',
                        currentSession.startTime);
                } else if (remaining > 0) {
                    sessionAutoLockTimer = setTimeout(() => {
                        lockClassSession({ silent: true });
                    }, remaining * 60 * 1000);
                } else {
                    // Should have been locked already — lock now, no prompt.
                    lockClassSession({ silent: true });
                }
            }
            mcUpdateSessionUI();
            startSessionUpdateInterval();
        }

        // Load any active session from storage
        async function loadActiveSession() {
            // Try localStorage first. Parsed through the shape-checking
            // helper: a corrupt record must not throw here, aborting the
            // Firestore session sync below via an unhandled rejection — the
            // hub would then show "No active session" on every reload while a
            // live session was still admitting students. A record without a
            // state field is treated as absent (every writer stamps one),
            // and the bad key is dropped so the Firestore recovery below is
            // the source of truth.
            const parsed = safeParseStored('marsvet-active-session', {});
            let stored = (parsed && parsed.state) ? parsed : null;
            if (!stored) { try { localStorage.removeItem('marsvet-active-session'); } catch (_) {} }
            // Shared staff-room machine: a record stamped for a DIFFERENT
            // teacher must not be adopted — its End/Lock writes would be
            // denied by rules anyway (classSessions is owner-scoped). Only
            // decidable once auth has resolved; the pre-auth call leaves the
            // record alone and the post-auth re-run settles it.
            const authedUid = window.currentTeacher?.uid || null;
            const foreign = (s) => !!(s && authedUid && s.teacherId &&
                s.teacherId !== 'unknown' && s.teacherId !== authedUid);
            if (foreign(stored)) {
                console.warn('[hub] stored session belongs to a different teacher — dropping it');
                try { localStorage.removeItem('marsvet-active-session'); } catch (_) {}
                stored = null;
            }
            // The pre-auth run may already have adopted that foreign record
            // into memory (and armed its auto-lock timer) — undo both.
            if (foreign(currentSession)) {
                currentSession = null;
                _mcLastAnnouncedState = null;   // Announce the next start afresh
                if (sessionAutoLockTimer) { clearTimeout(sessionAutoLockTimer); sessionAutoLockTimer = null; }
            }
            if (stored) {
                currentSession = stored;

                // Check if session is still active (not ended)
                if (currentSession.state !== SESSION_STATES.ENDED) {
                    _armAdoptedSessionClock();
                } else {
                    currentSession = null;
                    _mcLastAnnouncedState = null;   // Announce the next start afresh
                    localStorage.removeItem('marsvet-active-session');
                }
            }

            // Sync with Firebase if available
            if (db && window.currentTeacher?.uid) {
                try {
                    const snapshot = await db.collection('classSessions')
                        .where('teacherId', '==', window.currentTeacher.uid)
                        .where('state', 'in', [SESSION_STATES.ACTIVE, SESSION_STATES.LOCKED])
                        .orderBy('startTime', 'desc')
                        .limit(1)
                        .get();

                    if (!snapshot.empty) {
                        const fbSession = { ...snapshot.docs[0].data(), sessionId: snapshot.docs[0].id };
                        // Use Firebase version if newer
                        if (!currentSession || new Date(fbSession.startTime) > new Date(currentSession.startTime)) {
                            currentSession = fbSession;
                            localStorage.setItem('marsvet-active-session', JSON.stringify(currentSession));
                            // The same arming the localStorage branch
                            // does. A bare mcUpdateSessionUI() would leave the
                            // device that recovered a session from the
                            // cloud with a stopped clock and no auto-lock.
                            _armAdoptedSessionClock();
                        }
                    }
                } catch (error) {
                    // The lookup is the same three-field query the
                    // orchestration dashboard runs, and it needs the
                    // classSessions composite index (teacherId, state,
                    // startTime desc) that firestore.indexes.json must declare.
                    // Name the cause, and do not log a generic
                    // failure someone has to reverse-engineer.
                    if (error && error.code === 'failed-precondition') {
                        console.error('[hub] Live-session lookup needs a Firestore composite index ' +
                            '(classSessions: teacherId, state, startTime desc). Deploy ' +
                            'firestore.indexes.json.', error);
                    } else {
                        console.error('Error loading session from Firebase:', error);
                    }
                }
            }

            // Keep following the resolved session live (dashboard-side
            // lock/unlock/end lands here without a reload).
            watchClassSessionDoc();

            // Tell the "Needs attention" rail now rather than on its next
            // tick. Its first check runs when it mounts, which on a fresh
            // sign-in is before the cloud lookup above has found the live
            // session, and it re-checks only every 20 s — so the rail read
            // "No active session" over a live class for up to 20 s. The rail
            // reads the session from 'marsvet-active-session', written above.
            // No extra reads: its listeners and its team re-read are
            // idempotent / throttled, so the refresh only brings the first ones
            // forward.
            if (window.AttentionQueue && typeof window.AttentionQueue.refresh === 'function') {
                try { window.AttentionQueue.refresh(); } catch (e) { console.warn('[hub] attention rail refresh failed:', e); }
            }
        }

        // Live-follow the active classSessions doc so a lock/unlock/end from
        // the orchestration dashboard (same doc, possibly another device)
        // updates the Session pane + the localStorage record within seconds instead
        // of waiting for a reload. Mirrors dashboard.js _watchClassSessionDoc.
        function watchClassSessionDoc() {
            if (sessionDocUnsub) {
                try { sessionDocUnsub(); } catch (e) { /* noop */ }
                sessionDocUnsub = null;
            }
            if (!db || !currentSession || !currentSession.sessionId) return;

            const watchedId = currentSession.sessionId;
            sessionDocUnsub = db.collection('classSessions').doc(watchedId)
                .onSnapshot(docSnap => {
                    if (!docSnap.exists) {
                        // The doc was DELETED — another device's sandbox reset
                        // removes Default Class sessions with ref.delete().
                        // Returning here left the hub wedged on a phantom
                        // ACTIVE session: Lock/End update() a missing doc,
                        // fail not-found, and their "NOT ended/locked" error
                        // copy told the teacher to retry forever. A gone doc
                        // is an ended session — same idempotent cleanup.
                        if (sessionAutoLockTimer) { clearTimeout(sessionAutoLockTimer); sessionAutoLockTimer = null; }
                        if (sessionUpdateInterval) { clearInterval(sessionUpdateInterval); sessionUpdateInterval = null; }
                        if (currentSession && currentSession.sessionId === watchedId) {
                            localStorage.removeItem('marsvet-active-session');
                            currentSession = null;
                            _mcLastAnnouncedState = null;   // Announce the next start afresh
                        }
                        if (sessionDocUnsub) { try { sessionDocUnsub(); } catch (e) { /* noop */ } sessionDocUnsub = null; }
                        mcUpdateSessionUI();
                        return;
                    }
                    const data = { ...docSnap.data(), sessionId: docSnap.id };
                    if (data.state === SESSION_STATES.ENDED) {
                        // Ended remotely (or our own end echoed back) —
                        // idempotent cleanup, same steps as endClassSession.
                        if (sessionAutoLockTimer) { clearTimeout(sessionAutoLockTimer); sessionAutoLockTimer = null; }
                        if (sessionUpdateInterval) { clearInterval(sessionUpdateInterval); sessionUpdateInterval = null; }
                        if (currentSession && currentSession.sessionId === watchedId) {
                            localStorage.removeItem('marsvet-active-session');
                            currentSession = null;
                            _mcLastAnnouncedState = null;   // Announce the next start afresh
                        }
                        if (sessionDocUnsub) { try { sessionDocUnsub(); } catch (e) { /* noop */ } sessionDocUnsub = null; }
                    } else {
                        // Slot may have moved on to another session meanwhile.
                        if (!currentSession || currentSession.sessionId !== watchedId) return;
                        // Locked remotely → the pending auto-lock is moot.
                        if (data.state === SESSION_STATES.LOCKED && sessionAutoLockTimer) {
                            clearTimeout(sessionAutoLockTimer);
                            sessionAutoLockTimer = null;
                        }
                        currentSession = data;
                        localStorage.setItem('marsvet-active-session', JSON.stringify(currentSession));
                    }
                    mcUpdateSessionUI();
                }, err => {
                    console.warn('Class session listener error:', err);
                });
        }

        // Re-read the localStorage mirror after a cross-tab 'storage' event
        // (dashboard tab in the same browser) and rebind the doc listener if
        // the session identity changed. Mirrors dashboard.js _adoptLocalSessionRecord,
        // which also re-arms its auto-lock on every adoption.
        function adoptLocalSessionRecord() {
            let next = null;
            try {
                const raw = localStorage.getItem('marsvet-active-session');
                next = raw ? JSON.parse(raw) : null;
            } catch (e) { next = null; }
            if (next && next.state === SESSION_STATES.ENDED) next = null;

            const prevId = currentSession && currentSession.sessionId;
            currentSession = next;
            if (!next) {
                if (sessionAutoLockTimer) { clearTimeout(sessionAutoLockTimer); sessionAutoLockTimer = null; }
                if (sessionDocUnsub) { try { sessionDocUnsub(); } catch (e) { /* noop */ } sessionDocUnsub = null; }
            } else if (next.sessionId !== prevId) {
                // A timer armed for the PREVIOUS session must not outlive it:
                // the rebind below drops the previous doc listener before its
                // ENDED echo arrives, so nothing else clears it, and it would
                // lock the new session at the previous one's deadline.
                if (sessionAutoLockTimer) { clearTimeout(sessionAutoLockTimer); sessionAutoLockTimer = null; }
                watchClassSessionDoc();
            }
            // Same arming as the two adopt paths in loadActiveSession: the 30s
            // readout tick and the auto-lock for the adopted record. Without
            // it a hub tab following a session started in another tab showed a
            // stopped clock and never auto-locked (the same defect, third path).
            if (next) _armAdoptedSessionClock();
            mcUpdateSessionUI();
        }

        // Lock the current session
        async function lockClassSession(opts) {
            if (!currentSession) return;
            const silent = !!(opts && opts.silent);

            // Locking mid-session blocks every student from submitting
            // the report they're currently writing. A fat-finger from
            // the teacher dashboard would silently freeze the class
            // with no recovery beyond Unlock. Confirm first — but skip the
            // prompt for the automatic "time is up" lock (silent).
            if (!silent && !await mvConfirm(
                hubT('hub.mc.session.lockConfirmMsg',
                    'Students will not be able to submit their reports until you unlock again. ' +
                    'Locking is what you want when class time is up — cancel if you fat-fingered the button.'),
                { title: hubT('hub.mc.session.lockConfirmTitle', 'Lock the session now?'),
                  okText: hubT('hub.mc.session.lockConfirmOk', 'Lock'),
                  cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true }
            )) return;

            // The server decides whether students are actually locked
            // out, so ask it BEFORE changing local state. Setting
            // `currentSession.state = LOCKED` first and keeping it when the
            // write failed would show "Locked" over a doc that is still
            // ACTIVE and a class that can still submit.
            const lockedAt = new Date().toISOString();
            const ok = await _sessionWrite(() =>
                db.collection('classSessions').doc(currentSession.sessionId).update({
                    state: SESSION_STATES.LOCKED,
                    lockedAt: lockedAt,
                    // Each pause counted: a team answer confirmed by a device
                    // that missed one offline is not sent (decision-system.js
                    // _claimOfficialAnswer). Unlock removes lockedAt, so the
                    // count is the lesson's only record that a pause happened.
                    pausedCount: firebase.firestore.FieldValue.increment(1)
                }));

            if (!ok) {
                mcShowSessionMessage(hubT('hub.mc.session.lockFailed',
                    'The session was NOT locked — students can still submit. Check your connection and try again.'), 'error');
                return;
            }

            currentSession.state = SESSION_STATES.LOCKED;
            currentSession.lockedAt = lockedAt;

            // Clear auto-lock timer. Only once the lock actually took: leaving
            // it armed after a failed lock is what still ends the class on time.
            if (sessionAutoLockTimer) {
                clearTimeout(sessionAutoLockTimer);
                sessionAutoLockTimer = null;
            }

            localStorage.setItem('marsvet-active-session', JSON.stringify(currentSession));
            mcUpdateSessionUI();
            mcShowSessionMessage(hubT('hub.mc.session.lockedMsg', 'Session locked! Students can no longer submit.'), 'warning');
        }

        // Unlock the session.
        //
        // Returns whether it worked: the attention rail's "Unlock now" keys
        // its toast off the result, since the one honest message goes to
        // #mc-session-message, which lives inside the Session sub-tab — hidden
        // when the teacher is on Teams, and not even in the DOM until that
        // sub-tab has been rendered once. Without a truth signal the class
        // would stay frozen while the teacher had been told it was open.
        //
        // @returns {Promise<boolean>} true only if the doc is now ACTIVE.
        async function unlockClassSession() {
            if (!currentSession) return false;

            // Same order as lock: confirm, then adopt. Showing "Active"
            // over a doc still marked LOCKED left the whole class frozen while
            // the teacher had been told they could submit again.
            const ok = await _sessionWrite(() =>
                db.collection('classSessions').doc(currentSession.sessionId).update({
                    state: SESSION_STATES.ACTIVE,
                    lockedAt: firebase.firestore.FieldValue.delete()
                }));

            if (!ok) {
                mcShowSessionMessage(hubT('hub.mc.session.unlockFailed',
                    'The session was NOT unlocked — students still cannot submit. Check your connection and try again.'), 'error');
                return false;
            }

            currentSession.state = SESSION_STATES.ACTIVE;
            delete currentSession.lockedAt;

            localStorage.setItem('marsvet-active-session', JSON.stringify(currentSession));
            mcUpdateSessionUI();
            mcShowSessionMessage(hubT('hub.mc.session.unlockedMsg', 'Session unlocked! Students can submit again.'), 'success');
            return true;
        }

        // End the session completely
        async function endClassSession() {
            if (!currentSession) return;

            if (!await mvConfirm(hubT('hub.mc.session.endConfirmMsg', 'Ending the session will prevent any further submissions.'), { title: hubT('hub.mc.session.endConfirmTitle', 'End the session?'), okText: hubT('hub.mc.session.endConfirmOk', 'End session'), cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true })) return;

            // The most damaging of the four, because it destroyed its own
            // handle. It cleared currentSession and localStorage whatever the
            // write did, so a rejected End left a session still ACTIVE on the
            // server, still admitting students, and no longer reachable from
            // the hub to end. Confirm the write BEFORE letting go of it.
            const endTime = new Date().toISOString();
            const ok = await _sessionWrite(() =>
                db.collection('classSessions').doc(currentSession.sessionId).update({
                    state: SESSION_STATES.ENDED,
                    endTime: endTime
                }));

            if (!ok) {
                mcShowSessionMessage(hubT('hub.mc.session.endFailed',
                    'The session was NOT ended — students can still join and submit. Check your connection and press End again.'), 'error');
                return;
            }

            // watchClassSessionDoc sees our own ENDED write echoed back —
            // usually BEFORE the awaited update() resolves (Firestore fires
            // the local snapshot first) — and runs the same cleanup, ending
            // with currentSession = null. Writing through the handle
            // unconditionally threw here on every End, which skipped the
            // remaining cleanup and the teacher's confirmation message.
            if (currentSession) {
                currentSession.state = SESSION_STATES.ENDED;
                currentSession.endTime = endTime;
            }

            // Clear timers only once the session is really over. (Idempotent
            // with the listener's cleanup — whichever runs first wins.)
            if (sessionAutoLockTimer) {
                clearTimeout(sessionAutoLockTimer);
                sessionAutoLockTimer = null;
            }
            if (sessionUpdateInterval) {
                clearInterval(sessionUpdateInterval);
                sessionUpdateInterval = null;
            }

            localStorage.removeItem('marsvet-active-session');
            currentSession = null;
            _mcLastAnnouncedState = null;   // Announce the next start afresh
            mcUpdateSessionUI();
            // End hands in each team's unsent report as it stands, the way the
            // deadline does (app.js _lockOutLiveSession), and the message says so.
            mcShowSessionMessage(hubT('hub.mc.session.endedMsg',
                'Session ended. Sent reports are saved, and unsent ones are handed in as they stand.'), 'info');
        }

        // End the live session belonging to a class that is being DELETED
        // (mcSettingsDeleteClass). Separate from endClassSession() because
        // that one owns its own confirm dialog and its own status messages —
        // the delete flow has already asked, in a prompt that names the
        // consequence, and reports through the Settings status line instead.
        //
        // Order is endClassSession's, and for endClassSession's reason:
        // the server write is confirmed BEFORE the local handle is let go.
        // Dropping currentSession / 'marsvet-active-session' first is precisely
        // what strands an ACTIVE doc that no UI can reach — and here the class
        // record is about to disappear too, so there would be no Session tab
        // left to retry from. Returns false when the session may still be live
        // on the server; the caller must then NOT delete the class.
        async function endSessionForDeletedClass(className) {
            // Nothing of the class's is live — nothing to do, delete away.
            if (!currentSession || currentSession.className !== className) return true;
            if (currentSession.state === SESSION_STATES.ENDED) return true;

            const endTime = new Date().toISOString();
            if (db) {
                const ok = await _sessionWrite(() =>
                    db.collection('classSessions').doc(currentSession.sessionId).update({
                        state: SESSION_STATES.ENDED,
                        endTime: endTime,
                        endedReason: 'class-deleted'
                    }));
                if (!ok) return false;
            }
            // No cloud configured: the session only ever existed in the local
            // browser, so there is no server doc to orphan and clearing the
            // local record IS the whole job. (Returning false here would make
            // a local-only class permanently undeletable.)

            // Same echo race as endClassSession: the session-doc listener may
            // have already nulled currentSession by the time the write above
            // resolves. A throw here bubbled out of the class-delete flow and
            // aborted the deletion of a class whose session HAD been ended.
            if (currentSession) {
                currentSession.state = SESSION_STATES.ENDED;
                currentSession.endTime = endTime;
            }

            if (sessionAutoLockTimer) {
                clearTimeout(sessionAutoLockTimer);
                sessionAutoLockTimer = null;
            }
            if (sessionUpdateInterval) {
                clearInterval(sessionUpdateInterval);
                sessionUpdateInterval = null;
            }
            // Stop following a doc whose class is going away. The listener's
            // own ENDED branch does the same cleanup idempotently if our write
            // echoes back first, so dropping it here is safe either way.
            if (sessionDocUnsub) {
                try { sessionDocUnsub(); } catch (e) { /* noop */ }
                sessionDocUnsub = null;
            }

            localStorage.removeItem('marsvet-active-session');
            currentSession = null;
            _mcLastAnnouncedState = null;   // Announce the next start afresh
            mcUpdateSessionUI();
            return true;
        }

        // Start interval to update session UI
        function startSessionUpdateInterval() {
            if (sessionUpdateInterval) clearInterval(sessionUpdateInterval);
            sessionUpdateInterval = setInterval(() => {
                mcUpdateSessionUI();
            }, 30000); // Update every 30 seconds
        }

        // ==================== RESEARCH CONDITION ASSIGNMENT ====================

        // Storage key for condition assignments
        const CONDITION_STORAGE_KEY = 'marsvet-condition-assignments';

        // Get condition assignments from localStorage
        function getConditionAssignments() {
            const stored = localStorage.getItem(CONDITION_STORAGE_KEY);
            return stored ? JSON.parse(stored) : {};
        }

        // Save condition assignments to localStorage
        /**
         * @param {object} assignments the class->pin map as the action
         *        leaves it.
         * @param {string[]} changed the classes the action changed: the
         *        class assigned, changed or cleared, both names of a rename,
         *        the class deleted. Only the changed classes are written, each as
         *        `assignments` now holds it (absent: cleared), to the local
         *        browser's map and to teacherConditions/{uid}. Every other
         *        class is left as it is stored, here and in the cloud.
         */
        function saveConditionAssignments(assignments, changed) {
            const _changed = Array.isArray(changed) ? changed.filter(Boolean) : [];
            // Applied to the local browser's map as it is NOW, not written as the
            // caller's copy. The caller read the map before its confirm
            // dialog, and the gate's live listener (watchConditionPins) may
            // have moved other classes since: an arm cleared or changed on
            // another browser while the dialog was open. Writing the
            // caller's copy whole put those pins back here.
            let _stored = {};
            try { _stored = JSON.parse(localStorage.getItem(CONDITION_STORAGE_KEY) || '{}') || {}; } catch (_) { _stored = {}; }
            _changed.forEach((cls) => {
                if (assignments[cls]) _stored[cls] = assignments[cls];
                else delete _stored[cls];
            });
            localStorage.setItem(CONDITION_STORAGE_KEY, JSON.stringify(_stored));
            // OWNER-SCOPED, and it must round-trip.
            //
            // The pin decides which arm of the 2x2 a class is in. It lived in
            // localStorage plus one GLOBAL settings/conditionAssignments doc
            // that nothing ever read back, so on any second device — a
            // teacher's laptop after their tablet, a re-imaged machine, a
            // staff-room browser — the map was empty, the Settings picker
            // unlocked, and teams could be minted into whatever arm was
            // chosen next. For a study whose whole design is the assignment,
            // that is the worst thing in hub.html to get wrong.
            //
            // Per-teacher doc, the same shape teacherClasses already uses, so
            // the hydration on sign-in can read exactly the signed-in teacher's pins
            // and nobody else's. The legacy global doc is still written for
            // one release so a device that has not yet loaded the new bundle
            // keeps working.
            //
            // PER CLASS. The save wrote the whole map: first a plain set() of the
            // local map, which deleted from the cloud every pin the saving browser
            // had not learned; then a read-merge-write with the saving browser
            // winning per class, which, on any unrelated save from a browser
            // (or a hub tab left open) holding an old copy, put back an arm
            // cleared on another browser and wrote an old arm over one
            // changed there. Now an action writes only the classes it
            // changed. An assignment sets assignments.<class> and removes
            // cleared.<class>. A clear deletes assignments.<class> and sets
            // cleared.<class> to when, so the teacher's other browsers drop
            // the pin (the gate's applyPinRecord) rather than keep one the
            // cloud has merely stopped listing. A rename is both, a class
            // delete a clear. One set() with merge: true and nested objects:
            // a class name is a map key there, not a path, so a dot in it is
            // safe, and the doc is created when there is none. No read, so
            // nothing written can come from a stale one.
            const _uid = window.currentTeacher?.uid || null;
            if (db && _uid && _changed.length) {
                const _at = new Date().toISOString();
                const _pins = {};
                const _cleared = {};
                _changed.forEach((cls) => {
                    if (assignments[cls]) {
                        _pins[cls] = assignments[cls];
                        _cleared[cls] = firebase.firestore.FieldValue.delete();
                    } else {
                        _pins[cls] = firebase.firestore.FieldValue.delete();
                        _cleared[cls] = _at;
                    }
                });
                db.collection('teacherConditions').doc(_uid).set({
                    assignments: _pins,
                    cleared: _cleared,
                    ownerUid: _uid,
                    updatedAt: _at,
                    updatedBy: window.currentTeacher?.email || 'unknown'
                }, { merge: true })
                    .catch(err => console.error('[saveConditionAssignments] sync failed:', err));
            }
            if (db) {
                // The legacy doc is GLOBAL — one map shared by every teacher,
                // keyed by class name. Writing the signed-in teacher's map over it
                // deleted the others' pins outright, which matters until every
                // device has run the per-teacher migration. So it is a
                // read-merge-write: the stored map underneath the local browser's,
                // and a class the action cleared deleted, or the remote copy
                // would resurrect it.
                const _removed = _changed.filter((cls) => !assignments[cls]);
                const _mergeRemote = (remote) => {
                    const merged = Object.assign({}, remote || {}, _stored);
                    _removed.forEach((cls) => { delete merged[cls]; });
                    return merged;
                };
                const _legacy = db.collection('settings').doc('conditionAssignments');
                _legacy.get()
                    .then((snap) => (snap.exists ? (snap.data().assignments || {}) : {}))
                    .catch(() => ({}))
                    .then((remote) => _legacy.set({
                        assignments: _mergeRemote(remote),
                        updatedAt: new Date().toISOString(),
                        updatedBy: window.currentTeacher?.email || 'unknown'
                    }))
                    .catch(err => console.error('Error syncing condition assignments:', err));
            }
        }

        // Get condition for a specific class (used by student app)
        function getConditionForClass(className) {
            const assignments = getConditionAssignments();
            return assignments[className]?.condition || null;
        }

        // Expose for student app integration
        window.getConditionForClass = getConditionForClass;

        // ==================== DATA TAB SWITCHING ====================

        function switchDataTab(tabName) {
            // Update buttons
            document.querySelectorAll('#data .data-tab-btn').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.tab === tabName);
            });

            // Update content
            document.querySelectorAll('.data-tab-content').forEach(content => {
                content.classList.remove('active');
            });
            document.getElementById(`data-tab-${tabName}`).classList.add('active');
        }

        function mcGradeRow(msg, typed, opts) {
            const button = document.querySelector(`button[data-gid="${opts.gid}"]`);
            if (!button || button.disabled) return Promise.resolve(null);
            return new Promise(resolve => {
                const row = document.createElement('form');
                row.className = 'mc-grade-row';
                row.setAttribute('aria-label', opts.title);
                row.innerHTML = `
                    <label><span></span><input type="text"></label>
                    <label><span></span><textarea rows="3"></textarea></label>
                    <button type="button" class="btn btn-outline" data-act="cancel"></button>
                    <button type="submit" class="btn btn-primary"></button>`;
                const input = row.querySelector('input');
                const note = row.querySelector('textarea');
                const cancel = row.querySelector('[data-act="cancel"]');
                row.querySelector('label:first-child span').textContent = msg;
                row.querySelector('label:nth-child(2) span').textContent = opts.note.label;
                input.value = typed;
                note.value = opts.note.value;
                cancel.textContent = hubT('hub.common.cancel', 'Cancel');
                row.querySelector('[type="submit"]').textContent = opts.okText;
                const close = answer => {
                    row.remove();
                    button.disabled = false;
                    button.focus();
                    resolve(answer);
                    row.refreshAfterClose?.();
                };
                row.addEventListener('submit', event => {
                    event.preventDefault();
                    close({ value: input.value, note: note.value });
                });
                cancel.addEventListener('click', () => close(null));
                row.addEventListener('keydown', event => {
                    if (event.key === 'Escape') { event.preventDefault(); close(null); }
                });
                button.disabled = true;
                button.insertAdjacentElement('afterend', row);
                input.focus();
            });
        }

        // Grade a TEAM report. A collaborative report is one shared artifact,
        // so one grade covers the whole team — collaborative success/failure is
        // shared, not scored per student. `gid` references a group built by
        // mcLoadPendingSubmissions (window._mcGradingGroups); the single
        // decision is fanned out to every contributing writing_submission event
        // (keyed by its eventId), so each member's record carries the same
        // grade while the immutable events stay untouched.
        async function gradeTeamReport(gid) {
            const group = (window._mcGradingGroups || {})[gid];
            if (!group || !group.eventIds || !group.eventIds.length) return;
            const teamLbl = group.teamName || hubT('hub.mc.grading.teamUnnamed', 'Team (unnamed)');

            // Pre-fill the auto-check's suggestion so the teacher confirms or
            // edits one grade instead of scoring from scratch. A report graded
            // before opens with its own grade and feedback ("Change grade").
            const current = group.current || '';
            // A bare number keeps a pre-filled /100 scale.
            const suggested = group.suggested ? group.suggested + '/100' : '';
            const gradeMsg = current
                ? hubT('hub.mc.grading.changeTeamGrade', 'Change the team’s grade (now {g}):').replace('{g}', current)
                : suggested
                    ? hubT('hub.mc.grading.enterTeamGradeSuggested', 'The auto-check suggests {n}/100. Confirm or edit the team’s grade:').replace('{n}', group.suggested)
                    : hubT('hub.mc.grading.enterTeamGrade', 'Enter one grade for the whole team (for example 17/20 or 85/100):');
            const outOf100 = /\/100$/.test(current || suggested);
            const gradeOnScale = (text) => {
                const m = /^(\d{1,3}(?:[.,]\d{1,2})?)(\/20|\/100|%)?$/.exec(String(text).replace(/\s+/g, ''));
                if (!m) return null;
                const n = parseFloat(m[1].replace(',', '.'));
                const outOf = m[2] === '/20' ? 20 : (m[2] || outOf100 || n > 20 ? 100 : 20);
                return (isFinite(n) && n <= outOf) ? n + '/' + outOf : null;
            };
            // Keep the grade and feedback in one row until the grade is valid or the teacher cancels.
            let grade = null;
            let typed = current || suggested;
            let feedback = group.currentFeedback || '';
            let msg = gradeMsg;
            for (;;) {
                const answer = await mcGradeRow(msg, typed, {
                    gid,
                    title: `${hubT('hub.mc.grading.gradeTeamTitle', 'Grade team report')} — ${teamLbl}`,
                    okText: hubT('hub.mc.grading.saveGrade', 'Save grade'),
                    note: { label: hubT('hub.mc.grading.enterFeedback', 'Feedback for the team (optional):'), value: feedback },
                });
                // Cancel saves neither the grade nor the feedback.
                if (answer === null) return;
                typed = String((answer && answer.value) || '').trim();
                feedback = String((answer && answer.note) || '').trim();
                if (!typed) {
                    msg = hubT('hub.mc.grading.gradeRequired', 'Type a grade to save it, or press Cancel.') + '\n\n' + gradeMsg;
                    continue;
                }
                grade = gradeOnScale(typed);
                if (grade) break;
                msg = hubT('hub.mc.grading.gradeNotOnScale', '“{g}” is not a grade. Type a number out of 20 (for example 17/20) or out of 100 (for example 85/100).')
                    .replace('{g}', typed) + '\n\n' + gradeMsg;
            }

            if (grade.endsWith('/20') && !typed.includes('/') && !await mvConfirm(
                hubT('hub.mc.grading.confirm20', 'Saved as {grade}. Confirm?').replace('{grade}', grade),
                { okText: hubT('hub.mc.grading.saveGrade', 'Save grade'), cancelText: hubT('hub.common.cancel', 'Cancel') })) return;

            try {
                // One decision, fanned out across every submission in the team
                // report. A batch keeps it atomic — all contributors get the
                // grade together or none do.
                const batch = db.batch();
                group.eventIds.forEach(eid => {
                    batch.set(db.collection('gradingDecisions').doc(eid), {
                        graded: true,
                        grade: grade,
                        feedback: feedback || '',
                        team: group.teamName || null,
                        // WHICH report the grade is for.
                        // Without the two fields the gradebook bucketed by team NAME
                        // alone, so a team graded 85/100 at location 1 and
                        // 90/100 at location 2 had two grades under one key and
                        // exported as `teacher (conflicting)` — reporting a
                        // teacher's two deliberate grades as a disagreement.
                        // Additive: `gradingDecisions` has no shape validator
                        // (its create rule checks only the teacherUid stamp
                        // below), so the addition needs no rules change and therefore
                        // cannot hit the deploy race described in
                        // firebase-rules.yml.
                        scenarioId: group.scenarioId || null,
                        locationIndex: (typeof group.locationIndex === 'number')
                            ? group.locationIndex : null,
                        gradedAt: firebase.firestore.FieldValue.serverTimestamp(),
                        // Ownership + stable identity. The gradebook joined
                        // by bare display name — so two teachers'
                        // identically-named teams ("Team 1") merged into one
                        // bucket and the wrong team's grade landed in the
                        // export. teacherUid scopes every read to its
                        // teacher; teamId gives future joins a
                        // collision-free key.
                        //
                        // Not optional any more: firestore.rules creates a
                        // decision only when teacherUid is the caller's own
                        // uid, and reads a teacher's decisions by it. The
                        // uid of firebase.auth().currentUser is exactly the
                        // request.auth.uid the rule compares; it is null only
                        // when nobody is signed in, and then isTeacher()
                        // refuses the write anyway.
                        teacherUid: (firebase.auth().currentUser || {}).uid || null,
                        teamId: group.teamId || null
                    }, { merge: true });
                });
                // Bounded, so an offline commit reports something.
                // Without the bound the teacher pressed "Save grade", the dialog
                // closed, and nothing else ever happened: no toast, no alert,
                // no error. They reasonably concluded the button was broken
                // and closed the tab — which is what actually destroyed the
                // grade. (analytics/firebase-service.js, loaded by the hub,
                // asks for IndexedDB persistence, but the SDK refuses it once
                // a read has already started Firestore — the gate's teachers
                // read races it — so the queued mutation may live only in
                // the SDK's memory, and the bound is what guarantees the
                // teacher hears anything at all.)
                await hubWithTimeout(batch.commit(), HUB_SAVE_TIMEOUT_MS);

                mvToast(hubT('hub.mc.grading.teamGraded', 'Team report graded.'));
                // Re-reads the decisions only: a grade changes nothing else.
                mcLoadPendingSubmissions({ reuseReads: true });
            } catch (error) {
                if (error && error.message === 'timeout') {
                    // Deliberately NOT "the grade was lost". The commit is
                    // still in flight and may yet land, so claiming failure
                    // would be its own lie — the teacher would re-grade a
                    // report that saved fine. What the copy does instead is
                    // name the single action that decides the outcome.
                    //
                    // mvAlert, not mvToast: a toast fades, and the warning needs to
                    // survive the teacher looking away. The list is NOT
                    // refreshed — the submission stays in Pending, which is
                    // the truthful state until the write is acknowledged.
                    console.warn('[grading] team grade commit timed out:', teamLbl);
                    mvAlert(
                        hubT('hub.mc.grading.saveTimeout',
                             'The grade for {team} has not been saved yet — the connection is not responding. Keep the tab open and it will finish saving on its own once you are back online. If you close the tab now the grade is lost and you will have to enter it again.')
                            .replace('{team}', teamLbl),
                        { title: hubT('hub.mc.grading.saveTimeoutTitle', 'Grade not confirmed') });
                    return;
                }
                console.error('Error grading team report:', error);
                mvAlert(hubT('hub.mc.grading.saveFail', 'The grade could not be saved. Please try again.'));
            }
        }

        // ==========================================
        // ADMIN FUNCTIONS
        // ==========================================

        // Teacher activation PIN — admin-only. The PIN is stored HASHED at
        // secureSettings/teacherActivation.pinHash (SHA-256 hex), which only
        // an admin can read: the teachers/{uid} rule checks each activation
        // request's proof against it (teacher-login.html activationProofFor).
        // Eight digits or more, because a refused request costs an attacker
        // nothing and the rules cannot count guesses. The
        // secureSettings rule permits the write only for an admin
        // (teachers/{uid}.isAdmin == true), which the designated admin gets via
        // the hub's self-heal on load. Lets the admin configure teacher onboarding
        // from the hub instead of a service-account script.
        async function _sha256Hex(text) {
            const buf = new TextEncoder().encode(text);
            const hash = await crypto.subtle.digest('SHA-256', buf);
            return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
        }

        async function mcLoadTeacherPinStatus() {
            const el = document.getElementById('pin-current-status');
            if (!el || typeof db === 'undefined' || !db) return;
            try {
                const doc = await db.collection('secureSettings').doc('teacherActivation').get();
                if (doc.exists && doc.data().pinHash && doc.data().pinPolicy !== 'digits-8-12') {
                    // Set before the 8-digit minimum: possibly a 4-digit PIN,
                    // which an online guesser gets through in a day of rules
                    // reads. The stored hash cannot say how long it was, so a
                    // PIN set by this hub carries the policy it was checked against.
                    el.innerHTML = `<span style="color: #B3261E;">${hubT('hub.admin.pin.weak', '⚠ The current PIN was set before PINs had to be 8–12 digits. Set a new one below.')}</span>`;
                } else if (doc.exists && doc.data().pinHash) {
                    // Escaped: any admin may write updatedBy, and this line
                    // renders in the designated admin's session.
                    const by = doc.data().updatedBy ? ' · ' + mcV2Escape(doc.data().updatedBy) : '';
                    el.innerHTML = `<span style="color: var(--secondary);">${hubT('hub.admin.pin.isSet', '✓ A teacher PIN is currently set.')}</span>${by}`;
                } else {
                    el.innerHTML = `<span style="color: #B3261E;">${hubT('hub.admin.pin.notSet', '⚠ No teacher PIN is set — new teachers cannot activate until you set one below.')}</span>`;
                }
            } catch (e) { el.textContent = ''; }
        }

        window.mcSetTeacherPin = async function () {
            const input = document.getElementById('admin-teacher-pin');
            const status = document.getElementById('admin-pin-status');
            if (!input || typeof db === 'undefined' || !db) return;
            if (window.currentTeacher?.isAdmin !== true) {
                mvToast(hubT('hub.admin.pin.adminOnly', 'Only an admin can set the teacher PIN.'));
                return;
            }
            const pin = (input.value || '').trim();
            const setStatus = (msg, ok) => { if (status) { status.style.color = ok ? 'var(--secondary)' : '#B3261E'; status.textContent = msg; } };
            if (!/^\d{8,12}$/.test(pin)) {
                setStatus(hubT('hub.admin.pin.invalid', 'Use 8–12 digits.'), false);
                return;
            }
            const ok = await mvConfirm(
                hubT('hub.admin.pin.confirm', 'Set the new teacher activation PIN? Teachers you share it with can then request an account (you still approve each one).'),
                { title: hubT('hub.admin.pin.title', 'Teacher activation PIN'), okText: hubT('hub.admin.pin.set', 'Set PIN') });
            if (!ok) return;
            try {
                const pinHash = await _sha256Hex(pin);
                await db.collection('secureSettings').doc('teacherActivation').set({
                    pinHash: pinHash,
                    // What the PIN was checked against (see mcLoadTeacherPinStatus).
                    pinPolicy: 'digits-8-12',
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    updatedBy: window.currentTeacher?.email || null
                }, { merge: true });
                input.value = '';
                setStatus(hubT('hub.admin.pin.saved', 'PIN saved. Share it with your teachers.'), true);
                mcLoadTeacherPinStatus();
            } catch (e) {
                console.error('[admin] set teacher PIN failed:', e);
                setStatus(hubT('hub.admin.pin.failed', 'Could not save the PIN (admin only). Refresh and try again.'), false);
            }
        };

        // Load activated teachers list
        // Only admins can see admin controls
        async function loadTeacherList() {
            if (!db) {
                document.getElementById('teachers-list').innerHTML = '<p>' + hubT('hub.admin.noCloud', 'Cloud storage is not configured.') + '</p>';
                return;
            }

            const currentUserIsAdmin = window.currentTeacher?.isAdmin === true;

            // Refresh the pending-approval list alongside the activated list.
            loadPendingTeachers();

            // The teacher roster is admin-only data (it carries every teacher's
            // email). Firestore rules now deny `list` on /teachers to non-admins,
            // so don't even fire the query for a regular teacher — show the
            // admin-only notice instead of surfacing a permission error.
            if (!currentUserIsAdmin) {
                const el = document.getElementById('teachers-list');
                if (el) el.innerHTML = '<p style="margin-top: 15px; color: var(--text-light); font-style: italic;">Only admins can manage teacher accounts.</p>';
                return;
            }

            try {
                const snapshot = await db.collection('teachers').where('activated', '==', true).get();
                const teachers = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

                // Collapse duplicate teacher rows that share an email — a teacher
                // whose browser kept minting fresh uids piles up a new row
                // each session. Keep one per email (prefer an admin row, else the
                // most recently activated); emailless rows are kept as-is.
                const _ms = (t) => { try { return (t.activatedAt && t.activatedAt.toDate) ? t.activatedAt.toDate().getTime() : 0; } catch (e) { return 0; } };
                const _byEmail = new Map(); const _noEmail = [];
                teachers.forEach(t => {
                    const key = (t.email || '').trim().toLowerCase();
                    if (!key) { _noEmail.push(t); return; }
                    const cur = _byEmail.get(key);
                    if (!cur || (t.isAdmin && !cur.isAdmin) || (!!t.isAdmin === !!cur.isAdmin && _ms(t) > _ms(cur))) _byEmail.set(key, t);
                });
                const dedupedTeachers = [..._byEmail.values(), ..._noEmail];
                // Non-PII handle shown instead of a name (GDPR-clean — no first/
                // last names stored or displayed). Deterministic from the email
                // (or uid) so the same teacher keeps the same "Teacher · XXXX".
                const teacherHandle = (t) => {
                    const basis = String(t.email || t.id || '').toLowerCase();
                    let h = 0; for (let i = 0; i < basis.length; i++) h = (h * 31 + basis.charCodeAt(i)) >>> 0;
                    return hubT('hub.admin.teacherHandle', 'Teacher · {code}').replace('{code}', h.toString(36).toUpperCase().slice(-4).padStart(4, '0'));
                };

                const listEl = document.getElementById('teachers-list');
                if (dedupedTeachers.length === 0) {
                    listEl.innerHTML = '<p style="color: var(--text-light);">' + hubT('hub.admin.noTeachers', 'No activated teachers') + '</p>';
                } else {
                    // Teacher name/email are free-text the teacher sets on their
                    // own /teachers doc; the teacher list renders in the ADMIN console,
                    // so escape to prevent a teacher->admin stored-XSS escalation.
                    const esc = (val) => MV.html.escape(val);
                    // You cannot revoke your OWN access — that would lock the
                    // console out / leave no admin. Hide the self Revoke button.
                    // NOTE: currentTeacher is keyed by .uid (set from the auth
                    // user.uid, which is also the teachers/{uid} doc id == t.id).
                    // Comparing against .id here would always be undefined → the self
                    // button would never hide and self-revoke would go through.
                    const selfId = window.currentTeacher?.uid || null;
                    listEl.innerHTML = dedupedTeachers.map(t => `
                        <div style="display: flex; justify-content: space-between; align-items: center; padding: 15px; background: white; border-radius: 8px; margin-bottom: 10px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                            <div>
                                <strong>${esc(teacherHandle(t))}</strong>
                                ${t.isAdmin ? '<span style="background: var(--accent); color: white; padding: 2px 8px; border-radius: 6px; font-size: 0.75rem; margin-left: 8px;">' + hubT('hub.admin.badge', 'Admin') + '</span>' : ''}
                                <div style="font-size: 0.9rem; color: var(--text-light);">${esc(t.email || '')}</div>
                                <div style="font-size: 0.8rem; color: var(--text-light);">${hubT('hub.admin.activatedOn', 'Activated: {date}').replace('{date}', t.activatedAt ? hubDate(t.activatedAt.toDate()) : hubT('hub.admin.unknown', 'Unknown'))}</div>
                            </div>
                            <div style="display: flex; gap: 10px;">
                                ${!t.isAdmin ? `<button class="btn btn-outline" data-teacher-id="${esc(t.id)}" data-on-click="makeAdmin(this.dataset.teacherId)" style="padding: 8px 16px;"><span class="micon micon-user-check" aria-hidden="true"></span> ${hubT('hub.admin.makeAdmin', 'Make Admin')}</button>` : ''}
                                ${t.id === selfId
                                    ? '<span style="color: var(--text-light); font-size: 0.85rem; font-style: italic; align-self: center;">' + hubT('hub.admin.yourAccount', 'Your account') + '</span>'
                                    : `<button class="btn" style="background: #B3261E; color: white; padding: 8px 16px;" data-teacher-id="${esc(t.id)}" data-on-click="revokeTeacher(this.dataset.teacherId)"><span class="micon micon-ban" aria-hidden="true"></span> ${hubT('hub.admin.revoke', 'Revoke')}</button>`}
                            </div>
                        </div>
                    `).join('');
                }
                // Only admins reach the render (the non-admin notice and
                // early return are above), so the action buttons are
                // unconditional here.
            } catch (error) {
                console.error('Error loading teachers:', error);
                document.getElementById('teachers-list').innerHTML = '<p style="color: #B3261E;">Error loading data</p>';
            }
        }

        // Revoke teacher access (admin only)
        async function revokeTeacher(teacherId) {
            if (!window.currentTeacher?.isAdmin) {
                mvToast(hubT('hub.admin.onlyRevoke', 'Only admins can revoke teacher access.'));
                return;
            }
            if (teacherId && teacherId === window.currentTeacher?.uid) {
                await mvAlert(hubT('hub.admin.selfRevoke', "You can't revoke your own admin access — ask another admin to do it, so the console is never left without an admin."), { title: hubT('hub.admin.selfRevokeTitle', "Can't revoke yourself") });
                return;
            }
            if (!await mvConfirm(hubT('hub.admin.revokeConfirm', "Revoke the teacher's access? They will need to re-enter the PIN to regain access."), { title: hubT('hub.admin.revokeTitle', 'Revoke access?'), okText: hubT('hub.admin.revoke', 'Revoke'), cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true })) return;

            try {
                await db.collection('teachers').doc(teacherId).update({
                    activated: false,
                    // Clear the pending-request marker too, so a REVOKED teacher
                    // doesn't fall back into the "Pending approval" list (which
                    // queries activationRequested==true && !activated) looking
                    // like a fresh request. They re-request by entering the PIN.
                    activationRequested: false,
                    // Clearing `activated` alone only removed them from the
                    // roster (which queries activated==true). Every server-side
                    // privilege is keyed off isAdmin: isTeacher() is
                    // `activated==true || isAdmin==true`, and isExistingAdmin()
                    // is `isAdmin==true`. So a revoked admin kept secureSettings
                    // (the teacher PIN hash), admin deletes and teacher approval —
                    // and could write activated:true straight back to its own doc
                    // through the isExistingAdmin() branch of the teachers update
                    // rule. Revocation has to clear the flag that grants power,
                    // not just the one the roster reads.
                    isAdmin: false,
                    revokedAt: firebase.firestore.FieldValue.serverTimestamp()
                });
                // Duplicate same-email accounts keep their power unless swept.
                // The roster COLLAPSES rows by email (a teacher whose browser
                // kept minting fresh uids piles up docs), so Revoke only ever
                // saw the one visible row — every hidden duplicate stayed
                // activated:true, still passing isTeacher() and the hub gate.
                // The admin read a success toast while access remained. Sweep
                // every doc sharing the revoked account's email.
                try {
                    const revokedEmail = await db.collection('teachers').doc(teacherId).get()
                        .then(d => ((d.data() || {}).email || '').trim().toLowerCase())
                        .catch(() => '');
                    if (revokedEmail) {
                        const dupes = await db.collection('teachers')
                            .where('email', '==', revokedEmail).get();
                        const batch = db.batch();
                        let swept = 0;
                        dupes.docs.forEach(d => {
                            if (d.id === teacherId) return;
                            const t = d.data() || {};
                            if (t.activated === true || t.isAdmin === true || t.activationRequested === true) {
                                batch.update(d.ref, {
                                    activated: false, isAdmin: false, activationRequested: false,
                                    revokedAt: firebase.firestore.FieldValue.serverTimestamp()
                                });
                                swept++;
                            }
                        });
                        if (swept > 0) {
                            await batch.commit();
                        }
                    }
                } catch (e) {
                    console.warn('[hub] duplicate-account revoke sweep failed:', e);
                    mvAlert(hubT('hub.admin.revokeSweepFail',
                        'Access was revoked for the visible account, but the same email has other sign-ins that could not be revoked. Revoke again once your connection recovers.'),
                        { title: hubT('hub.admin.errTitle', 'Something went wrong') });
                }
                mvToast(hubT('hub.admin.revoked', 'Teacher access revoked.'));
                loadTeacherList();
            } catch (error) {
                console.error('Error revoking teacher:', error);
                mvAlert(hubT('hub.admin.revokeFail', 'Could not revoke that teacher’s access.'), { title: hubT('hub.admin.errTitle', 'Something went wrong') });
            }
        }

        // Make teacher an admin (admin only)
        async function makeAdmin(teacherId) {
            if (!window.currentTeacher?.isAdmin) {
                mvToast(hubT('hub.admin.onlyPromote', 'Only admins can promote other teachers to admin.'));
                return;
            }
            if (!await mvConfirm(hubT('hub.admin.makeAdminConfirm', 'Make the teacher an admin? Admins can manage other teachers.'), { title: hubT('hub.admin.makeAdminTitle', 'Make admin?'), okText: hubT('hub.admin.makeAdminOk', 'Make admin'), cancelText: hubT('hub.common.cancel', 'Cancel') })) return;

            try {
                await db.collection('teachers').doc(teacherId).update({
                    isAdmin: true
                });
                mvToast(hubT('hub.admin.nowAdmin', 'Teacher is now an admin.'));
                loadTeacherList();
            } catch (error) {
                console.error('Error making admin:', error);
                mvAlert(hubT('hub.admin.adminFail', 'Could not change that teacher’s admin status.'), { title: hubT('hub.admin.errTitle', 'Something went wrong') });
            }
        }

        // ---------- Pending-teacher approval (admin only) ----------
        // A teacher who entered the PIN can no longer activate themselves (the
        // server won't trust a self-set activation flag — that was the
        // self-grant hole). They land in the pending list with activationRequested:true
        // + activated:false; an admin approves them here, which is the ONLY way
        // the activated bit gets set for a non-admin (firestore.rules).
        // Count bubble on the Admin tab button, so waiting activation
        // requests are visible from ANY tab (the pending list itself renders
        // only inside the hidden Admin tab). Shares the pending query.
        function _setAdminPendingBadge(count) {
            const badge = document.getElementById('admin-pending-badge');
            if (!badge) return;
            badge.textContent = count > 0 ? String(count) : '';
            badge.style.display = count > 0 ? 'inline-block' : 'none';
        }
        async function refreshAdminPendingBadge() {
            if (!db || window.currentTeacher?.isAdmin !== true) return;
            try {
                const snap = await db.collection('teachers').where('activationRequested', '==', true).get();
                const n = snap.docs.map(d => d.data() || {}).filter(t => t.activated !== true).length;
                _setAdminPendingBadge(n);
            } catch (e) { /* badge only — the Admin tab still shows the list */ }
        }

        async function loadPendingTeachers() {
            const wrap = document.getElementById('pending-teachers-wrap');
            const listEl = document.getElementById('pending-teachers-list');
            if (!wrap || !listEl) return;
            if (!db || window.currentTeacher?.isAdmin !== true) { wrap.style.display = 'none'; return; }
            try {
                const snap = await db.collection('teachers').where('activationRequested', '==', true).get();
                const pending = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                    .filter(t => t.activated !== true);
                _setAdminPendingBadge(pending.length);
                if (pending.length === 0) { wrap.style.display = 'none'; listEl.innerHTML = ''; return; }
                // Teacher name/email are free-text the teacher set on their own
                // doc; escape before rendering in the admin console (stored-XSS).
                const esc = (val) => MV.html.escape(val);
                // The admin needs the real name + email to recognise who they're
                // approving (unlike the activated list's GDPR handle) — that is
                // the whole point of the approval gate. The e-mail is the
                // requester's verified sign-in address (the rules bind it to
                // the sign-in token); the name is only what they typed.
                listEl.innerHTML = pending.map(t => `
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; padding:14px; background:white; border-radius:8px; margin-bottom:10px; box-shadow:0 1px 3px rgba(0,0,0,0.08);">
                        <div style="min-width:0;">
                            <strong>${esc(t.name || hubT('hub.students.noName', '(no name)'))}</strong>
                            <span style="font-size:0.85rem; color:var(--text-light);">(${esc(hubT('hub.admin.nameAsTyped', 'name as typed by the requester'))})</span>
                            <div style="font-size:0.9rem; color:var(--text-light); overflow:hidden; text-overflow:ellipsis;">${esc(hubT('hub.admin.signInEmail', 'Verified sign-in e-mail:'))} ${esc(t.email || '')}</div>
                        </div>
                        <div style="display:flex; gap:10px; flex:none;">
                            <button class="btn" style="background:var(--secondary); color:white; padding:8px 16px;" data-teacher-id="${esc(t.id)}" data-on-click="approveTeacher(this.dataset.teacherId)"><span class="micon micon-circle-check" aria-hidden="true"></span> ${esc(hubT('hub.admin.approve', 'Approve'))}</button>
                            <button class="btn btn-outline" style="padding:8px 14px;" data-teacher-id="${esc(t.id)}" data-on-click="dismissPendingTeacher(this.dataset.teacherId)">${esc(hubT('hub.admin.dismiss', 'Dismiss'))}</button>
                        </div>
                    </div>
                `).join('');
                wrap.style.display = '';
            } catch (e) {
                console.warn('[hub] loadPendingTeachers failed:', e);
                wrap.style.display = 'none';
            }
        }

        async function approveTeacher(teacherId) {
            if (window.currentTeacher?.isAdmin !== true) { mvToast(hubT('hub.admin.onlyApprove', 'Only admins can approve teachers.')); return; }
            if (!await mvConfirm(hubT('hub.admin.approveConfirm', 'Approve the teacher? They will be able to sign in to the hub.'), { title: hubT('hub.admin.approve', 'Approve'), okText: hubT('hub.admin.approve', 'Approve') })) return;
            try {
                await db.collection('teachers').doc(teacherId).update({
                    activated: true,
                    // The request is fulfilled — clear the pending marker so an
                    // approved teacher never resurfaces in the Pending list if
                    // they are later revoked.
                    activationRequested: false,
                    activatedAt: firebase.firestore.FieldValue.serverTimestamp()
                });
                mvToast(hubT('hub.admin.approved', 'Teacher approved.'));
                loadPendingTeachers();
                loadTeacherList();
            } catch (e) {
                console.error('Error approving teacher:', e);
                mvAlert(hubT('hub.admin.approveFail', 'Could not approve that teacher.'), { title: hubT('hub.admin.errTitle', 'Something went wrong') });
            }
        }

        async function dismissPendingTeacher(teacherId) {
            if (window.currentTeacher?.isAdmin !== true) { mvToast(hubT('hub.admin.onlyManage', 'Only admins can manage teachers.')); return; }
            if (!await mvConfirm(hubT('hub.admin.dismissConfirm', 'Dismiss the request? The teacher stays inactive and would need to enter the PIN again to re-request.'), { title: hubT('hub.admin.dismiss', 'Dismiss'), okText: hubT('hub.admin.dismiss', 'Dismiss'), danger: true })) return;
            try {
                await db.collection('teachers').doc(teacherId).update({ activationRequested: false });
                mvToast(hubT('hub.admin.dismissed', 'Request dismissed.'));
                loadPendingTeachers();
            } catch (e) {
                console.error('Error dismissing request:', e);
                mvAlert(hubT('hub.admin.dismissFail', 'Could not dismiss that request.'), { title: hubT('hub.admin.errTitle', 'Something went wrong') });
            }
        }
        window.approveTeacher = approveTeacher;
        window.dismissPendingTeacher = dismissPendingTeacher;

        // Load teacher list when page loads
        document.addEventListener('DOMContentLoaded', () => {
            // Wait a bit for auth to complete, then display teacher info
            setTimeout(() => {
                displayTeacherInfo();
                // Load teacher list if Firebase is available
                if (db) {
                    loadTeacherList();
                }
                // Populate content editor scenario select
                populateEditScenarioSelect();
            }, 1500);
        });

        // ==========================================
        // CONTENT EDITOR FUNCTIONS
        // ==========================================

        let currentEditScenario = null;
        let editedContent = {};
        let currentWritingLocationIndex = 0;
        let displayedWritingTask;
        let currentEditTab = 1;
        const editTranslations = new Map();

        function trackEditTranslation(input, owner, key, original = owner?.[key]) {
            if (!input) return;
            if (input.nextElementSibling?.className === 'edit-el-stale') input.nextElementSibling.remove();
            if (!owner || typeof original?.en !== 'string') return;

            const badge = document.createElement('small');
            badge.className = 'edit-el-stale';
            badge.style.cssText = 'background: #F5EDDC; color: #704300; padding: 2px 6px; border-radius: 5px;';
            badge.dataset.i18n = 'hub.ee.elStale';
            badge.textContent = hubT('hub.ee.elStale', 'Greek not updated');
            badge.hidden = !original.elStale;
            input.after(badge);

            // A station switch or row redraw must keep the English loaded before any edits.
            if (!editTranslations.has(owner)) editTranslations.set(owner, {});
            const fields = editTranslations.get(owner);
            fields[key] = { en: fields[key]?.en ?? original.en, badge };
        }

        // Edit Tab Navigation
        function goToEditTab(tabNum) {
            currentEditTab = tabNum;

            // Hide all panels
            document.querySelectorAll('.edit-panel').forEach(p => p.style.display = 'none');

            // Show selected panel
            const panel = document.getElementById('edit-panel-' + tabNum);
            if (panel) panel.style.display = 'block';
            if (tabNum === 5 || tabNum === 6) {
                const fields = document.getElementById(tabNum === 5 ? 'edit-writing-fields' : 'vocab-edit-list');
                fields.before(document.getElementById('writing-location-label'));
            }

            // Update tab styling
            document.querySelectorAll('.edit-tab').forEach(tab => {
                const isActive = parseInt(tab.dataset.tab) === tabNum;
                tab.classList.toggle('active', isActive);
                tab.setAttribute('aria-current', String(isActive));
                tab.style.background = isActive ? '#D0D7DE' : 'transparent';
                const label = tab.lastElementChild;
                if (label) {
                    label.style.fontWeight = isActive ? '600' : '400';
                    label.style.color = isActive ? 'var(--primary)' : 'var(--text)';
                }
            });

            // Update navigation buttons
            const prevBtn = document.getElementById('edit-btn-prev');
            const nextBtn = document.getElementById('edit-btn-next');

            if (prevBtn) {
                prevBtn.style.display = tabNum > 1 ? 'block' : 'none';
            }

            if (nextBtn) {
                if (tabNum < 6) {
                    nextBtn.style.display = 'block';
                    const tabKeys = ['hub.ce.step.characters', 'hub.ce.step.scenes', 'hub.ce.step.collaboration', 'hub.ce.step.challenges', 'hub.ce.step.media'];
                    const tabNames = ['Characters', 'Scenes', 'Collaboration', 'Challenges', 'Media & Vocab'];
                    const tName = (typeof window.i18nT === 'function') ? window.i18nT(tabKeys[tabNum - 1], tabNames[tabNum - 1]) : tabNames[tabNum - 1];
                    const tFmt = (typeof window.i18nT === 'function') ? window.i18nT('hub.ce.btn.nextFmt', 'Next: {x} →') : 'Next: {x} →';
                    nextBtn.textContent = tFmt.replace('{x}', tName);
                } else {
                    nextBtn.style.display = 'none';
                }
            }
        }

        function nextEditTab() {
            if (currentEditTab < 6) {
                goToEditTab(currentEditTab + 1);
            }
        }

        function prevEditTab() {
            if (currentEditTab > 1) {
                goToEditTab(currentEditTab - 1);
            }
        }

        // Populate scenario selector for editing
        function populateEditScenarioSelect() {
            const select = document.getElementById('edit-scenario-select');
            if (!select) return;

            select.innerHTML = '<option value="">' + hubT('hub.ce.opt.chooseScenario', '-- Choose a scenario --') + '</option>';

            if (typeof SCENARIOS_DATA !== 'undefined') {
                const seen = new Set();
                for (const [specId, specData] of Object.entries(SCENARIOS_DATA)) {
                    specData.scenarios.forEach(scenario => {
                        if (seen.has(scenario.id)) return;   // Week 0 lives in every bucket
                        seen.add(scenario.id);
                        const option = document.createElement('option');
                        option.value = JSON.stringify({ specId, scenario });
                        option.textContent = `${hubSectorLabel(specId, specData)} - ${scenarioLibraryLabel(scenario) || (Number(scenario.week) === 0 ? hubT('hub.mc.session.training', 'Training') : hubT('hub.mc.cls.weekN', 'Week {n}').replace('{n}', scenario.week))}: ${hubScenarioName(scenario)}`;
                        select.appendChild(option);
                    });
                }
            }
        }

        // Create a new scenario from scratch.
        //
        // NOT WIRED: no control, handler or script in the page calls createNewScenario,
        // and it is not exported on window — the editor only edits a
        // built-in loaded through loadScenarioForEdit. Before wiring it,
        // note it resets only the name/description fields and the media +
        // vocabulary lists; the characters, scenes, collaboration and
        // writing-task panels would still show the scenario loaded
        // before, and saveScenarioToFirebase reads those forms.
        function createNewScenario() {
            const panels = document.getElementById('editor-panels');
            const instructions = document.getElementById('editor-instructions');
            const select = document.getElementById('edit-scenario-select');

            // Reset selection
            select.value = '';

            // Create empty scenario template
            const defaultLocations = 2;
            const minutesPerStation = 20;
            currentEditScenario = {
                id: 'custom-' + Date.now(),
                version: '1.0.0',
                sector: 'Custom',
                specialization: 'Teacher Created',
                name: { en: '', el: '' },
                description: { en: '', el: '' },
                targetLevel: 'B1-B2',
                estimatedDuration: defaultLocations * minutesPerStation,
                groupSize: { min: 2, max: 4 },   // teams of two, three or four in every arm
                week: 1,
                locations: [
                    {
                        id: 'location_1',
                        order: 1,
                        name: { en: 'Station 1', el: 'Σταθμός 1' },
                        content: {
                            introduction: { en: '', el: '' },
                            scenario: { en: '', el: '' },
                            vocabulary: []
                        },
                        writingTask: {
                            type: 'professional_document',
                            instruction: { en: '', el: '' },
                            scaffolding: { high: { template: '' }, low: { hints: [] } }
                        },
                        arObjects: []
                    },
                    {
                        id: 'location_2',
                        order: 2,
                        name: { en: 'Station 2', el: 'Σταθμός 2' },
                        content: {
                            introduction: { en: '', el: '' },
                            scenario: { en: '', el: '' },
                            vocabulary: []
                        },
                        writingTask: {
                            type: 'professional_document',
                            instruction: { en: '', el: '' },
                            scaffolding: { high: { template: '' }, low: { hints: [] } }
                        },
                        arObjects: []
                    }
                ]
            };

            // Clear form fields
            document.getElementById('edit-name-en').value = '';
            document.getElementById('edit-desc-en').value = '';

            // Render empty lists
            renderARImagesList();
            renderVocabEditList();

            // Show panels
            panels.style.display = 'block';
            instructions.style.display = 'none';

            // Focus on name field
            document.getElementById('edit-name-en').focus();
        }

        // Load scenario into editor
        async function loadScenarioForEdit() {
            const select = document.getElementById('edit-scenario-select');
            const panels = document.getElementById('editor-panels');
            const instructions = document.getElementById('editor-instructions');
            const statusEl = document.getElementById('save-status');

            if (!select || !select.value) {
                if (panels) panels.style.display = 'none';
                if (instructions) instructions.style.display = 'block';
                return;
            }

            const data = JSON.parse(select.value);
            let originalScenario = data.scenario;

            // Check if the SIGNED-IN teacher has their own custom copy in Firebase
            // (keyed by owner, so another teacher's copy is never loaded and a
            // built-in with no copy of your own shows the pristine original).
            const editDocId = customScenarioDocId(originalScenario.id);
            if (db && editDocId) {
                try {
                    const customDoc = await db.collection('customScenarios').doc(editDocId).get();
                    if (customDoc.exists) {
                        // Merge custom fields with original
                        currentEditScenario = { ...originalScenario, ...customDoc.data() };
                        if (statusEl) statusEl.innerHTML = '<span style="color: var(--primary-text);"><span class="micon micon-square-pen" aria-hidden="true"></span> Editing custom version</span>';
                    } else {
                        currentEditScenario = originalScenario;
                        if (statusEl) statusEl.innerHTML = '<span style="color: var(--text-light);"><span class="micon micon-file-text" aria-hidden="true"></span> Editing original version</span>';
                    }
                } catch (error) {
                    console.error('Error loading custom scenario:', error);
                    currentEditScenario = originalScenario;
                }
            } else {
                currentEditScenario = originalScenario;
            }

            window.MARSVET_normalizeScenarioShape(currentEditScenario);
            editedContent = {};
            editTranslations.clear();
            currentWritingLocationIndex = 0;
            populateWritingLocationSelector();

            // Populate basic info - with null checks
            const nameEl = document.getElementById('edit-name-en');
            const descEl = document.getElementById('edit-desc-en');
            const specEl = document.getElementById('edit-specialization');
            const weekEl = document.getElementById('edit-week');
            const englishOnly = document.getElementById('edit-story-english-only');

            if (englishOnly) englishOnly.hidden = !currentEditScenario.id.startsWith('custom-') || !!currentEditScenario.name?.el;
            if (nameEl) nameEl.value = currentEditScenario.name?.en || '';
            if (descEl) descEl.value = currentEditScenario.description?.en || '';
            trackEditTranslation(nameEl, currentEditScenario, 'name');
            trackEditTranslation(descEl, currentEditScenario, 'description');
            if (specEl) specEl.value = currentEditScenario.specialization || data.specId || '';
            if (weekEl) weekEl.value = scenarioLibraryLabel(currentEditScenario) || (Number(currentEditScenario.week) === 0 ? hubT('hub.mc.session.training', 'Training') : hubT('hub.mc.cls.weekN', 'Week {n}').replace('{n}', (currentEditScenario.week ?? 1)));

            // Populate Characters
            renderEditCharactersList();

            // Populate Scenes
            renderEditScenesList();

            // Populate Collaboration
            renderEditCollaboration();

            // Populate Writing Task
            renderEditWritingTask();

            // Populate AR images
            renderARImagesList();

            // Populate vocabulary
            renderVocabEditList();

            if (panels) panels.style.display = 'block';
            if (instructions) instructions.style.display = 'none';

            // Reset to first tab
            goToEditTab(1);
        }

        let currentARContentLocationIndex = 0; // Track which location's AR content is being edited

        // Populate AR Content location selector
        function populateARContentLocationSelector() {
            const select = document.getElementById('ar-content-location-select');
            if (!select || !currentEditScenario?.locations) return;

            select.innerHTML = '';
            currentEditScenario.locations.forEach((loc, idx) => {
                const option = document.createElement('option');
                option.value = idx;
                const locName = getText(loc.name) || hubT('hub.ce.locationN', 'Location {n}').replace('{n}', idx + 1);
                option.textContent = `${idx + 1}: ${locName}`;
                if (idx === currentARContentLocationIndex) option.selected = true;
                select.appendChild(option);
            });
        }

        function switchARContentLocation(newIndex) {
            currentARContentLocationIndex = parseInt(newIndex);
            renderARImagesList();
        }

        // Render AR images list
        function renderARImagesList() {
            // Populate location selector first
            populateARContentLocationSelector();

            const container = document.getElementById('ar-images-list');
            container.innerHTML = '';

            // Get all AR content types from CURRENT location's arObjects
            const location = currentEditScenario.locations?.[currentARContentLocationIndex];
            const media = location?.arObjects?.filter(obj => obj.type === 'image' || obj.type === 'video') || [];

            if (media.length === 0) {
                container.innerHTML = `<p style="color: var(--text-light);">${hubT('hub.ee.media.empty', 'No media added.')}</p>`;
                return;
            }

            media.forEach((item, index) => {
                const div = document.createElement('div');

                // Image or Video UI
                const isVideo = item.type === 'video';
                div.style.cssText = 'display: flex; gap: 10px; margin-bottom: 10px; padding: 10px; background: white; border-radius: 8px; align-items: center;';
                div.innerHTML = `
                        <span style="font-size: 1.2rem; width: 30px;">${isVideo ? '<span class="micon micon-clapperboard" aria-hidden="true"></span>' : '<span class="micon micon-image" aria-hidden="true"></span>'}</span>
                        <input type="text" value="${mcV2Escape(item.url || '')}" placeholder="${isVideo ? 'YouTube embed URL or video URL' : 'Image URL'}" data-i18n-placeholder="${isVideo ? 'hub.ee.media.ph.video' : 'hub.ee.media.ph.image'}"
                               data-index="${index}" data-on-change="updateMediaURL(Number(this.dataset.index), this.value)"
                               style="flex: 2; padding: 8px; border: 1px solid #D0D7DE; border-radius: 6px;">
                        <input type="text" value="${mcV2Escape(item.caption?.en || '')}" placeholder="Caption" data-i18n-placeholder="hub.ce.row.ph.mediaCaption"
                               data-index="${index}" data-on-change="updateMediaCaption(Number(this.dataset.index), this.value)"
                               style="flex: 1; padding: 8px; border: 1px solid #D0D7DE; border-radius: 6px;">
                        <button data-index="${index}" data-on-click="removeARImage(Number(this.dataset.index))" style="padding: 8px; background: #B3261E; color: white; border: none; border-radius: 6px; cursor: pointer;" aria-label="Remove AR image" data-i18n-aria-label="hub.ee.media.aria.remove">✕</button>
                    `;
                trackEditTranslation(div.querySelector('input:last-of-type'), item, 'caption');
                container.appendChild(div);
            });
            if (window.HubI18n) HubI18n.apply();
        }

        // Update media URL
        function updateMediaURL(index, url) {
            const media = currentEditScenario.locations?.[currentARContentLocationIndex]?.arObjects?.filter(obj => obj.type === 'image' || obj.type === 'video') || [];
            if (media[index]) {
                media[index].url = url;
            }
        }

        // Update media caption
        function updateMediaCaption(index, caption) {
            const media = currentEditScenario.locations?.[currentARContentLocationIndex]?.arObjects?.filter(obj => obj.type === 'image' || obj.type === 'video') || [];
            if (media[index]) {
                if (!media[index].caption) media[index].caption = {};
                media[index].caption.en = caption;
            }
        }

        // Add new AR image
        function addARImage() {
            if (!currentEditScenario) {
                mvAlert(hubT('hub.ee.err.pickFirstMedia', 'Please select a scenario first before adding media.'));
                return;
            }
            const locIdx = currentARContentLocationIndex;
            if (!currentEditScenario.locations) currentEditScenario.locations = [{}];
            if (!currentEditScenario.locations[locIdx]) currentEditScenario.locations[locIdx] = {};
            if (!currentEditScenario.locations[locIdx].arObjects) currentEditScenario.locations[locIdx].arObjects = [];

            currentEditScenario.locations[locIdx].arObjects.push({
                type: 'image',
                id: 'image_' + Date.now(),
                url: '',
                caption: { en: '', el: '' }
            });

            renderARImagesList();
        }

        // Add video to AR
        function addARVideo() {
            if (!currentEditScenario) {
                mvAlert(hubT('hub.ee.err.pickFirstMedia', 'Please select a scenario first before adding media.'));
                return;
            }
            const locIdx = currentARContentLocationIndex;
            if (!currentEditScenario.locations) currentEditScenario.locations = [{}];
            if (!currentEditScenario.locations[locIdx]) currentEditScenario.locations[locIdx] = {};
            if (!currentEditScenario.locations[locIdx].arObjects) currentEditScenario.locations[locIdx].arObjects = [];

            currentEditScenario.locations[locIdx].arObjects.push({
                type: 'video',
                id: 'video_' + Date.now(),
                url: '',
                caption: { en: '', el: '' }
            });

            mvAlert(hubT('hub.ee.videoAdded', 'Video added! Enter a YouTube embed URL or direct video URL in the image list.'));
            renderARImagesList();
        }

        // Remove AR media (image or video)
        function removeARImage(index) {
            const locIdx = currentARContentLocationIndex;
            const media = currentEditScenario.locations?.[locIdx]?.arObjects?.filter(obj => obj.type === 'image' || obj.type === 'video') || [];
            if (media[index]) {
                const objIndex = currentEditScenario.locations[locIdx].arObjects.indexOf(media[index]);
                if (objIndex !== -1) {
                    currentEditScenario.locations[locIdx].arObjects.splice(objIndex, 1);
                }
            }
            renderARImagesList();
        }

        // Render vocabulary edit list
        function renderVocabEditList() {
            const container = document.getElementById('vocab-edit-list');
            container.innerHTML = '';

            const vocab = currentEditScenario.locations?.[currentWritingLocationIndex]?.content?.vocabulary || [];

            if (vocab.length === 0) {
                container.innerHTML = `<p style="color: var(--text-light);">${hubT('hub.ee.vocab.empty', 'No vocabulary terms.')}</p>`;
                return;
            }

            vocab.forEach((item, index) => {
                const div = document.createElement('div');
                div.style.cssText = 'display: grid; grid-template-columns: 1fr 2fr auto; gap: 10px; margin-bottom: 10px; padding: 10px; background: white; border-radius: 8px;';
                // The definition may be a plain string: the Create New
                // Story wizard writes `definition: '<text>'` (see publishStory),
                // while the built-ins and addVocabItem use {en, el}. Reading
                // only `.en` showed an EMPTY box for every wizard-published
                // scenario, so a teacher opening the panel saw their own
                // definitions had "vanished" — and saving that empty box would
                // then really erase them.
                const defVal = (typeof item.definition === 'string')
                    ? item.definition
                    : (item.definition?.en || '');
                div.innerHTML = `
                    <input type="text" value="${mcV2Escape(item.term || '')}" data-index="${index}" data-on-change="updateVocabItem(Number(this.dataset.index), 'term', this.value)" placeholder="Term" data-i18n-placeholder="hub.ce.row.ph.vocabTerm" style="padding: 8px; border: 1px solid #D0D7DE; border-radius: 6px;">
                    <div><input type="text" value="${mcV2Escape(defVal)}" data-index="${index}" data-on-change="updateVocabItem(Number(this.dataset.index), 'definition', this.value)" placeholder="Definition" data-i18n-placeholder="hub.ce.row.ph.vocabDef" style="width: 100%; padding: 8px; border: 1px solid #D0D7DE; border-radius: 6px;"></div>
                    <button data-index="${index}" data-on-click="removeVocabItem(Number(this.dataset.index))" style="padding: 8px; background: #B3261E; color: white; border: none; border-radius: 6px; cursor: pointer;" aria-label="Remove vocabulary item" data-i18n-aria-label="hub.ee.vocab.aria.remove">✕</button>
                `;
                trackEditTranslation(div.querySelector('input[data-i18n-placeholder="hub.ce.row.ph.vocabDef"]'), item, 'definition');
                container.appendChild(div);
            });
            if (window.HubI18n) HubI18n.apply();
        }

        // Add vocabulary item
        function addVocabItem() {
            if (!currentEditScenario) {
                mvAlert(hubT('hub.ee.err.pickFirstVocab', 'Please select a scenario first before adding vocabulary.'));
                return;
            }
            if (!currentEditScenario.locations) currentEditScenario.locations = [{ content: {} }];
            const loc = currentEditScenario.locations[currentWritingLocationIndex];
            if (!loc.content) loc.content = {};
            if (!loc.content.vocabulary) loc.content.vocabulary = [];

            loc.content.vocabulary.push({
                term: '',
                definition: { en: '', el: '' },
                example: ''
            });

            renderVocabEditList();
        }

        // Write an edited vocabulary field back into the scenario in memory.
        //
        // The two inputs carried no handler at all, so everything a
        // teacher typed lived only in the DOM: Save Changes serialised the
        // untouched in-memory scenario, reported "Saved! Your own classes will
        // see your changes", and students were served the blank term. The fix is
        // the same onchange contract the Characters panel already uses
        // (updateEditCharacter) — `change`, not `input`, so a mousedown on
        // Save Changes blurs the field and commits the value first.
        function updateVocabItem(index, field, value) {
            const v = currentEditScenario?.locations?.[currentWritingLocationIndex]?.content?.vocabulary?.[index];
            if (!v) return;
            if (field === 'term') { v.term = value; return; }
            if (field !== 'definition') return;
            // Normalise the wizard's plain-string definition to the {en, el}
            // pair the rest of the pipeline expects. getText() falls back to
            // .en when .el is empty, so no reader regresses.
            if (typeof v.definition === 'string') v.definition = { en: v.definition, el: '' };
            else if (typeof v.definition !== 'object' || v.definition === null) v.definition = { en: '', el: '' };
            v.definition.en = value;
        }

        // Drop vocabulary rows with no term. addVocabItem() appends an empty
        // row on every click, so a teacher who adds one and thinks better of
        // it would otherwise ship a blank chip to the AR overlay. Re-render
        // rather than prune silently: the on-screen rows are indexed against
        // the array, so a bare filter would leave the next
        // removeVocabItem(index) deleting the wrong term.
        function pruneBlankVocabRows() {
            const content = currentEditScenario?.locations?.[currentWritingLocationIndex]?.content;
            const vocab = content && content.vocabulary;
            if (!Array.isArray(vocab)) return;
            const kept = vocab.filter((v) => v && String(v.term || '').trim() !== '');
            if (kept.length === vocab.length) return;
            content.vocabulary = kept;
            if (document.getElementById('vocab-edit-list')) renderVocabEditList();
        }

        // Remove vocabulary item
        function removeVocabItem(index) {
            currentEditScenario.locations[currentWritingLocationIndex].content.vocabulary.splice(index, 1);
            renderVocabEditList();
        }

        // ==========================================
        // CHARACTERS EDIT FUNCTIONS
        // ==========================================

        function renderEditCharactersList() {
            const container = document.getElementById('edit-characters-list');
            if (!container) return;
            container.innerHTML = '';

            const characters = currentEditScenario.characters || [];
            const locations = currentEditScenario.locations || [];

            if (characters.length === 0) {
                container.innerHTML = `<p style="color: var(--text-light); font-size: 0.9rem;">${hubT('hub.ee.char.empty', 'No characters defined. Add characters to create role-play interactions.')}</p>`;
                return;
            }

            // Build location options
            let locationOptions = `<option value="">${hubT('hub.ee.char.noStation', '-- No Station Assigned --')}</option>`;
            locations.forEach((loc, idx) => {
                const locName = loc.name?.en || hubT('hub.ce.row.locFmt', 'Location {n}').replace('{n}', idx + 1);
                const stationLabel = hubT('hub.ee.char.stationFmt', 'Station {n}: {name}').replace('{n}', idx + 1).replace('{name}', locName);
                locationOptions += `<option value="${idx + 1}">${mcV2Escape(stationLabel)}</option>`;
            });

            characters.forEach((char, index) => {
                const div = document.createElement('div');
                div.className = 'edit-character-card';
                div.style.cssText = 'background: white; padding: 15px; border-radius: 6px; margin-bottom: 12px; border: 2px solid #D0D7DE;';

                // Extract name and role if stored together (format: "Name (Role)" or separate fields)
                const charName = char.name || '';
                // A built-in character's role is bilingual { en, el }; a
                // teacher-made one is a plain string. The field shows the
                // English, the language the scenario content is written in,
                // whatever the hub's language. Editing it stores the
                // teacher's plain string, which replaces the pair.
                const charRole = (char.role && typeof char.role === 'object')
                    ? (char.role.en || char.role.el || '')
                    : (char.role || '');
                const charLocation = char.locationId || char.location || '';

                div.innerHTML = `
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <h4 style="color: var(--secondary); font-size: 0.95rem;">${hubT('hub.ce.row.charFmt', 'Character {n}').replace('{n}', index + 1)}</h4>
                        <button data-index="${index}" data-on-click="removeEditCharacter(Number(this.dataset.index))" style="background: #B3261E; color: white; border: none; padding: 5px 10px; border-radius: 5px; cursor: pointer; font-size: 0.8rem;" data-i18n="hub.row.remove">Remove</button>
                    </div>
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
                        <div>
                            <label style="display: block; margin-bottom: 3px; font-weight: 500; font-size: 0.8rem;" data-i18n="hub.row.name">Name</label>
                            <input type="text" value="${mcV2Escape(charName)}" data-index="${index}" data-on-change="updateEditCharacter(Number(this.dataset.index), 'name', this.value)" placeholder="e.g., Maria Papadopoulos" data-i18n-placeholder="hub.row.ph.charName" style="width: 100%; padding: 8px; border: 1px solid #D0D7DE; border-radius: 6px; font-size: 0.85rem;">
                        </div>
                        <div>
                            <label style="display: block; margin-bottom: 3px; font-weight: 500; font-size: 0.8rem;" data-i18n="hub.row.role">Role</label>
                            <input type="text" value="${mcV2Escape(charRole)}" data-index="${index}" data-on-change="updateEditCharacter(Number(this.dataset.index), 'role', this.value)" placeholder="e.g., Supervisor, Client" data-i18n-placeholder="hub.ee.char.ph.role" style="width: 100%; padding: 8px; border: 1px solid #D0D7DE; border-radius: 6px; font-size: 0.85rem;">
                        </div>
                    </div>
                    <div>
                        <label style="display: block; margin-bottom: 3px; font-weight: 500; font-size: 0.8rem;"><span class="micon micon-map-pin" aria-hidden="true"></span> <span data-i18n="hub.ee.char.appearsAt">Appears at Location</span></label>
                        <select aria-label="${hubT('hub.ee.char.appearsAt', 'Appears at Location')}" data-index="${index}" data-on-change="updateEditCharacter(Number(this.dataset.index), 'locationId', this.value)" style="width: 100%; padding: 8px; border: 1px solid #D0D7DE; border-radius: 6px; font-size: 0.85rem; background: white;">
                            ${locationOptions.replace(`value="${charLocation}"`, `value="${charLocation}" selected`)}
                        </select>
                    </div>
                `;
                container.appendChild(div);
            });
            if (window.HubI18n) HubI18n.apply();
        }

        function addEditCharacter() {
            if (!currentEditScenario) {
                mvAlert(hubT('hub.ee.err.pickFirst', 'Please select a scenario first.'));
                return;
            }
            if (!currentEditScenario.characters) currentEditScenario.characters = [];

            currentEditScenario.characters.push({
                name: '',
                role: '',
                locationId: ''
            });

            renderEditCharactersList();
        }

        function removeEditCharacter(index) {
            if (currentEditScenario.characters) {
                currentEditScenario.characters.splice(index, 1);
                renderEditCharactersList();
            }
        }

        function updateEditCharacter(index, field, value) {
            if (currentEditScenario.characters && currentEditScenario.characters[index]) {
                currentEditScenario.characters[index][field] = value;
            }
        }

        // ==========================================
        // SCENES EDIT FUNCTIONS
        // ==========================================

        function renderEditScenesList() {
            const container = document.getElementById('edit-scenes-list');
            if (!container) return;
            container.innerHTML = '';

            const locations = currentEditScenario.locations || [];

            if (locations.length === 0) {
                container.innerHTML = `<p style="color: var(--text-light); font-size: 0.9rem;">${hubT('hub.ee.scene.empty', 'No scenes/locations defined.')}</p>`;
                return;
            }

            const phaseColors = ['var(--primary)', 'var(--accent)', '#B3261E'];
            const phaseKeys = ['hub.ee.scene.phase1', 'hub.ee.scene.phase2', 'hub.ee.scene.phase3'];
            const phaseFallbacks = ['Exposition (Setup)', 'Rising Action', 'Climax & Resolution'];

            locations.forEach((loc, index) => {
                const phaseLabel = phaseKeys[index] ? hubT(phaseKeys[index], phaseFallbacks[index]) : hubT('hub.ee.scene.word', 'Scene');
                const sceneHeading = hubT('hub.ee.scene.fmt', 'Scene {n}: {phase}').replace('{n}', index + 1).replace('{phase}', phaseLabel);
                const div = document.createElement('div');
                div.style.cssText = `background: white; padding: 15px; border-radius: 6px; margin-bottom: 12px; border-left: 4px solid ${phaseColors[index] || 'var(--primary)'};`;
                div.innerHTML = `
                    <h4 style="color: ${phaseColors[index] || 'var(--primary)'}; margin-bottom: 12px; font-size: 0.95rem;">
                        <span class="micon micon-map-pin" aria-hidden="true"></span> ${sceneHeading}
                    </h4>
                    <div style="display: grid; gap: 10px;">
                        <div>
                            <label style="display: block; margin-bottom: 3px; font-weight: 500; font-size: 0.8rem;" data-i18n="hub.ee.scene.locName">Location Name</label>
                            <input type="text" value="${mcV2Escape(loc.name?.en || '')}" data-index="${index}" data-on-change="updateEditScene(Number(this.dataset.index), 'name', this.value)" placeholder="e.g., Walk-in Cooler" data-i18n-placeholder="hub.ee.scene.ph.locName" style="width: 100%; padding: 8px; border: 1px solid #D0D7DE; border-radius: 6px; font-size: 0.85rem;">
                        </div>
                        <div>
                            <label style="display: block; margin-bottom: 3px; font-weight: 500; font-size: 0.8rem;" data-i18n="hub.ee.scene.intro">Introduction</label>
                            <textarea class="auto-expand-textarea" data-index="${index}" data-on-change="updateEditScene(Number(this.dataset.index), 'introduction', this.value)" data-on-input="autoExpandTextarea(this)" placeholder="What students see when arriving..." data-i18n-placeholder="hub.ee.scene.ph.intro" style="width: 100%; padding: 8px; border: 1px solid #D0D7DE; border-radius: 6px; font-size: 0.85rem;">${mcV2Escape(loc.content?.introduction?.en || '')}</textarea>
                        </div>
                        <div>
                            <label style="display: block; margin-bottom: 3px; font-weight: 500; font-size: 0.8rem;" data-i18n="hub.ee.scene.scenario">Scenario / What Happens</label>
                            <textarea class="auto-expand-textarea" data-index="${index}" data-on-change="updateEditScene(Number(this.dataset.index), 'scenario', this.value)" data-on-input="autoExpandTextarea(this)" placeholder="What story event unfolds?" data-i18n-placeholder="hub.ee.scene.ph.scenario" style="width: 100%; padding: 8px; border: 1px solid #D0D7DE; border-radius: 6px; font-size: 0.85rem;">${mcV2Escape(loc.content?.scenario?.en || '')}</textarea>
                        </div>
                    </div>
                `;
                trackEditTranslation(div.querySelector('input'), loc, 'name');
                trackEditTranslation(div.querySelector('textarea[data-i18n-placeholder="hub.ee.scene.ph.intro"]'), loc.content, 'introduction');
                trackEditTranslation(div.querySelector('textarea[data-i18n-placeholder="hub.ee.scene.ph.scenario"]'), loc.content, 'scenario');
                container.appendChild(div);
            });
            if (window.HubI18n) HubI18n.apply();

            // Trigger auto-expand for dynamically created textareas
            setTimeout(() => {
                container.querySelectorAll('.auto-expand-textarea').forEach(textarea => {
                    autoExpandTextarea(textarea);
                });
            }, 0);
        }

        function updateEditScene(index, field, value) {
            if (!currentEditScenario.locations || !currentEditScenario.locations[index]) return;

            const loc = currentEditScenario.locations[index];

            if (field === 'name') {
                if (!loc.name) loc.name = { en: '', el: '' };
                loc.name.en = value;
            } else if (field === 'introduction') {
                if (!loc.content) loc.content = {};
                if (!loc.content.introduction) loc.content.introduction = { en: '', el: '' };
                loc.content.introduction.en = value;
            } else if (field === 'scenario') {
                if (!loc.content) loc.content = {};
                if (!loc.content.scenario) loc.content.scenario = { en: '', el: '' };
                loc.content.scenario.en = value;
            } else {
                loc[field] = value;
            }
        }

        // ==========================================
        // COLLABORATION EDIT FUNCTIONS
        // ==========================================

        let currentRoleInfoLocationIndex = 0; // Track which location's role info is being edited

        function renderEditCollaboration() {
            // Populate location selector
            populateRoleInfoLocationSelector();
            // Load role info for the current location
            loadRoleInfoForLocation(currentRoleInfoLocationIndex);
            renderEditDecisionPointsList();
        }

        function populateRoleInfoLocationSelector() {
            const select = document.getElementById('role-info-location-select');
            if (!select || !currentEditScenario?.locations) return;

            select.innerHTML = '';
            currentEditScenario.locations.forEach((loc, idx) => {
                const option = document.createElement('option');
                option.value = idx;
                const locName = getText(loc.name) || hubT('hub.ce.locationN', 'Location {n}').replace('{n}', idx + 1);
                option.textContent = `${idx + 1}: ${locName}`;
                if (idx === currentRoleInfoLocationIndex) option.selected = true;
                select.appendChild(option);
            });
        }

        function switchRoleInfoLocation(newIndex) {
            // Save current location's role info before switching
            saveCurrentRoleInfoToMemory();
            // Switch to new location
            currentRoleInfoLocationIndex = parseInt(newIndex);
            loadRoleInfoForLocation(currentRoleInfoLocationIndex);
        }

        function saveCurrentRoleInfoToMemory() {
            // Store current form values back to the scenario object for the current location
            const loc = currentEditScenario.locations?.[currentRoleInfoLocationIndex];
            if (!loc) return;

            if (!loc.content) loc.content = {};
            if (!loc.content.roleExclusiveInfo) loc.content.roleExclusiveInfo = {};

            // The panel shows one single-language box per role, filled
            // from the ENGLISH half, so only the English half may change:
            // rebuilding the pair with the English text in both halves copied
            // English over the authored Greek brief on every save. The
            // name/description handling below follows the same rule.
            //
            // An emptied box is a deletion the teacher asked for, so drop the
            // role rather than keep the old text while the status line reports
            // a successful save. A box that is NOT in the document is not an
            // empty box and must not delete anything; the two must not be
            // collapsed to ''.
            //
            // No `el` is invented when none was authored: getText() in app.js
            // resolves obj[lang] || obj.en || '', so an absent and an empty
            // Greek half read identically to a student.
            const commitRole = (role, el) => {
                if (!el) return;
                const value = el.value || '';
                if (!value) {
                    delete loc.content.roleExclusiveInfo[role];
                    return;
                }
                const prev = loc.content.roleExclusiveInfo[role];
                loc.content.roleExclusiveInfo[role] = {
                    ...(prev && typeof prev === 'object' ? prev : {}),
                    en: value
                };
            };

            commitRole('navigator', document.getElementById('edit-collab-navigator'));
            commitRole('narrator', document.getElementById('edit-collab-narrator'));
            commitRole('recorder', document.getElementById('edit-collab-recorder'));
            commitRole('critic', document.getElementById('edit-collab-critic'));
        }

        function loadRoleInfoForLocation(locIndex) {
            const location = currentEditScenario.locations?.[locIndex];
            if (!location) return;

            // Get roleExclusiveInfo from the location
            const originalRoleInfo = location?.content?.roleExclusiveInfo || {};
            // Also check custom saved format at collaboration.roleInfoByLocation
            const customByLocation = currentEditScenario.collaboration?.roleInfoByLocation?.[locIndex] || {};

            // Helper to get role info (prefer original location data, then custom saved)
            const getRoleExclusiveInfo = (role) => {
                // Check original location format first
                if (originalRoleInfo[role]) {
                    return getText(originalRoleInfo[role]);
                }
                // Check custom saved format
                if (customByLocation[role]?.exclusiveInfo) {
                    return customByLocation[role].exclusiveInfo;
                }
                return '';
            };

            const navigatorEl = document.getElementById('edit-collab-navigator');
            const narratorEl = document.getElementById('edit-collab-narrator');
            const recorderEl = document.getElementById('edit-collab-recorder');
            const criticEl = document.getElementById('edit-collab-critic');

            if (navigatorEl) navigatorEl.value = getRoleExclusiveInfo('navigator');
            if (narratorEl) narratorEl.value = getRoleExclusiveInfo('narrator');
            if (recorderEl) recorderEl.value = getRoleExclusiveInfo('recorder');
            if (criticEl) criticEl.value = getRoleExclusiveInfo('critic');
            trackEditTranslation(navigatorEl, originalRoleInfo, 'navigator');
            trackEditTranslation(narratorEl, originalRoleInfo, 'narrator');
            trackEditTranslation(recorderEl, originalRoleInfo, 'recorder');
            trackEditTranslation(criticEl, originalRoleInfo, 'critic');

            // Trigger auto-expand for all collaboration textareas
            setTimeout(() => {
                [navigatorEl, narratorEl, recorderEl, criticEl].forEach(el => {
                    if (el) autoExpandTextarea(el);
                });
            }, 0);
        }

        function renderEditDecisionPointsList() {
            const container = document.getElementById('edit-decision-points-list');
            if (!container) return;
            container.innerHTML = '';

            // Get locations for dropdown
            const locations = currentEditScenario.locations || [];

            // Update tip dynamically
            const tipEl = document.getElementById('decision-points-tip');
            if (tipEl) {
                const numLoc = locations.length;
                const total = numLoc * 2;
                const tipText = hubT('hub.ee.dp.tip', '<strong>Tip:</strong> Add 2 decision points per location ({total} total for {n} locations). Decision points appear when students press the DECIDE button.').replace('{total}', total).replace('{n}', numLoc);
                tipEl.innerHTML = `<span class="micon micon-lightbulb" aria-hidden="true"></span> ${tipText}`;
            }

            // Count decision points per location for the summary
            const dpPerLocation = {};
            locations.forEach((loc, idx) => {
                const locId = loc.id || `location_${idx + 1}`;
                dpPerLocation[locId] = 0;
            });

            // Support both root-level decisionPoints and collaboration.decisionPoints
            const decisionPoints = currentEditScenario.decisionPoints || currentEditScenario.collaboration?.decisionPoints || [];

            // Count existing DPs per location
            decisionPoints.forEach(dp => {
                const locId = dp.location || dp.locationId;
                if (dpPerLocation.hasOwnProperty(locId)) {
                    dpPerLocation[locId]++;
                } else {
                    // Try to match by index (1, 2, 3) to location
                    const numericLoc = parseInt(locId);
                    if (!isNaN(numericLoc) && locations[numericLoc - 1]) {
                        const actualLocId = locations[numericLoc - 1].id;
                        if (dpPerLocation.hasOwnProperty(actualLocId)) {
                            dpPerLocation[actualLocId]++;
                        }
                    }
                }
            });

            // Show location summary
            const summaryDiv = document.createElement('div');
            summaryDiv.style.cssText = 'display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px;';
            locations.forEach((loc, idx) => {
                const locId = loc.id || `location_${idx + 1}`;
                const locName = getText(loc.name) || `Location ${idx + 1}`;
                const count = dpPerLocation[locId] || 0;
                const bgColor = count >= 2 ? '#C9E7D2' : (count === 1 ? '#F5EDDC' : '#F9E7E5');
                summaryDiv.innerHTML += `<span style="font-size: 0.75rem; padding: 4px 8px; background: ${bgColor}; border-radius: 6px;"><span class="micon micon-map-pin" aria-hidden="true"></span>${idx + 1}: ${count}/2</span>`;
            });
            container.appendChild(summaryDiv);

            if (decisionPoints.length === 0) {
                container.innerHTML += `<p style="color: var(--text-light); font-size: 0.85rem;">${hubT('hub.ee.dp.empty', 'No decision points defined. Add 2 per location.')}</p>`;
                return;
            }

            decisionPoints.forEach((dp, index) => {
                // The same two-schema blindness the printed kit had. The
                // editor loads BUILT-IN scenarios ("Editing original version"),
                // and weeks 3-6 author title + situation/description rather
                // than `question` — so a teacher opening week 5 saw three
                // decision points with empty text and no way to tell whether
                // the scenario had any. Resolve it the way every other surface
                // does. A plain string is still accepted (the wizard writes
                // one); typing in the field still sets `question`, which is
                // what an edit is meant to do.
                const resolved = typeof dp.question === 'string' ? dp.question
                    : MARSVET_DecisionText.build(dp);
                const questionText = typeof resolved === 'object'
                    ? (resolved.en || resolved.el || '') : (resolved || '');

                // Handle options as array of objects with text.en or simple array of strings
                const optionsText = (dp.options || []).map((opt, i) => renderEditDecisionOption(opt, i, index)).join('');

                // Get location value
                const locValue = dp.location || dp.locationId || '';

                // Build location options dynamically from scenario locations
                let locationOptions = '';
                locations.forEach((loc, idx) => {
                    const locId = loc.id || `location_${idx + 1}`;
                    const locName = getText(loc.name) || `Location ${idx + 1}`;
                    const shortName = locName.length > 15 ? locName.substring(0, 12) + '...' : locName;
                    const isSelected = (locValue === locId) || (parseInt(locValue) === idx + 1);
                    locationOptions += `<option value="${mcV2Escape(locId)}" ${isSelected ? 'selected' : ''}>${idx + 1}: ${mcV2Escape(shortName)}</option>`;
                });

                const div = document.createElement('div');
                div.style.cssText = 'background: #F7F9FB; padding: 12px; border-radius: 8px; margin-bottom: 8px;';
                div.innerHTML = `
                    <div style="display: flex; gap: 10px; align-items: start;">
                        <div style="display: flex; flex-direction: column; gap: 4px; align-items: center;">
                            <span style="background: #5A6BA8; color: white; padding: 3px 8px; border-radius: 6px; font-size: 0.75rem; white-space: nowrap;">Q${index + 1}</span>
                            <select aria-label="${hubT('hub.a11y.dpLocation', 'Location of the decision point')}" data-index="${index}" data-on-change="updateEditDecisionPoint(Number(this.dataset.index), 'location', this.value)" style="padding: 3px; border: 1px solid #5A6BA8; border-radius: 4px; font-size: 0.75rem; min-width: 90px; background: #EEF1F8;">
                                ${locationOptions}
                            </select>
                        </div>
                        <div style="flex: 1;">
                            <input type="text" value="${mcV2Escape(questionText)}" data-index="${index}" data-on-change="updateEditDecisionPoint(Number(this.dataset.index), 'question', this.value)" placeholder="What must the team decide?" data-i18n-placeholder="hub.ee.dp.ph.question" style="width: 100%; padding: 6px; border: 1px solid #D0D7DE; border-radius: 5px; font-size: 0.85rem; margin-bottom: 5px;">
                            ${optionsText}
                            <button class="btn btn-outline" data-index="${index}" data-on-click="addEditDecisionOption(Number(this.dataset.index))" data-i18n="hub.ee.dp.addOption">+ Add option</button>
                        </div>
                        <button data-index="${index}" data-on-click="removeEditDecisionPoint(Number(this.dataset.index))" style="background: #B3261E; color: white; border: none; padding: 5px 8px; border-radius: 5px; cursor: pointer; font-size: 0.8rem;" aria-label="Remove decision point" data-i18n-aria-label="hub.ce.row.aria.removeDp">×</button>
                    </div>
                `;
                trackEditTranslation(div.querySelector('input'), dp, 'question', dp.question || resolved);
                (dp.options || []).forEach((opt, i) => trackEditTranslation(div.querySelector(`input[data-option="${i}"]`), opt, 'text'));
                container.appendChild(div);
            });
            if (window.HubI18n) HubI18n.apply();
        }

        function addEditDecisionPoint() {
            if (!currentEditScenario) {
                mvAlert(hubT('hub.ee.err.pickFirst', 'Please select a scenario first.'));
                return;
            }
            // Support both root-level and collaboration.decisionPoints
            if (!currentEditScenario.decisionPoints) {
                if (!currentEditScenario.collaboration) currentEditScenario.collaboration = {};
                if (!currentEditScenario.collaboration.decisionPoints) currentEditScenario.collaboration.decisionPoints = [];
            }

            // Get first location's ID as default
            const firstLocId = currentEditScenario.locations?.[0]?.id || 'location_1';

            const targetArray = currentEditScenario.decisionPoints || currentEditScenario.collaboration.decisionPoints;
            targetArray.push({
                id: 'dp_custom_' + Date.now(),
                question: { en: '', el: '' },
                options: [],
                location: firstLocId
            });

            renderEditDecisionPointsList();
        }

        function removeEditDecisionPoint(index) {
            const targetArray = currentEditScenario.decisionPoints || currentEditScenario.collaboration?.decisionPoints;
            if (targetArray) {
                targetArray.splice(index, 1);
                renderEditDecisionPointsList();
            }
        }

        function renderEditDecisionOption(opt, i, index) {
            return `
                <div style="display: flex; gap: 5px; margin-bottom: 5px;">
                    <input type="text" value="${mcV2Escape(getText(opt.text || opt))}" data-index="${index}" data-option="${i}" data-on-change="updateEditDecisionPoint(Number(this.dataset.index), 'options', this.value, Number(this.dataset.option))" placeholder="Option" data-i18n-placeholder="hub.ee.dp.ph.options" aria-label="Option" data-i18n-aria-label="hub.ee.dp.ph.options" style="flex: 1; min-width: 0; padding: 6px; border: 1px solid #D0D7DE; border-radius: 5px; font-size: 0.8rem;">
                    <button data-index="${index}" data-option="${i}" data-on-click="removeEditDecisionOption(Number(this.dataset.index), Number(this.dataset.option))" aria-label="Remove option" data-i18n-aria-label="hub.ee.dp.removeOption" class="btn btn-outline">×</button>
                </div>
            `;
        }

        function addEditDecisionOption(index) {
            const dp = (currentEditScenario.decisionPoints || currentEditScenario.collaboration?.decisionPoints)[index];
            if (!dp.options) dp.options = [];
            let n = Date.now();
            while (dp.options.some(opt => opt.id === 'opt' + n) || dp.feedbackByOptionId?.['opt' + n]) n++;
            dp.options.push({ id: 'opt' + n, text: { en: '', el: '' } });
            renderEditDecisionPointsList();
        }

        function removeEditDecisionOption(index, optionIndex) {
            const dp = (currentEditScenario.decisionPoints || currentEditScenario.collaboration?.decisionPoints)[index];
            const [removed] = dp.options.splice(optionIndex, 1);
            if (removed?.id && removed.id === dp.correctAnswer) {
                delete dp.correctAnswer;
                mvAlert(hubT('hub.ee.dp.answerCleared', 'The correct answer has been cleared.'));
            }
            renderEditDecisionPointsList();
        }

        function updateEditDecisionPoint(index, field, value, optionIndex) {
            const targetArray = currentEditScenario.decisionPoints || currentEditScenario.collaboration?.decisionPoints;
            if (!targetArray?.[index]) return;

            if (field === 'options') {
                const options = targetArray[index].options;
                const option = options[optionIndex];
                if (typeof option === 'string') options[optionIndex] = value;
                else if (typeof option.text === 'object') option.text.en = value;
                else option.text = value;
            } else if (field === 'question') {
                // Support bilingual structure
                if (typeof targetArray[index].question === 'object') {
                    targetArray[index].question.en = value;
                } else {
                    // Seed el from what students were READING, not ''.
                    // Catalogue decisions have no `question` field at all:
                    // MARSVET_DecisionText.build() composes their prompt from
                    // the bilingual title+description pair — and PREFERS a
                    // `question` field the moment one exists. So an edit that
                    // wrote { en, el:'' } didn't just miss the Greek: it
                    // REPLACED the authored Greek with the English fallback
                    // on every student device, silently, for that decision.
                    const prev = (window.MARSVET_DecisionText &&
                        typeof window.MARSVET_DecisionText.build === 'function')
                        ? window.MARSVET_DecisionText.build(targetArray[index]) : null;
                    targetArray[index].question = { en: value, el: (prev && prev.el) || '' };
                }
            } else if (field === 'location') {
                // The <option> values are location ID strings (loc.id /
                // "location_N") and every consumer matches dp.location as a
                // string id. parseInt() on those ids yielded NaN, which
                // serialises to null — a null location matches EVERY station,
                // so a moved decision point printed on every paper kit card.
                targetArray[index].location = value;
            } else {
                targetArray[index][field] = value;
            }
        }

        // ==========================================
        // WRITING TASK EDIT FUNCTIONS
        // ==========================================

        function populateWritingLocationSelector() {
            const select = document.getElementById('writing-location-select');
            if (!select || !currentEditScenario?.locations) return;

            select.innerHTML = '';
            currentEditScenario.locations.forEach((loc, idx) => {
                const option = document.createElement('option');
                option.value = idx;
                const locName = getText(loc.name) || hubT('hub.ce.locationN', 'Location {n}').replace('{n}', idx + 1);
                option.textContent = `${idx + 1}: ${locName}`;
                if (idx === currentWritingLocationIndex) option.selected = true;
                select.appendChild(option);
            });
        }

        function rememberEditWritingTask() {
            const task = collectEditWritingTask();
            const loc = currentEditScenario.locations?.[currentWritingLocationIndex];
            const values = JSON.stringify(task);
            if (values !== displayedWritingTask || loc?.writingTask?.scaffolding?.low?.template !== undefined) {
                editedContent[currentWritingLocationIndex] = task;
                displayedWritingTask = values;
            }
        }

        function switchWritingLocation(newIndex) {
            rememberEditWritingTask();
            pruneBlankVocabRows();
            currentWritingLocationIndex = parseInt(newIndex);
            renderEditWritingTask();
            renderVocabEditList();
        }

        function renderEditWritingTask() {
            const loc = currentEditScenario.locations?.[currentWritingLocationIndex];
            const writingTask = editedContent[currentWritingLocationIndex] || loc?.writingTask || currentEditScenario.writingTask || {};

            const typeEl = document.getElementById('edit-writing-type');
            const registerEl = document.getElementById('edit-writing-register');
            const instructionsEl = document.getElementById('edit-writing-instructions');
            const scaffoldHighEl = document.getElementById('edit-scaffold-high');
            const scaffoldLowEl = document.getElementById('edit-scaffold-low');

            if (typeEl) {
                if (writingTask.type && !Array.from(typeEl.options).some(option => option.value === writingTask.type)) {
                    const option = document.createElement('option');
                    option.value = writingTask.type;
                    option.dataset.i18n = writingTask.type === 'handover_notes' ? 'hub.ce.opt.handover'
                        : writingTask.type === 'writing_task' ? 'hub.ce.h.writingTask' : 'hub.ee.type.' + writingTask.type;
                    option.textContent = hubT(option.dataset.i18n, writingTask.type.replace(/_/g, ' '));
                    typeEl.appendChild(option);
                }
                typeEl.value = writingTask.type || 'diagnostic_report';
            }
            if (registerEl) registerEl.value = writingTask.register || 'formal';
            if (instructionsEl) instructionsEl.value = writingTask.instruction?.en || writingTask.instructions || '';
            trackEditTranslation(instructionsEl, loc?.writingTask, 'instruction');

            const scaffolding = writingTask.scaffolding || {};
            if (scaffoldHighEl) scaffoldHighEl.value = scaffolding.high?.template || '';
            if (scaffoldLowEl) scaffoldLowEl.value = (scaffolding.low?.hints || []).map(h => typeof h === 'string' ? h : h.en || '').join('\n');
            displayedWritingTask = JSON.stringify(collectEditWritingTask());
            // The block editor only re-parses when the teacher ENTERS
            // blocks mode. A teacher already in that mode who opens another
            // scenario would keep the previous scenario's rows on screen, and
            // the next edit serialises them back over the new scenario's template.
            try {
                if (scaffoldHighEl && window.TemplateBlockEditor && TemplateBlockEditor.resync) {
                    TemplateBlockEditor.resync(scaffoldHighEl);
                }
            } catch (e) { /* the form must load even if the editor is absent */ }
        }

        function collectEditWritingTask() {
            return {
                type: document.getElementById('edit-writing-type')?.value || 'diagnostic_report',
                register: document.getElementById('edit-writing-register')?.value || 'formal',
                instruction: {
                    en: document.getElementById('edit-writing-instructions')?.value || '',
                    el: ''
                },
                scaffolding: {
                    high: {
                        template: document.getElementById('edit-scaffold-high')?.value || '',
                        hints: []
                    },
                    low: {
                        hints: (document.getElementById('edit-scaffold-low')?.value || '').split('\n').filter(line => line.trim())
                    }
                }
            };
        }

        function collectEditCollaboration() {
            return {
                roleInfo: {
                    navigator: {
                        exclusiveInfo: document.getElementById('edit-collab-navigator')?.value || '',
                        keyQuestion: ''
                    },
                    narrator: {
                        exclusiveInfo: document.getElementById('edit-collab-narrator')?.value || '',
                        keyQuestion: ''
                    },
                    recorder: {
                        exclusiveInfo: document.getElementById('edit-collab-recorder')?.value || '',
                        keyQuestion: ''
                    },
                    critic: {
                        exclusiveInfo: document.getElementById('edit-collab-critic')?.value || '',
                        keyQuestion: ''
                    }
                },
                decisionPoints: currentEditScenario.collaboration?.decisionPoints || []
            };
        }

        // Save scenario changes to Firebase
        async function saveScenarioToFirebase() {
            if (!db) {
                mvAlert(hubT('hub.ee.err.noCloud', 'Cloud storage is not configured, so changes cannot be saved.'));
                return;
            }

            if (!currentEditScenario) {
                mvAlert(hubT('hub.ee.err.pickFirst', 'Please select a scenario first.'));
                return;
            }

            const statusEl = document.getElementById('save-status');
            statusEl.innerHTML = '<span style="color: var(--primary-text);"><span class="micon micon-save" aria-hidden="true"></span> Saving...</span>';

            try {
                // Update from form fields - Basic Info. The form only shows
                // the English strings, so only the English strings may
                // change: rebuilding the pair with el:'' erased the authored
                // Greek name/description on every save.
                currentEditScenario.name = {
                    ...(typeof currentEditScenario.name === 'object' ? currentEditScenario.name : {}),
                    en: document.getElementById('edit-name-en').value
                };
                currentEditScenario.description = {
                    ...(typeof currentEditScenario.description === 'object' ? currentEditScenario.description : {}),
                    en: document.getElementById('edit-desc-en').value
                };

                // Save currently displayed role info to memory (for the current location)
                saveCurrentRoleInfoToMemory();

                // Update Collaboration settings (decision points only)
                currentEditScenario.collaboration = collectEditCollaboration();

                // NOTE: Role info is now stored directly in locations[X].content.roleExclusiveInfo
                // by the saveCurrentRoleInfoToMemory() function, which is called when:
                // 1. User switches locations in the editor
                // 2. User saves (above call)

                // Merge each station's writing form into its own task, preserving unedited fields.
                rememberEditWritingTask();
                const checkingOff = [];
                for (const [index, writingTask] of Object.entries(editedContent)) {
                    const wtLoc = currentEditScenario.locations?.[index];
                    if (!wtLoc) continue;
                    const wt = wtLoc.writingTask = wtLoc.writingTask || {};
                    wt.type = writingTask.type;
                    wt.register = writingTask.register;
                    const prevInstr = (wt.instruction && typeof wt.instruction === 'object') ? wt.instruction : {};
                    wt.instruction = { ...prevInstr, en: writingTask.instruction.en };
                    wt.scaffolding = wt.scaffolding || {};
                    const template = writingTask.scaffolding.high.template;
                    if (template !== (wt.scaffolding.high?.template || '')) {
                        wt.scaffolding.high = { ...(wt.scaffolding.high || {}), template };
                        delete wt.scaffolding.high.answers;
                        delete wt.scaffolding.high.example;
                        checkingOff.push(hubT('hub.ee.checkingOff', 'Automatic checking is off for station {n}.').replace('{n}', Number(index) + 1));
                    }
                    const low = wt.scaffolding.low = { ...(wt.scaffolding.low || {}) };
                    delete low.template;
                    const previous = (low.hints || []).slice();
                    low.hints = writingTask.scaffolding.low.hints.map(en => {
                        const match = previous.findIndex(h => (typeof h === 'string' ? h : h.en) === en);
                        return match === -1 ? { en, el: '' } : previous.splice(match, 1)[0];
                    });
                }

                // Vocabulary edits land in memory through updateVocabItem's
                // onchange; drop any row the teacher added and left blank
                // before it reaches students.
                pruneBlankVocabRows();

                for (const [owner, fields] of editTranslations) {
                    for (const [key, field] of Object.entries(fields)) {
                        const text = owner[key];
                        if (typeof text?.en === 'string' && text.en !== field.en) text.elStale = true;
                        field.badge.hidden = !text?.elStale;
                    }
                }

                // Save as the SIGNED-IN teacher's own copy (owner-keyed doc + ownerUid
                // stamp). The built-in is never touched; only the teacher's
                // own classes will see the change.
                const ownerUid = customScenarioOwnerUid();
                const saveDocId = customScenarioDocId(currentEditScenario.id);
                if (!ownerUid || !saveDocId) { throw new Error('You must be signed in to save a scenario.'); }
                await db.collection('customScenarios').doc(saveDocId).set({
                    ...currentEditScenario,
                    ownerUid,
                    updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    updatedBy: ownerUid
                });

                // Mirror the save into the in-memory catalogue, exactly
                // as publishStory and sbSaveScene do. SCENARIOS_DATA still
                // held the pre-edit copy, so opening Scene Builder in the
                // SAME session and publishing a scene deep-copied the stale
                // entry over the minutes-old save — silently reverting the
                // teacher's edits for every student. Deep copy so later
                // unsaved editor mutations can't leak in; no break — Week 0
                // lives in every bucket.
                if (typeof SCENARIOS_DATA !== 'undefined') {
                    const savedCopy = JSON.parse(JSON.stringify(currentEditScenario));
                    for (const specData of Object.values(SCENARIOS_DATA)) {
                        const idx = (specData.scenarios || []).findIndex(s => s && s.id === savedCopy.id);
                        if (idx !== -1) specData.scenarios[idx] = savedCopy;
                    }
                    try { populateScenarioDropdown(); } catch (e) { /* dropdown refresh is best-effort */ }
                    try { if (typeof populateCardsScenarioDropdown === 'function') populateCardsScenarioDropdown(); } catch (e) {}
                    try { if (typeof populateEditScenarioSelect === 'function') populateEditScenarioSelect(); } catch (e) {}
                    try { if (typeof renderSceneBuilder === 'function' && document.getElementById('sb-scenario-select')) renderSceneBuilder(); } catch (e) {}
                }

                statusEl.innerHTML = '<span style="color: var(--secondary);"><span class="micon micon-circle-check" aria-hidden="true"></span> Saved! Your own classes will see your changes (the built-in stays unchanged for everyone else).</span>';
                if (checkingOff.length) statusEl.innerHTML += ' ' + mcV2Escape(checkingOff.join(' '));
                setTimeout(() => { statusEl.innerHTML = ''; }, 3000);
            } catch (error) {
                console.error('Save error:', error);
                statusEl.innerHTML = '<span style="color: #B3261E;"><span class="micon micon-triangle-alert" aria-hidden="true"></span> Error saving: ' + error.message + '</span>';
            }
        }

        // Reset scenario to original version
        async function resetScenarioChanges() {
            if (!currentEditScenario) {
                mvAlert(hubT('hub.ee.err.pickFirst', 'Please select a scenario first.'));
                return;
            }

            if (!await mvConfirm(hubT('hub.ee.resetMsg', 'Your custom changes will be deleted.'), { title: hubT('hub.ee.resetTitle', 'Reset scenario to original?'), okText: hubT('hub.ee.resetOk', 'Reset'), cancelText: hubT('hub.common.cancel', 'Cancel'), danger: true })) {
                return;
            }

            const statusEl = document.getElementById('save-status');

            try {
                // Delete the SIGNED-IN teacher's own copy (owner-keyed). Reverts only
                // the teacher's classes to the pristine built-in.
                const resetDocId = customScenarioDocId(currentEditScenario.id);
                if (db && resetDocId) {
                    await db.collection('customScenarios').doc(resetDocId).delete();
                }

                // Reload the original scenario
                loadScenarioForEdit();
                statusEl.innerHTML = '<span style="color: var(--secondary);"><span class="micon micon-circle-check" aria-hidden="true"></span> Reset to original version.</span>';
                setTimeout(() => { statusEl.innerHTML = ''; }, 3000);
            } catch (error) {
                console.error('Reset error:', error);
                statusEl.innerHTML = '<span style="color: #B3261E;"><span class="micon micon-triangle-alert" aria-hidden="true"></span> Error: ' + error.message + '</span>';
            }
        }

        // Alias for save button
        function saveScenarioChanges() {
            saveScenarioToFirebase();
        }

        // ==========================================
        // RESEARCH TOOLS FUNCTIONS
        // ==========================================

        // The paper progress log, owner-scoped.
        //
        // Both research exports read the log with a bare
        // `collection('paperProgress').get()`, and since the owner-keying
        // that read is DENIED: /paperProgress grants `list` on the document's
        // own teacherUid, and rules are not filters, so an unfiltered query
        // fails rather than returning the subset the caller may see. Both
        // call sites swallowed the error into an empty array, so the
        // paper_progress table shipped empty with no sign anything had gone
        // wrong. Filter by owner, the way leaderboard-system already does.
        async function fetchOwnedPaperProgress(db) {
            const uid = (firebase.auth().currentUser || {}).uid || null;
            if (!db || !uid) return { docs: [] };
            // Shared with the other Admin Export for a minute (adminExportRead).
            return adminExportRead(['paperProgress', 'teacherUid', uid], () => db.collection('paperProgress')
                .where('teacherUid', '==', uid).get());
        }

        // The provisional→final id crosswalk. Rows written before a
        // device's central reservation landed are keyed on a PROVISIONAL id,
        // and the link to the student's final S### lived only in the crosswalk
        // collection, which no export emitted — so from the CSVs those rows
        // belonged to a student who appeared nowhere else.
        async function fetchIdCrosswalk(db) {
            if (!db) return { docs: [] };
            // Shared with the other Admin Export for a minute (adminExportRead).
            return adminExportRead(['pseudonymised_ids', 'entityType', 'student'], () => db.collection('pseudonymised_ids')
                .where('entityType', '==', 'student').get());
        }

        // Export data as CSV
        // Merge raw Firestore session + event documents into the
        // { session, events }[] shape the DataExport pipeline consumes.
        function buildMergedSessionsForExport(sessions, events) {
            const byId = new Map();
            sessions.forEach(s => {
                const id = s.sessionId || s.id;
                if (!id) return;
                byId.set(id, { session: s, events: [] });
            });
            events.forEach(e => {
                const id = e.sessionId;
                if (!id) return;
                if (!byId.has(id)) byId.set(id, { session: { sessionId: id }, events: [] });
                byId.get(id).events.push(e);
            });
            return Array.from(byId.values());
        }

        // Drop the e2e suite's probe fixtures (reserved "E2E " names) from a
        // direct Firestore read. FirebaseService._visibleDocs applies the same
        // predicate on every service read; the Admin export queries the
        // collections itself, so without this an admin's download would
        // carry the suite's probe sessions as research rows. An event goes
        // with its probe session (by sessionId) or by its own reserved name.
        function dropE2eProbesForExport(sessions, events) {
            const svc = (typeof FirebaseService === 'function') ? FirebaseService
                : (window.FirebaseService && window.FirebaseService.constructor);
            const isProbe = (svc && typeof svc._isE2eProbe === 'function') ? svc._isE2eProbe : null;
            if (!isProbe) {
                console.warn('[export] FirebaseService._isE2eProbe unavailable — probe rows not filtered');
                return { sessions, events };
            }
            const probeIds = new Set();
            const keptSessions = sessions.filter(s => {
                if (!isProbe(s)) return true;
                probeIds.add(s.sessionId || s.id);
                return false;
            });
            const keptEvents = events.filter(e => !isProbe(e) && !probeIds.has(e.sessionId));
            return { sessions: keptSessions, events: keptEvents };
        }

        // Admin → Export CSV. Unified onto DataExport so the teacher gets the
        // paper-grade research tables (learning_analytics, rashomon_sharing,
        // session_log) rather than a bare session dump. DataExport pseudonymises
        // student/team IDs internally, so the export is always de-identified.
        // Scope a research query (sessions, events, questionnaires, micro-surveys) to
        // the signed-in teacher's own stamp unless they're an admin — firestore.rules denies broader
        // research-data queries to non-admins (rules are not filters).
        function scopeResearchQuery(query) {
            if (!window.currentTeacher?.isAdmin && window.currentTeacher?.uid) {
                return query.where('teacherUid', '==', window.currentTeacher.uid);
            }
            return query;
        }

        // One Firestore read per collection per Admin Export. Export CSV and
        // Export JSON each read the same six collections whole, so taking
        // both formats, or a double-click (the buttons have no busy state),
        // read all of it twice, and sessions + events alone can be a day's
        // Spark quota. A read is shared by every export in the minute after
        // it lands, and one still in flight is shared rather than repeated;
        // after that a click reads fresh data. The key is the signed-in
        // account, the scope scopeResearchQuery applies for it (its uid and
        // admin flag) and the query, so no account reuses another's read.
        // Snapshots only: each export still runs MarsErasure.keep() and its
        // own filters over the documents. A failed read is not kept.
        const ADMIN_EXPORT_READ_TTL_MS = 60 * 1000;
        const adminExportReads = new Map();
        function adminExportRead(query, read) {
            const teacher = window.currentTeacher || {};
            const key = JSON.stringify([(firebase.auth().currentUser || {}).uid || null,
                teacher.uid || null, teacher.isAdmin === true, query]);
            const now = Date.now();
            adminExportReads.forEach((e, k) => {
                if (e.at !== null && now - e.at >= ADMIN_EXPORT_READ_TTL_MS) adminExportReads.delete(k);
            });
            const hit = adminExportReads.get(key);
            if (hit) return hit.promise;
            const entry = { at: null, promise: null };
            const forget = () => { if (adminExportReads.get(key) === entry) adminExportReads.delete(key); };
            entry.promise = Promise.resolve().then(read).then((snap) => {
                entry.at = Date.now();
                setTimeout(forget, ADMIN_EXPORT_READ_TTL_MS);
                return snap;
            }, (e) => { forget(); throw e; });
            adminExportReads.set(key, entry);
            return entry.promise;
        }

        // Wait for all six collections before starting even the first download.
        async function readAdminExport(db) {
            const reads = {
                sessions: adminExportRead('sessions', () => scopeResearchQuery(db.collection('sessions')).get()),
                events: adminExportRead('events', () => scopeResearchQuery(db.collection('events')).get()),
                questionnaires: adminExportRead('questionnaires', () => scopeResearchQuery(db.collection('questionnaires')).get()),
                paper_micro_surveys: adminExportRead('paper_micro_surveys', () => scopeResearchQuery(db.collection('paper_micro_surveys')).get()),
                paperProgress: fetchOwnedPaperProgress(db),
                pseudonymised_ids: fetchIdCrosswalk(db),
            };
            const results = await Promise.allSettled(Object.values(reads));
            const failed = Object.keys(reads).filter((name, i) => results[i].status === 'rejected');
            if (failed.length) {
                mvAlert(hubT('hub.export.readFailed', 'Export stopped. Could not read {collections}.').replace('{collections}', failed.join(', ')));
                return null;
            }
            return results.map((r) => r.value);
        }

        // The studies the Admin export can be cut to (analytics/study-windows.js):
        // the platform studies the Research programme gives days. Only the
        // designated admin may read researchStages; for anyone else the
        // selector stays on All dates, the export with every date.
        async function loadExportStudies() {
            const SW = window.MARSVET_StudyWindows;
            if (!SW) return;
            const windows = await SW.load(db);
            SW.fillSelect(document.getElementById('export-study'), windows,
                (w) => hubT(`hub.ra.programme.${w.id}`, w.label || w.id));
        }

        // The learners seen in two studies' windows (MARSVET_StudyWindows.overlaps),
        // from every date's sessions, questionnaires and paper micro-surveys, so an
        // analyst can leave them out: no learner takes part in two studies. null
        // with fewer than two studies. teacher_id is the TCH# stamped on the
        // teacher's doc, student_id the tables' own pseudonym.
        async function studyOverlapForExport(scope, sessions, surveys) {
            const SW = window.MARSVET_StudyWindows;
            if (!SW || scope.studies.length < 2) return null;
            const records = sessions.map((s) => ({ teacherUid: s.teacherUid, participant: s.participantId, at: s.startTime }))
                .concat(surveys.map((r) => ({ teacherUid: r.teacherUid, participant: r.studentId, at: r.timestamp })));
            const found = SW.overlaps(records, scope.studies);
            const stamps = new Map();
            if (found.length) {
                try {
                    const snap = await adminExportRead('teachers', () => db.collection('teachers').get());
                    snap.docs.forEach((d) => {
                        const t = (d.data() || {}).pseudonymousTeacherId;
                        if (typeof t === 'string' && /^TCH\d+$/.test(t)) stamps.set(d.id, t);
                    });
                } catch (e) { /* teacher_id stays empty rather than holding a uid */ }
            }
            return found.map((o) => ({
                teacher_id: stamps.get(o.teacherUid) || null,
                student_id: window.DataExport.pseudonymiseId(o.participant),
                studies: o.studies.join(';'),
                first_day: o.firstDay,
                last_day: o.lastDay,
            }));
        }

        async function exportDataCSV() {
            if (!window.DataExport) {
                mvAlert(hubT('hub.export.noModule', 'DataExport module not loaded. Please include analytics/data-export.js.'));
                return;
            }
            try {
                const snapshots = await readAdminExport(db);
                if (!snapshots) return;
                const [sessionsSnap, eventsSnap, qSnap, pmSnap, ppSnap, xwSnap] = snapshots;
                // Drop docs mid-erasure before they reach an export.
                const sessions = window.MarsErasure.keep(sessionsSnap.docs).map(doc => ({ id: doc.id, ...doc.data() }));
                const events = window.MarsErasure.keep(eventsSnap.docs).map(doc => ({ id: doc.id, ...doc.data() }));
                // And the e2e suite's probe fixtures, as on every service read.
                const visible = dropE2eProbesForExport(sessions, events);
                // Cut to the study chosen above the buttons (analytics/study-windows.js):
                // only the records dated on its days. All dates leaves them whole.
                const SW = window.MARSVET_StudyWindows;
                const scope = SW ? SW.scopeOf(document.getElementById('export-study')) : { study: null, studies: [] };

                const allMerged = buildMergedSessionsForExport(visible.sessions, visible.events);
                const merged = SW ? SW.cutRecords(allMerged, scope.study) : allMerged;
                // Downloads the 3 session-derived research tables as CSVs. The
                // discontinuity register is shipped once below, for all of them.
                window.DataExport.exportAllTables('csv', merged, { register: false });

                // Plus the research instruments that live in their own
                // collections (psychometrics + paper measures) — the instruments were
                // missing from the download entirely. Pseudonymous by
                // construction; paper progress is de-identified in the
                // converter. Scoped like sessions: a teacher reads her own.
                const allQuestionnaires = window.MarsErasure.keep(qSnap.docs).map(d => ({ id: d.id, ...d.data() }));
                const allMicroSurveys = window.MarsErasure.keep(pmSnap.docs).map(d => ({ id: d.id, ...d.data() }));
                const questionnaires = SW ? SW.cut(allQuestionnaires, scope.study, 'timestamp') : allQuestionnaires;
                const microSurveys = SW ? SW.cut(allMicroSurveys, scope.study, 'timestamp') : allMicroSurveys;
                const overlap = await studyOverlapForExport(scope, visible.sessions,
                    allQuestionnaires.concat(allMicroSurveys));
                const paperProgress = window.MarsErasure.keep(ppSnap.docs).map(d => ({ id: d.id, ...d.data() }));
                const idCrosswalk = window.MarsErasure.keep(xwSnap.docs).map(d => ({ id: d.id, ...d.data() }));
                const dateStr = new Date().toISOString().split('T')[0];
                setTimeout(() => window.DataExport.downloadFile(
                    window.DataExport.questionnairesToCSV(questionnaires),
                    `questionnaires_${dateStr}.csv`, 'text/csv'), 1500);
                setTimeout(() => window.DataExport.downloadFile(
                    window.DataExport.paperMicroSurveysToCSV(microSurveys),
                    `paper_micro_surveys_${dateStr}.csv`, 'text/csv'), 2000);
                setTimeout(() => window.DataExport.downloadFile(
                    window.DataExport.paperProgressToCSV(paperProgress),
                    `paper_progress_${dateStr}.csv`, 'text/csv'), 2500);
                setTimeout(() => window.DataExport.downloadFile(
                    window.DataExport.idCrosswalkToCSV(idCrosswalk),
                    `id_crosswalk_${dateStr}.csv`, 'text/csv'), 3000);
                if (overlap) {
                    setTimeout(() => window.DataExport.downloadFile(
                        window.DataExport.studyOverlapToCSV(overlap),
                        `study_overlap_${dateStr}.csv`, 'text/csv'), 3250);
                }
                // A CSV has no metadata block, so the record of the dataset's
                // known discontinuities ships beside the tables as
                // known_discontinuities_<date>.json (analytics/data-export.js),
                // naming the study they are cut to.
                const tables = ['learning_analytics', 'rashomon_sharing', 'session_log', 'questionnaires',
                    'paper_micro_surveys', 'paper_progress', 'id_crosswalk'].concat(overlap ? ['study_overlap'] : []);
                window.MARSVET_downloadDiscontinuityRegister({
                    files: tables.map((t) => `${t}_${dateStr}.csv`),
                    delayMs: 3500,
                    study: scope.study
                });

                mvAlert(hubT('hub.export.tablesDone', 'Exporting research tables for {n} sessions, plus {q} questionnaire response(s) — {files} CSV files and the register of known dataset discontinuities.').replace('{n}', merged.length).replace('{q}', questionnaires.length).replace('{files}', tables.length));
            } catch (error) {
                console.error('Export error:', error);
                mvAlert(hubT('hub.export.failed', 'Error exporting data: {msg}').replace('{msg}', error.message));
            }
        }

        // Export data as JSON
        // Admin → Export JSON. Unified onto DataExport: emits the research
        // bundle (the 3 paper-grade tables + metadata) built from Firestore.
        async function exportDataJSON() {
            if (!window.DataExport) {
                mvAlert(hubT('hub.export.noModule', 'DataExport module not loaded. Please include analytics/data-export.js.'));
                return;
            }
            try {
                const snapshots = await readAdminExport(db);
                if (!snapshots) return;
                const [sessionsSnap, eventsSnap, qSnap, pmSnap, ppSnap, xwSnap] = snapshots;
                const sessions = window.MarsErasure.keep(sessionsSnap.docs).map(doc => ({ id: doc.id, ...doc.data() }));
                const events = window.MarsErasure.keep(eventsSnap.docs).map(doc => ({ id: doc.id, ...doc.data() }));
                // And the e2e suite's probe fixtures, as on every service read.
                const visible = dropE2eProbesForExport(sessions, events);
                // Cut to the study chosen above the buttons, as Export CSV is.
                const SW = window.MARSVET_StudyWindows;
                const scope = SW ? SW.scopeOf(document.getElementById('export-study')) : { study: null, studies: [] };

                const allMerged = buildMergedSessionsForExport(visible.sessions, visible.events);
                const merged = SW ? SW.cutRecords(allMerged, scope.study) : allMerged;
                const bundle = JSON.parse(window.DataExport.exportAllTables('json', merged));

                // Add the research instruments (psychometrics + paper measures)
                // to the same bundle, so the JSON export is complete too.
                const allQuestionnaires = window.MarsErasure.keep(qSnap.docs).map(d => ({ id: d.id, ...d.data() }));
                const allMicroSurveys = window.MarsErasure.keep(pmSnap.docs).map(d => ({ id: d.id, ...d.data() }));
                bundle.questionnaires = window.DataExport.flattenQuestionnaires(
                    SW ? SW.cut(allQuestionnaires, scope.study, 'timestamp') : allQuestionnaires);
                bundle.paper_micro_surveys = window.DataExport.flattenPaperMicroSurveys(
                    SW ? SW.cut(allMicroSurveys, scope.study, 'timestamp') : allMicroSurveys);
                bundle.paper_progress = window.DataExport.flattenPaperProgress(
                    window.MarsErasure.keep(ppSnap.docs).map(d => ({ id: d.id, ...d.data() })));
                bundle.id_crosswalk = window.DataExport.flattenIdCrosswalk(
                    window.MarsErasure.keep(xwSnap.docs).map(d => ({ id: d.id, ...d.data() })));
                const overlap = await studyOverlapForExport(scope, visible.sessions,
                    allQuestionnaires.concat(allMicroSurveys));
                if (overlap) bundle.study_overlap = overlap;
                if (bundle.exportMetadata) {
                    bundle.exportMetadata.tables = (bundle.exportMetadata.tables || []).concat(
                        ['questionnaires', 'paper_micro_surveys', 'paper_progress', 'id_crosswalk'],
                        overlap ? ['study_overlap'] : []);
                    // The study the tables are cut to; null for all dates. Only
                    // dated records are cut, as the register's study note says.
                    bundle.exportMetadata.study = scope.study;
                }

                const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `marsvet-research-export-${new Date().toISOString().split('T')[0]}.json`;
                a.click();
                URL.revokeObjectURL(url);

                mvAlert(hubT('hub.export.bundleDone', 'Exported research bundle for {n} sessions, plus {q} questionnaire response(s).').replace('{n}', merged.length).replace('{q}', bundle.questionnaires.length));
            } catch (error) {
                console.error('Export error:', error);
                mvAlert(hubT('hub.export.failed', 'Error exporting data: {msg}').replace('{msg}', error.message));
            }
        }

        // There is no xAPI export control: the pointer to the JSON export is a
        // static note beside the export buttons, so nobody has to click a dead
        // control to read it.

        // ==========================================
        // ENHANCED STORY EDITOR FUNCTIONS
        // ==========================================

        let currentStoryStep = 1;
        let storyDraftId = null;
        let savedStoryState = null;
        function storyWizardState() {
            return JSON.stringify([collectStoryData(true), document.getElementById('template-info-banner')?.dataset.templateId]);
        }
        const totalSteps = 6;

        // Show story mode (create, edit, templates)
        async function showStoryMode(mode, keepDraft = false) {
            if (mode === 'create' && !keepDraft && storyDraftId) {
                if (storyWizardState() !== savedStoryState && !await mvConfirm(hubT('hub.ce.discardStory',
                    'Discard unsaved changes and start a new story?'))) return;
                fillStoryWizard();
            }
            var wizard = document.getElementById('story-wizard');
            var editExisting = document.getElementById('edit-existing');
            var templates = document.getElementById('story-templates');

            if (wizard) wizard.style.display = mode === 'create' ? 'block' : 'none';
            if (editExisting) editExisting.style.display = mode === 'edit' ? 'block' : 'none';
            if (templates) templates.style.display = mode === 'templates' ? 'block' : 'none';

            // Update button states
            var btnCreate = document.getElementById('btn-create-story');
            var btnEdit = document.getElementById('btn-edit-story');
            var btnTemplates = document.getElementById('btn-templates');

            if (btnCreate) btnCreate.className = mode === 'create' ? 'btn btn-primary' : 'btn btn-outline';
            if (btnEdit) btnEdit.className = mode === 'edit' ? 'btn btn-primary' : 'btn btn-outline';
            if (btnTemplates) btnTemplates.className = mode === 'templates' ? 'btn btn-primary' : 'btn btn-outline';
        }

        // Template definitions with their specific configurations.
        // `icon` is HTML (rendered via innerHTML where used) so it stays
        // consistent with the monochrome .micon-* design language used
        // everywhere else for the templates.
        const TEMPLATE_DEFINITIONS = {
            'guided-protocol': {
                name: 'The Guided Protocol',
                icon: '<span class="micon micon-compass" aria-hidden="true"></span>',
                week: 1,
                narrativeFlow: 'linear',
                scenes: 3,
                phases: ['Exposition (Problem Discovery)', 'Rising Action (Investigation)', 'Resolution (Documentation)'],
                roles: ['Navigator', 'Narrator', 'Recorder', 'Critic'],
                scaffolding: 'high',
                writingTasks: ['diagnostic_notes', 'customer_communication', 'service_report'],
                languageFocus: ['Procedural language', 'Imperatives', 'Technical vocabulary', 'Sequencing'],
                description: 'Linear procedural narrative - students follow sequential steps from problem to solution.'
            },
            'reconstruction': {
                name: 'The Reconstruction',
                icon: '<span class="micon micon-search" aria-hidden="true"></span>',
                week: 2,
                narrativeFlow: 'reverse',
                scenes: 3,
                phases: ['Outcome (What Happened)', 'Evidence (Clues & Traces)', 'Origin (Root Cause)'],
                roles: ['Lead Investigator', 'Evidence Analyst', 'Timeline Reconstructor', 'Report Writer'],
                scaffolding: 'high',
                writingTasks: ['incident_report', 'root_cause_analysis', 'corrective_action'],
                languageFocus: ['Past tense narration', 'Deduction language', 'Cause & effect', 'Hypothesis'],
                description: 'Forensic narrative - students work backward from outcome to discover what happened.'
            },
            'parallel-worlds': {
                name: 'The Parallel Worlds',
                icon: '<span class="micon micon-eye" aria-hidden="true"></span>',
                week: 3,
                narrativeFlow: 'simultaneous',
                scenes: 3,
                phases: ['Perspective A View', 'Perspective B View', 'Reconciliation Meeting'],
                roles: ['Technician POV', 'Customer POV', 'Manager POV', 'Synthesizer'],
                scaffolding: 'high',
                writingTasks: ['perspective_report', 'stakeholder_summary', 'multi_view_synthesis'],
                languageFocus: ['Reported speech', 'Viewpoint language', 'Comparing perspectives', 'Diplomatic language'],
                description: 'Multi-perspective narrative - same event seen through different character eyes.'
            },
            'inheritance': {
                name: 'The Inheritance',
                icon: '<span class="micon micon-file-text" aria-hidden="true"></span>',
                week: 4,
                narrativeFlow: 'handover',
                scenes: 2,
                phases: ['Shift 1 (Initial Work)', 'Handover Documentation', 'Shift 2 (Continuation)'],
                roles: ['Outgoing Lead', 'Outgoing Support', 'Incoming Lead', 'Incoming Support'],
                scaffolding: 'low',
                writingTasks: ['handover_notes', 'status_update', 'continuation_plan'],
                languageFocus: ['Clarity in writing', 'Status reporting', 'Action items', 'Professional brevity'],
                description: 'Asynchronous collaboration - Team A hands over to Team B via documentation.'
            },
            'ripple': {
                name: 'The Ripple',
                icon: '<span class="micon micon-waves" aria-hidden="true"></span>',
                week: 5,
                narrativeFlow: 'branching',
                scenes: 4,
                phases: ['Initial Situation', 'Decision Point 1', 'Decision Point 2', 'Outcome & Reflection'],
                roles: ['Decision Advocate', 'Risk Assessor', 'Consequence Tracker', 'Reflection Lead'],
                scaffolding: 'low',
                writingTasks: ['decision_justification', 'consequence_analysis', 'reflective_comparison'],
                languageFocus: ['Conditionals', 'Justification language', 'Consequence vocabulary', 'Reflective writing'],
                description: 'Branching narrative - decisions change subsequent content and outcomes.'
            },
            'confluence': {
                name: 'The Confluence',
                icon: '<span class="micon micon-languages" aria-hidden="true"></span>',
                week: 6,
                narrativeFlow: 'convergent',
                scenes: 3,
                phases: ['Team-Specific Work', 'Convergence Meeting', 'Joint Resolution'],
                roles: ['Team A Rep', 'Team A Scribe', 'Team B Rep', 'Team B Scribe'],
                scaffolding: 'low',
                writingTasks: ['team_position_paper', 'meeting_minutes', 'joint_action_plan'],
                languageFocus: ['Negotiation language', 'Meeting vocabulary', 'Collaborative writing', 'Consensus building'],
                description: 'Multi-team convergence - different teams must coordinate on shared situation.'
            }
        };

        let selectedTemplate = null;

        // Select a template and switch to create mode
        async function selectTemplate(templateId) {
            selectedTemplate = TEMPLATE_DEFINITIONS[templateId];
            if (!selectedTemplate) {
                mvAlert(hubT('hub.ce.tpl.notFound', 'Template not found'));
                return;
            }

            // Show confirmation with template details. Field labels are
            // hubT-keyed; the template names/descriptions themselves
            // are English content data — a separate authoring task.
            const confirmed = await mvConfirm(
                `${hubT('hub.ce.tpl.week', 'Week')}: ${selectedTemplate.week}\n` +
                `${hubT('hub.ce.tpl.flow', 'Narrative Flow')}: ${hubT(`hub.ce.tpl.flowName.${selectedTemplate.narrativeFlow}`, selectedTemplate.narrativeFlow)}\n` +
                `${hubT('hub.ce.tpl.scaffolding', 'Writing help')}: ${hubT(`hub.ce.tpl.level.${selectedTemplate.scaffolding}`, selectedTemplate.scaffolding)}\n\n` +
                `${hubTemplateText(selectedTemplate, 'description')}`,
                { title: hubT('hub.ce.tpl.useTitle', 'Use template: ') + hubTemplateText(selectedTemplate, 'name') + '?',
                  okText: hubT('hub.ce.tpl.useOk', 'Use template') }
            );

            if (confirmed) {
                // Pre-configure the wizard based on template
                applyTemplateToWizard(selectedTemplate);
                // Switch to create mode
                showStoryMode('create', true);
            }
        }

        // Apply template configuration to the Create wizard
        function applyTemplateToWizard(template) {
            // Set week based on template
            const weekSelect = document.getElementById('story-week');
            if (weekSelect) weekSelect.value = template.week;

            // Update the wizard title to show selected template
            const wizardTitle = document.querySelector('#story-wizard h3');
            if (wizardTitle) {
                wizardTitle.innerHTML = `${template.icon} ${hubT('hub.ce.tpl.creatingWith', 'Creating with: {name} Template').replace('{name}', hubTemplateText(template, 'name'))}`;
            }

            // Exposed for inspection only — nothing in the page reads it.
            window.currentTemplate = template;

            // Show template info banner
            let banner = document.getElementById('template-info-banner');
            if (!banner) {
                banner = document.createElement('div');
                banner.id = 'template-info-banner';
                banner.style.cssText = 'background: #121A2420; padding: 15px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid var(--primary);';
                const wizard = document.getElementById('story-wizard');
                if (wizard) wizard.insertBefore(banner, wizard.firstChild);
            }
            banner.dataset.templateId = Object.keys(TEMPLATE_DEFINITIONS).find(id => TEMPLATE_DEFINITIONS[id] === template);
            banner.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <strong style="color: var(--primary-text);">${template.icon} ${hubTemplateText(template, 'name')}</strong>
                        <span style="margin-left: 10px; color: var(--text-light);">${hubT('hub.mc.cls.weekN', 'Week {n}').replace('{n}', template.week)} | ${hubT(`hub.ce.tpl.flow.${template.narrativeFlow}`, template.narrativeFlow + ' flow')} | ${hubT('hub.ce.tpl.scaffolding', 'Writing help')}: ${hubT(`hub.ce.tpl.level.${template.scaffolding}`, template.scaffolding)}</span>
                    </div>
                    <button data-on-click="clearTemplate()" style="background: none; border: 1px solid var(--primary); color: var(--primary-text); padding: 5px 10px; border-radius: 5px; cursor: pointer; font-size: 0.8rem;">${hubT('hub.ce.tpl.change', 'Change Template')}</button>
                </div>
                <p style="margin-top: 8px;" data-i18n="hub.ce.tpl.guide">${hubT('hub.ce.tpl.guide', 'Planning guide for phases, roles and language focus')}</p>
                <p style="margin-top: 8px; font-size: 0.85rem; color: var(--text-light);">${hubTemplateText(template, 'description')}</p>
            `;
        }

        // Clear template selection
        function clearTemplate(showTemplates = true) {
            selectedTemplate = null;
            window.currentTemplate = null;
            const banner = document.getElementById('template-info-banner');
            if (banner) banner.remove();
            document.querySelector('#story-wizard h3').innerHTML = `<span class="micon micon-book-open" aria-hidden="true"></span> <span data-i18n="hub.ce.step.basics">${hubT('hub.ce.step.basics', 'Story Basics')}</span>`;
            if (showTemplates) showStoryMode('templates');
        }

        // Navigate to specific step
        function goToStep(step) {
            if (step < 1 || step > totalSteps) return;

            // Hide all panels
            for (let i = 1; i <= totalSteps; i++) {
                const panel = document.getElementById(`step-${i}`);
                if (panel) panel.style.display = 'none';
            }

            // Show target panel
            const targetPanel = document.getElementById(`step-${step}`);
            if (targetPanel) targetPanel.style.display = 'block';

            // Update step indicators
            document.querySelectorAll('.wizard-step').forEach((el, idx) => {
                const isActive = idx + 1 === step;
                el.classList.toggle('active', isActive);
                el.setAttribute('aria-current', isActive ? 'step' : 'false');
                el.lastElementChild.style.fontWeight = isActive ? '600' : '400';
                el.lastElementChild.style.color = isActive ? 'var(--primary)' : 'var(--text)';
                if (idx + 1 <= step) {
                    el.style.opacity = '1';
                } else {
                    // A step not reached yet is faded, but its name still
                    // reads 7.5:1 (at 0.5 it read 3.29:1: axe).
                    el.style.opacity = '0.75';
                }
            });

            // Populate character dropdowns when entering Step 3
            if (step === 3) {
                populateSceneCharacterDropdowns();
            }

            currentStoryStep = step;
            updateNavButtons();
        }

        function storyCharId(name, idx) {
            return name.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || `char_${idx + 1}`;
        }

        function storyCharacterCards() {
            const cards = document.querySelectorAll('.character-card');
            const used = new Set();
            cards.forEach(card => {
                const id = card.dataset.characterId;
                if (id && !used.has(id)) used.add(id);
                else delete card.dataset.characterId;
            });
            cards.forEach((card, idx) => {
                if (card.dataset.characterId) return;
                const base = storyCharId(card.querySelector('.char-name').value, idx);
                let id = base;
                for (let n = 2; used.has(id); n++) id = base + '_' + n;
                card.dataset.characterId = id;
                used.add(id);
            });
            return cards;
        }

        // Populate character dropdowns in Step 3 from characters defined in Step 2
        function populateSceneCharacterDropdowns() {
            const characters = [];
            storyCharacterCards().forEach(card => {
                const name = card.querySelector('.char-name').value.trim();
                if (name) {
                    const id = card.dataset.characterId;
                    characters.push({ id, name });
                }
            });

            // Update all scene character dropdowns
            document.querySelectorAll('.scene-character').forEach(select => {
                const currentValue = select.value;
                select.innerHTML = '<option value="">' + hubT('hub.ce.opt.selectCharacter', '-- Select character --') + '</option>';
                characters.forEach(char => {
                    const option = document.createElement('option');
                    option.value = char.id;
                    option.textContent = char.name;
                    select.appendChild(option);
                });
                // Restore previous selection if still valid
                if (currentValue && characters.find(c => c.id === currentValue)) {
                    select.value = currentValue;
                }
            });
        }

        // Next step
        function nextStep() {
            if (currentStoryStep < totalSteps) {
                goToStep(currentStoryStep + 1);
            }
        }

        // Previous step
        function previousStep() {
            if (currentStoryStep > 1) {
                goToStep(currentStoryStep - 1);
            }
        }

        // Update navigation buttons
        function updateNavButtons() {
            const prevBtn = document.getElementById('btn-prev');
            const nextBtn = document.getElementById('btn-next');

            prevBtn.style.display = currentStoryStep > 1 ? 'block' : 'none';

            if (currentStoryStep === totalSteps) {
                nextBtn.style.display = 'none';
            } else {
                nextBtn.style.display = 'block';
                const stepKeys = ['hub.ce.step.characters', 'hub.ce.step.scenes', 'hub.ce.step.collaboration', 'hub.ce.step.challenges', 'hub.ce.step.media', 'hub.ce.step.finish'];
                const stepNames = ['Characters', 'Scenes', 'Collaboration', 'Challenges', 'Media & Vocab', 'Finish'];
                const idx = currentStoryStep - 1;
                const name = (typeof window.i18nT === 'function') ? window.i18nT(stepKeys[idx], stepNames[idx]) : stepNames[idx];
                const fmt = (typeof window.i18nT === 'function') ? window.i18nT('hub.ce.btn.nextFmt', 'Next: {x} →') : 'Next: {x} →';
                nextBtn.textContent = fmt.replace('{x}', name);
            }
        }

        // Re-render the JS-driven wizard nav label when the language flips,
        // so the "Next: …" button doesn't stay in the previous language until
        // the next navigation. (hub-i18n.js handles the static data-i18n nodes.)
        document.addEventListener('marsvet-language-changed', () => {
            if (typeof updateNavButtons === 'function' &&
                document.getElementById('btn-next') &&
                document.getElementById('story-wizard')?.style.display !== 'none') {
                try { updateNavButtons(); } catch (_) {}
            }
            // The My Classes panels are JS-generated and resolve their copy
            // through hubT() at render time. HubI18n.apply() (already run by
            // setLanguage before the event) only swaps static [data-i18n]
            // nodes, so re-render the dynamic panels to pick up the new
            // language. Safe to call when hidden — each renderer no-ops if its
            // target element is absent / renders an empty state otherwise.
            try {
                if (typeof mcRenderClassList === 'function') mcRenderClassList();
                if (typeof mcV2RenderClassTabs === 'function') mcV2RenderClassTabs();
                if (typeof mcV2RenderClassScreen === 'function') mcV2RenderClassScreen();
                if (typeof mcRenderActiveSubtab === 'function') mcRenderActiveSubtab();
            } catch (_) {}
            // The header's school button is painted once, at sign-in.
            try { if (typeof displayTeacherInfo === 'function') displayTeacherInfo(); } catch (_) {}
        });

        // Handle "Other" option for dropdowns (by ID). The story wizard's
        // specialization select no longer offers a free-text "other" — the
        // "+ Create new subject…" option routes to the Subjects manager so
        // every publishable subject exists in the registry.
        function handleOtherOption(selectEl, otherInputId) {
            if (typeof handleCreateSubjectOption === 'function' &&
                handleCreateSubjectOption(selectEl)) {
                return;
            }
            if (selectEl.id === 'story-specialization') applyStoryExamples();
            const otherInput = document.getElementById(otherInputId);
            if (otherInput) {
                otherInput.style.display = selectEl.value === 'other' ? 'block' : 'none';
                if (selectEl.value === 'other') {
                    otherInput.focus();
                }
            }
        }

        // Add character to the list
        function addCharacter() {
            const list = document.getElementById('characters-list');
            const charNum = list.querySelectorAll('.character-card').length + 1;

            const div = document.createElement('div');
            div.className = 'character-card';
            div.style.cssText = 'background: white; padding: 20px; border-radius: 6px; margin-bottom: 15px; border: 2px solid #D0D7DE;';
            div.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
                    <h4 style="color: var(--secondary);">${hubT('hub.ce.row.charFmt', 'Character {n}').replace('{n}', charNum)}</h4>
                    <button data-on-click="removeCharacter(this)" style="background: #B3261E; color: white; border: none; padding: 5px 10px; border-radius: 5px; cursor: pointer;" data-i18n="hub.row.remove">Remove</button>
                </div>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 15px;">
                    <div>
                        <label style="display: block; margin-bottom: 5px; font-weight: 500;" data-i18n="hub.row.name">Name</label>
                        <input type="text" class="char-name" placeholder="e.g., Maria Papadopoulos" data-i18n-placeholder="hub.row.ph.charName" style="width: 100%; padding: 10px; border: 2px solid #D0D7DE; border-radius: 8px;">
                    </div>
                    <div>
                        <label style="display: block; margin-bottom: 5px; font-weight: 500;" data-i18n="hub.row.role">Role</label>
                        <input type="text" class="char-role" placeholder="e.g., Supervisor" data-i18n-placeholder="hub.ce.row.ph.charRole" style="width: 100%; padding: 10px; border: 2px solid #D0D7DE; border-radius: 8px;">
                    </div>
                </div>
                <div>
                    <label style="display: block; margin-bottom: 5px; font-weight: 500;"><span class="micon micon-square-pen" aria-hidden="true"></span> <span data-i18n="hub.ce.row.descLabel">Description (optional)</span></label>
                    <input type="text" class="char-description" placeholder="e.g., Experienced HVAC technician, thorough but under pressure" data-i18n-placeholder="hub.ce.row.ph.charDesc" style="width: 100%; padding: 10px; border: 2px solid #D0D7DE; border-radius: 8px;">
                    <p style="font-size: 0.8em; color: #3E4A57; margin-top: 5px;" data-i18n="hub.ce.row.assignHint">Assign characters to locations in Step 3.</p>
                </div>
            `;
            list.appendChild(div);
            applyStoryExamples();
            if (window.HubI18n) HubI18n.apply();
        }

        // Get location options for character dropdown
        function getLocationOptionsForCharacters() {
            const sceneCards = document.querySelectorAll('#scenes-list .scene-card');
            if (sceneCards.length === 0) {
                return `<option value="">${hubT('hub.ce.row.addLocFirst', '-- Add locations in Step 3 first --')}</option>`;
            }

            let options = `<option value="">${hubT('hub.ce.row.selectStation', '-- Select station --')}</option>`;
            sceneCards.forEach((card, index) => {
                const fallbackName = hubT('hub.ce.row.locFmt', 'Location {n}').replace('{n}', index + 1);
                const nameInput = card.querySelector('.scene-name');
                const name = nameInput ? nameInput.value : fallbackName;
                options += `<option value="location_${index + 1}">${name || fallbackName}</option>`;
            });
            return options;
        }

        // Update character station dropdowns when locations change
        function updateCharacterStationOptions() {
            const locationOptions = getLocationOptionsForCharacters();
            document.querySelectorAll('.char-station').forEach(select => {
                const currentValue = select.value;
                select.innerHTML = locationOptions;
                if (currentValue) {
                    select.value = currentValue;
                }
            });
        }

        // Remove character
        function removeCharacter(btn) {
            btn.closest('.character-card').remove();
        }

        // Add decision point
        function addDecisionPoint() {
            const list = document.getElementById('decision-points-list');
            const num = list.querySelectorAll('.decision-point').length + 1;

            const div = document.createElement('div');
            div.className = 'decision-point';
            div.style.cssText = 'background: #F7F9FB; padding: 15px; border-radius: 6px; margin-bottom: 10px;';
            div.innerHTML = `
                <div style="display: grid; grid-template-columns: auto 1fr auto; gap: 10px; align-items: start;">
                    <div style="display: flex; flex-direction: column; gap: 5px; align-items: center;">
                        <span style="background: #5A6BA8; color: white; padding: 5px 10px; border-radius: 15px; font-size: 0.8rem;">Q${num}</span>
                        <select class="decision-location" aria-label="Location of the decision point" data-i18n-aria-label="hub.a11y.dpLocation" style="padding: 4px; border: 1px solid #D0D7DE; border-radius: 4px; font-size: 0.75rem; width: 70px;">
                            <option value="1" data-i18n="hub.ce.row.loc1">Loc 1</option>
                            <option value="2" data-i18n="hub.ce.row.loc2">Loc 2</option>
                        </select>
                    </div>
                    <div>
                        <input type="text" class="decision-question" placeholder="What must the team decide together?" data-i18n-placeholder="hub.ce.row.ph.dpQuestion" style="width: 100%; padding: 8px; border: 2px solid #D0D7DE; border-radius: 6px; margin-bottom: 8px;">
                        <input type="text" class="decision-options" placeholder="Possible options (comma-separated)" data-i18n-placeholder="hub.ce.row.ph.dpOptions" style="width: 100%; padding: 8px; border: 1px solid #D0D7DE; border-radius: 6px;">
                    </div>
                    <button data-on-click="removeDecisionPoint(this)" style="background: #B3261E; color: white; border: none; padding: 5px 10px; border-radius: 5px; cursor: pointer;" aria-label="Remove decision point" data-i18n-aria-label="hub.ce.row.aria.removeDp">×</button>
                </div>
            `;
            list.appendChild(div);
            if (window.HubI18n) HubI18n.apply();
        }

        // Remove decision point
        function removeDecisionPoint(btn) {
            btn.closest('.decision-point').remove();
        }

        // Add media item to scene
        function addMediaItem(sceneNum) {
            const list = document.querySelector(`.scene-media-list[data-scene="${sceneNum}"]`);
            const div = document.createElement('div');
            div.className = 'ce-media-row';
            div.style.cssText = 'display: flex; gap: 10px; margin-bottom: 10px;';
            div.innerHTML = `
                <select class="media-type" aria-label="Media type" data-i18n-aria-label="hub.a11y.mediaType" style="padding: 8px; border: 2px solid #D0D7DE; border-radius: 6px;">
                    <option value="image" data-i18n="hub.ce.row.media.image">Image</option>
                    <option value="video" data-i18n="hub.ce.row.media.video">Video</option>
                    <option value="diagram" data-i18n="hub.ce.row.media.diagram">Diagram</option>
                    <option value="document" data-i18n="hub.ce.row.media.document">Document</option>
                </select>
                <input type="text" class="media-url" placeholder="URL or filename" data-i18n-placeholder="hub.ce.row.ph.mediaUrl" style="flex: 2; padding: 8px; border: 2px solid #D0D7DE; border-radius: 6px;">
                <input type="text" class="media-caption" placeholder="Caption" data-i18n-placeholder="hub.ce.row.ph.mediaCaption" style="flex: 1; padding: 8px; border: 2px solid #D0D7DE; border-radius: 6px;">
                <button data-on-click="this.parentElement.remove()" style="background: #B3261E; color: white; border: none; padding: 8px 12px; border-radius: 6px; cursor: pointer;" aria-label="Remove media item" data-i18n-aria-label="hub.ce.row.aria.removeMedia">×</button>
            `;
            list.appendChild(div);
            if (window.HubI18n) HubI18n.apply();
        }

        // Add vocabulary item (new editor)
        function addVocabItemNew() {
            const list = document.getElementById('vocab-list');
            const div = document.createElement('div');
            div.className = 'vocab-item';
            div.style.cssText = 'background: #F7F9FB; padding: 15px; border-radius: 6px; margin-bottom: 10px;';
            div.innerHTML = `
                <div class="ce-vocab-grid" style="display: grid; grid-template-columns: 1fr 2fr 2fr auto; gap: 10px; align-items: start;">
                    <input type="text" class="vocab-term" placeholder="Term" data-i18n-placeholder="hub.ce.row.ph.vocabTerm" style="padding: 10px; border: 2px solid #D0D7DE; border-radius: 6px; font-weight: 600;">
                    <input type="text" class="vocab-definition" placeholder="Definition" data-i18n-placeholder="hub.ce.row.ph.vocabDef" style="padding: 10px; border: 2px solid #D0D7DE; border-radius: 6px;">
                    <input type="text" class="vocab-example" placeholder="Example in context" data-i18n-placeholder="hub.ce.row.ph.vocabExample" style="padding: 10px; border: 2px solid #D0D7DE; border-radius: 6px;">
                    <button data-on-click="this.parentElement.parentElement.remove()" style="background: #B3261E; color: white; border: none; padding: 10px; border-radius: 6px; cursor: pointer;" aria-label="Remove vocabulary term" data-i18n-aria-label="hub.ce.row.aria.removeVocab">×</button>
                </div>
            `;
            list.appendChild(div);
            if (window.HubI18n) HubI18n.apply();
        }

        // Load a story template.
        //
        // NOT WIRED: no control or script calls loadTemplate and it is not exported
        // on window (the template cards go through applyTemplateToWizard).
        // Its genre / tone / hook / conflict / stakes fields have no matching
        // form elements; only title and specialization would be applied.
        // Removal or completion is an open decision (docs/architecture/
        // known-unknowns.md), so it is kept as is.
        function loadTemplate(templateId) {
            const templates = {
                'technical-diagnosis': {
                    title: 'The Walk-in Cooler Emergency',
                    specialization: 'hvac-refrigeration',
                    genre: 'problem-solving',
                    tone: 'professional',
                    hook: 'The manager of a busy restaurant calls in a panic - their walk-in cooler has stopped working overnight and thousands of euros worth of food is at risk. Your team is dispatched to diagnose and fix the problem before the lunch rush begins.',
                    conflict: 'The compressor seems fine at first glance, but temperature readings are abnormal. Multiple components could be causing the issue. You must systematically gather data, share findings with your team, and make a diagnosis under time pressure.',
                    stakes: 'If you misdiagnose the problem, the restaurant loses its inventory. If you recommend unnecessary repairs, you lose the client\'s trust. Your service report will determine whether your company gets the maintenance contract.'
                }
            };

            const template = templates[templateId];
            if (template) {
                document.getElementById('story-title').value = template.title;
                document.getElementById('story-specialization').value = template.specialization;
                handleOtherOption(document.getElementById('story-specialization'), 'story-specialization-other');

                showStoryMode('create');
                goToStep(1);
            }
        }

        // Collect all story data
        function collectStoryData(forDraft = false) {
            if (!storyDraftId) storyDraftId = 'custom-' + window.MARSVET_uuid();
            const story = {
                id: storyDraftId,
                meta: {
                    title: document.getElementById('story-title')?.value || '',
                    specialization: (document.getElementById('story-specialization')?.value === 'other'
                        ? document.getElementById('story-specialization-other')?.value || ''
                        : document.getElementById('story-specialization')?.value || ''),
                    week: parseInt(document.getElementById('story-week')?.value) || 1
                },
                characters: [],
                scenes: [],
                collaboration: {
                    roleInfo: {
                        navigator: { exclusiveInfo: document.getElementById('collab-navigator-info')?.value || '' },
                        narrator: { exclusiveInfo: document.getElementById('collab-narrator-info')?.value || '' },
                        recorder: { exclusiveInfo: document.getElementById('collab-recorder-info')?.value || '' },
                        critic: { exclusiveInfo: document.getElementById('collab-critic-info')?.value || '' }
                    },
                    decisionPoints: []
                },
                writingTask: {
                    type: document.getElementById('writing-type')?.value || '',
                    instructions: document.getElementById('writing-instructions')?.value || '',
                    scaffolding: {
                        high: { template: document.getElementById('scaffold-high')?.value || '', hints: document.getElementById('scaffold-high-hints')?.value || '' },
                        low: { template: document.getElementById('scaffold-low')?.value || '', hints: document.getElementById('scaffold-low-hints')?.value || '' }
                    }
                },
                media: [],
                vocabulary: []
            };

            // Collect characters — name + role + description. All three inputs
            // (.char-name, .char-role, .char-description) must be read, or the
            // saved/exported story JSON would hold only
            // `{ name: "Maria Papadopoulos" }` and lose the role and description.
            storyCharacterCards().forEach(card => {
                const name = card.querySelector('.char-name')?.value || '';
                story.characters.push({
                    id: card.dataset.characterId,
                    name,
                    role: card.querySelector('.char-role')?.value || '',
                    description: card.querySelector('.char-description')?.value || ''
                });
            });

            // Collect scenes
            document.querySelectorAll('.scene-card').forEach((card, idx) => {
                story.scenes.push({
                    location: card.querySelector('.scene-location')?.value || '',
                    description: card.querySelector('.scene-description')?.value || '',
                    narrative: card.querySelector('.scene-narrative')?.value || '',
                    characterId: card.querySelector('.scene-character')?.value || ''
                });
            });

            // Collect decision points with location assignment
            document.querySelectorAll('.decision-point').forEach(dp => {
                story.collaboration.decisionPoints.push({
                    question: dp.querySelector('.decision-question')?.value || '',
                    options: (dp.querySelector('.decision-options')?.value || '').split(',').map(o => o.trim()),
                    location: parseInt(dp.querySelector('.decision-location')?.value || '1', 10)
                });
            });

            // Collect vocabulary
            document.querySelectorAll('.vocab-item').forEach(item => {
                const term = item.querySelector('.vocab-term')?.value;
                if (term || forDraft) {
                    story.vocabulary.push({
                        term: term,
                        definition: item.querySelector('.vocab-definition')?.value || '',
                        example: item.querySelector('.vocab-example')?.value || ''
                    });
                }
            });

            // Collect media. Scenes 1..2, matching the two scene cards
            // step 3 ships: the wizard has no add-scene path, so a third panel
            // could only collect media that storyToScenario() would drop.
            for (let s = 1; s <= 2; s++) {
                const mediaList = document.querySelector(`.scene-media-list[data-scene="${s}"]`);
                if (mediaList) {
                    mediaList.querySelectorAll('div').forEach(row => {
                        const url = row.querySelector('.media-url')?.value;
                        if (url || forDraft) {
                            story.media.push({
                                scene: s,
                                type: row.querySelector('.media-type')?.value || 'image',
                                url: url,
                                caption: row.querySelector('.media-caption')?.value || ''
                            });
                        }
                    });
                }
            }

            return story;
        }

        // Preview full story
        function previewFullStory() {
            const story = collectStoryData();

            // Escape teacher-entered text before it goes into innerHTML: & < >
            // only, as it always has been.
            const esc = (val) => MV.html.escape(val, { quote: false, apostrophe: false });
            const muted = 'color: var(--text-light); font-size: 0.9em;';
            const h3 = "margin: 20px 0 8px; padding-top: 14px; border-top: 1px solid #E1E7ED; font-family: 'Roboto Condensed', 'Arial Narrow', sans-serif; font-size: 0.8rem; font-weight: 700; letter-spacing: 0.07em; text-transform: uppercase; color: #57626E;";
            const tag = "display: inline-block; font-family: 'Roboto Condensed', 'Arial Narrow', sans-serif; font-size: 0.75rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; border: 1px solid #B6C0CA; border-radius: 3px; padding: 2px 8px; color: #3E4A57;";

            const charList = story.characters.length
                ? story.characters.map(c =>
                    `<li><strong>${esc(c.name) || esc(hubT('hub.ce.pv.unnamed', '(unnamed)'))}</strong>${c.role ? ' — ' + esc(c.role) : ''}` +
                    (c.description ? `<br><span style="${muted}">${esc(c.description)}</span>` : '') + '</li>').join('')
                : `<li style="${muted}">${esc(hubT('hub.ce.pv.none', 'None added.'))}</li>`;

            // Everything the teacher wrote is here, so it can be read through
            // once before publishing: who stands at each station, what each
            // role alone knows, and both levels of writing help too.
            const whoIsAt = (s) => (story.characters.find(c => s.characterId && c.id === s.characterId) || {}).name || '';
            const sceneList = story.scenes.length
                ? story.scenes.map((s, i) =>
                    `<li style="margin-bottom: 8px;"><strong>${esc(s.location) || esc(hubT('hub.ce.pv.sceneN', 'Scene {n}').replace('{n}', i + 1))}</strong>` +
                    (whoIsAt(s) ? ` <span style="${muted}">· ${esc(whoIsAt(s))}</span>` : '') +
                    (s.description ? `<br><span style="${muted}">${esc(s.description)}</span>` : '') +
                    (s.narrative ? `<p style="margin: 4px 0 0;">${esc(s.narrative)}</p>` : '') + '</li>').join('')
                : `<li style="${muted}">${esc(hubT('hub.ce.pv.none', 'None added.'))}</li>`;

            const dps = (story.collaboration.decisionPoints || []).filter(d => d.question);
            const dpBlock = dps.length
                ? `<h3 style="${h3}">${esc(hubT('hub.ce.pv.decisions', 'Decision Points'))}</h3><ul>` + dps.map(d =>
                    `<li><strong>${esc(d.question)}</strong> <span style="${muted}">(${esc(hubT('hub.ce.locationN', 'Location {n}').replace('{n}', d.location))})</span>` +
                    (d.options && d.options.filter(Boolean).length
                        ? `<br>${d.options.filter(Boolean).map(esc).join(' · ')}` : '') + '</li>').join('') + '</ul>'
                : '';

            const roleText = (r) => (((story.collaboration.roleInfo || {})[r] || {}).exclusiveInfo || '').trim();
            const roleNames = {
                navigator: hubT('hub.role.navigator', 'Navigator'), narrator: hubT('hub.role.narrator', 'Narrator'),
                recorder: hubT('hub.role.recorder', 'Recorder'), critic: hubT('hub.role.critic', 'Critic')
            };
            const told = Object.keys(roleNames).filter(roleText);
            const roleBlock = told.length
                ? `<h3 style="${h3}">${esc(hubT('hub.ce.s4.roleExclusive', 'Role-Exclusive Information'))}</h3><ul>` + told.map(r =>
                    `<li><strong>${esc(roleNames[r])}</strong> — ${esc(roleText(r))}</li>`).join('') + '</ul>'
                : '';

            const wt = story.writingTask || {};
            // The document's name as the list shows it, not the code it is stored as.
            const typeName = [...(document.getElementById('writing-type')?.options || [])].find(o => o.value === wt.type)?.textContent || wt.type;
            const helpBlock = (title, help) => {
                const text = ((help && help.template) || '').trim(), hints = ((help && help.hints) || '').trim();
                return (text || hints) ? `<p style="margin: 12px 0 4px;"><strong>${esc(title)}</strong></p>` +
                    (text ? `<div style="white-space: pre-line; border-left: 3px solid #B6C0CA; padding-left: 12px;">${esc(text)}</div>` : '') +
                    (hints ? `<p style="${muted} margin: 6px 0 0;">${esc(hints)}</p>` : '') : '';
            };
            const help = wt.scaffolding || {};
            const writingParts = (wt.type || wt.instructions ? `<p>${wt.type ? '<strong>' + esc(typeName) + '</strong><br>' : ''}${esc(wt.instructions)}</p>` : '') +
                helpBlock(hubT('hub.ce.s5.high', 'Full writing help'), help.high) + helpBlock(hubT('hub.ce.s5.low', 'Light writing help'), help.low);
            const writingBlock = writingParts ? `<h3 style="${h3}">${esc(hubT('hub.ce.pv.writing', 'Writing Task'))}</h3>${writingParts}` : '';

            const media = (story.media || []).filter(m => m.url);
            const mediaBlock = media.length
                ? `<h3 style="${h3}">${esc(hubT('hub.ce.s6.arVisual', 'AR Visual Content'))}</h3><ul>` + media.map(m =>
                    `<li><strong>${esc(m.caption || m.url)}</strong> <span style="${muted}">(${esc(hubT('hub.ce.locationN', 'Location {n}').replace('{n}', m.scene))})</span></li>`).join('') + '</ul>'
                : '';

            const vocab = (story.vocabulary || []).filter(v => v.term);
            const vocabBlock = vocab.length
                ? `<h3 style="${h3}">${esc(hubT('hub.ce.pv.vocab', 'Vocabulary'))}</h3><ul>` + vocab.map(v =>
                    `<li><strong>${esc(v.term)}</strong>${v.definition ? ' — ' + esc(v.definition) : ''}</li>`).join('') + '</ul>'
                : '';

            const body =
                `<div style="display: flex; gap: 8px; margin: 0 0 6px;"><span style="${tag}">${esc((typeof scenarioSubjectLabel === 'function' ? scenarioSubjectLabel({ specialization: story.meta.specialization }) : story.meta.specialization)) || '—'}</span><span style="${tag}">Week ${esc(story.meta.week)}</span></div>` +
                `<p style="${muted}">${esc(hubT('hub.ce.englishOnly', 'The story is in English only.'))}</p>` +
                `<h3 style="${h3}">${esc(hubT('hub.ce.pv.characters', 'Characters'))}</h3><ul style="margin: 0; padding-left: 20px; line-height: 1.6;">${charList}</ul>` +
                `<h3 style="${h3}">${esc(hubT('hub.ce.pv.scenes', 'Scenes'))}</h3><ol style="margin: 0; padding-left: 20px; line-height: 1.6;">${sceneList}</ol>` +
                roleBlock + dpBlock + writingBlock + mediaBlock + vocabBlock;

            const wizard = document.getElementById('story-wizard');
            document.getElementById('story-preview-close')?.click();
            const preview = document.createElement('section');
            preview.id = 'story-preview-modal';
            preview.setAttribute('role', 'region');
            preview.setAttribute('aria-label', hubT('hub.ce.pv.aria', 'Story preview'));
            preview.style.cssText = 'max-width: 680px; margin: 0 auto 20px; scroll-margin-top: 80px; overflow-wrap: anywhere;';
            preview.innerHTML =
                '<div style="background: white; border: 1px solid #D0D7DE; border-radius: 8px;">' +
                    '<div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 16px 24px; border-bottom: 1px solid #E1E7ED;">' +
                        `<h2 style="margin: 0; font-size: 1.25rem; font-weight: 700; letter-spacing: -0.01em; color: #121A24;">${esc(story.meta.title) || esc(hubT('hub.ce.pv.untitled', 'Untitled Story'))}</h2>` +
                        '<button type="button" id="story-preview-close" aria-label="' + esc(hubT('hub.ce.pv.close', 'Close preview')) + '" style="background: none; border: 1px solid #B6C0CA; border-radius: 4px; width: 30px; height: 30px; font-size: 1.1rem; cursor: pointer; line-height: 1; color: #3E4A57; flex: 0 0 auto;">×</button>' +
                    '</div>' +
                    '<div style="padding: 18px 24px 24px;">' + body + '</div>' +
                '</div>';

            const closeBtn = preview.querySelector('#story-preview-close');
            wizard.insertBefore(preview, wizard.firstChild);
            const restore = MV.html.focusCard(preview, closeBtn);
            const close = () => {
                document.removeEventListener('keydown', onKey);
                preview.remove();
                restore();
            };
            const onKey = (e) => { if (e.key === 'Escape') close(); };
            closeBtn.addEventListener('click', close);
            document.addEventListener('keydown', onKey);
        }

        function renderStoryDrafts() {
            const list = document.getElementById('story-draft-list');
            const ownerUid = customScenarioOwnerUid();
            list.textContent = '';
            const drafts = ownerUid ? Object.values(safeParseStored('storyDrafts', {})) : [];
            drafts.filter(draft => draft?.ownerUid === ownerUid).forEach(draft => {
                const row = document.createElement('div');
                row.style.cssText = 'display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 10px 0;';
                row.innerHTML = `
                    <div>${mcV2Escape(draft.meta.title || hubT('hub.ce.pv.untitled', 'Untitled Story'))}
                        <div data-i18n="hub.ce.englishOnly">${hubT('hub.ce.englishOnly', 'The story is in English only.')}</div>
                    </div>
                    <button type="button" class="btn btn-outline" data-i18n="hub.ce.openDraft">${hubT('hub.ce.openDraft', 'Open')}</button>`;
                row.querySelector('button').addEventListener('click', () => {
                    if (draft.ownerUid === customScenarioOwnerUid()) fillStoryWizard(draft);
                });
                list.appendChild(row);
            });
            document.getElementById('story-drafts').hidden = !list.children.length;
        }

        function fillStoryWizard(draft) {
            const field = id => document.getElementById(id);
            storyDraftId = draft?.id || null;
            selectedTemplate = draft?.templateId ? TEMPLATE_DEFINITIONS[draft.templateId] : null;
            if (selectedTemplate) {
                applyTemplateToWizard(selectedTemplate);
            } else if (field('template-info-banner')) {
                clearTemplate(false);
            }
            field('story-title').value = draft?.meta.title || '';
            field('story-specialization').value = draft?.meta.specialization || field('story-specialization').options[0].value;
            applyStoryExamples();
            field('story-week').value = draft?.meta.week || 1;

            const rows = (list, items, add, fill) => {
                list.textContent = '';
                items.forEach(item => {
                    add();
                    fill(list.lastElementChild, item);
                });
            };
            rows(field('characters-list'), draft?.characters || [{}], addCharacter, (row, char) => {
                if (char.id) row.dataset.characterId = char.id;
                row.querySelector('.char-name').value = char.name || '';
                row.querySelector('.char-role').value = char.role || '';
                row.querySelector('.char-description').value = char.description || '';
            });
            populateSceneCharacterDropdowns();
            document.querySelectorAll('.scene-card').forEach((card, idx) => {
                const scene = draft?.scenes[idx];
                card.querySelector('.scene-location').value = scene?.location || '';
                card.querySelector('.scene-description').value = scene?.description || '';
                card.querySelector('.scene-narrative').value = scene?.narrative || '';
                card.querySelector('.scene-character').value = scene?.characterId || '';
            });
            const collaboration = draft?.collaboration;
            ['navigator', 'narrator', 'recorder', 'critic'].forEach(role => {
                field(`collab-${role}-info`).value = collaboration?.roleInfo[role].exclusiveInfo || '';
            });
            rows(field('decision-points-list'), collaboration?.decisionPoints || [{}], addDecisionPoint, (row, dp) => {
                row.querySelector('.decision-location').value = dp.location || 1;
                row.querySelector('.decision-question').value = dp.question || '';
                row.querySelector('.decision-options').value = (dp.options || []).join(', ');
            });

            const task = draft?.writingTask;
            field('writing-type').value = task?.type || field('writing-type').options[0].value;
            field('writing-instructions').value = task?.instructions || '';
            ['high', 'low'].forEach(level => {
                field('scaffold-' + level).value = task?.scaffolding[level].template || '';
                field('scaffold-' + level + '-hints').value = task?.scaffolding[level].hints || '';
            });
            window.TemplateBlockEditor?.resync(field('scaffold-high'));

            document.querySelectorAll('.scene-media-list').forEach((list, idx) => {
                const scene = idx + 1;
                rows(list, draft?.media.filter(m => m.scene === scene) || [{}], () => addMediaItem(scene), (row, item) => {
                    row.querySelector('.media-type').value = item.type || 'image';
                    row.querySelector('.media-url').value = item.url || '';
                    row.querySelector('.media-caption').value = item.caption || '';
                });
            });
            rows(field('vocab-list'), draft?.vocabulary || [{}], addVocabItemNew, (row, item) => {
                row.querySelector('.vocab-term').value = item.term || '';
                row.querySelector('.vocab-definition').value = item.definition || '';
                row.querySelector('.vocab-example').value = item.example || '';
            });
            goToStep(1);
            savedStoryState = draft ? storyWizardState() : null;
        }

        // Save story draft
        function saveStoryDraft() {
            const ownerUid = customScenarioOwnerUid();
            if (!ownerUid) {
                mvAlert(hubT('hub.ce.draftSignIn', 'Sign in to save a draft.'));
                return;
            }
            const story = collectStoryData(true);
            const templateId = document.getElementById('template-info-banner')?.dataset.templateId;
            const drafts = safeParseStored('storyDrafts', {});
            drafts[story.id] = { ...story, ownerUid, templateId, savedAt: new Date().toISOString() };
            localStorage.setItem('storyDrafts', JSON.stringify(drafts));
            savedStoryState = storyWizardState();
            renderStoryDrafts();
            mvAlert(hubT('hub.ce.draftSaved', 'Draft saved! You can continue editing later.'));
        }

        // Convert the wizard's story object into the MARS-VET scenario
        // format the student app consumes (same shape as the built-ins in
        // scenarios-data.js). Single conversion shared by JSON export,
        // preview and publish, so what a teacher exports IS what students
        // get. The scenario keeps the draft id across edits and publishes.
        function storyToScenario(story) {
            const subject = window.SubjectsRegistry
                ? SubjectsRegistry.get(story.meta.specialization) : null;

            // The wizard's single global role split is mirrored into every
            // location — the student app reads role-exclusive info per
            // location (content.roleExclusiveInfo).
            const roleExclusiveInfo = {};
            ['navigator', 'narrator', 'recorder', 'critic'].forEach(role => {
                const text = story.collaboration?.roleInfo?.[role]?.exclusiveInfo || '';
                if (text) roleExclusiveInfo[role] = { en: text, el: '' };
            });

            const splitHints = (raw) => String(raw || '').split(',').map(h => h.trim()).filter(Boolean);

            // The wizard's Step 3 ships two scene cards in the markup — a
            // one-station story legitimately leaves the second untouched.
            // Skip scenes with no content at all so the student app doesn't
            // get blank locations.
            const scenes = story.scenes.filter(s =>
                (s.location || '').trim() || (s.description || '').trim() || (s.narrative || '').trim());

            return {
                id: story.id,
                version: '1.0.0',
                sector: subject ? (subject.name.en || story.meta.specialization) : story.meta.specialization,
                specialization: story.meta.specialization,
                week: story.meta.week,
                targetLevel: 'B1-B2',
                estimatedDuration: Math.max(20, scenes.length * 20),
                groupSize: { min: 2, max: 4 },   // teams of two, three or four in every arm
                name: { en: story.meta.title, el: '' },
                description: { en: story.meta.title, el: '' },
                characters: story.characters,
                collaboration: story.collaboration,
                // The wizard's Step-4 quizzes lived ONLY under
                // collaboration.decisionPoints, but every student surface
                // (scene-viewer's decisionSystem.init, app.js completion
                // scoring, the printed paper kit) reads the ROOT field —
                // so students got the hardcoded HVAC fallback quiz instead
                // of the teacher's questions. Emit the root field in the
                // shape normalizeScenarioDecisionPoints consumes (the
                // wizard stores options as plain strings).
                decisionPoints: ((story.collaboration && story.collaboration.decisionPoints) || [])
                    .filter(dp => (dp.question || '').trim())
                    .map((dp, i) => ({
                        id: 'dp' + (i + 1),
                        question: { en: dp.question, el: '' },
                        options: (dp.options || []).filter(Boolean).map((o, j) => ({
                            id: 'opt' + (j + 1),
                            text: { en: o, el: '' }
                        })),
                        location: 'loc_' + (dp.location || 1)
                    })),
                locations: scenes.map((scene, idx) => ({
                    id: `loc_${idx + 1}`,
                    order: idx + 1,
                    name: { en: scene.location, el: '' },
                    characterId: scene.characterId || null,
                    content: {
                        introduction: { en: scene.description, el: '' },
                        scenario: { en: scene.narrative, el: '' },
                        vocabulary: idx === 0 ? story.vocabulary : [],
                        // null, not undefined: Firestore's set() rejects
                        // undefined field values outright, so a story with no
                        // role-exclusive info — the minimal realistic story —
                        // failed to publish at all ("Unsupported field value").
                        // Consumers treat null and missing the same.
                        roleExclusiveInfo: Object.keys(roleExclusiveInfo).length ? roleExclusiveInfo : null
                    },
                    arObjects: story.media.filter(m => m.scene === idx + 1).map(m => ({
                        type: m.type,
                        url: m.url,
                        caption: { en: m.caption, el: '' }
                    })),
                    writingTask: idx === scenes.length - 1 ? {
                        type: story.writingTask.type,
                        instruction: { en: story.writingTask.instructions, el: '' },
                        scaffolding: {
                            high: { template: story.writingTask.scaffolding.high.template, hints: splitHints(story.writingTask.scaffolding.high.hints) },
                            // LOW must never carry a `template`: a
                            // structured fill-in surface at LOW would BE the
                            // HIGH condition, which is the manipulation the
                            // study measures. But the Low Scaffolding textarea
                            // is prose the teacher wrote FOR the LOW condition,
                            // and it was reaching neither Firestore nor the
                            // exported JSON — collected at capture, dropped
                            // here, with nothing on screen saying so. Its lines
                            // become extra hints, the one LOW surface students
                            // actually see (app.js switchScaffoldLevel).
                            low: { hints: [
                                ...splitHints(story.writingTask.scaffolding.low.hints),
                                ...String(story.writingTask.scaffolding.low.template || '')
                                    .split('\n').map(l => l.replace(/^[-*•]\s*/, '').trim()).filter(Boolean)
                            ] }
                        }
                    } : null
                })),
                createdAt: new Date().toISOString()
            };
        }

        // Export story as JSON
        function exportStoryJSON() {
            const story = collectStoryData();
            const scenario = storyToScenario(story);

            const json = JSON.stringify(scenario, null, 2);
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${scenario.id}.json`;
            a.click();
            URL.revokeObjectURL(url);
        }

        // Publish the story to the student app: convert to scenario format
        // and write Firestore customScenarios/{id}. The student app's
        // loadCustomScenarios() overlays the doc at boot — replace-by-id, or
        // append into the subject's bucket (created on demand for registry
        // subjects). With Firestore unavailable we keep the legacy
        // localStorage stash so local demos still round-trip.
        async function publishStory() {
            const story = collectStoryData();

            // Validate required fields
            if (!story.meta.title) {
                mvAlert(hubT('hub.ce.pub.needTitle', 'Please enter a story title before publishing.'));
                goToStep(1);
                return;
            }
            const filledScenes = story.scenes.filter(s =>
                (s.location || '').trim() || (s.description || '').trim() || (s.narrative || '').trim());
            if (!filledScenes.length) {
                mvAlert(hubT('hub.ce.pub.needScene', 'Add at least one scene (Step 3) before publishing.'));
                goToStep(3);
                return;
            }
            // The subject must exist in the registry — otherwise the student
            // app has no picker entry to show the scenario under. The check
            // only asks that the subject be registered first.
            const subject = window.SubjectsRegistry ? SubjectsRegistry.get(story.meta.specialization) : null;
            if (!subject) {
                mvAlert(hubT('hub.ce.pub.needSubject',
                    'Pick a subject from the list (or use "+ Create new subject…" to register yours) before publishing.'));
                goToStep(1);
                return;
            }
            const fullHelp = window.ResearchConfig?.getScaffoldingLevel
                ? String(ResearchConfig.getScaffoldingLevel(story.meta.week)).toUpperCase() === 'HIGH'
                : story.meta.week <= 3;
            if (fullHelp && !story.writingTask.scaffolding.high.template.includes('___')) {
                mvAlert(hubT('hub.ce.pub.needBlank', 'For full writing help, add a template with at least one ___ blank in Step 5.'));
                goToStep(5);
                return;
            }

            const scenario = storyToScenario(story);

            const publishingState = storyWizardState();
            let published = false;
            try {
                if (db) {
                    const pubOwnerUid = customScenarioOwnerUid();
                    const pubDocId = customScenarioDocId(scenario.id);
                    if (!pubOwnerUid || !pubDocId) { throw new Error('You must be signed in to publish a story.'); }
                    const ref = db.collection('customScenarios').doc(pubDocId);
                    const data = {
                        ...scenario,
                        ownerUid: pubOwnerUid,
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                        updatedBy: pubOwnerUid
                    };
                    let confirmedTitle;
                    while (true) {
                        const conflict = await hubWithTimeout(db.runTransaction(async tx => {
                            const existing = await tx.get(ref);
                            if (existing.exists) {
                                const title = getText(existing.data().name);
                                if (title !== story.meta.title && title !== confirmedTitle) return title;
                            }
                            tx.set(ref, data);
                            return null;
                        }), HUB_SAVE_TIMEOUT_MS);
                        if (conflict === null) break;
                        if (!await mvConfirm(hubT('hub.ce.pub.overwrite',
                            'Replace the published story “{title}” with your draft?').replace('{title}', () => conflict))) return;
                        confirmedTitle = conflict;
                    }
                } else {
                    // Local/demo mode — keep the legacy stash.
                    const customScenarios = safeParseStored('customScenarios', []);
                    customScenarios.push({ ...scenario, publishedAt: new Date().toISOString() });
                    localStorage.setItem('customScenarios', JSON.stringify(customScenarios));
                }

                // Overlay into the hub's own SCENARIOS_DATA so the print
                // selector and class screens see it without a reload.
                if (typeof SCENARIOS_DATA !== 'undefined') {
                    if (!SCENARIOS_DATA[scenario.specialization] && subject) {
                        SCENARIOS_DATA[scenario.specialization] = { name: subject.name.en, scenarios: [] };
                    }
                    const bucket = SCENARIOS_DATA[scenario.specialization];
                    if (bucket && Array.isArray(bucket.scenarios)) {
                        const idx = bucket.scenarios.findIndex(s => s.id === scenario.id);
                        if (idx === -1) bucket.scenarios.push(scenario);
                        else bucket.scenarios[idx] = scenario;
                    }
                    populateScenarioDropdown();
                    if (typeof populateCardsScenarioDropdown === 'function') populateCardsScenarioDropdown();
                    if (typeof populateEditScenarioSelect === 'function') populateEditScenarioSelect();
                }

                savedStoryState = publishingState;
                if (!db) {
                    mvAlert(hubT('hub.ce.pub.doneLocal', 'Story saved locally (cloud not configured) — it will not reach student devices.'));
                    return;
                }
                published = true;
            } catch (err) {
                console.error('[publishStory] failed:', err);
                mvAlert(err?.message === 'timeout' ? hubT('hub.pp.saveFail', 'Save failed — check your connection.')
                    : hubT('hub.ce.pub.fail', 'Publishing failed: ') + (err && err.message));
            }
            // Published whatever the teacher answers, so nothing waits for the answer.
            if (published) offerStoryScene(scenario.id);
        }

        /** The story is out: who gets it, and its scene as the next step, now or later. */
        async function offerStoryScene(scenarioId) {
            const build = await mvConfirm(
                hubT('hub.ce.pub.done', 'Students get it when they join a lesson in a class that teaches the subject. Next comes its scene, the picture they explore.'),
                { title: hubT('hub.ce.pub.doneTitle', 'Story published'),
                  okText: hubT('hub.subj.next.sceneBtn', 'Build its scene'),
                  cancelText: hubT('hub.ce.pub.later', 'Later') });
            if (build) openSceneBuilderFor(scenarioId);
        }

        // Initialize step 1 as active on load
        document.addEventListener('DOMContentLoaded', () => {
            updateNavButtons();
            initAutoExpandTextareas();
        });

        // ==========================================
        // AUTO-EXPAND TEXTAREAS
        // ==========================================
        function autoExpandTextarea(textarea) {
            // Reset height to auto to get the correct scrollHeight
            textarea.style.height = 'auto';
            const scrollHeight = textarea.scrollHeight;
            const minHeight = 60;
            const maxHeight = 500;

            // Calculate new height, clamped between min and max
            const newHeight = Math.min(Math.max(scrollHeight, minHeight), maxHeight);
            textarea.style.height = newHeight + 'px';

            // If content exceeds max height, allow scrolling (CSS handles the scrolling with overflow-y: auto)
            // Add visual indicator when scrollable
            if (scrollHeight > maxHeight) {
                textarea.style.borderBottomWidth = '3px';
                textarea.title = hubT('hub.ce.scrollMore', 'Scroll to see more content');
            } else {
                textarea.style.borderBottomWidth = '1px';
                textarea.title = '';
            }
        }

        function initAutoExpandTextareas() {
            // Apply auto-expand to all textareas with the class
            document.querySelectorAll('.auto-expand-textarea').forEach(textarea => {
                // Initial expansion
                autoExpandTextarea(textarea);
                // Expand on input
                textarea.addEventListener('input', () => autoExpandTextarea(textarea));
            });
        }
        // (Dynamically created textareas use inline oninput handlers; there
        // is no re-initialiser.)
