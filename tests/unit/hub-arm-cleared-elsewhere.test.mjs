/**
 * A research arm cleared or changed on one of a teacher's browsers came back,
 * or stayed, on another.
 *
 * teacherConditions/{uid}.assignments was written by a read-merge-write of
 * the WHOLE map in which the saving browser won per class, and a browser
 * read the doc once, at sign-in. So a browser, or a hub tab left open, that
 * held an old copy:
 *
 *   (a) put back an arm cleared elsewhere with its next unrelated pin save
 *       (and the clear records an earlier fix added still lost to two saves
 *       overlapping on such a tab while one waited on its confirm dialog);
 *   (b) wrote its old arm over one changed elsewhere, the same way;
 *   (c) kept restamping the class's teams with its stale pin on every Teams
 *       paint (mcReconcileClassCondition) until it reloaded.
 *
 * Now every pin change writes only the classes it changed, as one set() with
 * merge: true (an assignment sets assignments.<class> and removes
 * cleared.<class>; a clear deletes the one and sets the other to when; a
 * rename is both; a class delete a clear), and while the hub is open an
 * onSnapshot listener applies the doc to the browser's own pins by the rule the
 * sign-in hydration follows too, which compares no clocks: a class the cloud
 * records as cleared loses the pin held here, however late its assignedAt; a
 * class the cloud assigns takes that pin; a pin the cloud has no record of
 * is kept and given back for that class only, by a write that removes no
 * clear record. A pin set offline after a clear survives without a clock: its
 * queued write is applied over what the server holds until it lands, and
 * landing deletes the record. Only the server's copy is applied, never the
 * browser's cache.
 *
 * The listener's first version kept a pin whose assignedAt was later than
 * its class's clear record ("set offline after the clear") and gave it back.
 * Two browsers' clocks need not agree: a tablet running 30 s ahead kept a pin
 * the laptop cleared 8 s after it was set, gave it back, and the clear came
 * undone everywhere, on the laptop too. It also applied snapshots from the
 * browser's cache, older than the pins held here when a session ran without
 * persistence; and on a browser no teacher had claimed yet, the degraded
 * reveal's listener never applied anything.
 *
 * Driven with the real code lifted from ar-app/hub.html — the auth gate's
 * callback (the sign-in hydration, the listener, the degraded reveal),
 * saveConditionAssignments, the class Settings actions
 * (mcSettingsAssignCondition, the rename and the delete), the New class
 * dialog's submit, handleLogout, and mcReconcileClassCondition for what the
 * next Teams paint restamps — in one vm realm per browser tab, over one fake
 * Firestore. The fake applies set() whole or as a field merge, as the
 * emulator does (tests/firestore-rules/teacher-conditions-cleared.test.mjs
 * runs the same write shapes there); gives each tab its own connection
 * (offline, a write is queued and its own tab's listener sees it at once, and
 * a read is answered, marked fromCache, from what the tab last received or a
 * cache the test gives it; online again, the queue lands in order; a closed
 * tab's queue is lost); hands map keys back sorted, as Firestore does; lets a
 * test hold a tab's reads of the doc, its writes or its confirm dialog; and
 * runs each browser on its own clock when a test skews one.
 *
 * Fails against the unmodified tree: 25 of 30 (three of them, the re-pin on
 * a clock running behind, the first-run migration and the typed Teams count,
 * on their precondition: that tree never drops a cleared pin at all; the
 * condition_assigned case only on the New class dialog's event, which that
 * tree never wrote). The
 * five that pass there are preservation checks: the legacy global doc's
 * write, the echo of a tab's own write, the logout, a refused give-back,
 * and an older cached copy (that tree took a cached pin only when its
 * assignedAt was later). Against the branch's earlier fixes the same
 * 23 fail at 75f4953, and 7 at 5bcde02: the two clock-skew cases, the cached
 * copy, the lost offline write, the first-run migration beside a clear
 * record, the give-back crossing a clear, and the unclaimed browser's
 * degraded reveal.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const HUB = readFileSync(resolve(repo, 'ar-app/hub.html'), 'utf8');

// ── the real code ───────────────────────────────────────────────────────────

/** Brace-match from the first `{` at or after `from`. */
function braced(from) {
    const open = HUB.indexOf('{', from);
    let depth = 0;
    for (let i = open; i < HUB.length; i++) {
        if (HUB[i] === '{') depth++;
        else if (HUB[i] === '}') { depth--; if (depth === 0) return { open, close: i }; }
    }
    throw new Error('unbalanced braces');
}

/** A function declaration by name, whatever its parameters. */
function fn(name) {
    const m = new RegExp('(async )?function ' + name + '\\(').exec(HUB);
    assert.ok(m, 'missing: function ' + name);
    return HUB.slice(m.index, braced(HUB.indexOf(')', m.index)).close + 1);
}

/** `const NAME = …;`, one line or a brace-matched object. */
function constDecl(name) {
    const at = HUB.indexOf('const ' + name + ' = ');
    assert.notEqual(at, -1, 'missing: const ' + name);
    const line = HUB.slice(at, HUB.indexOf('\n', at));
    if (line.trimEnd().endsWith(';')) return line;
    return HUB.slice(at, HUB.indexOf(';', braced(at).close) + 1);
}

/** The auth gate's callback body, as it ships. */
function gateCallback() {
    const sig = 'auth.onAuthStateChanged(async (user) => {';
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, 'the auth gate callback moved — re-point this test');
    const { open, close } = braced(at + sig.length - 1);
    return HUB.slice(open + 1, close);
}

/** The gate-local deadline helper the callback calls. */
function gateHelper() {
    const at = HUB.indexOf('function gateWriteWithTimeout(');
    const start = HUB.lastIndexOf('const GATE_WRITE_TIMEOUT_MS', at);
    return HUB.slice(start, braced(at).close + 1);
}

const PAGE = [
    gateHelper(),
    constDecl('CONDITION_STORAGE_KEY'),
    constDecl('CONDITION_LABELS'),
    constDecl('CONDITION_LABEL_KEYS'),
    ...['mcConditionLabel', 'getConditionAssignments', 'saveConditionAssignments', 'mcClassPinnedCondition',
        'mcReconcileClassCondition', 'mcValidDeliberationSeconds', 'mcSettingsAssignCondition',
        'mcSettingsRenameClass', 'mcSettingsDeleteClass', 'mcV2SubmitCreateClass', 'handleLogout'].map(fn),
    'globalThis.__signIn = async function (user) {\n' + gateCallback() + '\n};',
].join('\n');

// ── one Firestore, a connection per tab ─────────────────────────────────────

const DELETE = Object.freeze({ fieldValue: 'delete' });
const STAMP = Object.freeze({ fieldValue: 'serverTimestamp' });
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && v !== DELETE && v !== STAMP;
/** A copy that keeps the FieldValue sentinels themselves. */
const copy = (v) => (v === DELETE || v === STAMP ? v
    : Array.isArray(v) ? Array.from(v, copy)
        : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v);

