/**
 * The reading-load cut (owner's test of 7 Dec 2026, seam READING-LOAD).
 *
 * The owner walked one station on a phone and read close to 900 words before
 * the scene, and 1,500 with every panel opened: a team text wall on the
 * writing page, character bios, three-line notes on the Decide card, a
 * character's box over a clue's card over the scene, and supports that ran as
 * long lists. AR, the story and the team were meant to split the load and
 * make students talk; the station read as a book with a touchpad.
 *
 * What this suite pins, against the real files:
 *   1. No script the app ships uses a regular expression look-behind: Safari
 *      before 16.4 rejects one at parse time and drops the whole file, so an
 *      older iPhone would lose the station page.
 *   2. The characters' own lines: English and Greek, at most 15 words each,
 *      no role marker; a character's `stations` name stations of its own
 *      scenario; and no station of a scenario with characters is left with
 *      none to show.
 *   3. The said line of the open demo (one line per told teammate): every
 *      role of every station of the catalogue says something, in English and
 *      in Greek, in at most 30 words or in one whole sentence (a line is
 *      never cut inside a sentence; today's long key details are one long
 *      sentence until the shorter station texts land).
 *   4. The role card prints a scene once: where the role's piece already
 *      holds the scene word for word, the scene's own line is not drawn.
 *   5. Each writing support's chips wrap onto as many rows as they need,
 *      every chip in view (owner's test of 7 Dec 2026, second round: they
 *      were one sideways row each, and a student would have had to think of
 *      scrolling right); Full and Minimal are chosen by the same switch as
 *      before.
 *   6. The Decide card's cue is one line, its suggestions are badges on the
 *      options, and no card offers the no-Recorder link (the Recorder's
 *      seat passes by itself, js/recorder-seat.js).
 *   7. Every station_content_delivered row of the new pages carries
 *      reading 'cut1' ('cut2' since the second round the same day, seam
 *      SAID-ONCE, 'cut3' since the third, of 8 Dec 2026, seam
 *      GENERIC-JOBS-GONE, and 'cut4' since the fourth, seam ONE-LAYER; each
 *      keeps all of this cut), and the AR view logs character_line_opened.
 *
 * Fails against the unmodified tree: cases 2 to 7 (7 of 8). Case 1 passed
 * there too: the look-behind came with the first draft of the said line and
 * left before review; the case keeps it out of every shipped file.
 *
 * Checked by mutation (7 Dec 2026, scratch copy): the "You" badge dropped
 * fails case 6; the tracker passing no `reading` fails case 7; the said line
 * drawn without esc() fails timeline-key-detail-escaped.test.mjs case 4b.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const AR = resolve(repo, 'ar-app');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const APP = read('ar-app/app.js');
const SV = read('ar-app/scene-viewer.html');
const DS = read('ar-app/js/decision-system.js');
const LA = read('ar-app/analytics/la-module.js');
const CSS = read('ar-app/app-styles.css');

const words = (t) => String(t || '').split(/\s+/).filter(Boolean).length;

/** The catalogue as the pages load it, each scenario once. */
function catalogue() {
    const ctx = { console: { log() {}, warn() {}, error() {} } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) vm.runInContext(read('ar-app/' + f), ctx);
    const seen = new Set();
    const out = [];
    for (const bucket of Object.values(ctx.window.SCENARIOS_DATA)) {
        for (const s of bucket.scenarios || []) {
            if (seen.has(s.id)) continue;
            seen.add(s.id);
            out.push(s);
        }
    }
    return out;
}
const SCENARIOS = catalogue();

/** role-marker.js, brief-model.js and briefing-v3.js in one realm. */
function v3() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, document: { addEventListener() {}, getElementById: () => null } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    return ctx;
}

/** A class method of a source file, from its signature to its closing brace. */
function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found');
    return src.slice(at, src.indexOf('\n    }\n', at) + 6);
}

// ── 1. no look-behind ───────────────────────────────────────────────────────

function shipped(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
            if (name === 'vendor' || name === 'node_modules' || name === 'assets' || name === 'images' || name === 'icons') continue;
            shipped(p, out);
        } else if (/\.(js|html)$/.test(name)) out.push(p);
    }
    return out;
}

