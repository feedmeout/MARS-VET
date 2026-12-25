// ============================================================================
// MARS-VET — AR Hotspot Binding Module
// ============================================================================
// Purpose: Make AR load-bearing for the PhD research design by turning the
// AR scene into an OBSERVATION TOOL. Students must tap hotspots on the AR
// scene to log spatial observations; those taps then become required inputs
// to the Phase-3 writing task. The tap binding is the single mechanism that
// differentiates AR_ASYM / AR_SYM from PAPER_ASYM / PAPER_SYM on an
// affordance level — paper cannot capture tap coordinates, marker-anchored
// interactions, or time-to-first-tap.
//
// Data source of truth:  scenarios-data.js -> location.content.hotspots[]
// Visual anchor point:   AR scene markers with
//                        class="hotspot clickable" data-hotspot-id="..."
// Writing form gate:     app.js showWritingTask() / submitWritingTask()
// Analytics:             window.LA.logHotspotTap / logHotspotObservationSet
//
// Week-1 scope: HVAC walk-in cooler, HVAC condenser, Tourism VIP arrival,
// Tourism room assignment. Weeks 2-6 extend by adding hotspots[] arrays to
// the respective locations in scenarios-data.js.
// ============================================================================

(function (global) {
    'use strict';

    const STATE = {
        currentLocationKey: null,   // e.g. "hvac-refrigeration-01::walk_in_cooler"
        hotspots: [],                // definitions from scenarios-data.js
        tapped: new Map(),           // hotspotId -> {timestamp, role, order, position}
        unplaced: [],                // saved taps kept for the teacher's story (opts.keepUnplaced)
        tapOrder: 0,
        condition: null,             // "AR_ASYM" | "PAPER_ASYM" | "AR_SYM" | "PAPER_SYM"
        // What decides the VISIBLE set when it differs from the condition:
        // the viewer passes it for a student with no research arm whose
        // class is on Shared information. Null means the condition decides.
        // Never logged as a condition; the events carry `visibility`.
        visibilityCondition: null,
        role: null,                  // "navigator" | "narrator" | "recorder" | "critic"
        // Every role the student's seat holds (a team of two or three pairs
        // roles, TeamComposition.seatsFor). Decides visibility only; the
        // events keep `role`, the role picked. Null means [role].
        seatRoles: null,
        locationStartedAt: null,
        listeners: new Set(),        // change subscribers (UI panels)
    };

    /**
     * Initialise the hotspot session for a given location.
     * Called by app.js when a student enters a station.
     */
    function loadLocation(scenarioId, locationId, hotspots, role, condition, opts) {
        const key = `${scenarioId}::${locationId}`;
        // A language toggle re-runs loadLocation() for the SAME location and
        // role purely to re-render localised labels. That re-arm must not
        // restart the time-to-first-tap clock (msSinceLocationStart is
        // measured from locationStartedAt) nor log another location-start:
        // each toggle must not re-base the research measure and add a
        // spurious start row to the analytics stream.
        const rearm = STATE.currentLocationKey === key &&
            STATE.role === (role || 'navigator');
        STATE.currentLocationKey = key;
        STATE.hotspots = Array.isArray(hotspots) ? hotspots.slice() : [];
        STATE.tapped = new Map();
        STATE.unplaced = [];
        STATE.saveFailed = false;
        STATE.tapOrder = 0;
        STATE.role = role || 'navigator';
        STATE.condition = condition || 'AR_ASYM';
        STATE.visibilityCondition = (opts && opts.visibilityCondition) || null;
        STATE.seatRoles = (opts && Array.isArray(opts.seatRoles) && opts.seatRoles.length)
            ? opts.seatRoles.slice() : null;
        if (!rearm) STATE.locationStartedAt = Date.now();

        // Guest = fresh each attempt: on a genuine new-scene entry (the viewer
        // passes opts.resetForGuest; NOT on a language flip) wipe any saved taps
        // for the location, so a returning guest — or the next student on a
        // shared device — starts clean instead of seeing pre-ticked rings. A
        // logged-in (consented) student keeps their progress. The report page
        // never passes opts.resetForGuest, so the cross-page "N/N observed" gate
        // still reads what the scene wrote during the visit.
        if (opts && opts.resetForGuest && isGuestIdentity()) {
            try { obsStore().removeItem(tappedStorageKey()); } catch (_) { /* ignore */ }
        }
        // Restore previously-tapped observations for the location so
        // that navigating back/forward between scenes preserves the
        // student's progress instead of forcing them to re-tap
        // every ring.
        restoreTappedFromStorage(!!(opts && opts.keepUnplaced));

        // In paper conditions we still build the observation set, but we do
        // NOT bind click handlers or render 3D hotspots — the observation
        // list is exposed through the writing form only (emulating a
        // printed worksheet), which preserves 2x2 parity at the data level.
        if (isARCondition()) {
            bindClickHandlers();
            applyRoleVisibility();
        } else {
            hideAllHotspotEntities();
        }

        // 2D scene viewer always binds DOM click handlers if present
        if (document.querySelector('.scene-hotspot[data-hotspot-id]')) {
            bindDOMClickHandlers();
            applyDOMRoleVisibility();
        }

        notify();

        if (!rearm && global.LA && typeof global.LA.logHotspotLocationStart === 'function') {
            global.LA.logHotspotLocationStart({
                locationKey: STATE.currentLocationKey,
                hotspotCount: visibleForRole().length,
                role: STATE.role,
                condition: STATE.condition,
                visibility: visibilityLabel(),
            });
        }
    }

    // ── Local persistence of tapped hotspots per (scenario, location) ──
    // Keyed by STATE.currentLocationKey so each location has its own
    // set. Rehydrated on loadLocation and re-applied to DOM in
    // applyTappedVisualsFromState().
    // Observation/findings persistence backend: ONE localStorage store for
    // everyone (obsStore below), so progress is durable and resumes across
    // browser sessions for a logged-in (consented) student. A guest does not
    // get a different store — a guest's clean slate comes from the
    // resetForGuest wipe in loadLocation (a fresh scene entry clears that
    // entry's saved taps), so the next student on a shared device starts
    // without pre-ticked clues while the same-tab scene-viewer → report
    // navigation still sees them (the "N/N observed" gate). Shared with the
    // findings band via ARHotspots.obsStore so both layers agree.
    // Identity check for the guest reset above (loadLocation's resetForGuest
    // wipe) and, exported as ARHotspots.isGuest, for the findings band's
    // per-entry wipe in Findings.setScene. obsStore() itself never reads it.
    // Logged-in == research consent given with data collection on; everyone
    // else (declined / guest flag / no decision yet) is treated as a guest.
    function isGuestIdentity() {
        try {
            if (global.localStorage && localStorage.getItem('marsvet_guest_mode') === 'true') return true;
            var c = global.localStorage && JSON.parse(localStorage.getItem('marsvet_research_consent') || 'null');
            if (c && c.dataCollection === true && !c.declined && !c.revoked) return false;
        } catch (_) { /* storage blocked */ }
        return true;
    }
    function obsStore() {
        // One durable store (localStorage) for everyone. It is shared across
        // same-origin tabs, so the teacher's "Reset sandbox" and the consent
        // "delete my data" wipe (both localStorage) reliably clear it, and the
        // cross-page report gate reads it. A guest / testing run gets a clean
        // slate via the per-entry reset in loadLocation — not a separate store
        // (sessionStorage is per-tab, so a teacher reset can't reach it).
        return global.localStorage;
    }
    function tappedStorageKey() {
        return 'mvet:tapped:' + (STATE.currentLocationKey || '');
    }
    function persistTappedToStorage() {
        try {
            var payload = Array.from(STATE.tapped.entries()).map(function (kv) {
                return [kv[0], {
                    id: kv[1].id,
                    timestamp: kv[1].timestamp,
                    order: kv[1].order,
                    role: kv[1].role,
                }];
            }).concat(STATE.unplaced);
            obsStore().setItem(tappedStorageKey(), JSON.stringify(payload));
            STATE.saveFailed = false;
        } catch (_) { STATE.saveFailed = true; }
    }
    function restoreTappedFromStorage(keepUnplaced) {
        try {
            var raw = obsStore().getItem(tappedStorageKey());
            if (!raw) return;
            var parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return;
            // A stored id whose SCENE changed identity still names the
            // same physical point. The bucket key is
            // `mvet:tapped:<scenarioId>::<locationId>`, so everything in it
            // already belongs to the location; only the scene-doc prefix can
            // move. It did move: owner-keying rewrote every custom scene's doc
            // id from `cs__<scenario>__<loc>` to `cs__<uid>__<scenario>__<loc>`,
            // and the hotspot ids derive from it (`<sceneDocId>__h<n>`). Without
            // the remap a teacher's first re-publish silently orphaned every
            // tap a student had already made: isObservationComplete() compares
            // the restored ids against the live ones, finds no overlap, and the
            // "All observations complete → Next" gate RE-CLOSES on students who
            // had finished the location. Match on the trailing `__h<n>`, which
            // is the point's real identity within a location.
            //
            // An entry that still matches nothing is DROPPED, not carried. It
            // is not merely inert: the whole map is written back by
            // persistTappedToStorage, so a dead id would live in the bucket
            // forever, and STATE.tapped.size is reported as `totalTapped` on
            // hotspot_observation_set — a 4-hotspot scene would export 8. Its
            // `order` is excluded from the tapOrder high-water mark for the
            // same reason: hotspot_tap.order is documented as "monotonically
            // increasing per location", and seeding it from a deleted
            // hotspot's order starts the next student's sequence mid-count.
            //
            // Until the teacher's stories are read (keepUnplaced), the page
            // shows the built-in story, whose points are not those of a
            // teacher's own picture. An entry that matches nothing then is
            // not counted either, but stays in the bucket (STATE.unplaced)
            // for the teacher's story, which comes a moment later.
            var liveIds = Object.create(null);
            var liveBySuffix = Object.create(null);
            (STATE.hotspots || []).forEach(function (h) {
                var hid = String(h.id || '');
                if (!hid) return;
                liveIds[hid] = true;
                var m = /__h(\d+)$/.exec(hid);
                if (m) liveBySuffix[m[1]] = hid;
            });

            var reconciled = false;
            parsed.forEach(function (entry) {
                var id = String(entry[0] == null ? '' : entry[0]);
                var rec = entry[1] || {};
                if (!liveIds[id]) {
                    var sm = /__h(\d+)$/.exec(id);
                    var remapped = sm ? liveBySuffix[sm[1]] : null;
                    if (!remapped && keepUnplaced) { STATE.unplaced.push(entry); return; }
                    reconciled = true;
                    if (!remapped) return;      // no such point any more — drop it
                    id = remapped;
                }
                STATE.tapped.set(id, {
                    id: id,
                    timestamp: rec.timestamp || Date.now(),
                    role: rec.role || STATE.role,
                    order: rec.order || (STATE.tapOrder + 1),
                    msSinceLocationStart: 0,
                });
                if (typeof rec.order === 'number' && rec.order > STATE.tapOrder) {
                    STATE.tapOrder = rec.order;
                }
            });
            // Heal the bucket whenever anything was remapped OR dropped — not
            // merely when the COUNT changed. A pure rename (the common case:
            // every id re-prefixed, none removed) leaves the count identical,
            // so a size comparison would re-derive the same mapping on every
            // load forever and leave the pre-fix ids sitting in storage.
            if (reconciled) persistTappedToStorage();
            // Re-apply visuals (tapped → green check) once the scene
            // viewer has rendered its DOM hotspot divs.
            setTimeout(applyTappedVisualsFromState, 0);
        } catch (_) { /* corrupt storage: ignore */ }
    }
    function applyTappedVisualsFromState() {
        STATE.tapped.forEach(function (_rec, id) {
            var node = document.querySelector('.scene-hotspot[data-hotspot-id="' + CSS.escape(id) + '"]');
            if (node) markNodeVisual(node, true);
        });
    }

    function isARCondition() {
        const c = STATE.condition || '';
        return c.indexOf('AR_') === 0 || c === 'AR_ASYMMETRIC' || c === 'AR_SYMMETRIC';
    }

    function isAsymCondition(condition) {
        return String(condition || '').indexOf('_ASYM') !== -1;
    }

    function isAsymmetric() {
        return isAsymCondition(STATE.condition);
    }

    /**
     * THE visibility predicate: does a seat holding `role` see `item` under
     * `condition`? The one function every surface of the information
     * asymmetry asks: the scene-viewer markers, the AR overlay rings
     * (ar-overlay.js visibleToRole), the required-observation total
     * (getObservationState, through visibleSubset) and the student's
     * briefing (app.js _sharedInformation). The whole manipulation lives
     * here, so moving a class between the asymmetric and the symmetric
     * condition changes one value and nothing else.
     *
     *   condition  what decides the visible set: the research arm, or the
     *              value a surface resolved without one ('CLASS_SHARED' for
     *              a class on Shared information, 'PRACTICE_SHARED' for the
     *              training scenario, 'TOUR_SHARED' for a non-student tour).
     *              ASYMMETRIC (a value carrying '_ASYM'): an item with a
     *              roleVisibility list is visible to those roles only (the
     *              jigsaw). Any other value is SYMMETRIC: every role sees
     *              every item, the arm's defining property.
     *   item       a hotspot, or any role-keyed item ({ roleVisibility:
     *              [role] } for a role's briefing). No list, or an empty
     *              one, is everyone's.
     *   role       the role picked, or every role the seat holds: in a team
     *              of two or three one student holds a pair
     *              (TeamComposition.seatsFor) and sees what either role sees.
     */
    function isVisibleTo(item, role, condition) {
        if (!isAsymCondition(condition)) return true;
        const rv = item && item.roleVisibility;
        if (!Array.isArray(rv) || rv.length === 0) return true;
        const roles = Array.isArray(role) ? role : [role];
        return roles.some((r) => rv.indexOf(r) !== -1);
    }

    /**
     * The hotspots the predicate shows the seat, in authored order. Pure, so
     * the scene renderers apply the exact subset getObservationState()
     * counts: the rendered markers, the overlay rings and the
     * required-observation total agree by construction in BOTH arms.
     */
    function visibleSubset(hotspots, role, condition) {
        const list = Array.isArray(hotspots) ? hotspots.slice() : [];
        return list.filter((h) => isVisibleTo(h, role, condition));
    }

    function visibleForRole() {
        return visibleSubset(STATE.hotspots, STATE.seatRoles || STATE.role, STATE.visibilityCondition || STATE.condition);
    }

    // What the student was actually shown, for the telemetry: 'role' when
    // the roleVisibility jigsaw applied, 'shared' when every role saw the
    // full set. Recorded beside `condition`, which stays the arm (or the
    // AR_ASYM default), so an analysis can tell a role-filtered AR_ASYM row
    // from one whose class shared everything.
    function visibilityLabel() {
        return isAsymCondition(STATE.visibilityCondition || STATE.condition) ? 'role' : 'shared';
    }

    /**
     * Attach click handlers to <a-entity class="hotspot" data-hotspot-id="..."/>
     * elements inside whatever <a-marker> is currently visible.
     */
    function bindClickHandlers() {
        const nodes = document.querySelectorAll('.hotspot[data-hotspot-id]');
        console.log('[ARHotspots] bindClickHandlers: found', nodes.length, 'hotspot entities');
        nodes.forEach((node) => {
            // Prevent double-binding across re-entries.
            if (node.__hotspotBound) return;
            node.__hotspotBound = true;
            node.addEventListener('click', function (evt) {
                const hotspotId = node.getAttribute('data-hotspot-id');
                console.log('[ARHotspots] click event on hotspot:', hotspotId);
                handleTap(hotspotId, node, evt);
            });
        });
    }

    /**
     * Attach click handlers to DOM div elements with class .scene-hotspot
     * for the 2D scene viewer (no A-Frame).
     */
    function bindDOMClickHandlers() {
        const nodes = document.querySelectorAll('.scene-hotspot[data-hotspot-id]');
        console.log('[ARHotspots] bindDOMClickHandlers: found', nodes.length, 'scene-hotspot elements');
        nodes.forEach((node) => {
            if (node.__hotspotBound) return;
            node.__hotspotBound = true;
            node.addEventListener('click', function () {
                const hotspotId = node.getAttribute('data-hotspot-id');
                console.log('[ARHotspots] DOM click on scene-hotspot:', hotspotId);
                handleTap(hotspotId, node);
            });
        });
        applyDOMRoleVisibility();
    }

    /**
     * Show/hide hotspot entities based on current role in ASYM condition.
     */
    function applyRoleVisibility() {
        const visibleIds = new Set(visibleForRole().map((h) => h.id));
        const nodes = document.querySelectorAll('.hotspot[data-hotspot-id]');
        nodes.forEach((node) => {
            const id = node.getAttribute('data-hotspot-id');
            const shouldShow = !STATE.currentLocationKey || visibleIds.has(id);
            node.setAttribute('visible', shouldShow ? 'true' : 'false');
        });
    }

    /**
     * Show/hide DOM scene-hotspot elements based on current role in ASYM condition.
     * Uses style.display instead of A-Frame's visible attribute.
     */
    function applyDOMRoleVisibility() {
        const visibleIds = new Set(visibleForRole().map((h) => h.id));
        const nodes = document.querySelectorAll('.scene-hotspot[data-hotspot-id]');
        nodes.forEach((node) => {
            const id = node.getAttribute('data-hotspot-id');
            const shouldShow = !STATE.currentLocationKey || visibleIds.has(id);
            node.style.display = shouldShow ? '' : 'none';
        });
    }

    function hideAllHotspotEntities() {
        const nodes = document.querySelectorAll('.hotspot[data-hotspot-id]');
        nodes.forEach((node) => node.setAttribute('visible', 'false'));
    }

    /**
     * Student tapped a hotspot in AR. Record the event, update the visual
     * state, log analytics, and notify the writing-form panel so its
     * checklist can re-render.
     */
    function handleTap(hotspotId, node) {
        console.log('[ARHotspots] handleTap called:', hotspotId);
        const def = STATE.hotspots.find((h) => h.id === hotspotId);
        if (!def) {
            console.warn('[ARHotspots] handleTap: no definition for', hotspotId);
            return;
        }

        // The order the telemetry row is ABOUT, captured before the entry goes.
        // An unmark was logged with STATE.tapOrder, the running counter, which
        // by then belongs to whichever hotspot was tapped LAST: tapping h1 then
        // h2 then untapping h1 wrote "h1, order 2". Tap order is a sequencing
        // measure, so a row naming another hotspot's position is wrong data.
        const existingTap = STATE.tapped.get(hotspotId);
        let rowOrder;
        if (existingTap) {
            // Second tap on the same hotspot unmarks it — students can
            // correct an accidental tap.
            rowOrder = existingTap.order;
            STATE.tapped.delete(hotspotId);
            markNodeVisual(node, false);
        } else {
            STATE.tapOrder += 1;
            rowOrder = STATE.tapOrder;
            STATE.tapped.set(hotspotId, {
                id: hotspotId,
                timestamp: Date.now(),
                role: STATE.role,
                order: STATE.tapOrder,
                msSinceLocationStart: Date.now() - (STATE.locationStartedAt || Date.now()),
            });
            markNodeVisual(node, true);
        }
        // Persist after every tap so back/forward navigation restores
        // progress for the current (scenario, location) pair.
        persistTappedToStorage();

        if (global.LA && typeof global.LA.logHotspotTap === 'function') {
            global.LA.logHotspotTap({
                locationKey: STATE.currentLocationKey,
                hotspotId,
                marked: STATE.tapped.has(hotspotId),
                order: rowOrder,
                role: STATE.role,
                condition: STATE.condition,
                visibility: visibilityLabel(),
                expectedDiagnosis: def.expectedDiagnosis && (def.expectedDiagnosis.en || def.expectedDiagnosis),
            });
        }

        notify();

        // If all required hotspots are now tapped, emit a completion event
        // that the writing form listens for to unlock submission.
        if (isObservationComplete()) {
            if (global.LA && typeof global.LA.logHotspotObservationSet === 'function') {
                global.LA.logHotspotObservationSet({
                    locationKey: STATE.currentLocationKey,
                    totalTapped: STATE.tapped.size,
                    durationMs: Date.now() - (STATE.locationStartedAt || Date.now()),
                    role: STATE.role,
                    condition: STATE.condition,
                    visibility: visibilityLabel(),
                });
            }
        }
    }

    /**
     * Apply visual feedback to a hotspot entity when marked/unmarked.
     * On mark: ring turns bright green, shrinks to 0.7, flashes briefly,
     * and shows a checkmark, which makes the change unmistakable on a
     * small phone screen.
     */
    function markNodeVisual(node, marked) {
        if (node.dataset && node.dataset.sceneViewer) {
            // DOM-based visual feedback for 2D scene viewer
            node.classList.toggle('tapped', marked);
            return;
        }
        try {
            var ring = node.querySelector('.hotspot-marker');
            if (ring && ring.setAttribute) {
                ring.setAttribute('color', marked ? '#38f090' : '#f6ad55');
                ring.setAttribute('opacity', marked ? '1' : '0.85');
                ring.setAttribute('scale', marked ? '0.7 0.7 0.7' : '1 1 1');

                if (marked) {
                    // Flash: quick opacity pulse so the change is eye-catching
                    ring.setAttribute('animation__flash', {
                        property: 'opacity',
                        from: 1, to: 0.3,
                        dur: 150,
                        dir: 'alternate',
                        loop: 2,
                        easing: 'easeInOutQuad'
                    });
                    // Remove flash animation after it completes
                    setTimeout(function() {
                        try { ring.removeAttribute('animation__flash'); } catch(e) {}
                    }, 700);
                } else {
                    try { ring.removeAttribute('animation__flash'); } catch(e) {}
                }
            }

            // Show/hide a checkmark text entity above the ring
            var check = node.querySelector('.hotspot-check');
            if (!check && marked && ring) {
                check = document.createElement('a-text');
                check.classList.add('hotspot-check');
                check.setAttribute('value', '\u2713');
                check.setAttribute('color', '#38f090');
                check.setAttribute('align', 'center');
                check.setAttribute('position', '0 0 0.05');
                check.setAttribute('width', '3');
                check.setAttribute('font', 'monoid');
                node.appendChild(check);
            } else if (check) {
                check.setAttribute('visible', marked ? 'true' : 'false');
            }
        } catch (e) {
            // A-Frame attribute juggling can throw during early init; swallow.
        }
    }

    /**
     * True when the student has tapped every required hotspot visible to
     * their role. Gates the writing-form submit button.
     */
    function isObservationComplete() {
        // Every clue a role can SEE must be observed — not just the ones flagged
        // `required`. An "optional" clue still shows as a marker, so unlocking the
        // report while it sat unanswered read as "the report appeared with a clue
        // not answered". Requiring all visible clues keeps the markers, the count
        // and the report gate in agreement.
        const visible = visibleForRole();
        if (visible.length === 0) return true;
        return visible.every((h) => STATE.tapped.has(h.id));
    }

    /**
     * Snapshot of current observation state — consumed by the writing
     * form's required-observations panel and by submission payloads.
     */
    function getObservationState() {
        const visible = visibleForRole();
        return {
            locationKey: STATE.currentLocationKey,
            // Did the module ever LOAD a location?
            //
            // A page that never called loadLocation (index.html, where the
            // observation gate is off) has an empty visible set, and an empty
            // set trivially satisfies isObservationComplete() — so the state object
            // reported `complete: true, markedTotal: 0` while measuring
            // nothing at all. The submission logger believed it and wrote a
            // fabricated "observations complete, zero taps" row, with a null
            // locationKey, for every writing submission in the study.
            // Callers that RECORD anything must check `loaded` first.
            loaded: !!STATE.currentLocationKey,
            saveFailed: STATE.saveFailed,
            role: STATE.role,
            condition: STATE.condition,
            total: visible.length,
            requiredTotal: visible.filter((h) => h.required !== false).length,
            markedTotal: visible.filter((h) => STATE.tapped.has(h.id)).length,
            markedRequired: visible.filter((h) => h.required !== false && STATE.tapped.has(h.id)).length,
            complete: isObservationComplete(),
            items: visible.map((h) => ({
                id: h.id,
                label: h.label,
                observationPrompt: h.observationPrompt,
                visualStyle: h.visualStyle || 'neutral',
                required: h.required !== false,
                marked: STATE.tapped.has(h.id),
                markOrder: STATE.tapped.has(h.id) ? STATE.tapped.get(h.id).order : null,
                tapTimestamp: STATE.tapped.has(h.id) ? STATE.tapped.get(h.id).timestamp : null,
                vocabularyLink: h.vocabularyLink || null,
                reportFieldKey: h.reportFieldKey || null,
            })),
        };
    }

    /**
     * Exported for the writing-task submission payload.
     */
    function getTapLog() {
        return Array.from(STATE.tapped.values()).sort((a, b) => a.order - b.order);
    }

    /**
     * Subscribe a callback to observation-state changes (writing form
     * checklist uses subscribe() to rerender on each tap).
     */
    function subscribe(cb) {
        if (typeof cb === 'function') STATE.listeners.add(cb);
        return () => STATE.listeners.delete(cb);
    }

    function notify() {
        const snap = getObservationState();
        STATE.listeners.forEach((cb) => {
            try { cb(snap); } catch (e) { /* isolate listener errors */ }
        });
    }

    /**
     * Reset observation state — called when moving to the next location.
     */
    function reset() {
        STATE.currentLocationKey = null;
        STATE.hotspots = [];
        STATE.tapped = new Map();
        STATE.unplaced = [];
        STATE.saveFailed = false;
        STATE.tapOrder = 0;
        STATE.locationStartedAt = null;
        notify();
    }

    /**
     * For the paper condition: a student "simulates" observation by
     * checking items on the writing form directly, which keeps the same
     * data schema across all 2x2 arms.
     */
    function markByIdFromPaperForm(hotspotId) {
        if (isARCondition()) return; // AR condition must tap in 3D, not click form
        const def = STATE.hotspots.find((h) => h.id === hotspotId);
        if (!def) return;
        // The order the telemetry row is ABOUT, captured before the entry goes.
        // An unmark is logged with the order captured here, not with STATE.tapOrder
        // (the running counter, which by then belongs to whichever hotspot was
        // marked LAST: ticking h1 then h2 then unticking h1 would write "h1, order
        // 2"). Tap order is a sequencing measure, so a row naming another hotspot's
        // position is simply wrong. Same rule in the AR tap path above.
        const existing = STATE.tapped.get(hotspotId);
        let rowOrder;
        if (existing) {
            rowOrder = existing.order;
            STATE.tapped.delete(hotspotId);
        } else {
            STATE.tapOrder += 1;
            rowOrder = STATE.tapOrder;
            STATE.tapped.set(hotspotId, {
                id: hotspotId,
                timestamp: Date.now(),
                role: STATE.role,
                order: STATE.tapOrder,
                msSinceLocationStart: Date.now() - (STATE.locationStartedAt || Date.now()),
                source: 'paper_form',
            });
        }
        // Persist, exactly as the AR tap path does and for the same
        // reason it gives ("so back/forward navigation restores progress for
        // the current (scenario, location) pair"). The paper path did not, so
        // a PAPER student who ticked their observations and then navigated — to the
        // writing task and back, or a reload — came back to an empty
        // checklist and had to tick every item again. Measured: after two
        // ticks the observation store held nothing at all.
        persistTappedToStorage();

        if (global.LA && typeof global.LA.logHotspotTap === 'function') {
            global.LA.logHotspotTap({
                locationKey: STATE.currentLocationKey,
                hotspotId,
                marked: STATE.tapped.has(hotspotId),
                order: rowOrder,
                role: STATE.role,
                condition: STATE.condition,
                visibility: visibilityLabel(),
                source: 'paper_form',
            });
        }

        notify();

        // And report a completed set, as the AR path does. markByIdFromPaperForm()
        // exists so the two arms share a data schema ("preserves 2x2
        // parity at the data level"), and hotspot_observation_set was the one
        // event only one arm could ever emit: a PAPER team that ticked every
        // required item produced no completion row, so in the raw stream their
        // observation set never closed. Emitted on the tick that completes it,
        // same as the AR arm, so the two are counted the same way.
        if (isObservationComplete()) {
            if (global.LA && typeof global.LA.logHotspotObservationSet === 'function') {
                global.LA.logHotspotObservationSet({
                    locationKey: STATE.currentLocationKey,
                    totalTapped: STATE.tapped.size,
                    durationMs: Date.now() - (STATE.locationStartedAt || Date.now()),
                    role: STATE.role,
                    condition: STATE.condition,
                    visibility: visibilityLabel(),
                    source: 'paper_form',
                });
            }
        }
    }

    // Public API
    global.ARHotspots = {
        loadLocation,
        reset,
        obsStore,
        isGuest: isGuestIdentity,
        getObservationState,
        retrySave() { if (STATE.saveFailed) persistTappedToStorage(); },
        getTapLog,
        isObservationComplete,
        subscribe,
        markByIdFromPaperForm,
        // THE visibility predicate and the filter built on it (see above):
        // scene renderers use visibleSubset so what they draw always equals
        // what getObservationState() requires; the overlay rings and the
        // briefing ask isVisibleTo.
        isVisibleTo,
        visibleSubset,
        bindDOMClickHandlers,
        // scene-illustration renderer (see helpers below).
        renderSceneIllustration,
        getSceneIdForLocation,
        getRealSceneThumbId,
        loadScenesSpec,
        // For debugging in DevTools:
        _state: STATE,
    };

    // ====================================================================
    // SCENE ILLUSTRATIONS
    // ====================================================================
    //
    // Renders the 800×500 SVG scenes from /assets/scenes/ into the
    // location-intro screen (and a 160×100 thumb variant into the
    // scenarios list). The hotspot positions + EN/EL labels come from
    // the spec at /assets/scenes-spec.json — the single copy production
    // fetches.
    //
    // Wiring intentionally keeps the SCENE-level hotspot rendering
    // separate from the AR/paper hotspot logic above: scene hotspots
    // are decorative + i18n labels on the intro screen, the AR hotspots
    // are the load-bearing observation tool inside the camera view.
    // They happen to share the .scene-hotspot class because the visual
    // language is the same.

    let _scenesSpec = null;
    let _scenesSpecPromise = null;

    /**
     * Fetch (and cache) the scenes-spec.json. Returns the full spec
     * object, or null on network/parse failure (caller falls back to
     * the text-only intro).
     */
    function loadScenesSpec() {
        if (_scenesSpec) return Promise.resolve(_scenesSpec);
        if (_scenesSpecPromise) return _scenesSpecPromise;
        const url = 'assets/scenes-spec.json';
        _scenesSpecPromise = fetch(url, { cache: 'force-cache' })
            .then((res) => res.ok ? res.json() : null)
            .then((spec) => {
                _scenesSpec = spec;
                return spec;
            })
            .catch((err) => {
                console.warn('[ARHotspots] scenes-spec fetch failed:', err);
                return null;
            });
        return _scenesSpecPromise;
    }

    /**
     * Heuristic mapping from (specialisation, week) → sceneId.
     * The spec only ships 3 scenes per specialisation; weeks 4+ wrap.
     * Locations 1 and 2 of the same week share a scene (the
     * illustration is a station-level diagram, not a location-level
     * snapshot).
     */
    function getSceneIdForLocation(specialisation, week) {
        const w = Math.max(1, parseInt(week, 10) || 1);
        const order = {
            'hvac-refrigeration': ['hvac-walk-in-cooler', 'hvac-condenser-rooftop', 'hvac-service-panel'],
            'tourism': ['tourism-hotel-reception', 'tourism-restaurant-dining', 'tourism-kitchen-pass']
        };
        const ordered = order[specialisation];
        if (!ordered) return null;
        return ordered[(w - 1) % ordered.length];
    }

    // Map a built-in scenario id to its location-0 scene illustration file
    // (under images/scenes/). Used for the scenario-card thumbnail so each card
    // shows its ACTUAL, unique scene instead of a generic placeholder repeated
    // across weeks. Returns null for registry/custom subjects (caller falls back).
    function getRealSceneThumbId(scenarioId) {
        const map = {
            'week0-ministry-01': 'week0-ministry-01_calibration_office',
            'hvac-refrigeration-01': 'hvac-refrigeration-01_walk_in_cooler',
            'hvac-refrigeration-02': 'hvac-refrigeration-02_freezer_interior',
            'hvac-refrigeration-03': 'hvac-refrigeration-03_technician_view',
            'hvac-refrigeration-04': 'hvac-refrigeration-04_outdoor_unit_area',
            'hvac-refrigeration-05': 'hvac-refrigeration-05_walk-in-cooler',
            'hvac-refrigeration-06': 'hvac-refrigeration-06_server-room',
            'tourism-01': 'tourism-01_tourism_01_loc1',
            'tourism-02': 'tourism-02_tourism_02_loc1',
            'tourism-03': 'tourism-03_tourism_03_loc1',
            'tourism-04': 'tourism-04_tourism_04_loc1',
            'tourism-05': 'tourism-05_tourism_05_loc1',
            'tourism-06': 'tourism-06_tourism_06_loc1'
        };
        if (map[scenarioId]) return map[scenarioId];
        // An extension scenario (library content outside the six-week
        // sequence) needs no entry above: its card shows the illustration its
        // first location names, so a new one is data only.
        try {
            const data = window.SCENARIOS_DATA || {};
            for (const key of Object.keys(data)) {
                const list = (data[key] && data[key].scenarios) || [];
                const s = list.find((x) => x && x.id === scenarioId);
                if (!s || s.extension !== true) continue;
                const img = s.locations && s.locations[0] && s.locations[0].sceneImage;
                const m = /^images\/scenes\/([\w-]+)\.svg$/.exec(String(img || ''));
                return m ? m[1] : null;
            }
        } catch (e) { /* no catalogue on the page: no thumbnail */ }
        return null;
    }

    /**
     * Render the scene illustration into a host element. Builds the
     * .scene-frame + .scene-hotspots + 4 .scene-hotspot dots from the
     * spec. Each dot carries data-hotspot-id (so the existing
     * bindDOMClickHandlers picks it up if loadLocation has run) and
     * data-done when the corresponding STATE.tapped entry exists.
     *
     * Calls i18n.applyLoginLanguage() on the just-rendered dots so the
     * EN/EL labels resolve immediately.
     *
     * @param {HTMLElement|string} host — container element (or selector)
     * @param {string|object} sceneId — id in scenes-spec.json, OR an inline
     *   scene object of the same shape ({id, path, title, hotspots[{n,x,y,
     *   label}]}). The inline form is how teacher-authored customScenes
     *   render through the same function (CustomScenes.toSpecScene) — the
     *   builder's live preview and the student app reuse it so what the
     *   teacher sees IS what students get.
     * @param {object} opts
     *   .lang   — 'en' | 'el' (defaults to LoginI18n's current choice)
     *   .doneIds — Array<string> hotspot ids already inspected
     *   .onHotspot(n, hotspot) — optional click handler; if absent, the
     *     dot is purely decorative (the AR-hotspot tap path lives
     *     inside the AR view, not here).
     */
    function renderSceneIllustration(host, sceneId, opts = {}) {
        const el = (typeof host === 'string') ? document.querySelector(host) : host;
        if (!el || !sceneId) return Promise.resolve(null);
        // Inline scene object (custom scene / preview) — skip the spec fetch.
        if (typeof sceneId === 'object') {
            const inline = sceneId;
            if (!inline.id || !inline.path) {
                el.innerHTML = '';
                return Promise.resolve(null);
            }
            return Promise.resolve(buildSceneFrame(el, inline, opts, /* fromSpec */ false));
        }
        return loadScenesSpec().then((spec) => {
            if (!spec || !spec.scenes || !spec.scenes[sceneId]) {
                el.innerHTML = '';
                return null;
            }
            const scene = spec.scenes[sceneId];
            return buildSceneFrame(el, scene, opts, /* fromSpec */ true);
        });
    }

    /**
     * Shared DOM construction for both spec scenes and inline (custom)
     * scenes. data-i18n-* keys are only attached for spec scenes — custom
     * scenes carry their bilingual labels in their own doc and re-render on
     * language flips, so the dictionary walker has nothing to resolve.
     */
    function buildSceneFrame(el, scene, opts, fromSpec) {
        {
            const sceneId = scene.id;
            const lang = opts.lang
                || (global.LoginI18n && global.LoginI18n.getLanguage())
                || 'en';
            const doneIds = new Set(opts.doneIds || []);

            // Build the frame + image + overlay layer
            const frame = document.createElement('div');
            frame.className = 'scene-frame';
            frame.setAttribute('data-scene-id', sceneId);
            // A teacher's picture keeps its own shape, and its points are
            // percent of it. The drawn scenes have the frame's shape. An
            // upright photo stays within the height of the screen.
            if (scene.shape > 0) {
                frame.style.aspectRatio = String(scene.shape);
                frame.style.maxWidth = `min(800px, ${Math.round(scene.shape * 70)}vh)`;
            }
            const title = (scene.title && scene.title[lang]) || (scene.title && scene.title.en) || '';
            if (title) frame.setAttribute('aria-label', title);

            const img = document.createElement('img');
            img.src = scene.path;
            img.alt = title;
            frame.appendChild(img);

            const overlay = document.createElement('div');
            overlay.className = 'scene-hotspots';
            (scene.hotspots || []).forEach((h) => {
                const dot = document.createElement('button');
                dot.type = 'button';
                dot.className = 'scene-hotspot';
                dot.style.left = h.x;
                dot.style.top = h.y;
                const hotspotId = `${sceneId}__h${h.n}`;
                dot.setAttribute('data-hotspot-id', hotspotId);
                dot.setAttribute('data-scene-id', sceneId);
                dot.setAttribute('data-n', String(h.n));
                if (doneIds.has(hotspotId) || (STATE.tapped && STATE.tapped.has(hotspotId))) {
                    dot.setAttribute('data-done', '');
                }
                const labelText = (h.label && h.label[lang]) || (h.label && h.label.en) || '';
                dot.setAttribute('aria-label', labelText);
                dot.setAttribute('title', labelText);
                if (fromSpec) {
                    // Also expose an i18n key so a later language flip picks
                    // it up via the LoginI18n applyLoginLanguage walker.
                    // (Inline/custom scenes re-render on language flips
                    // instead — their labels live in their own doc.)
                    dot.setAttribute('data-i18n-title', `scene.${sceneId}.hotspot.${h.n}.label`);
                    dot.setAttribute('data-i18n-aria-label', `scene.${sceneId}.hotspot.${h.n}.label`);
                }

                const num = document.createElement('span');
                num.className = 'num';
                num.textContent = String(h.n);
                dot.appendChild(num);

                if (typeof opts.onHotspot === 'function') {
                    dot.addEventListener('click', () => opts.onHotspot(h.n, h));
                }
                overlay.appendChild(dot);
            });
            frame.appendChild(overlay);

            el.innerHTML = '';
            el.appendChild(frame);
            // If LoginI18n is loaded, re-apply so the dot titles flip
            // language correctly.
            if (fromSpec && global.LoginI18n && typeof global.LoginI18n.apply === 'function') {
                global.LoginI18n.apply();
            }
            return frame;
        }
    }
})(typeof window !== 'undefined' ? window : this);
