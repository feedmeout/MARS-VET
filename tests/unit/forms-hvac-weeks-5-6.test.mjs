/**
 * The forms of the two HVAC stories of weeks 5 and 6.
 *
 * In the "Same tool" study a class with scaffolding writes on a form in every
 * week, so every built-in story needs one. hvac-refrigeration-05 and -06 had
 * none: their weeks are weeks of light help in the "AR vs paper" study, and the
 * group with scaffolding would have met an empty page there.
 *
 * What has to hold, on the built catalogue and the real answer check:
 *   1. every station of every built-in story has a form, with one answer entry
 *      per blank, and its hints;
 *   2. in the four new forms the answers that a student may write count, in
 *      plain words too, and the near misses do not, for the student's check and
 *      for the teacher's key alike;
 *   3. the blanks for the team's own decisions have no key;
 *   4. a form that is filled in lines up with its key, blank by blank, and the
 *      free text of the weeks of light help lines up with none.
 *
 * Fails against the unmodified tree: 4 of 4.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadUmd } from './source.mjs';

const { SCENARIOS_DATA, AnswerKey, MARSVET_AnswerMatch: matcher } = loadUmd([
    'ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js',
    'ar-app/js/answer-match.js', 'ar-app/js/answer-key.js'
]);
const stories = Object.values(SCENARIOS_DATA).flatMap((d) => d.scenarios);
const formOf = (place) => {
    const [id, station] = place.split('/');
    return stories.find((s) => s.id === id).locations[station - 1].writingTask.scaffolding?.high;
};

// blank: [what counts, what does not]
const SAMPLES = {
    'hvac-refrigeration-05/1': {
        3: [['The expansion valve is stuck closed', 'the TEV is seized shut', 'expansion valve, jammed', 'the valve is stuck',
            'the valve has closed and does not open', 'TEV, closed', 'η εκτονωτική βαλβίδα κόλλησε κλειστή', 'valve blocked',
            'the thermostatic expansion valve failed', 'the valve broke'],
            ['the compressor', 'the fan', 'the thermostat', 'the door', 'it works', 'ο συμπιεστής']],
        4: [['0.5 bar', '0,5', '0.5', 'it is 0.5 bar'],
            ['5 bar', '2 bar', '2-3 bar', '1.5', '0.5 °C']],
        5: [['5', '+5 °C', '5 degrees', 'plus 5', '5°C and rising', '+5 °C, climbing'],
            ['-5', '7', '0-4 °C', '8 °C', '5 bar']],
        6: [['wrench marks, someone hit it', 'wrench marks: an old repair', 'dents from a wrench', 'from a previous repair',
            'somebody repaired it before', 'σημάδια από κλειδί', 'an old quick repair', 'a tool hit it',
            'there was a repair before', 'it was repaired in the past'],
            ['rust', 'nothing', 'it is new', 'no marks']],
        7: [['€3,000 of seafood', 'the seafood and the wedding', 'the wedding on Sunday', '8000 euros', 'her money', 'the fish',
            'the order of €8,000', '3000 €', 'θαλασσινά 3.000 €', 'the contract', 'the catering order'],
            ['nothing', 'the van', 'the valve']],
        8: [['2.5 hours', '2,5 hours', 'about two and a half hours', '2 and a half hours', '2 hours and 30 minutes', '2h30',
            '150 minutes', 'around 2.5 h', 'δυόμισι ώρες'],
            ['48 hours', '2 hours', '5 hours', '25 hours', '10 pm']],
        9: [['it is too small', 'it is not the same size', 'only 4 kW, we need 6', 'it is not an exact match',
            'it is smaller than the old valve', 'the capacity is 33% lower', 'it cools badly', 'the compressor can overheat',
            'not the right one', 'είναι μικρότερη', 'it is weaker', 'the wrong valve', 'it is a TES-5', 'not strong enough',
            'it has less capacity', 'the size is wrong', 'it is not suitable'],
            ['it is perfect', 'no problem', 'it is too big', 'it is expensive', 'it is the correct one']],
        10: [['tonight by 10 PM', '10 p.m.', 'at 22:00', 'by 10 o\'clock tonight', 'before 10 tonight', 'by 10', 'at 10',
            'this evening', 'έως τις 10 μ.μ.', 'by 10pm with the courier', 'with a courier tonight'],
            ['Monday', 'next week', 'never', '8:15 PM', 'tomorrow', '10 am']],
        11: [['liquid slugging', 'liquid can enter the compressor', 'it can destroy the compressor',
            'liquid refrigerant goes back to the compressor', 'damage to the compressor', 'καταστρέφει τον συμπιεστή',
            'the compressor breaks'],
            ['none', 'it is safe', 'it is slow', 'it costs more']],
    },
    'hvac-refrigeration-05/2': {
        3: [['8 °C', '+8', '8 degrees, above the limit', 'eight degrees'],
            ['7', '12', '5 °C', '-8', '92 °C']],
        4: [['92 °C, overheating', '92', 'very hot', 'it is overheated', 'hot, 92 degrees',
            'its oil got hot and the bearings are worn', 'υπερθερμαίνεται', 'damaged'],
            ['cold', 'normal', '8 °C', 'it is OK', '4 °C']],
        5: [['blank', 'it was empty', 'nothing was written', 'not filled in', 'no entries', 'incomplete', 'it is not completed',
            'nobody filled it in', 'κενή', 'without any entry', 'no information', 'it has not been completed'],
            ['complete', 'full', 'signed', 'it was ready', 'correct']],
        6: [['a warning from 3 months ago', 'a previous warning', 'food safety warning', 'the kitchen was flagged before',
            'a violation from three months ago', 'she gave a warning', 'προειδοποίηση πριν από 3 μήνες',
            'an old problem with food safety'],
            ['nothing', 'a wrench', 'the contract']],
        7: [['a €50 repair with a wrench 6 months ago', 'someone hit it with a wrench', 'six months ago', 'a cheap repair',
            'quick repair, 50 euros', 'επισκευή με κλειδί, 50 €', 'a temporary repair', 'a bad repair'],
            ['a new valve', 'none', 'cleaning']],
        8: [['the supervisor answered at 8:45', 'the approval came too late', 'the supervisor did not approve in time',
            'the deadline was 8:15', 'we missed the deadline', 'we needed approval', 'the answer came after 8:15 PM',
            'the boss was late', 'άργησε η έγκριση', 'the deadline passed', 'it was late', 'no approval',
            'approval came 30 minutes late', 'our supervisor replied late'],
            ['the valve was broken', 'the owner said no', 'it was too expensive', 'the traffic']],
        9: [['throw it away, it is above 7 °C', 'we discard it', 'it must be thrown away', 'it goes to the bin',
            'all the seafood is discarded because it is not safe', 'dispose of it', 'it is not safe to eat', 'it cannot be used',
            'τα πετάμε', 'discarded, 8 °C is over the limit', 'it was thrown out', 'we threw it away', 'do not serve it',
            'in the trash'],
            ['we keep it', 'we sell it', 'we serve it on Sunday', 'we freeze it', 'it is safe']],
        10: [['we write that we used a substitute', 'the truth', 'the substitute valve is named', 'we name every part',
            'the real parts', 'that the valve is not the original', 'everything honestly', 'the exact parts',
            'γράφουμε ότι είναι υποκατάστατο', 'we report them all', 'all the details', 'the part is a substitute, TES-5',
            'that it is temporary'],
            ['nothing', 'we hide it', 'that it is the original', 'we do not write it']],
        12: [['switch it off and isolate it', 'turn it off', 'check the oil and the bearings', 'we stop it', 'it needs a check',
            'shut it down', 'κλείνουμε τον συμπιεστή', 'let it cool down', 'keep it off', 'inspection', 'leave it off',
            'do not run it', 'replace it', 'test the compressor'],
            ['run it faster', 'leave it on', 'nothing']],
        13: [['Monday at 10 AM', 'on Monday', '10 a.m.', 'Monday morning', 'Δευτέρα 10 π.μ.', 'Monday 10:00'],
            ['Sunday', 'tonight', '10 PM', 'Tuesday', 'today']],
        14: [['the wedding, €8,000, Sunday', '€8,000 on Sunday', 'catering contract of 8000 euros', 'the wedding order', 'Sunday',
            '8.000 € Κυριακή'],
            ['the valve order', '€50', '€5,000', 'Monday']],
    },
    'hvac-refrigeration-06/1': {
        3: [['the cable tray', 'an electrical tray at 2.4 m', 'the cables of the electrical team', 'the tray crosses the aisle',
            'cables', 'η καλωδιοσκάλα'],
            ['a wall', 'the racks', 'the door', 'the ducts', 'the pipe']],
        4: [['38', '38 °C', '38 degrees in rows 6 and 7', '38°C in rows 6-7'],
            ['35', '23 °C', '18 °C', '380', '38 bar']],
        5: [['the two plans were approved separately', 'the coordination meeting was cancelled', 'nobody compared the plans',
            'they did not check them together', 'nobody checked the plans together', 'the meeting did not take place',
            'no one put the two drawings together', 'the teams did not communicate', 'the HVAC plan does not show the tray',
            'there was no meeting', 'different approvals', 'bad communication', 'lack of communication',
            'οι εγκρίσεις έγιναν χωριστά', 'they were approved at different times', 'they never talked to each other'],
            ['the tray is heavy', 'the racks are hot', 'it was cheap']],
        6: [['the airflow', 'hot spots in the racks', 'the servers will overheat', 'less cold air', 'the cooling will not work',
            'the temperature is too high', 'η ροή αέρα', '23% less air', 'the air cannot pass', 'the CRAC units need space'],
            ['the cost of the cable', 'nothing', 'the colour']],
        7: [['the cost of €21,600', '180 m of extra cable', 'a reroute costs a lot', 'the extra cable', 'it is too expensive',
            'the money', 'το κόστος 21.600 €', 'longer cables', 'rerouting 180 metres', 'they must move all the cables'],
            ['the hot spots', 'nothing', 'the weather']],
        8: [['€5,000', '5000 euros', '5.000 €', 'five thousand euros', '€5000 per day'],
            ['€168,000', '€14,000', '€500', '€50,000', '5']],
        9: [['€168,000', '168000', '168.000 ευρώ', '€168k', '168 thousand euros'],
            ['€14,000', '€5,000', '€21,600', '168', '€16,800']],
        10: [['48 hours', 'two days', '2 days', '48h', '48 ώρες'],
            ['three weeks', '4 days', '24 hours', '480 hours']],
        11: [['the tray can go up to 3.0 m', 'raise the tray to 3 m', 'we can lift the tray',
            'the ceiling can hold the tray at 3 metres', 'to move the tray higher', 'ανύψωση στα 3,0 m', 'up to 500 kg/m²',
            'it can go higher', 'the ceiling is strong enough', '3.0', 'to hang the tray at 3 m'],
            ['nothing', 'to remove the tray', 'to lower it', '2.4 m']],
        12: [['through the ceiling', 'above the ceiling', 'in the ceiling plenum', 'split the cables into two routes',
            'two different routes', 'half of them another way', 'πάνω από την οροφή', 'under the floor', 'around the room'],
            ['across the cold aisle', 'none', 'no route']],
    },
    'hvac-refrigeration-06/2': {
        3: [['they raise the ducts by 300 mm', 'the ducts go higher', 'raise the ducts', 'option A', 'duct change',
            'lift the ducts', 'ανυψώνουν τους αεραγωγούς', 'they move the ducts up 30 cm'],
            ['the cables', 'nothing', 'the floor', 'they buy servers']],
        4: [['85%', '85', '85 percent', '85 %', '85% of the design'],
            ['23%', '60%', '100%', '8.5%', '58']],
        5: [['60% of the cables go under the floor', 'the cables go below the floor', 'they move the cables under the floor',
            'underfloor cables', '60%', 'το 60% των καλωδίων κάτω από το δάπεδο', 'they move most cables', 'cables in the floor'],
            ['the ducts', 'nothing', 'the CRAC units', '85%']],
        6: [['€10,000', '10000', '10.000 €', 'ten thousand euros', '10k'],
            ['€7,500', '€8,000', '€15,000', '€100,000', '€1,000']],
        7: [['€7,500', '7500 euros', '3,000 + 4,500 = 7,500', '7.500 €'],
            ['€3,000', '€4,500', '€10,000', '€15,000', '€75,000']],
        8: [['3.5', '3,5 days', 'three and a half days', '3.5 days', 'τρεισήμισι μέρες', '3 and a half'],
            ['4', '5 days', '35', '3', '2']],
        9: [['1.41', '1,41', 'PUE 1.41', 'it is 1.41, below 1.42'],
            ['1.47', '1.42', '14.1', '1.4']],
        10: [['water above live equipment', 'water can fall on the switchgear', 'a leak on the 2000 A switchgear',
            'the pipe can leak', 'electric shock', 'water near electricity', 'νερό πάνω από τον πίνακα', 'short circuit',
            'water and electricity together', 'the pipe is above the switchgear'],
            ['it is hot', 'nothing', 'noise', 'the floor']],
        13: [['Ioanna Nikolaou', 'the technical director', 'Mrs Nikolaou, the client', 'the client\'s director', 'Ιωάννα Νικολάου',
            'the client'],
            ['Nikos', 'Alexis', 'nobody', 'the contractor', 'Maria']],
    },
};
// The team's own: names, dates, decisions, reasons, actions.
const OPEN = {
    'hvac-refrigeration-05/1': [1, 2, 12, 13, 14], 'hvac-refrigeration-05/2': [1, 2, 11, 15],
    'hvac-refrigeration-06/1': [1, 2, 13, 14, 15], 'hvac-refrigeration-06/2': [1, 2, 11, 12, 14, 15],
};

test('1. every station of every built-in story has a form, its answers and its hints', () => {
    const without = [];
    for (const s of stories) {
        s.locations.forEach((loc, i) => {
            const form = loc.writingTask?.scaffolding?.high;
            const blanks = (form?.template?.match(/_{3,}/g) || []).length;
            if (!blanks || form.answers?.length !== blanks || !(form.hints?.length >= 3)) without.push(s.id + '/' + (i + 1));
        });
    }
    assert.ok(stories.length >= 14, 'the catalogue loads');
    assert.deepEqual(without, []);
});

test('2. right answers count in everyday words, near misses do not', () => {
    const unexpected = [];
    for (const [place, blanks] of Object.entries(SAMPLES)) {
        const form = formOf(place);
        assert.ok(form, place + ' has a form');
        for (const [blank, [right, wrong]] of Object.entries(blanks)) {
            const key = form.answers[blank - 1];
            for (const [verdict, values] of [['correct', right], ['wrong', wrong]]) {
                for (const value of values) {
                    const got = [matcher.gradeAgainstSpec(key, value), AnswerKey.gradeBlank(key, value)];
                    if (got.some((g) => g !== verdict)) unexpected.push(`${place} blank ${blank}: "${value}" is ${got}`);
                }
            }
        }
    }
    assert.deepEqual(unexpected, []);
});

test('3. every other blank is the team\'s own and has no key', () => {
    for (const [place, open] of Object.entries(OPEN)) {
        const answers = [...(formOf(place)?.answers || [])];
        assert.deepEqual(answers.flatMap((key, i) => (key ? [] : [i + 1])), open, place);
        assert.deepEqual(answers.flatMap((key, i) => (key ? [String(i + 1)] : [])), Object.keys(SAMPLES[place]), place);
    }
});

test('4. a filled form lines up with its key, and free text with none', () => {
    for (const place of Object.keys(SAMPLES)) {
        const [id, station] = place.split('/');
        const loc = stories.find((s) => s.id === id).locations[station - 1];
        let blank = 0;
        const filled = String(formOf(place)?.template).replace(/_{3,}/g, () => {
            const sample = SAMPLES[place][++blank];
            return sample ? sample[0][0] : 'our own words';
        });
        const mirror = AnswerKey.buildMirror(loc, filled, 'en');
        assert.ok(mirror?.aligned, place + ': the teacher sees the key beside the report');
        assert.equal(mirror.rows.filter((r) => r.status === 'wrong').length, 0, place);
        const free = AnswerKey.buildMirror(loc, 'We found that the cooler is too warm. We decided to wait for the right part.', 'en');
        assert.ok(!free?.aligned, place + ': free text has no blanks to check');
    }
});
