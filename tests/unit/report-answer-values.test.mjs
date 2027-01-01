// A tick on the report and the mark in the classroom use the same authored fact.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadUmd } from './source.mjs';

const { SCENARIOS_DATA, AnswerKey, MARSVET_AnswerMatch: matcher } = loadUmd([
    'ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js',
    'ar-app/js/answer-match.js', 'ar-app/js/answer-key.js'
]);

function check(story, station, blank, right, wrong) {
    const scenario = Object.values(SCENARIOS_DATA).flatMap(s => s.scenarios).find(s => s.id === story);
    checkKey(scenario.locations[station - 1].writingTask.scaffolding.high.answers[blank - 1], right, wrong);
}

// A band no story asks for at the moment.
const PRESSURE = { num: { value: 27.5, tol: 0.3 }, unit: 'bar' };
const MONTHS = { range: { min: 3, max: 4 }, unit: 'months' };

function checkKey(key, right, wrong) {
    assert.ok(key);
    for (const [status, answers] of [['correct', right], ['wrong', wrong]]) {
        for (const value of answers) {
            assert.equal(matcher.gradeAgainstSpec(key, value), status, value);
            assert.equal(AnswerKey.gradeBlank(key, value), status, value);
        }
    }
}

test('the published decimal tolerance includes both endpoints', () => {
    checkKey(PRESSURE,
        ['27,2 bar', '27.8', '27.50'], ['27.1999', '27.8001']);
    check('hvac-refrigeration-x1', 2, 7,
        ['4,1', '4.30 kg', '4.23'], ['4.09999', '4,30001']);
});

test('structured validation identifies the matcher that produced the saved mark', () => {
    const { CASES, MARSVET_AnswerMatch, MARSVET_exportSeams } = loadUmd([
        'ar-app/js/answer-match.js', 'ar-app/js/cases-framework.js', 'ar-app/analytics/export-seams.js'
    ]);
    const marks = [];
    CASES.logResearchEvent = (type, data) => marks.push({ type, data });
    const checkForm = () => CASES._validateStructuredWithAnswers(0, {
        answers: [{ num: { value: 27.5, tol: 0.3 } }], fieldValues: ['27,2']
    });
    checkForm();
    assert.equal(marks[0].type, 'info_integration_validation');
    assert.equal(marks[0].data.factualCorrect, 1);
    assert.ok(marks[0].data.answerMatchVersion >= 2);
    assert.equal(marks[0].data.answerMatchVersion, MARSVET_AnswerMatch.version);
    delete MARSVET_AnswerMatch.version;
    checkForm();
    assert.equal(marks[1].data.answerMatchVersion, 1);
    const seam = MARSVET_exportSeams().knownDiscontinuities.find(s => s.id === 'REPORT-DECIMAL-TOLERANCE');
    assert.match(seam.detection, /answerMatchVersion/);
    assert.match(seam.notFolded, /stay as recorded/);
});

test('a report reading retains its sign, scale and unit', () => {
    check('hvac-refrigeration-01', 1, 3,
        ['6', '6°C', '6 C', 'Target 2–4 °C, actual 6 °C', '+6.0 °C', '6,0 βαθμοί Κελσίου'],
        ['−6°C', '–6 C', '- 6', 'minus 6', 'μείον 6 °C', '6°F', '6° F', '6ºF', '6 degrees F', '6° Kelvin', '6 βαθμοί Φαρενάιτ', '6 K', '6 bar']);
    check('hvac-refrigeration-01', 2, 3,
        ['22 bar', '22bar', '21,5 BAR'], ['−22', '22 psi', '22 kPa', '22 mbar', '22 atm', '22°C', '22:45']);
    check('hvac-refrigeration-04', 1, 12, ['18 m', '18 metres'], ['18 mm', '18 cm', '18 km', '18 ft']);
    check('hvac-refrigeration-x1', 2, 7, ['4,2 kg', '4200 g'], ['4.2 g', '4.2 lb', '4.2 mg', '4.2 tonnes']);
    check('hvac-refrigeration-04', 2, 4, ['6', '6/8'], ['6/10']);
    check('tourism-x1', 1, 1, ['4/10', '4', '4 στα 10'], ['4/5', '4 out of 5', '4 στα 5']);
    check('tourism-x1', 2, 10, ['€46', '46 ευρώ'], ['−€46', '$46', '46 dollars']);
    check('tourism-01', 1, 5, ['5 nights', '5 διανυκτερεύσεις'], ['5 weeks']);
});

test('both ends of a reported interval must fit the band', () => {
    checkKey(MONTHS,
        ['3', '3–4', '3 to 4 months', 'κάθε 3 έως 4 μήνες'],
        ['3–12 months', '3 έως 7', '3 to 9', '3 weeks', '4-6 months', '3 μέχρι 8 μήνες', 'between 3 and 8 months']);
    check('hvac-refrigeration-01', 2, 13,
        ['10-15%', '10.5–14,5%', '12%'], ['10–50%', '12% to 77%', '10 euros', 'between 12% and 50%']);
    checkKey(PRESSURE,
        ['27,2–27,8 bar'], ['27,5–40 bar', '27.5–27.9 bar']);
});

test('a bare reading can precede a comparison that includes the unit', () => {
    check('hvac-refrigeration-01', 1, 3,
        ['6, not 4 °C', '6 (target: 4 °C)', 'The reading was 6, όχι 4 °C.', 'Cabinet 2 recorded 6 C at 8 am.'],
        ['Cabinet 6 recorded 10 C', '6 deg F']);
    check('hvac-refrigeration-02', 1, 4, ['στον θάλαμο 1 η θερμοκρασία ήταν 8 C'], ['8 deg F']);
    check('hvac-refrigeration-x1', 1, 4,
        ['27.5, down from 30 bar', 'At 08:00 it was 30 bar. At 09:00 it is 27.5 bar.'],
        ['At 08:00 it was 27.5 bar. At 09:00 it is 30 bar.']);
    check('hvac-refrigeration-x1', 2, 7,
        ['4,200 g', '4.200 g', '4 kg 200 g', '4,2 instead of 3,6 kg'], ['4 kg 400 g']);
    check('hvac-refrigeration-01', 2, 12, ['3 months'], ['3 yrs', 'between 3,5 and 7 months']);
    check('hvac-refrigeration-01', 2, 13, ['10 % up to 15 %'], ['10 % up to 50 %']);
    check('tourism-x1', 1, 1, ['4 of 10'], ['4 of 8', '4 από 8']);
    check('tourism-x1', 2, 10, ['46 (the room rate is €165)'], ['USD 46', '46 GBP']);
});

test('a clock, room or elapsed time does not stand for a measurement', () => {
    check('hvac-refrigeration-x1', 1, 4,
        ['Στις 09:00 η ένδειξη ήταν 27,5 bar.', '09:00 reading = 27.5 bar'], ['09:00 reading = 30 bar']);
    check('hvac-refrigeration-x1', 2, 1, ['10 min later it read 920 microns'], ['920 mm']);
    check('hvac-refrigeration-01', 2, 3, ['ODU 1 reads 22 bar', 'gauge 22'], ['22 min later it read 30 bar']);
    check('tourism-x1', 2, 10, ['Room 350 was charged to 305 so refund €46.'], ['Room 46 was billed €250.']);
});

