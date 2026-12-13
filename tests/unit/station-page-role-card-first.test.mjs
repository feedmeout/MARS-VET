/**
 * The station page: the student's own role card first, the training guide once, the
 * shared brief unfolded, and the AR View's share line in the scenario guide's name.
 *
 *   - The role card, the one with the student's piece, their job and the only button to press, sits at the top of the station's
 *     main column (#bv3-main in index.html, right after the station line), in every class and for each of the four research arms.
 *     _placeRoleCard keeps it there and puts it back if anything moved it, so an arm arriving later moves nothing (cases 1 and 2).
 *   - The training guide ("Training mission - how the session works") is in full at the first station and one folded line after it.
 *   - Nothing on the shared brief folds, in any class, on a phone or a wide screen: the pieces are short and the page is the brief
 *     (case 4).
 *   - Each piece is worded for the whole team when the class has no research arm (js/briefing-v3.js teamBrief); the study's shared
 *     arm keeps its own words (case 5). A piece never reads "Your torn piece of the calibration report reads: ... Share this with
 *     your team." under another role's heading.
 *   - In every class the AR View's share line is presented by the scenario's own guide (_presentAsGuide; Inspector Pixel in
 *     training), not by a fixed HVAC character, so a share is never attributed to someone nobody has met. It changes who presents a
 *     share, not what is shared (cases 3, 6 and 7).
 *
 * Layout and wording only: no information an arm gives and nothing recorded changes. Executed for real where it can be: the App
 * methods and the dialogue system's guide header run in node:vm with small DOM stubs, against the real scenario catalogue and
 * js/guide-lines.js. Checked by mutation: _placeRoleCard putting the card after the station's side column fails case 1; putting
 * it last in a class with an arm fails cases 1 and 2; a teamBrief that folds its jobs on a phone fails case 4; the team wording
 * applied in the study arm too, or dropped without an arm, fails case 5.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const APP = appSource();
const DS = read('ar-app/js/dialogue-system.js');
const CSS = read('ar-app/briefing-v3.css');
const INDEX = read('ar-app/index.html');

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
function dom({ v3 = true } = {}) {
    const byId = new Map();
    const node = (tag, id) => {
        const n = {
            tagName: tag.toUpperCase(), id: id || '', children: [], parentNode: null, innerHTML: '', className: '',
            classes: new Set(),
            get firstChild() { return this.children[0] || null; },
            get firstElementChild() { return this.children[0] || null; },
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
            contains(c) { for (let x = c; x; x = x.parentNode) if (x === this) return true; return false; },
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
    const screen = node('div', 'ar-screen');
    const header = screen.appendChild(node('div', 'ar-header'));
    const content = screen.appendChild(node('div', 'ar-content'));
    content.appendChild(node('section', 'scenario-panel'));
    let main = null;
    let side = null;
    let actions;
    if (v3) {
        // The station page as index.html has it now: the station line, the
        // main column holding the card, the side column.
        main = content.appendChild(node('div', 'bv3-main'));
        actions = main.appendChild(node('div', 'role-actions'));
        side = content.appendChild(node('div'));
        for (const id of ['scene-doorway', 'scene-illustration-host', 'rashomon-timeline-panel', 'vocab-panel', 'key-info-panel', 'info-overlay']) {
            side.appendChild(node('div', id));
        }
    } else {
        // A page without the column (an older cached index.html): the card
        // after the station's content.
        content.appendChild(node('div', 'key-info-panel'));
        actions = screen.appendChild(node('div', 'role-actions'));
    }
    screen.appendChild(node('div', 'location-dots'));
    return { document, screen, header, content, main, side, actions, node };
}

function stationApp(arm, opts) {
    const d = dom(opts);
    const ctx = { console, Math, JSON, String, Array, Object, document: d.document };
    ctx.window = ctx;
    ctx.i18nT = (k, f) => f;
    ctx.ConditionSystem = { getCondition: () => arm, isPracticeScenario: () => true };
    ctx.TeamManager = { getTeamById: () => ({}) };
    withMV(vm.createContext(ctx));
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
const ARMS = [null, 'AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'];

// ── 1. The card first ───────────────────────────────────────────────────────

test('every class: the card comes first, after the station line and the guide that points to it', () => {
    // Was "the demo and a class without an arm: the card comes first, after
    // the guide that points to it". Every class now: the card heads the main
    // column, right after the station line (and the training guide on Week 0).
    for (const arm of ARMS) {
        const s = stationApp(arm);
        s.app._renderTrainingGuide(PRACTICE);
        s.app._placeRoleCard();
        assert.deepEqual(ids(s.content), ['training-guide', 'scenario-panel', 'bv3-main', ''], String(arm));
        assert.equal(s.main.firstElementChild, s.actions, String(arm) + ': the card heads the main column');
        assert.ok(s.actions.classList.contains('role-actions--first'));
        // Whatever moved it (an old repaint, a script), it goes back.
        s.screen.appendChild(s.actions);
        s.app._placeRoleCard();
        assert.equal(s.main.firstElementChild, s.actions, String(arm) + ': put back first');
    }
    // A page without the main column: right after the station line.
    const t = stationApp(null, { v3: false });
    t.app._placeRoleCard();
    assert.deepEqual(ids(t.content).slice(0, 2), ['scenario-panel', 'role-actions']);
    // index.html holds it there from the start.
    assert.match(INDEX, /<div id="bv3-main" class="bv3-main">\s*(<!--[\s\S]*?-->\s*)*<div id="role-actions" class="role-actions role-actions--first">/);
    assert.ok(INDEX.indexOf('id="scenario-panel"') < INDEX.indexOf('id="bv3-main"'), 'after the station line');
    assert.ok(INDEX.indexOf('id="bv3-main"') < INDEX.indexOf('id="scene-doorway"'), 'before the scene, the team block and the words');
});

test('a class with a research arm gets the same page now: the card first, and a late arm moves nothing', () => {
    // Was "a class with a research arm keeps its page: the card after the
    // station’s content". Overturned on purpose (BRIEF-V3): a class with an
    // arm gets the same page, the card first.
    for (const arm of ARMS.slice(1)) {
        const s = stationApp(arm);
        s.app._renderTrainingGuide(PRACTICE);
        s.app._placeRoleCard();
        assert.equal(s.main.firstElementChild, s.actions, arm + ': the card first, as in every class');
        assert.ok(!ids(s.screen).includes('role-actions'), arm + ': not after the content');
    }
    // An arm arriving after a first paint without one moves nothing.
    const t = stationApp(null);
    t.app._placeRoleCard();
    t.app._hasResearchArm = () => true;
    t.app._placeRoleCard();
    assert.equal(t.main.firstElementChild, t.actions);
    assert.ok(t.actions.classList.contains('role-actions--first'));
    // Wired after the card is drawn, on every arrival and repaint.
    const render = methodSource(APP, 'renderCurrentLocation');
    assert.match(render, /this\.showRoleActions\(\);\s*\n(\s*\/\/[^\n]*\n)*\s*if \(typeof this\._placeRoleCard === 'function'\) this\._placeRoleCard\(\);/);
    assert.ok(!/_hasResearchArm/.test(methodSource(APP, '_placeRoleCard').replace(/\/\*[\s\S]*?\*\//g, '')),
        'the placement no longer asks for the arm');
    assert.match(CSS, /#ar-screen \.bv3-main \.role-actions,\s*#ar-screen #ar-content \.role-actions \{\s*max-width: none;\s*margin: 0;\s*\}/);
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
    withMV(vm.createContext(ctx));
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) vm.runInContext(read('ar-app/' + f), ctx);
    return ctx.SCENARIOS_DATA || ctx.window.SCENARIOS_DATA;
}
const TRAINING = catalogue()['hvac-refrigeration'].scenarios.find((s) => s.id === 'week0-ministry-01');

/** The real shared brief (js/briefing-v3.js teamBrief) for an app of the real class. */
function briefRenderer({ arm, phone, lang = 'en' }) {
    const ctx = { console: { log() {}, warn() {}, error() {} }, document: { addEventListener() {}, getElementById: () => null } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.matchMedia = (q) => ({ matches: !!phone && /max-width/.test(q) });
    withMV(vm.createContext(ctx));
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) vm.runInContext(read('ar-app/' + f), ctx);
    // The class, with its static _teamWordedPiece, as teamBrief reaches it.
    vm.runInContext('globalThis.MARSVETApp = class { static ' + methodSource(APP, '_teamWordedPiece') + ' };', ctx);
    const app = vm.runInContext('new MARSVETApp()', ctx);
    Object.assign(app, {
        currentLanguage: lang, currentRole: 'navigator', currentLocationIndex: 0, currentScenario: TRAINING,
        _getEffectiveRoles: () => ['navigator'], _hasResearchArm: () => !!arm,
    });
    return { renderSymmetricConditionContent: (loc) => ctx.MarsBriefingV3.teamBrief(app, loc) };
}

