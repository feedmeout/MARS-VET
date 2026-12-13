// Part of student-progress.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        // Initialize student leaderboard. The completion-screen CTA deep-links
        // here with ?focus=leaderboard — when that flag is set we render the
        // weekly-snapshot view (rankings frozen for the current ISO week so a
        // teacher still entering grades doesn't shuffle the standings under
        // the student's feet) and scroll the widget into view.
        document.addEventListener('DOMContentLoaded', function() {
            // Same fallback as loadStudentData(): paper students carry their
            // team name in the marsvet-condition blob, not marsvet-team-name.
            const teamName = localStorage.getItem('marsvet-team-name') || (function () {
                try { return (JSON.parse(localStorage.getItem('marsvet-condition') || 'null') || {}).teamName || null; }
                catch (e) { return null; }
            })();
            const params = new URLSearchParams(window.location.search);
            const focusLeaderboard = params.get('focus') === 'leaderboard';
            // PAPER-arm students have no AR sessions, so the ±1 "Your Standing"
            // view would render an empty state. Show the same ±1 window from
            // the class standings instead (teacher-published snapshot,
            // resolved by class NAME): the own team and the two adjacent ones.
            const paperArm = isPaperArmStudent();
            if (window.LeaderboardSystem && window.LeaderboardUI) {
                if (paperArm) {
                    let className = null, teacherUid = null;
                    try {
                        const cs = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null') || {};
                        className = cs.className || null;
                        teacherUid = cs.teacherUid || null;   // scope the snapshot to the owning teacher (no cross-class leak)
                    } catch (e) { /* none */ }
                    LeaderboardSystem.init({ className: className || undefined, teacherUid: teacherUid || undefined });
                    LeaderboardUI.renderClassStandings('student-leaderboard-container', { teamName: teamName });
                } else if (teamName) {
                    // `classId` is not passed: no key in the repo supplies
                    // it (it would always be the literal
                    // 'default-class'), and LeaderboardSystem only ever logs the
                    // field. Passing only what is used, like the class branch
                    // above. Deliberately NOT repointed at the live class
                    // linkage: className is a real scoping input and feeding it
                    // in here would change what the student sees.
                    LeaderboardSystem.init({ teamId: teamName });
                    LeaderboardUI.renderStudentDashboard('student-leaderboard-container', {
                        teamId: teamName,
                        // One freshness rule for BOTH routes. Freezing only the
                        // ?focus=leaderboard deep link would let the
                        // waiting-room button and the Standings tab show
                        // different rankings on the same device the same day.
                        // The snapshot invalidates on a newer publish
                        // (getWeeklySnapshot), so freezing both routes keeps
                        // them consistent AND current.
                        weeklySnapshot: true,
                        // Team Achievements render on the Growth tab — don't repeat
                        // them inside the Standings leaderboard widget.
                        showAchievements: false
                    });
                }
            }
            if (focusLeaderboard && typeof window.showProgressTab === 'function') {
                // Deep-link from the completion screen / lobby → open the
                // Standings tab directly (no scroll-hunting through the page).
                window.showProgressTab('standings');
            }
        });
