/**
 * MARS-VET Team Composition Module
 *
 * What the app consumes from it:
 * - `getCombinedRoles(primaryRole, teamSize)` — which roles a student holds
 *   in a team smaller than four (decision-system, condition-system, app.js,
 *   scene-viewer). getCombinedRoles is the function the module is loaded for.
 * - `seatsFor(teamSize)` — the seat table behind it: four roles operate in
 *   every team of two, three or four.
 *
 * `CONTINGENCY` (the per-size role-combination rules) is NOT consumed by the
 * app: only getComposition in the module reads it. role-rotation.js and
 * team-size.js mirror the table in their own code rather than read it.
 *
 * The registration / banner / readiness helpers below (registerMember,
 * showCompositionBanner, logTeamComposition, getRoleInstructions,
 * validateTeamReadiness, getMetadata, clearTeamState) have NO caller in
 * the app: no page registers members, no composition banner is shown, no
 * small-team warning is raised and no `team_composition` /
 * `team_member_registered` event is produced. `teamMembers` therefore stays
 * empty — init() reads a localStorage key (`marsvet-team-composition`) that
 * only registerMember writes — and getCombinedRoles sizes from the explicit
 * argument or TeamSize, never from that map in practice. They are kept as
 * API and must stay inert at load (a unit test pins init() read-only).
 */

