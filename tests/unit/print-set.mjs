/**
 * The printed set, for the unit tests: the hub's own generator
 * (js/pages/hub/controller.js generateCaseMats) run for a scenario, with the
 * page's own modules and data, and its sheets read back.
 *
 *   printSet(scenario, { lang, mechanism, observer, customScenes, pictures })
 *       the set's sheets, in print order: [{ kind, station, face, html, text }].
 *       kind is the sheet's data-cm: case, report, cards or evidence (front and
 *       back), teacher (front and, with something to answer, back), observer.
 *   sheetOf(set, kind, station, face)   one of them
 *   cardOf(set, station, role)          a role's card, its front and its back
 *   catalogue()                         every built-in scenario, once
 *   numbered(scenarioId, location)      a station's points as they are numbered
 *   sees(hotspot, role, mechanism)      the AR arm's own visibility rule
 *   textOf(html)                        what a reader reads
 *
 * `pictures`: the pictures by web address of each station, by its id, as
 * cmReadPictures() gives them ({ src, caption, shape }; shape 0: it did not come).
 *
 * There is no browser here, so nothing is measured: cmFitKit(), which sizes the
 * sides and moves the questions that fit to the front, is left out, and every
 * question stands on the back. What stands on which of the two faces, and that
 * each side fits its paper, is checked in a real browser by
 * tests/e2e/print-set.spec.mjs.
 */
import vm from 'node:vm';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO, hubSource, fn, withMV } from './source.mjs';
import { liftConstExpression } from '../../scripts/prescene-sources.mjs';

const FILES = ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js',
    'ar-app/js/research-config.js', 'ar-app/js/scenario-normalize.js', 'ar-app/js/role-marker.js', 'ar-app/js/brief-model.js',
    'ar-app/js/option-order.js', 'ar-app/js/clue-judgement.js', 'ar-app/js/ar-hotspots.js', 'ar-app/js/decision-text.js',
    'ar-app/js/observer-codes.js', 'ar-app/js/answer-match.js', 'ar-app/js/answer-key.js'];

let world = null;
/** The page as far as the generator needs it: its data, its modules, and stand-ins for the screen. */
function page() {
    if (world) return world;
    const controls = {
        'cards-scenario-select': { value: '' }, 'print-lang-select': { value: 'en' },
        'physical-cards-output': { dataset: {}, html: '', replaceChildren(...nodes) { this.html = nodes.map((n) => n.innerHTML).join(''); } },
    };
    const ctx = {
        console, alerts: [], observer: false, scenes: {}, pictures: {}, db: {},
        document: {
            getElementById: (id) => controls[id] || null, addEventListener() {}, querySelectorAll: () => [],
            createElement: () => ({ innerHTML: '', className: '', style: {}, get childNodes() { return [this]; }, remove() {} }),
            body: { appendChild() {} }, documentElement: { lang: 'en' },
        },
    };
    ctx.window = ctx;
    ctx.self = ctx;
    withMV(vm.createContext(ctx));
    const run = (code, filename) => vm.runInContext(code, ctx, { filename });
    for (const f of FILES) run(readFileSync(resolve(REPO, f), 'utf8'), f);
    const scenes = resolve(REPO, 'ar-app/js/ar-scenes');
    for (const f of readdirSync(scenes).filter((x) => x.endsWith('.js'))) run(readFileSync(resolve(scenes, f), 'utf8'), f);
    const HUB = hubSource();
    run(`
        const hubReadyStories = new Map(Object.values(SCENARIOS_DATA).flatMap(d => d.scenarios.map(s => [s.id, s])));
        function hubT(key, fallback) { return fallback; }
        function mvAlert(text) { alerts.push(text); }
        function cmEnsureStyle() {}
        function cmLoadScript() { return Promise.resolve(true); }
        function cmLoadSceneConfigs() { return Promise.resolve(true); }
        function cmPicturesReady() { return Promise.resolve(true); }
        function cmReadPictures(loc) { return Promise.resolve(pictures[loc.id] || []); }
        function hubWithTimeout(promise) { return promise; }
        function cmFitKit() { return []; }
        function cmPreviewSize() {}
        function cmMaking() {}
        function pmSyncPrintButtons() {}
        function pmWantsObserverSheet() { return observer; }
        window.CustomScenes = { readForLocation: (scenario, location) => Promise.resolve(scenes[scenario + '/' + location] || null) };
        ${fn(HUB, 'mcV2Escape')}
        ${fn(HUB, 'cmReadScene')}
        ${fn(HUB, 'scenarioLibraryLabel')}
        ${['CM_LABELS', 'CM_ROLE_META', 'CM_ROLE_ORDER', 'CM_ROLE_ORDER_BACK'].map((n) => `const ${n} = ${liftConstExpression(HUB, n)};`).join('\n')}
        ${fn(HUB, 'generateCaseMats')}
        window.generateCaseMats = generateCaseMats;
        window.CM_LABELS = CM_LABELS;`, 'print-set');
    world = { ctx, controls };
    return world;
}

/** The set's own words (CM_LABELS), as the generator reads them. */
export const labels = () => JSON.parse(JSON.stringify(page().ctx.CM_LABELS));

