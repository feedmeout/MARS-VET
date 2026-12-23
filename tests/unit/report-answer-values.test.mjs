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
    const key = scenario.locations[station - 1].writingTask.scaffolding.high.answers[blank - 1];
    assert.ok(key);
    for (const [status, answers] of [['correct', right], ['wrong', wrong]]) {
        for (const value of answers) {
            assert.equal(matcher.gradeAgainstSpec(key, value), status, value);
            assert.equal(AnswerKey.gradeBlank(key, value), status, value);
        }
    }
}

test('the published decimal tolerance includes both endpoints', () => {
    check('hvac-refrigeration-x1', 1, 4,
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
    check('hvac-refrigeration-01', 2, 12,
        ['3', '3–4', '3 to 4 months', 'κάθε 3 έως 4 μήνες'],
        ['3–12 months', '3 έως 7', '3 to 9', '3 weeks', '4-6 months', '3 μέχρι 8 μήνες', 'between 3 and 8 months']);
    check('hvac-refrigeration-01', 2, 13,
        ['10-15%', '10.5–14,5%', '12%'], ['10–50%', '12% to 77%', '10 euros', 'between 12% and 50%']);
    check('hvac-refrigeration-x1', 1, 4,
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
    check('hvac-refrigeration-01', 2, 12,
        ['3', '4 months', '3.5 months', '3 months to avoid repeat faults'],
        ['3–', '3 to', '3 έως', '3– months']);
    check('hvac-refrigeration-01', 2, 13, ['10%', '12.5%'], ['10–%', '10% to']);
});

test('words, list marks and rooms beside a reading leave the mark as it is', () => {
    check('hvac-refrigeration-01', 2, 3,
        ['22 bar today', '22 today', '- 22 bar', '– 22', 'today 22 bar', '22 τώρα'], ['-22 bar', '22 to']);
    check('hvac-refrigeration-01', 1, 3, ['6 °C today'], ['- 6 °C', '– 6']);
    check('tourism-01', 1, 5, ['5 days', '- 5', '5 μέρες'], ['5 weeks', '14 days']);
    check('hvac-refrigeration-04', 2, 23, ['301/302', '301/302/303'], ['301/402']);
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
    check('tourism-05', 1, 9, ['2251/1994'], ['2252/1994']);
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
    check('hvac-refrigeration-01', 2, 12, ['three months', 'τρεις μήνες', 'three to four months', 'κάθε τρεις με τέσσερις μήνες'],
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
