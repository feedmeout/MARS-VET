/**
 * erasure-requests.js — the Erasure requests section of the hub's Admin tab.
 *
 * The manuscript says the right to erasure "runs through a supervised process
 * with a full audit trail". The owner is the admin who supervises, and the
 * point of the section is a kept record. The section:
 *
 *   - lists the requests still open (deletionRequests with status pending,
 *     approved, marked or failed) with the date each becomes final; a pending
 *     request has a Review action (approve or reject), the others Cancel;
 *   - lists the completed ones from erasureAudit (phase purged: erased;
 *     phase cancelled: cancelled);
 *   - downloads the erasure record, CSV and JSON, so the owner keeps an
 *     offline copy. When analytics/export-seams.js is on the page (hub.html
 *     loads it), the dataset's register of known discontinuities goes beside
 *     the record as a sidecar, the way the analysis exports ship theirs.
 *
 * ONE WRITE: REVIEW. Nothing can prove that whoever filed a request owns its
 * pseudonym, and S### ids are sequential, so the processor acts only on a
 * request an admin has approved. Approve and Reject are the section's only
 * writes, and the only client update firestore.rules allows on
 * deletionRequests: an admin moving a pending request to approved or
 * rejected, stamping reviewedBy and reviewedAt, and touching nothing else.
 *
 * Everything else is read-only. erasureAudit takes no client write, and
 * cancelling un-tags documents in collections the browser cannot write at all
 * (the event log is immutable). So Cancel writes nothing: it hands the admin
 * the processor's own cancel command,
 * `node scripts/process-deletion-requests.mjs --cancel <requestId>`, the path
 * the erasure workflow's run summary names.
 *
 * PSEUDONYMOUS ONLY. A request carries a pseudonym and, for a signed-in
 * learner, their account uid. The uid keys students/{uid}, which holds the
 * real name and e-mail until the purge, so the section shows and records the
 * pseudonym and the request id only, with a yes/no for whether the request
 * named an account. Rows are built from a fixed list of fields, never by
 * spreading a document; a pseudonym that is not in a pseudonym shape (the
 * isOpaqueToken shapes in firestore.rules) is withheld. Diagnostics keep
 * collection names and error codes only.
 *
 * HOW IT OPENS. Self-contained, so hub.html carries one script tag and no
 * other change: the section card is built inside the Admin pane on first
 * use, and a MutationObserver on the pane's class opens it whenever showTab()
 * makes the pane active (a click on the tab, or gotoTab() from the attention
 * rail and the e2e specs). Admins only (currentTeacher.isAdmin), the same
 * test the rules apply. The table and status styles are the Research
 * programme's (`ra-*` in hub.html), so the two sections read alike.
 *
 * The pure helpers are exported for tests/unit/erasure-requests-panel.test.mjs.
 */
