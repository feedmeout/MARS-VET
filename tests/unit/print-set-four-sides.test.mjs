/**
 * The printed set: a team gets four sides of A4 for each station, never more,
 * and all it needs is on them.
 *
 * The owner printed one set of the old kit at random: 23 pages for one team,
 * most of them empty or half a sheet, because a sheet was taller than the paper
 * and the browser broke it in two. The owner's rule for its successor: at most four
 * sides a station, two sheets printed on both sides.
 *
 *   side 1  the case: situation, the four steps, the picture, the points
 *   side 2  the team report: the decision, the task, the form, the words for it
 *   3 + 4   the second sheet. Per role, it is cut into the four role cards,
 *           front and back; the same for all, it stays whole on the table
 *   and one sheet for the teacher, printed once: how to use the set and mark the
 *   reports, and on its back the answers. An observer sheet comes behind it for the classes that are
 *   observed.
 *
 * These tests run the hub's own generator for every built-in scenario, in both
 * languages and both versions (print-set.mjs), and read the finished sheets:
 *   - the number, the order and the labels of the sides;
 *   - the points: numbered as in the app, on the picture with a line to the
 *     object, and at each question;
 *   - who reads what: a point that only some roles see is on their cards and
 *     nowhere else; what everybody sees is asked once, on the shared side, with a
 *     box for each role; the shared version speaks of no private card;
 *   - that nothing a team needs went with the sheets that went: each station's
 *     words, the decisions, the form, the answers, the teacher's key;
 *   - the two print buttons and what each prints.
 * That each side fits its paper is measured in a browser
 * (tests/e2e/print-set.spec.mjs).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource, repoSource, loadUmd, fn } from './source.mjs';
import { liftConstExpression } from '../../scripts/prescene-sources.mjs';
import {
    printSet, catalogue, normalized, sheetOf, cardOf, textOf, all, asked, answered, numbered, sees, gated, judgement, labels, blocks, formKey,
} from './print-set.mjs';

const HUB = hubSource();
const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const LANGS = ['en', 'el'];
const MECHANISMS = ['ASYMMETRIC', 'SYMMETRIC'];
const LABEL = labels();
const NAMES = Object.fromEntries(Object.entries(new Function(`return (${liftConstExpression(HUB, 'CM_ROLE_META')});`)()).map(([role, meta]) => [role, meta.label]));
const SCENARIOS = catalogue();
const hotspotsOf = (location) => (location.content || {}).hotspots || [];
const tl = (v, lang) => (typeof v === 'string' ? v : (v && (v[lang] || v.en || v.el)) || '');
/** The paper wording of a text about the app's view, as the sheets print it. */
const paper = (s) => textOf(String(s)).replace(/Use AR view/gi, 'Use the printed scene').replace(/the AR view|AR view/gi, 'the printed scene')
    .replace(/προβολή AR/g, 'τυπωμένη σκηνή').replace(/the DECIDE button asks everyone/, 'everyone is asked').replace(/το κουμπί ΑΠΟΦΑΣΗ ρωτά όλους/, 'ρωτάμε όλους')
    .replace(/\u00a0/g, ' ');
/** What an option of a decision leads to, as the app says it after the vote. */
const outcome = (dp, option, lang) => paper(tl(option.consequence || option.consequences || (dp.feedbackByOptionId || {})[option.id], lang));
/** The choice the app counts as right: `correctAnswer` where the decision has one, else the option marked `isOptimal`. */
const isRight = (dp, o) => (typeof dp.correctAnswer === 'string' ? o.id === dp.correctAnswer : o.isOptimal === true);
/** Weeks 0 to 3 and the library print the report as a form with blanks, weeks 4 to 6 as lines. */
const hasForm = (scenario) => scenario.week <= 3 || /-x\d/.test(scenario.id);
/** The decisions a station prints, as the generator hands them out. */
const decisionsAt = (scenario, location, i) => (scenario.decisionPoints || (location.content || {}).decisionPoints || [])
    .filter((dp) => { const at = dp.location || dp.locationId; return !at || at === location.id || String(at) === String(i + 1); });

/** Every set of the catalogue, made once. */
const SETS = [];
for (const scenario of SCENARIOS) {
    for (const lang of LANGS) {
        for (const mechanism of MECHANISMS) {
            SETS.push({ scenario: normalized(scenario), lang, mechanism, where: `${scenario.id} ${lang} ${mechanism}`, set: await printSet(scenario, { lang, mechanism }) });
        }
    }
}
const kinds = (set) => set.map((s) => [s.kind, s.station || '', s.face].filter(Boolean).join(' '));

// ── The sides ───────────────────────────────────────────────────────────────

test('every set is four sides a station and one sheet for the teacher, in the order they are printed', () => {
    assert.equal(SETS.length, SCENARIOS.length * 4);
    for (const { scenario, mechanism, set, where } of SETS) {
        const second = mechanism === 'SYMMETRIC' ? 'evidence' : 'cards';
        const want = scenario.locations.flatMap((loc, i) => [`case ${i + 1}`, `report ${i + 1}`, `${second} ${i + 1} front`, `${second} ${i + 1} back`]);
        // Case and report share a sheet, and so do front and back: always an
        // even number before the teacher's sheet, so both-sided printing holds.
        assert.deepEqual(kinds(set), [...want, 'teacher front', 'teacher back'], where);
    }
});

