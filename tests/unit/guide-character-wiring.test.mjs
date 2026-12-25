/**
 * The guide character speaks: hints on a trigger, role prompts on entering a
 * station, mood lines on a change of collaboration health, one voice at a time with
 * the AR nudge.
 *
 * The study's description: "Additional guidance is delivered by a Non-Player
 * Character through trigger-keyed hints, role-specific perspective prompts, and a
 * four-level mood-adaptive dialogue driven by the collaboration-health score. The
 * character reacts to a single team at the moment its collaboration falters, as a
 * teacher dividing attention across teams cannot."
 *
 * js/guide-lines.js holds the lines for every scenario, the scene viewer fires
 * 'hotspot:<id>' from a clue and dialogue-system.js fires 'decision:<id>' from a
 * decision opening, the station's role prompt (or the team invitation under shared
 * information) follows a station entry, and every 'living-story-health' recompute
 * that changes the mood level brings the scenario character's line, with a
 * cooldown it shares with collab-scene's nudge (GuideVoice), never in the writing
 * phase, never over an open panel. The intervention below 20 keeps its behaviour in
 * the scenario's own voice. Each line shown is logged as `guide_line`.
 *
 * The cases run the real guide-lines.js, dialogue-system.js, collab-scene.js and
 * living-story.js in node:vm over a small fake DOM, with a fake clock.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const SRC = {
    lines: read('ar-app/js/guide-lines.js'),
    dialogue: read('ar-app/js/dialogue-system.js'),
    collab: read('ar-app/js/collab-scene.js'),
    living: read('ar-app/js/living-story.js'),
};
const SV = read('ar-app/scene-viewer.html');
const SW = read('ar-app/sw.js');

// The catalogue, for the scenarios' characters and phases.
const CATALOGUE = (() => {
    const ctx = { window: {} };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx);
    }
    const out = new Map();
    for (const cat of Object.values(ctx.SCENARIOS_DATA)) for (const s of cat.scenarios) if (!out.has(s.id)) out.set(s.id, JSON.parse(JSON.stringify(s)));
    return out;
})();

// ── a DOM small enough to read ──────────────────────────────────────────────

function makeDoc() {
    const byId = new Map();
    const bag = {};
    const hasClass = (n, c) => (n.className || '').split(/\s+/).includes(c);
    function node(tag) {
        const attrs = new Map();
        const ls = {};
        const n = {
            tagName: String(tag).toUpperCase(), className: '', style: {}, children: [], parentNode: null, _text: '', _id: '',
            get id() { return this._id; },
            set id(v) { this._id = String(v); byId.set(this._id, this); },
            get firstChild() { return this.children[0] || null; },
            get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
            set textContent(v) { this._text = String(v); this.children = []; },
            set innerHTML(v) { this._text = ''; this.children = []; },
            setAttribute(k, v) { attrs.set(k, String(v)); },
            getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
            appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); return c; },
            insertBefore(c, ref) {
                if (c.parentNode) c.parentNode.removeChild(c);
                const i = this.children.indexOf(ref);
                c.parentNode = this;
                if (i === -1) this.children.push(c); else this.children.splice(i, 0, c);
                return c;
            },
            removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; },
            addEventListener(t, fn) { (ls[t] = ls[t] || []).push(fn); },
            click() { (ls.click || []).forEach((fn) => fn({ type: 'click', stopPropagation() {} })); },
            querySelector(sel) {
                const cls = sel.replace(/^\./, '');
                const walk = (x) => { for (const c of x.children) { if (hasClass(c, cls)) return c; const r = walk(c); if (r) return r; } return null; };
                return walk(n);
            },
            querySelectorAll() { return []; },
            classList: {
                contains: (c) => hasClass(n, c),
                add: (c) => { if (!hasClass(n, c)) n.className = (n.className + ' ' + c).trim(); },
                remove: (c) => { n.className = (n.className || '').split(/\s+/).filter((x) => x && x !== c).join(' '); },
            },
        };
        return n;
    }
    const doc = {
        head: node('head'),
        body: node('body'),
        createElement: node,
        getElementById: (id) => byId.get(id) || null,
        addEventListener(t, fn) { (bag[t] = bag[t] || []).push(fn); },
        dispatchEvent(e) { (bag[e.type] || []).slice().forEach((fn) => fn(e)); return true; },
        fire(type, detail) { const e = { type, detail }; this.dispatchEvent(e); return e; },
    };
    const add = (id, parent) => { const n = node('div'); n.id = id; (parent || doc.body).appendChild(n); return n; };
    const scene = add('scene-container');
    add('dialogue-container');
    add('dialogue-text');
    add('dialogue-options');
    add('npc-avatar');
    add('npc-name');
    add('npc-role');
    const decision = add('decision-container');
    const dbody = node('div');
    dbody.className = 'decision-body';
    decision.appendChild(dbody);
    const q = node('p');
    q.id = 'decision-question';
    dbody.appendChild(q);
    return { doc, scene, decision, dbody, node };
}

function makeStorage(shared) {
    const m = shared || new Map();
    return {
        _m: m,
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => { m.set(k, String(v)); },
        removeItem: (k) => { m.delete(k); },
    };
}

/**
 * One scene-viewer page: the guide modules, a LivingStory (a stub by
 * default, the real engine with `real: true`), optionally collab-scene, a
 * fake clock and timers, and an LA that records.
 */
