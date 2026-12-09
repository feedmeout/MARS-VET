/**
 * The printed slip says what the AR station page says (pre-scene plan,
 * addendum 3.1b; the slips on js/brief-model.js, 3 December 2026).
 *
 * The station page draws the role card and the shared team brief from
 * js/brief-model.js (js/briefing-v3.js). The printed kit's slips used to build
 * their own text in hub.html (the role's piece as one paragraph, the key
 * details joined by " · ") and left out the clock, who and scene lines the
 * card shows. They now take every line from the same model, so the two arms
 * of each medium read the same items in the same order.
 *
 * PARITY, for every built-in station and both languages, with the real
 * renderers on both sides (MarsBriefingV3.html.card / .teamBrief, and
 * hub.html generateCaseMats's slip builders lifted with their own tl, tlx,
 * deAR, L and escaping):
 *   - ASYMMETRIC: the authored strings on a role's AR card equal those on
 *     that role's slip, in order: the clock, the who-and-scene line, the
 *     clue's lead-ins and lines, the key detail and the job (A4; on A3 the
 *     job is on the mat's role box, so the slip ends at the key detail).
 *   - SYMMETRIC: the team brief's strings (every role, the station's time
 *     order, every role marker stripped) equal each role's symmetric card,
 *     and the role the card belongs to is the one marked, as the brief marks
 *     the reader's.
 * The kit prints every string through deAR (paper wording for AR wording),
 * so a slip's string is deAR of the card's.
 *
 * Fails against the slips before 3 Dec 2026: every case (no clock, who or
 * scene on a slip; the clue one run-on paragraph; the symmetric union one
 * paragraph with the key details joined, and no jobs but the holder's).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { liftFunction, liftConstExpression } from '../../scripts/prescene-sources.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');
const GEN = liftFunction(HUB, 'generateCaseMats').body;
const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

/** The station page's realm: the catalogue, the normaliser, the model and the renderers. */
function realm() {
    const ctx = { console };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.document = { addEventListener() {}, getElementById() { return null; } };
    vm.createContext(ctx);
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
 * The kit's slip builders for one station, as generateCaseMats runs them:
 * its tl, deAR, tlx, L (with CM_LABELS), upper, CM_ROLE_META and escaping,
 * then BM, pieceHtml, jobHtml, teamOrder and slipTextHtml, lifted.
 */
function kitSlips(location, cardLang, { symmetric, paper }) {
    const parts = ['tl', 'deAR', 'tlx', 'L', 'upper', 'BM', 'pieceHtml', 'jobHtml', 'teamOrder', 'slipTextHtml']
        .map((name) => `const ${name} = ${liftConstExpression(GEN, name)};`).join('\n');
    const body = `${liftFunction(HUB, 'mcV2Escape').text}
        const CM_LABELS = ${liftConstExpression(HUB, 'CM_LABELS')};
        const CM_ROLE_META = ${liftConstExpression(HUB, 'CM_ROLE_META')};
        const showTasksOnSlip = paper !== 'a3';
        ${parts}
        return { slipTextHtml, deAR };`;
    return new Function('window', 'location', 'cardLang', 'symmetric', 'paper', body)(
        { MARSVET_BriefModel: R.M }, location, cardLang, symmetric, paper);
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
    '<span class="cm-sl-clock">⏱ ([\\s\\S]*?)</span>',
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

/** The roles a rendering marks as the reader's. */
const marked = (html, re) => [...html.matchAll(re)].map((m) => m[1]).sort();

test('the slip builders read the brief model, and nothing else of the role texts', () => {
    const at = GEN.indexOf('const slipTextHtml = (role) => {');
    assert.ok(at > 0, 'slipTextHtml is in the generator');
    assert.match(GEN, /const BM = window\.MARSVET_BriefModel;/);
    const slip = liftConstExpression(GEN, 'slipTextHtml');
    assert.match(slip, /BM\.forRole\(location, role, cardLang\)/, 'asymmetric: the role card');
    assert.match(slip, /teamOrder\.map\(r => BM\.forRole\(location, r, cardLang, \{ marker: 'all' \}\)\)/,
        'symmetric: every role in the time order, every marker stripped (the shared brief\'s rule)');
    assert.match(liftConstExpression(GEN, 'teamOrder'), /^BM\.forStation\(location, cardLang\)\.order$/);
    // The role texts reach the slips only through the model now.
    const code = GEN.replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /roleExclusiveInfo|narrativePerspectives|sharedExclusive|sharedKeyDetails/,
        'no second reading of the clue, the perspective or the key detail in the generator');
});

test('PARITY, asymmetric: each role\'s slip prints its AR card\'s strings, in order (A4 and A3)', () => {
    let compared = 0;
    for (const s of R.scenarios) {
        s.locations.forEach((loc, li) => {
            for (const lang of ['en', 'el']) {
                for (const paper of ['a4', 'a3']) {
                    const K = kitSlips(loc, lang, { symmetric: false, paper });
                    for (const role of ROLES) {
                        const where = `${s.id} #${li} ${lang} ${paper} ${role}`;
                        const card = R.V.html.card({ lang, models: [R.M.forRole(loc, role, lang)] });
                        let want = strings(card, AR_ITEMS, K.deAR);
                        // On A3 the job is on the mat's role box (quadHtml), not on the slip.
                        if (paper === 'a3') want = want.filter(([k]) => k !== 'job');
                        const got = strings(K.slipTextHtml(role), KIT_ITEMS);
                        assert.ok(want.length >= 3, `${where}: the card has text to compare (${want.length})`);
                        assert.deepEqual(got, want, `${where}: the slip's strings are the card's`);
                        compared += got.length;
                    }
                }
            }
        });
    }
    // 2,544 since the station texts were cut (9 Dec 2026); over 3,000 before.
    assert.ok(compared > 2400, 'strings compared: ' + compared);
});

test('PARITY, symmetric: every role\'s card prints the team brief\'s strings, its own role marked (A4 and A3)', () => {
    let compared = 0;
    for (const s of R.scenarios) {
        s.locations.forEach((loc, li) => {
            for (const lang of ['en', 'el']) {
                const models = R.M.order(loc).map((r) => R.M.forRole(loc, r, lang, { marker: 'all' }));
                for (const paper of ['a4', 'a3']) {
                    const K = kitSlips(loc, lang, { symmetric: true, paper });
                    for (const role of ROLES) {
                        const where = `${s.id} #${li} ${lang} ${paper} ${role}`;
                        const brief = R.V.html.teamBrief({ lang, models, mine: [role] });
                        let want = strings(brief, AR_ITEMS, K.deAR);
                        if (paper === 'a3') want = want.filter(([k]) => k !== 'job');
                        const slip = K.slipTextHtml(role);
                        assert.deepEqual(strings(slip, KIT_ITEMS), want, `${where}: the card's strings are the team brief's`);
                        // The pieces in the station's time order, each named.
                        assert.deepEqual([...slip.matchAll(/<div class="cm-sl-piece(?: is-mine)?" data-role="(\w+)">/g)].map((m) => m[1]),
                            [...models.filter((m) => !R.M.isEmpty(m)).map((m) => m.role)], `${where}: every role's piece, in time order`);
                        // The reader's own role is the marked one, as on the brief.
                        assert.deepEqual(marked(brief, /<article class="bv3-brief-piece is-mine"[^>]*>[\s\S]*?data-role="(\w+)"/g), [role]);
                        assert.deepEqual(marked(slip, /<div class="cm-sl-piece is-mine" data-role="(\w+)">/g), [role], `${where}: its own piece marked`);
                        // Its own job marked, where it has one: since 8 Dec 2026 a station
                        // may give a role none (tourism-01 to 06, seam GENERIC-JOBS-GONE).
                        if (paper === 'a4') {
                            const hasJob = models.some((m) => m.role === role && m.job);
                            assert.equal((slip.match(/<li class="cm-sl-jobrole is-mine">/g) || []).length, hasJob ? 1 : 0,
                                `${where}: its own job marked` + (hasJob ? '' : ' (none: the station gives it no job)'));
                        }
                        // No role marker survives on a card every role holds.
                        assert.doesNotMatch(unescape(slip), /(NAVIGATOR|NARRATOR|RECORDER|CRITIC) ONLY:|ΜΟΝΟ (ΠΛΟΗΓΟΣ|ΑΦΗΓΗΤΗΣ|ΚΑΤΑΓΡΑΦΕΑΣ|ΚΡΙΤΙΚΟΣ):/,
                            `${where}: no role marker`);
                        compared += want.length;
                    }
                }
            }
        });
    }
    assert.ok(compared > 10000, 'strings compared: ' + compared);
});

test('a slip escapes what it prints, as the card does', () => {
    const loc = {
        id: 'x', content: {
            roleExclusiveInfo: { navigator: { en: 'NAVIGATOR ONLY: From the log:\nTank <b>A</b> & B\nValve "C"' } },
            narrativePerspectives: { navigator: { timeframe: { en: '7:30 <i>PM</i>' }, witness: { en: 'You <script>x</script>' }, keyDetail: { en: 'Key <img>' } } },
            roleInstructions: { navigator: { en: 'Read the <u>log</u>.' } },
        },
    };
    const html = kitSlips(loc, 'en', { symmetric: false, paper: 'a4' }).slipTextHtml('navigator');
    assert.doesNotMatch(html, /<(i|script|img|u)>|<b>A<\/b>/, 'no authored tag reaches the sheet');
    assert.match(html, /Tank &lt;b&gt;A&lt;\/b&gt; &amp; B/);
    assert.match(html, /<p class="cm-sl-lead">From the log:<\/p>/, 'the marker went, the lead-in heads the list');
    assert.doesNotMatch(html, /NAVIGATOR ONLY/);
});
