/**
 * research-archive.js — the Research programme section of the hub's Admin tab.
 *
 * The owner asked to see the studies of the research programme inside
 * MARS-VET, the records collected outside the platform among them, in one
 * tidy place, under names fit to show (paper numbers are the owner's own
 * shorthand). The section:
 *
 *   - one card per study, numbered in the order the owner chose. The
 *     programme's studies (PROGRAMME below) carry fixed ids and names; a
 *     study's records are either in the research archive
 *     (researchArchive/{study}, written only by
 *     scripts/import-research-archive.mjs) or in the platform's own
 *     collections, reached from Analytics and Data Export. The owner can add
 *     further studies run on the platform;
 *   - an archive study lists its tables. Opening one shows its rows and checks
 *     them against the import's record: the document count and hash the study
 *     document keeps for the subcollection, and the SHA-256 of the original
 *     file. The CSV download is rebuilt from the stored rows in the files' own
 *     format (UTF-8 without a byte-order mark, LF line ends, RFC 4180 quoting,
 *     an empty field for a missing value), so for PX it is the imported file
 *     byte for byte, and the page says so only when the hash proves it;
 *   - "Arrange studies" sets which studies show, their order, their note
 *     and days, which tables an archive study shows, and adds, names or
 *     removes the studies the owner runs on the platform beside the
 *     programme's. The layout is saved to researchStages/{stage}, one
 *     document per study, in the one shape isValidResearchStage in
 *     firestore.rules allows.
 *
 * Read-only towards the research: nothing here writes the archive (the rules
 * refuse every client write, an admin's included), and nothing here reads the
 * platform's own research collections. Visible to the designated admin only,
 * as the owner asked: firestore.rules lets isDesignatedAdmin() (the `admin`
 * custom claim) alone read the archive and the layout, and hub.html sets
 * currentTeacher.isDesignatedAdmin from the same test, so an admin the owner
 * promotes never sees the section.
 *
 * The pure helpers at the top are exported for
 * tests/unit/research-archive-view.test.mjs, and the e2e spec
 * tests/e2e/research-archive.spec.mjs drives the section on hub.html.
 * The archive itself is described outside the repository.
 */
