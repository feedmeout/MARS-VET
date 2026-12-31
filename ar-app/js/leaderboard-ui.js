/**
 * MARS-VET Leaderboard UI — v8 (Premium Redesign)
 * Teacher: purple gradient table, color-coded scores, distinct metric bars,
 *          trend pills, health badges with text + pulsing dots, quick-stat pills.
 * Student: same logic, updated lb8- class prefix.
 */

const LeaderboardUI = {

    // Resolve an i18n key against whichever translator is on the page:
    // app.js exposes window.i18nT; the student-progress page only loads
    // login-i18n.js (window.LoginI18n). Falls back to the English literal.
    // Full literal key for an achievement's localized name. Kept as a
    // helper so call sites pass an expression: the i18n coverage scanner
    // reads single-quoted literals in translator calls, and a concatenated
    // key inside one would scan as a half-key. The definitions themselves
    // are covered by the both-languages table test.
    _achNameKey(id) {
        return 'leaderboard.ach.' + id + '.name';
    },

    _t(key, fallback) {
        if (typeof window.i18nT === 'function') return window.i18nT(key, fallback);
        return MV.i18n.loginT(key, fallback);
    },

    // HTML-escape untrusted strings (team names come from Firestore, which is
    // anonymous-writable) before interpolating into innerHTML. Without the escape a
    // team named e.g. `<img src=x onerror=...>` would execute in the teacher's
    // leaderboard view.
    _esc(s) {
        return MV.html.escape(s);
    },

    // ========================================
    // STUDENT VIEW (same logic, lb8- prefix)
    // ========================================

    renderStudentDashboard(containerId, options = {}) {
        const container = document.getElementById(containerId);
        if (!container) return;

        // Remember the render's inputs so toggleLeaderboard() can re-render
        // with the SAME options. Re-rendering with {} dropped the teamId on
        // pages where window.app doesn't exist (student-progress.html), which
        // bounced the whole dashboard into the "Join a team" empty state —
        // with no Show Rankings button left to undo the hide.
        this._lastStudentRender = { containerId, options };

        let teamId = options.teamId || window.app?.teamName;
        const demoModeEnabled = LeaderboardSystem.isDemoModeEnabled();

        if (demoModeEnabled) {
            if (!LeaderboardSystem.hasMockData()) {
                LeaderboardSystem.loadMockData(8);
            }
            const stored = LeaderboardSystem.getStoredData();
            const teamIds = Object.keys(stored.teams || {});
            if (teamIds.length > 0) {
                // The student's own team when the sample holds it (the platform
                // demo's sample is the demo classes' teams, Team Demo among
                // them); otherwise the third, as before. The profile said
                // "Team Demo" over a ranking that marked "Arctic Explorers
                // (You)".
                const own = teamId ? teamIds.find((id) => id === teamId
                    || (stored.teams[id] && stored.teams[id].teamName === teamId)) : null;
                teamId = own || teamIds[Math.min(2, teamIds.length - 1)];
            }
        } else {
            if (!teamId) {
                container.innerHTML = this._renderEmpty(this._t('leaderboard.empty.joinTeam', 'Join a team to see your dashboard'));
                return;
            }
            // NOTE: no synchronous hasTeamData() bail here — the team's data
            // can live in the published class snapshot (classLeaderboards),
            // which only the async fetch below can see. The truthful empty
            // state is decided after the fetch (see dataPromise.then).
        }

        if (!teamId) {
            container.innerHTML = this._renderEmpty(this._t('leaderboard.empty.noData', 'No team data available'));
            return;
        }

        container.innerHTML = this._renderLoading();

        // Weekly-snapshot mode: read from a per-ISO-week cache so the
        // rankings stay stable for the whole week (no live shifts while
        // a teacher is still grading). Falls through to live data the
        // first time a given week is rendered, then caches the result.
        const useSnapshot = options.weeklySnapshot === true && !demoModeEnabled;
        const dataPromise = useSnapshot
            ? LeaderboardSystem.getWeeklySnapshot(teamId)
            : Promise.all([
                LeaderboardSystem.getAdjacentTeams(teamId),
                LeaderboardSystem.getTeamAchievements(teamId)
            ]).then(([leaderboardData, achievements]) => ({ leaderboardData, achievements, snapshotAt: null }));

        dataPromise.then(({ leaderboardData, achievements, snapshotAt }) => {
            if (!demoModeEnabled && (!leaderboardData || !leaderboardData.currentTeam)) {
                // Be truthful about WHY it's empty: if scenarios were completed
                // but no performance data was recorded (guest mode collects
                // nothing), say that — "complete sessions" would be misleading
                // advice to a student who already completed one.
                // Reports sent, standings not published yet: say that first.
                const sent = typeof LeaderboardSystem.hasSentReports === 'function' &&
                    LeaderboardSystem.hasSentReports();
                const untracked = typeof LeaderboardSystem.hasUntrackedCompletions === 'function' &&
                    LeaderboardSystem.hasUntrackedCompletions();
                container.innerHTML = this._renderEmpty(sent
                    ? this._t('leaderboard.notYetCounted', 'Your newest work is not in the standings yet — your teacher publishes them after the lesson.')
                    : untracked
                    ? this._t('progress.empty.leaderboard.untracked', 'Your completed scenarios have no recorded performance data — sessions played as a guest are not tracked. Complete a new session with data collection enabled to see your standing.')
                    : this._t('progress.empty.leaderboard', "Complete sessions to see your team's performance!"));
                return;
            }
            const prefs = LeaderboardSystem.getPreferences();
            // Sample data is an example class, not the student's run: in the
            // platform demo a sample
            // team was marked "(You)" ("The Innovators (You)", "Arctic
            // Explorers (You)") under a header reading "Team Demo", with 71%
            // and "+4% from last session" after a run that scored 21% and 36%.
            // The note says what the board is; a sample team is "(You)" only
            // when it carries the student's own team name.
            const demoNote = demoModeEnabled ? `<div class="lb8-demo-note">${this._t('leaderboard.demo.note', 'Example of a class leaderboard: the numbers are sample data, not from your run.')}</div>` : '';
            const viewOptions = demoModeEnabled
                ? Object.assign({}, options, { sampleOnly: true, ownTeamName: options.teamId || window.app?.teamName || null })
                : options;
            const snapshotNote = snapshotAt
                // `undefined` as the locale follows the DEVICE, not the
                // app's EN/EL toggle, so the one date token came out in the
                // other language inside an otherwise translated sentence:
                // «… τελευταία ενημέρωση Aug 19» on an English-imaged tablet
                // reading Greek, which is the likely direction in a Greek
                // school since the toggle defaults to 'en'. Same two lines
                // student-progress.html already uses for its chapter dates.
                ? `<div class="lb8-snapshot-note">${this._t('leaderboard.snapshot.note', 'Class leaderboard · weekly snapshot, last updated {date}').replace('{date}', new Date(snapshotAt).toLocaleDateString(this._dateLocale(), { month: 'short', day: 'numeric' }))}</div>`
                : '';
            container.innerHTML = demoNote + snapshotNote + this._buildStudentView(leaderboardData, achievements, prefs, viewOptions);
        }).catch(error => {
            console.error('[LeaderboardUI] Error:', error);
            container.innerHTML = this._renderEmpty(this._t('leaderboard.error.dashboard', 'Failed to load dashboard'));
        });
    },

    /**
     * Class standings for a student whose team has no AR sessions — a
     * PAPER-arm student, who never appears in the adjacent-teams view built
     * from AR play data. Reads the ranked class list from getAllTeams()
     * (sourced from the teacher-published classLeaderboards snapshot — no
     * local play data required) and shows the SAME window the AR view shows:
     * the student's own team (options.teamName) and the one team on either
     * side of it, the others pseudonymised. A student whose team is not in the
     * published list sees no other team at all — the full standings are the
     * teacher's view, in both arms. Init LeaderboardSystem with the class NAME
     * (no teamId) before the call so the snapshot resolves.
     */
    async renderClassStandings(containerId, options = {}) {
        const container = document.getElementById(containerId);
        if (!container) return;
        container.innerHTML = this._renderLoading();
        try {
            const teams = await LeaderboardSystem.getAllTeams();
            const list = Array.isArray(teams) ? teams.slice() : [];
            if (!list.length) {
                container.innerHTML = this._renderEmpty(this._t('paper.standings.empty',
                    'Class standings will appear here once your teacher publishes them.'));   // Calm, nothing to do but wait
                return;
            }
            list.sort((a, b) => (a.rank || 999) - (b.rank || 999) || (b.compositeScore || 0) - (a.compositeScore || 0));
            const mine = (options.teamName || options.teamId || '').toString();
            const isMineTeam = (team) => !!mine && (team.teamName === mine || team.teamId === mine);
            // The SAME window the AR arm shows (getAdjacentTeams, range 1):
            // the student's own team and the one team on either side. The
            // paper view must not list the whole class: the two arms would see
            // different social-comparison information and the leaderboard
            // would stop being the same manipulation in both. A team missing from
            // the published list has no position to centre a window on, and
            // showing the whole class instead would hand that student the
            // teacher's view — so it sees no other team.
            const at = list.findIndex(isMineTeam);
            if (at === -1) {
                container.innerHTML = this._renderEmpty(this._t('paper.standings.notListed',
                    "Your team's standing will appear here once your teacher publishes it."));   // Calm, nothing to do but wait
                return;
            }
            const start = Math.max(0, at - 1);
            const end = Math.min(list.length - 1, at + 1);
            let others = 0;
            const rows = list.slice(start, end + 1).map((team, k) => {
                const rank = team.rank || (start + k + 1);
                const isMine = isMineTeam(team);
                // The SAME anonymity contract the AR arm enforces:
                // getAdjacentTeams names only your own team and labels the
                // others from ANONYMOUS_NAMES in window order.
                const anon = LeaderboardSystem.ANONYMOUS_NAMES;
                const name = this._esc(isMine
                    ? (team.teamName || team.teamId || '')
                    : anon[(others++) % anon.length]);
                return `<div class="lb8-rank-row ${isMine ? 'lb8-rank-row--you' : ''}">
                        <span class="lb8-rank-num">${team.pending ? '–' : '#' + rank}</span>
                        <span class="lb8-rank-name">${name}${isMine ? this._t('leaderboard.you', ' (You)') : ''}</span>
                        <span class="lb8-rank-score">${this._scoreLabel(team)}</span>
                    </div>`;
            }).join('');
            const range = this._t('leaderboard.standing.range', '(Teams {start}-{end} of {total})')
                .replace('{start}', start + 1).replace('{end}', end + 1).replace('{total}', list.length);
            container.innerHTML = `<div class="lb8-card">
                <h4 class="lb8-card-title">${this._t('paper.standings.title', 'Class standings')} <span class="lb8-muted">${range}</span></h4>
                <div class="lb8-rankings">${rows}</div>
            </div>`;
        } catch (e) {
            console.error('[LeaderboardUI] renderClassStandings error:', e);
            container.innerHTML = this._renderError(this._t('leaderboard.error.dashboard', 'Failed to load dashboard'));
        }
    },

    _scoreLabel(team) {
        if (team.pending) return this._t('leaderboard.pending', 'Pending');
        const pct = Math.round(Number(team.compositeScore) || 0) + '%';
        if (!team.paper) return pct;
        return (team.provisional ? this._t('leaderboard.participation', 'Participation')
            : this._t('leaderboard.writing', 'Writing')) + ' ' + pct;
    },

    _buildStudentView(data, achievements, prefs, options) {
        const { currentTeam, adjacentTeams, totalTeams, visibleRange } = data;
        if (!currentTeam) return this._renderEmpty(this._t('leaderboard.empty.noDataYet', 'No team data available'));
        // Team Achievements also live on the progress page's Growth tab; the
        // Standings tab passes showAchievements:false to avoid showing the same
        // badge grid twice. Defaults to shown for any other caller.
        const showAchievements = !options || options.showAchievements !== false;
        // Demo sample data (renderStudentDashboard): an example class, so
        // the standings are "Class standings", and the highlighted sample
        // team is "(You)" only when it carries the student's own team name.
        const sampleOnly = !!(options && options.sampleOnly);
        const markYou = (team) => !!team.isCurrentTeam
            && (!sampleOnly || (!!options.ownTeamName && team.displayName === options.ownTeamName));

        const trend = LeaderboardSystem.getTrendIndicator(currentTeam.progressDelta);
        const delta = currentTeam.progressDelta;
        const chips = this._weightChips(currentTeam);

        return `
            <div class="lb8-student">
                ${currentTeam.pending ? this._renderEmpty(currentTeam.localAhead
                    ? this._t('leaderboard.notYetCounted', 'Your newest work is not in the standings yet — your teacher publishes them after the lesson.')
                    : this._t('leaderboard.pending', 'Pending')) : `
                <!-- Score card -->
                <div class="lb8-score-card">
                    <div class="lb8-score-ring">
                        <svg viewBox="0 0 100 100">
                            <circle class="lb8-ring-bg" cx="50" cy="50" r="45"/>
                            <circle class="lb8-ring-fill" cx="50" cy="50" r="45"
                                style="stroke-dasharray: ${currentTeam.compositeScore * 2.83} 283"/>
                        </svg>
                        <div class="lb8-ring-label">
                            <span class="lb8-ring-num">${currentTeam.compositeScore}</span>
                            <span class="lb8-ring-pct">%</span>
                        </div>
                    </div>
                    <div class="lb8-score-info">
                        ${currentTeam.sessionCount > 1 && delta != null ? `
                        <div class="lb8-trend lb8-trend--${trend.class}">
                            ${trend.symbol} ${delta >= 0 ? '+' : ''}${delta}% ${this._t('leaderboard.trend.fromLast', 'from last session')}
                        </div>
                        <div class="lb8-encouragement">
                            ${delta > 0 ? this._t('leaderboard.enc.up', 'Great improvement! Keep it up!') : delta < -5 ? this._t('leaderboard.enc.down', 'Every team has challenges. Focus on collaboration!') : this._t('leaderboard.enc.flat', 'Consistent performance! Push even higher!')}
                        </div>
                        ` : ''}
                        <div class="lb8-done-stat" title="${this._t('leaderboard.done.title', 'Inspection experiences your team has completed')}">${this._t((currentTeam.sessionCount === 1) ? 'leaderboard.done.one' : 'leaderboard.done.other', (currentTeam.sessionCount === 1) ? '✓ {n} experience completed' : '✓ {n} experiences completed').replace('{n}', currentTeam.sessionCount || 0)}</div>
                        ${currentTeam.localAhead ? `
                        <div class="lb8-not-yet-counted">
                            ${this._t('leaderboard.notYetCounted', 'Your newest work is not in the standings yet — your teacher publishes them after the lesson.')}
                        </div>` : ''}
                        <button class="lb8-btn-text" data-on-click="LeaderboardUI.toggleLeaderboard()">
                            ${prefs.showLeaderboard ? this._t('leaderboard.rankings.hide', 'Hide Rankings') : this._t('leaderboard.rankings.show', 'Show Rankings')}
                        </button>
                    </div>
                </div>

                <!-- Metrics breakdown -->
                <div class="lb8-card">
                    <h4 class="lb8-card-title">${this._t('leaderboard.breakdown.title', 'Performance Breakdown')}</h4>
                    <div class="lb8-metrics">
                        ${this._metricRow(this._t('leaderboard.metric.wordCount', 'Word Count'), currentTeam.breakdown?.wordCount, chips.wordCount)}
                        ${this._metricRow(this._t('leaderboard.metric.turnBalance', 'Turn Balance'), currentTeam.breakdown?.turnBalance, chips.turnBalance)}
                        ${currentTeam.breakdown?.infoSharingMeasurable === false
                            ? this._metricRawRow(this._t('leaderboard.metric.infoSharing', 'Info Sharing'), this._t('leaderboard.notScored', 'Not scored'))
                            : this._metricRow(this._t('leaderboard.metric.infoSharing', 'Info Sharing'), currentTeam.breakdown?.infoSharing, chips.infoSharing)}
                        ${/* Consensus is a FLAT +15 bonus in the engine
                            (LeaderboardSystem.METRICS_WEIGHTS.consensusBonus),
                            not a weighted 15% component — the chip must say so. */''}
                        ${this._metricRow(this._t('leaderboard.metric.consensus', 'Consensus'), currentTeam.breakdown?.consensusReached ? 100 : 0, chips.consensus)}
                    </div>
                    <!-- Additional research metrics (displayed for transparency,
                         deliberately NOT part of the composite score — they are
                         process signals, not achievement signals) -->
                    <div class="lb8-metrics-extra">
                        <div class="lb8-metrics-extra-heading">${this._t('leaderboard.extra.heading', 'Additional signals (not scored)')}</div>
                        ${this._metricRawRow(this._t('leaderboard.extra.ttfi', 'Time to first input'), this._formatSeconds(currentTeam.breakdown?.timeToFirstInput), this._t('leaderboard.extra.ttfiNote', 'Faster = ready to engage sooner'))}
                        ${this._metricRawRow(this._t('leaderboard.extra.hints', 'Hints used'), currentTeam.breakdown?.hintsUsed, this._t('leaderboard.extra.hintsNote', 'Using hints is a learning behaviour, not a penalty'))}
                    </div>
                </div>

                `}
                <!-- Rankings (togglable) -->
                ${prefs.showLeaderboard ? `
                    <div class="lb8-card">
                        <h4 class="lb8-card-title">${sampleOnly ? this._t('paper.standings.title', 'Class standings') : this._t('leaderboard.standing.title', 'Your Standing')} <span class="lb8-muted">${this._t('leaderboard.standing.range', '(Teams {start}-{end} of {total})').replace('{start}', visibleRange.start).replace('{end}', visibleRange.end).replace('{total}', totalTeams)}</span></h4>
                        <div class="lb8-rankings">
                            ${[{ ...currentTeam, displayName: currentTeam.teamName, isCurrentTeam: true }, ...adjacentTeams]
                                .sort((a, b) => (a.rank || Infinity) - (b.rank || Infinity))
                                .map(team => `
                                    <div class="lb8-rank-row ${team.isCurrentTeam ? 'lb8-rank-row--you' : ''}">
                                        <span class="lb8-rank-num">${team.pending ? '–' : '#' + team.rank}</span>
                                        <span class="lb8-rank-name">${this._esc(team.displayName)}${markYou(team) ? this._t('leaderboard.you', ' (You)') : ''}</span>
                                        <span class="lb8-rank-score">${this._scoreLabel(team)}</span>
                                    </div>
                                `).join('')}
                        </div>
                    </div>
                ` : ''}

                <!-- Achievements (suppressed on the Standings tab — shown on Growth) -->
                ${showAchievements ? `
                <div class="lb8-card">
                    <h4 class="lb8-card-title">${this._t('leaderboard.achievements.title', 'Team Achievements')}</h4>
                    <div class="lb8-badges">
                        ${Object.values(LeaderboardSystem.ACHIEVEMENTS).map(ach => {
                            const earned = achievements.some(a => a.id === ach.id);
                            return `
                                <div class="lb8-badge ${earned ? 'lb8-badge--earned' : 'lb8-badge--locked'}">
                                    <span class="lb8-badge-icon">${ach.icon}</span>
                                    <span class="lb8-badge-name">${this._t(this._achNameKey(ach.id), ach.name)}</span>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
                ` : ''}
            </div>
        `;
    },

    /**
     * The weight chips of the Performance Breakdown: the weights the team's
     * score was computed with (team.weights, recorded by the engine and
     * carried in the published standings), else the study's defaults. The
     * defaults give exactly the strings the chips always showed: '35%',
     * '25%', '25%', '+15'. A recorded value that is not a whole number from
     * 0 to 100 falls back to the defaults, so a malformed snapshot cannot
     * put anything but digits into the markup.
     */
    _weightChips(team) {
        const d = LeaderboardSystem.METRICS_WEIGHTS;
        const pts = (n) => Number.isInteger(n) && n >= 0 && n <= 100;
        const r = team && team.weights;
        const ok = r && pts(r.wordCount) && pts(r.turnBalance) && pts(r.infoSharing) && pts(r.consensusBonus);
        const recorded = ok ? r : {
            wordCount: Math.round(d.wordCount * 100),
            turnBalance: Math.round(d.turnBalance * 100),
            infoSharing: Math.round(d.infoSharing * 100),
            consensusBonus: d.consensusBonus
        };
        const w = LeaderboardSystem.effectiveWeights(recorded, team?.breakdown);
        return {
            wordCount: w.wordCount + '%',
            turnBalance: w.turnBalance + '%',
            infoSharing: w.infoSharing + '%',
            consensus: '+' + w.consensusBonus
        };
    },

    /**
     * The scoring line above the teacher's table: the preset the class is
     * scored with and its weights, which is where an educator sees the
     * documented defaults. Demo mode always scores with the defaults.
     *
     * A listed team's recorded weights (team.weights.preset) can differ from
     * the pane's preset for two reasons, and a sentence after the line names
     * each one that applies:
     *   - entries from the teacher's last publish (fromPublished: the hub's
     *     fallback when it cannot read the sessions) carry the preset of that
     *     publish, which a later change of the class's preset does not reach
     *     until the next publish ('leaderboard.scoring.published');
     *   - a team with a research arm scores with Standard whatever its class
     *     chose ('leaderboard.scoring.mixed').
     * A publish's preset is the one its non-Standard entries carry, since
     * its research teams sit at Standard; with none, it was Standard. A team
     * at Standard on a board scored with another preset (the page's, or
     * its publish's) is a research team.
     */
    _scoringLine(teams, demoModeEnabled) {
        if (teams?.length && teams.every(t => t.paper)) {
            return this._t('leaderboard.paperScoring', 'The average and top score include only teams with writing grades. Participation counts attendance and stations completed.');
        }
        const preset = demoModeEnabled ? 'default'
            : (LeaderboardSystem.presetId(LeaderboardSystem.classPreset) || 'default');
        const w = LeaderboardSystem.weightsRecord(preset);
        const names = {
            default: this._t('leaderboard.scoring.default', 'Standard'),
            writing: this._t('leaderboard.scoring.writing', 'Writing first'),
            collaboration: this._t('leaderboard.scoring.collaboration', 'Collaboration first')
        };
        const line = this._t('leaderboard.scoring.line',
            'Scoring: {preset} (word count {w} · turn balance {t} · info sharing {s} · consensus +{b})')
            .replace('{preset}', names[preset] || names.default)
            .replace('{w}', w.wordCount).replace('{t}', w.turnBalance)
            .replace('{s}', w.infoSharing).replace('{b}', w.consensusBonus);
        // The sample teams come scored with the standard weights, so a class
        // set to another scoring still reads "Standard" here: say why.
        if (demoModeEnabled) {
            return this._esc(line + ' ' + this._t('leaderboard.scoring.demoNote',
                '— the sample teams always use the weights shown; your class’s choice applies to its real teams.'));
        }

        const known = (teams || []).filter(t => t && t.weights && LeaderboardSystem.presetId(t.weights.preset));
        const publishedOther = known.find(t => t.fromPublished && t.weights.preset !== 'default');
        const publishedPreset = publishedOther ? publishedOther.weights.preset : 'default';
        const older = known.some(t => t.fromPublished) && publishedPreset !== preset;
        const boardPreset = (t) => t.fromPublished ? publishedPreset : preset;
        const armed = known.some(t => t.weights.preset === 'default' && boardPreset(t) !== 'default');

        let out = this._esc(line);
        if ((teams || []).some(t => t.breakdown?.infoSharingMeasurable === false)) {
            out += ' ' + this._esc(this._t('leaderboard.scoring.shared',
                'For teams with a shared brief, the points for sharing go to word count and turn balance in proportion to their weights.'));
        }
        if (older) {
            out += ' ' + this._esc(this._t('leaderboard.scoring.published',
                'Standings last published with {published}; the next publish uses {preset}.')
                .replace('{published}', names[publishedPreset]).replace('{preset}', names[preset] || names.default));
        }
        if (armed) {
            out += ' ' + this._esc(this._t('leaderboard.scoring.mixed',
                "Teams with a research condition always score with Standard; the Excel file lists each team's weights."));
        }
        return out;
    },

    _metricRow(label, value, weight) {
        // A published entry can carry an EMPTY breakdown: a team whose
        // run has started but logged no completion yet, and every paper-arm
        // entry. Undefined then flowed straight into the template, so the
        // student's own Performance Breakdown rendered three full-width RED
        // bars reading "undefined%" — which says "you scored terribly" about
        // data that simply has not been measured yet. `undefined >= 50` is
        // false, so the low/red class was picked every time.
        // Guarded here rather than at the call sites so all four rows, and
        // any future one, are covered. The teacher table below has always
        // guarded the same way (`team.breakdown.wordCount || 0`).
        const v = Number(value) || 0;
        const color = v >= 70 ? 'good' : v >= 50 ? 'mid' : 'low';
        return `
            <div class="lb8-metric">
                <div class="lb8-metric-head">
                    <span>${label}</span>
                    <span class="lb8-muted">${weight}</span>
                </div>
                <div class="lb8-metric-bar">
                    <div class="lb8-metric-fill lb8-metric-fill--${color}" style="width: ${v}%"></div>
                </div>
                <span class="lb8-metric-val">${v}%</span>
            </div>
        `;
    },

    /**
     * Display-only row for research metrics that are intentionally NOT
     * part of the composite score (time_to_first_input, hints_used).
     * No color coding, no ranking, no percentage — UDL-aligned: the metrics are
     * process signals, not achievement signals, and should not be read as
     * "better/worse" by students or teachers at a glance.
     */
    _metricRawRow(label, value, note) {
        const displayValue = (value === null || value === undefined || value === '') ? '—' : value;
        return `
            <div class="lb8-metric lb8-metric--raw">
                <div class="lb8-metric-head">
                    <span>${label}</span>
                    <span class="lb8-metric-val-raw">${displayValue}</span>
                </div>
                ${note ? `<div class="lb8-metric-note">${note}</div>` : ''}
            </div>
        `;
    },

    /**
     * The locale to hand toLocaleDateString / toLocaleTimeString, from
     * the app's language rather than the device's. `undefined` means "the
     * browser's default", which is not the same question: on a Greek phone
     * the English page read "last updated 19 Αυγ".
     */
    _dateLocale() {
        // A teacher page answers through the teacher layer (js/i18n-core.js).
        if (window.MarsI18n && typeof window.MarsI18n.lang === 'function') {
            return window.MarsI18n.lang() === 'el' ? 'el-GR' : 'en-GB';
        }
        return (window.LoginI18n && typeof window.LoginI18n.getLanguage === 'function'
            && window.LoginI18n.getLanguage() === 'el') ? 'el-GR' : 'en-GB';
    },

    /**
     * Format seconds as a human-readable duration. Returns '—' for
     * missing or zero values so teachers don't interpret 0 as "instant".
     *
     * The unit letters were Latin 's' and 'm' regardless of language,
     * printed into the Greek «Πρόσθετα σήματα (χωρίς βαθμολογία)» block on the
     * Standings tab. Every positive time-to-first-input was affected, not just
     * the over-a-minute ones — the sub-60 branch is the common case. 'δ' is
     * the project's own student-tier seconds abbreviation (see
     * decision.discussTimer, on the same page's decision timer); there was no
     * Greek minute suffix anywhere, so 'λεπ.' is authored here to match the
     * AR overlay's.
     */
    _formatSeconds(sec) {
        const n = Number(sec);
        if (!isFinite(n) || n <= 0) return '—';
        const S = this._t('duration.secondsSuffix', 's');
        const M = this._t('duration.minutesSuffix', 'm');
        if (n < 60) return `${Math.round(n)}${S}`;
        const m = Math.floor(n / 60);
        const s = Math.round(n - m * 60);
        return s > 0 ? `${m}${M} ${Math.round(s)}${S}` : `${m}${M}`;
    },

    // ========================================
    // TEACHER VIEW — Premium table + quick stats
    // ========================================

    renderTeacherDashboard(containerId, options = {}) {
        const container = document.getElementById(containerId);
        if (!container) return;

        container.innerHTML = this._renderLoading();
        const demoModeEnabled = LeaderboardSystem.isDemoModeEnabled();
        // The sample teams, when there are none yet, as the student view does
        // above: without them the board opened on "No session data" until
        // Refresh was pressed.
        if (demoModeEnabled && !LeaderboardSystem.hasMockData()) LeaderboardSystem.loadMockData(8);

        // One read of the class: the alerts are computed from the same teams
        // (generateHealthAlerts read them all again, in parallel).
        LeaderboardSystem.getAllTeams()
            .then((teams) => Promise.all([teams, LeaderboardSystem.generateHealthAlerts(teams)]))
            .then(([teams, alerts]) => {
            container.innerHTML = this._buildTeacherView(teams, alerts, demoModeEnabled);
        }).catch(error => {
            console.error('[LeaderboardUI] Error:', error);
            container.innerHTML = this._renderEmpty(this._t('leaderboard.error.leaderboard', 'Failed to load leaderboard'));
        });
    },

    _buildTeacherView(teams, alerts, demoModeEnabled) {
        const criticalAlerts = alerts.filter(a => a.alertLevel === 'critical');
        const warningAlerts = alerts.filter(a => a.alertLevel === 'warning');
        // A team with no finished run yet (LeaderboardSystem: pending) has no
        // score: it counts in none of the figures below, and its row says
        // so, rather than 0% and a health verdict.
        const scored = teams.filter(t => t.pending !== true && !t.provisional);
        const assessed = scored.filter(t => !t.paper);
        const healthyCount = assessed.length - criticalAlerts.length - warningAlerts.length;
        const avgScore = scored.length > 0 ? Math.round(scored.reduce((s, t) => s + t.compositeScore, 0) / scored.length) : 0;
        const topScore = scored.length > 0 ? Math.max(...scored.map(t => t.compositeScore || 0)) : 0;
        const loadingRuns = teams.reduce((n, t) => n + (t.loadingRuns || 0), 0);

        this._cachedTeams = teams;
        this._cachedAlerts = alerts;
        // Inside the platform's demo (demo.html) the board's own "Exit Demo"
        // emptied it mid-demo, as the LA dashboard's did: not offered there.
        let platformDemo = false;
        try { platformDemo = sessionStorage.getItem(LeaderboardSystem.PLATFORM_DEMO_KEY) === '1'; } catch (e) { platformDemo = false; }

        return `
            <div class="lb8-teacher">
                <!-- Demo toggle -->
                <div class="lb8-demo-strip">
                    ${demoModeEnabled
                        ? `<span class="lb8-demo-label lb8-demo-label--on">${this._t('leaderboard.demo.modeLabel', 'Demo Mode')}</span>
                           <button class="lb8-btn-text" data-on-click="LeaderboardUI.refreshMockData()">${this._t('leaderboard.demo.refresh', 'Refresh')}</button>
                           ${platformDemo ? '' : `<button class="lb8-btn-text lb8-btn-text--danger" data-on-click="LeaderboardUI.disableDemoMode()">${this._t('leaderboard.demo.exit', 'Exit Demo')}</button>`}`
                        : `<span class="lb8-demo-label">${teams.length > 0 ? (teams.length === 1 ? this._t('leaderboard.demo.oneTeam', '{n} team') : this._t('leaderboard.demo.teamsCount', '{n} teams')).replace('{n}', teams.length) : this._t('leaderboard.demo.noData', 'No data to show')}</span>
                           <button class="lb8-btn-text" data-on-click="LeaderboardUI.enableDemoMode()">${this._t('leaderboard.demo.enable', 'Demo')}</button>`
                    }
                    ${teams.length > 0 ? `<button class="lb8-btn-text" data-on-click="LeaderboardUI.exportTeams()">${this._t('leaderboard.demo.exportExcel', 'Export to Excel')}</button>` : ''}
                </div>

                <!-- The weights this board is scored with (hub Settings →
                     Leaderboard scoring; the defaults unless the class chose
                     another preset). -->
                <p class="lb8-scoring" id="lb8-scoring">${this._scoringLine(teams, demoModeEnabled)}</p>

                <!-- Runs whose events this device is still reading are not
                     scored or counted Done yet (LeaderboardSystem.
                     _aggregateTeamsFromSessions); say so, rather than let the
                     Done column look short. -->
                ${loadingRuns > 0 ? `<p class="lb8-scoring" role="status">${this._t('leaderboard.loading.runs', 'Earlier team sessions still to load: {n}. Scores and the Done column exclude them for now. Each time you open the hub, a few more lessons load on your device.').replace('{n}', loadingRuns)}</p>` : ''}

                ${teams.length === 0 ? `
                    <div class="lb8-empty-box">
                        <p>${this._t('leaderboard.empty.teacher', 'No session data. Students need to complete sessions, or try Demo mode.')}</p>
                    </div>
                ` : `
                    <!-- Quick-stat pills row. Teams + Experiences counts were
                         dropped (no teacher value); Top Score added so the row
                         still reads at a glance. -->
                    <div class="lb8-quick-stats">
                        <div class="lb8-qstat lb8-qstat--blue">
                            <span class="lb8-qstat-num">${scored.length ? avgScore + '%' : '–'}</span>
                            <span class="lb8-qstat-label">${this._t('leaderboard.stat.avgScore', 'Avg Score')}</span>
                        </div>
                        <div class="lb8-qstat lb8-qstat--purple">
                            <span class="lb8-qstat-num">${scored.length ? topScore + '%' : '–'}</span>
                            <span class="lb8-qstat-label">${this._t('leaderboard.stat.topScore', 'Top Score')}</span>
                        </div>
                        <div class="lb8-qstat lb8-qstat--green">
                            <span class="lb8-qstat-num">${assessed.length ? healthyCount : '–'}</span>
                            <span class="lb8-qstat-label">${this._t('leaderboard.stat.healthy', 'Healthy')}</span>
                        </div>
                        <div class="lb8-qstat lb8-qstat--amber">
                            <span class="lb8-qstat-num">${assessed.length ? warningAlerts.length : '–'}</span>
                            <span class="lb8-qstat-label">${this._t('leaderboard.stat.warning', 'Warning')}</span>
                        </div>
                        <div class="lb8-qstat lb8-qstat--red">
                            <span class="lb8-qstat-num">${assessed.length ? criticalAlerts.length : '–'}</span>
                            <span class="lb8-qstat-label">${this._t('leaderboard.stat.critical', 'Critical')}</span>
                        </div>
                    </div>

                    <!-- Rankings table. Its box scrolls sideways on a phone, so a
                         keyboard can reach it and a screen reader names it
                         (axe scrollable-region-focusable, 2 Dec 2026). -->
                    <div class="lb8-table-wrap" tabindex="0" role="region" aria-label="${this._t('leaderboard.table.aria', 'Team rankings')}">
                        <table class="lb8-table">
                            <thead>
                                <tr class="lb8-thead-row">
                                    <th>#</th>
                                    <th>${this._t('leaderboard.th.team', 'Team')}</th>
                                    <th>${this._t('leaderboard.th.score', 'Score')}</th>
                                    <th>${this._t('leaderboard.th.done', 'Done')}</th>
                                    <th>${this._t('leaderboard.th.words', 'Words')}</th>
                                    <th>${this._t('leaderboard.th.balance', 'Balance')}</th>
                                    <th>${this._t('leaderboard.th.sharing', 'Sharing')}</th>
                                    <th>${this._t('leaderboard.th.trend', 'Trend')}</th>
                                    <th>${this._t('leaderboard.th.health', 'Health')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${teams.map(team => {
                                    if (team.pending === true) return this._pendingTeacherRow(team);
                                    if (team.paper) return `
                                        <tr class="lb8-row">
                                            <td class="lb8-td-rank">${team.rank}</td>
                                            <td class="lb8-td-name">${this._esc(team.teamName)}</td>
                                            <td>${this._scoreLabel(team)}</td>
                                            <td colspan="6">–</td>
                                        </tr>`;
                                    const trend = LeaderboardSystem.getTrendIndicator(team.progressDelta);
                                    const alert = alerts.find(a => a.teamId === team.teamId);
                                    const health = alert ? alert.alertLevel : 'ok';
                                    const healthLabel = health === 'ok' ? this._t('leaderboard.stat.healthy', 'Healthy') : health === 'warning' ? this._t('leaderboard.stat.warning', 'Warning') : this._t('leaderboard.stat.critical', 'Critical');
                                    const delta = team.progressDelta;
                                    const sign = delta >= 0 ? '+' : '';
                                    const wc = team.breakdown.wordCount || 0;
                                    const tb = team.breakdown.turnBalance || 0;
                                    const is = team.breakdown.infoSharing || 0;

                                    const scoreColor = team.compositeScore >= 70 ? 'green' : team.compositeScore >= 50 ? 'amber' : 'red';

                                    return `
                                        <tr class="lb8-row ${health !== 'ok' ? 'lb8-row--' + health : ''}">
                                            <td class="lb8-td-rank">${team.rank <= 3
                                                ? `<span class="lb8-medal lb8-medal--${team.rank}">${team.rank}</span>`
                                                : team.rank}</td>
                                            <td class="lb8-td-name"><button type="button" aria-expanded="false" data-on-click="LeaderboardUI.toggleDetail(this)">${this._esc(team.teamName)}</button></td>
                                            <td>
                                                <div class="lb8-score-cell">
                                                    <span class="lb8-score-pill lb8-score-pill--${scoreColor}">${team.compositeScore}%</span>
                                                    <div class="lb8-score-bar"><div class="lb8-score-bar-fill lb8-score-bar-fill--${scoreColor}" style="width:${team.compositeScore}%"></div></div>
                                                </div>
                                            </td>
                                            <td class="lb8-td-done">${team.sessionCount || 0}</td>
                                            <td><span class="lb8-mini-bar lb8-mini-bar--indigo"><span class="lb8-mini-fill lb8-mini-fill--indigo" style="width:${wc}%"></span></span> ${wc}%</td>
                                            <td><span class="lb8-mini-bar lb8-mini-bar--green"><span class="lb8-mini-fill lb8-mini-fill--green" style="width:${tb}%"></span></span> ${tb}%</td>
                                            <td>${team.breakdown.infoSharingMeasurable === false
                                                ? this._t('leaderboard.notScored', 'Not scored')
                                                : `<span class="lb8-mini-bar lb8-mini-bar--purple"><span class="lb8-mini-fill lb8-mini-fill--purple" style="width:${is}%"></span></span> ${is}%`}</td>
                                            <td>${team.sessionCount > 1 && delta != null ? `<span class="lb8-trend-chip lb8-trend-chip--${trend.class}">${trend.symbol} ${sign}${delta}%</span>` : '–'}</td>
                                            <td>
                                                <span class="lb8-health-badge lb8-health-badge--${health}">
                                                    <span class="lb8-health-dot"></span>
                                                    ${healthLabel}
                                                </span>
                                            </td>
                                        </tr>
                                        ${alert ? `
                                            <tr class="lb8-detail-row">
                                                <td colspan="9">
                                                    <div class="lb8-detail-content">
                                                        <span class="lb8-detail-badge lb8-detail-badge--${health}">${healthLabel}</span>
                                                        ${alert.metrics.map(m => `<span class="lb8-detail-tag">${typeof m === 'string' ? m : this._t(m.key, m.fallback)}</span>`).join('')}
                                                        <p class="lb8-detail-rec">${typeof alert.recommendation === 'string' ? alert.recommendation : this._t(alert.recommendation.key, alert.recommendation.fallback)}</p>
                                                    </div>
                                                </td>
                                            </tr>
                                        ` : `
                                            <tr class="lb8-detail-row">
                                                <td colspan="9">
                                                    <div class="lb8-detail-content">
                                                        <span class="lb8-detail-badge lb8-detail-badge--ok">${this._t('leaderboard.stat.healthy', 'Healthy')}</span>
                                                        <p class="lb8-detail-rec">${this._t('leaderboard.health.okRec', 'The team is performing well. No action needed.')}</p>
                                                    </div>
                                                </td>
                                            </tr>
                                        `}
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                `}
            </div>
        `;
    },

    /**
     * A team with no finished run yet: its name, its Done count and
     * "Pending", with no score, no trend and no health verdict. The detail
     * says when a result appears: a run is scored once the team sends a
     * report or finishes the scenario (LeaderboardSystem's completion gate).
     */
    _pendingTeacherRow(team) {
        const dash = '<span aria-hidden="true">–</span>';
        const pending = this._t('leaderboard.pending', 'Pending');
        return `
            <tr class="lb8-row lb8-row--pending">
                <td class="lb8-td-rank">${dash}</td>
                <td class="lb8-td-name"><button type="button" aria-expanded="false" data-on-click="LeaderboardUI.toggleDetail(this)">${this._esc(team.teamName)}</button></td>
                <td>${dash}</td>
                <td class="lb8-td-done">${team.sessionCount || 0}</td>
                <td>${dash}</td>
                <td>${dash}</td>
                <td>${dash}</td>
                <td>${dash}</td>
                <td>
                    <span class="lb8-health-badge lb8-health-badge--pending">
                        <span class="lb8-health-dot"></span>
                        ${pending}
                    </span>
                </td>
            </tr>
            <tr class="lb8-detail-row">
                <td colspan="9">
                    <div class="lb8-detail-content">
                        <span class="lb8-detail-badge lb8-detail-badge--pending">${pending}</span>
                        <p class="lb8-detail-rec">${this._t('leaderboard.pending.rec', 'No result yet: the team is scored once it sends its first report or finishes the scenario.')}</p>
                    </div>
                </td>
            </tr>
        `;
    },

    // ========================================
    // INTERACTIONS
    // ========================================

    toggleDetail(row) {
        const detail = row.closest('tr').nextElementSibling;
        if (!detail || !detail.classList.contains('lb8-detail-row')) return;
        row.setAttribute('aria-expanded', String(detail.classList.toggle('open')));
    },

    toggleLeaderboard() {
        const prefs = LeaderboardSystem.getPreferences();
        LeaderboardSystem.setPreferences({ showLeaderboard: !prefs.showLeaderboard });
        const last = this._lastStudentRender;
        const container = document.querySelector('.lb8-student')?.parentElement;
        const containerId = (container && container.id) || (last && last.containerId);
        if (containerId) this.renderStudentDashboard(containerId, (last && last.options) || {});
    },

    exportTeams() {
        LeaderboardSystem.downloadTeams(`leaderboard-${new Date().toISOString().split('T')[0]}.xlsx`,
            this._t('leaderboard.demo.sheet', 'Leaderboard'));
    },

    enableDemoMode() {
        LeaderboardSystem.enableDemoMode();
        LeaderboardSystem.loadMockData(8);
        this.renderTeacherDashboard('teacher-leaderboard-container');
    },

    async disableDemoMode() {
        if (await mvConfirm(this._t('leaderboard.demo.exitConfirm', 'Exit demo mode? The mock data will be cleared.'), { title: this._t('leaderboard.demo.exitTitle', 'Exit demo mode'), danger: true })) {
            // Clear mock data FIRST, while demo mode is still enabled.
            // clearMockData() is gated on isDemoModeEnabled() so that it
            // never touches real teacher data; calling disableDemoMode()
            // before clearMockData() would make the clear silently no-op.
            LeaderboardSystem.clearMockData();
            LeaderboardSystem.disableDemoMode();
            this.renderTeacherDashboard('teacher-leaderboard-container');
        }
    },

    refreshMockData() {
        LeaderboardSystem.clearMockData();
        LeaderboardSystem.loadMockData(8);
        this.renderTeacherDashboard('teacher-leaderboard-container');
    },

    // NOT WIRED: no page renders the lb-compare-team1/2 selects or the
    // lb-comparison-result container, and nothing calls compareTeams(). Were it
    // called on a page with window.LA, both getTeamMetrics reads would
    // return the same live LA summary (that read ignores teamId), so the
    // comparison could not tell two teams apart.
    compareTeams() {
        const team1Id = document.getElementById('lb-compare-team1')?.value;
        const team2Id = document.getElementById('lb-compare-team2')?.value;
        const resultContainer = document.getElementById('lb-comparison-result');
        if (!team1Id || !team2Id || !resultContainer) return;

        Promise.all([
            LeaderboardSystem.getTeamMetrics(team1Id),
            LeaderboardSystem.getTeamMetrics(team2Id)
        ]).then(([team1, team2]) => {
            resultContainer.innerHTML = this._renderComparison(team1, team2);
        });
    },

    _renderComparison(team1, team2) {
        if (!team1 || !team2) return `<p>${this._t('leaderboard.cmp.noData', 'Could not load team data.')}</p>`;
        const metrics = ['wordCount', 'turnBalance', 'infoSharing'];
        const labels = {
            wordCount: this._t('leaderboard.metric.wordCount', 'Word Count'),
            turnBalance: this._t('leaderboard.metric.turnBalance', 'Turn Balance'),
            infoSharing: this._t('leaderboard.metric.infoSharing', 'Info Sharing')
        };

        return `
            <div class="lb8-comparison">
                <div class="lb8-cmp-header">
                    <strong>${this._esc(team1.teamName)}</strong>
                    <span class="lb8-muted">vs</span>
                    <strong>${this._esc(team2.teamName)}</strong>
                </div>
                <div class="lb8-cmp-scores">
                    <span class="lb8-cmp-big">${team1.compositeScore || 0}%</span>
                    <span class="lb8-muted">${this._t('leaderboard.cmp.overall', 'Overall')}</span>
                    <span class="lb8-cmp-big">${team2.compositeScore || 0}%</span>
                </div>
                ${metrics.map(m => {
                    const v1 = team1.breakdown?.[m] || 0;
                    const v2 = team2.breakdown?.[m] || 0;
                    return `
                        <div class="lb8-cmp-metric">
                            <span>${v1}%</span>
                            <span class="lb8-muted">${labels[m]}</span>
                            <span>${v2}%</span>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    },

    // NOT WIRED: log-only stubs with no caller (no onclick in any page).
    viewTeam(teamId) {
    },

    markAddressed(alertId) {
    },

    // ========================================
    // SESSION SUMMARY
    // ========================================

    // NOT WIRED: no page currently opens the in-page summary.
    showSessionSummary(metrics, achievements) {
        const board = document.getElementById('leaderboard') || document.getElementById('student-leaderboard-container');
        if (!board) return;
        const modal = document.createElement('section');
        modal.className = 'lb-summary';
        modal.setAttribute('role', 'region');
        modal.setAttribute('aria-labelledby', 'lb-summary-title');
        modal.tabIndex = -1;
        modal.innerHTML = `
            <div class="lb-modal">
                <div class="lb-modal-header">
                    <h2 id="lb-summary-title">${this._t('leaderboard.summary.title', 'Session Complete!')}</h2>
                </div>
                <div class="lb-modal-body">
                    <div class="lb-summary-score">
                        <div class="lb-summary-circle">
                            <span class="lb-summary-number">${metrics.compositeScore}</span>
                            <span class="lb-summary-percent">%</span>
                        </div>
                        <p class="lb-summary-label">${this._t('leaderboard.summary.teamScore', 'Team Score')}</p>
                    </div>
                    <div class="lb-summary-breakdown">
                        <h4>${this._t('leaderboard.summary.breakdown', 'Score Breakdown')}</h4>
                        <div class="lb-summary-metrics">
                            <div class="lb-summary-metric"><span>${this._t('leaderboard.metric.wordCount', 'Word Count')}</span><span>${metrics.breakdown.wordCount}%</span></div>
                            <div class="lb-summary-metric"><span>${this._t('leaderboard.metric.turnBalance', 'Turn Balance')}</span><span>${metrics.breakdown.turnBalance}%</span></div>
                            <div class="lb-summary-metric"><span>${this._t('leaderboard.metric.infoSharing', 'Info Sharing')}</span><span>${metrics.breakdown.infoSharing}%</span></div>
                            ${/* Same flat-bonus presentation as the student
                                dashboard card: reached = the +15 bonus. */''}
                            <div class="lb-summary-metric"><span>${this._t('leaderboard.metric.consensus', 'Consensus')}</span><span>${metrics.breakdown.consensusReached ? '✓ +15' : this._t('leaderboard.summary.no', 'No')}</span></div>
                        </div>
                        <h4 class="lb-summary-extra-heading">${this._t('leaderboard.extra.heading', 'Additional signals (not scored)')}</h4>
                        <div class="lb-summary-metrics lb-summary-metrics--raw">
                            <div class="lb-summary-metric lb-summary-metric--raw"><span>${this._t('leaderboard.extra.ttfi', 'Time to first input')}</span><span>${this._formatSeconds(metrics.breakdown.timeToFirstInput)}</span></div>
                            <div class="lb-summary-metric lb-summary-metric--raw"><span>${this._t('leaderboard.extra.hints', 'Hints used')}</span><span>${metrics.breakdown.hintsUsed || 0}</span></div>
                        </div>
                    </div>
                    ${achievements.length > 0 ? `
                        <div class="lb-summary-achievements">
                            <h4>${this._t('leaderboard.summary.newAchievements', 'New Achievements!')}</h4>
                            <div class="lb-summary-badges">
                                ${achievements.map(a => `
                                    <div class="lb-summary-badge">
                                        <span class="lb-badge-icon">${a.icon}</span>
                                        <span class="lb-badge-name">${this._t(this._achNameKey(a.id), a.name)}</span>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    ` : ''}
                    <div class="lb-summary-highlights">
                        <h4>${this._t('leaderboard.summary.highlights', 'Team Highlights')}</h4>
                        ${this._generateHighlights(metrics)}
                    </div>
                </div>
                <div class="lb-modal-footer">
                    <button class="tm8-btn tm8-btn--create" data-on-click="LeaderboardUI.closeModal(this)">${this._t('leaderboard.summary.continue', 'Continue')}</button>
                </div>
            </div>
        `;

        board.prepend(modal);
        modal.restoreFocus = MV.html.focusCard(modal, modal);
    },

    _generateHighlights(metrics) {
        const highlights = [];
        if (metrics.breakdown.turnBalance >= 80)
            highlights.push(`<div class="lb-highlight good">${this._t('leaderboard.hl.teamwork', 'Great teamwork! You shared the work well.')}</div>`);
        if (metrics.breakdown.infoSharing >= 80)
            highlights.push(`<div class="lb-highlight good">${this._t('leaderboard.hl.sharing', 'Great information sharing between team members!')}</div>`);
        if (metrics.breakdown.consensusReached)
            highlights.push(`<div class="lb-highlight good">${this._t('leaderboard.hl.decision', 'Strong decision-making as a team!')}</div>`);
        if (metrics.breakdown.turnBalance < 60)
            highlights.push(`<div class="lb-highlight tip">${this._t('leaderboard.hl.tipRoles', 'Tip: Try rotating roles next time for more balanced participation.')}</div>`);
        if (metrics.breakdown.infoSharing < 60)
            highlights.push(`<div class="lb-highlight tip">${this._t('leaderboard.hl.tipShare', 'Tip: Tell your teammates what you found!')}</div>`);
        return highlights.join('') || `<div class="lb-highlight good">${this._t('leaderboard.hl.default', 'Good session! Keep practising together.')}</div>`;
    },

    closeModal(element) {
        const modal = element.closest('.lb-summary');
        modal.remove();
        modal.restoreFocus();
    },

    // ========================================
    // HELPERS
    // ========================================

    _renderLoading() {
        return `<div class="lb8-loading"><div class="lb8-spinner"></div><p>${this._t('leaderboard.loading', 'Loading...')}</p></div>`;
    },

    /**
     * An empty state with no icon and no way forward.
     *
     * The helper rendered a bare <p> in a box. Every other empty state in the
     * app carries a mark and, where there is one, an action; the bare <p>
     * dropped both, so "nothing here yet" looked like a rendering glitch.
     *
     * @param {string} message
     * @param {{cta?: {label: string, href: string}}} [opts]
     */
    _renderEmpty(message, opts) {
        const cta = opts && opts.cta
            ? `<a class="lb8-empty-cta" href="${this._esc(opts.cta.href)}">${this._esc(opts.cta.label)}</a>`
            : '';
        return `<div class="lb8-empty-box">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>
            </svg>
            <p>${message}</p>${cta}
        </div>`;
    },

    /**
     * A failure is not an empty state, and must not look like one.
     *
     * `_renderEmpty` was used for both "no standings published yet" (calm,
     * expected, nothing to do) and "Failed to load standings" (something
     * broke, try again). Rendering them identically told a student their
     * class simply had no standings when in fact the fetch had failed —
     * the same silence removed from the teacher's attention rail.
     */
    _renderError(message) {
        return `<div class="lb8-empty-box lb8-empty-box--error" role="alert">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M10.3 3.3 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.3a2 2 0 0 0-3.4 0Z"/>
                <path d="M12 9v4"/><path d="M12 17h.01"/>
            </svg>
            <p>${message}</p>
        </div>`;
    }
};

window.LeaderboardUI = LeaderboardUI;

// The handlers of the markup this file writes (js/event-actions.js): each
// key is the text of one of its data-on-<event> attributes, and the function
// under it runs that text, with `this` the element and `event` the event.
if (typeof window !== 'undefined' && window.MVActions) window.MVActions.define({
    "LeaderboardUI.toggleLeaderboard()": function (event) {
        LeaderboardUI.toggleLeaderboard()
    },
    "LeaderboardUI.refreshMockData()": function (event) {
        LeaderboardUI.refreshMockData()
    },
    "LeaderboardUI.disableDemoMode()": function (event) {
        LeaderboardUI.disableDemoMode()
    },
    "LeaderboardUI.enableDemoMode()": function (event) {
        LeaderboardUI.enableDemoMode()
    },
    "LeaderboardUI.exportTeams()": function (event) {
        LeaderboardUI.exportTeams()
    },
    "LeaderboardUI.toggleDetail(this)": function (event) {
        LeaderboardUI.toggleDetail(this)
    },
    "LeaderboardUI.closeModal(this)": function (event) {
        LeaderboardUI.closeModal(this)
    },
});
