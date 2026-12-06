/**
 * The station page: the student's own role card first, the training guide
 * once, the shared brief folded on a phone, and the AR View's share line in
 * the scenario guide's name (decisions 11, 16 and 27 of review/REPORT.md).
 *
 * What was wrong, as the user test of 2 Dec 2026 met it (marsvet-usertest/
 * FINDINGS.md B3; p3, a student on a phone in English, p4 in Greek, p6 a UX
 * expert, p1 a partner):
 *
 *   - About 330 words over three phone screens (the scene, "Your Scenario",
 *     "Key Information", the word list) came before the student's own card,
 *     the one with their piece, their job and the only button to press.
 *   - "Training mission — how the session works" stood again, in full, at the
 *     top of every station.
 *   - The shared brief (every role's information on one page, the training
 *     mission's view in every class) ran to 4,700-5,500 px on a phone, and
 *     told every reader "Your torn piece of the calibration report reads: …
 *     Share this with your team." under another role's heading.
 *   - In the AR View a teammate's share came from "Maria Papadopoulos,
 *     Senior HVAC Technician", HVAC Week 1's character, in every scenario,
 *     the training mission included, where nobody had met her.
 *
 * The fix. In the demo and in a class without a research arm the role card
 * moves to the top of the station's content, after the training guide that
 * points to it (_placeRoleCard); the guide is in full at the first station and
 * one folded line after it; on a phone "All perspectives" and "Team tasks"
 * fold and each piece is worded for the whole team (_teamWordedPiece). A
 * class with an arm keeps its page as it was, in the study's words
 * (decisions 11 and 27). In every class the AR View's share line is presented
 * by the scenario's own guide (_presentAsGuide; Inspector Pixel in training):
 * it changes who presents a share, not what is shared (decision 16). Layout and
 * wording only: no information an arm gives and nothing recorded changes.
 *
 * Executed for real where it can be: the App methods and the dialogue
 * system's guide header run in node:vm with small DOM stubs, against the
 * real scenario catalogue and js/guide-lines.js.
 *
 * Fails against the unmodified tree: 7 of 7.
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
const APP = read('ar-app/app.js');
const DS = read('ar-app/js/dialogue-system.js');
const CSS = read('ar-app/app-styles.css');

/**
 * A class method of `src` ("    name(…) {" or "    static name(…) {"), as
 * object-literal source: from its signature to the first closing brace at
 * the class's method indent (the source's formatting, as
 * symmetric-full-scenario.test.mjs reads it; nested template literals defeat
 * a brace counter).
 */
function methodSource(src, name) {
    let start = src.indexOf('\n    ' + name + '(');
    let skip = 5;
    if (start === -1) { start = src.indexOf('\n    static ' + name + '('); skip = 12; }
    assert.notEqual(start, -1, `${name} must exist`);
    const end = src.indexOf('\n    }\n', start);
    assert.notEqual(end, -1, `${name}: no closing brace`);
    return src.slice(start + skip, end + 6);
}

