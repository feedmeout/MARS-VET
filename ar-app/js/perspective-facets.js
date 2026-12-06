/**
 * MARS-VET perspective facets — the emotional tone and the AR overlay of a
 * role-keyed perspective, as student-facing text.
 *
 * Every location's content.narrativePerspectives[role] carries six facets:
 * the temporal viewpoint (timeframe), the witness, the scene framing, the key
 * detail, the emotional tone and the AR overlay (arVisuals). The first four
 * are bilingual text the briefings already print. The last two are authoring
 * keys — emotionalTone: 'analytical_concerned', arVisuals.overlays:
 * ['timeline_bar', 'heat_map'] — and no surface showed them, so the role card
 * carried four of the six facets the manuscript names.
 *
 * The tables below turn the keys into English and Greek. A tone key is a run
 * of adjectives joined by '_' and is labelled word by word (Greek adjectives
 * agree with ο τόνος); an overlay key is labelled whole. A value authored as
 * {en, el} (a teacher-authored scene) is used as given, and an unknown key
 * falls back to its own words rather than disappearing.
 *
 * Consumers: js/briefing-v2.js (the role card), app.js
 * renderAsymmetricConditionContent (the fallback card) and
 * renderSymmetricConditionContent (every role's perspective, shared). Pure;
 * no DOM access, so the unit tests run it in node:vm.
 */
