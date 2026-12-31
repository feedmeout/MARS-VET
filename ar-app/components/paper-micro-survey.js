/**
 * MARS-VET Paper Condition Micro-Survey
 *
 * A brief 3-question survey for students in PAPER conditions
 * to complete after each station. Collects proxy data equivalent
 * to the automatic LA metrics captured in AR conditions.
 *
 * Questions:
 * 1. Self-shared info (manipulation check). Not asked in PAPER_SYMMETRIC,
 *    where everybody holds the same pages and nobody has information of their
 *    own to share: the record then has no selfSharedInfo at all, which the
 *    exports leave empty. Its counterpart in the app, "I shared it", exists
 *    in the asymmetric arm only.
 * 2. Speaking amount (turn balance proxy)
 * 3. Team discussed (collaboration proxy)
 */

// safeParseStored, the guarded read of a JSON value in localStorage, is
// MV.json.parseStored in js/shared/mv-core.js.

// Where a paper-condition answer actually lives.
//
// localStorage is the RECORD: if that write fails the answer does not exist
// anywhere, so it is the only failure the student needs to hear about.
// Firestore is the research SINK: the hub's export reads
// `paper_micro_surveys` and nothing else, so a response that never reaches it
// is missing from the study — but that is not something to make a 14-year-old
// wait at a kiosk for. It syncs in the background and is retried later.
const PMS_LOCAL_KEY = 'marsvet-paper-micro-surveys';

// Same 10s budget as the questionnaire and the hub's grade commit,
// and for the same reason: a Firestore write promise settles on server
// ack, so offline it never settles at all. Without a bound the `.then` that
// marks a response synced would simply never run.
const PMS_SYNC_TIMEOUT_MS = 10000;

// Five rejections pause retries for this page load and keep the local copy.
const PMS_MAX_SYNC_TRIES = 5;

// The teacher who owns a kiosk answer, or null.
//
// Records are isolated per teacher:
// firestore.rules lets only the teacher named in `teacherUid`, or an admin,
// read a response, and an answer with no owner is admin-only.
//
// The kiosk runs on a device the TEACHER holds (paper-survey.html, opened from
// the hub's Physical Cards section), so its owner is the teacher signed into
// the hub on that device: the hub's owner marker for the device's classes
// (`marsvet-classes-owner-uid`, written at hub sign-in, removed at hub log-out).
// Failing that, the class-session link the student app keeps
// (`marsvet-active-class-session.teacherUid`, copied from the live
// classSessions doc), which is what la-module.js and firebase-service.js
// stamp on every session and event. Same order as the kiosk mode of
// research-questionnaire.html. 'unknown' and 'teacher' are the legacy
// placeholders some writers used for "no owner" and never a uid.
function pmsOwningTeacherUid() {
    const uid = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 128 &&
        v !== 'unknown' && v !== 'teacher') ? v : null;
    let hub = null;
    try { hub = uid(localStorage.getItem('marsvet-classes-owner-uid')); } catch (e) { hub = null; }
    if (hub) return hub;
    const link = safeParseStored('marsvet-active-class-session', {});
    return uid(link.teacherUid);
}

// Where that owner comes from, for the kiosk page to say: 'hub' (the teacher
// signed in to the hub on this device), 'link' (the class session this
// device joined), or null when an answer would have no owner and reach no
// class (js/pages/paper-survey/kiosk.js refuses to start then).
function pmsOwnerSource() {
    const owner = pmsOwningTeacherUid();
    if (!owner) return null;
    let hub = null;
    try { hub = localStorage.getItem('marsvet-classes-owner-uid'); } catch (e) { hub = null; }
    return hub === owner ? 'hub' : 'link';
}

// Does the device carry the refusal of the student whose phone it is? The
// rule is the app's own (js/guest-mode.js): only a recorded refusal counts,
// so a paper-class student, who has no app consent record, is not turned away.
// On the teacher's device the record is of a student who used the app there
// before, not of the students who answer now, so it closes nothing.
function pmsRefusalOnDevice() {
    return typeof window !== 'undefined' && typeof window.MARSVET_isGuestMode === 'function' &&
        window.MARSVET_isGuestMode();
}
function pmsConsentWithdrawn() {
    return pmsRefusalOnDevice() && pmsOwnerSource() !== 'hub';
}

// Does a waiting answer stay on the device? With a refusal on it, the answers
// given on the student's own phone do, a teacher signing in there included.
function pmsHeld(r) {
    return pmsConsentWithdrawn() || (!!(r && r._ownPhone) && pmsRefusalOnDevice());
}

