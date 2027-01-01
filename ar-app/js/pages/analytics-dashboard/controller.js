// Part of analytics/teacher-dashboard.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        // ==========================================
        // INTERNATIONALIZATION (EN / EL)
        // ==========================================
        // The LA dashboard renders inside an iframe in the teacher hub's
        // Analytics tab, and on a page of its own. Its language is the
        // teacher layer's (js/i18n-core.js, MarsI18n): the choice stored
        // under localStorage['marsvet_language'], else the browser's first
        // language, so the hub around the frame, the live dashboard and this
        // page always agree. A choice made in the hub reaches the frame as a
        // `storage` event; the layer re-applies and announces it
        // ('marsvet-language-changed', listener below), and the page re-runs
        // its renderers. English is the fallback for every key.
        //
        // The Greek speaks to the teacher in the polite plural, in sentence
        // case, with the terms of the glossary in
        // docs/architecture/10-i18n-content.md («συνεδρία» is a student's
        // session in the app, «μάθημα» the live class, «βοήθεια στο γράψιμο»
        // the writing support). The Greek has not yet been reviewed by a native
        // speaker. English values are the page's English,
        // byte for byte.
        const TD_LANG_KEY = 'marsvet_language';
        let TD_LANG = 'en';

        const TD_I18N = {
            en: {
                // Document + header
                'td.docTitle': 'MARS-VET Teacher Dashboard - Learning Analytics',
                'td.header.title': 'MARS-VET Teacher Dashboard',
                'td.header.subtitle': 'Real-time Learning Analytics',
                'td.demoBadge': 'Demo',
                // Header action buttons
                'td.btn.refresh': 'Refresh',
                'td.btn.demo': 'Demo',
                'td.btn.exitDemo': 'Exit Demo',
                'td.btn.exportRaw': 'Export Raw',
                'td.btn.exportRaw.title': 'Raw dump of every session + event as a single JSON file — for backup or debugging, not analysis-ready.',
                'td.btn.researchExport': 'Research Export',
                'td.btn.researchExport.title': 'Analysis-ready research dataset — Learning Analytics, Rashomon Sharing, Session Log and the Analysis Dataset as CSV/JSON for statistics.',
                'td.btn.clearData': 'Clear Data',
                'td.btn.recalculate': 'Recalculate',
                'td.btn.exportGrades': 'Export Grades',
                'td.btn.exportGrades.title': 'Download an Excel file with one line per team: the grade the app works out and, beside it, your own grade where you gave one. Not the same as the exports above.',
                'td.btn.cancel': 'Cancel',
                'td.btn.close': 'Close',
                // KPI labels
                'td.kpi.activeTeams': 'Active Teams',
                'td.kpi.totalSessions': 'Total Sessions',
                'td.kpi.wordsWritten': 'Words Written',
                'td.kpi.completionRate': 'Completion Rate',
                'td.kpi.avgTime': 'Avg. Time/Station',
                'td.kpi.collabIndex': 'Collaboration Index',
                'td.kpi.storyEngagement': 'Story Engagement',
                'td.kpi.vocabTermsUsed': 'Vocab Terms Used',
                'td.kpi.decisionPoints': 'Decision Points',
                'td.kpi.avgTimeFmt': '{n}m',
                // Tabs
                'td.tab.overview': 'Overview',
                'td.tab.teams': 'Teams',
                'td.tab.collaboration': 'Collaboration',
                'td.tab.language': 'Language Learning',
                'td.tab.grades': 'Grades & Submissions',
                // Panel titles
                'td.panel.writingAnalytics': 'Writing Analytics',
                'td.panel.liveActivity': 'Live Activity',
                'td.panel.scaffoldDist': 'Scaffolding Level Distribution',
                'td.panel.roleDist': 'Role Distribution',
                'td.roleDist.empty': 'No roles recorded yet — they appear once students start a session.',
                'td.panel.storytelling': 'Storytelling Engagement',
                'td.panel.teamProgress': 'Team Progress',
                'td.panel.roleInfoAccess': 'How often each role opened its information',
                'td.panel.commIndicators': 'Communication Indicators',
                'td.panel.vocabEngagement': 'Vocabulary Engagement',
                'td.panel.profVocab': 'Professional Vocabulary (Real-time)',
                'td.panel.writingSubmissions': 'Writing Submissions',
                'td.panel.studentGrades': 'Automatic Team Grades (scale 1–20)',
                'td.grades.note': 'The app works out the grades from completion (40%), writing (35%) and engagement (25%). Writing reaches 100% at an average of 150 words per report. Engagement counts points opened, words looked up, information shared and votes, and reaches 100% at an average of 10 actions per student per scenario. You give your own grade in the Grading tab of the class; the download has both.',
                // Scaffolding
                'td.scaffold.desc': 'Distribution of student activity across the two scaffolding levels — weeks 1–3 are HIGH, weeks 4–6 are LOW.',
                'td.scaffold.high': 'HIGH (Wk 1–3)',
                'td.scaffold.low': 'LOW (Wk 4–6)',
                'td.scaffold.none': 'NONE (research condition)',
                'td.level.none': 'none',
                'td.level.high': 'high',
                'td.level.medium': 'medium',
                'td.level.low': 'low',
                // Role labels
                'td.role.navigator': 'Navigator',
                'td.role.narrator': 'Narrator',
                'td.role.recorder': 'Recorder',
                'td.role.critic': 'Critic',
                'td.roleId.navigator': 'navigator',
                'td.roleId.narrator': 'narrator',
                'td.roleId.recorder': 'recorder',
                'td.roleId.critic': 'critic',
                'td.roleId.unknown': 'Unknown Role',
                // Role chart scope caption
                'td.roleScope.activeNow': 'Students active now',
                'td.roleScope.allRecorded': 'All recorded sessions',
                // Storytelling
                'td.story.arcProgression': 'Narrative Arc Progression',
                'td.story.exposition': 'Exposition',
                'td.story.rising': 'Rising',
                'td.story.climax': 'Climax',
                'td.story.resolution': 'Resolution',
                // Communication indicators
                'td.stat.infoShareEvents': 'Info Share Events',
                'td.stat.peerScaffolding': 'Peer Scaffolding',
                // Vocabulary engagement
                'td.vocab.termsViewed': 'Terms Viewed',
                'td.vocab.repeatLookups': 'Repeat Lookups',
                'td.vocab.audioPlays': 'Audio Plays',
                // Professional vocabulary
                'td.badge.liveAnalysis': 'Live Analysis',
                'td.profVocab.termsUsed': 'Professional Terms Used',
                'td.profVocab.ratio': 'Professional Vocab Ratio',
                'td.profVocab.typeToken': 'Type-Token Ratio',
                'td.profVocab.uniqueTerms': 'Unique Terms',
                'td.profVocab.detected': 'Professional Terms Detected',
                'td.profVocab.placeholder': 'Terms will appear here as students write...',
                'td.profVocab.qualityIndicator': 'Writing Quality Indicator',
                // Writing quality badge states
                'td.quality.awaiting': 'Awaiting Data',
                'td.quality.developing': 'Developing',
                'td.quality.adequate': 'Adequate',
                'td.quality.good': 'Good',
                'td.quality.excellent': 'Excellent',
                // Language functions
                // Table headers
                'td.th.team': 'Team',
                'td.th.scenario': 'Scenario',
                'td.th.progress': 'Progress',
                'td.th.currentLocation': 'Stations',
                'td.th.status': 'Status',
                'td.th.completion': 'Completion',
                'td.th.writing': 'Writing',
                'td.th.engagement': 'Engagement',
                'td.th.grade': 'Grade',
                'td.th.submitted': 'Submitted',
                'td.th.words': 'Words',
                'td.th.support': 'Support',
                'td.th.action': 'Action',
                // Grade legend
                'td.legend.excellent': '18-20: Excellent',
                'td.legend.veryGood': '15-17: Very Good',
                'td.legend.good': '12-14: Good',
                'td.legend.pass': '10-11: Pass',
                'td.legend.fail': '1-9: Fail',
                // Empty states
                'td.empty.waitingStudentActivity': 'Waiting for student activity...',
                'td.empty.waitingActivity': 'Waiting for activity...',
                'td.empty.noActiveSessions': 'No active sessions',
                'td.empty.noActiveSessions.desc': 'Data will appear when students start using the app',
                'td.empty.noActiveSessions.descSample': 'Data will appear when students start using the app — or explore the dashboard with sample data.',
                'td.empty.noSubmissions': 'No submissions',
                'td.empty.noSubmissions.desc': 'Submissions will appear here when students complete writing tasks',
                'td.empty.noGrades': 'No grades recorded',
                'td.empty.noGrades.desc': 'Grades will be calculated when students complete activities',
                // Team table dynamic
                'td.team.sessions': 'sessions',
                'td.team.session': 'session',
                'td.team.online': 'online',
                'td.team.teamOnline': 'team online',
                'td.team.teamsOnline': 'teams online',
                'td.team.ofTeamsOnline': 'of',
                'td.team.oneMoreNotShown': 'more team not shown',
                'td.team.moreNotShown': 'more teams not shown',
                'td.team.completed': 'completed',
                'td.team.completedOne': 'completed',
                'td.team.noneYet': 'None',
                'td.team.submittedOne': 'submitted',
                'td.team.submitted': 'submitted',
                'td.team.doneOne': 'Done',
                'td.team.done': 'Done',
                // Team status badges
                'td.status.notStarted': 'Not Started',
                'td.status.completed': 'Completed',
                'td.status.writing': 'Writing',
                'td.status.exploring': 'Exploring',
                'td.status.justEntered': 'Just Entered',
                // Activity feed event labels
                'td.activity.writingSubmitted': 'Writing submitted',
                'td.activity.audioPlayed': 'Audio played',
                'td.activity.scenarioCompleted': 'Scenario completed',
                'td.activity.visitedLocation': 'Visited Station',
                'td.activity.submissionBlocked': 'Submission blocked — observations incomplete',
                'td.activity.decisionMade': 'Decision made',
                'td.activity.sessionEnded': 'Session ended',
                'td.activity.nStudents': '{n} students',
                // Charts
                'td.chart.station': 'Station',
                'td.chart.avgWords': 'Avg. Words Written',
                'td.chart.avgTime': 'Avg. Time (min)',
                // Submissions table
                'td.sub.view': 'View report',
                'td.sub.fromHub': 'graded in the hub',
                'td.sub.gradeNotRead': 'could not be read',
                // Grading modal
                'td.modal.team': 'Team:',
                'td.modal.role': 'Role:',
                'td.modal.scenario': 'Scenario:',
                'td.modal.submitted': 'Submitted:',
                'td.modal.words': 'Words:',
                'td.modal.studentWriting': 'Student Writing:',
                'td.modal.noContent': '(No content)',
                'td.modal.viewSubmission': 'Submission',
                'td.modal.teamGrade': 'Team grade:',
                'td.modal.feedback': 'Feedback:',
                'td.modal.gradeInHub': "Grades are entered in the Hub's Grading tab, once for the whole team.",
                'td.modal.you': 'you',
                'td.modal.gradedBy': 'Graded by',
                'td.modal.unknown': 'Unknown',
                // Rubric options
                // Grade labels (the grade file + getGradeLabel)
                'td.grade.sheet': 'Grades',
                'td.grade.excellent': 'Excellent',
                'td.grade.veryGood': 'Very Good',
                'td.grade.good': 'Good',
                'td.grade.pass': 'Pass',
                'td.grade.fail': 'Fail',
                'td.grade.incomplete': 'Incomplete data',
                'td.activity.limits': 'Only part of the activity has loaded. Reopen this page to load older lessons. Teams with missing data have no calculated grade yet.',
                // Research export panel
                'td.research.title': 'Research Data Export',
                'td.research.intro': 'Export the three research-guide tables — Learning Analytics, Rashomon Sharing, Session Log — plus the Analysis Dataset the statistics run on, the Manipulation Check, the paper arm\'s Observer Coding, or every research table at once.',
                'td.research.la.name': 'Learning Analytics',
                'td.research.la.desc': 'One row per student x session x location (6 core metrics)',
                'td.research.rashomon.name': 'Rashomon Sharing',
                'td.research.rashomon.desc': 'One row per share event (only in the AR conditions where the information is divided among the roles)',
                'td.research.sessionLog.name': 'Session Log',
                'td.research.sessionLog.desc': 'One row per student x session (attendance + flags)',
                'td.research.analysis.name': 'Analysis Dataset',
                'td.research.analysis.desc': 'One row per student and per student-week, with the 2x2 factors, questionnaire scores and attendance — the file the statistics run on',
                'td.research.manip.name': 'Manipulation Check',
                'td.research.manip.desc': 'One row per team x week: role-exclusive access, cross-role sharing and turn balance, beside the team\'s T2 and T3 condition-check answers',
                'td.research.observer.name': 'Observer Coding',
                'td.research.observer.desc': 'Paper arm: one row per team x station, the tallies from the observer coding sheet mapped onto the app\'s own measures (turn balance, sharing, hints, consensus, report words) and marked OBSERVER_CODED. Typed in under Grading in the hub',
                'td.research.all.name': 'All Research Tables',
                'td.research.all.desc': 'Every table of the research export, from school and teacher down to student, with sessions, stations, surveys, the manipulation check, the observer coding and the analysis views — CSV files plus the register of known dataset discontinuities',
                'td.research.downloadAll': 'Download all tables',
                'td.research.exportAllJson': 'Export All (JSON)',
                'td.research.exportAllCsv': 'Export All (CSV)',
                'td.research.truncated': 'Only the newest 500 sessions (and the newest 500 events of each) are loaded here, and the events of older sessions load a few lessons at a time on each visit, so the three tables leave out data. For the complete tables, use the export in the hub\'s Admin tab.',
                'td.research.paperLog': 'The paper progress log holds only the classes of your own account. For other teachers\' paper classes, attendance stays empty in the analysis files.',
                'td.research.paperLogAll': 'The paper progress log and the attendance in the analysis files hold the paper classes of every teacher.',
                'td.research.study.label': 'Study',
                'td.research.study.all': 'All dates',
                'td.research.study.hint': 'A study keeps only the records dated on its days, in every table that has dates. The list shows the studies the admin has given days in the hub\'s Research programme. With two or more, the analysis files also list any learner seen in two studies.',
                'td.research.study.programme.teacher-evaluation': 'Teacher evaluation',
                'td.research.study.programme.student-evaluation': 'Student evaluation',
                // Alerts / confirms
                'td.alert.gradesRecalculated': 'Grades recalculated from current data.',
                'td.alert.gradesNotRead': 'The file was not made: some of the lessons could not be read. Check your connection and try again.',
                'td.alert.handGradesNotRead': 'The file was not made: the grades that you gave could not be read. Check your connection and try again.',
                'td.alert.dataExportMissing': 'The export tool did not load. Reload the page and try again.',
                'td.alert.analysisExportMissing': 'The analysis tool did not load. Reload the page and try again.',
                'td.alert.analysisExportEmpty': 'No participants to export yet. The analysis dataset is built from sessions and questionnaire responses — sign in as a teacher and check that at least one of those exists.',
                'td.alert.analysisExportFailed': 'We could not prepare the analysis dataset. Check your connection, make sure you are signed in as a teacher and try again.',
                'td.alert.manipExportEmpty': 'No team has AR sessions to export yet. The manipulation check is built from the teams\' AR sessions — sign in as a teacher and check that at least one exists.',
                'td.alert.observerExportEmpty': 'No observer codes to export yet. They are typed in under Grading in the hub, for a paper class, from the observer coding sheet of the print kit.',
                'td.alert.researchExportFailed': 'The export could not be built. Reading it needs a signed-in teacher account — sign in and try again.',
                'td.alert.readFailed': 'Export stopped. No file was saved. Could not read {collections}.',
                'td.alert.readLimit': 'The app has reached its limit for today. It works again at 10:00 in the morning (Greek time).',
                'td.alert.readLine': 'Check the connection. If it works, the app may have reached its limit for today. It then works again at 10:00 in the morning (Greek time).',
                'td.alert.readKept': 'The events read so far are kept on your device. The next export goes on from there.',
                'td.confirm.clearData': 'Clear Data removes the sample data and the copy of the session records the dashboard keeps on the device. Nothing in the database is deleted. The dashboard reloads the available records. Sessions the device has not sent yet stay on it until they are sent.\n\nContinue?',
                'td.alert.clearPartial': 'Some of the data on the device may not have been cleared. Reload the page and try again.'
            },
            el: {
                // Document + header
                'td.docTitle': 'MARS-VET · Αναλυτικά στοιχεία μάθησης',
                'td.header.title': 'MARS-VET · Αναλυτικά στοιχεία',
                'td.header.subtitle': 'Η πρόοδος των μαθητών σε πραγματικό χρόνο',
                'td.demoBadge': 'Δοκιμή',
                // Header action buttons
                'td.btn.refresh': 'Ανανέωση',
                'td.btn.demo': 'Δοκιμαστικά δεδομένα',
                'td.btn.exitDemo': 'Χωρίς δοκιμαστικά δεδομένα',
                'td.btn.exportRaw': 'Εξαγωγή όλων (JSON)',
                'td.btn.exportRaw.title': 'Όλες οι συνεδρίες και όσα κατέγραψε η εφαρμογή σε αυτές, σε ένα αρχείο JSON: για αντίγραφο ασφαλείας ή για έλεγχο σφαλμάτων, όχι για ανάλυση.',
                'td.btn.researchExport': 'Εξαγωγή για την έρευνα',
                'td.btn.researchExport.title': 'Τα δεδομένα της έρευνας, έτοιμα για ανάλυση: Μαθησιακά Αναλυτικά, Μοίρασμα Rashomon, Αρχείο Συνεδριών και Σύνολο Δεδομένων Ανάλυσης, σε CSV/JSON για τη στατιστική.',
                'td.btn.clearData': 'Καθαρισμός δεδομένων',
                'td.btn.recalculate': 'Νέος υπολογισμός',
                'td.btn.exportGrades': 'Εξαγωγή βαθμών',
                'td.btn.exportGrades.title': 'Λήψη αρχείου Excel με μία γραμμή για κάθε ομάδα: ο βαθμός που υπολογίζει η εφαρμογή και, δίπλα, ο δικός σας βαθμός όπου έχετε βάλει. Είναι άλλο αρχείο από τις εξαγωγές παραπάνω.',
                'td.btn.cancel': 'Ακύρωση',
                'td.btn.close': 'Κλείσιμο',
                // KPI labels
                'td.kpi.activeTeams': 'Ενεργές ομάδες',
                'td.kpi.totalSessions': 'Συνεδρίες συνολικά',
                'td.kpi.wordsWritten': 'Λέξεις που γράφτηκαν',
                'td.kpi.completionRate': 'Ποσοστό ολοκλήρωσης',
                'td.kpi.avgTime': 'Μέσος χρόνος ανά σταθμό',
                'td.kpi.collabIndex': 'Δείκτης συνεργασίας',
                'td.kpi.storyEngagement': 'Ενασχόληση με την ιστορία',
                'td.kpi.vocabTermsUsed': 'Λέξεις του λεξιλογίου σε χρήση',
                'td.kpi.decisionPoints': 'Αποφάσεις των ομάδων',
                'td.kpi.avgTimeFmt': '{n} λεπ.',
                // Tabs
                'td.tab.overview': 'Επισκόπηση',
                'td.tab.teams': 'Ομάδες',
                'td.tab.collaboration': 'Συνεργασία',
                'td.tab.language': 'Εκμάθηση γλώσσας',
                'td.tab.grades': 'Βαθμοί και αναφορές',
                // Panel titles
                'td.panel.writingAnalytics': 'Το γράψιμο ανά σταθμό',
                'td.panel.liveActivity': 'Ζωντανή δραστηριότητα',
                'td.panel.scaffoldDist': 'Βοήθεια στο γράψιμο: πλήρης ή λίγη',
                'td.panel.roleDist': 'Οι ρόλοι των μαθητών',
                'td.roleDist.empty': 'Δεν έχουν καταγραφεί ρόλοι ακόμη· εμφανίζονται μόλις οι μαθητές ξεκινήσουν.',
                'td.panel.storytelling': 'Η πορεία μέσα στην ιστορία',
                'td.panel.teamProgress': 'Η πρόοδος των ομάδων',
                'td.panel.roleInfoAccess': 'Πόσο άνοιξε κάθε ρόλος τις δικές του πληροφορίες',
                'td.panel.commIndicators': 'Η επικοινωνία στην ομάδα',
                'td.panel.vocabEngagement': 'Η χρήση του λεξιλογίου',
                'td.panel.profVocab': 'Επαγγελματικό λεξιλόγιο (ζωντανά)',
                'td.panel.writingSubmissions': 'Αναφορές που στάλθηκαν',
                'td.panel.studentGrades': 'Αυτόματοι βαθμοί των ομάδων (κλίμακα 1–20)',
                'td.grades.note': 'Τους βαθμούς αυτούς τους υπολογίζει η εφαρμογή από την ολοκλήρωση (40%), το γράψιμο (35%) και τη συμμετοχή (25%). Το γράψιμο φτάνει το 100% με μέσο όρο 150 λέξεις ανά αναφορά. Η συμμετοχή μετρά τα σημεία που άνοιξαν οι μαθητές, τις λέξεις που πάτησαν, τις πληροφορίες που μοιράστηκαν και τις ψήφους τους, και φτάνει το 100% με μέσο όρο 10 ενέργειες ανά μαθητή και σενάριο. Τον δικό σας βαθμό τον βάζετε στην καρτέλα «Βαθμολόγηση» της τάξης· το αρχείο της εξαγωγής έχει και τους δύο.',
                // Scaffolding
                'td.scaffold.desc': 'Πόση από τη δουλειά των μαθητών έγινε με πλήρη βοήθεια στο γράψιμο (εβδομάδες 1–3) και πόση με λίγη βοήθεια (εβδομάδες 4–6).',
                'td.scaffold.high': 'Πλήρης βοήθεια (εβδ. 1–3)',
                'td.scaffold.low': 'Λίγη βοήθεια (εβδ. 4–6)',
                'td.scaffold.none': 'Καμία βοήθεια (ερευνητική συνθήκη)',
                'td.level.none': 'χωρίς βοήθεια',
                'td.level.high': 'πλήρης βοήθεια',
                'td.level.medium': 'μέτρια βοήθεια',
                'td.level.low': 'λίγη βοήθεια',
                // Role labels
                'td.role.navigator': 'Πλοηγός',
                'td.role.narrator': 'Αφηγητής',
                'td.role.recorder': 'Καταγραφέας',
                'td.role.critic': 'Κριτικός',
                'td.roleId.navigator': 'Πλοηγός',
                'td.roleId.narrator': 'Αφηγητής',
                'td.roleId.recorder': 'Καταγραφέας',
                'td.roleId.critic': 'Κριτικός',
                'td.roleId.unknown': 'Χωρίς ρόλο',
                // Role chart scope caption
                'td.roleScope.activeNow': 'Μαθητές που δουλεύουν τώρα',
                'td.roleScope.allRecorded': 'Όλες οι καταγεγραμμένες συνεδρίες',
                // Storytelling
                'td.story.arcProgression': 'Πόσο προχώρησαν μέσα στην ιστορία',
                'td.story.exposition': 'Αρχή',
                'td.story.rising': 'Ανάπτυξη',
                'td.story.climax': 'Κορύφωση',
                'td.story.resolution': 'Λύση',
                // Communication indicators
                'td.stat.infoShareEvents': 'Φορές που μοιράστηκαν πληροφορίες',
                'td.stat.peerScaffolding': 'Βοήθεια ανάμεσα στους μαθητές',
                // Vocabulary engagement
                'td.vocab.termsViewed': 'Λέξεις που άνοιξαν',
                'td.vocab.repeatLookups': 'Επαναλήψεις αναζήτησης',
                'td.vocab.audioPlays': 'Φορές που άκουσαν την προφορά',
                // Professional vocabulary
                'td.badge.liveAnalysis': 'Ζωντανά',
                'td.profVocab.termsUsed': 'Επαγγελματικές λέξεις που χρησιμοποίησαν',
                'td.profVocab.ratio': 'Ποσοστό επαγγελματικών λέξεων',
                'td.profVocab.typeToken': 'Ποικιλία λεξιλογίου',
                'td.profVocab.uniqueTerms': 'Διαφορετικές λέξεις',
                'td.profVocab.detected': 'Επαγγελματικές λέξεις που βρέθηκαν',
                'td.profVocab.placeholder': 'Οι λέξεις εμφανίζονται εδώ καθώς γράφουν οι μαθητές…',
                'td.profVocab.qualityIndicator': 'Η ποιότητα του γραψίματος',
                // Writing quality badge states
                'td.quality.awaiting': 'Δεν υπάρχουν δεδομένα ακόμη',
                'td.quality.developing': 'Σε εξέλιξη',
                'td.quality.adequate': 'Επαρκής',
                'td.quality.good': 'Καλή',
                'td.quality.excellent': 'Άριστη',
                // Language functions
                // Table headers
                'td.th.team': 'Ομάδα',
                'td.th.scenario': 'Σενάριο',
                'td.th.progress': 'Πρόοδος',
                'td.th.currentLocation': 'Σταθμοί',
                'td.th.status': 'Κατάσταση',
                'td.th.completion': 'Ολοκλήρωση',
                'td.th.writing': 'Γράψιμο',
                'td.th.engagement': 'Συμμετοχή',
                'td.th.grade': 'Βαθμός',
                'td.th.submitted': 'Στάλθηκε',
                'td.th.words': 'Λέξεις',
                'td.th.support': 'Βοήθεια',
                'td.th.action': 'Ενέργεια',
                // Grade legend
                'td.legend.excellent': '18-20: Άριστα',
                'td.legend.veryGood': '15-17: Πολύ καλά',
                'td.legend.good': '12-14: Καλά',
                'td.legend.pass': '10-11: Βάση',
                'td.legend.fail': '1-9: Κάτω από τη βάση',
                // Empty states
                'td.empty.waitingStudentActivity': 'Περιμένουμε να ξεκινήσουν οι μαθητές…',
                'td.empty.waitingActivity': 'Περιμένουμε τις πρώτες κινήσεις…',
                'td.empty.noActiveSessions': 'Καμία συνεδρία σε εξέλιξη',
                'td.empty.noActiveSessions.desc': 'Τα δεδομένα εμφανίζονται μόλις οι μαθητές αρχίσουν να χρησιμοποιούν την εφαρμογή',
                'td.empty.noActiveSessions.descSample': 'Τα δεδομένα εμφανίζονται μόλις οι μαθητές αρχίσουν να χρησιμοποιούν την εφαρμογή. Μπορείτε και να δείτε τη σελίδα με δοκιμαστικά δεδομένα.',
                'td.empty.noSubmissions': 'Καμία αναφορά ακόμη',
                'td.empty.noSubmissions.desc': 'Οι αναφορές εμφανίζονται εδώ μόλις τις στείλουν οι ομάδες',
                'td.empty.noGrades': 'Κανένας βαθμός ακόμη',
                'td.empty.noGrades.desc': 'Οι βαθμοί υπολογίζονται μόλις οι μαθητές ολοκληρώσουν δραστηριότητες',
                // Team table dynamic
                'td.team.sessions': 'συνεδρίες',
                'td.team.session': 'συνεδρία',
                'td.team.online': 'σε σύνδεση',
                'td.team.teamOnline': 'ομάδα σε σύνδεση',
                'td.team.teamsOnline': 'ομάδες σε σύνδεση',
                'td.team.ofTeamsOnline': 'από',
                'td.team.oneMoreNotShown': 'ακόμη ομάδα δεν εμφανίζεται',
                'td.team.moreNotShown': 'ακόμη ομάδες δεν εμφανίζονται',
                'td.team.completed': 'ολοκληρώθηκαν',
                'td.team.completedOne': 'ολοκληρώθηκε',
                'td.team.noneYet': 'Κανένας ακόμη',
                'td.team.submittedOne': 'στάλθηκε',
                'td.team.submitted': 'στάλθηκαν',
                'td.team.doneOne': 'ολοκληρωμένος',
                'td.team.done': 'ολοκληρωμένοι',
                // Team status badges
                'td.status.notStarted': 'Δεν ξεκίνησε',
                'td.status.completed': 'Ολοκληρώθηκε',
                'td.status.writing': 'Γράφει',
                'td.status.exploring': 'Εξερευνά',
                'td.status.justEntered': 'Μόλις μπήκε',
                // Activity feed event labels
                'td.activity.writingSubmitted': 'Στάλθηκε αναφορά',
                'td.activity.audioPlayed': 'Άκουσαν ήχο',
                'td.activity.scenarioCompleted': 'Ολοκληρώθηκε το σενάριο',
                'td.activity.visitedLocation': 'Πήγαν στον σταθμό',
                'td.activity.submissionBlocked': 'Η αναφορά δεν στάλθηκε: λείπουν παρατηρήσεις',
                'td.activity.decisionMade': 'Η ομάδα πήρε απόφαση',
                'td.activity.sessionEnded': 'Η συνεδρία τελείωσε',
                'td.activity.nStudents': '{n} μαθητές',
                // Charts
                'td.chart.station': 'Σταθμός',
                'td.chart.avgWords': 'Μέσος αριθμός λέξεων',
                'td.chart.avgTime': 'Μέσος χρόνος (λεπτά)',
                // Submissions table
                'td.sub.view': 'Προβολή αναφοράς',
                'td.sub.fromHub': 'βαθμολογήθηκε στον χώρο εκπαιδευτικού',
                'td.sub.gradeNotRead': 'δεν διαβάστηκε',
                // Grading modal
                'td.modal.team': 'Ομάδα:',
                'td.modal.role': 'Ρόλος:',
                'td.modal.scenario': 'Σενάριο:',
                'td.modal.submitted': 'Στάλθηκε:',
                'td.modal.words': 'Λέξεις:',
                'td.modal.studentWriting': 'Τι έγραψαν οι μαθητές:',
                'td.modal.noContent': '(Χωρίς κείμενο)',
                'td.modal.viewSubmission': 'Αναφορά',
                'td.modal.teamGrade': 'Βαθμός ομάδας:',
                'td.modal.feedback': 'Ανατροφοδότηση:',
                'td.modal.gradeInHub': 'Οι βαθμοί μπαίνουν στην καρτέλα «Βαθμολόγηση» του χώρου εκπαιδευτικού, μία φορά για όλη την ομάδα.',
                'td.modal.you': 'εσάς',
                'td.modal.gradedBy': 'Βαθμολόγηση από',
                'td.modal.unknown': 'Άγνωστη',
                // Rubric options
                // Grade labels (the grade file + getGradeLabel)
                'td.grade.sheet': 'Βαθμοί',
                'td.grade.excellent': 'Άριστα',
                'td.grade.veryGood': 'Πολύ καλά',
                'td.grade.good': 'Καλά',
                'td.grade.pass': 'Βάση',
                'td.grade.fail': 'Κάτω από τη βάση',
                'td.grade.incomplete': 'Ελλιπή στοιχεία',
                'td.activity.limits': 'Έχει φορτωθεί μόνο μέρος της δραστηριότητας. Ανοίξτε ξανά τη σελίδα για να δείτε παλιότερα μαθήματα. Για τις ομάδες με ελλιπή στοιχεία δεν έχει υπολογιστεί ακόμη βαθμός.',
                // Research export panel
                'td.research.title': 'Εξαγωγή δεδομένων της έρευνας',
                'td.research.intro': 'Εξαγωγή των τριών πινάκων του ερευνητικού οδηγού (Μαθησιακά Αναλυτικά, Μοίρασμα Rashomon, Αρχείο Συνεδριών), μαζί με το Σύνολο Δεδομένων Ανάλυσης πάνω στο οποίο γίνεται η στατιστική, τον Έλεγχο Χειρισμού, την Κωδικοποίηση Παρατήρησης της συνθήκης χαρτιού ή όλους τους πίνακες της έρευνας μαζί.',
                'td.research.la.name': 'Μαθησιακά Αναλυτικά',
                'td.research.la.desc': 'Μία γραμμή για κάθε μαθητή × συνεδρία × σταθμό (6 βασικές μετρήσεις)',
                'td.research.rashomon.name': 'Μοίρασμα Rashomon',
                'td.research.rashomon.desc': 'Μία γραμμή για κάθε μοίρασμα (μόνο στις συνθήκες AR όπου κάθε ρόλος βλέπει δικά του στοιχεία)',
                'td.research.sessionLog.name': 'Αρχείο Συνεδριών',
                'td.research.sessionLog.desc': 'Μία γραμμή για κάθε μαθητή × συνεδρία (παρουσίες και σημάνσεις)',
                'td.research.analysis.name': 'Σύνολο Δεδομένων Ανάλυσης',
                'td.research.analysis.desc': 'Μία γραμμή για κάθε μαθητή και για κάθε μαθητή × εβδομάδα, με τους παράγοντες του σχεδιασμού 2x2, τις βαθμολογίες των ερωτηματολογίων και τις παρουσίες: το αρχείο πάνω στο οποίο γίνεται η στατιστική',
                'td.research.manip.name': 'Έλεγχος Χειρισμού',
                'td.research.manip.desc': 'Μία γραμμή για κάθε ομάδα × εβδομάδα: πρόσβαση στις πληροφορίες που έχει μόνο ο ρόλος, μοίρασμα ανάμεσα στους ρόλους και ισορροπία στον λόγο, δίπλα στις απαντήσεις της ομάδας στις ερωτήσεις ελέγχου της συνθήκης στο T2 και στο T3',
                'td.research.observer.name': 'Κωδικοποίηση Παρατήρησης',
                'td.research.observer.desc': 'Συνθήκη χαρτιού: μία γραμμή για κάθε ομάδα × σταθμό, οι μετρήσεις του φύλλου κωδικοποίησης παρατήρησης αντιστοιχισμένες στους δείκτες της εφαρμογής (ισορροπία συμμετοχής, μοίρασμα, υποδείξεις, συμφωνία, λέξεις της αναφοράς), με τη σήμανση OBSERVER_CODED. Καταχωρούνται στη «Βαθμολόγηση» του χώρου εκπαιδευτικού',
                'td.research.all.name': 'Όλοι οι πίνακες της έρευνας',
                'td.research.all.desc': 'Κάθε πίνακας της ερευνητικής εξαγωγής, από το σχολείο και τον εκπαιδευτικό ως τον μαθητή, με συνεδρίες, σταθμούς, ερωτηματολόγια, τον Έλεγχο Χειρισμού, την Κωδικοποίηση Παρατήρησης και τις όψεις ανάλυσης: αρχεία CSV μαζί με τον κατάλογο των γνωστών ασυνεχειών των δεδομένων',
                'td.research.downloadAll': 'Λήψη όλων των πινάκων',
                'td.research.exportAllJson': 'Εξαγωγή όλων (JSON)',
                'td.research.exportAllCsv': 'Εξαγωγή όλων (CSV)',
                'td.research.truncated': 'Εδώ φορτώνονται μόνο οι 500 πιο πρόσφατες συνεδρίες (και τα 500 πιο πρόσφατα συμβάντα της καθεμιάς), και τα συμβάντα των παλαιότερων συνεδριών φορτώνονται λίγα μαθήματα τη φορά σε κάθε επίσκεψη· γι’ αυτό οι τρεις πίνακες παραλείπουν δεδομένα. Για τους πλήρεις πίνακες, χρησιμοποιήστε την εξαγωγή στην καρτέλα «Διαχείριση» του χώρου εκπαιδευτικού.',
                'td.research.paperLog': 'Η πρόοδος των τάξεων με χαρτί περιλαμβάνει μόνο τις τάξεις αυτού του λογαριασμού. Για τις τάξεις με χαρτί άλλων εκπαιδευτικών, οι παρουσίες μένουν κενές στα αρχεία ανάλυσης.',
                'td.research.paperLogAll': 'Η πρόοδος των τάξεων με χαρτί και οι παρουσίες στα αρχεία ανάλυσης περιλαμβάνουν τις τάξεις όλων των εκπαιδευτικών.',
                'td.research.study.label': 'Μελέτη',
                'td.research.study.all': 'Όλες οι ημερομηνίες',
                'td.research.study.hint': 'Μια μελέτη κρατά μόνο τις εγγραφές με ημερομηνία μέσα στις ημέρες της, σε κάθε πίνακα που έχει ημερομηνίες. Η λίστα δείχνει τις μελέτες στις οποίες ο διαχειριστής έχει ορίσει ημέρες στο Ερευνητικό πρόγραμμα του χώρου εκπαιδευτικού. Όταν είναι δύο ή περισσότερες, τα αρχεία της ανάλυσης δείχνουν επίσης κάθε μαθητή που εμφανίζεται σε δύο μελέτες.',
                'td.research.study.programme.teacher-evaluation': 'Αξιολόγηση από εκπαιδευτικούς',
                'td.research.study.programme.student-evaluation': 'Αξιολόγηση από μαθητές',
                // Alerts / confirms
                'td.alert.gradesRecalculated': 'Οι βαθμοί υπολογίστηκαν ξανά από τα τωρινά δεδομένα.',
                'td.alert.gradesNotRead': 'Το αρχείο δεν φτιάχτηκε: δεν ήταν δυνατή η ανάγνωση κάποιων μαθημάτων. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.',
                'td.alert.handGradesNotRead': 'Το αρχείο δεν φτιάχτηκε: δεν ήταν δυνατή η ανάγνωση των βαθμών που βάλατε. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.',
                'td.alert.dataExportMissing': 'Δεν φορτώθηκε το εργαλείο εξαγωγής. Ανανεώστε τη σελίδα και δοκιμάστε ξανά.',
                'td.alert.analysisExportMissing': 'Δεν φορτώθηκε το εργαλείο ανάλυσης. Ανανεώστε τη σελίδα και δοκιμάστε ξανά.',
                'td.alert.analysisExportEmpty': 'Δεν υπάρχουν ακόμη συμμετέχοντες για εξαγωγή. Το Σύνολο Δεδομένων Ανάλυσης φτιάχνεται από τις συνεδρίες και τις απαντήσεις στα ερωτηματολόγια: συνδεθείτε ως εκπαιδευτικός και ελέγξτε ότι υπάρχει τουλάχιστον ένα από τα δύο.',
                'td.alert.analysisExportFailed': 'Δεν μπορέσαμε να ετοιμάσουμε το σύνολο δεδομένων για ανάλυση. Ελέγξτε τη σύνδεσή σας, βεβαιωθείτε ότι έχετε συνδεθεί ως εκπαιδευτικός και δοκιμάστε ξανά.',
                'td.alert.manipExportEmpty': 'Καμία ομάδα δεν έχει ακόμη συνεδρίες AR για εξαγωγή. Ο Έλεγχος Χειρισμού φτιάχνεται από τις συνεδρίες AR των ομάδων: συνδεθείτε ως εκπαιδευτικός και ελέγξτε ότι υπάρχει τουλάχιστον μία.',
                'td.alert.observerExportEmpty': 'Δεν υπάρχει ακόμη κωδικοποίηση παρατήρησης για εξαγωγή. Καταχωρείται στη «Βαθμολόγηση» του χώρου εκπαιδευτικού, για τάξη που δουλεύει σε χαρτί, από το φύλλο κωδικοποίησης παρατήρησης του έντυπου σετ σταθμών.',
                'td.alert.researchExportFailed': 'Η εξαγωγή δεν φτιάχτηκε. Χρειάζεται συνδεδεμένο λογαριασμό εκπαιδευτικού: συνδεθείτε και δοκιμάστε ξανά.',
                'td.alert.readFailed': 'Η εξαγωγή διακόπηκε και δεν αποθηκεύτηκε κανένα αρχείο. Δεν ήταν δυνατή η ανάγνωση των συλλογών {collections}.',
                'td.alert.readLimit': 'Η εφαρμογή έφτασε το όριό της για σήμερα. Θα λειτουργεί ξανά στις 10:00 το πρωί (ώρα Ελλάδας).',
                'td.alert.readLine': 'Ελέγξτε τη σύνδεση. Αν λειτουργεί, ίσως η εφαρμογή έφτασε το όριό της για σήμερα. Τότε θα λειτουργεί ξανά στις 10:00 το πρωί (ώρα Ελλάδας).',
                'td.alert.readKept': 'Τα συμβάντα που διαβάστηκαν έως τώρα φυλάσσονται σε αυτή τη συσκευή. Η επόμενη εξαγωγή συνεχίζει από εκεί.',
                'td.confirm.clearData': 'Ο καθαρισμός αφαιρεί τα δοκιμαστικά δεδομένα και το αντίγραφο των συνεδριών που κρατά η σελίδα σε αυτή τη συσκευή. Από τη βάση δεδομένων δεν διαγράφεται τίποτα. Η σελίδα φορτώνει ξανά τις διαθέσιμες εγγραφές. Όσες συνεδρίες η συσκευή δεν έχει στείλει ακόμη μένουν σε αυτήν μέχρι να σταλούν.\n\nΝα γίνει ο καθαρισμός;',
                'td.alert.clearPartial': 'Ίσως δεν καθαρίστηκαν όλα τα δεδομένα της συσκευής. Φορτώστε ξανά τη σελίδα και δοκιμάστε πάλι.'
            }
        };

        // The table joins the teacher layer, so the layer's walker
        // (MarsI18n.apply, which the page's switch runs) and applyTDLang
        // below agree on every [data-i18n] node of the page.
        try {
            if (window.MarsI18n && typeof window.MarsI18n.addTable === 'function') {
                const flat = {};
                Object.keys(TD_I18N.en).forEach((k) => { flat[k] = { en: TD_I18N.en[k], el: TD_I18N.el[k] }; });
                window.MarsI18n.addTable(flat, 'analytics');
            }
        } catch (_) { /* the page's own applier still runs */ }

        // Dates, times and numbers in the page's language. Greek through the
        // layer (el-GR, on a 24-hour clock); English as the page always wrote
        // them, in the browser's own English format (MarsI18n.locale(): 'en-GB'
        // when the browser itself is not English, so an English page never
        // shows a Greek «μ.μ.»).
        function tdLocale() {
            try {
                if (window.MarsI18n && typeof window.MarsI18n.locale === 'function') return window.MarsI18n.locale('en');
            } catch (_) { /* the browser's default */ }
            return undefined;
        }
        function tdTime(v) {
            if (TD_LANG === 'el' && window.MarsI18n && typeof window.MarsI18n.formatTime === 'function') {
                return window.MarsI18n.formatTime(v, { second: '2-digit' });
            }
            return new Date(v).toLocaleTimeString(tdLocale());
        }
        function tdDateTime(v) {
            if (TD_LANG === 'el' && window.MarsI18n && typeof window.MarsI18n.formatDateTime === 'function') {
                return window.MarsI18n.formatDateTime(v);
            }
            return new Date(v).toLocaleString(tdLocale());
        }
        function tdNumber(n, extra) {
            if (TD_LANG === 'el' && window.MarsI18n && typeof window.MarsI18n.formatNumber === 'function') {
                return window.MarsI18n.formatNumber(n, extra);
            }
            return Number(n).toLocaleString(tdLocale(), extra);
        }
        // A role as the session stores it (navigator, narrator, recorder,
        // critic; 'Unknown Role' when none was given). English shows the
        // stored value as the page always did; Greek shows the role's name.
        function tdRoleName(role) {
            const id = String(role || '');
            if (TD_LANG !== 'el') return id;
            const k = id.toLowerCase() === 'unknown role' ? 'unknown' : id.toLowerCase();
            return Object.prototype.hasOwnProperty.call(TD_I18N.el, 'td.roleId.' + k) ? tdT('td.roleId.' + k) : id;
        }
        // The writing-support level a submission records (high, medium, low,
        // none), the same way.
        function tdLevelName(level) {
            const id = String(level || '');
            if (TD_LANG !== 'el') return id;
            return Object.prototype.hasOwnProperty.call(TD_I18N.el, 'td.level.' + id) ? tdT('td.level.' + id) : id;
        }

        // A story by its name in the page's language. The hub around this frame
        // holds the stories; opened on its own, or for a story that was taken
        // down, the page shows the story's code. The exports keep the codes.
        function tdStoryName(id) {
            try {
                const hub = window.parent;
                return (hub !== window && typeof hub.hubStoryNameOf === 'function' && hub.hubStoryNameOf(id)) || '';
            } catch (_) { return ''; } // the page around the frame is not ours
        }
        function tdStoriesHtml(ids) {
            return ids.filter(Boolean).map((id) => {
                const name = tdStoryName(id);
                return name ? escapeHtml(name) : `<span translate="no">${escapeHtml(id)}</span>`;
            }).join(' · ') || '-';
        }

        // Return the current-language string for `key`, falling back to the
        // English entry and then to the supplied fallbackEn (or the key).
        function tdT(key, fallbackEn) {
            const lang = (TD_LANG === 'el') ? 'el' : 'en';
            const table = TD_I18N[lang] || TD_I18N.en;
            if (Object.prototype.hasOwnProperty.call(table, key)) return table[key];
            if (Object.prototype.hasOwnProperty.call(TD_I18N.en, key)) return TD_I18N.en[key];
            return (fallbackEn != null) ? fallbackEn : key;
        }

        // The page's language: the teacher layer's answer (MarsI18n.lang(),
        // js/i18n-core.js), the same the hub and the live dashboard give.
        //
        // The teacher tier is bilingual: every teacher surface reads the one
        // layer, so they cannot disagree (a half-translated blend of the two
        // languages is what that rules out), and the suite fails on English left
        // on a Greek teacher page (tests/e2e/teacher-greek-coverage.spec.mjs).
        // Without the layer (a test that runs this script on its own) the
        // page stays English.
        function tdReadLang() {
            try {
                if (window.MarsI18n && typeof window.MarsI18n.lang === 'function') {
                    return window.MarsI18n.lang() === 'el' ? 'el' : 'en';
                }
            } catch (_) { /* the default below */ }
            return 'en';
        }

        // Apply the current language to every static [data-i18n] node (plus
        // the -title / -placeholder variants). Mirrors the hub's applier:
        // for an element whose text shares space with a leading
        // <span class="micon"> icon, the markup wraps the text in its own
        // <span data-i18n> so the textContent swap never wipes the icon.
        function applyTDLang() {
            TD_LANG = tdReadLang();
            document.documentElement.lang = TD_LANG;

            document.querySelectorAll('[data-i18n]').forEach((el) => {
                const key = el.getAttribute('data-i18n');
                const val = tdT(key, null);
                if (val != null) el.textContent = val;
            });
            document.querySelectorAll('[data-i18n-title]').forEach((el) => {
                const key = el.getAttribute('data-i18n-title');
                const val = tdT(key, null);
                if (val != null) el.title = val;
            });
            document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
                const key = el.getAttribute('data-i18n-placeholder');
                const val = tdT(key, null);
                if (val != null) el.placeholder = val;
            });
            document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
                const key = el.getAttribute('data-i18n-aria-label');
                const val = tdT(key, null);
                if (val != null) el.setAttribute('aria-label', val);
            });
            // The «ΕΛ | EN» switch marks the language in use.
            if (window.MarsvetLangSwitch && typeof window.MarsvetLangSwitch.paint === 'function') {
                window.MarsvetLangSwitch.paint(TD_LANG);
            }
            // Document <title> lives outside the body sweep above only when it
            // carries data-i18n; the querySelectorAll already matched it, but
            // setting document.title keeps the browser tab/iframe title in sync.
            const titleEl = document.querySelector('title[data-i18n]');
            if (titleEl) document.title = tdT(titleEl.getAttribute('data-i18n'), document.title);
        }

        // Re-apply language to BOTH static nodes and the JS-generated UI.
        // Called on a marsvet_language storage change so Greek/English flips
        // live while the iframe stays open. Chart series/axis labels are also
        // refreshed here (initCharts seeds them in English).
        function tdRefreshAll() {
            applyTDLang();
            try { updateLADemoUI(); } catch (_) {}
            try { tdRelabelCharts(); } catch (_) {}
            // Re-run the dynamic renderers off the last dataset so JS-built
            // strings (activity feed, status badges, online counts, quality
            // badge, dynamic empty states) pick up the new language.
            try { renderAllPanels(Array.isArray(_lastMergedData) ? _lastMergedData : []); } catch (_) {}
            try { if (typeof loadSubmissions === 'function') loadSubmissions(); } catch (_) {}
            try { if (currentViewedSubmission) fillSubmissionModal(currentViewedSubmission); } catch (_) {}
        }

        // One station-label list, built from the real station count.
        // Hardcoding three here is what put a permanent empty "Station 3" bar
        // on a two-station chart.
        function tdStationLabels() {
            var n = (window.ResearchConfig && window.ResearchConfig.STATIONS_PER_SESSION) || 2;
            var out = [];
            for (var i = 1; i <= n; i++) out.push(tdT('td.chart.station') + ' ' + i);
            return out;
        }

        // Re-label the two charts' static series/axis text from the dictionary.
        function tdRelabelCharts() {
            if (typeof writingChart !== 'undefined' && writingChart) {
                writingChart.data.labels = tdStationLabels();
                if (writingChart.data.datasets[0]) writingChart.data.datasets[0].label = tdT('td.chart.avgWords');
                if (writingChart.data.datasets[1]) writingChart.data.datasets[1].label = tdT('td.chart.avgTime');
                writingChart.update();
            }
            if (typeof roleChart !== 'undefined' && roleChart) {
                roleChart.data.labels = [
                    tdT('td.role.navigator'),
                    tdT('td.role.narrator'),
                    tdT('td.role.recorder'),
                    tdT('td.role.critic')
                ];
                roleChart.update();
            }
        }

        // ==========================================
        // TAB NAVIGATION
        // ==========================================
        function switchTab(tabName) {
            // Update buttons
            document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
            event.target.closest('.tab-btn').classList.add('active');

            // Update content
            document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
            document.getElementById(`tab-${tabName}`).classList.add('active');

            // Entering a data tab refreshes it — no per-panel refresh buttons.
            if (tabName === 'grades' && typeof loadSubmissions === 'function') {
                loadSubmissions();
            }
        }

        // Returning to the dashboard tab/window brings the page up to date
        // after a teacher has been working elsewhere — from what it already
        // holds where it can (refreshOnReturn): the realtime listener keeps
        // the remote data current while the page is open, hidden or not.
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) {
                try { refreshOnReturn(); } catch (_) { /* not ready yet */ }
            }
        });

        // ==========================================
        // CHART INITIALIZATION
        // ==========================================
        let writingChart, roleChart;

        // Real-time subscription handle. Set when FirebaseService is ready
        // and we successfully attach an onSnapshot listener to /sessions.
        // Falls back to a slow setInterval if the subscription fails.
        let _sessionsUnsub = null;

        function attachRealtimeOrFallback() {
            if (window.FirebaseService &&
                typeof window.FirebaseService.subscribeToAllSessions === 'function') {
                try {
                    _sessionsUnsub = window.FirebaseService.subscribeToAllSessions(
                        (remoteData, err) => {
                            if (err) {
                                // No longer live: a return to the tab reloads
                                // again (refreshOnReturn, throttled).
                                _realtimeLive = false;
                                console.warn('[LA Dashboard] realtime listener error, falling back to poll:', err);
                                return;
                            }
                            _realtimeLive = true;
                            _lastRemoteData = remoteData;
                            _lastRemoteAt = Date.now();
                            // THE merge loadDataFromFirestore does — shared
                            // helper, not a hand-rolled copy: the copy that
                            // lived here skipped the event dedupe and the T1
                            // erasure purge, double-counting most panels and
                            // the research exports during live classes (see
                            // mergeLocalAndRemote).
                            const sessions = visibleLocalSessionIds();
                            const localAllData = [];
                            sessions.forEach(sessionId => {
                                const data = localStorage.getItem(`la_session_${sessionId}`);
                                if (data) {
                                    try { localAllData.push(JSON.parse(data)); } catch { /* ignore */ }
                                }
                            });
                            noteRemoteWindow(remoteData);
                            const merged = mergeLocalAndRemote(localAllData, remoteData);
                            _lastMergedData = merged;
                            renderAllPanels(merged);
                            // Same standings publish as loadDataFromFirestore —
                            // when the realtime listener attaches, the polling
                            // path never runs, so it must publish too (the
                            // 5-minute throttle lives inside the publisher).
                            // Never publish while LA Demo mode is on — its fake
                            // teams must not reach the world-readable standings
                            // (the publisher also filters demo_ ids centrally).
                            if (window.LeaderboardSystem &&
                                typeof LeaderboardSystem.publishClassSnapshots === 'function' &&
                                !isLADemoModeEnabled()) {
                                LeaderboardSystem.publishClassSnapshots(merged)
                                    .catch(() => { /* best-effort */ });
                            }
                        },
                        LA_SESSION_WINDOW
                    );
                    return true;
                } catch (err) {
                    console.warn('[LA Dashboard] subscribeToAllSessions failed, falling back to poll:', err);
                }
            }
            return false;
        }

        // Reveal the Clear Data button only for admin teachers. The button
        // deletes nothing in the database any more (clearDemoData), so the
        // gate is a UX layer only: no rule stands behind it, and none needs
        // to, since no client may delete an event.
        //
        // The teachers-doc isAdmin flag decides: an existing admin grants
        // it, and the hub stamps it onto the designated admin's own doc on
        // their first visit. The page does not recognise the designated
        // admin by a copy of their e-mail address, which would publish
        // the address; a designated admin who has never opened the hub sees
        // the button after their first hub visit instead.
        // One answer per account: the page asks at every return to the window,
        // and in the hub every click into the frame is one.
        let _adminAnswered = null;
        async function gateClearDataButton(attempt = 0) {
            const btn = document.getElementById('clear-data-btn');
            if (!btn) return;
            // Fast path: a prior admin sign-in (here or on hub.html) persisted
            // the same-origin marsvet-admin flag. Revealing on it makes the button reliably
            // appear for the designated admin even when the dashboard's Firebase
            // auth has not restored yet — the reported "Clear Data button is
            // missing for the admin" case. Safe because the button deletes
            // nothing in the database (clearDemoData).
            try {
                if (localStorage.getItem('marsvet-admin') === '1') {
                    btn.style.display = '';
                    return;
                }
            } catch (_) { /* localStorage blocked — fall through to the auth probe */ }
            try {
                if (typeof firebase === 'undefined' || !firebase.auth) return;
                const user = firebase.auth().currentUser;
                if (!user || user.uid === _adminAnswered) return;
                // Confirmed admin: reveal AND persist so subsequent loads (and
                // the hub) don't have to re-resolve auth before showing it.
                const confirmAdmin = () => {
                    btn.style.display = '';
                    try { localStorage.setItem('marsvet-admin', '1'); } catch (_) {}
                };
                const doc = await firebase.firestore()
                    .collection('teachers')
                    .doc(user.uid)
                    .get();
                _adminAnswered = user.uid;
                if (doc.exists && doc.data().isAdmin === true) {
                    confirmAdmin();
                }
            } catch (e) {
                // A transient Firestore error (cold start, flaky network)
                // would otherwise hide the button for the whole session —
                // retry a few times before giving up.
                console.warn('[LA Dashboard] could not check admin status:', e);
                if (attempt < 3) setTimeout(() => gateClearDataButton(attempt + 1), 2000);
            }
        }
        // Re-probe when the teacher returns to the tab (auth and network
        // are certainly settled by then).
        window.addEventListener('focus', () => gateClearDataButton());

        document.addEventListener('DOMContentLoaded', () => {
            // ?demo=1 → seed the built-in sample dataset BEFORE the first
            // loadData() so the public demo link renders populated on arrival
            // (enableLADemoMode is idempotent and re-runs loadData itself).
            // A demonstration tab (the 'marsvet-demo-mode' flag demo.html
            // sets, which a page opened from it carries) seeds it too, with
            // or without ?demo: a reviewer who reaches the dashboard by any
            // way in the open demo finds the sample data, not a header
            // toggle to press.
            let demoTab = false;
            try { demoTab = sessionStorage.getItem('marsvet-demo-mode') === '1'; } catch (e) { demoTab = false; }
            try {
                if ((new URLSearchParams(window.location.search).has('demo') || demoTab)
                    && typeof enableLADemoMode === 'function'
                    && typeof isLADemoModeEnabled === 'function'
                    && !isLADemoModeEnabled()) {
                    enableLADemoMode();
                }
            } catch (e) { /* demo seeding is best-effort */ }
            // Set the language BEFORE anything paints so initCharts() and the
            // first loadData()/renderAllPanels() build in the right language.
            applyTDLang();
            initCharts();
            loadData();
            updateLADemoUI();
            // In the open demo the whole page is sample data, so the sample
            // switch has nothing to offer: "Exit Demo" there emptied the
            // dashboard in the middle of a demonstration.
            if (demoTab) {
                const demoToggle = document.getElementById('la-demo-toggle');
                if (demoToggle) demoToggle.style.display = 'none';
            }

            // Wait for firebase auth to settle then probe admin status —
            // currentUser is null on first DOMContentLoaded if the auth
            // restore hasn't run yet.
            if (typeof firebase !== 'undefined' && firebase.auth) {
                firebase.auth().onAuthStateChanged(() => { gateClearDataButton(); scheduleCacheRender(); });
            }

            // Listen for cross-tab localStorage events. Two unrelated keys
            // matter here:
            //   • la_*               → another tab (or the hub around this
            //                          frame) changed this device's local
            //                          session copies; re-render with them.
            //   • marsvet_language   → the hub (same-origin parent) persisted a
            //                          new language. Re-apply it to static
            //                          nodes AND re-run the dynamic renderers so
            //                          JS-generated text flips live too.
            //
            // la_* keys are LOCAL: nothing in Firestore changed because one
            // did, so they re-render from the remote data already held and
            // never go back to Firestore: a loadData() here would be a
            // full reload of up to 500 session documents, and every event a
            // student logs in another tab of the same browser writes two of
            // them, as does each step of the localStorage replay.
            window.addEventListener('storage', (e) => {
                if (!e.key) return;
                if (e.key === TD_LANG_KEY) {
                    // With the teacher layer loaded, its own storage listener
                    // re-applies and announces the choice, which the
                    // 'marsvet-language-changed' listener below follows.
                    if (!window.MarsI18n) tdRefreshAll();
                    return;
                }
                if (e.key.startsWith('la_')) {
                    scheduleCacheRender();
                }
            });

            // The language changed: this page's switch (MarsI18n.choose), or
            // the hub around the frame through the layer's storage listener.
            document.addEventListener('marsvet-language-changed', () => {
                tdRefreshAll();
            });

            // Try realtime first. Wait briefly for FirebaseService to
            // initialise, then attach. If realtime is unavailable (no
            // Firebase config, auth not ready, network down) we fall
            // back to a slow 60s poll — still much cheaper than 10s.
            const tryAttach = (attempt = 0) => {
                if (attachRealtimeOrFallback()) return;
                if (attempt < 10) {
                    setTimeout(() => tryAttach(attempt + 1), 500);
                } else {
                    console.warn('[LA Dashboard] Falling back to 60s poll');
                    setInterval(loadData, 60000);
                }
            };
            tryAttach();

            // Page-unload: drop the listener so we don't leak across SPA-y
            // navigations (the dashboard is one HTML file, but defensive).
            window.addEventListener('beforeunload', () => {
                if (typeof _sessionsUnsub === 'function') {
                    try { _sessionsUnsub(); } catch { /* ignore */ }
                }
            });
        });

        function initCharts() {
            // Writing chart — the labels (tdStationLabels) and the data
            // arrays in updateCharts (stationsPerScenario()) are both sized
            // from ResearchConfig.STATIONS_PER_SESSION, so the chart
            // never shows a bar for a station that does not exist, nor drops
            // one that does.
            const writingCtx = document.getElementById('writing-chart').getContext('2d');
            writingChart = new Chart(writingCtx, {
                type: 'bar',
                data: {
                    labels: tdStationLabels(),
                    datasets: [{
                        label: tdT('td.chart.avgWords'),
                        data: tdStationLabels().map(() => 0),
                        backgroundColor: '#0D5DC1',
                        borderRadius: 2
                    }, {
                        label: tdT('td.chart.avgTime'),
                        data: tdStationLabels().map(() => 0),
                        backgroundColor: '#A9CBD9',
                        borderRadius: 2
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'bottom' }
                    },
                    scales: {
                        y: { beginAtZero: true }
                    }
                }
            });

            // Role chart
            const roleCtx = document.getElementById('role-chart').getContext('2d');
            roleChart = new Chart(roleCtx, {
                type: 'doughnut',
                data: {
                    labels: [tdT('td.role.navigator'), tdT('td.role.narrator'), tdT('td.role.recorder'), tdT('td.role.critic')],
                    datasets: [{
                        data: [0, 0, 0, 0],
                        backgroundColor: ['#1F7A4D', '#A05F12', '#11657D', '#4E5F94'],
                        borderWidth: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            position: 'bottom',
                            labels: {
                                boxWidth: 12,
                                padding: 10,
                                font: { size: 11 }
                            }
                        }
                    },
                    cutout: '60%'
                }
            });
        }

        // ==========================================
        // DATA LOADING
        // ==========================================
        // Keep the last-rendered dataset so the 60 s polling fallback
        // doesn't blank the panels between the localStorage paint
        // (usually empty on the teacher side) and the Firestore merge.
        let _lastMergedData = [];

        // The remote half of the last render (the realtime listener's or the
        // poll's), so a re-render that needs only fresh LOCAL data or a fresh
        // clock does not go back to Firestore: renderFromCache. Every
        // loadData() costs the sessions query, up to LA_SESSION_WINDOW (500)
        // document reads, and it ran on every return to the tab and on every
        // la_* storage event. While the realtime listener is live the remote
        // data is current by construction (it keeps listening while the tab
        // is hidden), so a return re-renders from it; with no live listener
        // a return reloads at most once per LA_RELOAD_MIN_MS. User actions
        // (Refresh, demo mode, Clear Data) still call loadData() directly.
        let _lastRemoteData = null;
        let _lastRemoteAt = 0;
        let _realtimeLive = false;
        const LA_RELOAD_MIN_MS = 5 * 60 * 1000;

        function renderFromCache() {
            const local = readLocalSessionData();
            if (!Array.isArray(_lastRemoteData)) {
                // Nothing remote yet: what loadData's local pass shows.
                renderAllPanels(_lastMergedData.length > 0 ? _lastMergedData : local);
                return;
            }
            const merged = mergeLocalAndRemote(local, _lastRemoteData);
            _lastMergedData = merged;
            renderAllPanels(merged);
        }

        function refreshOnReturn() {
            // A grade changed in the hub meanwhile.
            reloadSubmissions();
            if (_realtimeLive || Date.now() - _lastRemoteAt < LA_RELOAD_MIN_MS) {
                renderFromCache();
                return;
            }
            loadData();
        }

        // storage events arrive in bursts (a student event writes the copy and
        // the index; the replay writes a key per session): one render each.
        let _cacheRenderTimer = null;
        function scheduleCacheRender() {
            if (_cacheRenderTimer) clearTimeout(_cacheRenderTimer);
            _cacheRenderTimer = setTimeout(() => {
                _cacheRenderTimer = null;
                try { renderFromCache(); } catch (err) { console.warn('[LA Dashboard] re-render failed:', err); }
            }, 300);
        }

        // The research tables below are built from _lastMergedData, which is
        // a window: the newest LA_SESSION_WINDOW sessions, each with its newest
        // LA_EVENTS_WINDOW events (firebase-service.js). A full window means
        // older data was left out, and the exports said nothing — so it is
        // noted here, warned about at export, and stamped into the bundle.
        // Since the read bound (top of firebase-service.js) a device that does
        // not hold the window's history yet fills it in a few lessons a visit,
        // newest first; the service marks every entry not read in full yet
        // eventsComplete: false, and that is a cut window too.
        const LA_SESSION_WINDOW = 500;
        const LA_EVENTS_WINDOW = 500;
        let _remoteWindowFull = false;
        function noteRemoteWindow(remote) {
            _remoteWindowFull = Array.isArray(remote) && (remote.length >= LA_SESSION_WINDOW
                || remote.some((r) => r && Array.isArray(r.events) && r.events.length >= LA_EVENTS_WINDOW)
                || remote.some((r) => r && r.eventsComplete === false));
        }

        // The device's session ids that may be shown. The public ?demo link
        // skips the sign-in gate (window.__LA_PUBLIC_DEMO), and enableLADemoMode
        // ADDS the sample sessions to whatever the device already holds, so on a
        // shared computer it rendered a teacher's cached real sessions to anyone
        // with the link. Signed out, only the sample sessions show.
        // A student who used this computer without logging out leaves a session
        // here, and one that names another teacher is not this teacher's to see
        // or export. The admin sees every teacher's.
        function visibleLocalSessionIds() {
            const all = safeParseStored('la_sessions', []);
            if (!window.__LA_PUBLIC_DEMO) {
                let uid = null;
                try {
                    if (localStorage.getItem('marsvet-admin') !== '1') uid = firebase.auth().currentUser.uid;
                } catch (e) { /* no account yet: drawn again when there is one */ }
                if (!uid) return all;
                return all.filter(id => {
                    const owner = safeParseStored(`la_session_${id}`, null)?.session?.teacherUid;
                    return !owner || owner === uid;
                });
            }
            const demo = safeParseStored('la_demo_session_ids', []);
            return all.filter(id => demo.includes(id));
        }

        function loadData() {
            // Synchronous pass — data the teacher's own browser generated
            // (or cached during offline sync).
            const sessions = visibleLocalSessionIds();
            const allData = [];

            sessions.forEach(sessionId => {
                const data = localStorage.getItem(`la_session_${sessionId}`);
                if (data) {
                    try { allData.push(JSON.parse(data)); } catch (e) { /* ignore bad cache */ }
                }
            });

            // Render whichever dataset is richer so the 60 s polling tick
            // never wipes the screen while waiting for Firestore. First
            // load with empty local + empty cache renders the natural
            // empty states; subsequent ticks keep showing data.
            if (_lastMergedData.length > 0) {
                renderAllPanels(_lastMergedData);
            } else if (allData.length > 0) {
                renderAllPanels(allData);
            } else {
                renderAllPanels([]);
            }

            // Async pass — pull every session + its events from Firestore so
            // data written from any student's browser shows up here. Merges
            // with whatever localStorage already produced. Dedupes by
            // session.sessionId so the same record isn't double-counted.
            loadDataFromFirestore(allData);
        }

        // The ONE local+remote merge, shared by the polling path
        // (loadDataFromFirestore) and the realtime listener. It existed only
        // inside the polling path before, and the realtime callback's
        // hand-rolled copy skipped BOTH halves: the T1 erasure purge and the
        // mergeEventArrays dedupe. Since the platform routinely double-writes
        // each event (live saveEvent + the next page load's localStorage
        // replay, same eventId/timestamp), the primary realtime path rendered
        // and exported roughly DOUBLED counts for any team whose devices had
        // reloaded — visibly shrinking toward half on every manual Refresh.
        //
        // The erasure pipeline is Firestore-only: it never reaches
        // the device's la_session_* copies, so the local merge
        // resurrected withdrawn students into the aggregates, the
        // published standings snapshot and the research exports. A
        // session the device FULLY SYNCED (la_synced_sessions) that the
        // erasure-filtered remote fetch no longer returns was deleted or
        // tagged server-side — drop it, and purge the cached copy so it
        // stays gone. Never-synced sessions stay: they are legitimately
        // local-only until the next sync.
        function mergeLocalAndRemote(localAllData, remote) {
            let syncedIds = new Set();
            try { syncedIds = new Set(JSON.parse(localStorage.getItem('la_synced_sessions') || '[]')); } catch (e) {}
            const remoteIds = new Set((remote || [])
                .map(en => en && en.session && (en.session.sessionId || en.session.id))
                .filter(Boolean));

            const bySessionId = new Map();
            for (const entry of (localAllData || [])) {
                const id = entry && entry.session && (entry.session.sessionId || entry.session.id);
                if (!id) continue;
                if (syncedIds.has(id) && !remoteIds.has(id)) {
                    try { localStorage.removeItem('la_session_' + id); } catch (e) {}
                    continue;
                }
                bySessionId.set(id, entry);
            }
            for (const entry of (remote || [])) {
                const id = entry && entry.session && (entry.session.sessionId || entry.session.id);
                if (!id) continue;
                // Firestore wins for the session metadata; merge events
                // (by timestamp+eventType) so local-only events aren't
                // dropped while waiting for sync — and so the double-write
                // pairs WITHIN the remote array collapse to one.
                const prior = bySessionId.get(id);
                const mergedEvents = mergeEventArrays(prior ? prior.events : [], entry.events || []);
                // eventsComplete travels on: the standings publisher waits for
                // a class whose runs are still loading (publishClassSnapshots).
                bySessionId.set(id, { session: entry.session, events: mergedEvents,
                    eventsComplete: entry.eventsComplete, cut: entry.cut });
            }

            return Array.from(bySessionId.values())
                .sort((a, b) => {
                    const ta = new Date(a.session.startTime || 0).getTime();
                    const tb = new Date(b.session.startTime || 0).getTime();
                    return tb - ta;
                });
        }

        async function loadDataFromFirestore(localAllData) {
            // The public demo shows sample data only, even when the browser
            // still holds a teacher's signed-in session from earlier.
            if (window.__LA_PUBLIC_DEMO) return;
            if (!window.FirebaseService ||
                typeof window.FirebaseService.getAllSessionsWithEvents !== 'function') {
                return;
            }
            // Claimed when the fetch starts, not when it lands: a return to the
            // tab while it is in flight must not start another
            // (refreshOnReturn).
            _lastRemoteAt = Date.now();
            let remote;
            try {
                remote = await window.FirebaseService.getAllSessionsWithEvents(LA_SESSION_WINDOW);
            } catch (err) {
                console.warn('[LA Dashboard] Firestore fetch failed:', err);
                return;
            }
            if (!Array.isArray(remote) || remote.length === 0) {
                return;
            }
            noteRemoteWindow(remote);
            _lastRemoteData = remote;
            _lastRemoteAt = Date.now();

            const merged = mergeLocalAndRemote(localAllData, remote);
            _lastMergedData = merged;

            // Publish the per-class standings snapshot students read on their
            // progress page (they cannot read sessions/events themselves).
            // Best-effort and throttled inside; never blocks the render.
            // Skip while LA Demo mode is on (belt-and-braces with the
            // publisher's own demo_ filter).
            if (window.LeaderboardSystem &&
                typeof LeaderboardSystem.publishClassSnapshots === 'function' &&
                !isLADemoModeEnabled()) {
                LeaderboardSystem.publishClassSnapshots(merged)
                    .catch(() => { /* best-effort */ });
            }

            // Diagnostic: why does Words Written stay at 0? Print the
            // writing_submission shape so a quick devtools open reveals if
            // the event lacks wordCount / responseText / data entirely.
            if (window.location.search.indexOf('debug=la') >= 0) {
                const subs = [];
                merged.forEach(d => (d.events || []).forEach(e => {
                    if (e.eventType === 'writing_submission') subs.push({
                        team: d.session.teamName,
                        loc: e.data && e.data.locationIndex,
                        wordCount: e.data && e.data.wordCount,
                        responseLen: e.data && (e.data.responseText || '').length,
                        time: e.timestamp
                    });
                }));
            }

            renderAllPanels(merged);
        }

        function mergeEventArrays(a, b) {
            const key = e => `${e.timestamp || ''}|${e.eventType || ''}`;
            const seen = new Set((a || []).map(key));
            const merged = (a || []).slice();
            for (const e of (b || [])) {
                if (!seen.has(key(e))) {
                    seen.add(key(e));
                    merged.push(e);
                }
            }
            return merged;
        }

        // The Week-0 training scenario is excluded from all scoring: the
        // same rule as the standings (LeaderboardSystem.isPracticeScenario,
        // loaded on the page). The research export keeps its rows, labelled
        // week 0; only the views that score drop them.
        function isPracticeSession(session) {
            const id = session && session.scenarioId;
            if (window.LeaderboardSystem && typeof window.LeaderboardSystem.isPracticeScenario === 'function') {
                return window.LeaderboardSystem.isPracticeScenario(id);
            }
            return String(id || '').indexOf('week0-') === 0;
        }

        // Nor does the lesson the 500-session window cut part way (`cut`,
        // firebase-service.js _markCut): the stations done in its sessions
        // outside the window would count as not done.
        function scoredSessions(allData) {
            return (allData || []).filter(d => !(d && (d.cut || isPracticeSession(d.session))));
        }

        // The sessions of the whole programme, once the Grades tab or the grade
        // file has read the ones before the window (gatherAllSessionData). A
        // grade counts them all; the other panels show the window.
        let _programmeData = [];

        /** The window's sessions, with those that it leaves out or cuts part way. */
        function withWholeProgramme(entries) {
            const held = new Set(entries.filter(d => !d.cut).map(d => d.session.sessionId || d.session.id));
            const rest = _programmeData.filter(d => !held.has(d.session.sessionId || d.session.id));
            const known = new Set(rest.map(d => d.session.sessionId || d.session.id));
            return entries.filter(d => !known.has(d.session.sessionId || d.session.id)).concat(rest);
        }

        function renderAllPanels(allData) {
            // The panels that score read the practice-free set; the live
            // panels (who is online, the team table, the activity feed, the
            // scaffolding split) still show a training lesson as the live
            // lesson it is. The KPI row splits the two itself (updateStats).
            const SCORED_PANELS = new Set(['charts', 'collaboration', 'storytelling', 'languageLearning', 'grades']);
            const scored = scoredSessions(allData);
            // Each panel is rendered independently: a throw in one (e.g.
            // updateCharts when the Chart.js CDN is blocked) must NOT abort
            // the rest, which would leave every panel below the failure
            // point stuck on its empty initial state.
            const panels = {
                stats: updateStats,
                teamTable: updateTeamTable,
                charts: updateCharts,
                activityFeed: updateActivityFeed,
                scaffolding: updateScaffolding,
                collaboration: updateCollaborativeMetrics,
                storytelling: updateStorytellingMetrics,
                languageLearning: updateLanguageLearningMetrics,
                grades: () => updateGradesTable(scoredSessions(withWholeProgramme(allData))),
            };
            Object.keys(panels).forEach(name => {
                try { panels[name](SCORED_PANELS.has(name) ? scored : allData); }
                catch (err) { console.warn(`[LA Dashboard] panel "${name}" failed to render:`, err); }
            });
        }

        // Count words in an event. Prefer the cached data.wordCount, but
        // fall back to recomputing from data.responseText so an event whose
        // wordCount field is somehow missing (older bundles, partially-
        // merged data, a swallowed logEvent throw) still contributes to
        // the KPI instead of silently summing to zero.
        /**
         * How many writing locations a scenario has.
         *
         * The dashboard hardcoded 3 in five places. Every shipped scenario has 2
         * (verified across both sectors), so a team that finished everything
         * displayed as 2/3 = 67% done — and because completionPct carries 40%
         * of the weight in calculateGreekGrade, the top 18-20 "excellent"
         * band was mathematically UNREACHABLE for any team, in either the
         * on-screen gradebook or the exported one.
         *
         * The orchestration dashboard already knew the truth
         * (STATIONS_PER_SESSION || 2); the LA dashboard just had a stray wrong
         * constant. Reading the shared value means the two surfaces cannot
         * disagree, and a scenario redesign changes one number.
         *
         * A story that a teacher wrote has one report, at its last station, so
         * a figure about a story asks with the story's code. The team's own
         * sessions of it (`runs`) answer first (session_start, storyReports):
         * so a colleague's story and one that was deleted since count right,
         * which the hub of an administrator does not hold, and an edited one
         * counts as it was played, the last time where a team played it twice.
         * Then the hub around the frame answers (as for tdStoryName); the
         * shared value stands for a story it does not hold, and on this page
         * opened on its own.
         */
        function stationsPerScenario(story, runs) {
            let asked = 0, at = '';
            (runs || []).forEach(d => d.session.scenarioId === story && d.events.forEach(e => {
                const n = e.data && e.data.storyReports;
                const when = d.session.startTime || '';
                if (Number.isInteger(n) && n > 0 && when >= at) { asked = n; at = when; }
            }));
            if (asked) return asked;
            try {
                const reports = story && window.parent.hubStoryReports(story);
                if (reports > 0) return reports;
            } catch (_) { /* no hub around the page */ }
            var n = window.ResearchConfig && window.ResearchConfig.STATIONS_PER_SESSION;
            return (typeof n === 'number' && n > 0) ? n : 2;
        }

        function wordCountForSubmission(e) {
            if (!e || !e.data) return 0;
            if (typeof e.data.wordCount === 'number' && e.data.wordCount > 0) {
                return e.data.wordCount;
            }
            // Prefer the student-typed text for the recount: responseText is
            // the serialized template INCLUDING its own prose, so recounting
            // it credits ~135 words to a form nobody filled in.
            if (typeof e.data.userText === 'string') {
                const ut = e.data.userText.trim();
                return ut ? ut.split(/\s+/).filter(Boolean).length : 0;
            }
            const text = typeof e.data.responseText === 'string' ? e.data.responseText : '';
            if (!text) return 0;
            return text.trim().split(/\s+/).filter(Boolean).length;
        }

        // Team names repeat across classes. A roster id survives a rename.
        function dashboardTeamKey(s) {
            return s.teamId || JSON.stringify([s.teacherUid, s.classId || s.className, s.teamName]);
        }

        /**
         * A team's code is shown only where its name does not tell it apart:
         * two teams of one class with the same name.
         * @param {object[]} sessions one session of each team, or more
         * @returns {(s: object) => string} the code to show with a team, or ''
         */
        function teamCodeWhereNeeded(sessions) {
            const name = s => JSON.stringify([s.teamName, s.className || s.classId]);
            const teams = new Map();
            sessions.forEach(s => teams.set(name(s), (teams.get(name(s)) || new Set()).add(dashboardTeamKey(s))));
            return s => (teams.get(name(s)).size > 1 && s.teamId) || '';
        }

        /**
         * Each team's reports, the newest of each station. A report that goes
         * on in a later lesson is handed in by that lesson's end too, whole:
         * with both counted, the words of the first counted twice.
         * @returns {Set<object>} their writing_submission events
         */
        function newestReports(allData) {
            const newest = new Map();
            allData.forEach(d => {
                const team = dashboardTeamKey(d.session);
                d.events.filter(e => e.eventType === 'writing_submission').forEach(e => {
                    const station = [team, d.session.scenarioId, e.data.locationIndex].join('|');
                    const was = newest.get(station);
                    if (!was || String(e.timestamp || '') >= String(was.timestamp || '')) newest.set(station, e);
                });
            });
            return new Set(newest.values());
        }

        // ==========================================
        // STATS UPDATE
        // ==========================================

        // A team is shown as "active/live" while it keeps generating activity.
        // We deliberately do NOT key liveness off session.endTime alone: endTime is
        // written only by LearningAnalytics.endSession(), which fires solely
        // from the page `beforeunload` handler — and that handler is unreliable
        // (it rarely fires on mobile app-switching, tab close, or navigation).
        // So most real sessions never receive an endTime, and the old
        // "!endTime => active" rule kept a team in the "Active Teams" KPI
        // forever after it had actually left (the reported bug: the count
        // stayed at 1 across logout + refresh, even after minutes).
        //
        // Instead, treat a session as live when its most recent signal — a
        // clean endTime, its newest logged event, or (last resort) its start —
        // falls inside ACTIVE_WINDOW_MS. A genuinely-live team logs events
        // continuously so it stays counted; a team that left stops logging and
        // ages out. The rule only reinterprets data already on the dashboard (it
        // changes nothing that is captured/exported), so it also corrects
        // already-stuck counts retroactively. A session whose student has
        // left (sessionLeft, below) is not live at all.
        const ACTIVE_WINDOW_MS = 10 * 60 * 1000; // 10 min of silence => no longer "active"

        function sessionLastActivityMs(d) {
            const s = (d && d.session) || {};
            let last = 0;
            const start = Date.parse(s.startTime);
            if (!isNaN(start)) last = start;
            if (s.endTime) {
                const end = Date.parse(s.endTime);
                if (!isNaN(end) && end > last) last = end;
            }
            // The student app touches lastActivityAt at least every ~6 min
            // while the session is live (la-module's 5-minute keepalive,
            // checked on the minute), so a quietly-reading student stays
            // "active" even between logged events: half ACTIVE_WINDOW_MS.
            if (s.lastActivityAt) {
                const la = Date.parse(s.lastActivityAt);
                if (!isNaN(la) && la > last) last = la;
            }
            for (const e of (d && d.events) || []) {
                const t = Date.parse(e && e.timestamp);
                if (!isNaN(t) && t > last) last = t;
            }
            return last;
        }

        // A session that ended with nothing logged after its end: the
        // student has left. A page change ends the page's session as well,
        // but the next page resumes it and clears endTime at once
        // (la-module.js), so an end that stays means the student is gone.
        function sessionLeft(d) {
            const end = Date.parse(d && d.session && d.session.endTime);
            if (isNaN(end)) return false;
            return !((d && d.events) || []).some(e =>
                e && e.eventType !== 'session_end' && Date.parse(e.timestamp) > end);
        }

        function isSessionLive(d, nowMs) {
            if (d && d.runs) return d.runs.some(run => isSessionLive(run, nowMs));
            if (sessionLeft(d)) return false;
            const last = sessionLastActivityMs(d);
            return last > 0 && (nowMs - last) < ACTIVE_WINDOW_MS;
        }

        // ONE exclusion predicate, shared by the KPI, the badge and the
        // team table, so the header can never disagree with the rows beneath
        // it. Leftover fixtures are the visible symptom: an `e2e-team` row
        // sitting in a real class list, and mock teams whose ids carry the
        // `team_<1-8>` signature that generateMockTeams() mints (the same
        // signature leaderboard-system.js purges — keep them in step
        // rather than inventing a second rule).
        function isFixtureTeam(session) {
            const name = String((session && session.teamName) || '');
            const id = String((session && (session.teamId || session.id)) || '');
            // STRUCTURAL signals only. The name "Test Team" is not matched:
            // it is a real team name that team-manager mints as an ordinary name.
            // Excluding it would
            // hide a teacher's live class, which is the same mistake the mock purge
            // warns about: a name filter breaks the moment a real team is
            // called that. `e2e` and `smoke` stay because no human names a
            // class team that, and both are written only by automation.
            if (/^team_[1-9]$/.test(id)) return true;            // generateMockTeams()
            // demo_ sessions are fixtures in a REAL class view, but they ARE
            // the data while LA demo mode is on — classifying them out there
            // showed Active Teams = 0 and a headers-only Teams table on the
            // very screen the Demo button promises to populate.
            if (!isLADemoModeEnabled() &&
                /^demo_/.test(String((session && session.sessionId) || ''))) return true;
            return /(^|[^a-z])(e2e|smoke)([^a-z]|$)/i.test(name);
        }

        function realSessions(allData) {
            return (allData || []).filter(d => d && d.session && !isFixtureTeam(d.session));
        }

        // Group sessions into ONE entry per team. A team reconnects, re-enters,
        // and plays several scenarios, so per-session (and even per
        // team+scenario) rows made a single team look like several.
        function groupByTeam(allData) {
            const byTeam = new Map();
            realSessions(allData).forEach(d => {
                const key = dashboardTeamKey(d.session);
                const cur = byTeam.get(key);
                if (!cur) {
                    byTeam.set(key, {
                        session: d.session,
                        events: [...d.events],
                        runs: [d],
                        // `teamRecord`: the session that keeps a report whose
                        // student's data was erased (scripts/team-record.mjs).
                        // It is nobody's visit.
                        sessionCount: d.session.teamRecord ? 0 : 1,
                        scenarios: new Set([d.session.scenarioId].filter(Boolean)),
                        roles: new Set([d.session.role].filter(Boolean))
                    });
                } else {
                    cur.events.push(...d.events);
                    cur.runs.push(d);
                    if (!d.session.teamRecord) cur.sessionCount++;
                    if (d.session.scenarioId) cur.scenarios.add(d.session.scenarioId);
                    if (d.session.role) cur.roles.add(d.session.role);
                    // Keep the newest session's metadata (status/endTime/role).
                    if ((d.session.startTime || '') >= (cur.session.startTime || '')) cur.session = d.session;
                }
            });
            return [...byTeam.values()]
                .sort((a, b) => (b.session.startTime || '').localeCompare(a.session.startTime || ''));
        }

        function updateStats(allData) {
            const nowMs = Date.now();
            // Count distinct TEAMS with a live/recent session — not raw
            // sessions, which overcounts when one team reconnects repeatedly
            // (e.g. the MARS-1234 verification sandbox). Computed from
            // the SAME grouped, fixture-free set the table renders, so the
            // header count and the rows can no longer disagree.
            // A lesson the window cuts part way has no row there (updateTeamTable),
            // so it is no team of the header either.
            const teams = groupByTeam(allData.filter(d => !d.cut));
            const activeTeams = teams.filter(t => isSessionLive(t, nowMs));
            // ONE exclusion set for the WHOLE KPI row. Only Active Teams
            // went through the fixture filter; Total Sessions, Words
            // Written, Avg Time and Completion Rate all read the raw array,
            // so seeded fixtures inflated four of the five numbers on the
            // same screen the filter was built to keep honest.
            const real = realSessions(allData);

            document.getElementById('stat-active-teams').textContent = activeTeams.length;
            // The sessions of the rows below: a lesson the window cuts is in neither.
            document.getElementById('stat-total-sessions').textContent = teams.reduce((n, t) => n + t.sessionCount, 0);
            document.getElementById('teams-online').textContent = `${activeTeams.length} ${tdT('td.team.online')}`;
            const teamsOnline2 = document.getElementById('teams-online-2');
            // The teams-online badge sits directly above the team table, so a bare
            // "1 teams online" over three rows read as a contradiction. It now
            // states both numbers against the same set. Showing only the live
            // teams in the table instead would satisfy "badge equals rows" too,
            // but it would hide teams that have finished — which is exactly
            // what a Team Progress panel exists to show.
            if (teamsOnline2) {
                const onlineLabel = tdT(teams.length === 1 ? 'td.team.teamOnline' : 'td.team.teamsOnline');
                teamsOnline2.textContent = teams.length === activeTeams.length
                    ? `${activeTeams.length} ${onlineLabel}`
                    : `${activeTeams.length} ${tdT('td.team.ofTeamsOnline')} ${teams.length} ${onlineLabel}`;
            }

            // Words written, average time and completion are outcome
            // figures: the Week-0 training scenario is excluded from them,
            // as from every view that scores (see scoredSessions).
            const scoredReal = scoredSessions(real);
            const incomplete = scoredReal.some(d => d.eventsComplete === false);
            const limits = document.getElementById('activity-limits');
            if (limits) limits.hidden = !real.some(d => d.eventsComplete === false);
            let totalWords = 0;
            newestReports(scoredReal).forEach(e => {
                totalWords += wordCountForSubmission(e);
            });
            document.getElementById('stat-words-written').textContent = tdNumber(totalWords);

            // Average time per location
            let totalLocationTime = 0;
            let locationCount = 0;
            scoredReal.forEach(d => {
                const byStation = new Map();
                d.events.filter(e => e.eventType === 'location_duration').forEach(e => {
                    const station = e.data.locationIndex;
                    if (!byStation.has(station)) byStation.set(station, []);
                    byStation.get(station).push(e);
                });
                byStation.forEach(visits => {
                    const timing = window.ResearchAnalyticsExport?.measuredStationTime?.(visits);
                    const seconds = timing?.seconds ?? visits[0].data.durationSeconds;
                    if (!Number.isFinite(seconds)) return;
                    totalLocationTime += seconds;
                    locationCount++;
                });
            });
            const avgTime = locationCount > 0 ? Math.round(totalLocationTime / locationCount / 60) : 0;
            document.getElementById('stat-avg-time').textContent = locationCount ? tdT('td.kpi.avgTimeFmt').replace('{n}', avgTime) : '—';

            // Completion rate — per TEAM, not per raw session: reconnects
            // create many sessions per team and would drag the rate down. A
            // team is done with a story gone through to its last page, or
            // with a report sent at every station: a lesson that the teacher
            // or the clock ends logs no scenario_completion.
            const teamsSeen = new Set();
            const teamsCompleted = new Set();
            const sent = new Map();
            scoredReal.forEach(d => {
                const key = dashboardTeamKey(d.session);
                teamsSeen.add(key);
                const story = JSON.stringify([key, d.session.scenarioId]);
                if (!sent.has(story)) sent.set(story, { key, runs: [], stations: new Set() });
                const run = sent.get(story);
                run.runs.push(d);
                d.events.forEach(e => {
                    if (e.eventType === 'writing_submission' && Number.isInteger(e.data?.locationIndex)) run.stations.add(e.data.locationIndex);
                    if (e.eventType === 'scenario_completion') teamsCompleted.add(key);
                });
            });
            sent.forEach(({ key, runs, stations }) => {
                if (stations.size >= stationsPerScenario(runs[0].session.scenarioId, runs)) teamsCompleted.add(key);
            });
            const completionRate = teamsSeen.size > 0
                ? Math.round((teamsCompleted.size / teamsSeen.size) * 100)
                : 0;
            document.getElementById('stat-completion').textContent = incomplete || !teamsSeen.size ? '—' : `${completionRate}%`;
        }

        // ==========================================
        // TEAM TABLE
        // ==========================================
        function updateTeamTable(allData) {
            const tbody = document.getElementById('team-table-body');

            if (allData.length === 0) {
                tbody.innerHTML = `
                    <tr>
                        <td colspan="5">
                            <div class="empty-state">
                                <div class="empty-state-icon"><span class="micon micon-users" aria-hidden="true"></span></div>
                                <div class="empty-state-title">${tdT('td.empty.noActiveSessions')}</div>
                                <div class="empty-state-text">${tdT('td.empty.noActiveSessions.desc')}</div>
                            </div>
                        </td>
                    </tr>
                `;
                return;
            }

            // ONE row per team, from the same grouped, fixture-free set
            // updateStats counts. The table was previously keyed team+scenario, so a
            // team that played three scenarios still rendered as three rows
            // under a header reading "1 Active Team".
            const allTeams = groupByTeam(allData.filter(d => !d.cut));
            const ROW_CAP = 10;
            const teamRows = allTeams.slice(0, ROW_CAP);
            // Never truncate silently — a teacher counting rows against the
            // header must be able to see that the list is capped.
            const hiddenCount = allTeams.length - teamRows.length;

            const teamCode = teamCodeWhereNeeded(allTeams.map(d => d.session));
            tbody.innerHTML = teamRows.map(d => {
                // Progress based on COMPLETED locations (writing submissions), not visits
                const reports = new Set();
                const completed = new Set();
                d.runs.forEach(run => {
                    const story = run.session.scenarioId;
                    run.events.forEach(e => {
                        if (e.eventType === 'writing_submission') reports.add(`${story}:${e.data.locationIndex}`);
                        if (e.eventType === 'scenario_completion') completed.add(story);
                    });
                });
                const uniqueCompletedLocations = reports.size;
                const stories = Math.max(1, d.scenarios.size);
                const stations = [...d.scenarios].reduce((n, id) => n + stationsPerScenario(id, d.runs), 0) || stationsPerScenario();
                const progress = Math.min(100, Math.round((uniqueCompletedLocations / stations) * 100));
                const isCompleted = completed.size === stories;
                const isActive = isSessionLive(d, Date.now());

                // More nuanced status based on actual activity
                let statusClass = 'badge-secondary';
                let statusText = tdT('td.status.notStarted');

                const hasWritingActivity = d.events.some(e =>
                    e.eventType === 'writing_event' || e.eventType === 'writing_progress'
                );
                const isExploring = d.events.some(e => e.eventType === 'ar_view_opened' || isStudentAction(e));

                if (isCompleted) {
                    statusClass = 'badge-info';
                    statusText = tdT('td.status.completed');
                } else if (uniqueCompletedLocations > 0) {
                    statusClass = 'badge-success';
                    statusText = `${uniqueCompletedLocations}/${stations} ${tdT(uniqueCompletedLocations === 1 ? 'td.team.doneOne' : 'td.team.done')}`;
                } else if (hasWritingActivity) {
                    statusClass = 'badge-success';
                    statusText = tdT('td.status.writing');
                } else if (isExploring) {
                    statusClass = 'badge-warning';
                    statusText = tdT('td.status.exploring');
                } else if (isActive) {
                    statusClass = 'badge-warning';
                    statusText = tdT('td.status.justEntered');
                }

                // A role only where the whole row is one role's work: a team of
                // four read "Critic · 4 sessions", the role of whoever came last.
                const who = [
                    d.session.className || d.session.classId,
                    teamCode(d.session),
                    d.roles && d.roles.size > 1 ? '' : tdRoleName(d.session.role),
                    d.sessionCount > 1 ? `${d.sessionCount} ${tdT('td.team.sessions')}` : ''
                ].filter(Boolean).join(' · ');

                return `
                    <tr>
                        <td>
                            <strong>${escapeHtml(d.session.teamName || tdT('td.modal.unknown'))}</strong><br>
                            <small style="color: var(--text-light)">${escapeHtml(who)}</small>
                        </td>
                        <td class="story-cell">${tdStoriesHtml(d.scenarios && d.scenarios.size ? [...d.scenarios] : [d.session.scenarioId])}</td>
                        ${d.runs.some(run => run.eventsComplete === false)
                            ? `<td colspan="3">${tdT('td.grade.incomplete')}</td>` : `<td>
                            <div class="progress-bar" style="margin-bottom: 4px;">
                                <div class="progress-fill progress-primary" style="width: ${progress}%"></div>
                            </div>
                            <small>${progress}% (${uniqueCompletedLocations}/${stations} ${tdT(uniqueCompletedLocations === 1 ? 'td.team.submittedOne' : 'td.team.submitted')})</small>
                        </td>
                        <td>${uniqueCompletedLocations > 0 ? `${uniqueCompletedLocations} ${uniqueCompletedLocations === 1 ? tdT('td.team.completedOne') : tdT('td.team.completed')}` : tdT('td.team.noneYet')}</td>
                        <td><span class="badge ${statusClass}">${statusText}</span></td>`}
                    </tr>
                `;
            }).join('');

            // Say so when the list is capped, rather than leaving the
            // teacher to wonder why the header counts more teams than the
            // table lists.
            if (hiddenCount > 0) {
                tbody.innerHTML += `
                    <tr>
                        <td colspan="5" style="text-align: center; color: var(--text-light); font-size: 0.85rem;">
                            ${hiddenCount} ${tdT(hiddenCount === 1 ? 'td.team.oneMoreNotShown' : 'td.team.moreNotShown')}
                        </td>
                    </tr>
                `;
            }
        }

        // ==========================================
        // CHARTS UPDATE
        // ==========================================
        function updateCharts(allData) {
            // The per-station arrays were sized [[], [], []] and filtered on `idx < 3`, so
            // the Writing Analytics chart always rendered an empty third bar
            // for a station that does not exist. An empty bar next to two full
            // ones reads as "nobody got there", not "there is no there".
            const stations = stationsPerScenario();
            const locationWordCounts = Array.from({ length: stations }, () => []);
            const locationTimes = Array.from({ length: stations }, () => []);

            newestReports(allData).forEach(e => {
                const idx = e.data.locationIndex;
                if (idx >= 0 && idx < stations) {
                    locationWordCounts[idx].push(wordCountForSubmission(e));
                    if (Number.isFinite(e.data.timeSpentSeconds)) locationTimes[idx].push(e.data.timeSpentSeconds / 60);
                }
            });

            const avgWords = locationWordCounts.map(arr =>
                arr.length > 0 ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null
            );
            const avgTimes = locationTimes.map(arr =>
                arr.length > 0 ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null
            );

            writingChart.data.labels = tdStationLabels();
            writingChart.data.datasets[0].data = avgWords;
            writingChart.data.datasets[1].data = avgTimes;
            writingChart.update();

            // Role chart
            const roleCounts = { navigator: 0, narrator: 0, recorder: 0, critic: 0 };
            // Count students ACTIVE right now so the donut reads against the
            // "Active Teams" KPI (2 active teams of 4 -> 2 per role). When no
            // session is live (after class), fall back to all-time so the
            // chart still says something.
            const nowMs = Date.now();
            const live = allData.filter(d => isSessionLive(d, nowMs));
            const scope = live.length > 0 ? live : allData;

            // Count STUDENTS, not session documents.
            //
            // The comment above states the intent ("2 active teams of 4 -> 2
            // per role") and the loop counted `allData` entries, which are one
            // per SESSION. A student who reloads, switches device, or rejoins
            // produces another session doc, so one Navigator who refreshed
            // twice read as three Navigators. The donut over-reported exactly
            // the students having the most trouble staying connected, and the
            // all-time fallback accumulated every session ever recorded.
            //
            // `participantId` is the stable spec-format student id (S001-S080)
            // the LA module stamps; the gradebook in the same file already
            // uses it the same way (`team.participants.add(...)`). Sessions
            // without one fall back to their own session id, which counts them
            // once.
            //
            // One entry per student, most recent session wins: roles rotate
            // weekly, so a student legitimately appears under different roles
            // over time and their CURRENT role is the one a distribution
            // snapshot should show. Incoming order is not assumed.
            const latestByStudent = new Map();
            scope.forEach(d => {
                const key = (d.session && (d.session.participantId || d.session.sessionId || d.session.id));
                if (!key) return;
                const startedAt = new Date((d.session && d.session.startTime) || 0).getTime();
                const prior = latestByStudent.get(key);
                if (!prior || startedAt >= prior.startedAt) {
                    latestByStudent.set(key, { role: d.session.role, startedAt });
                }
            });
            latestByStudent.forEach(({ role }) => {
                if (role && roleCounts.hasOwnProperty(role)) {
                    roleCounts[role]++;
                }
            });
            const roleCaption = document.getElementById('role-chart-scope');
            if (roleCaption) {
                roleCaption.textContent = live.length > 0 ? tdT('td.roleScope.activeNow') : tdT('td.roleScope.allRecorded');
            }
            // An all-zero donut is not a chart, it is a grey circle.
            const roleValues = Object.values(roleCounts);
            const roleTotal = roleValues.reduce((a, b) => a + (Number(b) || 0), 0);
            const roleEmptyEl = document.getElementById('role-chart-empty');
            if (roleEmptyEl) roleEmptyEl.style.display = roleTotal > 0 ? 'none' : 'flex';
            roleChart.data.datasets[0].data = roleValues;
            roleChart.update();
        }

        // Only high-signal events get through to the Live Activity feed.
        // Only high-signal events get through: the unfiltered stream would
        // drown real moments in session_start / research_condition /
        // phase_enter / station_content_delivered noise, and teachers could not
        // see at a glance that a team had just submitted or gotten stuck.
        // location_consensus is not one: it is logged with every report sent, a
        // hand-in at the lesson's end too, and does not say that a team agreed.
        const ACTIVITY_FEED_ALLOWED_EVENTS = new Set([
            'writing_submission',
            'scenario_completion',
            'location_visit',
            'hotspot_submission_blocked',
            'decision_made',
            'session_end'
        ]);

        // ==========================================
        // ACTIVITY FEED
        // ==========================================
        function updateActivityFeed(allData) {
            const feed = document.getElementById('activity-feed');
            const allEvents = [];

            allData.forEach(d => {
                d.events.forEach(e => {
                    if (!ACTIVITY_FEED_ALLOWED_EVENTS.has(e.eventType)) return;
                    // Every page change logs a session_end as well: only the
                    // end that stayed is an end (sessionLeft).
                    if (e.eventType === 'session_end' && !(sessionLeft(d)
                        && Date.parse(e.timestamp) >= Date.parse(d.session.endTime))) return;
                    allEvents.push({
                        ...e,
                        teamName: d.session.teamName
                    });
                });
            });

            allEvents.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
            // One row per moment: the four members of a team who move to the
            // next station together raised four identical rows ("Visited
            // Station 2 · Team A · 12:18:30" four times), which read as a
            // fault. Consecutive events of the same kind, team, station and
            // second become one row that says how many students it covers.
            const grouped = [];
            allEvents.forEach(e => {
                const key = [e.eventType, e.teamName, e.data && e.data.locationIndex,
                    new Date(e.timestamp).toLocaleTimeString()].join('|');
                const last = grouped[grouped.length - 1];
                if (last && last._key === key) last._count++;
                else grouped.push(Object.assign({}, e, { _key: key, _count: 1 }));
            });
            const recentEvents = grouped.slice(0, 15);

            if (recentEvents.length === 0) {
                feed.innerHTML = `<div class="empty-state" style="padding: 30px;"><div class="empty-state-icon"><span class="micon micon-radio" aria-hidden="true"></span></div><div class="empty-state-text">${tdT('td.empty.waitingActivity')}</div></div>`;
                return;
            }

            feed.innerHTML = recentEvents.map(e => {
                // An event from an earlier day shows its date as well: by the
                // clock alone it read as today's, or as a time still to come.
                const time = new Date(e.timestamp).toDateString() === new Date().toDateString()
                    ? tdTime(e.timestamp) : tdDateTime(e.timestamp);
                let icon = 'location';
                let emoji = '<span class="micon micon-map-pin" aria-hidden="true"></span>';
                // Every field of an event is written by a student device, and
                // the events rule cannot vouch for their content, so the title is
                // ESCAPED below like the team name beside it. Unescaped, an
                // unknown eventType or a string locationIndex ran as script in
                // the teacher's session.
                let title = String(e.eventType || '').replace(/_/g, ' ');
                const locNum = Number(e.data && e.data.locationIndex);

                if (e.eventType === 'writing_submission') { icon = 'writing'; emoji = '<span class="micon micon-square-pen" aria-hidden="true"></span>'; title = tdT('td.activity.writingSubmitted'); }
                if (e.eventType === 'audio_event') { icon = 'audio'; emoji = '<span class="micon micon-volume-2" aria-hidden="true"></span>'; title = tdT('td.activity.audioPlayed'); }
                if (e.eventType === 'scenario_completion') { icon = 'complete'; emoji = '<span class="micon micon-circle-check" aria-hidden="true"></span>'; title = tdT('td.activity.scenarioCompleted'); }
                if (e.eventType === 'location_visit') { emoji = '<span class="micon micon-map-pin" aria-hidden="true"></span>'; title = `${tdT('td.activity.visitedLocation')} ${(Number.isInteger(locNum) && locNum >= 0 ? locNum : 0) + 1}`; }
                if (e.eventType === 'hotspot_submission_blocked') { emoji = '<span class="micon micon-ban" aria-hidden="true"></span>'; title = tdT('td.activity.submissionBlocked'); }
                if (e.eventType === 'decision_made') { emoji = '<span class="micon micon-compass" aria-hidden="true"></span>'; title = tdT('td.activity.decisionMade'); }
                if (e.eventType === 'session_end') { emoji = '<span class="micon micon-flag" aria-hidden="true"></span>'; title = tdT('td.activity.sessionEnded'); }
                // Several students' identical events, shown as one row.
                const countNote = e._count > 1 ? ' • ' + tdT('td.activity.nStudents').replace('{n}', e._count) : '';

                return `
                    <div class="activity-item">
                        <div class="activity-icon ${icon}">${emoji}</div>
                        <div class="activity-content">
                            <div class="activity-title">${escapeHtml(title)}</div>
                            <div class="activity-meta">${escapeHtml(e.teamName || tdT('td.modal.unknown'))}${escapeHtml(countNote)} • ${time}</div>
                        </div>
                    </div>
                `;
            }).join('');
        }

        // ==========================================
        // SCAFFOLDING
        // ==========================================
        function updateScaffolding(allData) {
            const counts = { high: 0, medium: 0, low: 0, none: 0 };

            allData.forEach(d => {
                d.events.filter(e => e.eventType === 'scaffolding_selection').forEach(e => {
                    const level = e.data.level;
                    if (counts.hasOwnProperty(level)) counts[level]++;
                });
            });

            const total = counts.high + counts.medium + counts.low + counts.none;
            const noneRow = document.getElementById('scaffold-none-row');
            if (noneRow) noneRow.hidden = !counts.none;

            ['high', 'medium', 'low', 'none'].forEach(level => {
                const pct = total > 0 ? Math.round((counts[level] / total) * 100) : 0;
                const el = document.getElementById(`scaffold-${level}`);
                if (el) {
                    el.style.width = `${pct}%`;
                    el.textContent = total ? `${pct}%` : '—';
                }
            });
        }

        // ==========================================
        // COLLABORATIVE METRICS
        // ==========================================
        // Every counter here reads the event types the live student app
        // ACTUALLY emits. The previous version read content_interaction /
        // role_info_access / decision_point / collaborative_decision — none
        // of which any live UI produces — so all four panels rendered 0 for
        // every real session while demo mode looked correct.
        //
        // Dedupe note: the platform double-writes each event into the
        // `events` collection (live saveEvent + the next page load's
        // localStorage replay in firebase-service.js, same eventId), and the
        // dashboard merges local blobs with the Firestore mirror — so every
        // counter dedupes by eventId first.
        function updateCollaborativeMetrics(allData) {
            const seenIds = new Set();
            const uniqueEvents = [];
            allData.forEach(d => {
                (d.events || []).forEach(e => {
                    const id = e.eventId || null;
                    if (id) {
                        if (seenIds.has(id)) return;
                        seenIds.add(id);
                    }
                    uniqueEvents.push(e);
                });
            });

            // Only an opened role card is a view. Sharing has its own counter.
            const roleAccess = { navigator: 0, narrator: 0, recorder: 0, critic: 0 };
            let totalRoleEvents = 0;
            uniqueEvents.forEach(e => {
                if (e.eventType !== 'cases_exclusive_info_viewed') return;
                const role = e.data && e.data.role;
                if (role && roleAccess.hasOwnProperty(role)) {
                    roleAccess[role]++;
                    totalRoleEvents++;
                }
            });

            ['navigator', 'narrator', 'recorder', 'critic'].forEach(role => {
                const pct = totalRoleEvents > 0 ? Math.round((roleAccess[role] / totalRoleEvents) * 100) : 0;
                const bar = document.getElementById(`role-access-${role}`);
                const pctEl = document.getElementById(`role-access-${role}-pct`);
                if (bar) bar.style.width = `${pct}%`;
                if (pctEl) pctEl.textContent = totalRoleEvents ? `${pct}%` : '—';
            });

            // Info Share Events: the info-sharing events the app records
            // (cases-framework.js trackInfoSharing → cases_info_sharing).
            const infoShares = uniqueEvents.filter(e => e.eventType === 'cases_info_sharing').length;
            const infoSharesEl = document.getElementById('stat-info-shares');
            if (infoSharesEl) infoSharesEl.textContent = infoShares;

            // ("Collaboration Index" and "Peer Scaffolding" tiles were
            // removed along with their dead computations — see the
            // Collaboration tab markup.)

            // Decision Points: DISTINCT team decisions actually made
            // (decision-system.js → LA.trackDecisionWithConsensus →
            // decision_made). Distinct by team + decision id so the winner's
            // cross-page double-log and the replay duplicates cannot inflate
            // the count.
            const decided = new Set();
            uniqueEvents.forEach(e => {
                if (e.eventType !== 'decision_made') return;
                const team = e.teamId || (e.data && e.data.teamId) || '';
                const dp = (e.data && e.data.decisionId) || '';
                if (dp) decided.add(team + '::' + dp);
            });
            const dpEl = document.getElementById('stat-decision-points');
            if (dpEl) dpEl.textContent = decided.size;
        }

        // ==========================================
        // STORYTELLING METRICS
        // ==========================================
        function updateStorytellingMetrics(allData) {
            // Narrative Arc: Track COMPLETIONS (writing submissions) per phase, not visits
            const phaseCompletions = [0, 0, 0, 0]; // Exposition, Rising, Climax, Resolution/Complete
            const maxHeight = 70;
            // The arc has four labelled bars but only `stations` of them
            // map to a real writing location; the last is scenario completion.
            // Filtering on `idx < 3` on a two-station scenario left the Climax
            // bar permanently at zero, which reads as "no team ever got there"
            // rather than "that phase does not exist here". Bars beyond the
            // scenario's stations are hidden instead of drawn empty.
            const stations = stationsPerScenario();

            // Count writing submissions per location (actual completion, not just visiting)
            newestReports(allData).forEach(e => {
                const idx = e.data.locationIndex;
                if (typeof idx === 'number' && idx >= 0 && idx < stations) {
                    phaseCompletions[idx]++;
                }
            });
            // Each phone can finish the same team story.
            const finished = new Set();
            allData.forEach(d => {
                const story = JSON.stringify([dashboardTeamKey(d.session), d.session.scenarioId]);
                if (finished.has(story)) return;
                if (d.events.some(e => e.eventType === 'scenario_completion')) {
                    phaseCompletions[3]++;
                    finished.add(story);
                }
            });

            const maxCompletions = Math.max(1, ...phaseCompletions);
            for (let i = 1; i <= 4; i++) {
                const bar = document.getElementById(`narrative-bar-${i}`);
                // The 4th bar is Resolution (scenario completion) and always
                // applies; bars 1..3 are writing locations, so hide any the
                // scenario does not have. parentElement carries the label.
                const cell = bar && bar.parentElement;
                if (cell) cell.style.display = (i < 4 && i > stations) ? 'none' : '';
                if (bar) {
                    const height = Math.round((phaseCompletions[i - 1] / maxCompletions) * maxHeight);
                    bar.style.height = `${height}px`;
                }
            }

            // (The "Story Engagement" score and its tile were removed from
            // the Collaboration tab — the composite mixed event types the
            // live app does not emit, so it was not a real measurement.)

            // There are no Character Views / Discoveries / Stakes Viewed counters:
            // they would read content_interaction by contentType, an event the live
            // student app never logs (LA.trackContentInteraction is called only from
            // app.js togglePanel, which nothing invokes), so on real classes
            // they would read 0 and only the demo generator would fill them.
        }

        // ==========================================
        // LANGUAGE LEARNING METRICS
        // ==========================================
        function updateLanguageLearningMetrics(allData) {
            const reports = newestReports(allData);
            let vocabViews = 0;
            let vocabRepeat = 0;
            let vocabAudio = 0;

            const vocabViewedTerms = {};

            // Professional vocabulary metrics (real-time analysis)
            let totalProfVocabCount = 0;
            let profVocabRatioSum = 0;
            let profVocabRatioCount = 0;
            let typeTokenRatioSum = 0;
            let typeTokenRatioCount = 0;
            const allProfTerms = new Set();

            allData.forEach(d => {
                d.events.forEach(e => {
                    if (e.eventType === 'vocabulary_interaction') {
                        // Branch on the action instead of counting
                        // everything as a view: pressing Speak three times
                        // must not read as Terms Viewed 4 / Repeat Lookups 3
                        // for one term viewed once. Only audio_play is
                        // semantically not a lookup, so any future non-audio
                        // action still counts as a view.
                        const vAction = e.data && e.data.action;
                        if (vAction === 'audio_play') {
                            vocabAudio++;
                        } else {
                            vocabViews++;
                            const term = e.data.term;
                            if (term) {
                                vocabViewedTerms[term] = (vocabViewedTerms[term] || 0) + 1;
                                if (vocabViewedTerms[term] > 1) vocabRepeat++;
                            }
                        }
                    }

                    // Collect professional vocabulary metrics from writing_submission and professional_vocabulary events
                    if (reports.has(e) || e.eventType === 'professional_vocabulary') {
                        if (e.data.professionalVocabCount) {
                            totalProfVocabCount += e.data.professionalVocabCount;
                        }
                        if (e.data.professionalVocabRatio !== undefined && e.data.professionalVocabRatio !== null) {
                            profVocabRatioSum += e.data.professionalVocabRatio;
                            profVocabRatioCount++;
                        }
                        if (e.data.typeTokenRatio !== undefined && e.data.typeTokenRatio !== null) {
                            typeTokenRatioSum += e.data.typeTokenRatio;
                            typeTokenRatioCount++;
                        }
                        // Collect unique professional terms
                        (e.data.professionalTermsUsed || []).forEach(term => allProfTerms.add(term));
                    }
                });
            });

            document.getElementById('stat-vocab-views').textContent = vocabViews;
            document.getElementById('stat-vocab-repeat').textContent = vocabRepeat;
            document.getElementById('stat-vocab-audio').textContent = vocabAudio;

            // Update professional vocabulary stats
            document.getElementById('stat-prof-vocab-count').textContent = totalProfVocabCount;

            const avgProfRatio = profVocabRatioCount > 0
                ? Math.round((profVocabRatioSum / profVocabRatioCount) * 100)
                : 0;
            document.getElementById('stat-prof-vocab-ratio').textContent = profVocabRatioCount ? avgProfRatio + '%' : '—';

            const avgTTR = typeTokenRatioCount > 0
                ? (typeTokenRatioSum / typeTokenRatioCount).toFixed(2)
                : '0.00';
            document.getElementById('stat-type-token-ratio').textContent = typeTokenRatioCount ? tdNumber(avgTTR, { minimumFractionDigits: 2 }) : '—';

            document.getElementById('stat-unique-prof-terms').textContent = allProfTerms.size;

            // Update professional terms word cloud
            const termsContainer = document.getElementById('prof-vocab-terms');
            if (allProfTerms.size > 0) {
                termsContainer.innerHTML = [...allProfTerms].map(term =>
                    // Stored event data is trusted nowhere else in the file
                    // without escapeHtml — the word cloud was the one gap.
                    `<span lang="en" style="background: #805ad520; color: #52629C; padding: 4px 10px; border-radius: 6px; font-size: 0.8rem;">${escapeHtml(term)}</span>`
                ).join('');
            } else {
                termsContainer.innerHTML = `<span style="color: #57626E; font-size: 0.85rem; font-style: italic;">${tdT('td.profVocab.placeholder')}</span>`;
            }

            // Update writing quality indicator
            updateWritingQualityIndicator(avgProfRatio, avgTTR, allProfTerms.size);

            // Also update the vocab usage stat in KPI row
            const vocabUsageStat = document.getElementById('stat-vocab-usage');
            if (vocabUsageStat) {
                vocabUsageStat.textContent = totalProfVocabCount > 0 ? totalProfVocabCount : Object.keys(vocabViewedTerms).length;
            }
        }

        /**
         * Update the writing quality indicator based on professional vocabulary metrics
         */
        function updateWritingQualityIndicator(profRatio, ttr, uniqueTerms) {
            const badge = document.getElementById('writing-quality-badge');
            const bar = document.getElementById('writing-quality-bar');

            if (!badge || !bar) return;

            // Calculate quality score (0-100)
            // Weight: 40% professional vocab ratio, 30% TTR, 30% unique terms (capped at 10)
            const profScore = Math.min(profRatio * 5, 40); // Max 40 points (8% ratio = full marks)
            const ttrScore = Math.min(parseFloat(ttr) * 60, 30); // Max 30 points (0.5 TTR = full marks)
            const termsScore = Math.min((uniqueTerms / 10) * 30, 30); // Max 30 points (10 terms = full marks)

            const totalScore = Math.round(profScore + ttrScore + termsScore);

            // Update bar
            bar.style.width = totalScore + '%';

            // Update badge
            if (totalScore === 0) {
                badge.textContent = tdT('td.quality.awaiting');
                badge.style.background = '#D0D7DE';
                badge.style.color = '#3E4A57';
            } else if (totalScore < 30) {
                badge.textContent = tdT('td.quality.developing');
                badge.style.background = '#F9E7E5';
                badge.style.color = '#8E2F26';
            } else if (totalScore < 50) {
                badge.textContent = tdT('td.quality.adequate');
                badge.style.background = '#faf089';
                badge.style.color = '#975a16';
            } else if (totalScore < 70) {
                badge.textContent = tdT('td.quality.good');
                badge.style.background = '#C9E7D2';
                badge.style.color = '#1B5E3C';
            } else {
                badge.textContent = tdT('td.quality.excellent');
                badge.style.background = '#11657D';
                badge.style.color = 'white';
            }
        }

        // ==========================================
        // GRADES TABLE
        // ==========================================
        /**
         * What a student does by hand in a scenario, under the names the
         * student app records: a point opened on the scene, a word looked up,
         * information told to the team, a vote on a decision. The
         * participation part of a grade and a team's state on the Teams tab
         * both read it. They named five event types, of which the app records
         * one (a word looked up): a team that had done all the rest had no
         * participation and still read "Just Entered".
         */
        function isStudentAction(e) {
            return ['hotspot_tap', 'vocabulary_interaction', 'cases_info_sharing', 'decision_vote'].includes(e.eventType)
                && !(e.data && e.data.marked === false);   // a point closed again
        }

        function calculateGreekGrade(completionPct, writingScore, engagementScore) {
            const weightedScore = (completionPct * 0.4) + (writingScore * 0.35) + (engagementScore * 0.25);
            const grade = Math.round((weightedScore / 100) * 19) + 1;
            return Math.min(20, Math.max(1, grade));
        }

        function getGradeClass(grade) {
            if (grade >= 18) return 'grade-excellent';
            if (grade >= 15) return 'grade-good';
            if (grade >= 12) return 'grade-satisfactory';
            if (grade >= 10) return 'grade-pass';
            return 'grade-fail';
        }

        function getGradeLabel(grade) {
            if (grade >= 18) return tdT('td.grade.excellent');
            if (grade >= 15) return tdT('td.grade.veryGood');
            if (grade >= 12) return tdT('td.grade.good');
            if (grade >= 10) return tdT('td.grade.pass');
            return tdT('td.grade.fail');
        }

        /**
         * The Grades tab and the exported gradebook computed DIFFERENT
         * grades for the same team, and the CSV was the lower of the two.
         *
         * updateGradesTable was rewritten (see its own comment below) to stop
         * dividing by session count, because sessions are per-student AND
         * re-minted on every reload: a team of four whose recorder submitted
         * three reports has sessions=4 and submissionCount=3, so
         * `sessions * 3` expected twelve locations for three real ones.
         * exportGrades was left on exactly that discredited maths —
         * completion over sessions*3, words over sessions, engagement over
         * sessions and across only three of the five event types.
         *
         * Same team, two sets of inputs to calculateGreekGrade, two different
         * final grades. A solo student who reloads once mid-scenario halves
         * all three exported components while the on-screen grade does not
         * move. The teacher hands in the file, so the student is graded on a
         * deflated number they were never shown.
         *
         * One function now, used by both. Anything that changes the grade
         * changes it in both places or in neither.
         */
        function computeTeamGradeMetrics(allData) {
            // Denominators are TEAM-level truths, not raw session counts.
            const reports = newestReports(allData);
            const teamData = new Map();
            allData.forEach(d => {
                const key = dashboardTeamKey(d.session);
                if (!teamData.has(key)) {
                    teamData.set(key, {
                        sessions: [],
                        participants: new Set(),
                        scenarios: new Set(),
                        completedLocationKeys: new Set(),
                        submissionCount: 0,
                        totalWords: 0,
                        totalEngagement: 0,
                        completedScenarios: 0
                    });
                }
                const team = teamData.get(key);
                team.sessions.push(d);
                if (d.session.participantId) team.participants.add(d.session.participantId);
                if (d.session.scenarioId) team.scenarios.add(d.session.scenarioId);

                // Count COMPLETED locations (writing submissions), not visits —
                // deduped across the team's sessions so a resubmit or a
                // reconnect never double-counts a location. The export used
                // raw location_visit events, which a reconnecting student
                // re-emits.
                const writingSubmissions = d.events.filter(e => reports.has(e));
                writingSubmissions.forEach(e => {
                    const scen = d.session.scenarioId || 'unknown';
                    team.completedLocationKeys.add(`${scen}:${e.data.locationIndex}`);
                    // wordCountForSubmission, not e.data.wordCount: it falls
                    // back to recounting the student's own text when the
                    // stored count is missing. The export read the raw field
                    // and scored those submissions as zero words.
                    team.totalWords += wordCountForSubmission(e);
                    team.submissionCount++;
                });

                team.totalEngagement += d.events.filter(isStudentAction).length;

                if (d.events.some(e => e.eventType === 'scenario_completion')) {
                    team.completedScenarios++;
                }
            });

            const teamCode = teamCodeWhereNeeded(allData.map(d => d.session));
            return [...teamData.values()].map(data => {
                const s = data.sessions[0].session;
                const teamName = s.teamName || 'Unknown';
                const teamLabel = [teamName, s.className || s.classId, teamCode(s)].filter(Boolean).join(' · ');
                // Not the team's own record of a report (groupByTeam).
                const sessionCount = data.sessions.filter(d => !d.session.teamRecord).length;
                const participantCount = Math.max(1, data.participants.size);
                const team = { teamName, teamLabel, teamId: s.teamId, sessionCount, participantCount };
                // Only the exported file asks for a team of the lesson the window
                // cuts: the part of it in the window says nothing about the whole.
                if (data.sessions.some(d => d.cut)) {
                    return { ...team, sessionCount: null, participantCount: null, grade: null, cut: true };
                }
                if (data.sessions.some(d => d.eventsComplete === false)) {
                    return { ...team, grade: null };
                }
                // The writing locations of each scenario the team has attempted.
                // Was `* 3`. The denominator feeds completionPct, which
                // carries 40% of calculateGreekGrade, so the wrong constant
                // capped every team's grade. computeTeamGradeMetrics now serves the
                // exported gradebook too, so one fix reaches both.
                const expectedLocations = [...data.scenarios].reduce((n, id) => n + stationsPerScenario(id, data.sessions), 0) || stationsPerScenario();

                // Completion based on actual submitted work
                const completionPct = Math.min(100,
                    Math.round((data.completedLocationKeys.size / expectedLocations) * 100));

                // Writing quality proxy: average words per SUBMISSION (target
                // 150), not per session — per-session averaging punished teams
                // for reconnects and for having four members.
                const avgWords = data.submissionCount > 0 ? data.totalWords / data.submissionCount : 0;
                const writingScore = Math.min(100, Math.round((avgWords / 150) * 100));

                // Actions per STUDENT (distinct participants) in each scenario,
                // target 10: the points, words, sharing and votes of one run.
                const avgEngagement = data.totalEngagement / participantCount / Math.max(1, data.scenarios.size);
                const engagementScore = Math.min(100, Math.round((avgEngagement / 10) * 100));

                return {
                    ...team,
                    submissionCount: data.submissionCount,
                    completionPct,
                    writingScore,
                    engagementScore,
                    grade: calculateGreekGrade(completionPct, writingScore, engagementScore)
                };
            });
        }

        function updateGradesTable(allData) {
            const tbody = document.getElementById('grades-table-body');

            if (allData.length === 0) {
                tbody.innerHTML = `
                    <tr>
                        <td colspan="5">
                            <div class="empty-state">
                                <div class="empty-state-icon"><span class="micon micon-chart-column" aria-hidden="true"></span></div>
                                <div class="empty-state-title">${tdT('td.empty.noGrades')}</div>
                                <div class="empty-state-text">${tdT('td.empty.noGrades.desc')}</div>
                            </div>
                        </td>
                    </tr>
                `;
                return;
            }

            // The per-team maths lives in computeTeamGradeMetrics now,
            // so the exported gradebook cannot drift from what is on screen.
            const rows = computeTeamGradeMetrics(allData).map(m => {
                const { teamName, sessionCount, completionPct, writingScore,
                        engagementScore, grade } = m;
                if (grade === null) {
                    return `<tr><td>${escapeHtml(m.teamLabel)}</td><td colspan="4">${tdT('td.grade.incomplete')}</td></tr>`;
                }
                const gradeClass = getGradeClass(grade);

                return `
                    <tr>
                        <td>
                            <strong>${escapeHtml(m.teamLabel || teamName)}</strong><br>
                            <small style="color: var(--text-light);">${sessionCount} ${sessionCount !== 1 ? tdT('td.team.sessions') : tdT('td.team.session')}</small>
                        </td>
                        <td>
                            <div style="display: flex; align-items: center; gap: 8px;">
                                <div class="progress-bar" style="flex: 1;">
                                    <div class="progress-fill progress-primary" style="width: ${completionPct}%;"></div>
                                </div>
                                <span style="min-width: 40px; text-align: right; font-size: 0.85rem;">${completionPct}%</span>
                            </div>
                        </td>
                        <td>
                            <div style="display: flex; align-items: center; gap: 8px;">
                                <div class="progress-bar" style="flex: 1;">
                                    <div class="progress-fill progress-success" style="width: ${writingScore}%;"></div>
                                </div>
                                <span style="min-width: 40px; text-align: right; font-size: 0.85rem;">${writingScore}%</span>
                            </div>
                        </td>
                        <td>
                            <div style="display: flex; align-items: center; gap: 8px;">
                                <div class="progress-bar" style="flex: 1;">
                                    <div class="progress-fill progress-warning" style="width: ${engagementScore}%;"></div>
                                </div>
                                <span style="min-width: 40px; text-align: right; font-size: 0.85rem;">${engagementScore}%</span>
                            </div>
                        </td>
                        <td><span class="grade-badge ${gradeClass}">${grade}/20</span></td>
                    </tr>
                `;
            });

            tbody.innerHTML = rows.join('');
        }

        // ==========================================
        // EXPORT FUNCTIONS
        // ==========================================
        //
        // The export helpers do not read only from localStorage: that would
        // silently drop every session a student wrote on their own device.
        // Both export paths go through gatherAllSessionData() so they fetch + merge
        // with Firestore the same way the LA Dashboard's loadData does.

        // Synchronous localStorage pass (what the dashboard paints
        // instantly before Firestore fetch resolves).
        function readLocalSessionData() {
            const sessions = visibleLocalSessionIds();
            const allData = [];
            sessions.forEach(sessionId => {
                const data = localStorage.getItem(`la_session_${sessionId}`);
                if (data) {
                    try { allData.push(JSON.parse(data)); } catch (e) { /* ignore bad cache */ }
                }
            });
            return allData;
        }

        // Local + Firestore merge. Used by the export helpers so exports
        // include student-originated sessions the teacher's browser has
        // never seen. Falls back to local-only when FirebaseService is
        // unavailable. `whole`: with the teacher's sessions from before the
        // window, for the grades. When they or the window cannot be read from
        // the server, the page goes on with what it has and the grade file is
        // not made (the error is thrown).
        async function gatherAllSessionData(submissionIds, onScreen, whole) {
            // stripDemoSessions: the raw dump and the gradebook must not
            // carry the Demo button's fabricated sessions (see above). The
            // list of reports on the page shows them, like its other panels.
            const local = onScreen ? readLocalSessionData() : stripDemoSessions(readLocalSessionData());
            if (!window.FirebaseService ||
                typeof window.FirebaseService.getAllSessionsWithEvents !== 'function') {
                return local;
            }
            let remote = [];
            try {
                remote = await window.FirebaseService.getAllSessionsWithEvents(500, { strict: !!whole && !onScreen });
            } catch (err) {
                if (whole && !onScreen) throw err;
                console.warn('[Export] Firestore fetch failed; exporting local-only data:', err);
                return local;
            }
            if (!Array.isArray(remote) || remote.length === 0) return local;
            let earlier = [];
            if (whole && typeof window.FirebaseService.getEarlierSessions === 'function') {
                try {
                    earlier = await window.FirebaseService.getEarlierSessions();
                    if (!earlier) throw new Error('the index is not ready');
                } catch (err) {
                    if (!onScreen) throw err;
                    earlier = [];
                    console.warn('[Grades] The lessons before the window could not be read:', err);
                }
            }
            if (earlier.length) {
                // A lesson of the teacher's that the window cuts is whole with them.
                const own = earlier[0].session.teacherUid;
                const inWindow = new Set(remote.map(d => d.session.sessionId || d.session.id));
                remote = remote.map(d => (d.cut && d.session.teacherUid === own) ? { ...d, cut: false } : d)
                    .concat(earlier.filter(d => !inWindow.has(d.session.sessionId || d.session.id)));
            }

            const bySessionId = new Map();
            for (const entry of local) {
                const id = entry && entry.session && (entry.session.sessionId || entry.session.id);
                if (id) bySessionId.set(id, entry);
            }
            for (const entry of remote) {
                const id = entry && entry.session && (entry.session.sessionId || entry.session.id);
                if (!id) continue;
                // A grade can belong to any Firestore copy of the same hand-in.
                if (submissionIds) {
                    for (const e of entry.events || []) {
                        if (e.eventType !== 'writing_submission' || !e.eventId || !e.id) continue;
                        if (!submissionIds.has(e.eventId)) submissionIds.set(e.eventId, []);
                        submissionIds.get(e.eventId).push(e.id);
                    }
                }
                const prior = bySessionId.get(id);
                const events = mergeEventArrays(prior ? prior.events : [], entry.events || []);
                bySessionId.set(id, { session: entry.session, events, eventsComplete: entry.eventsComplete, cut: entry.cut });
            }
            const all = Array.from(bySessionId.values()).sort((a, b) => {
                const ta = new Date(a.session.startTime || 0).getTime();
                const tb = new Date(b.session.startTime || 0).getTime();
                return tb - ta;
            });
            if (earlier.length) {
                // The Grades table counts them from now on, as the file does.
                _programmeData = stripDemoSessions(all);
                updateGradesTable(scoredSessions(withWholeProgramme(_lastMergedData)));
            }
            return all;
        }

        /**
         * The grades a teacher entered by hand were absent from the
         * gradebook entirely.
         *
         * Grading decisions live in `gradingDecisions`, one doc per graded
         * submission, written by the hub's team-grading panel: it fans ONE
         * grade across every submission in the team report (`{ grade, team }`).
         * They were never read here, so the CSV was pure auto-computation and
         * every hand-entered grade was silently discarded.
         *
         * The dashboard's own rubric modal (`{ grade, rubric, teamName }`) is
         * gone, so `d.teamName` and the rubric-only guard below only ever match
         * decisions it left behind. Both are kept: a decision the reader
         * stops recognising is a hand-entered grade silently discarded, which
         * is the defect fetchManualTeamGrades exists to close.
         *
         * Returns roster id (or legacy name) -> { grade, gradedBy, count }, or an empty map where
         * there is no Firebase. Throws when the grades cannot be read from the server:
         * without them the file would call a team the teacher graded "auto".
         */
        async function fetchManualTeamGrades() {
            const byTeam = new Map();
            try {
                if (typeof firebase === 'undefined' || !firebase.firestore ||
                    !firebase.apps || !firebase.apps.length) return byTeam;
                // Scoped like the sessions and events the dashboard reads.
                // firestore.rules lets a teacher read only the decisions
                // stamped with their own teacherUid, and rules are not
                // filters: the old bare collection read is refused
                // outright for a non-admin, so the CSV would quietly lose
                // every hand-entered grade. FirebaseService._scopedCollection
                // adds where('teacherUid','==',uid) for a non-admin and
                // leaves an admin's read whole, which is what
                // research-analytics-export.js does for its own reads.
                const FS = (typeof window !== 'undefined') && window.FirebaseService;
                const base = (FS && typeof FS._scopedCollection === 'function')
                    ? await FS._scopedCollection('gradingDecisions')
                    : firebase.firestore().collection('gradingDecisions');
                const snap = await base.get({ source: 'server' });
                // Drop other teachers' decisions. An admin still reads the
                // whole collection and the join below buckets by display
                // name, so another teacher's "Team 1" would merge into the current
                // export's "Team 1" and mislabel rows as teacher-conflicting.
                // Docs written before the teacherUid stamp existed carry none
                // and stay visible — to an admin, the only reader the rules
                // still give them to.
                const myUid = (firebase.auth().currentUser || {}).uid || null;
                // The hub stores the grader's uid with a grade and no name, and
                // the rows kept below are this teacher's own: the file names them.
                let me = null;
                try {
                    if (myUid && snap.docs.some(doc => (doc.data() || {}).teacherUid === myUid)) {
                        const profile = await firebase.firestore().collection('teachers').doc(myUid).get();
                        me = (profile.data() || {}).name || null;
                    }
                } catch (_) { /* the grades go in the file without the name */ }
                snap.docs.forEach(doc => {
                    const d = doc.data() || {};
                    if (d.teacherUid && myUid && d.teacherUid !== myUid) return;
                    const team = d.team || d.teamName;
                    // A rubric-only decision with no grade string is a partial
                    // assessment, not a grade — do not report it as one.
                    if (!team || !d.grade) return;

                    // Which report the grade belongs to. The
                    // hub grades one team report per scenario+location; before
                    // the report key existed the decision recorded only the team, so every grade
                    // for a team landed in one bucket. Decisions written before
                    // then carry no report key: they fall back to the grade
                    // itself, which cannot merge two DIFFERENT grades and so
                    // preserves exactly the behaviour for old data.
                    const report = (d.scenarioId != null && d.locationIndex != null)
                        ? `${d.scenarioId}::${d.locationIndex}`
                        : `legacy::${d.grade}`;

                    const key = d.teamId && d.teamId !== team ? 'id:' + d.teamId : team;
                    let t = byTeam.get(key);
                    if (!t) {
                        t = { reports: new Map(), gradedBy: new Set(), conflict: false };
                        byTeam.set(key, t);
                    }
                    const by = d.gradedBy || (d.teacherUid && me);
                    if (by) t.gradedBy.add(String(by));

                    const prev = t.reports.get(report);
                    if (!prev) {
                        t.reports.set(report, String(d.grade));
                    } else if (prev !== String(d.grade)) {
                        // A REAL conflict: two different grades for the SAME
                        // report. The hub writes one grade across a report's
                        // submissions in a single atomic batch, so the conflict can
                        // only be a decision left by the rubric modal that was
                        // removed — the writer that genuinely disagreed.
                        t.conflict = true;
                    }
                });

                // Flatten to what the file needs. Distinct grades, in insertion
                // order, so a single-report team is byte-identical to before.
                byTeam.forEach((t, team) => {
                    const grades = [...new Set(t.reports.values())];
                    byTeam.set(team, {
                        grade: grades.join('; '),
                        grades,
                        reportCount: t.reports.size,
                        gradedBy: [...t.gradedBy].join('; '),
                        conflict: t.conflict,
                    });
                });
            } catch (e) {
                console.warn('[Grades] Could not read gradingDecisions for export:', e);
                throw e;
            }
            return byTeam;
        }

        async function exportGrades() {
            // The same practice-free set the on-screen gradebook reads, and the
            // teams whose only lesson is the one the window cuts: a grade that
            // the teacher gave them is in the file, without calculated figures.
            // The window is the account's newest sessions; the lessons before it
            // are read too, so every team is here with its whole programme. A
            // file with some of them missing would look complete, so none is
            // made when they cannot be read.
            let gathered;
            try {
                gathered = await gatherAllSessionData(null, false, true);
            } catch (err) {
                console.warn('[Grades] The lessons could not be read:', err);
                mvAlert(tdT('td.alert.gradesNotRead'));
                return;
            }
            const scored = scoredSessions(gathered);
            const scoredTeams = new Set(scored.map(d => dashboardTeamKey(d.session)));
            const allData = scored.concat(gathered.filter(d => d.cut && !isPracticeSession(d.session) &&
                !scoredTeams.has(dashboardTeamKey(d.session))));
            let manual;
            try {
                manual = await fetchManualTeamGrades();
            } catch (_) {
                mvAlert(tdT('td.alert.handGradesNotRead'));
                return;
            }

            // The file keeps its own 1-20 column rather than overwriting it
            // with the teacher's entry: the hub accepts free text ("A", "B",
            // "85/100"), so coercing that into a column labelled 1-20 would
            // put two different scales under one heading. Teacher Grade and
            // Grade Source make the hand-entered value present AND
            // distinguishable — which is what a gradebook has to be.
            const table = [['Team', 'Sessions', 'Students', 'Submissions', 'Completion %', 'Writing Score',
                'Engagement Score', 'Final Grade (1-20)', 'Grade Level', 'Teacher Grade', 'Grade Source', 'Graded By']];
            const rows = computeTeamGradeMetrics(allData);
            const names = new Map();
            rows.forEach(m => names.set(m.teamName, (names.get(m.teamName) || 0) + 1));
            rows.forEach(m => {
                const hand = (m.teamId && manual.get('id:' + m.teamId)) ||
                    (names.get(m.teamName) === 1 && manual.get(m.teamName));
                if (m.cut && !hand) return;
                // `teacher (conflicting)` means two
                // different grades for the SAME report. A team graded at more than one
                // location is normal teaching, not a disagreement: it
                // says so instead, and carries every grade.
                const source = !hand ? (m.grade === null ? 'pending' : 'auto')
                    : hand.conflict ? 'teacher (conflicting)'
                    : hand.reportCount > 1 ? `teacher (${hand.reportCount} reports)`
                    : 'teacher';
                table.push([
                    m.teamLabel || m.teamName,
                    m.sessionCount,
                    m.participantCount,
                    m.submissionCount,
                    m.completionPct,
                    m.writingScore,
                    m.engagementScore,
                    m.grade,
                    m.grade === null ? tdT('td.grade.incomplete') : getGradeLabel(m.grade),
                    hand ? hand.grade : '',
                    source,
                    hand ? hand.gradedBy : ''
                ]);
            });

            // A workbook and not a CSV: a Greek Excel shows a comma file in one
            // column and reads the grade "10/20" as a date (js/shared/mv-xlsx.js).
            const gradesFile = `student-grades-${new Date().toISOString().split('T')[0]}.xlsx`;
            MV.xlsx.download(gradesFile, tdT('td.grade.sheet'), table);
            // Every export ships the register of known dataset discontinuities
            // beside it (analytics/data-export.js).
            window.MARSVET_downloadDiscontinuityRegister({ files: [gradesFile], delayMs: 500 });
        }

        /** The reports with the teacher's own grades, when they are on screen. */
        function reloadSubmissions() {
            if (document.getElementById('tab-grades')?.classList.contains('active')) loadSubmissions();
        }

        function recalculateGrades() {
            loadData();
            reloadSubmissions();
            mvAlert(tdT('td.alert.gradesRecalculated'));
        }

        function refreshData() {
            loadData();
            reloadSubmissions();
        }

        // ==================== DEMO MODE ====================
        // Mirrors the Leaderboard's "Try Demo" affordance so a teacher
        // exploring the dashboard before any real student data exists
        // sees a populated layout instead of empty KPIs and charts. Demo
        // sessions live alongside real sessions in localStorage but are
        // tagged in a separate ids list so Exit Demo can wipe just them.
        const LA_DEMO_IDS_KEY = 'la_demo_session_ids';

        function isLADemoModeEnabled() {
            try {
                const ids = JSON.parse(localStorage.getItem(LA_DEMO_IDS_KEY) || '[]');
                return Array.isArray(ids) && ids.length > 0;
            } catch (_) { return false; }
        }

        function toggleLADemoMode() {
            if (isLADemoModeEnabled()) {
                disableLADemoMode();
            } else {
                enableLADemoMode();
            }
            reloadSubmissions();
        }

        function enableLADemoMode() {
            const records = buildLADemoSessions();
            const ids = records.map(r => r.session.sessionId);
            const existing = safeParseStored('la_sessions', []);
            // Append our demo ids (avoid dup if already there from a partial run).
            const merged = Array.from(new Set([...existing, ...ids]));
            localStorage.setItem('la_sessions', JSON.stringify(merged));
            records.forEach(r => {
                localStorage.setItem('la_session_' + r.session.sessionId, JSON.stringify(r));
            });
            localStorage.setItem(LA_DEMO_IDS_KEY, JSON.stringify(ids));
            updateLADemoUI();
            loadData();
        }

        function disableLADemoMode() {
            let ids = [];
            try { ids = JSON.parse(localStorage.getItem(LA_DEMO_IDS_KEY) || '[]'); } catch (_) {}
            // The parse above was unguarded, and the scan that exists to
            // catch exactly that walked past it: the `try` on the line above
            // has already CLOSED, so a three-line proximity window saw the
            // word and passed. Found when that scan was re-anchored on block
            // structure instead.
            //
            // A failure here must NOT fall through to the rewrite below.
            // Defaulting to [] and carrying on would write `la_sessions: []`
            // over a corrupt-but-recoverable list and destroy every real
            // session id on the device, which is worse than leaving the demo
            // sessions in place.
            let all = null;
            try { all = JSON.parse(localStorage.getItem('la_sessions') || '[]'); } catch (_) { all = null; }
            if (Array.isArray(all)) {
                const remaining = all.filter(id => !ids.includes(id));
                localStorage.setItem('la_sessions', JSON.stringify(remaining));
            }
            ids.forEach(id => localStorage.removeItem('la_session_' + id));
            localStorage.removeItem(LA_DEMO_IDS_KEY);
            updateLADemoUI();
            loadData();
        }

        function updateLADemoUI() {
            const on = isLADemoModeEnabled();
            const btn = document.getElementById('la-demo-toggle');
            const badge = document.getElementById('la-demo-badge');
            if (btn) {
                btn.innerHTML = on
                    ? `<span><span class="micon micon-x" aria-hidden="true"></span></span> ${tdT('td.btn.exitDemo')}`
                    : `<span><span class="micon micon-play" aria-hidden="true"></span></span> ${tdT('td.btn.demo')}`;
            }
            if (badge) badge.style.display = on ? 'inline-block' : 'none';
        }

        // Build a small set of realistic LA session records so every panel
        // (KPIs, team table, scaffolding, collaboration, language, grades)
        // has something to draw. Demo session ids carry a `demo_` prefix so
        // a downstream consumer that cares can filter them out — and so
        // disableLADemoMode() can wipe them cleanly.
        // Professional-vocabulary analyzer for demo writing. Mirrors
        // LearningAnalytics.analyzeVocabulary() in la-module.js (same term
        // set + same TTR/ratio math) so the demo's professional-vocab,
        // type-token-ratio and Writing-Quality panels fill with values
        // genuinely derived from the demo response text — not hand-faked
        // numbers. The live app attaches the identical fields to every real
        // writing_submission, so the dashboard reads them the same way.
        const LA_DEMO_PROF_VOCAB = new Set([
            'apologize', 'apology', 'apologise', 'sorry',
            'inconvenience', 'inconvenient',
            'compensation', 'compensate', 'complimentary',
            'alternative', 'option', 'solution',
            'upgrade', 'upgraded',
            'resolution', 'resolve', 'resolved',
            'satisfaction', 'satisfied',
            'appreciate', 'appreciation',
            'understand', 'understanding',
            'immediately', 'promptly', 'urgent',
            'professional', 'service',
            'sincerely', 'regards', 'best wishes',
            'valued', 'guest', 'customer',
            'ensure', 'assure',
            'hesitate', 'contact',
            'comfort', 'comfortable',
            'priority', 'priorities',
            // The open demo's sample is an HVAC lesson (buildOpenDemoLASessions).
            'evaporator', 'condenser', 'compressor', 'refrigerant', 'defrost',
            'gasket', 'airflow', 'coil', 'coils', 'intake', 'infiltration'
        ]);
        function analyzeDemoVocab(text) {
            const words = (text || '').toLowerCase().match(/\b[a-z]+\b/g) || [];
            if (words.length === 0) {
                return { wordCount: 0, professionalVocabCount: 0, professionalVocabRatio: 0, typeTokenRatio: 0, professionalTermsUsed: [] };
            }
            const unique = new Set(words);
            const termsUsed = [...unique].filter(w => LA_DEMO_PROF_VOCAB.has(w));
            const profCount = words.filter(w => LA_DEMO_PROF_VOCAB.has(w)).length;
            return {
                wordCount: words.length,
                professionalVocabCount: profCount,
                professionalVocabRatio: Math.round((profCount / words.length) * 10000) / 10000,
                typeTokenRatio: Math.round((unique.size / words.length) * 10000) / 10000,
                professionalTermsUsed: termsUsed
            };
        }

        // What one sample student did, under the names the student app records
        // (isStudentAction): points opened a minute apart, then a vote.
        function sampleActions(role, points, startMs) {
            const at = (n) => new Date(startMs + n * 60 * 1000).toISOString();
            const events = [];
            for (let n = 0; n < points; n++) {
                events.push({ eventType: 'hotspot_tap', timestamp: at(n), data: { hotspotId: 'clue_' + (n % 4 + 1), marked: true, order: n + 1, role } });
            }
            events.push({ eventType: 'decision_vote', timestamp: at(points), data: { decisionId: 'dp1', optionId: 'B', role } });
            return events;
        }

        function buildLADemoSessions() {
            if (isOpenDemoTab()) return buildOpenDemoLASessions();
            const now = Date.now();
            const iso = (offsetMs) => new Date(now - offsetMs).toISOString();
            const scenario = 'tourism_w1_missing_valuables';
            const spec = 'hospitality';
            // Per-station response text per team. The responses read like real
            // hospitality apology writing (the "missing valuables" scenario),
            // so the professional-vocabulary analysis below has something to
            // detect. responses[i][s] = team i's station-s submission.
            const responses = [
                [ // Team Alpha
                    'Dear guest, we sincerely apologize for the inconvenience caused by the missing valuables. Please be assured this is our top priority and we will resolve it immediately.',
                    'As an apology we would like to offer a complimentary upgrade and full compensation. We appreciate your patience and value you as our guest.'
                ],
                [ // Team Beta
                    'We are sorry to hear about the lost items. Our team understands your concern and will contact you with a solution as soon as possible.',
                    'Please accept our apology. We assure you that your satisfaction is important and we will offer an alternative arrangement right away.'
                ],
                [ // Team Gamma
                    'We apologise for the inconvenience and will look into the matter immediately with our professional staff.',
                    'Our team will ensure a quick resolution and a high standard of service for you today.',
                    'We would like to offer a complimentary upgrade as compensation. Thank you for being a valued guest.'
                ],
                [ // Team Delta
                    'Dear valued customer, we sincerely apologize for the inconvenience regarding your missing belongings. Please be assured that resolving this is our priority.',
                    'We will contact security immediately and ensure a thorough solution. We appreciate your understanding and patience during this process.',
                    'As a gesture of our apology we offer a complimentary upgrade and full compensation. Your comfort and satisfaction remain our top priority.'
                ]
            ];
            const teams = [
                { team: 'Team Alpha',  role: 'navigator', condition: 'AR_ASYM',  active: true,  dur: 245 },
                { team: 'Team Beta',   role: 'narrator',  condition: 'AR_ASYM',  active: true,  dur: 312 },
                { team: 'Team Gamma',  role: 'recorder',  condition: 'AR_SYM',   active: false, dur: 198 },
                { team: 'Team Delta',  role: 'critic',    condition: 'PAPER',    active: false, dur: 287 }
            ];
            return teams.map((t, i) => {
                const sessionId = 'demo_' + t.team.toLowerCase().replace(/\s+/g, '_') + '_' + (now + i);
                const startOffset = (i + 1) * 20 * 60 * 1000;
                const session = {
                    sessionId,
                    participantId: 'demo_p_' + i,
                    teamName: t.team,
                    role: t.role,
                    scenarioId: scenario,
                    specialization: spec,
                    weekNumber: 1,
                    condition: t.condition,
                    startTime: iso(startOffset),
                    endTime: t.active ? null : iso(startOffset - 12 * 60 * 1000)
                };
                // Completed teams worked every station of the scenario; active
                // teams are mid-session (one station short). Per-station word
                // counts come from the analyzed demo response text below, so
                // the per-station Writing Analytics chart and the Narrative
                // Arc (one phase per station) fill in from genuinely-derived
                // values. It was 3 and 2 against a scenario of
                // stationsPerScenario() stations (2), so the team table read
                // "3/2 submitted".
                const perScenario = stationsPerScenario();
                const stationCount = t.active ? Math.max(1, perScenario - 1) : perScenario;
                const perStationDur = Math.round(t.dur / stationCount);

                const events = [
                    // Two scaffolding selections at different levels: the live
                    // app logs scaffolding_selection on each pick (app.js), so a
                    // mid-session level change is realistic and lets the Peer
                    // Scaffolding (level-switch) counter read non-zero.
                    { eventType: 'scaffolding_selection', timestamp: iso(startOffset - 2 * 60 * 1000), data: { level: i % 2 === 0 ? 'high' : 'low', locationIndex: 0 } },
                    { eventType: 'scaffolding_selection', timestamp: iso(startOffset - 6 * 60 * 1000), data: { level: i % 2 === 0 ? 'low' : 'high', locationIndex: 1 } },
                    { eventType: 'vocabulary_interaction', timestamp: iso(startOffset - 3 * 60 * 1000), data: { term: 'VRF system', action: 'tap' } },
                    // The Collaboration tab reads decision_made (distinct
                    // by team + data.decisionId), cases_info_sharing, and the
                    // role-tagged info events.
                    { eventType: 'decision_made', teamId: 'demo_t_' + i, timestamp: iso(startOffset - 4 * 60 * 1000), data: { decisionId: 'dp1', teamId: 'demo_t_' + i, option: 'B' } },
                    { eventType: 'cases_info_sharing', timestamp: iso(startOffset - 8 * 60 * 1000), data: { role: t.role } },
                    { eventType: 'cases_info_sharing', timestamp: iso(startOffset - 9 * 60 * 1000), data: { role: t.role } },
                    { eventType: 'cases_exclusive_info_viewed', timestamp: iso(startOffset - 10 * 60 * 1000), data: { role: t.role } },
                    ...sampleActions(t.role, 6, now - startOffset)
                ];
                // The AR_ASYM condition also records rashomon_sharing with
                // role_shared — differentiates the role bars by condition.
                if (t.condition === 'AR_ASYM') {
                    events.push({ eventType: 'rashomon_sharing', timestamp: iso(startOffset - 7 * 60 * 1000), data: { role_shared: t.role } });
                }
                // Per-station progression: visit + writing submission (with
                // locationIndex + timeSpentSeconds) + duration. Drives the
                // Writing Analytics chart, Avg. Time/Location, Words Written,
                // and the Narrative Arc phase bars. The writing_submission also
                // carries the professional-vocabulary fields the live app
                // computes via analyzeVocabulary() — derived here from the demo
                // response text — so the Professional Vocabulary, Type-Token
                // Ratio and Writing Quality panels fill the same way they do
                // for a real session.
                for (let s = 0; s < stationCount; s++) {
                    const base = startOffset - (12 + s * 3) * 60 * 1000;
                    const text = (responses[i] && responses[i][s]) || '';
                    const v = analyzeDemoVocab(text);
                    events.push({ eventType: 'location_visit', timestamp: iso(base), data: { locationIndex: s } });
                    events.push({ eventType: 'writing_submission', timestamp: iso(base - 1 * 60 * 1000), data: {
                        locationIndex: s,
                        wordCount: v.wordCount,
                        timeSpentSeconds: perStationDur,
                        responseText: text,
                        professionalVocabCount: v.professionalVocabCount,
                        professionalVocabRatio: v.professionalVocabRatio,
                        typeTokenRatio: v.typeTokenRatio,
                        professionalTermsUsed: v.professionalTermsUsed
                    } });
                    events.push({ eventType: 'location_duration', timestamp: iso(base - 2 * 60 * 1000), data: { locationIndex: s, durationSeconds: perStationDur } });
                }
                if (!t.active) {
                    // scenario_completion drives the Completion Rate KPI, the
                    // Narrative Arc Resolution phase, and the "🎉 completed" feed.
                    events.push({ eventType: 'scenario_completion', timestamp: session.endTime, data: { completed: true } });
                    events.push({ eventType: 'session_end', timestamp: session.endTime, data: { completed: true } });
                }
                return { session, events };
            }).flatMap((record, i) => {
                // A real team is 2-4 students, each on their own device with
                // their own role — so each team contributes several sessions,
                // not one. Add lightweight companion sessions for the other
                // roles so the Role Distribution and per-role panels read
                // coherently against the team KPIs (e.g. 2 active teams ->
                // 2 sessions per role), and the team table's session merging
                // has something realistic to merge.
                const roles = ['navigator', 'narrator', 'recorder', 'critic'];
                const base = record.session;
                const companions = roles
                    .filter(r => r !== base.role)
                    .map((role, k) => ({
                        session: {
                            ...base,
                            sessionId: base.sessionId + '_' + role,
                            participantId: base.participantId + '_' + role,
                            role
                        },
                        events: [
                            ...sampleActions(role, 5, Date.parse(base.startTime)),
                            { eventType: 'vocabulary_interaction', timestamp: base.startTime, data: { term: 'complimentary upgrade', action: 'tap' } }
                        ]
                    }));
                return [record, ...companions];
            });
        }

        // The open demo (demo.html's student and teacher entries): a
        // demonstration tab in the open demo's own storage namespace
        // (js/demo-storage.js), not the walkthrough's or the camera demo's.
        function isOpenDemoTab() {
            try {
                return sessionStorage.getItem('marsvet-demo-mode') === '1'
                    && !!window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.prefix === 'demo-open:';
            } catch (e) { return false; }
        }

        // The open demo's sample: not four invented teams in a scenario that
        // does not exist (Team Alpha to Delta,
        // "tourism_w1_missing_valuables") beside a hub whose classes hold
        // other teams. It is the sample class's week-1 lesson, yesterday:
        // Team Demo and Team Odyssey of "Demo · HVAC & Refrigeration"
        // (js/demo-mode.js seedSample) through both stations of
        // hvac-refrigeration-01. The Tourism class's teams at work and Team
        // Phoenix's report, which waits for a grade, come from the demo's own
        // database, as on a real dashboard; 'demo_' sessions stay out of the
        // gradebook and the exports (stripDemoSessions).
        function buildOpenDemoLASessions() {
            const now = Date.now();
            const MIN = 60 * 1000;
            const lessonAgo = 24 * 60 * MIN + 40 * MIN;     // yesterday, 40 minutes before Phoenix's report
            const iso = (offsetMs) => new Date(now - offsetMs).toISOString();
            const scenario = 'hvac-refrigeration-01';
            const stations = stationsPerScenario();
            const teams = [
                { team: 'Team Demo', teamId: 'T001', dur: 1500, cardViews: { navigator: 2, narrator: 2, recorder: 3, critic: 3 }, responses: [
                    'The walk-in cooler reads 6 °C, above the 2-4 °C target. Frost covers the evaporator coils and the fan runs slowly, so the airflow is weak. The bottom of the door gasket is cracked, and warm air gets in. The cooler needs a manual defrost and a new door gasket.',
                    'The condenser coil is dirty, and fresh mulch blocks about a third of the air intake. The compressor runs almost all the time against a high head pressure. Clear the mulch, clean the coil and check the refrigerant charge before the next delivery.'
                ] },
                { team: 'Team Odyssey', teamId: 'T003', dur: 1800, cardViews: { navigator: 2, narrator: 3, recorder: 3, critic: 2 }, responses: [
                    'Temperature 6 °C, target 2-4 °C. Ice on the evaporator coils. The door gasket is cracked at the bottom. The defrost cycle is too short.',
                    'Mulch blocks the condenser. The compressor is loud and works too hard. Clean the condenser and move the mulch away from the intake.'
                ] }
            ];
            const roles = ['navigator', 'narrator', 'recorder', 'critic'];
            return teams.flatMap((t, i) => {
                const startOffset = lessonAgo + i * 2 * MIN;
                const endOffset = startOffset - 50 * MIN;
                const perStationDur = Math.round(t.dur / stations);
                const sessionFor = (role) => ({
                    sessionId: 'demo_open_' + t.teamId + '_' + role + '_' + now,
                    participantId: 'demo_p_' + t.teamId + '_' + role,
                    teamName: t.team,
                    teamId: t.teamId,
                    role,
                    scenarioId: scenario,
                    specialization: 'hvac-refrigeration',
                    weekNumber: 1,
                    condition: 'not_assigned',
                    className: 'Demo · HVAC & Refrigeration',
                    classId: 'C00',
                    startTime: iso(startOffset),
                    endTime: iso(endOffset)
                });
                // Each phone shows its own role's card at every station, and
                // some students come back to it.
                const cardViews = (role) => Array.from({ length: t.cardViews[role] }, (_, n) => ({
                    eventType: 'cases_exclusive_info_viewed', timestamp: iso(startOffset - (6 + n * 14) * MIN),
                    data: { role, locationIndex: n % stations }
                }));
                const recorder = {
                    session: sessionFor('recorder'),
                    events: [
                        { eventType: 'vocabulary_interaction', timestamp: iso(startOffset - 3 * MIN), data: { term: 'evaporator coils', action: 'tap' } },
                        { eventType: 'decision_made', teamId: t.teamId, timestamp: iso(startOffset - 20 * MIN), data: { decisionId: 'dp1', teamId: t.teamId, option: 'B' } },
                        { eventType: 'cases_info_sharing', timestamp: iso(startOffset - 8 * MIN), data: { role: 'recorder' } },
                        ...cardViews('recorder'),
                        ...sampleActions('recorder', 6, now - startOffset)
                    ]
                };
                for (let s = 0; s < stations; s++) {
                    const base = startOffset - (10 + s * 18) * MIN;
                    const text = t.responses[s] || '';
                    const v = analyzeDemoVocab(text);
                    recorder.events.push({ eventType: 'location_visit', timestamp: iso(base), data: { locationIndex: s } });
                    recorder.events.push({ eventType: 'scaffolding_selection', timestamp: iso(base), data: { level: 'high', locationIndex: s } });
                    recorder.events.push({ eventType: 'writing_submission', timestamp: iso(base - 12 * MIN), data: {
                        locationIndex: s,
                        wordCount: v.wordCount,
                        timeSpentSeconds: perStationDur,
                        responseText: text,
                        professionalVocabCount: v.professionalVocabCount,
                        professionalVocabRatio: v.professionalVocabRatio,
                        typeTokenRatio: v.typeTokenRatio,
                        professionalTermsUsed: v.professionalTermsUsed
                    } });
                    recorder.events.push({ eventType: 'location_duration', timestamp: iso(base - 13 * MIN), data: { locationIndex: s, durationSeconds: perStationDur } });
                }
                recorder.events.push({ eventType: 'scenario_completion', timestamp: iso(endOffset), data: { completed: true } });
                recorder.events.push({ eventType: 'session_end', timestamp: iso(endOffset), data: { completed: true } });
                const others = roles.filter(r => r !== 'recorder').map(role => ({
                    session: sessionFor(role),
                    events: [
                        ...sampleActions(role, 5, now - startOffset),
                        { eventType: 'vocabulary_interaction', timestamp: iso(startOffset - 4 * MIN), data: { term: 'defrost cycle', action: 'tap' } },
                        { eventType: 'cases_info_sharing', timestamp: iso(startOffset - 9 * MIN), data: { role } },
                        ...cardViews(role)
                    ]
                }));
                return [recorder, ...others];
            });
        }

        async function exportData() {
            const data = await exportAllData();
            // By pseudonym, as every other export: the account id beside it
            // would name the student.
            downloadJSON(data, 'mars-vet-analytics-export.json');
        }

        async function exportAllData() {
            const allData = await gatherAllSessionData();
            return {
                exportedAt: new Date().toISOString(),
                totalSessions: allData.length,
                sessions: allData
            };
        }

        function downloadJSON(data, filename) {
            const blob = new Blob([JSON.stringify(data, (k, v) => (k === 'userId' ? undefined : v), 2)], { type: 'application/json' });
            downloadBlob(blob, filename);
        }

        function downloadFile(content, filename, type) {
            // Excel decodes a BOM-less UTF-8 CSV with the ANSI codepage
            // (Windows-1253 on Greek machines), turning every Greek grade
            // label and team name into mojibake — prepend the BOM for CSV
            // only (JSON must stay BOM-free, RFC 8259).
            const body = (type === 'text/csv' && typeof content === 'string' && !content.startsWith('﻿'))
                ? '﻿' + content : content;
            const blob = new Blob([body], { type });
            downloadBlob(blob, filename);
        }

        function downloadBlob(blob, filename) {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            URL.revokeObjectURL(url);
        }

        // Styled in-app confirm (replaces window.confirm so destructive
        // actions match the dashboard's look instead of the browser chrome).
        // Resolves true on confirm, false on cancel / backdrop / Escape.
        function appConfirm(opts) {
            opts = opts || {};
            return new Promise(function (resolve) {
                const modal = document.getElementById('confirm-modal');
                const titleEl = document.getElementById('confirm-modal-title');
                const msgEl = document.getElementById('confirm-modal-message');
                const okBtn = document.getElementById('confirm-modal-ok');
                const cancelBtn = document.getElementById('confirm-modal-cancel');
                if (opts.title) titleEl.textContent = opts.title;
                msgEl.textContent = opts.message || '';
                okBtn.textContent = opts.confirmLabel || 'OK';
                cancelBtn.textContent = opts.cancelLabel || tdT('td.btn.cancel');
                const returnTo = MV.html.opener();
                function cleanup(result) {
                    modal.style.display = 'none';
                    okBtn.removeEventListener('click', onOk);
                    cancelBtn.removeEventListener('click', onCancel);
                    modal.removeEventListener('click', onBackdrop);
                    document.removeEventListener('keydown', onKey);
                    // Put focus back where it was. Without the restore it falls to
                    // <body> and the next Tab restarts from the top of the
                    // page, a long way from the control just used.
                    if (returnTo && typeof returnTo.focus === 'function' &&
                        document.contains(returnTo)) {
                        try { returnTo.focus(); } catch (e) {}
                    }
                    resolve(result);
                }
                function onOk() { cleanup(true); }
                function onCancel() { cleanup(false); }
                function onBackdrop(e) { if (e.target === modal) cleanup(false); }
                function onKey(e) {
                    if (e.key === 'Escape') { cleanup(false); return; }
                    // Trap Tab. aria-modal says "nothing behind the dialog is
                    // reachable"; without a trap the third Tab landed on the
                    // Demo toggle BEHIND the overlay, which a sighted mouse
                    // user cannot see and a screen-reader user is told does
                    // not exist. Two stops, so the wrap is just a swap.
                    if (e.key === 'Tab') {
                        e.preventDefault();
                        (document.activeElement === cancelBtn ? okBtn : cancelBtn).focus();
                        return;
                    }
                    if (e.key !== 'Enter') return;
                    // A document-level keydown runs BEFORE the browser
                    // activates the focused button, so an unguarded Enter
                    // resolved TRUE even though the dialog opens with CANCEL
                    // focused: pressing Enter on "Cancel" in the Clear Data
                    // confirm deleted every session and event record of the
                    // study. Let a focused dialog button activate itself;
                    // Enter stays a shortcut only from elsewhere. (Same fix
                    // js/ui-dialogs.js already carries — the modal here is the
                    // dashboard's private copy of the dialog.)
                    if (e.target && typeof e.target.closest === 'function'
                        && e.target.closest('#confirm-modal button')) return;
                    cleanup(true);
                }
                okBtn.addEventListener('click', onOk);
                cancelBtn.addEventListener('click', onCancel);
                modal.addEventListener('click', onBackdrop);
                document.addEventListener('keydown', onKey);
                modal.style.display = 'flex';
                cancelBtn.focus();
            });
        }

        // Clear Data clears what the dashboard keeps ON THE DEVICE, and
        // deletes nothing in the database. The behavioural telemetry is an
        // append-only event stream for every client, admins included
        // (firestore.rules /events has no delete rule), so an analysis can
        // audit and replay it; the right to erasure is the one path that
        // removes events, through the Admin SDK deletion processor. The
        // button does not batch-delete the sessions and events collections.
        //
        // What goes: the sample data (the Demo toggle's sessions) and the
        // device's copies of sessions the database already holds
        // (la_synced_sessions). What stays: a session the device has not
        // sent yet, whose events exist nowhere else. The panels then reload
        // from the database.
        function laDeviceSessionsToClear(sessionIds, demoIds, syncedIds) {
            const demo = new Set(demoIds || []);
            const synced = new Set(syncedIds || []);
            const remove = [];
            const keep = [];
            (sessionIds || []).forEach(id => {
                const sample = demo.has(id) || /^demo_/.test(String(id));
                (sample || synced.has(id) ? remove : keep).push(id);
            });
            return { remove, keep };
        }

        async function clearDemoData() {
            const confirmed = await appConfirm({
                title: tdT('td.btn.clearData'),
                message: tdT('td.confirm.clearData'),
                confirmLabel: tdT('td.btn.clearData'),
            });
            if (!confirmed) return;

            try {
                const sessions = safeParseStored('la_sessions', []);
                const demoIds = safeParseStored(LA_DEMO_IDS_KEY, []);
                const syncedIds = safeParseStored('la_synced_sessions', []);
                const { remove, keep } = laDeviceSessionsToClear(sessions, demoIds, syncedIds);
                remove.forEach(id => localStorage.removeItem(`la_session_${id}`));
                localStorage.setItem('la_sessions', JSON.stringify(keep));
                localStorage.removeItem(LA_DEMO_IDS_KEY);
            } catch (err) {
                console.error('[clearDemoData] failed:', err);
                mvAlert(tdT('td.alert.clearPartial'));
            }
            // Reset the polling cache so the panels repaint from what is left
            // and from the database, not from the cleared copy.
            _lastMergedData = [];
            updateLADemoUI();
            loadData();
        }

        // ==========================================
        // GRADING & SUBMISSIONS
        // ==========================================
        let currentViewedSubmission = null;
        // Holds the last-rendered submissions so the grading modal can be opened
        // by index instead of serialising the (student-authored) submission into
        // an inline onclick attribute — see renderSubmissions for the rationale.
        let currentSubmissions = [];

        // HTML-escape untrusted strings before interpolating them into innerHTML.
        // Submission fields (teamName, role, scenarioId) and the free-text
        // response originate from the student app and are attacker-controllable,
        // so anything that reaches innerHTML here MUST pass through escapeHtml first.
        function escapeHtml(value) {
            return MV.html.escape(value);
        }

        async function loadSubmissions() {
            // Reuse the Firestore+local merge the rest of the dashboard
            // relies on. Previous version read localStorage only AND looked
            // for e.data.content / e.data.text — but the la-module writes
            // the actual text to e.data.responseText. The panel could never
            // find anything.
            const submissionIds = new Map();
            const read = await gatherAllSessionData(submissionIds, true, true);
            // Any phone of the team can log the report once Undo closes, in its
            // own session. The list names the role of the student who sent it,
            // as the exports and the hub's Grading do (report-credit.js).
            const allData = window.MARSVET_ReportCredit?.creditTeamReportRecords(read) || read;
            const submissions = [];

            // The support a report was written with is in no field of the
            // report: each of the team's devices logs the level its report
            // form shows, at every station and whenever the level changes.
            const shown = allData.flatMap(({ session, events }) => (events || [])
                .filter(e => e.eventType === 'scaffolding_selection' && e.data?.level)
                .map(e => ({ session: session || {}, at: String(e.timestamp || ''), station: e.data.locationIndex, level: e.data.level })))
                .sort((a, b) => a.at.localeCompare(b.at));
            const levelAt = (session, station, at) => {
                const here = shown.filter(s => s.station === station && s.session.scenarioId === session.scenarioId
                    && dashboardTeamKey(s.session) === dashboardTeamKey(session));
                return (here.filter(s => s.at <= String(at || '')).pop() || here[0])?.level || 'unknown';
            };

            allData.forEach(entry => {
                const sessionMeta = entry.session || {};
                const sessionId = sessionMeta.sessionId || sessionMeta.id;
                (entry.events || []).filter(e => e.eventType === 'writing_submission').forEach(e => {
                    const data = e.data || {};
                    submissions.push({
                        sessionId,
                        eventId: e.eventId || e.id,
                        // Firestore doc id when the event came from the
                        // remote merge — the key gradingDecisions docs are
                        // stored under (hub.html gradeSubmission uses the
                        // same key, so both grading surfaces join up).
                        docId: e.id || null,
                        teamName: sessionMeta.teamName,
                        role: sessionMeta.role,
                        scenarioId: sessionMeta.scenarioId,
                        timestamp: e.timestamp,
                        content: data.responseText || data.content || data.text || '',
                        wordCount: data.wordCount || 0,
                        scaffoldingLevel: levelAt(sessionMeta, data.locationIndex, e.timestamp)
                        // `grade: data.grade` is not read back here: that
                        // field was written by the dashboard's own rubric modal into the
                        // la_session_* copy of the event, on the grading teacher's device
                        // only. With the rubric gone there is no writer, and reading it would
                        // surface a stale local assessment beside the team's real grade.
                    });
                });
            });

            // Overlay grades from the shared gradingDecisions collection so
            // an assessment saved on ANOTHER device (or via the hub's
            // grading panel) shows up here too. Grades live in the shared
            // collection, not only in the grading browser's localStorage, so "saved
            // successfully" is not a same-device-only promise. When the server
            // did not answer, a report without a grade here may have one, and
            // the list says so.
            const gradeUnread = () => submissions.forEach(s => { s.gradeUnread = true; });
            try {
                if (typeof firebase !== 'undefined' && firebase.firestore &&
                    firebase.apps && firebase.apps.length) {
                    // Scoped for a non-admin, exactly as in
                    // fetchManualTeamGrades — see the reason there.
                    const FS = (typeof window !== 'undefined') && window.FirebaseService;
                    const base = (FS && typeof FS._scopedCollection === 'function')
                        ? await FS._scopedCollection('gradingDecisions')
                        : firebase.firestore().collection('gradingDecisions');
                    const decSnap = await base.get();
                    if (decSnap.metadata?.fromCache) gradeUnread();
                    const byId = {};
                    decSnap.docs.forEach(d => { byId[d.id] = d.data(); });
                    // The overlay applied a decision ONLY when it carried a
                    // `rubric`, and the hub's team-grading tool does not
                    // write one: gradeTeamReport stores
                    // { graded, grade, feedback, team, gradedAt, teacherUid }.
                    // So a report the teacher had already graded in the hub
                    // came back here with a "Grade" button, as if untouched,
                    // inviting a second and conflicting grade.
                    //
                    // That second grade is what has now been
                    // removed, so the `rubric` branch has gone with it: there
                    // is one shape to read because there is one writer. Any
                    // decision a rubric left behind still carries its
                    // `letterGrade` in `grade`, so it surfaces here as text
                    // rather than disappearing.
                    //
                    // The `/16` rendering is gone for the same reason, and
                    // that is what the grade-column trap was about: the Grade column read
                    // `Number(s.grade.total) || 0}/16`, so pointing it at a
                    // hub grade of "85" would have displayed a confident 0/16.
                    // One column, one shape, no coercion.
                    const myUid = (firebase.auth().currentUser || {}).uid;
                    const names = new Map();
                    await Promise.all(submissions.map(async s => {
                        const dec = (s.docId && byId[s.docId]) ||
                            (submissionIds.get(s.eventId) || []).map(id => byId[id]).find(Boolean) ||
                            (s.eventId && byId[s.eventId]) || null;
                        if (!dec) return;
                        if (dec.grade) s.teacherGrade = String(dec.grade);
                        if (dec.feedback) s.teacherFeedback = String(dec.feedback);
                        const uid = dec.teacherUid;
                        if (uid && !names.has(uid)) {
                            names.set(uid, uid === myUid ? tdT('td.modal.you') :
                                firebase.firestore().collection('teachers').doc(uid).get()
                                    .then(doc => (doc.data() || {}).name).catch(() => null));
                        }
                        s.gradedBy = (await names.get(uid)) || dec.gradedBy || '';
                    }));
                }
            } catch (e) {
                gradeUnread();
                console.warn('[Grades] Could not overlay gradingDecisions:', e);
            }

            submissions.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
            renderSubmissions(submissions);
        }

        function renderSubmissions(submissions) {
            const container = document.getElementById('submissions-list');
            // Stash for index-based lookup from the grading button (below).
            currentSubmissions = submissions;

            if (submissions.length === 0) {
                container.innerHTML = `
                    <div class="empty-state">
                        <div class="empty-state-icon"><span class="micon micon-square-pen" aria-hidden="true"></span></div>
                        <div class="empty-state-title">${tdT('td.empty.noSubmissions')}</div>
                        <div class="empty-state-text">${tdT('td.empty.noSubmissions.desc')}</div>
                    </div>
                `;
                return;
            }

            container.innerHTML = `
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>${tdT('td.th.team')}</th>
                            <th>${tdT('td.th.scenario')}</th>
                            <th>${tdT('td.th.submitted')}</th>
                            <th>${tdT('td.th.words')}</th>
                            <th>${tdT('td.th.support')}</th>
                            <th>${tdT('td.th.grade')}</th>
                            <th>${tdT('td.th.action')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${submissions.map((s, i) => `
                            <tr>
                                <td>
                                    <strong>${escapeHtml(s.teamName || tdT('td.modal.unknown'))}</strong><br>
                                    <small style="color: var(--text-light);">${escapeHtml(tdRoleName(s.role))}</small>
                                </td>
                                <td class="story-cell">${tdStoriesHtml([s.scenarioId])}</td>
                                <td style="font-size: 0.85rem;">${escapeHtml(tdDateTime(s.timestamp))}</td>
                                <td>${Number(s.wordCount) || 0}</td>
                                <td>
                                    ${s.scaffoldingLevel === 'none'
                                        ? `<span class="badge badge-info">${escapeHtml(tdLevelName('none'))}</span>`
                                        : (s.scaffoldingLevel === 'high' || s.scaffoldingLevel === 'medium' || s.scaffoldingLevel === 'low')
                                        ? `<span class="badge ${s.scaffoldingLevel === 'high' ? 'badge-danger' : s.scaffoldingLevel === 'low' ? 'badge-success' : 'badge-warning'}">
                                        <span style="color:${s.scaffoldingLevel === 'high' ? '#B3261E' : s.scaffoldingLevel === 'medium' ? '#A05F12' : '#1F7A4D'}">●</span> ${escapeHtml(tdLevelName(s.scaffoldingLevel))}
                                    </span>`
                                        : `<span style="color: var(--text-light);">—</span>`}
                                </td>
                                <td>
                                    ${s.teacherGrade
                                        // The team's grade, shown verbatim: it
                                        // is free text on the hub, so there is
                                        // no scale to put it over. The label
                                        // still says where it came from — the dashboard
                                        // page cannot enter one.
                                        ? `<span style="font-weight: bold; color: var(--secondary);">${escapeHtml(s.teacherGrade)}</span>
                                           <br><small style="color: var(--text-light);">${tdT('td.sub.fromHub')}</small>`
                                        : `<span style="color: var(--text-light);">${s.gradeUnread ? tdT('td.sub.gradeNotRead') : '-'}</span>`}
                                </td>
                                <td>
                                    <button data-index="${i}" data-on-click="openSubmissionModal(Number(this.dataset.index))" class="btn btn-outline btn-sm">
                                        ${tdT('td.sub.view')}
                                    </button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            `;
        }

        /**
         * openSubmissionModal opened a grading form. It is a read-only view of
         * one submission now: the report, and the grade the team carries from
         * the hub's Grading tab, which is the only place a grade is entered.
         */
        function openSubmissionModal(index) {
            // Look the submission up by index rather than receiving it serialised
            // through the DOM — keeps student-authored text out of the markup.
            const submission = currentSubmissions[index];
            if (!submission) return;
            currentViewedSubmission = submission;
            fillSubmissionModal(submission);
            const modal = document.getElementById('grading-modal');
            submissionModalOpener = MV.html.opener();
            modal.style.display = 'flex';
            document.addEventListener('keydown', onSubmissionModalKey);
            modal.querySelector('button').focus();
        }

        // The window's words, said again when the language changes.
        function fillSubmissionModal(submission) {
            document.getElementById('grade-team').textContent = submission.teamName || tdT('td.modal.unknown');
            document.getElementById('grade-role').textContent = tdRoleName(submission.role) || '-';
            document.getElementById('grade-scenario').innerHTML = tdStoriesHtml([submission.scenarioId]);
            document.getElementById('grade-time').textContent = tdDateTime(submission.timestamp);
            document.getElementById('grade-wordcount').textContent = submission.wordCount;
            document.getElementById('grade-content').textContent = submission.content || tdT('td.modal.noContent');

            // Say so when the report already carries a grade.
            // textContent keeps the grader's name and grade as plain text.
            const gradeBanner = document.getElementById('grade-team-grade');
            if (submission.teacherGrade) {
                document.getElementById('grade-team-grade-value').textContent = submission.teacherGrade;
                document.getElementById('grade-team-grade-by').textContent =
                    submission.gradedBy ? `${tdT('td.modal.gradedBy')} ${submission.gradedBy}` : '';
                document.getElementById('grade-team-grade-note').textContent =
                    submission.teacherFeedback ? `${tdT('td.modal.feedback')} ${submission.teacherFeedback}` : '';
                gradeBanner.style.display = '';
            } else {
                gradeBanner.style.display = 'none';
            }
        }

        function closeSubmissionModal() {
            document.getElementById('grading-modal').style.display = 'none';
            currentViewedSubmission = null;
            document.removeEventListener('keydown', onSubmissionModalKey);
            const returnTo = submissionModalOpener;
            submissionModalOpener = null;
            if (returnTo && typeof returnTo.focus === 'function' && document.contains(returnTo)) returnTo.focus();
        }

        // The report window by keyboard, as appConfirm does it: Escape closes
        // it, Tab goes round inside it, and closing gives the focus back.
        let submissionModalOpener = null;
        function onSubmissionModalKey(e) {
            if (e.key === 'Escape') { closeSubmissionModal(); return; }
            if (e.key !== 'Tab') return;
            const modal = document.getElementById('grading-modal');
            const buttons = modal.querySelectorAll('button');
            const first = buttons[0];
            const last = buttons[buttons.length - 1];
            const at = document.activeElement;
            let next = null;
            if (!modal.contains(at)) next = first;
            else if (e.shiftKey && at === first) next = last;
            else if (!e.shiftKey && at === last) next = first;
            if (next) { e.preventDefault(); next.focus(); }
        }

        // ==========================================
        // RESEARCH DATA EXPORT (3 Required Tables)
        // ==========================================

        function showResearchExportPanel() {
            if (window.__LA_PUBLIC_DEMO) return;
            // Remove existing panel if any
            const existing = document.getElementById('research-export-panel');
            if (existing) existing.remove();

            const panel = document.createElement('section');
            panel.id = 'research-export-panel';
            panel.tabIndex = -1;
            panel.setAttribute('aria-labelledby', 'research-export-title');
            panel.style.cssText = 'max-width:760px;margin:0 auto 24px;';
            panel.innerHTML = `
                <div style="background:white;border-radius:8px;padding:16px;">
                    <h2 id="research-export-title" style="margin-bottom:8px;font-size:1.3rem;">${tdT('td.research.title')}</h2>
                    <p style="color:#3E4A57;font-size:0.9rem;margin-bottom:24px;">
                        ${tdT('td.research.intro')}
                    </p>
                    ${_remoteWindowFull ? `<p role="status" style="color:#8A4B00;background:#FFF4E5;border:1px solid #F0C58A;border-radius:6px;padding:10px 12px;font-size:0.85rem;margin:-12px 0 20px;">${tdT('td.research.truncated')}</p>` : ''}

                    <div style="margin:0 0 20px;">
                        <label for="research-study" style="display:block;font-weight:600;font-size:0.9rem;margin-bottom:4px;">${tdT('td.research.study.label')}</label>
                        <select id="research-study" aria-describedby="research-study-hint" style="min-width:240px;max-width:100%;padding:6px 8px;border:1px solid #D0D7DE;border-radius:6px;font-size:0.9rem;">
                            <option value="">${tdT('td.research.study.all')}</option>
                        </select>
                        <p id="research-study-hint" style="font-size:0.8rem;color:#3E4A57;margin:4px 0 0;">${tdT('td.research.study.hint')}</p>
                    </div>
                    <p id="research-paper-log" style="font-size:0.8rem;color:#3E4A57;margin:0 0 20px;">${tdT('td.research.paperLog')}</p>

                    <div style="display:flex;flex-direction:column;gap:12px;margin-bottom:24px;">
                        <div style="border:1px solid #D0D7DE;border-radius:6px;padding:16px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;">
                                <div>
                                    <strong>${tdT('td.research.la.name')}</strong>
                                    <div style="font-size:0.8rem;color:#3E4A57;">${tdT('td.research.la.desc')}</div>
                                </div>
                                <div style="display:flex;gap:6px;">
                                    <button class="btn btn-sm btn-outline" data-on-click="exportTableJSON('learning_analytics')">JSON</button>
                                    <button class="btn btn-sm btn-primary" data-on-click="exportTableCSV('learning_analytics')">CSV</button>
                                </div>
                            </div>
                        </div>

                        <div style="border:1px solid #D0D7DE;border-radius:6px;padding:16px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;">
                                <div>
                                    <strong>${tdT('td.research.rashomon.name')}</strong>
                                    <div style="font-size:0.8rem;color:#3E4A57;">${tdT('td.research.rashomon.desc')}</div>
                                </div>
                                <div style="display:flex;gap:6px;">
                                    <button class="btn btn-sm btn-outline" data-on-click="exportTableJSON('rashomon_sharing')">JSON</button>
                                    <button class="btn btn-sm btn-primary" data-on-click="exportTableCSV('rashomon_sharing')">CSV</button>
                                </div>
                            </div>
                        </div>

                        <div style="border:1px solid #D0D7DE;border-radius:6px;padding:16px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;">
                                <div>
                                    <strong>${tdT('td.research.sessionLog.name')}</strong>
                                    <div style="font-size:0.8rem;color:#3E4A57;">${tdT('td.research.sessionLog.desc')}</div>
                                </div>
                                <div style="display:flex;gap:6px;">
                                    <button class="btn btn-sm btn-outline" data-on-click="exportTableJSON('session_log')">JSON</button>
                                    <button class="btn btn-sm btn-primary" data-on-click="exportTableCSV('session_log')">CSV</button>
                                </div>
                            </div>
                        </div>

                        <div style="border:1px solid #D0D7DE;border-radius:6px;padding:16px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;">
                                <div>
                                    <strong>${tdT('td.research.analysis.name')}</strong>
                                    <div style="font-size:0.8rem;color:#3E4A57;">${tdT('td.research.analysis.desc')}</div>
                                </div>
                                <div style="display:flex;gap:6px;">
                                    <button class="btn btn-sm btn-outline" data-on-click="exportAnalysisDataset('json')">JSON</button>
                                    <button class="btn btn-sm btn-primary" data-on-click="exportAnalysisDataset('csv')">CSV</button>
                                </div>
                            </div>
                        </div>

                        <div style="border:1px solid #D0D7DE;border-radius:6px;padding:16px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;">
                                <div>
                                    <strong>${tdT('td.research.manip.name')}</strong>
                                    <div style="font-size:0.8rem;color:#3E4A57;">${tdT('td.research.manip.desc')}</div>
                                </div>
                                <div style="display:flex;gap:6px;">
                                    <button class="btn btn-sm btn-outline" data-on-click="exportManipulationCheckDataset('json')">JSON</button>
                                    <button class="btn btn-sm btn-primary" data-on-click="exportManipulationCheckDataset('csv')">CSV</button>
                                </div>
                            </div>
                        </div>

                        <div style="border:1px solid #D0D7DE;border-radius:6px;padding:16px;" id="research-observer-row">
                            <div style="display:flex;justify-content:space-between;align-items:center;">
                                <div>
                                    <strong>${tdT('td.research.observer.name')}</strong>
                                    <div style="font-size:0.8rem;color:#3E4A57;">${tdT('td.research.observer.desc')}</div>
                                </div>
                                <div style="display:flex;gap:6px;">
                                    <button class="btn btn-sm btn-outline" data-on-click="exportObserverCodingDataset('json')">JSON</button>
                                    <button class="btn btn-sm btn-primary" data-on-click="exportObserverCodingDataset('csv')">CSV</button>
                                </div>
                            </div>
                        </div>

                        <div style="border:1px solid #D0D7DE;border-radius:6px;padding:16px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
                                <div>
                                    <strong>${tdT('td.research.all.name')}</strong>
                                    <div style="font-size:0.8rem;color:#3E4A57;">${tdT('td.research.all.desc')}</div>
                                </div>
                                <div style="display:flex;gap:6px;">
                                    <button class="btn btn-sm btn-primary" id="research-download-all-btn" data-on-click="downloadAllResearchTables()">${tdT('td.research.downloadAll')}</button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div style="display:flex;gap:10px;justify-content:space-between;">
                        <button class="btn btn-outline" data-on-click="closeResearchExportPanel()" style="flex:1;">${tdT('td.btn.cancel')}</button>
                        <button class="btn btn-primary" data-on-click="exportAllTablesJSON()" style="flex:1;">${tdT('td.research.exportAllJson')}</button>
                        <button class="btn btn-primary" data-on-click="exportAllTablesCSV()" style="flex:1;">${tdT('td.research.exportAllCsv')}</button>
                    </div>
                </div>
            `;
            document.querySelector('.dashboard-container').prepend(panel);
            panel.focus();
            panel.scrollIntoView({ block: 'start' });
            // The studies the export can be cut to (analytics/study-windows.js),
            // from researchStages: only the designated admin may read them, so
            // for anyone else the selector stays on All dates. The analysis
            // export reads its scope from here; the panel opens on All dates.
            const SW = window.MARSVET_StudyWindows;
            const ex = window.ResearchAnalyticsExport;
            if (ex) ex.setStudyScope(null);
            if (SW) {
                const db = window.firebase && firebase.apps && firebase.apps.length ? firebase.firestore() : null;
                SW.mayRead().then((ok) => (ok ? SW.load(db) : [])).then((windows) => {
                    const select = document.getElementById('research-study');
                    if (!select) return;
                    SW.fillSelect(select, windows, (w) => tdT(`td.research.study.programme.${w.id}`, w.label || w.id));
                    const scope = () => { if (ex) ex.setStudyScope(SW.scopeOf(select)); };
                    scope();
                    select.addEventListener('change', scope);
                });
            }
            // An administrator's files hold every teacher's paper logs.
            window.FirebaseService?.resolveTeacherScope?.().then((scope) => {
                const note = document.getElementById('research-paper-log');
                if (note && scope && scope.isAdmin) note.textContent = tdT('td.research.paperLogAll');
            }).catch(() => { /* the note stays on this account's classes */ });
        }

        function closeResearchExportPanel() {
            const panel = document.getElementById('research-export-panel');
            if (panel) {
                panel.remove();
                document.getElementById('research-export-button')?.focus();
            }
        }

        // The dashboard's data lives in Firestore (merged into _lastMergedData),
        // not in the browser's localStorage or a live LA instance. Pass it to
        // the exporters as the authoritative source; read the local rows
        // only if the Firestore merge hasn't populated yet.
        // Demo/sample sessions must NEVER reach an export. The Demo button
        // seeds fabricated sessions (ids prefixed demo_, tracked in
        // LA_DEMO_IDS_KEY) into the same localStorage the exporters read;
        // the standings publisher already excludes them, and so do the export entry
        // points: fake students, a fabricated Team Alpha gradebook
        // row and non-canonical condition labels must not land in research CSVs.
        function stripDemoSessions(records) {
            if (!Array.isArray(records)) return records;
            let demoIds = [];
            try { demoIds = JSON.parse(localStorage.getItem(LA_DEMO_IDS_KEY) || '[]'); } catch (_) {}
            return records.filter((r) => {
                const id = (r && r.session && r.session.sessionId) || r?.sessionId || '';
                return String(id).indexOf('demo_') !== 0 && demoIds.indexOf(id) === -1;
            });
        }

        function warnIfWindowFull() {
            if (_remoteWindowFull) mvAlert(tdT('td.research.truncated'));
        }

        function getExportSessions() {
            // Resolve local rows before filtering. An empty array keeps the export empty.
            return stripDemoSessions(_lastMergedData.length ? _lastMergedData : readLocalSessionData());
        }

        function exportTableJSON(tableName) {
            if (!window.DataExport) {
                mvAlert(tdT('td.alert.dataExportMissing'));
                return;
            }
            const dateStr = new Date().toISOString().split('T')[0];
            // Cut to the chosen study (analytics/study-windows.js).
            const SW = window.MARSVET_StudyWindows;
            const sessions = SW ? SW.cutRecords(getExportSessions(), SW.scopeOf(document.getElementById('research-study')).study)
                : getExportSessions();
            let data;
            switch (tableName) {
                case 'learning_analytics':
                    data = window.DataExport.exportLearningAnalytics('json', sessions);
                    break;
                case 'rashomon_sharing':
                    data = window.DataExport.exportRashomonSharing('json', sessions);
                    break;
                case 'session_log':
                    data = window.DataExport.exportSessionLog('json', sessions);
                    break;
                default:
                    return;
            }
            downloadFile(data, `${tableName}_${dateStr}.json`, 'application/json');
            warnIfWindowFull();
        }

        function exportTableCSV(tableName) {
            if (!window.DataExport) {
                mvAlert(tdT('td.alert.dataExportMissing'));
                return;
            }
            const dateStr = new Date().toISOString().split('T')[0];
            // Cut to the chosen study (analytics/study-windows.js).
            const SW = window.MARSVET_StudyWindows;
            const study = SW ? SW.scopeOf(document.getElementById('research-study')).study : null;
            const sessions = SW ? SW.cutRecords(getExportSessions(), study) : getExportSessions();
            let data;
            switch (tableName) {
                case 'learning_analytics':
                    data = window.DataExport.exportLearningAnalytics('csv', sessions);
                    break;
                case 'rashomon_sharing':
                    data = window.DataExport.exportRashomonSharing('csv', sessions);
                    break;
                case 'session_log':
                    data = window.DataExport.exportSessionLog('csv', sessions);
                    break;
                default:
                    return;
            }
            downloadFile(data, `${tableName}_${dateStr}.csv`, 'text/csv');
            // A CSV has no metadata block: the register goes beside it.
            window.MARSVET_downloadDiscontinuityRegister({ files: [`${tableName}_${dateStr}.csv`], delayMs: 500, study });
            warnIfWindowFull();
        }

        function exportAllTablesJSON() {
            if (!window.DataExport) {
                mvAlert(tdT('td.alert.dataExportMissing'));
                return;
            }
            const dateStr = new Date().toISOString().split('T')[0];
            // Cut to the chosen study (analytics/study-windows.js).
            const SW = window.MARSVET_StudyWindows;
            const study = SW ? SW.scopeOf(document.getElementById('research-study')).study : null;
            let bundle = window.DataExport.exportAllTables('json', SW ? SW.cutRecords(getExportSessions(), study) : getExportSessions());
            // Stamped either way, so a file without the key is a pre-flag one.
            try {
                const parsed = JSON.parse(bundle);
                parsed.exportMetadata = Object.assign({}, parsed.exportMetadata, {
                    truncated: !!_remoteWindowFull,
                    sessionWindow: LA_SESSION_WINDOW,
                    eventsPerSessionWindow: LA_EVENTS_WINDOW,
                    // The study the tables are cut to; null for all dates.
                    study
                });
                bundle = JSON.stringify(parsed, null, 2);
            } catch (_) { /* the warning below still says so */ }
            downloadFile(bundle, `marsvet_research_export_${dateStr}.json`, 'application/json');
            closeResearchExportPanel();
            warnIfWindowFull();
        }

        function exportAllTablesCSV() {
            if (!window.DataExport) {
                mvAlert(tdT('td.alert.dataExportMissing'));
                return;
            }
            // Cut to the chosen study (analytics/study-windows.js).
            const SW = window.MARSVET_StudyWindows;
            const study = SW ? SW.scopeOf(document.getElementById('research-study')).study : null;
            window.DataExport.exportAllTables('csv', SW ? SW.cutRecords(getExportSessions(), study) : getExportSessions(), { study });
            closeResearchExportPanel();
            warnIfWindowFull();
        }

        // The analysis-ready pair, from research-analytics-export.js.
        //
        // Unlike the three tables above it reads Firestore directly rather
        // than _lastMergedData: analysis_main joins the questionnaire waves
        // and the paper-arm attendance log, and neither is in the dashboard's
        // session merge. That also means it needs a signed-in teacher — the
        // collections are teacher-gated — so an empty result is reported
        // rather than downloaded as an empty file, which would be
        // indistinguishable from "the study has no participants".
        async function exportAnalysisDataset(format) {
            const ex = window.ResearchAnalyticsExport;
            if (!ex) {
                mvAlert(tdT('td.alert.analysisExportMissing'));
                return;
            }
            const buttons = document.querySelectorAll('#research-export-panel button');
            buttons.forEach((b) => { b.disabled = true; });
            try {
                const dateStr = new Date().toISOString().split('T')[0];
                const ext = format === 'json' ? 'json' : 'csv';
                const mime = format === 'json' ? 'application/json' : 'text/csv';
                const [main, longitudinal, overlap] = await ex.checkedExport(async () => [
                    await ex.exportAnalysisMain({ format }),
                    await ex.exportAnalysisLongitudinal({ format }), await ex.exportStudyOverlap({ format })
                ]);
                // formatExport returns the literal string "No <table> data"
                // for an empty CSV and "[]" for empty JSON, so say so
                // instead of saving either.
                if (typeof main === 'string' &&
                    (main.indexOf('No analysis_main') === 0 || main.trim() === '[]')) {
                    mvAlert(tdT('td.alert.analysisExportEmpty'));
                    return;
                }
                downloadFile(main, `analysis_main_${dateStr}.${ext}`, mime);
                setTimeout(() => downloadFile(
                    longitudinal, `analysis_longitudinal_${dateStr}.${ext}`, mime), 600);
                // The seam companion. The two files above are the flagship
                // analysis datasets and they shipped with no gaps and no
                // discontinuities attached, which by the project's own rule
                // reads as "the dataset has none". C1-DNT matters here in
                // particular: a Do-Not-Track student writes no session or event
                // rows, so their analysis_main row shows low attendance and null
                // LA metrics, which reads as a disengaged student rather than a
                // suppressed telemetry channel. Both formats — the JSON path was
                // just as bare as the CSV one — and always JSON, because a seam
                // block is nested, not tabular. After the empty-guard above, so
                // an empty study still short-circuits.
                if (typeof ex.exportSeams === 'function') {
                    setTimeout(() => downloadFile(
                        ex.exportSeams(), `analysis_seams_${dateStr}.json`, 'application/json'), 1200);
                }
                // The learners seen in two studies (null with fewer than two
                // studies), for the analyst to leave out.
                if (overlap !== null) {
                    setTimeout(() => downloadFile(overlap, `study_overlap_${dateStr}.${ext}`, mime), 1500);
                }
                closeResearchExportPanel();
                if (ex.paperLogsRefused) mvAlert(tdT('td.research.paperLog'));
            } catch (e) {
                console.error('[analysis export] failed:', e);
                reportResearchExportError(e, 'td.alert.analysisExportFailed');
            } finally {
                buttons.forEach((b) => { b.disabled = false; });
            }
        }

        function reportResearchExportError(error, fallback) {
            if (!error?.collections) { mvAlert(tdT(fallback)); return; }
            const why = error.why || {};       // analytics/events-copy.js
            mvAlert([tdT('td.alert.readFailed').replace('{collections}', error.collections),
                why.limit && tdT('td.alert.readLimit'), why.line && tdT('td.alert.readLine'), why.kept && tdT('td.alert.readKept')
            ].filter(Boolean).join('\n\n'));
        }

        // The manipulation check (research-analytics-export.js), one row per
        // team x week: role-exclusive access, cross-role sharing and turn
        // balance beside the T2/T3 condition-check items. Reads Firestore
        // directly, like the analysis pair, so an empty result is reported
        // rather than saved. Its rows carry no seams in either format, so the
        // register of known discontinuities goes beside both.
        async function exportManipulationCheckDataset(format) {
            const ex = window.ResearchAnalyticsExport;
            if (!ex) {
                mvAlert(tdT('td.alert.analysisExportMissing'));
                return;
            }
            const buttons = document.querySelectorAll('#research-export-panel button');
            buttons.forEach((b) => { b.disabled = true; });
            try {
                const dateStr = new Date().toISOString().split('T')[0];
                const ext = format === 'json' ? 'json' : 'csv';
                const mime = format === 'json' ? 'application/json' : 'text/csv';
                const data = await ex.checkedExport(() => ex.exportManipulationCheck({ format }));
                if (typeof data === 'string' &&
                    (data.indexOf('No manipulation_check') === 0 || data.trim() === '[]')) {
                    mvAlert(tdT('td.alert.manipExportEmpty'));
                    return;
                }
                const file = `manipulation_check_${dateStr}.${ext}`;
                downloadFile(data, file, mime);
                window.MARSVET_downloadDiscontinuityRegister({ files: [file], delayMs: 600, study: ex.study });
                closeResearchExportPanel();
            } catch (e) {
                console.error('[manipulation check export] failed:', e);
                reportResearchExportError(e, 'td.alert.researchExportFailed');
            } finally {
                buttons.forEach((b) => { b.disabled = false; });
            }
        }

        // The paper arm's observer-coded process measures, team x station,
        // typed into the hub's Grading pane from the kit's observer coding
        // sheet. Joined to the app-side station rows on team_id x week_number
        // x station_number; data_source = OBSERVER_CODED tells them apart.
        async function exportObserverCodingDataset(format) {
            const ex = window.ResearchAnalyticsExport;
            if (!ex) {
                mvAlert(tdT('td.alert.analysisExportMissing'));
                return;
            }
            const buttons = document.querySelectorAll('#research-export-panel button');
            buttons.forEach((b) => { b.disabled = true; });
            try {
                const dateStr = new Date().toISOString().split('T')[0];
                const ext = format === 'json' ? 'json' : 'csv';
                const mime = format === 'json' ? 'application/json' : 'text/csv';
                const data = await ex.checkedExport(() => ex.exportObserverCodes({ format }));
                if (typeof data === 'string' &&
                    (data.indexOf('No observer_codes') === 0 || data.trim() === '[]')) {
                    mvAlert(tdT('td.alert.observerExportEmpty'));
                    return;
                }
                const file = `observer_codes_${dateStr}.${ext}`;
                downloadFile(data, file, mime);
                window.MARSVET_downloadDiscontinuityRegister({ files: [file], delayMs: 600, study: ex.study });
                closeResearchExportPanel();
            } catch (e) {
                console.error('[observer coding export] failed:', e);
                reportResearchExportError(e, 'td.alert.researchExportFailed');
            } finally {
                buttons.forEach((b) => { b.disabled = false; });
            }
        }

        // Every table of the research export at once — the multi-level
        // hierarchy (schools, teachers, classes, teams), sessions, stations,
        // the survey waves, the paper tables, the manipulation check and the
        // analysis views — through ResearchAnalyticsExport.downloadAllExports,
        // which saves the register of known discontinuities after them.
        async function downloadAllResearchTables() {
            const ex = window.ResearchAnalyticsExport;
            if (!ex) {
                mvAlert(tdT('td.alert.analysisExportMissing'));
                return;
            }
            const buttons = document.querySelectorAll('#research-export-panel button');
            buttons.forEach((b) => { b.disabled = true; });
            try {
                await ex.downloadAllExports({ format: 'csv' });
                closeResearchExportPanel();
                if (ex.paperLogsRefused) mvAlert(tdT('td.research.paperLog'));
            } catch (e) {
                console.error('[research export] download all failed:', e);
                reportResearchExportError(e, 'td.alert.researchExportFailed');
            } finally {
                buttons.forEach((b) => { b.disabled = false; });
            }
        }

        // Load submissions on page load
        document.addEventListener('DOMContentLoaded', () => {
            setTimeout(loadSubmissions, 1000);
        });

        // The live dashboard's "Research export" entry
        // (teacher-dashboard/index.html) links to the page with
        // #research-export: the Research Export panel opens on arrival, so
        // the research exports and the observer-coding export are one click
        // from the live view as well as from the button above.
        function openResearchExportFromHash() {
            if (window.__LA_PUBLIC_DEMO) return;
            if (window.location.hash === '#research-export') showResearchExportPanel();
        }
        document.addEventListener('DOMContentLoaded', openResearchExportFromHash);
        window.addEventListener('hashchange', openResearchExportFromHash);
