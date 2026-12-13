/**
 * EN/EL parity for the student app shell (index.html): landing → scenario list
 * → writing → completion. The shell's headings/buttons/notes used to be hardcoded
 * English (inline HTML + JS template literals) that ignored the EN/EL toggle,
 * so a Greek student saw a half-translated core flow.
 *
 * The scanner screen dropped out of that list. Its trigger
 * (#scan-qr-btn) existed in no HTML file, so it could never be opened by
 * anyone; the whole surface was removed along with its i18n keys and a
 * deferred unpkg.com fetch that ran on every student page load. The two checks
 * for it are replaced by an assertion that it is gone, so the spec keeps
 * telling the truth about which screens the shell actually has.
 */
import { test, expect } from '../fixtures.mjs';

// The backend is the in-page fake, with nobody signed in, as on a student's device.
test.use({ fakeFirebase: { user: null } });

const LATIN = /[A-Za-z]/; // any Latin letter = English leaking through

test('student shell chrome follows the EN/EL toggle (no English leaking in EL)', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.LoginI18n);
    await page.evaluate(() => window.LoginI18n.setLanguage('el'));

    // Static chrome across the (hidden) screens — applyLoginLanguage walks the
    // whole document, so all screens localise even before navigation.
    const checks = {
        // onboard.subtitle was intentionally dropped ("drop login subtitle");
        // the role rotation hint is the newest landing-screen chrome instead.
        // The student's own words («Η ομάδα σου», «Ξεκίνα»).
        'p[data-i18n="onboard.role.rotationHint"]': 'αλλάζεις ρόλο',
        'h2[data-i18n="onboard.teamSetup"]': 'Η ομάδα σου',
        '#start-btn': 'Ξεκίνα',
        'h2[data-i18n="scenarios.title"]': 'Διάλεξε',
        '#week-note': 'κλειδωμένα',
        'h2[data-i18n="writing.title"]': 'Εργασία',
        'span[data-i18n="writing.feedbackTitle"]': 'Σχόλια',
        'h2[data-i18n="completion.title"]': 'ολοκληρώθηκε',
        'h3[data-i18n="completion.teamWork"]': 'ομάδας σου',
    };
    for (const [sel, expected] of Object.entries(checks)) {
        await expect(page.locator(sel).first()).toContainText(expected);
    }

    // And the screen that is NOT there. A localisation sweep is exactly
    // where a removed surface quietly comes back.
    await expect(page.locator('#scanner-screen')).toHaveCount(0);
    await expect(page.locator('[data-i18n^="scanner."]')).toHaveCount(0);

    // JS-generated scenario card meta localises too (Week / min / students).
    const meta = await page.evaluate(() => {
        window.app.currentSpecialization = 'hvac-refrigeration';
        try { window.app.loadScenarioList(); } catch (e) { /* offline-safe */ }
        const m = document.querySelector('#scenario-list .scenario-meta');
        const eyebrows = Array.from(
            document.querySelectorAll('#scenario-list .scenario-eyebrow'),
            (el) => el.innerText);
        return { meta: m ? m.innerText : '', eyebrows };
    });
    expect(meta.meta).toContain('λεπτά');
    expect(meta.meta).toContain('μαθητές');
    // The Week 0 training scenario leads the list with its own localised
    // eyebrow (Εκπαίδευση); the numbered weeks keep Εβδομάδα.
    expect(meta.eyebrows[0]).toContain('Εκπαίδευση');
    expect(meta.eyebrows.slice(1).join(' ')).toContain('Εβδομάδα');
    // and no stray English words in the labels
    expect(meta.meta).not.toMatch(/\bmin\b|\bstudents\b/);
    expect(meta.eyebrows.join(' ')).not.toMatch(/\bWeek\b|\bTraining\b/);

    // Toggling back to English restores English chrome.
    await page.evaluate(() => window.LoginI18n.setLanguage('en'));
    await expect(page.locator('h2[data-i18n="writing.title"]').first()).toHaveText('Writing Task');
});