test('one reading within a band stands, an unfinished interval does not', () => {
    checkKey(MONTHS,
        ['3', '4 months', '3.5 months', '3 months to avoid repeat faults'],
        ['3–', '3 to', '3 έως', '3– months']);
    check('hvac-refrigeration-01', 2, 13, ['10%', '12.5%'], ['10–%', '10% to']);
});

test('words, list marks and rooms beside a reading leave the mark as it is', () => {
    check('hvac-refrigeration-01', 2, 3,
        ['22 bar today', '22 today', '- 22 bar', '– 22', 'today 22 bar', '22 τώρα'], ['-22 bar', '22 to']);
    check('hvac-refrigeration-01', 1, 3, ['6 °C today'], ['- 6 °C', '– 6']);
    check('tourism-01', 1, 5, ['5 days', '- 5', '5 μέρες'], ['5 weeks', '14 days']);
    check('hvac-refrigeration-04', 2, 23, ['rooms 304 to 308', '304 - 308', '304/305', '304/305/306'], ['304/402']);
});

test('small words inside a phrase and amounts without a separator keep the answer right', () => {
    check('hvac-refrigeration-01', 2, 4,
        ['reject the heat', 'It cannot get rid of the heat', 'expel its heat'], ['the heat', 'reject the dust']);
    check('hvac-refrigeration-x1', 1, 7, ['without the nitrogen', 'χωρίς το άζωτο'], ['with the nitrogen']);
    check('tourism-05', 1, 12, ['22000', '22000 euros', '22.000,00 €', '22 000'], ['2200', '220000', '122000']);
    check('tourism-05', 2, 4, ['3400 €'], ['34000']);
    check('hvac-refrigeration-02', 1, 7, ['χωρίς πάγο'], ['πίεση ή πάγο']);
});

test('a list or an amount still mentions the terms in an open explanation', () => {
    const { CASES } = loadUmd(['ar-app/js/answer-match.js', 'ar-app/js/cases-framework.js']);
    assert.equal(CASES._gradeOpenBlank('Inspect 105/201', ['105', '201']), 1);
    assert.equal(CASES._gradeOpenBlank('18,500 euros', ['18', '500']), 1);
    assert.equal(CASES._gradeOpenBlank('Inspect 1051', ['105']), 0.5);
});

test('a clock or decimal cannot supply a different numeric answer by accident', () => {
    check('tourism-02', 1, 7,
        ['45 minutes late', '10:45', '10.45', '10:45:00', '45,0 minutes'], ['09:45', '18:45', '0.45', '45,5']);
    check('tourism-x1', 1, 2, ['19/05', '19 May'], ['17 May at 19:00']);
    check('tourism-x1', 1, 4,
        ['15', '15:00', '3 pm'], ['15:50', '09:15', '15.30', '15:05']);
    check('tourism-x1', 2, 4, ['15:50', '50 min late'], ['16:50', '14:50']);
    check('tourism-02', 1, 9, ['2.1/10', '2,1/10', '28°C'], ['12.1/10', '0.28', '28.6 C']);
    check('tourism-06', 1, 8, ['6', '6 people'], ['−6', '-6', '6,5']);
    check('week0-ministry-01', 1, 3, ['4', '4/4 boxes'], ['4/8 of a box', '4.5', '4:30']);
    check('hvac-refrigeration-02', 1, 11, ['−17°C', '-17', '-17.0 °C', '–17 C'], ['+17°C', '17.8°C', '-17°F', '-17 K']);
    check('hvac-refrigeration-02', 1, 9, ['02.47', '2:47'], ['12:47', '2:470']);
    check('hvac-refrigeration-03', 1, 1, ['15/03', '15.03', '15/3/2025', '15.03.2025'], ['15/30', '15/04']);
    check('hvac-refrigeration-04', 1, 4, ['8:00 PM', '8:00', '20:00'], ['8:42']);
    check('hvac-refrigeration-04', 2, 17, ['7:00 am', '07:00'], ['7:23']);
    check('hvac-refrigeration-04', 2, 9, ['0/8'], ['1/8']);
    check('tourism-02', 1, 6, ['€18,500.00', '18.500,00 ευρώ'], ['€18,500.70']);
    check('tourism-02', 1, 9, ['2,10/10', '2.10/10'], ['28°F', '2,11/10']);
    checkKey({ accept: { en: ['2251'], el: ['2251'] } }, ['2251/1994'], ['2252/1994']);
    check('tourism-05', 1, 9, ['5000 €', 'up to €5.000'], ['€15,000', '500']);
    check('tourism-01', 1, 9, ['Room-507'], ['Room 507.5']);
});

test('number words count in numeric blanks, including the language of the form', () => {
    check('hvac-refrigeration-01', 2, 3, ['twenty-two bar', 'είκοσι δύο bar'], ['twenty-two psi']);
    check('tourism-01', 1, 5, ['Five nights', 'πέντε νύχτες', 'five'],
        ['fifteen nights', 'five weeks', 'five hundred nights', 'five or six nights']);
    check('tourism-x1', 1, 1, ['4 out of ten', '4 στα δέκα'], ['4 out of five', '4 στα πέντε']);
    check('hvac-refrigeration-02', 2, 8, ['fourteen months', 'δεκατέσσερις μήνες'], ['four months']);
    check('hvac-refrigeration-04', 1, 13, ['two rolls', 'δύο ρολά'], ['two hundred rolls']);
    check('hvac-refrigeration-04', 2, 4, ['six complete'], ['sixty complete']);
    checkKey(MONTHS, ['three months', 'τρεις μήνες', 'three to four months', 'κάθε τρεις με τέσσερις μήνες'],
        ['three to ten months', 'three years']);
});

test('keyboard lookalikes and typographic forms preserve the same answer', () => {
    check('hvac-refrigeration-02', 2, 2, ['ΗΟΤ', 'HΟT', 'ζεστός'], ['ΗΟΤEL', 'HOTEL']);
    check('tourism-01', 1, 3, ['Ηarrington'], ['Baxter']);
    check('hvac-refrigeration-x1', 1, 2, ['Ν2', 'N₂', 'Ν₂'], ['N₂O', 'CO₂']);
    check('week0-ministry-01', 2, 2, ['MA‑45', 'ΜΑ-45'], ['MA‑44']);
});

test('the gasket and the priority area accept the equivalent classroom wording', () => {
    check('hvac-refrigeration-01', 1, 7, ['Lower edge', 'at the bottom'], ['upper edge']);
    check('hvac-refrigeration-04', 2, 23, ['3ος όροφος', '3ο όροφο', '3rd floor'], ['4ος όροφος']);
});

test('the day and month survive local date notation with an optional year', () => {
    check('hvac-refrigeration-03', 1, 1, ['15.3.25', '15.3.2025', '15-03-2025', '15/03/25'],
        ['15.4.2025', '15-04-2025', '15.30.2025']);
    check('hvac-refrigeration-03', 1, 7, ['29.3.2026', '29-3-26'], ['28.3.2026']);
    check('tourism-x1', 1, 2, ['19.5.2025', '19.05', '19.5'], ['19.6.25', '19.45']);
    check('tourism-04', 1, 8, ['05/10/2026', '30.9.26', '18.10.2026'], ['19.10.26']);
    check('tourism-x1', 2, 3, ['4/10'], ['4.10']);
});

