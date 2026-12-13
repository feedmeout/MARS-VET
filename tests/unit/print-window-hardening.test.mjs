/*
 * The hub's print windows are written into with document.write, so
 * 'noopener' cannot be passed to window.open (it would return null). The
 * link back to the hub is cut with `opener = null` instead, and the text of
 * the QR sheet is escaped before it is written.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const HUB = readSource(resolve(here, '..', '..', 'ar-app', 'hub.html'), 'utf8');

test('every print window cuts its opener link right after the pop-up check', () => {
    const sites = HUB.split('\n').map((l, i) => [l, i]).filter(([l]) => /=\s*window\.open\('', '_blank'\)/.test(l));
    assert.equal(sites.length, 2);
    const lines = HUB.split('\n');
    for (const [, i] of sites) {
        const tail = lines.slice(i + 1, i + 18).join('\n');
        assert.match(tail, /printWindow\.opener = null;/);
        assert.ok(tail.indexOf('if (!printWindow)') < tail.indexOf('printWindow.opener = null;'));
    }
});

test('the QR print sheet escapes the text it copies from the page', () => {
    for (const name of ['header', 'name', 'url']) {
        assert.ok(HUB.includes('${mcV2Escape(' + name + ')}'), name + ' is escaped');
        assert.ok(!HUB.includes('qr-print-card') || !new RegExp('(location-label|location-name|qr-url)">\\$\\{' + name + '\\}<').test(HUB),
            name + ' is not written raw');
    }
});
