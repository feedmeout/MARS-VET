// Part of index.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
    (function () {
        // Guarded: where site data is blocked the localStorage accessor itself
        // throws, which aborted the IIFE before the timer was ever registered.
        var el = 'en';
        try { if (localStorage.getItem('marsvet_language') === 'el') el = 'el'; } catch (e) {}
        var T = {
            msg:   { en: 'Loading is taking longer than usual.', el: 'Η φόρτωση καθυστερεί περισσότερο από το συνηθισμένο.' },
            reload:{ en: 'Reload',          el: 'Επαναφόρτωση' },
            reset: { en: 'Reset & reload',  el: 'Επαναφορά & επαναφόρτωση' },
            resetting: { en: 'Resetting…',  el: 'Επαναφορά…' }
        };
        var shown = false;
        function show() {
            if (shown || window.__marsvetAlive || !document.body) return;
            shown = true;
            var bar = document.createElement('div');
            bar.setAttribute('role', 'alert');
            bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#1E2936;color:#fff;font:600 14px/1.4 system-ui,-apple-system,sans-serif;padding:12px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;box-shadow:0 -2px 8px rgba(0,0,0,.25);';
            var label = document.createElement('span');
            label.style.cssText = 'flex:1 1 200px;';
            label.textContent = T.msg[el];
            var reload = document.createElement('button');
            reload.textContent = T.reload[el];
            reload.style.cssText = 'background:#fff;color:#1E2936;border:none;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer;';
            reload.onclick = function () { location.reload(); };
            var reset = document.createElement('button');
            reset.textContent = T.reset[el];
            reset.style.cssText = 'background:transparent;color:#fff;border:1px solid rgba(255,255,255,.5);border-radius:8px;padding:8px 14px;font-weight:600;cursor:pointer;';
            reset.onclick = function () {
                reset.textContent = T.resetting[el]; reset.disabled = true; reload.disabled = true;
                (async function () {
                    try {
                        if ('serviceWorker' in navigator) {
                            var rs = await navigator.serviceWorker.getRegistrations();
                            await Promise.all(rs.map(function (r) { return r.unregister(); }));
                        }
                        if (window.caches) {
                            var ks = await caches.keys();
                            await Promise.all(ks.map(function (k) { return caches.delete(k); }));
                        }
                        try { localStorage.clear(); } catch (e) {}
                        try { sessionStorage.clear(); } catch (e) {}
                    } catch (e) {}
                    location.reload();
                })();
            };
            bar.appendChild(label); bar.appendChild(reload); bar.appendChild(reset);
            document.body.appendChild(bar);
        }
        setTimeout(show, 15000);
    })();
