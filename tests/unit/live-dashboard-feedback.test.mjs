/**
 * The live dashboard: every teacher action answers, the page names its class
 * and has a way back, End leaves a summary, and a phone gets a panel for the
 * chosen team.
 *
 * (The user-test evidence is kept by the maintainer.)
 *
 * Under ar-app/teacher-dashboard/ and the hub's opener: a toast names the team
 * after every send ("Hint sent to Team D") or says why nothing was sent; the
 * button reads "Sent ✓" and rests for two seconds, so a hint is not sent twice by
 * accident; the quick actions show the words they send before they are pressed;
 * Hints Used counts the hints the teacher sent as well as the help the team
 * opened. A per-team action with no team (or after End, when the chosen team has
 * gone) says "Choose a team first" and does not throw on the missing group. The
 * header names the class in a back link and keeps its words at every width; Lock
 * and End say different things; End shows a summary with Open grading and Start a
 * new session. The chosen team opens below the list up to 1200 px, so a 390 px phone
 * is not a 4,500 px column. The map names its teams; the cards name the roles and
 * leave out a score nobody has measured; the Broadcast dialog's Cancel is
 * legible and the selects are named. Nothing new is written to Firestore: every
 * write here is one an action already made (case 18).
 *
 * Behavioural where it can be: the whole dashboard.js runs in a realm over a stub
 * DOM and a fake Firestore; the markup and the hub are read as text.
 * tests/e2e/live-dashboard-feedback.spec.mjs drives the same page in a browser.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { lessonControls } from './session-start.mjs';
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const PAGE = read('ar-app/teacher-dashboard/index.html');
// What the page shows, without its comments (which quote the old wording).
const SHOWN = PAGE.replace(/<!--[\s\S]*?-->/g, '');
const CSS = read('ar-app/teacher-dashboard/dashboard.css');
const HUB = hubSource();

// ── a dashboard in a realm ─────────────────────────────────────────────────

function stubElement(id, text = '') {
    const classes = new Set();
    const attrs = {};
    return {
        id, style: {}, dataset: {}, textContent: text, innerHTML: '', title: '', value: '',
        hidden: false, checked: false, disabled: false, children: { length: 0 },
        classList: {
            add: (c) => classes.add(c), remove: (c) => classes.delete(c),
            toggle: (c, on) => { const want = on === undefined ? !classes.has(c) : !!on; if (want) classes.add(c); else classes.delete(c); return want; },
            contains: (c) => classes.has(c),
        },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        removeAttribute: (k) => { delete attrs[k]; },
        addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
        insertAdjacentHTML() {}, appendChild() {}, remove() {}, focus() {}, scrollIntoView() {},
    };
}

/** A quick action: an icon, its words in .btn-text, and a preview. */
function richButton(id, words) {
    const btn = stubElement(id);
    const slot = stubElement(id + '-text', words);
    btn.querySelector = (sel) => (sel === '.btn-text' ? slot : null);
    btn.slot = slot;
    return btn;
}

function loadDashboard({ narrow = false } = {}) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const els = {
        'hint-btn': richButton('hint-btn', 'Send Hint'),
        'encourage-btn': richButton('encourage-btn', 'Encourage'),
        'attention-btn': richButton('attention-btn', 'Get Attention'),
        'group-send-btn': stubElement('group-send-btn', 'Send'),
        'broadcast-send-btn': stubElement('broadcast-send-btn', 'Send to all teams'),
    };
    const byId = (id) => (els[id] ||= stubElement(id));
    const win = {
        localStorage, innerHeight: 800,
        addEventListener() {}, dispatchEvent() {},
        MarsErasure: { isErasing: () => false },
        matchMedia: () => ({ matches: narrow, addEventListener() {} }),
    };
    const ctx = {
        window: win, localStorage,
        document: {
            addEventListener() {}, getElementById: byId,
            querySelector: () => null, querySelectorAll: () => [],
            createElement: () => stubElement('created'), body: stubElement('body'),
            documentElement: stubElement('html'), activeElement: null, title: '',
        },
        console: { log() {}, info() {}, warn() {}, error() {} },
        mvAlert: (m) => ctx._alerts.push(m),
        mvConfirm: async (msg, opts) => { ctx._confirms.push({ msg, opts }); return true; },
        firebase: { firestore: { FieldValue: { delete: () => '__DELETE__' } } },
        MutationObserver: function () { return { observe() {} }; },
        setInterval: () => 0,
        setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; },
        clearTimeout,
        Date, JSON, Math, Number, Object, Array, Promise, String, Set, Map, isFinite, parseInt,
        _alerts: [], _confirms: [],
    };
    win.AppState = lessonControls(localStorage);
    ctx.globalThis = ctx;
    win.document = ctx.document; // as in a browser: MV.html.opener reads window.document
    vm.runInNewContext(DASH, withMV(ctx));
    const D = win.Dashboard;
    D.WRITE_TIMEOUT_MS = 200;
    D.SEND_HOLD_MS = 80;
    return { D, el: byId, ctx, win, localStorage };
}