function page({ enabled = true, active = true, real = false, collab = false, storage = null, due = false } = {}) {
    const { doc, scene, decision, dbody } = makeDoc();
    const events = [];
    const timers = new Map();
    let seq = 0;
    let clock = 1_700_000_000_000;
    const winBag = {};
    const ctx = {
        document: doc,
        console: { log() {}, warn() {}, error() {}, debug() {} },
        CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; },
        setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: clock + (Number(ms) || 0), ms: Number(ms) || 0 }); return id; },
        clearTimeout: (id) => { timers.delete(id); },
        setInterval: () => 0, clearInterval() {},
        Date: { now: () => clock },
        sessionStorage: makeStorage(storage),
        localStorage: makeStorage(),
        LA: { logEvent: (t, data) => events.push({ t, data: JSON.parse(JSON.stringify(data)) }) },
        ConditionSystem: { isAsymmetric: () => enabled, isPracticeScenario: (id) => String(id).indexOf('week0-') === 0 },
        addEventListener(t, fn) { (winBag[t] = winBag[t] || []).push(fn); },
        dispatchEvent(e) { (winBag[e.type] || []).slice().forEach((fn) => fn(e)); return true; },
        Math, JSON, Object, Array, String, Number, Boolean, RegExp, isFinite, Map, Set,
        module: undefined,
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC.lines, ctx, { filename: 'guide-lines.js' });
    vm.runInContext(SRC.dialogue, ctx, { filename: 'dialogue-system.js' });
    if (real) {
        vm.runInContext(SRC.living, ctx, { filename: 'living-story.js' });
    } else {
        ctx.LivingStory = {
            isEnabled: () => enabled, isActive: () => active,
            getNPCMood: (s) => ({ mood: s >= 80 ? 'encouraging' : s >= 50 ? 'neutral' : s >= 20 ? 'concerned' : 'worried' }),
            interventionDue: () => due,
        };
    }
    doc.fire('DOMContentLoaded');
    const ds = ctx.dialogueSystem;
    let cs = null;
    if (collab) {
        vm.runInContext(SRC.collab, ctx, { filename: 'collab-scene.js' });
        const wrapper = doc.createElement('div');
        scene.appendChild(wrapper);
        cs = ctx.CollabScene.attach({ doc, wrapperEl: wrapper, noticeHost: scene, lang: 'en', reducedMotion: true,
            now: () => clock, setTimeout: ctx.setTimeout, clearTimeout: ctx.clearTimeout });
    }
    const p = {
        ctx, doc, ds, cs, scene, decision, dbody, events,
        tick(ms) {
            const end = clock + ms;
            for (;;) {
                let next = null;
                for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next[1].at)) next = [id, t];
                if (!next) break;
                timers.delete(next[0]);
                clock = Math.max(clock, next[1].at);
                next[1].fn();
            }
            clock = end;
        },
        now: () => clock,
        timers,
        bubble: () => scene.children.find((c) => /\bgd-bubble\b/.test(c.className)) || dbody.children.find((c) => /\bgd-bubble\b/.test(c.className)) || null,
        nudge: () => scene.children.find((c) => /\bcs-nudge\b/.test(c.className)) || null,
        guideEvents: () => events.filter((e) => e.t === 'guide_line'),
        context(id, locIndex = 0, extra = {}) {
            const s = CATALOGUE.get(id);
            const loc = s ? s.locations[locIndex] : { id: 'loc' + locIndex };
            ds.setGuideContext(Object.assign({
                scenarioId: id, locationId: loc.id, locationIndex: locIndex,
                locationCharacterId: loc.characterId || null,
                characters: s ? s.characters : [], role: 'navigator', roles: ['navigator'],
                shared: false, phases: s ? s.phases : null, who: 'T1:navigator',
                host: () => scene,
            }, extra));
            return { s, loc };
        },
        health(h) { return doc.fire('living-story-health', { health: h }); },
    };
    return p;
}
const GL = (p) => p.ctx.GuideLines;
const lineText = (b) => b.children[1].children[1].textContent;
const nameOf = (b) => b.children[1].children[0].children[0].textContent;
const tagOf = (b) => b.children[1].children[0].children[1].textContent;

// ── the page wiring ─────────────────────────────────────────────────────────

test('the scene viewer loads the lines before both voices, and the worker caches them', () => {
    const at = (src) => SV.indexOf('<script src="' + src + '"></script>');
    assert.notEqual(at('js/guide-lines.js'), -1);
    assert.ok(at('js/guide-lines.js') < at('js/dialogue-system.js'), 'before dialogue-system.js');
    assert.ok(at('js/guide-lines.js') < at('js/collab-scene.js'), 'before collab-scene.js');
    assert.match(SW, /'\/js\/guide-lines\.js',/);
});

