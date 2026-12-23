/**
 * Next opens the other station in this document. Changing story opens a
 * new document. Both stations must be ready even if the phone goes offline.
 */
import { test, expect } from '../fixtures.mjs';

test.use({ serviceWorkers: 'block' });

for (const [id, subject] of [
    ['hvac-refrigeration-01', 'hvac'], ['tourism-x1', 'tourism'], ['week0-ministry-01', 'hvac'],
]) {
    test(`the scene downloads only the catalogue and station pair for ${id}`, async ({ page }) => {
        const files = [];
        page.on('request', r => files.push(new URL(r.url()).pathname));
        await page.goto('/scene-viewer.html?scenario=' + id + '&role=navigator', { waitUntil: 'domcontentloaded' });
        const stations = await page.evaluate(key => [0, 1].map(i => window.AR_SCENES[key][i].locationId), id);
        expect(stations).toHaveLength(2);
        expect(files.filter(path => path.startsWith('/js/ar-scenes/')).sort())
            .toEqual(stations.map(loc => '/js/ar-scenes/' + id + '_' + loc + '.js').sort());
        expect(files.filter(path => /^\/scenarios-(hvac|tourism)\.js$/.test(path)))
            .toEqual(['/scenarios-' + subject + '.js']);
        await expect(page.locator('.arov-hotspot').first()).toBeVisible({ timeout: 12000 });
    });
}