(function (root) {
    'use strict';

    const REQUESTS = 'deletionRequests';
    const AUDIT = 'erasureAudit';
    // scripts/process-deletion-requests.mjs: ERASURE_GRACE_DAYS defaults to 7.
    const GRACE_DAYS = 7;
    // .github/workflows/erasure-processor.yml: cron '15 3 * * *', MARK then
    // PURGE, daily at 03:15 UTC. Only used to estimate when a request still
    // waiting for its first run becomes final; the tests hold both constants
    // to the script and the workflow.
    const RUN_UTC = { hour: 3, minute: 15 };
    const DAY_MS = 24 * 60 * 60 * 1000;
    // A request still waiting two days after it was filed has missed a run.
    const STALE_MS = 2 * DAY_MS;
    // scripts/process-deletion-requests.mjs: ERASURE_REVIEW_ALERT_DAYS
    // defaults to 14, after which the scheduled run fails. GDPR allows a month.
    const REVIEW_ALERT_MS = 14 * DAY_MS;
    // A write that cannot reach the server never settles; give up after this.
    const REVIEW_TIMEOUT_MS = 10000;
    // Every read comes from the server: a cached read offline would show an
    // old queue as if it were current.
    const SERVER = { source: 'server' };
    // No key file: the script signs in through gcloud's application-default
    // credentials (docs/DEPLOY.md, "Admin scripts without a key file").
    const CANCEL_COMMAND = 'node scripts/process-deletion-requests.mjs --cancel ';
    // The pseudonym shapes isOpaqueToken() in firestore.rules allows.
    const PSEUDONYM = /^(S[0-9]{3,}(-[a-z0-9]{4,})?|P[0-9]{3,}|P_[0-9a-f]{8}|T[0-9]{3,}|C[0-9]{2,}|SCH[0-9]+|TCH[0-9]+|k_[0-9a-f]{8})$/;
    const REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;
    const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const MONTHS_EL = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];
    // The month in the teacher's language (js/i18n-core.js); English where
    // the layer is not loaded.
    const MONTHS = new Proxy(MONTHS_EN, { get: (a, k) => ((root.MarsI18n && typeof root.MarsI18n.lang === 'function' && root.MarsI18n.lang() === 'el' && /^\d+$/.test(String(k))) ? MONTHS_EL[k] : a[k]) });

    // The record's columns, in order. The JSON carries the same fields, with
    // the three count maps as objects rather than text.
    const COLUMNS = [
        'request_id', 'pseudonym', 'pseudonym_withheld', 'named_account', 'source', 'state',
        'requested_at', 'marked_at', 'grace_days', 'becomes_final', 'becomes_final_is_estimate',
        'erased_at', 'cancelled_at', 'marked_counts', 'erased_counts', 'cancel_counts',
        'attempts', 'last_error', 'processed_by', 'reviewed_at', 'reviewed_by',
    ];

    const _t = (key, fallback) => (typeof root.hubT === 'function' ? root.hubT(key, fallback) : fallback);
    const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));

    // ─── Pure helpers ───────────────────────────────────────────────────────

    /** Milliseconds from a Firestore Timestamp, a Date, an ISO string or a number; null otherwise. */
    function toMillis(v) {
        if (v === null || v === undefined) return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        if (typeof v === 'string') { const t = Date.parse(v); return isNaN(t) ? null : t; }
        if (v instanceof Date) { const t = v.getTime(); return isNaN(t) ? null : t; }
        if (typeof v.toMillis === 'function') {
            try { const t = v.toMillis(); return isFinite(t) ? t : null; } catch (e) { return null; }
        }
        if (typeof v.seconds === 'number') return v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6);
        return null;
    }

    const iso = (ms) => (ms === null || ms === undefined ? null : new Date(ms).toISOString());

    /** The first scheduled daily run strictly after `ms`. */
    function nextRunAfter(ms) {
        const d = new Date(ms);
        let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), RUN_UTC.hour, RUN_UTC.minute);
        if (t <= ms) t += DAY_MS;
        return t;
    }

    /** '7 Nov 2026, 03:16 UTC' — the processor's own clock. */
    function formatWhen(ms) {
        if (ms === null || ms === undefined) return '';
        const d = new Date(ms);
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ` +
            `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
    }

    /** '7 Nov 2026'. */
    function formatDay(ms) {
        if (ms === null || ms === undefined) return '';
        const d = new Date(ms);
        return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
    }

    /** The pseudonym, or null when the value is not in a pseudonym shape. */
    function pseudonymOf(v) {
        return (typeof v === 'string' && PSEUDONYM.test(v)) ? v : null;
    }

    // Why the daily run left the answers under a paper code for a person
    // (paperCodeHeld in the processor).
    const PAPER_REASONS = ['Paper code matches multiple teacher scopes', 'Paper code named by another student',
        'Paper code named without a teacher'];

    // Only the processor's fixed outcomes and error codes belong in the download.
    function scrubText(v) {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v !== 'string' || v.length > 500) return '[withheld]';
        if (['no-account', 'kept-teacher', 'would-delete', 'deleted', 'not-found', ...PAPER_REASONS].includes(v)) return v;
        return v.split('; ').every((part) => /^[A-Za-z_-]+: (?:code [0-9]{1,2}|failed)$/.test(part))
            ? v : '[withheld]';
    }

    /** A request id (a document id), or null. */
    function plainId(v) {
        return (typeof v === 'string' && REQUEST_ID.test(v)) ? v : null;
    }

    /** A short machine name (the request's source, the processor's file name), or null. */
    function plainName(v) {
        return (typeof v === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(v)) ? v : null;
    }

    /** {collection: n} with only plain keys and number or short-text values. */
    function countsOf(v) {
        if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
        const out = {};
        for (const k of Object.keys(v).sort()) {
            if (!/^[A-Za-z0-9_-]{1,64}$/.test(k)) continue;
            const n = v[k];
            if (typeof n === 'number' && isFinite(n)) out[k] = n;
            else if (typeof n === 'string') out[k] = scrubText(n);
        }
        return Object.keys(out).length ? out : null;
    }

    const countsText = (c) => (c ? Object.keys(c).map((k) => `${k}=${c[k]}`).join('; ') : '');

    /** Sum of the numeric counts, or null. */
    function countsTotal(c) {
        if (!c) return null;
        let n = 0, any = false;
        for (const k of Object.keys(c)) if (typeof c[k] === 'number') { n += c[k]; any = true; }
        return any ? n : null;
    }

    /**
     * Where a request stands. `req` and `audit` are the two documents' data
     * (either may be missing).
     */
    function stateOf(req, audit) {
        const status = req && req.status;
        const phase = audit && audit.phase;
        if (status === 'done' || phase === 'purged') return 'erased';
        if (status === 'cancelled' || phase === 'cancelled') return 'cancelled';
        if (status === 'rejected') return 'rejected';
        if (status === 'marked') return 'grace';
        if (status === 'failed') return 'failed';
        // Not approved yet: the processor leaves a pending request alone.
        // Its daily run first checks whether the request proves the filer
        // owns the pseudonym (autoReview in process-deletion-requests.mjs)
        // and approves it if so. Only what that check could not confirm
        // waits for a person.
        if (status === 'pending') {
            return (req.autoReview && req.autoReview.verified === false) ? 'review' : 'checking';
        }
        if (status === 'approved') {
            // What held a paper code for the admin is no failed mark.
            return ((req.lastError && !PAPER_REASONS.includes(req.lastError)) || req.attempts || phase === 'mark-failed') ? 'retrying' : 'waiting';
        }
        if (phase === 'marked') return 'grace';
        return 'unknown';
    }

    const OPEN_STATES = ['review', 'checking', 'waiting', 'retrying', 'grace', 'failed', 'unknown'];
    const CLOSED_STATES = ['erased', 'cancelled', 'rejected'];

    /**
     * One record row from a request and its audit document, both optional.
     * Built field by field: no document is ever spread into a row.
     */
    function buildRow(id, req, audit, nowMs) {
        req = req || {};
        audit = audit || {};
        const state = stateOf(req, audit);
        const rawPseudonym = req.pseudonym !== undefined ? req.pseudonym : audit.pseudonym;
        const pseudonym = pseudonymOf(rawPseudonym);
        const requestedMs = toMillis(req.requestedAt) ?? toMillis(req.requestedAtIso);
        const markedMs = toMillis(req.markedAt) ?? toMillis(audit.markedAt);
        const purgeAfterMs = toMillis(req.purgeAfter) ?? toMillis(audit.purgeAfter);
        const reviewedMs = toMillis(req.reviewedAt);
        let finalMs = null;
        let estimate = false;
        if (state === 'grace') {
            finalMs = purgeAfterMs;
        } else if (state === 'waiting' || state === 'retrying' || state === 'unknown') {
            // Not marked yet: the grace window opens at the next daily run.
            finalMs = nextRunAfter(Math.max(nowMs, reviewedMs || requestedMs || 0)) + GRACE_DAYS * DAY_MS;
            estimate = true;
        } else if (state === 'erased') {
            finalMs = toMillis(audit.purgedAt) ?? toMillis(req.processedAt);
        }
        const graceDays = typeof audit.graceDays === 'number' ? audit.graceDays
            : (state === 'grace' || state === 'erased' ? GRACE_DAYS : null);
        const lastError = scrubText(req.lastError || req.errorMessage ||
            (Array.isArray(audit.failures) ? audit.failures.join('; ') : null));
        return {
            request_id: plainId(id),
            pseudonym,
            pseudonym_withheld: !pseudonym && rawPseudonym !== null && rawPseudonym !== undefined && rawPseudonym !== '',
            // A finished erasure keeps only the yes/no, not the account id.
            named_account: !!(req.authUid || audit.authUid || req.namedAccount === true || audit.namedAccount === true),
            source: plainName(req.source),
            state,
            requested_at: iso(requestedMs),
            marked_at: iso(markedMs),
            grace_days: graceDays,
            becomes_final: iso(finalMs),
            becomes_final_is_estimate: estimate,
            erased_at: iso(toMillis(audit.purgedAt) ?? (state === 'erased' ? toMillis(req.processedAt) : null)),
            cancelled_at: iso(toMillis(audit.cancelledAt) ?? (state === 'cancelled' ? toMillis(req.processedAt) : null)),
            marked_counts: countsOf(audit.counts),
            erased_counts: countsOf(audit.purgeCounts),
            cancel_counts: countsOf(audit.cancelCounts),
            attempts: typeof req.attempts === 'number' ? req.attempts : null,
            last_error: lastError,
            processed_by: plainName(req.processedBy || audit.processedBy),
            reviewed_at: iso(reviewedMs),
            // Who approved or rejected it: 'auto' (the daily run, because the
            // request proved ownership) or 'admin'. Never the admin's uid.
            reviewed_by: req.reviewedBy === 'auto' ? 'auto' : (req.reviewedBy ? 'admin' : null),
            // Who asked for the answers under a paper code: a student's own
            // request, which the daily run followed to it, or their teacher.
            paper: req.fromRequest ? 'student' : (req.teacherUid ? 'teacher' : null),
            // Approved over two days ago and still not marked: the workflow is not running.
            stale: (state === 'waiting' || state === 'retrying') && (reviewedMs ?? requestedMs) !== null &&
                nowMs - (reviewedMs ?? requestedMs) > STALE_MS,
            // Waiting for review longer than the scheduled run tolerates.
            // A request still unchecked after two weeks means the daily run is
            // not running, which is just as overdue.
            review_overdue: (state === 'review' || state === 'checking') &&
                (requestedMs === null || nowMs - requestedMs > REVIEW_ALERT_MS),
        };
    }

    /**
     * The whole record: every request, joined with its audit document, plus
     * any audit document whose request is gone. `open` and `closed` are the
     * two lists the section shows.
     */
    function buildRecord(requests, audits, nowMs) {
        const reqById = new Map((requests || []).map((d) => [d.id, d.data || {}]));
        const audById = new Map((audits || []).map((d) => [d.id, d.data || {}]));
        const ids = [...new Set([...reqById.keys(), ...audById.keys()])];
        const rows = ids.map((id) => buildRow(id, reqById.get(id), audById.get(id), nowMs))
            .filter((r) => r.request_id);
        const time = (r) => Date.parse(r.requested_at || r.marked_at || r.erased_at || r.cancelled_at || '') || 0;
        rows.sort((a, b) => time(a) - time(b) || (a.request_id < b.request_id ? -1 : 1));
        const open = rows.filter((r) => OPEN_STATES.includes(r.state))
            .sort((a, b) => (Date.parse(a.becomes_final || '') || Infinity) - (Date.parse(b.becomes_final || '') || Infinity));
        const closedAt = (r) => Date.parse(r.erased_at || r.cancelled_at || r.reviewed_at || '') || 0;
        const closed = rows.filter((r) => CLOSED_STATES.includes(r.state))
            .sort((a, b) => closedAt(b) - closedAt(a));
        return { rows, open, closed };
    }

    /**
     * One CSV field: empty for a missing value, quoted only when it must be.
     * Text a spreadsheet would run as a formula (a leading = + - @) gets a
     * leading apostrophe: the record is meant to be opened offline, and the
     * free-text error column is not ours to trust. No value the record
     * produces otherwise starts with one (dates start with a digit, counts
     * are not negative).
     */
    function csvField(value) {
        // MV.csv.cell (js/shared/mv-core.js); a boolean is yes or no, and a
        // number is text like any other.
        return MV.csv.cell(value, { booleans: ['yes', 'no'], numbers: 'text' });
    }

    /** The record as CSV: header, one row per request, LF line ends and a final LF. */
    function recordCsv(rows) {
        const cell = (r, c) => (/_counts$/.test(c) ? countsText(r[c]) : r[c]);
        const lines = [COLUMNS.join(',')];
        for (const r of rows) lines.push(COLUMNS.map((c) => csvField(cell(r, c))).join(','));
        return lines.join('\n') + '\n';
    }

    /** The record as JSON text. */
    function recordJson(rows, nowMs) {
        return JSON.stringify({
            record: 'MARS-VET erasure record',
            generatedAt: iso(nowMs),
            graceDays: GRACE_DAYS,
            schedule: 'Daily at 03:15 UTC: MARK, then PURGE (.github/workflows/erasure-processor.yml).',
            identifiers: 'Pseudonyms and request ids only. No name, e-mail address or account uid is recorded; ' +
                'named_account says whether the request named a signed-in account.',
            columns: COLUMNS,
            requests: rows.map((r) => {
                const o = {};
                for (const c of COLUMNS) o[c] = r[c] === undefined ? null : r[c];
                return o;
            }),
        }, null, 2) + '\n';
    }

    /** The discontinuity register sidecar, or null when export-seams.js is not on the page. */
    function seamsSidecar(nowMs) {
        if (typeof root.MARSVET_exportSeams !== 'function') return null;
        let seams;
        try { seams = root.MARSVET_exportSeams(); } catch (e) { return null; }
        if (!seams || typeof seams !== 'object') return null;
        return JSON.stringify(Object.assign({
            exportedAt: iso(nowMs),
            appliesTo: ['erasure_record'],
        }, seams), null, 2) + '\n';
    }

    /** The files the download produces, in order: [{ name, text, type }]. */
    function recordFiles(rows, nowMs) {
        const day = iso(nowMs).slice(0, 10);
        const files = [
            { name: `erasure_record_${day}.csv`, text: recordCsv(rows), type: 'text/csv;charset=utf-8' },
            { name: `erasure_record_${day}.json`, text: recordJson(rows, nowMs), type: 'application/json' },
        ];
        const sidecar = seamsSidecar(nowMs);
        if (sidecar) files.push({ name: `erasure_record_seams_${day}.json`, text: sidecar, type: 'application/json' });
        return files;
    }

    const cancelCommand = (requestId) => CANCEL_COMMAND + requestId;

    // ─── The section ────────────────────────────────────────────────────────

    const state = {
        started: false,
        loading: false,
        error: null,
        requests: [],
        audits: [],
        loadedAt: null,
        expanded: null,       // request id whose review or cancel row is showing
        reviewing: null,      // request id whose approve/reject write is in flight
        status: null,         // { text, kind }
    };

    function store() {
        return root.firebase && root.firebase.apps && root.firebase.apps.length ? root.firebase.firestore() : null;
    }

    function h(tag, props, ...children) {
        const node = document.createElement(tag);
        for (const [k, v] of Object.entries(props || {})) {
            if (v === null || v === undefined || v === false) continue;
            if (k === 'class') node.className = v;
            else if (k === 'text') node.textContent = v;
            else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
            else node.setAttribute(k, v === true ? '' : String(v));
        }
        for (const c of children.flat()) {
            if (c === null || c === undefined || c === false) continue;
            node.append(c);
        }
        return node;
    }

    const isDenied = (err) => !!err && (err.code === 'permission-denied' || /permission/i.test(String(err.message || '')));

    /** The section card, built inside the Admin pane the first time. */
    function ensureCard() {
        let card = document.getElementById('er-card');
        if (card) return card;
        const pane = document.getElementById('admin');
        if (!pane) return null;
        card = h('div', { class: 'section-card', id: 'er-card', hidden: true },
            h('h2', {},
                h('span', { class: 'micon micon-shield-check', 'aria-hidden': 'true' }), ' ',
                h('span', { text: _t('hub.er.title', 'Erasure requests') })),
            h('div', { id: 'er-body' }));
        const before = document.getElementById('ra-card');
        if (before && before.parentNode === pane) pane.insertBefore(card, before);
        else pane.append(card);
        return card;
    }

    /** Called whenever the Admin pane becomes active. */
    function open() {
        const card = ensureCard();
        if (!card) return;
        const teacher = root.currentTeacher;
        if (!teacher || teacher.isAdmin !== true) { card.hidden = true; return; }
        card.hidden = false;
        state.started = true;
        if (!state.loading) load();
    }

    async function load() {
        state.loading = true;
        state.error = null;
        render();
        try {
            const db = store();
            if (!db) throw new Error('unavailable');
            const [req, aud] = await Promise.all([
                db.collection(REQUESTS).get(SERVER),
                db.collection(AUDIT).get(SERVER),
            ]);
            state.requests = req.docs.map((d) => ({ id: d.id, data: d.data() || {} }));
            state.audits = aud.docs.map((d) => ({ id: d.id, data: d.data() || {} }));
            state.loadedAt = Date.now();
        } catch (err) {
            state.error = err;
        } finally {
            state.loading = false;
            render();
        }
    }

    function setStatus(text, kind) {
        state.status = text ? { text, kind: kind || '' } : null;
        const line = document.getElementById('er-status');
        if (line) {
            line.textContent = text || '';
            line.className = 'ra-status' + (kind ? ' ' + kind : '');
        }
    }

    function stateLabel(row) {
        const labels = {
            waiting: _t('hub.er.state.waiting', 'Waiting for the daily run'),
            retrying: _t('hub.er.state.retrying', 'Marking failed; retried at the next daily run'),
            grace: _t('hub.er.state.grace', 'In the grace window'),
            failed: _t('hub.er.state.failed', 'Stopped with an error; needs attention'),
            erased: _t('hub.er.state.erased', 'Erased'),
            cancelled: _t('hub.er.state.cancelled', 'Cancelled'),
            review: _t('hub.er.state.review', 'Needs your decision'),
            checking: _t('hub.er.state.checking', 'Checked automatically at the next daily run'),
            rejected: _t('hub.er.state.rejected', 'Rejected'),
            unknown: _t('hub.er.state.unknown', 'State not recorded'),
        };
        return labels[row.state] || labels.unknown;
    }

    function pseudonymCell(row) {
        return row.pseudonym || (row.pseudonym_withheld
            ? _t('hub.er.withheld', 'Withheld: not a pseudonym')
            : _t('hub.er.none', 'None on the request'));
    }

    function finalCell(row) {
        const ms = Date.parse(row.becomes_final || '');
        if (!isFinite(ms)) return _t('hub.er.finalNone', 'Not scheduled');
        return row.becomes_final_is_estimate
            ? fill(_t('hub.er.finalEstimate', 'About {date}'), { date: formatDay(ms) })
            : formatWhen(ms);
    }

    function render() {
        const body = document.getElementById('er-body');
        if (!body) return;
        body.replaceChildren(...view());
    }

    function view() {
        const busy = state.loading;
        const intro = h('p', { class: 'ra-meta', style: 'margin: 0 0 14px;',
            text: fill(_t('hub.er.intro', 'A learner who withdraws consent and asks for their data to be deleted files a request. The daily erasure run approves it by itself when the request came from the learner\'s own account: the account holds the pseudonym. A request it cannot confirm (one learner filing under another\'s pseudonym looks just like that) waits here for your decision; approve it only if that learner told you they withdrew. After approval the run marks the data, and once the {days}-day grace window has passed the next run erases it for good; until then the request can be cancelled. Learners appear by pseudonym only, never by name or e-mail address. The answers that a student of a paper class gave at the shared computer have a code of their own (P_) and a request of their own: their teacher files it, or it follows the request of a student who had also signed in.'),
                { days: GRACE_DAYS }) });
        const toolbar = h('div', { class: 'ra-toolbar' },
            h('button', { type: 'button', class: 'btn btn-primary', id: 'er-download', disabled: busy, onclick: downloadRecord },
                h('span', { class: 'micon micon-download', 'aria-hidden': 'true' }), ' ',
                _t('hub.er.download', 'Download the erasure record')),
            h('button', { type: 'button', class: 'btn btn-outline', id: 'er-refresh', disabled: busy, onclick: refresh },
                h('span', { class: 'micon micon-rotate-cw', 'aria-hidden': 'true' }), ' ',
                _t('hub.er.refresh', 'Refresh')));
        const s = state.status;
        const statusLine = h('p', { id: 'er-status', class: 'ra-status' + (s && s.kind ? ' ' + s.kind : ''),
            role: 'status', 'aria-live': 'polite', text: s ? s.text : '' });
        if (busy) {
            return [intro, toolbar, h('p', { class: 'ra-status', role: 'status',
                text: _t('hub.er.loading', 'Loading the erasure requests…') })];
        }
        if (state.error) {
            const text = isDenied(state.error)
                ? _t('hub.er.denied', 'Only an admin account can read the erasure requests.')
                : _t('hub.er.loadFail', 'The erasure requests could not be loaded. Check your connection, then choose Refresh.');
            return [intro, toolbar, h('p', { class: 'ra-status error', role: 'status', text })];
        }
        const record = buildRecord(state.requests, state.audits, Date.now());
        return [intro, toolbar, statusLine, openTable(record.open), closedTable(record.closed)];
    }

    function th(text) { return h('th', { scope: 'col', text }); }

    function openTable(rows) {
        const head = h('h3', { style: 'margin: 16px 0 8px;', text: _t('hub.er.open', 'Open requests') });
        if (!rows.length) {
            return h('div', {}, head, h('p', { class: 'ra-hint', text: _t('hub.er.openNone', 'No request is waiting or in its grace window.') }));
        }
        const tbody = h('tbody', {});
        for (const row of rows) {
            const reviewing = row.state === 'review';
            const detailId = (reviewing ? 'er-review-' : 'er-cancel-') + row.request_id;
            const expanded = state.expanded === row.request_id;
            const stateText = stateLabel(row) + (row.reviewed_by === 'auto'
                ? ' ' + (row.paper === 'student' ? _t('hub.er.autoPaperStudent', '(approved automatically: the student\'s own questionnaire names the code)')
                    : row.paper === 'teacher' ? _t('hub.er.autoPaperTeacher', '(approved automatically: the teacher of the answers asked for it)')
                    : _t('hub.er.autoApproved', '(approved automatically: filed from the learner\'s own account)'))
                : '') + (row.stale
                ? ' ' + _t('hub.er.stale', 'Approved over two days ago and not marked yet: check the erasure workflow.')
                : '') + (row.review_overdue
                ? ' ' + _t('hub.er.reviewOverdue', 'Waiting over two weeks: GDPR allows one month from the request.')
                : '');
            const action = row.state === 'checking'
                ? h('span', { class: 'ra-hint', text: _t('hub.er.nothingToDo', 'Nothing to do') })
                : reviewing
                ? h('button', { type: 'button', class: 'btn btn-outline er-review',
                    'aria-expanded': expanded ? 'true' : 'false', 'aria-controls': expanded ? detailId : null,
                    'data-request': row.request_id, onclick: () => toggleDetail(row.request_id) },
                    h('span', { class: 'micon micon-shield-check', 'aria-hidden': 'true' }), ' ',
                    _t('hub.er.review', 'Review'))
                : h('button', { type: 'button', class: 'btn btn-outline er-cancel',
                    'aria-expanded': expanded ? 'true' : 'false', 'aria-controls': expanded ? detailId : null,
                    'data-request': row.request_id, onclick: () => toggleDetail(row.request_id) },
                    h('span', { class: 'micon micon-ban', 'aria-hidden': 'true' }), ' ',
                    _t('hub.er.cancel', 'Cancel'));
            tbody.append(h('tr', {},
                h('td', { text: row.request_id }),
                h('td', { text: pseudonymCell(row) }),
                h('td', { text: row.requested_at ? formatWhen(Date.parse(row.requested_at)) : '' }),
                h('td', { text: stateText }),
                h('td', { text: finalCell(row) }),
                h('td', {}, action)));
            if (expanded) tbody.append(reviewing ? reviewDetail(row, detailId) : cancelDetail(row, detailId));
        }
        return h('div', {}, head,
            h('div', { class: 'ra-scroll' },
                h('table', { class: 'ra-table', id: 'er-open-table' },
                    h('thead', {}, h('tr', {},
                        th(_t('hub.er.col.request', 'Request')),
                        th(_t('hub.er.col.pseudonym', 'Pseudonym')),
                        th(_t('hub.er.col.filed', 'Filed')),
                        th(_t('hub.er.col.state', 'State')),
                        th(_t('hub.er.col.final', 'Becomes final')),
                        th(_t('hub.er.col.action', 'Action')))),
                    tbody)));
    }

    function cancelDetail(row, detailId) {
        const ms = Date.parse(row.becomes_final || '');
        const how = (isFinite(ms) && !row.becomes_final_is_estimate)
            ? fill(_t('hub.er.cancelHowBy', 'Cancelling runs on the erasure processor, which un-marks the data and closes the request; the hub has no write access to either. Before {date}, run the command below from the repository, signed in to Google Cloud:'),
                { date: formatWhen(ms) })
            : _t('hub.er.cancelHow', 'Cancelling runs on the erasure processor, which un-marks the data and closes the request; the hub has no write access to either. Before the grace window ends, run the command below from the repository, signed in to Google Cloud:');
        const command = cancelCommand(row.request_id);
        return h('tr', { id: detailId, class: 'er-cancel-detail' },
            h('td', { colspan: '6' },
                h('p', { style: 'margin: 0 0 8px;', text: how }),
                h('pre', { style: 'margin: 0 0 8px; white-space: pre-wrap; overflow-wrap: anywhere;' },
                    h('code', { class: 'er-command', text: command })),
                h('button', { type: 'button', class: 'btn btn-outline', onclick: () => copyCommand(command) },
                    h('span', { class: 'micon micon-file-text', 'aria-hidden': 'true' }), ' ',
                    _t('hub.er.copy', 'Copy command'))));
    }

    /** What the daily run could not confirm, for the admin who decides. */
    function reviewText(row) {
        const paper = {
            [PAPER_REASONS[0]]: _t('hub.er.paperScopes', 'The answers under the code are not all of one teacher. The code is made from the class and the name that a student types, so two students can have the same one. While the answers of two teachers stand under it, the daily run erases nothing and the request comes back here. Approve only if you know that all of them belong to the student who asked.'),
            [PAPER_REASONS[1]]: _t('hub.er.paperNamesake', 'A student who withdrew named the code as their own, for the answers they gave at the shared computer. Another student\'s questionnaire names the same code, so some of the answers may belong to that student. Approve only if you know that all of them belong to the student who withdrew.'),
            [PAPER_REASONS[2]]: _t('hub.er.paperNoTeacher', 'A student who withdrew named the code as their own, for the answers they gave at the shared computer. Their questionnaires do not name one teacher, so the daily run could not check whose the answers are. Approve only if you know that all of them belong to the student who withdrew.'),
        }[row.paper === 'teacher' ? PAPER_REASONS[0] : row.last_error];
        return paper ? paper + ' ' + _t('hub.er.reviewThen', 'Approving starts the erasure at the next daily run; rejecting closes the request and erases nothing.')
            : _t('hub.er.reviewHow', 'The automatic check could not confirm that the request came from the learner the pseudonym belongs to. Approve only if that learner told you they withdrew consent. Approving starts the erasure at the next daily run; rejecting closes the request and erases nothing.');
    }

    function reviewDetail(row, detailId) {
        const busy = state.reviewing === row.request_id;
        return h('tr', { id: detailId, class: 'er-review-detail' },
            h('td', { colspan: '6' },
                h('p', { style: 'margin: 0 0 8px;', text: reviewText(row) }),
                h('div', { class: 'ra-toolbar' },
                    h('button', { type: 'button', class: 'btn btn-primary er-approve', disabled: busy,
                        onclick: () => review(row.request_id, 'approved') },
                        h('span', { class: 'micon micon-circle-check', 'aria-hidden': 'true' }), ' ',
                        _t('hub.er.approve', 'Approve erasure')),
                    h('button', { type: 'button', class: 'btn btn-outline er-reject', disabled: busy,
                        onclick: () => review(row.request_id, 'rejected') },
                        h('span', { class: 'micon micon-ban', 'aria-hidden': 'true' }), ' ',
                        _t('hub.er.reject', 'Reject')))));
    }

    function closedTable(rows) {
        const head = h('h3', { style: 'margin: 18px 0 8px;', text: _t('hub.er.closed', 'Completed') });
        if (!rows.length) {
            return h('div', {}, head, h('p', { class: 'ra-hint', text: _t('hub.er.closedNone', 'No request has been completed yet.') }));
        }
        const tbody = h('tbody', {});
        for (const row of rows) {
            const when = Date.parse(row.erased_at || row.cancelled_at || row.reviewed_at || '');
            const total = countsTotal(row.marked_counts);
            tbody.append(h('tr', {},
                h('td', { text: row.request_id }),
                h('td', { text: pseudonymCell(row) }),
                h('td', { text: stateLabel(row) }),
                h('td', { text: isFinite(when) ? formatWhen(when) : '' }),
                h('td', { text: total === null ? '' : String(total) })));
        }
        return h('div', {}, head,
            h('div', { class: 'ra-scroll' },
                h('table', { class: 'ra-table', id: 'er-closed-table' },
                    h('thead', {}, h('tr', {},
                        th(_t('hub.er.col.request', 'Request')),
                        th(_t('hub.er.col.pseudonym', 'Pseudonym')),
                        th(_t('hub.er.col.outcome', 'Outcome')),
                        th(_t('hub.er.col.date', 'Date')),
                        th(_t('hub.er.col.records', 'Records marked')))),
                    tbody)));
    }

    function toggleDetail(requestId) {
        state.expanded = state.expanded === requestId ? null : requestId;
        render();
        const btn = document.querySelector(`#er-body [data-request="${requestId}"]`);
        if (btn) btn.focus();
    }

    /**
     * Approve or reject a pending request: the section's one write. The rules
     * accept exactly this shape from an admin, and nothing else.
     */
    async function review(requestId, decision) {
        if (decision !== 'approved' && decision !== 'rejected') return;
        const db = store();
        const auth = root.firebase && typeof root.firebase.auth === 'function' ? root.firebase.auth() : null;
        const user = auth && auth.currentUser;
        if (!db || !user) {
            setStatus(_t('hub.er.reviewFail', 'The decision could not be saved. Check your connection, then try again.'), 'error');
            return;
        }
        state.reviewing = requestId;
        render();
        let timer = null;
        try {
            await Promise.race([
                db.collection(REQUESTS).doc(requestId).update({
                    status: decision,
                    reviewedBy: user.uid,
                    reviewedAt: root.firebase.firestore.FieldValue.serverTimestamp(),
                }),
                new Promise((resolve, reject) => {
                    timer = setTimeout(() => reject(new Error('timeout')), REVIEW_TIMEOUT_MS);
                }),
            ]);
            state.expanded = null;
            state.reviewing = null;
            await load();
            setStatus(decision === 'approved'
                ? _t('hub.er.approvedOk', 'Request approved. The next daily run marks the data.')
                : _t('hub.er.rejectedOk', 'Request rejected. Nothing was erased.'), 'ok');
        } catch (err) {
            state.reviewing = null;
            render();
            setStatus(isDenied(err)
                ? _t('hub.er.reviewDenied', 'Only an admin account can review erasure requests.')
                : _t('hub.er.reviewFail', 'The decision could not be saved. Check your connection, then try again.'), 'error');
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    async function copyCommand(command) {
        try {
            await root.navigator.clipboard.writeText(command);
            setStatus(_t('hub.er.copied', 'Command copied.'), 'ok');
        } catch (e) {
            setStatus(_t('hub.er.copyFail', 'The command could not be copied: select it and copy it by hand.'), 'error');
        }
    }

    function refresh() {
        setStatus('');
        load();
    }

    function saveFile(file) {
        const url = URL.createObjectURL(new Blob([file.text], { type: file.type }));
        const a = h('a', { href: url, download: file.name });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }

    /** Reads the queue afresh, then saves the record (and the sidecar) to the device. */
    async function downloadRecord() {
        setStatus('');
        await load();
        if (state.error) return;
        const now = Date.now();
        const files = recordFiles(buildRecord(state.requests, state.audits, now).rows, now);
        // Staggered: a browser may refuse several downloads fired at once.
        files.forEach((f, i) => setTimeout(() => saveFile(f), i * 400));
        setStatus(fill(_t('hub.er.downloaded', 'Erasure record saved: {files}.'),
            { files: files.map((f) => f.name).join(', ') }), 'ok');
    }

    /** Opens the section whenever the Admin pane becomes active, whatever activated it. */
    function watchAdminPane() {
        const pane = typeof document !== 'undefined' && document.getElementById('admin');
        if (!pane) return;
        const check = () => { if (pane.classList.contains('active')) open(); };
        if (typeof root.MutationObserver === 'function') {
            new root.MutationObserver(check).observe(pane, { attributes: true, attributeFilter: ['class'] });
        }
        check();
    }

    root.MARSVET_ErasureRequests = {
        open,
        refresh,
        // Pure helpers, for the unit tests.
        toMillis, nextRunAfter, formatWhen, formatDay, pseudonymOf, scrubText, plainName, countsOf, countsTotal,
        stateOf, buildRow, buildRecord, csvField, recordCsv, recordJson, recordFiles, seamsSidecar,
        cancelCommand, review,
        COLUMNS, GRACE_DAYS, RUN_UTC, STALE_MS, REVIEW_ALERT_MS,
    };

    try { watchAdminPane(); } catch (e) { /* the section is optional; the Admin tab works without it */ }
}(typeof window !== 'undefined' ? window : globalThis));