/** A small DOM: nodes with parents, children, ids and classes. */
function dom() {
    const byId = new Map();
    const node = (tag, id) => {
        const n = {
            tagName: tag.toUpperCase(), id: id || '', children: [], parentNode: null, innerHTML: '', className: '',
            classes: new Set(),
            get firstChild() { return this.children[0] || null; },
            get nextSibling() { const p = this.parentNode; return p ? (p.children[p.children.indexOf(this) + 1] || null) : null; },
            get previousElementSibling() { const p = this.parentNode; return p ? (p.children[p.children.indexOf(this) - 1] || null) : null; },
            get previousSibling() { return this.previousElementSibling; },
            insertBefore(c, ref) {
                if (c.parentNode) c.parentNode.children.splice(c.parentNode.children.indexOf(c), 1);
                const at = ref ? this.children.indexOf(ref) : -1;
                this.children.splice(at === -1 ? this.children.length : at, 0, c);
                c.parentNode = this;
                if (c.id) byId.set(c.id, c);
                return c;
            },
            appendChild(c) { return this.insertBefore(c, null); },
            remove() { if (this.parentNode) this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = null; byId.delete(this.id); },
            classList: null,
        };
        n.classList = { add: (c) => n.classes.add(c), remove: (c) => n.classes.delete(c), contains: (c) => n.classes.has(c) };
        if (id) byId.set(id, n);
        return n;
    };
    const document = {
        getElementById: (id) => { const n = byId.get(id); return n && (n.parentNode || id === 'ar-screen') ? n : null; },
        createElement: (tag) => node(tag),
    };
    // The station page as index.html has it: the content, then the card.
    const screen = node('div', 'ar-screen');
    const header = screen.appendChild(node('div', 'ar-header'));
    const content = screen.appendChild(node('div', 'ar-content'));
    content.appendChild(node('div', 'scene-illustration-host'));
    content.appendChild(node('div', 'scenario-panel'));
    content.appendChild(node('div', 'key-info-panel'));
    const actions = screen.appendChild(node('div', 'role-actions'));
    screen.appendChild(node('div', 'location-dots'));
    return { document, screen, header, content, actions, node };
}

function stationApp(arm) {
    const d = dom();
    const ctx = { console, Math, JSON, String, Array, Object, document: d.document };
    ctx.window = ctx;
    ctx.i18nT = (k, f) => f;
    ctx.ConditionSystem = { getCondition: () => arm, isPracticeScenario: () => true };
    ctx.TeamManager = { getTeamById: () => ({}) };
    vm.createContext(ctx);
    vm.runInContext('globalThis.app = {' + ['_placeRoleCard', '_renderTrainingGuide', '_hasResearchArm']
        .map((n) => methodSource(APP, n)).join(',\n') + '};', ctx);
    Object.assign(ctx.app, {
        teamId: 'T1', currentLocationIndex: 0, escapeHTML: (s) => String(s),
        _sharedInformation: () => true,
    });
    return { app: ctx.app, ...d };
}
const PRACTICE = { id: 'week0-ministry-01', practice: true };
const ids = (n) => n.children.map((c) => c.id);

// ── 1. The card first ───────────────────────────────────────────────────────

test('the demo and a class without an arm: the card comes first, after the guide that points to it', () => {
    const s = stationApp(null);
    s.app._renderTrainingGuide(PRACTICE);
    s.app._placeRoleCard();
    assert.deepEqual(ids(s.content), ['training-guide', 'role-actions', 'scene-illustration-host', 'scenario-panel', 'key-info-panel']);
    assert.ok(s.actions.classList.contains('role-actions--first'));
    // A scenario with no guide: the card is the first thing.
    const t = stationApp(null);
    t.app._placeRoleCard();
    assert.deepEqual(ids(t.content).slice(0, 2), ['role-actions', 'scene-illustration-host']);
});

