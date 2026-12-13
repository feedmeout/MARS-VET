// Part of student-progress.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
    (function() {
        let currentVersion = null;
        async function check() {
            try {
                const r = await fetch('version.json?_=' + Date.now(), { cache: 'no-store' });
                if (!r.ok) return;
                const d = await r.json();
                if (!currentVersion) { currentVersion = d.v; }
                else if (d.v !== currentVersion) {
                    document.getElementById('update-banner')?.classList.add('show');
                }
            } catch(e) {}
        }
        setTimeout(check, 3000);
        setInterval(check, 2 * 60 * 1000);
    })();