test('a story of the teacher\'s own keeps the rule, whatever it lacks: one station or five, no picture, no text', async () => {
    const bare = (id) => ({ id, name: 'Kitchen' });
    for (const n of [1, 5]) {
        for (const mechanism of MECHANISMS) {
            const scenario = { id: 'custom-1', name: 'My story', week: 2, locations: Array.from({ length: n }, (x, i) => bare('loc-' + i)) };
            const set = await printSet(scenario, { mechanism });
            // Nothing is asked, so the teacher's sheet has no answers to give.
            assert.equal(set.length, 4 * n + 1, `${n} station(s), ${mechanism}`);
            for (const s of set) assert.doesNotMatch(s.text, /undefined|null|NaN|\[object/, `${n} ${mechanism} ${s.kind}`);
            // And the steps name only what is on the sheets.
            const steps = all(set[0].html, 'cm-step').join(' '), front = set[4 * n].text;
            for (const key of ['tReportH', 'tFreeH', 'tDecideAt', 'tDecide', 'tSeat']) assert.ok(!front.includes(LABEL[key].en.split('{')[0]), `${mechanism}: ${key}`);
            for (const key of ['doCover', 'doLook', 'doTick', 'doEvery', 'doLearned', 'doDecide', 'doCardSides', 'doCompare']) assert.ok(!steps.includes(LABEL[key].en), `${mechanism}: ${key}`);
            assert.ok(steps.includes(LABEL.doTurn.en));
            assert.doesNotMatch(set[1].text, new RegExp(LABEL.q1.en.slice(0, 20)), 'no point to have done');
        }
    }
    // A story of the teacher's own may have no week: the set prints none.
    const set = await printSet({ id: 'custom-1', name: 'My story', locations: [bare('a')] }, {});
    assert.equal(all(sheetOf(set, 'case', 1).html, 'cm-title')[0], 'KitchenMy story');
    assert.equal(textOf(cardOf(set, 1, 'critic').front).startsWith('🔍 CriticStation 1 · My story'), true);
});

test('each side says where it belongs, and each sheet carries its language', () => {
    const side = { case: [1, 'sideCase'], report: [2, 'sideReport'], 'cards front': [3, 'sideCards'], 'cards back': [4, 'sideCardsBack'], 'evidence front': [3, 'sideShared'], 'evidence back': [4, 'sideSharedBack'] };
    for (const { scenario, set, lang, where } of SETS) {
        for (const s of set) {
            assert.equal(s.lang, lang, where);
            const foot = all(s.html, 'cm-foot')[0];
            const [n, what] = side[`${s.kind} ${s.face}`.trim()] || [];
            if (!n) { assert.equal(foot, LABEL.sideTeacher[lang], where); continue; }
            if (s.kind === 'cards') {
                const heads = all(s.html, 'cm-role');
                const line = `${LABEL.station[lang]} ${s.station} · ${tl(scenario.name, lang).split(': ')[0]}`;
                assert.equal(heads.length, 4, where);
                for (const head of heads) assert.ok(head.endsWith(line), `${where} ${s.face}: ${head}`);
            }
            // The report's side says to decide where there is something to decide.
            const decide = s.kind === 'report' && decisionsAt(scenario, scenario.locations[s.station - 1], s.station - 1).length;
            assert.equal(foot, `${LABEL.side[lang].replace('{s}', s.station).replace('{n}', n)} · ${LABEL[decide ? 'sideDecide' : what][lang]}`, where);
        }
    }
});

test('the case tells the four steps, with the app\'s shares of the station\'s time', () => {
    for (const { scenario, lang, mechanism, set, where } of SETS) {
        const times = [];
        scenario.locations.forEach((loc, i) => {
            const at = `${where} station ${i + 1}`, page = sheetOf(set, 'case', i + 1);
            const minutes = Number(/⏱ (\d+)/.exec(all(page.html, 'cm-place')[0])[1]);
            times.push(minutes);
            const steps = all(page.html, 'cm-step');
            const names = ['step1', mechanism === 'SYMMETRIC' ? 'stepCompare' : 'step2', 'step3', 'step4'].map((k) => LABEL[k][lang]);
            const mins = steps.map((s) => Number(/ (\d+)′/.exec(s)[1]));
            assert.deepEqual(steps.map((s) => s.slice(0, s.indexOf('′') + 1)), names.map((name, k) => `${LABEL.step[lang]} ${k + 1}: ${name} ${mins[k]}′`), at);
            assert.equal(mins.reduce((a, b) => a + b), minutes, `${at}: together the station's time`);
            if (minutes === 20) assert.deepEqual(mins, [4, 7, 4, 5], at);
            // The answers are on these sheets too: covered first of all.
            assert.ok(steps[0].slice(steps[0].indexOf('′') + 1).startsWith(LABEL.doCover[lang]), at);
            // The step that ends on this side says what waits on the next.
            const decide = decisionsAt(scenario, loc, i).length > 0;
            assert.equal(steps[2].includes(LABEL.doDecide[lang]), decide, at);
            assert.equal(steps[3].includes(LABEL.doTurn[lang]), !decide, at);
        });
        assert.equal(times.reduce((a, b) => a + b), scenario.estimatedDuration, where);
        const teacher = sheetOf(set, 'teacher', 0, 'front').text;
        if (scenario.estimatedDuration === 45) {
            assert.deepEqual(times, [23, 22], where);
            times.forEach((m, i) => assert.ok(teacher.includes(`${LABEL.station[lang]} ${i + 1} · ${m} ${LABEL.min[lang]}`), where));
        }
    }
});

test('every point stands on the picture under its number, with a line to its object, and the numbers run on', () => {
    let points = 0;
    for (const { scenario, set, where } of SETS) {
        scenario.locations.forEach((loc, i) => {
            const page = sheetOf(set, 'case', i + 1), want = numbered(scenario.id, loc), at = `${where} station ${i + 1}`;
            const dots = [...page.html.matchAll(/<span class="cm-scene-dot" style="left:([\d.]+)%;top:([\d.]+)%;">(\d+)<\/span>/g)].map((m) => m.slice(1).join());
            assert.deepEqual(dots, want.map((h) => [h.x.toFixed(2), h.y.toFixed(2), h.n].join()), at);
            // The line from the number to its object: a white edge under it, so
            // that it shows on every picture, and a dot at its end.
            const path = (...values) => values.map((v) => v.toFixed(2)).join();
            const lines = [...page.html.matchAll(/<line class="is-(edge|line)" x1="([\d.]+)%" y1="([\d.]+)%" x2="([\d.]+)%" y2="([\d.]+)%"\/>/g)].map((m) => m.slice(1).join());
            assert.deepEqual(lines, ['edge', 'line'].flatMap((k) => want.map((h) => `${k},${path(h.x, h.y, h.to.x, h.to.y)}`)), `${at}: the lines`);
            const ends = [...page.html.matchAll(/<circle cx="([\d.]+)%" cy="([\d.]+)%" r="[\d.]+mm"\/>/g)].map((m) => m.slice(1).join());
            assert.deepEqual(ends, want.map((h) => path(h.to.x, h.to.y)), `${at}: their ends`);
            assert.ok(page.html.indexOf('<img') < page.html.indexOf('cm-scene-lines') && page.html.indexOf('cm-scene-lines') < page.html.indexOf('cm-scene-dot'), `${at}: over the picture, under the numbers`);
            const rows = blocks(page.html, /<div class="cm-ev[ "][^>]*>/g).map((b) => Number(all(b, 'cm-n')[0]));
            assert.deepEqual([...rows].sort(), want.map((h) => h.n), `${at}: a line for each point`);
            assert.ok(page.text.includes(LABEL.findCue[where.includes(' el ') ? 'el' : 'en']), at);
            points += dots.length;
        });
    }
    assert.ok(points >= 140 * 4, 'points: ' + points);
});

