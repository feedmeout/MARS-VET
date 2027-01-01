// Part of research-questionnaire.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
    /**
     * Leaving the questionnaire must not leave it on the history stack.
     *
     * The other side of the problem is covered too: student-progress's Back refuses to
     * return here, because a wave locks after submission, so a student who
     * lands back in one meets either a confusing "you have already submitted"
     * card or — on a kiosk where nothing locks — a live form inviting a second
     * response under the same wave.
     *
     * But both exits from the QUESTIONNAIRE pushed. The stack read
     * [progress, questionnaire, progress], so one press of the device Back
     * button put the student straight back in the survey they had just left —
     * the destination was guarded and the doorway was not.
     *
     * replace() drops the questionnaire as we go. The anchor keeps its href as the
     * no-script fallback and returns false so it does not also follow it,
     * the same shape marsvetProgressBack uses on the other page.
     */
    function marsvetLeaveQuestionnaire() {
        location.replace('student-progress.html');
        return false;
    }

    // ── Firebase (same init pattern as paper-survey.html; the
    //    `questionnaires` rule takes schema-checked writes from any
    //    signed-in caller, anonymous included). ──
    let dbReady = false;
    try {
        if (window.IS_FIREBASE_CONFIGURED) {
            MV.fb.ensure({ appCheck: true, onMissingConfig: 'throw' });
            dbReady = true;
            // Sign in now (anonymously, unless the device holds an account),
            // so the user is there by the first save (js/kiosk-auth.js).
            window.MARSVET_ensureKioskAuth && window.MARSVET_ensureKioskAuth();
        }
    } catch (e) { console.warn('[questionnaire] firebase init failed:', e); }
    if (!dbReady) document.getElementById('offline-warn').style.display = 'block';

    // ── Item bank. `code` is the dataset variable name — the doc field is
    //    written under exactly the same name so exports align with the analysis
    //    workbooks column-for-column. Greek wording follows the study's
    //    back-translated administration versions; the English source text
    //    (Botes et al. 2022; Peng & Woodrow 2010; Klepsch et al. 2017) is kept
    //    for the EN toggle. The sflcas_ items are the published S-FLCAS in its
    //    own order (Botes et al. 2022, doi 10.1093/applin/amac018, CC BY 4.0),
    //    with "English" for "FL"; their Greek was translated for this study and
    //    translated back. `reversed` marks the two positive ones: the answer is
    //    stored as given and the export turns it round in the score
    //    (_scoreWave; note SFLCAS-PUBLISHED-ITEMS).
    const SCALES = {
        agree5: {
            n: 5,
            lo: { el: 'Διαφωνώ απόλυτα', en: 'Strongly disagree' },
            hi: { el: 'Συμφωνώ απόλυτα', en: 'Strongly agree' },
            legend: {
                el: '1 = Διαφωνώ απόλυτα · 2 = Διαφωνώ · 3 = Ούτε συμφωνώ ούτε διαφωνώ · 4 = Συμφωνώ · 5 = Συμφωνώ απόλυτα',
                en: '1 = Strongly disagree · 2 = Disagree · 3 = Neither agree nor disagree · 4 = Agree · 5 = Strongly agree'
            }
        },
        willing5: {
            n: 5,
            lo: { el: 'Σίγουρα απρόθυμος/η', en: 'Definitely not willing' },
            hi: { el: 'Σίγουρα πρόθυμος/η', en: 'Definitely willing' },
            legend: {
                el: '1 = Σίγουρα απρόθυμος/η · 2 = Μάλλον απρόθυμος/η · 3 = Ουδέτερος/η · 4 = Μάλλον πρόθυμος/η · 5 = Σίγουρα πρόθυμος/η',
                en: '1 = Definitely not willing · 2 = Probably not willing · 3 = Neutral · 4 = Probably willing · 5 = Definitely willing'
            }
        },
        cl7: {
            n: 7,
            lo: { el: 'Εντελώς λάθος', en: 'Absolutely wrong' },
            hi: { el: 'Απολύτως σωστό', en: 'Absolutely right' },
            legend: {
                el: '1 = Εντελώς λάθος … 7 = Απολύτως σωστό',
                en: '1 = Absolutely wrong … 7 = Absolutely right'
            }
        }
    };

    const SECTIONS = [
        {
            id: 'sflcas', waves: ['T1', 'T2', 'T3'], scale: 'agree5',
            title: { el: 'Μέρος 1 — Πώς νιώθεις στο μάθημα των Αγγλικών', en: 'Part 1 — How you feel in your English class' },
            items: [
                { code: 'sflcas_1', el: 'Ακόμη κι αν είμαι καλά προετοιμασμένος/η για το μάθημα των Αγγλικών, νιώθω άγχος γι’ αυτό.', en: 'Even if I am well prepared for English class, I feel anxious about it.' },
                { code: 'sflcas_2', el: 'Νιώθω πάντα ότι οι άλλοι μαθητές μιλούν Αγγλικά καλύτερα από εμένα.', en: 'I always feel that the other students speak English better than I do.' },
                { code: 'sflcas_3', el: 'Νιώθω την καρδιά μου να χτυπά δυνατά όταν πρόκειται να με σηκώσουν στο μάθημα των Αγγλικών.', en: 'I can feel my heart pounding when I’m going to be called on in English class.' },
                { code: 'sflcas_4', reversed: true, el: 'Δεν ανησυχώ μήπως κάνω λάθη στο μάθημα των Αγγλικών.', en: 'I don’t worry about making mistakes in English class.' },
                { code: 'sflcas_5', reversed: true, el: 'Νιώθω αυτοπεποίθηση όταν μιλάω στο μάθημα των Αγγλικών.', en: 'I feel confident when I speak in English class.' },
                { code: 'sflcas_6', el: 'Αγχώνομαι και μπερδεύομαι όταν μιλάω στο μάθημα των Αγγλικών.', en: 'I get nervous and confused when I am speaking in my English class.' },
                { code: 'sflcas_7', el: 'Με πιάνει πανικός όταν πρέπει να μιλήσω χωρίς προετοιμασία στο μάθημα των Αγγλικών.', en: 'I start to panic when I have to speak without preparation in English class.' },
                { code: 'sflcas_8', el: 'Ντρέπομαι να σηκώσω το χέρι μου για να απαντήσω στο μάθημα των Αγγλικών.', en: 'It embarrasses me to volunteer answers in my English class.' }
            ]
        },
        {
            id: 'wtc', waves: ['T1', 'T2', 'T3'], scale: 'willing5',
            title: { el: 'Μέρος 2 — Πόσο πρόθυμος/η είσαι να επικοινωνήσεις στα Αγγλικά', en: 'Part 2 — How willing you are to communicate in English' },
            stem: { el: 'Σε μια δραστηριότητα στο μάθημα των Αγγλικών, πόσο πρόθυμος/η θα ήσουν να …', en: 'In an English-language class activity, how willing would you be to …' },
            items: [
                { code: 'wtc_meaning_1', el: '… μοιραστείς τις ιδέες και τις απόψεις σου για το θέμα στα Αγγλικά με την ομάδα σου;', en: '… share your ideas and opinions about the topic in English with your group?' },
                { code: 'wtc_meaning_2', el: '… εξηγήσεις το περιεχόμενο μιας δραστηριότητας σε έναν συμμαθητή ή μια συμμαθήτριά σου στα Αγγλικά;', en: '… explain the content of a task to a classmate in English?' },
                { code: 'wtc_meaning_3', el: '… κάνεις μια ερώτηση κατανόησης στα Αγγλικά όταν δεν καταλαβαίνεις τι είπε κάποιος;', en: '… ask a comprehension question in English when you do not understand what someone said?' },
                { code: 'wtc_meaning_4', el: '… περιγράψεις πληροφορίες από ένα κείμενο ή μια δραστηριότητα στην ομάδα σου στα Αγγλικά;', en: '… describe information from a text or task to your group in English?' },
                { code: 'wtc_meaning_5', el: '… συζητήσεις το περιεχόμενο μιας δραστηριότητας με την ομάδα σου στα Αγγλικά;', en: '… discuss the content of a task with your group in English?' },
                { code: 'wtc_form_1', el: '… δοκιμάσεις να χρησιμοποιήσεις μια καινούργια λέξη ή έκφραση στα Αγγλικά, ακόμη κι αν δεν είσαι σίγουρος/η ότι είναι σωστή;', en: '… try to use a new word or expression in English even if you are not sure it is correct?' },
                { code: 'wtc_form_2', el: '… διορθώσεις μόνος/η σου ένα λάθος στα Αγγλικά όταν καταλάβεις ότι το έκανες;', en: '… self-correct an error in English when you notice you have made one?' },
                { code: 'wtc_form_3', el: '… ρωτήσεις έναν συμμαθητή ή τον καθηγητή για τη σωστή λέξη στα Αγγλικά όταν δεν μπορείς να τη βρεις;', en: '… ask a classmate or the teacher for the correct word in English when you cannot find it?' },
                { code: 'wtc_form_4', el: '… διορθώσεις μια παρεξήγηση στα Αγγλικά λέγοντας ξανά με άλλα λόγια αυτό που είπες;', en: '… repair a misunderstanding in English by rephrasing what you said?' },
                { code: 'wtc_form_5', el: '… προσέχεις τη γραμματική αυτών που λες στα Αγγλικά την ώρα που μιλάς;', en: '… pay attention to the grammar of what you say in English while you are speaking?' }
            ]
        },
        {
            id: 'cl', waves: ['T2'], scale: 'cl7',
            title: { el: 'Μέρος 3 — Πώς σου φάνηκαν οι δραστηριότητες', en: 'Part 3 — How the learning sessions felt' },
            stem: { el: 'Σκέψου τις μαθησιακές δραστηριότητες που μόλις ολοκλήρωσες (AR ή έντυπες).', en: 'Think about the AR / paper learning sessions you have just completed.' },
            items: [
                { code: 'icl_1', el: 'Σε αυτή τη μαθησιακή δραστηριότητα, έπρεπε να κρατάω πολλά πράγματα στο μυαλό μου ταυτόχρονα.', en: 'For this learning task, many things needed to be kept in mind simultaneously.' },
                { code: 'icl_2', el: 'Αυτή η μαθησιακή δραστηριότητα ήταν πολύ σύνθετη.', en: 'This learning task was very complex.' },
                { code: 'ecl_1', el: 'Κατά τη διάρκεια αυτής της δραστηριότητας, ήταν δύσκολο να αναγνωρίσω και να συνδέσω τις κρίσιμες πληροφορίες.', en: 'During this task, it was difficult to recognise and link the crucial information.' },
                { code: 'ecl_2', el: 'Κατά τη διάρκεια αυτής της δραστηριότητας, ήταν δύσκολο να αναγνωρίσω τις πιο σημαντικές πληροφορίες.', en: 'During this task, it was difficult to recognise the most important information.' },
                { code: 'ecl_3', el: 'Ο σχεδιασμός αυτής της δραστηριότητας ήταν πολύ ασαφής, πράγμα που έκανε δύσκολη την παρακολούθησή της.', en: 'The design of this task was very unclear, which made it hard to follow.' },
                { code: 'gcl_1', el: 'Κατά τη διάρκεια αυτής της δραστηριότητας, προσπάθησα να κατανοήσω το συνολικό περιεχόμενο, όχι μόνο τις λεπτομέρειες.', en: 'During this task, I worked to understand the overall content, not only the details.' },
                { code: 'gcl_2', el: 'Κατέβαλα προσπάθεια να σκεφτώ πώς οι πληροφορίες συνδέονται μεταξύ τους.', en: 'I made an effort to think about how the information fits together.' }
            ]
        },
        {
            id: 'checks', waves: ['T2', 'T3'], scale: 'agree5',
            title: { el: 'Μέρος 4 — Η ομάδα σου στις δραστηριότητες', en: 'Part 4 — Your team in the sessions' },
            items: [
                { code: 'manip_asymmetry', el: 'Κάθε μέλος της ομάδας μου είχε διαφορετικές πληροφορίες που δεν είχαν οι υπόλοιποι.', en: 'Each member of my team had different information that the others did not have.' },
                { code: 'manip_sharing', el: 'Για να ολοκληρώσουμε τη δραστηριότητα, έπρεπε να μοιραστούμε αυτά που ήξερε ο καθένας μας.', en: 'To complete the task, my teammates and I had to share what each of us knew.' },
                { code: 'manip_role_clarity', el: 'Ήξερα ακριβώς ποιος ήταν ο ρόλος μου στην ομάδα και τι έπρεπε να κάνω.', en: 'I knew exactly what my role was in the team and what I was supposed to do.' }
            ]
        }
    ];

    // Demographics (T1 only) — codes match the students sheet.
    const DEMOGRAPHICS = {
        title: { el: 'Λίγα λόγια για εσένα', en: 'A few things about you' },
        fields: [
            { code: 'age', type: 'number', min: 10, max: 99,
              label: { el: 'Ηλικία', en: 'Age' } },
            { code: 'gender', type: 'select',
              label: { el: 'Φύλο', en: 'Gender' },
              options: [
                  { v: 'male', el: 'Αγόρι', en: 'Male' },
                  { v: 'female', el: 'Κορίτσι', en: 'Female' },
                  { v: 'other', el: 'Άλλο', en: 'Other' },
                  { v: 'no_answer', el: 'Προτιμώ να μην απαντήσω', en: 'Prefer not to say' }
              ] },
            { code: 'l1', type: 'select',
              label: { el: 'Μητρική γλώσσα', en: 'First language' },
              options: [
                  { v: 'greek', el: 'Ελληνικά', en: 'Greek' },
                  { v: 'other', el: 'Άλλη γλώσσα', en: 'Other language' }
              ] },
            { code: 'years_english', type: 'number', min: 0, max: 20,
              label: { el: 'Πόσα χρόνια μαθαίνεις Αγγλικά;', en: 'How many years have you been learning English?' } },
            { code: 'prior_ar_experience', type: 'select',
              label: { el: 'Έχεις ξαναχρησιμοποιήσει εφαρμογές επαυξημένης πραγματικότητας (AR);', en: 'Have you used augmented-reality (AR) apps before?' },
              options: [ { v: 1, el: 'Ναι', en: 'Yes' }, { v: 0, el: 'Όχι', en: 'No' } ] },
            { code: 'prior_vr_experience', type: 'select',
              label: { el: 'Έχεις ξαναχρησιμοποιήσει εικονική πραγματικότητα (VR);', en: 'Have you used virtual reality (VR) before?' },
              options: [ { v: 1, el: 'Ναι', en: 'Yes' }, { v: 0, el: 'Όχι', en: 'No' } ] }
        ]
    };

    let lang = localStorage.getItem('marsvet_language') || 'el';
    if (lang !== 'el' && lang !== 'en') lang = 'el';

    // Page-local i18nT shim for js/offline-manager.js (same approach as
    // scene-viewer.html): the questionnaire loads neither login-i18n.js nor app.js,
    // so without it the offline banner, reconnect toast and update prompt
    // rendered English inside Greek questionnaire sessions. Resolved at
    // call time so an EN/EL toggle mid-session is honored.
    // Strings verbatim from js/login-i18n.js so the two surfaces agree.
    const OFFLINE_I18N = {
        'offline.banner': { en: "You're offline. Changes will sync when connection is restored.",
                            el: 'Είσαι εκτός σύνδεσης. Οι αλλαγές θα συγχρονιστούν όταν επανέλθει η σύνδεση.' },
        'offline.reconnected': { en: 'Back online! Your work is being synced.',
                                 el: 'Επανασύνδεση! Η εργασία σου συγχρονίζεται.' },
        'update.applied': { en: 'Updated in the background. Reload to finish.',
                            el: 'Ενημερώθηκε στο παρασκήνιο. Κάνε επαναφόρτωση για να ολοκληρωθεί.' },
        'update.reload': { en: 'Reload', el: 'Επαναφόρτωση' },
        'update.dismiss': { en: 'Not now', el: 'Όχι τώρα' }
    };
    window.i18nT = function (key, fallback) {
        return MV.i18n.makeT(OFFLINE_I18N, { lang: () => lang, missing: 'falsy' })(key, fallback);
    };

    // ── Automatic identity. A student who has signed into the platform on
    //    the same browser (AR arm, or a paper-arm student who logged in and hit
    //    the paper notice) already carries the device-wide research
    //    pseudonym — the SAME code that keys their learning-analytics and
    //    progress data. When present, the manual name/class fields are
    //    hidden and every wave links automatically; typing is only needed
    //    on a shared kiosk device with no login.
    const STORED_ID = (() => {
        try {
            const v = localStorage.getItem('marsvet-participant-id') ||
                      localStorage.getItem('marsvet-student-id') || '';
            return /^S\d{3}(-[a-z0-9]{4,})?$/.test(v) ? v : '';
        } catch (e) { return ''; }
    })();
    //    The code says who used the app on the device, not who answers now. On
    //    the device of a teacher signed in to the hub it is a left-over: used
    //    there, it put a whole class under one student. So that device asks
    //    for the class and the name, and init() gives the code back only to
    //    its own student, if it is they who are signed in.
    //    In the demo one visitor is the teacher and the student at once.
    function hubTeacher() {
        try {
            if (sessionStorage.getItem('marsvet-demo-mode') === '1') return '';
            return localStorage.getItem('marsvet-classes-owner-uid') || '';
        } catch (e) { return ''; }
    }
    let AUTO_ID = hubTeacher() ? '' : STORED_ID;
    function codeIsTheirs(user) {
        try {
            return !!user && !user.isAnonymous && user.uid !== hubTeacher() &&
                user.uid === localStorage.getItem('marsvet-owner-uid');
        } catch (e) { return false; }
    }

    // ── The answer's owning teacher. Records are isolated per teacher:
    // firestore.rules lets only the
    //    teacher named in `teacherUid`, or an admin, read a response, and an
    //    answer with no owner is admin-only.
    //
    //    A signed-in student's owner is the one the app already attributes
    //    their research data to: the class-session link session-join.js
    //    writes (`marsvet-active-class-session.teacherUid`, copied from the
    //    live classSessions doc, whose teacherId the rules pin to the teacher
    //    who created it). la-module.js and firebase-service.js stamp the same
    //    value on every session and event, so the student's questionnaire
    //    reaches the same teacher as their sessions. Nothing else is
    //    consulted for them: a staff device's hub sign-in is not evidence of
    //    a student's class.
    //
    //    At the kiosk (no sign-in) the person running the device is the
    //    teacher signed into the hub on it, so the hub's owner marker for the
    //    device's classes (`marsvet-classes-owner-uid`, written at hub sign-in,
    //    removed at hub log-out) comes first, then the class-session link.
    //    The same order as components/paper-micro-survey.js.
    function owningTeacherUid(kiosk) {
        const uid = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 128 &&
            v !== 'unknown' && v !== 'teacher') ? v : null;
        let link = null;
        try {
            const j = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
            link = uid(j && j.teacherUid);
        } catch (e) { link = null; }
        if (!kiosk) return link;
        let hub = null;
        try { hub = uid(localStorage.getItem('marsvet-classes-owner-uid')); } catch (e) { hub = null; }
        return hub || link;
    }

    // ── Where a kiosk answer goes, said on the page: 'hub', 'link', or null
    //    when it would have no owner. An answer with no owner is admin-only
    //    and joins no teacher's class, so the kiosk does not send one
    //    (submitQuestionnaire). The note follows the hub in another tab,
    //    which writes the owner marker on sign-in and removes it on log-out.
    function kioskOwnerSource() {
        const owner = owningTeacherUid(true);
        if (!owner) return null;
        let hub = null;
        try { hub = localStorage.getItem('marsvet-classes-owner-uid'); } catch (e) { hub = null; }
        return hub === owner ? 'hub' : 'link';
    }
    function showOwner() {
        const src = AUTO_ID ? 'auto' : kioskOwnerSource();
        ['hub', 'link', 'none'].forEach((k) => {
            const el = document.getElementById('owner-' + k);
            if (el) el.style.display = (!AUTO_ID && (src || 'none') === k) ? 'block' : 'none';
        });
        return src;
    }

    // ── The class. Half of a paper student's code, and typed in as many ways
    //    as there are hands. At the teacher's device it is chosen from their
    //    paper classes (js/paper-classes.js). A paper student who signed in on
    //    their own phone has a class already, the one of the team their teacher
    //    put them in, and that name goes into paperStudentId and not what they
    //    would type: the code of their station surveys was made from it. It
    //    takes one read, of the teacher's class list, which holds no student.
    //    With no connection, or no team on the phone, the class is typed.
    function paintClassField(name) {
        if (name) {
            const box = document.getElementById('class-name');
            box.value = name;
            box.readOnly = true;
        } else if (!AUTO_ID && window.MARSVET_PaperClasses) {
            window.MARSVET_PaperClasses.field();
        }
        const field = document.getElementById('class-name');
        const known = field.tagName === 'SELECT' || field.readOnly === true;
        document.getElementById('hint-class-typed').hidden = known;
        document.getElementById('hint-class-known').hidden = !known;
    }
    function accountTeam() {
        try {
            const arm = JSON.parse(localStorage.getItem('marsvet-condition') || 'null') || {};
            const joined = JSON.parse(localStorage.getItem('marsvet-team') || 'null') || {};
            const held = JSON.parse(localStorage.getItem('marsvet_teams') || 'null') || {};
            return (held.teams || []).find((t) => t && t.id && t.id === (arm.teamId || joined.teamId)) || {};
        } catch (e) { return {}; }
    }
    async function accountClassName() {
        try {
            const team = accountTeam();
            if (!dbReady || !team.classId || !team.createdBy) return '';
            const list = await withTimeout(
                firebase.firestore().collection('teacherClasses').doc(team.createdBy).get(), SAVE_TIMEOUT_MS);
            const own = ((list.exists && list.data().classes) || [])
                .filter((c) => c && c.name && c.specId === team.classId);
            return own.length === 1 ? String(own[0].name) : '';
        } catch (e) { return ''; }
    }

    function currentWave() { return document.getElementById('timepoint').value; }

    // ── One-time lock (signed-in students only). Each wave is answered
    //    ONCE; without the lock, the post-submit reset invited the same student
    //    to answer again. Kiosk mode (no login) must NOT lock — many
    //    students share that device.
    const DONE_KEY = 'marsvet_questionnaire_done';
    function doneMap() {
        try { return JSON.parse(localStorage.getItem(DONE_KEY) || '{}') || {}; }
        catch (e) { return {}; }
    }
    function markDone(wave, when) {
        try {
            const m = doneMap();
            m[wave] = when || new Date().toISOString();
            localStorage.setItem(DONE_KEY, JSON.stringify(m));
        } catch (e) { /* storage unavailable */ }
    }
    function waveLocked() { return !!(AUTO_ID && doneMap()[currentWave()]); }

    // ── Sent already, on another phone or before signing out. The lock is on
    //    the device alone and goes with the sign-out, so a student who signed
    //    in again filled the whole wave in once more, and was refused at
    //    Submit or, with another owner in the id, counted twice. The server is
    //    asked when the wave opens, once, with the write saveDoc() confirms an
    //    answer with: an existing answer takes its own id again, anything else
    //    is refused, and no answer is read. The owner in the id is the class
    //    session's teacher, or none before one is joined; the team's teacher
    //    stands in for a session that the phone no longer holds.
    const askedWaves = {};
    async function askWhetherSent() {
        const wave = currentWave();
        if (!AUTO_ID || !dbReady || askedWaves[wave] || waveLocked() || consentWithdrawn() || navigator.onLine === false) return;
        askedWaves[wave] = true;
        if (window.MARSVET_ensureKioskAuth) await window.MARSVET_ensureKioskAuth();
        const owners = new Set([owningTeacherUid(false), accountTeam().createdBy, 'none'].filter(Boolean));
        const sent = await Promise.all([...owners].map((owner) => {
            const doc = { id: 'q_' + wave + '_' + owner + '_' + AUTO_ID };
            const ref = firebase.firestore().collection('questionnaires').doc(doc.id);
            return withTimeout(ref.update(doc), SAVE_TIMEOUT_MS).then(() => true, () => false);
        }));
        if (!sent.includes(true)) return;
        markDone(wave, 'sent');   // when is not known: the profile shows the tick without a date
        if (currentWave() !== wave || doneShowing) return;
        clearAnswers();
        renderForm();
    }

    /**
     * True when the visible form has nothing in it yet. Used to decide
     * whether a background queue flush may re-render; see flushQueue().
     */
    function formUntouched() {
        const host = document.getElementById('form-host');
        if (!host) return true;
        if (host.querySelector('input[type="radio"]:checked')) return false;
        // Radios are excluded here, and leaving them in made the
        // function unable to return true at all. A Likert radio carries
        // value="1".."5" from the moment it is rendered, whether or not the
        // student has touched it, so `.some(el => el.value)` was satisfied by
        // the blank form itself. The line above is the only correct test for a
        // radio group, and it has already run.
        //
        // The consequence was not cosmetic: formUntouched() is the guard flushQueue()
        // uses to decide whether a wave that just landed may re-render the
        // page. Permanently false meant the "you have already completed the
        // wave" lock never appeared, so a student whose queued response
        // flushed in the background was re-offered a form they had finished.
        return !Array.from(host.querySelectorAll('input:not([type="radio"]), select, textarea'))
            .some((el) => el.value);
    }

    // ── A re-render must not eat the student's answers ────────────
    //
    // renderForm() replaces #form-host wholesale, and three things call it:
    // the wave dropdown, the EN/EL toggle and the next-student reset. The
    // first two must not throw away every answer given so far, with no
    // warning and no way back — one mis-tap on a control labelled "set by
    // your teacher" cost a 30-item instrument. flushQueue() guards
    // itself with formUntouched(); the two the student can
    // actually reach guard themselves by stashing the answers.
    //
    // Answers are STASHED rather than confirmed-before-discarded, because
    // nothing here needs discarding: the item code, the wording and the
    // scale are identical across waves, so an answer to `sflcas_3` is the
    // same answer whichever wave is selected. What gets SUBMITTED is still
    // decided by the wave in collect(), which is untouched.
    const answerStash = Object.create(null);
    // The done card owns the screen once it is up, and renderForm()
    // must not put a greyed-out submit button back over it when the language
    // toggle re-renders. It cannot ask the DOM: #done-card is hidden at rest
    // by its CLASS, so an inline-style check reads "not none" on a fresh load
    // and would stop the submit card ever appearing. resetForNextStudent() is
    // the one way back, and it clears the flag.
    let doneShowing = false;

    /**
     * Read the rendered controls back into the stash.
     *
     * Only controls that are CURRENTLY RENDERED are touched. A wave change
     * unmounts whole sections, and reading "not in the DOM" as "cleared"
     * would delete exactly the answers the stash exists to preserve. A control
     * that IS rendered and empty is a real clear, and does delete.
     */
    function stashAnswers() {
        document.querySelectorAll('#form-host fieldset[data-code]').forEach((fs) => {
            const code = fs.getAttribute('data-code');
            const picked = fs.querySelector('input[type="radio"]:checked');
            if (picked) answerStash[code] = picked.value;
            else delete answerStash[code];
        });
        DEMOGRAPHICS.fields.forEach((f) => {
            const el = document.getElementById('f-' + f.code);
            if (!el) return;
            if (el.value === '') delete answerStash['f-' + f.code];
            else answerStash['f-' + f.code] = el.value;
        });
    }

    /**
     * Persist the stash across a refresh/back navigation. A student 27
     * items into a 28-item wave who hit pull-to-refresh, the '← Back' link
     * or the browser back gesture lost every answer silently: the stash was
     * memory-only and the offline queue holds only SUBMITTED docs.
     * sessionStorage, NOT localStorage: the devices are shared kiosks, and
     * a localStorage draft opened the next day would pre-fill another
     * student's half-answers. sessionStorage survives refresh and same-tab
     * back/forward but dies with the tab — exactly the survivability the
     * loss paths need and no more.
     */
    const DRAFT_KEY = 'marsvet_questionnaire_draft';

    /**
     * WHOSE draft is in sessionStorage?
     *
     * The reasoning above ("dies with the tab — exactly the survivability the
     * loss paths need and no more") assumes one student per tab, which is the
     * opposite of the kiosk the questionnaire is built for. A student who abandons a
     * part-filled questionnaire — called back to their group, or just handing
     * the tablet on — left their answers in the tab, and the next student's
     * submission carried them.
     *
     * The signed-in path is worse than the kiosk one: the logout sweep walks
     * localStorage while the draft is in sessionStorage, so B signs in, the
     * form silently pre-fills with A's answers, and B's own AUTO_ID goes on
     * the row. B types nothing and sees no name box — there is no cue at all
     * that the answers are not theirs.
     *
     * So stamp the draft with who was answering. AUTO_ID for a signed-in
     * device, else the typed name+class, else the empty string for a kiosk
     * student who has not identified themselves yet — and refuse to restore a
     * draft whose owner is not the one at the keyboard now.
     *
     * Name AND class, as their research code reads them: the class alone may
     * be chosen already, for everybody, and capitals or accents make nobody
     * another student.
     */
    function draftOwner() {
        if (AUTO_ID) return 'id:' + AUTO_ID;
        const n = ((document.getElementById('student-name') || {}).value || '').trim();
        const c = ((document.getElementById('class-name') || {}).value || '').trim();
        const ids = typeof window !== 'undefined' && window.PseudonymisedIds;
        const both = !n || !c ? '|' : (ids ? ids.freeTextIdentityKey(c, n) : (n + '|' + c).toLowerCase());
        return both === '|' ? '' : 'free:' + both;
    }

    /**
     * The drafts of the other students who left one in the tab, by owner. They
     * wait there until the same student answers again, and are offered to
     * nobody else: the app student whose code was left on a teacher's device,
     * or a classmate called away from the kiosk.
     */
    function keptDrafts() {
        try { return (JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null') || {}).kept || {}; }
        catch (e) { return {}; }
    }

    function saveDraft() {
        try {
            const kept = keptDrafts();
            delete kept[draftOwner()];
            sessionStorage.setItem(DRAFT_KEY,
                JSON.stringify({ wave: currentWave(), owner: draftOwner(), a: answerStash,
                    ...(Object.keys(kept).length ? { kept } : {}) }));
        } catch (e) { /* storage unavailable — drafts are best-effort */ }
    }

    /** The abandon path the kiosk never had. The kept drafts stay. */
    function clearDraft() {
        try {
            const kept = keptDrafts();
            if (Object.keys(kept).length) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ kept }));
            else sessionStorage.removeItem(DRAFT_KEY);
        } catch (e) { /* ignore */ }
    }

    /** The current draft joins the kept ones, under the student who gave it. */
    function keepDraft() {
        try {
            const left = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
            if (!left || !left.owner || !left.a || !Object.keys(left.a).length) return clearDraft();
            sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ kept:
                { ...left.kept, [left.owner]: { wave: left.wave, a: left.a } } }));
        } catch (e) { /* as in saveDraft */ }
    }

    /** The answers of `owner`'s kept draft of the wave go in the form, where nothing is answered yet. */
    function takeUpDraft(owner) {
        const own = owner ? keptDrafts()[owner] : null;
        if (!own || own.wave !== currentWave()) return false;
        stashAnswers();
        Object.keys(own.a).forEach((k) => { if (!(k in answerStash)) answerStash[k] = own.a[k]; });
        // Emptied first, as in offerDraft: renderForm() reads the controls back.
        document.getElementById('form-host').innerHTML = '';
        return true;
    }

    /**
     * Another class or name at the kiosk is another student. The answers on
     * the page were given under the name before: they leave the page and wait
     * for their own student, and are not sent under the new code. Whoever only
     * put a slip in their name right is offered them back.
     */
    let sitting = '';
    function studentChanged() {
        const now = draftOwner(), before = sitting;
        if (AUTO_ID || now === before) return;
        sitting = now;
        const answered = before && !formUntouched();
        if (before) {
            hideDraftOffer();   // but not for a first name: they may be about to say yes
            refusalSaid = '';
            keepDraft();
            document.getElementById('form-host').innerHTML = '';
            Object.keys(answerStash).forEach((k) => delete answerStash[k]);
        }
        const back = takeUpDraft(now);
        renderForm();
        if (Object.keys(answerStash).length) saveDraft();
        if (answered && now && !back) {
            offerDraft(() => {
                takeUpDraft(before);
                const kept = keptDrafts();
                delete kept[before];
                try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ kept })); } catch (e) { /* as in saveDraft */ }
            });
        }
        paintRefusal();
    }

    /**
     * Offer an unclaimed draft instead of adopting or binning it.
     *
     * Deliberately says nothing about WHO left the answers: naming the
     * previous student to the next one would be its own leak on a shared
     * kiosk. "Unfinished answers on the device" is all the next student
     * needs, and all they are entitled to.
     */
    function offerDraft(adopt) {
        const wave = currentWave();
        const bar = document.getElementById('draft-resume');
        const txt = document.getElementById('draft-resume-text');
        const yes = document.getElementById('draft-resume-yes');
        const no = document.getElementById('draft-resume-no');
        if (!bar || !txt || !yes || !no) return;
        txt.textContent = lang === 'el'
            ? 'Υπάρχουν μισοσυμπληρωμένες απαντήσεις σε αυτή τη συσκευή. Είναι δικές σου;'
            : 'There are unfinished answers on the device. Are they yours?';
        yes.textContent = lang === 'el' ? 'Ναι, συνέχισε' : 'Yes, continue them';
        no.textContent = lang === 'el' ? 'Όχι, ξεκίνα από την αρχή' : 'No, start fresh';
        bar.style.display = '';
        yes.onclick = () => {
            if (wave !== currentWave()) return hideDraftOffer();
            adopt();
            bar.style.display = 'none';
            // The host is emptied FIRST, for the same reason
            // clearAnswers() does it: renderForm() re-stashes from the live
            // controls on its way in, and the controls on screen at the
            // moment of the tap are the EMPTY ones the student has been looking at
            // since load. Left in place, stashAnswers() deletes item by item
            // exactly the answers adopt() has just merged in — and the
            // saveDraft() below then persists the emptied stash, taking the
            // recoverable copy with it. MEASURED without the guard: a five-item
            // draft came back as zero checked radios and a stored {"a":{}}.
            //
            // The init-time auto-adopt (same student, no bar) is unaffected:
            // it runs before the first render, when #form-host is still the
            // empty div in the markup.
            const host = document.getElementById('form-host');
            if (host) host.innerHTML = '';
            renderForm();
            saveDraft();          // re-stamp with whoever is answering NOW
        };
        no.onclick = () => {
            clearDraft();
            for (const k of Object.keys(answerStash)) delete answerStash[k];
            bar.style.display = 'none';
            renderForm();
        };
    }

    /** Put them back into the freshly rendered controls. */
    function restoreAnswers() {
        document.querySelectorAll('#form-host fieldset[data-code]').forEach((fs) => {
            const v = answerStash[fs.getAttribute('data-code')];
            if (v == null) return;
            const input = Array.from(fs.querySelectorAll('input[type="radio"]'))
                .find((r) => r.value === String(v));
            if (input) input.checked = true;
        });
        DEMOGRAPHICS.fields.forEach((f) => {
            const el = document.getElementById('f-' + f.code);
            const v = answerStash['f-' + f.code];
            if (!el || v == null) return;
            // A <select> silently ignores a value it has no option for, which
            // would leave the placeholder showing while the stash claimed an
            // answer — and collect() would then read '' and call it missing
            // on a question the student had answered.
            if (el.tagName === 'SELECT'
                && !Array.from(el.options).some((o) => o.value === String(v) && !o.disabled)) return;
            el.value = v;
        });
    }

    /**
     * Take the hand-over offer off the screen.
     *
     * offerDraft() put the bar up and NOTHING ever took it down again: not the
     * student starting to answer, not showDoneCard(), not
     * resetForNextStudent() — which additionally scrolls to the top and so
     * parks the next student directly in front of it. Its yes handler closes
     * over the `draft` object read once at load, and the first answer anyone
     * gives overwrites the stored draft, so the bar went on offering a
     * snapshot that existed nowhere else.
     *
     * The failure that made the fix urgent: student B ignores the bar, answers
     * fifteen items, then taps "Yes, continue them" — and the question it asks
     * ("There are unfinished answers on the device. Are they yours?") is by
     * then literally true of B's own work. adopt() merges A's values over B's
     * on every shared item code, re-stamps the draft as B's, and B submits
     * A's anxiety and WTC answers under B's research code with their own
     * destroyed. The same button stayed live after a submit and after "Next
     * student", so a third student could adopt A's answers too.
     */
    function hideDraftOffer() {
        const bar = document.getElementById('draft-resume');
        if (bar) bar.style.display = 'none';
    }

    /**
     * Empty the stash. The stash deliberately outlives a re-render, so
     * the only places allowed to drop it are the two where the answers stop
     * being the current student's attempt: the kiosk hand-over, and a
     * response that has been submitted or queued.
     *
     * The host is emptied FIRST. renderForm() re-stashes from the live
     * controls on its way in, so leaving the previous student's answers in
     * the DOM would put them straight back — and a second student inheriting
     * a first student's Likert row is worse than the missing row.
     */
    function clearAnswers() {
        // The device has changed hands or a response has been filed — whatever
        // the bar was offering stopped being on the table either way.
        hideDraftOffer();
        const host = document.getElementById('form-host');
        if (host) host.innerHTML = '';
        Object.keys(answerStash).forEach((k) => delete answerStash[k]);
        // The draft stops being current at exactly the moments clearAnswers() runs
        // (submitted/queued, or kiosk hand-over) — drop the persisted copy
        // so the next student can never inherit it.
        clearDraft();
    }

    /**
     * Escape a value that is going into an HTML ATTRIBUTE.
     *
     * The scale endpoints are authored constants in the page, not user
     * input, so nothing here is a live injection risk today. But they are
     * translated prose, and the moment one of them contains an apostrophe or
     * a quotation mark — Greek uses « » but English endpoints do get written
     * as "don't agree" — an unescaped aria-label would truncate the
     * attribute and silently take the accessible name with it. That failure
     * would be invisible to everyone who is not using a screen reader, which
     * is exactly the audience the row exists for.
     */
    function attr(s) {
        return MV.html.escape(s);
    }

    // ── Render ──────────────────────────────────────────────────────────
    function renderForm() {
        const host = document.getElementById('form-host');
        const wave = currentWave();
        const submitCard = document.getElementById('submit-btn').parentElement;
        // Before anything replaces the host, including the locked card
        // below, which is just as destructive as a full re-render.
        stashAnswers();
        if (waveLocked()) {
            host.innerHTML = '<div class="card" style="text-align:center; padding:28px 20px;">'
                + '<div style="font-size:1.6rem; color:#1F7A4D; margin-bottom:8px;">✓</div>'
                + '<div style="font-weight:600;">'
                + (lang === 'el'
                    ? 'Έχεις ήδη υποβάλει αυτό το ερωτηματολόγιο (' + wave + ').'
                    : 'You have already submitted the questionnaire (' + wave + ').')
                + '</div></div>';
            submitCard.style.display = 'none';
            return;
        }
        submitCard.style.display = doneShowing ? 'none' : '';
        let html = '';

        if (wave === 'T1') {
            html += '<div class="card"><h2>' + DEMOGRAPHICS.title[lang] + '</h2>';
            DEMOGRAPHICS.fields.forEach((f) => {
                // The label named nothing. Both branches below give the
                // control id 'f-<code>', so one `for` covers them.
                html += '<div class="item" data-code="' + f.code + '">'
                    + '<label for="f-' + f.code + '">' + f.label[lang] + '</label>';
                if (f.type === 'number') {
                    html += '<input type="number" id="f-' + f.code + '" min="' + f.min + '" max="' + f.max + '" inputmode="numeric">';
                } else {
                    html += '<select id="f-' + f.code + '"><option value="" selected disabled>' +
                        (lang === 'el' ? '— διάλεξε —' : '— choose —') + '</option>' +
                        f.options.map(o => '<option value="' + o.v + '">' + o[lang] + '</option>').join('') +
                        '</select>';
                }
                html += '</div>';
            });
            html += '</div>';
        }

        // A Likert item is a RADIOGROUP, not three unrelated blocks (a <div>
        // holding the question, a row of <label>s with only a bare number, and
        // a second <div> holding the words that give those numbers meaning).
        // Split like that, a screen-reader student would hear "radio button, 1"
        // … "radio button, 5" with no idea which question they belonged to or
        // which end meant "strongly disagree" — on the instrument the study's
        // psychometrics come from.
        //
        // fieldset/legend is what ties them together: the legend becomes the
        // group's accessible name, so every option is announced under its own
        // question. The endpoint meanings go onto the two radios that carry
        // them, and the section's scale key + stem are attached as the
        // group's description.
        SECTIONS.forEach((sec, secIdx) => {
            if (sec.waves.indexOf(wave) === -1) return;
            const scale = SCALES[sec.scale];
            const legendId = 'scale-key-' + secIdx;
            const stemId = 'scale-stem-' + secIdx;
            // What each question is DESCRIBED by: the section stem (when
            // there is one) and the scale key. Both were previously visible
            // text that no control pointed at.
            const describedBy = (sec.stem ? stemId + ' ' : '') + legendId;
            html += '<div class="card"><h2>' + sec.title[lang] + '</h2>';
            if (sec.stem) html += '<div class="stem" id="' + stemId + '">' + sec.stem[lang] + '</div>';
            html += '<div class="legend" id="' + legendId + '">' + scale.legend[lang] + '</div>';
            sec.items.forEach((it) => {
                html += '<fieldset class="item" data-code="' + it.code + '"'
                    + ' aria-describedby="' + describedBy + '">';
                html += '<legend class="item-text">' + it[lang] + '</legend>';
                html += '<div class="scale">';
                for (let v = 1; v <= scale.n; v++) {
                    // Only the two ends are named. Labelling the middle
                    // points "2 of 5" and so on would be inventing meaning
                    // the instrument does not give them.
                    const end = v === 1 ? scale.lo[lang] : (v === scale.n ? scale.hi[lang] : '');
                    const name = v + (end ? ' — ' + end : '');
                    html += '<label><input type="radio" name="' + it.code + '" value="' + v + '"'
                        + ' aria-label="' + attr(name) + '">' + v + '</label>';
                }
                html += '</div>';
                // Now a duplicate of what the first and last radios announce,
                // so it is hidden from the accessibility tree rather than
                // read out a second time, free of any control.
                html += '<div class="scale-ends" aria-hidden="true"><span>' + scale.lo[lang] + '</span><span>' + scale.hi[lang] + '</span></div>';
                html += '</fieldset>';
            });
            html += '</div>';
        });

        host.innerHTML = html;
        restoreAnswers();
    }

    // ── EL/EN toggle (shared marsvet_language key) ──────────────────────
    function applyLang() {
        document.documentElement.lang = lang;
        document.querySelectorAll('[data-en]').forEach(el => {
            const t = el.getAttribute('data-' + lang);
            if (t) el.textContent = t;
        });
        // A locked select cuts off the wave and cannot open to show it.
        if (teacherWave) {
            const sel = document.getElementById('timepoint');
            const assigned = document.getElementById('assigned-wave');
            assigned.textContent = sel.selectedOptions[0].textContent;
            assigned.hidden = false;
            sel.hidden = true;
            document.getElementById('wave-label').htmlFor = assigned.id;
        }
        // Placeholders too — the class-code example stayed Greek in English.
        document.querySelectorAll('[data-en-placeholder]').forEach(el => {
            const p = el.getAttribute('data-' + lang + '-placeholder');
            if (p) el.placeholder = p;
        });
        // The «ΕΛ | EN» switch of every student page (js/lang-switch.js):
        // both options shown, the one in use marked. The questionnaire once
        // showed the language you would switch TO while the student app
        // showed the current one; a single two-letter code read either way.
        if (window.MarsvetLangSwitch) window.MarsvetLangSwitch.paint(lang);
        document.title = lang === 'el' ? 'MARS-VET — Ερωτηματολόγιο έρευνας' : 'MARS-VET — Research questionnaire';
        renderForm();
        if (consentWithdrawn()) showNotInResearch();
        else if (typeof paintRefusal === 'function') paintRefusal();
    }

    /**
     * A refusal on the teacher's device closes the questionnaire to the
     * student who gave it and to nobody else. The record holds no name. Where
     * their app code was left with it, the hub's teams may say who they are;
     * and since the names can fail to match, every student there is asked
     * before the questions, in words that tell them of no one's refusal.
     */
    let refusalSaid = '';
    function kioskRefusal() {
        if (AUTO_ID || !STORED_ID || consentWithdrawn() || !consentWithdrawn(true)) return '';
        const field = (id) => (document.getElementById(id).value || '').trim();
        if (refusalSaid === 'yes' || (window.MARSVET_PaperClasses &&
            window.MARSVET_PaperClasses.isAppStudent(field('class-name'), field('student-name')))) return 'said';
        return refusalSaid === 'no' ? '' : 'ask';
    }
    function paintRefusal() {
        const now = kioskRefusal();
        document.getElementById('refusal-card').hidden = !now;
        document.getElementById('refusal-ask').hidden = now !== 'ask';
        document.getElementById('refusal-said').hidden = now !== 'said';
        document.getElementById('form-host').hidden = !!now;
        document.getElementById('submit-btn').parentElement.hidden = !!now;
        return !!now;
    }
    function answerRefusal(answer) {
        refusalSaid = answer;
        paintRefusal();
        (answer === 'yes' ? document.getElementById('refusal-said') : document.querySelector('#form-host input, #form-host select'))
            ?.focus({ preventScroll: true });
    }

    /**
     * A refusal is on the device: say so in place of the form. The submit gate
     * (submitQuestionnaire) refuses the answers, and a student who declined met
     * it only after filling in the whole questionnaire.
     */
    function showNotInResearch() {
        hideDraftOffer();
        const host = document.getElementById('form-host');
        host.innerHTML = '<div class="card" style="text-align:center; padding:28px 20px;"><div id="not-in-research" style="font-weight:600;"></div></div>';
        document.getElementById('not-in-research').textContent = AUTO_ID
            ? (lang === 'el'
                ? 'Δεν συμμετέχεις στην έρευνα, οπότε δεν έχεις ερωτηματολόγιο να συμπληρώσεις. Αν άλλαξες γνώμη, πάτησε «Παροχή Συγκατάθεσης» στην εφαρμογή, στη σελίδα «Η ομάδα σου» ή, σε τάξη με έντυπο υλικό, στο προφίλ σου.'
                : 'You are not taking part in the research, so you have no questionnaire to fill in. If you have changed your mind, choose “Give Consent” in the app, on the Team Setup page or, in a class that works on paper, on your profile.')
            : withdrawnText();
        document.getElementById('setup-card').style.display = 'none';
        document.getElementById('submit-btn').parentElement.style.display = 'none';
    }
    function withdrawnText() {
        return lang === 'el'
            ? 'Αυτή η συσκευή έχει καταγεγραμμένη απόσυρση από την έρευνα. Μίλησε με τον εκπαιδευτικό σου.'
            : 'A withdrawal from the study is recorded on the device. Please speak to your teacher.';
    }
    function toggleLang(target) {
        // The option already in use changes nothing.
        if ((target === 'en' || target === 'el') && target === lang) return;
        const checking = document.querySelector('.item.missing');
        lang = (target === 'en' || target === 'el') ? target : (lang === 'el' ? 'en' : 'el');
        localStorage.setItem('marsvet_language', lang);
        applyLang();
        if (checking) markMissing(collect().missing, false);
    }

    // ── Collect + validate ──────────────────────────────────────────────
    function collect() {
        const wave = currentWave();
        const doc = { timepoint: wave };
        const missing = [];

        if (wave === 'T1') {
            DEMOGRAPHICS.fields.forEach((f) => {
                const el = document.getElementById('f-' + f.code);
                const raw = el ? el.value : '';
                if (raw === '' || raw === null) { missing.push(f.code); return; }
                if (f.type === 'number') {
                    const n = Number(raw);
                    // The min/max ATTRIBUTES only stop the spinner — a typed
                    // age of 5 or 500 still lands in el.value, and with no
                    // <form> element native validation never runs. Treat an
                    // out-of-range number like a missing answer so the
                    // existing markMissing highlight blocks the submit.
                    if (!Number.isFinite(n) || n < f.min || n > f.max) { missing.push(f.code); return; }
                    doc[f.code] = n;
                    return;
                }
                doc[f.code] = (typeof (f.options && f.options[0].v) === 'number')
                    ? Number(raw) : raw;
            });
        }
        SECTIONS.forEach((sec) => {
            if (sec.waves.indexOf(wave) === -1) return;
            sec.items.forEach((it) => {
                const checked = document.querySelector('input[name="' + it.code + '"]:checked');
                if (!checked) { missing.push(it.code); return; }
                doc[it.code] = Number(checked.value);
            });
        });
        return { doc, missing };
    }

    function markMissing(missing, focusFirst = true) {
        const status = document.getElementById('status');
        status.className = 'status err';
        status.textContent = !missing.length ? '' : (lang === 'el'
            ? 'Έλεγξε τις σημειωμένες απαντήσεις (' + missing.length + ').'
            : 'Check the marked answers (' + missing.length + ').');
        document.querySelectorAll('.item.missing').forEach(el => {
            if (missing.includes(el.dataset.code)) return;
            el.classList.remove('missing');
            el.removeAttribute('aria-invalid');
            el.querySelector('.item-error')?.remove();
            el.querySelectorAll('input, select').forEach(control => {
                control.removeAttribute('aria-invalid');
                control.removeAttribute('aria-describedby');
            });
        });
        missing.forEach((code) => {
            const el = document.querySelector('.item[data-code="' + code + '"]');
            if (!el || el.classList.contains('missing')) return;
            el.classList.add('missing');
            el.setAttribute('aria-invalid', 'true');
            const field = el.querySelector('input, select');
            const error = document.createElement('div');
            error.id = 'error-' + code;
            error.className = 'item-error';
            error.textContent = field.type === 'number'
                ? (lang === 'el' ? 'Γράψε έναν αριθμό από ' + field.min + ' έως ' + field.max + '.'
                    : 'Enter a number from ' + field.min + ' to ' + field.max + '.')
                : (lang === 'el' ? 'Διάλεξε απάντηση.' : 'Choose an answer.');
            el.appendChild(error);
            el.querySelectorAll('input, select').forEach(control => {
                control.setAttribute('aria-invalid', 'true');
                control.setAttribute('aria-describedby', error.id);
            });
        });
        const first = document.querySelector('.item.missing');
        if (focusFirst && first) {
            first.scrollIntoView({ block: 'center' });
            first.querySelector('input, select').focus({ preventScroll: true });
        }
    }

    // ── Storage: Firestore create, localStorage queue as fallback ───────
    const QUEUE_KEY = 'marsvet_questionnaire_queue';

    // How long to wait for the server before treating a submission as
    // offline. Firestore's set() promise resolves only when the write is
    // ACKNOWLEDGED BY THE SERVER: with the SDK loaded but no network it does
    // not reject, it simply never settles. `dbReady` only means the SDK
    // initialised, so that is the ordinary state of a student on school wifi
    // that has dropped — and `await saveDoc(doc)` hung forever. The submit
    // button stayed disabled, the catch that queues the response never ran,
    // and the done card never appeared: the student was stuck on a dead
    // screen with their answers unsaved.
    //
    // 10s is deliberately generous. A slow-but-working connection must not be
    // called offline, because that path shows the offline warning; the cost of
    // waiting a few extra seconds is far lower than telling a student their
    // work is queued when it actually went through.
    const SAVE_TIMEOUT_MS = 10000;

    function withTimeout(promise, ms) {
        let timer;
        return Promise.race([
            promise.finally(() => clearTimeout(timer)),
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('timeout')), ms);
            })
        ]);
    }

    async function saveDoc(doc) {
        if (!dbReady) throw new Error('offline');
        // Signed in first (js/kiosk-auth.js): it never rejects, and offline it
        // resolves null, the write below fails as it always did, and the
        // queue keeps the answer.
        if (typeof window !== 'undefined' && window.MARSVET_ensureKioskAuth) await window.MARSVET_ensureKioskAuth();
        const ref = firebase.firestore().collection('questionnaires').doc(doc.id);
        try {
            await withTimeout(ref.set(doc), SAVE_TIMEOUT_MS);
        } catch (e) {
            if (!e || e.code !== 'permission-denied') throw e;
            // Only an existing answer accepts its unchanged id, so a failed sign-in still queues.
            await withTimeout(ref.update({ id: doc.id }), SAVE_TIMEOUT_MS);
            return 'already-submitted';
        }
    }

    // Returns whether the answers actually reached the device queue.
    // A failure must not be swallowed into a console warning while the caller
    // goes on to show the "done" card: a student whose storage is full or
    // whose queue is corrupt would be told their work was saved when nothing
    // had been written anywhere.
    function queueDoc(doc) {
        let q = [];
        try {
            const raw = localStorage.getItem(QUEUE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            if (Array.isArray(parsed)) q = parsed;
            // A corrupt or wrong-shaped queue is rebuilt rather than allowed to
            // throw and take the new submission down with it (the same guard
            // la-module puts on its la_sessions index).
        } catch (e) { q = []; }
        try {
            q.push(doc);
            localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
            return true;
        } catch (e) {
            console.warn('[questionnaire] queue failed:', e);
            return false;
        }
    }

    // The server has the answer: its copy on the device goes. One that cannot
    // be removed is sent again, and the same answer lands on the same document.
    function unqueueDoc(id) {
        try {
            const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
            if (!Array.isArray(q)) return;
            localStorage.setItem(QUEUE_KEY, JSON.stringify(q.filter((d) => !d || d.id !== id)));
        } catch (e) { /* see above */ }
    }

    async function flushQueue() {
        if (!dbReady) return;
        // A withdrawal must stop the queue too, or answers given BEFORE
        // it are transmitted AFTER it on the next page load. The queue is left
        // in place rather than deleted: it is the student's data, the "Delete
        // my data" branch of withdrawal already clears it, and a device that
        // is merely holding it has not published anything.
        if (consentWithdrawn()) return;
        // On the teacher's device it stops the answers of the student who gave
        // it, whose app code is still there. A kiosk answer has a P_ code, and
        // another final S### is another student's: they go. A code that cannot
        // be told from theirs stays.
        const refusal = consentWithdrawn(true);
        const finalId = (id) => {
            try { id = window.PseudonymisedIds.translate(String(id)) || id; } catch (e) { /* as it is */ }
            return /^S\d{3}$/.test(id) ? id : '';
        };
        const theirs = refusal && typeof STORED_ID !== 'undefined' ? finalId(STORED_ID) : '';
        const held = (id) => refusal && !/^P_/.test(id) && !(theirs && finalId(id) && finalId(id) !== theirs);
        let q = [];
        try { q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (e) { return; }
        if (!q.length) return;
        const remaining = [];
        // Stop at the first timeout. Each saveDoc now waits up to
        // SAVE_TIMEOUT_MS, so a queue of ten on a dead network would otherwise
        // sit here for a hundred seconds re-learning the same fact. One
        // timeout means the network is down; keep the rest queued for the next
        // attempt rather than serially timing out on each.
        let networkDown = false;
        // Did any of the signed-in student's own waves finally land?
        let landed = false;
        for (const doc of q) {
            if (networkDown || held(String(doc && doc.studentId))) { remaining.push(doc); continue; }
            let sent = false;
            try {
                await saveDoc(doc);
                sent = true;
            } catch (e) {
                remaining.push(doc);
                if (e && e.message === 'timeout') networkDown = true;
            }
            // The deferred lock. submitQuestionnaire() no longer locks
            // a wave it only queued, so the flush is where a queued response earns
            // its lock: the server has acknowledged it, and the student must
            // not be asked for that wave again. Guarded on studentId because
            // a shared kiosk device can hold responses from other students.
            //
            // Deliberately OUTSIDE the try above: that catch exists to decide
            // whether the write failed, and a throw from the lock bookkeeping
            // would re-queue a response that had in fact been saved.
            //
            // "Mine" is decided through the pseudonym map as well as by exact
            // match: a response queued under the device's PROVISIONAL id
            // (S001-ab12) is flushed after the central reservation has
            // upgraded AUTO_ID to the final S###, and translate() forward-maps
            // the old id to the new one. An exact match alone left exactly the
            // waves submitted offline unlocked. A classmate's final id
            // translates to itself, so a shared kiosk still locks nothing.
            // On a teacher's device the lock is still that of the student whose
            // code is there: they find it when they sign in again.
            const code = AUTO_ID || (typeof STORED_ID === 'string' ? STORED_ID : '');
            let mine = !!(sent && doc && code && doc.studentId === code);
            if (sent && doc && code && !mine && doc.studentId) {
                try {
                    const P = (typeof window !== 'undefined') ? window.PseudonymisedIds : null;
                    mine = !!(P && typeof P.translate === 'function' &&
                              P.translate(String(doc.studentId)) === code);
                } catch (e) { mine = false; }
            }
            if (mine && doc.timepoint) {
                markDone(doc.timepoint);
                landed = true;
            }
        }
        // A response queued WHILE the flush was running is in
        // localStorage but NOT in `q`, and writing the snapshot back deleted
        // it. queueDoc runs synchronously from submitQuestionnaire, and every
        // `await saveDoc` above yields to it, so the window is real — and the
        // student was shown "saved on this device, will be sent later" for a
        // response that had just been erased. Re-read and drop only what the
        // flush actually sent.
        const sentIds = q.filter((d) => remaining.indexOf(d) === -1)
                         .map((d) => d && d.id);
        let current;
        try { current = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (e) { current = null; }
        if (!Array.isArray(current)) current = remaining;   // corrupt → the snapshot is the best we have
        localStorage.setItem(QUEUE_KEY,
            JSON.stringify(current.filter((d) => !d || sentIds.indexOf(d.id) === -1)));
        // Re-render so a wave that just locked stops offering a form,
        // but ONLY if nothing has been answered yet: renderForm() rebuilds
        // #form-host from scratch, and doing that under a student who is
        // halfway through would throw their answers away to fix a label.
        if (landed && formUntouched()) renderForm();
        if (q.length !== remaining.length) {
        }
    }

    async function submitQuestionnaire() {
        const status = document.getElementById('status');
        // The lock is checked HERE too, not only at render time.
        // renderForm() shows the locked card, but a wave can become locked
        // while the form is already on screen: a queued response flushing in
        // the background sets doneMap, and flushQueue deliberately does NOT
        // re-render over a student who has started answering (that would
        // eat their work).
        function alreadySubmitted(wave) {
            status.className = 'status err';
            status.textContent = lang === 'el'
                ? 'Έχεις ήδη υποβάλει αυτό το ερωτηματολόγιο (' + wave + ').'
                : 'You have already submitted the questionnaire (' + wave + ').';
        }
        if (waveLocked()) {
            alreadySubmitted(currentWave());
            return;
        }
        // The questionnaire had no consent gate of any kind.
        //
        // It never loads app.js, so window.ConsentManager does not exist here
        // and nothing between opening the link and the Firestore write ever
        // asked whether the student is still in the study. A student who
        // withdrew — including via the default "Keep my data" branch, which is
        // also what pressing Escape gives you — kept their participant id, so
        // the auto-identity banner greeted them by their research code and
        // their answers were filed. Questionnaire answers are the study's primary outcome
        // measures, and the withdrawal was device-local, so no export ever
        // showed it happened.
        //
        // Scoped deliberately to a device that holds a POSITIVE refusal for
        // the identity being used. The same page is the teacher-run kiosk for
        // the PAPER arm, whose students consented on paper and have no app
        // consent record at all — a blanket "no consent record, no submission"
        // gate would silently delete the paper arm from the study. Absent is
        // not refused.
        if (consentWithdrawn()) {
            status.className = 'status err';
            status.textContent = withdrawnText();
            return;
        }
        if (typeof paintRefusal === 'function' && paintRefusal()) return;
        // The check reads owningTeacherUid itself; showOwner only repaints
        // the note.
        if (!AUTO_ID && !owningTeacherUid(true)) {
            if (typeof showOwner === 'function') showOwner();
            status.className = 'status err';
            status.textContent = lang === 'el'
                ? 'Δεν έχει συνδεθεί εκπαιδευτικός σε αυτή τη συσκευή. Συνδεθείτε πρώτα στον χώρο εκπαιδευτικού (Teacher Hub) και πατήστε ξανά «Υποβολή απαντήσεων»· οι απαντήσεις παραμένουν στη φόρμα.'
                : 'No teacher is signed in on this device. Sign in to the Teacher Hub first, then press Submit answers again; the answers stay in the form.';
            return;
        }
        const name = (document.getElementById('student-name').value || '').trim();
        const cls = (document.getElementById('class-name').value || '').trim();
        if (!AUTO_ID && !name) {
            status.className = 'status err';
            status.textContent = lang === 'el' ? 'Γράψε πρώτα το όνομα ή τον αριθμό σου.' : 'Enter your name or student number first.';
            document.getElementById('student-name').focus();
            return;
        }
        // The same guard paper-survey.html has. The kiosk
        // pseudonym is derived from class + name, so a blank class yields a
        // DIFFERENT research code from the one the same student gets on any page
        // where they do type it: their T1/T2/T3 waves then never join. The
        // class field looked optional because nothing enforced it.
        if (!AUTO_ID && !cls) {
            status.className = 'status err';
            status.textContent = lang === 'el'
                ? 'Συμπλήρωσε πρώτα την τάξη — είναι μέρος του ερευνητικού κωδικού.'
                : 'Enter the class first — it is part of the research code.';
            document.getElementById('class-name').focus();
            return;
        }
        const { doc, missing } = collect();
        if (missing.length) {
            markMissing(missing);
            return;
        }

        // Signed-in students reuse the device's research pseudonym directly
        // (it already keys their analytics/progress data). Kiosk fallback:
        // pseudonymise the free-text identity the same way the paper
        // micro-survey does, so T1/T2/T3 rows join on the same code.
        let pseudo;
        if (AUTO_ID) {
            pseudo = AUTO_ID;
            // The PAPER arm's bridge. A paper-arm student who signed in
            // on the device takes the AUTO_ID branch, so their questionnaire rows
            // are keyed S### — while their station micro-surveys, filled at
            // the kiosk, are keyed on the free-text P_ code. Nothing joined
            // the two, so the psychometrics and the station proxies for one
            // child sat in two collections under two identities.
            // resolveFreeTextStudentId is the canonical, device-independent
            // derivation both kiosks already share, so the same typing
            // reproduces the same code here. Blank name costs the bridge and
            // never the wave — the guard above stays as it is.
            try {
                const _cond = JSON.parse(localStorage.getItem('marsvet-condition') || 'null');
                const _isPaper = _cond && String(_cond.condition || _cond).indexOf('PAPER_') === 0;
                // Both halves of the identity or none — resolveFreeTextStudentId
                // over a blank class produces a code the kiosk pages would
                // never reproduce, which is the join the paper bridge exists to make.
                if (_isPaper && name && cls && window.PseudonymisedIds &&
                    window.PseudonymisedIds.resolveFreeTextStudentId) {
                    const p = window.PseudonymisedIds.resolveFreeTextStudentId(cls, name);
                    if (p) doc.paperStudentId = String(p);
                }
            } catch (e) { /* no condition blob — no bridge, and no harm */ }
        } else {
            // The raw "class::name" must not reach the local mapping or
            // the doc id below; the identity is folded to an opaque key first.
            //
            // The derivation lives in one place, not here and in paper-survey.html
            // separately: two raw ids for one
            // person would mean two S###, so the student's micro-survey rows and
            // their own T1/T2/T3 rows would not join. Both pages call the
            // one canonical resolver, which also adopts whichever code either
            // page had already given them.
            pseudo = (window.PseudonymisedIds && window.PseudonymisedIds.resolveFreeTextStudentId)
                ? window.PseudonymisedIds.resolveFreeTextStudentId(cls, name)
                : '';
        }
        doc.studentId = String(pseudo);
        doc.classId = cls;
        // Signed-in students: tag the response with the class + study arm their
        // account resolved to (set by the app when they joined their class), so
        // every psychometric row is self-describing — analysable by AR/Paper ×
        // Asym/Sym without a separate join. Kiosk fallback leaves both fields blank.
        if (AUTO_ID) {
            try {
                const t = JSON.parse(localStorage.getItem('marsvet-team') || 'null');
                if (t && t.classId && !doc.classId) doc.classId = String(t.classId);
            } catch (e) { /* no team blob */ }
            try {
                const c = JSON.parse(localStorage.getItem('marsvet-condition') || 'null');
                if (c && c.condition) doc.condition = String(c.condition);
            } catch (e) { /* no condition blob */ }
        }
        // Stamped once, here, so a queued retry carries the owner the answer
        // was given under. Omitted (never null) when there is none: the
        // response is then admin-only, like an answer written before the stamp.
        const owner = owningTeacherUid(!AUTO_ID);
        if (owner) doc.teacherUid = owner;
        doc.id = 'q_' + doc.timepoint + '_' + (owner || 'none') + '_' + doc.studentId;
        doc.timestamp = new Date().toISOString();

        const btn = document.getElementById('submit-btn');
        btn.disabled = true;
        status.className = 'status';
        status.textContent = lang === 'el' ? 'Οι απαντήσεις σου στέλνονται…' : 'Sending your answers…';
        // On the device first, then to the server. With no connection the wait
        // below is ten seconds or more, and a student who closed the page in it
        // left the answers nowhere: the draft goes with the tab.
        let queued = false;
        if (queueDoc(doc)) queued = true;
        // Only a confirmed save may show the success card.
        try {
            const outcome = await saveDoc(doc);
            unqueueDoc(doc.id);
            queued = false;
            if (outcome === 'already-submitted') {
                if (AUTO_ID) markDone(doc.timepoint, 'sent');
                alreadySubmitted(doc.timepoint);
                btn.disabled = false;
                return;
            }
            status.className = 'status ok';
            status.textContent = '';
        } catch (e) {
            // The write timed out or failed. Only claim the answers are
            // safe if the device took them above.
            // #offline-warn lives inside #setup-card, which is
            // hidden two lines later, so revealing it here showed the
            // student nothing. The caveat now goes on the done card,
            // which is the thing they can actually see.
            if (!queued) {
                status.className = 'status err';
                status.textContent = lang === 'el'
                    ? 'Οι απαντήσεις ΔΕΝ αποθηκεύτηκαν — δεν υπάρχει σύνδεση και ο χώρος της συσκευής είναι γεμάτος. Ελευθέρωσε χώρο και υπέβαλε ξανά.'
                    : 'Your answers were NOT saved — there is no connection and the device is out of space. Free some space and submit again.';
                btn.disabled = false;   // let them retry rather than stranding them
                return;                 // do NOT show the done card for work that was lost
            }
        }
        // The lock is PERMANENT: waveLocked() hides the submit button
        // for the wave for good. Only a response the server acknowledged
        // may set it. A queued response might never flush — a device that is
        // wiped, reset for the next class, or simply never opened on the
        // school wifi again — and locking on the queue would cost the study
        // that student's T1/T2/T3 row with no way for them to give it again.
        //
        // The lock is not abandoned, only deferred: flushQueue() sets it the
        // moment the queued response actually lands.
        if (AUTO_ID && !queued) markDone(doc.timepoint);
        showDoneCard(queued);
    }

    /**
     * Hide the form and show the outcome. `queued` picks between the
     * two, and it is the whole point of the row: the card must not say "Your
     * answers were recorded" for both.
     */
    function showDoneCard(queued) {
        // The answers are submitted or queued; they are no longer a
        // draft to protect. Dropping them here is what keeps preservation
        // confined to one sitting of one wave: sflcas and wtc are asked at
        // T1, T2 AND T3, so a stash that survived a submit would pre-fill
        // T2 with the student's T1 answers the moment they touched the wave
        // dropdown — anchoring the instrument the study measures with.
        clearAnswers();
        document.getElementById('form-host').style.display = 'none';
        document.getElementById('setup-card').style.display = 'none';
        document.getElementById('submit-btn').parentElement.style.display = 'none';
        document.getElementById('done-mark').textContent = queued ? '⏳' : '✓';
        document.getElementById('done-mark').classList.toggle('pending', !!queued);
        document.getElementById('done-msg-sent').style.display = queued ? 'none' : '';
        document.getElementById('done-msg-queued').style.display = queued ? '' : 'none';
        document.getElementById('done-card').style.display = 'block';
        doneShowing = true;   // renderForm() must not paint over the card
        document.getElementById(queued ? 'done-msg-queued' : 'done-msg-sent').focus();
    }

    function resetForNextStudent() {
        clearAnswers();   // The device is changing hands
        doneShowing = false;
        // And the wave. The control is labelled "set by your teacher"
        // but is a live <select> any student can change, and collect() reads
        // it at submit time. Leaving it alone here meant one student's mis-tap
        // stamped every subsequent student at that kiosk for the rest of the
        // lesson — and a row filed into the wrong wave is not a duplicate that
        // anything warns about, it is a silently empty cell in the wave the
        // student actually sat, with null demographics and null change scores
        // downstream. Back to whatever the teacher's link said.
        restoreTeacherWave();
        document.getElementById('student-name').value = '';
        sitting = refusalSaid = '';
        document.getElementById('done-card').style.display = 'none';
        document.getElementById('setup-card').style.display = '';
        document.getElementById('form-host').style.display = '';
        document.getElementById('submit-btn').parentElement.style.display = '';
        document.getElementById('submit-btn').disabled = false;
        document.getElementById('status').textContent = '';
        renderForm();
        paintRefusal();
        window.scrollTo({ top: 0 });
        document.querySelector('#setup-card h2').focus({ preventScroll: true });
    }

    // ── Init: wave from ?t=1|2|3, re-render on wave change ─────────────
    /**
     * The wave the TEACHER chose, restored.
     *
     * When the link named a wave, that is the authority and a student must
     * not be able to move it: the label already says "set by your teacher"
     * and the control simply did not behave that way. When the link named
     * nothing the select stays live — that is the teacher standing at the
     * kiosk choosing, and taking it away would leave no way to pick at all.
     */
    /**
     * Does the device carry a recorded withdrawal or refusal?
     *
     * Read straight from storage: app.js is not loaded here, so
     * window.ConsentManager does not exist on the page. Mirrors exactly what
     * ConsentManager.isGuestMode() reads, and answers false on anything it
     * cannot read — a paper-arm student on a kiosk has no app consent record
     * and must not be turned away.
     *
     * At the teacher's kiosk (the hub's owner marker on the device, and no
     * student of the app) the record is of a student who used the app there
     * before, a guest for one, not of the class that answers now: it closed
     * the kiosk to all of them. `onDevice` asks for the record itself.
     */
    function consentWithdrawn(onDevice) {
        try {
            if (!onDevice && !AUTO_ID && localStorage.getItem('marsvet-classes-owner-uid')) return false;
            if (localStorage.getItem('marsvet_guest_mode') === 'true') return true;
            const raw = localStorage.getItem('marsvet_research_consent');
            if (!raw) return false;
            const c = JSON.parse(raw);
            return !!c && (c.declined === true || c.dataCollection === false);
        } catch (e) {
            return false;
        }
    }

    let teacherWave = null;
    function restoreTeacherWave() {
        const sel = document.getElementById('timepoint');
        if (!sel || !teacherWave) return;
        sel.value = teacherWave;
    }

    (function init() {
        const t = new URLSearchParams(location.search).get('t');
        if (t === '1' || t === '2' || t === '3') {
            teacherWave = 'T' + t;
            const sel = document.getElementById('timepoint');
            sel.value = teacherWave;
            sel.disabled = true;
            sel.setAttribute('aria-disabled', 'true');
            // A disabled select is not submitted by a form post, but the page
            // reads it with .value in collect(), so the value still reaches
            // the row — the only thing lost is the student's ability to move it.
        }
        // Restore a same-tab draft only for the selected wave.
        try {
            const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
            // Only if it is the SAME student's draft. A draft written
            // before the page knew who was answering (owner '') is not
            // claimable by a signed-in student: on a handover that is exactly
            // the previous kiosk student's abandoned attempt, and adopting it
            // is the failure the owner check exists to stop.
            const mine = draft && typeof draft.owner === 'string'
                && draft.owner !== '' && draft.owner === draftOwner();
            const adopt = () => {
                Object.assign(answerStash, draft.a);
            };
            if (draft && draft.owner && !AUTO_ID && !mine) {
                // A named student's, at the kiosk: it waits for them.
                keepDraft();
            } else if (draft && (draft.wave !== currentWave() || (AUTO_ID && !mine))) {
                clearDraft();
            } else if (mine && draft.a && typeof draft.a === 'object') {
                adopt();
            } else if (draft && draft.a && Object.keys(draft.a).length) {
                // Not provably the current student's — and a kiosk draft written
                // before anyone typed a name never can be. Discarding it
                // outright would lose a real student's answers to a refresh,
                // which is the loss path the draft exists for; adopting it is
                // how one student's answers end up on another's row. Offer it.
                offerDraft(adopt);
            } else if (draft) {
                clearDraft();
            }
        } catch (e) { /* no draft */ }
        // Capture answers AS they are given — stashAnswers otherwise runs
        // only inside renderForm, so a refresh would find an empty stash.
        const host = document.getElementById('form-host');
        if (host) {
            // Answering anything withdraws the hand-over offer. The onAnswer
            // listener's saveDraft() overwrites the stored draft with the CURRENT
            // student's answers, so from here on the bar would be offering a
            // snapshot that exists only in its own closure — and adopting it
            // would overwrite the answers just given. Bound on the two events
            // that mean "a student is working", not on the identity boxes,
            // which are outside #form-host and may be filled in before a
            // student legitimately resumes their own draft.
            const onAnswer = (event) => {
                hideDraftOffer();
                stashAnswers();
                saveDraft();
                if (event.target.closest('.item.missing')) markMissing(collect().missing, false);
            };
            host.addEventListener('change', onAnswer);
            host.addEventListener('input', onAnswer);
        }
        if (typeof showOwner === 'function') {
            showOwner();
            window.addEventListener('storage', (e) => {
                // A teacher signs in to the hub while the page is open under a
                // student's code: it opens again and asks who answers. The
                // answers given are in that student's draft.
                if (AUTO_ID && hubTeacher() && e && e.key === 'marsvet-classes-owner-uid') { location.reload(); return; }
                if (!e || e.key === null || e.key === 'marsvet-classes-owner-uid' || e.key === 'marsvet-active-class-session') showOwner();
                // The class list follows the hub too.
                if (window.MARSVET_PaperClasses && window.MARSVET_PaperClasses.concerns(e)) paintClassField();
            });
        }
        function showStudent() {
            // A signed-in PAPER student keeps the name box: it is what
            // mints the bridge to their kiosk micro-surveys (see
            // submitQuestionnaire). Everyone else still has it hidden.
            let _paperArm = false;
            try {
                const _c = JSON.parse(localStorage.getItem('marsvet-condition') || 'null');
                _paperArm = !!_c && String(_c.condition || _c).indexOf('PAPER_') === 0;
            } catch (e) { _paperArm = false; }
            document.getElementById('manual-identity').style.display = _paperArm ? 'contents' : 'none';
            if (_paperArm) accountClassName().then((name) => { if (name) paintClassField(name); });
            document.getElementById('auto-identity').style.display = 'block';
            document.getElementById('auto-identity-code').textContent = AUTO_ID;
            // Signed-in device: the way back is the student profile, and the
            // post-submit action is returning there — the kiosk "next
            // student" reset would invite the SAME student to answer twice.
            document.getElementById('back-btn').style.display = '';
            document.getElementById('done-next-btn').style.display = 'none';
            document.getElementById('done-back-btn').style.display = '';
        }
        if (AUTO_ID) showStudent();
        // The hint belongs to the identity boxes, not to one arm. It was
        // only un-hidden inside the signed-in PAPER branch, so the pure-kiosk
        // student — the one person who has nothing but the two identity boxes, and
        // whose typing IS their research code — never saw the instruction that
        // makes their waves join.
        function showIdentityHint() {
            const hint = document.getElementById('paper-bridge-hint');
            const manual = document.getElementById('manual-identity');
            if (!hint || !manual) return;
            hint.style.display = manual.style.display === 'none' ? 'none' : '';
        }
        showIdentityHint();
        document.getElementById('timepoint').addEventListener('change', () => {
            hideDraftOffer();
            if (typeof takeUpDraft === 'function' && takeUpDraft(draftOwner())) { renderForm(); saveDraft(); }
            else renderForm();
            askWhetherSent();
        });
        if (typeof paintClassField === 'function') paintClassField();
        // Bubbles from the class field in both its forms.
        document.getElementById('manual-identity').addEventListener('change', () => studentChanged());
        if (typeof takeUpDraft === 'function') {
            sitting = draftOwner();
            takeUpDraft(sitting);
        }
        applyLang();
        flushQueue();
        if (typeof askWhetherSent === 'function') askWhetherSent();
        if (typeof codeIsTheirs !== 'function' || AUTO_ID || !STORED_ID || !window.MARSVET_ensureKioskAuth) return;
        window.MARSVET_ensureKioskAuth().then((user) => {
            if (!codeIsTheirs(user)) return;
            AUTO_ID = STORED_ID;
            sitting = '';
            hideDraftOffer();
            showOwner();
            showStudent();
            showIdentityHint();
            takeUpDraft(draftOwner());
            applyLang();
            askWhetherSent();
        });
    })();
