/**
 * Sentence starters follow the genre of the writing task (MV-X-38).
 *
 * One fixed diagnostic list ("The inspection revealed"...) was offered for
 * every task, a public reply to a hotel guest included. The owner's decision
 * of 18 December 2026: one list per genre (a fault or inspection report, a
 * reply to a customer or guest, an internal note), English only, the general
 * list as the fallback, offered exactly where the general list was offered
 * (the same levels, the same defaults), the same in every arm, and the same
 * list on the printed paper kit. What has to hold, on the built catalogue,
 * the real app.js methods and the kit generator's own expressions:
 *   1. the lists: eight English starters each, no fact of any station in
 *      them, and the general list unchanged;
 *   2. every built-in writing task names its genre, except the training
 *      scenario's licence form, and the two training copies agree;
 *   3. getSentenceStarters returns the task's genre's list, and the general
 *      list for a task without a genre or with an unknown one;
 *   4. the starters are offered and opened at the same levels as before,
 *      eight of them, the same in every research condition;
 *   5. the printed report sheet carries the same list, marked English on a
 *      Greek kit, at both levels.
 *
 * Fails against the unmodified tree: 5 of 5.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, hubSource, loadUmd, loadMethod, loadMV } from './source.mjs';
import { liftFunction, liftConstExpression } from '../../scripts/prescene-sources.mjs';

const APP = appSource();
const FILES = ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js'];
const W = loadUmd(FILES);
const plain = (x) => JSON.parse(JSON.stringify(x));
const scenario = (sector, id) => W.SCENARIOS_DATA[sector].scenarios.find((s) => s.id === id);
const GENERAL = ['We found that', 'The inspection revealed', 'Based on our observations', 'We recommend',
    'The finding is important because', 'The main problem is', 'To prevent the problem in future', 'The evidence shows'];

/** The task's starters, from the real getSentenceStarters on the page's window. */
function startersFor(sc, loc, win = W) {
    const get = loadMethod(APP, 'getSentenceStarters', { window: win });
    return plain(get.call({ currentScenario: sc, currentLocationIndex: loc }));
}

