/**
 * MARS-VET Team Management UI — v8 (Carousel Redesign)
 * Horizontal-scrollable carousel of team cards with summary stats row.
 * Each card: gradient header, click-to-copy code, avatar circles, footer icons.
 */

const TeamManagerUI = {
    // HTML-escape untrusted strings before interpolating into innerHTML. Team
    // names and member names/emails come from Firestore, which is
    // anonymous-writable, so a student could set a team/member name to
    // `<img src=x onerror=...>` that would otherwise execute in the teacher's
    // dashboard. Use data-* attributes (read via dataset) for values that feed
    // inline event handlers so they never sit inside a JS string literal.
    _esc(s) {
        return MV.html.escape(s);
    },

    // ========================================
    // TEACHER VIEW — Carousel Team Management
    // ========================================

    renderTeacherPanel(containerId, classId = null) {
        const container = document.getElementById(containerId);
        if (!container) return;

        if (this._closeConfirm) this._closeConfirm();

        // Remember where we rendered so post-action callbacks (delete
        // team, create teams, etc.) can re-render into the same
        // container without hard-coding an id that only the old Teams
        // top-level tab used.
        this._lastContainerId = containerId;
        this._lastClassId = classId || null;

        // "No class selected" empty state — shown when the My Classes
        // Teams sub-tab is opened without a class picked yet.
        if (!classId) {
            container.innerHTML = this._renderNoClassSelectedState();
            return;
        }

        // TeamManager.createTeam stores classId in spec format (C##),
        // but getAllTeams/getTeamStats filter by exact match. Normalise
        // raw class names to spec format here so the read path stays
        // consistent with the write path, and so the Teams carousel only
        // shows teams for the selected class.
        const filterId = this._resolveClassId(classId);

        // PAPER classes: students don't run the AR lessons, but they DO need
        // an account — it links their psychometrics questionnaire to the
        // class and its study arm. So paper classes use the same
        // team/roster UI (rostering by email is the account link), topped
        // with a banner that makes the paper purpose explicit. When a rostered
        // paper student signs in they get the PAPER_* condition and see the
        // paper notice (no AR lessons, questionnaire link) — not the scenario.
        const pin = this._getClassPin(classId);
        const isPaper = pin === 'PAPER_ASYMMETRIC' || pin === 'PAPER_SYMMETRIC';

        const teams = TeamManager.getAllTeams(filterId);
        const stats = TeamManager.getTeamStats(filterId);

        // Pass the resolved spec-format filterId (not the raw class name) so the
        // toolbar's Print / Export / Delete-All / Add onclicks filter teams by the
        // same id they were stored under (teams persist classId = "C##"). Passing the
        // raw name made getAllTeams(rawName) match nothing → "No teams" on a class
        // whose carousel clearly shows teams.
        // While the hub still reads the class's teams (mcRenderTeamsSubtab), an
        // empty cache does not mean that the class has none.
        const reading = teams.length === 0 && filterId && window.__mcTeamsHydrating === filterId;
        const panelHtml = reading
            ? `<div class="tm8-empty" role="status"><p>${this._t('hub.mc.loading', 'Loading…')}</p></div>`
            : teams.length === 0
            ? this._renderEmptyState(filterId)
            : this._renderTeamsView(teams, stats, filterId);
        container.innerHTML = (isPaper ? this._renderPaperBanner() : '') + panelHtml;
    },

    // Banner atop the Teams pane for a PAPER class: explains that rostering
    // here is only to give each paper student an account (so their
    // questionnaire links to the class + arm), not to run app sessions.
    _renderPaperBanner() {
        return `
            <div style="background:#EEF4FF; border:1px solid #B9CCF0; border-radius:10px; padding:12px 14px; margin-bottom:14px;">
                <div style="font-weight:700; color:#1A3A6B; margin-bottom:4px;">
                    <span class="micon micon-printer" aria-hidden="true"></span> ${this._t('team.paper.banner.title', 'Paper class — accounts only')}
                </div>
                <div style="color:#3E4A57; font-size:0.88rem; line-height:1.5;">
                    ${this._t('team.paper.banner.body', 'Add your paper students by email below. They create an account and sign in only to fill the research questionnaire — the app shows them a notice instead of the AR lessons. Rostering here is what links each student\'s psychometrics to the class and its study arm. Log their weekly progress in the Grading tab.')}
                </div>
            </div>`;
    },

    // ── Empty state: no class selected in My Classes ──
    // Translate via the shared i18n helper (window.i18nT — provided by HubI18n
    // in the hub, LoginI18n in the student app). Falls back to the English
    // literal when neither is loaded.
    _t(key, fallback) {
        return (typeof window.i18nT === 'function') ? window.i18nT(key, fallback) : fallback;
    },

    // The assignable class conditions (ResearchConfig.CLASS_CONDITIONS, the
    // ones the class Settings tab offers).
    CLASS_CONDITIONS: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC',
        'AR_ASYMMETRIC_SCAFFOLDED', 'AR_ASYMMETRIC_UNSCAFFOLDED'],

    // Card titles: the sandbox test team's stored name embeds its join code
    // ("Test Team (MARS-1234)") which the card body prints again — show the
    // name without the duplicated code.
    _displayName(team) {
        return String(team.name || '').replace(' (' + team.code + ')', '');
    },

    // Canonical class-id resolution for every read/write path in the panel.
    // Prefers AppState.getClassSpecId — the SYNCED cls.specId from the
    // teacher's class record, identical on every device — over the
    // device-local PseudonymisedIds map (which the helper itself only uses
    // as a legacy-migration fallback). The raw class id/name is returned
    // ONLY as a last-resort LOCAL filter (matches nothing in the store,
    // renders an empty panel) — it must never be used to write teams; the
    // write path (TeamManager.createTeam) re-resolves canonically itself.
    _resolveClassId(classId) {
        if (!classId) return classId;
        try {
            if (window.PseudonymisedIds && window.PseudonymisedIds.isSpecFormat(classId)) {
                return classId;
            }
        } catch (e) { /* fall through */ }
        if (window.AppState && typeof window.AppState.getClassSpecId === 'function') {
            try {
                const id = window.AppState.getClassSpecId(classId);
                if (id) return id;
            } catch (e) { /* fall through */ }
        }
        // No AppState (student app) — legacy read-only lookup.
        if (window.PseudonymisedIds &&
            typeof window.PseudonymisedIds.lookupClassroomPseudoId === 'function') {
            try {
                return window.PseudonymisedIds.lookupClassroomPseudoId(classId) || classId;
            } catch (e) { /* fall through */ }
        }
        return classId;
    },

    _renderNoClassSelectedState() {
        return `
            <div class="tm8-empty">
                <div class="tm8-empty-icon">
                    <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="4" width="18" height="16" rx="2"/>
                        <path d="M8 2v4"/>
                        <path d="M16 2v4"/>
                        <path d="M3 10h18"/>
                    </svg>
                </div>
                <h3>${this._t('team.empty.noClass', 'No class selected')}</h3>
                <p>${this._t('team.empty.noClass.sub', 'Pick a class to manage its teams.')}</p>
            </div>
        `;
    },

    // ── Empty state: first-time setup ──
    _renderEmptyState(classId) {
        return `
            <div class="tm8-empty">
                <div class="tm8-empty-icon">
                    <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                        <circle cx="9" cy="7" r="4"/>
                        <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
                        <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
                    </svg>
                </div>
                <h3>${this._t('team.empty.noTeams', 'No teams')}</h3>
                <p>${this._t('team.empty.noTeams.sub', 'Create teams, then assign your logged-in students to them below — no codes needed.')}</p>
                <div class="tm8-quick-create">
                    <div class="tm8-create-row">
                        <label>
                            <span class="tm8-create-label">${this._t('team.label.teams', 'Teams')}</span>
                            <input type="number" id="tm-team-count" value="1" min="1" max="20" class="tm8-input-num" />
                        </label>
                        <!-- Research mode only (hub Settings): the condition is a
                             study control, and hidden it supplies no value
                             (_pickerCondition). -->
                        <label class="mv-research-only">
                            <span class="tm8-create-label">${this._t('team.label.condition', 'Condition')}</span>
                            ${TeamManagerUI._conditionPickerHtml(classId)}
                        </label>
                        <button class="tm8-btn tm8-btn--create" data-class-id="${TeamManagerUI._esc(classId)}" data-on-click="TeamManagerUI.createTeams(this.dataset.classId)">
                            ${this._t('team.btn.create', 'Create Teams')}
                        </button>
                    </div>
                </div>
            </div>
        `;
    },

    // ── Main view: stats row + carousel + toolbar ──
    _renderTeamsView(teams, stats, classId) {
        const pct = stats.total > 0 ? Math.round((stats.full / stats.total) * 100) : 0;

        return `
            <!-- Summary stats row -->
            <div class="tm8-stats-row">
                <div class="tm8-stat-box tm8-stat-box--purple">
                    <span class="tm8-stat-num">${stats.total}</span>
                    <span class="tm8-stat-label">${this._t('team.stat.teams', 'Teams')}</span>
                </div>
                <div class="tm8-stat-box tm8-stat-box--green" title="${TeamManagerUI._esc(this._t('team.stat.readyTitle', 'Teams whose seats are all taken by students who joined on their own device'))}">
                    <span class="tm8-stat-num">${stats.full}</span>
                    <span class="tm8-stat-label">${this._t('team.stat.ready', 'Ready')}</span>
                </div>
                <div class="tm8-stat-box tm8-stat-box--blue" title="${TeamManagerUI._esc(this._t('team.stat.joinedTitle', 'Students who have joined their team on their own device'))}">
                    <span class="tm8-stat-num">${stats.totalStudents}</span>
                    <span class="tm8-stat-label">${this._t('team.stat.joined', 'Joined')}</span>
                </div>
                <div class="tm8-stat-box tm8-stat-box--amber" title="${TeamManagerUI._esc(this._t('team.stat.progressTitle', 'The share of teams that are ready'))}">
                    <span class="tm8-stat-num">${pct}%</span>
                    <span class="tm8-stat-label">${this._t('team.stat.progress', 'Progress')}</span>
                </div>
            </div>

            <!-- Inline create bar + toolbar -->
            <div class="tm8-toolbar">
                <div class="tm8-create-inline">
                    <input type="number" id="tm-team-count" value="1" min="1" max="20" class="tm8-input-num" title="${this._t('team.count.title', 'Number of teams')}" />
                    <span class="mv-research-only" style="display: contents;">${TeamManagerUI._conditionPickerHtml(classId)}</span>
                    <button class="tm8-btn tm8-btn--create-sm" data-class-id="${TeamManagerUI._esc(classId)}" data-on-click="TeamManagerUI.createTeams(this.dataset.classId)">${this._t('team.btn.addTeams', '+ Add Teams')}</button>
                </div>
                <div class="tm8-toolbar-actions">
                    <button class="tm8-btn tm8-btn--ghost" data-class-id="${TeamManagerUI._esc(classId)}" data-on-click="TeamManagerUI.exportTeams(this.dataset.classId)" title="${this._t('team.btn.export', 'Export')}">${this._t('team.btn.export', 'Export')}</button>
                    <!-- "Delete All" sat in red beside Export, one slip from
                         every team of the class. It sits in its own menu now,
                         and still asks before it deletes. -->
                    <details class="tm8-more">
                        <summary class="tm8-btn tm8-btn--ghost" aria-label="${TeamManagerUI._esc(this._t('team.btn.moreAria', 'More team actions'))}">${this._t('team.btn.more', 'More')} <span aria-hidden="true">▾</span></summary>
                        <div class="tm8-more-menu">
                            <button type="button" class="tm8-btn tm8-btn--ghost tm8-btn--danger" data-class-id="${TeamManagerUI._esc(classId)}" data-on-click="this.closest('details').open = false; TeamManagerUI.confirmDeleteAllTeams(this.dataset.classId)">${this._t('team.btn.deleteAllTeams', 'Delete all teams')}</button>
                        </div>
                    </details>
                </div>
            </div>

            <!-- Teams carousel -->
            <div class="tm8-carousel-wrap">
                <div class="tm8-carousel">
                    ${teams.map(t => this._renderCard(t)).join('')}
                </div>
            </div>
        `;
    },

    // Research-condition chip for a team card. A team inherits its class's
    // pinned condition (one condition per class — see _conditionPickerHtml),
    // so the chip shows the teacher, at a glance, whether the team is symmetric
    // or asymmetric. Empty when no condition is set yet.
    _conditionBadge(team) {
        const map = {
            AR_ASYMMETRIC:    { label: this._t('team.cond.badge.arAsym', 'AR · Asymmetric'),       bg: '#E7F1E3', fg: '#1F4A36', bd: '#1F7A4D' },
            AR_SYMMETRIC:     { label: this._t('team.cond.badge.arSym', 'AR · Symmetric'),         bg: '#EEF1F8', fg: '#333F66', bd: '#4E5F94' },
            PAPER_ASYMMETRIC: { label: this._t('team.cond.badge.paperAsym', 'Paper · Asymmetric'), bg: '#F5EDDC', fg: '#6B4514', bd: '#A05F12' },
            PAPER_SYMMETRIC:  { label: this._t('team.cond.badge.paperSym', 'Paper · Symmetric'),   bg: '#FBF1F0', fg: '#7A271F', bd: '#B3261E' },
            AR_ASYMMETRIC_SCAFFOLDED:   { label: this._t('team.cond.badge.arScaf', 'AR · With scaffolding'),      bg: '#E6F1F6', fg: '#0A4596', bd: '#0D5DC1' },
            AR_ASYMMETRIC_UNSCAFFOLDED: { label: this._t('team.cond.badge.arNoScaf', 'AR · Without scaffolding'), bg: '#F1F3F5', fg: '#3E4A57', bd: '#6B7785' }
        };
        const m = map[team && team.condition];
        if (!m) return '';
        return `<div style="margin-bottom:8px;"><span style="display:inline-flex;align-items:center;font-size:0.75rem;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;background:${m.bg};color:${m.fg};border:1px solid ${m.bd};border-radius:6px;padding:2px 8px;">${m.label}</span></div>`;
    },

    // ── Single team card ──
    _renderCard(team) {
        const isFull = team.isFull;
        const isPartial = team.isConfigured && !team.isFull;
        const memberCount = team.members.length;
        // The card must be sized by the larger of what the captain picked
        // and what the TEACHER rostered. A team capped at 3 with 4 rostered
        // emails would otherwise show a green "Ready" over three avatars,
        // above a Roster block listing four people. The join transaction
        // raises capacity for a rostered student, so the gap is the window
        // before that student next opens the app.
        const rosterCount = Array.isArray(team.roster) ? team.roster.length : 0;
        const maxSlots = Math.max(team.maxSize || 4, rosterCount);
        const seatsShort = memberCount < maxSlots;

        // The team's size in plain words, "Pair", "Team of 3" or "Team of 4"
        // (display only): the seats the card
        // draws below, once the team has a size (set by the teacher's "Form
        // teams" or its first student) or a roster. An empty team made with
        // "+ Add Teams" has neither, so nothing is said about its size.
        const sizeKnown = !!team.maxSize || rosterCount > 0;
        const sizeN = Math.min(4, Math.max(2, maxSlots));
        const sizeLabel = !sizeKnown ? ''
            : sizeN === 2 ? this._t('hub.team.size.2', 'Pair')
            : sizeN === 3 ? this._t('hub.team.size.3', 'Team of 3')
            : this._t('hub.team.size.4', 'Team of 4');

        // A roster entry whose student has joined is the member listed
        // above it; on a phone the card lists that student once (hub.html,
        // .tm8-chip--joined), on a wide screen both rows stay.
        const joinedEmails = new Set(team.members
            .map((m) => String(m.email || '').trim().toLowerCase()).filter(Boolean));
        const rosterJoined = (em) => joinedEmails.has(String(em || '').trim().toLowerCase());
        const rosterAllJoined = rosterCount > 0 && team.roster.every(rosterJoined);

        const headerClass = (isFull && !seatsShort) ? 'tm8-header--ready'
            : (isPartial || seatsShort) ? 'tm8-header--partial' : 'tm8-header--waiting';
        const statusText = (isFull && !seatsShort) ? this._t('team.status.ready', 'Ready')
            : (isPartial || seatsShort) ? `${memberCount}/${maxSlots}`
            : this._t('team.status.waiting', 'Waiting');

        // Build avatar circles
        const avatars = [];
        for (let i = 0; i < maxSlots; i++) {
            if (i < memberCount) {
                const member = team.members[i];
                const isCaptain = member.id === team.captainId;
                const initial = (member.name || member.email || '?').charAt(0).toUpperCase();
                avatars.push(`<div class="tm8-avatar ${isCaptain ? 'tm8-avatar--captain' : 'tm8-avatar--filled'}" title="${TeamManagerUI._esc(member.name || member.email)}${isCaptain ? TeamManagerUI._esc(TeamManagerUI._t('team.captainSuffix', ' (Captain)')) : ''}">${TeamManagerUI._esc(initial)}</div>`);
            } else {
                avatars.push(`<div class="tm8-avatar tm8-avatar--empty"></div>`);
            }
        }

        return `
            <div class="tm8-card">
                <div class="tm8-card-header ${headerClass}">
                    <span class="tm8-card-name">${TeamManagerUI._esc(TeamManagerUI._displayName(team))}</span>
                    <span class="tm8-card-badge" title="${TeamManagerUI._esc(this._t('team.card.badgeTitle', 'Joined on their own device: {n} of {max}').replace('{n}', memberCount).replace('{max}', maxSlots))}">${statusText}</span>
                </div>

                <div class="tm8-card-body">
                    <span class="mv-research-only" style="display: contents;">${TeamManagerUI._conditionBadge(team)}</span>
                    ${sizeLabel ? `<div class="tm8-card-size" style="margin-bottom:6px;font-size:0.8rem;font-weight:600;color:#3E4A57;">${TeamManagerUI._esc(sizeLabel)}</div>` : ''}
                    <!-- The join-code box was removed: students are placed on
                         teams by the teacher's roster (auto-placement), so a
                         code students never type has no business on the card.
                         team.code remains the internal document identifier. -->
                    <div class="tm8-avatars">
                        ${avatars.join('')}
                    </div>

                    ${memberCount > 0 ? `
                        <div class="tm8-card-members">
                            ${team.members.map(m => `
                                <span class="tm8-member-tag tm8-chip"><span>${m.id === team.captainId ? '<b>C</b> ' : ''}${TeamManagerUI._esc(m.name || m.email)}</span>${m.email ? `<button type="button" class="tm8-x" data-team-id="${TeamManagerUI._esc(team.id)}" data-email="${TeamManagerUI._esc(m.email)}" data-name="${TeamManagerUI._esc(m.name || m.email)}" data-on-click="TeamManagerUI.confirmRemoveMember(this.dataset.teamId, this.dataset.email, this.dataset.name)" aria-label="${this._t('team.member.removeNamed', 'Remove {name} from team').replace('{name}', () => TeamManagerUI._esc(m.name || m.email))}" title="${this._t('team.member.remove', 'Remove from team')}"><span aria-hidden="true">×</span></button>` : ''}</span>
                            `).join('')}
                        </div>
                    ` : ''}

                    ${(team.roster || []).length ? `
                    <div class="tm8-roster${rosterAllJoined ? ' tm8-roster--joined' : ''}" style="margin-top: 10px; border-top: 1px solid #E8EDF2; padding-top: 8px;">
                        <div style="font-size: 0.75rem; font-weight: 600; color: #5B6470; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 6px;">${this._t('team.roster.heading', 'Roster')}</div>
                        <div style="display: flex; flex-direction: column; gap: 4px;">
                            ${team.roster.map(em => `<span class="tm8-chip${rosterJoined(em) ? ' tm8-chip--joined' : ''}" style="background:#EEF3F8;border:1px solid #D6E0EA;border-radius:10px;padding:2px 4px 2px 8px;font-size:0.75rem;color:#1E2936;max-width:100%;"><span style="min-width:0;overflow-wrap:anywhere;">${TeamManagerUI._esc(em)}</span><button type="button" class="tm8-x" data-code="${TeamManagerUI._esc(team.code)}" data-email="${TeamManagerUI._esc(em)}" data-on-click="TeamManagerUI.removeRoster(this.dataset.code, this.dataset.email)" aria-label="${this._t('team.roster.removeNamed', 'Remove {email} from roster').replace('{email}', () => TeamManagerUI._esc(em))}" title="${this._t('team.roster.remove', 'Remove')}"><span aria-hidden="true">×</span></button></span>`).join('')}
                        </div>
                    </div>` : ''}
                </div>

                <div class="tm8-card-footer">
                    <button class="tm8-icon-btn tm8-icon-btn--danger" data-team-id="${TeamManagerUI._esc(team.id)}" data-team-name="${TeamManagerUI._esc(team.name)}" data-on-click="TeamManagerUI.confirmDeleteTeam(this.dataset.teamId, this.dataset.teamName)" title="${TeamManagerUI._esc(TeamManagerUI._t('team.btn.deleteTeamTitle', 'Delete team'))}">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>
                        </svg>
                        ${this._t('team.btn.delete', 'Delete')}
                    </button>
                </div>
            </div>
        `;
    },

    // ========================================
    // CONFIRMATION DIALOGS
    // ========================================

    showConfirmDialog(title, message, onConfirm, confirmLabel = 'Delete', opener = MV.html.opener()) {
        if (this._closeConfirm) this._closeConfirm();
        const uid = 'tmc-' + Date.now();

        const card = document.createElement('section');
        card.className = 'tm-confirm-dialog';
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-labelledby', uid + '-t');
        card.setAttribute('aria-describedby', uid + '-d');
        card.innerHTML = `
                <h3 id="${uid}-t">${title}</h3>
                <p id="${uid}-d">${message}</p>
                <div class="tm-confirm-actions">
                    <button type="button" class="tm8-btn tm8-btn--ghost" id="tm-confirm-cancel">${this._t('team.btn.cancel', 'Cancel')}</button>
                    <button type="button" class="tm8-btn tm8-btn--delete" id="tm-confirm-action">${confirmLabel}</button>
                </div>
        `;

        const cancelBtn = card.querySelector('#tm-confirm-cancel');
        const actionBtn = card.querySelector('#tm-confirm-action');
        const host = this._lastContainerId && document.getElementById(this._lastContainerId);
        const row = opener && opener.closest('.tm8-card-footer, .tm8-card-members, .tm8-roster, .tm8-toolbar');
        if (row) row.after(card);
        else if (opener && opener !== document.body) opener.after(card);
        else (host || document.body).prepend(card);
        const restore = MV.html.focusCard(card, cancelBtn, opener);
        const close = () => {
            this._closeConfirm = null;
            document.removeEventListener('keydown', onKey);
            card.remove();
            restore();
        };
        this._closeConfirm = close;
        const onKey = (e) => {
            if (e.key === 'Escape') { close(); return; }
            if (e.key !== 'Tab') return;
            // Two-button trap: keep Tab inside the dialog.
            if (e.shiftKey && document.activeElement === cancelBtn) {
                actionBtn.focus(); e.preventDefault();
            } else if (!e.shiftKey && document.activeElement === actionBtn) {
                cancelBtn.focus(); e.preventDefault();
            }
        };

        cancelBtn.addEventListener('click', close);
        document.addEventListener('keydown', onKey);

        actionBtn.addEventListener('click', () => {
            close();
            onConfirm();
            try {
                if (host) {
                    if (!host.hasAttribute('tabindex')) host.setAttribute('tabindex', '-1');
                    host.focus();
                }
            } catch (e) { /* focus landing is best-effort */ }
        });
    },

    // A live member is REMOVABLE from the card: the roster panel's joined
    // badge says removal "belongs in the team card", so the card carries
    // the control (deleting the student's account is not the only path).
    confirmRemoveMember(teamId, email, name) {
        if (!email) return;
        this.showConfirmDialog(
            this._t('team.confirm.removeMemberTitle', 'Remove from team?'),
            this._t('team.confirm.removeMemberMsg',
                'Remove <strong>{name}</strong> from the team? Their device returns to Team Setup, and you can re-assign them from “Logged-in students”.')
                .replace('{name}', () => TeamManagerUI._esc(name || email)),
            () => { TeamManagerUI.removeMember(teamId, email); },
            this._t('team.roster.remove', 'Remove')
        );
    },

    async removeMember(teamId, email) {
        const team = TeamManager.getTeamById(teamId);
        // Cloud first — it is what the student's device watches; the local
        // cache follows and never writes members back (caller-owns-the-write
        // contract on removeMemberByEmail).
        const res = await TeamManager.stripMemberFromTeamCloud(teamId, email);
        // Strip the LOCAL cache only when the cloud strip landed. On a
        // failed cloud strip the local strip removed the member chip (and
        // its × button) from the card, so the alert's "remove them again"
        // had no control left to click — and the queued roster sync could
        // later clear the cloud roster while the member seat stayed taken.
        if (res && res.success && team) {
            try { TeamManager.removeFromRoster(team.code, email); } catch (_) { /* cache only */ }
            try { TeamManager.removeMemberByEmail(team.code, email); } catch (_) { /* cache only */ }
        }
        this._rerenderLast();
        try {
            if (window.MCStudentRoster && typeof MCStudentRoster.refresh === 'function') MCStudentRoster.refresh();
        } catch (_) { /* roster panel repaints on its own listeners */ }
        if (!res || !res.success) {
            mvAlert(this._t('team.memberRemoveUnsynced',
                "Couldn't update the team online — the student is still on it for their device. Check your connection and remove them again."));
        } else if (res.rolesReleased === false) {
            // The seat freed but the weekly role claim did not: a
            // replacement would find the role greyed out all week with no
            // explanation. Re-add-then-remove is the one path that lets the
            // release run again.
            mvAlert(this._t('team.roleReleaseFailed',
                "Removed from the team, but their weekly role couldn't be freed online — a replacement may see that role as taken. Check your connection, re-add the student to the team and remove them again to retry."));
        }
    },

    confirmDeleteTeam(teamId, teamName) {
        this.showConfirmDialog(
            this._t('team.confirm.deleteTitle', 'Delete Team?'),
            this._t('team.confirm.deleteMsg', 'Are you sure you want to delete <strong>{name}</strong>? All team members will be removed.').replace('{name}', TeamManagerUI._esc(teamName)),
            async () => {
                // Await the cloud delete: a lost delete left the team alive
                // for students while the hub showed it gone (and the next
                // cloud refresh resurrected the card with no explanation).
                const ok = await Promise.resolve(TeamManager.deleteTeam(teamId)).catch(() => false);
                this._rerenderLast();
                if (ok === false) {
                    mvAlert(this._t('team.deleteUnsynced',
                        "Couldn't delete the team online — it still exists for its students. Check your connection and delete it again."));
                    try {
                        if (typeof TeamManager.refreshClassTeamsFromCloud === 'function') {
                            // The refresh REQUIRES a classId (its first
                            // line no-ops on a falsy one); the bare call
                            // never restored the still-alive team's card, so
                            // "delete it again" had nothing to click.
                            await TeamManager.refreshClassTeamsFromCloud(this._resolveClassId(this._lastClassId));
                            this._rerenderLast();
                        }
                    } catch (_) { /* the next Teams-tab refresh reconciles */ }
                }
            },
            this._t('team.btn.delete', 'Delete')
        );
    },

    async confirmDeleteAllTeams(classId) {
        const specId = this._resolveClassId(classId);
        // Re-hydrate the class from the cloud first so the confirm count —
        // and the delete itself — cover the REAL team list, not just what
        // the device happens to have cached (a fresh browser once reported
        // "delete all 1 teams" while 2 live teams sat in Firestore).
        if (window.TeamManager && typeof TeamManager.refreshClassTeamsFromCloud === 'function') {
            try { await TeamManager.refreshClassTeamsFromCloud(specId); } catch (e) { /* offline → local list */ }
        }
        const teams = TeamManager.getAllTeams(specId);
        if (teams.length === 0) {
            mvAlert(this._t('team.none.delete', 'No teams to delete.'));
            this._rerenderLast();
            return;
        }
        // Repaint so the carousel behind the dialog matches the count shown.
        this._rerenderLast();

        this.showConfirmDialog(
            this._t('team.confirm.deleteAllTitle', 'Delete All Teams?'),
            this._t('team.confirm.deleteAllMsg', 'You are about to permanently delete <strong>every team ({n} total)</strong> and remove all members.').replace('{n}', teams.length),
            async () => {
                // Same honesty as the single delete: count the cloud deletes
                // that actually landed.
                const results = await Promise.all(teams.map(t =>
                    Promise.resolve(TeamManager.deleteTeam(t.id)).catch(() => false)));
                this._rerenderLast();
                const lost = results.filter(ok => ok === false).length;
                if (lost > 0) {
                    mvAlert(this._t('team.deleteAllUnsynced',
                        "We could not delete all the teams online. Teams still visible to students: {n}. Check your connection and try again.")
                        .replace('{n}', lost));
                    try {
                        if (typeof TeamManager.refreshClassTeamsFromCloud === 'function') {
                            await TeamManager.refreshClassTeamsFromCloud(specId);
                            this._rerenderLast();
                        }
                    } catch (_) { /* the next Teams-tab refresh reconciles */ }
                }
            },
            this._t('team.confirm.deleteAllBtn', 'Delete all ({n})').replace('{n}', teams.length),
            document.querySelector('.tm8-more summary')
        );
    },

    // ========================================
    // ACTIONS
    // ========================================

    async createTeams(classId) {
        // Re-entrancy guard: the cloud syncs below can take seconds on
        // classroom Wi-Fi with no visible response, and a second tap during
        // the wait minted the whole batch twice.
        if (this._creatingTeams) return;
        this._creatingTeams = true;
        try {
            const count = parseInt(document.getElementById('tm-team-count')?.value) || 1;
            // A pinned class condition is authoritative — teams INHERIT it so a class
            // (the sandbox included) can never mix conditions. The picker is only
            // consulted when the class isn't pinned to an AR condition.
            const pin = this._getClassPin(classId);
            // ANY pinned class condition is authoritative — including the two
            // PAPER_* arms; checking only the AR values let a PAPER-pinned class
            // mint teams with null/AR conditions from the (unlocked) picker.
            // The hub's "Form teams" makes the same choice
            // (_conditionForNewTeams), through the same picker read.
            const condition = this.CLASS_CONDITIONS.includes(pin)
                ? pin
                : this._pickerCondition();

            // Collision safety before minting new T### ids on the device:
            //  1. advance the mint counter past every team id in the cloud
            //     (team ids are global — another class's T007 counts too);
            //  2. re-hydrate the TARGET class from the cloud so the new teams append
            //     to the real list instead of a stale/empty local cache.
            // Both are best-effort: offline falls back to the local store, whose
            // max-id guard in createTeam still prevents same-device collisions.
            const specId = this._resolveClassId(classId);
            if (window.TeamManager && typeof TeamManager.syncTeamCounterFromCloud === 'function') {
                try { await TeamManager.syncTeamCounterFromCloud(); } catch (e) { /* best effort */ }
            }
            if (window.TeamManager && typeof TeamManager.refreshClassTeamsFromCloud === 'function') {
                try { await TeamManager.refreshClassTeamsFromCloud(specId); } catch (e) { /* best effort */ }
            }

            const teams = TeamManager.createMultipleTeams(count, { classId: specId, condition });
            const landed = await Promise.all(teams.map(t => t.synced));
            const failed = teams.filter((t, i) => !landed[i]);
            // createTeam refuses rather than minting a legacy id the
            // research export cannot see, and refuses a team with no owner
            // before the sign-in has restored, so fewer teams than asked for
            // is a real outcome: the message says which, and how many were made.
            if (failed.length) {
                mvAlert(this._t('team.notSavedOnline', 'Teams not saved online: {teams}. Check your connection and try again.')
                    .replace('{teams}', failed.map(t => t.name).join(', ')));
            } else if (teams.length === 0 && !TeamManager._currentTeacherUid()) {
                mvAlert(this._t('team.notSignedIn',
                    'Your sign-in has not finished loading. Wait a moment, then try again.'));
            } else if (teams.length < count) {
                mvAlert(this._t('team.createdPartial',
                    'Teams created: {n} of {requested}. There are no team IDs left. Please delete unused ' +
                    'teams and try again.')
                    .replace('{n}', teams.length).replace('{requested}', count));
            } else if (teams.length === 1) {
                // One team (the form's default): not "Created 1 teams … in them".
                mvAlert(this._t('team.createdOne', 'Created 1 team. Place students in it from the list below; they join automatically, no code.'));
            } else {
                mvAlert(this._t('team.created', 'Created {n} teams. Place students in them from the list below; they join automatically, no code.').replace('{n}', teams.length));
            }
            this._rerenderLast(classId);
        } finally {
            this._creatingTeams = false;
        }
    },

    // addRoster(code) was removed: it read a #roster-input-{code} field that
    // no card has rendered since the join-code box was retired, and nothing
    // called it. Rostering happens in the hub's "Logged-in students" panel
    // (MCStudentRoster.assign → TeamManager.addToRoster).

    async removeRoster(code, email) {
        // The next student moves up under the finger: the second tap of a
        // double tap on × took them off too.
        if (Date.now() - (this._rosterTapAt || 0) < 500) return;
        this._rosterTapAt = Date.now();
        // A student who has joined holds a seat and a role as well: the ×
        // beside the e-mail does what the × beside the name does. Taking the
        // e-mail alone sent the phone away and left the seat and the role
        // taken: nobody could follow, and the list still said "joined".
        const e = String(email || '').trim().toLowerCase();
        const find = () => (TeamManager.getAllTeams() || []).find((t) => t && t.code === code);
        const seatIn = (t) => ((t && t.members) || []).find((m) => m && String(m.email || '').trim().toLowerCase() === e);
        let team = find();
        if (team && !seatIn(team)) {
            // The card may be older than the student's arrival. Without an
            // answer it stands, as in the student list's own menu.
            try {
                await Promise.race([TeamManager.refreshClassTeamsFromCloud(team.classId),
                    new Promise((done) => setTimeout(done, 5000))]);
            } catch (_) { /* offline */ }
            team = find();
        }
        if (seatIn(team)) { this.confirmRemoveMember(team.id, e, email); return; }
        const res = TeamManager.removeFromRoster(code, email);
        this._rerenderLast();
        if (!res || !res.success) return;
        // The chip is gone locally either way, but the CLOUD roster is what
        // the student app's auto-placement reads. When that write fails the
        // removal silently did not happen for the student — say so instead
        // of reporting success by omission.
        const synced = await Promise.resolve(res.synced).catch(() => false);
        if (synced === false) {
            mvAlert(this._t('team.rosterRemoveUnsynced',
                "Couldn't update the cloud roster — the student may still be auto-placed onto the team. Check your connection and remove them again."));
        }
    },

    // Resolve a class's pinned research condition (set in the hub's class
    // Settings → Research Condition; stored in conditionAssignments keyed by
    // class NAME). Maps the team-manager's classId (spec C##, or 'verification'/
    // 'default' for the sandbox) back to the class name to read the pin.
    _getClassPin(classId) {
        try {
            if (typeof getClasses !== 'function' || typeof getConditionAssignments !== 'function') return null;
            const classes = getClasses() || [];
            let cls = classes.find(c => c && c.specId === classId);
            if (!cls && (classId === 'verification' || classId === 'default')) {
                cls = classes.find(c => c && c.isDefault);
            }
            if (!cls) cls = classes.find(c => c && c.name === classId);
            // The panel resolves the class to its C## spec id before rendering,
            // so by the time the picker asks for the pin the raw name is gone.
            // A class object that has not been re-saved since saveClasses began
            // stamping specId carries none of its own — the sandbox fallback
            // object ({name, week, isDefault}) is exactly that — and both
            // lookups above miss. That reads as "no class condition": Settings
            // shows the class pinned while the Teams tab offers an unlocked
            // picker, and createTeams then honours that picker instead of the
            // pin, minting teams into the wrong arm (or none at all).
            if (!cls && typeof PseudonymisedIds !== 'undefined' && PseudonymisedIds
                && classId === PseudonymisedIds.DEFAULT_CLASSROOM_ID) {
                cls = classes.find(c => c && c.isDefault === true);
            }
            // Same miss for any other class whose object predates the stamp.
            // lookupClassroomPseudoId is read-only, so resolving a name here
            // cannot mint an id as a side effect.
            if (!cls && typeof PseudonymisedIds !== 'undefined' && PseudonymisedIds
                && typeof PseudonymisedIds.lookupClassroomPseudoId === 'function') {
                cls = classes.find(c => {
                    if (!c || !c.name) return false;
                    try { return PseudonymisedIds.lookupClassroomPseudoId(c.name) === classId; }
                    catch (e) { return false; }
                });
            }
            const className = cls && cls.name;
            if (!className) return null;
            const a = getConditionAssignments() || {};
            return (a[className] && a[className].condition) || null;
        } catch (e) { return null; }
    },

    // The research condition a NEW team of the class gets: "+ Add Teams"
    // (createTeams) and the hub's "Form teams" (MCStudentRoster.formTeams)
    // both ask here, so the two can never mint teams into different arms.
    // A pinned class condition is authoritative — teams INHERIT it so a class
    // (the sandbox included) can never mix conditions. ANY pinned condition
    // counts, the two PAPER_* arms included; checking only the AR values let
    // a PAPER-pinned class mint teams with null/AR conditions from the
    // (unlocked) picker. The picker is consulted only when the class is not
    // pinned. `freshPin`, when given, is the pin the caller has just read from
    // the cloud, and it is used in place of the cached one.
    _conditionForNewTeams(classId, freshPin) {
        const pin = (freshPin !== undefined) ? freshPin : this._getClassPin(classId);
        return this.CLASS_CONDITIONS.includes(pin) ? pin : this._pickerCondition();
    },

    // The Teams-tab condition picker's value, for a class with no pin. The
    // picker is a research control: in the ordinary view (research mode off)
    // it is hidden, and a hidden control never supplies a value.
    _pickerCondition() {
        let research = false;
        try { research = document.body.classList.contains('mv-research-mode'); } catch (e) { research = false; }
        if (!research) return null;
        const el = (typeof document !== 'undefined') ? document.getElementById('tm-condition') : null;
        return (el && el.value) || null;
    },

    // The team-creation condition <select>. When the class is pinned to an AR
    // condition, the picker is LOCKED to it (test == live: one condition per
    // class); the teacher changes it via class Settings → Research Condition.
    _conditionPickerHtml(classId) {
        const pin = this._getClassPin(classId);
        if (this.CLASS_CONDITIONS.includes(pin)) {
            const PIN_LABELS = {
                AR_ASYMMETRIC:    this._t('team.cond.badge.arAsym',    'AR · Asymmetric'),
                AR_SYMMETRIC:     this._t('team.cond.badge.arSym',     'AR · Symmetric'),
                PAPER_ASYMMETRIC: this._t('team.cond.badge.paperAsym', 'Paper · Asymmetric'),
                PAPER_SYMMETRIC:  this._t('team.cond.badge.paperSym',  'Paper · Symmetric'),
                AR_ASYMMETRIC_SCAFFOLDED:   this._t('team.cond.badge.arScaf',   'AR · With scaffolding'),
                AR_ASYMMETRIC_UNSCAFFOLDED: this._t('team.cond.badge.arNoScaf', 'AR · Without scaffolding')
            };
            const label = PIN_LABELS[pin];
            return '<select id="tm-condition" class="tm8-select" disabled '
                + 'title="' + this._t('team.cond.lockedTitle', 'Locked to the class research condition (change it in class Settings)') + '">'
                + '<option value="' + pin + '" selected>' + label + ' · ' + this._t('team.cond.classSuffix', 'class condition') + '</option>'
                + '</select>';
        }
        // Until the hub has hydrated the teacher's class→arm pins from
        // Firestore, "no pin" is indistinguishable from "not loaded yet". On a
        // second device the map starts empty, so an early paint offered the
        // unlocked AR-only list and a team created from it went into whatever
        // arm was picked — overwriting the class's real assignment. Stay shut
        // until the answer is known. The hub sets the flag in a `finally`, so
        // a network failure unlocks rather than blocks.
        if (typeof window !== 'undefined' && window.__mcConditionsHydrated !== true) {
            return '<select id="tm-condition" class="tm8-select" disabled '
                + 'title="' + this._t('team.cond.loadingTitle',
                    'Loading the class’s research condition…') + '">'
                + '<option value="">' + this._t('team.cond.loading', 'Loading condition…') + '</option>'
                + '</select>';
        }
        return '<select id="tm-condition" class="tm8-select" title="' + this._t('team.label.condition', 'Condition') + '">'
            + '<option value="">' + this._t('team.cond.none', 'No Condition') + '</option>'
            + '<option value="AR_ASYMMETRIC">' + this._t('team.cond.asym', 'Asymmetric') + '</option>'
            + '<option value="AR_SYMMETRIC">' + this._t('team.cond.sym', 'Symmetric') + '</option>'
            + '<option value="AR_ASYMMETRIC_SCAFFOLDED">' + this._t('team.cond.scaf', 'With scaffolding') + '</option>'
            + '<option value="AR_ASYMMETRIC_UNSCAFFOLDED">' + this._t('team.cond.noScaf', 'Without scaffolding') + '</option>'
            + '</select>';
    },

    // Re-render into whichever container we last drew into, preserving
    // the class context. Used by post-action callbacks so they don't
    // need to know the container id themselves.
    _rerenderLast(classIdOverride) {
        const containerId = this._lastContainerId;
        if (!containerId) return;
        const classId = (typeof classIdOverride !== 'undefined' && classIdOverride !== null)
            ? classIdOverride
            : this._lastClassId;
        this.renderTeacherPanel(containerId, classId);
        // The hub's "Logged-in students" panel lists the class's teams in its
        // per-student assignment dropdowns — repaint it too, so teams created
        // or deleted a moment ago are immediately assignable (it lives in a
        // separate container the renderer doesn't own). No-op outside the hub.
        try {
            if (window.MCStudentRoster && typeof window.MCStudentRoster.paint === 'function'
                && typeof window.MCStudentRoster._className === 'function'
                && document.getElementById(window.MCStudentRoster._containerId)) {
                window.MCStudentRoster.paint(window.MCStudentRoster._className());
            }
        } catch (e) { /* roster panel is hub-only — ignore */ }
    },

    // copyCode / printAllCodes were removed with the join-code UI: students
    // are roster-placed by the teacher and never type a code, so there is
    // nothing to copy or print. team.code lives on as the internal id.

    exportTeams(classId) {
        const teams = TeamManager.getAllTeams(classId);
        if (teams.length === 0) { mvAlert(this._t('team.none.export', 'No teams to export.')); return; }

        MV.xlsx.download(`marsvet-teams-${new Date().toISOString().split('T')[0]}.xlsx`, this._t('team.label.teams', 'Teams'), [
            ['Team Name', 'Code', 'Condition', 'Size', 'Members', 'Status'],
            ...teams.map(team => [
                team.name,
                team.code,
                team.condition || 'Not Set',
                team.maxSize || 'Not Set',
                team.members.length,
                team.isFull ? 'Full' : team.isConfigured ? 'Partial' : 'Empty'
            ])
        ]);
    },

    // The legacy student "join by code" view (renderStudentJoinForm /
    // attemptJoin / showSizeSelection / renderStudentTeamView / leaveTeam /
    // showJoinMessage) was removed: nothing rendered it any more — students
    // are roster-placed by the teacher, and the app joins automatically.
};

