// Part of paper-survey.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        // Register the service worker. sw.js precaches '/paper-survey.html'
        // and '/components/paper-micro-survey.js' deliberately, so the kiosk page is
        // meant to work with the classroom wifi down. Nothing on it ever
        // registered the worker: js/offline-manager.js is the only registrar in
        // the tree, and it is loaded by index.html, scene-viewer.html,
        // research-questionnaire.html and student-progress.html — not here. The
        // worker takes scope '/', so a device that has opened one of those pages
        // is covered by accident; a dedicated kiosk tablet that only ever opens
        // the kiosk page never installs it, and those two precache entries can never
        // help the surface they were added for.
        //
        // Registered inline rather than by loading offline-manager.js, which
        // self-boots an offline BANNER whose copy comes from LoginI18n — a
        // different i18n system from the kiosk page's own data-en/data-el toggle,
        // reading a different persisted language key. That would put a banner
        // in one language on a page rendered in the other, on a student
        // surface. The kiosk needs the worker, not the chrome.
        if ('serviceWorker' in navigator) {
            window.addEventListener('load', function () {
                navigator.serviceWorker.register('/sw.js', { scope: '/' })
                    .catch(function () { /* offline support is best-effort */ });
            });
        }

        // Firebase: same init pattern as the other pages. The
        // paper_micro_surveys rule takes schema-checked creates from any
        // signed-in caller, so the kiosk signs in anonymously (js/kiosk-auth.js).
        let dbReady = false;
        try {
            if (window.IS_FIREBASE_CONFIGURED) {
                MV.fb.ensure({ appCheck: true, onMissingConfig: 'throw' });
                // Sign in now (anonymously, unless the device holds an
                // account), so the user is there by the first save.
                window.MARSVET_ensureKioskAuth && window.MARSVET_ensureKioskAuth();
                dbReady = true;
            }
        } catch (e) { console.warn('[paper-survey] firebase init failed:', e); }
        if (!dbReady) document.getElementById('offline-warn').style.display = 'block';

        let statusMessage = '';
        function updateStatus(message = statusMessage) {
            statusMessage = message;
            const n = window.PaperMicroSurvey.getResponses().filter(r => r && r._synced === false &&
                !(typeof pmsHeld === 'function' && pmsHeld(r))).length;
            const pending = document.documentElement.lang === 'el'
                ? (n === 1 ? '1 απάντηση σε αναμονή για αποστολή' : `${n} απαντήσεις σε αναμονή για αποστολή`)
                : (n === 1 ? '1 answer waiting to upload' : `${n} answers waiting to upload`);
            document.getElementById('status').textContent = [message, n ? pending : ''].filter(Boolean).join(' · ');
        }
        window.PaperMicroSurvey.onSynced = updateStatus;
        if (dbReady) window.PaperMicroSurvey.flushUnsynced().catch(() => {});

        // ── EL/EN toggle (shares marsvet_language with the rest of the app;
        //    the survey component reads the same key). ──
        function applyLang(lang) {
            document.documentElement.lang = lang;
            updateStatus();
            document.querySelectorAll('[data-en]').forEach(el => {
                const t = el.getAttribute('data-' + lang);
                if (t) el.textContent = t;
            });
            // Placeholders too — the class-code example stayed Greek in English.
            document.querySelectorAll('[data-en-placeholder]').forEach(el => {
                const p = el.getAttribute('data-' + lang + '-placeholder');
                if (p) el.placeholder = p;
            });
            // The «ΕΛ | EN» switch of every student page (js/lang-switch.js):
        // both options shown, the one in use marked. The kiosk page once showed
        // the language you would switch TO while the student app showed the
        // current one; a single two-letter code read either way.
        if (window.MarsvetLangSwitch) window.MarsvetLangSwitch.paint(lang);
            document.title = lang === 'el'
                ? 'MARS-VET — Έρευνα σταθμού (έντυπη συνθήκη)'
                : 'MARS-VET — Station survey (paper condition)';
            // The class, week and station on the page, and how many questions
            // the class is asked, follow the language.
            if (window.MARSVET_PaperKioskSetup) window.MARSVET_PaperKioskSetup.repaint();
        }
        function toggleLang(target) {
            const now = localStorage.getItem('marsvet_language') || 'el';
            // The option already in use changes nothing.
            if ((target === 'en' || target === 'el') && target === now) return;
            const next = (target === 'en' || target === 'el') ? target : (now === 'el' ? 'en' : 'el');
            localStorage.setItem('marsvet_language', next);
            applyLang(next);
            // The survey modal caches its strings at construction — rebuild it.
            const m = document.getElementById('paper-micro-survey-modal');
            if (m) m.remove();
            window.PaperMicroSurvey.lang = next;
            window.PaperMicroSurvey.createModalElement();
        }
        applyLang(localStorage.getItem('marsvet_language') || 'el');

        // ── Where the answers go ───────────────────────────────────────────
        // An answer with no owning teacher is admin-only and reaches no
        // class: the paper arm's rows would then join no teacher's roster. So
        // the page says whose class the answers reach, and does not start a
        // survey without one. The note follows the hub in another tab, which
        // writes the owner marker on sign-in and removes it on log-out.
        //
        // On the phone of a student who declined or withdrew it says that
        // instead ('refused') and starts nothing; the teacher's device stays
        // open to every student (pmsConsentWithdrawn in the component).
        function showOwner() {
            let src = (typeof pmsOwnerSource === 'function') ? pmsOwnerSource() : null;
            if (src && typeof pmsConsentWithdrawn === 'function' && pmsConsentWithdrawn()) src = 'refused';
            ['hub', 'link', 'none', 'refused'].forEach(function (k) {
                const el = document.getElementById('owner-' + k);
                if (el) el.style.display = ((src || 'none') === k) ? 'block' : 'none';
            });
            return src;
        }
        showOwner();
        window.addEventListener('storage', function (e) {
            if (!e || e.key === null || e.key === 'marsvet-classes-owner-uid' || e.key === 'marsvet-active-class-session' ||
                e.key === 'marsvet_guest_mode' || e.key === 'marsvet_research_consent') showOwner();
            // The class list follows the hub too (js/paper-classes.js).
            if (window.MARSVET_PaperClasses && MARSVET_PaperClasses.concerns(e)) window.MARSVET_PaperKioskSetup.refreshClass();
        });

        // ── Teacher setup survives a reload ────────────────────────────────
        // Moved to js/paper-kiosk-setup.js, loaded at the top of the page
        // BEFORE the Firebase tags: the form is typeable while
        // they hang, and with the saver down here everything the teacher
        // typed during a stall was discarded by the watchdog's retry.

        let savedCount = 0;
        function startSurvey() {
            const name = document.getElementById('student-name').value.trim();
            const statusEl = document.getElementById('status');
            const owner = showOwner();
            if (owner === 'refused') {
                statusEl.style.color = '#B3261E';
                updateStatus(window.PaperMicroSurvey.t('withdrawn'));
                return;
            }
            if (!name) {
                statusEl.style.color = '#B3261E';
                updateStatus(document.documentElement.lang === 'el'
                    ? 'Γράψε πρώτα το όνομα ή τον αριθμό σου.' : 'Enter your name or number first.');
                return;
            }
            // The class is NOT optional, whatever the old label said.
            // resolveFreeTextStudentId folds class + name, so the same child
            // entered with and without a class gets two different research
            // codes and their station rows split across two participants.
            // It is also half of the stationId, so a blank one filed every
            // class into a shared `paper_class_W*_S*` bucket.
            const rawCls = document.getElementById('class-name').value.trim();
            if (!rawCls) {
                statusEl.style.color = '#B3261E';
                updateStatus(document.documentElement.lang === 'el'
                    ? 'Συμπλήρωσε πρώτα την τάξη — είναι μέρος του ερευνητικού κωδικού.'
                    : 'Enter the class first — it is part of the research code.');
                document.getElementById('class-name').focus();
                return;
            }
            // Typed where the device's teacher has no paper class to choose: a
            // class of theirs that uses the app has no station survey.
            const arm = window.MARSVET_PaperClasses ? MARSVET_PaperClasses.armOf(rawCls) : '';
            if (arm.startsWith('AR_')) {
                statusEl.style.color = '#B3261E';
                updateStatus(document.documentElement.lang === 'el'
                    ? `Η τάξη ${rawCls} χρησιμοποιεί την εφαρμογή. Αυτή η έρευνα είναι για τάξεις με έντυπο υλικό.`
                    : `Class ${rawCls} uses the app. The survey is for paper classes.`);
                document.getElementById('class-name').focus();
                return;
            }
            // A refusal left on the teacher's device closes the page to nobody
            // but the student who gave it.
            if (window.MARSVET_PaperClasses && pmsRefusalOnDevice() && MARSVET_PaperClasses.isAppStudent(rawCls, name)) {
                statusEl.style.color = '#B3261E';
                updateStatus(window.PaperMicroSurvey.t('withdrawn'));
                return;
            }
            if (!owner) {
                statusEl.style.color = '#B3261E';
                updateStatus(document.documentElement.lang === 'el'
                    ? 'Δεν έχει συνδεθεί εκπαιδευτικός σε αυτή τη συσκευή. Συνδεθείτε πρώτα στον χώρο εκπαιδευτικού (Teacher Hub).'
                    : 'No teacher is signed in on this device. Sign in to the Teacher Hub first.');
                return;
            }
            updateStatus('');
            const cls = (rawCls || 'class')
                .replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40);
            const week = document.getElementById('week-select').value;
            const station = document.getElementById('station-select').value;
            const stationId = `paper_${cls}_W${week}_S${station}`;
            // The setup that produced the stationId, kept.
            window.MARSVET_PaperKioskSetup && window.MARSVET_PaperKioskSetup.save();
            // Pseudonymise for the research record, like the app does. The
            // typed name is folded into an opaque local key first so a
            // shared kiosk never keeps a plain name -> S### roster on device.
            //
            // The kiosk page must not fold the NAME ALONE while
            // research-questionnaire.html folds `class + '::' + name`. Two
            // raw ids, two opaque keys, two different S### for one person: a
            // paper student's micro-survey rows and their T1/T2/T3 rows would
            // not join to each other. resolveFreeTextStudentId is the single
            // canonical derivation both pages share, and it adopts
            // whichever code either page had already given the student.
            const studentId = (window.PseudonymisedIds && PseudonymisedIds.resolveFreeTextStudentId)
                ? PseudonymisedIds.resolveFreeTextStudentId(rawCls, name)
                // Module missing entirely — never fall back to the raw name.
                : '';
            const setup = window.MARSVET_PaperKioskSetup;
            window.PaperMicroSurvey.show(stationId, { studentId, twoQuestions: !!(setup && setup.asksTwo && setup.asksTwo()) });
        }

        window.addEventListener('paper-micro-survey-complete', () => {
            savedCount++;
            const statusEl = document.getElementById('status');
            statusEl.style.color = '#1F7A4D';
            updateStatus((document.documentElement.lang === 'el'
                ? '✓ Αποθηκεύτηκε — έτοιμο για τον επόμενο μαθητή '
                : '✓ Saved — ready for the next student ') + `(${savedCount})`);
            const nameEl = document.getElementById('student-name');
            nameEl.value = '';
            nameEl.focus();
        });

        // The student closed the survey instead of answering it.
        //
        // Neutral, not an error: declining is allowed, and so is a teacher
        // backing out to fix the week. What it must NOT do is touch
        // savedCount or say anything resembling "saved" — the response does
        // not exist.
        //
        // The name box is cleared for the same reason the success handler
        // clears it: a name left sitting there belongs to someone who did
        // not answer, and the next student to pick up the device would
        // submit under it.
        window.addEventListener('paper-micro-survey-dismissed', () => {
            const statusEl = document.getElementById('status');
            statusEl.style.color = '#5B6573';
            updateStatus(document.documentElement.lang === 'el'
                ? 'Κλείσιμο χωρίς απάντηση — δεν αποθηκεύτηκε τίποτα.'
                : 'Closed without answering — nothing was saved.');
            const nameEl = document.getElementById('student-name');
            nameEl.value = '';
            nameEl.focus();
        });
