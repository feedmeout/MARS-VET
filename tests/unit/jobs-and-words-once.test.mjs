/**
 * A job that repeats the card, and a word list on three pages.
 *
 * The owner's third round (8 Dec 2026), on repetition: "Get rid of
 * repetitions" and "Why repeating the exact same thing twice?".
 *
 * 1. Twelve of the 30 stations (tourism-01 to tourism-06, both stations)
 *    gave every role the same three general job lines, word for word at
 *    every station: the Navigator "Guide the team through the sharing
 *    sequence", the Narrator "Read your role's information carefully", the
 *    Recorder "Document what each team member shares", the Critic "Listen
 *    carefully as your teammates share". They said what the role card
 *    already says (its "Tell your team" and the role's name), so those
 *    stations now give no role a job, and the card, the shared brief and the
 *    printed kit have no job there.
 * 2. Seventeen jobs elsewhere ended with a step that only said to tell the
 *    team ("Read your report piece aloud to the team", "Say your role's info
 *    out loud — the form needs it", "Talk your role's info through with the
 *    team", and their Greek): week0-ministry-01, both stations, all four
 *    roles; hvac-refrigeration-01, station 1, and hvac-refrigeration-x1, both
 *    stations, the Navigator, the Narrator and the Critic. Each kept its
 *    first two steps, in English and Greek, until the texts were cut to the
 *    owner's limits (9 Dec 2026, seam PRESCENE-TEXT-V2): since then a job is
 *    one short step or none, and the two extension scenarios keep one for
 *    every role.
 * 3. A station's word list was on three pages: the station page's Words
 *    list, Vocabulary under More in the AR view, and the writing page's word
 *    bank, where a tap adds the word to the report. The AR view's panel and
 *    its More row went; the other two stay. The dictionary popup still loads
 *    in the AR view (initVocabForScene, pinned by ar-surface-modules).
 * 4. The Week 0 guide's hint at the licensing counter's complaints bell told
 *    the student to tap a highlighted word to hear it. The AR view marks no
 *    words (counted in a browser: none at load, in Station Info or in a
 *    character's line), and with the panel gone nothing there opens a word,
 *    so the hint went; the station keeps its two other hints.
 *
 * The research record: seams GENERIC-JOBS-GONE (every arm; the paper arms'
 * kit too, so its boundary is the teacher's printing) and AR-VOCAB-GONE (the
 * AR arms), both dated in the AR arms by station_content_delivered's reading
 * "cut3".
 *
 * Fails against the unmodified tree: cases 1, 2, 3, 5, 6, 7 and 8 (7 of 8).
 * Case 4 passed there too: it holds the two places that stay. Case 7 needs
 * no change to the card, which already drew no job section for a role
 * without a job; it failed there because tourism-01 still had its lines.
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

const DATA = read('ar-app/scenarios-data.js');
const SPLIT = ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js'].map((f) => read('ar-app/' + f)).join('\n');
const SV = read('ar-app/scene-viewer.html');
const INDEX = read('ar-app/index.html');
const APP = read('ar-app/app.js');
const SEAMS = read('ar-app/analytics/export-seams.js');

/** Comments stripped, so a note that names what went is not taken for code. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');

/** A realm with the catalogue, the normaliser and the brief modules loaded. */
function realm() {
    const ctx = { console, globalThis: null };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.document = { addEventListener() {}, getElementById() { return null; } };
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js',
        'js/scenario-normalize.js', 'js/team-composition.js', 'js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    const byId = new Map();
    for (const sector of Object.keys(ctx.SCENARIOS_DATA)) {
        for (const s of ctx.SCENARIOS_DATA[sector].scenarios) {
            ctx.MARSVET_normalizeScenarioShape(s);
            if (!byId.has(s.id)) byId.set(s.id, s);
        }
    }
    return { M: ctx.MARSVET_BriefModel, V: ctx.MarsBriefingV3, byId };
}

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const GENERIC = [
    'Guide the team through the sharing sequence',
    'Ensure everyone shares their information',
    "Read your role's information carefully",
    'Document what each team member shares',
    'Listen carefully as your teammates share their information',
];
const TELL_STEPS = [
    'Read your report piece aloud to the team',
    "Say your role's info out loud — the form needs it",
    "Talk your role's info through with the team",
    'Διαβάστε δυνατά το κομμάτι της αναφοράς σας στην ομάδα',
    'Πείτε δυνατά την πληροφορία του ρόλου σας — τη χρειάζεται η αίτηση',
    'Συζητήστε τις πληροφορίες του ρόλου σας με την ομάδα',
];
const TOURISM = ['tourism-01', 'tourism-02', 'tourism-03', 'tourism-04', 'tourism-05', 'tourism-06'];

