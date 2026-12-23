/** Text and navigation on a small phone, including a student with completed work. */
import { test, expect } from '../fixtures.mjs';

test.use({ viewport: { width: 320, height: 640 }, fakeFirebase: { user: null } });

async function openChapter(page, lang) {
    await page.addInitScript(() => sessionStorage.setItem('marsvet-demo-mode', '1'));
    await page.goto('/student-progress.html?tab=journey');
    // The demo gives this tab its own storage after the page opens.
    await page.evaluate(l => {
        localStorage.setItem('marsvet_language', l);
        localStorage.setItem('marsvet-responses', JSON.stringify({
            'tourism-01': { 'tourism-01-loc0': 'Please confirm the arrival time for the guest.' }
        }));
    }, lang);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await page.locator('.chapter-reports-toggle').first().press('Enter');
    await expect(page.locator('.chapter-report-text')).toBeVisible();
}

test('a saved English report keeps its language on the Greek Journey page', async ({ page }) => {
    await openChapter(page, 'el');
    await expect(page.locator('.chapter-report-text')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.chapter-report-label')).toHaveText('Σταθμός 1');
});

for (const lang of ['en', 'el']) {
    test(`earned and locked achievements have words for their state in ${lang}`, async ({ page }) => {
        await openChapter(page, lang);
        await page.locator('[data-tab="growth"]').click();
        const earned = page.locator('.achievement.earned');
        const locked = page.locator('.achievement.locked').first();
        await expect(earned).toHaveCount(1);
        expect(await earned.ariaSnapshot()).toContain(lang === 'el' ? 'Το κέρδισες' : 'Earned');
        expect(await locked.ariaSnapshot()).toContain(lang === 'el' ? 'Δεν το έχεις κερδίσει ακόμα' : 'Not yet earned');
    });

    test(`at 200% in ${lang} Back clears the progress title and the figures fit`, async ({ page }) => {
        await openChapter(page, lang);
        await page.locator('[data-tab="growth"]').click();
        await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
        const layout = await page.evaluate(() => {
            const back = document.querySelector('.header-back').getBoundingClientRect();
            const title = document.querySelector('.progress-header h1').getBoundingClientRect();
            return {
                clear: back.bottom <= title.top || back.right <= title.left,
                width: document.documentElement.scrollWidth,
                stats: document.querySelector('#progress-stat-grid').getBoundingClientRect().right
            };
        });
        expect(layout.clear).toBe(true);
        expect(layout.width).toBeLessThanOrEqual(320);
        expect(layout.stats).toBeLessThanOrEqual(320);
    });

    test(`the picture leaves room to review a chapter and its report in ${lang}`, async ({ page }) => {
        await openChapter(page, lang);
        const chapters = page.locator('.journey-card');
        for (const size of [100, 200]) {
            await page.addStyleTag({ content: `html {font-size: ${size}% !important}` });
            expect(await chapters.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        }
    });

    test(`all five progress labels stay legible in ${lang}`, async ({ page }) => {
        await page.addInitScript(l => localStorage.setItem('marsvet_language', l), lang);
        await page.goto('/student-progress.html');
        const labels = page.locator('.tab-label');
        await expect(labels).toHaveCount(5);
        for (const size of [100, 200]) {
            await page.addStyleTag({ content: `html {font-size: ${size}% !important}` });
            expect(await labels.evaluateAll(els => els.filter(el => el.scrollWidth > el.clientWidth + 1)
                .map(el => el.textContent))).toEqual([]);
        }
    });
}