window.TeamManagerUI = TeamManagerUI;

// The handlers of the markup this file writes (js/event-actions.js): each
// key is the text of one of its data-on-<event> attributes, and the function
// under it runs that text, with `this` the element and `event` the event.
if (typeof window !== 'undefined' && window.MVActions) window.MVActions.define({
    "TeamManagerUI.createTeams(this.dataset.classId)": function (event) {
        TeamManagerUI.createTeams(this.dataset.classId)
    },
    "TeamManagerUI.exportTeams(this.dataset.classId)": function (event) {
        TeamManagerUI.exportTeams(this.dataset.classId)
    },
    "this.closest('details').open = false; TeamManagerUI.confirmDeleteAllTeams(this.dataset.classId)": function (event) {
        this.closest('details').open = false; TeamManagerUI.confirmDeleteAllTeams(this.dataset.classId)
    },
    "TeamManagerUI.confirmRemoveMember(this.dataset.teamId, this.dataset.email, this.dataset.name)": function (event) {
        TeamManagerUI.confirmRemoveMember(this.dataset.teamId, this.dataset.email, this.dataset.name)
    },
    "TeamManagerUI.removeRoster(this.dataset.code, this.dataset.email)": function (event) {
        TeamManagerUI.removeRoster(this.dataset.code, this.dataset.email)
    },
    "TeamManagerUI.confirmDeleteTeam(this.dataset.teamId, this.dataset.teamName)": function (event) {
        TeamManagerUI.confirmDeleteTeam(this.dataset.teamId, this.dataset.teamName)
    },
});
