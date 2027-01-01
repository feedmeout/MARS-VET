/**
 * Every string a teacher page can show exists in both languages.
 *
 * The teacher side is bilingual. Its strings live in tables that join one layer, js/i18n-core.js:
 *
 *   js/hub-i18n.js                       the hub
 *   teacher-dashboard/dashboard-i18n.js  the live dashboard
 *   analytics/teacher-dashboard.html     the analytics dashboard (TD_I18N)
 *   js/i18n-core.js                      the words every page shares
 *
 * A key with English and no Greek renders English on a Greek page, a half-translated blend. So every key here must carry both, with
 * the same {placeholders}; the Greek may not be the English copied, nor carry English words beyond names and codes; and it speaks to
 * the teacher in the polite plural («Επιλέξτε», not «Επίλεξε»), except the keys shared with the student table, which keep the student's
 * Greek byte for byte because the same module shows them to students, and the example texts that show what a student reads.
 *
 * What the tables cannot show, English hard-coded in a page, is caught in the browser by tests/e2e/teacher-greek-coverage.spec.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

/** A window just big enough for a table file; returns the window. */
function run(files) {
    const store = {};
    const document = {
        readyState: 'complete',
        documentElement: { lang: 'en', getAttribute: () => null, hasAttribute: () => false, setAttribute() {} },
        querySelectorAll: () => [], querySelector: () => null,
        addEventListener() {}, dispatchEvent: () => true,
    };
    const win = {
        document, console,
        localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem() {} },
        navigator: { languages: ['en-US'], language: 'en-US' },
        addEventListener() {},
        CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    };
    win.window = win;
    vm.createContext(win);
    for (const f of files) vm.runInContext(read(f), win, { filename: f });
    return win;
}

const layer = run(['ar-app/js/i18n-core.js', 'ar-app/js/hub-i18n.js', 'ar-app/teacher-dashboard/dashboard-i18n.js']);
const HUB = layer.HubI18n.map;
const DASH = layer.DashboardI18n ? layer.DashboardI18n.map : null;
const LOGIN = run(['ar-app/js/login-i18n.js']).LoginI18n.map;

/** TD_I18N, lifted out of the analytics page. */
function tdTable() {
    const src = read('ar-app/analytics/teacher-dashboard.html');
    const at = src.indexOf('const TD_I18N = {');
    assert.notEqual(at, -1, 'the analytics dashboard keeps its TD_I18N table');
    let depth = 0, i = src.indexOf('{', at);
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) break; }
    }
    const obj = vm.runInNewContext('(' + src.slice(src.indexOf('{', at), i + 1) + ')');
    const flat = {};
    for (const k of Object.keys(obj.en)) flat[k] = { en: obj.en[k], el: obj.el[k] };
    for (const k of Object.keys(obj.el)) if (!(k in flat)) flat[k] = { en: undefined, el: obj.el[k] };
    return flat;
}

const TABLES = {
    hub: HUB,
    dashboard: DASH,
    analytics: tdTable(),
    common: Object.fromEntries(Object.entries(layer.MarsI18n.map).filter(([k]) => k.startsWith('common.'))),
};

const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

/** Latin words left in a Greek value, beyond names and codes. */
const NAMES = new Set(['mars', 'vet', 'mars-vet', 'cefr', 'qr', 'ar', 'pin', 'csv', 'json', 'pdf', 'id', 'ids', 'hvac',
    'e-mail', 'email', 'mail', 'excel', 'google', 'youtube', 'url', 'sch', 'px', 'ok', 'lrs', 'xapi', 'python', 'spss',
    'wi-fi', 'wifi', 'tch', 'vrf', 'vip', 'check-in', 'f&b', 'rashomon', 'utc', 'svg', 'png', 'jpg', 'jpeg', 'a4', 'tab',
    'firestore', 'firebase', 'gdpr', 'pwa', 'sms', 'iso', 'gb', 'mb', 'kb', 'min', 'max', 'enter', 'esc', 'ctrl',
    'dyad', 'chrome', 'safari', 'edge', 'firefox', 'android', 'ios', 'ipad', 'iphone', 'en', 'el',
    // a keyboard key and a unit
    'delete', 'backspace', 'bar']);
