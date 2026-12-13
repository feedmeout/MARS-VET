// Part of hub.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
    (function() {
        const CHECK_INTERVAL = 2 * 60 * 1000; // Check every 2 minutes
        // The build the PAGE was deployed as (stamped into the meta by
        // bump-version.mjs). Compared against the freshly-fetched version.json so
        // a page served stale from the SW cache is caught on load — not only when
        // version.json changes WHILE the tab is open.
        const PAGE_BUILD = (document.querySelector('meta[name="marsvet-build"]') || {}).content || 'dev';
        let currentVersion = null;
        let dismissed = false;

        // The newest deploy id the PROFILE has ever seen. Without it, "a new
        // version has been deployed" was decided purely by PAGE_BUILD (a static
        // stamp) against version.json, with no notion of history — so a
        // first-ever visit on a fresh profile popped the update banner at a
        // teacher who had never loaded ANY earlier build. That happens for real:
        // version.json is fetched no-store so it is always current, while
        // hub.html can still be served from a CDN/browser/service-worker cache
        // stamped with the previous deploy.
        const SEEN_BUILD_KEY = 'marsvet-hub-seen-build';
        function readSeenBuild() {
            try { return localStorage.getItem(SEEN_BUILD_KEY); } catch (e) { return null; }
        }
        function rememberSeenBuild(v) {
            try { if (v) localStorage.setItem(SEEN_BUILD_KEY, v); } catch (e) { /* private mode / quota */ }
        }
        // Read ONCE, here, and never re-read: the first poll of the page load
        // writes the key, so re-reading would make the very next poll (2 min
        // later) look like a genuine update and pop the banner anyway.
        // If localStorage is unavailable the flag stays true for every load, which
        // errs toward silence rather than toward a false "new version" claim —
        // the in-tab "version.json changed while you were open" path below is
        // unaffected either way.
        const FIRST_EVER_VISIT = readSeenBuild() === null;

        function shortId(v) {
            if (!v) return '';
            const dash = String(v).lastIndexOf('-');
            return dash > -1 ? String(v).slice(dash + 1) : String(v);
        }

        // User-facing version label. The exact deploy id `v`
        // ("2026-07-12T06:46:01Z-63e494c") is still used verbatim for the
        // staleness comparison in paintBadge; here we show a clean product
        // version plus a human date — no commit sha, which teachers found
        // noisy. 'dev' and unexpected shapes pass through / fall back to the
        // version alone.
        const APP_VERSION = 'v1.0';
        function friendlyBuild(v) {
            if (!v || v === 'dev') return String(v || 'dev');
            const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
            if (!m) return APP_VERSION;
            const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            const day = String(Number(m[3]));
            const mon = months[Number(m[2]) - 1] || m[2];
            if (window.MarsI18n && MarsI18n.lang() === 'el') {
                return `${APP_VERSION} · ${MarsI18n.formatDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), { day: 'numeric', month: 'short', year: 'numeric' })}`;
            }
            return `${APP_VERSION} · ${day} ${mon} ${m[1]}`;
        }

        // Show the running build id; if it's behind the deployed one, turn the
        // badge into a red "stale — reload" prompt and pop the update banner.
        // NOTE: staleness is still decided on the EXACT `v` string; only the
        // label is prettified.
        function paintBadge(deployedV) {
            const badge = document.getElementById('build-badge');
            if (!badge) return;
            const stale = PAGE_BUILD !== 'dev' && deployedV && PAGE_BUILD !== deployedV;
            badge.style.display = '';
            badge.title = hubT('hub.build.title', 'Running build — click to reload');
            if (stale) {
                badge.textContent = hubT('hub.build.stale', '⟳ Update — {build} available').replace('{build}', friendlyBuild(deployedV));
                badge.style.background = '#B3261E';
                badge.style.borderColor = '#B3261E';
                badge.style.color = '#fff';
                // A first-ever visit is not an update. The banner claims "A new
                // version has been deployed" — a statement about a CHANGE — and
                // the profile has no earlier build to have changed from, so
                // saying it is simply false. The badge still turns red: "your
                // page is behind, click to reload" is true and actionable even
                // on a first load. From the second visit on the banner behaves
                // exactly as before, which is what keeps a page served stale
                // from the service-worker cache detectable (the reason the
                // marsvet-build stamp exists at all).
                if (!FIRST_EVER_VISIT) showUpdateBanner();
            } else {
                badge.textContent = hubT('hub.build.label', 'Build {build}').replace('{build}', friendlyBuild(PAGE_BUILD !== 'dev' ? PAGE_BUILD : deployedV));
                badge.style.background = 'rgba(18,26,36,0.06)';
                badge.style.borderColor = 'rgba(18,26,36,0.12)';
                badge.style.color = 'var(--text-muted)';
            }
        }

        // The badge in the teacher's language after a switch, too.
        let lastDeployedV = null;
        document.addEventListener('marsvet-language-changed', () => {
            if (lastDeployedV) { try { paintBadge(lastDeployedV); } catch (_) {} }
        });

        async function checkForUpdate() {
            if (dismissed) return;
            try {
                const resp = await fetch('version.json?_=' + Date.now(), { cache: 'no-store' });
                if (!resp.ok) return;
                const data = await resp.json();
                paintBadge(data.v);
                lastDeployedV = data.v;
                // Record what we just saw so the NEXT page load knows the
                // profile has been here. Written even when the page is stale:
                // the teacher has now been shown the red badge for the current deploy.
                rememberSeenBuild(data.v);
                if (currentVersion === null) {
                    // First load — store current version
                    currentVersion = data.v;
                } else if (data.v !== currentVersion) {
                    // Version changed while the tab was open — show banner
                    showUpdateBanner();
                }
            } catch (e) {
                // Silently ignore (offline, etc.)
            }
        }

        function showUpdateBanner() {
            const banner = document.getElementById('update-banner');
            if (banner) banner.classList.add('show');
        }

        window.dismissUpdate = function() {
            dismissed = true;
            const banner = document.getElementById('update-banner');
            if (banner) banner.classList.remove('show');
        };

        // Check immediately (paints the build badge / catches a stale page on
        // load), then poll.
        checkForUpdate();
        setInterval(checkForUpdate, CHECK_INTERVAL);
    })();
