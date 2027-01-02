/**
 * The interface's Greek is grammatical, speaks to a student in the singular, and its English is British.
 *
 * What a reader met before:
 *
 *   - «Ο εκπαιδευτικός σας» in the same panel as «στον εκπαιδευτικό σου» (the report check);
 *   - a teacher who pasted one address read «Βρέθηκαν 1 από τις 1 διευθύνσεις»;
 *   - word-for-word Greek: teams that must «συναντηθούν φυσικά» (meet "naturally"), «Ο χρόνος είναι οδηγός, όχι κλείδωμα»,
 *     «Σημειώθηκαν σημεία για επόμενο βήμα», and a nominative after «Ιδανικό για»;
 *   - American spelling in an app that is otherwise British, and a database's product name in a tooltip;
 *   - until 2 January 2027, 43 story texts with a quotation in English marks beside 159 in Greek ones, and 13 more in old built-in
 *     questions and hints.
 *
 * Fails against the unmodified tree: 4 of 4, and each of the two on quotations 1 of 1.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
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

test('the report check says «σου» in every line of its panel', () => {
    const ui = read('ar-app/js/collaboration-ui.js');
    for (const key of ['grading.sub-allmatch', 'grading.sub-unvalidated']) {
        assert.doesNotMatch(LOGIN[key].el, /σας/, key);
        assert.equal(HUB[key].el, LOGIN[key].el, key);
        assert.ok(ui.includes(LOGIN[key].el), `${key}: the words beside the code are the table's`);
    }
});

test('a count reads right for one address as for many', () => {
    const say = (n, total) => HUB['hub.roster.matches'].el.replace('{n}', n).replace('{total}', total);
    assert.equal(say(1, 1), 'Διευθύνσεις email που βρέθηκαν στη λίστα: 1 από 1.');
});

test('the Greek says what the English says, in Greek', () => {
    assert.match(HUB['hub.tpl.t6.desc'].el, /συναντηθούν από κοντά/);
    assert.match(HUB['hub.tpl.t5.best'].el, /υποθετικούς λόγους/);
    assert.match(HUB['hub.roster.takeAllConfirm'].el, /σε άλλον εκπαιδευτικό/);
    assert.match(LOGIN['phaseTimer.enter'].el, /Ο χρόνος είναι ενδεικτικός, τίποτα δεν κλειδώνει\./);
    assert.match(LOGIN['progress.impact.adequate'].el, /Κάποια σημεία θέλουν ακόμη δουλειά\./);
    assert.equal(LOGIN['leaderboard.summary.highlights'].el, 'Τι ξεχώρισε στην ομάδα');
    assert.match(read('ar-app/js/pages/index/me-panel.js'), /'Αποσύνδεση παρ’ όλα αυτά'/);
});

test('the English is British and names no database product', () => {
    const American = /\b(behaviors?|colou?rs? ?picker|colors?|practicing|specializations?|recognized?|organized?|analyzed?|summarized?|customized?|labeled|canceled|favorites?|centers?|fulfill)\b/i;
    const bad = [];
    for (const [name, table] of Object.entries({ hub: HUB, dash: DASH, login: LOGIN })) {
        for (const [key, v] of Object.entries(table)) {
            // Not on any screen: the statistic went with the old overview.
            if (key === 'hub.overview.stat.specializations') continue;
            const m = v.en.replace(/<[^>]+>/g, ' ').match(American);
            if (m) bad.push(`${name} ${key}: ${m[0]}`);
        }
    }
    assert.deepEqual(bad, []);
    assert.doesNotMatch(DASH['dash.status.unknownTitle'].en, /Firestore/);
});

test('a quotation in a Greek story text stands in «…», and one inside it in “…”', () => {
    const stories = run(['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']).SCENARIOS_DATA;
    const wrong = [];
    let quotations = 0;
    const walk = (value, at) => {
        if (value && typeof value === 'object') { for (const [k, v] of Object.entries(value)) walk(v, `${at}.${k}`); return; }
        if (typeof value !== 'string' || !/[Ͱ-Ͽ]/.test(value)) return;
        // An apostrophe (γι' αυτό, Athena's) stands after a letter. A mark that opens a quotation does not.
        const english = /(?:^|[\s(«“—])['"‘][^\s]/.test(value);
        let open = '';
        let uneven = false;
        for (const mark of value.match(/[«»“”]/g) || []) {
            if (mark === '«' ? open === '' : mark === '“' ? open === '«' : mark === '”' ? open === '«“' : open === '«') {
                open = mark === '«' || mark === '“' ? open + mark : open.slice(0, -1);
            } else uneven = true;
        }
        quotations += (value.match(/«/g) || []).length;
        if (english || uneven || open) wrong.push(`${at}: ${value.slice(0, 90)}`);
    };
    for (const { scenarios } of Object.values(stories)) for (const story of scenarios) walk(story, story.id);
    assert.deepEqual(wrong, []);
    assert.ok(quotations > 200, `the stories were read: ${quotations} quotations`);
});

test('no Greek text in the scripts opens a quotation with an English mark either', () => {
    const files = (dir) => readdirSync(resolve(repo, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory()
        ? (/^(vendor|images|fonts)$/.test(e.name) ? [] : files(join(dir, e.name)))
        : (e.name.endsWith('.js') ? [join(dir, e.name)] : [])));
    const wrong = [];
    let greek = 0;
    for (const file of files('ar-app')) {
        read(file).split('\n').forEach((line, i) => {
            for (const [, mark, text] of line.matchAll(/\bel"?:\s*(["'`])((?:\\.|(?!\1).)*)\1/g)) {
                if (!/[Ͱ-Ͽ]/.test(text)) continue;
                greek += 1;
                // An apostrophe stands after a letter; inside «…» the second mark is “…”.
                const outside = text.replace(/\\(["'`])/g, '$1').replace(/«[^»]*»/g, '');
                if (/(?:^|[\s(«—])['"‘“][^\s]/.test(outside)) wrong.push(`${file}:${i + 1} ${mark}${text.slice(0, 80)}`);
            }
        });
    }
    assert.deepEqual(wrong, []);
    assert.ok(greek > 3000, `the texts were read: ${greek}`);
});
