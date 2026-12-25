/**
 * The guide character's lines: one set for every scenario and station.
 *
 * The study's description: "Additional guidance is delivered by a Non-Player
 * Character through trigger-keyed hints, role-specific perspective prompts, and a
 * four-level mood-adaptive dialogue driven by the collaboration-health score."
 * The checks below walk the real scenario catalogue (the split files the pages
 * load) and require, for each of the thirteen built-in scenarios (the training one
 * included) and each station:
 *   - two or three hints, each keyed to a hotspot of the station or a decision
 *     point of the scenario, by the trigger id the scene viewer fires
 *     ('hotspot:<id>', 'decision:<id>');
 *   - a prompt for each of the four roles and a team invitation;
 *   - the scenario's own character as the speaker (an id in its characters list),
 *     and four mood levels with two lines or more each;
 * every line {en, el}, both non-empty, the Greek a real translation (Greek letters,
 * not the English), the English 25 words or fewer and free of "this"/"these". The
 * generic set for teacher-made scenarios has every kind and names no character.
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

function load() {
    const ctx = { window: {}, console: { log() {}, warn() {}, error() {} }, Date, Math, JSON, Object, Array, String, Number };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js', 'ar-app/js/guide-lines.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    const byId = new Map();
    for (const cat of Object.values(ctx.SCENARIOS_DATA)) {
        for (const s of cat.scenarios || []) if (!byId.has(s.id)) byId.set(s.id, s);
    }
    return { GL: ctx.GuideLines, V: ctx.GuideVoice, scenarios: byId };
}

const { GL, scenarios } = load();
const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const LEVELS = ['encouraging', 'neutral', 'concerned', 'worried'];
const GREEK = /[Ͱ-Ͽἀ-῿]/;
const words = (s) => s.trim().split(/\s+/).filter(Boolean).length;

/** Every check a single line must pass. */
function checkLine(line, where) {
    assert.ok(line && typeof line === 'object', where + ': missing');
    assert.equal(typeof line.en, 'string', where + ': en');
    assert.equal(typeof line.el, 'string', where + ': el');
    assert.ok(line.en.trim().length > 0, where + ': en is empty');
    assert.ok(line.el.trim().length > 0, where + ': el is empty');
    assert.notEqual(line.el.trim(), line.en.trim(), where + ': the Greek is the English');
    assert.ok(GREEK.test(line.el), where + ': the Greek has no Greek letters');
    assert.ok(words(line.en) <= 25, where + ': ' + words(line.en) + ' words in English (max 25): ' + line.en);
    assert.ok(!/\b(this|these)\b/i.test(line.en), where + ': "this"/"these" in the English: ' + line.en);
}

let counted = { hints: 0, roles: 0, team: 0, mood: 0 };

test('every built-in scenario, the training one included, has a guide', () => {
    const ids = [...scenarios.keys()].sort();
    // The library's extension scenarios (outside the six weeks) have guides too.
    const regular = ids.filter((id) => !scenarios.get(id).extension);
    assert.equal(regular.length, 13, 'twelve curricular scenarios and the training one: ' + regular.join(', '));
    assert.ok(ids.includes('week0-ministry-01'), 'the training scenario is in the catalogue');
    assert.deepEqual([...Object.keys(GL.SCENARIOS)].sort(), ids, 'one authored set per scenario, no strays');
    for (const id of ids) assert.equal(GL.isBuiltIn(id), true, id);
});

