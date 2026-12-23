// Fails against the unmodified tree: 12 of 12.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { repoSource, loadFn, loadUmd } from './source.mjs';

const viewer = repoSource('ar-app/js/pages/scene-viewer/controller.js');
const index = repoSource('ar-app/index.html');
const hub = repoSource('ar-app/hub.html');
const { map } = loadUmd('ar-app/js/login-i18n.js', {
    document: { readyState: 'loading', addEventListener() {} },
}).LoginI18n;

test('MV-C-46: the 3D view receives the current localised scene name', () => {
    const locations = ['Office', 'Counter'].map((name, i) => ({
        name, nameI18n: { en: name, el: ['Γραφείο', 'Γκισέ'][i] }, sceneImage: name + '.jpg',
    }));
    for (const [currentLang, prefix] of [['en', 'Scene'], ['el', 'Σκηνή']]) {
        const imgEl = { style: {} }, seen = [];
        const load = loadFn(viewer, 'loadLocation', {
            locations, currentLang, imgEl, titleEl: {}, badgeEl: {}, currentLocation: 0, currentRole: '', currentScenario: {},
            scene3dFor: null, scene3dSeq: 0, window: {}, console: { log() {} },
            wrapperEl: { querySelector: () => null, querySelectorAll: () => [] },
            t: (key) => key === 'scene' ? prefix : key, seatRolesFor: () => [], syncObservationUIFromState() {},
            resetZoom() {}, activateOverlayForLocation() {}, offerScene3d() { seen.push(imgEl.alt); },
            Findings: { setScene() {} }, armGuide() {},
        });
        load(0);
        load(1);
        assert.deepEqual(seen, locations.map((l) => prefix + ': ' + l.nameI18n[currentLang]));
        assert.ok(viewer.includes("scene: '" + prefix + "'"));
    }
});

test('MV-C-47: all four sign-in actions use the translated connection error', async () => {
    const src = repoSource('ar-app/js/pages/student-login/login.js');
    for (const [lang, text] of [['en', 'Cannot reach the sign-in service'], ['el', 'Δεν είναι δυνατή η σύνδεση αυτή τη στιγμή']]) {
        const window = { LoginI18n: { getLanguage: () => lang, map } };
        const joinI18n = loadFn(src, 'joinI18n', { window });
        for (const name of ['handleLogin', 'handleRegister', 'handleGoogleLogin', 'handlePasswordReset']) {
            const calls = [];
            await loadFn(src, name, { auth: null, joinI18n, showAlert: (...args) => calls.push(args) })({ preventDefault() {} });
            assert.deepEqual(calls, [[text, 'error']], name);
        }
    }
});

test('each reset request uses the language selected on that sign-in page', async () => {
    for (const page of ['student-login', 'teacher-login']) {
        let lang = 'el';
        const requests = [];
        const auth = {
            sendPasswordResetEmail(email) { requests.push([email, this.languageCode]); }
        };
        const reset = loadFn(repoSource('ar-app/js/pages/' + page + '/login.js'), 'handlePasswordReset', {
            auth, window: { LoginI18n: { getLanguage: () => lang } },
            document: { getElementById: id => id === 'reset-email' ? { value: 'alex@example.org' } : null },
            tT: k => k, joinI18n: k => k, setLoading() {}, showAlert() {}, setTimeout() {}
        });
        await reset({ preventDefault() {} });
        lang = 'en';
        await reset({ preventDefault() {} });
        assert.deepEqual(requests, [['alex@example.org', 'el'], ['alex@example.org', 'en']], page);
    }
});

test('MV-X-44: teacher and team writing labels point to their controls', () => {
    for (const [src, id] of [[index, 'team-response'], [hub, 'writing-instructions'],
        [hub, 'scaffold-high-hints'], [hub, 'edit-writing-instructions']]) {
        assert.match(src, new RegExp('<label [^>]*for="' + id + '"[^>]*>[^<]+</label>\\s*<(textarea|input) [^>]*id="' + id + '"'));
    }
});

