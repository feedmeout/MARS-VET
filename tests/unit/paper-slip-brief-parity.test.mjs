/**
 * A printed role card says what the AR station page's card says, and the team's
 * printed evidence what its shared brief says (pre-scene plan, addendum 3.1b).
 *
 * The station page draws the role card and the shared team brief from
 * js/brief-model.js (js/briefing-v3.js). The printed set takes every line from the
 * same model (the clock, who and scene lines included), so the two arms of each
 * medium read the same items in the same order.
 *
 * PARITY, for every built-in station and both languages, with the real renderers on
 * both sides (MarsBriefingV3.html.card / .teamBrief, and hub.html generateCaseMats's
 * text builders lifted with their own tl, tlx, deAR, L and escaping):
 *   - ASYMMETRIC: the authored strings on a role's AR card equal those on that
 *     role's printed card, in order: the clock, the who-and-scene line, the clue's
 *     lead-ins and lines, the key detail and the job.
 *   - SYMMETRIC: the team brief's strings (every role, the station's time order,
 *     every role marker stripped) equal those of the one evidence sheet the team
 *     shares. The brief on a phone marks the reader's own role; a sheet all four
 *     read names each role instead.
 * The set prints every string through deAR (paper wording for AR wording), so a
 * printed string is deAR of the card's.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { liftFunction, liftConstExpression } from '../../scripts/prescene-sources.mjs';
import { readSource, hubSource, withMV, loadMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const GEN = liftFunction(HUB, 'generateCaseMats').body;
const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

/** The station page's realm: the catalogue, the normaliser, the model and the renderers. */
function realm() {
    const ctx = { console };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.document = { addEventListener() {}, getElementById() { return null; } };
    withMV(vm.createContext(ctx));
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js', 'js/scenario-normalize.js',
        'js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    const seen = new Map();
    for (const sector of Object.keys(ctx.SCENARIOS_DATA)) {
        for (const s of ctx.SCENARIOS_DATA[sector].scenarios || []) {
            // The hub normalises its own copy of the scenario (generateCaseMats).
            if (s && s.id && !seen.has(s.id)) seen.set(s.id, ctx.MARSVET_normalizeScenarioShape(JSON.parse(JSON.stringify(s))) || s);
        }
    }
    return { ctx, M: ctx.MARSVET_BriefModel, V: ctx.MarsBriefingV3, scenarios: [...seen.values()] };
}
const R = realm();

/**
 * The set's text builders for one station, as generateCaseMats runs them:
 * its tl, deAR, together, tlx, L (with CM_LABELS), upper, CM_ROLE_META and escaping,
 * then BM, pieceHtml, jobHtml, teamOrder and slipTextHtml, lifted.
 */
function kitText(location, cardLang, symmetric) {
    const parts = ['tl', 'deAR', 'together', 'tlx', 'L', 'upper', 'BM', 'pieceHtml', 'jobHtml', 'teamOrder', 'slipTextHtml']
        .map((name) => `const ${name} = ${liftConstExpression(GEN, name)};`).join('\n');
    const body = `${liftFunction(HUB, 'mcV2Escape').text}
        const CM_LABELS = ${liftConstExpression(HUB, 'CM_LABELS')};
        const CM_ROLE_META = ${liftConstExpression(HUB, 'CM_ROLE_META')};
        ${parts}
        return { slipTextHtml, paper: (text) => together(deAR(text)), name: (role) => tl(CM_ROLE_META[role].label) };`;
    return new Function('window', 'location', 'cardLang', 'symmetric', 'MV', body)(
        { MARSVET_BriefModel: R.M }, location, cardLang, symmetric, loadMV());
}

const unescape = (s) => String(s).replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const items = (list) => [...list.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);

/**
 * The authored strings of a rendering, in order, by kind: clock, who, lead,
 * line (a clue line, listed or single), key, job (a step, or the whole job).
 * One pattern per side: the same kinds in the same group order.
 */