test('common clock notations give the same reading without matching a different minute', () => {
    check('tourism-01', 1, 4, ['23h15', '23 15', '23.15.00'], ['23h50', '23.16.00', '23 16']);
    check('tourism-01', 2, 14, ['09.00.00', 'at 9h00', '9 πμ'], ['09.15.00', '9 μμ']);
    check('hvac-refrigeration-02', 1, 9, ['02.47.00', '2h47'], ['02.48.00', '2h47x0']);
});

test('number groups keep the meaning of a listed amount, a room label or a temperature list', () => {
    check('tourism-02', 1, 6, ['The fee was €18 500 including the technician.', '18 500,00 ευρώ'],
        ['18 501', '18 500,70']);
    check('tourism-01', 1, 9, ['Room -507', 'Room –507', 'Δωμάτιο -507'], ['Room -508']);
    check('tourism-01', 1, 14, ['24/7 desk'], ['24/8']);
    check('hvac-refrigeration-03', 1, 11, ['32/24 °C'], ['32/24 °F', '31/25 °C']);
    check('hvac-refrigeration-03', 2, 15, ['28/29/30 °C', '28/30 C'], ['27/31 C']);
});

test('the refrigerant charge can be expressed in kilograms and grams together', () => {
    check('hvac-refrigeration-x1', 2, 7,
        ['4 kg and 200 g', '4 kg 200 grams', '4,200 grams', '4.200 grams', '4 200 g',
            '4 κιλά και 200 γραμμάρια', '4 kg + 100 g', '4 kilograms and 300 grams'],
        ['4 kg and 20 g', '4 kg 400 grams', '4,400 grams', '4 κιλά και 350 γραμμάρια', '4.2 grams']);
});

test('a clock can label the pressure on either side of the reading', () => {
    const readings = [
        'At 08:00 it was 30 bar. At 09:00 it is 27.5 bar.',
        '08.00 30 bar, 09.00 27.5 bar',
        '30 bar at 08:00, 27.5 bar at 09:00',
        '30 (08:00), 27.5 (09:00)',
        '27,5 μπαρ στις 9:00 και 30 μπαρ στις 8:00',
        '08:00 - 30 bar, 09:00 - 27.5 bar'
    ];
    const swapped = ['27.5 bar at 08:00, 30 bar at 09:00', '08.00 27.5 bar, 09.00 30 bar'];
    check('hvac-refrigeration-x1', 1, 3, readings, [...swapped, '08:00 −30 bar']);
    check('hvac-refrigeration-x1', 1, 4, readings, [...swapped, '09:00 -27.5 bar']);
    check('hvac-refrigeration-01', 1, 3, ['at 09.30 the reading is 6 °C'], ['at 06.00 the reading is 9 °C']);
});

test('the difference from normal cannot take the place of the reading', () => {
    check('hvac-refrigeration-01', 1, 3,
        ['6 °C - 2 °C above normal', '6°C — 2 degrees too warm', '2 °C above normal, measured 6 °C', '6 above zero'],
        ['6 °C above normal, measured 10 °C', '6 °C - 12 °C']);
    check('hvac-refrigeration-01', 2, 3,
        ['pressure was 22 bar - 4 above normal', '22 bar – 7 bar too high', '4 bar too high, now 22 bar'],
        ['22 bar - 32 bar', '22 bar too high, now 40 bar']);
});

test('the staffing cut can be written as a fall of thirty percent or a signed change', () => {
    for (const blank of [7, 10]) {
        check('tourism-02', 2, blank,
            ['Funding fell by thirty percent', 'thirty per cent', 'τριάντα τοις εκατό', '−30%', 'Funding -30 %'],
            ['−40%', '3.30%', 'thirteen percent']);
    }
    check('hvac-refrigeration-03', 2, 7, ['30°C'], ['−30°C']);
});

test('AM and PM identify a time even when the minutes are omitted', () => {
    check('hvac-refrigeration-01', 1, 3,
        ['At 9 am it reads 6°C', '10 a.m. 6° C', 'at 2pm we saw 6 C', 'Στις 9 π.μ. είδαμε 6 βαθμούς Κελσίου.'],
        ['at 6 pm it read 9 °C', '6am 2°C', '6 μ.μ. η θερμοκρασία ήταν 9']);
    const log = ['8am 30 bar, 9am 27.5 bar', '30 bar at 8 am, 27.5 bar at 9 am', '8:00 AM 30, 9:00 AM 27,5'];
    const swapped = ['27.5 bar at 8 am, 30 bar at 9 am'];
    check('hvac-refrigeration-x1', 1, 3, log, swapped);
    check('hvac-refrigeration-x1', 1, 4, log, swapped);
});

test('record numbers, equipment labels and dates identify the reading without replacing it', () => {
    check('hvac-refrigeration-x1', 1, 3,
        ['TR-114: 30 bar', 'Test TR-114: 30', 'TR-114 30 at 8 am', 'TR-114 – 30 bar', '30 bar - TR-114'],
        ['TR-114: 27.5 bar', 'TR-114: 30 psi', 'TR-114 −30 bar']);
    check('hvac-refrigeration-x1', 2, 7, ['4,2 kg - R-448A'], ['4.2 g - R-448A']);
    check('hvac-refrigeration-x1', 1, 4, ['On TR-114 I found 27,5 bar.'], ['TR-114: 30 bar']);
    check('hvac-refrigeration-02', 1, 4, ['E07: +8 °C'], ['E07: +10 °C', 'E07']);
    check('hvac-refrigeration-01', 1, 3,
        ['Cabinet #1: 6', 'Sensor 2 showed 6 °C', 'Reading 1: 6°C', '14 May, the cabinet reads 6°C',
            '6, not 4 °C', 'Reading 6 instead of 4 °C', 'Display 1: 6 C', '15/3 the temperature was 6 °C'],
        ['Sensor 6 showed 10°C', 'Cabinet #6: 4', '6 May, the cabinet reads 10°C']);
    check('hvac-refrigeration-04', 2, 4, ['Floor 1: 6', '1st floor, 6 rooms'], ['Floor 6: 1']);
    check('tourism-01', 1, 5, ['Room 507: 5', 'AFG-HR-23415: 5 nights'], ['Room 5: 4 nights']);
});

test('the target can precede the current reading in the same report', () => {
    check('hvac-refrigeration-01', 1, 3,
        ['Target: 2-4 C. Reading: 6 C.', 'The target is 2–4 degrees but it reads 6°C.',
            'Στόχος 2–4°C, τώρα 6°C', '6°C instead of 4°C', '6°C with a target of 4°C'],
        ['Target 6°C, now 9°C', '6°F instead of 6°C', 'The target is 6°C but it reads 10°C.']);
    check('hvac-refrigeration-02', 1, 4,
        ['Target -18, current +8 °C', 'It should be −18 °C but it is +8 °C.', 'The target is −18°C, actual +8°C.'],
        ['Target 8, current -18 °C', 'Actual 8°F, target 8°C']);
});

