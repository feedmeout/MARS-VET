/**
 * The live dashboard speaks the teacher's language (2 Dec 2026).
 *
 * teacher-dashboard/index.html and dashboard.js were English only, with no
 * i18n at all, while the owner decided that every teacher surface is
 * bilingual (English and Greek) on one layer, js/i18n-core.js (MarsI18n).
 * The page's words now live in teacher-dashboard/dashboard-i18n.js: the
 * markup marks its static text with data-i18n (and the -aria-label / -title /
 * -placeholder variants), and dashboard.js resolves the rest through dashT,
 * called in its methods through the alias T.
 *
 * What this file holds the page to:
 *   1. every key the page uses is in the table, in English and in Greek, and
 *      a key's {placeholders} are the same in both;
 *   2. the table's English is the markup's inline English, byte for byte, so
 *      the English page reads exactly as before;
 *   3. the layer and the table load before dashboard.js, and the header has
 *      the same «ΕΛ | EN» switch as the hub;
 *   4. run with the layer in Greek, dashboard.js writes Greek, and without
 *      the layer it writes the English it always wrote.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const PAGE = read('ar-app/teacher-dashboard/index.html');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const TABLE_SRC = read('ar-app/teacher-dashboard/dashboard-i18n.js');

function table() {
    const ctx = { console };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(TABLE_SRC, ctx);
    return ctx.DashboardI18n.map;
}
const MAP = table();

// Keys built at run time from a family and an id ('dash.role.' + role).
const FAMILIES = ['dash.role.', 'dash.state.', 'dash.phase.', 'dash.writingAction.', 'dash.hintType.',
    'dash.taskPhase.', 'dash.scaffold.level.', 'dash.content.', 'dash.alert.type.', 'dash.contribAction.'];

const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();
const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');

test('every key the page uses is in the table, in both languages', () => {
    const used = new Set();
    for (const m of PAGE.matchAll(/data-i18n(?:-aria-label|-title|-placeholder)?="([^"]+)"/g)) used.add(m[1]);
    for (const m of DASH.matchAll(/\bT\(\s*'(dash\.[A-Za-z0-9_.]+)'/g)) used.add(m[1]);
    for (const m of DASH.matchAll(/\?\s*'(dash\.[A-Za-z0-9_.]+)'\s*:\s*'(dash\.[A-Za-z0-9_.]+)'/g)) { used.add(m[1]); used.add(m[2]); }
    assert.ok(used.size > 150, `the page should use many keys, found ${used.size}`);
    const missing = [...used].filter((k) => !FAMILIES.includes(k) && !MAP[k]);
    assert.deepEqual(missing, [], 'keys used but not in dashboard-i18n.js');
    for (const fam of FAMILIES) {
        assert.ok(Object.keys(MAP).some((k) => k.startsWith(fam)), `no keys of the family ${fam}`);
    }
});

test('each entry has English and Greek, with the same placeholders', () => {
    for (const [k, v] of Object.entries(MAP)) {
        assert.ok(typeof v.en === 'string' && v.en.length, `${k}: no English`);
        assert.ok(typeof v.el === 'string' && v.el.length, `${k}: no Greek`);
        if (k === 'dash.feed.other') continue;   // the Greek names no raw event type
        assert.equal(placeholders(v.el), placeholders(v.en), `${k}: placeholders differ`);
    }
});

test('the Greek is Greek: no English words left in it', () => {
    for (const [k, v] of Object.entries(MAP)) {
        const latin = v.el.replace(/\{\w+\}/g, '').replace(/MARS-VET|\bAR\b/g, '').match(/[A-Za-z]{3,}/g);
        assert.equal(latin, null, `${k}: ${v.el}`);
    }
});

test('the table\'s English is the markup\'s inline English, byte for byte', () => {
    let checked = 0;
    for (const m of PAGE.matchAll(/<([a-z0-9]+)\b([^>]*)\bdata-i18n="([^"]+)"([^>]*)>([^<]*)</g)) {
        const [, , , key, , inline] = m;
        assert.ok(MAP[key], key);
        assert.equal(squash(unescape(MAP[key].en)), squash(unescape(inline)), `${key}: the inline English differs`);
        checked++;
    }
    for (const [attr, name] of [['aria-label', 'data-i18n-aria-label'], ['title', 'data-i18n-title'], ['placeholder', 'data-i18n-placeholder']]) {
        for (const m of PAGE.matchAll(new RegExp(`<[a-z0-9]+\\b[^>]*\\b${name}="([^"]+)"[^>]*>`, 'g'))) {
            const tag = m[0];
            const value = new RegExp(`\\s${attr}="([^"]*)"`).exec(tag);
            assert.ok(value, `${m[1]}: the element has no ${attr}`);
            assert.equal(MAP[m[1]].en, unescape(value[1]), `${m[1]}: the inline ${attr} differs`);
            checked++;
        }
    }
    assert.ok(checked > 80, `checked ${checked}`);
});

test('the layer and the table load before dashboard.js; the header has the «ΕΛ | EN» switch', () => {
    const core = PAGE.indexOf('<script src="../js/i18n-core.js"></script>');
    const tbl = PAGE.indexOf('<script src="dashboard-i18n.js"></script>');
    const dash = PAGE.indexOf('<script src="dashboard.js"></script>');
    assert.ok(core !== -1 && tbl !== -1 && dash !== -1);
    assert.ok(core < tbl && tbl < dash, 'layer, then table, then the page');
    assert.match(PAGE, /<link rel="stylesheet" href="\.\.\/lang-switch\.css">/);
    assert.match(PAGE, /<script src="\.\.\/js\/lang-switch\.js"><\/script>/);
    const header = PAGE.slice(PAGE.indexOf('<header class="dashboard-header">'), PAGE.indexOf('</header>'));
    assert.match(header, /class="mv-lang-switch[^"]*" role="group" aria-label="Language"/);
    assert.match(header, /data-lang="el" lang="el" aria-label="Ελληνικά"[^>]*onclick="window\.MarsI18n && window\.MarsI18n\.choose\('el'\)">ΕΛ</);
    assert.match(header, /data-lang="en" lang="en" aria-label="English"[^>]*onclick="window\.MarsI18n && window\.MarsI18n\.choose\('en'\)">EN</);
});

/** dashboard.js in a realm, with the teacher layer stubbed in `lang` (or none). */
function loadDashboard(lang) {
    const ctx = { console: { log() {}, warn() {}, error() {} }, Date, Math, JSON, Object, Array, String, Number, Promise, Map, Set, WeakMap };
    ctx.window = ctx;
    if (lang) {
        ctx.MarsI18n = {
            lang: () => lang,
            has: (k) => Object.prototype.hasOwnProperty.call(MAP, k),
            t: (k, fallback, params) => {
                const e = MAP[k];
                let s = e ? (e[lang] || e.en) : fallback;
                if (params) s = s.replace(/\{(\w+)\}/g, (m, x) => (params[x] != null ? String(params[x]) : m));
                return s;
            },
        };
    }
    vm.createContext(ctx);
    vm.runInContext(DASH + '\nthis.__D = Dashboard;', ctx);
    return ctx.__D;
}