(function (global) {
    'use strict';

    // Tone words, as they occur in the catalogue's emotionalTone keys.
    var TONE_WORDS = {
        alarmed:         { en: 'alarmed',         el: 'αναστατωμένος' },
        analytical:      { en: 'analytical',      el: 'αναλυτικός' },
        anxious:         { en: 'anxious',         el: 'αγχωμένος' },
        approving:       { en: 'approving',       el: 'επιδοκιμαστικός' },
        authoritative:   { en: 'authoritative',   el: 'επιβλητικός' },
        calm:            { en: 'calm',            el: 'ήρεμος' },
        careful:         { en: 'careful',         el: 'προσεκτικός' },
        collaborative:   { en: 'collaborative',   el: 'συνεργατικός' },
        concerned:       { en: 'concerned',       el: 'ανήσυχος' },
        conclusive:      { en: 'conclusive',      el: 'οριστικός' },
        confident:       { en: 'confident',       el: 'σίγουρος' },
        confrontational: { en: 'confrontational', el: 'συγκρουσιακός' },
        constructive:    { en: 'constructive',    el: 'εποικοδομητικός' },
        critical:        { en: 'critical',        el: 'επικριτικός' },
        curious:         { en: 'curious',         el: 'περίεργος' },
        defensive:       { en: 'defensive',       el: 'αμυντικός' },
        desperate:       { en: 'desperate',       el: 'απεγνωσμένος' },
        determined:      { en: 'determined',      el: 'αποφασισμένος' },
        dutiful:         { en: 'dutiful',         el: 'ευσυνείδητος' },
        efficient:       { en: 'efficient',       el: 'αποτελεσματικός' },
        emotional:       { en: 'emotional',       el: 'συναισθηματικός' },
        empathetic:      { en: 'empathetic',      el: 'με ενσυναίσθηση' },
        experienced:     { en: 'experienced',     el: 'έμπειρος' },
        explanatory:     { en: 'explanatory',     el: 'επεξηγηματικός' },
        focused:         { en: 'focused',         el: 'συγκεντρωμένος' },
        formal:          { en: 'formal',          el: 'επίσημος' },
        frustrated:      { en: 'frustrated',      el: 'απογοητευμένος' },
        grave:           { en: 'grave',           el: 'σοβαρός' },
        guilty:          { en: 'guilty',          el: 'ένοχος' },
        helpful:         { en: 'helpful',         el: 'εξυπηρετικός' },
        honest:          { en: 'honest',          el: 'ειλικρινής' },
        hopeful:         { en: 'hopeful',         el: 'γεμάτος ελπίδα' },
        impressed:       { en: 'impressed',       el: 'εντυπωσιασμένος' },
        investigative:   { en: 'investigative',   el: 'διερευνητικός' },
        methodical:      { en: 'methodical',      el: 'μεθοδικός' },
        nervous:         { en: 'nervous',         el: 'νευρικός' },
        objective:       { en: 'objective',       el: 'αντικειμενικός' },
        optimistic:      { en: 'optimistic',      el: 'αισιόδοξος' },
        practical:       { en: 'practical',       el: 'πρακτικός' },
        pragmatic:       { en: 'pragmatic',       el: 'πραγματιστικός' },
        precise:         { en: 'precise',         el: 'ακριβής' },
        procedural:      { en: 'procedural',      el: 'διαδικαστικός' },
        professional:    { en: 'professional',    el: 'επαγγελματικός' },
        reflective:      { en: 'reflective',      el: 'στοχαστικός' },
        regretful:       { en: 'regretful',       el: 'μετανιωμένος' },
        resolute:        { en: 'resolute',        el: 'αποφασιστικός' },
        routine:         { en: 'routine',         el: 'τυπικός' },
        rushed:          { en: 'rushed',          el: 'βιαστικός' },
        skeptical:       { en: 'sceptical',       el: 'δύσπιστος' },
        stern:           { en: 'stern',           el: 'αυστηρός' },
        stressed:        { en: 'stressed',        el: 'πιεσμένος' },
        surprised:       { en: 'surprised',       el: 'έκπληκτος' },
        suspicious:      { en: 'suspicious',      el: 'καχύποπτος' },
        systematic:      { en: 'systematic',      el: 'συστηματικός' },
        tense:           { en: 'tense',           el: 'τεταμένος' },
        uncertain:       { en: 'uncertain',       el: 'αβέβαιος' },
        urgent:          { en: 'urgent',          el: 'επείγων' },
        vindicated:      { en: 'vindicated',      el: 'δικαιωμένος' },
        warm:            { en: 'warm',            el: 'θερμός' }
    };

    // AR overlay keys (arVisuals.overlays), labelled whole.
    var OVERLAYS = {
        approval_document:           { en: 'Approval document',            el: 'Έγγραφο έγκρισης' },
        approval_stamps:             { en: 'Approval stamps',              el: 'Σφραγίδες έγκρισης' },
        before_after_comparison:     { en: 'Before-and-after comparison',  el: 'Σύγκριση πριν και μετά' },
        breaker_trip_log:            { en: 'Breaker trip log',             el: 'Αρχείο πτώσεων ασφαλειοδιακόπτη' },
        cable_route_comparison:      { en: 'Cable route comparison',       el: 'Σύγκριση διαδρομών καλωδίων' },
        cable_spec_comparison:       { en: 'Cable specification comparison', el: 'Σύγκριση προδιαγραφών καλωδίων' },
        call_log_display:            { en: 'Call log',                     el: 'Αρχείο κλήσεων' },
        call_records_log:            { en: 'Call records',                 el: 'Καταγραφές κλήσεων' },
        camera_status_panel:         { en: 'CCTV status panel',            el: 'Πίνακας κατάστασης CCTV' },
        cctv_footage_display:        { en: 'CCTV footage',                 el: 'Πλάνα CCTV' },
        cfd_simulation_results:      { en: 'Airflow simulation results',   el: 'Αποτελέσματα προσομοίωσης ροής αέρα' },
        checklist_progress:          { en: 'Checklist progress',           el: 'Πρόοδος λίστας ελέγχου' },
        cleaning_checklist:          { en: 'Cleaning checklist',           el: 'Λίστα ελέγχου καθαρισμού' },
        clearance_measurements:      { en: 'Clearance measurements',       el: 'Μετρήσεις ελεύθερου χώρου' },
        clearance_zones:             { en: 'Clearance zones',              el: 'Ζώνες ελεύθερου χώρου' },
        clock_countdown:             { en: 'Countdown clock',              el: 'Ρολόι αντίστροφης μέτρησης' },
        clock_display:               { en: 'Clock display',                el: 'Ένδειξη ρολογιού' },
        combined_solution_diagram:   { en: 'Combined solution diagram',    el: 'Διάγραμμα συνδυασμένης λύσης' },
        communication_test:          { en: 'Communication test',           el: 'Δοκιμή επικοινωνίας' },
        complaint_database:          { en: 'Complaint database',           el: 'Βάση δεδομένων παραπόνων' },
        complaint_log:               { en: 'Complaint log',                el: 'Αρχείο παραπόνων' },
        complaint_summary:           { en: 'Complaint summary',            el: 'Σύνοψη παραπόνου' },
        compliance_checklist:        { en: 'Compliance checklist',         el: 'Λίστα ελέγχου συμμόρφωσης' },
        compliance_status:           { en: 'Compliance status',            el: 'Κατάσταση συμμόρφωσης' },
        conflict_report:             { en: 'Conflict report',              el: 'Αναφορά σύγκρουσης' },
        cost_analysis:               { en: 'Cost analysis',                el: 'Ανάλυση κόστους' },
        cost_comparison:             { en: 'Cost comparison',              el: 'Σύγκριση κόστους' },
        courier_status:              { en: 'Courier status',               el: 'Κατάσταση ταχυμεταφοράς' },
        damage_cost_breakdown:       { en: 'Damage cost breakdown',        el: 'Ανάλυση κόστους ζημιάς' },
        damage_progression:          { en: 'Damage progression',           el: 'Εξέλιξη ζημιάς' },
        damage_valuation:            { en: 'Damage valuation',             el: 'Αποτίμηση ζημιάς' },
        desk_layout_diagram:         { en: 'Desk layout diagram',          el: 'Διάγραμμα διάταξης γραφείου' },
        desk_reconstruction_diagram: { en: 'Desk reconstruction diagram',  el: 'Διάγραμμα ανασύστασης γραφείου' },
        diagnostic_readings:         { en: 'Diagnostic readings',          el: 'Διαγνωστικές ενδείξεις' },
        diagnostic_readout:          { en: 'Diagnostic readout',           el: 'Διαγνωστική ένδειξη' },
        discrepancy_markers:         { en: 'Discrepancy flags',            el: 'Επισημάνσεις αποκλίσεων' },
        dispatch_log_entries:        { en: 'Dispatch log entries',         el: 'Εγγραφές αρχείου αποστολών' },
        document_checklist:          { en: 'Document checklist',           el: 'Λίστα ελέγχου εγγράφων' },
        document_comparison:         { en: 'Document comparison',          el: 'Σύγκριση εγγράφων' },
        door_mechanism_diagram:      { en: 'Door mechanism diagram',       el: 'Διάγραμμα μηχανισμού πόρτας' },
        drain_diagram:               { en: 'Drain diagram',                el: 'Διάγραμμα αποχέτευσης' },
        drawing_comparison:          { en: 'Drawing comparison',           el: 'Σύγκριση σχεδίων' },
        dual_drawing_overlay:        { en: 'Two drawings overlaid',        el: 'Δύο σχέδια σε επικάλυψη' },
        duct_modification_sketch:    { en: 'Duct modification sketch',     el: 'Σκαρίφημα τροποποίησης αεραγωγού' },
        efficiency_graph:            { en: 'Efficiency graph',             el: 'Γράφημα αποδοτικότητας' },
        electrical_diagram:          { en: 'Electrical diagram',           el: 'Ηλεκτρολογικό διάγραμμα' },
        elevator_footage:            { en: 'Lift CCTV footage',            el: 'Πλάνα CCTV ανελκυστήρα' },
        floor_plan_progress:         { en: 'Floor plan progress',          el: 'Πρόοδος στην κάτοψη' },
        gauge_readings:              { en: 'Gauge readings',               el: 'Ενδείξεις οργάνων' },
        guest_interview_notes:       { en: 'Guest interview notes',        el: 'Σημειώσεις συνέντευξης επισκέπτη' },
        guest_statement:             { en: 'Guest statement',              el: 'Κατάθεση επισκέπτη' },
        heat_map:                    { en: 'Heat map',                     el: 'Θερμικός χάρτης' },
        incident_closure_form:       { en: 'Incident closure form',        el: 'Έντυπο κλεισίματος συμβάντος' },
        incident_report_form:        { en: 'Incident report form',         el: 'Έντυπο αναφοράς συμβάντος' },
        inspection_checklist:        { en: 'Inspection checklist',         el: 'Λίστα ελέγχου επιθεώρησης' },
        insurance_clause:            { en: 'Insurance clause',             el: 'Ασφαλιστικός όρος' },
        inventory_screen:            { en: 'Inventory screen',             el: 'Οθόνη αποθέματος' },
        keycard_access_log:          { en: 'Keycard access log',           el: 'Αρχείο πρόσβασης με κάρτα-κλειδί' },
        label_comparison:            { en: 'Label comparison',             el: 'Σύγκριση ετικετών' },
        lobby_cctv_footage:          { en: 'Lobby CCTV footage',           el: 'Πλάνα CCTV του λόμπι' },
        logbook_display:             { en: 'Logbook',                      el: 'Βιβλίο συμβάντων' },
        mediation_agenda:            { en: 'Mediation agenda',             el: 'Ατζέντα διαμεσολάβησης' },
        movement_timeline:           { en: 'Movement timeline',            el: 'Χρονολόγιο κινήσεων' },
        noise_level_indicator:       { en: 'Noise level indicator',        el: 'Ένδειξη στάθμης θορύβου' },
        note_position_indicator:     { en: 'Note position indicator',      el: 'Ένδειξη θέσης σημειώματος' },
        note_reveal_animation:       { en: 'Note reveal',                  el: 'Αποκάλυψη σημειώματος' },
        oil_level_indicator:         { en: 'Oil level indicator',          el: 'Ένδειξη στάθμης λαδιού' },
        pattern_analysis:            { en: 'Pattern analysis',             el: 'Ανάλυση μοτίβων' },
        performance_graph:           { en: 'Performance graph',            el: 'Γράφημα απόδοσης' },
        piping_diagram:              { en: 'Piping diagram',               el: 'Διάγραμμα σωληνώσεων' },
        pms_system_display:          { en: 'Hotel management system screen', el: 'Οθόνη συστήματος διαχείρισης ξενοδοχείου' },
        policy_terms:                { en: 'Policy terms',                 el: 'Όροι ασφαλιστηρίου' },
        policy_terms_overlay:        { en: 'Policy terms',                 el: 'Όροι ασφαλιστηρίου' },
        pressure_fluctuation_graph:  { en: 'Pressure fluctuation graph',   el: 'Γράφημα διακύμανσης πίεσης' },
        pressure_gauge_readings:     { en: 'Pressure gauge readings',      el: 'Ενδείξεις μανομέτρου' },
        process_gap_analysis:        { en: 'Process gap analysis',         el: 'Ανάλυση κενών διαδικασίας' },
        pue_comparison_chart:        { en: 'Energy efficiency (PUE) comparison', el: 'Σύγκριση ενεργειακής αποδοτικότητας (PUE)' },
        recommendation_report:       { en: 'Recommendation report',        el: 'Αναφορά συστάσεων' },
        regulation_reference:        { en: 'Regulation reference',         el: 'Παραπομπή σε κανονισμό' },
        report_template:             { en: 'Report template',              el: 'Πρότυπο αναφοράς' },
        role_indicators:             { en: 'Role indicators',              el: 'Δείκτες ρόλων' },
        room_layout:                 { en: 'Room layout',                  el: 'Διάταξη δωματίου' },
        room_progress:               { en: 'Room progress',                el: 'Πρόοδος δωματίων' },
        room_temperature_display:    { en: 'Room temperature display',     el: 'Ένδειξη θερμοκρασίας δωματίου' },
        safe_contents_display:       { en: 'Safe contents',                el: 'Περιεχόμενο χρηματοκιβωτίου' },
        schedule_countdown:          { en: 'Schedule countdown',           el: 'Αντίστροφη μέτρηση προγράμματος' },
        sequence_indicators:         { en: 'Sequence indicators',          el: 'Δείκτες σειράς' },
        service_history:             { en: 'Service history',              el: 'Ιστορικό συντήρησης' },
        service_interval_chart:      { en: 'Service interval chart',       el: 'Διάγραμμα διαστημάτων συντήρησης' },
        temperature_countdown:       { en: 'Temperature countdown',        el: 'Αντίστροφη μέτρηση θερμοκρασίας' },
        temperature_graph:           { en: 'Temperature graph',            el: 'Γράφημα θερμοκρασίας' },
        temperature_log_display:     { en: 'Temperature log',              el: 'Αρχείο θερμοκρασιών' },
        temperature_reading:         { en: 'Temperature reading',          el: 'Ένδειξη θερμοκρασίας' },
        temperature_rising:          { en: 'Rising temperature',           el: 'Θερμοκρασία σε άνοδο' },
        temperature_threshold:       { en: 'Temperature threshold',        el: 'Όριο θερμοκρασίας' },
        temperature_trend:           { en: 'Temperature trend',            el: 'Τάση θερμοκρασίας' },
        timeline_bar:                { en: 'Timeline bar',                 el: 'Γραμμή χρόνου' },
        trend_analysis:              { en: 'Trend analysis',               el: 'Ανάλυση τάσης' },
        under_floor_plan:            { en: 'Under-floor plan',             el: 'Κάτοψη υποδαπέδιου χώρου' },
        unit_status_overview:        { en: 'Unit status overview',         el: 'Επισκόπηση κατάστασης μονάδων' },
        wiring_diagram:              { en: 'Wiring diagram',               el: 'Διάγραμμα καλωδίωσης' },
        work_order_document:         { en: 'Work order',                   el: 'Εντολή εργασίας' }
    };

    // The two facet names, as the card labels them.
    var UI = {
        tone:    { en: 'Tone',       el: 'Τόνος' },
        overlay: { en: 'AR overlay', el: 'Επικάλυψη AR' }
    };

    function pick(obj, lang) {
        if (!obj || typeof obj !== 'object') return '';
        return String((lang === 'el' ? (obj.el || obj.en) : (obj.en || obj.el)) || '');
    }

    function words(key) {
        return String(key).split(/[_\s-]+/).filter(Boolean);
    }

    function cap(s) {
        return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
    }

    /**
     * 'analytical_concerned' → 'Analytical, concerned' / 'Αναλυτικός, ανήσυχος'.
     * @param {string|{en:string, el:string}} tone
     * @param {string} lang - 'en' | 'el'
     * @returns {string}
     */
    function toneLabel(tone, lang) {
        if (!tone) return '';
        if (typeof tone === 'object') return pick(tone, lang);
        return cap(words(tone).map(function (w) {
            var t = TONE_WORDS[w.toLowerCase()];
            return t ? pick(t, lang) : w;
        }).join(', '));
    }

    /**
     * 'timeline_bar' → 'Timeline bar' / 'Γραμμή χρόνου'.
     * @param {string|{en:string, el:string}} key
     * @param {string} lang
     * @returns {string}
     */
    function overlayLabel(key, lang) {
        if (!key) return '';
        if (typeof key === 'object') return pick(key, lang);
        var t = OVERLAYS[key];
        return t ? pick(t, lang) : cap(words(key).join(' '));
    }

    /**
     * The two facets of one raw perspective, labelled.
     * @param {Object} raw - narrativePerspectives[role]
     * @param {string} lang
     * @returns {{tone:string, overlays:string[]}}
     */
    function facets(raw, lang) {
        var tone = raw ? toneLabel(raw.emotionalTone, lang) : '';
        var list = (raw && raw.arVisuals && Array.isArray(raw.arVisuals.overlays)) ? raw.arVisuals.overlays : [];
        var overlays = [];
        list.forEach(function (k) {
            var l = overlayLabel(k, lang);
            if (l && overlays.indexOf(l) === -1) overlays.push(l);
        });
        return { tone: tone, overlays: overlays };
    }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    /**
     * The tone line and the overlay chips as an HTML fragment (every value
     * escaped), or '' when the perspective carries neither.
     * @param {Object} raw
     * @param {string} lang
     * @returns {string}
     */
    function html(raw, lang) {
        var f = facets(raw, lang);
        if (!f.tone && !f.overlays.length) return '';
        var out = '<div class="pf-facets">';
        if (f.tone) {
            out += '<p class="pf-tone"><span class="pf-k">' + esc(pick(UI.tone, lang)) + '</span> '
                + esc(f.tone) + '</p>';
        }
        if (f.overlays.length) {
            out += '<div class="pf-overlay"><span class="pf-k">' + esc(pick(UI.overlay, lang)) + '</span>'
                + '<ul class="pf-chips">'
                + f.overlays.map(function (l) { return '<li class="pf-chip">' + esc(l) + '</li>'; }).join('')
                + '</ul></div>';
        }
        return out + '</div>';
    }

    var PerspectiveFacets = {
        TONE_WORDS: TONE_WORDS,
        OVERLAYS: OVERLAYS,
        UI: UI,
        toneLabel: toneLabel,
        overlayLabel: overlayLabel,
        facets: facets,
        html: html
    };

    global.PerspectiveFacets = PerspectiveFacets;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = PerspectiveFacets;
    }
})(typeof window !== 'undefined' ? window : globalThis);
