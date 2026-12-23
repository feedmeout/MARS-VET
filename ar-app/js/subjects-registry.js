// ============================================================================
// MARS-VET — Subjects Registry
// ============================================================================
// Single source of truth for the SUBJECTS (specializations) the platform
// knows about. Until now the two subjects were hardcoded in five places
// (student picker, loadScenarioList, hub class track picker, story wizard,
// print-materials selector); the module makes the set registry-driven so a
// teacher can create a full course on a NEW subject without code.
//
// Data model — Firestore collection `subjects/{subjectId}`:
//   id          string   doc id, slug (e.g. 'subj-automotive')
//   name        {en,el}  display name, bilingual
//   shortCode   string   2-6 chars A-Z/0-9, used on scenario-card tags
//   trackColor  string   hex from TRACK_PALETTE (approved workshop palette)
//   createdBy   string   teacher uid
//   active      bool     inactive subjects are hidden from the student picker
//   builtin     bool     true only on the two seeded built-ins
//
// Offline contract: the two BUILT-IN subjects are always present even with
// no network/Firebase (hardcoded below). Custom subjects are cached in
// localStorage after each successful load so a previously-seen subject list
// survives offline reloads.
//
// Loaded by: index.html (student picker), hub.html (subject manager, story
// wizard, class track picker, print materials), scene-viewer.html.
// ============================================================================