test('a class with a research arm keeps its page: the card after the station’s content', () => {
    const s = stationApp('AR_ASYMMETRIC');
    s.app._renderTrainingGuide(PRACTICE);
    s.app._placeRoleCard();
    assert.deepEqual(ids(s.screen), ['ar-header', 'ar-content', 'role-actions', 'location-dots']);
    assert.ok(!ids(s.content).includes('role-actions'));
    // And it goes back there if an arm arrives after a first paint without one.
    const t = stationApp(null);
    t.app._placeRoleCard();
    t.app._hasResearchArm = () => true;
    t.app._placeRoleCard();
    assert.deepEqual(ids(t.screen), ['ar-header', 'ar-content', 'role-actions', 'location-dots']);
    assert.ok(!t.actions.classList.contains('role-actions--first'));
    // Wired after the card is drawn, on every arrival and repaint.
    const render = methodSource(APP, 'renderCurrentLocation');
    assert.match(render, /this\.showRoleActions\(\);\s*\n(\s*\/\/[^\n]*\n)*\s*if \(typeof this\._placeRoleCard === 'function'\) this\._placeRoleCard\(\);/);
    assert.match(CSS, /#ar-content > \.role-actions \{\s*margin: 0;\s*\}/);
});

// ── 2. The guide once ───────────────────────────────────────────────────────

test('the training guide: in full at the first station, one folded line after it; every station in a study class', () => {
    const s = stationApp(null);
    s.app._renderTrainingGuide(PRACTICE);
    const first = s.document.getElementById('training-guide');
    assert.equal(first.tagName, 'DIV');
    assert.match(first.innerHTML, /^<div class="training-guide-title">/);
    s.app.currentLocationIndex = 1;
    s.app._renderTrainingGuide(PRACTICE);
    const later = s.document.getElementById('training-guide');
    assert.equal(later.tagName, 'DETAILS');
    assert.equal(later.className, 'training-guide training-guide--folded');
    assert.match(later.innerHTML, /^<summary class="training-guide-title">[^]*Training mission — how the session works<\/summary><ol>/);
    assert.equal(s.content.children.filter((c) => c.id === 'training-guide').length, 1, 'one guide, not two');
    s.app.currentLocationIndex = 0;
    s.app._renderTrainingGuide(PRACTICE);
    assert.equal(s.document.getElementById('training-guide').tagName, 'DIV', 'back to the first station: in full again');

    const study = stationApp('AR_SYMMETRIC');
    study.app.currentLocationIndex = 1;
    study.app._renderTrainingGuide(PRACTICE);
    assert.equal(study.document.getElementById('training-guide').tagName, 'DIV', 'a study class: in full at every station');
});

// ── 3. The shared brief ─────────────────────────────────────────────────────

function catalogue() {
    const ctx = { window: {}, console };
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) vm.runInContext(read('ar-app/' + f), ctx);
    return ctx.SCENARIOS_DATA || ctx.window.SCENARIOS_DATA;
}
const TRAINING = catalogue()['hvac-refrigeration'].scenarios.find((s) => s.id === 'week0-ministry-01');

function briefRenderer({ arm, phone, lang = 'en' }) {
    const ctx = { Array, Object, String, Math, JSON, RegExp };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/role-marker.js'), ctx);
    vm.runInContext(read('ar-app/js/perspective-facets.js'), ctx);
    ctx.i18nT = (k, d) => d;
    ctx.matchMedia = (q) => ({ matches: phone && /max-width: 600px/.test(q) });
    vm.runInContext('globalThis.MARSVETApp = {' + methodSource(APP, '_teamWordedPiece') + '};', ctx);
    vm.runInContext('var app = {\n'
        + methodSource(APP, 'renderSymmetricConditionContent') + ',\n'
        + '  _escapeHtml(s) { return String(s == null ? "" : s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])); },\n'
        + '  formatRoleInstructions(t) { return this._escapeHtml(t); },\n'
        + '  getText(o) { if (typeof o === "string") return o; return o[this.currentLanguage] || o.en || ""; }\n'
        + '};', ctx);
    ctx.app.currentLanguage = lang;
    ctx.app._hasResearchArm = () => !!arm;
    return ctx.app;
}

test('on a phone, without an arm, "All perspectives" and "Team tasks" fold; a study class keeps them in view', () => {
    const loc = TRAINING.locations[0];
    const folded = briefRenderer({ arm: null, phone: true }).renderSymmetricConditionContent(loc);
    assert.match(folded, /<details class="symc-fold"><summary class="symc-kick symc-kick-persp">All Perspectives:<\/summary>/);
    assert.match(folded, /<details class="symc-fold"><summary class="symc-kick symc-kick-tasks">Team Tasks:<\/summary>/);
    assert.ok(!/<details class="symc-fold" open/.test(folded), 'folded, not open');
    // The pieces themselves stay in view: they are what the slip asks for.
    assert.ok(!/<details[^>]*>\s*<summary class="symc-kick">All Team Information/.test(folded));
    const wide = briefRenderer({ arm: null, phone: false }).renderSymmetricConditionContent(loc);
    assert.ok(!/<details/.test(wide), 'a wide screen keeps the page');
    const study = briefRenderer({ arm: 'AR_SYMMETRIC', phone: true }).renderSymmetricConditionContent(loc);
    assert.ok(!/<details/.test(study), 'the study’s shared arm keeps all of it in view');
    assert.match(study, /<div class="symc-kick symc-kick-persp">All Perspectives:<\/div>/);
});

