/**
 * The Erasure requests section of the hub's Admin tab (ar-app/js/erasure-requests.js).
 *
 * The right to erasure runs through a supervised process with a full audit trail.
 * The admin supervises, and the point is a kept record. Pinned here:
 *   - the open requests, each with the date it becomes final: the grace deadline
 *     (`purgeAfter`) once marked, an estimate (the next daily run plus the grace
 *     window) while still waiting, and a flag when a request has waited past two
 *     days (a missed run);
 *   - the completed ones, from erasureAudit (purged: erased; cancelled);
 *   - a pending request waits for the admin's review: Approve or Reject is the
 *     section's ONE write, exactly the shape the rules accept from an admin
 *     (status, reviewedBy, reviewedAt), and nothing else is written;
 *   - Cancel uses the existing path, the processor's own `--cancel <id>` mode,
 *     and writes nothing;
 *   - the download: CSV and JSON of the whole record, plus the discontinuity
 *     register (analytics/export-seams.js) as a sidecar when the page has it;
 *   - pseudonymous ids only: no account uid, name or e-mail address reaches the
 *     section or the record, whatever the documents hold;
 *   - the schedule constants match the processor script and the workflow;
 *   - admins only, opened with the Admin pane however it is activated;
 *   - every line of its copy is in the hub's table in both languages.
 * Every document here is synthetic. tests/e2e is not touched.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const SRC = read('ar-app/js/erasure-requests.js');
const HUB = hubSource();
const RULES = read('firestore.rules');
const SCRIPT = read('scripts/process-deletion-requests.mjs');
const WORKFLOW = read('.github/workflows/erasure-processor.yml');

const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

// ─── A small DOM, enough for the section ────────────────────────────────────

class El {
    constructor(tag, doc) {
        this.tagName = tag.toUpperCase();
        this.ownerDocument = doc;
        this.children = [];
        this.parentNode = null;
        this.attributes = new Map();
        this.listeners = {};
        this._text = '';
        this.className = '';
        this.style = {};
        const self = this;
        this.classList = {
            contains: (c) => self.className.split(/\s+/).includes(c),
            add: (c) => { if (!self.classList.contains(c)) self.className = (self.className + ' ' + c).trim(); },
            remove: (c) => { self.className = self.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
        };
    }
    get hidden() { return this.attributes.has('hidden'); }
    set hidden(v) { if (v) this.attributes.set('hidden', ''); else this.attributes.delete('hidden'); }
    get id() { return this.attributes.get('id') || ''; }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
    click() { (this.listeners.click || []).forEach((fn) => fn({ target: this })); }
    focus() { this.ownerDocument.activeElement = this; }
    append(...nodes) {
        for (const n of nodes) {
            const node = typeof n === 'string' ? Object.assign(new El('#text', this.ownerDocument), { _text: n }) : n;
            if (node.parentNode) node.remove();
            node.parentNode = this;
            this.children.push(node);
        }
    }
    insertBefore(node, ref) {
        if (node.parentNode) node.remove();
        node.parentNode = this;
        const i = this.children.indexOf(ref);
        this.children.splice(i < 0 ? this.children.length : i, 0, node);
    }
    remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
    }
    replaceChildren(...nodes) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; this.append(...nodes); }
    set textContent(v) { this.children = []; this._text = String(v); }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
    *walk() { yield this; for (const c of this.children) yield* c.walk(); }
    all(pred) { return [...this.walk()].filter(pred); }
}

/** The hub's Admin pane, with the Research programme card in it, as hub.html has them. */
function page({ teacher, requests = [], audits = [], seams = null, fail = null, failWrite = null }) {
    const reads = [];
    const writes = [];
    const updates = [];
    const saved = [];
    const doc = { activeElement: null };
    const body = new El('body', doc);
    const admin = new El('div', doc);
    admin.setAttribute('id', 'admin');
    admin.className = 'tab-content';
    const ra = new El('div', doc);
    ra.setAttribute('id', 'ra-card');
    admin.append(new El('div', doc), ra);
    body.append(admin);
    Object.assign(doc, {
        body,
        createElement: (tag) => new El(tag, doc),
        getElementById: (id) => body.all((e) => e.id === id)[0] || null,
        querySelector: (sel) => {
            const m = sel.match(/data-request="([^"]+)"/);
            return m ? body.all((e) => e.getAttribute('data-request') === m[1])[0] || null : null;
        },
    });
    const snap = (rows) => ({ docs: rows.map(([id, data]) => ({ id, data: () => data })) });
    const firestore = () => ({
        collection: (name) => ({
            get: async (opts) => {
                reads.push([name, opts]);
                if (fail) throw fail;
                return snap(name === 'deletionRequests' ? requests : name === 'erasureAudit' ? audits : []);
            },
            doc: (id) => ({ set: () => writes.push(name),
                update: (data) => { writes.push(name); updates.push([name, id, data]); if (failWrite) throw failWrite; },
                delete: () => writes.push(name) }),
            add: () => writes.push(name),
        }),
    });
    firestore.FieldValue = { serverTimestamp: () => 'SERVER_TIMESTAMP' };
    const auth = () => ({ currentUser: teacher && teacher.uid ? { uid: teacher.uid } : null });
    const observers = [];
    const win = {
        document: doc,
        currentTeacher: teacher,
        firebase: { apps: [{}], firestore, auth },
        navigator: { clipboard: { writeText: async (t) => { win.copied = t; } } },
        MutationObserver: class { constructor(fn) { this.fn = fn; observers.push(this); } observe(el, opts) { this.el = el; this.opts = opts; } },
        URL: { createObjectURL: (b) => { saved.push(b); return 'blob:' + saved.length; }, revokeObjectURL() {} },
        Blob: class { constructor(parts, opts) { this.text = parts.join(''); this.type = opts.type; } },
        setTimeout: (fn) => { fn(); return 0; },
        console,
    };
    if (seams) win.MARSVET_exportSeams = seams;
    const ctx = withMV(vm.createContext(Object.assign(win, { Date, JSON, Math, Map, Set, Promise, Object, Array, String, Number, RegExp, Error })));
    ctx.window = ctx;
    vm.runInContext(SRC, ctx);
    const activate = () => { admin.className = 'tab-content active'; observers.forEach((o) => o.fn()); };
    const card = () => doc.getElementById('er-card');
    const text = () => (card() ? card().textContent : '');
    return { ctx, admin, card, text, reads, writes, updates, saved, observers, activate, doc,
        api: ctx.MARSVET_ErasureRequests, settle: () => new Promise((r) => setImmediate(r)) };
}

