/**
 * MARS-VET Offline Manager
 *
 * Handles service worker registration, offline detection,
 * and UI indicators for network status.
 */

// safeParseStored, the guarded read of a JSON value in localStorage, is
// MV.json.parseStored in js/shared/mv-core.js.

const OfflineManager = {
    // State
    isOnline: navigator.onLine,
    serviceWorkerRegistration: null,
    isInitialized: false,
    // The database's free quota for the day is used up and something waits (limitReached).
    limit: false,

    /**
     * Initialize offline manager
     */
    async init() {
        // Create offline indicator UI
        this.createOfflineIndicator();

        // Set up network status listeners
        this.setupNetworkListeners();

        // Register service worker
        await this.registerServiceWorker();

        // when the writing-screen becomes the active screen
        // (via app.js#showScreen toggling the `active` class) and the
        // user is offline, render the .ms-state-offline card. The watcher
        // is class-mutation only — cheap and doesn't poll the network.
        this._watchWritingScreenActivation();

        this.isInitialized = true;
    },

    /**
     * Set up a MutationObserver on the writing screen so we know when
     * the student opens it. Combined with updateOfflineIndicator() the
     * .ms-state-offline card appears whenever both conditions hold:
     * writing screen visible AND offline.
     */
    _watchWritingScreenActivation() {
        const writingScreen = document.getElementById('writing-screen');
        if (!writingScreen || typeof MutationObserver === 'undefined') return;
        const observer = new MutationObserver(() => {
            // Only react to active-class toggles
            this.updateWritingTaskOfflineState();
        });
        observer.observe(writingScreen, { attributes: true, attributeFilter: ['class'] });
    },

    /**
     * Create offline indicator UI element
     */
    createOfflineIndicator() {
        // Check if already exists
        if (document.getElementById('offline-indicator')) return;

        const indicator = document.createElement('div');
        indicator.id = 'offline-indicator';
        indicator.className = 'offline-indicator';
        // Announced: a screen-reader user is otherwise never told they went
        // offline — the red bar is the only signal, and it is visual.
        indicator.setAttribute('role', 'status');
        indicator.setAttribute('aria-live', 'polite');
        indicator.innerHTML = `
            <span class="offline-indicator-icon"><span class="micon micon-wifi-off" aria-hidden="true"></span></span>
            <span>${this._statesT('offline.banner', "You're offline. Changes will sync when connection is restored.")}</span>
        `;

        document.body.insertBefore(indicator, document.body.firstChild);

        // The indicator's rules (hidden until .visible) live in
        // app-styles.css. Pages that load the offline manager without that
        // stylesheet — the scene viewer, the questionnaire — rendered the
        // div as a PERMANENT plain-text line at the top of every session,
        // online or not. Detect the miss at runtime and inject the same
        // rules.
        if (!document.getElementById('offline-indicator-fallback-style')) {
            let styled = false;
            try { styled = getComputedStyle(indicator).position === 'sticky'; } catch (_) {}
            if (!styled) {
                const st = document.createElement('style');
                st.id = 'offline-indicator-fallback-style';
                st.textContent = `
                    .offline-indicator { position: sticky; top: 0; flex: none; grid-row: 1; pointer-events: none; background: #B3261E; color: white; padding: 8px 16px; text-align: center; font-size: 0.85rem; z-index: 9999; display: none; }
                    .offline-indicator.visible { display: block; }
                    .offline-indicator.at-limit { background: #3E4A57; }
                    .offline-indicator-icon { margin-right: 8px; }
                `;
                (document.head || document.documentElement).appendChild(st);
            }
        }

        // Update visibility based on current state
        this.updateOfflineIndicator();
    },

    /**
     * Update offline indicator visibility
     */
    updateOfflineIndicator() {
        const indicator = document.getElementById('offline-indicator');
        if (indicator) {
            const atLimit = !!(this.isOnline && this.limit);
            if (this._limitAsked !== undefined) {
                const icon = indicator.querySelector('.micon');
                if (icon) icon.className = 'micon ' + (atLimit ? 'micon-clock' : 'micon-wifi-off');
                indicator.classList.toggle('at-limit', atLimit);
            }
            if (atLimit) {
                const label = indicator.querySelector(':scope > span:not(.offline-indicator-icon)');
                if (label) label.textContent = this._limitText();
                indicator.classList.add('visible');
            } else if (this.isOnline) {
                indicator.classList.remove('visible');
            } else {
                // Re-resolve the copy on every show — the banner is created
                // once at init, and the user may have flipped EN/EL since.
                const label = indicator.querySelector(':scope > span:not(.offline-indicator-icon)');
                if (label) label.textContent = window.app?._draftSaveFailed
                    ? this._statesT('offline.unsaved', "You're offline. Keep the report open.")
                    : this._statesT('offline.banner', "You're offline. Changes will sync when connection is restored.");
                indicator.classList.add('visible');
                // navigator.onLine saying false is a CLAIM, not a fact — on
                // Windows a VPN or virtual adapter, a sleep-resume, or a
                // network the OS flags "no internet" all report offline while
                // the connection works. And because the app shell is fully
                // precached, everything keeps working during the false alarm —
                // so the one thing the user actually sees is the offline banner,
                // wrongly telling them they are offline. Verify before we keep
                // saying it.
                this._confirmOffline();
            }
        }
        // Render / clear the designed .ms-state-offline card when the user is
        // on the writing task screen (the only place where being offline
        // actually impacts what they're doing). The top-of-page indicator
        // above keeps showing on every screen as a quiet status badge.
        this.updateWritingTaskOfflineState();
    },

    /**
     * Show or hide the designed .ms-state-offline card on the writing
     * task screen — only when the screen is active and the user is
     * offline. Removes the card on reconnect.
     */
    updateWritingTaskOfflineState() {
        if (!window.MarsStates) return;
        const writingScreen = document.getElementById('writing-screen');
        if (!writingScreen) return;
        this._limitBySubmit();
        let host = document.getElementById('writing-offline-state');
        if (!this.isOnline && writingScreen.classList.contains('active')) {
            if (!host) {
                host = document.createElement('div');
                host.id = 'writing-offline-state';
                host.style.cssText = 'margin: 16px auto 0;';
                const content = writingScreen.querySelector('.writing-content') || writingScreen;
                content.insertBefore(host, content.firstChild);
            }
            if (window.app?._draftSaveFailed) {
                window.MarsStates.renderStateCard(host, 'offline', {
                    title: this._statesT('writing.autosaveError', 'Could not save — storage full'),
                    body: this._statesT('app.draftSaveQuotaFull',
                        'Could not save your draft — your device storage may be full. Free up some space or copy your response somewhere safe.')
                });
                return;
            }
            window.MarsStates.renderStateCard(host, 'offline', {
                eyebrow: this._statesT('state-offline.eyebrow', 'Offline · saved locally'),
                title:   this._statesT('state-offline.title',
                    "Your work is safe — it will sync when you are back online"),
                body:    this._statesT('state-offline.body',
                    "You can keep writing. Your team's response is held on the device, and it will upload automatically the moment the connection returns.")
            });
        } else if (host) {
            host.remove();
        }
    },

    /**
     * The browser claims we are offline — check against reality with a real
     * request. /version.json is the one path that BYPASSES the service worker
     * (sw.js returns before respondWith for it, so nothing can answer from a
     * cache): if the fetch succeeds, the network demonstrably works and the
     * claim was false. Single-flight so a stuck banner doesn't stack probes.
     */
    _confirmOffline() {
        if (this._offlineProbe) return this._offlineProbe;
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(), 8000);
        const probe = fetch('/version.json?connectivity-probe=' + Date.now(), { cache: 'no-store', signal: stop.signal })
            // School Wi-Fi can return a sign-in page with status 200.
            .then(r => r.ok ? r.json() : null)
            .then(data => !!(data && data.v), () => false)
            .then(reached => {
                if (this._offlineProbe !== probe) return;
                if (reached && !this.isOnline) {
                    // Actually online: clear the banner and run the same
                    // recovery path a real 'online' event would have run
                    // (flushes the queued writes too).
                    this.isOnline = true;
                    this.updateOfflineIndicator();
                    this.onNetworkRestored();
                }
                return reached;
            })
            .finally(() => {
                clearTimeout(timer);
                if (this._offlineProbe === probe) this._offlineProbe = null;
            });
        this._offlineProbe = probe;
        return probe;
    },

    /**
     * A page heard from the database that the day's free quota is used up
     * (resource-exhausted). Firestore keeps each write on the device and sends
     * it by itself once the quota is back, at 10:00 in Greece, but only while
     * the app is open: the student is told to open it again, for as long as
     * something waits.
     */
    limitReached() {
        if (this._limitAsked) return;
        let waits = null;
        try { waits = window.firebase.firestore().waitForPendingWrites(); } catch (e) { return; }
        this._limitAsked = true;
        const over = () => { this._limitAsked = this.limit = false; this.updateOfflineIndicator(); };
        // With nothing waiting this answers at once, and nothing is said.
        const show = setTimeout(() => { this.limit = true; this.updateOfflineIndicator(); }, 500);
        waits.then(() => { clearTimeout(show); over(); }, () => { clearTimeout(show); over(); });
    },

    /**
     * A write from the report's page, to the document `ref`. At the limit it
     * waits in the queue and nobody hears of it, so where it has no answer
     * after 20 seconds though the phone has a network, one read asks why. The
     * writes that follow meanwhile ask nothing.
     */
    watchWrite(write, ref) {
        if (this._watching) return;
        this._watching = true;
        const rest = () => { this._watching = false; };
        const ask = setTimeout(() => {
            if (!this.isOnline || this._limitAsked) { rest(); return; }
            ref.firestore.runTransaction((tx) => tx.get(ref))
                .catch((err) => { if (err?.code === 'resource-exhausted') this.limitReached(); })
                .then(rest, rest);
        }, 20000);
        const answered = () => { clearTimeout(ask); rest(); };
        write.then(answered, answered);
    },

    /**
     * The same words right under the Submit bar: the line at the top scrolls
     * away with the page, and it is after Submit that a student asks whether
     * the report has gone.
     */
    _limitBySubmit() {
        const bar = document.getElementById('writing-actions');
        let note = document.getElementById('writing-limit-note');
        if (!bar || !this.isOnline || !this.limit) { note?.remove(); return; }
        if (!note) {
            note = document.createElement('p');
            note.id = 'writing-limit-note';
            note.style.cssText = 'background:#E9EDF1; border-left:4px solid #3E4A57; border-radius:8px; padding:10px 14px; margin:12px 0; color:#2B3440; font-size:0.95rem; line-height:1.45;';
            bar.insertAdjacentElement('afterend', note);
        }
        note.textContent = this._limitText();
    },

    /** Before 10:00 in the morning the day's quota is back the same morning. */
    _limitText() {
        return new Date().getHours() < 10
            ? this._statesT('offline.limitMorning',
                'The app has reached its limit for now. Your work is safe on the device. To send it, open the app on the same device after 10:00.')
            : this._statesT('offline.limit',
                'The app has reached its limit for today. Your work is safe on the device. To send it, open the app on the same device tomorrow after 10:00.');
    },

    // The LoginI18n lookup (MV.i18n.makeT, js/shared/mv-core.js).
    _statesT(key, fallback) {
        return MV.i18n.makeT(MV.i18n.loginMap, {
            lang: MV.i18n.loginLang,
            // scene-viewer.html has no LoginI18n; it ships a page-local i18nT
            // shim instead (see its DECISION_I18N table). Without the fallback
            // the offline banner and reconnect toast rendered English inside
            // Greek sessions on the page students spend most of their time on.
            onMissingKey: (k, f) => (typeof window.i18nT === 'function' ? window.i18nT(k, f) : f),
        })(key, fallback);
    },

    /**
     * Set up network status listeners
     */
    setupNetworkListeners() {
        window.addEventListener('online', () => {
            this._offlineProbe = null;
            this.isOnline = true;
            this.updateOfflineIndicator();
            this.onNetworkRestored();
        });

        window.addEventListener('offline', () => {
            this._offlineProbe = null;
            this.isOnline = false;
            this.updateOfflineIndicator();
            this.onNetworkLost();
        });

        // The online/offline events are delivered only to a tab that is awake
        // to hear them — a laptop that slept through the transition (or a tab
        // backgrounded during a VPN flip) misses the event and keeps the STALE
        // state forever: the banner sticks saying "offline" on a machine that
        // has been back online for an hour. Re-read the flag whenever the tab
        // comes back to the foreground, and take the same paths the missed
        // event would have taken.
        const resync = () => {
            const now = navigator.onLine;
            if (now === this.isOnline) {
                if (!now) this._confirmOffline();
                return;
            }
            const apply = () => {
                // Re-checked: the probe below is asynchronous, and a real
                // online/offline event may have moved the state meanwhile.
                if (now === this.isOnline) return;
                this.isOnline = now;
                this.updateOfflineIndicator();
                if (now) this.onNetworkRestored(); else this.onNetworkLost();
            };
            if (now) { this._offlineProbe = null; apply(); return; }
            // navigator.onLine === false is the same unverified CLAIM that
            // _confirmOffline() exists for. On a machine where the probe has
            // already proved it wrong (VPN, virtual adapter, sleep-resume),
            // trusting it here flipped the state offline on every tab return:
            // banner, network_lost, probe, network_restored, "Back online!"
            // toast — the whole cycle, on every focus, for the entire lesson.
            // Verify first; only a failed probe takes the offline path.
            this._confirmOffline().then(reached => { if (reached === false) apply(); });
        };
        window.addEventListener('focus', resync);
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) resync();
        });
    },

    /**
     * Handle network restored
     */
    async onNetworkRestored() {
        // Log event
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('network_restored', {
                timestamp: new Date().toISOString()
            });
        }

        // Trigger sync
        if (this.serviceWorkerRegistration && 'sync' in this.serviceWorkerRegistration) {
            try {
                await this.serviceWorkerRegistration.sync.register('marsvet-sync');
            } catch (error) {
                console.warn('Background sync registration failed:', error);
            }
        }

        // Process any local offline queue
        this.processLocalQueue();

        // Show brief reconnected message
        this.showReconnectedMessage();
    },

    /**
     * Handle network lost
     */
    onNetworkLost() {
        // Log event (will be queued)
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('network_lost', {
                timestamp: new Date().toISOString()
            });
        }
    },

    /**
     * Show reconnected message
     */
    showReconnectedMessage() {
        const message = document.createElement('div');
        message.className = 'reconnected-message';
        message.setAttribute('role', 'status');
        message.setAttribute('aria-live', 'polite');
        const label = document.createElement('span');
        label.textContent = window.app?._draftSaveFailed
            ? this._statesT('offline.retrySave', 'Back online. Save your draft again.')
            : this._statesT('offline.reconnected', 'Back online! Your work is being synced.');
        message.appendChild(label);
        message.style.cssText = `
            position: fixed;
            bottom: 20px;
            left: 50%;
            transform: translateX(-50%);
            background: #11657D;
            color: white;
            padding: 12px 24px;
            border-radius: 8px;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
            z-index: 10000;
            animation: slideUp 0.3s ease-out;
        `;

        document.body.appendChild(message);

        // Remove after 3 seconds
        setTimeout(() => {
            message.style.animation = 'slideDown 0.3s ease-out';
            setTimeout(() => message.remove(), 300);
        }, 3000);
    },

    /**
     * Register service worker
     */
    async registerServiceWorker() {
        if (!('serviceWorker' in navigator)) {
            console.warn('Service workers not supported');
            return false;
        }

        try {
            this.serviceWorkerRegistration = await navigator.serviceWorker.register('/sw.js', {
                scope: '/'
            });


            // Handle updates
            this.serviceWorkerRegistration.addEventListener('updatefound', () => {
                const newWorker = this.serviceWorkerRegistration.installing;
                // An update only if an older worker served the page when this one was found:
                // Safari sets the controller before it reports 'installed', even on a first install.
                const wasControlled = !!navigator.serviceWorker.controller;

                newWorker.addEventListener('statechange', () => {
                    if (newWorker.state === 'installed' && wasControlled) {
                        // New version available
                        this.showUpdateAvailable();
                    }
                });
            });

            // Actively poll for a new service worker instead of relying on the
            // browser's default 24-hour update check. The poll is what makes a
            // deploy visible to a user who has the app open — combined with
            // the sw.js network-first fetch strategy, it means updates land
            // without the user having to clear storage or reopen in incognito.
            const UPDATE_CHECK_MS = 60 * 1000; // every 60s
            setInterval(() => {
                if (this.serviceWorkerRegistration) {
                    this.serviceWorkerRegistration.update().catch(err => {
                        console.warn('[OfflineManager] SW update() failed:', err);
                    });
                }
            }, UPDATE_CHECK_MS);

            // Also check as soon as the user refocuses the tab — catches the
            // "user walked away, came back 10 minutes later" case without
            // waiting for the next 60-second tick.
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible' && this.serviceWorkerRegistration) {
                    this.serviceWorkerRegistration.update().catch(err => {
                        console.warn('[OfflineManager] SW update() on visibilitychange failed:', err);
                    });
                }
            });

            return true;
        } catch (error) {
            console.error('Service worker registration failed:', error);
            return false;
        }
    },

    /**
     * Show update available notification
     */
    showUpdateAvailable() {
        // The update prompt must not describe a decision the user does not have.
        //
        // sw.js calls skipWaiting() at the end of install and clients.claim()
        // on activate, so a new worker NEVER enters the `waiting` state — it
        // takes over as soon as it installs. By the time the notification
        // renders, the update has already been applied to the worker.
        //
        // So `registration.waiting` is always null and the reload does all
        // the work of applying the update.
        //
        // The auto-activation is deliberate (see the polling comment above —
        // it is what makes a deploy reach a student who has the app open, and
        // it stops a class being split across two builds mid-session). So the
        // prompt does not offer a choice that is not real: it says
        // what is actually true. The worker is updated; the PAGE still
        // holds the old HTML and JS until it reloads.
        // One banner, dismissible. Appending a copy on every updatefound
        // would stack banners (two deploys during one long session), and with no dismiss affordance a student
        // mid-task would have to either reload or work around a fixed overlay.
        const existing = document.querySelector('.update-notification');
        if (existing) return;
        const notification = document.createElement('div');
        notification.className = 'update-notification';
        notification.setAttribute('role', 'status');
        notification.innerHTML = `
            <span>${this._statesT('update.applied', 'Updated in the background. Reload to finish.')}</span>
            <button data-on-click="OfflineManager.applyUpdate(this.parentElement)">${this._statesT('update.reload', 'Reload')}</button>
            <button type="button" aria-label="${this._statesT('update.dismiss', 'Not now')}"
                data-on-click="this.parentElement.remove()"
                style="background: transparent; color: #B6C0CA; border: none; font-size: 1.1em; cursor: pointer; padding: 4px 6px;">✕</button>
        `;
        // On the AR page it stands at the top of the findings panel, in the
        // page's flow, like the camera's notice: in the corner it lay over
        // More, Decide and, on a small phone, the open clue's answers.
        const findings = document.getElementById('inspection-findings');
        notification.style.cssText = `
            background: #121A24;
            color: white;
            padding: 16px 20px;
            border-radius: 6px;
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 12px;
            box-sizing: border-box;
        ` + (findings ? `
            flex: none;
            margin: 0 0 8px;
            border: 1px solid rgba(247, 249, 251, 0.16);
        ` : `
            position: fixed;
            bottom: 20px;
            right: 20px;
            max-width: calc(100vw - 40px);
            box-shadow: 0 4px 20px rgba(18, 26, 36, 0.4);
            z-index: 10000;
        `);

        const button = notification.querySelector('button');
        button.style.cssText = `
            background: white;
            color: #121A24;
            border: none;
            padding: 8px 16px;
            border-radius: 6px;
            font-weight: 600;
            cursor: pointer;
        `;

        if (findings) {
            const guide = document.getElementById('cam-guide-dock');
            findings.insertBefore(notification, guide && guide.parentNode === findings ? guide.nextSibling : findings.firstChild);
        } else {
            document.body.appendChild(notification);
        }
    },

    /**
     * Apply service worker update
     */
    applyUpdate(notificationElement) {
        // The postMessage is kept, and is deliberately NOT the load-
        // bearing part. Today `waiting` is always null because sw.js skips
        // waiting on install, so the call is a no-op; if that ever changes, or a
        // browser defers the skip, the call still promotes the waiting worker
        // before the reload. The reload is what the user is actually promised.
        if (this.serviceWorkerRegistration?.waiting) {
            this.serviceWorkerRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        if (notificationElement) notificationElement.remove();
        window.location.reload();
    },

    /**
     * Queue data for offline sync
     */
    /**
     * Drain the offline queue that actually exists.
     *
     * OfflineManager keeps no queue of its own. The writing screen promises
     * "We're holding your team's response on this device, and it will upload
     * automatically the moment the connection returns." A private queue
     * backed by the service worker could not keep that promise: sw.js's
     * processOfflineQueue needs a url, method and body, which a raw analytics
     * event does not carry.
     *
     * The promise is kept by two mechanisms, and this method drives the one
     * that needs driving:
     *
     *   - Firestore offline persistence, so a write made offline
     *     survives a reload or a backgrounded tab; and
     *   - FirebaseService's own offlineQueue, which catches writes that fail
     *     outright, persists them to localStorage, and re-sends them. That is
     *     what covers the case the row is really about — a browser where
     *     IndexedDB is unavailable (Safari Private Browsing), where
     *     persistence cannot help.
     *
     * Delegating, not reimplementing: one queue, one drain, and the
     * reconnect signal the module already owns.
     */
    async processLocalQueue() {
        try {
            if (window.FirebaseService &&
                typeof window.FirebaseService.processOfflineQueue === 'function') {
                await window.FirebaseService.processOfflineQueue();
            }
        } catch (error) {
            // The queue persists itself, so a failed drain retries on the next
            // reconnect rather than losing what it was holding.
            console.warn('[Offline] Could not drain the offline queue:', error);
        }
    },

    /**
     * Get cache status from service worker.
     *
     * Console diagnostic: nothing in the app calls it. It is the only sender
     * of sw.js's GET_CACHE_STATUS message, kept so an operator can ask a
     * device how many files its worker actually holds.
     */
    async getCacheStatus() {
        return new Promise((resolve, reject) => {
            if (!navigator.serviceWorker.controller) {
                resolve({ error: 'No active service worker' });
                return;
            }

            const messageChannel = new MessageChannel();
            messageChannel.port1.onmessage = (event) => {
                resolve(event.data);
            };

            navigator.serviceWorker.controller.postMessage(
                { type: 'GET_CACHE_STATUS' },
                [messageChannel.port2]
            );

            // Timeout after 5 seconds
            setTimeout(() => {
                resolve({ error: 'Timeout' });
            }, 5000);
        });
    },

    /**
     * Check if currently online.
     *
     * The VERIFIED state, not navigator.onLine: `this.isOnline` is what the
     * connectivity probe and the resync above keep honest, and AND-ing the raw
     * flag back in reported "offline" on exactly the machines where the probe
     * had just proved the flag wrong. (No caller in the app today; kept as the
     * public answer to the question.)
     */
    checkOnline() {
        return this.isOnline;
    }
};