test('the shared brief folds nothing, on a phone or a wide screen, with or without an arm', () => {
    // Was "on a phone, without an arm, "All perspectives" and "Team tasks"
    // fold; a study class keeps them in view". Nothing folds now, in any
    // class, on any screen: every piece and every job is in view. The
    // licensing counter, as the calibration office gives no role a job since
    // the station texts carry no job for it.
    const loc = TRAINING.locations[1];
    for (const arm of [null, 'AR_SYMMETRIC']) {
        for (const phone of [true, false]) {
            const html = briefRenderer({ arm, phone }).renderSymmetricConditionContent(loc);
            assert.ok(!/<details|<summary|\shidden[\s>=]/.test(html), `${arm} ${phone ? 'phone' : 'wide'}: nothing folded or hidden`);
            assert.equal((html.match(/class="bv3-brief-piece/g) || []).length, 4, 'all four pieces in view');
            assert.equal((html.match(/<li class="(is-mine)?" style="--ink/g) || []).length, 4, 'and every job');
            assert.match(html, /<h3 class="bv3-h bv3-brief-jobs-h">Everyone’s job<\/h3>/);
        }
    }
    const wide = briefRenderer({ arm: null, phone: false }).renderSymmetricConditionContent(loc);
    assert.equal(briefRenderer({ arm: null, phone: true }).renderSymmetricConditionContent(loc), wide, 'the phone gets the same page');
});

test('without an arm, each piece is worded for the whole team; the study arm keeps its words', () => {
    const loc = TRAINING.locations[0];
    for (const lang of ['en', 'el']) {
        const html = briefRenderer({ arm: null, phone: true, lang }).renderSymmetricConditionContent(loc);
        assert.ok(!/Your torn piece|Share this with your team|Μοιραστείτε το με την ομάδα σας|αναφοράς σας γράφει/.test(html), lang);
        assert.match(html, lang === 'en' ? /The torn piece of the calibration report reads:/ : /Το κομμάτι της αναφοράς γράφει:/);
        assert.match(html, lang === 'en' ? /My record shows Inspector Pixel loading the report\./
            : /Το αρχείο μου δείχνει τον Επιθεωρητή Pixel να φορτώνει την αναφορά\./, 'the piece itself is there');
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
    withMV(vm.createContext(ctx));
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

// From 768 px wide (a tablet or a computer) the words go under the role card,
// never the team block: the columns balance and the page still reads in the
// order read, see, tell. On a phone and on the shared brief the words keep
// index.html's place. The browser test (e2e/station-page.spec.mjs, "on a
// tablet or a computer") pins the layout itself.
test('the words, not the team block, go under the role card from 768 px wide; a phone and the shared brief keep their place', () => {
    const BV3 = read('ar-app/js/briefing-v3.js');
    assert.match(BV3, /var WIDE = '\(min-width: 768px\)';/, 'the same width as the two columns in briefing-v3.css');
    assert.match(CSS, /@media \(min-width: 768px\) \{\s*#ar-screen \.ar-header,\s*#ar-screen \.ar-content \{/);
    assert.match(BV3, /if \(wide && !brief\) \{\s*if \(words\.parentNode !== main\) main\.appendChild\(words\);\s*\} else if \(words\.parentNode !== side\) \{\s*side\.insertBefore\(words, childOf\(side, 'ar-navigation'\)\);/);
    assert.match(BV3, /var words = document\.getElementById\('vocab-panel'\);/, 'the words block itself');
    assert.doesNotMatch(BV3, /appendChild\(host\)|main\.appendChild\(strip\)/, 'the team block never moves under the card');
    // After every paint of the card or the brief, and when the window crosses 768 px.
    assert.match(BV3, /host\.hidden = false;\s*placeWords\(\);\s*\}/, 'renderStrip ends with it');
    assert.match(BV3, /function clearStrip\(\) \{[^}]*\}\s*placeWords\(\);\s*\}/, 'clearStrip ends with it');
    assert.match(BV3, /wideQuery\.addEventListener\('change', placeWords\)/);
    // index.html keeps the words in the side column, after the team block and before the way on (a phone's order).
    const side = INDEX.slice(INDEX.indexOf('<div class="bv3-side">'));
    assert.ok(side.indexOf('id="rashomon-timeline-panel"') < side.indexOf('id="vocab-panel"'));
    assert.ok(side.indexOf('id="vocab-panel"') < side.indexOf('class="ar-navigation"'));
});