test('MV-X-44: the station picker has the printed-card label', () => {
    const nodes = [];
    function createElement(tag) {
        const node = { tag, appendChild(el) { this.firstChild ||= el; }, setAttribute(k, v) { this[k] = v; }, addEventListener() {} };
        nodes.push(node);
        return node;
    }
    const { StationCards } = loadUmd('ar-app/js/station-cards.js', { CameraARConfig: { enabled: () => true, copy: (_, k) => k }, fetch: async () => ({ ok: true, json: async () => ({}) }) });
    StationCards.mount({ createElement, head: createElement('head'), getElementById: (id) => id === 'qr-section' && createElement('div') });
    const label = nodes.find((n) => n.textContent === 'cardsLabel');
    assert.equal(label.tag, 'label');
    assert.equal(label.htmlFor, nodes.find((n) => n.tag === 'select').id);
});

test('MV-X-45: both sign-in inputs have a contrasting border', () => {
    for (const role of ['student', 'teacher']) {
        const src = repoSource('ar-app/' + role + '-login.html');
        assert.ok(/\.form-group input\s*\{[^}]*border:[^;]+#57626E/.test(src), role);
    }
});

test('MV-X-45: antagonist badges use dark ink and other badge colours stay unchanged', () => {
    const cards = [];
    const document = { getElementById: () => ({ appendChild: (c) => cards.push(c.innerHTML) }), createElement: () => ({ style: {}, setAttribute() {} }) };
    loadFn(viewer, 'populateAgentsPanel', {
        document, window: { i18nT: (_, f) => f }, t: (k) => k, escC: (s) => s, locations: [], currentLocation: 0,
        currentLang: 'en', currentScenario: { characters: [{ type: 'antagonist' }, { type: 'mentor' }] },
    })();
    assert.match(cards[0], /background: #E8857C; color: #121A24/);
    assert.match(cards[1], /background: #121A24; color: white/);
});

test('MV-X-46: the free writing field is English', () => {
    assert.ok(/<textarea id="team-response"[^>]*lang="en"/.test(index));
});

test('MV-X-49: neither help language nor the fallback promises six decisions', () => {
    const copy = repoSource('ar-app/js/hub-i18n.js').match(/'hub\.help\.rc\.scaffold':.*\n.*el: .*/)[0];
    const fallback = hub.match(/data-i18n-html="hub\.help\.rc\.scaffold">[^]*?<\/div>/)[0];
    assert.doesNotMatch(copy + fallback, /six guided decision points|έξι σημεία απόφασης/);
});

test('MV-X-50: the demo scene keeps the temperature display in view', () => {
    assert.ok(/\.scene\s*\{[^}]*object-position: 50% 30%/.test(repoSource('ar-app/demo.html')));
});

test('MV-X-33: Week 0 explains both decisions and logging, then asks students to write', () => {
    const step = map['train.s2'];
    assert.match(step.en, /make the call.*word.*record the finding/i);
    assert.match(step.el, /Πάρε απόφαση.*Συμπλήρωσε το εύρημα.*λέξη.*Κατάγραψε το εύρημα/);
    assert.ok(repoSource('ar-app/app.js').includes(step.en));
    assert.ok(viewer.includes("findPrefill: 'Use these findings when you write your report.'"));
});

test('MV-X-23: the buttons describe adding support and returning to the week’s default', () => {
    const table = loadUmd('ar-app/teacher-dashboard/dashboard-i18n.js').DashboardI18n.map;
    const page = repoSource('ar-app/teacher-dashboard/index.html');
    for (const [key, en, el] of [['high', 'Add writing support', 'Προσθέστε βοήθεια στο γράψιμο'],
        ['low', "Back to the week's support", 'Επιστροφή στη βοήθεια της εβδομάδας']]) {
        const entry = table['dash.scaffold.' + key];
        assert.equal(entry.en, en);
        assert.equal(entry.el, el);
        assert.ok(page.includes('data-i18n="dash.scaffold.' + key + '">' + en + '</span>'));
    }
});

test('MV-X-21: word volume has a translated name and no proficiency badge', () => {
    const src = repoSource('ar-app/student-progress.html');
    for (const lang of ['en', 'el']) {
        const nodes = {};
        const document = { getElementById: (id) => nodes[id] ||= { style: {}, setAttribute() {} } };
        const tProg = loadFn(src, 'tProg', { window: { LoginI18n: { getLanguage: () => lang, map } } });
        loadFn(src, 'updateCompetencies', { document, tProg })([{ language: 5 }], 1000, []);
        assert.equal(nodes['name-communication']?.textContent, lang === 'el' ? 'Λέξεις που έγραψες' : 'Words written');
        assert.equal(nodes['bar-communication'].style.width, '20%');
        assert.ok(nodes['level-professional'].textContent);
    }
    assert.ok(!src.includes('level-communication'));
});