const ts = (iso) => ({ toMillis: () => Date.parse(iso) });
const DAY = 86400000;
/** [id, data] pairs as the { id, data } documents the module keeps. */
const docs = (pairs) => pairs.map(([id, data]) => ({ id, data }));
/** A value from the module's realm as plain data of the test's realm (deepEqual compares prototypes). */
const plain = (v) => JSON.parse(JSON.stringify(v));

// A spread of documents in every state the processor leaves behind. The
// request carries a pseudonym and an account uid; one carries what must
// never show: an e-mail where a pseudonym belongs.
const NOW = Date.now();
const REQUESTS = [
    ['reqWaiting', { pseudonym: 'S014', authUid: 'uidAAAA1111', requestedAt: ts(new Date(NOW - 3600e3).toISOString()),
        requestedAtIso: new Date(NOW - 3600e3).toISOString(), status: 'approved', source: 'client-revoke-consent',
        reviewedBy: 'admin1', reviewedAt: ts(new Date(NOW - 1800e3).toISOString()) }],
    ['reqReview', { pseudonym: 'S021', authUid: 'uidEEEE5555', autoReview: { verified: false, reason: 'not-confirmed' },
        requestedAt: ts(new Date(NOW - 7200e3).toISOString()),
        requestedAtIso: new Date(NOW - 7200e3).toISOString(), status: 'pending', source: 'client-revoke-consent' }],
    ['reqGrace', { pseudonym: 'P_0a1b2c3d', authUid: null, requestedAt: ts('2026-10-27T10:00:00.000Z'),
        status: 'marked', markedAt: ts('2026-10-28T03:16:40.000Z'), purgeAfter: ts('2026-11-04T03:16:40.000Z'),
        processedBy: 'process-deletion-requests.mjs', source: 'client-drain-queue' }],
    ['reqStale', { pseudonym: 'S020', authUid: 'uidBBBB2222', requestedAt: ts(new Date(NOW - 5 * DAY).toISOString()),
        status: 'approved', reviewedBy: 'admin1', reviewedAt: ts(new Date(NOW - 4 * DAY).toISOString()),
        lastError: 'events: deadline exceeded for maria.p@example.org', attempts: 2 }],
    ['reqEmail', { pseudonym: 'maria.p@example.org', authUid: 'uidCCCC3333', autoReview: { verified: false },
        requestedAt: ts('2026-10-29T10:00:00.000Z'),
        status: 'pending' }],
    ['reqDone', { pseudonym: 'S003', authUid: 'uidDDDD4444', requestedAt: ts('2026-10-01T10:00:00.000Z'),
        status: 'done', markedAt: ts('2026-10-02T03:15:30.000Z'), purgeAfter: ts('2026-10-09T03:15:30.000Z'),
        processedAt: ts('2026-10-10T03:16:00.000Z') }],
    ['reqCancelled', { pseudonym: 'S004', requestedAt: ts('2026-10-05T10:00:00.000Z'), status: 'cancelled',
        processedAt: ts('2026-10-07T12:00:00.000Z') }],
];
const AUDITS = [
    ['reqGrace', { requestId: 'reqGrace', pseudonym: 'P_0a1b2c3d', authUid: null, phase: 'marked',
        counts: { events: 12, sessions: 2, paper_micro_surveys: 3 }, markedAt: ts('2026-10-28T03:16:40.000Z'),
        purgeAfter: ts('2026-11-04T03:16:40.000Z'), graceDays: 7, processedBy: 'process-deletion-requests.mjs' }],
    ['reqDone', { requestId: 'reqDone', pseudonym: 'S003', authUid: 'uidDDDD4444', phase: 'purged',
        counts: { events: 40, sessions: 4, students: 1 }, purgeCounts: { events: 40, sessions: 4, teamsRedacted: 1 },
        markedAt: ts('2026-10-02T03:15:30.000Z'), purgeAfter: ts('2026-10-09T03:15:30.000Z'), graceDays: 7,
        purgedAt: ts('2026-10-10T03:16:00.000Z'), processedBy: 'process-deletion-requests.mjs' }],
    ['reqCancelled', { requestId: 'reqCancelled', pseudonym: 'S004', phase: 'cancelled', counts: { events: 5 },
        cancelCounts: { events: 5 }, cancelledAt: ts('2026-10-07T12:00:00.000Z') }],
];
const UIDS = ['uidAAAA1111', 'uidBBBB2222', 'uidCCCC3333', 'uidDDDD4444', 'uidEEEE5555'];