test('the same quantity can be recorded on another decimal scale', () => {
    check('hvac-refrigeration-04', 1, 12,
        ['1800 cm', '18,000 mm', '18000 mm', '18.000 mm', '18 000 mm'], ['18 mm', '1800 mm', '18 cm']);
    check('hvac-refrigeration-01', 2, 3,
        ['2.2 MPa', '2200 kPa', '2 200 kPa', '2200000 Pa', '2,200,000 Pa', '22000 mbar', '2,1 MPa to 2.3 MPa',
            '2100–2300 kPa', '2.1 MPa to 2.3', '2.1 MPa to 2300 kPa'],
        ['22 kPa', '22 MPa', '21–23 kPa', '2100–2500 kPa', '2.2 MPa to 3.2 MPa', '2,000 kPa']);
    check('hvac-refrigeration-x1', 2, 1,
        ['0.92 mmHg', '0,920 Torr', '920 mTorr', '920 μm Hg'], ['920 Torr', '920 mm Hg', '920 mmHg', '920 mm']);
    check('hvac-refrigeration-x1', 2, 7, ['4.200 g', '4100 grams'], ['4.2 g', '42 g']);
});

test('a degree typed with a keyboard lookalike still carries the temperature scale', () => {
    check('hvac-refrigeration-01', 1, 3, ['6oC', '6οC', '6˚C', '6⁰C', '6◦ C'],
        ['6oF', '6οF', '6˚F', '6⁰F', '6◦ F']);
    check('hvac-refrigeration-02', 1, 11, ['−17οC'], ['−17οF']);
    check('hvac-refrigeration-04', 2, 4, ['6 of 8'], ['6 of 10']);
});

test('both parts of the room count or rating can be written in words', () => {
    for (const blank of [4, 7]) {
        check('hvac-refrigeration-04', 2, blank,
            ['Six of eight', 'six of 8', 'six out of eight', '6 rooms out of 8', 'έξι στα οκτώ', 'έξι από 8 δωμάτια'],
            ['6 of ten rooms', '6 rooms out of 10', 'six out of ten', '8 of 8', '6 από 10 δωμάτια']);
    }
    check('tourism-x1', 1, 1, ['four out of ten', 'τέσσερα στα δέκα', 'four of 10'], ['four of five', 'fourteen of ten']);
});

test('a clock separator or a room label differs from a minus attached to a temperature', () => {
    check('hvac-refrigeration-03', 2, 7, ['Temp 29°C'], ['Temp−29°C', 'Θερμοκρασία−29°C']);
    check('tourism-02', 1, 7, ['10:00–10:45', '10:00-10:45', 'At 10:45'], ['10:00–10:15', '09:45']);
    check('tourism-01', 1, 9, ['Room no. –507', 'Room No -507', 'Rm. –507', 'Room 507'], ['Room no. –508']);
});

test('the coffee delay is a duration, distinct from a clock with the same minutes', () => {
    for (const blank of [7, 9, 10, 11, 12]) {
        check('tourism-02', 1, blank,
            ['Forty-five minutes late', 'forty five minutes', 'σαράντα πέντε λεπτά', 'The delay was 00:45', '0:45 late'],
            ['Served at 00:45', '09:45 am', 'forty minutes late', 'Delay: 00:35']);
    }
});

// Dates, clock times and short forms as a learner types them. Fails against the
// unmodified tree: 4 of 4.
test('a date counts with its ordinal, its article and the month cut short', () => {
    check('hvac-refrigeration-03', 1, 1,
        ['15th March', '15th of March', 'the 15th of March 2024', 'March the 15th', 'March 15th', '15 Mar', 'Mar. 15', '15η Μαρτίου'],
        ['5th March', '16th of March', 'March 5th', '15th May', '25 Mar']);
    check('tourism-04', 1, 8, ['5th October', 'by the 5th of October', 'Oct 5', '30th September', '15th of November'],
        ['25th October', '5th December', 'Oct 15']);
    check('tourism-04', 2, 6, ['15th November', '15 Nov'], ['5th November', '15th October']);
});

test('a clock time counts in twelve-hour notation and in words', () => {
    check('tourism-x1', 1, 4, ['3 p.m.', '3:00 PM', '3:00', '3 o\'clock', 'three o’clock', 'at 3', '3 in the afternoon'],
        ['2 pm', '3:50', '03:00', '3:00 am', '12:00']);
    check('tourism-x1', 2, 4, ['3:50 pm', '3.50 p.m.', '3:50'], ['3:50 am', '4:50 pm', '3:15']);
    check('tourism-01', 1, 4, ['quarter past eleven', '11:15 at night'], ['quarter to eleven', 'half past eleven']);
    check('tourism-01', 2, 14, ['9 a.m.', 'at 9', 'nine o\'clock', '9 in the morning'], ['9 p.m.', '21:00', '9 in the evening', 'at 10']);
    check('tourism-03', 1, 5, ['1:45 pm', '2 p.m.', 'quarter to two'], ['1:45 am', '2 a.m.', 'half past four']);
});

test('a short form counts as its two words, with either apostrophe', () => {
    checkKey({ accept: { en: ['was not done', 'did not listen', 'can not enter'], el: [] } },
        ['It wasn\'t done', 'it wasn’t done', 'He didn’t listen', 'didnt listen', 'we can\'t enter', 'we cannot enter'],
        ['It was done', 'He listened', 'we can enter']);
    check('hvac-refrigeration-02', 1, 11, ['minus 17', '- 17 °C'], ['minus 7', '17 °C above zero']);
});

test('a count in words can be followed by ago, late or left', () => {
    check('hvac-refrigeration-02', 2, 8, ['Fourteen months ago', 'about fourteen months ago', 'over fourteen months'],
        ['fourteen days ago', 'eight months ago']);
    check('hvac-refrigeration-02', 2, 9, ['eight months late', 'eight months overdue'], ['eight weeks late']);
    check('hvac-refrigeration-04', 1, 13, ['just two rolls', 'only two rolls left'], ['two metres left']);
});

// Plain wordings of a right answer that the key of the blank lacked. Fails
// against the unmodified tree: 3 of 3.
test('a refrigeration blank takes the plain wording of its answer', () => {
    check('hvac-refrigeration-01', 1, 6, ['loose', 'brittle'], ['new', 'clean']);
    check('hvac-refrigeration-03', 2, 13, ['she was not told', 'nobody told her', 'they did not inform her'], ['she was happy', 'she knew the limits']);
    check('hvac-refrigeration-04', 1, 15, ['3/8" unions', 'more unions'], ['tape', 'gloves']);
    check('hvac-refrigeration-03', 1, 1, ['15 Μαρτίου', '15η Μαρτίου'], ['29 Μαρτίου', '5η Μαρτίου']);
});

test('a hotel blank takes the plain wording of its answer', () => {
    check('tourism-x1', 1, 6, ['had no food', 'had run out', 'had nothing left'], ['was full', 'was delicious']);
    check('tourism-05', 1, 12, ['the contract', 'losing the corporate contract'], ['the weather', 'the towels']);
    check('tourism-02', 2, 8, ['the staff were not informed', 'emails went to the wrong address'], ['the coffee was cold', 'the hall was big']);
    check('tourism-04', 2, 4, ['the contracts are not signed', 'the supplier is pending'], ['the pool is blue']);
});

