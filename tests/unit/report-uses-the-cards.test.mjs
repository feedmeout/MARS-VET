/**
 * MARS-VET unit test — a report uses a teammate's card however a student writes
 * the card's fact.
 *
 * A quarter of the report's score, and all of it at the two stories that are
 * written as free text, asks whether the report uses each of the four role cards.
 * The check looked for the card's detail letter for letter: "8 minutes" did not
 * count for the card's "8-minute", nor "6 °C" for "6°C", "9:15 am" for "09:15" or
 * "4700" for "€4,700", so a report with every answer right was told that it "just
 * uses little of your teammates' information". It also took the pieces of a number
 * for the number ("€15,000" earned the card that says €168,000), and the 14 of
 * the date at the head of the form for the card's 14 days.
 *
 * CARDS holds what students write once they have heard each card, for every
 * built-in station: Navigator, Narrator, Recorder, Critic.
 *
 * Runs the real app.js, answer-match.js and cases-framework.js on the real stories.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { appSource, loadMethod, repoSource } from './source.mjs';

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const CARDS = {
    'week0-ministry-01/1': [['Inspector Pixel loaded the report', 'pixel was loading the report'],
        ['the Bureau-Tron was beeping politely', 'the bureau tron beeped'],
        ['error 4.4 teamwork required at 9:10', 'the error came at 9.10'],
        ['form 4-4 was filed at 9:15', 'they filed the form at 9:15 am']],
    'week0-ministry-01/2': [['the route code is MA-45', 'code MA 45'],
        ['the ministry motto is four voices, one story', 'four voices one story'],
        ['the critic approves before we submit', 'at 10:10 the critic must approve'],
        ['the clerk rejects empty fields and missing roles', 'clerk Stavroula rejects a wrong motto']],
    'hvac-refrigeration-01/1': [['the defrost was only 8 minutes last night', 'defrost 8 min instead of 25'],
        ['the door stays open 10-15 minutes every day', 'door open 10 to 15 min a day'],
        ['the temperature is 6 °C and the limit is 5 °C', '6 degrees'],
        ['the compressor runs 40% more', 'compressor works 14 days nonstop']],
    'hvac-refrigeration-01/2': [['mulch blocks 30% of the intake', 'mulch from 14 days ago'],
        ['the lunch service 12:00-15:00 cannot stop', 'lunch is from 12 to 3 pm'],
        ['service every 3 months but the gap was 8 months', 'no service for 8 months'],
        ['the owner pays 10-15% more for electricity']],
    'hvac-refrigeration-02/1': [['the compressor had an 18 A spike at 11:47 PM', 'spike at 23:47'],
        ['the guard called at 02:47', 'the manager called back at 5:50 am'],
        ['the air was warming from 11 PM', 'above freezing at 4:00'],
        ['the policy asks service every 6 months', 'alarm response in 30 minutes']],
    'hvac-refrigeration-02/2': [['E03 high temperature at 22:48', 'E05 low oil'],
        ['the frozen goods held the cold until 2:47', 'from 00:23 to 02:47 the food stayed cold'],
        ['the last service was 14 months ago', 'oil order 4471 was not approved'],
        ['the insurance pays 60% less', 'they need service every 6 months']],
    'hvac-refrigeration-03/1': [['60 cm clearance on 15 March', 'the clearance was 60cm'],
        ['Andreas came on 29 March', 'the customer called three times and Andreas came'],
        ['the room is 26 °C and the set point 18 °C', '26 degrees'],
        ['the Limitations Checklist was blank', 'limitations checklist not filled']],
    'hvac-refrigeration-03/2': [['he advised 18000 BTU but she chose 12000', 'Sofia chose 12,000 BTU'],
        ['28 °C inside and 36 °C outside', 'inside 28 degrees'],
        ['the refrigerant is 15% below the specification', 'charge 15% low'],
        ['three similar complaints about Andreas', 'Andreas has incomplete checklists']],
    'hvac-refrigeration-04/1': [['harness anchors C3 and C4', 'unguarded edge near ODU-1'],
        ['the breaker trips every 45 minutes', 'temporary breaker of ODU-2 trips'],
        ['18 m of liquid line and 7 m suction missing', 'suction pipe is 7 metres short'],
        ['bend radius 35 mm, minimum 50 mm', 'the bend is 35mm']],
    'hvac-refrigeration-04/2': [['room 208 is occupied', 'keycards at reception until 23:00', 'keys until 11 PM'],
        ['the drain of room 105 goes uphill', 'the tray of 105 will overflow'],
        ['the cable is 1.5 mm² and not 2.5 mm²', '1.5mm² on the first floor', 'cable 1.5 mm2'],
        ['rooms 201-204 are star wired', '201 to 204 not chained', 'rooms 201-204 are chained']],
    'hvac-refrigeration-x1/1': [['TR-114 asks 30 bar for 60 minutes', 'no fall allowed in 60 min'],
        ['the first dairy delivery is on Thursday', 'delivery at 6:00'],
        ['a clip every 1.5 metres', 'drawing M-03 a clip every 1.5m'],
        ['J7 was brazed without nitrogen', 'joint J7']],
    'hvac-refrigeration-x1/2': [['vacuum under 500 microns', 'start-up at 4 PM'],
        ['delivery on Thursday at 6 am', 'Thursday'],
        ['4.2 kg of refrigerant', '4,2 kg for 18 metres'],
        ['the unit was moved 20 cm at 11:00', 'moved at 11 am']],
    'tourism-01/1': [['5 nights with full sea view', 'check in after 23:00', 'arrives after 11 PM'],
        ['the concierge closes at 22:00', 'the concierge closes at 10 pm', 'call extension 501'],
        ['room 312 has no king bed', 'three Superior Sea-View rooms'],
        ['room 507 without welcome basket']],
    'tourism-01/2': [['leak in room 507 until 14:00', 'the repair ends at 2 pm'],
        ['a 3 course dinner on the balcony', 'the sunset dinner experience'],
        ['upgrade to Junior Suite 601'],
        ['courtesy call at 9:00', 'courtesy call at 9 am']],
    'tourism-02/1': [['the contract is 18500 euros', 'contract €18,500 with an AV technician'],
        ['the coffee came 45 minutes late', 'the order came at 8:30'],
        ['the projector failed at 9:15', 'the hall was 28 degrees', '28 °C'],
        ['score 2.1', '2.1/10 and bad wifi']],
    'tourism-02/2': [['Elena sent an urgent email at 9:20', 'email to the general manager'],
        ['no fresh prawns for the gala dinner', 'the weather stopped the Aegean prawns'],
        ['Dimitris said the AC was on heating at 6:35', 'at 6.35 the AC was on heating'],
        ['30% less staff', '14 complaints at reception']],
    'tourism-03/1': [['no do not disturb sign at 7:00', 'there was no DND sign at 7 am'],
        ['the room was cleaned 10:00-10:45', 'cleaned from 10 to 10.45'],
        ['valuables on the nightstand at 9:30', '09.30 on the nightstand'],
        ['card 318-B was used at 11:15', 'card 318B']],
    'tourism-03/2': [['the camera was off from 6:00 to 8:00', 'the corridor camera was off 06:00-08:00'],
        ['no note at the desk at 10:45', 'no note for room 318'],
        ['James called at 11:20', 'call logged as technical assistance at 11.20'],
        ['Mr Baxter was in the lobby at 11:08 and 11:30', 'in the lobby at 11.08']],
    'tourism-04/1': [['the wedding on 18 October', 'retreat on 15/11'],
        ['the lift part from Germany takes 12 weeks', 'elevator part 12 weeks'],
        ['Nikos has not signed his winter contract'],
        ['the 4700 euro transfer invoice', 'invoice €4,700 from August']],
    'tourism-04/2': [['leak in room 412 before October', '412 leak'],
        ["Mr. Tanaka's passport", '34 lost items'],
        ['fire inspection on 15 November', '15/11 fire safety inspection'],
        ['the 6000 euro insurance claim', 'claim before 30 September']],
    'tourism-05/1': [['the Andreou couple, Elena Maris and Mr Katsaros', 'honeymooners Andreou'],
        ['option B risks a 22000 contract', 'C loses 1080 euros'],
        ['78% leave bad reviews', 'she has 120000 readers'],
        ['a hotel of the same category', 'it must be in the same area', 'κατάλυμα στην ίδια περιοχή']],
    'tourism-05/2': [['Mr Andreou proposed on the beach', 'Andreou'],
        ['refund 252 euros not 360', 'Katsaros used a promo code'],
        ['the video of Azure Bay had 50000 views', 'Azure Bay Resort video'],
        ['Elena Maris not more than 1 km', 'hotel within 1km']],
    'tourism-06/1': [['the sponsor gives 25000 with 10 chefs', '€25,000 for at least 10 chefs'],
        ['only 4 stations at once', 'the kitchen of Stavros runs 4 stations'],
        ['the sound permit is due 15 October', 'permit deadline 15/10'],
        ['Mrs Papadaki is a VIP guest', 'Papadaki the tourism director']],
    'tourism-06/2': [['open flames 15 metres from the pool', 'flames 15m from the pool'],
        ['Yamamoto wants the private room', 'chef Stavros wants the dining room for chef Yamamoto'],
        ['insurance expires in 10 days', 'shuttles need a 2000 deposit'],
        ['the private dining room is for the Michelin inspector', 'Ktima Voyatzi wine']],
    'tourism-x1/1': [['she arrived at 14:05 and got the room at 15:50', 'arrived 2:05 pm'],
        ['room 305 was ready at 15:45', '305 not inspected'],
        ['refills until 9:05', 'the attendant left for the Argolida Walkers'],
        ['she paid the 46 euro dinner of room 350', '€46 dinner']],
    'tourism-x1/2': [['refund 46 euros and a free night', 'a free night of 165 euros'],
        ['18 rooms per attendant, not 12', '18 rooms each'],
        ['the attendant left at 9:10', 'left for the Argolida Walkers'],
        ['complaints at 20:40', 'complaints at 8:40 pm and on 15 May']],
    'hvac-refrigeration-05/1': [['the hotel had 4200 euros damage after 48 hours', 'in 48 h the hotel lost €4,200'],
        ['the wedding on Sunday is worth 8000 euros', 'an €8,000 wedding'],
        ['the correct valve TES-12 can be here by 10 PM', 'TES 12 is in stock', 'the right valve arrives at 22:00'],
        ['the cooler reaches 7 °C in 2.5 hours', 'it will be 7 degrees in 2,5 hours']],
    'hvac-refrigeration-05/2': [['the TES-12 arrives on Monday at 10 am', 'the valve comes Monday at 10:00'],
        ['someone fixed the valve with a wrench for 50 euros', 'a €50 fix 6 months ago'],
        ['the courier deadline was 8:15', 'the supervisor answered at 08:45'],
        ['food over 7 °C must be thrown away', 'false reports cost 5000 euros', 'a €5.000 fine']],
    'hvac-refrigeration-06/1': [['hot spots of 38 °C, limit 35 °C', '38 degrees near the racks'],
        ['the full reroute costs 21600 euros', '180m more cable'],
        ['each late day costs 5000 euros', 'we have 48 hours to agree', '€5,000 per day'],
        ['PUE 1.47 with the tray', 'penalty of €168,000 a year', 'PUE 1,47']],
    'hvac-refrigeration-06/2': [['option A gives 85% airflow', 'raising the ducts costs 3000 euros'],
        ['moving 60% of the cables costs 4500', '€4,500 for the cables'],
        ['both changes cost 7500 euros', 'a redesign is €15,000'],
        ['PUE 1.41, the target is 1.42', 'PUE 1,41']],
};

const none = () => null, storage = { getItem: none, setItem() {}, removeItem() {} };
const document = { readyState: 'loading', addEventListener() {}, getElementById: none, querySelector: none, querySelectorAll: () => [], body: {}, documentElement: {} };
const window = { document, addEventListener() {}, dispatchEvent() {}, localStorage: storage, location: { search: '' }, navigator: { userAgent: 'node' }, app: { currentLanguage: 'en' } };
window.window = window;
const ctx = vm.createContext({
    window, document, localStorage: storage, sessionStorage: storage, navigator: window.navigator, location: window.location,
    console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
});
[repoSource('ar-app/scenarios-data.js'), appSource(), repoSource('ar-app/js/answer-match.js'), repoSource('ar-app/js/cases-framework.js')]
    .forEach((source) => vm.runInContext(source, ctx));
const cases = vm.runInContext('window.CASES', ctx), app = vm.runInContext('Object.create(MARSVETApp.prototype)', ctx);
const STORIES = vm.runInContext('Object.values(SCENARIOS_DATA).flatMap((s) => s.scenarios || s)', ctx);
const labelled = loadMethod(appSource(), 'renderStructuredTemplate',
    { MARSVETApp: { _groupTemplateParts: (parts) => parts.map((p) => p.html || '').join(''), _isEnglishText: () => true }, window, document });

const station = (key) => {
    const [id, number] = key.split('/');
    return STORIES.find((s) => s.id === id).locations[number - 1];
};
/** The station's form: the blanks' names, as its screen reads them, and the answer key. Two stories have none. */
const form = (at) => {
    const { template, answers } = at.writingTask.scaffolding?.high || {};
    if (!template) return { labels: [], answers: [] };
    const html = labelled.call({ currentLanguage: 'en' }, typeof template === 'string' ? template : template.en);
    return { labels: [...html.matchAll(/class="template-field" aria-label="([^"]*)"/g)].map((m) => m[1]), answers };
};

/** The cards that the check finds in a report. `typed` names blanks and what stands in them, or is a whole free text. */
function cardsUsed(at, typed) {
    const { labels, answers } = form(at);
    const structured = typeof typed !== 'string';
    const fieldValues = structured ? labels.map((label, i) => typed[i] ?? typed[label] ?? '') : [typed];
    const filledFields = fieldValues.filter(Boolean).length;
    cases.requiredInfoElements = {};
    cases.setRequiredInfoElements(0, app.extractRequiredInfoElements(at));
    cases.logResearchEvent = () => {};
    const result = cases.validateInfoIntegration(0, fieldValues.join('\n'), {
        mode: structured ? 'structured' : 'textarea', fieldValues, fieldLabels: structured ? labels : [''], ...(structured ? { answers } : {}),
        userText: fieldValues.filter(Boolean).join('\n'), totalFields: fieldValues.length, filledFields, totalChecks: 0, checkedChecks: 0,
    });
    const missed = new Set(result.missingElements.map((m) => m.role));
    return ROLES.filter((role) => !missed.has(role));
}

test('what a student writes after hearing a card counts as that card, at every station', () => {
    const stations = STORIES.flatMap((s) => s.locations.map((_l, i) => `${s.id}/${i + 1}`));
    assert.deepEqual(Object.keys(CARDS).sort(), [...new Set(stations)].sort(), 'every built-in station is in the table');
    const lost = [];
    for (const [key, cards] of Object.entries(CARDS)) {
        const at = station(key), { labels, answers } = form(at);
        // A blank for the team's own words, which is where a card's fact goes when no key asks for it.
        const own = answers.map((a, i) => (a || /^(?:date|team|technician|from|best|kind|(?:completed|prepared) by|(?:investigating|reporting) team|lead)/i.test(labels[i]) ? -1 : i)).find((i) => i >= 0);
        cards.forEach((phrases, r) => phrases.forEach((phrase) => {
            const used = own === undefined ? cardsUsed(at, `We think that ${phrase}, and so our team made this choice.`) : cardsUsed(at, { [own]: phrase });
            if (!used.includes(ROLES[r])) lost.push(`${key} ${ROLES[r]}: ${phrase}`);
        }));
    }
    assert.deepEqual(lost, []);
});

test('a right answer brings the unit that its blank prints', () => {
    const at = station('hvac-refrigeration-01/1');
    assert.deepEqual(cardsUsed(at, { 'Actual temperature': '6' }), ['recorder'], 'the card says 6°C');
    assert.deepEqual(cardsUsed(at, { 'Actual temperature': '3' }), [], 'a wrong one is not the card');
    const second = station('hvac-refrigeration-01/2');
    const blanks = form(second);
    const months = blanks.answers.findIndex((a) => a && a.unit === 'months'), cost = blanks.answers.findIndex((a) => a && a.range && a.unit === '%');
    assert.deepEqual(cardsUsed(second, { [months]: '3', [cost]: '12' }), ['recorder', 'critic'], 'service every 3 months, 10-15% more for electricity');
});

test('a piece of a number, a time or a date is not the card', () => {
    const at = station('hvac-refrigeration-06/2');
    assert.deepEqual(cardsUsed(at, 'We think that the full redesign costs €15,000 and that it takes far too long.'), ['recorder']);
    assert.deepEqual(cardsUsed(at, 'We think that it costs €16,500 and that the whole team should wait for now.'), []);
    // The breaker on the Narrator's card trips every 45 minutes. 20:45 is a time.
    assert.deepEqual(cardsUsed(station('hvac-refrigeration-04/1'), { 'PRIORITIES FOR NIGHT SHIFT 1.': 'call the crew at 20:45' }), []);
});

test('the date and the names at the head and foot of a form are not evidence', () => {
    const at = station('hvac-refrigeration-01/1');
    assert.deepEqual(cardsUsed(at, { Date: '14/10/2026', 'Technician(s)': 'Elena, Andreas and Nikos', Other: 'call the manager' }), []);
    assert.deepEqual(cardsUsed(at, { Other: 'it has run for 14 days' }), ['critic'], 'the same number in an answer counts');
    assert.deepEqual(cardsUsed(station('tourism-04/1'), { 'Prepared by (team)': 'Nikos Papadopoulos' }), []);
});

test('what a card says that it does not show gives no detail to look for', () => {
    const terms = app._extractKeyTerms('CRITIC ONLY: My record shows a call at 11:47 PM about order WO-4471 for €4,700.\nIt does not show if Mr. Baxter paid 5.50 of it.',
        'ΜΟΝΟ ΚΡΙΤΙΚΟΣ: Το αρχείο μου δείχνει μια κλήση στις 11:47 μ.μ. για την παραγγελία WO-4471 των 4.700 €.\nΔεν δείχνει αν ο κ. Μπάξτερ πλήρωσε τα 5,50.');
    assert.deepEqual([...terms], ['23:47', 'WO-4471', '4471', '4,700', '4.700']);
});