class PaperMicroSurvey {
    constructor() {
        this.currentStationId = null;
        this.currentStudentId = null;
        this.isVisible = false;
        this.responses = [];
        // The saved response waiting out the thank-you delay, and the
        // timer that will deliver it. Both null when nothing is pending.
        this._pendingComplete = null;
        this._completeTimer = null;
        this._escBound = false;
        // The element that had focus before show() moved it into the dialog;
        // hide() hands focus back to it. Null while nothing is open.
        this._restoreFocus = null;
        // The flush pass in progress, so overlapping callers share it.
        this._flushing = null;

        try {
            const cutoff = Date.now() - 3 * 86400000;
            const stored = this.getResponses();
            const keep = stored.filter(r => !(r && r._synced && Date.parse(r.timestamp) < cutoff));
            for (const r of keep) {
                if (r && r._synced === false) r._tries = 0;
            }
            if (stored.length) localStorage.setItem(PMS_LOCAL_KEY, JSON.stringify(keep));
        } catch (_) { /* keep the original queue */ }

        // Multilingual support.
        //
        // The three survey items are an instrument, and the two languages
        // had stopped being the same one.
        //
        // speakingAmount is the PAPER arm's self-report turn-balance proxy,
        // and it is compared directly against a turn balance the AR arm
        // measures automatically. The verbal
        // anchors are the only thing giving the 1-5 scale a direction, so a
        // Greek scale that is not the English scale is not a translation
        // problem — it is a different measurement wearing the same column
        // name. Two divergences:
        //
        // THE SCALE HAD NO MIDDLE AND TWO TOPS. EN runs
        // Very little / A little / Some / Quite a bit / A lot. EL ran
        // Πολύ λίγο / Λίγο / Αρκετά / Αρκετά πολύ / Πολύ, where «Αρκετά» at
        // point 3 is the ordinary Greek rendering of "quite a bit" (point 4)
        // and «Αρκετά πολύ» at point 4 is a near-synonym of it. A Greek
        // student had no true midpoint to sit on and two adjacent near-equal
        // options at the top, which pushes the distribution relative to the
        // English one. The conventional Greek five-point below is monotone
        // and has a real middle: «Μέτρια» for the midpoint, «Αρκετά» in its
        // usual place at 4, «Πάρα πολύ» as an unambiguous top («Πολύ» alone
        // reads as point 4).
        //
        // AND Q2 ASKED THE TEAM. «μιλήσατε» is second-person PLURAL, sitting
        // between a first-person-singular q1 and a q3 about the team — so it
        // read as "how much did your team speak", and an individual-level
        // proxy was being answered at group level by some students and
        // individual level by others. Both languages now pin the individual
        // explicitly, because English "you" is ambiguous for number too and
        // fixing only the Greek would leave the arms mismatched the other way.
        //
        // Safe to change: no data has been collected yet. Were a wave already
        // in, the change would be a reporting item, not a fix.
        this.translations = {
            en: {
                title: 'Quick Check-In',
                subtitle: 'Please answer these 3 quick questions about this station.',
                subtitleTwo: 'Please answer these 2 quick questions about this station.',
                q1: 'I shared my unique information with my team.',
                q2: 'How much did you personally speak during this activity?',
                q3: 'Did your team discuss before writing the answer?',
                yes: 'Yes',
                no: 'No',
                scale1: 'Very little',
                scale2: 'A little',
                scale3: 'Some',
                scale4: 'Quite a bit',
                scale5: 'A lot',
                submit: 'Submit',
                thanks: 'Thanks! Continue to the next station.',
                required: 'Please answer all questions.',
                saveFailed: 'The device is out of storage, so your answers were not saved. Tell your teacher before moving on.',
                close: 'Close without answering',
                withdrawn: 'A withdrawal from the study is recorded on the device. Please speak to your teacher.'
            },
            el: {
                title: 'Γρήγορος Έλεγχος',
                // Singular throughout, matching q1's «Μοιράστηκα» and the
                // saveFailed line below, which already addressed one student
                // («οι απαντήσεις σου», «πριν συνεχίσεις»). The plural forms
                // «Απαντήστε» / «Συνεχίστε» / «η ομάδα σας» were the odd ones
                // out in a file that otherwise speaks to one child.
                subtitle: 'Απάντησε σε αυτές τις 3 γρήγορες ερωτήσεις για αυτόν τον σταθμό.',
                subtitleTwo: 'Απάντησε σε αυτές τις 2 γρήγορες ερωτήσεις για αυτόν τον σταθμό.',
                q1: 'Μοιράστηκα τις μοναδικές πληροφορίες μου με την ομάδα μου.',
                q2: 'Πόσο μίλησες εσύ κατά τη διάρκεια αυτής της δραστηριότητας;',
                q3: 'Συζήτησε η ομάδα σου πριν γράψει την απάντηση;',
                yes: 'Ναι',
                no: 'Όχι',
                scale1: 'Πολύ λίγο',
                scale2: 'Λίγο',
                scale3: 'Μέτρια',
                scale4: 'Αρκετά',
                scale5: 'Πάρα πολύ',
                submit: 'Υποβολή',
                thanks: 'Ευχαριστούμε! Συνέχισε στον επόμενο σταθμό.',
                required: 'Παρακαλώ απάντησε σε όλες τις ερωτήσεις.',
                saveFailed: 'Η συσκευή δεν έχει άλλο χώρο, οπότε οι απαντήσεις σου δεν αποθηκεύτηκαν. Ενημέρωσε τον εκπαιδευτικό σου πριν συνεχίσεις.',
                close: 'Κλείσιμο χωρίς απάντηση',
                withdrawn: 'Αυτή η συσκευή έχει καταγεγραμμένη απόσυρση από την έρευνα. Μίλησε με τον εκπαιδευτικό σου.'
            }
        };

        this.lang = 'en';
        this.init();
    }