/** Firestore stub: 'ok' resolves, 'reject' rejects; records every write. */
function fakeDb(mode = 'ok') {
    const writes = [];
    const settle = (w) => { writes.push(w); return mode === 'reject' ? Promise.reject(new Error('permission-denied')) : Promise.resolve(); };
    return {
        writes,
        collection: (col) => ({
            doc: (id) => ({
                set: (data) => settle({ op: 'set', col, id, data }),
                update: (data) => settle({ op: 'update', col, id, data }),
                get: async () => ({ exists: false }),
                onSnapshot: () => () => {},
            }),
            add: (data) => settle({ op: 'add', col, data }),
        }),
    };
}

function withTeams(D, names = ['Team A', 'Team B']) {
    names.forEach((name, i) => {
        D.groups[name] = {
            id: name, color: D.getGroupColor(i), status: 'active', hasProgress: true,
            currentLocation: 1, progress: 100, collaborationScore: null,
            lastActivity: Date.now(), lastSignalMs: Date.now(),
            sessions: [{ id: 's' + i, role: 'navigator', teamId: 'T' + (i + 1) }],
        };
    });
}

const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const toast = (el) => el('dash-toast').textContent;
const alertToast = (el) => el('dash-toast-alert').textContent;

// ── 1. every action answers ────────────────────────────────────────────────

test('case 1: Send Hint names the team, rests its button, and counts in Hints Used', async () => {
    const { D, el } = loadDashboard();
    D.db = fakeDb('ok');
    withTeams(D);
    D.selectedGroupId = 'Team A';
    D._renderTeamActions();
    const shown = el('hint-preview').textContent;
    assert.match(shown, /^“.+”$/, 'the words are on the button before it is pressed');

    const sent = await D.sendHint();
    assert.equal(sent, true);
    const write = D.db.writes.find((w) => w.col === 'hints');
    assert.ok(write, 'one hints doc');
    assert.equal(write.data.teamId, 'T1');
    assert.equal('“' + write.data.text + '”', shown, 'what was shown is what was sent');

    assert.equal(el('hint-btn').slot.textContent, 'Sent ✓');
    assert.equal(el('hint-btn').getAttribute('aria-disabled'), 'true', 'it rests, keeping keyboard focus');
    assert.equal(await D.sendHint(), false, 'a second tap cannot send it again');
    assert.equal(D.db.writes.filter((w) => w.col === 'hints').length, 1);
    await tick();
    assert.equal(toast(el), 'Hint sent to Team A');
    assert.equal(el('hints-used-value').textContent, '1', 'Hints Used read 0 after two hints in the user test');
    assert.equal(el('hints-used-note').textContent, '1 sent by you · 0 opened by the team');
    await tick(120);
    assert.equal(el('hint-btn').getAttribute('aria-disabled'), null, 'the rest ends');
    assert.equal(el('hint-btn').disabled, false);
    assert.equal(el('hint-btn').slot.textContent, 'Send Hint');
});

test('case 2: a send that did not land says why, and the button is free at once', async () => {
    const { D, el } = loadDashboard();
    D.db = fakeDb('reject');
    withTeams(D);
    D.selectedGroupId = 'Team B';
    assert.equal(await D.sendEncouragement(), false);
    await tick();
    assert.match(alertToast(el), /Could not deliver to Team B/);
    assert.match(alertToast(el), /Check your connection/);
    assert.equal(toast(el), '', 'nothing claims it was sent');
    assert.equal(el('encourage-btn').disabled, false);
    assert.equal(el('encourage-btn').slot.textContent, 'Encourage');
});