test('the training mission takes the plain wording of its answer', () => {
    check('week0-ministry-01', 1, 5, ['us', 'our team'], ['the Minister', 'nobody']);
    check('week0-ministry-01', 2, 2, ['MA 45', 'MA-45'], ['MA-54', '45']);
});

// A short wording such as "working" or "fine" also stands in the opposite of a
// result and in an empty remark. Fails against the first list of plain
// wordings: 2 of 2.
test('a refrigeration result does not count through its opposite or an empty remark', () => {
    check('hvac-refrigeration-03', 1, 12, ['the unit is working', 'it works', 'the installation was successful'], ['not working', 'it is not working', 'no success']);
    check('hvac-refrigeration-03', 1, 8, ['it worked well', 'fine'], ['it never worked properly', 'not good']);
    check('hvac-refrigeration-03', 1, 13, ['the work was completed'], ['not completed', 'nothing was done', 'she completed the checklist', 'she was satisfied']);
    check('hvac-refrigeration-03', 2, 5, ['it would be fine', 'normal use would not be a problem'], ['it is fine', 'no problem']);
    check('hvac-refrigeration-03', 2, 12, ['he told her about the limits', 'he informed her'], ['everyone was informed', 'he never told her']);
    check('hvac-refrigeration-03', 2, 13, ['she did not know about the limits', 'he told her nothing', 'nobody explained it', 'she knew nothing'], ['I do not know', "I don't know", 'not known', 'nothing', 'I did not understand']);
    check('hvac-refrigeration-04', 2, 8, ['not yet started', 'not finished'], ['not yet', 'I do not know yet']);
    check('hvac-refrigeration-x1', 2, 5, ['the pipe is sealed', 'the pressure is stable'], ['not sealed', 'not stable']);
});

test('a hotel finding does not count through its opposite or an empty remark', () => {
    check('tourism-05', 1, 9, ['a fine', 'the hotel can be fined'], ['it is fine', 'everything is fine', 'legal', 'a legal risk']);
    check('tourism-02', 1, 14, ['the front desk did not know', 'they knew nothing'], ['I do not know', "we don't know", 'not known']);
    check('tourism-02', 2, 10, ['the front desk was not informed', 'they knew nothing'], ['I do not know', 'everyone was informed', 'they had no training']);
    check('tourism-02', 2, 11, ['they were not informed', 'nobody told the others', 'they had no meeting'], ['everyone was informed', 'nobody knows', 'there was a meeting']);
    check('tourism-03', 1, 10, ['a cleaner took them', 'her jewels were stolen'], ['nothing was stolen', 'she never took them']);
    check('tourism-03', 1, 12, ['the door lock record', 'lock log'], ['the door was locked']);
    check('tourism-03', 2, 9, ['he told nobody', 'nobody was told'], ['nobody knows', 'it does not say']);
    check('tourism-x1', 2, 7, ['the wrong bill', 'a billing error', 'it was charged by mistake'], ['nothing wrong', 'no mistake']);
});

// A learner who writes that they do not know has given no answer. Fails
// against the unmodified tree: 2 of 2.
test('an answer that says "I do not know" counts in no blank of any story', () => {
    const nonAnswers = [
        'I do not know', "I don't know", 'I don’t know', 'we do not know', "we don't know", 'I do not know the answer',
        'I am not sure', "I'm not sure", 'not sure', 'no idea', 'I have no idea', 'we have no idea',
        'δεν ξέρω', 'δεν ξέρουμε', 'δεν γνωρίζω', 'δεν γνωρίζουμε', 'δεν είμαι σίγουρος', 'δεν είμαι σίγουρη', 'δεν έχω ιδέα',
        // What follows goes with it, even where it names what the blank asks for.
        'I do not know what happened', 'I do not know if it works', "I don't know if it was signed", 'we do not know who took it',
        'I have no clue', 'I really do not know', "I can't remember what he said", 'not sure if the drain works',
        'δεν ξέρω τι έγινε', 'δεν ξέρω αν λειτουργεί', 'δεν το γνωρίζω', 'δεν θυμάμαι τι είπε'
    ];
    const blanks = new Set(), counted = [];
    for (const story of Object.values(SCENARIOS_DATA).flatMap(s => s.scenarios)) {
        story.locations.forEach((location, station) => {
            (location.writingTask?.scaffolding?.high?.answers || []).forEach((key, blank) => {
                if (!key) return;
                const name = `${story.id} st. ${station + 1} blank ${blank + 1}`;
                blanks.add(name);
                for (const value of nonAnswers) {
                    if (matcher.gradeAgainstSpec(key, value) === 'correct') counted.push(`${name}: ${value}`);
                    if (AnswerKey.gradeBlank(key, value) === 'correct') counted.push(`${name}, classroom: ${value}`);
                }
            });
        });
    }
    assert.equal(blanks.size, 312, 'the walk found a different number of keyed blanks');
    assert.deepEqual(counted, []);
});

test('the blanks that took a bare "not" or "no" keep the right answers', () => {
    check('tourism-x1', 1, 5,
        ['was not done', "wasn't signed", 'did not take place', 'was not carried out', 'has not been signed', 'was never done',
            'δεν έγινε', 'δεν υπογράφηκε', 'δεν ολοκληρώθηκε', 'δεν πραγματοποιήθηκε', 'δεν είχε υπογραφεί'],
        ['was good', 'I cannot read it', "I can't find it"]);
    check('tourism-x1', 1, 6,
        ['was not refilled', "wasn't restocked", 'did not have food', 'was not full', 'was not kept full',
            'δεν ανανεώθηκε', 'δεν γέμισε ξανά', 'δεν είχε φαγητό', 'δεν ήταν γεμάτος'],
        ['was full', 'I cannot read it', "I can't find it"]);
    check('tourism-02', 1, 14, ['η υποδοχή δεν γνώριζε', 'δεν γνώριζαν τίποτα', 'δεν γνωρίζει'], ['δεν ξέρω']);
    check('tourism-03', 2, 10, ['no', 'No, the staff had no idea', 'no, they did not steal', 'όχι'], ['yes', 'no idea']);
});

// A hyphen between two letters reads as a space, in the key and in the answer.
// Fails against the unmodified tree: 2 of 3. The third holds what must not move.
test('a word with its hyphen, with a space or in one piece is the same answer', () => {
    check('tourism-01', 2, 15, ['wake-up call', 'a wake up call', 'a wake‑up call', 'Wakeup call'], ['wake him', 'a phone call at the desk']);
    check('tourism-01', 2, 12, ['all-inclusive', 'all inclusive', 'the All Inclusive package'], ['all', 'inclusive']);
    check('tourism-03', 1, 12, ['key card', 'key-card', 'keycard'], ['key']);
    check('hvac-refrigeration-02', 1, 7, ['ice free', 'ice-free', 'frost free'], ['ice']);
    for (const accept of [{ en: ['check-in'] }, { en: ['check in'] }, { el: ['τσεκ-ιν'] }, { el: ['τσεκ ιν'] }]) {
        const words = accept.en ? 'check in' : 'τσεκ ιν';
        checkKey({ accept }, [words, words.replace(' ', '-'), words.replace(' ', '\u2011'), words.replace(' ', '\u2010')], [words.split(' ')[0]]);
    }
    // Only a key with a hyphen takes its words joined.
    checkKey({ accept: { en: ['check-in'] } }, ['checkin'], []);
    checkKey({ accept: { en: ['not able'] } }, ['not able', 'not-able'], ['notable']);
});