// ─── Pure helpers ───────────────────────────────────────────────────────────

const M = page({ teacher: null }).api;

test('the schedule constants are the processor\'s: seven days of grace, a daily run at 03:15 UTC', () => {
    assert.match(SCRIPT, /const GRACE_DAYS = Number\(process\.env\.ERASURE_GRACE_DAYS \|\| 7\);/);
    assert.equal(M.GRACE_DAYS, 7);
    assert.match(WORKFLOW, /- cron: '15 3 \* \* \*'/);
    assert.deepEqual({ ...M.RUN_UTC }, { hour: 3, minute: 15 });
});

test('the next daily run: later the same day, or the next day once 03:15 UTC has passed', () => {
    assert.equal(new Date(M.nextRunAfter(Date.parse('2026-10-30T01:00:00Z'))).toISOString(), '2026-10-30T03:15:00.000Z');
    assert.equal(new Date(M.nextRunAfter(Date.parse('2026-10-30T03:15:00Z'))).toISOString(), '2026-10-31T03:15:00.000Z');
    assert.equal(new Date(M.nextRunAfter(Date.parse('2026-12-31T22:00:00Z'))).toISOString(), '2027-01-01T03:15:00.000Z');
});

test('a marked request becomes final at its grace deadline, exactly', () => {
    const now = Date.parse('2026-10-30T12:00:00Z');
    const row = M.buildRow('reqGrace', REQUESTS.find(([id]) => id === 'reqGrace')[1], AUDITS[0][1], now);
    assert.equal(row.state, 'grace');
    assert.equal(row.becomes_final, '2026-11-04T03:16:40.000Z');
    assert.equal(row.becomes_final_is_estimate, false);
    assert.equal(M.formatWhen(Date.parse(row.becomes_final)), '4 Nov 2026, 03:16 UTC');
});

test('an approved request is estimated: the next daily run, plus the grace window', () => {
    const now = Date.parse('2026-10-30T12:00:00Z');
    const row = M.buildRow('r', { pseudonym: 'S014', status: 'approved', requestedAt: ts('2026-10-29T11:00:00Z'),
        reviewedAt: ts('2026-10-30T11:00:00Z') }, null, now);
    assert.equal(row.state, 'waiting');
    assert.equal(row.becomes_final, '2026-11-07T03:15:00.000Z');
    assert.equal(row.becomes_final_is_estimate, true);
    assert.equal(row.reviewed_at, '2026-10-30T11:00:00.000Z');
    assert.equal(row.stale, false);
});

test('a pending request is checked automatically, and only an unconfirmed one waits for a person', () => {
    const now = Date.parse('2026-10-30T12:00:00Z');
    // Not checked yet: the daily run approves it if it proves ownership.
    const fresh = M.buildRow('r', { pseudonym: 'S014', status: 'pending', requestedAt: ts('2026-10-30T11:00:00Z') }, null, now);
    assert.equal(fresh.state, 'checking');
    assert.equal(fresh.becomes_final, null);
    // Checked, and not confirmed: an admin decides.
    const row = M.buildRow('r', { pseudonym: 'S014', status: 'pending', requestedAt: ts('2026-10-30T11:00:00Z'),
        autoReview: { verified: false, reason: 'not-confirmed' } }, null, now);
    assert.equal(row.state, 'review');
    assert.equal(row.becomes_final, null);
    assert.equal(row.becomes_final_is_estimate, false);
    assert.equal(row.review_overdue, false);
    // Two weeks undecided is when the scheduled run fails; the row says so too.
    const old = M.buildRow('r', { pseudonym: 'S014', status: 'pending', requestedAt: ts('2026-10-15T11:00:00Z'),
        autoReview: { verified: false } }, null, now);
    assert.equal(old.review_overdue, true);
    // And an approval the daily run made is marked as its own.
    const auto = M.buildRow('r', { pseudonym: 'S014', status: 'approved', reviewedBy: 'auto',
        reviewedAt: ts('2026-10-30T03:15:00Z'), requestedAt: ts('2026-10-29T11:00:00Z') }, null, now);
    assert.equal(auto.reviewed_by, 'auto');
    const byAdmin = M.buildRow('r', { pseudonym: 'S014', status: 'approved', reviewedBy: 'admin-uid-123',
        reviewedAt: ts('2026-10-30T03:15:00Z') }, null, now);
    assert.equal(byAdmin.reviewed_by, 'admin', 'never the admin\'s uid in the record');
    assert.equal(M.REVIEW_ALERT_MS, 14 * DAY);
    assert.match(SCRIPT, /ERASURE_REVIEW_ALERT_DAYS \|\| 14\)/);
    // Rejected is closed, with the review date.
    const rec = M.buildRecord(docs([['rj', { pseudonym: 'S030', status: 'rejected', requestedAt: ts('2026-10-20T10:00:00Z'),
        reviewedAt: ts('2026-10-21T09:00:00Z') }]]), [], now);
    assert.deepEqual(plain(rec.closed.map((r) => [r.request_id, r.state, r.reviewed_at])),
        [['rj', 'rejected', '2026-10-21T09:00:00.000Z']]);
    assert.equal(rec.open.length, 0);
});