// The placeholders of fields that take ENGLISH (a subject's English name, a
// vocabulary term, a label in the students' report): an English example is
// right in both languages (as hub.subj.ph.nameEl is Greek in both).
const LATIN_ON_PURPOSE = new Set(['hub.subj.ph.nameEn', 'hub.sb.ph.vocab', 'hub.tbe.ph.field']);
// The live feed's catch-all: English shows the event's own type, Greek a
// plain «Άλλη δραστηριότητα» rather than an English event code.
const PLACEHOLDERS_ON_PURPOSE = new Set(['dash.feed.other']);
function latinLeft(el) {
    const s = String(el)
        .replace(/<[^>]+>/g, ' ')
        .replace(/\{\w+\}/g, ' ')
        .replace(/&[a-z#0-9]+;/gi, ' ')
        .replace(/\S+@\S+/g, ' ')
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/[\w./-]+\.(html|js|mjs|json|csv|svg|png|yml|md)\b/g, ' ')
        .replace(/`[^`]*`/g, ' ')
        .replace(/Google (Cloud|Drive)/g, ' ')   // the services' names; "cloud" and "drive" alone are English words
        // A name quoted as it is typed: «Default Class».
        .replace(/«[A-Za-z0-9 &.-]+»/g, ' ');
    const words = s.match(/[A-Za-z][A-Za-z0-9&'’_-]*/g) || [];
    return words.filter((w) => {
        const bare = w.replace(/['’_-]+$/, '');
        if (bare.length < 2) return false;
        if (/\d|_/.test(bare)) return false;            // SCH1, AR_ASYMMETRIC, A2
        if (/^[A-Z]{2,}(-[A-Z0-9]{2,})?$/.test(bare)) return false; // codes in capitals: TOUR, MARS-XXXX
        return !NAMES.has(bare.toLowerCase());
    });
}

// The student table's keys are shown to students by the same modules (the
// leaderboard, the grading summary): they keep the student's Greek.
// (A key in both tables with different English is the hub's own text, not a
// mirror, and speaks to the teacher like the rest.)
const SHARED = new Set(Object.keys(HUB).filter((k) => k in LOGIN && LOGIN[k].en === HUB[k].en));
// Example texts that show the teacher what a STUDENT reads (the scenario
// editor's placeholders): written to a student on purpose.
const STUDENT_EXAMPLES = new Set(['hub.ce.ph.scaffHighHints', 'hub.ce.ph.scaffLow', 'hub.ce.ph.scaffLowHints',
    'hub.ce.ph.decisionQuestion', 'hub.ce.ph.instructions', 'hub.ce.edit.ph.nav',
    'hub.ce.ph.any.scaffHighHints', 'hub.ce.ph.any.scaffLow', 'hub.ce.ph.any.instructions',
    // These two name the student's screen by its title, «Η ομάδα σου».
    'team.confirm.removeMemberMsg', 'hub.roster.unassignConfirm']);

// The singular "you" in Greek: imperatives and verbs of the second person
// singular, and the possessive «σου». Plural forms (Επιλέξτε, σας) pass.
const SINGULAR = /(^|[\s«(—"'·:,.])(Επίλεξε|Διάλεξε|Πάτησε|Πάτα|Γράψε|Δημιούργησε|Σημείωσε|Επίτρεψε|Πρόσθεσε|Άνοιξε|Κάνε|Δες|Βάλε|Όρισε|Έλεγξε|Δοκίμασε|Ξεκίνα|Αποθήκευσε|Συμπλήρωσε|Κλείσε|Περίμενε|Ανανέωσε|Αφαίρεσε|Ζήτα|Στείλε|Εκτύπωσε|Τύπωσε|Βαθμολόγησε|Σχημάτισε|Χρησιμοποίησε|Μοιράσου|Επιβεβαίωσε|Συνέχισε|Διάβασε|Άλλαξε|σου|μπορείς|θέλεις|έχεις|είσαι)(?=$|[\s».,;:!?·)—"'])/;

test('the four tables are there and joined to the layer', () => {
    assert.ok(Object.keys(HUB).length > 1500, 'the hub table');
    assert.ok(DASH && Object.keys(DASH).length > 200, 'the live dashboard table (window.DashboardI18n)');
    assert.ok(Object.keys(TABLES.analytics).length > 150, 'the analytics table');
    assert.deepEqual(Object.keys(TABLES.common).sort(), ['common.cancel', 'common.close', 'common.confirmTitle']);
    for (const name of ['common', 'hub', 'dashboard']) {
        assert.ok(layer.MarsI18n.tables().includes(name), name + ' joins the layer');
    }
    assert.match(read('ar-app/analytics/teacher-dashboard.html'), /MarsI18n\.addTable\([^)]*'analytics'\)/);
});

test('every key carries both languages, and the Greek is not the English copied', () => {
    const bad = [];
    for (const [name, table] of Object.entries(TABLES)) {
        for (const [k, v] of Object.entries(table)) {
            if (typeof v.en !== 'string' || !v.en.trim()) bad.push(`${name}: ${k} has no English`);
            if (typeof v.el !== 'string' || !v.el.trim()) bad.push(`${name}: ${k} has no Greek`);
            else if (v.el === v.en && latinLeft(v.en).length) bad.push(`${name}: ${k} has the English as its Greek`);
        }
    }
    assert.deepEqual(bad, []);
});

test('the placeholders survive the translation', () => {
    const bad = [];
    for (const [name, table] of Object.entries(TABLES)) {
        for (const [k, v] of Object.entries(table)) {
            if (PLACEHOLDERS_ON_PURPOSE.has(k)) continue;
            if (typeof v.en === 'string' && typeof v.el === 'string' && placeholders(v.en) !== placeholders(v.el)) {
                bad.push(`${name}: ${k} {${placeholders(v.en)}} vs {${placeholders(v.el)}}`);
            }
        }
    }
    assert.deepEqual(bad, []);
});

test('the Greek carries no English words beyond names and codes', () => {
    const bad = [];
    for (const [name, table] of Object.entries(TABLES)) {
        for (const [k, v] of Object.entries(table)) {
            if (SHARED.has(k) || LATIN_ON_PURPOSE.has(k)) continue;
            const left = latinLeft(v.el || '');
            if (left.length) bad.push(`${name}: ${k} → ${left.join(', ')}`);
        }
    }
    assert.deepEqual(bad, []);
});

test('the Greek speaks to the teacher in the polite plural', () => {
    const bad = [];
    for (const [name, table] of Object.entries(TABLES)) {
        for (const [k, v] of Object.entries(table)) {
            if (SHARED.has(k) || STUDENT_EXAMPLES.has(k)) continue;
            if (SINGULAR.test(v.el || '')) bad.push(`${name}: ${k} → ${v.el.slice(0, 90)}`);
        }
    }
    assert.deepEqual(bad, []);
});

test('the keys shared with the student table keep the student’s Greek', () => {
    // leaderboard-ui.js and the grading summary run on the student pages too.
    for (const k of SHARED) assert.equal(HUB[k].el, LOGIN[k].el, k);
    assert.ok(SHARED.size > 50, 'the shared set is real');
});

test('a key in two teacher tables means the same in both', () => {
    const bad = [];
    for (const k of Object.keys(DASH)) {
        if (k in HUB && (HUB[k].en !== DASH[k].en || HUB[k].el !== DASH[k].el)) bad.push(k);
    }
    assert.deepEqual(bad, [], 'the layer keeps one value per key');
});

test('every member of a key family built at run time exists', () => {
    // hub.html builds these keys from an id (template literals), so the key
    // scanners cannot see them; their families are checked here.
    const HTML = hubSource();
    const at = HTML.indexOf('const TEMPLATE_DEFINITIONS = {');
    assert.notEqual(at, -1);
    const ids = [...HTML.slice(at, HTML.indexOf('\n        };', at)).matchAll(/^ {12}'([a-z-]+)': \{$/gm)].map((m) => m[1]);
    assert.equal(ids.length, 6, 'the six story templates');
    for (const id of ids) {
        for (const f of ['name', 'description', 'plan']) assert.ok(HUB[`hub.tpl.${id}.${f}`], `hub.tpl.${id}.${f}`);
    }
    // The card a teacher picks, the banner over the wizard and the comparison
    // table each spell the name out; it is one name.
    ids.forEach((id, i) => {
        for (const lang of ['en', 'el']) {
            const name = HUB[`hub.tpl.${id}.name`][lang];
            assert.equal(HUB[`hub.tpl.t${i + 1}.title`][lang], name, id);
            assert.equal(HUB[`hub.tplcmp.r${i + 1}.name`][lang].toLowerCase(), name.toLowerCase().replace(/^(the|το|η|οι|ο) /, ''), id);
        }
    });
    for (const flow of ['linear', 'reverse', 'simultaneous', 'handover', 'branching', 'convergent']) {
        assert.ok(HUB[`hub.ce.tpl.flow.${flow}`] && HUB[`hub.ce.tpl.flowName.${flow}`], flow);
    }
    for (const level of ['high', 'low']) assert.ok(HUB[`hub.ce.tpl.level.${level}`], level);
    const RA = read('ar-app/js/research-archive.js');
    for (const m of RA.matchAll(/\{ id: '([a-z0-9-]+)', name: '/g)) {
        assert.ok(HUB[`hub.ra.programme.${m[1]}`], `hub.ra.programme.${m[1]}`);
    }
});
