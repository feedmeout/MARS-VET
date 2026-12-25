/**
 * One thing carries one name on every screen.
 *
 * The same thing was called by two names on neighbouring screens, or in a heading and the line under it:
 *
 *   - the end of a lesson: «Η συνεδρία ολοκληρώθηκε» over «Το μάθημά σου τελείωσε»;
 *   - the teacher's area: «χώρος εκπαιδευτικού» in the hub, «κόμβος» in the analytics, «σελίδα εκπαιδευτικού» in the surveys;
 *   - the button «Ανάκληση συγκατάθεσης» opened a dialog titled «Απόσυρση συγκατάθεσης»;
 *   - the scoring «Πρώτα το γράψιμο» was «Πρώτα η γραφή» on the leaderboard, and turn balance had two Greek names;
 *   - "Research condition" was "research arm" in the lines around it, and a subject was a "track";
 *   - a student's teacher was «εκπαιδευτικός» and «καθηγητής», and a station was also a "location";
 *   - the count of students who are in their team read «Συνδέθηκαν» (signed in), beside the list of the «Συνδεδεμένοι μαθητές»,
 *     which counts others, and «Μπήκαν» on every team's card.
 *
 * Fails against the unmodified tree: 7 of 7.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

/** A window just big enough for a table file; returns the window. */
function run(files) {
    const win = {
        document: {
            readyState: 'complete', documentElement: {}, querySelectorAll: () => [], querySelector: () => null,
            addEventListener() {}, dispatchEvent: () => true,
        },
        console,
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        navigator: { languages: ['en-US'], language: 'en-US' },
        addEventListener() {},
        CustomEvent: class {},
    };
    win.window = win;
    vm.createContext(win);
    for (const f of files) vm.runInContext(read(f), win, { filename: f });
    return win;
}

const HUB = run(['ar-app/js/i18n-core.js', 'ar-app/js/hub-i18n.js']).HubI18n.map;
const DASH = run(['ar-app/js/i18n-core.js', 'ar-app/teacher-dashboard/dashboard-i18n.js']).DashboardI18n.map;
const LOGIN = run(['ar-app/js/login-i18n.js']).LoginI18n.map;

/** The keys of the tables whose text in one language matches. */
const keysWith = (lang, re) => Object.entries({ hub: HUB, dash: DASH, login: LOGIN })
    .flatMap(([name, table]) => Object.entries(table).filter(([, v]) => re.test(v[lang])).map(([k]) => `${name} ${k}`));

test('the end of a lesson is the end of a «μάθημα», in the heading too', () => {
    for (const file of ['ar-app/js/session-timer.js', 'ar-app/js/ar-session-guard.js', 'ar-app/app.js']) {
        const src = read(file);
        assert.match(src, /'Το μάθημα (ολοκληρώθηκε|έληξε)'/, file);
        assert.doesNotMatch(src, /'Η συνεδρία (ολοκληρώθηκε|έληξε)'|νέας συνεδρίας/, file);
    }
    assert.equal(LOGIN.sessionJoinErrInactive.el, 'Αυτό το μάθημα δεν είναι πλέον ενεργό.');
});

test('the teacher\'s area is the «χώρος εκπαιδευτικού» on every page', () => {
    assert.match(HUB['hub.docTitle'].el, /Χώρος εκπαιδευτικού/);
    for (const file of ['ar-app/js/pages/analytics-dashboard/controller.js', 'ar-app/research-questionnaire.html', 'ar-app/paper-survey.html',
        'ar-app/js/pages/research-questionnaire/questionnaire.js', 'ar-app/js/pages/paper-survey/kiosk.js']) {
        const src = read(file);
        assert.doesNotMatch(src, /κόμβο|σελίδα εκπαιδευτικού/, file);
        assert.match(src, /χώρ(ο|ου) εκπαιδευτικού/, file);
    }
});

test('consent is withdrawn in one word: ανάκληση', () => {
    assert.match(LOGIN['consent.withdraw'].el, /^Ανάκληση/);
    assert.match(LOGIN['consent.withdraw.title'].el, /^Ανάκληση/);
    assert.match(LOGIN['consent.withdraw.body'].el, /^Ανακαλείς/);
    assert.match(LOGIN['app.consentWithdrawn'].el, /ανακλήθηκε/);
});

test('the leaderboard, the class settings and the live dashboard name the scoring alike', () => {
    for (const table of [HUB, LOGIN]) {
        assert.ok(HUB['hub.mc.settings.weights.writingDetail'].el.startsWith(table['leaderboard.scoring.writing'].el + ':'));
    }
    assert.equal(DASH['dash.analytics.turns'].el, 'Ισορροπία συμμετοχής');
    assert.deepEqual(keysWith('el', /σότιμη συμμετοχή|ερευνητικό σκέλος/), []);
});

test('"Research condition" and "Subject" are the only names of the two class settings', () => {
    assert.deepEqual(keysWith('en', /research arm|change the arm/i), []);
    assert.deepEqual(keysWith('en', /\btrack (color|colour)|track\/week/i), []);
});

test('a student reads εκπαιδευτικός and "station", never καθηγητής or "location"', () => {
    assert.deepEqual(Object.keys(LOGIN).filter((k) => /καθηγητ/.test(LOGIN[k].el)), []);
    assert.deepEqual(Object.keys(LOGIN).filter((k) => /\blocations?\b/i.test(LOGIN[k].en.replace(/\{\w+\}/g, ''))), []);
    const brief = read('ar-app/js/briefing-v3.js');
    assert.doesNotMatch(brief, /για τη στάση|the current location/);
    assert.doesNotMatch(read('ar-app/js/cases-framework.js'), /τοποθεσία|the current location/);
});

test('students who are in their team «μπήκαν», in the figure as on the card', () => {
    assert.equal(HUB['team.stat.joined'].el, 'Μπήκαν');
    for (const key of ['team.stat.joinedTitle', 'team.card.badgeTitle']) assert.match(HUB[key].el, /[Μμ]πήκαν/, key);
});