test('an approved request the run has not picked up in two days is flagged; a failed mark reads as retrying', () => {
    const now = Date.parse('2026-10-30T12:00:00Z');
    const stale = M.buildRow('r', { pseudonym: 'S014', status: 'approved', requestedAt: ts('2026-10-20T11:00:00Z'),
        reviewedAt: ts('2026-10-27T11:00:00Z') }, null, now);
    assert.equal(stale.stale, true);
    // Filed long ago but approved yesterday: the run has not missed it.
    const fresh = M.buildRow('r', { pseudonym: 'S014', status: 'approved', requestedAt: ts('2026-10-20T11:00:00Z'),
        reviewedAt: ts('2026-10-29T13:00:00Z') }, null, now);
    assert.equal(fresh.stale, false);
    const retry = M.buildRow('r', { pseudonym: 'S014', status: 'approved', attempts: 1, lastError: 'x' }, { phase: 'mark-failed' }, now);
    assert.equal(retry.state, 'retrying');
    assert.equal(M.buildRow('r', { status: 'failed', errorMessage: 'boom' }, null, now).state, 'failed');
});

test('the completed ones come from the audit: purged is erased, cancelled is cancelled', () => {
    const rec = M.buildRecord(docs(REQUESTS), docs(AUDITS), Date.parse('2026-10-30T12:00:00Z'));
    assert.deepEqual(plain(rec.closed.map((r) => [r.request_id, r.state])), [['reqDone', 'erased'], ['reqCancelled', 'cancelled']]);
    const done = rec.closed[0];
    assert.equal(done.erased_at, '2026-10-10T03:16:00.000Z');
    assert.deepEqual(plain(done.erased_counts), { events: 40, sessions: 4, teamsRedacted: 1 });
    // An audit whose request document is gone still makes the record.
    const orphan = M.buildRecord([], docs([AUDITS[1]]), Date.now());
    assert.equal(orphan.rows.length, 1);
    assert.equal(orphan.rows[0].state, 'erased');
});

test('the open ones are listed soonest-final first', () => {
    const rec = M.buildRecord(docs(REQUESTS), docs(AUDITS), Date.parse('2026-10-30T12:00:00Z'));
    assert.deepEqual(plain(rec.open.map((r) => r.request_id).slice(0, 1)), ['reqGrace']);
    assert.deepEqual(plain(rec.open.map((r) => r.request_id).sort()), ['reqEmail', 'reqGrace', 'reqReview', 'reqStale', 'reqWaiting']);
});

// ─── Pseudonymous only ──────────────────────────────────────────────────────

test('the record carries pseudonyms and request ids, never an account uid, a name or an e-mail address', () => {
    const now = Date.parse('2026-10-30T12:00:00Z');
    const rows = M.buildRecord(docs(REQUESTS), docs(AUDITS), now).rows;
    const files = M.recordFiles(rows, now);
    for (const f of files) {
        for (const uid of UIDS) assert.ok(!f.text.includes(uid), `${f.name} carries the account uid ${uid}`);
        assert.ok(!/@/.test(f.text), `${f.name} carries an e-mail address`);
    }
    const email = rows.find((r) => r.request_id === 'reqEmail');
    assert.equal(email.pseudonym, null);
    assert.equal(email.pseudonym_withheld, true);
    assert.equal(email.named_account, true, 'whether the request named an account is kept, as yes/no');
    assert.match(rows.find((r) => r.request_id === 'reqStale').last_error, /\[withheld\]/);
});

test('the record withholds document paths in error messages even after the account link expires', () => {
    const detail = '5 NOT_FOUND: no entity to update: path < Element { type: "students" name: "uidAAAA1111" } >';
    const rows = [
        M.buildRow('stopped', { status: 'failed', errorMessage: detail }, {}, NOW),
        M.buildRow('old', { status: 'done', lastError: detail }, { phase: 'purged', namedAccount: true }, NOW),
        M.buildRow('retry', { status: 'approved' }, { failures: [detail], counts: { students: detail, events: 3 } }, NOW),
        M.buildRow('current', { status: 'approved', lastError: 'students: code 5' }, {}, NOW),
    ];
    for (const f of M.recordFiles(rows, NOW)) {
        assert.doesNotMatch(f.text, /uidAAAA1111|NOT_FOUND/);
        assert.match(f.text, /students: code 5/);
    }
    assert.equal(rows[2].marked_counts.events, 3);
});