test('case 1, after a reload: the hints of the lesson are still counted, for one read of the chosen team', async () => {
    const { D, el } = loadDashboard();
    const start = new Date(Date.now() - 20 * 60000).toISOString();
    const asked = [];
    // What the team was sent since the lesson started: a hint from this page,
    // one from the hub's list, an encouragement and a nudge to take turns.
    const kinds = ['hint', 'location', 'encouragement', 'turns'];
    const query = (steps) => ({
        where: (...step) => query([...steps, step]),
        get: () => { asked.push(Array.from(steps)); return Promise.resolve({ metadata: { fromCache: false }, docs: kinds.map((kind) => ({ data: () => ({ kind }) })) }); },
    });
    const plain = fakeDb('ok');
    D.db = { ...plain, collection: (col) => (col === 'hints' ? { ...plain.collection(col), ...query([]) } : plain.collection(col)) };
    withTeams(D);
    D.classSession = { sessionId: 'lesson', startTime: start };
    D.selectGroup('Team A');
    await tick();
    assert.equal(el('hints-used-note').textContent, '2 sent by you · 0 opened by the team');
    await D.sendHint();
    assert.equal(el('hints-used-note').textContent, '3 sent by you · 0 opened by the team');
    D.selectGroup('Team B');
    D.selectGroup('Team A');
    await tick();
    assert.deepEqual(asked.map((q) => JSON.stringify(q)), ['T1', 'T2'].map((id) => JSON.stringify([['teamId', '==', id], ['createdAt', '>=', start]])), 'each team is asked for once, from the lesson on');
    assert.equal(el('hints-used-note').textContent, '3 sent by you · 0 opened by the team');
});

test('case 3: with no team chosen, or a chosen team that has gone, it says "Choose a team first"', async () => {
    const { D, el } = loadDashboard();
    D.db = fakeDb('ok');
    withTeams(D);
    D.selectedGroupId = null;
    assert.equal(await D.sendHint(), false);
    await tick();
    assert.equal(toast(el), 'Choose a team first: select one in the Teams list.');

    // After End the chosen team is gone: Send Hint must not throw here.
    D.selectedGroupId = 'Team A';
    D.groups = {};
    assert.equal(await D.requestAttention(), false);
    assert.equal(D.selectedGroupId, null, 'the stale choice is dropped');
    assert.equal(D.db.writes.length, 0, 'nothing was written');
});

test('case 4: a typed message clears its box, names the team and rests its button', async () => {
    const { D, el } = loadDashboard();
    D.db = fakeDb('ok');
    withTeams(D);
    D.selectedGroupId = 'Team A';
    el('group-message').value = '';
    await D.sendGroupMessage();
    await tick();
    assert.equal(toast(el), 'Type a message first.');

    el('group-message').value = 'Check the winter rates.';
    await D.sendGroupMessage();
    await tick();
    assert.equal(el('group-message').value, '', 'the box is cleared once sent');
    assert.equal(toast(el), 'Message sent to Team A');
    assert.equal(el('group-send-btn').textContent, 'Sent ✓');
    assert.equal(el('group-send-btn').getAttribute('aria-disabled'), 'true');
    el('group-message').value = 'Again';
    await D.sendGroupMessage();
    assert.equal(el('group-message').value, 'Again', 'a press while it rests sends nothing');
});

test('case 5: Message all says how many teams it reached, before and after', async () => {
    const { D, el } = loadDashboard();
    D.db = fakeDb('ok');
    withTeams(D);
    D.openModal = () => {};
    D.closeModal = () => {};
    D.broadcastMessage();
    assert.equal(el('broadcast-send-btn').textContent, 'Send to all 2 teams');
    el('broadcast-message').value = 'Five minutes left.';
    await D.sendBroadcast();
    await tick();
    assert.equal(toast(el), 'Message sent to 2 teams');
    assert.equal(D.db.writes.filter((w) => w.col === 'hints').length, 2);
});

test('the feed quotes a message, with dots only where the rest is left out', async () => {
    const { D, el } = loadDashboard();
    D.db = fakeDb('ok');
    withTeams(D);
    D.openModal = () => {};
    D.closeModal = () => {};
    D.selectedGroupId = 'Team A';
    const lines = [];
    D.addActivityItem = (item) => lines.push(item.message);
    const long = 'Read the service card again and write down the two readings.';
    await D.sendMessageToGroup('Team A', 'Who has the list?', 'hint');
    await D.sendMessageToGroup('Team A', long, 'hint');
    assert.equal(lines[0], 'Message sent to Team A: "Who has the list?"');
    assert.equal(lines[1], 'Message sent to Team A: "Read the service card again and write down the two…"');
    lines.length = 0;
    for (const words of ['Five minutes left.', long]) {
        D.broadcastMessage();
        el('broadcast-message').value = words;
        await D.sendBroadcast();
        await tick();
    }
    const all = lines.filter((line) => line.startsWith('Broadcast'));
    assert.deepEqual(all, ['Broadcast sent to 2 teams: "Five minutes left."',
        'Broadcast sent to 2 teams: "Read the service card again and write down the two…"']);
});

