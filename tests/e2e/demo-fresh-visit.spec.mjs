/**
 * The open demo starts afresh on every new visit, and what a visitor removes
 * stays removed while the visit lasts (the owner's question of 8 Dec 2026:
 * "What happens in the demo if a tester unassigns or deletes a student? Next
 * time someone goes back to the demo, is everything reset?").
 *
 * The demo lives only in the visitor's own browser, under its own storage
 * prefix (js/demo-storage.js), so no other visitor and nothing real is
 * touched. Before this change it was not reset unless the visitor pressed
 * "Exit" or "Restart the demo": a visitor who closed the tab came back to the
 * students they had removed, and every page load put back whatever was
 * missing, so a removed student came back on the next reload while also
 * standing under Removed. Now a tab that enters the demo for the first time
 * empties the open demo's storage first (demo.html), and the sample is seeded
 * once per visit (js/demo-mode.js seedSample).
 */
import { test, expect } from '../fixtures.mjs';

test.beforeEach(async ({ context }) => {
    await context.route(/^https:\/\/(www\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net)\//,
        (r) => r.fulfill({ contentType: 'application/javascript', body: '' }));
});

/** The demo's students, and the removed ones, as its store holds them. */
const students = (page) => page.evaluate(() => {
    const fs = JSON.parse(localStorage.getItem('__fakefs') || '{}');
    return { active: Object.keys(fs.students || {}).sort(), removed: Object.keys(fs.deletedStudents || {}).sort() };
});

async function enterAsTeacher(page) {
    await page.goto('/demo.html');
    await page.locator('a.teacher').click();
    await page.waitForURL(/\/hub\.html$/);
    await expect(page.locator('.mc-class-btn').first()).toBeVisible({ timeout: 20_000 });
}

async function removeStudent(page, email) {
    await page.evaluate(() => {
        const b = [...document.querySelectorAll('.tab-btn')].find((x) => (x.getAttribute('onclick') || '').includes("'students'"));
        window.showTab('students', b);
    });
    await page.locator(`button[data-mcs-act="remove"][data-mcs-email="${email}"]`).click();
    await page.locator('.mv-dialog .mv-btn-danger, .mv-dialog button').filter({ hasText: 'Remove' }).last().click();
    await expect(page.locator(`button[data-mcs-act="remove"][data-mcs-email="${email}"]`)).toHaveCount(0);
}

test('a removed student stays removed on a reload, and a new visit starts afresh', async ({ context }) => {
    test.setTimeout(90_000);
    const page = await context.newPage();
    await enterAsTeacher(page);
    expect((await students(page)).active).toContain('demo-student-l');
    await removeStudent(page, 'studentl@classroom.local');

    await page.reload();
    await expect(page.locator('.mc-class-btn').first()).toBeVisible({ timeout: 20_000 });
    const after = await students(page);
    expect(after.active, 'not put back by the reload').not.toContain('demo-student-l');
    expect(after.removed).toEqual(['demo-student-l']);

    // Back on the demo page during the visit, the visit goes on.
    await enterAsTeacher(page);
    expect((await students(page)).active).not.toContain('demo-student-l');

    // A new tab is a new visit: the sample as it was seeded, the language kept.
    const fresh = await context.newPage();
    await enterAsTeacher(fresh);
    const again = await students(fresh);
    expect(again.active).toContain('demo-student-l');
    expect(again.removed).toEqual([]);
});