test('a finished erasure without the pair still shows it was done, and whether an account was named', () => {
    // The processor drops the pseudonym and account id from both records
    // after the purge, keeping a yes/no (unlinkFinishedErasures).
    const req = { requestedAt: ts('2026-10-01T10:00:00.000Z'), status: 'done', namedAccount: true,
        processedAt: ts('2026-10-10T03:16:00.000Z') };
    const audit = { requestId: 'reqOld', phase: 'purged', namedAccount: true, purgeCounts: { events: 40 },
        purgedAt: ts('2026-10-10T03:16:00.000Z'), pairRemovedAt: ts('2026-11-14T03:16:00.000Z') };
    const row = M.buildRow('reqOld', req, audit, Date.parse('2026-11-20T12:00:00Z'));
    assert.equal(row.state, 'erased');
    assert.equal(row.pseudonym, null);
    assert.equal(row.pseudonym_withheld, false);
    assert.equal(row.named_account, true);
    assert.equal(row.erased_at, '2026-10-10T03:16:00.000Z');
    assert.deepEqual(plain(row.erased_counts), { events: 40 });
    const anon = M.buildRow('reqAnon', { status: 'done', namedAccount: false }, { phase: 'purged', namedAccount: false }, Date.now());
    assert.equal(anon.named_account, false);
});

test('a row is built from fixed fields: an unexpected field on a document never reaches it', () => {
    const row = M.buildRow('r1', { pseudonym: 'S001', status: 'pending', name: 'Maria Papadopoulou', email: 'm@x.gr' },
        { phase: 'marked', studentName: 'Maria' }, Date.now());
    assert.deepEqual(Object.keys(row).filter((k) => !['stale', 'review_overdue', 'paper'].includes(k)), [...M.COLUMNS]);
    assert.ok(!JSON.stringify(row).includes('Maria'));
    for (const bad of ['Maria Papadopoulou', 'S01', 'uid-like-string-1234567890', '', null, 42]) {
        assert.equal(M.pseudonymOf(bad), null, String(bad));
    }
    for (const good of ['S014', 'S001-k3f9x2q', 'P007', 'P_0a1b2c3d', 'k_0a1b2c3d']) assert.equal(M.pseudonymOf(good), good);
});

test('the section on screen shows the pseudonym and never the account uid', async () => {
    const p = page({ teacher: { uid: 'admin1', isAdmin: true }, requests: REQUESTS, audits: AUDITS });
    p.activate();
    await p.settle();
    const t = p.text();
    assert.match(t, /P_0a1b2c3d/);
    assert.match(t, /S003/);
    for (const uid of UIDS) assert.ok(!t.includes(uid), uid);
    assert.ok(!t.includes('@'), 'no e-mail address on screen');
    assert.match(t, /Withheld: not a pseudonym/);
});

// ─── The record files ───────────────────────────────────────────────────────

