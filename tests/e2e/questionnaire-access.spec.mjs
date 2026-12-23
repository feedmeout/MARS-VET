/** A paper class uses a shared device. Only feedback may change, never the questions or values. */
import { test, expect } from '../fixtures.mjs';

test.use({ fakeFirebase: { user: null }, viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });

async function openForm(page, wave = 1) {
    await page.addInitScript(() => {
        localStorage.setItem('marsvet_language', 'en');
        localStorage.setItem('marsvet-classes-owner-uid', 'test-teacher');
    });
    await page.goto('/research-questionnaire.html?t=' + wave);
    await page.fill('#class-name', 'Test');
    await page.fill('#student-name', '42');
}

test('the assigned wave, language switch and all seven choices fit a phone at double text size', async ({ page }) => {
    await openForm(page, 2);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    for (const lang of ['el', 'en']) {
        await page.locator('.mv-lang-opt[data-lang="' + lang + '"]').press('Enter');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
        const wave = page.locator('#timepoint');
        await expect(wave).toBeDisabled();
        await expect(wave).toHaveValue('T2');
        const wording = await wave.locator(':checked').textContent();
        await expect(page.getByText(wording, { exact: true }).filter({ visible: true })).toBeVisible();
        const scale = page.locator('.scale').filter({ has: page.locator('input[value="7"]') }).first();
        expect(await scale.evaluate(row => row.scrollWidth <= row.clientWidth)).toBe(true);
    }
});

for (const queued of [true, false]) {
    test(`focus reads the ${queued ? 'queued' : 'recorded'} outcome before Next student`, async ({ page }) => {
        await openForm(page, 2);
        if (queued) await page.evaluate(() => {
            window.MARSVET_ensureKioskAuth = () => Promise.reject(new Error('offline'));
        });
        for (const option of await page.locator('fieldset.item input[value="3"]').all()) await option.check();
        await page.locator('#submit-btn').press('Enter');
        const message = page.locator(queued ? '#done-msg-queued' : '#done-msg-sent');
        await expect(message).toBeVisible();
        await expect(message).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.locator('#done-next-btn')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('#student-name')).toHaveValue('');
        await expect(page.locator('#setup-card h2')).toBeFocused();
        await expect(page.locator('input:checked')).toHaveCount(0);
    });
}

test('answer errors identify the field, explain its range and clear as it is corrected', async ({ page }) => {
    await openForm(page);
    const age = page.locator('#f-age');
    await age.fill('9');
    await page.locator('#submit-btn').press('Enter');
    await expect(age).toBeFocused();
    await expect(age).toBeInViewport();
    await expect(age).toHaveAttribute('aria-invalid', 'true');
    await expect(age).toHaveAccessibleDescription(/10.+99/);
    await expect(page.locator('[data-code="age"]')).toContainText(/10.+99/);
    await age.fill('16');
    await expect(age).not.toHaveAttribute('aria-invalid', 'true');
    const row = page.locator('fieldset.item').first();
    await expect(row).toContainText('Choose an answer');
    await page.locator('[data-lang="el"]').click();
    await expect(age).toHaveValue('16');
    await expect(row).toContainText('Διάλεξε απάντηση');
    await expect(page.locator('#status')).not.toContainText('answers');
    const option = row.locator('input').first();
    await expect(option).toHaveAccessibleDescription(/Διάλεξε απάντηση/);
    await option.press('Space');
    await expect(row).not.toHaveClass(/missing/);
    await expect(option).toBeChecked();
    await expect(option).not.toHaveAttribute('aria-invalid', 'true');
});
