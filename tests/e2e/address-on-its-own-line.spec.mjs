/**
 * An e-mail address in running text stands on a line of its own. Running text is justified, and a line cannot
 * break inside an address: where one did not fit, the words before it were pulled apart, on a phone over the
 * whole line.
 *
 * The confirm-your-e-mail notes of the two sign-in pages (js/pages/teacher-login/login.js,
 * js/login-i18n.js) and the hub's question before a student who has joined a team is moved or taken out of it
 * (js/hub-i18n.js, hub.roster.moveConfirm and hub.roster.unassignConfirm). An address wider than a narrow phone
 * breaks inside and is not cut off at the edge of the card, on the student's welcome line either.
 *
 * Fails against the unmodified tree: 3 of 3.
 */
import { test, expect, installFakeFirebase, settled } from '../fixtures.mjs';

// Short enough for one line of the note on a 390 px phone in any letters.
const ADDRESSES = ['eleni@school.example', 'm.nikolaou@school.example'];
const LONG = 'konstantinospapadopoulos1985@school.example';

/** The element's lines as they are drawn: the words of each, and the widest gap between two of them, in em. */
const drawn = (locator) => locator.evaluate((el) => {
    const em = parseFloat(getComputedStyle(el).fontSize);
    const words = [];
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        for (const m of n.textContent.matchAll(/\S+/g)) {
            const r = document.createRange();
            r.setStart(n, m.index);
            r.setEnd(n, m.index + m[0].length);
            for (const b of r.getClientRects()) if (b.width > 0.5) words.push({ word: m[0], top: b.top, left: b.left, right: b.right });
        }
    }
    const lines = [];
    for (const w of words.sort((a, b) => a.top - b.top || a.left - b.left)) {
        const line = lines.find((l) => Math.abs(l[0].top - w.top) < 4);
        if (line) line.push(w); else lines.push([w]);
    }
    return lines.map((l) => ({
        text: l.sort((a, b) => a.left - b.left).map((w) => w.word).join(' '),
        gap: Math.max(0, ...l.slice(1).map((w, i) => (w.left - l[i].right) / em)),
    }));
});

function expectOwnLine(lines, address, at) {
    const i = lines.findIndex((l) => l.text.includes(address));
    expect(i, `${at}: the address is shown whole, on one line: ${JSON.stringify(lines)}`).toBeGreaterThanOrEqual(0);
    expect(lines[i].text, `${at}: nothing else on its line`).toBe(address);
    if (i > 0) expect(lines[i - 1].gap, `${at}: "${lines[i - 1].text}" is not pulled apart`).toBeLessThan(1);
}

for (const [who, url, note, others] of [
    ['teacher', '/teacher-login.html', '#verify-text', []],
    ['student', '/student-login.html', '#verify-email-text', ['#welcome-name']],
]) {
    test(`the ${who}'s sign-in page names the address to confirm on a line of its own`, async ({ page, context }) => {
        await installFakeFirebase(context, {
            user: { uid: who, email: LONG, emailVerified: false, providerData: [{ providerId: 'password' }] },
        });
        await page.setViewportSize({ width: 320, height: 700 });
        await page.goto(url);
        for (const part of [note, ...others]) {
            await expect(page.locator(part)).toContainText(LONG);
            const over = await page.locator(part).evaluate((el) => el.scrollWidth - el.clientWidth);
            expect(over, `${part}: a long address stays inside the card`).toBeLessThanOrEqual(1);
        }
        for (const width of [390, 1280]) {
            await page.setViewportSize({ width, height: 800 });
            for (const lang of ['el', 'en']) {
                await page.locator(`[data-lang="${lang}"]:visible`).first().click();
                for (const address of ADDRESSES) {
                    await page.evaluate((a) => { auth.currentUser.email = a; renderVerifyNote(); }, address);
                    await expect(page.locator(note)).toContainText(lang === 'el' ? 'Στείλαμε σύνδεσμο στο' : 'We sent a link to');
                    expectOwnLine(await drawn(page.locator(note)), address, `${lang}, ${width} px`);
                }
            }
        }
    });
}

test('the hub names a student on a line of its own before it takes them out of a team or moves them', async ({ page, context }) => {
    // Not on the fake: firebase-config.js is what puts the demo's own backend (js/demo-mode.js) in place.
    await context.route(/\/vendor\/firebase\//, (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await page.locator('.mc-class-btn').filter({ hasText: /HVAC/ }).first().click();
    await page.evaluate(() => window.mcV2ShowTab('teams'));
    const team = (student) => page.locator(`.mcsr-row[data-account="${student}"] select`);
    const question = page.locator('.mv-dialog-body');
    const answer = async (act) => {
        await page.locator(`.mv-dialog [data-act="${act}"]`).click();
        await expect(question).toHaveCount(0);
    };
    const asks = async (student, from, option, lang) => {
        await page.locator(`.mv-lang-opt[data-lang="${lang}"]:visible`).first().click();
        await settled(page);
        await team(student).selectOption(option);
        await expect(question).toContainText(from);
        expectOwnLine(await drawn(question), student, lang);
    };
    await asks('studentk@classroom.local', 'Team Odyssey', { index: 0 }, 'el');
    await answer('cancel');
    await asks('studentk@classroom.local', 'Team Odyssey', { index: 0 }, 'en');
    await answer('ok');
    // Team Odyssey has a free place now.
    await asks('studentd@classroom.local', 'Team Phoenix', { label: 'Team Odyssey' }, 'en');
    await answer('cancel');
    await asks('studentd@classroom.local', 'Team Phoenix', { label: 'Team Odyssey' }, 'el');
});