test('1. eight English starters per genre, no station fact, the general list unchanged', () => {
    const lists = { report: [], reply: [], note: [], general: [] };
    lists.general = plain(W.getSentenceStartersForTask(null));
    for (const g of ['report', 'reply', 'note']) lists[g] = plain(W.getSentenceStartersForTask({ genreFamily: g }));
    assert.deepEqual(lists.general, GENERAL);
    for (const [g, list] of Object.entries(lists)) {
        assert.equal(list.length, 8, g);
        assert.equal(new Set(list).size, 8, g + ': no repeats');
        for (const s of list) {
            assert.match(s, /^[A-Z][A-Za-z ,']+$/, `${g}: "${s}" is plain English`);
            assert.ok(!/\d/.test(s), `${g}: "${s}" names no number`);
        }
    }
    assert.notDeepEqual(lists.reply, lists.general);
    assert.notDeepEqual(lists.note, lists.general);
    assert.ok(lists.reply.includes('Thank you for') && lists.reply.includes('We are sorry that'), 'a reply thanks and apologises');
    assert.ok(lists.note.includes('This must be done by') && lists.note.includes('The person responsible is'), 'a note gives owners and deadlines');
    // No station's own words: no character's name and no technical term of the
    // catalogue's vocabulary (its terms of more than one word; a single word
    // such as "evidence" is everyday English, and the general list has it).
    const banned = new Set();
    for (const sector of Object.values(W.SCENARIOS_DATA)) {
        for (const sc of sector.scenarios) {
            for (const c of sc.characters || []) String(c.name || '').split(/\s+/).forEach((n) => n.length > 2 && banned.add(n.toLowerCase()));
            for (const loc of sc.locations) {
                for (const v of ((loc.content && loc.content.vocabulary) || loc.vocabulary || [])) {
                    if (/\s/.test(v.term.trim())) banned.add(v.term.toLowerCase());
                }
            }
        }
    }
    assert.ok(banned.size > 100, 'the premise: names and terms to check against');
    for (const list of Object.values(lists)) {
        for (const s of list) {
            const words = ' ' + s.toLowerCase().replace(/[^a-z ]/g, '') + ' ';
            for (const t of banned) assert.ok(!words.includes(' ' + t + ' '), `"${s}" holds "${t}"`);
        }
    }
    // A copy: a caller changing it does not change the next task's list.
    const copy = W.getSentenceStartersForTask({ genreFamily: 'note' });
    copy.length = 0;
    assert.equal(W.getSentenceStartersForTask({ genreFamily: 'note' }).length, 8);
});

test('2. every built-in task names its genre, but the training licence form', () => {
    const untagged = [];
    const byId = {};
    for (const sector of Object.keys(W.SCENARIOS_DATA)) {
        for (const sc of W.SCENARIOS_DATA[sector].scenarios) {
            sc.locations.forEach((loc, i) => {
                const g = loc.writingTask && loc.writingTask.genreFamily;
                if (!g) untagged.push(`${sector}:${sc.id}/${i}`);
                else assert.ok(['report', 'reply', 'note'].includes(g), `${sc.id}/${i}: ${g}`);
                const key = `${sc.id}/${i}`;
                if (key in byId) assert.equal(g, byId[key], key + ': the two training copies agree');
                byId[key] = g;
            });
        }
    }
    assert.deepEqual(untagged, ['hvac-refrigeration:week0-ministry-01/1', 'tourism:week0-ministry-01/1']);
    // Spot checks of the classification.
    assert.equal(byId['hvac-refrigeration-01/0'], 'report');
    assert.equal(byId['hvac-refrigeration-01/1'], 'reply');
    assert.equal(byId['hvac-refrigeration-x1/1'], 'reply');
    assert.equal(byId['tourism-x1/0'], 'reply');
    assert.equal(byId['tourism-x1/1'], 'note');
    assert.equal(byId['tourism-03/0'], 'report');
    assert.equal(byId['hvac-refrigeration-04/0'], 'note');
    assert.equal(byId['tourism-04/1'], 'note');
});

test('3. getSentenceStarters returns the genre\'s list, else the general one', () => {
    const reply = startersFor(scenario('tourism', 'tourism-x1'), 0);
    assert.equal(reply[0], 'Thank you for');
    assert.deepEqual(reply, plain(W.getSentenceStartersForTask({ genreFamily: 'reply' })));
    assert.deepEqual(startersFor(scenario('tourism', 'tourism-04'), 0), plain(W.getSentenceStartersForTask({ genreFamily: 'note' })));
    const report = startersFor(scenario('hvac-refrigeration', 'hvac-refrigeration-01'), 0);
    assert.deepEqual(report, plain(W.getSentenceStartersForTask({ genreFamily: 'report' })));
    assert.equal(report[0], 'We found that', 'a report opens on the finding');
    // The legacy week 5 station, after the shape repair, keeps its genre.
    const norm = loadUmd(['ar-app/js/scenario-normalize.js']).MARSVET_normalizeScenarioShape;
    const legacy = norm(plain(scenario('hvac-refrigeration', 'hvac-refrigeration-05')));
    assert.deepEqual(startersFor(legacy, 1), plain(W.getSentenceStartersForTask({ genreFamily: 'report' })));
    // No genre, an unknown genre, a teacher's task: the general list.
    assert.deepEqual(startersFor(scenario('tourism', 'week0-ministry-01'), 1), GENERAL);
    const own = { id: 'teacher-own', locations: [{ writingTask: { instruction: { en: 'Write.' } } }, { writingTask: { genreFamily: 'poem' } }] };
    assert.deepEqual(startersFor(own, 0), GENERAL);
    assert.deepEqual(startersFor(own, 1), GENERAL);
    assert.deepEqual(startersFor(own, 5), GENERAL, 'no location at all');
});

test('4. offered and opened at the same levels as before, eight, in every condition', () => {
    const RC = loadUmd(['ar-app/js/research-config.js']).ResearchConfig;
    const resolve = (sc, loc, level, cefr, condition) => {
        const win = loadUmd(FILES);
        win.ResearchConfig = RC;
        win.ConditionSystem = { getCondition: () => condition };
        const logged = [];
        win.LA = { trackScaffoldingIntensityDelivered: (l, d) => logged.push(plain(d)) };
        const store = { getItem: (k) => (k === 'marsvet-class-cefr-level' ? cefr : null) };
        const scope = { window: win, localStorage: store };
        const app = {
            currentScenario: sc, currentLocationIndex: loc,
            getSentenceStarters: loadMethod(APP, 'getSentenceStarters', scope),
            getStudentCEFRLevel: loadMethod(APP, 'getStudentCEFRLevel', scope),
        };
        const state = loadMethod(APP, '_resolveWritingSupports', scope)
            .call(app, level, sc.locations[loc].writingTask.scaffolding[level]);
        return { allowed: state.allowed.sentenceStarters, shown: state.shown.sentenceStarters,
            starters: plain(state.starters), count: logged[0].sentenceStartersCount };
    };
    const x1 = scenario('tourism', 'tourism-x1');
    const t04 = scenario('tourism', 'tourism-04');
    for (const condition of ['AR_ASYMMETRIC', 'AR_SYMMETRIC', null]) {
        // HIGH, weeks 1-3 profile: open at A1 and A2, on request at B1, closed and offered at B2.
        const shownHigh = ['A1', 'A2', 'B1', 'B2'].map((c) => resolve(x1, 0, 'high', c, condition));
        assert.deepEqual(shownHigh.map((s) => s.shown), [true, true, false, false], condition + ': HIGH defaults');
        for (const s of shownHigh) {
            assert.equal(s.allowed, true);
            assert.equal(s.count, 8);
            assert.equal(s.starters[0], 'Thank you for');
        }
        // LOW, weeks 4-6: the scenario's variant opens them at B1 too.
        const shownLow = ['A1', 'B1', 'B2'].map((c) => resolve(t04, 0, 'low', c, condition));
        assert.deepEqual(shownLow.map((s) => s.shown), [true, true, false], condition + ': LOW defaults');
        assert.ok(shownLow.every((s) => s.count === 8 && s.starters[0] === 'The current situation is'));
    }
});

test('5. the printed report sheet carries the same list, at both levels', () => {
    const HUB = hubSource();
    const GEN = liftFunction(HUB, 'generateCaseMats').body;
    assert.match(liftConstExpression(HUB, 'CM_LABELS'), /starters: +\{ en: 'Sentence starters', el: 'Φράσεις για να ξεκινήσετε' \}/);
    const esc = liftFunction(HUB, 'mcV2Escape').text;
    const panelAt = GEN.indexOf('${taskStarters.length ?');
    assert.ok(panelAt > 0, 'the report sheet has the panel');
    const panel = GEN.slice(panelAt + 2, GEN.indexOf("''}", panelAt) + 2);
    const sheet = new Function('MV', 'window', 'cardLang', 'task', 'notesOnly',
        `${esc}
        const tl = ${liftConstExpression(GEN, 'tl')};
        const L = (k) => k;
        const enLang = ${liftConstExpression(GEN, 'enLang')};
        const taskStarters = ${liftConstExpression(GEN, 'taskStarters')};
        return ${panel};`);
    const MV = loadMV();
    const reply = scenario('tourism', 'tourism-x1').locations[0].writingTask;
    const items = (html) => [...html.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]);
    const en = sheet(MV, W, 'en', reply);
    assert.deepEqual(items(en), plain(W.getSentenceStartersForTask(reply)));
    assert.doesNotMatch(en, /lang="en"/, 'an English kit needs no mark');
    const el = sheet(MV, W, 'el', reply);
    assert.match(el, /<ul lang="en">/, 'a Greek kit marks the English');
    assert.deepEqual(items(el), items(en), 'the starters stay English');
    // The panel does not depend on the level: the kit prints it for the form and for the lines.
    assert.doesNotMatch(liftConstExpression(GEN, 'taskStarters'), /scaffoldLevel/);
    assert.equal(sheet(MV, {}, 'en', reply), '', 'no lists on the page, no panel');
    assert.equal(sheet(MV, W, 'en', reply, true), '', 'a station with team notes only has no panel');
});