test('without an arm, each piece is worded for the whole team; the study arm keeps its words', () => {
    const loc = TRAINING.locations[0];
    for (const lang of ['en', 'el']) {
        const html = briefRenderer({ arm: null, phone: true, lang }).renderSymmetricConditionContent(loc);
        assert.ok(!/Your torn piece|Share this with your team|Μοιραστείτε το με την ομάδα σας|αναφοράς σας γράφει/.test(html), lang);
        assert.match(html, lang === 'en' ? /The torn piece of the calibration report reads:/ : /Το κομμάτι της αναφοράς γράφει:/);
        assert.match(html, /09:00 — /, 'the piece itself is there');
        const study = briefRenderer({ arm: 'AR_SYMMETRIC', phone: true, lang }).renderSymmetricConditionContent(loc);
        assert.match(study, lang === 'en' ? /Your torn piece of the calibration report reads:/ : /Το κομμάτι της αναφοράς σας γράφει:/);
    }
    // Every other piece passes unchanged.
    const fn = new Function('return {' + methodSource(APP, '_teamWordedPiece') + '};')();
    for (const loc of TRAINING.locations) {
        for (const info of Object.values(loc.content.roleExclusiveInfo || {})) {
            if (/Your torn piece/.test(info.en)) continue;
            assert.equal(fn._teamWordedPiece(info.en), info.en.trim());
        }
    }
});

// ── 4. The AR View's share line ─────────────────────────────────────────────

function dialogue(withContext) {
    const els = { name: { textContent: 'Maria Papadopoulos' }, role: { textContent: 'Senior HVAC Technician' }, avatar: { textContent: '' } };
    const ctx = { console, Array, Object, String, JSON };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/guide-lines.js'), ctx);
    vm.runInContext('globalThis.ds = {' + ['_presentAsGuide', '_guideSpeaker', '_guidePaintHeader']
        .map((n) => methodSource(DS, n)).join(',\n') + '};', ctx);
    Object.assign(ctx.ds, {
        language: 'en', nameElement: els.name, roleElement: els.role, avatarElement: els.avatar,
        resolveAvatarGlyph: (a) => a || '?',
        getText(v) { return typeof v === 'string' ? v : (v && (v[this.language] || v.en)) || ''; },
        _guide: withContext ? { scenarioId: 'week0-ministry-01', locationId: TRAINING.locations[0].id, characters: TRAINING.characters } : null,
    });
    return { ds: ctx.ds, els };
}

test('the AR View’s share line comes from the scenario’s own guide: Inspector Pixel in training', () => {
    const { ds, els } = dialogue(true);
    ds._presentAsGuide();
    assert.equal(els.name.textContent, 'Inspector Pixel');
    assert.equal(els.role.textContent, 'Chief Certification Drone');
    ds.language = 'el';
    ds._presentAsGuide();
    assert.equal(els.name.textContent, 'Επιθεωρητής Pixel');
    // A page that never told the guide where the student is keeps its NPC.
    const bare = dialogue(false);
    bare.ds._presentAsGuide();
    assert.equal(bare.els.name.textContent, 'Maria Papadopoulos');
});

test('wired after the share line, with the same line and nothing more logged', () => {
    const at = DS.indexOf("document.addEventListener('perspective-shared'");
    const body = DS.slice(at, DS.indexOf('this.dialogueHistory.push', at));
    assert.match(body, /this\.showInstantMessage\(ackText\);\s*\n(\s*\/\/[^\n]*\n)*\s*this\._presentAsGuide\(\);/);
    assert.match(body, /DialogueSystem\.perspectiveAck\(role, timeframeText, this\.language\)/, 'the line is the same');
    assert.ok(!/_guideLog|LA\.logEvent/.test(methodSource(DS, '_presentAsGuide')), 'no new event');
});
