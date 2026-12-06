/**
 * MARS-VET Phase Timer
 *
 * Passive runtime tracker for the canonical 3-phase station structure:
 *   Phase 1: Individual Discovery    (4 min)
 *   Phase 2: Collaborative Sharing  (11 min)
 *   Phase 3: Integrated Output       (5 min)
 *
 * DESIGN PRINCIPLES (UDL + WCAG 2.2.1 "Timing Adjustable"):
 *   - Passive, not punitive: the timer NEVER hard-blocks student actions.
 *   - Learner-paced: phase transitions are suggestive, not enforced.
 *   - Data-first: phase transitions are logged to Learning Analytics so
 *     researchers can analyse whether students' time-on-task aligned with
 *     the canonical 4/11/5-minute structure, without forcing students into
 *     an artificial schedule that would hurt learners who need extra time.
 *
 * The phases themselves come from the scenario data
 * (`scenarios-data.js` → scenario.phases[]), which is populated with
 * canonical 3-phase metadata on all 12 scenarios. The module reads
 * that metadata at runtime; it does not hard-code durations so the
 * durations stay in one place (the data).
 *
 * EVENTS FIRED ON `window`:
 *   - `phasetimer:location-start`  { scenarioId, locationIndex, phases }
 *   - `phasetimer:phase-enter`     { scenarioId, locationIndex, phaseId, phaseIndex, durationSec }
 *   - `phasetimer:phase-warning`   { scenarioId, locationIndex, phaseId, remainingSec }
 *   - `phasetimer:phase-complete`  { scenarioId, locationIndex, phaseId, plannedSec, actualSec }
 *   - `phasetimer:location-end`    { scenarioId, locationIndex, totalElapsedSec, phaseLog }
 *
 * LA EVENTS (when window.LA is available):
 *   - `phase_enter`    { phaseId, phaseIndex, scenarioId, locationIndex, durationSec }
 *   - `phase_warning`  { phaseId, remainingSec, ... }
 *   - `phase_complete` { phaseId, plannedSec, actualSec, deltaSec, ... }
 *   - `location_phase_summary` { scenarioId, locationIndex, phaseLog, totalElapsedSec }
 *
 * PUBLIC API:
 *   PhaseTimer.startLocation(scenarioId, locationIndex, phases)
 *   PhaseTimer.endLocation()
 *   PhaseTimer.pause()                          // optional — e.g., consent modal
 *   PhaseTimer.resume()
 *   PhaseTimer.getCurrentPhase() → {phaseId, index, elapsedSec, remainingSec, durationSec}
 *   PhaseTimer.getPhaseProgress() → {phaseId, phaseProgressPct, overallProgressPct, ...}
 *   PhaseTimer.getPhaseLog()     → [{phaseId, enteredAt, exitedAt, plannedSec, actualSec}, ...]
 */