test('1. no shipped script uses a regular expression look-behind (Safari before 16.4 drops the file)', () => {
    const files = shipped(AR);
    assert.ok(files.length > 40, 'the walk found the app: ' + files.length + ' files');
    const bad = [];
    for (const f of files) {
        const src = readFileSync(f, 'utf8');
        // Regex literals and RegExp strings alike: (?<= and (?<! never parse
        // there. A named group, (?<name>, is a different, older feature.
        if (/\(\?<[=!]/.test(src)) bad.push(relative(repo, f));
    }
    assert.deepEqual(bad, [], 'look-behind in: ' + bad.join(', '));
});

// ── 2. the characters' own lines ────────────────────────────────────────────

test('2. every character line is short, in English and Greek, and every station keeps a character', () => {
    let lines = 0;
    for (const s of SCENARIOS) {
        const chars = s.characters || [];
        const ids = new Set((s.locations || []).map((l) => l.id));
        for (const c of chars) {
            if (c.line) {
                lines++;
                for (const lang of ['en', 'el']) {
                    const t = String((c.line && c.line[lang]) || '').trim();
                    assert.ok(t, `${s.id} ${c.id}: no ${lang} line`);
                    assert.ok(words(t) <= 15, `${s.id} ${c.id} (${lang}) runs to ${words(t)} words: ${t}`);
                    assert.doesNotMatch(t, /ONLY:|ΜΟΝΟ/, `${s.id} ${c.id}: a role marker in the line`);
                }
            }
            if (c.stations != null) {
                assert.ok(Array.isArray(c.stations) && c.stations.length, `${s.id} ${c.id}: stations is an empty list`);
                for (const id of c.stations) assert.ok(ids.has(id), `${s.id} ${c.id}: no station ${id}`);
            }
        }
        if (!chars.length) continue;
        // The AR view's Characters list keeps a character whose stations name
        // this one or who has none (scene-viewer.html showAgents).
        for (const loc of s.locations || []) {
            const shown = chars.filter((c) => !(Array.isArray(c.stations) && c.stations.length && c.stations.indexOf(loc.id) === -1));
            assert.ok(shown.length, `${s.id} ${loc.id}: no character left to show`);
        }
    }
    assert.ok(lines >= 50, 'the catalogue carries the lines: ' + lines);
});

test('2b. the AR view says the line, filters by station and shows no bio on the list', () => {
    assert.match(SV, /var said = localized\(char\.line\) \|\| localized\(char\.keyInfo\) \|\| localized\(char\.description\);/);
    assert.match(SV, /c\.stations\.indexOf\(here\.id\) === -1/);
    const from = SV.indexOf("var list = document.getElementById('agents-list');");
    const list = SV.slice(from, SV.indexOf('presentScenarioCharacterGreeting(char);', from));
    assert.ok(list.length > 500, 'the Characters list was found');
    assert.doesNotMatch(list, /char\.description|desc\.substring/, 'no bio on the list');
    assert.doesNotMatch(list, /tapToTalk/, 'no "tap to talk" line');
});

// ── 3. the open demo's said line ────────────────────────────────────────────

test('3. every role of every station says one line: at most 30 words, or one whole sentence', () => {
    const ctx = v3();
    const BM = ctx.MARSVET_BriefModel;
    const said = ctx.MarsBriefingV3.saidLine;
    // The module's own sentence ends: . ! ? (a closing quote or bracket may
    // follow) before a space, or a blank line.
    const sentences = (t) => String(t).replace(/\n\s*\n/g, '\u0000').replace(/([.!?]["'\u201D\u2019\u00BB)]?)\s+/g, '$1\u0000').split('\u0000').filter((x) => x.trim());
    let n = 0, long = 0;
    for (const s of SCENARIOS) {
        for (const loc of s.locations || []) {
            for (const role of BM.ROLES) {
                for (const lang of ['en', 'el']) {
                    const m = BM.forRole(loc, role, lang);
                    if (BM.isEmpty(m) || !(m.clueLines.length || m.keyDetail)) continue;
                    const line = said(m);
                    const where = `${s.id} ${loc.id} ${role} (${lang})`;
                    assert.ok(line, where + ': says nothing');
                    if (words(line) > 30) {
                        long++;
                        assert.equal(sentences(line).length, 1, where + ': a long line is one sentence, never two');
                        const src = String(m.keyDetail || m.clueLines[0]).replace(/\s+/g, ' ');
                        assert.ok(src.includes(line) || src.includes(line.slice(0, 40)), where + ': the sentence is the source\'s own');
                    }
                    assert.ok(!/^["\u201C\u00AB][^"\u201C\u201D\u00AB\u00BB]*["\u201D\u00BB]$/.test(line), where + ': a line quoted whole is shown without its marks');
                    n++;
                }
            }
        }
    }
    assert.ok(n >= 200, 'the walk said ' + n + ' lines');
    // 7 Dec 2026: 96 of the 240 lines are one long sentence. The shorter
    // station texts bring the count down; it never goes up.
    assert.ok(long <= 110, long + ' of ' + n + ' lines run past 30 words');
});

// ── 4. the scene, once ──────────────────────────────────────────────────────

test('4. the role card prints a scene the piece already holds once, and a scene of its own as before', () => {
    const ctx = v3();
    const s = SCENARIOS.find((x) => x.id === 'tourism-01');
    const loc = s.locations[0];
    const card = (location) => ctx.MarsBriefingV3.roleCard({
        currentLanguage: 'en', currentRole: 'navigator', currentLocationIndex: 0, currentScenario: { id: 'tourism-01' },
        _getEffectiveRoles: () => ['navigator'], _isGuestSolo: () => false,
    }, location);
    const count = (html, needle) => html.split(needle).length - 1;
    const html = card(loc);
    assert.equal(count(html, 'full sea view, check-in after 23:00'), 1, 'the scene the piece repeats is printed once');
    // A scene that says something the piece does not is still printed.
    const own = JSON.parse(JSON.stringify(loc));
    const np = (own.content || own).narrativePerspectives.navigator;
    np.scene = { en: 'A queue of six guests waits behind him.', el: 'Έξι πελάτες περιμένουν πίσω του.' };
    assert.equal(count(card(own), 'A queue of six guests waits behind him.'), 1);
});

// ── 5. the supports ─────────────────────────────────────────────────────────

test('5. each writing support wraps its chips, every chip in view', () => {
    const row = CSS.match(/\.ws-chips\s*\{[^}]*\}/);
    assert.ok(row, 'the chip row has a rule');
    assert.match(row[0], /flex-wrap:\s*wrap/);
    assert.doesNotMatch(row[0], /overflow-x|nowrap/, 'no sideways row to scroll');
    const chip = CSS.match(/\.ws-chip\s*\{[^}]*\}/);
    assert.ok(chip && /white-space:\s*normal/.test(chip[0]) && /max-width:\s*100%/.test(chip[0]),
        'a chip longer than the column wraps inside it');
});

// ── 6. the Decide card ──────────────────────────────────────────────────────

test('6. the Decide cue is one line, the suggestions are badges, and nothing offers a link', () => {
    const gate = method(DS, '_renderGateNote(canSubmit) {');
    assert.match(gate, /'Suggest an answer\. The \{role\} sends it\.'/);
    assert.match(gate, /'Πρότεινε μια απάντηση\. Τη στέλνει ο \{role\}\.'/);
    // No "No Recorder in your team?" link, in the demo or in a class: the
    // Recorder's seat passes by itself (js/recorder-seat.js).
    assert.doesNotMatch(gate, /decision-gate-unlock|createElement\('button'\)/);
    assert.doesNotMatch(DS, /'decision\.teamSuggestions'|'decision\.suggestionSent'/, 'the old lines are gone');
    // Run the badges on a fake options list: two teammates and this device.
    const created = [];
    const el = (cls) => {
        const node = { className: cls, children: [], _text: '', dataset: {},
            // As the DOM does: setting the text drops the children.
            get textContent() { return this._text; }, set textContent(v) { this.children = []; this._text = v; },
            appendChild(c) { this.children.push(c); return c; }, remove() { this.removed = true; },
            querySelector(sel) { return this.children.find((c) => '.' + c.className === sel) || null; } };
        created.push(node);
        return node;
    };
    const opts = ['A', 'B', 'C'].map((id) => { const b = el('decision-option'); b.dataset.optionId = id; return b; });
    const doc = { getElementById: () => null, createElement: () => el(''), head: { appendChild() {} } };
    const fn = new Function('document', 'window', 'return {' + method(DS, '_renderSuggestionBadges() {') + '};');
    const ds = Object.assign(fn(doc, {}), {
        optionsElement: { querySelectorAll: () => opts },
        _remoteSuggestions: { navigator: 'B', critic: 'B', recorder: 'A' },
        currentRole: 'recorder',
        _suggestionSelection: null, answerSelected: false,
        _roleLabel: (r) => r[0].toUpperCase() + r.slice(1),
        _t: (k, en) => en,
        _injectGateStyles() {},
    });
    ds._renderSuggestionBadges();
    const badges = (b) => { const h = b.children.find((c) => c.className === 'decision-badges'); return h ? h.children.map((c) => c.textContent) : []; };
    assert.deepEqual(badges(opts[0]), [], 'the Recorder\'s own pick is not a teammate badge');
    assert.deepEqual(badges(opts[1]), ['Navigator', 'Critic']);
    assert.deepEqual(badges(opts[2]), []);
    ds.currentRole = 'critic';
    ds._remoteSuggestions = { navigator: 'B' };
    ds._suggestionSelection = 'C';
    ds._renderSuggestionBadges();
    assert.deepEqual(badges(opts[1]), ['Navigator']);
    assert.deepEqual(badges(opts[2]), ['You'], 'this device\'s pick reads You');
});

// ── 7. the research record ──────────────────────────────────────────────────

test('7. station rows carry the reading marker (cut4 since the fourth round), and a character line opened is logged', () => {
    // Since the texts were cut (seam PRESCENE-TEXT-V2) both sites also pass
    // the scenario's text version.
    assert.equal((APP.match(/\{ brief: 'v3', reading: 'cut4', text: this\._textVersion\(\) \}/g) || []).length, 2, 'both delivery sites');
    assert.match(LA, /\.\.\.\(page\.reading \? \{ reading: String\(page\.reading\) \} : \{\}\)/, 'the tracker passes it on');
    // The tracker keeps it: run trackStationContentDelivery.
    const logged = [];
    const fn = new Function('return {' + method(LA, 'trackStationContentDelivery(locationIndex, locationName, contentType, condition, role, page) {') + '};');
    const la = Object.assign(fn(), { isActive: true, logEvent: (type, data) => logged.push({ type, data }) });
    la.trackStationContentDelivery(0, 'Front desk', 'role-specific', 'AR_ASYMMETRIC', 'navigator', { brief: 'v3', reading: 'cut1' });
    assert.equal(logged[0].data.reading, 'cut1');
    assert.equal(logged[0].data.brief, 'v3');
    assert.match(SV, /LAx\.logEvent\('character_line_opened', \{/);
});
