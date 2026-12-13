/**
 * Every student language switch is on the research record, and so is the
 * language a session starts in.
 *
 * The scene viewer logged language_changed for its own EN/EL button, but the
 * student shell's toggle (app.js setLanguage) logged nothing, and no event
 * carried the language a student worked in (session_start's device.language
 * is the browser's). So the AR arm, which can switch language at any moment,
 * could not be measured against the paper arm, which works from one printed
 * language: a student who read a brief or wrote the report in the other
 * language left no trace, and a student who never switched left no record
 * of which language they used.
 *
 * Pinned here:
 *   - the shell's toggle logs the scene viewer's event, with surface 'app'
 *     and the open screen, before the re-render (a repaint that throws
 *     cannot lose it), only on a real change, and never breaks the toggle;
 *   - the scene viewer's record names its surface;
 *   - session_start / session_resume carry the interface language, resolved
 *     the way the pages resolve it.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const read = (p) => readSource(resolve(root, p), 'utf8');
const APP = read('ar-app/app.js');
const LA = read('ar-app/analytics/la-module.js');
const SV = read('ar-app/scene-viewer.html');

// A class method's source, "name(args) { … }", found at its 4-space indent.
function method(src, name) {
    const at = src.indexOf('\n    ' + name + '(');
    assert.notEqual(at, -1, name + '() moved');
    const open = src.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(at + 5, i + 1); }
    }
    throw new Error('unbalanced ' + name);
}

const plain = (o) => JSON.parse(JSON.stringify(o));

// app.js setLanguage run against a stub page: only what the method touches.
function shell(opts = {}) {
    const logged = [];
    const stored = {};
    const ctx = {
        console,
        localStorage: {
            setItem: (k, v) => { stored[k] = String(v); },
            getItem: (k) => (k in stored ? stored[k] : null)
        },
        document: {
            querySelector: (sel) => (sel === '.screen.active' && opts.screen !== null)
                ? { id: opts.screen || 'ar-screen' } : null,
            getElementById: () => null
        },
        updateLanguageToggleUI: (l) => { ctx.toggleShows = l; },
        updateConsentManagementUI: () => {}
    };
    ctx.window = ctx;
    if (opts.noLA !== true) {
        ctx.LA = {
            logEvent: (type, data) => {
                if (opts.logThrows) throw new Error('quota exceeded');
                logged.push({ type, data: plain(data) });
            }
        };
    }
    ctx.ConditionSystem = { getCondition: () => 'AR_ASYMMETRIC' };
    vm.createContext(ctx);
    vm.runInContext('var setLanguage = function ' + method(APP, 'setLanguage') + ';', ctx);
    const app = {
        currentLanguage: opts.from || 'en',
        currentScenario: opts.scenario === undefined ? { id: 'hvac-refrigeration-01', locations: [{}, {}] } : opts.scenario,
        currentLocationIndex: 1,
        currentRole: 'navigator',
        renderCurrentLocation() { if (opts.renderThrows) throw new Error('repaint failed'); },
        loadScenarioList() {}, populateSubjectPicker() {}, _applyRoleAvailability() {},
        _renderWaitingRoom() {}, _renderResumeBanner() {}, refreshGuestLandingState() {},
        _retranslateTeamSizePanel() {}, _retranslateTeamMembersInfo() {},
        getText: (o) => (typeof o === 'string' ? o : (o && o.en) || '')
    };
    return { app, ctx, logged, stored, switchTo: (lang) => ctx.setLanguage.call(app, lang) };
}

test('the shell toggle records the switch with the scene viewer\'s fields, surface "app" and the open screen', () => {
    const s = shell({ screen: 'writing-screen' });
    s.switchTo('el');
    assert.equal(s.logged.length, 1);
    assert.equal(s.logged[0].type, 'language_changed');
    assert.deepEqual(s.logged[0].data, {
        from: 'en', to: 'el', surface: 'app', screen: 'writing-screen',
        scenario: 'hvac-refrigeration-01', location: 1, role: 'navigator', condition: 'AR_ASYMMETRIC'
    });
    s.switchTo('en');
    assert.deepEqual([s.logged[1].data.from, s.logged[1].data.to], ['el', 'en'], 'the way back is a switch too');
});

test('before a scenario is open the record says so instead of naming a station', () => {
    const s = shell({ scenario: null, screen: 'landing-screen' });
    s.switchTo('el');
    assert.equal(s.logged[0].data.scenario, null);
    assert.equal(s.logged[0].data.location, null);
    assert.equal(s.logged[0].data.screen, 'landing-screen');
});

test('a call that keeps the language is not a switch', () => {
    const s = shell({ from: 'el' });
    s.switchTo('el');
    assert.equal(s.logged.length, 0);
});

test('the record is made before the re-render, so a repaint that throws cannot lose it', () => {
    const s = shell({ renderThrows: true });
    assert.throws(() => s.switchTo('el'), /repaint failed/);
    assert.equal(s.logged.length, 1, 'the switch happened and is on the record');
});

test('a failing or missing logger never breaks the toggle', () => {
    for (const opts of [{ logThrows: true }, { noLA: true }]) {
        const s = shell(opts);
        assert.doesNotThrow(() => s.switchTo('el'));
        assert.equal(s.app.currentLanguage, 'el');
        assert.equal(s.stored.marsvet_language, 'el');
        assert.equal(s.ctx.toggleShows, 'el', 'the toggle still repaints');
    }
});

test('the shell toggle is the only caller of setLanguage, so every logged call is a student switch', () => {
    // window.app.setLanguage in toggleLanguage. (The shell's own calls into
    // LoginI18n, LivingStory and RashomonNarrative are other modules' methods.)
    const intoApp = APP.match(/\bapp\.setLanguage\(/g) || [];
    assert.equal(intoApp.length, 1, 'a second caller of app.setLanguage would log switches nobody made');
    assert.equal((APP.match(/\bthis\.setLanguage\(/g) || []).length, 0, 'nor may the shell call it on itself');
});

test('the scene viewer\'s record names its surface', () => {
    const at = SV.indexOf("logEvent('language_changed'");
    assert.notEqual(at, -1);
    const call = SV.slice(at, SV.indexOf('});', at));
    assert.match(call, /surface: 'scene'/);
    assert.match(call, /from: fromLang, to: currentLang/);
});

// la-module's _uiLanguage, run against a stub window.
function uiLanguage(win) {
    const ctx = { window: win, URLSearchParams, console };
    vm.createContext(ctx);
    vm.runInContext('var o = { ' + method(LA, '_uiLanguage') + ' }; var lang = o._uiLanguage();', ctx);
    return ctx.lang;
}
const store = (v) => ({ getItem: (k) => (k === 'marsvet_language' ? v : null) });

test('a session records the language the student starts in, resolved as the pages resolve it', () => {
    // The shell's live state first.
    assert.equal(uiLanguage({ app: { currentLanguage: 'el' }, location: { search: '?lang=en' }, localStorage: store('en') }), 'el');
    // The scene viewer has no window.app: its ?lang= comes before the stored preference.
    assert.equal(uiLanguage({ location: { search: '?scenario=x&lang=el' }, localStorage: store('en') }), 'el');
    // Then the stored preference.
    assert.equal(uiLanguage({ location: { search: '' }, localStorage: store('el') }), 'el');
    // English when nothing is set, the app-wide default.
    assert.equal(uiLanguage({ location: { search: '' }, localStorage: store(null) }), 'en');
    // Junk is skipped, never recorded.
    assert.equal(uiLanguage({ app: { currentLanguage: 'fr' }, location: { search: '?lang=de' }, localStorage: store('el') }), 'el');
    // A storage that throws (private mode) still yields a language.
    assert.equal(uiLanguage({ location: { search: '' }, get localStorage() { throw new Error('denied'); } }), 'en');
});

test('session_start and session_resume carry that language', () => {
    const at = LA.indexOf("this.logEvent(resumed ? 'session_resume' : 'session_start', {");
    assert.notEqual(at, -1, 'the session start record moved');
    const call = LA.slice(at, LA.indexOf('});', at));
    assert.match(call, /language: this\._uiLanguage\(\)/);
});