(function () {
    'use strict';

    // Warn the student 30 seconds before the suggested phase transition.
    const WARNING_LEAD_SEC = 30;
    // Tick every 5 seconds — enough resolution for second-aware progress
    // without burning CPU. Transition detection is still exact to the
    // suggested boundary because we compute from wall-clock timestamps.
    const TICK_INTERVAL_MS = 5000;

    function nowSec() {
        return Math.floor(Date.now() / 1000);
    }

    function cloneLog(log) {
        return log.map(entry => Object.assign({}, entry));
    }

    function logToLA(eventType, data) {
        try {
            if (typeof window !== 'undefined' && window.LA &&
                typeof window.LA.logEvent === 'function' && window.LA.isActive) {
                window.LA.logEvent(eventType, data);
            }
        } catch (e) {
            // LA failures must never break the student flow.
            console.warn('[PhaseTimer] LA log failed:', e);
        }
    }

    function dispatch(name, detail) {
        if (typeof window === 'undefined' ||
            typeof window.dispatchEvent !== 'function' ||
            typeof CustomEvent === 'undefined') {
            // Non-browser or minimal test environment — no-op silently.
            return;
        }
        try {
            window.dispatchEvent(new CustomEvent('phasetimer:' + name, { detail }));
        } catch (e) {
            console.warn('[PhaseTimer] dispatch failed:', e);
        }
    }

    // Where the tab remembers a station already in progress, so the AR
    // round trip continues the phase log instead of starting a new one. Tab
    // scoped, like the analytics session id: it survives navigation and
    // reload and dies with the tab.
    const SNAPSHOT_KEY = 'marsvet-phase-timer';

    const PhaseTimer = {
        _active: false,
        _paused: false,
        _scenarioId: null,
        _locationIndex: null,
        _phases: [],            // normalised [{ id, durationSec }, ...]
        _startedAtSec: 0,
        _pauseOffsetSec: 0,     // total seconds spent paused
        _pauseStartedAtSec: 0,
        _currentPhaseIndex: -1,
        _phaseLog: [],          // [{ phaseId, enteredAt, exitedAt, plannedSec, actualSec, warned }]
        _tickHandle: null,

        /**
         * The station in progress in the current tab, or null.
         *
         * Refuses to resume anything but the SAME station of the SAME
         * scenario with the SAME phase structure — a mismatch signals a
         * different lesson, and inheriting a stale elapsed time would be a
         * worse error than restarting. Also refuses a snapshot older than the
         * station's own planned length plus a wide margin, so a tab left open
         * does not resume yesterday.
         * @private
         */
        _readSnapshot(scenarioId, locationIndex, normalised) {
            try {
                const raw = (typeof sessionStorage !== 'undefined')
                    && sessionStorage.getItem(SNAPSHOT_KEY);
                if (!raw) return null;
                const s = JSON.parse(raw);
                if (!s || s.scenarioId !== scenarioId) return null;
                if (Number(s.locationIndex) !== Number(locationIndex)) return null;
                if (!Array.isArray(s.phaseLog) || !Array.isArray(s.phaseIds)) return null;
                if (s.phaseIds.join('|') !== normalised.map(p => p.id).join('|')) return null;
                const planned = normalised.reduce((n, p) => n + p.durationSec, 0);
                const age = nowSec() - Number(s.startedAtSec || 0);
                if (!(age >= 0 && age < planned * 4 + 3600)) return null;
                return {
                    startedAtSec: Number(s.startedAtSec),
                    pauseOffsetSec: Number(s.pauseOffsetSec) || 0,
                    currentPhaseIndex: Number.isInteger(s.currentPhaseIndex)
                        ? s.currentPhaseIndex : -1,
                    phaseLog: s.phaseLog
                };
            } catch (e) {
                return null;   // storage blocked — behave as a fresh station
            }
        },

        /** @private */
        _saveSnapshot() {
            if (!this._active) return;
            try {
                if (typeof sessionStorage === 'undefined') return;
                sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify({
                    scenarioId: this._scenarioId,
                    locationIndex: this._locationIndex,
                    phaseIds: this._phases.map(p => p.id),
                    startedAtSec: this._startedAtSec,
                    pauseOffsetSec: this._pauseOffsetSec,
                    currentPhaseIndex: this._currentPhaseIndex,
                    phaseLog: this._phaseLog
                }));
            } catch (e) { /* storage blocked — the station just won't resume */ }
        },

        /** @private */
        _clearSnapshot() {
            try {
                if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SNAPSHOT_KEY);
            } catch (e) { /* nothing to clear */ }
        },

        /**
         * Normalise the `phases` array from scenarios-data.js into
         * [{id, durationSec}]. The canonical shape in the data has
         * `duration` in minutes (see scenarios-data.js phases field).
         */
        _normalisePhases(phases) {
            if (!Array.isArray(phases)) return [];
            return phases
                .filter(p => p && (p.id || p.phaseId))
                .map(p => {
                    const minutes = Number(p.duration || p.durationMinutes || 0);
                    return {
                        id: p.id || p.phaseId,
                        durationSec: minutes > 0 ? minutes * 60 : 0
                    };
                })
                .filter(p => p.durationSec > 0);
        },

        /**
         * Start tracking phases for a given location.
         * Call startLocation() from the student's location-entry handler.
         */
        startLocation(scenarioId, locationIndex, phases) {
            this.endLocation(); // safe to call if not active

            const normalised = this._normalisePhases(phases);
            if (normalised.length === 0) {
                console.warn('[PhaseTimer] No usable phases for', scenarioId, locationIndex);
                return false;
            }

            // The AR round trip is a page NAVIGATION, and every field
            // below used to be re-initialised by it. phase-timer.js is loaded
            // only by index.html; the student's Individual Discovery happens
            // in scene-viewer.html. Measured on one station: 6s on the AR
            // screen, 9s in the AR view, back — and the timer read
            // "discovery, elapsed 3s", having emitted no phase_complete and
            // no location_phase_summary at all for the first segment. So the
            // 4/11/5 structure the module exists to measure was being timed
            // over the wrong interval, minus a segment.
            //
            // Resuming from storage costs nothing else: _tick() already
            // computes the phase from wall-clock elapsed and walks forward
            // through any transitions a long gap skipped ("still fire
            // transitions linearly so the log is continuous").
            const resumed = this._readSnapshot(scenarioId, locationIndex, normalised);

            this._active = true;
            this._paused = false;
            this._scenarioId = scenarioId;
            this._locationIndex = locationIndex;
            this._phases = normalised;
            this._startedAtSec = resumed ? resumed.startedAtSec : nowSec();
            this._pauseOffsetSec = resumed ? resumed.pauseOffsetSec : 0;
            this._pauseStartedAtSec = 0;
            this._currentPhaseIndex = resumed ? resumed.currentPhaseIndex : -1;
            this._phaseLog = resumed ? resumed.phaseLog : [];

            if (!resumed) {
                dispatch('location-start', {
                    scenarioId: this._scenarioId,
                    locationIndex: this._locationIndex,
                    phases: this._phases.map(p => ({ phaseId: p.id, durationSec: p.durationSec }))
                });
                // Enter the first phase immediately.
                this._enterPhase(0);
            }

            this._tickHandle = setInterval(() => this._tick(), TICK_INTERVAL_MS);
            this._saveSnapshot();
            // Catch up at once rather than at the next tick, so a student who
            // spent a whole phase in the AR view sees the right phase on the
            // frame they land back on.
            if (resumed) this._tick();
            return true;
        },

        /**
         * Stop tracking and emit a summary.
         */
        endLocation() {
            if (!this._active) return;

            if (this._tickHandle) {
                clearInterval(this._tickHandle);
                this._tickHandle = null;
            }

            // Finalise the current phase entry.
            this._exitCurrentPhase();

            const totalElapsedSec = this._effectiveElapsedSec();
            const summary = {
                scenarioId: this._scenarioId,
                locationIndex: this._locationIndex,
                totalElapsedSec,
                phaseLog: cloneLog(this._phaseLog)
            };

            dispatch('location-end', summary);
            logToLA('location_phase_summary', summary);

            // The station is finished and its summary is out: drop the
            // snapshot so the NEXT station starts clean rather than resuming
            // the finished one. (The guards in _readSnapshot would refuse anyway —
            // clearing is the explicit half of the same intent.)
            this._clearSnapshot();

            this._active = false;
            this._paused = false;
            this._currentPhaseIndex = -1;
        },

        /**
         * Pause the timer (e.g. when a modal dialog steals focus).
         * Elapsed time while paused is NOT counted toward the phase.
         */
        pause() {
            if (!this._active || this._paused) return;
            this._paused = true;
            this._pauseStartedAtSec = nowSec();
            this._saveSnapshot();
        },

        resume() {
            if (!this._active || !this._paused) return;
            this._pauseOffsetSec += nowSec() - this._pauseStartedAtSec;
            this._pauseStartedAtSec = 0;
            this._paused = false;
            this._saveSnapshot();
        },

        /**
         * Total effective elapsed seconds for the current location,
         * excluding any paused time.
         */
        _effectiveElapsedSec() {
            if (!this._active) return 0;
            const raw = nowSec() - this._startedAtSec;
            const pauseAdjust = this._paused
                ? this._pauseOffsetSec + (nowSec() - this._pauseStartedAtSec)
                : this._pauseOffsetSec;
            return Math.max(0, raw - pauseAdjust);
        },

        /**
         * Sum of planned durations for phases 0..idx-1.
         */
        _phaseStartOffset(idx) {
            let sum = 0;
            for (let i = 0; i < idx && i < this._phases.length; i++) {
                sum += this._phases[i].durationSec;
            }
            return sum;
        },

        /**
         * Enter phase at `idx`. Logs a log-entry and fires events.
         */
        _enterPhase(idx) {
            if (idx < 0 || idx >= this._phases.length) return;
            if (idx === this._currentPhaseIndex) return;

            // Finalise previous entry first.
            this._exitCurrentPhase();

            const phase = this._phases[idx];
            this._currentPhaseIndex = idx;

            const entry = {
                phaseId: phase.id,
                phaseIndex: idx,
                enteredAt: nowSec(),
                exitedAt: null,
                plannedSec: phase.durationSec,
                actualSec: null,
                warned: false
            };
            this._phaseLog.push(entry);
            this._saveSnapshot();

            dispatch('phase-enter', {
                scenarioId: this._scenarioId,
                locationIndex: this._locationIndex,
                phaseId: phase.id,
                phaseIndex: idx,
                durationSec: phase.durationSec
            });

            logToLA('phase_enter', {
                scenarioId: this._scenarioId,
                locationIndex: this._locationIndex,
                phaseId: phase.id,
                phaseIndex: idx,
                durationSec: phase.durationSec
            });
        },

        /**
         * Close out the current phase log entry (if any) with actual
         * duration and fire `phase-complete`.
         */
        _exitCurrentPhase() {
            const entry = this._phaseLog[this._phaseLog.length - 1];
            if (!entry || entry.exitedAt !== null) return;

            entry.exitedAt = nowSec();
            entry.actualSec = Math.max(0, entry.exitedAt - entry.enteredAt);

            const completeDetail = {
                scenarioId: this._scenarioId,
                locationIndex: this._locationIndex,
                phaseId: entry.phaseId,
                phaseIndex: entry.phaseIndex,
                plannedSec: entry.plannedSec,
                actualSec: entry.actualSec,
                deltaSec: entry.actualSec - entry.plannedSec
            };
            dispatch('phase-complete', completeDetail);
            logToLA('phase_complete', completeDetail);
            this._saveSnapshot();
        },

        /**
         * Periodic tick — advances phases and fires warnings.
         */
        _tick() {
            if (!this._active || this._paused) return;

            const elapsed = this._effectiveElapsedSec();

            // Determine which phase we SHOULD be in based on elapsed time.
            let targetIdx = this._phases.length - 1;
            let cumulative = 0;
            for (let i = 0; i < this._phases.length; i++) {
                cumulative += this._phases[i].durationSec;
                if (elapsed < cumulative) {
                    targetIdx = i;
                    break;
                }
            }

            // Advance if the phase boundary has been crossed.
            if (targetIdx !== this._currentPhaseIndex) {
                // We may have skipped forward (rare — long gap); still fire
                // transitions linearly so the log is continuous.
                let next = this._currentPhaseIndex + 1;
                while (next <= targetIdx) {
                    this._enterPhase(next);
                    next++;
                }
            }

            // Fire a one-shot warning WARNING_LEAD_SEC before the end of
            // the current phase (suggestive only — never blocks).
            const entry = this._phaseLog[this._phaseLog.length - 1];
            if (entry && !entry.warned) {
                const phaseStart = this._phaseStartOffset(entry.phaseIndex);
                const phaseEnd = phaseStart + entry.plannedSec;
                const remaining = phaseEnd - elapsed;
                if (remaining > 0 && remaining <= WARNING_LEAD_SEC) {
                    entry.warned = true;
                    const warningDetail = {
                        scenarioId: this._scenarioId,
                        locationIndex: this._locationIndex,
                        phaseId: entry.phaseId,
                        phaseIndex: entry.phaseIndex,
                        remainingSec: remaining
                    };
                    dispatch('phase-warning', warningDetail);
                    logToLA('phase_warning', warningDetail);
                    this._saveSnapshot();
                }
            }
        },

        /**
         * Return the current phase info, or null if inactive.
         */
        getCurrentPhase() {
            if (!this._active || this._currentPhaseIndex < 0) return null;
            const phase = this._phases[this._currentPhaseIndex];
            if (!phase) return null;
            const elapsed = this._effectiveElapsedSec();
            const phaseStart = this._phaseStartOffset(this._currentPhaseIndex);
            const elapsedInPhase = Math.max(0, elapsed - phaseStart);
            const remainingInPhase = Math.max(0, phase.durationSec - elapsedInPhase);
            return {
                phaseId: phase.id,
                index: this._currentPhaseIndex,
                elapsedSec: elapsedInPhase,
                remainingSec: remainingInPhase,
                durationSec: phase.durationSec
            };
        },

        /**
         * Return structured progress info for UI consumers.
         */
        getPhaseProgress() {
            const cur = this.getCurrentPhase();
            if (!cur) return null;
            const totalSec = this._phases.reduce((a, p) => a + p.durationSec, 0);
            const elapsed = this._effectiveElapsedSec();
            return {
                phaseId: cur.phaseId,
                phaseIndex: cur.index,
                phaseElapsedSec: cur.elapsedSec,
                phaseDurationSec: cur.durationSec,
                phaseProgressPct: cur.durationSec > 0
                    ? Math.min(100, Math.round(100 * cur.elapsedSec / cur.durationSec))
                    : 0,
                overallElapsedSec: elapsed,
                overallDurationSec: totalSec,
                overallProgressPct: totalSec > 0
                    ? Math.min(100, Math.round(100 * elapsed / totalSec))
                    : 0,
                paused: this._paused
            };
        },

        getPhaseLog() {
            return cloneLog(this._phaseLog);
        },

        /** True when a location is actively being tracked. */
        isActive() {
            return this._active;
        }
    };

    if (typeof window !== 'undefined') {
        window.PhaseTimer = PhaseTimer;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = PhaseTimer;
    }
})();
