/**
 * The station page (js/brief-model.js, js/briefing-v3.js), executed against the real scenario
 * catalogue.
 *
 * The page is one role card without tabs, the scene doorway, a team block holding the share button and the four pieces, and the
 * words as chips.
 *
 * Pinned here, by running the modules (no DOM beyond small stubs):
 *   - every built-in station, role and language renders a card without an error, as one role, as a seat of two roles
 *     (TeamComposition's seats) and as a guest, and the shared team brief renders for every station;
 *   - the card has no tablist, its headings go h2, h3 (h4 under a merged seat's role), the clue is a real list, and the share
 *     button is not in it (it is in the team block, after the scene);
 *   - the asymmetric card strips the opening role marker only, the shared brief every marker (js/role-marker.js);
 *   - every authored or teacher-typed text is escaped;
 *   - the team block keeps the button's id and handler, shows role and tick only in class, and opens a told piece only in the demo;
 *   - the word chips keep .vocab-item, data-vocab-idx and the onclick the app counts look-ups with;
 *   - the doorway is one button into openARCameraView with an empty alt;
 *   - the card files cases_exclusive_info_viewed once per held role, and none on a language repaint.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

/** A realm with the catalogue, the normaliser and the two modules loaded. */
function realm() {
    const ctx = { console, globalThis: null };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.document = { addEventListener() {}, getElementById() { return null; } };
    withMV(vm.createContext(ctx));
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js',
        'js/scenario-normalize.js', 'js/team-composition.js', 'js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    const all = [];
    for (const sector of Object.keys(ctx.SCENARIOS_DATA)) {
        for (const s of ctx.SCENARIOS_DATA[sector].scenarios) {
            ctx.MARSVET_normalizeScenarioShape(s);
            all.push(s);
        }
    }
    return { ctx, M: ctx.MARSVET_BriefModel, V: ctx.MarsBriefingV3, scenarios: all };
}

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const MARKER = /(NAVIGATOR|NARRATOR|RECORDER|CRITIC)\s+ONLY:|ΜΟΝΟ\s+(ΠΛΟΗΓΟΣ|ΑΦΗΓΗΤΗΣ|ΚΑΤΑΓΡΑΦΕΑΣ|ΚΡΙΤΙΚΟΣ):/;
const text = (html) => html.replace(/<[^>]+>/g, ' ');
// Arrays made in the vm realm, compared as plain data.
const same = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);