    init() {
        // Detect language from page or localStorage
        this.lang = localStorage.getItem('marsvet_language') ||
                    document.documentElement.lang ||
                    'en';
        if (!this.translations[this.lang]) {
            this.lang = 'en';
        }

        // Get student ID (use pseudonymised ID for research data). The kiosk
        // page always supplies one through show(); the ID set here is only
        // the default until then.
        const internalId = localStorage.getItem('marsvet-participant-id') ||
                           'anonymous';
        this.currentStudentId = (window.PseudonymisedIds && internalId !== 'anonymous')
            ? window.PseudonymisedIds.getStudentPseudoId(internalId)
            : internalId;

        this.createModalElement();
    }

    t(key) {
        return this.translations[this.lang][key] || this.translations.en[key] || key;
    }

    createModalElement() {
        // Check if already exists
        if (document.getElementById('paper-micro-survey-modal')) {
            return;
        }

        // The element about to be built starts hidden, so the flag has
        // to agree. paper-survey.html rebuilds the modal on every language
        // toggle, and a stale `true` here left Escape convinced an invisible
        // dialog was open — it would dismiss nothing and tell the kiosk a
        // student had walked away.
        this.isVisible = false;

        const modal = document.createElement('div');
        modal.id = 'paper-micro-survey-modal';
        modal.className = 'paper-micro-survey-modal';
        modal.style.display = 'none';

        modal.innerHTML = `
            <div class="paper-micro-survey-overlay"></div>
            <div class="paper-micro-survey-content" id="paper-micro-survey-dialog"
                 role="dialog" aria-modal="true" aria-labelledby="paper-micro-survey-title"
                 tabindex="-1">
                <button type="button" class="paper-micro-survey-close"
                        id="paper-micro-survey-close"
                        aria-label="${this.t('close')}" title="${this.t('close')}">&times;</button>
                <div class="paper-micro-survey-header">
                    <h3 id="paper-micro-survey-title">${this.t('title')}</h3>
                    <p id="paper-micro-survey-subtitle">${this.t('subtitle')}</p>
                </div>
                <form id="paper-micro-survey-form">
                    <fieldset class="survey-question" data-question="selfSharedInfo">
                        <legend class="question-text">${this.t('q1')}</legend>
                        <div class="yes-no-options">
                            <label class="radio-option">
                                <input type="radio" name="selfSharedInfo" value="true" required>
                                <span class="radio-label">${this.t('yes')}</span>
                            </label>
                            <label class="radio-option">
                                <input type="radio" name="selfSharedInfo" value="false">
                                <span class="radio-label">${this.t('no')}</span>
                            </label>
                        </div>
                    </fieldset>

                    <fieldset class="survey-question" data-question="speakingAmount">
                        <legend class="question-text">${this.t('q2')}</legend>
                        <div class="likert-scale">
                            ${[1, 2, 3, 4, 5].map(n => `
                                <label class="likert-option">
                                    <input type="radio" name="speakingAmount" value="${n}" required>
                                    <span class="likert-number">${n}</span>
                                    <span class="likert-label">${this.t('scale' + n)}</span>
                                </label>
                            `).join('')}
                        </div>
                    </fieldset>

                    <fieldset class="survey-question" data-question="teamDiscussed">
                        <legend class="question-text">${this.t('q3')}</legend>
                        <div class="yes-no-options">
                            <label class="radio-option">
                                <input type="radio" name="teamDiscussed" value="true" required>
                                <span class="radio-label">${this.t('yes')}</span>
                            </label>
                            <label class="radio-option">
                                <input type="radio" name="teamDiscussed" value="false">
                                <span class="radio-label">${this.t('no')}</span>
                            </label>
                        </div>
                    </fieldset>

                    <div class="survey-error" id="survey-error" role="alert" style="display: none;">
                        ${this.t('required')}
                    </div>

                    <button type="submit" class="survey-submit-btn">${this.t('submit')}</button>
                </form>

                <div class="survey-thanks" id="survey-thanks" style="display: none;">
                    <span class="checkmark">&#10003;</span>
                    <p>${this.t('thanks')}</p>
                </div>
            </div>
        `;

        document.body.appendChild(modal);
        this.addStyles();
        this.bindEvents();
    }

