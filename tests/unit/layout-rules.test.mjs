// MV-X-14, 15 and 12. Fails against the unmodified tree: 7 of 7.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { fn, hubSource, repoSource } from './source.mjs';

test('the student login reserves the same phone row for language as teacher login', () => {
    const phone = /@media \(max-width: 480px\) \{\s*body \{ padding: 12px; \}\s*\.login-header \{ padding: 66px 20px 24px; \}\s*\}/;
    for (const page of ['student', 'teacher']) assert.ok(phone.test(repoSource('ar-app/' + page + '-login.html')), page);
});

function justified(css, selector, centreLast = false) {
    const block = (sel) => css.split(sel + '{')[1]?.split('}')[0] || '';
    assert.match(block(selector), /text-align:justify/);
    assert.equal(block(selector).includes('text-align-last:center'), centreLast);
    assert.match(block(selector + ':lang(el)'), /hyphens:auto/);
}

test('the waiting room explanation keeps a centred last line', () => {
    justified(repoSource('ar-app/index.html').replace(/\s/g, ''), '#waiting-room-sub', true);
});

test('chapter reports justify the text', () => {
    justified(repoSource('ar-app/student-progress.html').replace(/\s/g, ''), '.chapter-report-text');
});

test('the fallback notice justifies the message beside the retry button', () => {
    const head = {};
    const document = { getElementById() {}, createElement: () => ({}), head: { appendChild(s) { head.css = s.textContent; } } };
    vm.runInNewContext(fn(repoSource('ar-app/js/camera-mode.js'), 'injectStyles') + '\ninjectStyles()', { document, FRAME: { width: 600, height: 400 } });
    justified(head.css, '.cam-notice .cam-msg');
});

test('both recovery paragraphs use the watchdog language even before the page loads', () => {
    const node = tag => ({
        tag, style: {}, children: [], setAttribute(k, v) { this[k] = v; },
        appendChild(el) { this.children.push(el); }, focus() {},
    });
    const document = { readyState: 'loading', body: node('body'), getElementById() {}, createElement: node, addEventListener() {} };
    const window = { addEventListener() {} };
    vm.runInNewContext(repoSource('ar-app/js/boot-watchdog.js'), {
        window, document, navigator: { language: 'el-GR' }, setTimeout() {}, setInterval() {},
    });
    window.MVBootWatchdog._show();
    const panel = document.body.children[0];
    assert.equal(panel.lang, 'el');
    const css = panel.children.find(n => n.tag === 'style').textContent.replace(/\s+/g, ' ');
    justified(css, '#' + panel.id + ' p', true);
    assert.equal(panel.children.find(n => n.tag === 'div').children.filter(n => n.tag === 'p').length, 2);
});

const hub = hubSource();
test('New class opens in My Classes, focuses the name and closes in place', () => {
    const tab = hub.slice(hub.indexOf('id="my-classes"'), hub.indexOf('id="students"'));
    const tag = tab.match(/<[^>]*id="mc-v2-create-class-modal"[^>]*>/)?.[0] || '';
    assert.match(tag, /role="form"/);
    assert.doesNotMatch(tag, /fixed|absolute|aria-modal|data-on-click/);
    const form = { style: {} }, name = { focus() { this.focused = true; } };
    const ctx = {
        document: {
            getElementById: id => ({ 'mc-v2-create-class-modal': form, 'mc-v2-new-name': name })[id],
            getElementsByName: () => [],
        },
        mcV2RenderTrackOptions() {}, mcV2SyncNewClassLocks() {}, mcV2SetCreateClassError() {}, setTimeout: f => f(),
    };
    vm.runInNewContext(fn(hub, 'mcV2OpenCreateClassModal') + '\n' + fn(hub, 'mcV2CloseCreateClassModal'), ctx);
    ctx.mcV2OpenCreateClassModal();
    assert.equal(form.style.display, 'flex');
    assert.equal(name.focused, true);
    ctx.mcV2CloseCreateClassModal();
    assert.equal(form.style.display, 'none');
});

test('the grade row follows its report, preserves feedback and returns a grade or cancellation', async () => {
    const button = { insertAdjacentElement(where, el) { assert.equal(where, 'afterend'); this.row = el; }, focus() {} };
    const document = {
        querySelector: sel => sel.includes('g2') ? button : null,
        createElement(tag) {
            const parts = {};
            return {
                tag, parts, events: {}, setAttribute() {}, remove() { button.row = null; },
                addEventListener(k, cb) { this.events[k] = cb; },
                querySelector(sel) {
                    return parts[sel] ||= { focus() {}, addEventListener(k, cb) { this[k] = cb; } };
                },
            };
        },
    };
    const ctx = { document, window: {}, hubT: (_, fallback) => fallback };
    vm.runInNewContext(fn(hub, 'mcGradeRow'), ctx);
    const kept = () => JSON.stringify(ctx.window._mcGradeDrafts);
    for (const cancel of [false, true]) {
        const answer = ctx.mcGradeRow('Grade', '15/20', { gid: 'g2', report: 'e1', title: '<Team>', okText: 'Save grade',
            note: { label: 'Feedback', value: 'Draft' }, opened: { value: '15/20', note: 'Draft' } });
        const row = button.row;
        assert.equal(row.tag, 'form');
        assert.doesNotMatch(row.innerHTML, /<Team>|position:\s*(fixed|absolute)/);
        assert.equal(row.parts.input.value, '15/20');
        assert.equal(row.parts.textarea.value, 'Draft');
        assert.equal(kept(), '{"e1":{"value":"15/20","note":"Draft","changed":false}}', 'an open form is no unsaved work by itself');
        row.parts.input.value = '17,5';
        row.events.input();
        assert.equal(kept(), '{"e1":{"value":"17,5","note":"Draft","changed":true}}', 'kept apart from the form, for a redraw of the pane');
        if (cancel) row.parts['[data-act="cancel"]'].click();
        else row.events.submit({ preventDefault() {} });
        assert.deepEqual(cancel ? await answer : { ...await answer }, cancel ? null : { value: '17,5', note: 'Draft' });
        assert.equal(button.row, null);
        assert.equal(kept(), '{}', 'a form the teacher closed is not kept');
    }
});
