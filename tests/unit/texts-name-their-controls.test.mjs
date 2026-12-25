/**
 * A text that tells the reader which button to press uses the button's own words.
 *
 * Several messages named a control that carries another label: «Δημοσίευση» for the button «Αποθήκευση και δημοσίευση σκηνής»,
 * "press End again" for "End Session", «Ρύθμιση Ομάδας» for the students' screen «Η ομάδα σου». A teacher in the middle of a
 * lesson looks for the word they read and does not find it.
 *
 *   1. Every label that follows "press", "open" or "choose" (πατήστε, ανοίξτε, επιλέξτε) in the tables is the text of a control.
 *   2. The messages above name the very control they mean, in both languages.
 *   3. The "Needs attention" list stands on the hub and on the live dashboard, whose End buttons differ, so it names neither.
 *
 *   4. A text about a lost connection does not use the word for signing in. «Μόλις συνδεθείτε» means "once you sign in" on every
 *      screen of the hub, and a teacher who leaves the page to sign in loses the grades that the same message tells them to keep.
 *      A student who signs out to sign in again loses the report that has not been sent yet (studentLogin.unsent).
 *
 * Fails against the unmodified tree: 4 of 4.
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

/** TD_I18N of the analytics dashboard, as { key: { en, el } }. */
const TD = (() => {
    const src = read('ar-app/js/pages/analytics-dashboard/controller.js');
    const from = src.indexOf('{', src.indexOf('TD_I18N = {'));
    let depth = 0, i = from;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}' && --depth === 0) break;
    }
    const t = vm.runInNewContext('(' + src.slice(from, i + 1) + ')');
    return Object.fromEntries(Object.keys(t.en).map((k) => [k, { en: t.en[k], el: t.el[k] }]));
})();

const bare = (text) => String(text).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})]+$/gu, '').trim();

// Labels whose words stand beside their control and not in a table.
const ELSEWHERE = {
    'Station cards': 'ar-app/js/camera-ar-config.js', 'Κάρτες σταθμών': 'ar-app/js/camera-ar-config.js',
    'Enter as a student': 'ar-app/js/pages/demo/language.js', 'Μπες ως μαθητής': 'ar-app/js/pages/demo/language.js',
    'Mark shared with my team': 'ar-app/js/briefing-v3.js', 'Το είπα στην ομάδα': 'ar-app/js/briefing-v3.js',
    'Κατάγραψε το εύρημα': 'ar-app/js/pages/scene-viewer/controller.js',
};

const NAMED = {
    el: /(?:[Ππ]ατήσ(?:τε|ετε|εις|ει)|[Ππ]άτησε|[Ππ]άτα|[Ππ]ατήστε|[Αα]νοίξτε|[Άά]νοιξε|[Εε]πιλέξτε|[Δδ]ιαλέξτε)(?: ξανά)?(?: (?:το|τη|την|στο|στη|στην|από τη|από την))?(?: (?:κουμπί|καρτέλα))? «([^»]+)»/g,
    en: /\b(?:[Pp]ress|[Cc]lick|[Tt]ap|[Ss]elect|[Cc]hoose|[Oo]pen|[Pp]ick)(?: (?:the|on))? (?:<strong>|“|")([^<”"]+)|\b[Pp]ress ([A-Z][^.,;:]*?)(?= again| when| in | and | to (?!App)|[.,;:]|$)/g,
};

test('a label after "press", "open" or "choose" is the text of a control', () => {
    const tables = { hub: HUB, dash: DASH, login: LOGIN, analytics: TD };
    const known = { en: new Set(), el: new Set() };
    for (const table of Object.values(tables)) {
        for (const v of Object.values(table)) for (const lang of ['en', 'el']) known[lang].add(bare(v[lang]));
    }
    const wrong = [];
    let seen = 0;
    for (const [name, table] of Object.entries(tables)) {
        for (const [key, v] of Object.entries(table)) {
            for (const lang of ['en', 'el']) {
                for (const m of String(v[lang]).matchAll(NAMED[lang])) {
                    const label = bare(m[1] || m[2]);
                    seen++;
                    if (known[lang].has(label)) continue;
                    if (ELSEWHERE[label] && read(ELSEWHERE[label]).includes(label)) continue;
                    wrong.push(`${name} ${key} (${lang}): ${label}`);
                }
            }
        }
    }
    assert.ok(seen > 60, `the scan reads the texts (${seen})`);
    assert.deepEqual(wrong, []);
});