    addStyles() {
        if (document.getElementById('paper-micro-survey-styles')) {
            return;
        }

        const style = document.createElement('style');
        style.id = 'paper-micro-survey-styles';
        style.textContent = `
            .paper-micro-survey-modal {
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                z-index: 10000;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            }

            .paper-micro-survey-overlay {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0, 0, 0, 0.6);
            }

            .paper-micro-survey-content {
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                background: white;
                border-radius: 8px;
                padding: 24px;
                max-width: 400px;
                width: 90%;
                max-height: 90vh;
                overflow-y: auto;
                box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3);
            }

            /* The only deliberate way out other than answering. Sized
               to the 44px touch target because the audience is a class of
               14-year-olds passing one phone around. */
            .paper-micro-survey-close {
                position: absolute;
                top: 6px;
                right: 6px;
                width: 44px;
                height: 44px;
                border: none;
                background: transparent;
                color: #5B6573;
                font-size: 28px;
                line-height: 1;
                cursor: pointer;
                border-radius: 8px;
            }

            .paper-micro-survey-close:hover {
                background: #EDF1F5;
                color: #121A24;
            }

            .paper-micro-survey-close:focus-visible {
                outline: 2px solid #11657D;
                outline-offset: 2px;
            }

            .paper-micro-survey-header {
                text-align: center;
                margin-bottom: 20px;
                /* Clear of the close button, which is absolutely positioned. */
                padding-right: 40px;
                padding-left: 40px;
            }

            .paper-micro-survey-header h3 {
                margin: 0 0 8px 0;
                font-size: 1.4em;
                color: #1a365d;
            }

            .paper-micro-survey-header p {
                margin: 0;
                color: #666;
                font-size: 0.9em;
            }

            /* Each question is a <fieldset> whose <legend> is the question
               text, so the radios announce with their question. The browser's
               own fieldset chrome (groove border, inset padding, min-content
               width) is cleared here. One visible difference from the old
               <div> markup: the :last-of-type rule below now reaches the
               third question (the error box and submit button are not
               fieldsets), so it carries no bottom separator — as intended. */
            .survey-question {
                margin: 0 0 20px;
                padding: 0 0 16px;
                border: 0;
                border-bottom: 1px solid #eee;
                min-width: 0;
            }

            .survey-question:last-of-type {
                border-bottom: none;
            }

            /* The question is running text, justified; Greek breaks at syllables where the browser
               can, English never. */
            .question-text:lang(el) { -webkit-hyphens: auto; hyphens: auto; }
            .question-text {
                display: block;
                width: 100%;
                padding: 0;
                font-weight: 500;
                margin-bottom: 12px;
                color: #333;
                font-size: 1em;
                line-height: 1.4;
                text-align: justify;
            }

            .yes-no-options {
                display: flex;
                gap: 16px;
                justify-content: center;
            }

            .radio-option {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 12px 24px;
                border: 2px solid #ddd;
                border-radius: 8px;
                cursor: pointer;
                transition: all 0.2s;
            }

            .radio-option:hover {
                border-color: #11657D;
                background: #EDF1F5;
            }

            .radio-option input[type="radio"] {
                width: 18px;
                height: 18px;
                accent-color: #11657D;
            }

            .radio-option input[type="radio"]:checked + .radio-label {
                color: #11657D;
                font-weight: 600;
            }

            .radio-option:has(input:checked) {
                border-color: #11657D;
                background: #D8E6ED;
            }

            .likert-scale {
                display: flex;
                justify-content: space-between;
                gap: 4px;
            }

            .likert-option {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                padding: 8px 4px;
                border: 2px solid #ddd;
                border-radius: 8px;
                cursor: pointer;
                flex: 1;
                min-width: 0;
                transition: all 0.2s;
            }

            .likert-option:hover {
                border-color: #11657D;
                background: #EDF1F5;
            }

            .likert-option input[type="radio"] {
                width: 16px;
                height: 16px;
                accent-color: #11657D;
            }

            .likert-option:has(input:checked) {
                border-color: #11657D;
                background: #D8E6ED;
            }

            .likert-number {
                font-weight: 700;
                font-size: 1.2em;
                color: #333;
            }

            .likert-label {
                font-size: max(0.75rem, 0.65em);
                color: #666;
                text-align: center;
                line-height: 1.2;
            }

            .survey-error {
                background: #F9E7E5;
                color: #8E2F26;
                padding: 10px 16px;
                border-radius: 8px;
                margin-bottom: 16px;
                text-align: center;
                font-size: 0.9em;
            }

            .survey-submit-btn {
                width: 100%;
                padding: 14px;
                background: #11657D;
                color: white;
                border: none;
                border-radius: 8px;
                font-size: 1em;
                font-weight: 600;
                cursor: pointer;
                transition: background 0.2s;
            }

            .survey-submit-btn:hover {
                background: #1F4A55;
            }

            .survey-thanks {
                text-align: center;
                padding: 20px;
            }

            .survey-thanks .checkmark {
                display: inline-block;
                width: 60px;
                height: 60px;
                line-height: 60px;
                font-size: 32px;
                background: #11657D;
                color: white;
                border-radius: 50%;
                margin-bottom: 16px;
            }

            .survey-thanks p {
                color: #333;
                font-size: 1.1em;
            }

            @media (max-width: 480px) {
                .paper-micro-survey-content {
                    padding: 16px;
                }

                /* The ENDS keep their anchors. Hiding all
                   five would leave a question stem ("How much did you speak during
                   this activity?") carries no direction, so a narrow screen
                   would show five bare numbers with nothing to say which end meant
                   "a lot". A student could as easily read 1 as most. That is
                   not a layout detail: speakingAmount is the paper arm's
                   self-report turn-balance proxy, and responses given against
                   an unanchored scale are not the same measurement as
                   responses given against an anchored one — mixing them in one
                   variable is what makes it a problem. Anchoring only the
                   endpoints is the standard presentation for a numeric Likert
                   and is what the row has space for. */
                .likert-option:not(:first-child):not(:last-child) .likert-label {
                    display: none;
                }

                .likert-label {
                    font-size: max(0.75rem, 0.6em);
                    line-height: 1.15;
                }

                .likert-option {
                    padding: 10px 8px;
                }
            }
        `;
        document.head.appendChild(style);
    }