const TeamComposition = {
    // Role definitions
    ROLES: {
        navigator: {
            name: 'Navigator',
            icon: '',
            description: 'Guides the team through locations',
            primaryAction: 'scan_qr'
        },
        narrator: {
            name: 'Narrator',
            icon: '',
            description: 'Reads content aloud to team',
            primaryAction: 'access_vocabulary'
        },
        recorder: {
            name: 'Recorder',
            icon: '',
            description: 'Documents team responses',
            primaryAction: 'submit_writing'
        },
        critic: {
            name: 'Critic',
            icon: '',
            description: 'Questions and improves ideas',
            primaryAction: 'provide_feedback'
        }
    },

    // Role combination contingency for groups smaller than 4. Four roles
    // operate in every team: a team of three seats one student on the
    // Navigator+Narrator pair (the same pair a team of two uses), and the
    // pair rotates weekly with the other seats (js/role-rotation.js).
    CONTINGENCY: {
        3: {
            description: '3 members: Navigator+Narrator, Recorder, Critic',
            combinations: ['navigator+narrator'],
            adjustments: [
                'One person guides and reads',
                'The Recorder writes, the Critic questions'
            ]
        },
        2: {
            description: '2 members: Navigator+Narrator, Recorder+Critic',
            combinations: ['navigator+narrator', 'recorder+critic'],
            adjustments: [
                'One person guides and reads',
                'One person writes and questions'
            ]
        },
        1: {
            description: '1 member: not supported — MARS-VET requires a team of 2-4',
            combinations: [],
            adjustments: [
                'A real classroom team has 2-4 students',
                'Each student sees only their own role'
            ]
        }
    },

    /**
     * The role SEATS of a team: one entry per student, each the roles that
     * student holds. Four roles operate in every team.
     *   4 (or unknown) → four single seats
     *   3              → [navigator, narrator], [recorder], [critic]
     *   2              → [navigator, narrator], [recorder, critic]
     *   1              → four single seats; the solo dev/preview path renders
     *                    only the role picked (see getCombinedRoles)
     * js/role-rotation.js cycleGroups mirrors the table for the rotation
     * (that module loads nothing else); a unit test pins the two together.
     *
     * @param {number} teamSize
     * @returns {string[][]}
     */
    seatsFor(teamSize) {
        const size = parseInt(teamSize, 10);
        if (size === 3) return [['navigator', 'narrator'], ['recorder'], ['critic']];
        if (size === 2) return [['navigator', 'narrator'], ['recorder', 'critic']];
        return [['navigator'], ['narrator'], ['recorder'], ['critic']];
    },

    // State
    teamMembers: {},
    isInitialized: false,

    /**
     * Initialize the team composition module
     */
    init() {
        this.loadTeamState();
        this.isInitialized = true;
        console.log('Team Composition module initialized');
    },

    /**
     * Register a team member
     */
    registerMember(role, teamName, additionalData = {}) {
        if (!this.ROLES[role]) {
            console.warn(`Invalid role: ${role}`);
            return false;
        }

        this.teamMembers[role] = {
            role: role,
            teamName: teamName,
            joinedAt: new Date().toISOString(),
            ...additionalData
        };

        this.saveTeamState();

        // Log registration
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('team_member_registered', {
                role: role,
                teamName: teamName,
                teamSize: Object.keys(this.teamMembers).length,
                timestamp: new Date().toISOString()
            });
        }

        return true;
    },

    /**
     * Get team composition info
     */
    getComposition() {
        const assignedRoles = Object.keys(this.teamMembers);
        const missingRoles = Object.keys(this.ROLES).filter(r => !assignedRoles.includes(r));
        const teamSize = assignedRoles.length;

        return {
            teamSize: teamSize,
            assignedRoles: assignedRoles,
            missingRoles: missingRoles,
            isComplete: teamSize === 4,
            contingency: teamSize < 4 ? this.CONTINGENCY[teamSize] : null
        };
    },

    /**
     * Show team composition banner
     */
    showCompositionBanner(containerSelector = '#ar-content') {
        const composition = this.getComposition();
        const container = document.querySelector(containerSelector);

        if (!container) return;

        // Remove existing banner
        const existing = container.querySelector('.team-composition-banner');
        if (existing) existing.remove();

        // Create banner HTML
        const banner = document.createElement('div');
        banner.className = 'team-composition-banner';

        let rolesHTML = '';
        Object.entries(this.ROLES).forEach(([roleKey, roleInfo]) => {
            const isAssigned = composition.assignedRoles.includes(roleKey);
            const isCombined = !isAssigned && composition.contingency?.combinations?.some(c =>
                c.includes(roleKey.substr(0, 4))
            );

            let badgeClass = 'team-role-badge';
            if (!isAssigned && !isCombined) badgeClass += ' missing';
            if (isCombined) badgeClass += ' combined';

            rolesHTML += `
                <span class="${badgeClass}">
                    ${roleInfo.icon} ${roleInfo.name}
                    ${!isAssigned && isCombined ? ' (combined)' : ''}
                    ${!isAssigned && !isCombined ? ' (missing)' : ''}
                </span>
            `;
        });

        let warningHTML = '';
        if (!composition.isComplete && composition.contingency) {
            warningHTML = `
                <div class="team-warning">
                    <strong>${composition.contingency.description}</strong>
                    <ul style="margin-top: 8px; margin-left: 20px; font-size: 0.85em;">
                        ${composition.contingency.adjustments.map(a => `<li>${a}</li>`).join('')}
                    </ul>
                </div>
            `;
        }

        banner.innerHTML = `
            <h4>Your Team (${composition.teamSize} ${composition.teamSize === 1 ? 'member' : 'members'})</h4>
            <div class="team-roles-list">
                ${rolesHTML}
            </div>
            ${warningHTML}
        `;

        // Insert at beginning of container
        container.insertBefore(banner, container.firstChild);

        // Log team composition for research
        this.logTeamComposition(composition);

        return composition;
    },

    /**
     * Log team composition for research analysis
     */
    logTeamComposition(composition) {
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('team_composition', {
                teamSize: composition.teamSize,
                assignedRoles: composition.assignedRoles,
                missingRoles: composition.missingRoles,
                isComplete: composition.isComplete,
                contingencyApplied: composition.contingency?.description || null,
                timestamp: new Date().toISOString()
            });
        }
    },

    /**
     * Get role-specific instructions based on team size
     */
    getRoleInstructions(role, teamSize = null) {
        const size = teamSize || Object.keys(this.teamMembers).length || 4;
        const roleInfo = this.ROLES[role];

        if (!roleInfo) return null;

        let instructions = {
            role: role,
            name: roleInfo.name,
            icon: roleInfo.icon,
            baseDescription: roleInfo.description,
            additionalTasks: []
        };

        // Add combined role tasks based on team size: the Navigator+Narrator
        // pair in teams of two and three, Recorder+Critic in teams of two.
        if (size === 2 || size === 3) {
            if (role === 'navigator') {
                instructions.additionalTasks.push(
                    'Also read content aloud (Narrator)',
                    'Guide and narrate for your team'
                );
            }
        }
        if (size === 2) {
            if (role === 'recorder') {
                instructions.additionalTasks.push(
                    'Also question and improve (Critic)',
                    'Write while providing constructive feedback'
                );
            }
        }

        return instructions;
    },

    /**
     * Validate team readiness
     */
    validateTeamReadiness() {
        const composition = this.getComposition();

        const warnings = [];
        const blockers = [];

        if (composition.teamSize === 0) {
            blockers.push('No team members registered. At least one person must join.');
        }

        if (composition.missingRoles.length > 0 && composition.teamSize > 0) {
            warnings.push(`Missing roles: ${composition.missingRoles.join(', ')}`);
        }

        if (!composition.assignedRoles.includes('recorder')) {
            warnings.push('No Recorder assigned - writing tasks may be affected.');
        }

        return {
            isReady: blockers.length === 0,
            warnings: warnings,
            blockers: blockers,
            composition: composition
        };
    },

    /**
     * Save team state to localStorage
     */
    saveTeamState() {
        localStorage.setItem('marsvet-team-composition', JSON.stringify({
            members: this.teamMembers,
            savedAt: new Date().toISOString()
        }));
    },

    /**
     * Load team state from localStorage
     */
    loadTeamState() {
        const saved = localStorage.getItem('marsvet-team-composition');
        if (saved) {
            try {
                const data = JSON.parse(saved);
                this.teamMembers = data.members || {};
            } catch (e) {
                console.warn('Error loading team state:', e);
            }
        }
    },

    /**
     * Clear team state
     */
    clearTeamState() {
        this.teamMembers = {};
        localStorage.removeItem('marsvet-team-composition');
    },

    /**
     * Get ALL roles a student holds, including combined roles for smaller teams.
     * Four roles operate in every team (seatsFor): in a team of three the
     * Navigator+Narrator seat holds both roles; in a team of two the
     * Navigator+Narrator and Recorder+Critic seats do. A full team (4) and
     * the solo dev path return just [primaryRole].
     *
     * @param {string} primaryRole - The student's chosen/assigned role
     * @param {number} [teamSize] - Number of members (defaults to current team)
     * @returns {string[]} Array of all role keys the student is responsible for
     */
    getCombinedRoles(primaryRole, teamSize = null) {
        // The unparameterised fallback used the LIVE member count.
        //
        // Every gating caller passes an explicit, presence-derived size (the
        // decision system's recorder seat, the role picker). A call with no
        // size is therefore the analytics path — attributing a contribution to
        // the roles a student holds — and that is SCORING, which takes
        // CAPACITY. Sizing it from who happened to be connected meant one
        // absent teammate silently re-attributed everyone else's
        // contributions: a 4-person team with one away was scored as a trio,
        // so the away student's role vanished from the record instead of
        // reading as unfilled.
        //
        // `teamMembers` here is the module's own map, which is populated only
        // on surfaces that call setTeamMember — so on the rest it was already
        // falling through to 4 by accident rather than by decision.
        const size = teamSize
            || (window.TeamSize && window.TeamSize.capacity())
            || Object.keys(this.teamMembers).length || 4;

        // Full team – single role only
        if (size >= 4) return [primaryRole];

        // Teams of three and two: the seat that holds the role. A team of
        // three seats one student on Navigator+Narrator, so all four roles
        // operate in every team as the study design states (the 3-member
        // rule that dropped the Critic is gone); the Recorder and the Critic
        // keep a seat each. A team of two pairs Navigator+Narrator and
        // Recorder+Critic, as before.
        if (size === 3 || size === 2) {
            const seat = this.seatsFor(size).find(s => s.indexOf(primaryRole) !== -1);
            return seat ? seat.slice() : [primaryRole];
        }

        // Solo (size 0 or 1) – a real MARS-VET team is 2 to 4 students,
        // so the solo path only fires in dev/preview / when the team registry
        // isn't populated yet. Don't bleed all four roles into one
        // student's view; render only the role they chose at login.
        return [primaryRole];
    },

    /**
     * Get metadata for export
     */
    getMetadata() {
        const composition = this.getComposition();
        return {
            teamSize: composition.teamSize,
            assignedRoles: composition.assignedRoles,
            missingRoles: composition.missingRoles,
            isComplete: composition.isComplete,
            contingencyApplied: composition.contingency?.description || null,
            members: this.teamMembers
        };
    }
};

// Initialize on load
document.addEventListener('DOMContentLoaded', () => {
    TeamComposition.init();
});

// Export for use
window.TeamComposition = TeamComposition;
