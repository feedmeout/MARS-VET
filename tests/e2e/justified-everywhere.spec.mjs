/**
 * Running text is justified on every screen, the student's and the
 * teacher's, in both languages.
 *
 * Every screen of the open demo is covered at 390 px, in English, in Greek
 * and in research mode, the Help tab's two notes included (unit pin: tests/unit/justified-everywhere.test.mjs). The specs
 * below walk the screens a student and a teacher meet most and find any
 * block of running text that is not justified: two lines or more, eight
 * words or more, with a sentence's punctuation. Headings, buttons, labels,
 * names, counters and form lines are not running text; a sentence set
 * centred under an icon keeps its centred look, justified with its last
 * line centred.
 *
 * English words stay whole on every one of these screens: Greek may break at
 * syllables, and an English text inside a Greek block must not inherit that.
 *
 * The Help tab's role table is checked too: each role's icon and name on
 * one line, as the Critic's is (on a phone the
 * Navigator's, the Narrator's and the Recorder's icons must not stand over their
 * names).
 */
import { test, expect, settled } from '../fixtures.mjs';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.beforeEach(async ({ context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

/** Every visible block of running text on the page that is not justified. */
function ragged() {
    const skip = 'h1,h2,h3,h4,h5,h6,button,[role="button"],[role="tab"],th,summary,pre,code,svg,input,textarea,select,option,nav,label,.tpl-line';
    const isBlock = (el) => {
        const d = getComputedStyle(el).display;
        return !(d.startsWith('inline') || d === 'contents');
    };
    const shown = (el) => {
        for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
            const c = getComputedStyle(a);
            if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity === 0) return false;
        }
        const r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2;
    };
    const blocks = new Map();
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (!n.textContent.trim()) continue;
        let b = n.parentElement;
        while (b && b !== document.body && !isBlock(b)) b = b.parentElement;
        if (!b || b === document.body) continue;
        if (!blocks.has(b)) blocks.set(b, []);
        blocks.get(b).push(n);
    }
    const out = [];
    for (const [b, nodes] of blocks) {
        if (b.closest(skip) || !shown(b)) continue;
        const own = nodes.map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
        if (own.split(' ').length < 8 || !/[.!?;:…·]/.test(own)) continue;
        const tops = new Set();
        for (const n of nodes) {
            const r = document.createRange();
            r.selectNodeContents(n);
            for (const rc of r.getClientRects()) if (rc.width > 1) tops.add(Math.round(rc.top / 3));
        }
        if (tops.size < 2) continue;
        const cs = getComputedStyle(b);
        if (cs.textAlign === 'justify') continue;
        out.push(`${b.tagName.toLowerCase()}${b.id ? '#' + b.id : ''}${typeof b.className === 'string' && b.className ? '.' + b.className.trim().split(/\s+/).join('.') : ''} [${cs.textAlign}] ${own.slice(0, 60)}`);
    }
    return out;
}

/** Every text marked as English whose words the browser may break at syllables. */
function splittable() {
    const out = new Set();
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        const el = n.parentElement;
        const marked = el && el.closest('[lang]');
        if (!marked || !/^en/.test(marked.lang) || !/[a-z]{4}/i.test(n.textContent)) continue;
        if (getComputedStyle(el).hyphens === 'auto') out.add(`${el.tagName.toLowerCase()}.${el.className}: ${n.textContent.trim().slice(0, 40)}`);
    }
    return [...out];
}

async function allJustified(page, where) {
    await settled(page);
    expect(await page.evaluate(ragged), `${where}: running text left ragged`).toEqual([]);
    expect(await page.evaluate(splittable), `${where}: English words that may be split`).toEqual([]);
}

