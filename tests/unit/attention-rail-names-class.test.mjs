/**
 * Each "Needs attention" card names its class, and says when it is not the
 * class the teacher has open.
 *
 * WHAT WAS WRONG. The rail's cards are all about the live session's class,
 * and none said so. The hub keeps one class open in My Classes while a lesson
 * can be running in another: with Demo · HVAC & Refrigeration open, the rail
 * showed "Team C — stuck at the same location" for a team of Demo · Tourism &
 * Hospitality. Nothing on the card told the teacher which class Team C was
 * in, and the open class has no Team C.
 *
 * HOW IT WAS OBSERVED. Building the teacher demo story (PR #1054): the open
 * demo's Tourism lesson running, the HVAC class open in the hub, Team C's
 * card on the rail beside the HVAC class's teams.
 *
 * THE FIX (ar-app/teacher-dashboard/attention-queue.js, attention.css). Every
 * card carries a line "Class: <the session's class>"; when the hub has another
 * class open (AppState's selection) the line adds "not the class you have
 * open", in bold. The rail redraws when the teacher opens another class
 * (AppState.onClassChange). The not-unlocked card is headed by the class
 * itself, so it only says when the class is not the open one. The live
 * dashboard selects no class (it shows the session's), so its cards name the
 * class with no note. The class name is escaped like every other value.
 *
 * Behavioural: attention-queue.js runs in a realm over a stub page, mounted as
 * the hub mounts it, with the real attention-spec.json.
 *
 * Fails against the unmodified tree: 6 of 6.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const AQ_SRC = read('ar-app/teacher-dashboard/attention-queue.js');
const SPEC = JSON.parse(read('ar-app/teacher-dashboard/attention-spec.json'));

const MIN = 60 * 1000;
const TOURISM = 'Demo · Tourism & Hospitality';
const HVAC = 'Demo · HVAC & Refrigeration';
const iso = (ms) => new Date(ms).toISOString();

const team = (letter) => ({
    id: 'demo-team-' + letter, name: 'Team ' + letter, code: 'MARS-' + letter + 'DM9',
    maxSize: 4, condition: null, isConfigured: true,
    members: [1, 2, 3, 4].map((i) => ({ id: `S9${letter}${i}` })),
});

/**
 * The rail, mounted. `open` is the class the hub has open (null: none, as on
 * the live dashboard); the lesson is `className`'s, `locked` minutes into a
 * lock when set. Team C has stalled; Team A is at work.
 */
async function mountRail({ open = TOURISM, className = TOURISM, locked = 0 } = {}) {
    const now = Date.now();
    const session = {
        sessionId: 'session_t', className, classCode: 'MARS-TEST', scenarioId: 'tourism-04',
        startTime: iso(now - 20 * MIN), durationMs: 90 * MIN, state: locked ? 'locked' : 'active',
        ...(locked ? { lockedAt: iso(now - locked * MIN) } : {}),
    };
    const store = { 'marsvet-active-session': JSON.stringify(session) };
    const localStorage = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    const listeners = [];
    const appState = {
        selected: open,
        getClassSpecId: (name) => (name ? 'C90' : null),
        getSelectedClassName() { return this.selected; },
        setSelectedClass(name) { this.selected = name; listeners.forEach((fn) => fn(name)); },
        onClassChange(fn) { listeners.push(fn); },
    };
    const win = {
        localStorage,
        TeamManager: { getAllTeams: () => [team('A'), team('C')] },
        AppState: appState,
        MarsErasure: { isErasing: () => false, keep: (docs) => docs },
        location: { pathname: '/hub.html', href: '' },
    };
    const doc = {
        addEventListener() {}, removeEventListener() {},
        getElementById: () => null, querySelector: () => null,
        createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
        body: { appendChild() {} }, currentScript: null, activeElement: null,
    };
    const ctx = {
        window: win, document: doc, localStorage, navigator: {},
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(SPEC) }),
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(AQ_SRC, ctx);
    const api = win.AttentionQueue;
    api._caches.recentEvents.push(
        { teamId: 'demo-team-A', eventType: 'location_visit', timestamp: iso(now - 12 * MIN) },
        { teamId: 'demo-team-A', eventType: 'hotspot_tap', timestamp: iso(now - 1 * MIN) },
        { teamId: 'demo-team-C', eventType: 'location_visit', timestamp: iso(now - 11 * MIN) },
        { teamId: 'demo-team-C', eventType: 'hotspot_tap', timestamp: iso(now - 6 * MIN) },
    );
    let html = '';
    const el = {
        set innerHTML(v) { html = v; }, get innerHTML() { return html; },
        addEventListener() {}, removeEventListener() {}, contains: () => false, querySelector: () => null,
    };
    api.mount(el);
    await new Promise((r) => setTimeout(r, 0));     // the spec's fetch, then the first refresh
    assert.ok(html.includes('Needs attention'), 'precondition: the rail has drawn');
    return { api, appState, html: () => html };
}