// ── 1. no general job lines ─────────────────────────────────────────────────

test('1. the twelve tourism stations give no role a job, and the general lines are nowhere', () => {
    const { M, byId } = realm();
    for (const id of TOURISM) {
        byId.get(id).locations.forEach((loc, i) => {
            for (const role of ROLES) {
                for (const lang of ['en', 'el']) {
                    assert.equal(M.forRole(loc, role, lang).job, '', `${id} #${i + 1} ${role} ${lang}`);
                }
            }
        });
    }
    for (const line of GENERIC) {
        assert.ok(!DATA.includes(line), 'scenarios-data.js still says: ' + line);
        assert.ok(!SPLIT.includes(line), 'a split file still says: ' + line);
    }
});

// ── 2. no last step that only says to tell the team ─────────────────────────

test('2. no job ends with a step that only says to tell the team; since the cut a job is one step or none', () => {
    for (const step of TELL_STEPS) {
        assert.ok(!DATA.includes(step), 'scenarios-data.js still says: ' + step);
        assert.ok(!SPLIT.includes(step), 'a split file still says: ' + step);
    }
    const { M, byId } = realm();
    let jobs = 0;
    for (const [id, sc] of byId) {
        sc.locations.forEach((loc, i) => {
            for (const role of ROLES) {
                const en = M.forRole(loc, role, 'en').jobSteps;
                const el = M.forRole(loc, role, 'el').jobSteps;
                assert.ok(en.length <= 1, `${id} #${i + 1} ${role} en: ${en.join(' | ')}`);
                assert.equal(el.length, en.length, `${id} #${i + 1} ${role}: the Greek job matches the English`);
                // The extension scenarios keep a job for every role.
                if (/-x1$/.test(id)) assert.equal(en.length, 1, `${id} #${i + 1} ${role}: an extension scenario keeps its job`);
                jobs += en.length;
            }
        });
    }
    assert.ok(jobs >= 16, 'jobs left: ' + jobs);
});

// ── 3. the AR view has no word list ─────────────────────────────────────────

test('3. the AR view has no Vocabulary panel, no More row for it and nothing that opens it', () => {
    const c = code(SV);
    for (const gone of ['id="vocab-panel"', 'id="vocab-terms-list"', 'id="lbl-vocab"', "openFromMore('vocab')",
        'toggleVocabPanel', 'populateVocabPanel', "'vocab-panel'", 'keyVocabulary']) {
        assert.ok(!c.includes(gone), 'the AR view still has ' + gone);
    }
    const menu = SV.slice(SV.indexOf('<div class="more-menu" id="more-menu"'));
    const rows = menu.slice(0, menu.indexOf('</div>')).match(/<button type="button" onclick="openFromMore\('([a-z]+)'\)"/g) || [];
    assert.deepEqual(rows.map((r) => r.match(/'([a-z]+)'/)[1]), ['info', 'characters'], 'More opens Station Info and Characters');
});

// ── 4. the other two places stay ────────────────────────────────────────────