test('a hyphen in a word leaves dates, times and short forms readable', () => {
    checkKey({ accept: { en: ['14:30'] } }, ['half past two', 'half-past two'], ['half-past three']);
    check('tourism-03', 2, 10, ['no'], ['no-idea']);
});

test('a hyphen beside a digit is still a range, a minus sign or a code', () => {
    checkKey({ num: { value: -18, tol: 1 }, unit: '°C' }, ['-18', '-18 °C', '−18'], ['18', '2-18']);
    checkKey({ range: { min: 2, max: 4 }, unit: 'months' }, ['2-4', '2-4 months', 'two-four months', '3'], ['2-5', '1-4']);
    checkKey({ accept: { en: ['-18'] } }, ['-18'], ['18']);
    checkKey({ accept: { en: ['ma-45'] } }, ['MA-45', 'ma-45'], ['MA 45', 'MA45', '45']);
    checkKey({ accept: { en: ['4-star'] } }, ['4-star'], ['4 star', '4star']);
});

// Found when a second reader went through the plain wordings above. Fails
// against the first list of them: 6 of 7.
test('no right answer lost its mark when a blank gained plain wordings', () => {
    check('tourism-x1', 1, 5, ['has not taken place', 'had not been performed', 'we did not carry out the check', 'was not yet done',
        'δεν έχει ολοκληρωθεί', 'δεν είχε πραγματοποιηθεί', 'δεν ήταν υπογεγραμμένος'], ['took place']);
    check('tourism-x1', 1, 6, ['was not replaced', 'was not refreshed', 'did not get more food', 'δεν έγινε ανανέωση', 'δεν έχει ανανεωθεί'], ['was replaced']);
    check('hvac-refrigeration-03', 1, 1, ['δεκαπέντε Μαρτίου'], ['δεκαέξι Μαρτίου', '29 Μαρτίου']);
});

test('what somebody in the story did not know is an answer', () => {
    checkKey({ accept: { en: ['did not know', 'the door'] } },
        ['the staff did not know', 'she did not know about it', 'I do not know, but the door was open'],
        ['I do not know the door', 'I am not sure about the door', 'I have no idea who opened the door']);
    checkKey({ accept: { el: ['δεν ηξερ', 'πορτα'] } }, ['το προσωπικό δεν ήξερε', 'δεν ξέρω, αλλά η πόρτα ήταν ανοιχτή'], ['δεν ξέρω για την πόρτα']);
});

test('the opposite of a finding does not count through a plain wording', () => {
    check('hvac-refrigeration-03', 2, 12, ['he told her about the limits'], ['he told her nothing', 'he told her the unit was perfect', 'clearly']);
    for (const blank of [9, 10, 11, 12]) check('tourism-02', 1, blank, ['no technician on site'], ['the technician was there all three days']);
    check('hvac-refrigeration-x1', 2, 4, [], ['it runs without vibration']);
    check('hvac-refrigeration-03', 2, 5, [], ['it was fine', 'the customer was fine']);
    check('tourism-02', 2, 11, [], ['the messages were clear']);
});

test('the answer of the next blank does not count through a plain wording', () => {
    check('hvac-refrigeration-02', 2, 7, ['the overload protection tripped'], ['overload']);
    check('tourism-01', 2, 12, [], ['a free dinner']);
    check('tourism-01', 2, 15, [], ['601', '507', 'upgrade']);
    for (const blank of [3, 4, 5, 6]) check('tourism-02', 2, blank, ['the coffee was late'], ['the 30% budget cut', 'technical problem', 'the handover']);
    check('tourism-03', 2, 9, [], ['the husband moved them to the safe']);
    check('tourism-03', 1, 10, [], ['housekeeping was cleaning the room']);
    check('tourism-06', 1, 6, [], ['she wants live music']);
    check('tourism-06', 1, 8, [], ['only 4 stations']);
    check('tourism-x1', 2, 6, [], ['agency contract had run out']);
    check('tourism-x1', 2, 14, [], ['staff must fill the complaint form']);
    check('hvac-refrigeration-04', 2, 8, [], ['waiting for fittings']);
    check('hvac-refrigeration-04', 2, 14, ['empty the tray'], ['fix the drain', 'check room 105']);
});

test('a wrong answer does not count because it shares a word with a plain wording', () => {
    const wrong = [
        ['hvac-refrigeration-02', 1, 19, 'the door is broken', 'the alarm is not working'],
        ['hvac-refrigeration-03', 1, 10, 'shut down the AC'],
        ['hvac-refrigeration-03', 2, 8, 'she was working'],
        ['hvac-refrigeration-04', 1, 4, 'tomorrow evening', 'eighteen o\'clock'],
        ['hvac-refrigeration-04', 1, 5, 'mount the outdoor unit', 'power off the unit'],
        ['hvac-refrigeration-04', 1, 9, 'tighten the bolts'],
        ['hvac-refrigeration-04', 1, 15, '3/8 pipe', '18 m of 3/8 pipe'],
        ['hvac-refrigeration-04', 2, 17, 'tomorrow evening', 'seventeen'],
        ['hvac-refrigeration-x1', 1, 8, 'the clips are loose'],
        ['tourism-01', 2, 6, 'a superior room'],
        ['tourism-02', 1, 3, 'the hotel director'],
        ['tourism-02', 1, 16, 'a technical problem'],
        ['tourism-03', 1, 14, 'the safe was locked'],
        ['tourism-04', 2, 9, 'the pool was cleaned', 'the leak repair was booked'],
        ['tourism-04', 2, 10, 'the pool was cleaned', 'the leak repair was booked'],
        ['tourism-05', 1, 10, 'the staff are under pressure'],
        ['tourism-05', 2, 8, 'move the guests to another hotel'],
        ['tourism-06', 2, 12, 'move the gala to the pool'],
        ['tourism-x1', 2, 5, 'not enough towels']
    ];
    for (const [story, station, blank, ...values] of wrong) check(story, station, blank, [], values);
});