(function (root) {
    'use strict';

    const ARCHIVE = 'researchArchive';
    const STAGES = 'researchStages';
    // The limits of isValidResearchStage in firestore.rules.
    const LABEL_MAX = 120;
    const NOTE_MAX = 2000;
    const ORDER_MAX = 999;
    const HIDDEN_MAX = 50;
    const DAY = /^\d{4}-\d{2}-\d{2}$/;
    // Rows on screen when a table opens. The CSV always has every row, and
    // the page says when it shows fewer.
    const ROW_CAP = 500;
    // A cell longer than LONG_TEXT characters is text to read, not a code or a number.
    const LONG_TEXT = 40;
    // hub.html HUB_SAVE_TIMEOUT_MS: a write promise never settles offline.
    const SAVE_TIMEOUT_MS = 10000;
    // Every read comes from the server, never the browser's cache. Offline, a
    // cached read answers with whatever was cached, or with nothing, and the
    // page would have called the archive empty, or a table damaged ("0 rows
    // found, but the import recorded 108"), when it was only out of reach.
    const SERVER = { source: 'server' };
    // The research programme, in order, under the names the platform shows. A
    // study's id never changes, whatever its paper ends up numbered; the paper
    // code is the owner's shorthand and shows only in Arrange. `archive` names
    // the study's imported records (researchArchive/{archive}); the others
    // record on the platform itself. `planned` holds the first and last days
    // of data collection booked for a study still to run
    // (the project plan): its card shows them until the owner sets
    // the study's own days in Arrange, and they never make a study Under way
    // or Completed. The two classroom evaluations are one data collection.
    const PROGRAMME = [
        { id: 'teacher-evaluation', name: 'Teacher evaluation', paper: 'PX', archive: 'PX' },
        { id: 'formative-evaluation', name: 'Formative evaluation (experts and learners)', paper: 'P3',
            planned: { from: '2027-01-11', to: '2027-02-12' } },
        { id: 'classroom-evaluation-1', name: 'Classroom evaluation 1', paper: 'P4',
            planned: { from: '2027-03-01', to: '2027-04-22' } },
        { id: 'classroom-evaluation-2', name: 'Classroom evaluation 2', paper: 'P5',
            planned: { from: '2027-03-01', to: '2027-04-22' } },
    ];
    // The ids isValidResearchStage accepts for each kind of stage: an
    // archive study's own id, and for a study run on the platform either a
    // programme id or `stage-` and letters and digits for one the owner adds.
    const PROGRAMME_PLATFORM_IDS = PROGRAMME.filter((p) => !p.archive).map((p) => p.id);
    const STAGE_ID = {
        archive: /^[A-Za-z0-9]{1,32}$/,
        platform: new RegExp('^(stage-[a-z0-9]{1,24}|' + PROGRAMME_PLATFORM_IDS.join('|') + ')$'),
    };
    const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const MONTHS_EL = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];
    // The month in the teacher's language (js/i18n-core.js); English where
    // the layer is not loaded.
    const MONTHS = new Proxy(MONTHS_EN, { get: (a, k) => ((root.MarsI18n && typeof root.MarsI18n.lang === 'function' && root.MarsI18n.lang() === 'el' && /^\d+$/.test(String(k))) ? MONTHS_EL[k] : a[k]) });

    const _t = (key, fallback) => (typeof root.hubT === 'function' ? root.hubT(key, fallback) : fallback);
    const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));

    // ─── Pure helpers ───────────────────────────────────────────────────────

    /** The import's document order: by id, in UTF-16 code units (collectionHash). */
    function byId(a, b) {
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    }

    /** JSON with every object's keys sorted: canonicalJson in scripts/research-archive-lib.mjs. */
    function canonicalJson(value) {
        if (value === null || typeof value !== 'object') return JSON.stringify(value);
        if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
        return '{' + Object.keys(value).sort()
            .map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
    }

    /** The text the import hashed for a subcollection (collectionHash): one line per document. */
    function collectionHashText(docs) {
        return docs.slice().sort(byId).map((d) => `${d.id}\t${canonicalJson(d.data)}\n`).join('');
    }

    /**
     * One field in the archive files' format: empty for a missing value,
     * quoted only when it must be. No formula guard, unlike the app's other
     * CSV writers: the table is rebuilt byte for byte and checked against the
     * SHA-256 of the original study file (verifyTable), which an added
     * apostrophe would break. The text comes from the study folder the owner
     * imported, which no client may write, not from a device.
     */
    function csvField(value) {
        if (value === null || value === undefined) return '';
        const s = String(value);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    /**
     * A table as its file: the header, one row per document in id order, LF
     * line ends and a final LF. Only the file's own columns, so a field the
     * import added (the codebook's `row`) stays out.
     */
    function buildCsv(columns, docs) {
        const lines = [columns.map(csvField).join(',')];
        for (const d of docs.slice().sort(byId)) lines.push(columns.map((c) => csvField(d.data[c])).join(','));
        return lines.join('\n') + '\n';
    }

    /** Lower-case hex SHA-256 of a string's UTF-8 bytes; null where Web Crypto is missing. */
    async function sha256Hex(text) {
        const subtle = root.crypto && root.crypto.subtle;
        if (!subtle || typeof TextEncoder !== 'function') return null;
        const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    }

    /**
     * Check a table's rows against the import's record. `stored`: the count
     * and hash the study document keeps for the subcollection match the rows
     * read now. `identical`: the rebuilt CSV has the original file's SHA-256.
     * Either is null when it cannot be checked (no record, or no Web Crypto).
     */
    async function verifyTable(file, record, docs) {
        const csv = buildCsv(file.columns, docs);
        const [csvHash, rowsHash] = await Promise.all([sha256Hex(csv), sha256Hex(collectionHashText(docs))]);
        const hasRecord = !!(record && Number.isInteger(record.documents) && typeof record.sha256 === 'string');
        return {
            csv,
            rows: docs.length,
            expectedRows: hasRecord ? record.documents : null,
            stored: hasRecord && rowsHash !== null ? docs.length === record.documents && rowsHash === record.sha256 : null,
            identical: csvHash !== null && typeof file.sha256 === 'string' ? csvHash === file.sha256 : null,
        };
    }

    /** First session day of a study document, YYYY-MM-DD, or ''. */
    function firstDay(studyDoc) {
        const s = studyDoc && studyDoc.study && studyDoc.study.sessions;
        return s && typeof s.first === 'string' ? s.first : '';
    }

    const str = (v) => (typeof v === 'string' ? v : '');

    /** The programme study a stage is, or null for one the owner added. */
    function programmeStudy(stage) {
        return PROGRAMME.find((p) => (stage.kind === 'archive' ? p.archive === stage.id : !p.archive && p.id === stage.id)) || null;
    }

    /**
     * The stages to show, in order: every saved stage by its order, then each
     * archive study with no stage saved yet (one imported since the layout was
     * last saved), earliest sessions first, then each study of the programme
     * not saved yet, as planned. A new study shows until the owner hides it,
     * so an import never goes missing quietly. A saved archive stage whose
     * study is no longer in the archive keeps its place, with no study.
     *
     * A stage the owner added before the programme had names carries the
     * paper code in its name ("P3 pilot"): it is shown as the programme study
     * with that code, while the study has no stage of its own, and the next
     * save files it under the study's id (`adoptedFrom` names the stage it
     * replaces).
     */
    function mergeStages(studies, stageDocs) {
        const byStudy = new Map(studies.map((s) => [s.id, s.data]));
        const stages = stageDocs.map(({ id, data }) => {
            const d = data || {};
            const kind = d.kind === 'platform' ? 'platform' : 'archive';
            return {
                id, kind,
                label: str(d.label), note: str(d.note), from: str(d.from), to: str(d.to),
                order: Number.isInteger(d.order) ? d.order : ORDER_MAX,
                visible: d.visible !== false,
                hiddenTables: Array.isArray(d.hiddenTables) ? d.hiddenTables.filter((x) => typeof x === 'string') : [],
                saved: true,
                study: kind === 'archive' ? byStudy.get(id) || null : null,
            };
        }).sort((a, b) => (a.order - b.order) || byId(a, b));
        for (const p of PROGRAMME) {
            if (p.archive || stages.some((s) => s.kind === 'platform' && s.id === p.id)) continue;
            const code = new RegExp('^' + p.paper + '(\\b|$)', 'i');
            const earlier = stages.find((s) => s.kind === 'platform' && !programmeStudy(s) && !s.adoptedFrom && code.test(s.label.trim()));
            if (earlier) {
                earlier.adoptedFrom = earlier.id;
                earlier.id = p.id;
                earlier.saved = false;
            }
        }
        const placed = new Set(stages.filter((s) => s.kind === 'archive').map((s) => s.id));
        const fresh = studies.filter((s) => !placed.has(s.id))
            .sort((a, b) => (firstDay(a.data) || '9999').localeCompare(firstDay(b.data) || '9999') || byId(a, b));
        for (const s of fresh) {
            stages.push({
                id: s.id, kind: 'archive', label: '', note: '', from: '', to: '', order: ORDER_MAX,
                visible: true, hiddenTables: [], saved: false, study: s.data,
            });
        }
        for (const p of PROGRAMME) {
            if (p.archive || stages.some((s) => s.kind === 'platform' && s.id === p.id)) continue;
            stages.push({
                id: p.id, kind: 'platform', label: '', note: '', from: '', to: '', order: ORDER_MAX,
                visible: true, hiddenTables: [], saved: false, study: null,
            });
        }
        return stages;
    }

    /** The name a stage shows: the programme's, else the owner's, else the import's. */
    function stageName(stage) {
        const p = programmeStudy(stage);
        if (p) return _t(`hub.ra.programme.${p.id}`, p.name);
        if (stage.label) return stage.label;
        const info = (stage.study && stage.study.study) || {};
        if (stage.kind === 'archive') return str(info.title) || stage.id;
        return _t('hub.ra.platformUntitled', 'Study run on the platform');
    }

    /**
     * Where a study stands on `day`: from its days ('done', 'now',
     * 'planned'), and 'planned' for a programme study with no days yet.
     */
    function studyStatus(stage, day) {
        if (stage.kind === 'archive') {
            const sessions = (stage.study && stage.study.study && stage.study.study.sessions) || {};
            return stageStatus(str(sessions.first), str(sessions.last), day);
        }
        const known = stageStatus(stage.from, stage.to, day);
        return known || (programmeStudy(stage) ? 'planned' : null);
    }

    /** The booked days of a programme study with no days of its own, as one span; '' otherwise. */
    function plannedRange(stage) {
        const p = programmeStudy(stage);
        if (!p || !p.planned || stage.from || stage.to) return '';
        return formatRange(p.planned.from, p.planned.to);
    }

    /**
     * The document a stage is saved as: the one shape isValidResearchStage
     * allows. A programme study is saved under its programme name.
     */
    function stageDocument(stage, order, uid, now) {
        const p = programmeStudy(stage);
        const doc = {
            kind: stage.kind === 'platform' ? 'platform' : 'archive',
            label: (p ? p.name : String(stage.label || '').trim()).slice(0, LABEL_MAX),
            note: String(stage.note || '').trim().slice(0, NOTE_MAX),
            order: Math.max(0, Math.min(ORDER_MAX, order)),
            visible: stage.visible !== false,
            updatedAt: now,
            updatedBy: uid,
        };
        if (doc.kind === 'archive') {
            doc.hiddenTables = (stage.hiddenTables || []).filter((x) => typeof x === 'string').slice(0, HIDDEN_MAX);
        } else {
            if (DAY.test(stage.from || '')) doc.from = stage.from;
            if (DAY.test(stage.to || '')) doc.to = stage.to;
        }
        return doc;
    }

    /** What stops a layout from being saved, as messages for the owner. */
    function stageProblems(stages) {
        const problems = [];
        if (stages.length > ORDER_MAX + 1) problems.push(_t('hub.ra.err.tooMany', 'A layout can hold up to 1,000 studies.'));
        stages.forEach((s) => {
            if (s.kind !== 'platform') return;
            const p = programmeStudy(s);
            const name = p ? _t(`hub.ra.programme.${p.id}`, p.name) : String(s.label || '').trim();
            if (!name) problems.push(_t('hub.ra.err.noName', 'Give every study you add a name.'));
            else if (s.from && s.to && s.from > s.to) {
                problems.push(fill(_t('hub.ra.err.dates', 'The last day of “{name}” is before its first day.'), { name }));
            }
        });
        return problems;
    }

    /** A new platform stage id, `stage-` and lower-case letters and digits, not in `taken`. */
    function newStageId(taken, now, rand) {
        const clock = now === undefined ? Date.now() : now;
        const random = rand || Math.random;
        let id;
        do {
            id = 'stage-' + clock.toString(36) + Math.floor(random() * 1296).toString(36);
        } while (taken.has(id));
        return id;
    }

    function parseDay(day) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || '');
        return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
    }

    /** 2026-10-05 -> "5 Oct 2026". */
    function formatDay(day) {
        const p = parseDay(day);
        return p && p.m >= 1 && p.m <= 12 ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : '';
    }

    /** Two days as one span: "5–23 Oct 2026", "30 Oct – 2 Nov 2026", or one day. */
    function formatRange(from, to) {
        const a = parseDay(from);
        const b = parseDay(to);
        if (!a || !b) return formatDay(from) || formatDay(to);
        if (from === to) return formatDay(from);
        if (a.y === b.y && a.m === b.m) return `${a.d}–${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
        if (a.y === b.y) return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
        return `${formatDay(from)} – ${formatDay(to)}`;
    }

    /** Today as YYYY-MM-DD, in the browser's own time zone. */
    function today(date) {
        const d = date || new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    /**
     * Where a stage stands on `day`, from its first and last days: 'done'
     * once its last day has passed, 'planned' before its first, 'now' in
     * between; null when it has no days.
     */
    function stageStatus(from, to, day) {
        const start = DAY.test(from || '') ? from : DAY.test(to || '') ? to : '';
        const end = DAY.test(to || '') ? to : start;
        if (!start) return null;
        if (end < day) return 'done';
        if (start > day) return 'planned';
        return 'now';
    }

    /** open_responses -> "Open responses"; q1_coding -> "Q1 coding". */
    function tableName(table) {
        const s = String(table || '').replace(/_/g, ' ').trim();
        return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
    }

    /** The file of a study that is its codebook: the one with tab and variable columns. */
    function codebookFile(studyDoc) {
        const files = (studyDoc && studyDoc.files) || [];
        return files.find((f) => Array.isArray(f.columns) && f.columns.includes('tab') && f.columns.includes('variable')) || null;
    }

    /**
     * column -> "label — values" for the columns of `table`, from its study's
     * codebook rows, as the import reads them: an entry for the table's own
     * tab (matched without regard to case) before an "all tabs" one, and the
     * first entry for a column before any later one.
     */
    function codebookHints(codebookDocs, table) {
        const tab = String(table || '').toLowerCase();
        const own = {};
        const all = {};
        for (const { data } of codebookDocs.slice().sort(byId)) {
            const where = String((data && data.tab) || '').toLowerCase();
            const target = where === tab ? own : where === 'all tabs' ? all : null;
            if (!target) continue;
            const text = [data.label, data.values].filter((x) => typeof x === 'string' && x.trim()).join(' — ');
            for (const v of String(data.variable || '').split(',').map((s) => s.trim()).filter(Boolean)) {
                if (!(v in target)) target[v] = text;
            }
        }
        return Object.assign({}, all, own);
    }

    // ─── The section ────────────────────────────────────────────────────────

    const state = {
        started: false,
        generation: 0,         // bumped by every load, so a slower read cannot land after it
        loading: false,
        error: null,
        studies: [],
        stages: [],
        rows: new Map(),       // "study/sub" -> { docs, check } once read
        codebooks: new Map(),  // study -> codebook docs, once read
        open: null,            // { study, sub } of the table on screen
        arranging: false,
        draft: null,
        removed: new Set(),    // saved stages the draft drops
        saving: false,
        pending: null,         // a batch that outlived the save timeout, still on its way
        status: null,          // { text, kind }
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
            else if (k === 'value') node.value = v;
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

    function withTimeout(promise, ms) {
        let timer;
        return Promise.race([
            promise.finally(() => clearTimeout(timer)),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); }),
        ]);
    }

    /** Called when the Admin tab opens. */
    function open() {
        const card = document.getElementById('ra-card');
        if (!card) return;
        const teacher = root.currentTeacher;
        if (!teacher || teacher.isDesignatedAdmin !== true) { card.hidden = true; return; }
        card.hidden = false;
        if (!state.started) {
            state.started = true;
            load();
        }
    }

    async function load() {
        state.generation += 1;
        state.loading = true;
        state.error = null;
        render();
        try {
            const db = store();
            if (!db) throw new Error('unavailable');
            const [studies, stages] = await Promise.all([db.collection(ARCHIVE).get(SERVER), db.collection(STAGES).get(SERVER)]);
            state.studies = studies.docs.map((d) => ({ id: d.id, data: d.data() }));
            state.stages = mergeStages(state.studies, stages.docs.map((d) => ({ id: d.id, data: d.data() })));
            state.rows.clear();
            state.codebooks.clear();
            if (state.open && !state.stages.some((s) => s.id === state.open.study && s.study)) state.open = null;
        } catch (err) {
            state.error = err;
        } finally {
            state.loading = false;
            render();
            // A table left open reads its rows afresh.
            if (state.open && !state.error) loadRows(state.open.study, state.open.sub);
        }
    }

    function setStatus(text, kind) {
        state.status = text ? { text, kind: kind || '' } : null;
        const line = document.getElementById('ra-status');
        if (line) {
            line.textContent = text || '';
            line.className = 'ra-status' + (kind ? ' ' + kind : '');
        }
    }

    function render() {
        const body = document.getElementById('ra-body');
        if (!body) return;
        body.replaceChildren(...(state.arranging ? arrangeView() : stageView()));
    }

    function statusLine() {
        const s = state.status;
        return h('p', { id: 'ra-status', class: 'ra-status' + (s && s.kind ? ' ' + s.kind : ''), role: 'status', 'aria-live': 'polite', text: s ? s.text : '' });
    }

    // ── Viewing ──

    function stageView() {
        const busy = state.loading;
        const toolbar = h('div', { class: 'ra-toolbar' },
            h('button', { type: 'button', class: 'btn btn-primary', id: 'ra-arrange', disabled: busy || !!state.error, onclick: startArranging },
                h('span', { class: 'micon micon-settings', 'aria-hidden': 'true' }), ' ', _t('hub.ra.arrange', 'Arrange studies')),
            h('button', { type: 'button', class: 'btn btn-outline', id: 'ra-refresh', disabled: busy, onclick: refresh },
                h('span', { class: 'micon micon-rotate-cw', 'aria-hidden': 'true' }), ' ', _t('hub.ra.refresh', 'Refresh')));
        if (busy) return [toolbar, h('p', { class: 'ra-status', role: 'status', text: _t('hub.ra.loading', 'Loading the research programme…') })];
        if (state.error) {
            const text = isDenied(state.error)
                ? _t('hub.ra.denied', 'Only the designated admin account can open the research programme.')
                : _t('hub.ra.loadFail', 'The research programme could not be loaded. Check your connection, then choose Refresh.');
            return [toolbar, h('p', { class: 'ra-status error', role: 'status', text })];
        }
        const shown = state.stages.filter((s) => s.visible);
        const hidden = state.stages.length - shown.length;
        // Never empty: the programme's studies show before they have run.
        const out = [toolbar, statusLine()];
        shown.forEach((stage, k) => out.push(stage.kind === 'platform' ? platformCard(stage, k + 1) : archiveCard(stage, k + 1)));
        if (hidden) {
            out.push(h('p', { class: 'ra-hidden-note', text: hidden === 1
                ? _t('hub.ra.hiddenOne', '1 study is hidden. Arrange studies shows it again.')
                : fill(_t('hub.ra.hiddenMany', '{n} studies are hidden. Arrange studies shows them again.'), { n: hidden }) }));
        }
        return out;
    }

    function stageHead(number, title, status) {
        return h('div', { class: 'ra-stage-head' },
            h('span', { class: 'ra-stage-num', text: fill(_t('hub.ra.stageN', 'Study {n}'), { n: number }) }),
            h('h3', { class: 'ra-stage-title', text: title }),
            status ? h('span', { class: `ra-badge ra-${status}`, text: statusText(status) }) : null);
    }

    function statusText(status) {
        if (status === 'done') return _t('hub.ra.status.done', 'Completed');
        if (status === 'planned') return _t('hub.ra.status.planned', 'Planned');
        return _t('hub.ra.status.now', 'Under way');
    }

    function platformCard(stage, number) {
        const range = formatRange(stage.from, stage.to);
        const status = studyStatus(stage, today());
        // A study not under way yet has nothing recorded to point to.
        const started = status === 'now' || status === 'done' || (!status && !programmeStudy(stage));
        return h('article', { class: 'ra-stage ra-platform', 'data-stage': stage.id },
            stageHead(number, stageName(stage), status),
            h('p', { class: 'ra-meta', text: range || plannedRange(stage) || _t('hub.ra.noDates', 'Dates to be set') }),
            stage.note ? h('p', { class: 'ra-note', text: stage.note }) : null,
            started ? h('p', { class: 'ra-where', text: _t('hub.ra.platformWhere', 'Its sessions, events and questionnaires are in the platform itself: Analytics shows them, and Data Export above downloads them.') }) : null,
            started ? h('div', { class: 'ra-actions' },
                h('button', { type: 'button', class: 'btn btn-outline', onclick: () => { if (typeof root.gotoTab === 'function') root.gotoTab('analytics-hub'); } },
                    h('span', { class: 'micon micon-chart-column', 'aria-hidden': 'true' }), ' ', _t('hub.ra.openAnalytics', 'Open Analytics'))) : null);
    }

    // What an examiner needs to place a study, and nothing else: no study
    // code, participant codes, import date, file paths or hashes. The
    // manifest's provenance (versions, folders, corrections, flags, files)
    // stays in the archive, and the import script prints it.
    // Studies the demonstration environment can replay, by programme id: the
    // teacher evaluation (js/demo-walkthrough.js, started by demo.html).
    const REPLAYS = { 'teacher-evaluation': 'demo.html?walkthrough=teacher-evaluation' };

    function replayLink(stage) {
        const p = programmeStudy(stage);
        const href = p && REPLAYS[p.id];
        if (!href) return null;
        return h('p', { class: 'ra-replay' },
            h('a', { class: 'btn btn-outline', href, target: '_blank', rel: 'noopener' },
                h('span', { class: 'micon micon-play', 'aria-hidden': 'true' }), ' ', _t('hub.ra.replay', 'Re-create the evaluation session (sample data)')),
            // A re-creation on sample data, not a recording: the label and the
            // note say so, so nobody reads it as the study's own data.
            h('span', { class: 'ra-replay-note', text: _t('hub.ra.replayNote', 'The setup the teachers evaluated, with their six tasks, re-created on sample data in a new tab. No participant data is shown.') }));
    }

    function archiveCard(stage, number) {
        const doc = stage.study;
        if (!doc) {
            return h('article', { class: 'ra-stage', 'data-stage': stage.id },
                stageHead(number, stageName(stage), null),
                h('p', { class: 'ra-status error', text: _t('hub.ra.missing', 'The study’s records are no longer in the archive. Arrange studies can remove its card.') }));
        }
        const info = doc.study || {};
        const title = stageName(stage);
        // The import's own title, when the study shows under another name.
        const sub = [str(info.title) && info.title !== title ? info.title : '', str(info.venue)].filter(Boolean).join(' · ');
        const sessions = info.sessions || {};
        const facts = [];
        if (Number.isInteger(info.participants)) {
            facts.push(info.participants === 1
                ? _t('hub.ra.participantsOne', '1 participant')
                : fill(_t('hub.ra.participants', '{n} participants'), { n: info.participants }));
        }
        const range = formatRange(str(sessions.first), str(sessions.last));
        if (range) facts.push(fill(_t('hub.ra.collected', 'data collected {range}'), { range }));

        const hidden = new Set(stage.hiddenTables);
        const files = (doc.files || []).filter((f) => f && f.subcollection && !hidden.has(f.subcollection));
        // A table the layout now hides closes with its button.
        const openSub = state.open && state.open.study === stage.id && !hidden.has(state.open.sub) ? state.open.sub : null;
        return h('article', { class: 'ra-stage', 'data-stage': stage.id },
            stageHead(number, title, studyStatus(stage, today())),
            sub ? h('p', { class: 'ra-meta', text: sub }) : null,
            facts.length ? h('p', { class: 'ra-meta', text: facts.join(' · ') }) : null,
            stage.note ? h('p', { class: 'ra-note', text: stage.note }) : null,
            replayLink(stage),
            files.length ? h('div', { class: 'ra-tables', role: 'group', 'aria-label': _t('hub.ra.tables', 'Tables') },
                files.map((f) => h('button', {
                    type: 'button', class: 'ra-table-btn', 'data-sub': f.subcollection,
                    'aria-expanded': openSub === f.subcollection ? 'true' : 'false',
                    onclick: () => toggleTable(stage.id, f.subcollection),
                }, tableName(f.table), h('span', { class: 'ra-count', text: Number.isInteger(f.rows) ? String(f.rows) : '' })))) : null,
            openSub ? tableView(stage, (doc.files || []).find((f) => f.subcollection === openSub)) : null,
            aboutStudy(info));
    }

    /** The study's design and who ran it, if the record says. */
    function aboutStudy(info) {
        const rows = [];
        const add = (label, value) => { if (value) rows.push(h('dt', { text: label }), h('dd', { text: value })); };
        add(_t('hub.ra.f.design', 'Design'), str(info.design));
        add(_t('hub.ra.f.researcher', 'Researcher'), str(info.researcher));
        add(_t('hub.ra.f.supervisor', 'Supervisor'), str(info.supervisor));
        if (!rows.length) return null;
        return h('details', { class: 'ra-details' },
            h('summary', { text: _t('hub.ra.about', 'About the study') }),
            h('dl', {}, rows));
    }

    function toggleTable(study, sub) {
        state.open = state.open && state.open.study === study && state.open.sub === sub ? null : { study, sub };
        render();
        if (state.open) loadRows(study, sub);
    }

    async function loadRows(study, sub) {
        const key = `${study}/${sub}`;
        const known = state.rows.get(key);
        if (known && !known.error) return;
        const stage = state.stages.find((s) => s.id === study);
        const doc = stage && stage.study;
        const file = doc && (doc.files || []).find((f) => f.subcollection === sub);
        if (!file) return;
        const generation = state.generation;
        state.rows.set(key, { loading: true });
        render();
        let entry;
        try {
            const db = store();
            if (!db) throw new Error('unavailable');
            const snap = await db.collection(ARCHIVE).doc(study).collection(sub).get(SERVER);
            const docs = snap.docs.map((d) => ({ id: d.id, data: d.data() })).sort(byId);
            entry = { docs, check: await verifyTable(file, doc.subcollections && doc.subcollections[sub], docs) };
            // The codebook only gives the column headers their hints, so a
            // failure to read it costs nothing else.
            const book = codebookFile(doc);
            if (book && book.subcollection !== sub && !state.codebooks.has(study)) {
                try {
                    const rows = await db.collection(ARCHIVE).doc(study).collection(book.subcollection).get(SERVER);
                    if (generation === state.generation) state.codebooks.set(study, rows.docs.map((d) => ({ id: d.id, data: d.data() })));
                } catch (e) { /* no hints */ }
            }
        } catch (err) {
            entry = { error: err };
        }
        // A refresh since then has read, or is reading, afresh.
        if (generation !== state.generation) return;
        state.rows.set(key, entry);
        render();
    }

    function checkLine(check) {
        if (check.stored === false) {
            const text = check.expectedRows !== null && check.rows !== check.expectedRows
                ? fill(_t('hub.ra.check.count', '⚠ {found} rows found, {expected} expected: check the data before using them.'), { found: check.rows, expected: check.expectedRows })
                : _t('hub.ra.check.changed', '⚠ The rows have changed since the import: check the data before using them.');
            return h('p', { class: 'ra-check warn', text });
        }
        if (check.stored === null) {
            return h('p', { class: 'ra-check', text: _t('hub.ra.check.unknown', 'The browser could not verify the rows.') });
        }
        const text = check.identical === true
            ? fill(_t('hub.ra.check.identical', '✓ Verified: the {n} rows match the original data file.'), { n: check.rows })
            : fill(_t('hub.ra.check.complete', '✓ Verified: all {n} rows are complete and unchanged.'), { n: check.rows });
        return h('p', { class: 'ra-check ok', text });
    }

    function tableView(stage, file) {
        if (!file) return null;
        const key = `${stage.id}/${file.subcollection}`;
        const entry = state.rows.get(key) || { loading: true };
        const name = tableName(file.table);
        const head = h('div', { class: 'ra-table-head' },
            h('strong', { text: name }),
            entry.docs ? h('span', { class: 'ra-table-file', text: fill(_t('hub.ra.rows', '{n} rows'), { n: entry.docs.length }) }) : null,
            h('span', { class: 'ra-table-actions' },
                h('button', { type: 'button', class: 'btn btn-primary', id: 'ra-download', disabled: !entry.check, onclick: () => download(file, entry),
                    title: _t('hub.ra.excel', 'Open the CSV in a text editor or a statistics package: Excel can turn values such as 1-3 into dates.') },
                    h('span', { class: 'micon micon-download', 'aria-hidden': 'true' }), ' ', _t('hub.ra.download', 'Download CSV')),
                h('button', { type: 'button', class: 'btn btn-outline', onclick: () => toggleTable(stage.id, file.subcollection) },
                    h('span', { class: 'micon micon-x', 'aria-hidden': 'true' }), ' ', _t('hub.ra.close', 'Close'))));
        const region = h('div', { class: 'ra-table-view', role: 'region', 'aria-label': name }, head);
        if (entry.loading) {
            region.append(h('p', { class: 'ra-status', role: 'status', text: fill(_t('hub.ra.loadingRows', 'Loading {table}…'), { table: name }) }));
            return region;
        }
        if (entry.error) {
            region.append(h('p', { class: 'ra-status error', role: 'status', text: isDenied(entry.error)
                ? _t('hub.ra.denied', 'Only the designated admin account can open the research programme.')
                : _t('hub.ra.rowsFail', 'The rows could not be loaded. Check your connection, then open the table again.') }));
            return region;
        }
        const hints = codebookHints(state.codebooks.get(stage.id) || [], file.table);
        const docs = entry.docs;
        const shown = docs.slice(0, ROW_CAP);
        // Through h(), which drops a null child; Element.append would write it out as "null".
        region.append(h('div', {},
            checkLine(entry.check),
            h('div', { class: 'ra-scroll', tabindex: '0' },
                h('table', { class: 'ra-table' },
                    h('thead', {}, h('tr', {}, file.columns.map((c) => h('th', { scope: 'col', title: hints[c] || null, text: c })))),
                    h('tbody', {}, shown.map((d) => h('tr', {}, file.columns.map((c) => {
                        const v = d.data[c];
                        const text = v === null || v === undefined ? '' : String(v);
                        // A long answer or note gets a column wide enough to
                        // read; on a phone the table scrolls sideways instead
                        // of stretching every row to a word per line.
                        return h('td', { class: text ? null : 'ra-null' }, text.length > LONG_TEXT ? h('div', { class: 'ra-long', text }) : text);
                    })))))),
            docs.length > shown.length
                ? h('p', { class: 'ra-hint', text: fill(_t('hub.ra.capped', 'Showing the first {shown} of {n} rows. The CSV has them all.'), { shown: shown.length, n: docs.length }) })
                : null));
        return region;
    }

    function download(file, entry) {
        if (!entry.check) return;
        const name = String(file.path || `${file.table}.csv`).split('/').pop() || 'table.csv';
        const url = URL.createObjectURL(new Blob([entry.check.csv], { type: 'text/csv;charset=utf-8' }));
        const a = h('a', { href: url, download: name });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }

    function refresh() {
        setStatus('');
        load();
    }

    // ── Arranging ──

    const copyStage = (s) => Object.assign({}, s, { hiddenTables: s.hiddenTables.slice() });

    function startArranging() {
        state.arranging = true;
        state.draft = state.stages.map(copyStage);
        state.removed = new Set();
        state.status = null;
        render();
        const first = document.querySelector('#ra-body .ra-arrange-row input');
        if (first) first.focus();
    }

    function dirty() {
        if (!state.draft) return false;
        if (state.removed.size || state.draft.length !== state.stages.length) return true;
        const pick = (s) => JSON.stringify([s.id, s.label, s.note, s.from, s.to, s.visible, s.hiddenTables]);
        return state.draft.some((s, k) => pick(s) !== pick(state.stages[k]));
    }

    async function cancelArranging() {
        if (dirty() && typeof root.mvConfirm === 'function') {
            const ok = await root.mvConfirm(_t('hub.ra.discard', 'Leave without saving? Your changes to the layout will be lost.'), {
                title: _t('hub.ra.arrange', 'Arrange studies'),
                okText: _t('hub.ra.discardOk', 'Leave without saving'),
                cancelText: _t('hub.ra.keepEditing', 'Keep editing'),
                danger: true,
            });
            if (!ok) return;
        }
        state.arranging = false;
        state.draft = null;
        state.removed = new Set();
        state.status = null;
        render();
    }

    function arrangeView() {
        const busy = state.saving;
        const toolbar = h('div', { class: 'ra-toolbar' },
            h('button', { type: 'button', class: 'btn btn-primary', id: 'ra-save', disabled: busy, onclick: save },
                h('span', { class: 'micon micon-save', 'aria-hidden': 'true' }), ' ', busy ? _t('hub.ra.saving', 'Saving…') : _t('hub.ra.save', 'Save layout')),
            h('button', { type: 'button', class: 'btn btn-outline', id: 'ra-cancel', disabled: busy, onclick: cancelArranging },
                _t('hub.common.cancel', 'Cancel')));
        const rows = state.draft.map((stage, k) => arrangeRow(stage, k, state.draft.length));
        // One disabled fieldset locks every control in the list while a save
        // is on its way: a change made then would show as saved and never be
        // written, because the batch already holds what Save sent.
        return [toolbar,
            h('p', { class: 'ra-hint', text: _t('hub.ra.arrangeHint', 'Choose which studies show and in what order. The programme’s studies keep their names; the notes and dates are yours, and the archive’s records never change.') }),
            statusLine(),
            h('fieldset', { class: 'ra-arrange-fields', disabled: busy },
                h('div', { class: 'ra-arrange-list' }, rows),
                h('button', { type: 'button', class: 'btn btn-outline', id: 'ra-add', onclick: addPlatformStage },
                    '+ ', _t('hub.ra.add', 'Add a study run on the platform')))];
    }

    function arrangeRow(stage, index, count) {
        const move = (by) => () => moveStage(index, by);
        const p = programmeStudy(stage);
        const kind = stage.kind === 'platform'
            ? _t('hub.ra.kind.platform', 'Data recorded on the platform')
            : _t('hub.ra.kind.archive', 'Imported study records');
        // A programme study can be hidden, not removed; an archive study only
        // once its records have gone.
        const removable = stage.kind === 'platform' ? !p : !stage.study;
        const id = (part) => `ra-${part}-${stage.id}`;
        const name = stageName(stage);
        const row = h('div', { class: 'ra-arrange-row' + (stage.visible ? '' : ' ra-off'), 'data-stage': stage.id },
            h('div', { class: 'ra-arrange-move' },
                h('button', { type: 'button', class: 'btn btn-outline ra-move', 'data-move': 'up', 'aria-label': fill(_t('hub.ra.up', 'Move “{name}” up'), { name }), disabled: index === 0, onclick: move(-1) }, '↑'),
                h('button', { type: 'button', class: 'btn btn-outline ra-move', 'data-move': 'down', 'aria-label': fill(_t('hub.ra.down', 'Move “{name}” down'), { name }), disabled: index === count - 1, onclick: move(1) }, '↓')),
            h('div', { class: 'ra-arrange-main' },
                h('div', { class: 'ra-arrange-top' },
                    h('label', { class: 'ra-check-label' },
                        h('input', { type: 'checkbox', class: 'ra-visible', checked: stage.visible, onchange: (e) => { stage.visible = e.target.checked; row.classList.toggle('ra-off', !stage.visible); } }),
                        ' ', _t('hub.ra.show', 'Show')),
                    h('span', { class: 'ra-arrange-kind', text: kind }),
                    removable ? h('button', { type: 'button', class: 'btn btn-outline ra-remove', onclick: () => removeStage(index) },
                        h('span', { class: 'micon micon-trash-2', 'aria-hidden': 'true' }), ' ', _t('hub.ra.remove', 'Remove')) : null),
                p ? h('p', { class: 'ra-programme-name' },
                    h('strong', { text: _t(`hub.ra.programme.${p.id}`, p.name) }), ' ',
                    // The owner's paper code: shown here, never on the page.
                    h('span', { class: 'ra-paper', text: fill(_t('hub.ra.paper', 'Paper {code}'), { code: p.paper }) })) : null,
                p ? null : h('label', { class: 'ra-field', for: id('label') }, _t('hub.ra.name', 'Name')),
                p ? null : h('input', { type: 'text', id: id('label'), class: 'ra-label', maxlength: String(LABEL_MAX), value: stage.label,
                    placeholder: stage.kind === 'platform' ? _t('hub.ra.namePh', 'For example: Teacher workshop') : name,
                    oninput: (e) => { stage.label = e.target.value; } }),
                h('label', { class: 'ra-field', for: id('note') }, _t('hub.ra.note', 'Note')),
                h('textarea', { id: id('note'), class: 'ra-note-input', rows: '2', maxlength: String(NOTE_MAX), value: stage.note,
                    oninput: (e) => { stage.note = e.target.value; } }),
                stage.kind === 'platform' ? datesRow(stage, id) : tablesChoice(stage)));
        return row;
    }

    function datesRow(stage, id) {
        const day = (key, label) => h('div', {},
            h('label', { class: 'ra-field', for: id(key) }, label),
            h('input', { type: 'date', id: id(key), class: `ra-${key}`, value: stage[key], oninput: (e) => { stage[key] = e.target.value; } }));
        const plan = plannedRange(stage);
        return h('div', { class: 'ra-dates' }, day('from', _t('hub.ra.from', 'First day')), day('to', _t('hub.ra.to', 'Last day')),
            plan ? h('p', { class: 'ra-plan', text: fill(_t('hub.ra.planned', 'Planned: {range}'), { range: plan }) }) : null);
    }

    function tablesChoice(stage) {
        const files = ((stage.study && stage.study.files) || []).filter((f) => f && f.subcollection);
        if (!files.length) return null;
        return h('fieldset', { class: 'ra-table-choice' },
            h('legend', { text: _t('hub.ra.tablesShown', 'Tables shown') }),
            files.map((f) => h('label', { class: 'ra-check-label' },
                h('input', { type: 'checkbox', 'data-sub': f.subcollection, checked: !stage.hiddenTables.includes(f.subcollection), onchange: (e) => {
                    const rest = stage.hiddenTables.filter((x) => x !== f.subcollection);
                    stage.hiddenTables = e.target.checked ? rest : rest.concat(f.subcollection);
                } }),
                ' ', tableName(f.table))));
    }

    function moveStage(index, by) {
        const to = index + by;
        if (to < 0 || to >= state.draft.length) return;
        const [stage] = state.draft.splice(index, 1);
        state.draft.splice(to, 0, stage);
        render();
        // Keep the keyboard where it was: on the same arrow of the moved row,
        // or the other one once it has reached the end.
        const row = document.querySelector(`#ra-body .ra-arrange-row[data-stage="${CSS.escape(stage.id)}"]`);
        if (row) {
            const same = row.querySelector(`.ra-move[data-move="${by < 0 ? 'up' : 'down'}"]`);
            const other = row.querySelector(`.ra-move[data-move="${by < 0 ? 'down' : 'up'}"]`);
            (same && !same.disabled ? same : other).focus();
        }
    }

    function addPlatformStage() {
        const taken = new Set(state.draft.map((s) => s.id).concat([...state.removed], state.stages.map((s) => s.id)));
        const stage = { id: newStageId(taken), kind: 'platform', label: '', note: '', from: '', to: '', order: ORDER_MAX,
            visible: true, hiddenTables: [], saved: false, study: null };
        state.draft.push(stage);
        render();
        const input = document.getElementById(`ra-label-${stage.id}`);
        if (input) input.focus();
    }

    async function removeStage(index) {
        const stage = state.draft[index];
        if (!stage) return;
        if (typeof root.mvConfirm === 'function') {
            const ok = await root.mvConfirm(_t('hub.ra.removeConfirm', 'Remove the study from the list? Only its name, dates and note go; no research data is deleted.'), {
                title: _t('hub.ra.remove', 'Remove'),
                okText: _t('hub.ra.remove', 'Remove'),
                cancelText: _t('hub.common.cancel', 'Cancel'),
                danger: true,
            });
            if (!ok) return;
        }
        // The layout may have been saved, or left, while the dialog was open.
        if (!state.arranging || !state.draft || state.saving) return;
        const at = state.draft.indexOf(stage);
        if (at === -1) return;
        if (stage.saved) state.removed.add(stage.id);
        state.draft.splice(at, 1);
        render();
    }

    const saveFailText = (err) => (isDenied(err)
        ? _t('hub.ra.saveDenied', 'The layout was refused, so nothing was saved. Refresh the page, then try again.')
        : _t('hub.ra.saveFail', 'The layout could not be saved. Check your connection, then save again.'));

    function leaveArranging(layout, status) {
        state.stages = layout;
        state.arranging = false;
        state.draft = null;
        state.removed = new Set();
        state.status = status;
    }

    async function save() {
        if (state.saving || !state.draft) return;
        const problems = stageProblems(state.draft);
        if (problems.length) {
            setStatus(problems[0], 'error');
            return;
        }
        const db = store();
        const user = root.firebase && typeof root.firebase.auth === 'function' ? root.firebase.auth().currentUser : null;
        if (!db || !user) {
            setStatus(_t('hub.ra.saveFail', 'The layout could not be saved. Check your connection, then save again.'), 'error');
            return;
        }
        // What is saved is fixed here, and the page shows exactly the saved layout.
        const layout = state.draft.map((s, k) => Object.assign(copyStage(s), {
            order: k, label: String(s.label || '').trim(), note: String(s.note || '').trim(),
            from: s.kind === 'platform' && DAY.test(s.from) ? s.from : '',
            to: s.kind === 'platform' && DAY.test(s.to) ? s.to : '',
        }));
        const now = root.firebase.firestore.FieldValue.serverTimestamp();
        const batch = db.batch();
        // A stage shown as a programme study is filed under the study's id,
        // and the stage it was saved as before goes.
        const removed = new Set(state.removed);
        for (const stage of layout) {
            if (stage.adoptedFrom && STAGE_ID.platform.test(stage.adoptedFrom)) removed.add(stage.adoptedFrom);
            delete stage.adoptedFrom;
        }
        for (const stage of layout) {
            // A study whose id no stage may carry (only a document made by
            // hand in the console: the import refuses such ids) keeps its
            // default place at the end rather than sinking the whole batch.
            if (!STAGE_ID[stage.kind].test(stage.id)) continue;
            batch.set(db.collection(STAGES).doc(stage.id), stageDocument(stage, stage.order, user.uid, now));
            stage.saved = true;
        }
        for (const id of removed) batch.delete(db.collection(STAGES).doc(id));
        state.pending = null;
        state.saving = true;
        state.status = null;
        render();
        let commit = null;
        try {
            commit = batch.commit();
            await withTimeout(commit, SAVE_TIMEOUT_MS);
            leaveArranging(layout, { text: _t('hub.ra.saved', 'Layout saved.'), kind: 'ok' });
        } catch (err) {
            if (err && err.message === 'timeout') {
                // Not lost: Firestore keeps the batch and sends it once the
                // connection is back, as the hub's other saves say. The page
                // shows the layout it sent, and says when it has landed.
                leaveArranging(layout, {
                    text: _t('hub.ra.saveTimeout', 'Not saved yet — the connection is not responding. Keep the tab open and the layout will finish saving once you are back online.'),
                    kind: 'pending',
                });
                state.pending = commit;
                commit.then(() => {
                    if (state.pending !== commit) return;
                    state.pending = null;
                    // Read it back: a Refresh while it waited showed the
                    // layout from before it.
                    if (!state.arranging) load().then(() => setStatus(_t('hub.ra.saved', 'Layout saved.'), 'ok'));
                }, (late) => {
                    if (state.pending !== commit) return;
                    state.pending = null;
                    // Refused after all: show what the server holds.
                    load().then(() => setStatus(saveFailText(late), 'error'));
                });
            } else {
                state.status = { text: saveFailText(err), kind: 'error' };
            }
        } finally {
            state.saving = false;
            render();
        }
    }

    root.MARSVET_ResearchArchive = {
        open,
        refresh,
        // Pure helpers, for the unit tests.
        canonicalJson, collectionHashText, csvField, buildCsv, sha256Hex, verifyTable, mergeStages,
        stageDocument, stageProblems, newStageId, formatDay, formatRange, tableName, today, stageStatus,
        codebookFile, codebookHints, REPLAYS, PROGRAMME, STAGE_ID, programmeStudy, stageName, studyStatus,
        plannedRange,
        LIMITS: { LABEL_MAX, NOTE_MAX, ORDER_MAX, HIDDEN_MAX, ROW_CAP },
    };
}(typeof window !== 'undefined' ? window : globalThis));
