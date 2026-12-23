/**
 * A blocked pop-up does not make the QR sheet's Print button die silently.
 *
 *     const printWindow = window.open('', '_blank');
 *     printWindow.document.write(`...`);          // TypeError when blocked
 *
 * window.open returns NULL when a pop-up blocker stops it: it does not throw and it does
 * not return a dud object. The next line must not dereference that null, or the teacher
 * presses Print, nothing happens, and the only trace is a TypeError in a console they
 * will never open. A control that appears to do nothing must say why, so the guard does
 * not merely return: it tells the teacher, in both languages, what to change.
 *
 * One window is left: the QR sheet's. The station set prints from the page itself, so no
 * pop-up blocker stands between its buttons and the printer
 * (tests/unit/print-kit-split-runs.test.mjs). The cases are structural assertions over the
 * guard's placement plus a behavioural check of the null semantics.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();

// Every `x = window.open(...)` in the hub, with the ten lines that follow —
// the window in which a deref would happen.
function openSites(src) {
    const lines = src.split('\n');
    const sites = [];
    lines.forEach((line, i) => {
        const m = line.match(/(?:const|let|var)\s+(\w+)\s*=\s*window\.open\(/);
        if (!m) return;
        sites.push({ line: i + 1, name: m[1], after: lines.slice(i + 1, i + 12).join('\n') });
    });
    return sites;
}

test('window.open returns null when blocked — it does not throw', () => {
    // The premise, demonstrated. A try/catch around the open would not have
    // helped; only a null check does.
    const blockedOpen = () => null;
    const w = blockedOpen();
    assert.equal(w, null);
    assert.throws(() => w.document.write('x'), TypeError,
        'and dereferencing it is the crash the teacher never saw');
});

test('the print window is null-guarded', () => {
    const sites = openSites(HUB);
    assert.equal(sites.length, 1, `the QR sheet's, and no other: ${sites.map((s) => s.line)}`);
    for (const site of sites) {
        assert.match(site.after, new RegExp(`if \\(!${site.name}\\)`),
            `window.open at hub.html:${site.line} is dereferenced without a null check`);
    }
});

test('the guard returns before any dereference', () => {
    // A guard that logs but falls through would still hit the TypeError.
    const sites = openSites(HUB);
    for (const site of sites) {
        const guardAt = site.after.search(/if \(!\w+\)/);
        const derefAt = site.after.search(new RegExp(`${site.name}\\.`));
        if (derefAt === -1) continue;          // nothing dereferenced nearby
        assert.ok(guardAt !== -1 && guardAt < derefAt,
            `the guard at hub.html:${site.line} must precede the first use`);
    }
});

test('a blocked pop-up TELLS the teacher rather than failing silently', () => {
    // The half that matters in a classroom: silence reads as a broken button.
    const count = (HUB.match(/hub\.print\.popupBlocked/g) || []).length;
    assert.equal(count, 1, 'the print path must surface the message');
    assert.match(HUB, /mvAlert\(hubT\('hub\.print\.popupBlocked'/,
        'it must be shown, not only logged');
});

test('the message exists in both languages', () => {
    const i18n = read('ar-app/js/hub-i18n.js');
    const entry = i18n.slice(i18n.indexOf("'hub.print.popupBlocked'"),
                             i18n.indexOf("'hub.print.popupBlocked'") + 500);
    assert.ok(entry.length > 50, 'the key must be defined');
    assert.match(entry, /en:/, 'English missing');
    assert.match(entry, /el:/, 'Greek missing — the hub is used by Greek teachers');
});

test('the message says what to DO, not just what failed', () => {
    // "Print failed" leaves a teacher stuck mid-lesson; the fix is one
    // browser setting and they need to be told which.
    const i18n = read('ar-app/js/hub-i18n.js');
    const entry = i18n.slice(i18n.indexOf("'hub.print.popupBlocked'"),
                             i18n.indexOf("'hub.print.popupBlocked'") + 500);
    assert.match(entry, /pop-ups/i, 'it must name pop-ups as the thing to allow');
    assert.match(entry, /again/i, 'and say to retry');
});

test('fire-and-forget window.open calls are left alone', () => {
    // Not every window.open needs a guard — a call that ignores its return
    // value cannot crash, and adding checks there would be noise. There were
    // two bare calls when the fix landed; the scenario editor's "Preview" opener
    // was later REMOVED with its dead feature (nothing ever read the
    // preview param or sessionStorage copy it passed), so the dashboard
    // opener is the one that remains.
    const bare = HUB.split('\n').filter(l =>
        /window\.open\(/.test(l) && !/(?:const|let|var)\s+\w+\s*=\s*window\.open\(/.test(l));
    // The dashboard opener opens the live dashboard in the hub's own tab (the
    // dashboard links back to the class), so no bare window.open call is left.
    // One that comes back still needs no null check.
    assert.match(HUB, /function mcV2OpenLiveDashboard\(\) \{[\s\S]{0,900}window\.location\.href = 'teacher-dashboard\/index\.html';/,
        'the dashboard opener navigates the tab and so needs no guard');
    for (const line of bare) {
        assert.ok(!/if \(!/.test(line), 'they need no null check');
    }
    assert.ok(!HUB.includes('previewScenario'),
        'the removed Preview opener must not quietly return');
});