test('the messages name the very control they mean, in both languages', () => {
    const cases = [
        [HUB, 'hub.mc.session.startUnconfirmed', HUB, 'hub.mc.session.start'],
        [HUB, 'hub.mc.session.endFailed', HUB, 'hub.mc.session.end'],
        [HUB, 'hub.mc.session.endLate', HUB, 'hub.mc.session.end'],
        [DASH, 'dash.do.notStarted', DASH, 'dash.btn.start'],
        [DASH, 'dash.do.endLate', DASH, 'dash.btn.end'],
        [HUB, 'hub.sb.err.saveTimeout', HUB, 'hub.sb.btn.save'],
        [HUB, 'hub.sb.err.deleteTimeout', HUB, 'hub.sb.btn.delete'],
        [HUB, 'hub.ce.pub.unconfirmed', HUB, 'hub.ce.btn.publish'],
        [HUB, 'hub.subj.confirmDeleteWithScenarios', HUB, 'hub.subj.f.active'],
        [DASH, 'dash.btn.researchExport.title', TD, 'td.research.title'],
        // The student's screen, for a teacher who takes a student off a team.
        [HUB, 'team.confirm.removeMemberMsg', LOGIN, 'onboard.teamSetup'],
        [HUB, 'hub.roster.unassignConfirm', LOGIN, 'onboard.teamSetup'],
    ];
    for (const [table, key, controls, control] of cases) {
        assert.ok(table[key].en.includes(controls[control].en), `${key} says "${controls[control].en}": ${table[key].en}`);
        assert.ok(table[key].el.includes(`«${controls[control].el}»`), `${key} says «${controls[control].el}»: ${table[key].el}`);
    }
    // The pane is called what its tab is called, and the button leads to a page that has the same words for it.
    assert.equal(HUB['hub.pm.title'].en, HUB['hub.cl.subtab.print'].en);
    assert.equal(HUB['hub.pm.title'].el, HUB['hub.cl.subtab.print'].el);
    assert.equal(DASH['dash.btn.researchExport'].el, TD['td.btn.researchExport'].el);
    // The live feed names the block the student sees (js/briefing-v3.js), not the panel it replaced.
    const strip = read('ar-app/js/briefing-v3.js').match(/strip:\s*\{ en: '([^']+)', el: 'Τα ([^']+)' \}/);
    for (const key of ['dash.feed.perspective', 'dash.feed.perspectiveAny']) {
        assert.ok(DASH[key].en.includes(strip[1]), DASH[key].en);
        assert.ok(DASH[key].el.toLowerCase().includes(strip[2]), DASH[key].el);
    }
});

test('the "Needs attention" list names no End button: its two pages label it differently', () => {
    assert.notEqual(HUB['hub.mc.session.end'].en, DASH['dash.btn.end'].en);
    const src = read('ar-app/teacher-dashboard/attention-queue.js');
    const over = src.slice(src.indexOf("silence === 'over'"), src.indexOf('} else if (live)', src.indexOf("silence === 'over'")));
    assert.match(over, /then end the session\./);
    assert.match(over, /μετά κλείστε το μάθημα\./);
    assert.doesNotMatch(over, /«Τέλος»|select End/);
});

test('a text about a lost connection does not tell the reader to sign in', () => {
    const lost = /back online|when connected|when you reconnect|connection (returns|recovers|is back)/i;
    const signIn = /συνδεθε[ίι](τε|ς)/;
    const told = [HUB, DASH, LOGIN].flatMap((table) => Object.entries(table)).filter(([, v]) => lost.test(v.en));
    assert.ok(told.length > 10, 'the pattern still finds the messages about the connection');
    assert.deepEqual(told.filter(([, v]) => signIn.test(v.el)).map(([k]) => k), []);
    // The message that costs the grades says it in the words the other pages use.
    assert.match(HUB['hub.pp.saveTimeout'].el, /δοκιμάστε ξανά μόλις επανέλθει η σύνδεση/);
    // The student's card over a report written without a connection, and the page shown when the app cannot open.
    for (const key of ['state-offline.title', 'state-offline.body']) assert.match(LOGIN[key].el, /μόλις επανέλθει η σύνδεση/);
    assert.match(read('ar-app/offline.html'), /id="t-note">[^<]*Μόλις επανέλθει η σύνδεση, άνοιξε ξανά την εφαρμογή/);
});