/** A value as stored: the server time resolved; delete() exists only in a merge. */
function stored(v) {
    if (v === STAMP) return 'server-time';
    assert.notEqual(v, DELETE, 'FieldValue.delete() written outside a merge');
    if (Array.isArray(v)) return Array.from(v, stored);
    if (isMap(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stored(x)]));
    return v;
}

/**
 * set(…, {merge: true}) as the emulator applies it: a nested map merges key
 * by key, delete() removes that one key, any other value (an empty map too)
 * replaces, and a map left empty is kept only if it was there before.
 */
function merged(prev, data) {
    const out = isMap(prev) ? { ...prev } : {};
    for (const [k, v] of Object.entries(data)) {
        if (v === DELETE) delete out[k];
        else if (isMap(v) && Object.keys(v).length) {
            const m = merged(out[k], v);
            if (Object.keys(m).length || k in out) out[k] = m;
        } else out[k] = stored(v);
    }
    return out;
}

function applySet(prev, data, opts) {
    if (opts === undefined) return stored(data);
    if (opts.mergeFields) {   // an earlier fix's shape, kept so the suite can run against it
        const out = { ...(prev || {}) };
        for (const f of opts.mergeFields) out[f] = stored(data[f]);
        return out;
    }
    assert.deepEqual(Object.keys(opts), ['merge'], 'unmodelled set options: ' + JSON.stringify(opts));
    return merged(prev, data);
}

/** Firestore hands map keys back in its own order, not the writer's. */
function sorted(v) {
    if (Array.isArray(v)) return Array.from(v, sorted);
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])]));
    return v;
}

class Cloud {
    constructor() { this.docs = {}; this.clients = new Set(); this.log = []; this.n = 0; }
    commit(path, data, opts, from) {
        this.docs[path] = applySet(this.docs[path], data, opts);
        this.log.push({ from, path, data, opts });
        for (const c of this.clients) c.changed(path);
    }
    pins() { return (this.docs[TC] && this.docs[TC].assignments) || {}; }
    /** The per-teacher pin writes, in order. */
    pinWrites() { return this.log.filter((w) => w.path === TC); }
    events(type) {
        return Object.entries(this.docs).filter(([p, d]) => p.startsWith('events/') && d.eventType === type)
            .map(([, d]) => d);
    }
}

class Connection {
    constructor(cloud, name) {
        this.cloud = cloud; this.name = name; this.online = true;
        this.queue = []; this.known = {}; this.listeners = []; this.held = null;
        this.refuse = false; this.refused = 0;   // refuse: the rules turn down its pin writes
        this.writesHeld = false;                 // online, its writes wait on the wire (releaseWrites)
        cloud.clients.add(this);
    }
    close() { this.cloud.clients.delete(this); for (const l of this.listeners) l.active = false; this.queue = []; }
    /** What the tab sees of a doc: the server's (offline, its last copy), its unsent writes on top. */
    view(path) {
        let d = this.online ? this.cloud.docs[path] : this.known[path];
        d = d === undefined ? undefined : structuredClone(d);
        for (const w of this.queue) if (w.path === path) d = applySet(d, w.data, w.opts);
        return d;
    }
    snap(path, fromCache) {
        const d = this.view(path);
        return {
            id: path.split('/')[1],
            exists: d !== undefined,
            data: () => (d === undefined ? undefined : sorted(structuredClone(d))),
            metadata: { fromCache, hasPendingWrites: this.queue.some((w) => w.path === path) },
        };
    }
    deliver(l, fromCache) {
        setImmediate(() => {
            if (!l.active) return;
            const s = this.snap(l.path, fromCache);
            if (!fromCache) this.remember(l.path);
            const key = JSON.stringify(s.exists ? s.data() : null);
            const meta = JSON.stringify(s.metadata);
            if (key === l.key && (meta === l.meta || !l.opts.includeMetadataChanges)) return;
            l.key = key; l.meta = meta;
            l.next(s);
        });
    }
    changed(path) {
        if (!this.online) return;
        for (const l of this.listeners) if (l.active && l.path === path) this.deliver(l, false);
    }
    /** The server's copy, as the connection last received it (persistence is off: memory only). */
    remember(path) {
        const d = this.cloud.docs[path];
        this.known[path] = d === undefined ? undefined : structuredClone(d);
    }
    goOffline() { this.online = false; }
    goOnline() {
        this.online = true;
        const q = this.queue;
        this.queue = [];
        for (const w of q) this.cloud.commit(w.path, w.data, w.opts, this.name);
        for (const l of this.listeners) if (l.active) this.deliver(l, false);
    }
    holdReads() { let release; const promise = new Promise((r) => { release = r; }); this.held = { promise, release }; }
    releaseReads() { const h = this.held; this.held = null; if (h) h.release(); }
    holdWrites() { this.writesHeld = true; }
    releaseWrites() {
        this.writesHeld = false;
        const q = this.queue;
        this.queue = [];
        for (const w of q) this.cloud.commit(w.path, w.data, w.opts, this.name);
    }
    collection(c) {
        return {
            doc: (id) => this.ref(c + '/' + id),
            add: async (data) => {
                const id = 'auto-' + (++this.cloud.n);
                this.ref(c + '/' + id).set(data);
                return { id };
            },
        };
    }
    ref(path) {
        const self = this;
        return {
            id: path.split('/')[1],
            async get() {
                if (self.held && path === TC) await self.held.promise;
                if (!self.online) {
                    // Offline, the SDK answers from the cache when the doc is in it.
                    if (self.known[path] === undefined) throw new Error('Failed to get document because the client is offline.');
                    return self.snap(path, true);
                }
                self.remember(path);
                return self.snap(path, false);
            },
            set(data, opts) {
                const w = { path, data: copy(data), opts: opts === undefined ? undefined : { ...opts } };
                if (self.refuse && path === TC) { self.refused++; return Promise.reject(new Error('permission-denied')); }
                if (self.online && !self.writesHeld) { self.cloud.commit(w.path, w.data, w.opts, self.name); return Promise.resolve(); }
                self.queue.push(w);
                for (const l of self.listeners) if (l.active && l.path === path) self.deliver(l, !self.online);
                return new Promise(() => {});   // an offline (or held) write never settles
            },
            async update(data) {
                if (!self.online) return new Promise(() => {});
                self.cloud.commit(path, { ...(self.cloud.docs[path] || {}), ...copy(data) }, undefined, self.name);
            },
            onSnapshot(a, b, c) {
                let opts = {}, next = a, error = b;
                if (a && typeof a === 'object' && typeof a.next !== 'function') { opts = a; next = b; error = c; }
                const l = { path, opts, next, error, active: true, key: undefined, meta: undefined };
                self.listeners.push(l);
                self.deliver(l, !self.online);
                return () => { l.active = false; };
            },
        };
    }
}

// ── a browser: one localStorage, the tab open in it ─────────────────────────

const UID = 'T1';
const EMAIL = 'px01@example.org';
const TC = 'teacherConditions/' + UID;
const LEGACY = 'settings/conditionAssignments';
const PIN_KEY = 'marsvet-condition-assignments';
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)); };