test('with the layer in Greek the page writes Greek; without it, the English it always wrote', () => {
    const el = loadDashboard('el');
    const en = loadDashboard(null);
    assert.equal(en.getTimeSinceActivity(Date.now()), 'now');
    assert.equal(el.getTimeSinceActivity(Date.now()), 'τώρα');
    assert.match(en._writingStatusHTML({ state: 'drafting', words: 6 }), /Writing: Drafting · 6 words/);
    assert.match(el._writingStatusHTML({ state: 'drafting', words: 6 }), /Αναφορά: γράφεται · 6 λέξεις/);
    const say = (D, eventType, data) => D._normalizeActivityEvent({ eventType, data: data || {} }).message;
    assert.equal(say(en, 'location_consensus'), 'Team reached consensus');
    assert.equal(say(el, 'location_consensus'), 'Η ομάδα συμφώνησε');
    assert.equal(say(en, 'cases_info_sharing', { role: 'critic' }), 'Critic shared their piece with the team');
    assert.equal(say(el, 'cases_info_sharing', { role: 'critic' }), 'Κριτικός: μοιράστηκε το κομμάτι του με την ομάδα');
    assert.equal(say(en, 'phase_enter', { phaseId: 'discovery' }), 'Entered phase discovery');
    assert.equal(say(el, 'phase_enter', { phaseId: 'discovery' }), 'Νέα φάση: ατομική εξερεύνηση');
    assert.equal(say(el, 'some_new_event'), 'Άλλη δραστηριότητα');
    assert.equal(say(en, 'some_new_event'), 'some new event');
});

test('a line the page already wrote is worded again after a language switch', () => {
    const ctx = { console: { log() {}, warn() {}, error() {} } };
    ctx.window = ctx;
    let lang = 'en';
    ctx.MarsI18n = {
        lang: () => lang,
        has: (k) => Object.prototype.hasOwnProperty.call(MAP, k),
        t: (k, fallback, params) => {
            const e = MAP[k];
            let s = e ? (e[lang] || e.en) : fallback;
            if (params) s = s.replace(/\{(\w+)\}/g, (m, x) => (params[x] != null ? String(params[x]) : m));
            return s;
        },
    };
    vm.createContext(ctx);
    vm.runInContext(DASH + '\nthis.__T = dashT; this.__RW = dashReword;', ctx);
    const line = ctx.__T('dash.do.hintSent', 'Hint sent to Team A', { team: 'Team A' });
    assert.equal(line, 'Hint sent to Team A');
    lang = 'el';
    assert.equal(ctx.__RW(line), 'Η υπόδειξη στάλθηκε — Team A');
    // A value given in both languages is read in the page's language.
    const quoted = ctx.__T('dash.do.messageSentLog', 'x', { team: 'Team A', text: { en: 'Look again', el: 'Κοιτάξτε ξανά' } });
    assert.equal(quoted, 'Μήνυμα — Team A: «Κοιτάξτε ξανά…»');
    lang = 'en';
    assert.equal(ctx.__RW(quoted), 'Message sent to Team A: "Look again..."');
});

test('the words a quick action SENDS are not in the table: students get the pair, as before', () => {
    // The study rule: what students see does not change. The canned hints,
    // encouragements and the attention call stay bilingual pairs in
    // _quickWords, and the Quick Message presets stay Greek strings in the
    // markup; only the teacher's labels and previews follow the layer.
    for (const s of ['Talk through what each of you found before deciding.',
        'Εξαιρετική ομαδική δουλειά! Συνεχίστε έτσι!',
        'Your teacher would like your attention. Please pause and look up.']) {
        assert.ok(DASH.includes(s), s);
        assert.ok(!Object.values(MAP).some((v) => v.en === s || v.el === s), `${s} must not move into the table`);
    }
    for (const s of ["selectQuickMessage('Εξαιρετική ομαδική δουλειά! Συνεχίστε έτσι!')",
        "selectQuickMessage('Κοιτάξτε ξανά τη σκηνή για στοιχεία που ίσως σας ξέφυγαν.')"]) {
        assert.ok(PAGE.includes(s), s);
    }
});
