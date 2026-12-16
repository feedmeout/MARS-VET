/**
 * MARS-VET — First-time student tour step definitions
 *
 * The TOUR_STEPS array drives MarsTour (window.MarsTour.start). Each
 * step targets a DOM selector that must exist on the landing screen
 * defined in ar-app/index.html. The titleKey / bodyKey are resolved
 * by the host's translator (window.i18nT) against login-i18n.js so
 * EN/EL toggle works without re-rendering the step definitions.
 *
 * Step 5 closes on Start. A missing target leaves its card at the top of the landing page.
 */
window.TOUR_STEPS = [
    {
        target: null,
        titleKey: 'tour.s1.title',
        bodyKey: 'tour.s1.body'
    },
    {
        target: '#language-toggle-btn',
        titleKey: 'tour.s2.title',
        bodyKey: 'tour.s2.body'
    },
    {
        target: '#a11y-settings',
        titleKey: 'tour.s3.title',
        bodyKey: 'tour.s3.body'
    },
    {
        // The step covers both selects.
        target: '.subject-role-group',
        titleKey: 'tour.s4.title',
        bodyKey: 'tour.s4.body'
    },
    {
        target: '#start-btn',
        interactive: true,
        titleKey: 'tour.s5.title',
        bodyKey: 'tour.s5.body'
    }
];