function storage() {
    const store = new Map();
    return {
        store,
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
}

/** Every `new Date()` a second after the last, on every browser's clock. */
function makeClock() {
    const clock = { t: Date.parse('2026-09-01T12:00:00.000Z') };
    /** `Date` on a browser whose clock runs `skewMs` ahead of the world's. */
    clock.skewed = (skewMs) => class ClockDate extends Date {
        constructor(...a) { if (a.length) super(...a); else { clock.t += 1000; super(clock.t + skewMs); } }
        static now() { return clock.t + skewMs; }
    };
    clock.Date = clock.skewed(0);
    return clock;
}

class Tab {
    constructor(world, browser) {
        const tab = this;
        this.browser = browser;
        this.conn = new Connection(world.cloud, browser.name);
        this.stamps = []; this.errors = []; this.warnings = []; this.confirms = [];
        this.settingsPaints = 0;
        this.panelPaints = [];
        // The Teams panel's "Teams" count: renderTeacherPanel replaces the
        // input with a fresh one at 1, as the real one does.
        this.teamCount = { value: '1', focused: false, focus() { this.focused = true; } };
        this.form = {};
        this.holdNextConfirm = false;   // the next confirm dialog waits for held(answer)
        this.held = null;
        const ls = browser.ls;
        const ctx = {
            localStorage: ls,
            sessionStorage: storage(),
            db: this.conn,
            firebase: {
                apps: [{}],
                auth: () => ({ signOut: async () => {}, currentUser: { uid: UID } }),
                firestore: { FieldValue: { delete: () => DELETE, serverTimestamp: () => STAMP } },
            },
            console: { log() {}, warn: (...a) => tab.warnings.push(a.join(' ')), error: (...a) => tab.errors.push(a.join(' ')) },
            setTimeout, clearTimeout,
            Date: browser.Date,
            location: { replace() {} },
            addEventListener() {},
            MARSVET_clearFirestoreCache: async () => {},
            document: {
                documentElement: { style: {} },
                querySelectorAll: () => [],
                getElementsByName: () => [],
                getElementById: (id) => ({
                    'mc-settings-rename-input': { value: tab.form.rename },
                    'mc-v2-new-name': { value: tab.form.name, focus() {} },
                    'mc-v2-new-week': { value: '1' },
                    'mc-v2-new-deliberation': { value: '30' },
                    'mc-v2-new-info': { value: 'role' },
                    'mc-v2-new-weights': { value: 'default' },
                    'tm-team-count': tab.teamCount,
                })[id] || null,
                get activeElement() { return tab.teamCount.focused ? tab.teamCount : null; },
            },
            hubT: (k, d) => d,
            mvConfirm: (msg, o) => tab.confirm(o),
            mvAlert() {},
            mcSettingsShowStatus() {},
            mcRenderSettingsSubtab: () => { tab.settingsPaints++; },
            mcRenderClassList() {},
            mcRenderActiveSubtab() {},
            mcRenderDetailHeader() {},
            mcV2ApplyMode() {}, mcV2RenderClassScreen() {}, mcV2CloseCreateClassModal() {},
            mcV2SetCreateClassError: (m) => tab.errors.push('create: ' + m),
            mcV2GetSelectedRadio: (g) => tab.form[g] || '',
            mcValidLeaderboardWeights: () => true,
            displayTeacherInfo() {},
            getClasses: () => JSON.parse(ls.getItem('marsvet-classes') || '[]'),
            saveClasses: (c) => ls.setItem('marsvet-classes', JSON.stringify(c)),
            endSessionForDeletedClass: async () => true,
            currentSession: null,
            SESSION_STATES: { ACTIVE: 'active', ENDED: 'ended' },
            mcActiveSubtab: 'settings',
            TeamManagerUI: {
                renderTeacherPanel: (id, cls) => {
                    tab.panelPaints.push([id, cls]);
                    tab.teamCount = { value: '1', focused: false, focus() { this.focused = true; } };
                },
            },
            AppState: {
                sel: null,
                getSelectedClassName() { return this.sel; },
                setSelectedClass(n) { this.sel = n; },
                getClassSpecId: (n) => 'C-' + n,
            },
            // The tab's cached team docs, by class name.
            TeamManager: {
                getAllTeams: (specId) => browser.teams[String(specId).slice(2)] || [],
                setClassCondition: (cls, cond) => {
                    tab.stamps.push([cls, cond]);
                    let changed = 0;
                    for (const t of browser.teams[cls] || []) if (t.condition !== cond) { t.condition = cond; changed++; }
                    return { changed, synced: Promise.resolve(true) };
                },
                refreshClassTeamsFromCloud: () => Promise.resolve(),
            },
        };
        ctx.window = ctx;
        vm.createContext(ctx);
        vm.runInContext(PAGE, ctx);
        this.ctx = ctx;
    }
    confirm(o) {
        this.confirms.push(o && o.title);
        if (!this.holdNextConfirm) return Promise.resolve(true);
        this.holdNextConfirm = false;
        return new Promise((r) => { this.held = r; });
    }
    async signIn() { await this.ctx.__signIn({ uid: UID, email: EMAIL, emailVerified: false }); await settle(); return this; }
    select(cls) { this.ctx.AppState.sel = cls; }
    /** Settings → Research condition, as the select's onchange calls it; '' is "Not assigned". */
    async choose(cls, cond) { this.select(cls); await this.ctx.mcSettingsAssignCondition(cond); await settle(); }
    async rename(from, to) { this.select(from); this.form.rename = to; this.ctx.mcSettingsRenameClass(); await settle(); }
    async deleteClass(cls) { this.select(cls); await this.ctx.mcSettingsDeleteClass(); await settle(); }
    async newClass(name, cond) {
        Object.assign(this.form, { name, 'mc-v2-condition': cond || '', 'mc-v2-track': 'tourism' });
        this.ctx.mcV2SubmitCreateClass();
        await settle();
    }
    async logout() { await this.ctx.handleLogout(); await settle(); }
    /** What the next Teams paint of the class restamps its teams with. */
    teamsPaint(cls) {
        const n = this.stamps.length;
        this.ctx.mcReconcileClassCondition(cls);
        return this.stamps.slice(n);
    }
    pins() { return JSON.parse(this.browser.ls.getItem(PIN_KEY) || '{}'); }
    arm(cls) { const p = this.pins()[cls]; return p ? p.condition : null; }
    syncErrors() { return this.errors.filter((e) => /sync|condition/i.test(e)); }
}

class Browser {
    constructor(world, name, local, { skewMs = 0 } = {}) {
        this.world = world; this.name = name; this.ls = storage(); this.teams = {};
        this.Date = world.clock.skewed(skewMs);   // its own clock, `skewMs` ahead
        this.ls.setItem(PIN_KEY, JSON.stringify(local));
        this.tab = new Tab(world, this);
    }
    /** Close the tab (its unsent writes die with it: persistence is not guaranteed) and open a new one. */
    reload() { const online = this.tab.conn.online; this.tab.conn.close(); this.tab = new Tab(this.world, this); if (!online) this.tab.conn.goOffline(); return this.tab; }
}

const pin = (condition, assignedAt) => ({ condition, assignedAt, assignedBy: EMAIL });
const T10 = '2026-09-01T10:00:00.000Z';
const CLASSES = ['Alpha', 'Beta', 'Gamma', 'Delta'];

/** One teacher, the cloud holding `pins`, and browsers that each start from `local` (default: the same pins). */
function world(pins = {}) {
    const w = { cloud: new Cloud(), clock: makeClock() };
    w.cloud.docs['teachers/' + UID] = { activated: true, email: EMAIL, name: 'PX 01' };
    w.cloud.docs['teacherClasses/' + UID] = {
        classes: CLASSES.map((name) => ({ name, week: 1, ownerUid: UID, specId: 'C-' + name })), ownerUid: UID,
    };
    w.cloud.docs[TC] = { assignments: structuredClone(pins), ownerUid: UID };
    w.browser = (name, local = pins, opts) => new Browser(w, name, structuredClone(local), opts);
    return w;
}

/** Two browsers of the teacher, both signed in, tabs open. */
async function twoBrowsers(pins) {
    const w = world(pins);
    const a = w.browser('laptop');
    const b = w.browser('tablet');
    await a.tab.signIn();
    await b.tab.signIn();
    return { w, a, b, A: a.tab, B: b.tab };
}

const BASE = { Alpha: pin('AR_ASYMMETRIC', T10), Beta: pin('PAPER_SYMMETRIC', T10) };

/** The arm the cloud holds for a class, as a hub reads it (null: none, or a clear record). */
function cloudArm(w, cls) {
    const d = w.cloud.docs[TC] || {};
    if (d.cleared && typeof d.cleared[cls] === 'string') return null;
    const p = (d.assignments || {})[cls];
    return p ? p.condition : null;
}

/** The time a browser's last pin write recorded for a class's clear (undefined: none). */
function clearStamp(w, from, cls) {
    const x = w.cloud.pinWrites().filter((x) => x.from === from).pop();
    return ((x && x.data.cleared) || {})[cls];
}

/** A write to the doc from somewhere else, so every open listener fires (`replace`: a whole-document set). */
async function elsewhere(w, data, { replace = false } = {}) {
    w.cloud.commit(TC, data, replace ? undefined : { merge: true }, 'elsewhere');
    await settle();
}

// ── (a) a clear reaches the other browser and stays a clear ─────────────────

test('a clear on one browser reaches the tab open on another, and its next save does not bring the arm back', async () => {
    const { w, a, A, B } = await twoBrowsers(BASE);
    await A.choose('Alpha', '');
    assert.equal(B.arm('Alpha'), null, 'the open tab kept the cleared pin');
    assert.deepEqual(B.teamsPaint('Alpha'), [], 'its Teams paint restamps the class with the cleared arm');
    await B.choose('Gamma', 'AR_SYMMETRIC');   // unrelated: a first assignment, no dialog
    assert.equal(cloudArm(w, 'Alpha'), null, 'the open tab\'s save put the cleared arm back in the cloud');
    assert.equal(cloudArm(w, 'Gamma'), 'AR_SYMMETRIC');
    assert.equal(cloudArm(w, 'Beta'), 'PAPER_SYMMETRIC');
    assert.equal(A.arm('Alpha'), null);
    assert.equal((await a.reload().signIn()).arm('Alpha'), null, 'the clearing browser took the arm back at sign-in');
    assert.deepEqual([...A.syncErrors(), ...B.syncErrors()], []);
});

test('two overlapping saves on that tab, one held by its confirm dialog, do not re-pin the cleared arm', async () => {
    // The interleaving the last review reproduced. The tablet's reads of the
    // doc are slow: it pins Gamma (no dialog), then starts changing Beta's
    // arm (a dialog); the laptop clears Alpha; the Gamma save's read comes
    // back while the dialog is still open, and then the teacher confirms.
    const { w, A, B } = await twoBrowsers(BASE);
    B.conn.holdReads();
    B.select('Gamma');
    const gamma = B.ctx.mcSettingsAssignCondition('AR_ASYMMETRIC');
    B.select('Beta');
    B.holdNextConfirm = true;
    const beta = B.ctx.mcSettingsAssignCondition('AR_SYMMETRIC');
    await settle();
    assert.equal(typeof B.held, 'function', 'precondition: changing Beta\'s arm asks first');
    await A.choose('Alpha', '');
    B.conn.releaseReads();
    await gamma;
    await settle();
    B.held(true);
    await beta;
    // Before the save's own echo comes back: it applied Beta to the map as
    // it stands now, not the copy the action read before its dialog.
    assert.equal(B.arm('Alpha'), null, 'the save put the cleared pin back here, from the copy read before the dialog');
    await settle();
    B.conn.releaseReads();
    await settle();
    assert.equal(cloudArm(w, 'Alpha'), null, 'the cleared arm is pinned again in the cloud');
    assert.equal(B.arm('Alpha'), null, 'the tablet holds the cleared arm again');
    assert.deepEqual(B.teamsPaint('Alpha'), []);
    assert.equal(cloudArm(w, 'Beta'), 'AR_SYMMETRIC');
    assert.equal(cloudArm(w, 'Gamma'), 'AR_ASYMMETRIC');
    assert.equal(A.arm('Alpha'), null);
    assert.equal(A.arm('Beta'), 'AR_SYMMETRIC', 'the laptop\'s open tab did not take the new arm');
    assert.equal(A.arm('Gamma'), 'AR_ASYMMETRIC');
});

test('a clear holds against a pin stamped by a clock running ahead: the open tab that set it lets it go', async () => {
    // The tablet's clock runs 30 s ahead of the laptop's. Its pin of Gamma
    // reaches the laptop's open tab, and the teacher clears Gamma there 8 s
    // later: by the two stamps, before the pin was set.
    const w = world(BASE);
    const A = await w.browser('laptop').tab.signIn();
    const B = await w.browser('tablet', BASE, { skewMs: 30 * 1000 }).tab.signIn();
    await B.choose('Gamma', 'AR_SYMMETRIC');
    const stamped = B.pins().Gamma.assignedAt;
    assert.equal(A.arm('Gamma'), 'AR_SYMMETRIC', 'the laptop\'s open tab did not take the tablet\'s pin');
    w.clock.t += 8 * 1000;
    await A.choose('Gamma', '');
    assert.ok(clearStamp(w, 'laptop', 'Gamma') < stamped, 'precondition: by the two clocks the clear is older than the pin');
    assert.equal(B.arm('Gamma'), null, 'the tablet kept the pin, set "after" the clear by its own clock');
    assert.equal(cloudArm(w, 'Gamma'), null, 'the tablet gave the cleared arm back to the cloud');
    assert.equal(A.arm('Gamma'), null, 'the clear came undone on the laptop that made it');
    assert.deepEqual(B.teamsPaint('Gamma'), [], 'the tablet\'s Teams paint restamps the class with the cleared arm');
    assert.equal(w.cloud.pinWrites().filter((x) => x.from === 'tablet').length, 1, 'the tablet wrote the pin again');
});

test('a clear holds against a pin stamped by a clock minutes ahead, when the browser that set it signs in again', async () => {
    // The tablet's clock runs five minutes ahead. It pins Gamma and is
    // closed; the laptop signs in, takes the pin, and clears it two minutes
    // later. The tablet's next sign-in reads a clear three minutes "older"
    // than its pin.
    const w = world(BASE);
    const b = w.browser('tablet', BASE, { skewMs: 5 * 60 * 1000 });
    await b.tab.signIn();
    await b.tab.choose('Gamma', 'AR_SYMMETRIC');
    const stamped = b.tab.pins().Gamma.assignedAt;
    b.reload();                                      // closed, its write landed
    const A = await w.browser('laptop').tab.signIn();
    assert.equal(A.arm('Gamma'), 'AR_SYMMETRIC', 'precondition: the laptop took the pin at sign-in');
    w.clock.t += 2 * 60 * 1000;
    await A.choose('Gamma', '');
    const clearedAt = clearStamp(w, 'laptop', 'Gamma');
    assert.ok(!clearedAt || clearedAt < stamped, 'precondition: by the two clocks the clear is older than the pin');
    const B = await b.tab.signIn();
    assert.equal(B.arm('Gamma'), null, 'the tablet kept the cleared pin at sign-in');
    assert.equal(cloudArm(w, 'Gamma'), null, 'the tablet gave the cleared arm back to the cloud');
    assert.equal(A.arm('Gamma'), null, 'the clear came undone on the laptop that made it');
    assert.deepEqual(B.teamsPaint('Gamma'), []);
    await B.choose('Delta', 'PAPER_ASYMMETRIC');     // unrelated
    assert.equal(cloudArm(w, 'Gamma'), null, 'the tablet\'s next save put the cleared arm back');
});

// ── (b) a change reaches the other browser and is not written over ──────────

test('an arm changed on one browser is adopted by the tab open on another, and its next save does not write the old one back', async () => {
    const { w, a, A, B } = await twoBrowsers(BASE);
    await A.choose('Alpha', 'AR_SYMMETRIC');
    assert.equal(A.confirms.length, 1, 'precondition: a change asks first');
    assert.equal(B.arm('Alpha'), 'AR_SYMMETRIC', 'the open tab kept the old arm');
    await B.choose('Gamma', 'PAPER_ASYMMETRIC');
    assert.equal(cloudArm(w, 'Alpha'), 'AR_SYMMETRIC', 'the open tab\'s save wrote the old arm over the change');
    assert.equal(A.arm('Alpha'), 'AR_SYMMETRIC');
    assert.equal(A.arm('Gamma'), 'PAPER_ASYMMETRIC', 'the laptop\'s open tab did not take the tablet\'s pin');
    assert.equal((await a.reload().signIn()).arm('Alpha'), 'AR_SYMMETRIC');
});

test('a change made on a browser whose clock is behind still replaces the pin held on another', async () => {
    // The tablet's pin was stamped by a clock running a day ahead.
    const { b, A, B } = await twoBrowsers({ ...BASE, Alpha: pin('AR_ASYMMETRIC', '2026-09-02T12:00:00.000Z') });
    b.teams = { Alpha: [{ condition: 'AR_ASYMMETRIC' }] };
    await A.choose('Alpha', 'PAPER_SYMMETRIC');      // stamped now: a day "before" the tablet's pin
    assert.equal(B.arm('Alpha'), 'PAPER_SYMMETRIC', 'the tablet kept its own pin for its later assignedAt');
    assert.deepEqual(B.teamsPaint('Alpha'), [['Alpha', 'PAPER_SYMMETRIC']]);
    assert.equal((await b.reload().signIn()).arm('Alpha'), 'PAPER_SYMMETRIC', 'the tablet took its own pin back at sign-in');
});

// ── (c) the Teams paint ─────────────────────────────────────────────────────

test('the next Teams paint on the other browser restamps from the corrected pin', async () => {
    const { b, A, B } = await twoBrowsers(BASE);
    b.teams = { Alpha: [{ condition: 'AR_ASYMMETRIC' }], Beta: [{ condition: 'PAPER_SYMMETRIC' }] };
    await A.choose('Alpha', 'AR_SYMMETRIC');
    await A.choose('Beta', '');
    assert.deepEqual(B.teamsPaint('Alpha'), [['Alpha', 'AR_SYMMETRIC']],
        'the tablet restamped the class\'s teams with the arm the laptop changed');
    assert.deepEqual(B.teamsPaint('Beta'), [], 'the tablet restamped the class\'s teams with the cleared arm');
    assert.equal(b.teams.Alpha[0].condition, 'AR_SYMMETRIC');
    assert.equal(b.teams.Beta[0].condition, 'PAPER_SYMMETRIC', 'a clear unstamps nobody');
});

test('an older copy in the browser\'s cache never replaces the pins held here, so a Teams paint offline restamps no old arm', async () => {
    // The tablet changed Alpha's arm and re-pinned Beta in a session whose
    // persistence was off: the cloud and its localStorage took both, its
    // IndexedDB cache kept the copy from before. It then signs in offline,
    // and the SDK answers from that cache.
    const T11 = '2026-09-01T11:00:00.000Z';
    const T1130 = '2026-09-01T11:30:00.000Z';
    const now = { Alpha: pin('AR_SYMMETRIC', T1130), Beta: pin('PAPER_SYMMETRIC', T1130) };
    const w = world(now);
    const b = w.browser('tablet');
    b.teams = { Alpha: [{ condition: 'AR_SYMMETRIC' }], Beta: [{ condition: 'PAPER_SYMMETRIC' }] };
    const t = b.tab;
    t.conn.known = {
        ['teachers/' + UID]: structuredClone(w.cloud.docs['teachers/' + UID]),
        ['teacherClasses/' + UID]: structuredClone(w.cloud.docs['teacherClasses/' + UID]),
        [TC]: { assignments: { Alpha: pin('AR_ASYMMETRIC', T10) }, cleared: { Beta: T11 }, ownerUid: UID },
    };
    t.conn.goOffline();
    await t.signIn();
    assert.ok(!t.warnings.some((x) => /teachers doc read failed/.test(x)), 'precondition: the cached teachers doc let the sign-in run');
    assert.equal(t.arm('Alpha'), 'AR_SYMMETRIC', 'the cached copy\'s older arm replaced the one held here');
    assert.equal(t.arm('Beta'), 'PAPER_SYMMETRIC', 'the cached copy\'s clear record dropped a pin set since');
    assert.deepEqual(t.teamsPaint('Alpha'), [['Alpha', 'AR_SYMMETRIC']], 'the Teams paint restamped the class with the old arm');
    assert.equal(b.teams.Alpha[0].condition, 'AR_SYMMETRIC');
    t.conn.goOnline();
    await settle();
    assert.deepEqual(t.pins(), now);
    assert.deepEqual(w.cloud.pins(), now);
    assert.deepEqual(w.cloud.pinWrites(), [], 'the offline sign-in wrote pins');
});

// ── (d) offline ─────────────────────────────────────────────────────────────

test('a pin set offline after a clear survives: its queued write lands, and the other tab takes it', async () => {
    const { w, A, B } = await twoBrowsers(BASE);
    B.conn.goOffline();
    await A.choose('Alpha', '');
    await B.choose('Alpha', 'PAPER_ASYMMETRIC');
    assert.equal(B.arm('Alpha'), 'PAPER_ASYMMETRIC');
    B.conn.goOnline();
    await settle();
    assert.equal(cloudArm(w, 'Alpha'), 'PAPER_ASYMMETRIC', 'the pin set after the clear did not reach the cloud');
    assert.equal(B.arm('Alpha'), 'PAPER_ASYMMETRIC', 'the pin set after the clear was dropped');
    assert.equal(A.arm('Alpha'), 'PAPER_ASYMMETRIC', 'the laptop\'s open tab did not take it');
});

test('a pin set offline after a clear, whose write died with the tab, goes at the next sign-in, on every browser alike', async () => {
    // Only a lost write leaves a pin here for a class the cloud records as
    // cleared, and nothing tells it from a stale one: their stamps come from
    // two clocks. Kept and given back, a stale one undid the clear everywhere.
    const { w, a, b, A, B } = await twoBrowsers(BASE);
    B.conn.goOffline();
    await A.choose('Alpha', '');
    await B.choose('Alpha', 'PAPER_ASYMMETRIC');
    b.reload();                  // closed while offline: its queued write is lost
    b.tab.conn.goOnline();
    await b.tab.signIn();
    assert.equal(b.tab.arm('Alpha'), null, 'the tablet kept a pin the cloud records as cleared');
    assert.equal(cloudArm(w, 'Alpha'), null, 'the tablet gave it back over the clear');
    assert.equal(A.arm('Alpha'), null, 'the laptop\'s open tab took it over its own clear');
    assert.deepEqual(b.tab.teamsPaint('Alpha'), []);
    assert.equal((await a.reload().signIn()).arm('Alpha'), null);
});

test('a pin set before a clear the browser missed while offline is dropped there, not given back', async () => {
    const { w, b, A, B } = await twoBrowsers(BASE);
    B.conn.goOffline();
    await A.choose('Alpha', '');
    assert.equal(B.arm('Alpha'), 'AR_ASYMMETRIC', 'precondition: offline, the tablet has not heard');
    B.conn.goOnline();
    await settle();
    assert.equal(B.arm('Alpha'), null, 'the tablet kept the cleared pin once back online');
    assert.equal(cloudArm(w, 'Alpha'), null, 'the tablet gave the cleared pin back');
    assert.equal((await b.reload().signIn()).arm('Alpha'), null);
});

// ── (e) rename and delete ───────────────────────────────────────────────────

test('a rename on one browser moves the pin on the other, and the old name does not come back', async () => {
    const { w, b, A, B } = await twoBrowsers(BASE);
    await A.rename('Alpha', 'Alpha 2');
    assert.equal(B.arm('Alpha'), null, 'the old name kept its pin on the other browser');
    assert.equal(B.arm('Alpha 2'), 'AR_ASYMMETRIC', 'the new name has no pin on the other browser');
    assert.equal(B.pins()['Alpha 2'].assignedAt, T10, 'the pin moves as it was');
    await B.choose('Gamma', 'AR_SYMMETRIC');
    assert.equal(cloudArm(w, 'Alpha'), null, 'the old name\'s pin is back in the cloud');
    assert.equal(cloudArm(w, 'Alpha 2'), 'AR_ASYMMETRIC');
    assert.deepEqual((await b.reload().signIn()).teamsPaint('Alpha'), []);
});

test('a class deleted on one browser loses its pin on the other, and it does not come back', async () => {
    const { w, A, B } = await twoBrowsers(BASE);
    await A.deleteClass('Beta');
    assert.equal(B.arm('Beta'), null, 'the deleted class kept its pin on the other browser');
    await B.choose('Gamma', 'AR_SYMMETRIC');
    assert.equal(cloudArm(w, 'Beta'), null, 'the deleted class\'s pin is back in the cloud');
    // A class created under that name later starts unpinned.
    assert.deepEqual(B.teamsPaint('Beta'), []);
});

test('a class renamed onto a name cleared earlier keeps the pin it moved, everywhere', async () => {
    const { w, a, A, B } = await twoBrowsers(BASE);
    await A.choose('Gamma', 'AR_SYMMETRIC');
    await A.choose('Gamma', '');                     // Gamma: cleared, after Beta's pin was set
    await A.deleteClass('Gamma');
    await A.rename('Beta', 'Gamma');
    assert.equal(A.arm('Gamma'), 'PAPER_SYMMETRIC');
    assert.equal(cloudArm(w, 'Gamma'), 'PAPER_SYMMETRIC', 'the rename lost its pin');
    assert.equal(B.arm('Gamma'), 'PAPER_SYMMETRIC', 'the other browser did not take the renamed pin');
    assert.equal(B.arm('Beta'), null);
    assert.equal((await a.reload().signIn()).arm('Gamma'), 'PAPER_SYMMETRIC');
});

test('re-pinning a cleared class holds even when that browser\'s clock is behind the one that cleared it', async () => {
    const { w, a, A, B } = await twoBrowsers(BASE);
    // Cleared on a third browser whose clock runs a day ahead.
    await elsewhere(w, { assignments: { Alpha: DELETE }, cleared: { Alpha: '2026-09-02T12:00:00.000Z' } });
    assert.equal(B.arm('Alpha'), null, 'precondition: the clear reached the tablet');
    await A.choose('Alpha', 'PAPER_ASYMMETRIC');     // stamped now: a day "before" the clear
    assert.equal(cloudArm(w, 'Alpha'), 'PAPER_ASYMMETRIC');
    assert.equal(A.arm('Alpha'), 'PAPER_ASYMMETRIC', 'the re-pin lost to the old clear record on its own browser');
    assert.equal(B.arm('Alpha'), 'PAPER_ASYMMETRIC', 'the re-pin lost to the old clear record on the other browser');
    assert.equal((await a.reload().signIn()).arm('Alpha'), 'PAPER_ASYMMETRIC');
});

test('a first-run migration cannot bring back a class the teacher cleared', async () => {
    // The per-teacher doc holds only clear records, so a browser with no pins
    // migrates the legacy global doc, which still has the teacher's old pin
    // for Alpha. That pin is older than the clear: not an assignment, there
    // or on the tab open elsewhere (which holds a pin of its own, so it
    // migrates nothing itself).
    const w = world({});
    const T11 = '2026-09-01T11:00:00.000Z';
    w.cloud.docs[TC] = { cleared: { Alpha: T11, Gamma: T11 }, ownerUid: UID };
    w.cloud.docs[LEGACY] = { assignments: { Alpha: pin('AR_ASYMMETRIC', T10), Beta: pin('PAPER_SYMMETRIC', T10) } };
    const open = w.browser('laptop', { Gamma: pin('AR_SYMMETRIC', T10) });
    await open.tab.signIn();
    assert.deepEqual(open.tab.pins(), {}, 'precondition: the laptop dropped its cleared Gamma');
    const c = w.browser('fresh', {});
    await c.tab.signIn();
    assert.ok(w.cloud.pinWrites().some((x) => x.from === 'fresh' && x.data.migratedFromLegacy),
        'precondition: the fresh browser ran the migration');
    assert.equal(c.tab.arm('Beta'), 'PAPER_SYMMETRIC', 'precondition: the legacy pins were migrated');
    assert.equal(c.tab.arm('Alpha'), null, 'the migration brought the cleared arm back');
    assert.equal(open.tab.arm('Alpha'), null, 'the open tab took the cleared arm from the migration');
    assert.equal((w.cloud.docs[TC].assignments || {}).Alpha, undefined,
        'the migration listed the cleared class as assigned, beside its clear record');
    assert.equal(open.tab.arm('Beta'), 'PAPER_SYMMETRIC');
    assert.deepEqual(c.tab.teamsPaint('Alpha'), []);
});

// ── (f) research events ─────────────────────────────────────────────────────

test('condition_assigned is written once per assign, change or new class with an arm, never for a clear', async () => {
    const { w, A } = await twoBrowsers({});
    await A.choose('Alpha', 'AR_ASYMMETRIC');        // assign
    await A.choose('Alpha', 'PAPER_SYMMETRIC');      // change
    await A.choose('Alpha', '');                     // clear
    await A.newClass('Epsilon', 'AR_SYMMETRIC');     // a new class with an arm
    assert.equal(A.arm('Epsilon'), 'AR_SYMMETRIC', 'precondition: the new class is pinned');
    const events = w.cloud.events('condition_assigned');
    // The New class dialog logs its assignment too (new-class-condition-
    // assigned-event.test.mjs), with the same fields as the Settings path.
    assert.deepEqual(events.map((e) => [e.className, e.condition]),
        [['Alpha', 'AR_ASYMMETRIC'], ['Alpha', 'PAPER_SYMMETRIC'], ['Epsilon', 'AR_SYMMETRIC']]);
    for (const e of events) {
        assert.deepEqual(Object.keys(e).sort(), ['assignedBy', 'className', 'condition', 'eventType', 'teacherUid', 'timestamp', 'userId']);
        assert.equal(e.assignedBy, UID, 'the uid, never the email');
        assert.equal(e.teacherUid, UID);
        assert.equal(e.userId, UID, 'the writer, as the events rule requires');
        assert.equal(e.timestamp, 'server-time');
    }
    assert.equal(Object.keys(w.cloud.docs).filter((p) => p.startsWith('events/')).length, 3,
        'no other event: the listener and its give-back log none');
});

// ── the writes ──────────────────────────────────────────────────────────────

test('a pin change writes only the classes it changed, as a field merge that leaves every other class alone', async () => {
    const { w, A } = await twoBrowsers({ ...BASE, 'Beta.1': pin('AR_SYMMETRIC', T10) });
    const n = w.cloud.pinWrites().length;
    await A.choose('Gamma', 'AR_ASYMMETRIC');
    await A.choose('Beta.1', '');
    await A.rename('Alpha', 'Alpha.2');
    const writes = w.cloud.pinWrites().slice(n);
    assert.deepEqual(writes.map((x) => x.opts), [{ merge: true }, { merge: true }, { merge: true }],
        'a pin save rewrote the whole doc');
    assert.deepEqual(writes.map((x) => Object.keys(x.data.assignments).sort()),
        [['Gamma'], ['Beta.1'], ['Alpha', 'Alpha.2']], 'a pin save wrote classes it did not change');
    assert.equal(writes[0].data.cleared.Gamma, DELETE, 'an assignment removes its class\'s clear record');
    assert.equal(writes[1].data.assignments['Beta.1'], DELETE, 'a clear deletes the pin');
    assert.equal(typeof writes[1].data.cleared['Beta.1'], 'string', 'and records when');
    const d = w.cloud.docs[TC];
    assert.deepEqual(Object.keys(d.assignments).sort(), ['Alpha.2', 'Beta', 'Gamma']);
    assert.deepEqual(Object.keys(d.cleared).sort(), ['Alpha', 'Beta.1'], 'a dotted name must stay one map key');
    assert.equal(d.ownerUid, UID);
    assert.equal(d.updatedBy, EMAIL);
});

test('the legacy global doc is written as before: a whole read-merge-write of this browser\'s map', async () => {
    const { w, A } = await twoBrowsers(BASE);
    w.cloud.docs[LEGACY] = { assignments: { Other: pin('PAPER_ASYMMETRIC', T10), Alpha: pin('AR_ASYMMETRIC', T10) } };
    const n = w.cloud.log.length;
    await A.choose('Alpha', '');
    await A.choose('Gamma', 'AR_SYMMETRIC');
    const legacy = w.cloud.log.slice(n).filter((x) => x.path === LEGACY);
    assert.equal(legacy.length, 2);
    for (const x of legacy) {
        assert.equal(x.opts, undefined, 'the legacy write must stay a plain whole-document set');
        assert.deepEqual(Object.keys(x.data).sort(), ['assignments', 'updatedAt', 'updatedBy']);
    }
    assert.deepEqual(Object.keys(legacy[0].data.assignments).sort(), ['Beta', 'Other'], 'the clear is honoured');
    assert.deepEqual(Object.keys(legacy[1].data.assignments).sort(), ['Beta', 'Gamma', 'Other']);
});

// ── the rule's other cases ──────────────────────────────────────────────────

test('a pin the cloud has no record of is kept, and given back for that class only', async () => {
    // Set on the tablet while offline, its write lost with the tab.
    const w = world(BASE);
    const b = w.browser('tablet', { ...BASE, Delta: pin('PAPER_ASYMMETRIC', T10) });
    await b.tab.signIn();
    assert.equal(b.tab.arm('Delta'), 'PAPER_ASYMMETRIC', 'a pin the cloud never saw was dropped');
    assert.equal(cloudArm(w, 'Delta'), 'PAPER_ASYMMETRIC', 'it was never given to the cloud');
    const back = w.cloud.pinWrites().filter((x) => x.from === 'tablet');
    assert.equal(back.length, 1);
    assert.deepEqual(Object.keys(back[0].data.assignments), ['Delta'], 'the give-back wrote other classes too');
    assert.deepEqual(back[0].opts, { merge: true });
});

test('a give-back never undoes a clear that lands while it is on its way', async () => {
    // The tablet gives back a pin the cloud has no record of, from the first
    // snapshot its listener gets; a clear of that class from a third browser
    // lands between that snapshot and the give-back's write.
    const w = world(BASE);
    const A = await w.browser('laptop').tab.signIn();
    const b = w.browser('tablet', { ...BASE, Delta: pin('PAPER_ASYMMETRIC', T10) });
    b.tab.conn.holdWrites();
    const B = await b.tab.signIn();
    const onItsWay = b.tab.conn.queue.filter((x) => x.path === TC).length;
    await elsewhere(w, { assignments: { Delta: DELETE }, cleared: { Delta: '2026-09-01T12:30:00.000Z' } });
    b.tab.conn.releaseWrites();
    await settle();
    assert.equal(B.arm('Delta'), null, 'the tablet kept the cleared pin');
    assert.equal(cloudArm(w, 'Delta'), null, 'the give-back re-pinned the class cleared meanwhile');
    assert.equal(typeof w.cloud.docs[TC].cleared.Delta, 'string', 'the give-back removed the clear record');
    assert.equal(A.arm('Delta'), null, 'the laptop took the give-back over the clear');
    assert.deepEqual(B.teamsPaint('Delta'), []);
    assert.equal(onItsWay, 1, 'precondition: the give-back was on its way when the clear landed');
});

test('a pin the open tab saw the cloud hold, removed with no clear record (px-reset), goes rather than coming back', async () => {
    const { w, A, B } = await twoBrowsers(BASE);
    // px-reset deletes teacherConditions/{uid} and writes an empty one.
    await elsewhere(w, { assignments: {}, ownerUid: UID, updatedAt: 'reset' }, { replace: true });
    assert.equal(B.arm('Alpha'), null, 'the open tab kept a pin the operator reset');
    assert.equal(A.arm('Beta'), null);
    assert.deepEqual(w.cloud.pins(), {}, 'an open tab wrote the reset pins back');
});

// ── the listener itself ─────────────────────────────────────────────────────

test('the echo of a tab\'s own write changes nothing and repaints nothing', async () => {
    // Firestore hands the pin's keys back in its own order.
    const { A } = await twoBrowsers(BASE);
    A.select('Gamma');
    await A.ctx.mcSettingsAssignCondition('AR_SYMMETRIC');
    const painted = A.settingsPaints;
    await settle();
    assert.equal(A.settingsPaints, painted, 'the echo repainted Settings, wiping the save\'s status line');
    assert.deepEqual(Object.keys(A.pins().Gamma), ['condition', 'assignedAt', 'assignedBy'],
        'the echo replaced the pin just stored');
});

test('Settings repaints when the selected class\'s pin changes elsewhere, and only then', async () => {
    const { A, B } = await twoBrowsers(BASE);
    B.select('Alpha');
    const painted = B.settingsPaints;
    await A.choose('Beta', 'AR_ASYMMETRIC');
    assert.equal(B.settingsPaints, painted, 'a change to another class repainted Settings, and what the teacher was typing there');
    await A.choose('Alpha', '');
    assert.equal(B.settingsPaints, painted + 1, 'Settings still shows the cleared arm');
});

test('the open Teams panel redraws its picker from the corrected pin, without restamping the teams', async () => {
    // Locked to the cleared arm, the picker handed it to the next teams created.
    const { b, A, B } = await twoBrowsers(BASE);
    b.teams = { Alpha: [{ condition: 'AR_ASYMMETRIC' }] };
    B.select('Alpha');
    B.ctx.mcActiveSubtab = 'teams';
    await A.choose('Beta', 'AR_ASYMMETRIC');
    assert.deepEqual(B.panelPaints, [], 'a change to another class redrew the panel');
    const stamped = B.stamps.length;
    await A.choose('Alpha', '');
    assert.deepEqual(B.panelPaints, [['mc-teams-container', 'Alpha']],
        'the Teams panel still offers the cleared arm in its locked picker');
    assert.equal(B.stamps.length, stamped, 'the listener restamped teams itself');
    assert.equal(b.teams.Alpha[0].condition, 'AR_ASYMMETRIC');
});

test('the listener\'s Teams redraw keeps a number the teacher was typing into "Teams"', async () => {
    // The redraw replaces the input; "Create Teams" then made one team.
    const { A, B } = await twoBrowsers(BASE);
    B.select('Alpha');
    B.ctx.mcActiveSubtab = 'teams';
    B.teamCount.value = '2';
    B.teamCount.focused = true;
    await A.choose('Alpha', '');
    assert.deepEqual(B.panelPaints, [['mc-teams-container', 'Alpha']], 'precondition: the panel was redrawn');
    assert.equal(B.teamCount.value, '2', 'the typed count went back to 1');
    assert.equal(B.teamCount.focused, true, 'the count lost its focus');
});

test('after a logout, in that tab or another of the browser, no snapshot puts the pins back', async () => {
    const { w, a, b, A, B } = await twoBrowsers(BASE);
    await B.logout();
    assert.equal(B.conn.listeners.filter((l) => l.active).length, 0, 'the pin listener outlived the logout');
    await A.choose('Gamma', 'AR_SYMMETRIC');
    assert.equal(b.ls.getItem(PIN_KEY), null, 'the logged-out tab got the pins back');
    // A second tab of the laptop, sharing its storage, logs out there.
    const second = new Tab(w, a);
    await second.signIn();
    await second.logout();
    await elsewhere(w, { assignments: { Delta: pin('AR_ASYMMETRIC', T10) } });
    assert.equal(a.ls.getItem(PIN_KEY), null, 'the first tab put the pins back after the other tab\'s logout');
});

test('a give-back the cloud refuses is not retried in a loop', async () => {
    const w = world(BASE);
    const b = w.browser('tablet', { ...BASE, Delta: pin('PAPER_ASYMMETRIC', T10) });
    b.tab.conn.refuse = true;
    b.tab.conn.refused = 0;
    await b.tab.signIn();
    for (let i = 0; i < 3; i++) await elsewhere(w, { updatedAt: 'tick ' + i });
    assert.ok(b.tab.conn.refused <= 1, 'the refused give-back was retried ' + b.tab.conn.refused + ' times');
});

test('a browser no teacher has claimed, signing in offline (the degraded reveal), catches up once the connection is back', async () => {
    // A first sign-in on the fresh browser: no pins, no classes, no owner marker.
    const w = world(BASE);
    const c = w.browser('fresh', {});
    c.ls.removeItem(PIN_KEY);
    c.tab.conn.goOffline();
    await c.tab.signIn();
    assert.ok(c.tab.warnings.some((x) => /teachers doc read failed/.test(x)), 'precondition: the degraded reveal');
    c.tab.conn.goOnline();
    await settle();
    assert.equal(c.tab.arm('Alpha'), 'AR_ASYMMETRIC',
        'the tab never took the cloud\'s pins: its listener waits for an owner marker this path did not set');
    assert.equal(c.tab.arm('Beta'), 'PAPER_SYMMETRIC');
    assert.equal(c.ls.getItem('marsvet-classes-owner-uid'), UID);
    await elsewhere(w, { assignments: { Alpha: DELETE }, cleared: { Alpha: '2026-09-01T12:30:00.000Z' } });
    assert.equal(c.tab.arm('Alpha'), null, 'a clear made elsewhere did not reach it');
});

test('a tab that signed in offline (the degraded reveal) catches up once the connection is back', async () => {
    const { w, a } = await twoBrowsers(BASE);
    const t = a.reload();
    t.conn.goOffline();
    await t.signIn();                                // the teachers read fails: the degraded reveal
    await elsewhere(w, { assignments: { Alpha: DELETE, Delta: pin('AR_ASYMMETRIC', T10) },
        cleared: { Alpha: '2026-09-02T00:00:00.000Z' } });
    assert.equal(t.arm('Alpha'), 'AR_ASYMMETRIC', 'precondition: offline, the tab has not heard');
    t.conn.goOnline();
    await settle();
    assert.equal(t.arm('Alpha'), null, 'the tab kept the cleared pin, for its Teams paint, until a reload');
    assert.equal(t.arm('Delta'), 'AR_ASYMMETRIC');
    assert.deepEqual(t.teamsPaint('Alpha'), []);
});
