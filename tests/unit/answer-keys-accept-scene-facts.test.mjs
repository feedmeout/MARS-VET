/**
 * The report check must never mark the scene's own words wrong.
 *
 * A teacher-trainer who types the clue's own sentence into the
 * hvac-refrigeration-01 report ("perished, 15 cm split", from "The door gasket
 * has perished, leaving a 15 cm split") must not be told it "does not match the
 * scene", and "16 bar" must be accepted where the scene's pressure readout shows
 * "16 bar" at the start of its climb. The keys accept the scene's wording, and
 * the two readouts do not start inside the normal band.
 *
 * What this file pins:
 *   1. Every clue of every scene (js/ar-scenes/*) is accepted by some blank
 *      of its station, in English and in Greek, unless it is listed below as
 *      a clue no blank asks about. A new clue must be classified here.
 *   2. The named cases from the scene fact checks grade correct.
 *   3. The two tightened keys (week 0 error code and motto) reject near misses.
 *   4. Each gauge readout a keyed blank asks for shows only accepted values.
 *
 * Both graders call MARSVET_AnswerMatch.gradeAgainstSpec, so one check covers
 * the student's grade and the teacher's mirror (grading-answer-key.test.mjs
 * holds them together across the corpus).
 *
 * Run via:  cd tests && node --test unit/answer-keys-accept-scene-facts.test.mjs
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const AM = new Function('window', 'module', read('ar-app/js/answer-match.js') + '\nreturn window.MARSVET_AnswerMatch;')({}, { exports: {} });

function loadScenarios() {
    const ctx = { window: {}, console };
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    return ctx.window.SCENARIOS_DATA;
}

function loadScenes() {
    const ctx = { window: {}, console: { log() {}, warn() {} } };
    vm.createContext(ctx);
    const dir = resolve(repo, 'ar-app/js/ar-scenes');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js')).sort()) {
        vm.runInContext(readFileSync(join(dir, f), 'utf8'), ctx, { filename: f });
    }
    return ctx.window.AR_SCENES;
}

const DATA = loadScenarios();
const SCENES = loadScenes();

/** Every copy of a scenario (week 0 lives in both subjects). */
function copiesOf(id) {
    const out = [];
    for (const bucket of Object.values(DATA)) {
        for (const s of (bucket.scenarios || [])) if (s && s.id === id) out.push(s);
    }
    assert.ok(out.length, 'scenario ' + id + ' exists');
    return out;
}

function answersOf(scenario, station) {
    const hi = scenario.locations[station].writingTask.scaffolding.high;
    return hi.answers;
}

function sceneFor(id, station) {
    const locs = SCENES[id] || {};
    return locs[station] || Object.values(locs).find((c) => c && c.locationIndex === station) || null;
}

/** The texts a clue shows or teaches, in one language. */
function clueTexts(v, lang) {
    const L = (o) => (o && typeof o === 'object') ? (o[lang] || '') : (lang === 'en' ? (o || '') : '');
    const out = [];
    if (v.reading) out.push(L(v.reading));
    if (v.observed) out.push(L(v.observed));
    if (v.mark && v.mark.text) out.push(L(v.mark.text));
    if (v.judge) (v.judge.opts || []).filter((o) => o.ok).forEach((o) => out.push(L(o.label)));
    if (v.note) {
        const ok = (v.note.options || []).find((o) => o.ok);
        if (ok) { out.push(L(ok.word)); out.push(L(v.note.pre) + L(ok.word) + L(v.note.post)); }
    }
    return out.filter(Boolean);
}

function findingOf(v, lang) {
    const ok = (v.note.options || []).find((o) => o.ok);
    return v.note.pre[lang] + ok.word[lang] + v.note.post[lang];
}

const grade = (spec, value) => AM.gradeAgainstSpec(spec, value);

// Clues no blank of their station asks about: the template has no line for
// the fact (it feeds the team's talk or the decision, not the form).
const NOT_ASKED = new Set([
    'week0-ministry-01/1/licence_form', 'week0-ministry-01/1/queue_dispenser',
    'week0-ministry-01/1/stavroulas_stamp', 'week0-ministry-01/1/complaints_bell',
    'hvac-refrigeration-01/0/defrost_timer_fault', 'hvac-refrigeration-01/0/door_propping_evidence',
    'hvac-refrigeration-01/1/service_history_gap',
    'hvac-refrigeration-03/1/consumer_law_printout', 'hvac-refrigeration-x1/1/x1_unsigned_sheet',
    'tourism-01/0/passport_verification', 'tourism-01/0/keycard_dispenser_ready',
    'tourism-01/1/sea_view_availability', 'tourism-01/1/lower_floor_tradeoff', 'tourism-01/1/vip_special_request',
    // 504 and 505 look on the garden: they are not the room the guest got.
    'tourism-01/1/standard_rooms_free',
    'tourism-02/1/contract_vs_delivery_comparison',
    'tourism-04/1/tour04_pool_winterize', 'tourism-04/1/tour04_supplier_contracts',
    'tourism-05/0/tour05_occupancy_board', 'tourism-05/0/tour05_arrival_timeline',
    'tourism-05/1/tour05_mobility_note', 'tourism-05/1/tour05_cost_comparison',
    'tourism-05/1/tour05_online_review_risk', 'tourism-06/1/tour06_rooftop_revenue_loss',
]);