/** Every built-in scenario, once (Week 0 sits in both subjects). A copy: the caller may change it. */
export function catalogue() {
    const seen = new Map();
    for (const bank of Object.values(page().ctx.SCENARIOS_DATA)) {
        for (const s of bank.scenarios || []) if (s && s.id && !seen.has(s.id)) seen.set(s.id, s);
    }
    return JSON.parse(JSON.stringify([...seen.values()]));
}

/** The scenario as the generator uses it, the older data shape repaired (js/scenario-normalize.js). */
export function normalized(scenario) {
    const copy = JSON.parse(JSON.stringify(scenario));
    page().ctx.MARSVET_normalizeScenarioShape(copy);
    return copy;
}

/**
 * A station's points in the order the set numbers them, that of the app's rings,
 * each with its number `n`, the number's place on the picture and `to`, the end
 * of its line (js/clue-judgement.js).
 */
export function numbered(scenarioId, location) {
    return ((location.content || {}).hotspots || [])
        .map((h) => ({ ...h, ...page().ctx.MARSVET_ClueJudgement.placeOf(scenarioId, location.id, h.id) }))
        .sort((a, b) => a.order - b.order).map((h, i) => ({ ...h, n: i + 1 }));
}

/** Does a role see a clue in the paper arm? By the AR arm's predicate (js/ar-hotspots.js). */
export const sees = (hotspot, role, mechanism = 'ASYMMETRIC') =>
    page().ctx.ARHotspots.isVisibleTo({ roleVisibility: hotspot.roleVisibility || [] }, role, 'PAPER_' + mechanism);

/** Is the clue for some roles only? */
export const gated = (hotspot) => Array.isArray(hotspot.roleVisibility) && hotspot.roleVisibility.length > 0 && hotspot.roleVisibility.length < 4;

/** The clue's judgement in the set's language (js/clue-judgement.js), as plain data. */
export const judgement = (scenarioId, locationId, hotspotId, lang = 'en') =>
    JSON.parse(JSON.stringify(page().ctx.MARSVET_ClueJudgement.forClue(scenarioId, locationId, hotspotId, lang) || null));

/** What the hub's Grading expects in each blank of a station's form (js/answer-key.js), or null. */
export const formKey = (location) => JSON.parse(JSON.stringify(page().ctx.AnswerKey.buildMirror(location, '', 'en')));

/** What a reader reads: no tags, the characters behind the entities, single spaces. */
export const textOf = (html) => String(html).replace(/<(br|\/p|\/li|\/h\d|\/td|\/th|\/div)\b[^>]*>/g, ' ').replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();

/** Every <div> whose tag matches `open`, whole, with what is in it. */
export function blocks(html, open) {
    const out = [];
    for (const m of html.matchAll(open)) {
        let depth = 0;
        for (const t of html.slice(m.index).matchAll(/<div\b[^>]*>|<\/div>/g)) {
            depth += t[0] === '</div>' ? -1 : 1;
            if (depth === 0) { out.push(html.slice(m.index, m.index + t.index + t[0].length)); break; }
        }
    }
    return out;
}

const attr = (html, name) => (new RegExp(`^<div[^>]*\\b${name}="([^"]*)"`).exec(html) || [])[1] || '';

/** The set for a scenario, sheet by sheet. */
export async function printSet(scenario, { lang = 'en', mechanism = 'ASYMMETRIC', observer = false, customScenes = {}, pictures = {} } = {}) {
    const { ctx, controls } = page();
    controls['cards-scenario-select'].value = JSON.stringify(scenario);
    controls['print-lang-select'].value = lang;
    ctx.observer = observer;
    ctx.scenes = customScenes;
    ctx.pictures = pictures;
    const output = controls['physical-cards-output'];
    output.html = '';
    await ctx.generateCaseMats(mechanism);
    return blocks(output.html, /<div class="cm-sheet[^>]*>/g).map((html) => ({
        kind: attr(html, 'data-cm'), station: Number(attr(html, 'data-station')) || 0, face: attr(html, 'data-face'), lang: attr(html, 'lang'),
        html, text: textOf(html),
    }));
}

export const sheetOf = (set, kind, station, face) => set.find((s) => s.kind === kind && (!station || s.station === station) && (!face || s.face === face));

/** A role's card at a station: { front, back, html, text }. */
export function cardOf(set, station, role) {
    const [front, back] = ['front', 'back'].map((face) =>
        blocks(sheetOf(set, 'cards', station, face).html, new RegExp(`<div class="cm-card" data-role="${role}"[^>]*>`, 'g'))[0]);
    return { front, back, html: front + back, text: textOf(front + ' ' + back) };
}

/** The texts of the elements of a class, in order. */
export const all = (html, cls) => [...html.matchAll(new RegExp(`<(\\w+) class="(?:[^"]* )?${cls}(?: [^"]*)?"[^>]*>([\\s\\S]*?)</\\1>`, 'g'))].map((m) => textOf(m[2]));

/** The clues asked (cm-clue), and those answered (cm-check-clue), by id. */
export const asked = (html) => [...html.matchAll(/<div class="cm-clue" data-clue="([^"]*)">/g)].map((m) => m[1]);
export const answered = (html) => [...html.matchAll(/<p class="cm-check-clue" data-clue="([^"]*)">/g)].map((m) => m[1]);