test('a clue fires its hint, a station entry arms the guide, a decision fires its own', () => {
    const focus = SV.slice(SV.indexOf('function focus(info) {'), SV.indexOf('function applyLang() {'));
    assert.match(focus, /var freshClue = info\.id !== active;/, 'decided before `active` moves');
    assert.match(focus, /if \(freshClue\) \{[\s\S]*guide\.showHint\('hotspot:' \+ info\.id\)/);
    const load = SV.slice(SV.indexOf('function loadLocation(index) {'), SV.indexOf('function activateOverlayForLocation('));
    assert.match(load, /armGuide\(loc\);/);
    const arm = SV.slice(SV.indexOf('function armGuide(loc) {'), SV.indexOf('// ── NPC Dialogue ──'));
    assert.match(arm, /shared: String\(visibilityCondition \|\| ''\)\.indexOf\('_ASYM'\) === -1,/,
        'asymmetric visibility gets role prompts; any shared view gets the team invitation');
    assert.match(arm, /var roles = seatRolesFor\(currentRole\);/, 'every role the student holds, as the clues take them');
    assert.match(arm, /if \(key !== lastGuideKey\) \{[\s\S]*ds\.scheduleRolePrompt\(\)/, 'only on a fresh entry, not a language redraw');
    assert.match(SRC.dialogue, /window\.addEventListener\('decision-triggered', \(e\) => \{[\s\S]{0,160}this\.showHint\('decision:' \+ d\.id\)/);
    assert.match(SRC.dialogue, /document\.addEventListener\('living-story-health', \(e\) => \{\s*this\.onGuideHealth\(e && e\.detail\);/);
});

// ── hints ───────────────────────────────────────────────────────────────────

test('a hotspot trigger shows its hint once, in the scenario character\'s voice, and logs it', () => {
    const p = page();
    p.context('hvac-refrigeration-01', 0);
    const authored = GL(p).hint('hvac-refrigeration-01', 'walk_in_cooler', 'hotspot:temp_display_warning').text;
    assert.equal(p.ds.showHint('hotspot:temp_display_warning'), true);
    const b = p.bubble();
    assert.ok(b && b.parentNode === p.scene, 'a bubble in the AR view');
    assert.equal(b.getAttribute('role'), 'status', 'announced politely, never modal');
    assert.equal(lineText(b), authored.en);
    assert.equal(nameOf(b), 'Maria Papadopoulos');
    assert.equal(tagOf(b), 'Tip');
    assert.match(b.className, /\bgd-hint\b/);
    assert.deepEqual(p.guideEvents().map((e) => e.data), [{
        kind: 'hint', level: null, trigger: 'hotspot:temp_display_warning',
        scenario_id: 'hvac-refrigeration-01', location_id: 'walk_in_cooler', location_index: 0,
        speaker: 'tech_maria', role: null, delivery: 'bubble', health: null, generic: false,
    }]);

    p.ds.setLanguage('el');
    assert.equal(lineText(p.bubble()), authored.el, 'the bubble follows the language toggle');
    assert.equal(p.bubble().children[2].getAttribute('aria-label'), 'Κλείσιμο');

    p.ds._guideClose();
    assert.equal(p.ds.showHint('hotspot:temp_display_warning'), false, 'once');
    assert.equal(p.ds.showHint('hotspot:no_such_clue'), false, 'an unknown trigger shows nothing');
    assert.equal(p.guideEvents().length, 1);
});

test('the hint is remembered for the tab, so the AR round trip does not repeat it', () => {
    const storage = new Map();
    const a = page({ storage });
    a.context('hvac-refrigeration-01', 0);
    assert.equal(a.ds.showHint('hotspot:frost_on_evaporator'), true);
    const b = page({ storage });
    b.context('hvac-refrigeration-01', 0);
    assert.equal(b.ds.showHint('hotspot:frost_on_evaporator'), false, 'the next page load in the tab');
    const c = page({ storage });
    c.context('hvac-refrigeration-01', 0, { who: 'T1:critic' });
    assert.equal(c.ds.showHint('hotspot:frost_on_evaporator'), true, 'another student on the device still gets it');
});

test('the bubble goes by itself, or on its dismiss button, and gives the voice back', () => {
    const p = page();
    p.context('hvac-refrigeration-01', 1);
    p.ds.showHint('hotspot:elevated_high_pressure');
    assert.equal(p.ctx.GuideVoice.holder(p.now()), 'hint');
    const hide = [...p.timers.values()].find((t) => t.ms >= 7000);
    assert.ok(hide && hide.ms <= 15000, 'a few seconds on screen, longer for a longer line');
    p.tick(hide.ms);
    assert.equal(p.bubble(), null, 'gone on its own');
    assert.equal(p.ctx.GuideVoice.holder(p.now()), null);
    p.ds.showHint('hotspot:dirty_condenser_coils');
    p.bubble().children[2].click();
    assert.equal(p.bubble(), null, 'dismissible');
    assert.equal(p.ctx.GuideVoice.holder(p.now()), null);
});

test('a decision opening shows its hint at the top of the decision card', () => {
    const p = page();
    p.context('hvac-refrigeration-01', 0);
    p.decision.classList.add('active');
    p.ctx.dispatchEvent({ type: 'decision-triggered', detail: { decision: { id: 'dp1_diagnosis_priority' } } });
    const b = p.bubble();
    assert.ok(b && b.parentNode === p.dbody, 'inside the open card');
    assert.equal(p.dbody.children[0], b, 'above the question');
    assert.match(b.className, /\bgd-inline\b/);
    assert.equal(lineText(b), GL(p).hint('hvac-refrigeration-01', 'walk_in_cooler', 'decision:dp1_diagnosis_priority').text.en);
    assert.equal(p.guideEvents()[0].data.delivery, 'inline');
    assert.equal(p.guideEvents()[0].data.trigger, 'decision:dp1_diagnosis_priority');
    // The Decide button opens the next unanswered decision wherever the team
    // stands: the other station's decision still has its line.
    p.ds._guideClose();
    p.ctx.dispatchEvent({ type: 'decision-triggered', detail: { decision: { id: 'dp2_customer_recommendation' } } });
    assert.ok(p.bubble(), 'a decision of the other station');
});

// A line that went at its time, about when the discuss timer said "Time to
// decide!", would make the options jump up under the finger.
test('a line in the decision card stays after its time, gives the voice back, and goes with the card', () => {
    const p = page();
    p.context('hvac-refrigeration-01', 0);
    p.decision.classList.add('active');
    p.ctx.dispatchEvent({ type: 'decision-triggered', detail: { decision: { id: 'dp1_diagnosis_priority' } } });
    const b = p.bubble();
    assert.ok(b && b.parentNode === p.dbody, 'inside the open card');
    p.tick(16000);
    assert.equal(p.bubble(), b, 'still in the card after its time (7-15 s): nothing moves under the finger');
    assert.equal(p.dbody.children[0], b, 'still above the question');
    assert.equal(p.ctx.GuideVoice.holder(p.now()), null, 'the voice is free again');
    p.ctx.dispatchEvent({ type: 'decision-complete' });
    assert.equal(p.bubble(), null, 'the card closed: its line goes');
    // A kept line never carries over into the next decision's card.
    p.ctx.dispatchEvent({ type: 'decision-triggered', detail: { decision: { id: 'dp1_diagnosis_priority' } } });
    const again = p.bubble();
    assert.ok(!again || again !== b, 'the old line is not shown again');
});

test('hints and role prompts work outside LivingStory: symmetric arm, training scenario', () => {
    const p = page({ enabled: false, active: false });
    p.context('week0-ministry-01', 0, { shared: true });
    assert.equal(p.ds.showHint('hotspot:inspectors_clipboard'), true);
    assert.equal(nameOf(p.bubble()), 'Inspector Pixel');
    assert.match(lineText(p.bubble()), /tap a numbered ring/, 'the training lines teach the tool');
    p.ds._guideClose();
    assert.equal(p.ds.showRolePrompt(), true);
    assert.equal(lineText(p.bubble()), GL(p).teamPrompt('week0-ministry-01', 'calibration_office').en);
    assert.equal(tagOf(p.bubble()), 'Your team');
    p.ds._guideClose();
    p.context('week0-ministry-01', 1, { shared: true });
    p.ds.showHint('hotspot:licence_form');
    assert.equal(nameOf(p.bubble()), 'Clerk Stavroula', 'the counter has its own speaker');
});

// ── role prompts ────────────────────────────────────────────────────────────

test('on a station, the asymmetric arm prompts the student\'s own role, and only theirs', () => {
    const p = page();
    p.context('hvac-refrigeration-01', 0, { role: 'recorder', roles: ['recorder'] });
    assert.equal(p.ds.showRolePrompt(), true);
    const own = GL(p).rolePrompt('hvac-refrigeration-01', 'walk_in_cooler', 'recorder').en;
    assert.equal(lineText(p.bubble()), own);
    assert.equal(tagOf(p.bubble()), 'Your role');
    for (const other of ['navigator', 'narrator', 'critic']) {
        assert.ok(!lineText(p.bubble()).includes(GL(p).rolePrompt('hvac-refrigeration-01', 'walk_in_cooler', other).en), other);
    }
    const e = p.guideEvents()[0].data;
    assert.equal(e.kind, 'role_prompt');
    assert.equal(e.trigger, 'location_entry');
    assert.equal(e.role, 'recorder');
    p.ds._guideClose();
    assert.equal(p.ds.showRolePrompt(), false, 'once per station');
});

test('a student holding two roles gets both prompts in one line; shared information invites the team', () => {
    const p = page();
    p.context('tourism-03', 1, { role: 'navigator', roles: ['navigator', 'narrator'] });
    assert.equal(p.ds.showRolePrompt(), true);
    const nav = GL(p).rolePrompt('tourism-03', 'tourism_03_loc2', 'navigator').en;
    const nar = GL(p).rolePrompt('tourism-03', 'tourism_03_loc2', 'narrator').en;
    assert.equal(lineText(p.bubble()), nav + '\n\n' + nar);
    assert.equal(p.guideEvents()[0].data.role, 'navigator+narrator');
    assert.equal(nameOf(p.bubble()), 'Andreas Voulgaris');

    const q = page();
    q.context('tourism-03', 1, { shared: true, role: 'critic', roles: ['critic'] });
    q.ds.showRolePrompt();
    assert.equal(lineText(q.bubble()), GL(q).teamPrompt('tourism-03', 'tourism_03_loc2').en);
    assert.equal(q.guideEvents()[0].data.role, 'team');
});

// A teacher's own story whose "Role-Exclusive Information" is left empty, which
// is optional: the guide still told every role "you hold a detail of your own.
// Share it". Fails against the unmodified tree: 1 of 1.
test('a role the teacher gave nothing of its own is not told to share a detail', () => {
    const p = page();
    const G = GL(p);
    const station = { id: 'loc_1', content: {
        roleExclusiveInfo: { navigator: { en: 'The pressure is 2.5 bar', el: '' }, critic: { en: '  ', el: '' } },
        hotspots: [{ id: 'a', roleVisibility: ['navigator', 'narrator', 'recorder', 'critic'] }, { id: 'b', roleVisibility: ['narrator'] }],
    } };
    const bare = ['navigator', 'narrator', 'recorder', 'critic'].filter((r) => !G.holdsDetail(station, r));
    assert.deepEqual(bare, ['recorder', 'critic']);
    assert.deepEqual([G.holdsDetail({}, 'critic'), G.holdsDetail({ content: { roleExclusiveInfo: null } }, 'critic'),
        G.holdsDetail({ content: { narrativePerspectives: { critic: { keyDetail: { en: 'x', el: 'χ' } } } } }, 'critic')], [false, false, true]);

    p.context('custom-1', 0, { roles: ['recorder'], role: 'recorder', bare });
    assert.equal(p.ds.showRolePrompt(), false);
    assert.equal(p.bubble(), null);
    const two = page();
    two.context('custom-1', 0, { roles: ['navigator', 'critic'], bare });
    assert.equal(two.ds.showRolePrompt(), true);
    assert.equal(lineText(two.bubble()), G.GENERIC.roles.navigator.en, 'the held role that has a detail keeps its line');
    // A ready story keeps the line written for its station.
    const ready = page();
    ready.context('tourism-03', 1, { role: 'recorder', roles: ['recorder'], bare: ['recorder'] });
    assert.equal(ready.ds.showRolePrompt(), true);

    const arm = SV.slice(SV.indexOf('function armGuide(loc) {'), SV.indexOf('// ── NPC Dialogue ──'));
    assert.match(arm, /bare: roles\.filter\(function \(r\) \{ return window\.GuideLines && window\.GuideLines\.holdsDetail && !window\.GuideLines\.holdsDetail\(raw, r\); \}\)/);
});

// The first page after an update can run beside an older guide-lines.js, which
// the service worker serves while the new copy stays silent. The station then
// stopped before its own decision was set up. Fails against the unmodified
// tree: 1 of 1.
test('an older guide-lines.js beside a new page does not stop the station', () => {
    const line = SV.match(/bare: (roles\.filter\(function \(r\) \{[^\n]*\}\)),/)[1];
    const bare = (GuideLines) => Array.from(vm.runInNewContext(line, { window: { GuideLines }, roles: ['navigator', 'critic'], raw: {} }));
    assert.deepEqual(bare({}), []);
    assert.deepEqual(bare(undefined), []);
    assert.deepEqual(bare({ holdsDetail: (raw, r) => r === 'critic' }), ['navigator']);
});

test('the prompt follows the entry, waits out an open dialogue, and is dropped if the student moves on', () => {
    const p = page();
    p.context('hvac-refrigeration-02', 0);
    p.ds.show();                       // a dialogue is open: it holds the stage
    p.ds.scheduleRolePrompt();
    p.tick(1200);
    assert.equal(p.bubble(), null, 'not over an open dialogue');
    p.ds.hide();
    p.tick(4000);
    assert.ok(p.bubble(), 'the retry shows it once the dialogue closes');
    assert.equal(nameOf(p.bubble()), 'Dimitris Konstantinidis');

    const q = page();
    q.context('hvac-refrigeration-02', 0);
    q.ds.scheduleRolePrompt();
    q.context('hvac-refrigeration-02', 1);   // Next, before the prompt is due
    q.tick(5000);
    assert.equal(q.bubble(), null, 'the first station\'s prompt is not shown at the second');
});

// ── mood lines ──────────────────────────────────────────────────────────────

test('a change of mood level shows the scenario character\'s line for the new level, once', () => {
    const p = page();
    p.context('tourism-05', 0);
    p.health(55);
    assert.equal(p.bubble(), null, 'neutral is LivingStory\'s own starting level: no change');
    p.health(30);
    const concerned = GL(p).moodLines('tourism-05', 'concerned');
    assert.equal(lineText(p.bubble()), concerned[0].en);
    assert.equal(nameOf(p.bubble()), 'Yannis Marinos');
    assert.match(p.bubble().className, /\bgd-mood\b.*\bgd-concerned\b/);
    const e = p.guideEvents()[0].data;
    assert.equal(e.kind, 'mood');
    assert.equal(e.level, 'concerned');
    assert.equal(e.trigger, 'health');
    assert.equal(e.health, 30);

    p.tick(120 * 1000);
    p.health(31);
    assert.equal(p.bubble(), null, 'the same level is not spoken again');
    p.health(85);
    assert.equal(lineText(p.bubble()), GL(p).moodLines('tourism-05', 'encouraging')[0].en);
    assert.equal(p.guideEvents().length, 2);
});

test('the mood lines share a cooldown, and a held-back level speaks on a later recompute', () => {
    const p = page();
    p.context('hvac-refrigeration-04', 0);
    p.health(30);
    assert.equal(p.guideEvents().length, 1);
    p.tick(30 * 1000);
    p.health(85);
    assert.equal(p.guideEvents().length, 1, 'inside the cooldown');
    p.tick(61 * 1000);
    p.health(85);
    assert.equal(p.guideEvents().length, 2, 'after the cooldown, at the next recompute');
    assert.equal(p.guideEvents()[1].data.level, 'encouraging');
    assert.equal(nameOf(p.bubble()), 'Stavros Economou');
});

test('silent in the writing phase, over an open decision, and where LivingStory is off', () => {
    // The writing phase: the tab's station snapshot puts the clock 16
    // minutes into a 4 / 11 / 5 station.
    const p = page();
    const { s } = p.context('hvac-refrigeration-01', 0);
    const snap = (minutes) => JSON.stringify({ scenarioId: s.id, locationIndex: 0, phaseIds: ['discovery', 'sharing', 'output'],
        startedAtSec: Math.floor(p.now() / 1000) - minutes * 60, pauseOffsetSec: 0, currentPhaseIndex: 0, phaseLog: [] });
    p.ctx.sessionStorage.setItem('marsvet-phase-timer', snap(16));
    p.health(30);
    assert.equal(p.bubble(), null, 'Integrated Output: no mood line');
    p.ctx.sessionStorage.setItem('marsvet-phase-timer', snap(8));
    p.health(30);
    assert.ok(p.bubble(), 'Collaborative Sharing: the line comes');

    const q = page();
    q.context('hvac-refrigeration-01', 0);
    q.decision.classList.add('active');
    q.health(30);
    assert.equal(q.bubble(), null, 'not while the team deliberates');

    for (const opts of [{ enabled: false }, { active: false }]) {
        const r = page(opts);
        r.context('hvac-refrigeration-01', 0);
        r.health(30);
        r.health(90);
        assert.equal(r.guideEvents().length, 0, JSON.stringify(opts));
        assert.equal(r.ds.showHint('hotspot:temp_display_warning'), true, 'the hints still work');
    }
});

test('a worried tick whose intervention is due leaves the moment to the intervention', () => {
    const p = page({ due: true });
    p.context('hvac-refrigeration-01', 0);
    p.health(10);
    assert.equal(p.bubble(), null);
    assert.equal(p.guideEvents().length, 0);
});

// ── one voice with collab-scene ─────────────────────────────────────────────

test('the guide and the AR nudge speak one at a time, with one cooldown', () => {
    const p = page({ collab: true });
    p.context('hvac-refrigeration-03', 0);
    const nudge = () => p.doc.fire('living-story-nudge', { nudge: { text: 'Share what you saw!', type: 'suggestion' }, health: 30, delivered: false });

    p.health(30);                                  // LivingStory dispatches the score first …
    assert.ok(p.bubble(), 'the guide speaks the level change');
    assert.equal(nameOf(p.bubble()), 'Eirini Christodoulou');
    const first = nudge();                         // … then the nudge on the same tick
    assert.equal(first.detail.delivered, false, 'held back, so LivingStory does not log it as shown');
    assert.equal(p.nudge(), null);

    p.tick(91 * 1000);
    const second = nudge();
    assert.equal(second.detail.delivered, true, 'after the shared cooldown');
    assert.ok(p.nudge());
    assert.equal(p.bubble(), null);

    p.tick(5 * 1000);
    p.health(85);
    assert.equal(p.bubble(), null, 'no mood line over the nudge, nor inside the cooldown it started');
    assert.ok(p.ds.showHint('hotspot:tech_install_records'), 'a hint answers the student: it takes the stage');
    assert.equal(p.nudge(), null, 'the nudge gives way');
    assert.ok(p.bubble());
    const voices = p.scene.children.filter((c) => /\b(gd-bubble|cs-nudge)\b/.test(c.className));
    assert.equal(voices.length, 1, 'one voice on screen');
});

test('an open dialogue holds the stage: no nudge, no mood line, no hint over it', () => {
    const p = page({ collab: true });
    p.context('hvac-refrigeration-01', 0);
    p.ds.show();
    const e = p.doc.fire('living-story-nudge', { nudge: { text: 'x', type: 'suggestion' }, health: 40, delivered: false });
    assert.equal(e.detail.delivered, false);
    p.health(30);
    assert.equal(p.ds.showHint('hotspot:temp_display_warning'), false);
    assert.equal(p.guideEvents().length, 0);
    p.ds.hide();
    assert.equal(p.ds.showHint('hotspot:temp_display_warning'), true, 'free again once it closes');
});

// ── the intervention ────────────────────────────────────────────────────────

test('the intervention speaks in the scenario\'s own character, and counts as the voice', () => {
    const p = page({ collab: true });
    p.context('tourism-01', 0);
    p.ds.showHint('hotspot:pms_room_conflict');
    assert.ok(p.bubble());
    const e = p.doc.fire('living-story-intervention', { health: 12, npcMood: { mood: 'worried' }, delivered: false });
    assert.equal(e.detail.delivered, true);
    assert.equal(p.bubble(), null, 'the bubble gives way to the panel');
    assert.match(p.doc.getElementById('dialogue-container').className, /\bactive\b/);
    assert.equal(p.doc.getElementById('npc-name').textContent, 'Sofia Alexiou', 'not a default Maria');
    p.ds.skipTyping();
    const worried = GL(p).moodLines('tourism-01', 'worried').map((l) => l.en);
    assert.ok(worried.includes(p.doc.getElementById('dialogue-text').textContent));
    const hist = p.ds.dialogueHistory.filter((h) => h.type === 'collaboration_feedback');
    assert.equal(hist.length, 1);
    assert.equal(hist[0].npcId, 'hotel_manager');
    const logged = p.guideEvents().filter((x) => x.data.trigger === 'intervention');
    assert.equal(logged.length, 1);
    assert.equal(logged[0].data.delivery, 'dialogue');
    assert.equal(logged[0].data.level, 'worried');
    // The header follows a language toggle instead of reverting to Maria.
    const role = CATALOGUE.get('tourism-01').characters.find((c) => c.id === 'hotel_manager').role;
    assert.equal(p.doc.getElementById('npc-role').textContent, role.en);
    p.ds.setLanguage('el');
    assert.equal(p.doc.getElementById('npc-role').textContent, role.el);
    assert.equal(p.doc.getElementById('npc-name').textContent, 'Σοφία Αλεξίου');
    // The worried level has been voiced; while the panel is open nothing
    // else speaks.
    p.health(10);
    p.health(30);
    assert.equal(p.guideEvents().length, 2);
    const n = p.doc.fire('living-story-nudge', { nudge: { text: 'x', type: 'concern' }, health: 30, delivered: false });
    assert.equal(n.detail.delivered, false);
});

test('with the real LivingStory: a tick brings the guide\'s line, not a second voice', () => {
    const p = page({ real: true, collab: true });
    p.context('hvac-refrigeration-01', 0);
    const LS = p.ctx.LivingStory;
    LS.init();
    LS.startSession('hvac-refrigeration-01');
    LS._periodicUpdate();                            // on task, nothing shared: 30
    assert.ok(p.bubble(), 'the guide speaks');
    assert.equal(p.guideEvents()[0].data.level, 'concerned');
    assert.equal(p.nudge(), null);
    assert.ok(!p.events.some((x) => x.t === 'living_story_nudge'), 'the held-back nudge is not logged as shown');

    // Idle for ten minutes: below 20, the intervention is due and speaks.
    p.tick(10 * 60 * 1000);
    LS._periodicUpdate();
    assert.ok(LS._lastInterventionAt, 'the intervention fired');
    assert.ok(p.events.some((x) => x.t === 'living_story_intervention'), 'and was delivered');
    const worried = p.guideEvents().filter((x) => x.data.level === 'worried');
    assert.equal(worried.length, 1, 'one worried line, the intervention\'s');
    assert.equal(worried[0].data.delivery, 'dialogue');
    assert.equal(p.bubble(), null);
    assert.equal(p.nudge(), null);
    assert.equal(p.doc.getElementById('npc-name').textContent, 'Maria Papadopoulos');
    assert.equal(LS.interventionDue(5), false, 'and the cooldown now holds');
});

test('the training scenario keeps LivingStory off, so no mood line ever comes', () => {
    const p = page({ real: true });
    p.context('week0-ministry-01', 0, { shared: true });
    const LS = p.ctx.LivingStory;
    LS.init();
    LS.startSession('week0-ministry-01');
    assert.equal(LS.isActive(), false);
    p.health(10);
    p.health(90);
    assert.equal(p.guideEvents().length, 0);
});

// ── teacher-made scenarios ──────────────────────────────────────────────────

test('a teacher-made scenario gets the generic lines, titled with its own character', () => {
    const p = page();
    const chars = [{ id: 'c1', name: 'Ms Example', type: 'mentor', role: 'Supervisor' }];
    p.context('custom-abc', 0, { locationId: 'loc_a', characters: chars });
    assert.equal(p.ds.showHint('hotspot:any_clue'), true);
    assert.equal(lineText(p.bubble()), GL(p).GENERIC.hints.hotspot[0].en);
    assert.equal(nameOf(p.bubble()), 'Ms Example');
    assert.equal(p.guideEvents()[0].data.generic, true);
    p.ds._guideClose();
    assert.equal(p.ds.showHint('hotspot:another_clue'), true);
    assert.equal(lineText(p.bubble()), GL(p).GENERIC.hints.hotspot[1].en, 'the generic lines run in order');
    p.ds._guideClose();
    assert.equal(p.ds.showHint('hotspot:third_clue'), false, 'then the guide lets the student work');
    p.health(30);
    assert.equal(lineText(p.bubble()), GL(p).GENERIC.mood.concerned[0].en);
    assert.equal(tagOf(p.bubble()), 'Supervisor', 'a plain-string role renders as typed');

    const q = page();
    q.context('custom-xyz', 0, { locationId: 'l1', characters: [] });
    q.ds.showRolePrompt();
    assert.equal(nameOf(q.bubble()), 'Your guide', 'no character: the generic title');
    assert.equal(lineText(q.bubble()), GL(q).GENERIC.roles.navigator.en);
    q.ds.setLanguage('el');
    assert.equal(nameOf(q.bubble()), 'Ο οδηγός σου');

    const r = page();
    r.ctx.dialogueSystem.setLanguage('el');
    r.context('custom-pair', 0, { locationId: 'l1', characters: [{ id: 'c2', name: 'Χ', type: 'mentor', role: { en: 'Hotel Owner', el: 'Ιδιοκτήτης Ξενοδοχείου' } }] });
    r.health(30);
    assert.equal(tagOf(r.bubble()), 'Ιδιοκτήτης Ξενοδοχείου', 'a bilingual role renders in the language');
});

test('without a guide context the old per-NPC hints still work', () => {
    const p = page();
    p.ds.currentLocation = 'walk_in_cooler';
    assert.equal(p.ds.showHint('inspection_start'), true);
    assert.match(p.doc.getElementById('dialogue-container').className, /\bactive\b/);
    assert.equal(p.ds.dialogueHistory.filter((h) => h.type === 'hint').length, 1);
});

// ── the camera view: the guide docks in the findings panel ────────────────
// Over the camera view a bubble would hide the card the student is aiming
// at. In the camera view (js/camera-mode.js) the
// scene viewer's host is a dock at the top of the findings panel: a line
// shows in full while the panel is idle, folds to a one-line chip when its
// time is up (it no longer goes), reopens on a tap, and arrives folded while
// a clue's card is open. Everywhere else the bubble is unchanged.

test('in the camera view a line docks in the findings panel, folds to a chip after its time and reopens on a tap', () => {
    const p = page();
    const dock = p.doc.createElement('div');
    p.doc.body.appendChild(dock);
    let busy = false;
    p.context('hvac-refrigeration-01', 0, { host: () => ({ el: dock, dock: true, open: !busy }) });
    assert.equal(p.ds.showHint('hotspot:temp_display_warning'), true);
    const b = dock.children[0];
    assert.ok(b, 'in the dock');
    assert.equal(p.bubble(), null, 'nothing over the camera view');
    assert.match(b.className, /\bgd-dock\b/);
    assert.match(b.className, /\bgd-open\b/, 'in full while the panel is idle');
    assert.equal(b.children[2].getAttribute('aria-expanded'), 'true');
    assert.equal(b.children[2].getAttribute('aria-label'), 'Show less');
    assert.equal(p.guideEvents()[0].data.delivery, 'dock', 'logged as docked');
    assert.equal(p.ctx.GuideVoice.holder(p.now()), 'hint');

    const hide = [...p.timers.values()].find((t) => t.ms >= 7000);
    p.tick(hide.ms);
    assert.equal(dock.children[0], b, 'the line stays after its time');
    assert.doesNotMatch(b.className, /\bgd-open\b/, 'folded to its chip');
    assert.equal(b.children[2].getAttribute('aria-label'), 'Show more');
    assert.equal(p.ctx.GuideVoice.holder(p.now()), null, 'and the voice is free again');

    b.click();
    assert.match(b.className, /\bgd-open\b/, 'a tap on the chip opens it');
    p.ds.guideFold();
    assert.doesNotMatch(b.className, /\bgd-open\b/, 'a clue card opening folds it');
    b.children[2].click();
    assert.match(b.className, /\bgd-open\b/, 'the button opens it too');
    p.ds.setLanguage('el');
    assert.equal(b.children[2].getAttribute('aria-label'), 'Λιγότερα', 'labels follow the language');
    p.ds.setLanguage('en');

    busy = true;
    assert.equal(p.ds.showHint('hotspot:frost_on_evaporator'), true);
    const c = dock.children[0];
    assert.notEqual(c, b, 'the next line takes the slot');
    assert.equal(dock.children.length, 1);
    assert.doesNotMatch(c.className, /\bgd-open\b/, 'arriving while a card is open: folded');
    assert.match(c.className, /\bgd-new\b/, 'flashing once, so it is seen');
    assert.equal(p.guideEvents().length, 2);

    p.context('hvac-refrigeration-01', 1, { host: () => ({ el: dock, dock: true, open: true }) });
    assert.equal(dock.children.length, 0, 'a line about the station left behind goes');
});

// The AR view's lines arrive folded and open only on a tap so a line read in full is a line opened: each opening is
// logged as guide_line_opened, with the line's own fields, which opening of
// the line it is, and the seconds since it came.
test('a tap that opens a docked line logs guide_line_opened; a fold, by the student or the page, logs nothing', () => {
    const p = page();
    const dock = p.doc.createElement('div');
    p.doc.body.appendChild(dock);
    p.context('hvac-refrigeration-01', 0, { host: () => ({ el: dock, dock: true, open: false }) });
    assert.equal(p.ds.showHint('hotspot:temp_display_warning'), true);
    const b = dock.children[0];
    assert.doesNotMatch(b.className, /\bgd-open\b/, 'it arrives folded');
    assert.match(b.className, /\bgd-new\b/, 'flashing once, so it is seen');
    const opened = () => p.events.filter((e) => e.t === 'guide_line_opened');
    assert.equal(opened().length, 0, 'nothing on arrival');

    p.tick(3000);
    b.click();
    assert.match(b.className, /\bgd-open\b/, 'a tap on the chip opens it');
    assert.equal(opened().length, 1);
    const d = opened()[0].data;
    const shown = p.guideEvents()[0].data;
    for (const k of ['kind', 'level', 'trigger', 'scenario_id', 'location_id', 'location_index', 'speaker', 'role']) {
        assert.deepEqual(d[k], shown[k], `${k} as guide_line logged it`);
    }
    assert.equal(d.trigger, 'hotspot:temp_display_warning');
    assert.equal(d.opening, 1, 'the first opening');
    assert.equal(d.seconds_after_shown, 3, 'three seconds after it came');

    b.click();
    assert.doesNotMatch(b.className, /\bgd-open\b/, 'a second tap folds it');
    assert.equal(opened().length, 1, 'folding logs nothing');
    b.children[2].click();
    assert.equal(opened().length, 2, 'the button opens it too');
    assert.equal(opened()[1].data.opening, 2, 'the second opening');
    p.ds.guideFold();
    assert.doesNotMatch(b.className, /\bgd-open\b/);
    assert.equal(opened().length, 2, 'a fold by the page logs nothing');
});

test('the scene viewer docks the guide off the picture in both views, folded, folds it over a new clue card, and "Next clue" opens the clue on the card', () => {
    const arm = SV.slice(SV.indexOf('function armGuide(loc) {'), SV.indexOf('// ── NPC Dialogue ──'));
    // In the camera view first; in the screen view too, since a tip would cover
    // rings 1-2. Every line arrives folded and opens only on a tap: one that
    // arrived open would cover the panel's idle line and the card under it.
    assert.match(arm, /var dock = document\.getElementById\('cam-guide-dock'\);\s*if \(dock\) return \{ el: dock, dock: true, open: false \};/,
        'the dock in both views, never opening by itself');
    assert.match(arm, /return document\.getElementById\('scene-container'\);\s*\}/, 'the scene only without the slot');
    assert.match(SV, /<div class="cam-guide-dock" id="cam-guide-dock"><\/div>/, 'an empty slot (:empty hides it)');
    assert.match(SV, /\.cam-guide-dock \{ display: block;[^}]*\}\s*\.cam-guide-dock:empty \{ display: none; \}/, 'shown in the screen view, empty takes no room');
    const focus = SV.slice(SV.indexOf('function focus(info) {'), SV.indexOf('function applyLang() {'));
    assert.ok(focus.indexOf('guideFold()') !== -1 && focus.indexOf('guideFold()') < focus.indexOf("guide.showHint('hotspot:'"),
        'the open line folds before the clue\'s own hint arrives');
    const go = SV.slice(SV.indexOf('function onGo() {'), SV.indexOf('function renderJudgment('));
    assert.match(go, /window\.AROverlay\.cameraPin\(next \? next\.id : null\)/);
});
