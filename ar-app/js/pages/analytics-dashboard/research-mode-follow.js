// Part of analytics/teacher-dashboard.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
    // Switched in the hub while this page is open in a tab of its own: follow it
    // (the key in this page's own storage namespace, so the walkthrough's
    // demo never switches the open demo's page).
    window.addEventListener('storage', function (e) {
        var p = (window.MARSVET_DEMO_STORAGE && window.MARSVET_DEMO_STORAGE.prefix) || '';
        if (e.key === p + 'mvet-research-mode') document.body.classList.toggle('mv-research-mode', e.newValue === '1');
    });