test('each station has 2-3 hints keyed to its own hotspots or the scenario\'s decisions', () => {
    for (const [id, s] of scenarios) {
        const authored = GL.SCENARIOS[id];
        const decisions = new Map((s.decisionPoints || []).map((d) => [d.id, d.location || d.locationId]));
        assert.deepEqual([...Object.keys(authored.locations)].sort(), [...s.locations.map((l) => l.id)].sort(),
            id + ': one set per station, by the station ids the scene viewer uses');
        for (const loc of s.locations) {
            const hotspots = new Set(((loc.content && loc.content.hotspots) || []).map((h) => h.id));
            const hints = authored.locations[loc.id].hints;
            assert.ok(hints.length >= 2 && hints.length <= 3, `${id}/${loc.id}: ${hints.length} hints`);
            const seen = new Set();
            for (const h of hints) {
                const where = `${id}/${loc.id}/${h.trigger}`;
                assert.ok(!seen.has(h.trigger), where + ': duplicate trigger');
                seen.add(h.trigger);
                const m = /^(hotspot|decision):(.+)$/.exec(h.trigger);
                assert.ok(m, where + ': the trigger is hotspot:<id> or decision:<id>');
                if (m[1] === 'hotspot') {
                    assert.ok(hotspots.has(m[2]), where + ': no such hotspot at the station');
                } else {
                    assert.ok(decisions.has(m[2]), where + ': no such decision point');
                    assert.equal(decisions.get(m[2]), loc.id, where + ': the decision belongs to the station');
                }
                checkLine(h.text, where);
                counted.hints++;
                // The lookup the runtime uses finds it.
                assert.deepEqual(JSON.parse(JSON.stringify(GL.hint(id, loc.id, h.trigger).text)), JSON.parse(JSON.stringify(h.text)));
            }
        }
    }
});

test('each station has a prompt for all four roles and a team invitation', () => {
    for (const [id, s] of scenarios) {
        for (const loc of s.locations) {
            for (const role of ROLES) {
                const p = GL.rolePrompt(id, loc.id, role);
                checkLine(p, `${id}/${loc.id}/role:${role}`);
                counted.roles++;
            }
            const others = ROLES.map((r) => GL.rolePrompt(id, loc.id, r).en);
            assert.equal(new Set(others).size, 4, `${id}/${loc.id}: four different role prompts`);
            checkLine(GL.SCENARIOS[id].locations[loc.id].team, `${id}/${loc.id}/team`);
            counted.team++;
        }
    }
});

test('the scenario\'s own character speaks, with four mood levels of two lines or more', () => {
    for (const [id, s] of scenarios) {
        const chars = new Set((s.characters || []).map((c) => c.id));
        for (const loc of s.locations) {
            const speaker = GL.speakerFor(id, loc.id);
            assert.ok(chars.has(speaker), `${id}/${loc.id}: speaker ${speaker} is one of the scenario's characters`);
        }
        assert.ok(chars.has(GL.SCENARIOS[id].speaker), id + ': the mood speaker is a scenario character');
        for (const level of LEVELS) {
            const lines = GL.moodLines(id, level);
            assert.ok(lines.length >= 2, `${id}/${level}: ${lines.length} lines`);
            lines.forEach((l, i) => { checkLine(l, `${id}/mood:${level}/${i}`); counted.mood++; });
            assert.equal(new Set(lines.map((l) => l.en)).size, lines.length, `${id}/${level}: no repeated line`);
        }
    }
});

test('a mentor speaks wherever the scenario has one', () => {
    for (const [id, s] of scenarios) {
        const mentor = (s.characters || []).find((c) => c.type === 'mentor');
        if (mentor) assert.equal(GL.SCENARIOS[id].speaker, mentor.id, id);
    }
});

test('a hint never names another role\'s exclusive hotspot', () => {
    // A student sees a hint for a clue they opened or for a decision every
    // role sees; it must not hand them a clue only another role holds. The
    // check: no hint mentions the label of a hotspot that the hint's own
    // trigger does not share its role set with.
    for (const [id, s] of scenarios) {
        for (const loc of s.locations) {
            const hs = (loc.content && loc.content.hotspots) || [];
            for (const h of GL.SCENARIOS[id].locations[loc.id].hints) {
                const own = h.trigger.startsWith('hotspot:') ? hs.find((x) => 'hotspot:' + x.id === h.trigger) : null;
                const viewers = new Set(own ? (own.roleVisibility || ROLES) : ROLES);
                for (const other of hs) {
                    const label = other.label && other.label.en;
                    if (!label || (other.roleVisibility || ROLES).length === 4) continue;
                    const hidden = [...viewers].some((r) => !(other.roleVisibility || []).includes(r));
                    if (hidden) assert.ok(!h.text.en.includes(label), `${id}/${h.trigger} quotes "${label}"`);
                }
            }
        }
    }
});