const KINDS = ['clock', 'who', 'lead', 'list', 'line', 'key', 'steps', 'job'];
const AR_ITEMS = new RegExp([
    '<span class="bv3-clock"><span class="micon micon-clock" aria-hidden="true"></span><span>([\\s\\S]*?)</span></span>',
    '<p class="bv3-who">([\\s\\S]*?)</p>',
    '<p class="bv3-clue-lead">([\\s\\S]*?)</p>',
    '<ul class="bv3-clue">([\\s\\S]*?)</ul>',
    '<p class="bv3-clue-line">([\\s\\S]*?)</p>',
    '<div class="bv3-key"><h\\d class="bv3-key-h">[\\s\\S]*?</h\\d><p>([\\s\\S]*?)</p></div>',
    '<ol class="bv3-steps">([\\s\\S]*?)</ol>',
    '<p class="bv3-job-text">([\\s\\S]*?)</p>',
].join('|'), 'g');
const KIT_ITEMS = new RegExp([
    '<span class="cm-sl-clock">(?:⏱ )?([\\s\\S]*?)</span>',
    '<p class="cm-sl-who">([\\s\\S]*?)</p>',
    '<p class="cm-sl-lead">([\\s\\S]*?)</p>',
    '<ul class="cm-sl-clue">([\\s\\S]*?)</ul>',
    '<p class="cm-sl-clue-line">([\\s\\S]*?)</p>',
    '<span class="cm-kd-text">([\\s\\S]*?)</span>',
    '<ol>([\\s\\S]*?)</ol>',
    '<p class="cm-sl-job">([\\s\\S]*?)</p>',
].join('|'), 'g');

function strings(html, re, map = (s) => s) {
    const out = [];
    for (const m of html.matchAll(re)) {
        const g = m.slice(1).findIndex((x) => x !== undefined);
        const kind = KINDS[g];
        if (kind === 'list') items(m[g + 1]).forEach((li) => out.push(['line', map(unescape(li))]));
        else if (kind === 'steps') items(m[g + 1]).forEach((li) => out.push(['job', map(unescape(li))]));
        else out.push([kind, map(unescape(m[g + 1]))]);
    }
    return out;
}

test('the printed texts come from the brief model, and nothing else reads the role texts', () => {
    const at = GEN.indexOf('const slipTextHtml = (role) => {');
    assert.ok(at > 0, 'slipTextHtml is in the generator');
    assert.match(GEN, /const BM = window\.MARSVET_BriefModel;/);
    const slip = liftConstExpression(GEN, 'slipTextHtml');
    assert.match(slip, /BM\.forRole\(location, role, cardLang\)/, 'asymmetric: the role card');
    assert.match(slip, /teamOrder\.map\(r => BM\.forRole\(location, r, cardLang, \{ marker: 'all' \}\)\)/,
        'symmetric: every role in the time order, every marker stripped (the shared brief\'s rule)');
    assert.match(liftConstExpression(GEN, 'teamOrder'), /^BM\.forStation\(location, cardLang\)\.order$/);
    // The role texts reach the paper only through the model.
    const code = GEN.replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /roleExclusiveInfo|narrativePerspectives|sharedExclusive|sharedKeyDetails/,
        'no second reading of the clue, the perspective or the key detail in the generator');
});

test('PARITY, asymmetric: each role\'s printed card has its AR card\'s strings, in order', () => {
    let compared = 0;
    for (const s of R.scenarios) {
        s.locations.forEach((loc, li) => {
            for (const lang of ['en', 'el']) {
                const K = kitText(loc, lang, false);
                for (const role of ROLES) {
                    const where = `${s.id} #${li} ${lang} ${role}`;
                    const card = R.V.html.card({ lang, models: [R.M.forRole(loc, role, lang)] });
                    const want = strings(card, AR_ITEMS, K.paper);
                    const got = strings(K.slipTextHtml(role), KIT_ITEMS);
                    assert.ok(want.length >= 3, `${where}: the card has text to compare (${want.length})`);
                    assert.deepEqual(got, want, `${where}: the printed strings are the card's`);
                    compared += got.length;
                }
            }
        });
    }
    // A floor on how many strings are compared.
    assert.ok(compared > 1200, 'strings compared: ' + compared);
});