test('every station, role and language renders: one role, a seat of two, a guest, the shared brief', () => {
    const { ctx, M, V, scenarios } = realm();
    const seats2 = ctx.TeamComposition.seatsFor(2).concat(ctx.TeamComposition.seatsFor(3));
    let cards = 0, briefs = 0;
    for (const s of scenarios) {
        s.locations.forEach((loc, li) => {
            for (const lang of ['en', 'el']) {
                const where = `${s.id} #${li} ${lang}`;
                for (const role of ROLES) {
                    const m = M.forRole(loc, role, lang);
                    for (const solo of [false, true]) {
                        const html = V.html.card({ lang, models: [m], solo });
                        assert.match(html, /^<article class="bv3-card/, where + ' ' + role);
                        cards++;
                    }
                }
                for (const seat of seats2.filter((x) => x.length > 1)) {
                    const html = V.html.card({ lang, models: seat.map((r) => M.forRole(loc, r, lang)) });
                    assert.match(html, /bv3-card is-merged/, where + ' ' + seat.join('+'));
                    assert.ok(html.includes(seat.map((r) => V.ROLE[r].name[lang]).join(' + ')), 'both roles named: ' + where);
                }
                const brief = V.html.teamBrief({ lang, models: M.order(loc).map((r) => M.forRole(loc, r, lang, { marker: 'all' })), mine: ['narrator'] });
                assert.match(brief, /^<section class="bv3-brief"/, where);
                briefs++;
            }
        });
    }
    assert.ok(cards >= 30 * 4 * 2 * 2, 'cards rendered: ' + cards);
    assert.ok(briefs >= 60, 'briefs rendered: ' + briefs);
});

test('the card: no tabs, headings h2 then h3, the clue a real list, no share button in it', () => {
    const { M, V, scenarios } = realm();
    // hvac-01's condenser station: every role there still has a job since the 9 Dec cut.
    const loc = scenarios.find((s) => s.id === 'hvac-refrigeration-01').locations[1];
    const one = V.html.card({ lang: 'en', models: [M.forRole(loc, 'navigator', 'en')] });
    assert.doesNotMatch(one, /role="tab/);
    assert.doesNotMatch(one, /bv3-share|share-info-btn|markInfoShared/);
    const levels = [...one.matchAll(/<h([2-6])\b/g)].map((m) => Number(m[1]));
    assert.equal(levels[0], 2);
    levels.forEach((l, i) => { if (i) assert.ok(l <= levels[i - 1] + 1, 'no skipped heading level: ' + levels.join(',')); });
    assert.match(one, /<ul class="bv3-clue">(<li>[^<]+<\/li>){2,}<\/ul>/, 'the clue lines are list items');
    assert.match(one, /Tell your team/);
    assert.match(one, /Key detail/);
    assert.match(one, /Your job/);
    assert.doesNotMatch(text(one), /Tone|AR overlay/, 'no tone line, no overlay chips');
    const two = V.html.card({ lang: 'en', models: ['recorder', 'critic'].map((r) => M.forRole(loc, r, 'en')) });
    assert.match(two, /<h2[^>]*>.*Recorder \+ Critic/s);
    assert.match(two, /Small team: you hold two roles/);
    assert.match(two, /<h4 class="bv3-h">Tell your team<\/h4>/, 'under a role heading the sections are h4');
    assert.match(two, /Your jobs/);
    const solo = V.html.card({ lang: 'en', models: [M.forRole(loc, 'critic', 'en')], solo: true });
    assert.match(solo, /Private to you/);
    assert.match(solo, /What only you know/);
    assert.doesNotMatch(solo, /Tell your team/);
});

test('markers: the card strips the opening one only, the shared brief every one', () => {
    const { M } = realm();
    const loc = { content: { roleExclusiveInfo: {
        navigator: { en: 'NAVIGATOR ONLY: First block.\nSecond line.\n\nNAVIGATOR ONLY: A second block.' }
    } } };
    const own = M.forRole(loc, 'navigator', 'en');
    assert.ok(!/^NAVIGATOR ONLY/.test(own.clueText), 'opening marker gone');
    assert.match(own.clueText, /NAVIGATOR ONLY: A second block/, 'interior marker kept on the card');
    const shared = M.forRole(loc, 'navigator', 'en', { marker: 'all' });
    assert.doesNotMatch(shared.clueText, MARKER, 'no marker on the shared brief');
});

test('the shared brief of every station carries no role marker, all four pieces and every job', () => {
    const { M, V, scenarios } = realm();
    for (const s of scenarios) {
        s.locations.forEach((loc, li) => {
            for (const lang of ['en', 'el']) {
                const models = M.order(loc).map((r) => M.forRole(loc, r, lang, { marker: 'all' }));
                const html = V.html.teamBrief({ lang, models, mine: ['recorder'] });
                assert.doesNotMatch(text(html), MARKER, `${s.id} #${li} ${lang}`);
                const shown = models.filter((m) => !M.isEmpty(m));
                assert.equal((html.match(/class="bv3-brief-piece/g) || []).length, shown.length);
                assert.equal((html.match(/<li class="[^"]*" style="--ink/g) || []).length, shown.filter((m) => m.job).length);
            }
        });
    }
});

test('the clue keeps its lines: a lead-in, then one fact a line; a long text in full', () => {
    const { M } = realm();
    const loc = { content: { roleExclusiveInfo: { recorder: { en: 'RECORDER ONLY: From the dispatch log:\nThe call came at 7:12 PM.\nNo other technician is free before Monday, 8 AM.' } } } };
    const m = M.forRole(loc, 'recorder', 'en');
    assert.equal(m.clueHeading, 'From the dispatch log:');
    same(m.clueLines, ['The call came at 7:12 PM.', 'No other technician is free before Monday, 8 AM.']);
    const long = 'word '.repeat(400).trim();
    const lm = M.forRole({ content: { roleExclusiveInfo: { critic: { en: long } } } }, 'critic', 'en');
    assert.equal(lm.clueLines.join(' '), long, 'never cut');
    const week0 = M.forRole({ content: { roleExclusiveInfo: { narrator: { en: 'NARRATOR ONLY: Your torn piece of the calibration report reads:\n"09:05 — The machine beeped."\n\nShare this with your team.' } } } }, 'narrator', 'en');
    assert.equal(week0.clueHeading, 'Your torn piece of the calibration report reads:');
    same(week0.clueLines, ['"09:05 — The machine beeped."', 'Share this with your team.']);
    same(M.jobSteps('1. Open the AR view\n2. Watch the clock\n3. Read aloud'), ['Open the AR view', 'Watch the clock', 'Read aloud']);
    same(M.jobSteps('Check fittings for 207. Help the team.'), ['Check fittings for 207. Help the team.']);
});

test('every authored and teacher-typed text is escaped', () => {
    const { M, V } = realm();
    const bad = '<img src=x onerror=alert(1)>';
    const field = { en: bad, el: bad };
    const loc = { content: {
        scenario: field,
        roleExclusiveInfo: { navigator: { en: 'NAVIGATOR ONLY: ' + bad + '\n' + bad } },
        roleInstructions: { navigator: field },
        narrativePerspectives: { navigator: { timeframe: field, witness: field, scene: field, keyDetail: field } },
        vocabulary: [{ term: bad, definition: field }]
    } };
    const m = M.forRole(loc, 'navigator', 'en');
    const out = [
        V.html.card({ lang: 'en', models: [m] }),
        V.html.teamBrief({ lang: 'en', models: [m], mine: [] }),
        V.html.strip({ lang: 'en', demo: true, button: { id: 'share-info-btn-0', done: false, label: bad, role: 'navigator' },
            tiles: [{ role: 'navigator', state: 'told', mine: false, piece: m }] }),
        V.html.words({ lang: 'en', items: [{ term: bad, def: bad, example: bad }], open: 0 }),
        V.html.doorway({ lang: 'en', image: '"><script>x</script>', again: false })
    ].join('');
    assert.doesNotMatch(out, /<img src=x|<script>/);
});

test('the team block: the button keeps its id and handler; role and tick only in class; a told piece opens in the demo', () => {
    const { M, V, scenarios } = realm();
    const loc = scenarios.find((s) => s.id === 'hvac-refrigeration-05').locations[0];
    const tiles = (demo) => ['navigator', 'narrator', 'recorder', 'critic'].map((r) => ({
        role: r, state: r === 'navigator' ? 'told' : (r === 'narrator' ? 'covered' : 'waiting'), mine: r === 'recorder',
        piece: demo && r === 'navigator' ? M.forRole(loc, r, 'en') : null
    }));
    const button = { id: 'share-info-btn-0', done: false, label: 'Mark shared with my team', role: 'recorder' };
    const cls = V.html.strip({ lang: 'en', tiles: tiles(false), button, demo: false });
    assert.match(cls, /<button type="button" class="bv3-share" id="share-info-btn-0"[^>]*data-on-click="window\.app\.markInfoShared\(\)">Mark shared with my team<\/button>/,
        'the button holds text only, so event.target is the button');
    assert.match(cls, /2 of 4 told/);
    assert.match(cls, />Told</);
    assert.match(cls, />Not yet</);
    assert.match(cls, />You</);
    assert.doesNotMatch(cls, /bv3-tile-btn|bv3-strip-piece|bv3-clue/, 'in class: no piece text and nothing to press on a tile');
    const demo = V.html.strip({ lang: 'en', tiles: tiles(true), button: null, demo: true });
    assert.match(demo, /<button type="button" class="bv3-tile-btn" aria-expanded="false" aria-controls="bv3-piece-navigator"/);
    assert.match(demo, /<div class="bv3-strip-piece" id="bv3-piece-navigator" hidden>/);
    // In the demo a told piece opens to one spoken line: the piece when it is short, else the role's key detail.
    const said = V.saidLine(M.forRole(loc, 'navigator', 'en'));
    assert.ok(said && said.split(/\s+/).length <= 40, 'one line: ' + said);
    assert.match(demo, /<p class="bv3-said"[^>]*><span class="bv3-said-who">[^]*?Navigator<\/span><\/span><q class="bv3-said-line">/);
    assert.ok(demo.includes(said.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')), 'the line itself');
    assert.doesNotMatch(demo, /bv3-clue-box|bv3-key-h/, 'never the whole card');
    const done = V.html.strip({ lang: 'en', tiles: null, button: { ...button, done: true, label: '✓ Shared!' } });
    assert.match(done, /id="share-info-btn-0"[^>]* disabled>✓ Shared!<\/button>/);
    assert.doesNotMatch(done, /bv3-square/, 'no tiles where the class tracks none');
    const all = V.html.strip({ lang: 'en', tiles: ROLES.map((r) => ({ role: r, state: 'told', mine: false, piece: null })), button: null });
    assert.match(all, /All four told\. Write the report together\./);
});

test('the words: chips that keep the tap handler; one meaning open; the doorway is one button', () => {
    const { V } = realm();
    const words = V.html.words({ lang: 'el', items: [{ term: 'superheat', def: 'Θερμοκρασία' }, { term: 'hunting', def: 'Αστάθεια' }], open: 1 });
    assert.equal((words.match(/<button type="button" class="vocab-item bv3-chip" data-vocab-idx="\d"/g) || []).length, 2);
    assert.equal((words.match(/data-on-click="window\.app\.trackVocabTapAt\(this\)"/g) || []).length, 2);
    assert.match(words, /data-vocab-idx="1"[^>]*aria-expanded="true"/);
    assert.match(words, /<div id="bv3-word-def" class="bv3-def" aria-live="polite"><p class="bv3-def-term" lang="en">hunting<\/p><p class="bv3-def-text" lang="el">Αστάθεια<\/p><\/div>/);
    const fallback = V.html.words({ lang: 'el', items: [{ term: 'job', def: 'A piece of work' }], open: 0 });
    assert.match(fallback, /class="bv3-def-text" lang="en">A piece of work/);
    assert.match(words, /Λέξεις/);
    const door = V.html.doorway({ lang: 'en', image: 'images/scenes/x.svg', again: true });
    assert.equal((door.match(/<button/g) || []).length, 1);
    assert.match(door, /data-on-click="openARCameraView\(\)"/);
    assert.match(door, /alt=""/);
    assert.match(door, /Open AR View again/);
});

// The examples of the ready stories use words their answer keys accept ("A worn
// door gasket ..."), so they stay off the card there and in a teacher's copy.
test('no word card gives an example in a story whose reports are checked against a key', () => {
    const { V, scenarios } = realm();
    let examples = 0;
    for (const s of scenarios) {
        for (const scenario of [s, { ...s, ownerUid: 'teacher' }]) {
            s.locations.forEach((loc, i) => {
                const list = (loc.content && loc.content.vocabulary) || [];
                examples += list.filter((v) => v.example).length;
                const html = V.words({ currentLanguage: 'en', currentScenario: scenario, currentLocationIndex: i }, list);
                assert.doesNotMatch(html, /data-example/, `${s.id} #${i}`);
            });
        }
    }
    assert.ok(examples > 100, 'the premise: the ready stories carry examples');
    // The same words without a key do show theirs, so the key is what decides.
    const list = [{ term: 'gasket', definition: 'A seal.', example: 'The gasket is worn.' }];
    const at = (answers) => V.words({ currentLocationIndex: 0, currentScenario: { id: 'own', locations: [{},
        { writingTask: { scaffolding: { high: { template: '___', answers } } } }] } }, list);
    assert.match(at(undefined), /data-example="The gasket is worn\."/);
    assert.doesNotMatch(at([null, { accept: { en: ['worn'] } }]), /data-example/, 'a key at another station of the story counts too');
});

test('the card files cases_exclusive_info_viewed once per held role, never on a language repaint', () => {
    const { ctx, V, scenarios } = realm();
    const s = scenarios.find((x) => x.id === 'hvac-refrigeration-05');
    const calls = [];
    ctx.CASES = { trackExclusiveInfoViewed: (...a) => calls.push(a) };
    const app = {
        currentLanguage: 'en', currentRole: 'recorder', currentLocationIndex: 0, currentScenario: s, casesEnabled: true,
        _getEffectiveRoles: () => ['recorder', 'critic'], _isGuestSolo: () => false
    };
    const html = V.roleCard(app, s.locations[0]);
    assert.match(html, /Recorder \+ Critic/);
    same(calls.map((c) => c[0]), ['recorder', 'critic']);
    same(calls.map((c) => c[2]), ['exclusive_recorder', 'exclusive_critic']);
    app._retranslating = true;
    V.roleCard(app, s.locations[0]);
    assert.equal(calls.length, 2, 'no event on the EN/EL repaint');
});

test('index.html: the page loads the model and the renderer before app.js, and nothing of briefing-v2', () => {
    const index = read('ar-app/index.html');
    const at = (src) => index.indexOf('<script src="' + src + '"></script>');
    assert.ok(at('js/role-marker.js') > 0 && at('js/role-marker.js') < at('js/brief-model.js'));
    assert.ok(at('js/brief-model.js') < at('js/briefing-v3.js') && at('js/briefing-v3.js') < at('app.js'));
    assert.match(index, /<link rel="stylesheet" href="briefing-v3\.css">/);
    assert.doesNotMatch(index, /briefing-v2|perspective-facets/);
    const sw = read('ar-app/sw.js');
    for (const f of ['/briefing-v3.css', '/js/brief-model.js', '/js/briefing-v3.js']) assert.ok(sw.includes("'" + f + "'"), f + ' precached');
    assert.doesNotMatch(sw, /briefing-v2|perspective-facets/);
    const v3 = read('ar-app/js/briefing-v3.js');
    assert.doesNotMatch(v3.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, ''), /MutationObserver|prototype\.\w+\s*=[^=]|setInterval/, 'no observer, no patching, no poll');
});