// Add CSS animation for reconnected message
const style = document.createElement('style');
style.textContent = `
    @keyframes slideUp {
        from {
            opacity: 0;
            transform: translateX(-50%) translateY(20px);
        }
        to {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }
    }
    @keyframes slideDown {
        from {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }
        to {
            opacity: 0;
            transform: translateX(-50%) translateY(20px);
        }
    }
`;
document.head.appendChild(style);

// BOOT ON readyState, NOT ON DOMContentLoaded.
//
// index.html USED TO defer a third-party scanner library from unpkg. With
// that origin HUNG rather than refused — dropped packets, which is the
// ordinary behaviour of a school content filter, not an exotic failure — the
// document reached "interactive" (every same-origin script had run) but
// DOMContentLoaded NEVER fired, because it waits on deferred scripts.
// Gating on it meant no service worker registration and no offline indicator
// on that phone for the entire lesson, with no error anywhere to say so.
// That deferred tag went with the QR scanner (index.html now loads no deferred script at
// all); the readyState gate stays because any future deferred third-party
// script would recreate the hazard exactly.
//
// A bare `if (document.readyState === 'loading')` guard is NOT enough: the script
// is a classic same-origin tag that executes mid-parse, so readyState is
// always 'loading' when it registers. The readystatechange listener is the
// part that does the work. Same distinction boot-watchdog.js documents.
(function bootOfflineManager() {
    var started = false;
    function start() {
        if (started) return;
        started = true;
        OfflineManager.init();
    }
    function onReady() { if (document.readyState !== 'loading') start(); }
    document.addEventListener('readystatechange', onReady);
    document.addEventListener('DOMContentLoaded', start);   // belt and braces
    onReady();
})();

// Export for use
window.OfflineManager = OfflineManager;

// The handlers of the markup this file writes (js/event-actions.js): each
// key is the text of one of its data-on-<event> attributes, and the function
// under it runs that text, with `this` the element and `event` the event.
if (typeof window !== 'undefined' && window.MVActions) window.MVActions.define({
    "OfflineManager.applyUpdate(this.parentElement)": function (event) {
        OfflineManager.applyUpdate(this.parentElement)
    },
    "this.parentElement.remove()": function (event) {
        this.parentElement.remove()
    },
});
