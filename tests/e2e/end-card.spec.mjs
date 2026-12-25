/**
 * The card at the end of a story shows every role of the team, whole.
 *
 * The roles stood in four fixed columns. In Greek, on a phone up to 390 px
 * wide, the fourth card of a full team ran off the end card, which hides
 * what sticks out, so the Critic was cut off; in English it happened at
 * 320 px. A team of two or three had its cards to the left.
 *
 * On a computer the four cards share one row, and the Greek Recorder's name
 * broke in the middle of the word ("Καταγραφέ / ας"): every name is on one
 * line. (Fails with the cards' 8 px of side padding, passes with 3 px.)
 */
import { test, expect } from '../fixtures.mjs';

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

for (const [lang, last] of [['el', 'Κριτικός'], ['en', 'Critic']]) {
    test(`the end card keeps each role card inside it and in the middle (${lang})`, async ({ page }) => {
        await page.addInitScript((l) => localStorage.setItem('marsvet_language', l), lang);
        await page.goto('/index.html');
        await page.waitForFunction(() => !!(window.app && window.MarsStates));
        for (const width of [320, 360, 390, 1280]) {
            await page.setViewportSize({ width, height: 800 });
            for (const size of [1, 2, 3, 4]) {
                const card = await page.evaluate((roles) => {
                    window.app.showScreen('completion-screen');
                    document.getElementById('test-end-card')?.remove();
                    const host = document.createElement('div');
                    host.id = 'test-end-card';
                    document.querySelector('#completion-screen .completion-content').prepend(host);
                    window.MarsStates.showCompletionScreen(host, { title: 'T', locations: '2', minutes: '3', vocab: '1',
                        roles: roles.map((role, i) => ({ role, studentLabel: 'S00' + (i + 1) })), route: ['A', 'B'] });
                    const edge = host.querySelector('.ms-completion').getBoundingClientRect();
                    const rows = new Map();
                    for (const li of host.querySelectorAll('.ms-completion-roles li')) {
                        const r = li.getBoundingClientRect(), y = Math.round(r.top);
                        const row = rows.get(y) || { left: Infinity, right: -Infinity };
                        rows.set(y, { left: Math.min(row.left, r.left), right: Math.max(row.right, r.right) });
                    }
                    return { rows: [...rows.values()].map((r) => ({ left: r.left - edge.left, right: edge.right - r.right })),
                        names: [...host.querySelectorAll('.role-name')].map((n) => n.textContent),
                        broken: [...host.querySelectorAll('.role-name')].filter((n) => {
                            const text = document.createRange();
                            text.selectNodeContents(n);
                            return new Set([...text.getClientRects()].map((r) => Math.round(r.top))).size > 1;
                        }).map((n) => n.textContent) };
                }, ROLES.slice(0, size));
                const at = `${size} role card(s) at ${width} px`;
                expect(card.names, at).toHaveLength(size);
                expect(card.broken, `${at}: each name on one line`).toEqual([]);
                if (size === 4) expect(card.names[3]).toBe(last);
                for (const row of card.rows) {
                    expect(Math.min(row.left, row.right), `${at}: inside the card`).toBeGreaterThanOrEqual(20);
                    expect(Math.abs(row.left - row.right), `${at}: in the middle`).toBeLessThanOrEqual(2);
                }
            }
        }
    });
}
