// Part of student-progress.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
    /**
     * Back must not walk the student back into a questionnaire.
     *
     * The Back handler was `if (history.length > 1) { history.back(); }`, on the reasoning
     * that Back should return "wherever they came from". The problem is that
     * one of the places they come from is research-questionnaire.html: the
     * questionnaire's own done-card links here, so Back from the progress page dropped
     * a student straight back into a survey they had just submitted.
     *
     * That is worse than a wrong destination in a study. The wave locks after
     * submission, so what they meet is either a "you have already submitted"
     * card — confusing but harmless — or, on a kiosk with no login where
     * nothing locks, a live form inviting a second response from the same
     * student under the same wave.
     *
     * document.referrer is the only thing that tells us what history.back()
     * would actually do. It is same-origin here (both pages are ours), so it
     * is readable; when it is empty (a cold open, or a browser that withholds
     * it) we fall through to the href, which is the safe default anyway.
     */
    function marsvetProgressBack() {
        try {
            if (history.length <= 1) return true;            // nothing to go back to
            const ref = document.referrer || '';
            // No referrer means we cannot tell where back() would land, and
            // guessing is the whole bug. index.html is a good destination from
            // here, so the unknown case takes it rather than gambling.
            if (!ref) return true;
            // The pages Back must never return to: a questionnaire, and the progress
            // page itself (a tab switch does not change the URL, but a reload
            // via a versioned link can stack an entry).
            if (/research-questionnaire\.html|paper-survey\.html|student-progress\.html/.test(ref)) {
                return true;                                 // let the href win
            }
            history.back();
            return false;
        } catch (e) {
            return true;                                     // href fallback
        }
    }
