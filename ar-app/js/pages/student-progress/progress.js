// Part of student-progress.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
    // safeParseStored, the guarded read of a JSON value in localStorage, is
    // MV.json.parseStored in js/shared/mv-core.js.

        // Translate an i18n key via window.LoginI18n if available; falls
        // back to the EN default when i18n isn't loaded. Module-scope so
        // every render path (loadStudentData / updateCompetencies /
        // renderChapters / etc.) shares one definition.
        function tProg(key, fallback) {
            const lang = (window.LoginI18n && window.LoginI18n.getLanguage()) || 'en';
            const entry = window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key];
            return (entry && entry[lang]) || fallback;
        }

        // Load student data
        /**
         * The platform demo session, set by demo.html and read by
         * firebase-config.js, app.js, demo-mode.js and the
         * leaderboard. Same key, same medium: the sibling row was ENTIRELY a
         * mismatch here, so isProgressDemoMode() is deliberately not a new flag.
         */
        function isProgressDemoMode() {
            try { return sessionStorage.getItem('marsvet-demo-mode') === '1'; }
            catch (e) { return false; }
        }

        /**
         * True when the student is in a PAPER arm of the study.
         *
         * One definition for the whole page: the tab controller, the
         * standings widget and the header KPIs all branch on it, and three
         * hand-rolled copies of the same three-way check would drift the
         * first time the condition vocabulary changed.
         */
        function isPaperArmStudent() {
            try {
                if (new URLSearchParams(window.location.search).get('paper') === '1') return true;
            } catch (e) { /* fall through to the stored condition */ }
            const c = safeParseStored('marsvet-condition', {}).condition;
            return c === 'PAPER_ASYMMETRIC' || c === 'PAPER_SYMMETRIC';
        }

        /**
         * Scenarios / Words Written / Impact Score all count AR app
         * activity, and a PAPER-arm student generates none of it: they read
         * 0 / 0 / 0 for the entire six-week study no matter how much they had
         * written by hand, which reads as "your work was lost". Their arm's
         * work lives in the teacher's paper progress log, which firestore.rules
         * keeps teacher-only, so there is no honest number to put here.
         *
         * Say so instead — the same call the tab controller already
         * makes for Growth / Journey / Feedback — those AR-only views are
         * hidden for paper students; the KPI row simply sits above the tabs
         * and was missed.
         */
        function applyPaperArmHeader() {
            if (!isPaperArmStudent()) return;
            const grid = document.getElementById('progress-stat-grid');
            if (!grid) return;
            // BOTH, and the inline style is the one that does the work: the
            // grid carries an inline `display: grid`, which outranks the UA's
            // `[hidden] { display: none }`. Setting `hidden` alone left the
            // three zeros on screen under the note explaining they were not
            // being counted — caught by the live probe, not by the markup.
            grid.hidden = true;
            grid.style.display = 'none';
            const note = document.getElementById('progress-paper-note');
            if (note) {
                note.textContent = tProg('progress.paper.kpiNote',
                    'Your team works on paper — your teacher records that work, so it is not counted here. Your class standing and surveys are on the tabs below.');
                note.hidden = false;
            }
        }

        /**
         * The three questionnaire links were static buttons. A student
         * on wave 3 saw exactly what they saw on day one: three identical
         * "fill in" buttons with nothing to say which were already
         * behind them. Tapping a finished one lands on a form that refuses to
         * submit, which reads as a broken page rather than as "already
         * done" — and a student who cannot tell T2 from T3 is a student
         * who nags the teacher or, worse, skips a wave believing it done.
         *
         * The state is REAL, not invented. research-questionnaire.html locks a
         * wave when `AUTO_ID && doneMap()[wave]`, reading
         * `marsvet_questionnaire_done` from the same origin. Both halves are
         * mirrored exactly, so the badge and the page it links to can never
         * disagree: claim "completed" only where that page would actually
         * lock. On a shared kiosk (no research code) it locks nothing, so
         * nothing is claimed here either.
         *
         * What is NOT shown is which wave is currently OPEN. The form says
         * the wave is "set by your teacher" and the app holds no schedule —
         * inventing one here would be the page asserting research
         * administration it knows nothing about.
         */
        const QUESTIONNAIRE_DONE_KEY = 'marsvet_questionnaire_done';

        function questionnaireAutoId() {
            try {
                const v = localStorage.getItem('marsvet-participant-id') ||
                          localStorage.getItem('marsvet-student-id') || '';
                return /^S\d{3}(-[a-z0-9]{4,})?$/.test(v) ? v : '';
            } catch (e) { return ''; }
        }

        function applyQuestionnaireWaveState() {
            const host = document.getElementById('research-wave-links');
            if (!host) return;
            const linked = !!questionnaireAutoId();
            const done = linked ? safeParseStored(QUESTIONNAIRE_DONE_KEY, {}) : {};
            const lang = (window.LoginI18n && window.LoginI18n.getLanguage()) || 'en';
            host.querySelectorAll('.qwave').forEach(function (row) {
                const wave = row.getAttribute('data-wave');
                const link = row.querySelector('a');
                const badge = row.querySelector('.qwave-badge');
                if (!link || !badge) return;
                const stamp = done[wave];
                if (!stamp) {
                    // Restore the actionable look — the language toggle and
                    // a post-submit revisit both re-run applyQuestionnaireWaveState().
                    badge.hidden = true;
                    badge.textContent = '';
                    link.style.background = '#11657D';
                    link.style.color = '#fff';
                    link.style.border = '';
                    link.removeAttribute('aria-describedby');
                    return;
                }
                let when = '';
                const d = new Date(stamp);
                if (!isNaN(d.getTime())) {
                    when = d.toLocaleDateString(lang === 'el' ? 'el-GR' : 'en-GB',
                        { day: 'numeric', month: 'short', year: 'numeric' });
                }
                const label = tProg('progress.research.done', 'Completed');
                badge.textContent = when ? '✓ ' + label + ' · ' + when : '✓ ' + label;
                badge.hidden = false;
                // Muted, but still a link: the questionnaire page explains the
                // lock, and a student is entitled to go and see that.
                link.style.background = '#EEF2F5';
                link.style.color = '#3E4A57';
                link.style.border = '1px solid #D0D7DE';
                // The badge is the accessible name's second half — without
                // aria-describedby a screen reader reads three identical link labels.
                const badgeId = 'qwave-badge-' + wave;
                badge.id = badgeId;
                link.setAttribute('aria-describedby', badgeId);
            });
        }

        /**
         * Sample progress for the public demo.
         *
         * SHAPES ONLY — the values are illustrative, not measured, and are
         * the one thing here an owner may want to tune. They are deliberately
         * mid-range: a demo showing top marks everywhere oversells what the
         * rubric asks for, and one showing near-zero looks like a broken seed. Two completed scenarios and one still open shows the
         * Journey's three states without implying a whole term's work.
         *
         * Returned as the same shapes loadStudentData builds from the real
         * stores, so every downstream calculation — competency levels,
         * achievement thresholds, the impact score, the KPI row — is computed
         * by the shipping code rather than asserted here.
         */
        function buildProgressDemoData() {
            // Fixed offsets, not Date.now() arithmetic at call time, so the
            // Journey reads in a stable order every load.
            const day = 86400000;
            const now = Date.now();
            return {
                evidence: [
                    // REAL catalogue ids. scenarioTitleForId falls back
                    // to the raw id and sceneIdForChapterScenario to a generic
                    // emoji, so the invented slugs printed "hotel-checkin" in
                    // English with no scene art — on the one page whose job is
                    // to look finished, and in Greek too. The three entries below are a
                    // coherent hospitality strand with three distinct scene
                    // thumbnails, which is what the old slugs were reaching for.
                    { scenarioId: 'tourism-01', teamId: 'demo', wordCount: 182,
                      timestamp: now - 9 * day, contributionCount: 7, turnCount: 12 },
                    { scenarioId: 'tourism-02', teamId: 'demo', wordCount: 214,
                      timestamp: now - 3 * day, contributionCount: 9, turnCount: 15 }
                ],
                grades: [
                    // `scenario` (not scenarioId): renderChapters and
                    // renderFeedback look up g.scenario, so the demo's
                    // story-impact quotes never rendered under the old key.
                    // language/completeness feed the competency bars, which
                    // the seed's own comment promises to exercise.
                    { scenario: 'tourism-01', storyImpact: 'good',
                      infoIntegration: 75, language: 3, completeness: 3,
                      timestamp: now - 9 * day },
                    { scenario: 'tourism-02', storyImpact: 'excellent',
                      infoIntegration: 88, language: 4, completeness: 4,
                      timestamp: now - 3 * day }
                ],
                completedSet: new Set(['tourism-01', 'tourism-02']),
                // One open run so the Journey shows an in-progress chapter
                // beside the completed ones.
                inProgress: [{ scenario: 'tourism-03', timestamp: now - day }]
            };
        }

        function signInRestored() {
            return new Promise((resolve) => {
                if (firebase.auth().currentUser) return resolve();
                let done = false;
                const finish = () => { if (!done) { done = true; resolve(); } };
                const timer = setTimeout(finish, 3000);
                const unsub = firebase.auth().onAuthStateChanged(() => {
                    clearTimeout(timer);
                    if (typeof unsub === 'function') unsub();
                    finish();
                });
            });
        }

        // The app sends a phone in a paper class straight here, before it asks
        // anything. When the teacher has since corrected the class, or put the
        // student in a class with the app, only the student's teams say so:
        // the phone gives up the old arm and goes back to the app. No answer,
        // or no team, changes nothing.
        async function leaveCorrectedPaperArm() {
            const paper = (arm) => /^PAPER_/.test(arm);
            try {
                if (!paper(safeParseStored('marsvet-condition', {}).condition)) return;
                if (typeof firebase === 'undefined' || !firebase.apps?.length || typeof firebase.auth !== 'function') return;
                await signInRestored();
                const email = (firebase.auth().currentUser?.email || '').trim().toLowerCase();
                if (!email) return;
                const teams = (await firebase.firestore().collection('teams')
                    .where('roster', 'array-contains', email).get({ source: 'server' })).docs
                    .map((d) => d.data() || {}).filter((t) => t.isActive !== false);
                if (!teams.length || teams.some((t) => paper(t.condition))) return;
                localStorage.removeItem('marsvet-condition');
                window.location.replace('index.html');
            } catch (e) { /* asked again the next time the page opens */ }
        }

        // Withdraw or give consent, for a signed-in student of a paper class.
        // The app does it (app.js, on the notice of a paper class), so that the
        // questions, the request and what leaves the device are the same for all.
        async function showPaperConsent() {
            const box = document.getElementById('paper-consent');
            if (!box || isProgressDemoMode()) return;
            if (typeof firebase === 'undefined' || !firebase.apps?.length || typeof firebase.auth !== 'function') return;
            await signInRestored();
            if (!firebase.auth().currentUser?.email) return;
            const out = localStorage.getItem('marsvet_guest_mode') === 'true';
            const link = document.getElementById('paper-consent-link');
            const say = (el, key, fallback) => { el.setAttribute('data-i18n', key); el.textContent = tProg(key, fallback); };
            if (out) {
                say(document.getElementById('paper-consent-status'), 'app.consentStatus.notInStudy',
                    'You are not taking part in the research. You can keep working with your team, and nothing is saved from you for the research.');
                say(link, 'consent.give', 'Give Consent');
            } else {
                say(document.getElementById('paper-consent-status'), 'app.consentStatus.active', 'Data collection is active.');
                say(link, 'consent.withdraw', 'Withdraw Consent');
            }
            link.style.color = out ? '#11657D' : '#B3261E';
            box.hidden = false;
        }

        // The stories of the teacher whose class the device joined, laid over
        // the catalogue as in the app (app.js loadCustomScenarios). Without them
        // a story that the teacher wrote stood on the page by its id, and its
        // finished reports were not counted on another device.
        async function loadTeacherStories() {
            try {
                const link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
                if (!link || !link.teacherUid || typeof SCENARIOS_DATA === 'undefined') return;
                const testing = JSON.parse(localStorage.getItem('marsvet-team') || 'null')?.teamCode === 'MARS-1234';
                if (link.readyOnly || (!testing && /^(AR|PAPER)_/.test(JSON.parse(localStorage.getItem('marsvet-condition') || 'null')?.condition))) return;
                const snap = await firebase.firestore().collection('customScenarios')
                    .where('ownerUid', '==', link.teacherUid).get();
                snap.forEach((doc) => {
                    const story = doc.data();
                    if (!story || !story.id || !Array.isArray(story.locations)) return;
                    let placed = false;
                    Object.values(SCENARIOS_DATA).forEach(({ scenarios }) => {
                        const at = scenarios.findIndex(s => s.id === story.id);
                        if (at !== -1) { scenarios[at] = story; placed = true; }
                    });
                    if (placed) return;
                    if (!SCENARIOS_DATA[story.specialization]) SCENARIOS_DATA[story.specialization] = { scenarios: [] };
                    SCENARIOS_DATA[story.specialization].scenarios.push(story);
                });
            } catch (e) {
                console.warn('[progress] the teacher\'s stories were not read:', e && e.message);
            }
        }

        async function loadStudentData() {
            // Get team name from URL or localStorage
            const urlParams = new URLSearchParams(window.location.search);
            // PAPER-arm students never run the AR join flow that writes
            // marsvet-team-name, but the roster placement stores the team
            // name inside the marsvet-condition blob — use it as a fallback
            // so their header shows the real team, not "Your Team".
            const condTeamName = (function () {
                try { return (JSON.parse(localStorage.getItem('marsvet-condition') || 'null') || {}).teamName || null; }
                catch (e) { return null; }
            })();
            // The fallback was a hardcoded English 'Your Team', so a
            // guest or paper student who reached the progress page before a team name
            // was stored got one English word on an otherwise-Greek
            // dashboard. Kept as a named constant because the sentinel is
            // COMPARED below, and a translated literal repeated at the
            // comparison site would stop matching the moment either copy
            // moved.
            const NO_TEAM_NAME = tProg('progress.yourTeam', 'Your Team');
            // The DATA layer must see null when no real team is known — not
            // the translated display fallback. getLocalSessionMetrics'
            // solo-device tolerance compares its sentinel in English, so a
            // Greek display string on one side of that comparison zeroed
            // every metric on Greek devices while the same device showed
            // real numbers in English.
            const realTeamName = urlParams.get('team') || localStorage.getItem('marsvet-team-name') || condTeamName || null;
            const teamName = realTeamName || NO_TEAM_NAME;
            // Translated fallback for "VET Professional" — the localStorage
            // value (if any) was written by Greek-aware code and we don't
            // overwrite it.
            const specialization = localStorage.getItem('marsvet-specialization')
                || tProg('progress.defaultSpecialization', 'VET Professional');

            // Shown in the student's language where the team has one (the
            // open demo's team, js/demo-mode.js); teamName itself stays the
            // stored name, which the metrics below compare against.
            const teamLabel = (typeof window.MARSVET_teamLabel === 'function' && window.LoginI18n)
                ? window.MARSVET_teamLabel(teamName, window.LoginI18n.getLanguage()) : teamName;
            document.getElementById('team-name').textContent = teamLabel;
            document.getElementById('team-specialization').textContent = specialization;
            document.getElementById('team-avatar').textContent = teamLabel.charAt(0).toUpperCase();

            // ── ONE evidence base for every metric on the page ──────────
            // Header KPIs, the Growth bars, the Journey list and the
            // Standings tab (rendered by the leaderboard widget) all count
            // the SAME records: completed analytics sessions recorded on
            // the device, with each session's metrics re-derived from the
            // work the team actually submitted (word counts and integration
            // scores persisted at submission). A scenario only counts once
            // it reaches completion, and its words/impact come from the
            // submissions themselves — so a careless run scores near zero
            // instead of collecting flat completion bonuses, and the three
            // surfaces can never disagree about what happened.
            const LB = window.LeaderboardSystem;
            // Best-effort: pull the shared team-submission truth first so a
            // teammate's device reports the team's real submitted words and
            // quality (falls back silently to device-local evidence).
            const truthRead = (LB && typeof LB.primeTeamSubmissionTruth === 'function')
                ? LB.primeTeamSubmissionTruth() : null;
            const stories = loadTeacherStories();   // after that call, which starts Firebase
            try { await truthRead; } catch (e) { /* local only */ }
            await Promise.race([stories, new Promise(ok => setTimeout(ok, 3000))]);
            // `let`, not `const`: the demo seed below replaces it.
            let evidence = (LB && typeof LB.getLocalSessionMetrics === 'function')
                ? LB.getLocalSessionMetrics(realTeamName)
                : [];

            // marsvet-completed-scenarios is the simple "scenario
            // finished" list app.js writes on completion — the same source
            // the scenario picker's Completed badge reads. Completions with
            // no analytics evidence (guest mode collects nothing) still
            // count as completed scenarios, but contribute no words or
            // impact because nothing measurable was recorded.
            let completedSet = new Set();
            try {
                const raw = JSON.parse(localStorage.getItem('marsvet-completed-scenarios') || '[]');
                if (Array.isArray(raw)) raw.forEach(id => completedSet.add(id));
            } catch (e) { /* ignore corrupt localStorage */ }
            // The Week-0 PRACTICE mission is deliberately absent from
            // every other surface's metrics: getLocalSessionMetrics skips it,
            // and so does the team-truth union further down on the same page.
            // The marker list smuggled it back in, so the progress page alone counted
            // the training run as a scenario in the Scenarios KPI and toward
            // the achievements — a student's headline number disagreeing with
            // their own standings. Practice runs still get a Journey chapter,
            // which is where a training run belongs (the same split
            // leaderboard-system draws: "visible in the story view but never
            // in metrics").
            const isPractice = (id) => !!(LB && typeof LB.isPracticeScenario === 'function'
                && LB.isPracticeScenario(id));

            // Grades (attached to submissions by teacher review) and any
            // scenario runs that never reached completion (Journey shows
            // them as in-progress; they do NOT count as completed).
            const sessions = safeParseStored('la_sessions', []);
            const scope = LB?.localTeamScope?.();
            let grades = [];
            let gradesFailed = false;
            let inProgress = [];
            // The words of the reports handed in for a story still in progress.
            let openWords = 0;
            const isCompletedScenario = (sid) =>
                completedSet.has(sid) || evidence.some(r => r.scenarioId === sid);
            sessions.forEach(sessionId => {
                const data = localStorage.getItem(`la_session_${sessionId}`);
                if (!data) return;
                let session;
                try { session = JSON.parse(data); } catch (e) { return; }
                if (!session || !session.session) return;
                if (scope && !LB.matchesLocalTeam(session.session, scope)) return;
                const sTeam = session.session.teamName;
                if (!(sTeam === teamName || !realTeamName)) return;

                // There is no `grade` read from writing_submission events:
                // nothing writes that field (it belonged to the analytics
                // rubric modal). Noted here so the next
                // author does not add a source that has no writer.

                const sid = session.session.scenarioId;
                if (sid && !isCompletedScenario(sid) &&
                    !inProgress.some(c => c.scenario === sid)) {
                    inProgress.push({
                        scenario: sid,
                        timestamp: session.session.startTime
                    });
                }
            });

            // Union the TEAM's submission truth into the evidence base. A
            // device-switched student (dead phone, new browser) signs back in,
            // rejoins their team and adopts their identity — and then the
            // page showed 0 Scenarios / 0 Words / an empty Journey, because
            // every store above is device-local and primeTeamSubmissionTruth's
            // fetched map only ever ANNOTATED local records. The student
            // concluded their work was lost. A scenario whose every writing
            // location is submitted in the team docs counts as completed
            // evidence; a partial run surfaces as an in-progress chapter
            // instead of inflating the Scenarios KPI; an unknown catalogue
            // synthesizes nothing (conservative). A local record always wins
            // over the synthesized one.
            try {
                const truth = (LB && typeof LB.getTeamSubmissionTruth === 'function')
                    ? LB.getTeamSubmissionTruth() : new Map();
                truth.forEach((t, sid) => {
                    if (!sid || !t) return;
                    if (LB && typeof LB.isPracticeScenario === 'function' && LB.isPracticeScenario(sid)) return;
                    if (evidence.some(r => r.scenarioId === sid)) return;
                    const need = writingLocationCountFor(sid);
                    // Unknown catalogue (teacher-authored id, data not
                    // loaded): synthesize NOTHING, as documented above — a
                    // null bar would fall into the in-progress branch and
                    // pin a fully-finished custom scenario to "In
                    // Progress" forever.
                    if (need === null) return;
                    const done = Number(t.locationsSubmitted) || 0;
                    if (done >= need) {
                        evidence.push({
                            scenarioId: sid,
                            wordCount: Number(t.wordCount) || 0,
                            integrationScore: (typeof t.integrationScore === 'number') ? t.integrationScore : null,
                            // When the team actually submitted, read off
                            // the teamDrafts docs. The timestamp was a flat null, and the
                            // Journey then fell back to Date.now(), so a
                            // device-switched student saw every chapter of a
                            // six-week study dated today. Still null for legacy
                            // docs written before submittedAt existed — the
                            // chapter row prints no date rather than a wrong one.
                            timestamp: (typeof t.submittedAt === 'number' && t.submittedAt > 0)
                                ? t.submittedAt : null,
                            fromTeamTruth: true
                        });
                        completedSet.add(sid);
                        // The local store may hold a partial run of the same
                        // scenario (the device died mid-run); the team truth
                        // supersedes it — drop the stale open chapter.
                        inProgress = inProgress.filter(c => c.scenario !== sid);
                    } else if (!completedSet.has(sid)) {
                        openWords += Number(t.wordCount) || 0;
                        if (inProgress.some(c => c.scenario === sid)) return;
                        // No local record of the run, so the only date we have
                        // is the team's last submission — null when even that
                        // is unknown (see the completed branch above).
                        inProgress.push({
                            scenario: sid,
                            timestamp: (typeof t.submittedAt === 'number' && t.submittedAt > 0)
                                ? t.submittedAt : null
                        });
                    }
                });
            } catch (e) { /* the local evidence stands */ }

            // `marsvet_grades` was read here. It has NO WRITER
            // anywhere in the tree: it was the analytics rubric modal's key,
            // and that path is gone. It also never reached a student even
            // when it did exist — it is `localStorage`, written on the GRADING
            // TEACHER's device, and the progress page opens on the student's.
            //
            // And now the real grades are here. The note that stood in
            // the same spot said repointing at `gradingDecisions` was blocked
            // because the rule kept it teacher-only, and that "opening it to
            // students is a research-consent question about publishing grades,
            // not a wiring fix". That question has since been decided:
            // students see their grades once a weekly class is complete. The
            // rule now scopes reads through the team roster (see
            // firestore.rules gradingDecisions), so the code below is the wiring.
            //
            // NO GATE ON "the week is finished" is applied here, deliberately.
            // A gradingDecisions doc only exists once a teacher has read the
            // team's submitted report and committed a mark — which is already
            // strictly after the class it belongs to. Adding a second,
            // client-side week check would invent a rule the data does not
            // need and would hide grades a teacher has deliberately released.
            //
            // ONLY WHAT IS ACTUALLY WRITTEN IS MAPPED. The hub's grade commit
            // stores `grade` (a mark) and `feedback` (the teacher's words).
            // It does NOT write the four-part rubric the competency bars read
            // — storyImpact / infoIntegration / language / completeness are
            // from the analytics rubric modal, which was removed. Deriving
            // them from the single mark would put fabricated numbers into a
            // research app's competency display, so they are left absent and
            // the bars keep computing exactly what they compute today. What a
            // student gains is the thing they were actually missing: their
            // mark, and what their teacher wrote to them.
            // The demo seeds `grades` wholesale a few lines below, so fetching
            // here would be a round trip whose result is immediately discarded
            // — and a console warning on the public demo page for a denial
            // that means nothing there.
            try {
                const gradeTeamId = isProgressDemoMode() ? null : (function () {
                    try {
                        const t = JSON.parse(localStorage.getItem('marsvet-team') || 'null');
                        return (t && t.teamId) || null;
                    } catch (e) { return null; }
                })();
                if (gradeTeamId && typeof firebase !== 'undefined'
                    && firebase.apps && firebase.apps.length
                    && typeof firebase.auth === 'function') {
                    // Auth restores from IndexedDB asynchronously, and the grade load
                    // runs on DOMContentLoaded. Querying before the session
                    // lands is an anonymous read, which the roster rule denies
                    // — and the failure mode of that race is "grades appear
                    // sometimes", which is worse than never showing them.
                    // Bounded, because a genuinely signed-out visitor must not
                    // hang the page: 3s then carry on with no grades.
                    await signInRestored();
                    const gSnap = await firebase.firestore()
                        .collection('gradingDecisions')
                        .where('teamId', '==', gradeTeamId)
                        .get();
                    gSnap.forEach((d) => {
                        const g = d.data() || {};
                        if (g.graded !== true) return;
                        grades.push({
                            scenario: g.scenarioId || null,
                            locationIndex: g.locationIndex,
                            // renderFeedback prints `letterGrade` as the card's
                            // badge and omits the badge when it is null. The
                            // hub's mark is free text ('A', '85/100'), so it
                            // goes in as the display string; an empty mark
                            // (the hub accepts one) stays null.
                            letterGrade: (g.grade === 0 || g.grade)
                                ? String(g.grade) : null,
                            feedback: g.feedback || '',
                            timestamp: (g.gradedAt && typeof g.gradedAt.toMillis === 'function')
                                ? g.gradedAt.toMillis() : null,
                        });
                    });
                    // Newest last, matching the local-evidence ordering the
                    // renderers assume (renderFeedback shows the newest first).
                    grades.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
                }
            } catch (e) {
                gradesFailed = true;
                console.warn('[progress] could not load grades:', e && e.message);
            }

            // Completed scenarios: analytics evidence ∪ "done" markers,
            // counted once per scenario.
            // In the public demo the progress page showed all four
            // competency bars at 0%/"Beginner", all six achievements locked,
            // and a Journey reading "Start a scenario to begin your journey!".
            // Unlike its sibling rows there was nothing to re-plumb: a
            // case-insensitive search of student-progress.html for "demo" returned ZERO
            // matches, so the page had no demo path at all.
            //
            // Seeded at the DATA layer, not the render layer. Everything on
            // both tabs is derived from the four locals below, so replacing them
            // lets the real updateCompetencies / renderChapters /
            // updateAchievements run exactly as they do for a real student —
            // a demo that exercises the shipping code rather than a parallel
            // set of painted values that can drift from it.
            //
            // Render-only by construction: the four values are function-local, computed
            // from the stores and never written back, so nothing here can
            // reach localStorage, Firestore or the research export. Mock
            // teams leaking into real data would have to be purged.
            if (isProgressDemoMode()) {
                const seed = buildProgressDemoData();
                evidence = seed.evidence;
                grades = seed.grades;
                completedSet = seed.completedSet;
                inProgress = seed.inProgress;
                openWords = 0;
                // Said under the numbers, which sit beside the visitor's own
                // team name.
                const demoNote = document.getElementById('progress-demo-note');
                if (demoNote) demoNote.hidden = false;
            }

            const completedScenarios = new Set();
            completedSet.forEach((id) => { if (!isPractice(id)) completedScenarios.add(id); });
            evidence.forEach(r => {
                if (r.scenarioId && !isPractice(r.scenarioId)) completedScenarios.add(r.scenarioId);
            });
            const totalScenarios = completedScenarios.size;

            // Words actually handed in. A team that ran out of time in a story
            // read "0" above a Journey that offers the report it did hand in.
            const totalWords = evidence.reduce((sum, r) => sum + (r.wordCount || 0), openWords);

            // Journey chapters: completed first (evidence-backed entries
            // keep their real session date), then marker-only completions,
            // then still-open runs.
            // An unknown date stays NULL all the way to the row, which
            // prints the status with no date. Date.now() would be a claim,
            // not a placeholder: a device-switched
            // student (whose every record is synthesized from the team docs)
            // would read six weeks of chapters all "Completed • today", and a
            // marker-only completion would carry the same false stamp.
            const chapters = [];
            evidence.forEach(r => {
                if (r.scenarioId && !chapters.some(c => c.scenario === r.scenarioId)) {
                    chapters.push({ scenario: r.scenarioId, completed: true, timestamp: r.timestamp || null });
                }
            });
            completedSet.forEach(scenarioId => {
                if (!chapters.some(c => c.scenario === scenarioId)) {
                    // marsvet-completed-scenarios stores ids only — no date exists.
                    chapters.push({ scenario: scenarioId, completed: true, timestamp: null });
                }
            });
            inProgress.forEach(c => {
                // Never render an "In Progress" chapter for a scenario that
                // already has a completed chapter above (e.g. a local partial
                // run of a scenario the team finished on another device).
                if (chapters.some(x => x.scenario === c.scenario)) return;
                chapters.push({ scenario: c.scenario, completed: false, timestamp: c.timestamp || null });
            });
            // The stories in the order the team did them. A week the student
            // missed, or did on another phone, comes from the team's record
            // and stood after the later weeks of the phone's own.
            const doneAt = (c) => (c.timestamp ? new Date(c.timestamp).getTime() : Infinity);
            chapters.sort((a, b) => (b.completed - a.completed) || (doneAt(a) - doneAt(b)));

            // Update stats. Each KPI is a bare number visually; name it by
            // itself and its label, so a screen reader announces the value
            // and what it counts as a single phrase ("3 Scenarios"). It points
            // at the label and does not copy its words: this runs before the
            // page is translated, and a copy stayed English on a Greek page.
            const setStat = (valueId, labelId, value) => {
                const el = document.getElementById(valueId);
                if (!el) return;
                el.textContent = value;
                el.setAttribute('aria-labelledby', `${valueId} ${labelId}`);
            };
            setStat('stat-scenarios', 'stat-scenarios-label', totalScenarios);
            setStat('stat-words', 'stat-words-label', totalWords.toLocaleString());

            // Calculate impact score: teacher story-impact grades, plus a
            // per-session component weighted by the QUALITY of the submitted
            // work (see sessionQualityFactor). The old flat "+5 per
            // completed scenario" paid full impact for an empty or gibberish
            // run; now a session only earns impact in proportion to what the
            // integration check scored at submission.
            let impactScore = 0;
            grades.forEach(g => {
                if (g.storyImpact === 'excellent') impactScore += 10;
                else if (g.storyImpact === 'good') impactScore += 7;
                else if (g.storyImpact === 'adequate') impactScore += 4;
                else if (g.storyImpact === 'needs_work') impactScore += 2;
            });
            evidence.forEach(r => {
                impactScore += Math.round(5 * sessionQualityFactor(r));
            });
            setStat('stat-impact', 'stat-impact-label', impactScore);

            // Update competency bars
            updateCompetencies(grades, totalWords, evidence);

            // Update chapters
            renderChapters(chapters, grades);

            // Update achievements
            updateAchievements(totalScenarios, totalWords);

            // Render feedback
            renderFeedback(grades, gradesFailed);
        }

        /**
         * Per-session quality on a 0–1 scale, from the evidence the app
         * persists at submission: the CASES integration score when a check
         * ran, otherwise the session's composite performance score. The score is
         * what keeps Impact and Professionalism honest — a gibberish run
         * floors near zero, a genuine run earns its real value.
         */
        function sessionQualityFactor(record) {
            const q = (record && typeof record.integrationScore === 'number')
                ? record.integrationScore
                : ((record && record.compositeScore) || 0);
            return Math.max(0, Math.min(1, q / 100));
        }

        function updateCompetencies(grades, totalWords, evidence) {
            // Two bars were removed, not zeroed.
            //
            //     technical     = grades.reduce(... g.accuracy ...) * 8
            //     collaboration = grades.reduce(... g.collaboration ...) * 8
            //
            // `grades` has had no writer since the rubric modal went, so both evaluated to 0 for
            // every real student on every visit — a permanent "Beginner" badge
            // against a child's collaboration, with no way to change it.
            const communication = Math.min(100, (totalWords / 50));
            document.getElementById('name-communication').textContent = tProg('progress.comp.communication', 'Words written');
            // Professionalism: up to 10 points per completed session, scaled
            // by the quality of the work that session actually submitted
            // (was a flat 10 per completion — professional credit for typing
            // anything at all), plus teacher completeness grades.
            const sessionPoints = evidence.reduce((sum, r) => sum + (10 * sessionQualityFactor(r)), 0);
            let professional = Math.min(100, sessionPoints + grades.reduce((sum, g) => sum + (g.completeness || 0), 0) * 5);

            // Update bars (set both the visual width and the progressbar
            // aria-valuenow so assistive tech reports the same level).
            const setBar = (id, value) => {
                const el = document.getElementById(id);
                if (!el) return;
                el.style.width = `${value}%`;
                el.setAttribute('aria-valuenow', String(Math.round(value)));
            };
            setBar('bar-communication', communication);
            setBar('bar-professional', professional);

            // Update levels — each level routes through tProg (module
            // scope) so the badge reads in the active language.
            const getLevel = (score) => {
                if (score >= 80) return tProg('progress.level.expert', 'Expert');
                if (score >= 60) return tProg('progress.level.proficient', 'Proficient');
                if (score >= 40) return tProg('progress.level.competent', 'Competent');
                if (score >= 20) return tProg('progress.level.developing', 'Developing');
                return tProg('progress.level.beginner', 'Beginner');
            };

            document.getElementById('level-professional').textContent = getLevel(professional);
        }

        function renderChapters(chapters, grades) {
            const container = document.getElementById('chapter-list');

            if (chapters.length === 0) {
                const emptyMsg = tProg('progress.empty.journey',
                    'Start a scenario to begin your journey!');
                const ctaLabel = tProg('progress.empty.journey.cta', 'Pick a scenario →');
                container.innerHTML = `
                    <div class="empty-state">
                        <div class="empty-state-icon"><span class="micon micon-book-open-text" aria-hidden="true"></span></div>
                        <p>${emptyMsg}</p>
                        <a href="index.html?view=scenarios" class="btn-link" style="display: inline-block; margin-top: 12px; padding: 8px 16px; background: var(--primary); color: white; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 0.9rem;">${ctaLabel}</a>
                    </div>
                `;
                return;
            }

            // Story-impact quote bank, keyed by the grade's storyImpact
            // bucket. Each entry routes through tProg so the quote
            // reads in the active language.
            const impactKey = (bucket) => 'progress.impact.' + bucket;
            const impactFallbacks = {
                'excellent': '"Your exceptional work made a real difference. The team leader noted your professionalism."',
                'good': '"Good work! The situation was handled well and trust was maintained."',
                'adequate': '"Task completed. Some areas noted for follow-up."',
                'needs_work': '"Your mentor provided guidance: Every challenge is a learning opportunity."'
            };

            const tChapterLabel = (idx, scenarioName) => {
                // "Chapter N:" prefix + scenario name. Two i18n keys
                // because the colon spacing differs between EN ("Chapter
                // 1:") and EL ("Κεφάλαιο 1:") only in tone, not punctuation.
                const prefix = tProg('progress.chapter.prefix', 'Chapter');
                const fallbackName = tProg('progress.chapter.unnamed', 'Story Scenario');
                return `${prefix} ${idx + 1}: ${scenarioName || fallbackName}`;
            };

            container.innerHTML = chapters.map((ch, idx) => {
                const gradeForScenario = grades.find(g => g.scenario === ch.scenario);
                const impact = gradeForScenario?.storyImpact
                    ? tProg(impactKey(gradeForScenario.storyImpact), impactFallbacks[gradeForScenario.storyImpact])
                    : null;

                // "Review submissions" must actually show them. The completed
                // scenario card promises "you can re-read your submissions"
                // and lands here — but chapter rows were inert labels, and no
                // surface on the progress page rendered the written work at all. The
                // reports live in marsvet-responses (the same team-truth-first
                // values the completion screen resolved; watcher devices carry
                // them too via the finalize stash), so a completed chapter now
                // expands to read them.
                // An unfinished one lists the reports the team has sent: the
                // lesson's end screen sends the student here to check them.
                const reports = reportsForScenario(ch.scenario, !ch.completed);
                const reportsHtml = reports.length ? `
                        <button type="button" class="chapter-reports-toggle" aria-expanded="false"
                            data-reports="ch-reports-${idx}" data-on-click="toggleChapterReports(this.dataset.reports, this)">${tProg('progress.chapter.readReports', 'Read your reports')} (${reports.length})</button>
                        <div id="ch-reports-${idx}" class="chapter-reports" style="display:none;">
                            ${reports.map(r => `
                                <div class="chapter-report">
                                    <div class="chapter-report-label">${tProg('progress.chapter.station', 'Station')} ${r.loc + 1}</div>
                                    <div class="chapter-report-text" lang="en">${escHtml(r.text)}</div>
                                </div>`).join('')}
                        </div>` : '';

                const status = ch.completed ? 'completed' : 'current';
                const statusLabel = ch.completed
                    ? tProg('progress.chapter.completed', 'Completed')
                    : tProg('progress.chapter.inProgress', 'In Progress');
                // prefer the 160x100 .scene-thumb of the
                // scenario's scene illustration over the legacy emoji
                // icon. Derive the sceneId from the scenario id string
                // (`hvac-refrigeration-NN` or `tourism-NN`); falls
                // through to the emoji if the format isn't recognised
                // or the scene asset doesn't exist.
                const sceneId = sceneIdForChapterScenario(ch.scenario);
                const iconHtml = sceneId
                    ? `<div class="scene-thumb${ch.completed ? ' done' : ''}" aria-hidden="true"><img src="assets/scenes/${sceneId}.svg" alt=""></div>`
                    : `<div class="chapter-icon">${ch.completed ? '<span class="micon micon-circle-check" aria-hidden="true"></span>' : '<span class="micon micon-map-pin" aria-hidden="true"></span>'}</div>`;

                // Toggle the document's locale on toLocaleDateString to
                // match the active language ("28/5/2026" stays the same
                // shape, but month/day word formats like "May 28, 2026"
                // would otherwise stay English).
                const dateLocale = (window.LoginI18n && window.LoginI18n.getLanguage() === 'el')
                    ? 'el-GR' : 'en-GB';
                // A chapter whose date is genuinely unknown shows the status
                // alone. Printing today's date instead is not a neutral
                // fallback — it tells the student their week-1 scenario was
                // finished earlier today.
                const chDate = new Date(ch.timestamp == null ? NaN : ch.timestamp);
                const dateStr = isNaN(chDate.getTime()) ? '' : chDate.toLocaleDateString(dateLocale);

                return `
                    <div class="chapter-item ${status}" data-scenario="${String(ch.scenario || '').replace(/"/g, '&quot;')}">
                        ${iconHtml}
                        <div class="chapter-content">
                            <div class="chapter-title">${tChapterLabel(idx, escHtml(scenarioTitleForId(ch.scenario)))}</div>
                            <div class="chapter-desc">${dateStr ? `${statusLabel} • ${dateStr}` : statusLabel}</div>
                            ${impact ? `<div class="chapter-impact">${impact}</div>` : ''}
                            ${reportsHtml}
                        </div>
                    </div>
                `;
            }).join('');
        }

        function escHtml(s) {
            return MV.html.escape(s);
        }

        // Saved responses for one scenario, one entry per
        // station: `${scenarioId}-locN` keys written by the app's submit path
        // (and, on non-writer devices, by the finalize listener's team-text
        // stash). Structured-blob side keys are skipped. `sentOnly`: what
        // reached the team's record, not what this device keeps.
        function reportsForScenario(scenarioId, sentOnly) {
            try {
                const all = sentOnly ? {} : safeParseStored('marsvet-responses', {});
                const bag = (all && all[scenarioId]) || {};
                const keyRe = new RegExp('^' +
                    String(scenarioId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-loc(\\d+)$');
                const reports = Object.keys(bag)
                    .map(k => { const m = keyRe.exec(k); return m ? { loc: +m[1], text: String(bag[k] || '') } : null; })
                    .filter(r => r && r.text.trim());
                const lb = window.LeaderboardSystem;
                const team = lb && lb.getTeamSubmissionTruth && lb.getTeamSubmissionTruth().get(scenarioId);
                for (const report of (team && team.reports) || []) {
                    if (!reports.some(r => r.loc === report.loc)) reports.push(report);
                }
                return reports.sort((a, b) => a.loc - b.loc);
            } catch (e) { return []; }
        }

        window.toggleChapterReports = function (id, btn) {
            const el = document.getElementById(id);
            if (!el) return;
            const open = el.style.display !== 'none';
            el.style.display = open ? 'none' : '';
            if (btn) btn.setAttribute('aria-expanded', String(!open));
        };

        /**
         * map a scenario id (`hvac-refrigeration-NN`,
         * `tourism-NN`) to one of the 6 shipped scene illustrations.
         * Mirrors ARHotspots.getSceneIdForLocation but inlined here so
         * student-progress.html doesn't need to depend on the AR
         * module (it doesn't run the AR pipeline).
         */
        /**
         * Localised display title for a scenario id — the Journey list used
         * to print the raw id ("Chapter 1: hvac-refrigeration-01"). Resolves
         * against the scenario catalogue (loaded below) in the active
         * language; falls back to the raw id if the catalogue is missing.
         */
        function scenarioTitleForId(scenarioId) {
            try {
                if (typeof SCENARIOS_DATA !== 'undefined' && SCENARIOS_DATA) {
                    const lang = (window.LoginI18n && window.LoginI18n.getLanguage()) || 'en';
                    for (const spec of Object.values(SCENARIOS_DATA)) {
                        const s = ((spec && spec.scenarios) || []).find(x => x && x.id === scenarioId);
                        if (s && s.name) {
                            if (typeof s.name === 'string') return s.name;
                            return s.name[lang] || s.name.en || scenarioId;
                        }
                    }
                }
            } catch (e) { /* fall through to the raw id */ }
            return scenarioId || '';
        }

        // How many locations of the scenario carry a writing task — the
        // completion bar the team-truth synthesis measures against. null when
        // the catalogue cannot answer (unknown id, data not loaded).
        function writingLocationCountFor(scenarioId) {
            try {
                if (typeof SCENARIOS_DATA === 'undefined' || !SCENARIOS_DATA) return null;
                for (const spec of Object.values(SCENARIOS_DATA)) {
                    const s = ((spec && spec.scenarios) || []).find(x => x && x.id === scenarioId);
                    if (s && Array.isArray(s.locations)) {
                        const n = s.locations.filter(l => l && l.writingTask).length;
                        return n > 0 ? n : null;
                    }
                }
            } catch (e) { /* unknown */ }
            return null;
        }

        function sceneIdForChapterScenario(scenarioId) {
            if (!scenarioId) return null;
            const hvac = /^hvac-refrigeration-0?(\d+)/i.exec(scenarioId);
            const tour = /^tourism-0?(\d+)/i.exec(scenarioId);
            const order = {
                hvac: ['hvac-walk-in-cooler', 'hvac-condenser-rooftop', 'hvac-service-panel'],
                tourism: ['tourism-hotel-reception', 'tourism-restaurant-dining', 'tourism-kitchen-pass']
            };
            if (hvac) return order.hvac[(parseInt(hvac[1], 10) - 1 + 9999) % order.hvac.length];
            if (tour) return order.tourism[(parseInt(tour[1], 10) - 1 + 9999) % order.tourism.length];
            return null;
        }

        /**
         * KEYED, not indexed.
         *
         * updateAchievements() walked `document.querySelectorAll('.achievement')` and assigned
         * by POSITION (`achievements[3]`), so removing any tile silently
         * re-points every one after it — a student earning "Word Smith" and
         * being shown "On Target". Three tiles were removed here (Team Player,
         * On Target, Vocabulary Master): all three tested `grades`, which has
         * had no writer since the rubric modal was removed, so they could
         * never unlock for any real student. Keying on `data-achv` means the
         * next removal cannot repeat that.
         */
        function updateAchievements(scenarios, words) {
            const earn = (key) => {
                const el = document.querySelector(`.achievement[data-achv="${key}"]`);
                if (!el) return;
                el.classList.remove('locked');
                el.classList.add('earned');
                el.setAttribute('data-i18n-aria-label', 'progress.achv.earned');
                el.setAttribute('aria-label', tProg('progress.achv.earned', 'Earned'));
            };
            if (scenarios >= 1) earn('firstSteps');   // First Steps
            if (words >= 500) earn('wordSmith');      // Word Smith
            if (scenarios >= 5) earn('risingStar');   // Rising Star
        }

        function renderFeedback(grades, gradesFailed) {
            const container = document.getElementById('feedback-list');
            if (gradesFailed) {
                container.textContent = tProg('progress.feedbackFailed', 'Could not load your grades. Please try again.');
                return;
            }
            const seen = new Set();
            const feedbackGrades = grades.slice().reverse().filter(g => {
                if (!g.feedback && !g.letterGrade) return false;
                if (!g.scenario || g.locationIndex == null) return true;
                const key = g.scenario + '::' + g.locationIndex;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });

            if (feedbackGrades.length === 0) {
                container.innerHTML = `
                    <div class="empty-state">
                        <div class="empty-state-icon"><span class="micon micon-message-circle" aria-hidden="true"></span></div>
                        <p>${tProg('progress.empty.feedback', 'Your grade and your teacher’s comments appear here once they have marked your team’s report.')}</p>
                    </div>
                `;
                return;
            }

            const impacts = {
                'excellent': tProg('progress.feedbackImpact.excellent', 'Outstanding impact — your work met a professional standard.'),
                'good': tProg('progress.feedbackImpact.good', 'Positive impact — solid professional conduct.'),
                'adequate': tProg('progress.feedbackImpact.adequate', 'Partial impact — some areas to develop.'),
                'needs_work': tProg('progress.feedbackImpact.needs_work', 'Limited impact — keep developing your skills.')
            };

            container.innerHTML = feedbackGrades.map(g => `
                <div class="feedback-card">
                    <div class="feedback-header">
                        <span class="feedback-scenario">${g.scenario ? escHtml(scenarioTitleForId(g.scenario)) : 'Scenario'}${Number.isInteger(g.locationIndex)
                            ? `<span class="feedback-station">${tProg('progress.chapter.station', 'Station')} ${g.locationIndex + 1}</span>` : ''}</span>
                        ${g.letterGrade ? `<span class="feedback-grade">${escHtml(g.letterGrade)}</span>` : ''}
                    </div>
                    ${g.feedback ? `<div class="feedback-text">"${escHtml(g.feedback)}"</div>` : ''}
                    ${g.storyImpact ? `<div class="feedback-impact">${impacts[g.storyImpact]}</div>` : ''}
                </div>
            `).join('');
        }

        // Initialize
        document.addEventListener('DOMContentLoaded', loadStudentData);
        document.addEventListener('DOMContentLoaded', leaveCorrectedPaperArm);