// What the station's own role cards, word list and points say is an answer.
// Fails against the unmodified tree: 1 of 1.
test('an answer in the words of the station\'s own cards counts', () => {
    check('hvac-refrigeration-01', 2, 4, ['push the heat out'], ['push the button']);
    check('hvac-refrigeration-02', 1, 19, ['the refrigerant did not flow'], ['the refrigerant was flowing']);
    check('hvac-refrigeration-02', 1, 20, ['it got warm'], ['it was cold']);
    check('hvac-refrigeration-02', 2, 7, ['the motor drew too much electrical current'], ['no current']);
    check('hvac-refrigeration-02', 2, 18, ['the products were frozen', 'the frozen meat'], ['the products were spoiled']);
    check('hvac-refrigeration-02', 2, 20, ['monthly checks were skipped'], ['a power failure']);
    check('hvac-refrigeration-03', 1, 5, ['a wall built later blocks it'], ['there is no wall', 'is not blocked']);
    check('hvac-refrigeration-03', 1, 11, ['60 cm clearance'], ['20 cm']);
    check('hvac-refrigeration-03', 1, 12, ['the unit cooled the room', 'the unit was OK'], ['the unit was not OK', 'the unit never cooled the room']);
    check('hvac-refrigeration-x1', 2, 4, ['the anti-vibration mounts are still in the van'], []);
    check('tourism-01', 1, 11, ['a "Do Not Disturb" error', 'a system error'], []);
    check('tourism-01', 2, 8, ['the Junior Suite'], ['507', 'a garden room']);
    for (const blank of [3, 4, 5, 6]) {
        check('tourism-02', 2, blank, ['the shift handover paper went to the wrong mailbox', 'the request was classified low priority',
            'the complaints were logged as general feedback', 'the menu was changed'], ['the weather', 'everything was fine']);
    }
    check('tourism-02', 2, 9, ['the request was classified low priority'], []);
    check('tourism-02', 2, 11, ['the chef told no one'], []);
    check('tourism-02', 2, 12, ['Sofia was off-site and read it only at 14:00'], []);
    check('tourism-x1', 2, 5, ['nobody checked the room'], []);
    check('tourism-x1', 2, 6, ['no cover was planned'], []);
    check('tourism-x1', 2, 8, ['she complained twice'], []);
    check('tourism-x1', 2, 9, ['the agency contract had run out'], []);
});

// The records of March show 60 cm; the 20 cm are of the wall built later, and
// the word "clearance" alone took both. Fails against the unmodified tree: 1 of 1.
test('the space around the unit counts as the installation records show it', () => {
    check('hvac-refrigeration-03', 1, 11, ['60 cm of space', 'the clearance was OK'],
        ['only 20 cm clearance', 'there was no clearance', 'the clearance was too small', 'the clearance was not OK']);
});

// The clock of a stay, of a span and of a quantity. Fails against the first
// reading of twelve-hour times: 1 of 1.
test('"at night", a span of hours and "at 3 people" are not read as one afternoon hour', () => {
    checkKey({ accept: { en: ['15:00'] } }, ['at 3', 'at 3 in the afternoon', 'at 3, before check-in', 'three p.m.'],
        ['at 3 at night', '3 at night', 'at 3 people', 'at 3 metres', 'from 2 to 3 p.m.', 'between 2 and 3 pm', '2-3 pm']);
    checkKey({ accept: { en: ['23:00'] } }, ['11 at night', 'at 11 at night'], ['11 in the morning']);
    checkKey({ accept: { en: ['00:30'] } }, ['12:30 at night'], ['12:30 in the afternoon']);
    checkKey({ accept: { en: ['15 march'] } }, ['15-March', 'March, 15', 'Mar. 15'], ['March, 25']);
});

// Found when a third reader went through the matcher and the plain wordings.
// Fails against the second list of them: 8 of 8.
test('"I do not know" counts in no blank, however it is put, a blank for a number included', () => {
    const bare = [
        'I am still not sure', "I'm not quite sure", 'I do not have any idea', "I don't have a clue", "I haven't got a clue", "I haven't any idea",
        "I also don't know", "I don't understand", "I wouldn't know", 'I am unsure', "I can't say", 'idk', 'our team does not know',
        'δεν έχω καμία ιδέα', 'δεν είμαι καθόλου σίγουρος', 'δεν καταλαβαίνω', 'δεν μπορώ να πω', 'δεν έχω την απάντηση'
    ];
    // {word} is what the blank asks for.
    const about = [
        "I'm not quite sure if it is {word}", "I'm still not sure if {word}", 'I am unsure if {word}', "I don't have a clue if {word}",
        'I do not have any idea if {word}', "I can't say if it was {word}", 'idk if {word}', 'I do not know, if it is {word}',
        'I do not know (if it is {word})', 'I do not know exactly if it is {word}', 'I am not sure if it is {word}',
        'δεν έχω καμία ιδέα αν {word}', 'δεν είμαι καθόλου σίγουρος αν {word}', 'δεν μπορώ να πω αν {word}', 'δεν ξέρω, αν {word}'
    ];
    const counted = [];
    let blanks = 0;
    for (const story of Object.values(SCENARIOS_DATA).flatMap(s => s.scenarios)) {
        story.locations.forEach((location, station) => {
            (location.writingTask?.scaffolding?.high?.answers || []).forEach((key, blank) => {
                if (!key) return;
                blanks++;
                const word = key.accept ? key.accept.en[0] : String(key.num ? key.num.value : key.range.min);
                // The one blank for what is not known yet takes "I do not know if the Wi-Fi …".
                const answers = key.asksUnknown ? bare : bare.concat(about.map(text => text.replace('{word}', word)));
                for (const value of answers) {
                    for (const verdict of [matcher.gradeAgainstSpec(key, value), AnswerKey.gradeBlank(key, value)]) {
                        if (verdict === 'correct') counted.push(`${story.id} st. ${station + 1} blank ${blank + 1}: ${value}`);
                    }
                }
            });
        });
    }
    assert.ok(blanks >= 273, `only ${blanks} keyed blanks`);
    assert.deepEqual(counted, []);
    check('hvac-refrigeration-01', 2, 3, ['22 bar', 'not sure, 22 bar', 'I am not sure, about 22 bar'], ['I do not know if it is 22 bar', 'I am not sure if it is 22 bar']);
});

test('what comes after "not sure" still counts when it is an answer', () => {
    check('tourism-01', 1, 4, ['not sure - 23:15', 'not sure, 23:15'], ['not sure']);
    check('hvac-refrigeration-03', 1, 1, ['not sure - 15 March'], ['not sure - 16 March']);
    check('hvac-refrigeration-01', 2, 1, ['not sure - dirty', "I'm not sure however it looks dirty", 'I do not know the word, they are dirty', 'I do not know why it is so dirty'],
        ['not sure if dirty', 'I do not know, if it is dirty']);
    check('tourism-02', 1, 14, ['We do not know why the wi-fi was slow', 'I do not know why the Wi-Fi failed', 'We are not sure why the wifi was slow',
        'δεν ξέρουμε γιατί το wi-fi ήταν αργό', 'we do not know what happened with the wi-fi'], ['we do not know']);
});

test('a key of the bare word "not" takes no short form of another fact', () => {
    check('tourism-x1', 1, 5, ["wasn't signed", 'was not done', "didn't take place", "wasn't carried out", "hasn't been signed", "isn't done", "they didn't sign it"],
        ["isn't a problem", "wasn't late", "didn't find any problem", "I couldn't find it"]);
    check('tourism-x1', 1, 6, ["didn't have food", "wasn't refilled", "there wasn't enough food", 'was finished', 'the food had finished early'],
        ["wasn't bad", "didn't run late", 'finished at 10:30', 'the buffet finished at 10:30']);
});