test('4. the station page\'s Words list and the writing page\'s word bank stay, and the AR view keeps the dictionary', () => {
    assert.match(INDEX, /<section id="vocab-panel" class="bv3-words" aria-labelledby="bv3-words-title">/);
    assert.match(APP, /const vocabContent = this\.renderVocabulary\(content\.vocabulary\);/);
    assert.match(APP, /wordBankAlwaysVisible/);
    assert.match(SV, /\(function initVocabForScene\(\) \{/);
    assert.match(SV, /<script src="js\/vocab-popup\.js"><\/script>/);
});

// ── 5. the AR view's dialogs know four overlays ─────────────────────────────

test('5. the AR view closes and registers four overlays, the Vocabulary panel not among them', () => {
    const reg = SV.slice(SV.indexOf('var REGISTRY = ['));
    const ids = [...reg.slice(0, reg.indexOf('];')).matchAll(/\{ id: '([a-z-]+)'/g)].map((m) => m[1]);
    assert.deepEqual(ids, ['decision-container', 'dialogue-container', 'ar-info-panel', 'agents-panel']);
    const all = SV.slice(SV.indexOf('function closeAllPanels(exceptId) {'));
    assert.ok(!all.slice(0, all.indexOf('window.closeAllPanels')).includes('vocab'), 'closeAllPanels still names the panel');
    const layers = SV.slice(SV.indexOf('function closeLayers() {'));
    assert.ok(!layers.slice(0, layers.indexOf('window.closeLayers')).includes('vocab'), 'closeLayers still names the panel');
});

// ── 6. the research record ──────────────────────────────────────────────────

test('6. both seams are published, and the station rows carry reading "cut3" or a later cut', () => {
    // Each cut keeps the ones before it: "cut4" (seam ONE-LAYER, the same
    // day) still dates this one. The texts' version may follow it (seam
    // PRESCENE-TEXT-V2).
    assert.equal((APP.match(/\{ brief: 'v3', reading: 'cut[3-9]'(?:, text: this\._textVersion\(\))? \}/g) || []).length, 2, 'both delivery sites');
    const jobs = SEAMS.slice(SEAMS.indexOf("id: 'GENERIC-JOBS-GONE'"));
    assert.ok(SEAMS.includes("id: 'GENERIC-JOBS-GONE'"));
    assert.match(jobs.slice(0, 700), /affectedConditions: \['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'\]/);
    const vocab = SEAMS.slice(SEAMS.indexOf("id: 'AR-VOCAB-GONE'"));
    assert.ok(SEAMS.includes("id: 'AR-VOCAB-GONE'"));
    assert.match(vocab.slice(0, 700), /affectedConditions: \['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'\]/);
});

// ── 7. a station without jobs draws no job section ──────────────────────────

test('7. the card and the shared brief draw no job section where no role has a job', () => {
    const { M, V, byId } = realm();
    const loc = byId.get('tourism-01').locations[0];
    for (const lang of ['en', 'el']) {
        const card = V.html.card({ lang, models: [M.forRole(loc, 'navigator', lang)] });
        assert.doesNotMatch(card, /bv3-job/, 'role card ' + lang);
        const two = V.html.card({ lang, models: ['recorder', 'critic'].map((r) => M.forRole(loc, r, lang)) });
        assert.doesNotMatch(two, /bv3-job/, 'a seat of two ' + lang);
        const brief = V.html.teamBrief({ lang, models: M.order(loc).map((r) => M.forRole(loc, r, lang, { marker: 'all' })), mine: ['narrator'] });
        assert.doesNotMatch(brief, /bv3-brief-jobs/, 'shared brief ' + lang);
        assert.match(card, /bv3-card/, 'the card itself still draws');
    }
});

// ── 8. no guide line asks for a tap on a marked word ────────────────────────

test('8. no guide line asks for a tap on a highlighted word, and the licensing counter keeps two hints', () => {
    const GL = read('ar-app/js/guide-lines.js');
    const lines = code(GL);
    assert.doesNotMatch(lines, /highlighted word|επισημασμένη λέξη/, 'a guide line still points to marked words');
    assert.doesNotMatch(lines, /H\('hotspot:complaints_bell'/, 'the bell still has its hint');
    const ctx = { window: {}, console: { log() {}, warn() {}, error() {} }, Date, Math, JSON, Object, Array, String, Number };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js', 'ar-app/js/guide-lines.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    const hints = ctx.GuideLines.SCENARIOS['week0-ministry-01'].locations.licensing_counter.hints;
    assert.equal(hints.map((h) => h.trigger).join(','), 'hotspot:licence_form,decision:dp2_shortcut_stamp',
        'the licence form and the shortcut decision keep their hints');
    assert.equal(ctx.GuideLines.hint('week0-ministry-01', 'licensing_counter', 'hotspot:complaints_bell'), null,
        'the bell has no hint of its own');
});
