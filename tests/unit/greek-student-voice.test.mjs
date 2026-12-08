/**
 * The student app's Greek: correct grammar, one voice (εσύ), no English left on
 * a Greek screen, and a language switch that shows both languages.
 *
 * What was wrong. In the user test of the demo on 2 Dec 2026 a 15-year-old
 * Greek student played the student demo on a phone in Greek, and a Greek
 * teacher checked the student side (marsvet-usertest, FINDINGS.md A10):
 *
 *   - The AR view's share popup read «Ωραία, τον Καταγραφέα μοιράστηκε την
 *     οπτική του γωνία.»: one label, in the accusative, served a sentence
 *     whose subject has to be nominative (dialogue-system.js).
 *   - The app spoke to the student as «εσύ» on most screens and as «εσείς» on
 *     others, at times on one screen («Πατήστε τους κύκλους» above «Πάτησε ένα
 *     στοιχείο»), and in an office register («Έναρξη Μαθησιακής Εμπειρίας»,
 *     «Σημείωσε ως κοινοποιημένο», «Η πλήρης ιστορία συναρμολογήθηκε»).
 *   - English stayed on Greek screens: "Text size / Μέγεθος κειμένου", "Your
 *     teacher will review the report your team submitted.", the seal's
 *     "scenario complete", the role mark "N", "HVAC" on every scenario card,
 *     "Inspector Pixel" in the bubble beside «Επιθεωρητής Pixel» in the story,
 *     "DEMO · sample environment exit" and "Team Demo".
 *   - The language button was a 45 x 29 px box showing only the language in
 *     use ("EN", or "EL" in Latin letters on the AR page), so a Greek student
 *     on an English screen did not see it as the way to Greek.
 *
 * The fix: the popup takes the role in the case each sentence needs; the
 * student tier's Greek speaks in the singular and in plain words (keys shared
 * with the teacher sign-in page keep the polite plural there, the student page
 * gets its own); the leftovers read Greek; every student page carries the same
 * «ΕΛ | EN» switch (js/lang-switch.js) with both options, the one in use
 * marked, 44 px options named in their own language; the open demo opens in
 * the browser's language on a first visit (real classes keep English until the
 * student switches: docs/AR_SCENE_PLAYBOOK.md section 8).
 *
 * Fails against the unmodified tree: 18 of 18.
 *
 * Two cases rewritten 3 Dec 2026 for the v3 station page: briefing-v2.js is
 * gone, and the station page's own words (the card, the team block that
 * replaced the Story Timeline, the words) are in js/briefing-v3.js's
 * bilingual table. Case 7 sweeps that file for the plural voice instead of
 * briefing-v2.js; case 8 reads the share button's Greek label there (still
 * «Το είπα στην ομάδα», quoted by train.s3) and pins the team block's Greek,
 * which moved there from app.js renderTimelineAssembly: «Τα κομμάτια της
 * ομάδας», «{n} από {t} ειπώθηκαν», «Ειπώθηκαν και τα τέσσερα. Γράψε την
 * αναφορά μαζί με την ομάδα σου.». The other cases are unchanged.
 *
 * Checked by mutation (3 Dec 2026, scratch copy): a plural imperative
 * («Γράψτε … σας») in briefing-v3.js fails case 7 (and case 8, whose line it
 * is); the share label changed without train.s3 fails case 8.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const DIALOGUE = read('ar-app/js/dialogue-system.js');
const LOGIN = read('ar-app/js/login-i18n.js');
const SWITCH_PATH = 'ar-app/js/lang-switch.js';
const VIEWER = read('ar-app/scene-viewer.html');
const INDEX = read('ar-app/index.html');
const APP = read('ar-app/app.js');
const DEMO = read('ar-app/js/demo-mode.js');

const ROLES = {
    navigator: { nom: 'Ο Πλοηγός', acc: 'τον Πλοηγό', en: 'the Navigator' },
    narrator: { nom: 'Ο Αφηγητής', acc: 'τον Αφηγητή', en: 'the Narrator' },
    recorder: { nom: 'Ο Καταγραφέας', acc: 'τον Καταγραφέα', en: 'the Recorder' },
    critic: { nom: 'Ο Κριτικός', acc: 'τον Κριτικό', en: 'the Critic' }
};

// The student tier's Greek table, run the way a page runs it.
function loginTable() {
    const ctx = {
        window: {},
        document: { readyState: 'complete', documentElement: {}, querySelectorAll: () => [], querySelector: () => null,
                    addEventListener() {}, dispatchEvent() {} },
        localStorage: { getItem: () => null, setItem() {} },
        CustomEvent: class {}
    };
    vm.createContext(ctx);
    vm.runInContext(LOGIN, ctx);
    return ctx.window.LoginI18n;
}

// The second person plural: imperatives (Πατήστε, Ανοίξτε, Γράψτε, Βεβαιωθείτε),
// present and past forms (έχετε, μπορείτε, υποβάλατε, μοιραστήκατε) and «σας».
// Words that only look alike (ούτε, είτε, ώστε, τότε, πότε) are let through.
const PLURAL = /(^|[^\p{L}])(\p{L}*(?:στε|ξτε|ψτε|είτε|ετε|άτε|ατε|ήκατε|είστε|εστε|ήστε)|σας|Σας)(?=[^\p{L}]|$)/gu;
const NOT_PLURAL = /^(ότε|πότε|τότε|ούτε|μήτε|είτε|Ούτε|Είτε|ώστε|Ώστε)$/;
function pluralWords(text) {
    return [...String(text).matchAll(PLURAL)].map((m) => m[2]).filter((w) => !NOT_PLURAL.test(w));
}

// ── 1. The share popup ──────────────────────────────────────────────────────

function perspectiveAck() {
    const from = DIALOGUE.indexOf('DialogueSystem.PERSPECTIVE_ROLES');
    const to = DIALOGUE.indexOf('// The guide character\'s timings and chrome.');
    assert.ok(from > 0 && to > from, 'the popup text has its own helper on DialogueSystem');
    const ctx = { DialogueSystem: {} };
    vm.createContext(ctx);
    vm.runInContext(DIALOGUE.slice(from, to), ctx);
    return ctx.DialogueSystem.perspectiveAck;
}

test('the share popup names each role in the nominative when the role shared', () => {
    const ack = perspectiveAck();
    for (const [role, r] of Object.entries(ROLES)) {
        const line = ack(role, '', 'el');
        assert.equal(line, `Ωραία! ${r.nom} μοιράστηκε το κομμάτι του.`, role);
        assert.ok(!line.includes(r.acc), `${role}: no accusative as the subject`);
    }
});

test('and in the accusative after «από», where the team learnt it from the role', () => {
    const ack = perspectiveAck();
    for (const [role, r] of Object.entries(ROLES)) {
        const line = ack(role, '09:00 — Η φόρτωση', 'el');
        assert.ok(line.endsWith(`από ${r.acc}.`), `${role}: ${line}`);
        assert.ok(line.includes('«09:00 — Η φόρτωση»'), 'the piece is quoted');
    }
});

test('the English popup is unchanged', () => {
    const ack = perspectiveAck();
    for (const [role, r] of Object.entries(ROLES)) {
        assert.equal(ack(role, '', 'en'), `Good, ${r.en} has shared their perspective.`);
        assert.equal(ack(role, 'the loading', 'en'), `Good, now the team knows about the loading from ${r.en}.`);
    }
});

test('the listener uses the helper instead of its own role labels', () => {
    const at = DIALOGUE.indexOf("addEventListener('perspective-shared'");
    const body = DIALOGUE.slice(at, DIALOGUE.indexOf('dialogueHistory.push', at));
    assert.match(body, /DialogueSystem\.perspectiveAck\(role, timeframeText, this\.language\)/);
    assert.ok(!/τον Καταγραφέα/.test(body), 'no accusative label left in the listener');
});

// ── 2. One voice ────────────────────────────────────────────────────────────

// Keys that keep the plural, each for a reason:
const KEEPS_PLURAL = new Set([
    // the teacher sign-in page (teacher-login.html), polite to a teacher; the
    // student page reads the student.* keys instead
    'common.pleaseWait', 'passwordPlaceholder', 'forgotPassword', 'rememberPassword', 'fullNamePlaceholder',
    'alreadyHaveAccount', 'resetWelcome', 'areYouTeacher', 'areYouStudent', 'noPinHelp', 'pinWelcome',
    'pendingBody', 'auth.err.tooManyRequests', 'auth.err.network', 'auth.err.generic',
    'auth.err.studentForTeacher', 'auth.err.teacherForStudent',
    // shared with the English-only hub's table (js/hub-i18n.js), whose copy
    // must stay byte-identical; changed together when the hub gets Greek
    'grading.sub-allmatch', 'grading.sub-unvalidated', 'leaderboard.empty.teacher', 'leaderboard.enc.up',
    'leaderboard.enc.down', 'leaderboard.enc.flat', 'leaderboard.rec.rotation', 'leaderboard.rec.sharing',
    'leaderboard.rec.consensus', 'leaderboard.rec.plateau', 'leaderboard.rec.monitor', 'leaderboard.hl.tipRoles',
    'leaderboard.hl.tipShare', 'leaderboard.hl.default',
    // the teacher's advice on a low score (#1054), in both tables like the
    // other leaderboard.rec.* keys
    'leaderboard.rec.lowScore'
    // ('comp.greatWork', the team's plural greeting, went with the end
    // screen's "Great work, {team}!": comp.closing* speak to the student.)
]);

test('the student tier speaks to the student in the singular', () => {
    const map = loginTable().map;
    const offenders = [];
    for (const [key, v] of Object.entries(map)) {
        if (KEEPS_PLURAL.has(key) || !v || typeof v.el !== 'string') continue;
        const words = pluralWords(v.el);
        if (words.length) offenders.push(`${key}: ${words.join(', ')}`);
    }
    assert.deepEqual(offenders, []);
    // The list is not a hiding place: every key on it still exists.
    for (const key of KEEPS_PLURAL) assert.ok(map[key], `${key} is gone; take it off the list`);
});

test('the student sign-in page uses its own singular keys', () => {
    const page = read('ar-app/student-login.html');
    for (const key of ['student.passwordPlaceholder', 'student.forgotPassword', 'student.rememberPassword',
                       'student.alreadyHaveAccount', 'student.fullNamePlaceholder', 'student.resetWelcome',
                       'student.pleaseWait', 'student.auth.err.tooManyRequests', 'student.auth.err.network',
                       'student.auth.err.generic']) {
        assert.ok(page.includes(`'${key}'`) || page.includes(`"${key}"`), `${key} is used on the page`);
    }
    for (const key of ['passwordPlaceholder', 'forgotPassword', 'rememberPassword', 'alreadyHaveAccount',
                       'fullNamePlaceholder', 'resetWelcome']) {
        assert.ok(!page.includes(`data-i18n="${key}"`) && !page.includes(`data-i18n-placeholder="${key}"`),
            `the student page no longer reads the teacher page's ${key}`);
    }
    const map = loginTable().map;
    for (const [key, v] of Object.entries(map)) {
        if (!key.startsWith('student.')) continue;
        assert.deepEqual(pluralWords(v.el), [], key);
    }
});

test('the AR page, the decision gate and the student modules speak in the singular too', () => {
    const el = VIEWER.slice(VIEWER.indexOf('            el: {'), VIEWER.indexOf('function t(key)'));
    const decisionShim = VIEWER.slice(VIEWER.indexOf('var DECISION_I18N'), VIEWER.indexOf('if (typeof window.i18nT !== \'function\')'));
    const greek = (src) => (src.match(/'[^'\n]*[Ͱ-Ͽ][^'\n]*'/g) || []);
    for (const [name, src] of [['UI_STRINGS.el', el], ['DECISION_I18N', decisionShim]]) {
        for (const s of greek(src)) assert.deepEqual(pluralWords(s), [], `${name}: ${s}`);
    }
    // The student modules whose Greek is the app's own voice (not a scene
    // character's lines, which address the team).
    for (const file of ['ar-app/js/session-timer.js', 'ar-app/js/ar-session-guard.js', 'ar-app/js/collab-scene.js',
                        'ar-app/js/ar-overlay.js', 'ar-app/js/boot-watchdog.js', 'ar-app/js/briefing-v3.js',
                        'ar-app/js/ms-states.js']) {
        const code = read(file).split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
        for (const s of greek(code)) assert.deepEqual(pluralWords(s), [], `${file}: ${s}`);
    }
    assert.ok(!VIEWER.includes('Πατήστε τους κύκλους'));
});

test('the main path reads like a teenager would say it, and the steps quote the real buttons', () => {
    const map = loginTable().map;
    const el = (k) => map[k].el;
    assert.equal(el('onboard.startBtn'), 'Ξεκίνα');
    assert.equal(el('onboard.teamSetup'), 'Η ομάδα σου');
    assert.equal(el('onboard.teamVerified'), 'Είσαι στην ομάδα');
    assert.equal(el('panel.sharedDone'), '✓ Το είπες!');
    assert.equal(el('writing.submitBtn'), 'Στείλε την αναφορά');
    assert.equal(el('submit-review.cancel'), 'Συνέχισε να γράφεις');
    assert.equal(el('submit-review.vocab-used.none'), 'Δεν μπήκε καμία λέξη από το λεξιλόγιο');
    assert.equal(el('completion.teamWork'), 'Η δουλειά της ομάδας σου');
    assert.equal(el('writing.autosaving'), 'Αποθηκεύεται μόνο του όσο γράφεις');
    // The training step names the share button by its Greek label.
    const briefing = read('ar-app/js/briefing-v3.js');
    const btn = briefing.match(/share:\s*\{ en: '[^']*', el: '([^']*)' \}/)[1];
    assert.equal(btn, 'Το είπα στην ομάδα');
    assert.ok(el('train.s3').includes(`«${btn}»`), 'train.s3 quotes the button');
    // The tour names the start button by its Greek label.
    assert.ok(el('tour.s5.title').includes(`«${el('onboard.startBtn')}»`));
    // One name for the writing task on the button and on the page.
    assert.equal(el('ar.nav.writingTask'), el('writing.title'));
    // The team block's Greek (the Story Timeline's, before), in briefing-v3.js.
    const ctx = { console: { log() {}, warn() {}, error() {} }, document: { addEventListener() {}, getElementById: () => null } };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(briefing, ctx);
    const T = ctx.MarsBriefingV3.T;
    assert.equal(T.strip.el, 'Τα κομμάτια της ομάδας');
    assert.equal(T.count.el, '{n} από {t} ειπώθηκαν');
    assert.equal(T.allTold.el, 'Ειπώθηκαν και τα τέσσερα. Γράψε την αναφορά μαζί με την ομάδα σου.');
    assert.equal(T.shared.el, el('panel.sharedDone'), 'the done label is the one the share writes');
    assert.ok(!/Τα κομμάτια της ιστορίας|κομμάτια της ιστορίας|Έχουμε όλη την ιστορία/.test(APP), 'no second copy left in app.js');
    // Time: «1 λ. 40 δ.», a no-break space between number and unit.
    assert.equal(el('duration.minutesSuffix'), ' λ.');
    assert.equal(el('duration.secondsSuffix'), ' δ.');
});

// ── 3. English left on Greek screens ─────────────────────────────────────────

test('the text-size heading shows one language at a time', () => {
    assert.ok(!INDEX.includes('Text size / Μέγεθος κειμένου'));
    assert.match(INDEX, /<span id="a11y-settings-heading" class="a11y-label" data-i18n="a11y\.textSize">Text size<\/span>/);
    const entry = loginTable().map['a11y.textSize'];
    assert.deepEqual([entry.en, entry.el], ['Text size', 'Μέγεθος κειμένου']);
});

test('an unscored report has a Greek line too', () => {
    // No score meant no key, so i18nT returned its English fallback.
    assert.match(APP, /window\.i18nT\(outcomeKey \|\| 'comp\.outcome\.teacherReview',/);
    const entry = loginTable().map['comp.outcome.teacherReview'];
    assert.equal(entry.en, 'Your teacher will review the report your team submitted.');
    assert.equal(entry.el, 'Ο/Η εκπαιδευτικός σου θα ελέγξει την αναφορά που έστειλε η ομάδα σου.');
});

test('the completion card: a Greek seal and the roles\' Greek initials', () => {
    const map = loginTable().map;
    assert.deepEqual(['navigator', 'narrator', 'recorder', 'critic'].map((r) => map['completion.mark.' + r].el),
        ['Π', 'Α', 'Κ', 'Κρ']);
    assert.deepEqual(['navigator', 'narrator', 'recorder', 'critic'].map((r) => map['completion.mark.' + r].en),
        ['N', 'Na', 'R', 'C'], 'the English marks are unchanged');
    assert.equal(map['completion.sealSymbol'].el, 'seal-completion-el');
    const svg = read('ar-app/assets/illustrations.svg');
    const at = svg.indexOf('<symbol id="seal-completion-el"');
    assert.ok(at > 0, 'the Greek seal exists');
    const seal = svg.slice(at, svg.indexOf('</symbol>', at));
    assert.match(seal, />σενάριο</);
    assert.match(seal, />ολοκληρώθηκε</);
    assert.ok(!/complete/.test(seal));
    const ms = read('ar-app/js/ms-states.js');
    assert.match(ms, /t\('completion\.mark\.' \+ r\.role/);
    assert.match(ms, /t\('completion\.sealSymbol', 'seal-completion'\)/);
});

test('a Greek scenario card names its subject in Greek capitals, without accents', () => {
    const ctx = { window: {}, localStorage: { getItem: () => null, setItem() {} }, console };
    ctx.window.localStorage = ctx.localStorage;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/subjects-registry.js'), ctx);
    const R = ctx.window.SubjectsRegistry;
    assert.equal(R.shortLabelFor('hvac-refrigeration', 'el'), 'ΨΥΞΗ-ΚΛΙΜΑΤΙΣΜΟΣ');
    assert.equal(R.shortLabelFor('tourism', 'el'), 'ΤΟΥΡΙΣΜΟΣ');
    assert.equal(R.shortLabelFor('hvac-refrigeration', 'en'), 'HVAC', 'English unchanged');
    for (const s of ['ΨΥΞΗ-ΚΛΙΜΑΤΙΣΜΟΣ', 'ΤΟΥΡΙΣΜΟΣ']) {
        assert.equal(s.normalize('NFD').replace(/[̀-ͯ]/g, ''), s, 'all-caps Greek has no tonos');
    }
    // The card's own subject (`spec`, the student's by default): the demo
    // lists every subject (R7).
    assert.match(APP, /shortLabelFor\(spec, this\.currentLanguage\)/);
    assert.match(APP, /const renderCard = \(scenario, host = container, spec = this\.currentSpecialization, demo = null\) =>/);
});

test('one name for the training guide in Greek, the story\'s', () => {
    const data = read('ar-app/scenarios-data.js');
    assert.equal((data.match(/"name": "Inspector Pixel",\n\s*"nameEl": "Επιθεωρητής Pixel",/g) || []).length, 2,
        'both copies of the training scenario');
    assert.match(DIALOGUE, /ch\.nameEl \? \{ en: ch\.name, el: ch\.nameEl \} : ch\.name/);
    assert.match(VIEWER, /\(currentLang === 'el' && char\.nameEl\) \? char\.nameEl/);
});

test('the demo ribbon and the demo team read Greek on a Greek screen, English elsewhere', () => {
    const at = DEMO.indexOf('var RIBBON_TEXT = {');
    assert.ok(at > 0);
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(DEMO.slice(at, DEMO.indexOf('};', at) + 2).replace('var RIBBON_TEXT', 'this.RIBBON_TEXT'), ctx);
    // "Exit" capitalised since 2 Dec 2026: a button of its own in the DEMO bar,
    // as the Greek "Έξοδος" always was.
    assert.deepEqual({ ...ctx.RIBBON_TEXT.en }, { tag: 'DEMO', long: ' · sample environment', exit: 'Exit' });
    assert.deepEqual({ ...ctx.RIBBON_TEXT.el }, { tag: 'ΔΟΚΙΜΗ', long: ' · με δοκιμαστικά δεδομένα', exit: 'Έξοδος' });
    assert.match(DEMO, /new MutationObserver\(paintRibbon\)\.observe\(document\.documentElement, \{ attributes: true, attributeFilter: \['lang'\] \}\)/);
    const label = DEMO.slice(DEMO.indexOf('window.MARSVET_teamLabel = function'));
    const fnSrc = label.slice(0, label.indexOf('};') + 2);
    const c2 = { window: {} };
    vm.createContext(c2);
    vm.runInContext(fnSrc, c2);
    assert.equal(c2.window.MARSVET_teamLabel('Team Demo', 'el'), 'Ομάδα Δοκιμής');
    assert.equal(c2.window.MARSVET_teamLabel('Team Demo', 'en'), 'Team Demo');
    assert.equal(c2.window.MARSVET_teamLabel('Team Phoenix', 'el'), 'Team Phoenix', 'real names are data');
});

// ── 4. The switch ───────────────────────────────────────────────────────────

function fakeSwitchPage(htmlLang) {
    const mk = (lang) => {
        const attrs = { 'data-lang': lang, 'aria-pressed': 'false' };
        return { getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = String(v); }, attrs };
    };
    const el = mk('el');
    const en = mk('en');
    const gAttrs = {};
    const group = {
        setAttribute: (k, v) => { gAttrs[k] = v; },
        querySelectorAll: () => [el, en],
        attrs: gAttrs
    };
    const document = {
        readyState: 'complete',
        documentElement: { getAttribute: (k) => (k === 'lang' ? htmlLang : null) },
        querySelectorAll: (sel) => (sel === '.mv-lang-switch' ? [group] : []),
        addEventListener() {}
    };
    const ctx = { window: {}, document };
    vm.createContext(ctx);
    vm.runInContext(read(SWITCH_PATH), ctx);
    return { api: ctx.window.MarsvetLangSwitch, el, en, group };
}

test('the switch marks the language in use, follows <html lang> on load, and names itself', () => {
    const p = fakeSwitchPage('el');
    assert.deepEqual([p.el.attrs['aria-pressed'], p.en.attrs['aria-pressed']], ['true', 'false'], 'on load, from <html lang>');
    assert.equal(p.group.attrs['aria-label'], 'Γλώσσα');
    p.api.paint('en');
    assert.deepEqual([p.el.attrs['aria-pressed'], p.en.attrs['aria-pressed']], ['false', 'true']);
    assert.equal(p.group.attrs['aria-label'], 'Language');
    p.api.paint('xx');
    assert.equal(p.en.attrs['aria-pressed'], 'true', 'anything else is English');
    // Each option is at least 44 px each way, and the one in use stands out.
    const css = read('ar-app/lang-switch.css');
    const opt = css.slice(css.indexOf('.mv-lang-opt {'), css.indexOf('}', css.indexOf('.mv-lang-opt {')));
    assert.match(opt, /min-width: 44px;/);
    assert.match(opt, /min-height: 44px;/);
    assert.match(css, /\.mv-lang-opt\[aria-pressed="true"\] \{ background: #121A24; color: #fff;/);
});

test('every student page carries the same switch: ΕΛ then EN, named in their own language', () => {
    const pages = {
        'ar-app/index.html': "toggleLanguage('",
        'ar-app/scene-viewer.html': "toggleLanguage('",
        'ar-app/student-login.html': "window.LoginI18n.choose('",
        'ar-app/paper-survey.html': "toggleLang('",
        'ar-app/research-questionnaire.html': "toggleLang('"
    };
    for (const [file, call] of Object.entries(pages)) {
        const src = read(file);
        const head = src.slice(0, src.indexOf('</head>'));
        assert.match(head, /<link rel="stylesheet" href="lang-switch\.css">/, `${file}: styled from the first paint`);
        assert.match(src, /<script src="js\/lang-switch\.js"><\/script>/, `${file}: marks the option in use`);
        const at = src.indexOf('class="mv-lang-switch');
        assert.ok(at > 0, `${file}: the switch`);
        const markup = src.slice(at, src.indexOf('</div>', at));
        assert.match(markup, /role="group"/, file);
        const elAt = markup.indexOf('>ΕΛ</button>');
        const enAt = markup.indexOf('>EN</button>');
        assert.ok(elAt > 0 && enAt > elAt, `${file}: both options, Greek first`);
        assert.match(markup, /data-lang="el" lang="el" aria-label="Ελληνικά"/, file);
        assert.match(markup, /data-lang="en" lang="en" aria-label="English"/, file);
        assert.ok(markup.includes(call + "el')") && markup.includes(call + "en')"), `${file}: each option names its language`);
    }
    // The old single-code toggle is gone from the student pages.
    assert.ok(!INDEX.includes('id="lang-label"'));
    assert.ok(!read('ar-app/student-login.html').includes('data-lang-toggle'));
});

test('a tap on the language in use changes nothing; the other one switches', () => {
    // app.js toggleLanguage, run against a stub app.
    const at = APP.indexOf('let _langToggleInFlight = false;');
    const src = APP.slice(at, APP.indexOf('\n}\n', APP.indexOf('function toggleLanguage', at)) + 2);
    const calls = [];
    const store = { marsvet_language: 'en' };
    const ctx = {
        window: { app: { currentLanguage: 'en', setLanguage: (l) => { calls.push(l); store.marsvet_language = l; } } },
        localStorage: { getItem: (k) => store[k] ?? null },
        setTimeout: (f) => f()
    };
    vm.createContext(ctx);
    vm.runInContext(src + '\nthis.toggleLanguage = toggleLanguage;', ctx);
    ctx.toggleLanguage('en');
    assert.deepEqual(calls, [], 'EN while in English: nothing');
    ctx.toggleLanguage('el');
    assert.deepEqual(calls, ['el']);
    ctx.toggleLanguage();
    assert.deepEqual(calls, ['el', 'en'], 'without a target it still flips');
});

test('a Greek browser opens the demo in Greek; a real class keeps English until the student switches', () => {
    const from = DEMO.indexOf('    if (isolated) {\n        try {\n            if (!localStorage.getItem(\'marsvet_language\'))');
    assert.ok(from > 0, 'the demo seeds the language from the browser');
    const src = DEMO.slice(from, DEMO.indexOf('\n    }\n', from) + 6);
    const run = (isolated, prefs, stored) => {
        const store = stored ? { marsvet_language: stored } : {};
        const ctx = {
            isolated,
            navigator: { languages: prefs, language: prefs[0] },
            localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } }
        };
        vm.createContext(ctx);
        vm.runInContext(src, ctx);
        return store.marsvet_language || null;
    };
    assert.equal(run(true, ['el-GR', 'el', 'en'], null), 'el', 'a Greek phone: Greek');
    assert.equal(run(true, ['el'], null), 'el');
    assert.equal(run(true, ['en-GB', 'el-GR'], null), null, 'English first: the pages keep their English');
    assert.equal(run(true, ['el-GR'], 'en'), 'en', 'a choice already made is kept');
    assert.equal(run(false, ['el-GR'], null), null, 'never in the storage a real session shares');
    // Outside the demo the student tier still starts in English.
    const ctx = {
        window: {},
        document: { readyState: 'complete', documentElement: {}, querySelectorAll: () => [], querySelector: () => null,
                    addEventListener() {}, dispatchEvent() {} },
        localStorage: { getItem: () => null, setItem() {} },
        CustomEvent: class {},
        navigator: { language: 'el-GR', languages: ['el-GR'] }
    };
    vm.createContext(ctx);
    vm.runInContext(LOGIN, ctx);
    assert.equal(ctx.window.LoginI18n.getLanguage(), 'en');
});