    bindEvents() {
        const form = document.getElementById('paper-micro-survey-form');
        if (form) {
            form.addEventListener('submit', (e) => this.handleSubmit(e));
        }
        // The modal has a way out. Once show() runs,
        // a full-screen z-index:10000 overlay stood between the student and
        // every control on the page, and hide() is otherwise reachable only from a
        // VALID submission. A student handed the device by mistake, one who
        // declines to answer — which in a study with minors is a right, not
        // an edge case — or a teacher who picked the wrong week would have
        // one escape: reload the page. On the paper-survey kiosk that also
        // wipes the class/week/station setup back to its defaults, so the next
        // student's response is filed under W1_S1 whatever week it is.
        const close = document.getElementById('paper-micro-survey-close');
        if (close) {
            close.addEventListener('click', () => this.dismiss());
        }
        // Bound to the DOCUMENT, so it must be bound exactly once: the modal
        // element is rebuilt from scratch on every language toggle, and a
        // listener added per rebuild would stack one per toggle.
        if (!this._escBound) {
            this._escBound = true;
            document.addEventListener('keydown', (e) => {
                if (this.isVisible && (e.key === 'Escape' || e.key === 'Esc')) {
                    this.dismiss();
                }
                if (this.isVisible && e.key === 'Tab') {
                    const dialog = document.getElementById('paper-micro-survey-dialog');
                    const first = document.getElementById('paper-micro-survey-close');
                    const last = document.getElementById('paper-micro-survey-form').style.display === 'none'
                        ? first : dialog.querySelector('.survey-submit-btn');
                    const active = document.activeElement;
                    if (!dialog.contains(active) || (e.shiftKey ? active === first || active === dialog : active === last)) {
                        e.preventDefault();
                        (e.shiftKey ? last : first).focus();
                    }
                }
            });
        }
        // The BACKDROP is deliberately inert. The content box is 90% wide on
        // a phone, so the tappable backdrop is a thin strip beside a form
        // someone is thumbing through — dismissing there would lose three
        // answered questions to a stray touch. Two deliberate exits (the
        // button and Escape) are a complete escape route; a third that fires
        // by accident is not an improvement.
    }

    /**
     * Leave without answering. Never fires the completion event.
     *
     * 'paper-micro-survey-complete' is what makes paper-survey.html print
     * "✓ Saved — ready for the next student" and increment its counter, so
     * firing it here would be the old thank-you lie in a new place: a response that
     * does not exist, counted.
     */
    dismiss() {
        if (!this.isVisible) return;
        // Answered and saved, still inside the thank-you delay: the record
        // exists, so closing early must DELIVER the completion rather than
        // report a dismissal. Otherwise the kiosk would say "cancelled" for
        // an answer that is already in localStorage and on its way to
        // Firestore, and then say "saved" 1.5 seconds later.
        if (this._pendingComplete) {
            this._finishComplete();
            return;
        }
        const stationId = this.currentStationId;
        this.hide();
        window.dispatchEvent(new CustomEvent('paper-micro-survey-dismissed', {
            detail: { stationId }
        }));
    }

