// Part of hub.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
    // safeParseStored, the guarded read of a JSON value in localStorage, is
    // MV.json.parseStored in js/shared/mv-core.js.

        // Authentication check - runs before page renders
        (function() {
            // Show loading state
            document.documentElement.style.visibility = 'hidden';

            // The sign-in SDK is served from a CDN, so a school firewall, a
            // content blocker or a dropped connection can leave the global
            // absent. Reading `.apps` off it then threw right here — and
            // because the gate hides the document on its first line and only
            // the not-configured branch below ever restored it, the throw left
            // the console permanently invisible: a blank page, no message, no
            // content. The second init in hub.html (TEACHER CONTROLS) already
            // probes for the SDK; the gate's init, which runs first, did not.
            // Probe the SDK SURFACES the gate calls, not just the
            // namespace. app-compat, auth-compat and firestore-compat are
            // three separate CDN scripts: when app-compat lands and one of the
            // other two does not (a firewall rule, a blocked request, an
            // app-compat answered from cache while the rest 503), `firebase`
            // and `firebase.apps` both exist, so the old probe passed and
            // `firebase.auth()` below threw — outside any try, after the first
            // line of the gate's IIFE hid the document. That is the same blank page,
            // no message, no content the probe was added to prevent, reached
            // through a partial load instead of a missing one.
            const SDK_READY = (typeof firebase !== 'undefined' && !!firebase && !!firebase.apps
                && typeof firebase.auth === 'function'
                && typeof firebase.firestore === 'function');

            if (window.IS_FIREBASE_CONFIGURED && SDK_READY) {
                const fb = MV.fb.ensure({ appCheck: true, onMissingConfig: 'throw' });
                const auth = fb.auth;
                const db = fb.db;

                // The page stays hidden until the sign-in state and the
                // teachers doc have both answered, and a network that holds a
                // connection instead of refusing it (a captive portal, a
                // proxy) can keep either waiting: the SDK gives a sign-in
                // request 30 to 60 seconds, and on phones and Safari it first
                // waits for a Google script with no limit at all; Firestore
                // gives the read up after 10 (a cached copy answers then, or
                // the read fails, below). Until then the teacher had a blank
                // page. The limit is the one of js/boot-watchdog.js, whose
                // panel speaks when the scripts before the gate are held.
                const GATE_ANSWER_WAIT_MS = 9000;
                setTimeout(() => {
                    // Shown already, or on the way to the login page: answered.
                    if (window.hubLeaving || document.documentElement.style.visibility !== 'hidden') return;
                    showHubStillWaiting();
                }, GATE_ANSWER_WAIT_MS);

                // Mirrors hubWithTimeout/HUB_SAVE_TIMEOUT_MS in the TEACHER
                // CONTROLS script below, which the gate cannot rely on being
                // parsed by the time the auth callback runs. An offline
                // Firestore write never settles, and everything after the
                // gate's two migration writes gates the page: the condition-
                // picker latch, MARSVET_TEACHER_SCOPE, the admin verdict and
                // post-auth session recovery. On timeout the wrapper RESOLVES with a
                // warning rather than rejecting — the write stays queued in
                // the SDK. The classes migration re-runs on the next sign-in
                // (its per-teacher doc is still absent); the pin migration
                // does NOT, because its result is merged into localStorage
                // below and the legacy read is gated on an empty local map.
                // The cloud copy of those pins no longer waits on the queued
                // write flushing, though: the pin listener the gate attaches
                // gives back every pin here the cloud has no record of
                // (applyPinRecord). A rejection still propagates to the
                // caller unchanged.
                const GATE_WRITE_TIMEOUT_MS = 10000;
                function gateWriteWithTimeout(promise, what) {
                    let timer;
                    return Promise.race([
                        promise.finally(() => clearTimeout(timer)),
                        new Promise((resolve) => {
                            timer = setTimeout(() => {
                                console.warn('[hub] ' + what + ' did not settle within '
                                    + GATE_WRITE_TIMEOUT_MS + 'ms — continuing without it');
                                resolve();
                            }, GATE_WRITE_TIMEOUT_MS);
                        })
                    ]);
                }

                // The teacher level of the multi-level research export.
                // analysis_main.teacher_id translates the owning teacher's uid
                // through the pseudonym map, and nothing ever put a teacher in
                // it, so the column was empty on every row. At a confirmed
                // teacher's start, PseudonymisedIds.ensureTeacherId takes the
                // TCH# stamped on the teacher's own doc, or reserves the first
                // free one centrally, and records it locally (assignTeacherId);
                // the number is then stamped on teachers/{uid} as
                // pseudonymousTeacherId, so every device of the teacher — and
                // an admin's export of the teacher's rows — reads the same id.
                // Fire-and-forget: nothing on the page waits on it, and a
                // failure leaves the column empty rather than wrong.
                function gateEnsureTeacherPseudonym(uid, teacherData) {
                    const stamped = teacherData && teacherData.pseudonymousTeacherId;
                    const run = () => {
                        const P = window.PseudonymisedIds;
                        if (!P || typeof P.ensureTeacherId !== 'function') {
                            console.warn('[hub] pseudonymised-ids.js not loaded — no teacher pseudonym on the current visit');
                            return;
                        }
                        Promise.resolve(P.ensureTeacherId(uid, stamped)).then((tch) => {
                            if (!tch) return null;
                            if (window.MARSVET_TEACHER_SCOPE && window.MARSVET_TEACHER_SCOPE.uid === uid) {
                                window.MARSVET_TEACHER_SCOPE.pseudonymousTeacherId = tch;
                            }
                            if (stamped === tch) return null;
                            return gateWriteWithTimeout(
                                db.collection('teachers').doc(uid).set({ pseudonymousTeacherId: tch }, { merge: true }),
                                'teacher pseudonym stamp');
                        }).catch((err) => console.warn('[hub] teacher pseudonym not stamped:', err));
                        // The school level: a school on the profile whose SCH#
                        // could not be reserved when it was saved (offline)
                        // gets its number now. A stamped one is left alone.
                        const school = teacherData && typeof teacherData.school === 'string' ? teacherData.school : '';
                        const schStamped = teacherData && teacherData.pseudonymousSchoolId;
                        if (school && !/^SCH\d+$/.test(String(schStamped || '')) && typeof P.ensureSchoolId === 'function') {
                            Promise.resolve(P.ensureSchoolId(school)).then((sch) => {
                                if (!sch) return null;
                                if (window.currentTeacher && window.currentTeacher.uid === uid) {
                                    window.currentTeacher.pseudonymousSchoolId = sch;
                                }
                                return gateWriteWithTimeout(
                                    db.collection('teachers').doc(uid).set({ pseudonymousSchoolId: sch }, { merge: true }),
                                    'school pseudonym stamp');
                            }).catch((err) => console.warn('[hub] school pseudonym not stamped:', err));
                        }
                    };
                    // The module loads at the foot of the page; the auth
                    // callback can land while the parser is still above it.
                    if (window.PseudonymisedIds || document.readyState !== 'loading') run();
                    else document.addEventListener('DOMContentLoaded', run, { once: true });
                }

                auth.onAuthStateChanged(async (user) => {
                    if (!user) {
                        // replace(), not href.
                        //
                        // The redirect is a GATE, not a navigation. href pushes a
                        // history entry, so the teacher who was bounced here
                        // pressed Back, landed on hub.html, was bounced again,
                        // pressed Back… Every press added another entry to the
                        // stack it was trying to escape. On a phone, Back is
                        // the system gesture, so the trap is the default way
                        // out of the page.
                        //
                        // replace() overwrites the hub's entry instead, so Back
                        // goes wherever they were BEFORE the hub — which is the
                        // only place they can usefully return to while signed
                        // out.
                        window.hubLeaving = true;
                        window.location.replace('teacher-login.html');
                        return;
                    }

                    // Check if user is an activated teacher.
                    //
                    // The teachers-doc read has its own try, apart from the
                    // rest of the gate (whose catch redirects to the login
                    // page). An activated teacher opening the hub on flaky
                    // school Wi-Fi — analytics/firebase-service.js asks for
                    // IndexedDB persistence but may lose the ordering race
                    // (see its script tag), so the read can simply reject
                    // when offline — must not be ejected to login and told to
                    // re-activate an account that is already activated, mid-
                    // lesson, when they most need the orchestration view.
                    // onAuthStateChanged does not re-fire, so only a manual
                    // reload would recover.
                    //
                    // Every sibling gate fails OPEN on the identical read:
                    // analytics/teacher-dashboard.html reveals in its catch,
                    // index.html's student gate has a fail-open budget, and
                    // teacher-login treats a failed read as data={}.
                    //
                    // Failing open is safe because firestore.rules is the real
                    // boundary: every teacher-scoped read and write is gated
                    // server-side, so a revealed page whose user is not a
                    // teacher can do nothing. The cost of the other direction
                    // — locking out a real teacher during a lesson — is much
                    // higher.
                    let doc = null;
                    let readFailed = false;
                    try {
                        doc = await db.collection('teachers').doc(user.uid).get();
                    } catch (readError) {
                        console.warn('[hub] teachers doc read failed — revealing the page ' +
                            'rather than ejecting a signed-in teacher:', readError);
                        readFailed = true;
                    }

                    // The class→arm pins follow teacherConditions/{uid}
                    // class by class, by ONE rule: the sign-in hydration
                    // below applies it once, and the live listener
                    // (watchConditionPins) on every change of the doc. The
                    // listener is attached after the hydration, and on the
                    // degraded reveal too, which has none, so both are
                    // defined here, ahead of either. A hub tab left open used
                    // to keep the map it had at sign-in until it reloaded, so
                    // an arm cleared or changed on the teacher's other
                    // browser never reached it: its Teams paint
                    // (mcReconcileClassCondition) kept restamping the class's
                    // teams with the old arm, and its next pin save merged
                    // that map back over the cloud for every browser. Saves
                    // now write only the classes they change
                    // (saveConditionAssignments), so nothing but the rule
                    // carries a pin from one browser to another.
                    //
                    // `pins` is the local map (changed in place), `doc`
                    // the doc's data (null: no doc), `watched` the
                    // listener's note of the classes it has seen the cloud
                    // assign. Per class, and with no clock compared: a pin's
                    // assignedAt and a clear's time come from the clocks of
                    // the browsers that wrote them, which need not agree.
                    //   - The cloud records it CLEARED (cleared.<class>: a
                    //     clear, a rename away or a class delete on any
                    //     browser): the pin here goes, however late its
                    //     assignedAt. Read as "kept if set after the clear",
                    //     a tablet whose clock ran ahead of the laptop's kept
                    //     a pin the laptop cleared a few seconds after it was
                    //     set, and gave it back, so the clear came undone on
                    //     every browser, the clearing one included. A pin set
                    //     here after the clear is not lost to the rule: until its
                    //     write lands, the tab's snapshots carry it (a queued
                    //     write is applied over what the server holds), and
                    //     landing, it deletes the clear record. Only a write
                    //     that died with its tab (the hub's persistence is
                    //     not guaranteed) leaves such a pin behind, and it
                    //     goes, on every browser alike.
                    //   - The cloud assigns it, with no clear record: that pin
                    //     is taken. An arm set or changed on another browser,
                    //     or the local browser's own write echoed back. It wins over
                    //     the pin held here whatever their assignedAt say: the
                    //     cloud is what every other browser follows.
                    //   - The cloud has no record of it at all: a pin set here
                    //     that never reached the cloud (offline, its write lost
                    //     with the tab). Kept. Except one the listener saw the
                    //     cloud assign: gone with no clear record, it was
                    //     removed outside the hub (px-reset, an older hub's
                    //     clear), and it goes here too.
                    // Only an assignment of its class removes a clear record
                    // (saveConditionAssignments). A pin beside one was written
                    // by something that had not seen the clear (a give-back
                    // crossing it; the first-run migration below skips
                    // cleared classes), so the class reads as cleared.
                    // Returns the classes whose pin here changed, and the
                    // pins kept here that the cloud has no record of, which
                    // the listener gives back.
                    const applyPinRecord = (pins, doc, watched) => {
                        const when = (p) => String((p && p.assignedAt) || '');
                        // Field by field: Firestore hands map keys back in
                        // its own order, so comparing JSON would read every
                        // echo of the local browser's own write as a change.
                        const same = (a, b) => !!a && !!b && a.condition === b.condition
                            && when(a) === when(b) && (a.assignedBy || '') === (b.assignedBy || '');
                        const assigned = (doc && doc.assignments) || {};
                        const cleared = (doc && doc.cleared) || {};
                        const changed = [];
                        const giveBack = {};
                        new Set([...Object.keys(pins), ...Object.keys(assigned), ...Object.keys(cleared)])
                            .forEach((cls) => {
                                const isCleared = typeof cleared[cls] === 'string';
                                let cloud = assigned[cls];
                                if (isCleared || !cloud || typeof cloud !== 'object' || !cloud.condition) cloud = null;
                                const here = pins[cls];
                                if (cloud) {
                                    if (watched) watched[cls] = true;
                                    if (!same(here, cloud)) { pins[cls] = cloud; changed.push(cls); }
                                } else if (here && (isCleared || !!(watched && watched[cls]))) {
                                    delete pins[cls]; changed.push(cls);
                                } else if (here) {
                                    giveBack[cls] = here;
                                }
                            });
                        return { changed, giveBack };
                    };
                    // Live, while the hub is open: every change of the doc,
                    // by the rule above. A clear or a change made on another
                    // browser reaches the open tab within seconds; the class list
                    // and Settings repaint, and the next Teams paint
                    // reconciles the class's teams from the corrected pin.
                    // Only the server's copy is applied, never one the local
                    // browser's cache answers with (offline, or first, ahead
                    // of the server's): the cache can be older than the pins
                    // here (a session whose persistence was off updated the
                    // cloud and localStorage but not the cache), and taken
                    // over them it had the next Teams paint restamp the
                    // class's teams with the old arm. The tab's own unsynced
                    // writes are in localStorage already.
                    // includeMetadataChanges, so the server's word on a cached
                    // first snapshot arrives even when it changes nothing. A
                    // pin kept here that the cloud has no record of is given
                    // back, for that class only, once per pin, so a refused
                    // write cannot loop. Cost: one document read when attached
                    // and one per change of the doc; metadata-only events cost
                    // none. handleLogout unsubscribes it.
                    const watchConditionPins = () => {
                        try {
                            if (typeof window.__mcConditionsUnsub === 'function') {
                                try { window.__mcConditionsUnsub(); } catch (_) {}
                            }
                            window.__mcConditionsUnsub = null;
                            // Attached after the sign-in hydration: a class in
                            // a research arm turns research mode on
                            // (see the research-mode comment), and so does a pin that arrives later.
                            if (typeof window.mcResearchModeForArmedClasses === 'function') {
                                try { window.mcResearchModeForArmedClasses(); } catch (_) {}
                            }
                            const ref = db.collection('teacherConditions').doc(user.uid);
                            const watched = {};
                            const givenBack = {};
                            window.__mcConditionsUnsub = ref.onSnapshot({ includeMetadataChanges: true }, (snap) => {
                                if (snap.metadata && snap.metadata.fromCache) return;
                                let pins;
                                try {
                                    // Only while the cached classes are the
                                    // signed-in teacher's. A logout, in the
                                    // same tab or another, sweeps the pins with
                                    // the owner marker, and a snapshot after it
                                    // must not put them back for the next person
                                    // to sign in on the same browser.
                                    if (localStorage.getItem('marsvet-classes-owner-uid') !== user.uid) return;
                                    pins = JSON.parse(localStorage.getItem('marsvet-condition-assignments') || '{}') || {};
                                } catch (_) { return; }
                                const r = applyPinRecord(pins, snap.exists ? (snap.data() || {}) : null, watched);
                                if (r.changed.length) {
                                    try {
                                        localStorage.setItem('marsvet-condition-assignments', JSON.stringify(pins));
                                    } catch (_) { return; }
                                    if (typeof mcRenderClassList === 'function') {
                                        try { mcRenderClassList(); } catch (_) {}
                                    }
                                    // Settings shows the selected class's pin
                                    // only. Repainted for another class it
                                    // would just lose what the teacher is
                                    // typing there.
                                    const sel = (window.AppState && typeof window.AppState.getSelectedClassName === 'function')
                                        ? window.AppState.getSelectedClassName() : null;
                                    if (r.changed.indexOf(sel) !== -1) {
                                        if (typeof window.mcRefreshClassStories === 'function') window.mcRefreshClassStories();
                                        if (typeof mcRenderSettingsSubtab === 'function') {
                                            try { mcRenderSettingsSubtab(); } catch (_) {}
                                        }
                                        // So does the Teams panel: its picker is
                                        // locked to the pin, and once the pin is
                                        // gone createTeams takes the picker's
                                        // value, so a picker still locked to a
                                        // cleared arm minted the next teams into
                                        // it. Redrawn only: restamping the
                                        // class's teams is the next Teams paint's
                                        // (mcReconcileClassCondition).
                                        // The teacher may be typing in it: carry a
                                        // number typed into "Teams" (and its focus)
                                        // across, as the Teams hydration redraw does.
                                        if (window.TeamManagerUI && typeof window.TeamManagerUI.renderTeacherPanel === 'function'
                                            && typeof mcActiveSubtab !== 'undefined' && mcActiveSubtab === 'teams') {
                                            try {
                                                const typedEl = document.getElementById('tm-team-count');
                                                const typed = typedEl ? typedEl.value : null;
                                                const hadFocus = !!typedEl && document.activeElement === typedEl;
                                                window.TeamManagerUI.renderTeacherPanel('mc-teams-container', sel);
                                                const countEl = document.getElementById('tm-team-count');
                                                if (countEl && typed !== null) {
                                                    countEl.value = typed;
                                                    if (hadFocus) countEl.focus();
                                                }
                                            } catch (_) {}
                                        }
                                    }
                                    if (typeof window.mcResearchModeForArmedClasses === 'function') {
                                        try { window.mcResearchModeForArmedClasses(); } catch (_) {}
                                    }
                                }
                                const back = Object.keys(r.giveBack)
                                    .filter((cls) => givenBack[cls] !== JSON.stringify(r.giveBack[cls]));
                                if (!back.length) return;
                                try {
                                    // The pins alone, removing no clear record:
                                    // one that lands between the snapshot and
                                    // the write is a clear made on another
                                    // browser, and it still wins, here too.
                                    const assignments = {};
                                    back.forEach((cls) => {
                                        givenBack[cls] = JSON.stringify(r.giveBack[cls]);
                                        assignments[cls] = r.giveBack[cls];
                                    });
                                    ref.set({
                                        assignments, ownerUid: user.uid,
                                        updatedAt: new Date().toISOString(),
                                        updatedBy: user.email || 'unknown'
                                    }, { merge: true })
                                        .catch((err) => console.warn('[hub] Giving back class-condition pin(s) failed:', err));
                                } catch (e) {
                                    console.warn('[hub] Giving back class-condition pin(s) failed:', e);
                                }
                            }, (err) => console.warn('[hub] Condition-pin listener stopped:', err));
                        } catch (e) {
                            console.warn('[hub] Condition-pin listener not attached:', e);
                        }
                    };

                    try {
                        if (!readFailed && (!doc.exists || doc.data().activated !== true)) {
                            // Not an activated teacher - redirect to login for PIN
                            // The same gate, one condition later; see the
                            // note on the signed-out branch above.
                            window.hubLeaving = true;
                            window.location.replace('teacher-login.html');
                            return;
                        }
                        if (readFailed) {
                            // Run the shared-browser owner guard on the degraded
                            // path too. The sweep below drops the
                            // previous teacher's cached classes, selected class
                            // and class→arm pins when the cache is claimed by a
                            // different uid — but it sits after the early
                            // return, so on a staff-room browser a teacher who
                            // signed in while Firestore was unreachable was
                            // shown teacher A's classes and rosters (their
                            // students' real names), opened on A's selected
                            // class, with A's pins restamping B's same-named
                            // classes on the next Teams paint. The guard needs
                            // no Firestore — only user.uid and localStorage,
                            // both known here — so the degraded reveal is
                            // exactly as clean as the normal one.
                            try {
                                const cachedOwner = localStorage.getItem('marsvet-classes-owner-uid');
                                const unclaimed = !cachedOwner && localStorage.getItem('marsvet-classes');
                                if ((cachedOwner && cachedOwner !== user.uid) || (unclaimed && unclaimed !== '[]')) {
                                    console.warn('[hub] cached classes have no matching owner — dropping them (degraded reveal)');
                                    localStorage.removeItem('marsvet-classes');
                                    localStorage.removeItem('marsvet-selected-class');
                                    localStorage.removeItem('marsvet-condition-assignments');
                                    // And the previous teacher's admin verdict:
                                    // the setItem that would have corrected it
                                    // is below the early return, so a stale '1' kept
                                    // advertising the admin-only Clear Data
                                    // button on the LA dashboard.
                                    localStorage.removeItem('marsvet-admin');
                                    // Claim the cache, as the sweep below does,
                                    // so classes made during the degraded
                                    // session are not read as A's on the next
                                    // sign-in. Guarded on its own: a failed
                                    // write must not skip the repaint.
                                    try { localStorage.setItem('marsvet-classes-owner-uid', user.uid); } catch (_) {}
                                    // Drop the in-memory copy and repaint: mcInit
                                    // runs at DOMContentLoaded and may already
                                    // have painted A's list from the cache we
                                    // just cleared.
                                    if (window.AppState && typeof window.AppState.setSelectedClass === 'function') {
                                        try { window.AppState.setSelectedClass(null); } catch (_) { /* no-op */ }
                                    }
                                    if (typeof mcRenderClassList === 'function') mcRenderClassList();
                                    if (typeof mcRenderSettingsSubtab === 'function') {
                                        try { mcRenderSettingsSubtab(); } catch (_) {}
                                    }
                                } else if (!cachedOwner) {
                                    // Claim an empty cache so the pin listener can update it.
                                    localStorage.setItem('marsvet-classes-owner-uid', user.uid);
                                }
                            } catch (_) { /* storage unavailable */ }
                            // Reveal with the least privilege we can assume, and
                            // stop here: everything below reads doc.data().
                            // attention-queue.js waits on MARSVET_TEACHER_SCOPE
                            // before attaching its listeners, so it must be set
                            // or the page renders with no attention queue at all.
                            document.documentElement.style.visibility = 'visible';
                            window.currentTeacher = { uid: user.uid, isAdmin: false };
                            window.MARSVET_TEACHER_SCOPE = { uid: user.uid, isAdmin: false };
                            if (typeof displayTeacherInfo === 'function') displayTeacherInfo();
                            // Release the Teams condition picker. The code in
                            // js/team-manager-ui.js keeps that select disabled on
                            // "Loading condition…" until the latch is set, and
                            // states the contract it relies on: "The hub sets
                            // the flag in a `finally`, so a network failure
                            // unlocks rather than blocks." The early return is
                            // the one path that never reaches that finally, so
                            // the guarantee was false exactly when it was needed
                            // — the picker stayed locked for the rest of the
                            // session, and createTeams read its disabled '' as
                            // "No Condition", minting null-arm teams.
                            window.__mcConditionsHydrated = true;
                            // The pins catch up with the cloud once the
                            // connection is back, instead of restamping teams
                            // with whatever the browser held until a reload.
                            watchConditionPins();
                            // So does the class list.
                            if (typeof mcWatchClassList === 'function') mcWatchClassList(user.uid);
                            // So does the lesson under way (see the second
                            // pass of loadActiveSession, below).
                            if (typeof loadActiveSession === 'function') {
                                Promise.resolve(loadActiveSession()).catch((err) =>
                                    console.warn('[hub] session recovery failed:', err));
                            }
                            return;
                        }

                        // User is activated teacher - show the page
                        document.documentElement.style.visibility = 'visible';
                        window.currentTeacher = { uid: user.uid, ...doc.data() };
                        // Never from the doc, which its teacher may write: set
                        // below from the rules' answer, after hydration. The
                        // question goes out now (one read) so it runs alongside
                        // the hydration reads instead of after them.
                        window.currentTeacher.isDesignatedAdmin = false;
                        const designatedProbe = window.MARSVET_isDesignatedAdmin
                            ? window.MARSVET_isDesignatedAdmin(db, user) : Promise.resolve(false);
                        designatedProbe.catch(() => {}); // awaited below, where a failure is handled

                        // Dual-role detection. The SAME Firebase account can hold
                        // both a students/{uid} and a teachers/{uid} doc (the
                        // teacher-login PIN gate historically never checked). When
                        // it does, teachers/{uid}.name was copied from the
                        // displayName set during STUDENT registration (e.g. "Test
                        // Student") — which is why the hub header showed a student
                        // name for a teacher. Flag it so the header falls back to
                        // the verified email instead of that misleading name.
                        try {
                            const sdoc = await db.collection('students').doc(user.uid).get();
                            window.currentTeacherIsDualRole = sdoc.exists;
                            if (sdoc.exists) console.warn('[hub] This account is BOTH a student and a teacher — showing email as identity.');
                        } catch (e) { window.currentTeacherIsDualRole = false; }

                        // Hydrate classes from the teacher's OWN Firestore doc
                        // (teacherClasses/{uid}). Classes live in per-origin
                        // localStorage, so a new device/browser/preview-channel
                        // origin otherwise shows an empty "My Classes". The cloud
                        // copy is adopted whenever it exists (see below).
                        //
                        // MIGRATION: before per-teacher docs, every hub shared
                        // ONE global doc (settings/classes) and each save
                        // overwrote the whole array — teacher B's save clobbered
                        // teacher A's classes. If the signed-in teacher has no
                        // teacherClasses doc yet, hydrate once from the legacy
                        // global doc (their ownerUid-stamped classes plus any
                        // unstamped legacy entries, which the shared doc showed
                        // to everyone) and push the result to their own doc so
                        // the migration completes on first login.
                        try {
                            // "Local non-empty state wins; we never
                            // overwrite it" is right for ONE teacher and wrong
                            // for a shared staff-room computer.
                            //
                            // handleLogout removed only marsvet-admin, so
                            // Teacher A's cached classes survived their logout.
                            // Teacher B then signed in, localEmpty was false,
                            // and B saw A's classes and rosters — another
                            // teacher's student PII — while B's OWN classes in
                            // teacherClasses/{B} were never hydrated at all. If
                            // B then edited and saved, they wrote a class list
                            // seeded from A's data into their own doc.
                            //
                            // Logout now clears the cache (see handleLogout),
                            // but logout is not the only way a teacher leaves a
                            // browser — a closed tab, a session expiry, a
                            // re-imaged machine. So the cache also carries the
                            // uid that owns it, and a mismatch drops it here.
                            // That is the half that actually protects.
                            const CLASSES_OWNER_KEY = 'marsvet-classes-owner-uid';
                            try {
                                const cachedOwner = localStorage.getItem(CLASSES_OWNER_KEY);
                                if (cachedOwner && cachedOwner !== user.uid) {
                                    console.warn('[hub] cached classes belong to a different teacher — dropping them');
                                    localStorage.removeItem('marsvet-classes');
                                    // The SELECTED class is that teacher's
                                    // data too, and it is keyed by class NAME
                                    // only, so on a shared staff-room browser
                                    // teacher A's abandoned selection resolved
                                    // against teacher B's list — names collide
                                    // by design ("Α1", "Default Class") — and
                                    // the hub opened on B's wrong class.
                                    // handleLogout already clears the trio;
                                    // the guard exists for the teacher who
                                    // never pressed logout.
                                    localStorage.removeItem('marsvet-selected-class');
                                    // The class→arm PINS are that teacher's
                                    // data too, and they are keyed by class NAME
                                    // only. Names collide across teachers by
                                    // design ("Α1", "Β2", "Default Class"), and
                                    // the pin is authoritative:
                                    // mcReconcileClassCondition restamps every
                                    // team of a matching name on the next Teams
                                    // paint and pushes that to the doc students
                                    // read. Left behind, teacher A's pin silently
                                    // moved teacher B's class into the wrong arm
                                    // of the study.
                                    localStorage.removeItem('marsvet-condition-assignments');
                                    // And drop the in-memory copy, in case
                                    // mcInit restored it before the auth
                                    // callback ran. Guarded on window so the
                                    // extracted-region test harness (no window
                                    // wired) executes the removals above
                                    // faithfully rather than throwing past
                                    // them into the enclosing catch.
                                    if (typeof window !== 'undefined' && window.AppState &&
                                        typeof window.AppState.setSelectedClass === 'function') {
                                        try { window.AppState.setSelectedClass(null); } catch (_) { /* no-op */ }
                                    }
                                    // The page's first drawing can show that
                                    // teacher's list already. A teacher without
                                    // a class yet has no list to replace it.
                                    if (typeof mcRenderClassList === 'function') mcRenderClassList();
                                    if (typeof mcRenderSettingsSubtab === 'function') {
                                        try { mcRenderSettingsSubtab(); } catch (_) {}
                                    }
                                }
                            } catch (_) { /* storage unavailable */ }

                            const localRaw = localStorage.getItem('marsvet-classes');
                            let localClasses = [];
                            try {
                                const parsed = JSON.parse(localRaw || '[]');
                                if (Array.isArray(parsed)) localClasses = parsed;
                            } catch (_) { /* treat as empty */ }
                            // Belt and braces for a cache written before the
                            // owner marker existed: drop entries explicitly
                            // stamped for someone else. Unstamped entries are
                            // kept — they predate ownerUid and are as likely to
                            // be the signed-in teacher's as anyone's; the marker above is
                            // what settles the shared-device case.
                            const foreign = localClasses.filter(c => c && c.ownerUid && c.ownerUid !== user.uid);
                            if (foreign.length > 0) {
                                localClasses = localClasses.filter(c => !(c && c.ownerUid && c.ownerUid !== user.uid));
                                // Guarded on its own: a storage failure here
                                // must not abort the hydration below, which
                                // also runs the legacy migration. The in-memory
                                // localClasses is already correct either way.
                                try {
                                    localStorage.setItem('marsvet-classes', JSON.stringify(localClasses));
                                } catch (_) { /* cache not updated — memory is */ }
                                console.warn('[hub] dropped', foreign.length, "class(es) owned by another teacher");
                            }
                            // Claim the cache for the signed-in teacher, so the next one
                            // to sign in on the same browser gets a clean start.
                            try { localStorage.setItem(CLASSES_OWNER_KEY, user.uid); } catch (_) {}

                            const localEmpty = localClasses.length === 0;

                            // The hub is already on screen while the list is read, and
                            // a class saved in that time is kept here as the
                            // server confirmed it (saveClasses): an answer asked
                            // for before the save is older than that list.
                            const listBefore = localStorage.getItem('marsvet-classes');
                            const ownDoc = await db.collection('teacherClasses').doc(user.uid).get();
                            const listNow = localStorage.getItem('marsvet-classes');
                            const savedMeanwhile = !!listNow && listNow !== listBefore;
                            if (ownDoc.exists) {
                                const remote = savedMeanwhile ? null : ownDoc.data().classes;
                                // Adopted whether or not the local browser already holds a
                                // list. "Local non-empty state wins" made a teacher's
                                // second signed-in browser keep the copy it cached at its
                                // first sign-in: classes created on the other browser were
                                // missing here, and the second browser's next save of any class
                                // setting wrote that stale list over teacherClasses/{uid},
                                // which every student device of the teacher follows. A
                                // write still queued on the local browser is already applied to
                                // what the read returns (persistence is on in the hub).
                                // An empty cloud list is still never adopted over a local one.
                                if (Array.isArray(remote) && remote.length > 0) {
                                    localStorage.setItem('marsvet-classes', JSON.stringify(remote));
                                    // The class left open can be gone from the list. Its number
                                    // may be another class's now, and teams made on its
                                    // screen would join that class.
                                    const appState = typeof window !== 'undefined' && window.AppState;
                                    const open = appState && appState.getSelectedClassName();
                                    if (open && !remote.some(c => c && c.name === open)) appState.setSelectedClass(null);
                                    if (typeof mcRenderClassList === 'function') mcRenderClassList();
                                    if (typeof mcRenderSettingsSubtab === 'function') {
                                        try { mcRenderSettingsSubtab(); } catch (_) {}
                                    }
                                    // The selected class survives a reload on the same browser,
                                    // and its header was drawn from the pre-adoption list.
                                    if (typeof mcRenderDetailHeader === 'function') {
                                        try { mcRenderDetailHeader(); } catch (_) {}
                                    }
                                }
                            } else if (!savedMeanwhile) {
                                // One-time migration from the legacy global doc.
                                let migrated = localClasses;
                                if (localEmpty) {
                                    const mirror = await db.collection('settings').doc('classes').get();
                                    const legacy = mirror.exists ? mirror.data().classes : null;
                                    if (Array.isArray(legacy)) {
                                        migrated = legacy.filter(c => c && typeof c === 'object' &&
                                            (!c.ownerUid || c.ownerUid === user.uid));
                                    }
                                    if (migrated.length > 0) {
                                        localStorage.setItem('marsvet-classes', JSON.stringify(migrated));
                                        if (typeof mcRenderClassList === 'function') mcRenderClassList();
                                        if (typeof mcRenderSettingsSubtab === 'function') {
                                            try { mcRenderSettingsSubtab(); } catch (_) {}
                                        }
                                    }
                                }
                                if (migrated.length > 0) {
                                    // Raced against a deadline: unbounded, an
                                    // offline write held everything below the
                                    // await — see gateWriteWithTimeout.
                                    await gateWriteWithTimeout(db.collection('teacherClasses').doc(user.uid).set({
                                        classes: migrated,
                                        ownerUid: user.uid,
                                        migratedFromLegacy: true,
                                        updatedAt: new Date().toISOString()
                                    }), 'teacherClasses migration write');
                                }
                            }
                            // The teacher's own list is known now, so a teacher
                            // without a class is told how to make the first one:
                            // at once, or by the page's first drawing when its
                            // script has not loaded yet.
                            if (typeof window !== 'undefined') window.__mcOwnListRead = true;
                            if (typeof mcOwnListRead === 'function') {
                                try { mcOwnListRead(); } catch (_) { /* the plain words stay */ }
                            }
                            // Hydrate the class→arm pins too.
                            //
                            // They decide which cell of the 2x2 a class is in,
                            // and they lived only in the local browser's
                            // localStorage plus a global doc nothing read
                            // back. On any second device the map was empty,
                            // the Settings picker unlocked, and teams could be
                            // minted into the wrong arm. Same per-teacher
                            // shape as the classes above, with a one-time
                            // migration from the legacy global doc so an
                            // existing pin is not lost.
                            try {
                                // Literal, not CONDITION_STORAGE_KEY: that const lives in
                                // the SECOND inline script block, and reaching across for
                                // it works only by evaluation-order luck. The other keys
                                // in the first block are literals for the same reason.
                                const PIN_KEY = 'marsvet-condition-assignments';
                                const pinsRaw = localStorage.getItem(PIN_KEY);
                                let pins = {};
                                try { pins = JSON.parse(pinsRaw || '{}') || {}; } catch (_) { pins = {}; }
                                // The cloud doc is read on EVERY sign-in
                                // now, not only when the browser holds no
                                // pins at all. It was the single read of
                                // teacherConditions/{uid} in the whole tree,
                                // behind an emptiness guard, so once a device
                                // had learned one pin it never learned another
                                // — a class pinned on the teacher's tablet
                                // read as unpinned on their laptop for the
                                // rest of the study. There, _getClassPin
                                // returns null, the Teams picker renders
                                // UNLOCKED (the hydrated latch is set either
                                // way), and createTeams mints teams with the
                                // picker's value, which defaults to no
                                // condition — so those students carry
                                // team.condition null, ConditionSystem never
                                // resolves an arm, and their sessions export
                                // as not_assigned while the app still renders
                                // them the asymmetric default.
                                const localEmpty = !Object.keys(pins).length;
                                const cdoc = await db.collection('teacherConditions').doc(user.uid).get();
                                // Offline, get() answers from the browser's
                                // cache, which can be older than the pins here
                                // (see watchConditionPins). Neither the rule
                                // nor the first-run migration runs on such a
                                // copy: a cached doc with no assignments is not
                                // the server's word that there are none, and a
                                // migration over it could merge old legacy pins
                                // over newer ones the server holds. The
                                // listener applies the server's copy once it
                                // has it.
                                if (!(cdoc.metadata && cdoc.metadata.fromCache)) {
                                    let hydrated = cdoc.exists ? (cdoc.data().assignments || null) : null;
                                    // Which classes were CLEARED, and when, by any of
                                    // the teacher's browsers (saveConditionAssignments).
                                    // Read by the rule below, and by the migration.
                                    const cleared = cdoc.exists ? (cdoc.data().cleared || null) : null;
                                    // The legacy global doc is a FIRST-RUN
                                    // migration only — reading it on a device
                                    // that already has pins would re-import
                                    // pins the teacher has since changed.
                                    if (!hydrated && localEmpty) {
                                        const legacyPins = await db.collection('settings')
                                            .doc('conditionAssignments').get().catch(() => null);
                                        const lp = (legacyPins && legacyPins.exists)
                                            ? (legacyPins.data().assignments || null) : null;
                                        // The legacy doc is GLOBAL — every teacher wrote into
                                        // one map keyed by class NAME. Migrating it wholesale
                                        // reproduces the very bug the filter exists to close:
                                        // teacher B would inherit teacher A's "B2 Mechanics"
                                        // pin on first sign-in. Take only the
                                        // pins for classes the SIGNED-IN teacher owns.
                                        //
                                        // A matching name is not ownership: names collide
                                        // across teachers by design ("Α1", "Β2"), so B's own
                                        // "Β2" would take A's pin, and the next Teams paint
                                        // would restamp B's teams into A's arm. Take a pin only
                                        // when the signed-in teacher set it — every pin entry carries
                                        // assignedBy (the email); older entries without it
                                        // stay behind and the class reads as Not assigned.
                                        //
                                        // Nor for a class the per-teacher doc records as
                                        // cleared: the hub that wrote that record deleted
                                        // the class from the global map too, so the entry
                                        // is a pin an older copy put back. Every browser
                                        // reads the class as cleared (applyPinRecord), and
                                        // the doc should not list it as assigned either.
                                        const myEmail = String((user && user.email) || '').trim().toLowerCase();
                                        let mine = null;
                                        if (lp && Object.keys(lp).length) {
                                            let ownNames = [];
                                            try {
                                                ownNames = (JSON.parse(localStorage.getItem('marsvet-classes') || '[]') || [])
                                                    .map((c) => (c && (c.name || c)) || '')
                                                    .filter(Boolean);
                                            } catch (_) { ownNames = []; }
                                            mine = {};
                                            ownNames.forEach((n) => {
                                                const by = String((lp[n] && lp[n].assignedBy) || '').trim().toLowerCase();
                                                if (lp[n] && myEmail && by === myEmail
                                                    && !(cleared && typeof cleared[n] === 'string')) mine[n] = lp[n];
                                            });
                                            if (!Object.keys(mine).length) mine = null;
                                        }
                                        if (mine) {
                                            hydrated = mine;
                                            // Write it through, so the migration
                                            // completes on the first sign-in.
                                            // Raced against a deadline like the
                                            // classes write above. A merge, so a
                                            // `cleared` record already in the doc
                                            // survives it.
                                            await gateWriteWithTimeout(db.collection('teacherConditions').doc(user.uid).set({
                                                assignments: mine, ownerUid: user.uid,
                                                migratedFromLegacy: true,
                                                updatedAt: new Date().toISOString()
                                            }, { merge: true }).catch(() => {}), 'teacherConditions migration write');
                                        }
                                    }
                                    // The rule the live listener follows too
                                    // (applyPinRecord, above): a class the cloud
                                    // assigns takes the cloud's pin, so an arm
                                    // changed on another browser no longer stays
                                    // stale here; a class it records as cleared
                                    // loses the pin held here; a pin the cloud
                                    // has no record of is kept, and the listener
                                    // gives it back. Never replaced whole: a pin
                                    // the local browser set and never synced is not
                                    // lost to a cloud copy that simply lacks it.
                                    const { changed } = applyPinRecord(pins, { assignments: hydrated, cleared }, null);
                                    if (changed.length) {
                                        localStorage.setItem(PIN_KEY, JSON.stringify(pins));
                                        if (typeof mcRenderClassList === 'function') mcRenderClassList();
                                        if (typeof mcRenderSettingsSubtab === 'function') {
                                            try { mcRenderSettingsSubtab(); } catch (_) {}
                                        }
                                    }
                                }
                            } catch (e) {
                                console.warn('[hub] Condition-pin hydration failed:', e);
                            }
                        } catch (err) {
                            console.warn('[hub] Class hydration from Firestore failed:', err);
                        } finally {
                            // The Teams picker stays locked until the hydration resolves
                            // — see _conditionPickerHtml. Set even on failure:
                            // a teacher must not be blocked from working by a
                            // network error, they just get the unpinned view.
                            window.__mcConditionsHydrated = true;
                        }
                        // Then keep the pins in step with the cloud for as long
                        // as the hub is open, failed hydration or not: the
                        // listener catches up once the connection is back.
                        if (typeof window.mcRefreshClassStories === 'function') window.mcRefreshClassStories();
                        watchConditionPins();
                        if (typeof mcWatchClassList === 'function') mcWatchClassList(user.uid);

                        // Admin is the designated admin, or a teacher an admin
                        // promoted via the Admin tab (teachers/{uid}.isAdmin) —
                        // the same two arms as isDesignatedAdmin()/
                        // isExistingAdmin() in firestore.rules, otherwise a
                        // promoted admin gets non-admin (scoped) queries here
                        // while the server would have allowed the full view.
                        //
                        // The designated admin is whoever the RULES say it is
                        // (the `admin` custom claim, which only the Admin SDK
                        // sets). The page asks them rather than carrying an
                        // address, which would publish it here:
                        // MARSVET_isDesignatedAdmin in firebase-config.js. A
                        // token without the claim reads as not-designated, so
                        // an impersonator never gets the admin UI or the
                        // isAdmin stamp below. A probe that
                        // fails for another reason (offline) counts as
                        // not-designated for this load only; the persisted
                        // isAdmin flag still applies.
                        let isDesignated = false;
                        try {
                            isDesignated = (await designatedProbe) === true;
                        } catch (probeErr) {
                            console.warn('[hub] designated-admin check failed:', probeErr);
                        }
                        const isAdmin = isDesignated || doc.data().isAdmin === true;
                        window.currentTeacher.isAdmin = isAdmin;
                        // The research archive on the Admin tab is the owner's
                        // alone, not every admin's: firestore.rules lets only
                        // isDesignatedAdmin() read it, so the section shows on
                        // exactly that test (js/research-archive.js).
                        window.currentTeacher.isDesignatedAdmin = isDesignated;

                        // Persist the admin verdict (same-origin) so the Learning
                        // Analytics dashboard can reliably surface its admin-only
                        // Clear Data button without having to re-resolve Firebase
                        // auth on its own page. The firestore.rules delete gate
                        // stays the real security boundary; the flag only governs
                        // button visibility.
                        try { localStorage.setItem('marsvet-admin', isAdmin ? '1' : '0'); } catch (_) {}

                        // Read scope for the teacher-scoped research
                        // collections (sessions/events) — consumed by
                        // attention-queue.js and the hub's own queries.
                        window.MARSVET_TEACHER_SCOPE = { uid: user.uid, isAdmin };

                        // The teacher's research pseudonym (TCH#), reserved
                        // once and stamped on the doc — see the function.
                        gateEnsureTeacherPseudonym(user.uid, doc.data());

                        // Session recovery, second pass. loadActiveSession() runs
                        // at DOMContentLoaded — BEFORE the auth callback resolves —
                        // so its Firestore recovery query is skipped
                        // (currentTeacher is unset) and the Session pane
                        // trusts localStorage alone. On a fresh device or
                        // browser that would mean "No active session. Start a
                        // session below." over a live session still gating and
                        // admitting students — invisible here, unendable here,
                        // and one Start away from an orphan duplicate. Re-run
                        // now that the uid is known; the function is idempotent.
                        if (typeof loadActiveSession === 'function') {
                            Promise.resolve(loadActiveSession()).catch((err) =>
                                console.warn('[hub] post-auth session recovery failed:', err));
                        }

                        // The designated admin's doc not yet stamped: stamp it.
                        // Catch the rejection so a Firestore rule denial or transient
                        // network failure doesn't drop on the floor — we want to see
                        // it in the console when the admin flag fails to persist.
                        if (isAdmin && !doc.data().isAdmin) {
                            db.collection('teachers').doc(user.uid)
                                .update({ isAdmin: true })
                                .catch((err) => {
                                    console.error('[hub] Failed to stamp admin flag in Firestore:', err);
                                });
                        }

                        // Update UI after auth completes
                        if (typeof displayTeacherInfo === 'function') {
                            displayTeacherInfo();
                        } else {
                            // If displayTeacherInfo isn't defined yet, wait for it
                            window.addEventListener('load', () => {
                                if (typeof displayTeacherInfo === 'function') {
                                    displayTeacherInfo();
                                }
                            });
                        }

                        // The Admin tab may be open already: a timer after
                        // DOMContentLoaded shows its button from the doc's
                        // isAdmin while the auth callback is still hydrating
                        // classes, so the research archive section can have
                        // looked for isDesignatedAdmin before it was set. Last
                        // and guarded: nothing here may stop the setup above.
                        try {
                            const adminPane = document.getElementById('admin');
                            if (adminPane && adminPane.classList.contains('active') && window.MARSVET_ResearchArchive) {
                                window.MARSVET_ResearchArchive.open();
                            }
                        } catch (_) { /* the section opens with the Admin tab anyway */ }
                    } catch (error) {
                        // Everything inside the try runs AFTER the
                        // teacher has been confirmed activated: class
                        // hydration, the dual-role check, admin stamping. A
                        // failure there is not an auth failure, and bouncing a
                        // confirmed teacher to the login page over one is the
                        // same defect in a second place. Log it and leave them
                        // on the page they are entitled to.
                        console.error('[hub] post-auth setup failed:', error);
                        document.documentElement.style.visibility = 'visible';
                    }
                });
            } else if (window.IS_FIREBASE_CONFIGURED) {
                // Configured, but the SDK never arrived. Un-hide the document
                // first — a blank page is the one outcome that tells the
                // teacher nothing — then say what happened. Deliberately NOT
                // folded into the branch below: "not configured" is a local
                // development state, while the configured case is a live deployment that
                // could not reach its sign-in service, and quietly rendering
                // the console shell as though nothing were wrong would invite
                // a teacher to start working in a hub that cannot save.
                document.documentElement.style.visibility = 'visible';
                showHubConnectionUnavailable();
            } else {
                // Firebase not configured - show page anyway for local development
                document.documentElement.style.visibility = 'visible';
                console.warn('Firebase not configured - auth check disabled');
            }

            // The gate has had no answer yet. Words and one button over the
            // page, which stays hidden: nothing here decides who gets in. The
            // gate goes on waiting, and a late answer opens the page (or leads
            // to the login page) through the same lines as a prompt one; the
            // notice goes the moment the gate shows the page. Self-contained,
            // like the banner below.
            function showHubStillWaiting() {
                try {
                    const root = document.documentElement;
                    const el = !!(window.MarsI18n && typeof window.MarsI18n.lang === 'function'
                        && window.MarsI18n.lang() === 'el');
                    const wrap = document.createElement('div');
                    wrap.id = 'hub-still-waiting';
                    wrap.lang = el ? 'el' : 'en';
                    wrap.setAttribute('role', 'alert');
                    // visibility: the root is hidden and the notice is not.
                    wrap.style.cssText = 'visibility:visible;position:fixed;inset:0;z-index:2147483647;'
                        + 'display:flex;align-items:center;justify-content:center;padding:24px;'
                        + 'background:#F4F6F9;color:#121A24;line-height:1.55;'
                        + 'font-family:system-ui,-apple-system,"Segoe UI",sans-serif;';
                    const card = document.createElement('div');
                    card.style.cssText = 'max-width:30rem;width:100%;text-align:center;';
                    const title = document.createElement('h1');
                    title.style.cssText = 'font-size:1.35rem;font-weight:700;margin:0 0 12px;';
                    title.textContent = el ? 'Η φόρτωση καθυστερεί περισσότερο από το συνηθισμένο'
                        : 'Loading is taking longer than usual';
                    const text = document.createElement('p');
                    text.style.cssText = 'margin:0 0 10px;color:#3E4A57;';
                    text.textContent = el
                        ? 'Η σύνδεση δεν αποκρίνεται και ο λογαριασμός σας δεν έχει ελεγχθεί ακόμη. Η σελίδα θα συνεχίσει μόνη της μόλις έρθει απάντηση.'
                        : 'The connection is not responding, so your account has not been checked yet. The page will go on by itself as soon as an answer comes.';
                    const hint = document.createElement('p');
                    hint.style.cssText = 'margin:0 0 22px;color:#3E4A57;font-size:0.92rem;';
                    hint.textContent = el
                        ? 'Αν είστε σε σχολικό wifi, τα δεδομένα κινητής συνήθως δουλεύουν.'
                        : 'If you are on school wifi, trying mobile data usually works.';
                    const retry = document.createElement('button');
                    retry.type = 'button';
                    retry.style.cssText = 'font:inherit;font-weight:600;cursor:pointer;padding:11px 22px;'
                        + 'border-radius:8px;border:0;background:#11657D;color:#fff;';
                    retry.textContent = el ? 'Δοκιμάστε ξανά' : 'Try again';
                    retry.onclick = () => window.location.reload();
                    [title, text, hint, retry].forEach((node) => card.appendChild(node));
                    wrap.appendChild(card);
                    const shown = new MutationObserver(() => {
                        if (root.style.visibility === 'hidden') return;
                        shown.disconnect();
                        wrap.remove();
                    });
                    shown.observe(root, { attributes: true, attributeFilter: ['style'] });
                    (document.body || root).appendChild(wrap);
                    retry.focus();
                } catch (e) { /* the gate goes on waiting as before */ }
            }

            // Self-contained on purpose: the function runs before the page's scripts,
            // styles and i18n exist, so it builds its own element and cannot
            // depend on anything it is reporting the failure of. Wrapped so it
            // can never throw in turn and re-hide the page.
            function showHubConnectionUnavailable() {
                try {
                    const paint = () => {
                        if (!document.body) return;
                        // In the teacher's language (js/i18n-core.js, a script
                        // of the app's own, there even when the sign-in
                        // service's scripts are not).
                        // The strings are here, not in a table, so the banner
                        // needs nothing else the page may have failed to load.
                        const bar = document.createElement('div');
                        bar.setAttribute('role', 'alert');
                        // Clicks pass through: the strip lies over the header, and
                        // in Greek it is tall enough to cover the language switch.
                        bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;'
                            + 'background:#FCF6F5;border-bottom:1px solid #F3D2CE;color:#96201A;'
                            + 'padding:12px 16px;text-align:center;line-height:1.5;'
                            + 'pointer-events:none;'
                            + 'font-family:system-ui,-apple-system,sans-serif;font-size:0.9rem;';
                        const strong = document.createElement('strong');
                        const span = document.createElement('span');
                        const say = () => {
                            const el = !!(window.MarsI18n && typeof window.MarsI18n.lang === 'function'
                                && window.MarsI18n.lang() === 'el');
                            strong.textContent = el ? 'Δεν είναι δυνατή η σύνδεση αυτή τη στιγμή'
                                : 'Cannot reach the sign-in service';
                            span.textContent = el
                                ? ' Η σελίδα δεν μπόρεσε να φορτώσει όσα χρειάζεται. Ελέγξτε τη σύνδεσή σας ή το δίκτυο του σχολείου και ανανεώστε τη σελίδα. Μην ξεκινήσετε μάθημα μέχρι να επανέλθει.'
                                : ' The hub could not load what it needs. Check your connection or your school network, then refresh. Do not start a lesson until it comes back.';
                        };
                        say();
                        // Said again when the teacher switches language.
                        document.addEventListener('marsvet-language-changed', say);
                        bar.appendChild(strong);
                        bar.appendChild(span);
                        document.body.appendChild(bar);
                    };
                    if (document.body) paint();
                    else document.addEventListener('DOMContentLoaded', paint, { once: true });
                } catch (e) { /* nothing further is possible here */ }
            }
        })();