test('no sheet prints a gap in the data or a word of the app\'s screen', () => {
    for (const { set, where } of SETS) {
        for (const s of set) {
            assert.doesNotMatch(s.text, /undefined|NaN|\[object|\bnull\b/, `${where} ${s.kind} ${s.station}`);
            assert.doesNotMatch(s.text, /AR view|προβολή AR/i, `${where} ${s.kind} ${s.station}: a paper team has no such view`);
            assert.doesNotMatch(s.text, /DECIDE button|κουμπί ΑΠΟΦΑΣΗ|Recorder types|[Ππ]ληκτρολογ/, `${where} ${s.kind} ${s.station}: nor a button or a keyboard`);
        }
    }
});

// ── Who reads what: per role ────────────────────────────────────────────────

test('per role: a point only some roles see is on their cards, and the shared sides say no more than whose it is', () => {
    let points = 0;
    for (const { scenario, lang, mechanism, set, where } of SETS.filter((x) => x.mechanism === 'ASYMMETRIC')) {
        scenario.locations.forEach((loc, i) => {
            const st = i + 1;
            const common = sheetOf(set, 'case', st).text + ' ' + sheetOf(set, 'report', st).text;
            const rows = blocks(sheetOf(set, 'case', st).html, /<div class="cm-ev cm-ev-gated[^>]*>/g).map(textOf);
            const cards = Object.fromEntries(ROLES.map((r) => [r, cardOf(set, st, r)]));
            numbered(scenario.id, loc).forEach((h) => {
                if (!gated(h)) return;
                const who = `${where} station ${st} ${h.id}`;
                const j = judgement(scenario.id, loc.id, h.id, lang);
                const row = rows.find((r) => r.startsWith(`${h.n}${LABEL[h.roleVisibility.length > 1 ? 'onCards' : 'onCard'][lang]}`));
                assert.ok(row, `${who}: its line on the case`);
                assert.deepEqual(ROLES.filter((r) => row.includes(NAMES[r][lang])), ROLES.filter((r) => sees(h, r, mechanism)), `${who}: whose it is`);
                assert.ok(row.includes(LABEL.weLearned[lang]), `${who}: and a line for what the team is told`);
                for (const secret of [paper(tl(h.label, lang)), paper(tl(h.observationPrompt, lang)), j.question, j.cloze.gloss]) {
                    if (secret && secret.length > 12) assert.ok(!common.includes(textOf(secret)), `${who}: "${secret}" is on a side everybody reads`);
                }
                for (const role of ROLES) {
                    const has = cards[role].text.includes(paper(tl(h.label, lang)));
                    assert.equal(has, sees(h, role, mechanism), `${who}: on the ${role}'s card`);
                }
                points++;
            });
        });
    }
    assert.ok(points > 200, 'points checked: ' + points);
});

test('per role: each card asks the points its role alone or with another sees, in the case\'s order, and answers each', () => {
    for (const { scenario, mechanism, set, where } of SETS.filter((x) => x.mechanism === 'ASYMMETRIC')) {
        scenario.locations.forEach((loc, i) => {
            for (const role of ROLES) {
                const want = numbered(scenario.id, loc).filter((h) => gated(h) && sees(h, role, mechanism));
                const card = cardOf(set, i + 1, role);
                assert.deepEqual(asked(card.html), want.map((h) => h.id), `${where} station ${i + 1} ${role}`);
                assert.deepEqual(answered(card.html), want.map((h) => h.id), `${where} station ${i + 1} ${role}: an answer for each`);
                assert.deepEqual(all(card.html, 'cm-n').map(Number), want.map((h) => h.n), `${where} station ${i + 1} ${role}: by the numbers of the picture`);
                // One student's box for each call, and one word to circle.
                assert.doesNotMatch(card.html, /cm-votes/, 'a card is one student\'s: no columns');
            }
        });
    }
});

test('what every role sees is asked once, on the shared side, with a box for each role', () => {
    for (const { scenario, lang, mechanism, set, where } of SETS) {
        scenario.locations.forEach((loc, i) => {
            const shared = numbered(scenario.id, loc).filter((h) => mechanism === 'SYMMETRIC' || !gated(h)).map((h) => h.id);
            const place = mechanism === 'SYMMETRIC'
                ? sheetOf(set, 'evidence', i + 1, 'front').html + sheetOf(set, 'evidence', i + 1, 'back').html
                : sheetOf(set, 'case', i + 1).html;
            assert.deepEqual(asked(place), shared, `${where} station ${i + 1}`);
            assert.deepEqual(answered(place), shared, `${where} station ${i + 1}: an answer for each`);
            const calls = shared.map((id) => judgement(scenario.id, loc.id, id, lang).options.length).reduce((a, b) => a + b, 0);
            const votes = [...place.matchAll(/<table class="cm-votes">([\s\S]*?)<\/table>/g)].map((m) => m[1]).join('');
            assert.equal((votes.match(/class="cm-tick"/g) || []).length, calls * 4, `${where} station ${i + 1}: four boxes for each call`);
        });
    }
});

test('what each role does is on that role\'s card, and in the shared set all four are on the team\'s sheet', () => {
    // It used to be a pack of cards of its own, printed once a term.
    const own = { navigator: 'missionNav', narrator: 'missionNarr', recorder: 'missionRec', critic: 'missionCrit' };
    for (const { scenario, lang, mechanism, set, where } of SETS) {
        scenario.locations.forEach((loc, i) => {
            const at = `${where} station ${i + 1}`;
            if (mechanism === 'ASYMMETRIC') {
                for (const role of ROLES) assert.deepEqual(all(cardOf(set, i + 1, role).html, 'cm-mission'), [textOf(LABEL[own[role]][lang])], `${at}: ${role}`);
                return;
            }
            // The Narrator's own card speaks of "your card": the sheet has none.
            const want = ROLES.map((role) => textOf(LABEL[role === 'narrator' ? 'symMissionNarr' : own[role]][lang]));
            assert.deepEqual(all(sheetOf(set, 'evidence', i + 1).html, 'cm-mission').sort(), want.sort(), at);
        });
    }
});

// ── Who reads what: the same for all ────────────────────────────────────────

test('the same for all: no page speaks of a private card, and every point waits for what the team agreed', () => {
    const own = ['onCard', 'onCards', 'doCard', 'doCardSides', 'doDictate', 'q2', 'yourJob', 'yourPoints', 'clueHead', 'myNotes', 'sideCards', 'sideCardsBack',
        'tGetsCards', 'tPrintTry', 'tCut', 'tWho', 'tFew', 'missionNarr'];
    for (const { scenario, lang, set, where } of SETS.filter((x) => x.mechanism === 'SYMMETRIC')) {
        const text = set.map((s) => s.text).join(' ');
        for (const key of own) assert.ok(!text.includes(textOf(LABEL[key][lang])), `${where}: "${LABEL[key][lang]}"`);
        assert.doesNotMatch(text, /(NAVIGATOR|NARRATOR|RECORDER|CRITIC) ONLY|ΜΟΝΟ (ΠΛΟΗΓΟΣ|ΑΦΗΓΗΤΗΣ|ΚΑΤΑΓΡΑΦΕΑΣ|ΚΡΙΤΙΚΟΣ)/, where);
        assert.ok(sheetOf(set, 'teacher').text.includes(LABEL.symNoCut[lang]), `${where}: nothing to cut`);
        scenario.locations.forEach((loc, i) => {
            const rows = blocks(sheetOf(set, 'case', i + 1).html, /<div class="cm-ev[ "][^>]*>/g).map(textOf);
            for (const h of numbered(scenario.id, loc)) assert.equal(rows[h.n - 1], `${h.n}${LABEL.weLearned[lang]} ${LABEL.done[lang]}`, `${where} ${h.id}: on the case`);
        });
    }
});

// ── What the sheets that went used to carry ─────────────────────────────────

test('each station\'s report carries that station\'s own words, each with its meaning, and no other station\'s', () => {
    // They were one list for the scenario, on a page of its own, cut in four:
    // a team wrote with a quarter of it in each hand. The weeks teach almost no
    // word twice, so a list belongs to its scenario, never to the course.
    for (const { scenario, lang, set, where } of SETS) {
        scenario.locations.forEach((loc, i) => {
            const words = ((loc.content || {}).vocabulary || []).filter((v) => tl(v.term, lang));
            const report = sheetOf(set, 'report', i + 1);
            assert.deepEqual(all(report.html, 'cm-wbterm'), words.map((v) => textOf(`${tl(v.term, lang)} — ${tl(v.definition, lang)}`)), `${where} station ${i + 1}`);
        });
    }
});

// Fails against the unmodified tree: 1 of 1.
test('the task\'s helper words stand on one line under those words, with their Greek on a Greek set', () => {
    // In the app they fill the word bank of a class at a lower level
    // (word-bank-every-level.test.mjs). A class on paper has the same help.
    for (const { scenario, lang, set, where } of SETS) {
        scenario.locations.forEach((loc, i) => {
            const words = loc.writingTask.helperWords.map((v) => (lang === 'el' ? `${v.term} ${v.el}` : v.term));
            const line = all(sheetOf(set, 'report', i + 1).html, 'cm-wbmore').map((t) => t.replace(/\u00a0/g, ' '));
            assert.ok(words.length, where);
            assert.deepEqual(line, [words.join(' · ')], `${where} station ${i + 1}`);
        });
        for (const s of set.filter((x) => x.kind !== 'report')) assert.doesNotMatch(s.html, /class="cm-wbmore"/, `${where}: once`);
    }
});

test('every decision stands on the report of its station, over the task, with its options lettered', () => {
    // The team shares first, then decides, then writes, as in the app.
    let decisions = 0;
    for (const { scenario, lang, set, where } of SETS) {
        for (const s of set.filter((x) => x.kind === 'report')) {
            const boxes = blocks(s.html, /<div class="cm-decision">/g), at = `${where} station ${s.station}`;
            assert.equal(boxes.length, decisionsAt(scenario, scenario.locations[s.station - 1], s.station - 1).length, at);
            for (const box of boxes) {
                const letters = all(box, 'cm-opt');
                assert.ok(letters.length >= 2, `${at}: options`);
                assert.deepEqual(letters, 'ABCDEFGH'.slice(0, letters.length).split(''), at);
                decisions++;
            }
            // One choice, or one box at a time: before the hints to the writing,
            // which speak of the outcome.
            for (const [key, n] of [['decideCue', boxes.length === 1], ['decideTurns', boxes.length > 1]]) assert.equal(s.text.includes(LABEL[key][lang]), n, `${at}: ${key}`);
            if (boxes.length) assert.ok(s.html.lastIndexOf('class="cm-decision"') < s.html.indexOf('class="cm-task"'), `${at}: before the writing`);
        }
        for (const s of set.filter((x) => x.kind !== 'report')) assert.doesNotMatch(s.html, /cm-decision/, `${where}: once`);
    }
    // 35 decision points, some at each station of their scenario; four sets each.
    assert.ok(decisions >= 35 * 4, 'decisions printed: ' + decisions);
});

test('the report has room to write: the form with its blanks drawn, or lines', () => {
    for (const { scenario, set, where } of SETS) {
        for (const s of set.filter((x) => x.kind === 'report')) {
            assert.equal(/<div class="cm-tpl">/.test(s.html), hasForm(scenario), `${where} station ${s.station}: the form in weeks 0 to 3 and the library`);
            assert.match(s.html, /<div class="cm-lines is-form"><\/div>/, `${where}: and lines to write on`);
            // The author's underscores and brackets are drawn, not printed.
            assert.doesNotMatch(s.text, /_{3,}|\[ ?\]/, `${where} station ${s.station}`);
            assert.equal(all(s.html, 'cm-sig').length, 4, 'every role signs');
        }
    }
});

test('a team keeps a station\'s report for the next one and hands them all in at the end', async () => {
    const rules = ['ruleKeep', 'ruleAll', 'ruleSign'];
    const says = (sheet, lang) => rules.filter((key) => sheet.text.includes(LABEL[key][lang]));
    for (const { scenario, lang, set, where } of SETS) {
        const last = scenario.locations.length;
        for (let k = 1; k <= last; k++) assert.deepEqual(says(sheetOf(set, 'report', k), lang), [k < last ? 'ruleKeep' : 'ruleAll'], `${where} station ${k}`);
    }
    const one = await printSet({ id: 'custom-1', name: 'My story', locations: [{ id: 'a', name: 'Kitchen' }] }, {});
    assert.deepEqual(says(sheetOf(one, 'report', 1), 'en'), ['ruleSign']);
});

test('a teacher\'s story with one report, at its last station, has notes before it and one report to sign', async () => {
    const story = { id: 'custom-shift', name: 'Shift', week: 1, locations: [
        { id: 'lab', name: 'Lab', writingTask: null, content: { introduction: 'The safe range is 2 to 3 bar.', scenario: 'The gauge reads 6 bar.' } },
        { id: 'office', name: 'Office', writingTask: { instruction: 'Give your advice.' } }
    ], decisionPoints: [
        { location: 'lab', question: 'What next?', options: ['Stop', 'Check'] },
        { location: 'office', question: 'Who writes?', options: ['You', 'We'] },
        { location: 'office', question: 'Who reads?', options: ['You', 'We'] }
    ] };
    for (const lang of LANGS) {
        for (const mechanism of MECHANISMS) {
            const set = await printSet(story, { lang, mechanism });
            const [first, notes] = set, report = set[5], teacher = set.at(-1);
            assert.ok(first.text.includes('The safe range is 2 to 3 bar. The gauge reads 6 bar.'), 'both texts of the station');
            assert.ok(all(first.html, 'cm-step')[3].includes(LABEL.doNotes[lang]));
            assert.ok(notes.text.includes('What next?'));
            assert.ok(notes.text.includes(LABEL.ruleNotes[lang]));
            assert.doesNotMatch(notes.html, /class="cm-sig"/);
            assert.match(notes.html, /<div class="cm-lines is-form"><\/div>/);
            assert.equal(all(report.html, 'cm-sig').length, 4);
            assert.ok(report.text.includes(LABEL.ruleSign[lang]));
            // Nothing is read out where the teacher gave no outcomes.
            assert.ok(report.text.includes(LABEL.decideCues[lang]));
            assert.ok(teacher.text.includes(textOf(LABEL.tGetsNotes[lang])));
            assert.ok(!teacher.text.includes(LABEL.tDecideTurns[lang]));
        }
    }
});

test('the teacher reads the outcome out after each box where a station has more than one', () => {
    for (const { scenario, lang, set, where } of SETS) {
        const more = scenario.locations.some((l, i) => decisionsAt(scenario, l, i).length > 1);
        assert.equal(set.some((s) => s.kind === 'teacher' && s.text.includes(LABEL.tDecideTurns[lang])), more, where);
    }
});

test('a Greek report side says that the report is written in English, once, as the app does over its form', async () => {
    for (const { lang, set, where } of SETS) {
        for (const s of set.filter((x) => x.kind === 'report')) {
            const task = all(s.html, 'cm-task')[0];
            assert.equal((task.match(/στα αγγλικά/gi) || []).length, lang === 'el' ? 1 : 0, `${where} station ${s.station}`);
            assert.ok(!task.includes(LABEL.writeEnglish.en), where);
        }
    }
    // A teacher's own form in Greek asks for Greek.
    const own = JSON.parse(JSON.stringify(SCENARIOS.find((s) => s.id === 'hvac-refrigeration-01')));
    own.locations[0].writingTask.scaffolding.high.template = 'ΑΝΑΦΟΡΑ\n\nΤι βρήκαμε: _______________';
    const set = await printSet(own, { lang: 'el' });
    assert.deepEqual([1, 2].map((k) => sheetOf(set, 'report', k).text.includes(LABEL.writeEnglish.el)), [false, true]);
    // The form can stand alone, without a separate task sentence.
    const writingTask = { scaffolding: { high: { template: 'Report\nReading: __________' } } };
    const form = await printSet({ id: 'custom-form', week: 1, locations: [{ id: 'a', name: 'Lab', writingTask }] }, { lang: 'el' });
    assert.ok(sheetOf(form, 'report', 1).text.includes(LABEL.writeEnglish.el));
});

test('the teacher\'s sheet has every answer to the checks and the decisions on its back, and none on its front', () => {
    let choices = 0, open = 0;
    for (const { scenario, lang, set, where } of SETS) {
        const [front, back] = ['front', 'back'].map((face) => sheetOf(set, 'teacher', 0, face));
        const page = back.text.replace(/\u00a0/g, ' ');
        assert.doesNotMatch(front.html, /cm-key/, where);
        scenario.locations.forEach((loc, i) => {
            for (const h of hotspotsOf(loc)) {
                const j = judgement(scenario.id, loc.id, h.id, lang);
                assert.ok(page.includes(paper(j.options.find((o) => o.ok).label)), `${where} ${h.id}: the call`);
                assert.ok(page.includes(paper(j.cloze.sentence)), `${where} ${h.id}: the sentence`);
            }
            for (const role of ROLES) {
                const detail = tl((((loc.content || {}).narrativePerspectives || {})[role] || {}).keyDetail, lang);
                if (detail) assert.ok(page.includes(paper(detail)), `${where} ${role}: the key detail`);
            }
            // A decision: the right choice, where there is one, and what each
            // choice leads to, which the app says after the vote and no
            // student's sheet does.
            for (const dp of decisionsAt(scenario, loc, i)) {
                const right = dp.options.find((o) => isRight(dp, o));
                dp.options.forEach((o, k) => {
                    const leads = outcome(dp, o, lang), letter = 'ABCDEFGH'[k];
                    assert.ok(leads, `${where} ${dp.id} ${letter}: an outcome is written`);
                    assert.ok(page.includes(o === right ? `✓ ${letter}. ${paper(tl(o.text || o.label, lang))} — ${leads}` : `${letter}. ${leads}`), `${where} ${dp.id} ${letter}: ${leads}`);
                    for (const s of set.filter((x) => x.kind !== 'teacher')) assert.ok(!s.text.replace(/\u00a0/g, ' ').includes(leads), `${where} ${dp.id} ${letter}: on a student's ${s.kind}`);
                    choices++;
                });
                if (!right) { assert.ok(page.includes(LABEL.tOpen[lang]), `${where} ${dp.id}: no single right answer, and the sheet says so`); open++; }
            }
        });
        const at = scenario.locations.map((loc, i) => (decisionsAt(scenario, loc, i).length ? i + 1 : 0)).filter(Boolean);
        assert.equal(front.text.includes(LABEL.tDecide[lang]), at.length > 0, `${where}: when to read it out`);
        assert.equal(front.text.includes(LABEL.tDecideAt[lang].replace('{s}', at.join(', '))), at.length > 0 && at.length < scenario.locations.length, `${where}: and where, if not at each station`);
    }
    assert.ok(choices >= 35 * 2 * 4 && open > 0, `choices ${choices}, without a right one ${open}`);
});

test('the teacher\'s sheet says what each blank of the form expects, in the words of the hub\'s Grading', () => {
    // A report on paper has no Grading pane beside it. A blank without a single
    // right answer is not on the list; without a form, the sheet says what to
    // look for.
    let rows = 0;
    for (const { scenario, lang, set, where } of SETS) {
        const front = sheetOf(set, 'teacher', 0, 'front');
        for (const key of ['tReportH', 'tReport']) assert.equal(front.text.includes(LABEL[key][lang]), hasForm(scenario), `${where}: ${key}`);
        for (const key of ['tFreeH', 'tFree']) assert.equal(front.text.includes(LABEL[key][lang]), !hasForm(scenario), `${where}: ${key}`);
        const tables = [...front.html.matchAll(/<table( lang="en")?>([\s\S]*?)<\/table>/g)];
        assert.equal(tables.length, hasForm(scenario) ? scenario.locations.length : 0, where);
        tables.forEach(([, english, table], i) => {
            const want = formKey(scenario.locations[i]).rows.filter((r) => !r.open), at = `${where} station ${i + 1}`;
            assert.equal(Boolean(english), lang === 'el', `${at}: the report's English, marked so on a Greek sheet`);
            const got = [...table.matchAll(/<tr><td>([\s\S]*?)<\/td><td>([\s\S]*?)<\/td><\/tr>/g)].map((m) => [textOf(m[1]), textOf(m[2])]);
            assert.equal(got.length, want.length, at);
            got.forEach(([name, words], k) => {
                const label = want[k].label.replace(/\([^()]*(\)|$)/g, ' ').replace(/\s+/g, ' ').trim(), accepted = want[k].expected.split(' / ');
                assert.ok(name.replace(/^… /, '').length >= 2 && name.length <= 38 && label.includes(name.replace(/^… /, '')), `${at}: "${name}" for "${want[k].label}"`);
                const list = words.split(' / ');
                assert.equal(list[0], accepted[0], `${at} ${name}`);
                assert.ok(list.every((w) => accepted.includes(w)) && (list.length === 1 || words.length <= 28), `${at} ${name}: ${words}`);
                rows++;
            });
        });
    }
    assert.ok(rows > 700, 'blanks: ' + rows);
});

test('the short report key keeps the night manager’s extension from the Narrator', () => {
    for (const { scenario, set, where } of SETS.filter(s => s.scenario.id === 'tourism-01')) {
        const row = formKey(scenario.locations[0]).rows.find(r => r.label === 'Contact the guest must receive');
        assert.ok(row.expected.includes('501'), where);
        assert.match(sheetOf(set, 'teacher', 0, 'front').html, /Contact the guest must receive<\/td><td>[^<]*\b501\b/, where);
    }
});

test('repeated report blanks show enough examples for the sequence and the timeline', () => {
    for (const { scenario, set, where } of SETS) {
        const key = sheetOf(set, 'teacher', 0, 'front').html;
        if (scenario.id === 'tourism-02') {
            const failures = [...key.matchAll(/Failure \d<\/td><td>([^<]+)/g)].map(m => m[1]);
            assert.equal(new Set(failures).size, 4, where);
            assert.match(failures.join(' '), /Athena/, where);
        }
        if (scenario.id === 'tourism-03') {
            for (const time of ['11:15', '13:45']) assert.match(key, new RegExp(`Next confirmed fact</td><td>[^<]*${time}`), where);
            assert.match(key, /Latest confirmed fact<\/td><td>[^<]*14:00 \/ 13:45/, where);
        }
    }
});

test('the teacher\'s sheet tells how to print this very set', () => {
    for (const { scenario, lang, set, where } of SETS) {
        const text = sheetOf(set, 'teacher', 0, 'front').text, sides = scenario.locations.length * 4;
        assert.ok(text.includes(LABEL.tPrint[lang].replace('{n}', sides)), where);
        const pages = Array.from({ length: sides }, (x, i) => i + 1), every = (rest) => pages.filter((p) => p % 2 === rest).join(', ');
        assert.ok(text.includes(LABEL.tPrintOne[lang].replace('{o}', every(1)).replace('{e}', every(0))), where);
        assert.ok(set.slice(0, sides).every((s) => s.kind !== 'teacher') && set[sides].kind === 'teacher', `${where}: and those are the pages`);
    }
});

test('the teacher\'s sheet says who holds what in a team of four, three and two, the sizes the platform allows', () => {
    const { TeamManager } = loadUmd('ar-app/js/team-manager.js', { document: { addEventListener() {} }, localStorage: { getItem: () => null } });
    const sizes = [...TeamManager.getAllowedSizes()].sort();
    for (const key of ['tWho', 'symWho']) {
        assert.deepEqual([...LABEL[key].en.matchAll(/(\d) students:/g)].map((m) => Number(m[1])).sort(), sizes, key);
        assert.deepEqual([...LABEL[key].el.matchAll(/(\d) μαθητές:/g)].map((m) => Number(m[1])).sort(), sizes, key);
    }
});

test('the observer sheet comes behind the teacher\'s, and only for a class that is observed', async () => {
    const s = SCENARIOS[0];
    const plain = await printSet(s, {});
    const observed = await printSet(s, { observer: true });
    assert.deepEqual(kinds(observed), [...kinds(plain), 'observer']);
    const five = { id: 'custom-2', name: 'Five', week: 1, locations: Array.from({ length: 5 }, (x, i) => ({ id: 'l' + i, name: 'Room ' + (i + 1) })) };
    assert.equal((await printSet(five, { observer: true })).filter((x) => x.kind === 'observer').length, 3, 'two stations to a side');
    // The hub asks for it in research mode, or when a class is pinned to a paper arm.
    const ask = (research, pins) => new Function('mcResearchModeOn', 'getConditionAssignments', `${fn(HUB, 'pmWantsObserverSheet')}; return pmWantsObserverSheet();`)(() => research, () => pins);
    assert.equal(ask(false, {}), false);
    assert.equal(ask(false, { A: 'AR_SYMMETRIC' }), false);
    assert.equal(ask(false, { A: { condition: 'PAPER_SYMMETRIC' } }), true);
    assert.equal(ask(false, { A: 'PAPER_ASYMMETRIC' }), true);
    assert.equal(ask(true, null), true);
});

test('the study data says from when a paper team holds the new sheets, and what is different on them', () => {
    const win = {};
    new Function('window', repoSource('ar-app/analytics/export-seams.js'))(win);
    const seam = win.MARSVET_exportSeams().knownDiscontinuities.find((s) => s.id === 'PAPER-FOUR-SIDES');
    assert.ok(seam, 'the change is written down in the export');
    assert.deepEqual(seam.affectedConditions, ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC']);
    for (const said of [/four sides of A4/, /stand on the picture as numbers, in the order of the AR rings, each beside its object with a line to it/, /label now stands with the answers/, /asked once/,
        /the words expected in the blanks of the report form/, /shares one evidence sheet/, /words stand beside the report/,
        /of 20 minutes, 4 to check, 7 to share, 4 to connect and decide and 5 to write; before, 5, 8, 4 and 3/, /what it leads to, to read out when every team has chosen/, /No authored text changed/]) assert.match(seam.summary, said);
    assert.match(seam.boundaryNote, /print date/);
});

// ── A teacher's own story and photo ─────────────────────────────────────────

test('a point the teacher adds to a ready story has no number on the picture, and the ready ones keep theirs', async () => {
    const ready = SCENARIOS.find((s) => s.id === 'hvac-refrigeration-01'), own = JSON.parse(JSON.stringify(ready));
    own.locations[0].content.hotspots.unshift({ id: 'mine', label: 'The broken lamp', observationPrompt: 'Look up.', roleVisibility: [] });
    const picture = (set) => [...sheetOf(set, 'case', 1).html.matchAll(/<(?:span class="cm-scene-dot"|line|circle)[^>]*>\d*/g)].map((m) => m[0]);
    const questions = (set) => set.filter((s) => s.station === 1).map((s) => blocks(s.html, /<div class="cm-check[ "][^>]*>/g).reduce((html, b) => html.replace(b, ''), s.html)).map(textOf).join(' ');
    for (const mechanism of MECHANISMS) {
        const [before, after] = [await printSet(ready, { mechanism }), await printSet(own, { mechanism })];
        assert.ok(picture(before).length > 0);
        assert.deepEqual(picture(after), picture(before), `${mechanism}: the picture is as it was`);
        const n = hotspotsOf(ready.locations[0]).length + 1;
        assert.ok(sheetOf(after, 'case', 1).text.includes(`${n}The broken lamp — Look up.`), `${mechanism}: the new one comes last, with its label`);
        // So the team is not sent to look for each number in the picture.
        assert.deepEqual([before, after].map((set) => ['findCue', 'findSome'].filter((key) => sheetOf(set, 'case', 1).text.includes(LABEL[key].en))), [['findCue'], ['findSome']], mechanism);
        for (const h of hotspotsOf(ready.locations[0])) assert.ok(!questions(after).includes(tl(h.label, 'en')), `${mechanism} ${h.id}: its label waits for the answers`);
    }
});

test('the right choice is the one the app counts, and a station\'s own decisions print when the story has none', async () => {
    const options = [{ id: 'a', text: 'Stop', consequence: 'It stops.' }, { id: 'b', text: 'Go', isOptimal: true, consequence: 'It goes.' }];
    const story = (decisionPoints, own) => ({ id: 'custom-5', name: 'Own', week: 2, decisionPoints, locations: [{ id: 'k', name: 'Room', content: { decisionPoints: own } }] });
    const key = async (extra) => sheetOf(await printSet(story([{ id: 'd', prompt: 'What now?', options, ...extra }])), 'teacher', 0, 'back').text;
    assert.match(await key({}), /What now\? A\. It stops\. ✓ B\. Go — It goes\. For the teacher/);
    assert.match(await key({ correctAnswer: 'a' }), /✓ A\. Stop — It stops\. B\. It goes\. For the teacher/, 'correctAnswer goes before isOptimal');
    assert.match(await key({ options: options.map(({ isOptimal, ...o }) => o) }), /What now\? No single right answer/);
    for (const none of [undefined, []]) {
        assert.match(sheetOf(await printSet(story(none, [{ id: 'd', prompt: 'And here?', options }])), 'report', 1).text, /And here\? AStop BGo/);
    }
});

test('a teacher sees which choices have no outcome, even when none has one', async () => {
    for (const lang of LANGS) {
        const options = ['Stop', 'Restart', 'Check', 'Replace'].map((text, i) => ({ id: 'opt' + i, text }));
        const story = { id: 'custom-pump', name: 'Pump', week: 1, locations: [{ id: 'a', name: 'Room' }],
            decisionPoints: [{ id: 'd', question: 'What next?', options }] };
        const open = await printSet(story, { lang });
        assert.equal(open.length, 5);
        assert.ok(open[4].text.includes(LABEL.tOpen[lang]));
        assert.ok(!open[4].text.includes(LABEL.tDecide[lang]));
        options[2].isOptimal = true;
        options[2].consequence = 'You find the fault.';
        const set = await printSet(story, { lang });
        assert.equal(set.length, 6);
        assert.ok(set[4].text.includes(LABEL.tDecide[lang]));
        assert.ok(set[5].text.includes('✓ C. Check — You find the fault. D. ' + LABEL.tNoOutcome[lang]));
        assert.equal(set[1].text, open[1].text);
    }
});

test('a photo scene: a numbered dot for each point, and a private point only on its roles\' cards, with its word', async () => {
    const scenario = {
        id: 'custom-3', name: 'Kitchen', week: 1, locations: [{ id: 'k', name: 'Kitchen', customSceneId: 'x',
            content: { vocabulary: [{ term: 'valve', definition: 'A part that opens and closes.' }] } }],
    };
    const customScenes = { 'custom-3/k': { image: 'data:image/png;base64,AAAA', imageW: 400, imageH: 600, hotspots: [
        { n: 1, id: 'a', x: 10, y: 20, label: 'The label', observation: 'Read it.' },
        { n: 2, id: 'b', x: 50, y: 60, label: 'The hidden valve', observation: 'Is it shut?', roles: ['critic'], vocab: 'valve' }] } };
    const set = await printSet(scenario, { customScenes });
    const page = sheetOf(set, 'case', 1);
    assert.match(page.html, /<img src="data:image\/png;base64,AAAA"/);
    assert.match(page.html, /class="cm-scene-dot" style="left:10\.00%;top:20\.00%;">1</);
    assert.ok(page.text.includes('The label — Read it.') && !page.text.includes('hidden valve'));
    assert.match(cardOf(set, 1, 'critic').text, /2 The hidden valve — Is it shut\? valve — A part that opens and closes\./);
    for (const role of ['navigator', 'narrator', 'recorder']) assert.doesNotMatch(cardOf(set, 1, role).text, /hidden valve|A part that opens/);
    const same = await printSet(scenario, { customScenes, mechanism: 'SYMMETRIC' });
    assert.match(sheetOf(same, 'case', 1).text, /The hidden valve — Is it shut\? valve — A part that opens and closes\./, 'the same for all: on the case');
    for (const lang of LANGS) {
        const shared = await printSet(scenario, { customScenes, lang, mechanism: 'SYMMETRIC' });
        const steps = all(shared[0].html, 'cm-step').join(' ');
        assert.ok(steps.includes(LABEL.doRoles[lang]) && !steps.includes(LABEL.doShareOut[lang]));
        assert.ok(steps.includes(LABEL.doTell[lang]));
        assert.ok(!shared[2].text.includes(LABEL.sharedTitle[lang]), 'only roles are on sheet two');
        assert.ok(!shared[4].text.includes(LABEL.tDecide[lang]), 'no decision');
    }
});

// The teacher's sheet said "the picture and the points to check" and "Each role has
// evidence that the others do not have" for every story, also for one of the
// teacher's own with no photo, no points and nothing on the role cards, so a
// teacher looked for a page that was never there.
// Fails against the unmodified tree; the ready stories' sheets are as they were.
test('the teacher\'s sheet names only what the team\'s sheets hold: no picture, no points, no evidence that is not there', async () => {
    const story = (content) => ({ id: 'custom-plain', name: 'Plain', week: 1, locations: [{ id: 'k', name: 'Kitchen', ...content, writingTask: { instruction: 'Write.' } }] });
    const told = { roleExclusiveInfo: { navigator: 'The door was open.', narrator: 'The lamp was red.', recorder: 'It was 6 °C.', critic: 'No one signed.' } };
    const photo = (hotspots) => ({ 'custom-plain/k': { image: 'data:image/png;base64,AAAA', imageW: 400, imageH: 600, hotspots } });
    const lamp = { n: 1, id: 'a', x: 10, y: 20, label: 'The lamp', observation: 'Read it.' };
    const cases = [
        ['words alone', story({ content: told }), {}, 'tGetsCaseText', 'tGetsCards', 'symGetsRead'],
        ['nothing for the roles', story({ content: { scenario: 'It is warm.' } }), {}, 'tGetsCaseText', 'tGetsRoles', 'symGetsRoles'],
        ['a photo with no points', story({ content: told, customSceneId: 'x' }), photo([]), 'tGetsCasePicture', 'tGetsCards', 'symGetsRead'],
        ['a photo with a point', story({ content: told, customSceneId: 'x' }), photo([lamp]), 'tGetsCase', 'tGetsCards', 'symGetsRead'],
        ['points with no picture', story({ content: { ...told, hotspots: [{ id: 'a', label: 'The lamp', observationPrompt: 'Read it.' }] } }), {}, 'tGetsCasePoints', 'tGetsCards', 'symGetsRead'],
    ];
    const lines = Object.keys(LABEL).filter((key) => /^(tGets(Case|Cards|Roles)|symGets)/.test(key));
    for (const lang of LANGS) {
        const printed = (set) => lines.filter((key) => sheetOf(set, 'teacher', '', 'front').text.includes(textOf(LABEL[key][lang])));
        for (const [name, scenario, customScenes, first, cards, shared] of cases) {
            assert.deepEqual(printed(await printSet(scenario, { lang, customScenes })), [first, cards], `${lang}, per role: ${name}`);
            assert.deepEqual(printed(await printSet(scenario, { lang, customScenes, mechanism: 'SYMMETRIC' })), [first, shared], `${lang}, the same for all: ${name}`);
        }
        for (const s of SETS.filter((x) => x.lang === lang)) assert.deepEqual(printed(s.set), ['tGetsCase', s.mechanism === 'SYMMETRIC' ? 'symGetsSame' : 'tGetsCards'], s.where);
    }
});

// A picture that a teacher gave by its web address stands under Station Info in
// the app and was on no sheet, and nothing said so: a paper team worked without it.
test('a picture given by web address prints on the case with its caption, and one that did not come leaves the set whole', async () => {
    const story = { id: 'custom-web', name: 'Web', week: 1, locations: [{ id: 'k', name: 'Kitchen', content: { scenario: 'It is warm.' }, writingTask: { instruction: 'Write.' } }] };
    const plate = { src: 'https://pictures.test/plate.png?a=1&b="2"', caption: { en: 'The <b>plate</b>', el: '' }, shape: 1.5 };
    const four = [plate, { ...plate, caption: undefined }, plate, plate];
    const lost = { src: 'https://pictures.test/lost.png', caption: { en: 'The lost one', el: '' }, shape: 0 };
    for (const lang of LANGS) {
        for (const mechanism of MECHANISMS) {
            const of = (k) => printSet(story, { lang, mechanism, pictures: { k } });
            const one = sheetOf(await of([plate, lost]), 'case', 1);
            assert.equal((one.html.match(/<img /g) || []).length, 1, `${lang} ${mechanism}: the one that came`);
            assert.ok(one.html.includes('src="https://pictures.test/plate.png?a=1&amp;b=&quot;2&quot;"'), 'its address, and no more than that');
            assert.match(one.html, /<figcaption>The &lt;b&gt;plate&lt;\/b&gt;<\/figcaption>/);
            assert.ok(one.text.includes(LABEL.doLook[lang]), 'the first step sends the team to it');
            const many = sheetOf(await of(four), 'case', 1);
            assert.deepEqual(blocks(many.html, /<div class="cm-media"[^>]*>/g).map((row) => row.match(/<img /g).length), [3, 1], 'three to a row');
            assert.equal((many.html.match(/<figcaption>/g) || []).length, 3, 'one has no caption');
            assert.ok(many.text.includes(LABEL.doLookAll[lang]));
            const none = await of([lost]);
            assert.doesNotMatch(none.map((s) => s.html).join(''), /cm-media|The lost one/);
            assert.deepEqual(none, await of([]), 'the set is the one without it');
            const told = async (k) => sheetOf(await of(k), 'teacher', '', 'front').text;
            assert.ok((await told([plate])).includes(textOf(LABEL.tGetsCasePicture[lang])) && (await told([lost])).includes(textOf(LABEL.tGetsCaseText[lang])));
        }
    }
});

test('the pictures by web address: images and diagrams over https, and one that does not come is known in eight seconds', async () => {
    const made = [];
    let late = [];
    const read = new Function('Image', 'setTimeout', `${fn(HUB, 'cmReadPictures')}; return cmReadPictures;`)(
        class { constructor() { made.push(this); } }, (f, ms) => { assert.equal(ms, 8000); late.push(f); });
    const rows = [
        { type: 'image', url: ' https://pictures.test/a.png ', caption: { en: 'A' } }, { type: 'diagram', url: 'https://pictures.test/b.png' },
        { type: 'image', url: 'https://pictures.test/c.png' }, { type: 'image', url: 'http://pictures.test/d.png' }, { type: 'image', url: '' },
        { type: 'video', url: 'https://pictures.test/e' }, { type: 'text_annotation' }, null,
    ];
    const asked = read({ arObjects: rows });
    const sent = made.filter((img) => img.src);
    assert.deepEqual(sent.map((img) => img.src), ['a', 'b', 'c'].map((x) => `https://pictures.test/${x}.png`), 'nothing is asked for over http');
    Object.assign(sent[0], { naturalWidth: 300, naturalHeight: 200 }).onload();
    sent[1].onerror();
    late.forEach((f) => f());
    assert.deepEqual((await asked).map((p) => [p.src.slice(-5), p.shape]), [['a.png', 1.5], ['b.png', 0], ['c.png', 0], ['d.png', 0]]);
    assert.equal((await read({ content: { arObjects: [rows[3]] } })).length, 1, 'an older story keeps them with its texts');
    assert.deepEqual([await read({}), await read({ content: {} })], [[], []]);
});

test('what a teacher types prints as typed: no tag of theirs reaches a sheet', async () => {
    const bad = (x) => ({ en: `${x} <b>1</b> & "2" <img src=x onerror=y>`, el: `${x} <i>α</i> & «β» <script>z</script>` });
    const roles = (f) => Object.fromEntries(ROLES.map((r) => [r, f(r)]));
    const scenario = {
        id: 'custom-4', name: bad('Name'), week: 2, decisionPoints: [{ id: 'd', prompt: bad('Decide'), options: [bad('One'), bad('Two')] }],
        locations: [{
            id: 'k', name: bad('Room'), sceneImage: 'a"onerror="alert(1)',
            content: {
                scenario: bad('Brief'), hotspots: [{ id: 'h"><u>', label: bad('Point'), observationPrompt: bad('Look'), roleVisibility: ['critic'], vocabularyLink: 'wo<b>rd' }, { id: 'g', label: bad('All') }],
                vocabulary: [{ term: 'te<b>rm', definition: bad('Meaning') }], roleExclusiveInfo: roles(() => bad('Clue')),
                narrativePerspectives: roles(() => ({ keyDetail: bad('Key'), witness: bad('Who'), timeframe: bad('When') })), roleInstructions: roles(() => bad('Job')),
            },
            writingTask: { instruction: bad('Write'), scaffolding: { high: { hints: [bad('Hint')], template: 'Form <u>x</u>: ____________' } } },
        }],
    };
    for (const lang of LANGS) {
        for (const mechanism of MECHANISMS) {
            const set = await printSet(scenario, { lang, mechanism });
            assert.equal(set.length, 6);
            const html = set.map((s) => s.html).join('');
            assert.doesNotMatch(html, /<script|<u>|<i>α|onerror=y>|<b>1<\/b>|<img src=x|wo<b>|te<b>/, `${lang} ${mechanism}`);
            assert.doesNotMatch(html, /"onerror="/, 'a picture\'s address cannot end its attribute');
            assert.match(html, /&lt;/);
        }
    }
});

test('a gap has room for the longest of its words, whichever is right', () => {
    const wide = new Set();
    for (const { set, where } of SETS) {
        for (const s of set) {
            for (const clue of blocks(s.html, /<div class="cm-clue" data-clue="[^"]*">/g)) {
                const width = Number(/<span class="cm-gap" style="width:([\d.]+)mm"><\/span>/.exec(clue)[1]);
                assert.equal(width, Number(Math.min(40, Math.max(24, 2.8 * Math.max(...all(clue, 'cm-word').map((w) => w.length)))).toFixed(1)), `${where}: ${textOf(clue).slice(0, 60)}`);
                wide.add(width);
            }
        }
    }
    assert.ok(wide.size > 3 && Math.max(...wide) > 35, [...wide].join(' '));
});

// ── The set's own words ─────────────────────────────────────────────────────

test('a Greek set: every heading, step and label is Greek, and what a student copies is English and marked so', () => {
    // The set's own words, apart from the scenario's: a label once printed in
    // English on a Greek report, because one call left the label table out.
    const own = ['cm-tab', 'cm-place', 'cm-h2', 'cm-step', 'cm-log', 'cm-gate', 'cm-learned', 'cm-notes-h', 'cm-clues-h', 'cm-mission', 'cm-quality',
        'cm-sig', 'cm-write', 'cm-foot', 'cm-obs-hints'];
    let read = 0;
    for (const { set, where } of SETS.filter((x) => x.lang === 'el')) {
        for (const s of set) {
            const texts = own.flatMap((cls) => all(s.html, cls)).concat([...s.html.matchAll(/<h[45][^>]*>([\s\S]*?)<\/h[45]>/g)].map((m) => textOf(m[1])));
            for (const t of texts.filter((x) => !/^Σταθμός \d+:/.test(x))) {
                const latin = (t.match(/[A-Za-z]{2,}/g) || []).filter((w) => !/^(MARS|VET)$/.test(w));
                assert.deepEqual(latin, [], `${where} ${s.kind} ${s.station}: "${t.slice(0, 80)}"`);
                read++;
            }
            for (const cls of ['cm-word', 'cm-cloze', 'cm-check-sentence', 'cm-check-word']) {
                for (const m of s.html.matchAll(new RegExp(`<\\w+ class="${cls}"([^>]*)>`, 'g'))) assert.match(m[1], /lang="en"/, `${where}: ${cls}`);
            }
        }
    }
    assert.ok(read > 3000, 'labels read: ' + read);
});

// ── The buttons ─────────────────────────────────────────────────────────────

const SUBSETS = new Function(`return (${liftConstExpression(HUB, 'CM_SUBSETS')});`)();

test('one button prints the team\'s sides, one the teacher\'s sheet: together everything, and nothing twice', () => {
    assert.deepEqual(SUBSETS, { all: null, team: ['case', 'report', 'cards', 'evidence'], teacher: ['teacher', 'observer'] });
    const made = new Set(SETS.flatMap((x) => x.set.map((s) => s.kind)));
    for (const kind of made) assert.equal([...SUBSETS.team, ...SUBSETS.teacher].filter((k) => k === kind).length, 1, kind);
    // The team's sides stand first and are even in number: printed on both
    // sides, copy after copy, no team's sheet starts on the back of another's.
    for (const { set, where } of SETS) {
        const team = set.filter((s) => SUBSETS.team.includes(s.kind));
        assert.equal(team.length % 2, 0, where);
        assert.deepEqual(set.slice(0, team.length), team, where);
    }
});

test('the two buttons stand on the print screen, are known to the page, and name what they print in both languages', () => {
    const box = /<span id="cards-print-actions"[^>]*>([\s\S]*?)<\/span>\s*<\/div>/.exec(HUB)[1];
    const calls = [...box.matchAll(/data-on-click="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(calls, ["printPhysicalCards('team')", "printPhysicalCards('teacher')"]);
    const actions = repoSource('ar-app/js/actions/hub.js');
    for (const c of calls) assert.ok(actions.includes(c), `${c} is registered (js/event-actions.js runs nothing else)`);
    assert.doesNotMatch(HUB + actions, /printPhysicalCards\('(?:once|week)'\)|generatePrintKit\(\)"/, 'the runs of the old kit are gone');
    const table = repoSource('ar-app/js/hub-i18n.js');
    for (const key of ['hub.pm.btn.printTeam', 'hub.pm.btn.printTeacher', 'hub.pm.print.generateFirst', 'hub.pm.print.making', 'hub.pm.print.loadFailed', 'hub.pm.print.perTeam',
        'hub.pm.print.how', 'hub.pm.print.small', 'hub.pm.print.missing', 'hub.pm.print.missingHow', 'hub.pm.paper.case', 'hub.pm.paper.cards', 'hub.pm.paper.shared', 'hub.pm.paper.teacher', 'hub.pm.paper.observer']) {
        const at = table.indexOf(`'${key}'`);
        assert.ok(at > 0, key);
        assert.match(table.slice(at, at + 700), /en: '[^']+'[\s\S]*?el: '[^']*[Ͱ-Ͽ]/, `${key}: English and Greek`);
    }
});

test('a set waits for its pictures; one that does not come stops it, as any other missing file does', async () => {
    const wait = (images) => {
        let late;
        const run = new Function('setTimeout', `${fn(HUB, 'cmPicturesReady')}; return cmPicturesReady;`)((f, ms) => { assert.equal(ms, 8000); late = f; });
        return [run({ querySelectorAll: () => images }), () => late()];
    };
    assert.equal(await wait([])[0], true, 'no picture to wait for');
    assert.equal(await wait([{ complete: true, naturalWidth: 400 }])[0], true, 'read before');
    assert.equal(await wait([{ complete: true, naturalWidth: 0 }])[0], false, 'already broken');
    const two = [{ complete: false }, { complete: false }];
    const [both] = wait(two);
    two.forEach((img) => img.onload());
    assert.equal(await both, true);
    const [one] = wait(two);
    two[0].onload(); two[1].onerror();
    assert.equal(await one, false, 'one failed');
    const [never, time] = wait(two);
    two[0].onload(); time();
    assert.equal(await never, false, 'one has not come in eight seconds');
    // No pages then, and a word about it: no team can work without the picture.
    assert.match(fn(HUB, 'generateCaseMats'), /const ready = await cmPicturesReady\(stage\);\s*if \(output\.dataset\.run !== run\) \{ stage\.remove\(\); return; \}\s*if \(!ready\) \{ stage\.remove\(\); cmNoSet\(\); return; \}/);
});

test('with no set on the screen a print button says what to do first, and prints nothing', () => {
    const run = (ready) => {
        const calls = [];
        const scope = { cmPrintStart: () => ready, mvAlert: (t) => calls.push(t), hubT: (k) => k, window: { print: () => calls.push('print') } };
        new Function(...Object.keys(scope), `let cmPrintAsked = null; ${fn(HUB, 'printPhysicalCards')}; printPhysicalCards('team');`)(...Object.values(scope));
        return calls;
    };
    assert.deepEqual(run(false), ['hub.pm.print.generateFirst']);
    assert.deepEqual(run(true), ['print']);
});

test('a number stays on the line of its unit, a tick on that of its word, and nothing else is tied together', () => {
    let tied = 0;
    for (const { set, where } of SETS) {
        for (const s of set) {
            const text = s.html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, '\u00a0').replace(/[✓✗]\u00a0 ?(?=\S)/g, '');
            assert.doesNotMatch(text, /[·:] [✓✗]/, `${where} ${s.kind}: a mark apart from its word`);
            const apart = text.match(/\d (?:°C|%|€|bar|cm|mm|kg|min|λεπτ|π\.μ\.|μ\.μ\.|a\.m\.|p\.m\.)/);
            assert.equal(apart && apart[0], null, `${where} ${s.kind} ${s.station}`);
            for (const m of text.matchAll(/(.)\u00a0(.)/g)) { assert.match(m[0], /^(?:\d\u00a0[°%€bcmkλπμap]|.\u00a0\s|\s\u00a0.)$/, `${where} ${s.kind}: "${m[0]}"`); tied++; }
        }
    }
    assert.ok(tied > 500, 'tied: ' + tied);
});

test('the set\'s own words: every label is used, and says the same in both languages', () => {
    const gen = fn(HUB, 'generateCaseMats');
    const meta = liftConstExpression(HUB, 'CM_ROLE_META');
    const used = (key) => new RegExp(`['"]${key}['"]`).test(gen) || new RegExp(`'${key}'`).test(meta)
        || /^q[1-3]$/.test(key);
    for (const [key, v] of Object.entries(LABEL)) {
        assert.ok(used(key), `${key}: no sheet prints it`);
        assert.ok(v.en && v.el, `${key}: both languages`);
        if (/[A-Za-z]{3}/.test(v.en.replace(/<br>/g, ''))) assert.match(v.el, /[Ͱ-Ͽ]/, `${key}: Greek`);
        assert.deepEqual([...v.en.matchAll(/\{\w\}/g)].map((m) => m[0]).sort(), [...v.el.matchAll(/\{\w\}/g)].map((m) => m[0]).sort(), `${key}: the same places to fill`);
    }
    // What one student holds speaks to one student; what the team reads, to the team.
    for (const key of ['clueHead', 'clozeMeans', 'clozeCircle', 'answersCard', 'myNotes']) assert.doesNotMatch(LABEL[key].el, /(?:ε|ά|ί)(?:τε|στε)(?![Ͱ-Ͽ])/, key);
    for (const key of ['voteCue', 'answersTeam', 'answersBack', 'decideCue']) assert.doesNotMatch(LABEL[key].el, /διάλεξε|απάντησε|διάβασε|κύκλωσε/i, key);
});
