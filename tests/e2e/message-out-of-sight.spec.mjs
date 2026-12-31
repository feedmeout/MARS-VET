/**
 * A message that waits for an answer stands in the page, and the rest of the
 * page does not answer until it is closed (js/ui-dialogs.js). The message after
 * "Add Teams" says "Place students in them from the list below": a teacher who
 * scrolled down to the list, as told, found tick boxes and tabs that did
 * nothing, with the message and its OK out of sight.
 *
 * A tap on the waiting page brings the message back. A tap while it is in
 * sight, and a scroll, leave the page where it is.
 *
 * On the code before the change the first test fails at "the message is back"
 * on both sizes; the second passes there too and guards the other direction.
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ context }) => {
    await context.route(/\/vendor\/firebase\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

/** The demo teacher's class with the message after "Add Teams" open. */
async function addTeams(page) {
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await page.locator('.mc-class-btn', { hasText: 'HVAC' }).click();
    await page.locator('#mc-class-tabs [role="tab"]', { hasText: 'Teams' }).click();
    await page.getByRole('button', { name: '+ Add Teams' }).click();
    const message = page.locator('.mv-dialog', { hasText: 'from the list below' });
    await expect(message.getByRole('button', { name: 'OK' })).toBeFocused();
    await expect(message).toBeInViewport();
    return message;
}

const press = (page, isMobile, x, y) => (isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));

test('a tap on the waiting page brings the message back into sight', async ({ page, isMobile }) => {
    const message = await addTeams(page);
    const box = page.locator('#mc-student-roster-container .mcsr-tick').first();
    await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect(message).not.toBeInViewport();

    const at = await box.boundingBox();
    await press(page, isMobile, at.x + at.width / 2, at.y + at.height / 2);
    await expect(message, 'the message is back').toBeInViewport();
    await expect(message.getByRole('button', { name: 'OK' })).toBeFocused();
    await expect(box).not.toBeChecked();

    await message.getByRole('button', { name: 'OK' }).click();
    await expect(message).toHaveCount(0);
    await box.check();
    await expect(box).toBeChecked();
});

test('a tap beside a message in sight, and a scroll, leave the page where it is', async ({ page, isMobile }) => {
    const message = await addTeams(page);
    const card = await message.boundingBox();
    const before = await page.evaluate(() => window.scrollY);
    await press(page, isMobile, card.x + card.width / 2, card.y + card.height + 60);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const down = await page.evaluate(() => window.scrollY);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.scrollY)).toBe(down);
    await expect(message).toHaveCount(1);
});

// Enter in the class-name field asked its question and answered it with Cancel in
// the same press: the browser gives the end of a press to the button that has the
// focus by then. Fails on the code before the change at "the question stays".
test('the press of Enter that opens a question does not answer it', async ({ page }) => {
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await page.evaluate(() => {
        const field = document.createElement('input');
        field.id = 'asks-on-enter';
        field.addEventListener('keydown', async (e) => {
            if (e.key === 'Enter') window.answer = await window.mvConfirm('Sure?', { danger: true });
        });
        document.querySelector('main, .tab-content.active').prepend(field);
    });
    await page.focus('#asks-on-enter');
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');   // the key held a moment too long
    const question = page.locator('.mv-dialog', { hasText: 'Sure?' });
    await expect(question, 'the question stays').toBeVisible();
    await page.keyboard.up('Enter');
    expect(await page.evaluate(() => window.answer)).toBeUndefined();
    // A press of its own answers.
    await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(question).toHaveCount(0);
    expect(await page.evaluate(() => window.answer)).toBe(false);
});