(function (global) {
    'use strict';

    var CACHE_KEY = 'marsvet-subjects-cache';

    // Approved track colors (workshop design language). Every entry passes
    // WCAG AA both as white-text chip background and as text on steel
    // (#EDF1F5). `frost` and `bougainvillea` are reserved by the built-ins
    // but stay pickable for custom subjects — the palette is a guardrail,
    // not a uniqueness constraint.
    var TRACK_PALETTE = [
        { id: 'frost',         hex: '#11657D', name: { en: 'Frost',         el: 'Πάγος' } },
        { id: 'bougainvillea', hex: '#A8265C', name: { en: 'Bougainvillea', el: 'Βουκαμβίλια' } },
        { id: 'engineer-blue', hex: '#0D5DC1', name: { en: 'Engineer Blue', el: 'Μπλε Μηχανικού' } },
        { id: 'moss',          hex: '#1F7A4D', name: { en: 'Moss',          el: 'Βρύο' } },
        { id: 'aubergine',     hex: '#6B3FA0', name: { en: 'Aubergine',     el: 'Μελιτζανί' } },
        { id: 'bronze',        hex: '#8A5A00', name: { en: 'Bronze',        el: 'Μπρούντζος' } }
    ];

    // The two built-ins. Their ids MUST match the SCENARIOS_DATA bucket
    // keys — that is the join used everywhere (overlay, picker, hub).
    var BUILTINS = [
        {
            id: 'hvac-refrigeration',
            // Names mirror login-i18n.js onboard.subject.* (canonical strings).
            name: { en: 'HVAC & Refrigeration', el: 'Θέρμανση, Ψύξη & Κλιματισμός' },
            shortCode: 'HVAC',
            // The student's scenario card in Greek (shortLabelFor): Greek
            // capitals, without accents, as all-caps Greek is written.
            shortLabelEl: 'ΨΥΞΗ-ΚΛΙΜΑΤΙΣΜΟΣ',
            trackColor: '#11657D',
            builtin: true,
            active: true
        },
        {
            id: 'tourism',
            name: { en: 'Tourism & Hospitality', el: 'Τουρισμός & Φιλοξενία' },
            shortCode: 'TOUR',
            shortLabelEl: 'ΤΟΥΡΙΣΜΟΣ',
            trackColor: '#A8265C',
            builtin: true,
            active: true
        }
    ];

    var STATE = {
        customs: readCache(),   // custom subject docs (never the builtins)
        loaded: false,          // true once a live Firestore load succeeded
        loadPromise: null,
        changedDuringLoad: null,
        listeners: new Set()
    };

    function readCache() {
        try {
            var raw = localStorage.getItem(CACHE_KEY);
            if (!raw) return [];
            var parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.filter(isValidSubject) : [];
        } catch (_) { return []; }
    }

    function writeCache(customs) {
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(customs)); }
        catch (_) { /* quota/disabled storage — cache is best-effort */ }
    }

    function isValidSubject(s) {
        return !!(s && typeof s.id === 'string' && s.id &&
            s.name && (s.name.en || s.name.el));
    }

    function isBuiltinId(id) {
        return BUILTINS.some(function (b) { return b.id === id; });
    }

    function firestoreReady() {
        return typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length > 0;
    }

    /**
     * Merged subject list: builtins first (always, immutable), then custom
     * subjects sorted by English name. Synchronous — serves whatever is in
     * memory/cache; call load() to refresh from Firestore.
     * @param {object} [opts] { includeInactive: false }
     */
    function list(opts) {
        var includeInactive = !!(opts && opts.includeInactive);
        var customs = STATE.customs
            .filter(function (s) { return !isBuiltinId(s.id); })
            .filter(function (s) { return includeInactive || s.active !== false; })
            .slice()
            .sort(function (a, b) {
                return String((a.name && a.name.en) || a.id)
                    .localeCompare(String((b.name && b.name.en) || b.id));
            });
        return BUILTINS.slice().concat(customs);
    }

    function get(id) {
        if (!id) return null;
        var hit = BUILTINS.find(function (b) { return b.id === id; });
        if (hit) return hit;
        return STATE.customs.find(function (s) { return s.id === id; }) || null;
    }

    /**
     * Refresh custom subjects from Firestore. Resolves with the merged
     * list either way — on any failure (offline, guest, no Firebase) the
     * builtins + cached customs are returned so callers never block.
     */
    function load() {
        if (STATE.loadPromise) return STATE.loadPromise;
        if (!firestoreReady()) return Promise.resolve(list({ includeInactive: true }));
        var changed = STATE.changedDuringLoad = new Set();
        STATE.loadPromise = firebase.firestore().collection('subjects').get()
            .then(function (snap) {
                // Local confirmations take priority over an earlier read.
                // An offline query can also omit subjects the device knows.
                var cached = snap.metadata && snap.metadata.fromCache;
                if (cached) STATE.customs.forEach(function (s) { changed.add(s.id); });
                var customs = STATE.customs.filter(function (s) { return changed.has(s.id); });
                snap.forEach(function (doc) {
                    if (changed.has(doc.id)) return;
                    var data = doc.data() || {};
                    data.id = doc.id;
                    if (isValidSubject(data) && !isBuiltinId(data.id)) customs.push(data);
                });
                STATE.customs = customs;
                if (!cached) STATE.loaded = true;
                writeCache(customs);
                notify();
                return list({ includeInactive: true });
            })
            .catch(function (err) {
                console.warn('[SubjectsRegistry] load skipped:', err && err.message);
                return list({ includeInactive: true });
            })
            .finally(function () { STATE.loadPromise = null; STATE.changedDuringLoad = null; });
        return STATE.loadPromise;
    }

    /**
     * Upsert a custom subject into the local cache and notify listeners.
     * Used by the hub when Firestore is unavailable (local/demo mode) and
     * as the optimistic-update step right after a successful Firestore
     * write, so UI re-renders don't wait on a round-trip.
     */
    function upsertCached(subject) {
        if (!isValidSubject(subject) || isBuiltinId(subject.id)) return false;
        if (STATE.changedDuringLoad) STATE.changedDuringLoad.add(subject.id);
        var idx = STATE.customs.findIndex(function (s) { return s.id === subject.id; });
        if (idx === -1) STATE.customs.push(subject);
        else STATE.customs[idx] = subject;
        writeCache(STATE.customs);
        notify();
        return true;
    }

    function removeCached(id) {
        if (STATE.changedDuringLoad) STATE.changedDuringLoad.add(id);
        var before = STATE.customs.length;
        STATE.customs = STATE.customs.filter(function (s) { return s.id !== id; });
        if (STATE.customs.length !== before) {
            writeCache(STATE.customs);
            notify();
        }
    }

    function subscribe(cb) {
        if (typeof cb === 'function') STATE.listeners.add(cb);
        return function () { STATE.listeners.delete(cb); };
    }

    function notify() {
        STATE.listeners.forEach(function (cb) {
            try { cb(list({ includeInactive: true })); }
            catch (_) { /* isolate listener errors */ }
        });
    }

    // ── Display helpers (used by picker, scenario cards, hub chips) ──────

    function labelFor(id, lang) {
        var s = get(id);
        if (!s) return id || '';
        return (s.name && (s.name[lang] || s.name.en || s.name.el)) || id;
    }

    function shortCodeFor(id) {
        var s = get(id);
        if (s && s.shortCode) return String(s.shortCode).toUpperCase();
        // Legacy fallback for ids the registry doesn't know.
        if (id === 'tourism') return 'TOUR';
        if (id === 'hvac-refrigeration') return 'HVAC';
        return (id || '').replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase() || 'SUBJ';
    }

    /**
     * The subject's tag on a student's scenario card, in the student's
     * language: a Greek card read "HVAC · ΕΒΔΟΜΑΔΑ 1". A built-in subject
     * carries its Greek tag; any other subject keeps its short code.
     */
    function shortLabelFor(id, lang) {
        var s = get(id);
        if (lang === 'el' && s && s.shortLabelEl) return s.shortLabelEl;
        return shortCodeFor(id);
    }

    function colorFor(id) {
        var s = get(id);
        return (s && s.trackColor) || '#3E4A57'; // ink-adjacent neutral fallback
    }

    // ── Authoring helpers (hub subject manager) ──────────────────────────

    /**
     * 'Automotive Service' → 'subj-automotive-service'
     *
     * Latin-only by construction: NFD strips accents, so 'Café Service'
     * resolves, but a Greek name has nothing to decompose to and comes back
     * empty. That is correct — slugifyId reads the ENGLISH name field, and
     * validateDraft already refuses a draft without one.
     *
     * A slug with no letters is not an ID. 'Μηχανολογία 2' used to
     * survive as 'subj-2': every Greek character was stripped and the digit
     * remained, producing a valid-LOOKING id that means nothing and collides
     * with every other Greek name ending in the same digit. The caller then
     * reported that collision as "A subject with this name already exists",
     * about two subjects whose names have nothing in common.
     *
     * Empty is the honest answer, and hub.html now says what empty means
     * instead of blaming a clash with a built-in subject.
     */
    function slugifyId(nameEn) {
        var slug = String(nameEn || '')
            .toLowerCase()
            .normalize('NFD').replace(/[̀-ͯ]/g, '') // strip accents
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 40);
        if (!slug || !/[a-z]/.test(slug)) return '';
        return 'subj-' + slug;
    }

    /** 'Automotive Service' → 'AUTO' (first word truncated, A-Z0-9 only) */
    function suggestShortCode(nameEn) {
        var clean = String(nameEn || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim();
        if (!clean) return '';
        var words = clean.split(/\s+/).filter(Boolean);
        if (words.length >= 2) {
            // Acronym of up to 4 words, else first word prefix.
            var acro = words.map(function (w) { return w[0]; }).join('').slice(0, 4);
            if (acro.length >= 2) return acro;
        }
        return words[0].slice(0, 4);
    }

    function normalizeShortCode(code) {
        return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    }

    /** Validate a subject draft; returns array of error keys (empty = ok). */
    function validateDraft(draft) {
        var errors = [];
        if (!draft || !draft.name || !String(draft.name.en || '').trim()) errors.push('nameEn');
        if (!draft || !draft.name || !String(draft.name.el || '').trim()) errors.push('nameEl');
        var code = normalizeShortCode(draft && draft.shortCode);
        if (code.length < 2) errors.push('shortCode');
        var hex = draft && draft.trackColor;
        if (!TRACK_PALETTE.some(function (c) { return c.hex === hex; })) errors.push('trackColor');
        return errors;
    }

    global.SubjectsRegistry = {
        TRACK_PALETTE: TRACK_PALETTE,
        BUILTINS: BUILTINS,
        list: list,
        get: get,
        load: load,
        upsertCached: upsertCached,
        removeCached: removeCached,
        subscribe: subscribe,
        isBuiltinId: isBuiltinId,
        labelFor: labelFor,
        shortCodeFor: shortCodeFor,
        shortLabelFor: shortLabelFor,
        colorFor: colorFor,
        slugifyId: slugifyId,
        suggestShortCode: suggestShortCode,
        normalizeShortCode: normalizeShortCode,
        validateDraft: validateDraft
    };
})(typeof window !== 'undefined' ? window : this);