    /** Hide and hand the saved response to the page. */
    _finishComplete() {
        clearTimeout(this._completeTimer);
        this._completeTimer = null;
        const response = this._pendingComplete;
        this._pendingComplete = null;
        this.hide();
        window.dispatchEvent(new CustomEvent('paper-micro-survey-complete', {
            detail: response
        }));
    }

    /**
     * Show the micro-survey after a station is completed
     * @param {string} stationId - The station identifier. The kiosk passes
     *   `paper_<class>_W<week>_S<station>` (paper-survey.html) — there is no
     *   session here to name it after, and the analysis_longitudinal join
     *   parses exactly that shape.
     * @param {Object} options - studentId: whose answers these are;
     *   twoQuestions: leave out question 1 (a PAPER_SYMMETRIC class)
     */
    show(stationId, options = {}) {
        // Never open on top of an undelivered completion. The kiosk
        // cannot reach show() while the modal is up, but the event is the only
        // record that the previous student finished, and dropping it would
        // leave their "✓ Saved" unprinted.
        if (this._pendingComplete) this._finishComplete();

        this.currentStationId = stationId;

        // Retry stranded responses at the top of each survey. show() is
        // the hook rather than the constructor because paper-survey.html
        // loads the survey component BEFORE it initialises Firebase, so a flush at
        // construction time would always find no app and give up.
        // Fire-and-forget with an explicit catch: every failure inside is
        // already logged, and an un-caught rejection here would be the same
        // dead-end as an un-awaited submit.
        this.flushUnsynced().catch(() => {});

        if (options.studentId) {
            this.currentStudentId = options.studentId;
        }

        const modal = document.getElementById('paper-micro-survey-modal');
        const form = document.getElementById('paper-micro-survey-form');
        const thanks = document.getElementById('survey-thanks');
        const error = document.getElementById('survey-error');

        if (modal && form && thanks) {
            form.reset();
            // A disabled question is not required and not in the form's data.
            this.twoQuestions = !!options.twoQuestions;
            const q1 = form.querySelector && form.querySelector('[data-question="selfSharedInfo"]');
            if (q1) {
                q1.hidden = q1.disabled = this.twoQuestions;
                document.getElementById('paper-micro-survey-subtitle').textContent = this.t(this.twoQuestions ? 'subtitleTwo' : 'subtitle');
            }
            form.style.display = 'block';
            thanks.style.display = 'none';
            error.style.display = 'none';
            modal.style.display = 'block';
            this.isVisible = true;
            // Move keyboard focus into the dialog — the content box carries
            // tabindex="-1" and is named by its heading — and remember where
            // it came from so hide() can hand it back. Without the move, focus
            // stayed on the page behind a full-screen overlay.
            const active = document.activeElement;
            this._restoreFocus = (active && typeof active.focus === 'function') ? active : null;
            const dialog = document.getElementById('paper-micro-survey-dialog');
            if (dialog && typeof dialog.focus === 'function') {
                try { dialog.focus(); } catch (e) { /* focus is best-effort */ }
            }
        }
    }

    hide() {
        const modal = document.getElementById('paper-micro-survey-modal');
        if (modal) {
            modal.style.display = 'none';
            this.isVisible = false;
        }
        // Hand focus back to whatever opened the dialog. The kiosk's own
        // completion/dismissal handlers then move it on to the name box.
        const back = this._restoreFocus;
        this._restoreFocus = null;
        if (back && typeof back.focus === 'function') {
            try { back.focus(); } catch (e) { /* focus is best-effort */ }
        }
    }