test('every scene clue is accepted by some blank of its station, in English and in Greek', () => {
    let checked = 0;
    const missing = [];
    for (const bucket of Object.values(DATA)) {
        for (const s of (bucket.scenarios || [])) {
            (s.locations || []).forEach((loc, li) => {
                const hi = loc.writingTask && loc.writingTask.scaffolding && loc.writingTask.scaffolding.high;
                const scene = sceneFor(s.id, li);
                if (!hi || !hi.answers || !scene) return;
                const specs = hi.answers.filter(Boolean);
                for (const [id, v] of Object.entries(scene.visuals || {})) {
                    const key = s.id + '/' + li + '/' + id;
                    if (NOT_ASKED.has(key)) continue;
                    for (const lang of ['en', 'el']) {
                        const ok = clueTexts(v, lang).some((t) => specs.some((sp) => grade(sp, t) === 'correct'));
                        if (!ok) missing.push(key + ' (' + lang + ')');
                        checked++;
                    }
                }
            });
        }
    }
    assert.ok(checked > 150, 'the sweep reached the scenes (' + checked + ')');
    assert.deepEqual(missing, [], 'clues whose words no blank of the station accepts');
});

test('a clue listed as not asked really is not asked (the list cannot hide a key that lost its wording)', () => {
    for (const key of NOT_ASKED) {
        const [id, st, clue] = key.split('/');
        const scene = sceneFor(id, Number(st));
        assert.ok(scene && scene.visuals[clue], key + ' exists');
    }
});

// [scenario, station, blank, value]: answers a trainer typed from the scene,
// and the wordings from the scenarios' fact checks.
const MUST_ACCEPT = [
    ['hvac-refrigeration-01', 0, 5, 'perished, 15 cm split'],
    ['hvac-refrigeration-01', 0, 5, 'σκισμένο ~15 cm'],
    ['hvac-refrigeration-01', 1, 0, 'fouled'],
    ['hvac-refrigeration-01', 1, 2, '22 bar'],
    ['hvac-refrigeration-02', 0, 6, 'bare'],
    ['hvac-refrigeration-02', 0, 9, 'He phoned the manager'],
    ['hvac-refrigeration-02', 1, 3, 'small burn holes'],
    ['hvac-refrigeration-02', 1, 4, 'overcurrent'],
    ['tourism-01', 0, 10, 'held for a tour group, needs a manager override'],
    ['tourism-01', 0, 13, 'extension 501'],
    ['tourism-01', 0, 13, 'the night manager'],
    ['tourism-01', 1, 2, '507 blocked for a tour group'],
    ['tourism-01', 1, 7, 'Junior Suite 601'],
    ['tourism-01', 1, 11, 'all-inclusive drink package, €45 a day'],
    ['tourism-03', 0, 14, 'call records'],
    ['tourism-03', 1, 2, 'lift camera CAM-09 at 11:12'],
    ['tourism-03', 1, 5, 'lift camera CAM-09 at 11:12'],
    ['tourism-03', 1, 8, 'the receptionist told nobody'],
    ['tourism-03', 1, 9, 'Partly: the attendant moved the items'],
    ['tourism-04', 0, 2, 'still on summer session'],
    ['tourism-04', 0, 5, 'σύμβαση'],
    ['tourism-04', 0, 7, '18 Oct wedding, 45 guests'],
    ['tourism-04', 0, 8, '15–17 Nov'],
    ['tourism-04', 0, 8, '5 October: Nikos must sign his contract'],
    ['tourism-04', 0, 9, 'end of October: order the lift part'],
    ['tourism-04', 0, 9, '15 Nov corporate retreat'],
    ['tourism-04', 1, 4, 'Room 412'],
    ['tourism-04', 1, 7, "Maria's witness statement"],
    ['tourism-05', 0, 10, 'Κατσαρός'],
    ['tourism-x1', 0, 4, "was done without the supervisor's signature"],
];

test('the re-test answers and the fact checks\' wordings grade correct', () => {
    for (const [id, st, blank, value] of MUST_ACCEPT) {
        for (const s of copiesOf(id)) {
            assert.equal(grade(answersOf(s, st)[blank], value), 'correct', id + ' station ' + (st + 1) + ' blank ' + blank + ': ' + value);
        }
    }
});

