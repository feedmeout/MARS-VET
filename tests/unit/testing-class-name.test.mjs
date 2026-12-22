/**
 * The testing class. Its stored name, 'Default Class', is the key its lesson
 * and its ready team find each other by, so it stays the same in every
 * language; on screen it goes by a name in the teacher's own, and it cannot be
 * renamed. A teacher who has no other class yet is told how to make the first
 * one, once their own list has been read. tests/e2e/sandbox-class.spec.mjs
 * looks at the pages themselves.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadFn, repoSource } from './source.mjs';

const HUB = repoSource('ar-app/js/pages/hub/controller.js');
const SANDBOX = { name: 'Default Class', week: 1, isDefault: true };
const EL = { 'hub.mc.cls.sandboxName': 'Δοκιμαστική τάξη' };

function hub(classes, { lang = 'el', read = true } = {}) {
    const ctx = { window: { __mcOwnListRead: read }, getClasses: () => classes, hubT: (key, en) => (lang === 'el' && EL[key]) || en,
        mcIsVerificationClass: (c) => c.name === 'verification' };
    for (const name of ['mcClassRecord', 'mcIsSandboxClass', 'mcShownClassName', 'mcNoOwnClassYet', 'mcV2EmptyStateHTML']) ctx[name] = loadFn(HUB, name, ctx);
    return ctx;
}

test('the testing class goes by a name in the teacher’s language, every other class by its own', () => {
    const mine = [SANDBOX, { name: 'Β1 Ψύξη', week: 2 }];
    assert.equal(hub(mine).mcShownClassName('Default Class'), 'Δοκιμαστική τάξη');
    assert.equal(hub(mine, { lang: 'en' }).mcShownClassName('Default Class'), 'Default Class');
    assert.equal(hub(mine).mcShownClassName('Β1 Ψύξη'), 'Β1 Ψύξη');
    // A teacher's real class that carries the same words is not the testing class.
    assert.equal(hub([{ name: 'Default Class', week: 3 }]).mcShownClassName('Default Class'), 'Default Class');
});

test('a teacher without a class is told how to make the first one, once their list has been read', () => {
    const first = /Create your first class[\s\S]*Press <strong>\+ New class<\/strong>/;
    assert.match(hub([SANDBOX]).mcV2EmptyStateHTML(), first);
    assert.match(hub([SANDBOX, { name: 'verification' }]).mcV2EmptyStateHTML(), first);
    // Not read yet: on a new device the teacher's classes may still be on their way.
    assert.match(hub([SANDBOX], { read: false }).mcV2EmptyStateHTML(), /No class selected/);
    assert.match(hub([SANDBOX, { name: 'Β1 Ψύξη' }]).mcV2EmptyStateHTML(), /No class selected/);
});

test('the hub says so after it has read the teacher’s own list, and only then', () => {
    const boot = repoSource('ar-app/js/pages/hub/boot.js');
    // Marked before the page's own script is asked, which may not have loaded yet.
    const [read, marked, said] = ["db.collection('teacherClasses').doc(user.uid).get()", 'window.__mcOwnListRead = true;', 'mcOwnListRead();'].map((s) => boot.indexOf(s));
    assert.ok(read > 0 && marked > read && said > marked, 'read, marked, said');
    const drawn = [], ctx = { window: {}, mcNoOwnClassYet: () => ctx.empty, mcRenderDetailHeader: () => drawn.push('title'), mcV2ApplyMode: () => drawn.push('pane') };
    ctx.empty = false; loadFn(HUB, 'mcOwnListRead', ctx)();
    assert.deepEqual([...drawn], [], 'a teacher with classes keeps the screen as it is');
    ctx.empty = true; loadFn(HUB, 'mcOwnListRead', ctx)();
    assert.deepEqual([...drawn], ['title', 'pane']);
});

test('the live dashboard calls the testing class by the same name', () => {
    const dash = repoSource('ar-app/teacher-dashboard/dashboard.js'), words = repoSource('ar-app/teacher-dashboard/dashboard-i18n.js'), queue = repoSource('ar-app/teacher-dashboard/attention-queue.js');
    assert.match(dash, /_shownClassName\(name\) \{/);
    assert.match(words, /'dash\.class\.sandbox':\s*\{ en: 'Default Class',\s*el: 'Δοκιμαστική τάξη' \}/);
    assert.match(queue, /name === 'Default Class' \? L\(\{ en: 'Default Class', el: 'Δοκιμαστική τάξη' \}\)/);
    assert.match(repoSource('ar-app/js/hub-i18n.js'), /'hub\.mc\.cls\.sandboxName':\s*\{ en: 'Default Class',\s*el: 'Δοκιμαστική τάξη' \}/);
});

test('the language in use is the light side of the switch on the dark header of both sign-in pages', () => {
    for (const page of ['ar-app/teacher-login.html', 'ar-app/student-login.html']) assert.match(repoSource(page), /class="mv-lang-switch mv-lang-switch--dark"/, page);
});