    handleSubmit(e) {
        e.preventDefault();

        const form = e.target;
        const formData = new FormData(form);
        const error = document.getElementById('survey-error');

        // The page does not open the questions on such a device; a withdrawal
        // in another tab can come while they are open.
        if (pmsConsentWithdrawn()) {
            error.textContent = this.t('withdrawn');
            error.style.display = 'block';
            return;
        }

        // Validate all questions answered
        const selfSharedInfo = formData.get('selfSharedInfo');
        const speakingAmount = formData.get('speakingAmount');
        const teamDiscussed = formData.get('teamDiscussed');

        if ((!selfSharedInfo && !this.twoQuestions) || !speakingAmount || !teamDiscussed) {
            // The text is set explicitly because the error box is now shared with
            // the save-failure message below; leaving it to the baked-in
            // markup would show "not saved" to a student who simply skipped
            // a question.
            error.textContent = this.t('required');
            error.style.display = 'block';
            return;
        }

        // Build response object
        const response = {
            id: `micro_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
            stationId: this.currentStationId,
            studentId: this.currentStudentId,
            timestamp: new Date().toISOString(),
            // Manipulation Check. Absent where it was not asked, never a "no".
            ...(this.twoQuestions ? {} : { selfSharedInfo: selfSharedInfo === 'true' }),
            // Turn Balance Proxy
            speakingAmount: parseInt(speakingAmount),
            // Collaboration Proxy
            teamDiscussed: teamDiscussed === 'true'
        };
        // Stamped on the local record, so a retry sends the owner the answer
        // was given under. Omitted when there is none (admin-only).
        const owner = pmsOwningTeacherUid();
        if (owner) response.teacherUid = owner;

        // The thank-you is conditional. saveResponse
        // reports whether the answer was actually recorded, because
        // 'paper-micro-survey-complete' is what makes paper-survey.html print
        // "✓ Saved — ready for the next student". Firing that on a failed
        // write would tell a whole class their data was collected when none of it
        // was, and move the kiosk on to the next student.
        if (!this.saveResponse(response)) {
            error.textContent = this.t('saveFailed');
            error.style.display = 'block';
            return;
        }

        // Show thanks message
        form.style.display = 'none';
        document.getElementById('survey-thanks').style.display = 'block';

        // Auto-close after delay. Held on the instance so the close button
        // can deliver it early instead of racing it.
        this._pendingComplete = response;
        this._completeTimer = setTimeout(() => this._finishComplete(), 1500);
    }

    /**
     * Returns whether the response was actually recorded.
     *
     * The caller thanks the student only when this returns true. Two
     * separate failures would otherwise be reported as success:
     *
     *   localStorage.setItem(...)            // throws on a full device
     *
     * an unguarded quota throw would escape saveResponse() and handleSubmit, and
     * take the thank-you, the auto-close and the completion event with it —
     * leaving the student on a frozen form with no message at all. And:
     *
     *   firebase.firestore()...add(response) // never awaited
     *
     * fire-and-forget inside a SYNCHRONOUS try/catch, which cannot see an
     * async rejection (the same dead-catch shape as an un-awaited submit). Offline the promise
     * never settles, so there is nothing to see anyway. The local copy is
     * therefore the record, and is flushed later; without it a station that ran offline would be
     * simply absent from the research data — silently, and only in the paper
     * arm.
     */
    saveResponse(response) {
        // The local record decides whether the answer exists at all.
        const stored = safeParseStored(PMS_LOCAL_KEY, []);
        const entry = Object.assign({}, response, { _synced: false, _tries: 0 });
        if (pmsOwnerSource() !== 'hub') entry._ownPhone = true;
        stored.push(entry);
        try {
            localStorage.setItem(PMS_LOCAL_KEY, JSON.stringify(stored));
        } catch (e) {
            // Deliberately NOT swallowed into a console warning: a failed local
            // save is the one failure that loses the answer outright.
            console.warn('[paper-survey] local save failed:', e);
            return false;
        }

        // Track with LA module if available
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('paper_micro_survey', response);
        }

        this.responses.push(response);

        // Research plumbing — runs in the background so the kiosk moves on at
        // once. Failure is recoverable (the local copy stands and is retried),
        // so it must not gate the student.
        this._syncToCloud(response);
        return true;
    }

    /** A Firestore write promise settles on server ack, or offline never. */
    _withTimeout(promise, ms) {
        let timer;
        return Promise.race([
            promise.finally(() => clearTimeout(timer)),
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('timeout')), ms);
            })
        ]);
    }

    /**
     * Resolves to one of three outcomes, never rejects:
     *   'synced'  — the server acknowledged the write; marked locally.
     *   'timeout' — no ack within PMS_SYNC_TIMEOUT_MS; the network is down.
     *   'failed'  — rejected by the rules, or a
     *               write that could not be started. Only a rejection counts a try.
     */
    _syncToCloud(response) {
        if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) {
            return Promise.resolve('failed');
        }
        // Signed in first (js/kiosk-auth.js): it never rejects, and offline it
        // resolves null, the write fails or times out as it always did, and
        // the answer stays unsynced for the next flush.
        const signedIn = (typeof window !== 'undefined' && typeof window.MARSVET_ensureKioskAuth === 'function')
            ? window.MARSVET_ensureKioskAuth() : Promise.resolve(null);
        return signedIn.then(() => this._writeToCloud(response));
    }

    /** The write itself, once signed in (see _syncToCloud). Same outcomes. */
    _writeToCloud(response) {
        let write;
        try {
            // .doc(id).set(), not .add(). The response already carries a
            // unique id, so a retry re-writes the SAME document instead of
            // filing a second copy of one student's answer into the dataset —
            // and a duplicated turn-balance response is worse for the study
            // than a missing one.
            //
            // The local-only bookkeeping is stripped: firestore.rules pins
            // `paper_micro_surveys` to hasOnly([...seven keys, teacherUid])
            // and rejects the whole document over one extra field.
            const doc = {
                id: response.id,
                stationId: response.stationId,
                studentId: response.studentId,
                timestamp: response.timestamp,
                speakingAmount: response.speakingAmount,
                teamDiscussed: response.teamDiscussed
            };
            // An undefined field is refused by the SDK: a question that was not
            // asked is left out.
            if (typeof response.selfSharedInfo === 'boolean') doc.selfSharedInfo = response.selfSharedInfo;
            // The owner stamp, only when the answer has one: an undefined
            // field is refused by the SDK, and an answer saved before the
            // stamp existed goes up without one (admin-only).
            if (typeof response.teacherUid === 'string' && response.teacherUid) {
                doc.teacherUid = response.teacherUid;
            }
            write = firebase.firestore().collection('paper_micro_surveys').doc(doc.id).set(doc);
        } catch (e) {
            console.warn('[paper-survey] cloud save could not start:', e);
            return Promise.resolve('failed');
        }
        return this._withTimeout(write, PMS_SYNC_TIMEOUT_MS)
            .then(() => {
                this._updateLocal(response.id, (r) => { r._synced = true; });
                return 'synced';
            })
            .catch((e) => {
                console.warn('[paper-survey] cloud save failed, kept for retry:', e && e.message);
                if (e && e.message === 'timeout') return 'timeout';
                this._updateLocal(response.id, (r) => { r._tries = (r._tries || 0) + 1; });
                return 'failed';
            });
    }

    /** Read-modify-write one stored response by id, never throwing. */
    _updateLocal(id, mutate) {
        try {
            const stored = safeParseStored(PMS_LOCAL_KEY, []);
            const entry = stored.find((r) => r && r.id === id);
            if (!entry) return;
            mutate(entry);
            localStorage.setItem(PMS_LOCAL_KEY, JSON.stringify(stored));
            if (entry._synced && this.onSynced) this.onSynced();
        } catch (e) {
            // A full device cannot record the bookkeeping either. The answer
            // itself is already stored; losing a _synced flag only costs a
            // redundant retry.
        }
    }

    /**
     * Retry the responses whose cloud write never landed.
     *
     * Without the retry, "keep the local copy" is just a nicer way of losing the
     * data: nothing in the app ever read `marsvet-paper-micro-surveys` back,
     * and the hub's export reads Firestore only.
     */
    flushUnsynced() {
        // One pass at a time. show() and the 'online' listener both call
        // flushUnsynced(), and two passes over the same queue re-issued every
        // pending write and charged each rejection twice against PMS_MAX_SYNC_TRIES.
        // A caller arriving mid-pass shares the one already running.
        if (this._flushing) return this._flushing;
        this._flushing = this._flushPass().finally(() => { this._flushing = null; });
        return this._flushing;
    }

    /** The pass itself; resolves to the number of responses that synced. */
    async _flushPass() {
        if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) return 0;
        const pending = safeParseStored(PMS_LOCAL_KEY, [])
            .filter((r) => r && r.id && r._synced === false && (r._tries || 0) < PMS_MAX_SYNC_TRIES);
        if (!pending.length) return 0;

        let sent = 0;
        for (const r of pending) {
            // A withdrawal stops the queue too, or answers given before it
            // are sent after it. They are left in place, as the questionnaire
            // page leaves its own.
            if (pmsHeld(r)) continue;
            const outcome = await this._syncToCloud(r);
            if (outcome === 'synced') { sent++; continue; }
            // A timeout pauses the queue. A rejection concerns one answer.
            if (outcome === 'timeout') break;
        }
        return sent;
    }

    /**
     * Get all stored responses
     */
    getResponses() {
        try {
            return safeParseStored('marsvet-paper-micro-surveys', []);
        } catch {
            return [];
        }
    }

    /**
     * Check if a survey has been completed for a station
     */
    hasCompletedSurvey(stationId) {
        const responses = this.getResponses();
        return responses.some(r => r.stationId === stationId);
    }
}

// Create global instance
window.PaperMicroSurvey = new PaperMicroSurvey();

// A kiosk that spent a station offline gets its responses out as soon
// as the room's Wi-Fi returns, without waiting for the next student.
if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('online', () => {
        window.PaperMicroSurvey.flushUnsynced().catch(() => {});
    });
}

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = PaperMicroSurvey;
}