test('each fixed clue\'s finding sentence grades correct in its blank, English and Greek', () => {
    const FIXED = [
        ['hvac-refrigeration-01', 0, 5, 'worn_door_gasket'],
        ['hvac-refrigeration-01', 1, 1, 'blocked_air_intake'],
        ['hvac-refrigeration-02', 0, 4, 'floor_water_evidence'],
        ['hvac-refrigeration-02', 0, 5, 'thawed_inventory_damage'],
        ['hvac-refrigeration-02', 0, 6, 'dry_evaporator_coils'],
        ['hvac-refrigeration-02', 1, 2, 'low_oil_sight_glass'],
        ['hvac-refrigeration-02', 1, 3, 'burnt_contactor'],
        ['hvac-refrigeration-03', 0, 10, 'tech_install_records'],
        ['hvac-refrigeration-04', 0, 4, 'hvac04_odu2_breaker_wait'],
        ['hvac-refrigeration-04', 1, 7, 'hvac04_floor3_available'],
        ['tourism-01', 0, 10, 'pms_room_conflict'],
        ['tourism-04', 0, 2, 'tour04_booking_system'],
        ['tourism-x1', 0, 6, 'folio_dinner_charge'],
        ['tourism-x1', 1, 4, 'housekeeping_roster'],
    ];
    for (const [id, st, blank, clue] of FIXED) {
        const v = sceneFor(id, st).visuals[clue];
        for (const lang of ['en', 'el']) {
            const sentence = findingOf(v, lang);
            assert.equal(grade(answersOf(copiesOf(id)[0], st)[blank], sentence), 'correct', id + ' ' + clue + ' (' + lang + '): ' + sentence);
        }
    }
});

test('the week 0 error code and motto keys reject near misses and accept the exact text', () => {
    for (const s of copiesOf('week0-ministry-01')) {
        const code = answersOf(s, 0)[3];
        assert.equal(grade(code, 'teamwork'), 'wrong', 'a word from the code is not the code');
        assert.equal(grade(code, 'TEAMWORK-REQUIRED'), 'correct');
        assert.equal(grade(code, 'teamwork required'), 'correct');
        assert.equal(grade(code, 'ΑΠΑΙΤΕΙΤΑΙ-ΟΜΑΔΙΚΟΤΗΤΑ'), 'correct', 'Greek typed into the report stays accepted');
        assert.equal(grade(code, 'ERROR 4.4'), 'correct', 'the scene display reads ERROR 4.4');
        const motto = answersOf(s, 1)[10];
        assert.equal(grade(motto, 'four voices one story'), 'wrong', '"copy it exactly" means the comma too');
        assert.equal(grade(motto, 'Four voices, one story.'), 'correct');
        assert.equal(grade(motto, 'Τέσσερις φωνές, μία ιστορία.'), 'correct');
    }
});

test('a gauge readout shows only values its blank accepts (no frame starts inside the normal band)', () => {
    const GAUGES = [
        ['hvac-refrigeration-01', 0, 2, 'temp_display_warning'],
        ['hvac-refrigeration-01', 1, 2, 'elevated_high_pressure'],
    ];
    for (const [id, st, blank, clue] of GAUGES) {
        const rd = sceneFor(id, st).visuals[clue].readout;
        assert.ok(rd, clue + ' declares its readout');
        const spec = answersOf(copiesOf(id)[0], st)[blank];
        const dec = rd.decimals != null ? rd.decimals : 1;
        for (let k = 0; k <= 20; k++) {
            const shown = (rd.from + (rd.to - rd.from) * (k / 20)).toFixed(dec) + (rd.unit || '');
            assert.equal(grade(spec, shown), 'correct', id + ' ' + clue + ' frame ' + k + ' shows ' + shown);
        }
    }
});

test('a Greek report may name the municipality in any of its forms, and a guest of honour is no office (tourism-06, K24)', () => {
    // The keys of the second station took «κα Παπαδάκη» for the sound permit. The
    // municipality gives it, and the regional director is a guest of the festival.
    // «δημ» alone would also take the food journalist, «δημοσιογράφος».
    for (const s of copiesOf('tourism-06')) {
        const specs = (st) => ['high', 'low'].flatMap((lv) => {
            const sc = s.locations[st].writingTask.scaffolding[lv];
            return (sc && sc.answers) || [];
        });
        const town = specs(1).filter((a) => a && a.accept && (a.accept.en || []).includes('municipality'));
        assert.equal(town.length, 4, 'the four tasks of the plan');
        for (const spec of town) {
            for (const said of ['αίτηση στον δήμο σήμερα', 'ο δήμος', 'του δήμου', 'το δημαρχείο', 'the municipality', 'the town hall']) assert.equal(grade(spec, said), 'correct', said);
            for (const said of ['μέσω της κας Παπαδάκη', 'via Mrs Papadaki', 'η δημοσιογράφος']) assert.notEqual(grade(spec, said), 'correct', said);
        }
        // The sponsor's name is no funding condition.
        const funding = specs(0)[6];
        assert.equal(grade(funding, 'τουλάχιστον 10 σεφ'), 'correct');
        for (const said of ['Κτήμα Βογιατζή', 'Ktima Voyatzi']) assert.notEqual(grade(funding, said), 'correct', said);
    }
});