test('case 6: Encourage shows its next words, and moves on to the next after a send', async () => {
    const { D, el } = loadDashboard();
    D.db = fakeDb('ok');
    withTeams(D);
    D.selectedGroupId = 'Team A';
    D._renderTeamActions();
    const first = el('encourage-preview').textContent;
    await D.sendEncouragement();
    assert.equal('“' + D.db.writes[0].data.text + '”', first);
    assert.notEqual(el('encourage-preview').textContent, first, 'the preview shows what the next tap sends');
    assert.equal(el('actions-title').textContent, 'Send to Team A');
    assert.equal(el('group-message-label').textContent, 'Message to Team A');
});

// ── 2. the header, Lock and End ────────────────────────────────────────────

test('case 7: the header names the class and the way back remembers it for the hub', () => {
    const { D, el, localStorage } = loadDashboard();
    D.classSession = { sessionId: 's1', state: 'active', className: 'Demo · Tourism & Hospitality', classCode: 'MARS-AB12' };
    D.updateSessionLockUI();
    assert.equal(el('back-link-text').textContent, 'Back to Demo · Tourism & Hospitality');
    D.rememberClassForHub();
    assert.equal(localStorage.getItem('marsvet-selected-class'), 'Demo · Tourism & Hospitality');
    // The links name the hub tab; mcInit reads it.
    assert.match(PAGE, /id="back-link" href="\.\.\/hub\.html#class-session"/);
    assert.match(PAGE, /id="end-open-grading" href="\.\.\/hub\.html#class-grading"/);
    assert.match(HUB, /\/\^#class-\(settings\|teams\|session\|grading\)\$\/\.exec\(window\.location\.hash/);
});

test('case 8: the hub opens the dashboard in its own tab', () => {
    const at = HUB.indexOf('function mcV2OpenLiveDashboard() {');
    assert.notEqual(at, -1);
    const fn = HUB.slice(at, HUB.indexOf('\n        }', at));
    assert.match(fn, /window\.location\.href = 'teacher-dashboard\/index\.html';/);
    assert.ok(!/window\.open\(/.test(fn), 'no new tab: on a phone it left no way back');
});

test('case 9: Lock and End ask different things; only End is a danger', async () => {
    const { D, ctx } = loadDashboard();
    D.db = fakeDb('ok');
    D.classSession = { sessionId: 's1', state: 'active', className: 'C', startTime: new Date().toISOString() };
    await D.lockCurrentSession();
    D.classSession.state = 'active';
    await D.endCurrentSession();
    const [lock, end] = ctx._confirms;
    assert.match(lock.msg, /Pause submissions/);
    assert.match(lock.msg, /You can unlock/);
    assert.ok(!lock.opts.danger, 'a lock can be undone');
    assert.match(end.msg, /Finish the session for everyone/);
    assert.match(end.msg, /cannot be undone/);
    assert.equal(end.opts.danger, true);
    assert.notEqual(lock.msg, end.msg);
});

test('case 10: after End the page shows a summary instead of an empty page', async () => {
    const { D, el } = loadDashboard();
    D.db = fakeDb('ok');
    withTeams(D, ['Team A', 'Team B', 'Team C']);
    D.selectedGroupId = 'Team B';
    D.classSession = { sessionId: 's1', state: 'active', className: 'Demo · Tourism & Hospitality', startTime: new Date().toISOString() };
    await D.endCurrentSession();
    assert.equal(el('end-summary').hidden, false);
    assert.match(el('end-summary-title').textContent, /^Session ended at \d{1,2}[:.]\d{2}/);
    assert.equal(el('end-summary-facts').textContent,
        'Demo · Tourism & Hospitality · 3 teams took part. The teams’ reports are in Grading.');
    assert.equal(el('start-session-btn').style.display, 'none', 'the summary offers its own start');
    assert.equal(D.selectedGroupId, null, 'the chosen team went with the session');
    assert.match(el('groups-grid').innerHTML, /The session has ended/);
    assert.match(PAGE, /<a class="btn btn-primary" id="end-open-grading"[^>]*>Open grading<\/a>/);
    assert.match(PAGE, /id="end-new-session"[^>]*>Start a new session<\/a>/);
});

// ── 3. the cards, the members, the map ─────────────────────────────────────

test('case 11: a card names its roles and leaves out a score nobody has measured', () => {
    const { D } = loadDashboard();
    withTeams(D);
    let html = D.createGroupCardHTML('Team A');
    for (const role of ['Navigator', 'Narrator', 'Recorder', 'Critic']) {
        assert.match(html, new RegExp(`<span class="role-share-name">${role}</span>`));
    }
    assert.ok(!/Collab Score/.test(html), 'no "COLLAB SCORE —"');
    D.groups['Team A'].collaborationScore = 55;
    html = D.createGroupCardHTML('Team A');
    assert.match(html, /<div class="metric-value">55<\/div>\s*<div class="metric-label">Collab Score<\/div>/);
    assert.ok(!/opacity: 0\.4/.test(html), 'muted by colour, not by an opacity that fails contrast');
});

test('case 12: each member has one status', () => {
    const { D, el } = loadDashboard();
    withTeams(D);
    D.groups['Team A'].sessions = [{ id: 's1', role: 'recorder', lastActivityAt: new Date().toISOString() }];
    D.selectedGroupId = 'Team A';
    D.updateGroupDetails('Team A');
    const html = el('group-details-body').innerHTML;
    const rows = html.split('<div class="role-item').slice(1);
    assert.equal(rows.length, 4);
    for (const row of rows) {
        const statuses = (row.match(/class="role-status [a-z]+">([^<]+)</g) || []);
        assert.equal(statuses.length, 1, 'one status per member');
    }
    assert.match(html, /Recorder<\/div>\s*<\/div>\s*<span class="role-status active">Active<\/span>/);
    assert.match(html, /Critic<\/div>\s*<\/div>\s*<span class="role-status absent">Not joined<\/span>/);
});

test('case 13: the map names its teams, keeps station names apart, and says no "Hover"', () => {
    const { D, el } = loadDashboard();
    withTeams(D, ['Team A', 'Team Phoenix']);
    D.updateSpatialVisualization();
    const legend = el('spatial-legend').innerHTML;
    assert.match(legend, /Team A/);
    assert.match(legend, /Team Phoenix/);
    assert.ok(!/Team slot/.test(SHOWN + legend), 'the legend names teams, not slots');
    assert.ok(!/Hover/.test(SHOWN), 'a phone has no hover');
    assert.equal(D._teamMark('Team A'), 'A');
    assert.equal(D._teamMark('Team Phoenix'), 'PH');
    // Two stations at 25% and 70%: each name gets at most 43% of the map,
    // so the two can never meet.
    assert.equal(D._markerLabelWidth(0, 2), 43);
    assert.equal(D._markerLabelWidth(1, 2), 43);
    // Teams at one station stand side by side, not on top of each other.
    const lefts = [...el('group-positions').innerHTML.matchAll(/left: calc\(70% \+ (-?\d+(?:\.\d+)?)px\)/g)].map((m) => Number(m[1]));
    assert.equal(new Set(lefts).size, lefts.length, 'no two dots in the same place');
});

test('case 14: the fourth team colour is not the alarm red', () => {
    const { D } = loadDashboard();
    assert.notEqual(D.getGroupColor(3).toUpperCase(), '#B3261E');
});

// ── 4. the phone panel ─────────────────────────────────────────────────────

test('case 15: on a narrow screen choosing a team opens its panel in the page, titled with its name', () => {
    const { D, el } = loadDashboard({ narrow: true });
    withTeams(D);
    D.selectGroup('Team B');
    const panel = el('team-panel');
    assert.equal(panel.classList.contains('open'), true);
    assert.equal(panel.getAttribute('role'), null);
    assert.equal(panel.getAttribute('aria-modal'), null);
    assert.doesNotMatch(PAGE + CSS, /team-panel-backdrop|sheet-open/);
    assert.equal(el('team-panel-title').textContent, 'Team B');
    D.closeTeamSheet();
    assert.equal(panel.classList.contains('open'), false);
    assert.equal(panel.getAttribute('role'), null);
    assert.equal(D.selectedGroupId, 'Team B', 'closing the panel keeps the choice');
});

// ── 5. the page itself ─────────────────────────────────────────────────────

test('case 16: named controls, a visible Cancel, and no text under 12 px', () => {
    assert.match(PAGE, /<select id="group-filter" aria-label="Show teams"/);
    assert.match(PAGE, /<select id="activity-filter" aria-label="Show events"/);
    for (const [label, name] of [['Lock', 'Lock the session'], ['End', 'End the session'],
        ['Message all', 'Message all teams'], ['Export', 'Export the session data']]) {
        // The label span may carry its data-i18n key (the teacher language layer).
        const re = new RegExp(`aria-label="${name}"[^>]*>\\s*<span class="btn-icon">[\\s\\S]{0,120}<span class="btn-label"[^>]*>${label}</span>`);
        assert.match(PAGE, re, `${label}: a visible word, and a name that starts with it`);
    }
    assert.ok(!/\.header-right \.btn \.btn-label \{\s*display: none;/.test(CSS), 'the words stay on a phone');
    // Dialog footers use the light-background style: btn-light is white on white there.
    for (const footer of SHOWN.match(/<div class="modal-footer">[\s\S]*?<\/div>/g)) {
        assert.ok(!/btn-light/.test(footer), footer);
    }
    assert.match(CSS, /\.btn-secondary \{\s*background: #fff;\s*color: var\(--text\);/);
    assert.ok((PAGE.match(/class="modal-close" aria-label="Close"/g) || []).length >= 3);
    // No font size under 0.75rem (12 px) in the dashboard's stylesheet.
    for (const m of CSS.matchAll(/font-size:\s*([\d.]+)(rem|px)/g)) {
        const px = m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1]);
        assert.ok(px >= 12, `font-size ${m[1]}${m[2]} is under 12 px`);
    }
    assert.match(PAGE, /id="activity-feed" tabindex="0"/);
});

test('case 17: the Needs attention count leads to the list it counts', () => {
    assert.match(PAGE, /id="kpi-alerts-card" role="button" tabindex="0"[\s\S]{0,120}data-on-click="Dashboard\.showNeedsAttention\(\)"/);
    const { D } = loadDashboard();
    assert.doesNotThrow(() => D.showNeedsAttention());
});

test('case 18: the actions write what they wrote before, and nothing new', async () => {
    const { D } = loadDashboard();
    D.db = fakeDb('ok');
    withTeams(D);
    D.selectedGroupId = 'Team A';
    await D.sendHint();
    await D.sendEncouragement();
    await D.requestAttention();
    assert.deepEqual(D.db.writes.map((w) => w.col), ['hints', 'hints', 'hints']);
    assert.deepEqual(Object.keys(D.db.writes[0].data).sort(),
        ['createdAt', 'kind', 'sound', 'teamId', 'text', 'textEl', 'url']);
    assert.deepEqual(D.db.writes.map((w) => w.data.kind), ['hint', 'encouragement', 'attention']);
    assert.equal(D.db.writes[2].data.sound, true);
});

// ── 6. the lesson on screen ────────────────────────────────────────────────

test('case 19: the feed and the team figures keep to the lesson on screen (#1068)', () => {
    // The events listener reads the teacher's last 100 events from any
    // lesson: an HVAC lesson's feed listed the Tourism lesson's events.
    const { D } = loadDashboard();
    const START = Date.parse('2026-12-03T09:00:00Z');
    const at = (min) => new Date(START + min * 60000).toISOString();
    D.classSession = { sessionId: 'session_hvac', startTime: at(0) };
    D._sessionTeam = { sess_a: 'Team A' };
    // The real listener, over a stub query that hands back its callbacks.
    const listeners = {};
    const query = (col) => {
        const q = { where: () => q, orderBy: () => q, limit: () => q,
            onSnapshot: (cb) => { listeners[col] = cb; return () => {}; } };
        return q;
    };
    D.db = { collection: query };
    D._armTeamsListener = () => {};
    D.updateKPIs = () => {};
    D.setupRealtimeListeners();
    const events = {
        tourism: { sessionId: 'sess_t', classSessionId: 'session_tourism', eventType: 'writing_submission', timestamp: at(-90) },
        ours: { sessionId: 'sess_a', classSessionId: 'session_hvac', eventType: 'clue_opened', timestamp: at(5) },
        teamNoStamp: { sessionId: 'sess_a', classSessionId: null, eventType: 'clue_opened', timestamp: at(-2) },
        earlierNoStamp: { sessionId: 'sess_old', classSessionId: null, eventType: 'writing_submission', timestamp: at(-24 * 60) },
        laterNoStamp: { sessionId: 'sess_new', eventType: 'clue_opened', timestamp: at(3) },
    };
    listeners.events({ docChanges: () => Object.entries(events).map(([id, data]) =>
        ({ type: 'added', doc: { id, data: () => data } })) });
    assert.equal([...D.activityLog].map((e) => e.id).sort().join(' '), 'laterNoStamp ours teamNoStamp');
    // With no lesson on screen, nothing is left out.
    D.classSession = null;
    assert.equal(D._eventInLesson(events.tourism), true);
});

test('typing the next message during a send keeps the new words in all three boxes', async () => {
    for (const [field, method] of [['group-message', 'sendGroupMessage'], ['modal-group-message', 'sendModalGroupMessage'],
        ['broadcast-message', 'sendBroadcast']]) {
        const { D, el } = loadDashboard();
        withTeams(D);
        D.selectedGroupId = 'Team A';
        const closed = [];
        D.closeModal = id => closed.push(id);
        const sent = [];
        D.sendMessageToGroup = async (group, message) => { sent.push(message); return true; };
        el(field).value = 'First';
        const writing = D[method]();
        el(field).value = 'Next';
        await writing;
        assert.ok(sent.length && sent.every(text => text === 'First'));
        assert.equal(el(field).value, 'Next', field);
        assert.deepEqual(closed, []);
    }
});

test('a team that leaves the page for a moment finds the words typed for it again', () => {
    for (const field of ['group-message', 'modal-group-message']) {
        const { D, el } = loadDashboard();
        withTeams(D);
        D.selectGroup('Team A');
        el(field).value = 'Look at the gauge again.';
        D._clearSelection();
        assert.equal(el(field).value, '');
        D.selectGroup('Team A');
        assert.equal(el(field).value, 'Look at the gauge again.');

        D._clearSelection();
        el(field).value = 'Typed with no team chosen';
        D.selectGroup('Team A');
        assert.equal(el(field).value, 'Typed with no team chosen', 'new words are never replaced');
    }
});

test('a message that did not go waits for its team, and another team starts with its own box', async () => {
    for (const [field, method] of [['group-message', 'sendGroupMessage'], ['modal-group-message', 'sendModalGroupMessage']]) {
        const { D, el } = loadDashboard();
        withTeams(D);
        D.openModal = D.closeModal = () => {};
        el(field).value = 'Typed before a team was chosen';
        D.selectGroup('Team A');
        assert.equal(el(field).value, 'Typed before a team was chosen', 'it is for the team chosen next');

        el(field).value = 'Look at the gauge again.';
        D.sendMessageToGroup = async () => false;
        await D[method]();
        assert.equal(el(field).value, 'Look at the gauge again.', 'there to try again');
        D.selectGroup('Team B');
        assert.equal(el(field).value, '', 'Team B does not get the words for Team A');
        el(field).value = 'Well done.';
        D.selectGroup('Team A');
        assert.equal(el(field).value, 'Look at the gauge again.');

        // Sent at last, while the teacher has gone on to Team B.
        let arrive;
        D.sendMessageToGroup = () => new Promise((resolve) => { arrive = resolve; });
        const going = D[method]();
        D.selectGroup('Team B');
        assert.equal(el(field).value, 'Well done.');
        arrive(true);
        await going;
        assert.equal(el(field).value, 'Well done.', 'the words for Team B stay');
        D.selectGroup('Team A');
        assert.equal(el(field).value, '', 'what went does not wait any more');

        // A team that leaves takes its words out of the box.
        el(field).value = 'One moment.';
        D._clearSelection();
        assert.equal(el(field).value, '');
        D.selectGroup('Team A');
        assert.equal(el(field).value, 'One moment.', 'and finds them again');
    }
});

test('a broadcast that reached nobody leaves the words to retry when reopened', async () => {
    for (const empty of [true, false]) {
        const { D, el } = loadDashboard();
        if (!empty) withTeams(D);
        D.db = fakeDb('reject');
        D.openModal = D.closeModal = () => {};
        el('broadcast-message').value = 'Check the pressure first.';
        await D.sendBroadcast();
        D.broadcastMessage();
        assert.equal(el('broadcast-message').value, 'Check the pressure first.');
        if (empty) withTeams(D);
        D.db = fakeDb('ok');
        await D.sendBroadcast();
        assert.equal(el('broadcast-message').value, '');
        assert.equal(D.db.writes.length, 2);
    }
});

// An admin's page holds the teams of every teacher, so "Message all" wrote to
// colleagues' students without a word. The answer is what mvConfirm resolves:
// true the first choice, null the other one, false Cancel.
function adminPage({ answer = true, isAdmin = true } = {}) {
    const page = loadDashboard();
    const { D, el, ctx } = page;
    D.db = fakeDb('ok');
    D.openModal = D.closeModal = () => {};
    D.teacherScope = { uid: 'me', isAdmin };
    withTeams(D, ['Mine 1', 'Theirs 1', 'Mine 2', 'Theirs 2', 'No class']);
    ['me', 'colleague', 'me', 'colleague', null].forEach((uid, i) => {
        Object.values(D.groups)[i].sessions[0].teacherUid = uid;
    });
    ctx.mvConfirm = async (msg, opts) => { ctx._confirms.push({ msg, opts }); return answer; };
    el('broadcast-message').value = 'Five minutes left.';
    page.reached = () => D.db.writes.filter((w) => w.col === 'hints').map((w) => w.data.teamId).sort();
    return page;
}

test('an admin\'s Message all asks before it reaches the teams of other teachers', async () => {
    for (const [answer, teams] of [[true, ['T1', 'T3']], [null, ['T1', 'T2', 'T3', 'T4', 'T5']], [false, []]]) {
        const { D, el, ctx, reached } = adminPage({ answer });
        await D.sendBroadcast();
        assert.equal(ctx._confirms.length, 1, 'one question');
        const { msg, opts } = ctx._confirms[0];
        assert.equal(msg, '5 teams on this page, 3 of them of other teachers or without a class.');
        assert.equal(opts.okText, 'Only my teams (2)', 'the own teams are the first choice');
        assert.equal(opts.otherText, 'Send to all 5 teams');
        assert.deepEqual(reached(), teams, String(answer));
        assert.equal(el('broadcast-message').value, answer === false ? 'Five minutes left.' : '', 'Cancel keeps the words');
    }
});

test('an admin\'s Message all goes to the teams that the filter shows', async () => {
    const { D, el, ctx, reached } = adminPage({ answer: null });
    D.groupFilter = 'struggling';
    D.alerts = [{ groupId: 'Mine 1' }, { groupId: 'Theirs 1' }];
    D.broadcastMessage();
    assert.equal(el('broadcast-send-btn').textContent, 'Send to all 2 teams');
    await D.sendBroadcast();
    assert.equal(ctx._confirms[0].msg, '2 teams on this page, 1 of them of other teachers or without a class.');
    assert.deepEqual(reached(), ['T1', 'T2']);

    // Only the admin's own on screen: nothing to ask.
    D.alerts = [{ groupId: 'Mine 2' }];
    el('broadcast-message').value = 'Well done.';
    await D.sendBroadcast();
    assert.equal(ctx._confirms.length, 1);
    assert.deepEqual(reached(), ['T1', 'T2', 'T3']);

    // None on screen: nothing is sent, and the words stay.
    D.alerts = [];
    el('broadcast-message').value = 'Anyone?';
    await D.sendBroadcast();
    assert.equal(reached().length, 3);
    assert.equal(el('broadcast-message').value, 'Anyone?');
});

test('with no team of the admin\'s own, Cancel is the first choice', async () => {
    const { D, ctx, reached } = adminPage({ answer: false });
    delete D.groups['Mine 1'];
    delete D.groups['Mine 2'];
    await D.sendBroadcast();
    const { msg, opts } = ctx._confirms[0];
    assert.equal(msg, '3 teams on this page, none yours: of other teachers or without a class.');
    assert.equal(opts.danger, true);
    assert.equal(opts.okText, 'Send to all 3 teams');
    assert.equal(opts.otherText, undefined);
    assert.deepEqual(reached(), []);
});

test('a team counts as the admin\'s by the team the message is written to', () => {
    const { D } = adminPage();
    const team = D.groups['Theirs 1'];
    // Two teachers' teams of one name share a card, and the newest session decides.
    team.sessions.unshift({ id: 'x', teamId: 'T-mine', teacherUid: 'me' });
    assert.equal(D._realTeamId('Theirs 1'), 'T2');
    assert.equal(D._isOwnTeam('Theirs 1'), false);
    team.teamData = { id: 'T-mine', createdBy: 'me' };
    assert.equal(D._isOwnTeam('Theirs 1'), true, 'the admin\'s own team document wins the card');
    // A phone of the admin's lesson that did not know the teacher yet.
    D.groups['No class'].sessions[0].classCode = 'MARS-1234';
    assert.equal(D._isOwnTeam('No class'), false);
    D.classSession = { classCode: 'MARS-1234', teacherId: 'me' };
    assert.equal(D._isOwnTeam('No class'), true);
});

test('a teacher\'s Message all still goes to every team, whatever the filter, with no question', async () => {
    const { D, ctx, reached } = adminPage({ isAdmin: false });
    D.groupFilter = 'struggling';
    D.alerts = [];
    await D.sendBroadcast();
    assert.equal(ctx._confirms.length, 0);
    assert.equal(reached().length, 5);
});