/** The <li> of each card, by its signal. */
const cards = (html) => [...html.matchAll(/<li class="attn-card"[\s\S]*?<\/li>/g)].map((m) => m[0]);

// ---------------------------------------------------------------------------

test('case 1: with the lesson\'s class open, the card names the class and says nothing more', async () => {
    const r = await mountRail({ open: TOURISM });
    const [card] = cards(r.html());
    assert.match(card, /<span class="who">Team C<\/span>/, 'precondition: Team C\'s stuck card');
    assert.match(card, /<p class="attn-class">Class: Demo · Tourism &amp; Hospitality<\/p>/);
    assert.doesNotMatch(card, /not the class you have open/i);
});

test('case 2: with another class open, the card says it is not that class', async () => {
    // The finding: HVAC open, Team C of the Tourism lesson on the rail.
    const r = await mountRail({ open: HVAC });
    const [card] = cards(r.html());
    assert.match(card, /<p class="attn-class attn-class--other">Class: Demo · Tourism &amp; Hospitality — not the class you have open<\/p>/);
});

test('case 3: opening another class redraws the rail at once', async () => {
    const r = await mountRail({ open: HVAC });
    assert.match(r.html(), /not the class you have open/);
    r.appState.setSelectedClass(TOURISM);
    assert.doesNotMatch(r.html(), /not the class you have open/, 'no 20-second wait for the poll');
    r.appState.setSelectedClass(HVAC);
    assert.match(r.html(), /not the class you have open/);
});

test('case 4: the live dashboard, which opens no class, names the class with no note', async () => {
    const r = await mountRail({ open: null });
    const [card] = cards(r.html());
    assert.match(card, /<p class="attn-class">Class: Demo · Tourism &amp; Hospitality<\/p>/);
});

test('case 5: the class name is escaped', async () => {
    const r = await mountRail({ open: HVAC, className: '<img src=x onerror=alert(1)> 9A' });
    const [card] = cards(r.html());
    assert.ok(!card.includes('<img'), 'a class name is text, never markup');
    assert.match(card, /Class: &lt;img src=x onerror=alert\(1\)&gt; 9A — not the class you have open/);
});

test('case 6: the not-unlocked card, headed by the class, says only that it is another class', async () => {
    const same = await mountRail({ open: TOURISM, locked: 5 });
    const [lockedCard] = cards(same.html());
    assert.match(lockedCard, /data-signal="not-unlocked"/, 'precondition: the locked session\'s card');
    assert.match(lockedCard, /<span class="who">Demo · Tourism &amp; Hospitality<\/span>/);
    assert.doesNotMatch(lockedCard, /attn-class/, 'the class heads the card already');

    const other = await mountRail({ open: HVAC, locked: 5 });
    const [otherCard] = cards(other.html());
    assert.match(otherCard, /<p class="attn-class attn-class--other">Not the class you have open<\/p>/);
});