test('the generic set covers a teacher-made scenario and names no character', () => {
    const custom = 'custom-abc123';
    assert.equal(GL.isBuiltIn(custom), false);
    assert.equal(GL.speakerFor(custom, 'loc1'), null, 'the page titles the bubble itself');
    const seen = new Set();
    const h1 = GL.hint(custom, 'loc1', 'hotspot:anything', (k) => seen.has(k));
    assert.ok(h1 && h1.generic);
    seen.add(h1.key);
    const h2 = GL.hint(custom, 'loc1', 'hotspot:another', (k) => seen.has(k));
    assert.ok(h2 && h2.generic && h2.key !== h1.key, 'the generic hotspot lines run in order');
    seen.add(h2.key);
    assert.equal(GL.hint(custom, 'loc1', 'hotspot:third', (k) => seen.has(k)), null, 'then stop');
    assert.ok(GL.hint(custom, 'loc1', 'decision:dp1'), 'a decision has its own generic line');
    assert.equal(GL.hint(custom, 'loc1', 'unknown:x'), null);

    const names = [];
    for (const s of scenarios.values()) for (const c of s.characters || []) names.push(...String(c.name).split(/\s+/));
    const proper = names.filter((n) => /^[A-Z][a-z]{2,}$/.test(n) && !['Chef', 'Clerk', 'Inspector'].includes(n));
    const all = [];
    const G = GL.GENERIC;
    for (const k of Object.keys(G.hints)) all.push(...G.hints[k]);
    for (const r of ROLES) all.push(G.roles[r]);
    all.push(G.team);
    for (const level of LEVELS) {
        assert.ok(G.mood[level].length >= 2, 'generic ' + level);
        all.push(...G.mood[level]);
    }
    assert.ok(G.hints.hotspot.length >= 2 && G.hints.decision.length >= 1);
    all.forEach((l, i) => {
        checkLine(l, 'generic/' + i);
        for (const n of proper) assert.ok(!new RegExp('\\b' + n + '\\b').test(l.en), `generic line names ${n}: ${l.en}`);
    });
    for (const role of ROLES) assert.equal(GL.rolePrompt(custom, 'loc1', role), G.roles[role]);
    assert.equal(GL.teamPrompt(custom, 'loc1'), G.team);
    assert.equal(GL.moodLines(custom, 'worried'), G.mood.worried);
    checkLine(GL.GUIDE_TITLE, 'the generic title');
});

test('lines authored (reported for the record)', () => {
    // 13 scenarios x 2 stations: 26 stations, plus the library's extensions.
    const stations = [...scenarios.values()].reduce((n, s) => n + s.locations.length, 0);
    assert.ok(stations >= 26, 'stations ' + stations);
    assert.ok(counted.hints >= stations * 2, 'hints ' + counted.hints);
    assert.equal(counted.roles, stations * 4);
    assert.equal(counted.team, stations);
    assert.ok(counted.mood >= scenarios.size * 8, 'mood ' + counted.mood);
    console.log('guide lines authored: ' + JSON.stringify(counted));
});

// Fails against the unmodified tree: 1 of 1.
test('the hotel review guide asks the Critic and the Recorder only for what their cards hold', () => {
    const [desk, meeting] = scenarios.get('tourism-x1').locations;
    const critic = GL.rolePrompt('tourism-x1', desk.id, 'critic');
    const recorder = GL.rolePrompt('tourism-x1', meeting.id, 'recorder');
    // The Critic's card: Room 350's €46 dinner, so the hotel refunds it. It
    // gives no reason against moving the charge.
    assert.match(critic.en, /€46/);
    assert.match(critic.el, /€46/);
    assert.doesNotMatch(critic.en + critic.el, /another bill|άλλο λογαριασμό/);
    // The Recorder's card: booked two weeks ahead, no cover planned. It names
    // nobody.
    assert.match(recorder.en, /how early/);
    assert.match(recorder.el, /πόσο νωρίτερα/);
    assert.doesNotMatch(recorder.en + recorder.el, /\bwho\b|ποιος/);
});