test('PARITY, symmetric: the team\'s one evidence sheet has the team brief\'s strings, each role named', () => {
    let compared = 0;
    for (const s of R.scenarios) {
        s.locations.forEach((loc, li) => {
            for (const lang of ['en', 'el']) {
                const where = `${s.id} #${li} ${lang}`;
                const models = R.M.order(loc).map((r) => R.M.forRole(loc, r, lang, { marker: 'all' }));
                const K = kitText(loc, lang, true);
                const sheet = K.slipTextHtml(null);
                // The brief is the same text on every phone; only the mark on
                // the reader's own role moves.
                for (const role of ROLES) {
                    const brief = R.V.html.teamBrief({ lang, models, mine: [role] });
                    assert.deepEqual(strings(sheet, KIT_ITEMS), strings(brief, AR_ITEMS, K.paper), `${where}: the sheet's strings are the ${role}'s team brief's`);
                }
                // The pieces in the station's time order, each named; then what
                // each role does, in the same order, with its job if it has one
                // (a station may give a role none, seam GENERIC-JOBS-GONE).
                const roleOf = (html) => ROLES.find((r) => html.includes(K.name(r)));
                const pieces = [...sheet.matchAll(/<div class="cm-sl-piece"[^>]*data-role="(\w+)"><p class="cm-sl-role">([\s\S]*?)<\/p>/g)];
                assert.deepEqual(pieces.map((m) => m[1]), [...models.filter((m) => !R.M.isEmpty(m)).map((m) => m.role)], `${where}: every role's piece, in time order`);
                assert.deepEqual(pieces.map((m) => roleOf(m[2])), pieces.map((m) => m[1]), `${where}: each piece under its role's name`);
                const entries = sheet.split('<li class="cm-sl-jobrole">').slice(1);
                assert.deepEqual(entries.map((html) => roleOf(html.slice(0, html.indexOf('</b>')))), [...models.map((m) => m.role)], `${where}: every role, in time order`);
                entries.forEach((html, k) => assert.equal(strings(html, KIT_ITEMS).length, models[k].jobSteps.length, `${where}: the ${models[k].role}'s job under the ${models[k].role}'s name`));
                // Nobody's own: the sheet marks no reader, and no role marker survives on it.
                assert.doesNotMatch(sheet, /is-mine/, where);
                assert.doesNotMatch(unescape(sheet), /(NAVIGATOR|NARRATOR|RECORDER|CRITIC) ONLY:|ΜΟΝΟ (ΠΛΟΗΓΟΣ|ΑΦΗΓΗΤΗΣ|ΚΑΤΑΓΡΑΦΕΑΣ|ΚΡΙΤΙΚΟΣ):/,
                    `${where}: no role marker`);
                compared += strings(sheet, KIT_ITEMS).length;
            }
        });
    }
    assert.ok(compared > 1200, 'strings compared: ' + compared);
});

test('a printed card escapes what it prints, as the AR card does', () => {
    const loc = {
        id: 'x', content: {
            roleExclusiveInfo: { navigator: { en: 'NAVIGATOR ONLY: From the log:\nTank <b>A</b> & B\nValve "C"' } },
            narrativePerspectives: { navigator: { timeframe: { en: '7:30 <i>PM</i>' }, witness: { en: 'You <script>x</script>' }, keyDetail: { en: 'Key <img>' } } },
            roleInstructions: { navigator: { en: 'Read the <u>log</u>.' } },
        },
    };
    const html = kitText(loc, 'en', false).slipTextHtml('navigator');
    assert.doesNotMatch(html, /<(i|script|img|u)>|<b>A<\/b>/, 'no authored tag reaches the sheet');
    assert.match(html, /Tank &lt;b&gt;A&lt;\/b&gt; &amp; B/);
    assert.match(html, /<p class="cm-sl-lead">From the log:<\/p>/, 'the marker went, the lead-in heads the list');
    assert.doesNotMatch(html, /NAVIGATOR ONLY/);
});