test('the CSV: the record\'s columns, one row per request, RFC 4180 quoting, counts as text', () => {
    const now = Date.parse('2026-10-30T12:00:00Z');
    const csv = M.recordCsv(M.buildRecord(docs(REQUESTS), docs(AUDITS), now).rows);
    const lines = csv.trimEnd().split('\n');
    assert.equal(lines[0], M.COLUMNS.join(','));
    assert.equal(lines.length, 1 + REQUESTS.length);
    assert.ok(csv.endsWith('\n'));
    const done = lines.find((l) => l.startsWith('reqDone,'));
    assert.match(done, /,erased,/);
    assert.match(done, /events=40; sessions=4; teamsRedacted=1/);
    assert.equal(M.csvField('a,b'), '"a,b"');
    assert.equal(M.csvField('say "hi"'), '"say ""hi"""');
    assert.equal(M.csvField(null), '');
    assert.equal(M.csvField(true), 'yes');
    // Opened offline in a spreadsheet: free text never runs as a formula.
    assert.equal(M.csvField('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
    assert.equal(M.csvField('@SUM(1)'), "'@SUM(1)");
    assert.equal(M.csvField('2026-10-30T12:00:00.000Z'), '2026-10-30T12:00:00.000Z');
});

test('the JSON: the same rows, counts as objects, and what the identifiers are', () => {
    const now = Date.parse('2026-10-30T12:00:00Z');
    const json = JSON.parse(M.recordJson(M.buildRecord(docs(REQUESTS), docs(AUDITS), now).rows, now));
    assert.equal(json.generatedAt, '2026-10-30T12:00:00.000Z');
    assert.equal(json.graceDays, 7);
    assert.deepEqual(json.columns, [...M.COLUMNS]);
    assert.equal(json.requests.length, REQUESTS.length);
    assert.deepEqual(json.requests.find((r) => r.request_id === 'reqGrace').marked_counts,
        { events: 12, paper_micro_surveys: 3, sessions: 2 });
    assert.match(json.identifiers, /Pseudonyms and request ids only/);
});

test('the download is CSV and JSON, with the discontinuity register beside them when the page has it', () => {
    const now = Date.parse('2026-10-30T12:00:00Z');
    const rows = M.buildRecord(docs(REQUESTS), docs(AUDITS), now).rows;
    assert.deepEqual(plain(M.recordFiles(rows, now).map((f) => f.name)),
        ['erasure_record_2026-10-30.csv', 'erasure_record_2026-10-30.json']);
    // With the real register module loaded, as hub.html loads it.
    const ctx = withMV(vm.createContext({ console }));
    ctx.window = ctx;
    vm.runInContext(read('ar-app/analytics/export-seams.js'), ctx);
    vm.runInContext(SRC, ctx);
    const files = ctx.MARSVET_ErasureRequests.recordFiles(rows, now);
    assert.deepEqual(plain(files.map((f) => f.name)), ['erasure_record_2026-10-30.csv', 'erasure_record_2026-10-30.json',
        'erasure_record_seams_2026-10-30.json']);
    const seams = JSON.parse(files[2].text);
    assert.deepEqual(seams.appliesTo, ['erasure_record']);
    assert.ok(Array.isArray(seams.knownDiscontinuities) && seams.knownDiscontinuities.length > 0);
    assert.ok(Array.isArray(seams.knownGaps));
    // And hub.html does load the register before the section.
    const seamsTag = HUB.indexOf('<script src="analytics/export-seams.js"></script>');
    const tag = HUB.indexOf('<script src="js/erasure-requests.js"></script>');
    assert.ok(seamsTag > 0 && tag > seamsTag);
});

test('Download reads the queue afresh and saves every file', async () => {
    const p = page({ teacher: { uid: 'admin1', isAdmin: true }, requests: REQUESTS, audits: AUDITS,
        seams: () => ({ knownGaps: [], knownDiscontinuities: [{ id: 'X' }] }) });
    p.activate();
    await p.settle();
    const before = p.reads.length;
    p.doc.getElementById('er-download').click();
    await p.settle();
    assert.equal(p.reads.length, before + 2, 'both collections read again');
    assert.equal(p.saved.length, 3);
    assert.match(p.saved[0].text, /^request_id,pseudonym,/);
    assert.match(p.text(), /Erasure record saved: erasure_record_\d{4}-\d{2}-\d{2}\.csv, erasure_record_\d{4}-\d{2}-\d{2}\.json, erasure_record_seams_/);
});

// ─── Cancel: the existing path, no write ────────────────────────────────────

test('Cancel shows the processor\'s own cancel command for the request, and copies it', async () => {
    const p = page({ teacher: { uid: 'admin1', isAdmin: true }, requests: REQUESTS, audits: AUDITS });
    p.activate();
    await p.settle();
    const btn = p.doc.querySelector('#er-body .er-cancel[data-request="reqGrace"]');
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
    btn.click();
    const cmd = p.card().all((e) => e.className === 'er-command')[0];
    assert.equal(cmd.textContent,
        'node scripts/process-deletion-requests.mjs --cancel reqGrace');
    assert.match(p.text(), /Before 4 Nov 2026, 03:16 UTC, run the command below/);
    assert.equal(p.doc.querySelector('[data-request="reqGrace"]').getAttribute('aria-expanded'), 'true');
    const copy = p.card().all((e) => e.tagName === 'BUTTON' && /Copy command/.test(e.textContent))[0];
    copy.click();
    await p.settle();
    assert.equal(p.ctx.copied, cmd.textContent);
    assert.match(p.text(), /Command copied\./);
    assert.deepEqual(p.writes, [], 'nothing written');
});

test('Review approves a pending request: status, reviewer and server time, then a fresh read', async () => {
    const p = page({ teacher: { uid: 'admin1', isAdmin: true }, requests: REQUESTS, audits: AUDITS });
    p.activate();
    await p.settle();
    assert.equal(p.doc.querySelector('#er-body .er-cancel[data-request="reqReview"]').className, 'btn btn-outline er-review',
        'a pending request offers Review, not Cancel');
    const btn = p.doc.querySelector('[data-request="reqReview"]');
    btn.click();
    assert.match(p.text(), /Approve only if that learner told you they withdrew consent/);
    assert.equal(p.writes.length, 0, 'opening the review writes nothing');
    const readsBefore = p.reads.length;
    p.card().all((e) => e.tagName === 'BUTTON' && /Approve erasure/.test(e.textContent))[0].click();
    await p.settle();
    await p.settle();
    assert.deepEqual(plain(p.updates), [['deletionRequests', 'reqReview',
        { status: 'approved', reviewedBy: 'admin1', reviewedAt: 'SERVER_TIMESTAMP' }]]);
    assert.ok(p.reads.length > readsBefore, 'the queue is read again after the decision');
    assert.match(p.text(), /Request approved\. The next daily run marks the data\./);
});

test('a request for the answers under a paper code says who asked, and why it waits', async () => {
    const paper = (id, over) => [id, { pseudonym: 'P_0a1b2c3d', authUid: null, requestedAt: ts(new Date(NOW - 3600e3).toISOString()),
        status: 'pending', autoReview: { verified: false }, ...over }];
    const p = page({ teacher: { uid: 'admin1', isAdmin: true }, requests: [
        paper('r-paper-1', { fromRequest: 'r', lastError: 'Paper code named by another student' }),
        paper('r-paper-2', { fromRequest: 'r', lastError: 'Paper code named without a teacher' }),
        paper('r-paper-3', { fromRequest: 'r', lastError: 'Paper code matches multiple teacher scopes' }),
        paper('ofTeacher', { teacherUid: 'uidAAAA1111' }),
        paper('byStudent', { fromRequest: 'r', teacherUid: 'uidAAAA1111', status: 'approved', reviewedBy: 'auto' }),
        paper('byTeacher', { teacherUid: 'uidAAAA1111', status: 'approved', reviewedBy: 'auto' }),
    ] });
    p.activate();
    await p.settle();
    assert.match(p.text(), /the student's own questionnaire names the code/);
    assert.match(p.text(), /the teacher of the answers asked for it/);
    assert.doesNotMatch(p.text(), /filed from the learner's own account\)|uidAAAA1111/);
    for (const [id, why] of [['r-paper-1', /Another student's questionnaire names the same code/],
        ['r-paper-2', /do not name one teacher/], ['r-paper-3', /not all of one teacher/], ['ofTeacher', /not all of one teacher/]]) {
        p.doc.querySelector(`[data-request="${id}"]`).click();
        assert.match(p.text(), why, id);
        assert.match(p.text(), /rejecting closes the request and erases nothing/);
        assert.doesNotMatch(p.text(), /could not confirm that the request came from the learner/);
    }
    // The downloaded record keeps the reason; the processor writes these words.
    const row = M.buildRow('x', paper('x', { lastError: 'Paper code named by another student' })[1], null, NOW);
    assert.equal(row.last_error, 'Paper code named by another student');
    // Approved by the admin, it waits for the run; no mark has failed.
    assert.equal(M.buildRow('x', paper('x', { status: 'approved', lastError: 'Paper code matches multiple teacher scopes' })[1], null, NOW).state, 'waiting');
    for (const reason of ['matches multiple teacher scopes', 'named by another student', 'named without a teacher']) {
        assert.ok(SCRIPT.includes(`'Paper code ${reason}'`) && SRC.includes(`'Paper code ${reason}'`), reason);
    }
});

test('Review rejects a pending request, and a refused write says so', async () => {
    const p = page({ teacher: { uid: 'admin1', isAdmin: true }, requests: REQUESTS, audits: AUDITS });
    p.activate();
    await p.settle();
    p.doc.querySelector('[data-request="reqReview"]').click();
    p.card().all((e) => e.tagName === 'BUTTON' && /^ ?Reject$/.test(e.textContent.trim()) )[0].click();
    await p.settle();
    await p.settle();
    assert.deepEqual(plain(p.updates.map((u) => u[2].status)), ['rejected']);
    assert.match(p.text(), /Request rejected\. Nothing was erased\./);

    const denied = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
    const q = page({ teacher: { uid: 'admin1', isAdmin: true }, requests: REQUESTS, audits: AUDITS, failWrite: denied });
    q.activate();
    await q.settle();
    q.doc.querySelector('[data-request="reqReview"]').click();
    q.card().all((e) => e.tagName === 'BUTTON' && /Approve erasure/.test(e.textContent))[0].click();
    await q.settle();
    await q.settle();
    assert.match(q.text(), /Only an admin account can review erasure requests\./);
    // Still open, still pending: nothing changed.
    assert.match(q.text(), /Needs your decision/);
});

test('the cancel command is the processor\'s documented mode, and the workflow names the same one', () => {
    assert.match(SCRIPT, /const cancelIdx = process\.argv\.indexOf\('--cancel'\);/);
    assert.match(SCRIPT, /if \(cancelId\) \{ await cancelRequest\(cancelId\); \}/);
    assert.match(WORKFLOW, /node scripts\/process-deletion-requests\.mjs --cancel <requestId>/);
    // Keyless: the script signs in through gcloud, so no key path is shown.
    assert.equal(M.cancelCommand('abc'), 'node scripts/process-deletion-requests.mjs --cancel abc');
});

test('the section\'s one write is the review, in the one shape the rules accept from an admin', () => {
    const body = code(SRC);
    // Exactly one write call, an update of the reviewed request.
    assert.deepEqual([...body.matchAll(/\.(set|update|add|delete)\(/g)].map((m) => m[1]), ['update']);
    assert.match(body, /db\.collection\(REQUESTS\)\.doc\(requestId\)\.update\(\{\s*status: decision,\s*reviewedBy: user\.uid,\s*reviewedAt: root\.firebase\.firestore\.FieldValue\.serverTimestamp\(\),\s*\}\)/);
    assert.match(body, /if \(decision !== 'approved' && decision !== 'rejected'\) return;/);
    assert.doesNotMatch(body, /batch|runTransaction|onSnapshot/);
    const reads = [...body.matchAll(/db\.collection\((\w+)\)\.get\(SERVER\)/g)].map((m) => m[1]);
    assert.deepEqual(reads, ['REQUESTS', 'AUDIT']);
    assert.match(body, /const REQUESTS = 'deletionRequests';/);
    assert.match(body, /const AUDIT = 'erasureAudit';/);
    const dr = RULES.slice(RULES.indexOf('match /deletionRequests/{requestId}'), RULES.indexOf('match /erasureAudit/{auditId}'));
    assert.match(dr, /allow read: if isExistingAdmin\(\);/);
    // The update rule: admin, pending -> approved|rejected, three keys, stamped by the caller now.
    const upd = code(dr.slice(dr.indexOf('allow update:'), dr.indexOf('allow delete:')));
    assert.match(upd, /isExistingAdmin\(\)/);
    assert.match(upd, /resource\.data\.get\('status', ''\) == 'pending'/);
    assert.match(upd, /in \['approved', 'rejected'\]/);
    assert.match(upd, /hasOnly\(\['status', 'reviewedBy', 'reviewedAt'\]\)/);
    assert.match(upd, /get\('reviewedBy', ''\) == request\.auth\.uid/);
    assert.match(upd, /get\('reviewedAt', null\) == request\.time/);
    assert.match(dr, /allow delete: if false;/);
    const ea = RULES.slice(RULES.indexOf('match /erasureAudit/{auditId}'));
    assert.match(ea.slice(0, 200), /allow read: if isExistingAdmin\(\);\s*allow write: if false;/);
});

// ─── Who sees it, and when it opens ─────────────────────────────────────────

test('a teacher who is not an admin gets a hidden section and no read', async () => {
    for (const teacher of [undefined, null, { uid: 't1', isAdmin: false }, { uid: 't1', isAdmin: 'yes' }]) {
        const p = page({ teacher, requests: REQUESTS });
        p.activate();
        await p.settle();
        assert.equal(p.card().hidden, true);
        assert.equal(p.reads.length, 0);
    }
});

test('the section opens with the Admin pane, sits above the Research programme, and reads from the server', async () => {
    const p = page({ teacher: { uid: 'admin1', isAdmin: true }, requests: REQUESTS, audits: AUDITS });
    assert.equal(p.observers.length, 1, 'one observer on the Admin pane');
    assert.equal(p.observers[0].el, p.admin);
    assert.deepEqual([...p.observers[0].opts.attributeFilter], ['class']);
    assert.equal(p.reads.length, 0, 'nothing read before the pane opens');
    p.activate();
    await p.settle();
    assert.equal(p.card().hidden, false);
    const kids = p.admin.children.map((c) => c.id);
    assert.ok(kids.indexOf('er-card') === kids.indexOf('ra-card') - 1, 'just above the Research programme');
    assert.deepEqual(p.reads.map(([n, o]) => [n, o && o.source]),
        [['deletionRequests', 'server'], ['erasureAudit', 'server']]);
    const t = p.text();
    assert.match(t, /Open requests/);
    assert.match(t, /In the grace window/);
    assert.match(t, /4 Nov 2026, 03:16 UTC/);
    assert.match(t, /Approved over two days ago and not marked yet/);
    assert.match(t, /Needs your decision/);
    assert.match(t, /Waiting over two weeks: GDPR allows one month from the request\./);
    assert.match(t, /Completed/);
    assert.match(t, /Erased/);
});

test('a refused or failed read says so', async () => {
    const denied = page({ teacher: { uid: 'admin1', isAdmin: true }, fail: Object.assign(new Error('x'), { code: 'permission-denied' }) });
    denied.activate();
    await denied.settle();
    assert.match(denied.text(), /Only an admin account can read the erasure requests\./);
    const offline = page({ teacher: { uid: 'admin1', isAdmin: true }, fail: new Error('unavailable') });
    offline.activate();
    await offline.settle();
    assert.match(offline.text(), /could not be loaded/);
});

test('hub.html loads the module once, after the hub\'s table, with no other change to the Admin tab', () => {
    assert.equal(HUB.split('<script src="js/erasure-requests.js"></script>').length, 2);
    assert.ok(HUB.indexOf('<script src="js/erasure-requests.js"></script>') > HUB.indexOf('<script src="js/hub-i18n.js"></script>'));
    assert.doesNotMatch(HUB, /id="er-card"/, 'the module builds its own card');
});

// ─── Copy ───────────────────────────────────────────────────────────────────

test('every line of the section\'s copy is in the hub table in both languages, the English as at the call site', () => {
    const ctx = {
        document: { addEventListener() {}, readyState: 'complete', querySelectorAll: () => [], querySelector: () => null, documentElement: {} },
        localStorage: { getItem: () => null, setItem() {} }, console: { log() {}, warn() {}, error() {} },
    };
    ctx.window = ctx;
    const i18nSrc = read('ar-app/js/hub-i18n.js');
    vm.runInNewContext(i18nSrc, withMV(ctx));
    const calls = [...SRC.matchAll(/_t\('([a-zA-Z0-9_.]+)',\s*'((?:[^'\\]|\\.)*)'\)/g)].map((m) => [m[1], m[2].replace(/\\'/g, "'")]);
    assert.ok(calls.length >= 35);
    const english = new Map();
    for (const [key, fallback] of calls) {
        if (english.has(key)) assert.equal(english.get(key), fallback, `${key} has two fallbacks`);
        english.set(key, fallback);
    }
    for (const [key, en] of english) {
        assert.match(key, /^hub\.er\./);
        assert.equal(ctx.i18nT(key, '\u0000missing'), en, `${key}: the table's English is not the call site's`);
        const at = i18nSrc.search(new RegExp(`'${key.replace(/\./g, '\\.')}':\\s*\\{`));
        assert.ok(at > 0, `${key} is not in the table`);
        // The entry runs to the next key; a `},` inside a string (an English
        // "{date}," placeholder) does not end it.
        const entry = i18nSrc.slice(at, i18nSrc.indexOf("\n        '", at + 1));
        assert.match(entry, /\bel: '[^']+'/, `${key} has no Greek`);
        assert.doesNotMatch(en, /\b(this|these)\b/i, `${key}: name the thing`);
    }
});
