// Fails against the unmodified tree: 8 of 8.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { repoSource, loadFn, loadMethod } from './source.mjs';

const hub = repoSource('ar-app/hub.html');
const actions = repoSource('ar-app/js/pages/hub/controller.js');

function navigate(cls, name) {
    const buttons = Array.from({ length: 6 }, (_, i) => ({
        dataset: { tab: String(i + 1) }, classList: { toggle() {} }, style: {}, lastElementChild: { style: {} },
        setAttribute(k, v) { this[k] = String(v); }, querySelector() { return this.lastElementChild; },
    }));
    const stub = { before() {} };
    const document = { getElementById: (id) => ['edit-writing-fields', 'vocab-edit-list', 'writing-location-label'].includes(id) ? stub : null, querySelectorAll: (s) => s === '.' + cls ? buttons : [] };
    const go = loadFn(actions, name, { document, totalSteps: 6, updateNavButtons() {} });
    go(5);
    go(2);
    return buttons;
}

for (const [cls, name, current] of [['wizard-step', 'goToStep', 'step'], ['edit-tab', 'goToEditTab', 'true']]) {
    test('MV-C-43: ' + cls + ' buttons identify the current panel after navigating back', () => {
        const tags = [...hub.matchAll(/<button [^>]+>/g)].map((m) => m[0]).filter((s) => s.includes('class="' + cls));
        assert.equal(tags.length, 6);
        tags.forEach((s, i) => {
            assert.ok(s.includes('type="button"') && s.includes('data-on-click="' + name + '(' + (i + 1) + ')"'));
            assert.ok(s.includes('aria-current="' + (i ? 'false' : current) + '"'));
        });
        const buttons = navigate(cls, name);
        assert.deepEqual(buttons.map((b) => b['aria-current']), ['false', current, 'false', 'false', 'false', 'false']);
    });
}

test('MV-C-44: inactive editor labels stay at full contrast', () => {
    assert.doesNotMatch(hub.match(/class="edit-tab[^>]+>/g).join(''), /opacity/);
    const buttons = navigate('edit-tab', 'goToEditTab');
    assert.equal(buttons[0].style.opacity, undefined);
    assert.equal(buttons[0].lastElementChild.style.color, 'var(--text)');
    assert.notEqual(buttons[0].style.background, buttons[1].style.background);
});

test('MV-C-43: a team name button opens and closes its detail row', () => {
    const src = repoSource('ar-app/js/leaderboard-ui.js');
    const render = loadMethod(src, '_buildTeacherView', { LeaderboardSystem: { getTrendIndicator: () => ({}) } });
    const html = render.call({ _t: (_, f) => f, _esc: (s) => s, _scoringLine: () => '' },
        [{ teamName: 'Alpha', breakdown: {}, compositeScore: 60 }], [], false);
    assert.doesNotMatch(html, /<tr[^>]+data-on-click/);
    assert.match(html, /<td class="lb8-td-name">\s*<button [^>]*aria-expanded="false"[^>]*>Alpha<\/button>/);
    assert.ok(html.includes('data-on-click="LeaderboardUI.toggleDetail(this)"'));
    let open = false;
    const detail = { classList: { contains: (c) => c === 'lb8-detail-row', toggle: () => (open = !open) } };
    const button = { closest: () => ({ nextElementSibling: detail }), setAttribute(k, v) { this[k] = String(v); } };
    const toggle = loadMethod(src, 'toggleDetail');
    for (const expected of [true, false]) {
        toggle(button);
        assert.equal(open, expected);
        assert.equal(button['aria-expanded'], String(expected));
    }
});

test('MV-C-45: research export focuses a labelled section in the dashboard flow', () => {
    const src = repoSource('ar-app/js/pages/analytics-dashboard/controller.js');
    let placed, focused;
    const panel = { style: {}, setAttribute(k, v) { this[k] = v; }, addEventListener() {},
        focus() { focused = this; }, scrollIntoView() {} };
    const document = {
        createElement: (tag) => Object.assign(panel, { tag }), getElementById: () => null,
        querySelector: (s) => s === '.dashboard-container' && { prepend(p) { placed = p; } },
        body: { appendChild() {} },
    };
    loadFn(src, 'showResearchExportPanel', { document, window: {}, tdT: (k) => k, _remoteWindowFull: false })();
    assert.equal(panel.tag, 'section');
    assert.equal(placed, panel);
    assert.equal(focused, panel);
    assert.equal(panel.tabIndex, -1);
    assert.ok(panel.innerHTML.includes('id="' + panel['aria-labelledby'] + '"'));
    assert.doesNotMatch(panel.style.cssText, /position:\s*fixed|height:\s*100%/);
});

test('MV-C-45: Tab stays in the survey on entry, at both ends and after submit', () => {
    let keydown;
    const document = { addEventListener(k, fn) { if (k === 'keydown') keydown = fn; } };
    const control = () => ({ focus() { document.activeElement = this; }, addEventListener() {} });
    const close = control(), submit = control(), form = { ...control(), style: {} };
    const dialog = { ...control(), querySelector: () => submit, contains: (el) => [dialog, close, submit].includes(el) };
    document.getElementById = (id) => ({ 'paper-micro-survey-dialog': dialog, 'paper-micro-survey-close': close,
        'paper-micro-survey-form': form })[id];
    const survey = { isVisible: true };
    loadMethod(repoSource('ar-app/components/paper-micro-survey.js'), 'bindEvents', { document }).call(survey);
    function tab(from, shiftKey, to) {
        from.focus();
        let held = false;
        keydown({ key: 'Tab', shiftKey, preventDefault() { held = true; } });
        assert.equal(held, !!to);
        assert.equal(document.activeElement, to || from);
    }
    tab(dialog, true, submit);
    tab(close, true, submit);
    tab(close, false, null);
    tab(submit, false, close);
    form.style.display = 'none';
    tab(close, false, close);
    survey.isVisible = false;
    tab(close, true, null);
});

test('MV-C-49: axe covers the dashboards, survey, progress, camera demo and an open editor', () => {
    const spec = repoSource('tests/a11y/a11y.spec.mjs');
    for (const path of ['analytics/teacher-dashboard.html', 'teacher-dashboard/index.html', 'paper-survey.html',
        'student-progress.html', 'camera-demo.html']) assert.ok(spec.includes("path: '/" + path + "'"), path);
    assert.equal(spec.match(/path: '\/hub\.html'/g).length, 2);
    assert.match(spec, /#edit-scenario-select.*selectOption/);
    assert.match(spec, /#editor-panels.*visible/);
});

test('MV-C-49: iPhone WebKit is opt-in locally and absent in CI', () => {
    const config = repoSource('tests/playwright.config.mjs').replace(/^import .*$/m, '').replace('export default', 'return');
    const run = new Function('defineConfig', 'devices', 'process', config);
    function projects(argv, CI) {
        const devices = new Proxy({}, { get: (_, device) => ({ device }) });
        return run((x) => x, devices, { env: { CI }, argv }).projects.filter((p) => p.name === 'webkit');
    }
    assert.deepEqual(projects([], false), []);
    assert.deepEqual(projects(['--project=webkit'], true), []);
    assert.match(projects(['--project=webkit'], false)[0]?.use.device || '', /^iPhone /);
});