for (const lang of ['el', 'en']) {
    test(`the student's station page, writing page and AR view (${lang})`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.goto('/demo.html');
        if (lang === 'el') await page.locator('button[data-lang="el"]').click();
        await page.locator('a.student').click();
        await page.waitForURL(/\/index\.html/);
        await expect(page.locator('#role-select')).toBeVisible({ timeout: 20_000 });
        await allJustified(page, 'role choice');
        await page.selectOption('#role-select', 'narrator');
        await page.click('#start-btn');
        await page.locator('#scenario-list .scenario-card[data-scenario-id="week0-ministry-01"]').click();
        await expect(page.locator('#ar-screen')).toHaveClass(/active/);
        await allJustified(page, 'training station');
        await page.click('#writing-task-btn');
        await expect(page.locator('#writing-screen')).toHaveClass(/active/);
        for (const b of await page.locator('.ws-toggle').all()) await b.click({ timeout: 3000 }).catch(() => {});
        await allJustified(page, 'writing page with its supports');
        await page.locator('#writing-screen .back-btn').click();
        await page.locator('#scene-doorway .bv3-door').first().click();
        await page.waitForURL(/scene-viewer\.html/);
        await expect(page.locator('#fd-empty')).toBeVisible({ timeout: 20_000 });
        await allJustified(page, 'AR view');
        await page.click('#more-btn');
        await page.locator('#more-menu button').first().click();
        await allJustified(page, 'Station Info');
    });

    test(`every tab of the teacher hub, research mode included (${lang})`, async ({ page }) => {
        test.setTimeout(180_000);
        await page.goto('/demo.html');
        if (lang === 'el') await page.locator('button[data-lang="el"]').click();
        await page.locator('a.teacher').click();
        await page.waitForURL(/\/hub\.html$/);
        await expect(page.locator('.mc-class-btn').first()).toBeVisible({ timeout: 20_000 });
        await page.evaluate(() => document.body.classList.add('mv-research-mode'));
        const tab = (name) => page.evaluate((n) => {
            const b = [...document.querySelectorAll('.tab-btn')].find((x) => (x.getAttribute('data-on-click') || '').includes(`'${n}'`));
            window.showTab(n, b);
        }, name);
        for (const cls of [/Tourism|Τουρισμ/, /HVAC/]) {
            await page.locator('.mc-class-btn').filter({ hasText: cls }).first().click();
            for (const t of ['teams', 'session', 'grading', 'settings']) {
                await page.evaluate((x) => window.mcV2ShowTab(x), t);
                await allJustified(page, `class ${cls} ${t}`);
            }
        }
        await tab('students');
        await allJustified(page, 'Students');
        await tab('content-library');
        for (const t of ['subjects-manager', 'content-editor', 'scene-builder', 'instructional-materials']) {
            await page.evaluate((x) => window.clSwitchSubtab(x, document.querySelector(`[data-cl-tab="${x}"]`)), t);
            await allJustified(page, `Library ${t}`);
        }
        await page.evaluate(() => window.clSwitchSubtab('content-editor', document.querySelector('[data-cl-tab="content-editor"]')));
        for (let s = 2; s <= 6; s++) {
            await page.evaluate((x) => window.goToStep(x), s);
            await allJustified(page, `scenario editor step ${s}`);
        }
        await tab('analytics-hub');
        await allJustified(page, 'Analytics');
        await page.evaluate(() => window.ahSwitchSubtab('leaderboard', document.querySelector('[data-ah-tab="leaderboard"]')));
        await allJustified(page, 'Leaderboard');
        await page.evaluate(() => window.ahSwitchSubtab('data', document.querySelector('[data-ah-tab="data"]')));
        await allJustified(page, 'Data collection');
        await tab('help');
        await allJustified(page, 'Help');
        const notes = page.locator('.help-note');
        await expect(notes).toHaveCount(2);   // one per study type
        for (const note of await notes.all()) await expect(note).toHaveCSS('text-align', 'justify');
    });
}

test('the Help tab\'s role table puts each role\'s icon and name on one line', async ({ page }) => {
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await expect(page.locator('.mc-class-btn').first()).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() => {
        const b = [...document.querySelectorAll('.tab-btn')].find((x) => (x.getAttribute('data-on-click') || '').includes("'help'"));
        window.showTab('help', b);
    });
    const cells = await page.locator('table.help-roles td:first-child').evaluateAll((tds) => tds.map((td) => {
        const icon = td.querySelector('.micon').getBoundingClientRect();
        const name = td.querySelector('[data-i18n^="hub.role."]').getBoundingClientRect();
        return { icon: Math.round(icon.top + icon.height / 2), name: Math.round(name.top + name.height / 2), right: Math.round(name.left - icon.right) };
    }));
    expect(cells).toHaveLength(4);
    for (const c of cells) {
        expect(Math.abs(c.icon - c.name), 'icon and name on one line').toBeLessThanOrEqual(4);
        expect(c.right, 'the name follows the icon').toBeGreaterThanOrEqual(0);
    }
    for (const td of await page.locator('table.help-roles td + td').all()) await expect(td).toHaveCSS('text-align', 'justify');
    // On a phone the duties stand under the name, as wide as the table: beside it
    // they had 200 px, and their justified words stood up to 6 em apart.
    const duties = await page.locator('table.help-roles').evaluate((table) => [...table.querySelectorAll('td + td')].map((td) => ({
        under: td.getBoundingClientRect().top >= td.previousElementSibling.getBoundingClientRect().bottom - 1,
        wide: td.getBoundingClientRect().width > table.getBoundingClientRect().width - 2,
    })));
    expect(duties).toEqual(Array(4).fill({ under: true, wide: true }));
});

test('on a phone each answer of the grading key stands under its label, as wide as the row', async ({ page }) => {
    await page.goto('/demo.html');
    await page.locator('button[data-lang="el"]').click();
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await page.locator('.mc-class-btn').filter({ hasText: /HVAC/ }).first().click();
    await page.evaluate(() => window.mcV2ShowTab('grading'));
    await expect(page.locator('.mc-key-wrote').first()).toBeVisible({ timeout: 20_000 });
    // Beside its label an answer had 110 to 180 px, and its justified words
    // stood up to 4 em apart.
    const seen = await page.locator('.mc-key-pairs').evaluateAll((all) => all.flatMap((pairs) => [...pairs.querySelectorAll('.mc-key-wrote, .mc-key-expected')].map((v) => ({
        under: v.getBoundingClientRect().top >= v.previousElementSibling.getBoundingClientRect().bottom - 1,
        wide: v.getBoundingClientRect().width > pairs.getBoundingClientRect().width - 2,
    }))));
    expect(seen.length).toBeGreaterThan(4);
    expect(seen.filter((x) => !x.under || !x.wide)).toEqual([]);
});
