/**
 * MARS-VET — First-time student tour step definitions
 *
 * The TOUR_STEPS array drives MarsTour (window.MarsTour.start). Each
 * step targets a DOM selector that must exist on the landing screen
 * defined in ar-app/index.html. The titleKey / bodyKey are resolved
 * by the host's translator (window.i18nT) against login-i18n.js so
 * EN/EL toggle works without re-rendering the step definitions.
 *
 * Step 5 has `interactive: true` so the spotlight passes pointer
 * events through to the Start button — the tour ends when the
 * student actually taps it (the spec singles the tap out as the natural
 * close gesture for a first-time tour).
 *
 * If a target selector becomes stale (the landing screen markup
 * changes, an element is removed by a feature flag, etc.), MarsTour
 * gracefully falls back to a centred welcome card for that step —
 * the tour never crashes the app.
 */
window.TOUR_STEPS = [
    {
        target: null,
        centred: true,
        titleKey: 'tour.s1.title',
        bodyKey: 'tour.s1.body'
    },
    {
        target: '#language-toggle-btn',
        placement: 'bottom',
        // The page hides the floating toggle while the tour runs (it shares
        // the top-right corner with the Skip pill). The body class re-shows
        // it for the duration of the language step ALONE — without it the spotlight would
        // anchor to a display:none element, i.e. a zero rect at the top-LEFT
        // corner. The matching CSS also drops the Skip pill below the toggle.
        bodyClass: 'ms-tour-lang-step',
        titleKey: 'tour.s2.title',
        bodyKey: 'tour.s2.body'
    },
    {
        target: '#a11y-settings',
        placement: 'top',
        titleKey: 'tour.s3.title',
        bodyKey: 'tour.s3.body'
    },
    {
        // The step talks about subject AND role, so it spotlights the
        // wrapper around both selects — not just .role-selection.
        target: '.subject-role-group',
        placement: 'right',
        square: true,
        titleKey: 'tour.s4.title',
        bodyKey: 'tour.s4.body'
    },
    {
        target: '#start-btn',
        placement: 'top',
        square: true,
        interactive: true,
        titleKey: 'tour.s5.title',
        bodyKey: 'tour.s5.body'
    }
];