test('the day of a visit counts in the usual Greek ways of writing it', () => {
    check('hvac-refrigeration-03', 1, 1,
        ['15 η Μαρτίου', '15 - Μαρτίου', '15. Μαρτίου', '15/Μαρτίου', '15, Μαρτίου', 'δέκα πέντε Μαρτίου', 'δεκάτη πέμπτη Μαρτίου', 'τη 15η του Μαρτίου',
            '15 του μηνός Μαρτίου', '15 th of March', 'visit 2, March 15'],
        ['29 - Μαρτίου', '29η του Μαρτίου', '5. Μαρτίου', 'visit 15, March 29']);
});

test('a wording may have to open or to close its clause', () => {
    const key = { accept: { en: ['cool'], also: ['it works$', '^planning$', '^going down', 'tests ok$'] } };
    checkKey(key, ['it works', 'It works.', 'it works, and it is quiet', 'it works and cools', 'The planning', 'planning, organisation', 'bookings: going down fast', 'the tests OK', 'cool'],
        ['it works badly', 'it works only at night', 'good planning', 'planning was good', 'the price is going down', 'unit workshop']);
    assert.equal(AnswerKey.expectedText(key, 'en'), 'cool');
    checkKey({ accept: { en: ['joint 4'] } }, ['joint 4', 'at joint 4, near the wall'], ['joint 40', 'joint 45']);
});

test('the opposite of a refrigeration finding does not count through a shared word', () => {
    check('hvac-refrigeration-03', 1, 11, ['the tests passed', 'test results', "Sofia's signature", 'it was tested', 'the cooling test was ok'],
        ['the tests failed', 'the unit failed the cooling test', 'the unit was not tested', 'the customer signature is missing']);
    for (const blank of [4, 12]) check('hvac-refrigeration-03', 1, blank, ['the unit works', 'it works well', 'the system is working'], ['the unit works badly', 'the system works badly', 'it works only at night']);
    for (const blank of [8, 14]) check('hvac-refrigeration-03', 2, blank, ['the unit works', 'it works fine'], ['the unit works badly', 'it works only at night']);
    check('hvac-refrigeration-03', 2, 8, ['the system was working'], ['the unit was working badly', 'she was working']);
    check('hvac-refrigeration-03', 2, 5, ['it would be fine'], ['the unit does not work in extreme weather']);
    check('hvac-refrigeration-03', 1, 3, ['on very hot days it may struggle', 'when it is very hot it cools less'], ['the apartment is very hot', 'the outdoor unit gets very hot']);
    for (const blank of [8, 9]) check('hvac-refrigeration-04', 2, blank, ['not ready', 'the rooms are ready for work'], ['not ready for work']);
    check('hvac-refrigeration-04', 2, 5, ['parts are missing', 'missing connections'], ['the keys are missing']);
    check('hvac-refrigeration-02', 2, 3, ['very low'], ['is empty']);
    check('hvac-refrigeration-04', 2, 12, [], ['a bucket']);
    check('hvac-refrigeration-01', 2, 2, ['leaves and dirt'], ['grass', 'plants']);
});

test('the opposite of a hotel finding does not count through a shared word', () => {
    check('tourism-06', 2, 12, ['15 metres from the pool', 'move the stations away from the pool', 'move the cooking stations'],
        ['8 m from the pool', '2 m from the pool', 'move the stations next to the pool', 'move the stations closer to the pool']);
    check('tourism-06', 1, 6, ['music until 11', 'no music after 11 pm', 'the music must stop at 11 pm', 'the music must stop'],
        ['music until midnight', 'music until 2 am', 'music must stop at midnight', 'no music after 8 pm']);
    check('tourism-06', 1, 5, ['no branding near them', 'a diet menu', 'they do not want advertising'], ['more advertising', "the sponsor's logo", 'they want branding']);
    check('tourism-03', 2, 11, ['the items were found', 'he had moved them', 'nothing was stolen', 'the jewellery was found'],
        ["the items were found in the maid's bag", 'the attendant had moved them', 'the jewellery was found in the pool']);
    check('tourism-x1', 2, 9, ['not enough staff', 'two attendants were missing'], ['not enough food at breakfast', 'not enough towels', 'the inspections were missing']);
    check('tourism-x1', 2, 7, ['the bill was wrong', 'a mistake on the bill'], ['the refill was wrong']);
    const facts = [[1, 9], [1, 10], [1, 11], [1, 12], [2, 3], [2, 4], [2, 5], [2, 6]];
    for (const [station, blank] of facts) check('tourism-02', station, blank, ['the temperature was too high', 'high temperature', 'temperature'], ['the temperature was perfect', 'the temperature was normal']);
    for (const blank of [9, 10, 11, 12]) check('tourism-02', 1, blank, ['slow internet', 'the technician was not there'], ['the internet was fast', 'the technician was not late']);
    check('tourism-02', 1, 15, ['bad planning', 'nobody organised it', 'planning'], ['the organisation was good', 'good planning', 'the wrong email', 'the wrong inbox']);
    for (const blank of [9, 10]) check('tourism-04', 2, blank, ['85 rooms were cleaned', 'rooms cleaned', 'flagged 18 rooms'],
        ['cleaned all rooms', 'cleaning the pool', 'the cleaning is not finished', 'jobs logged']);
    check('tourism-04', 1, 3, ['bookings are falling', 'going down'], ['the ceiling is falling']);
    check('tourism-05', 2, 7, ['the villa is not insured'], ['the villa is insured']);
    check('tourism-05', 1, 10, ['bad publicity', 'elena may write an article'], ['good publicity', 'elena is happy']);
    check('tourism-01', 2, 3, ['it needs repair'], ['plumbing', 'a flood']);
    check('tourism-01', 2, 12, [], ['a boat trip']);
    check('tourism-03', 1, 14, ['they talked to the housekeeper'], ['the room was secured', 'the door was locked']);
});

test('the answer of another blank of the same station does not count', () => {
    check('hvac-refrigeration-04', 2, 13, ['correct the slope', 'a new slope', 'change the route'], ['uphill slope', 'the slope is wrong']);
    check('hvac-refrigeration-02', 1, 14, ['the manager arrived', 'the leak was noticed', 'she discovers the damage'], ['we arrived', 'the technicians arrived']);
    check('tourism-06', 1, 3, ['twelve chefs'], ['at least 10 chefs']);
    check('tourism-x1', 2, 14, ['the attendant must stay', 'a second attendant'], ['the breakfast attendant was moved to a coffee break']);
    check('tourism-x1', 2, 15, ['log every complaint', 'phone the guest'], ['in the duty log at 20:40']);
    check('hvac-refrigeration-04', 1, 14, [], ['18 m of 3/8 pipe']);
});

// Found 25 Dec 2026: the marker of the worn seal stands at the lower corner of the door,
// and a team that wrote so lost the mark ("bottom corner" had it). Fails without the change.
test('the worn seal is at the lower corner, where the scene marks it', () => {
    check('hvac-refrigeration-01', 1, 7, ['the lower corner of the door', 'lower corner', 'bottom corner'], ['the upper corner of the door', 'top corner', 'the corner of the room']);
});
