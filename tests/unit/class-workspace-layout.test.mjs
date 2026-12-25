/**
 * The class workspace in the teacher hub: the tab a class opens on, the
 * "Needs attention" rail, the team cards, the counts and the Teams toolbar.
 *
 * The tabs read Teams · Session · Grading · Settings; a class opens on Teams, or
 * on Session while its lesson runs (mcDefaultTabFor), and a click on the class
 * already open keeps the tab. The rail shows only while a lesson runs
 * (mcAttnRailWanted), open beside the class whose lesson runs and folded to a
 * "Needs attention" button with the count beside any other, until the teacher
 * chooses (mcSyncAttnRail). Team cards wrap in a grid. The count line counts the
 * class's own students: "15 students · 11 in teams · 4 waiting". "Delete all
 * teams" sits in a "More" menu, and each × is a 44 px target on a row of its own.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, fn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const TMUI = read('ar-app/js/team-manager-ui.js');

const STATES = { ACTIVE: 'active', LOCKED: 'locked', ENDED: 'ended' };

test('the tabs read Teams, Session, Grading, Settings', () => {
    const at = HUB.indexOf('const MC_CLASS_TABS = [');
    const block = HUB.slice(at, HUB.indexOf('];', at));
    assert.deepEqual([...block.matchAll(/\{ id: '(\w+)'/g)].map((m) => m[1]), ['teams', 'session', 'grading', 'settings']);
    assert.match(HUB, /let mcActiveSubtab = 'teams';/);
});

test('a class opens on Teams, on Session while its lesson runs, and a second click keeps the tab', () => {
    const ctx = { SESSION_STATES: STATES, currentSession: null, selected: 'HVAC', mcActiveSubtab: 'grading', mcTabChosen: true, renders: 0 };
    ctx.window = { AppState: { getSelectedClassName: () => ctx.selected, setSelectedClass: (n) => { ctx.selected = n; } } };
    ctx.AppState = ctx.window.AppState;
    ctx.mcRenderClassList = () => { ctx.renders++; };
    vm.createContext(ctx);
    vm.runInContext(fn(HUB, 'mcDefaultTabFor') + '\n' + fn(HUB, 'mcSelectClass'), ctx);
    ctx.currentSession = { className: 'Tourism', state: 'active' };
    assert.equal(ctx.mcDefaultTabFor('Tourism'), 'session');
    assert.equal(ctx.mcDefaultTabFor('HVAC'), 'teams');
    ctx.currentSession = { className: 'Tourism', state: 'ended' };
    assert.equal(ctx.mcDefaultTabFor('Tourism'), 'teams', 'an ended lesson is no lesson');
    ctx.mcSelectClass('HVAC');
    assert.equal(ctx.mcActiveSubtab, 'grading', 'the class already open keeps its tab');
    ctx.mcSelectClass('Tourism');
    assert.equal(ctx.mcActiveSubtab, 'teams');
    assert.equal(ctx.mcTabChosen, false);
    // A new class lands on Teams too (the dialog has set it up).
    assert.match(HUB, /\/\/ has just set its week and settings, and teams come next\.\s*mcActiveSubtab = 'teams';/);
});

// "Open grading" on the live page of a running lesson landed on Session: the
// lesson, found a moment after the page loaded, took the teacher off the tab
// that the link had named.
test('a tab that the address names stays open while the lesson runs', () => {
    const opened = (hash) => {
        const ctx = {
            SESSION_STATES: STATES, currentSession: null, mcInitialized: false, mcActiveSubtab: 'teams', mcTabChosen: false,
            AppState: { restoreFromStorage() {}, onClassChange() {}, getSelectedClassName: () => 'Tourism' },
            document: { getElementById: () => null },
        };
        ctx.window = { AppState: ctx.AppState, location: { hash } };
        for (const f of ['mcRenderDetailHeader', 'mcV2ApplyMode', 'pmClassStoryVersion', 'mcRenderClassList',
            'mcSyncAttnRail', 'mcRefreshAttnRail', 'mcV2RenderClassTabs', 'mcSwitchSubtab']) ctx[f] = () => {};
        vm.createContext(ctx);
        vm.runInContext([fn(HUB, 'mcDefaultTabFor'), fn(HUB, 'mcInit'), fn(HUB, 'mcUpdateSessionUI')].join('\n'), ctx);
        ctx.mcInit();
        ctx.currentSession = { className: 'Tourism', state: 'active' };
        ctx.mcUpdateSessionUI();
        return ctx.mcActiveSubtab;
    };
    assert.equal(opened('#class-grading'), 'grading');
    assert.equal(opened('#class-session'), 'session');
    assert.equal(opened(''), 'session', 'with no tab in the address the lesson opens its own');
});

test('the rail shows only while a lesson runs', () => {
    const now = Date.now();
    const ctx = { SESSION_STATES: STATES, Date, Number, currentSession: null };
    vm.createContext(ctx);
    vm.runInContext(fn(HUB, 'mcAttnRailWanted'), ctx);
    assert.equal(ctx.mcAttnRailWanted(), false, 'no lesson');
    ctx.currentSession = { state: 'active', startTime: new Date(now - 60000).toISOString() };
    assert.equal(ctx.mcAttnRailWanted(), true);
    ctx.currentSession = { state: 'locked', lockedAt: new Date(now - 5 * 60000).toISOString() };
    assert.equal(ctx.mcAttnRailWanted(), true, 'just locked');
    ctx.currentSession = { state: 'locked', lockedAt: new Date(now - 45 * 60000).toISOString() };
    assert.equal(ctx.mcAttnRailWanted(), false, 'locked long ago');
    ctx.currentSession = { state: 'ended' };
    assert.equal(ctx.mcAttnRailWanted(), false);
});

test('open beside the class whose lesson runs, folded beside another, until the teacher chooses', () => {
    const store = new Map();
    const aside = { hidden: true, cls: new Set(), classList: null };
    aside.classList = { toggle: (c, on) => (on ? aside.cls.add(c) : aside.cls.delete(c)), contains: (c) => aside.cls.has(c) };
    const toggle = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
    const count = { textContent: '', attrs: {}, setAttribute(k) { this.attrs[k] = true; }, removeAttribute(k) { delete this.attrs[k]; } };
    const src = { textContent: '2' };
    const ctx = {
        SESSION_STATES: STATES, Date, Number, parseInt, String,
        currentSession: { className: 'Tourism', state: 'active', startTime: new Date().toISOString() },
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
        document: {
            getElementById: (id) => ({ 'mc-attn-aside': aside, 'mc-attn-toggle': toggle, 'mc-attn-toggle-count': count }[id] || null),
            querySelector: () => src,
        },
        selected: 'HVAC',
    };
    ctx.window = { AppState: { getSelectedClassName: () => ctx.selected } };
    ctx.AppState = ctx.window.AppState;
    vm.createContext(ctx);
    vm.runInContext([fn(HUB, 'mcAttnRailWanted'), fn(HUB, 'mcSyncAttnRail'), fn(HUB, 'mcSyncAttnCount'),
        fn(HUB, 'mcToggleAttnRail')].join('\n'), ctx);
    ctx.mcSyncAttnRail();
    assert.equal(aside.hidden, false, 'a lesson runs');
    assert.ok(aside.cls.has('mc-attn-folded'), 'folded beside a class whose lesson is not running');
    assert.equal(toggle.attrs['aria-expanded'], 'false');
    assert.equal(count.textContent, '2', 'the folded button keeps the count');
    assert.ok(count.attrs['data-alert'], 'and shows a card waits');
    ctx.selected = 'Tourism';
    ctx.mcSyncAttnRail();
    assert.ok(!aside.cls.has('mc-attn-folded'), 'open beside the class whose lesson runs');
    ctx.mcToggleAttnRail();
    assert.ok(aside.cls.has('mc-attn-folded'), 'the teacher folds it');
    ctx.selected = 'HVAC';
    ctx.mcSyncAttnRail();
    ctx.selected = 'Tourism';
    ctx.mcSyncAttnRail();
    assert.ok(aside.cls.has('mc-attn-folded'), 'and it stays folded, as chosen');
    ctx.currentSession = null;
    ctx.mcSyncAttnRail();
    assert.equal(aside.hidden, true, 'no lesson: no rail');
});

test('the count line counts the class\'s own students; team cards wrap in a grid', () => {
    assert.match(HUB, /hubT\('hub\.roster\.summary', 'Students: \{n\} · In teams: \{assigned\} · Waiting: \{toPlace\}'\)/);
    assert.match(HUB, /\.replace\('\{n\}', here\.length \+ toPlace\.length\)/);
    assert.match(HUB, /\.tm8-carousel \{\s*display: grid !important;\s*grid-template-columns: repeat\(auto-fill, minmax\(220px, 1fr\)\);/);
});

test('"Delete all teams" sits in its own menu, and every × is a 44 px target on its own row', () => {
    const toolbar = TMUI.slice(TMUI.indexOf('<div class="tm8-toolbar-actions">'), TMUI.indexOf('<!-- Teams carousel -->'));
    assert.match(toolbar, /<details class="tm8-more">[\s\S]*TeamManagerUI\.confirmDeleteAllTeams/);
    const exportAt = toolbar.indexOf('exportTeams');
    const deleteAt = toolbar.indexOf('confirmDeleteAllTeams');
    assert.ok(toolbar.lastIndexOf('<details', deleteAt) > exportAt, 'the delete is inside the menu, after Export');
    assert.equal((TMUI.match(/class="tm8-x"/g) || []).length, 2, 'the member × and the roster ×');
    assert.doesNotMatch(TMUI, /font-size:0\.95rem;line-height:1;padding:0 2px/, 'no tiny × left');
    assert.match(HUB, /\.tm8-x \{[^}]*width: 44px; height: 44px;/);
    assert.match(HUB, /\.tm8-chip \{[^}]*min-height: 44px;/);
});
