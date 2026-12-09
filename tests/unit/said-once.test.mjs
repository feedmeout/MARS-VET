/**
 * Said once (owner's test of 7 Dec 2026, second round, seam SAID-ONCE).
 *
 * "There is repetition across the content in some occasions - same info
 * appearing in 2 places (exact same text / function) that should not be the
 * case. It breaks the MLT / universal design of learning." A walk of the
 * student pages found the same words or the same control twice on one screen:
 * a role card's witness line printed in grey and again as the opening of the
 * clue under "Tell your team"; the writing page's genre badge over an
 * instruction and a form title that name the document; the hints panel's own
 * heading under the "Hints" toggle that opened it (the word bank, starters and
 * example panels had the same, pinned in writing-supports-fade.test.mjs case
 * 9); the station's name over Station Info under the header that shows it;
 * "Waiting for the Recorder…" under "The Recorder sends it." (pinned in
 * decision-gate-escape-hatch.test.mjs). The Decide page's pulsing "Decision
 * Pending" button and its confirm card, which showed the answer again, are
 * pinned in decision-reopen.test.mjs and tests/e2e/decide-page.spec.mjs.
 *
 * What this suite pins, against the real files:
 *   1. Every role card of the catalogue, English and Greek, says its witness
 *      line once. The grey line above the clue goes where the clue or the
 *      scene line printed above already holds it (30 English and 21 Greek
 *      cards, every tourism station among them; since the 9 Dec 2026 cut,
 *      whose pieces open with the two frames, the four cards of Week 0's
 *      first station in each language, whose pieces open with the torn
 *      report); everywhere else it stays.
 *   2. The writing page's genre badge is not shown; the badge keeps its text
 *      for the language switch.
 *   3. The hints panel has no heading of its own; the list carries the name
 *      for a screen reader.
 *   4. The AR view's Station Info prints the station's intro and its cards,
 *      not the station's name.
 *
 * Fails against the unmodified tree: 4 of 4 (case 1 found 51 cards, 30
 * English and 21 Greek, saying the witness line twice).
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
const INDEX = read('ar-app/index.html');
const CSS = read('ar-app/app-styles.css');
const SV = read('ar-app/scene-viewer.html');

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

function catalogue() {
    const ctx = { window: {}, console: { log() {}, warn() {}, error() {} } };
    ctx.globalThis = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) {
        vm.runInContext(read('ar-app/' + f), ctx);
    }
    const seen = new Set();
    const out = [];
    for (const bucket of Object.values(ctx.window.SCENARIOS_DATA)) {
        for (const s of bucket.scenarios || []) {
            if (seen.has(s.id)) continue;
            seen.add(s.id);
            (s.locations || []).forEach((loc, i) => out.push({ id: s.id + '#' + i, loc }));
        }
    }
    return out;
}

/** The real card model and renderer (role-marker.js, brief-model.js, briefing-v3.js). */
function cards() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, document: { addEventListener() {}, getElementById: () => null } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    return { M: ctx.MARSVET_BriefModel, V: ctx.MarsBriefingV3 };
}

/** Text as a reader meets it: tags gone, entities read, spaces and case folded. */
const plain = (html) => String(html)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim().toLowerCase();
const times = (hay, needle) => hay.split(needle).length - 1;
const pick = (o, lang) => (o == null ? '' : typeof o === 'string' ? o : (o[lang] || o.en || ''));

test('1. every role card says its witness line once', () => {
    const { M, V } = cards();
    const dropped = { en: 0, el: 0 };
    let kept = 0, twice = [];
    for (const { id, loc } of catalogue()) {
        const np = (loc.content && loc.content.narrativePerspectives) || loc.narrativePerspectives || {};
        for (const role of ROLES) {
            for (const lang of ['en', 'el']) {
                const witness = pick((np[role] || {}).witness, lang).trim();
                if (!witness) continue;
                const m = M.forRole(loc, role, lang);
                const card = plain(V.html.card({ lang, models: [m], solo: true }));
                const n = times(card, plain(witness));
                if (n !== 1) twice.push(`${id} ${role} ${lang}: ${n}`);
                if (m.who) kept++;
                else dropped[lang]++;
            }
        }
    }
    assert.deepEqual(twice, [], 'cards that do not say the witness line exactly once');
    assert.deepEqual(dropped, { en: 4, el: 4 }, 'the grey line goes where the clue or the scene holds it');
    assert.ok(kept > 100, 'and stays everywhere else: ' + kept);
});

test('2. the writing page shows no genre badge; the badge keeps its text for the language switch', () => {
    assert.match(INDEX, /<div id="task-type" class="task-badge" hidden><\/div>/);
    assert.match(CSS, /\.task-badge\[hidden\] \{ display: none; \}/, 'the badge class must not win over hidden');
    const at = APP.indexOf('\n    _renderTaskTypeBadge(type) {');
    const fn = APP.slice(at, APP.indexOf('\n    }\n', at));
    assert.match(fn, /el\.textContent = /);
    assert.doesNotMatch(fn, /hidden = false|removeAttribute\('hidden'\)|style\.display/);
});

test('3. the hints panel has no heading of its own; its list is named', () => {
    const at = APP.indexOf('if (scaffold.hints && scaffold.hints.length) {');
    assert.notEqual(at, -1, 'the hints panel moved');
    const block = APP.slice(at, APP.indexOf('</ul>', at));
    assert.doesNotMatch(block, /<h4|writing\.hintsHeading/);
    assert.match(block, /<ul class="hints-list" aria-label="\$\{this\.escapeHTML\(hintsName\)\}"/);
    assert.match(APP, /const hintsName = window\.i18nT \? window\.i18nT\('writing\.supports\.hints', 'Hints'\) : 'Hints';/);
    assert.doesNotMatch(read('ar-app/js/login-i18n.js'), /'writing\.hintsHeading'/, 'the heading\'s copy went with it');
});

test('4. Station Info prints the intro and the cards, not the station\'s name', () => {
    const at = SV.indexOf('contentEl.innerHTML =');
    assert.notEqual(at, -1, 'Station Info\'s content moved');
    const end = SV.indexOf('arHtml;', at);
    assert.ok(end > at && end - at < 600, 'the assignment ends with the cards');
    const html = SV.slice(at, end + 'arHtml'.length);
    assert.doesNotMatch(html, /locTitle|<strong/);
    assert.match(html, /\(intro \?/);
    assert.match(html, /arHtml$/);
    assert.ok(!/var locTitle/.test(SV), 'the station\'s name is not worked out for it either');
});
