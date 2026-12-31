/**
 * The printed set in a real browser: every side fits its paper, and what comes
 * out of the printer is the pages on the screen.
 *
 * A team gets four sides of A4 for each station, two sheets printed on both
 * sides, and the teacher one sheet. The number is set by the design; the text
 * varies (a decision with four options, five points or two, a teacher's own long
 * story), so the hub measures each side and sets its letters, its picture and its
 * writing room until the text fits (js/pages/hub/controller.js cmFitKit). A side
 * a few millimetres too tall is what turned the old kit's sheets into 23 pages,
 * most of them empty.
 *
 * Checked here, on every built-in scenario, in both languages and both versions:
 *   - four sides a station and the teacher's sheet, nothing past the edge of a side
 *     or a card, no overlap with the line at the foot, letters of a readable size;
 *   - on the second sheet each answer stands on the other side from its question,
 *     and a role's back lies behind its front when the paper is turned over on its
 *     long edge;
 *   - the page makes the very text the tests without a browser read
 *     (tests/unit/print-set.mjs), so what they check holds for the page too;
 * and on some of them: as PDFs, the buttons and the browser's own print command
 * give exactly these pages, on A4, and leave the page as it was; on a screen that
 * makes everything larger, the same sides; with a picture that does not come, no
 * pages and a word about it; a teacher's pictures by web address on the case, and
 * the name of one that does not come before anybody prints.
 *
 * What the sheets say is checked without a browser
 * (tests/unit/print-set-four-sides.test.mjs, tests/unit/prescene-kit-golden.test.mjs).
 * The machine that runs this has fonts of its own, so the letter size asked for is
 * a floor and no more: that of the note about small letters (CM_SMALL).
 */
import { test, expect, settled, prepareContext, installFakeFirebase } from '../fixtures.mjs';
import { printSet, catalogue, textOf } from '../unit/print-set.mjs';

test.use({ fakeFirebase: true });

const LANGS = ['en', 'el'];
const VERSIONS = ['ASYMMETRIC', 'SYMMETRIC'];
/** What the note under the buttons adds when something is not as it should be. */
const TROUBLE = /Small letters/;

/** The print screen, "Printed station kits (no app)". */
async function openPrint(page) {
    await page.goto('/hub.html', { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.generatePrintKit === 'function'
        && document.querySelectorAll('#cards-scenario-select option').length > 1);
    await page.evaluate(() => {
        window.gotoTab('content-library');
        window.clSwitchSubtab('instructional-materials');
        window.switchMaterialsTab('cards-section', null);
    });
}

/** The scenarios the list offers: their ids, "~low" for the Library's lighter entry. */
const offered = (page) => page.evaluate(() => [...document.querySelectorAll('#cards-scenario-select option')].map((o) => {
    try { const s = JSON.parse(o.value); return s.id + (s.printLevel ? '~' + s.printLevel : ''); } catch (e) { return ''; }
}).filter(Boolean));

/** Show a scenario's set: an entry of the list by its id, or a scenario of the test's own. */
async function show(page, scenario, lang = 'en', version = 'ASYMMETRIC') {
    await page.evaluate(async ({ scenario, lang, version }) => {
        const select = document.getElementById('cards-scenario-select');
        if (typeof scenario === 'string') {
            select.value = [...select.options].find((o) => {
                try { const s = JSON.parse(o.value); return s.id + (s.printLevel ? '~' + s.printLevel : '') === scenario; } catch (e) { return false; }
            }).value;
        } else {
            const option = new Option(scenario.name, JSON.stringify(scenario));
            select.appendChild(option);
            select.value = option.value;
        }
        document.getElementById('print-lang-select').value = lang;
        document.getElementById('print-mech-select').value = version;
        await window.generatePrintKit();
    }, { scenario, lang, version });
}

/**
 * What is wrong with the set, in words; empty when every side is right. Measured
 * at the size of the paper: the preview shows the sides smaller, where a thin line
 * takes a whole pixel. `eps` is a hair's breadth on the paper.
 */
const faults = (page) => page.evaluate(() => {
    const out = [];
    const output = document.getElementById('physical-cards-output');
    const zoom = output.style.getPropertyValue('--cm-zoom');
    output.style.setProperty('--cm-zoom', '1');
    const sheets = [...output.querySelectorAll('.cm-sheet')];
    const name = (s) => `station ${s.dataset.station || '-'} ${s.dataset.cm} ${s.dataset.face || ''}`.trim();
    for (const sheet of sheets) {
        const paper = sheet.getBoundingClientRect(), eps = paper.width / 210 * 0.4;
        // A millimetre short of A4, so that rounding never opens an empty page.
        if (Math.abs(paper.height - 296 / 210 * paper.width) > eps || Math.abs(paper.width - 210 * 96 / 25.4) > eps) out.push(`${name(sheet)}: ${paper.width} x ${paper.height} is not A4`);
        const foot = sheet.querySelector('.cm-foot').getBoundingClientRect();
        const boxes = [...sheet.querySelectorAll('.cm-card-in')];
        for (const box of boxes.length ? boxes : [sheet.querySelector('.cm-body')]) {
            const where = `${name(sheet)} ${box.parentElement.dataset.role || ''}`.trim();
            const limit = box.getBoundingClientRect();
            const size = parseFloat(getComputedStyle(box).fontSize);
            if (size < 10) out.push(`${where}: letters of ${size}px`);
            for (const el of box.querySelectorAll('*')) {
                const r = el.getBoundingClientRect();
                if (!r.width || !r.height) continue;
                if (r.bottom > limit.bottom + eps || r.right > limit.right + eps || r.left < limit.left - eps || r.top < limit.top - eps) {
                    out.push(`${where}: "${el.textContent.trim().slice(0, 40)}" (${el.className || el.tagName}) past the edge`);
                    break;
                }
            }
            if (box.getBoundingClientRect().bottom > foot.top + eps) out.push(`${where}: runs into the foot`);
        }
        for (const img of sheet.querySelectorAll('img')) {
            const r = img.getBoundingClientRect();
            if (!img.naturalWidth || !r.width) out.push(`${name(sheet)}: no picture (${img.getAttribute('src')})`);
            else if (Math.abs(r.width / r.height / (img.naturalWidth / img.naturalHeight) - 1) > 0.02) out.push(`${name(sheet)}: its picture is pulled out of shape`);
        }
        // Blocks that follow each other must not lie on each other.
        for (const list of sheet.querySelectorAll('.cm-body, .cm-card-in, .cm-ev-list, .cm-clues, .cm-shared-clues, .cm-report-grid, .cm-tpl')) {
            const kids = [...list.children].filter((k) => k.getBoundingClientRect().height && getComputedStyle(k).position !== 'absolute');
            kids.slice(1).forEach((k, i) => {
                const a = kids[i].getBoundingClientRect(), b = k.getBoundingClientRect();
                const across = Math.min(a.right, b.right) - Math.max(a.left, b.left), down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                if (across > eps && down > eps) out.push(`${name(sheet)}: "${k.textContent.trim().slice(0, 40)}" on top of the block before it`);
            });
        }
    }
    const ids = (root, sel) => [...root.querySelectorAll(sel)].map((e) => e.dataset.clue);
    for (const kind of ['cards', 'evidence']) {
        for (const front of sheets.filter((s) => s.dataset.cm === kind && s.dataset.face === 'front')) {
            const back = sheets.find((s) => s.dataset.cm === kind && s.dataset.face === 'back' && s.dataset.station === front.dataset.station);
            const pairs = kind === 'evidence' ? [[front, back]]
                : [...front.querySelectorAll('.cm-card')].map((c) => [c, back.querySelector(`.cm-card[data-role="${c.dataset.role}"]`)]);
            for (const [f, b] of pairs) {
                const where = `station ${front.dataset.station} ${f.dataset.role || kind}`;
                const [qf, qb, af, ab] = [ids(f, '.cm-clue'), ids(b, '.cm-clue'), ids(f, '.cm-check-clue'), ids(b, '.cm-check-clue')];
                if (qf.join() !== ab.join() || qb.join() !== af.join()) out.push(`${where}: a question and its answer on one side (${qf}|${qb} and ${af}|${ab})`);
                if (kind === 'cards') {
                    const [pf, pb, rf, rb] = [front, back, f, b].map((e) => e.getBoundingClientRect());
                    if (Math.abs((rf.left - pf.left) / pf.width - (pb.right - rb.right) / pb.width) > 0.003 || Math.abs((rf.top - pf.top) / pf.height - (rb.top - pb.top) / pb.height) > 0.003) {
                        out.push(`${where}: its back is not behind its front`);
                    }
                }
            }
        }
    }
    output.style.setProperty('--cm-zoom', zoom);
    return out;
});

/** The words of a set as read by `textOf`, station by station; a front and a back count as one, their words in any order. */
const wordsOf = (sheets) => sheets.reduce((out, s) => {
    const key = `${s.station || ''} ${s.kind}`.trim();
    out[key] = [...(out[key] || []), ...textOf(s.html).split(' ')].sort();
    return out;
}, {});

const sides = (page) => page.locator('#physical-cards-output .cm-sheet').evaluateAll((s) => s.map((x) => x.dataset.cm));
/** The pages of a PDF, and the paper sizes they have, in points. */
const pdfPages = (pdf) => {
    const text = pdf.toString('latin1');
    return { pages: (text.match(/\/Type\s*\/Page(?!s)/g) || []).length, sizes: [...new Set([...text.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)].map((m) => `${Math.round(m[1])}x${Math.round(m[2])}`))] };
};

for (const lang of LANGS) {
    for (const version of VERSIONS) {
        test(`every built-in set fits its paper: ${lang}, ${version === 'SYMMETRIC' ? 'the same for all' : 'per role'}`, async ({ page }, info) => {
            test.skip(info.project.name !== 'chromium', 'the paper is the same on a phone: see the test of the phone');
            test.setTimeout(300_000);
            await openPrint(page);
            const ids = await offered(page);
            expect(ids.length).toBeGreaterThanOrEqual(15);
            const known = new Map(catalogue().map((s) => [s.id, s]));
            const wrong = [];
            let read = 0;
            for (const id of ids) {
                await show(page, id, lang, version);
                const kinds = await sides(page);
                const stations = kinds.filter((k) => k === 'case').length;
                const second = version === 'SYMMETRIC' ? 'evidence' : 'cards';
                expect(kinds, `${id}: four sides a station and the teacher's sheet`)
                    .toEqual([...Array.from({ length: stations }, () => ['case', 'report', second, second]).flat(), 'teacher', 'teacher']);
                wrong.push(...(await faults(page)).map((f) => `${id}: ${f}`));
                await expect(page.locator('#cards-print-note'), `${id}: no built-in text needs small letters`).not.toContainText(TROUBLE);
                if (known.has(id)) {
                    const shown = await page.locator('#physical-cards-output .cm-sheet').evaluateAll((s) => s.map((x) => ({ kind: x.dataset.cm, station: x.dataset.station || '', html: x.outerHTML })));
                    expect(wordsOf(shown), `${id}: the text the tests without a browser read`).toEqual(wordsOf(await printSet(known.get(id), { lang, mechanism: version })));
                    read += 1;
                }
            }
            expect(wrong).toEqual([]);
            expect(read, 'every built-in scenario is on the list').toBe(known.size);
        });
    }
}

test('the buttons and the browser\'s own print command give the same pages, on A4, and leave the screen as it was', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'PDFs come from the desktop browser');
    test.setTimeout(120_000);
    await page.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
    await openPrint(page);
    const look = () => page.evaluate(() => ({ title: document.title, marks: document.querySelectorAll('[class*="cm-print-"], .cm-printing').length, rules: [...document.querySelectorAll('style')].filter((s) => /@page/.test(s.textContent)).length }));
    const before = await look();
    for (const [id, lang, version] of [['hvac-refrigeration-05', 'el', 'ASYMMETRIC'], ['tourism-04', 'en', 'SYMMETRIC']]) {
        await show(page, id, lang, version);
        const all = (await sides(page)).length;
        // Ctrl+P, whatever margins and heading the print window is set to.
        expect(pdfPages(await page.pdf({ preferCSSPageSize: true, displayHeaderFooter: true, margin: { top: '1cm', bottom: '1cm' } })), id).toEqual({ pages: all, sizes: ['595x842'] });
        await page.getByRole('button', { name: 'Print the team sheets' }).click();
        expect(pdfPages(await page.pdf({ preferCSSPageSize: true })), `${id}: the team's sides`).toEqual({ pages: all - 2, sizes: ['595x842'] });
        await page.getByRole('button', { name: 'Print the teacher sheet' }).click();
        expect(pdfPages(await page.pdf({ preferCSSPageSize: true })), `${id}: the teacher's sheet`).toEqual({ pages: 2, sizes: ['595x842'] });
        expect(await page.evaluate(() => window.__printed)).toBeGreaterThan(0);
        // Back on the page: Ctrl+P is the whole set again.
        await page.locator('#cards-section h3, #cards-section label').first().click();
        expect(pdfPages(await page.pdf({ preferCSSPageSize: true })).pages, `${id}: and the whole set again`).toBe(all);
        expect(await look(), 'no mark, no rule for the paper, the page\'s own title').toEqual(before);
    }
    // With the hub on another tab, printing is the browser's business.
    await page.evaluate(() => { window.switchMaterialsTab('qr-section', null); window.dispatchEvent(new Event('beforeprint')); });
    expect(await look()).toEqual(before);
});

test('a slow line: until the new set stands on the screen nobody can print the one before it', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'one browser is enough');
    await page.addInitScript(() => { window.print = () => { window.__printed = document.title; }; });
    await openPrint(page);
    await show(page, 'tourism-01');
    const station = () => page.locator('#physical-cards-output .cm-sheet[data-cm="case"] .cm-title b').first().textContent();
    const height = () => page.locator('#physical-cards-output').evaluate((o) => o.offsetHeight);
    const button = page.getByRole('button', { name: 'Print the team sheets' });
    const [before, tall, note] = [await station(), await height(), page.locator('#cards-print-note')];
    await expect(button).toBeEnabled();

    let go;
    const held = new Promise((done) => { go = done; });
    await page.route('**/ar-scenes/hvac-refrigeration-02_*.js*', async (route) => { await held; await route.continue(); });
    const made = show(page, 'hvac-refrigeration-02');
    await expect(note).toHaveText('Making the pages…');
    await expect(button).toBeDisabled();
    expect(await sides(page), 'Ctrl+P prints what is there: not the set before').toEqual([]);
    expect(await height(), 'and the page does not jump').toBe(tall);
    await button.click({ force: true });
    expect(await page.evaluate(() => window.__printed)).toBeUndefined();

    go();
    await made;
    await expect(note).toContainText('Each team gets 4 sheets of A4');
    expect(await station()).not.toBe(before);
    await button.click();
    expect(await page.evaluate(() => window.__printed)).toContain('MARS-VET · ');
});

test('a teacher\'s own story keeps to four sides, however much is written in it, and says when its letters are small', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'measured once, on a wide screen');
    test.setTimeout(120_000);
    await openPrint(page);
    const long = (n, x) => Array.from({ length: n }, (e, i) => `${x} ${i + 1}: the reading on the panel does not match the reading in the log.`).join(' ');
    const roles = (f) => Object.fromEntries(['navigator', 'narrator', 'recorder', 'critic'].map((r) => [r, f(r)]));
    const story = (id, n) => ({
        id, name: 'A story of my own', week: 2, estimatedDuration: 40, decisionPoints: [{ id: 'd', prompt: long(n, 'Decision'), options: ['Stop the unit', 'Run it on the back-up', 'Call the supplier'] }],
        locations: ['a', 'b'].map((loc) => ({
            id: loc, name: 'Room ' + loc.toUpperCase(),
            content: {
                scenario: long(n, 'Brief'), roleExclusiveInfo: roles(() => long(2 * n, 'Clue')), roleInstructions: roles(() => long(n, 'Job')),
                narrativePerspectives: roles(() => ({ timeframe: '9:30', witness: 'The night guard.', keyDetail: long(1, 'Key detail') })),
                hotspots: Array.from({ length: 5 }, (e, i) => ({ id: loc + i, label: 'Point ' + (i + 1), observationPrompt: long(1, 'Look'), roleVisibility: i % 2 ? ['critic'] : [] })),
                vocabulary: Array.from({ length: 10 }, (e, i) => ({ term: 'word' + i, definition: long(1, 'Meaning') })),
            },
            writingTask: { instruction: long(1, 'Write'), scaffolding: { high: { hints: [long(1, 'Hint')], template: Array.from({ length: 12 * n }, (e, i) => `Line ${i + 1}: ______________________`).join('\n') } } },
        })),
    });
    const short = story('custom-short', 1);
    short.decisionPoints[0].options.push('Use part ' + 'HVAC'.repeat(55));
    await show(page, short);
    expect(await sides(page)).toHaveLength(10);
    expect(await faults(page)).toEqual([]);
    await expect(page.locator('#cards-print-note')).toContainText('Each team gets 4 sheets of A4');
    await expect(page.locator('#cards-print-note')).not.toContainText(TROUBLE);

    const key = story('custom-key', 1);
    key.locations.pop();
    key.decisionPoints[0].options = ['Stop', 'Check', 'Call', 'Run'].map((text) => ({ text, consequence: long(60, text) }));
    await show(page, key);
    expect(await sides(page)).toHaveLength(6);
    expect(await faults(page)).toEqual([expect.stringMatching(/teacher back: letters of/)]);
    await expect(page.locator('#cards-print-note')).toContainText('Small letters (teacher sheet)');

    for (const version of VERSIONS) {
        await show(page, story('custom-long', 5), 'en', version);
        expect(await sides(page)).toHaveLength(10);
        // Small letters are this test's point; nothing may be cut off for them.
        expect((await faults(page)).filter((f) => !/letters of/.test(f))).toEqual([]);
        await expect(page.locator('#cards-print-note')).toContainText('Small letters (station 1, 2): the text is long.');
    }
    expect(pdfPages(await page.pdf({ preferCSSPageSize: true })).pages).toBe(10);
});

test('six numbers on a photo leave the readings and one another clear, even at the edge', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'one browser is enough');
    await openPrint(page);
    const points = [[0, 0], [1, 0.3], [100, 100], [50, 50], [50, 51], [51, 50]];
    await page.evaluate((coords) => {
        const hotspots = coords.map(([x, y], i) => ({ n: i + 1, x, y, label: 'Valve ' + (i + 1) }));
        const image = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"/>');
        window.CustomScenes = { readForLocation: async () => ({ image, hotspots }) };
    }, points);
    await show(page, { id: 'custom-pump', name: 'Pump', week: 1, locations: [{ id: 'a', name: 'Room', customSceneId: 'p' }] });
    expect(await faults(page)).toEqual([]);
    const scene = page.locator('#physical-cards-output .cm-scene');
    await expect(scene.locator('.cm-scene-dot')).toHaveText(['1', '2', '3', '4', '5', '6']);
    await expect(scene.locator('.is-line')).toHaveCount(6);
    expect(await scene.evaluate((s, coords) => {
        const img = s.getBoundingClientRect();
        const dots = [...s.querySelectorAll('.cm-scene-dot')].map(d => d.getBoundingClientRect());
        return dots.every((d, i) => dots.every((other, j) => i === j || Math.hypot(d.left - other.left, d.top - other.top) > d.width)
            && coords.every(([x, y]) => Math.hypot(d.left + d.width / 2 - img.left - x * img.width / 100,
                d.top + d.height / 2 - img.top - y * img.height / 100) > d.width));
    }, points)).toBe(true);
});

test('a picture that does not come: no set, for no team can work without it, and a word about it', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'one browser is enough');
    await openPrint(page);
    await show(page, 'tourism-01');
    const [there] = await page.locator('#physical-cards-output .cm-sheet[data-cm="case"][data-station="2"] .cm-scene img').evaluateAll((i) => i.map((x) => x.src));
    await page.route(there, (route) => route.abort());
    // The page anew, so that no copy of the picture is at hand.
    await page.reload({ waitUntil: 'load' });
    await openPrint(page);
    await show(page, 'tourism-01');
    await expect(page.locator('.mv-dialog-body')).toContainText('The printed set could not load all of its files.');
    await page.locator('.mv-dialog [data-act="ok"]').click();
    expect(await sides(page)).toEqual([]);
    await expect(page.getByRole('button', { name: 'Print the team sheets' })).toBeHidden();
    await expect(page.locator('#cards-scenario-select'), 'the same scenario can be chosen again').toHaveValue('');
    // The connection is back.
    await page.unroute(there);
    await show(page, 'tourism-01');
    expect(await sides(page)).toHaveLength(10);
    expect(await faults(page)).toEqual([]);
});

test('a teacher\'s pictures by web address print on the case, and one that does not come is named before anybody prints', async ({ page }, info) => {
    test.setTimeout(120_000);
    // Another server, that sends pictures and no permission to read them, as most do.
    await page.route('https://pictures.test/**', (route) => {
        const size = /(\d+)x(\d+)/.exec(route.request().url());
        return size ? route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${size[1]}" height="${size[2]}"><rect width="100%" height="100%" fill="#8ab"/></svg>` })
            : route.fulfill({ status: 404, contentType: 'text/html', body: 'No such picture' });
    });
    await openPrint(page);
    await page.evaluate(() => {
        const image = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"/>');
        window.CustomScenes = { readForLocation: async () => ({ image, hotspots: [{ n: 1, x: 40, y: 40, label: 'The valve', observation: 'Is it shut?' }] }) };
    });
    const at = (file, en, type = 'image') => ({ type, url: `https://pictures.test/${file}`, caption: { en, el: '' } });
    const told = Object.fromEntries(['navigator', 'narrator', 'recorder', 'critic'].map((r) => [r, 'The door stood open at nine.']));
    const story = (first, second) => ({
        id: 'custom-web', name: 'Web', week: 2, estimatedDuration: 40, locations: [
            { id: 'a', name: 'Plant room', customSceneId: 'p', content: { scenario: 'The unit stopped at night.', roleExclusiveInfo: told }, arObjects: first },
            { id: 'b', name: 'Office', content: { scenario: 'The log is on the desk.', roleExclusiveInfo: told }, arObjects: second, writingTask: { instruction: 'Write what happened.' } }],
    });
    const printed = (station) => page.locator(`#physical-cards-output .cm-sheet[data-cm="case"][data-station="${station}"] .cm-media img`);
    const note = page.locator('#cards-print-note');

    for (const version of VERSIONS) {
        await show(page, story(
            [at('plate-800x600.svg', 'The rating plate of the compressor, as the night guard photographed it at the start of the shift'), at('gauge-300x900.svg', 'The gauge', 'diagram')],
            [at('one-1600x400.svg', 'One'), at('two-400x400.svg', 'Two'), at('three-500x700.svg', 'Three'), at('four-900x600.svg', 'Four')]), 'en', version);
        expect(await sides(page), version).toHaveLength(9);
        expect(await faults(page), version).toEqual([]);
        await expect(printed(1)).toHaveCount(2);
        await expect(printed(2)).toHaveCount(4);
        await expect(note).toContainText('Each team gets 4 sheets of A4');
        await expect(note).not.toContainText(/missing|Small letters/);
    }
    // A picture alone at its station gets the room that a scene has: over 100 mm of it.
    await show(page, story([], [at('alone-900x600.svg', 'Alone')]));
    expect(await faults(page)).toEqual([]);
    expect(await printed(2).evaluate((img) => parseFloat(img.style.width))).toBeGreaterThan(100);

    // Refused by its server, or over http: the rest of the set is whole, and the note says which one and what to do.
    await show(page, story([at('plate-800x600.svg', 'The plate')], [at('gone.png', 'The <b>old</b> log'), { type: 'image', url: 'http://pictures.test/9x9.png' }]));
    expect(await sides(page)).toHaveLength(9);
    expect(await faults(page)).toEqual([]);
    await expect(printed(1)).toHaveCount(1);
    await expect(printed(2)).toHaveCount(0);
    await expect(note).toContainText('Pictures missing from the sheets: “The <b>old</b> log” (station 2), “http://pictures.test/9x9.png” (station 2). They did not load from their web address. Save each picture and upload it in the Scene Builder');
    await expect(page.getByRole('button', { name: 'Print the team sheets' })).toBeEnabled();
    // The next set has none of them, and the note is its own.
    await show(page, 'tourism-01');
    await expect(note).not.toContainText('missing');
});

test('a screen that makes everything larger (125 %, 150 %) gives the very same sides', async ({ playwright, baseURL }, info) => {
    // Such a screen lays the page out in its own dots, and lines and letters
    // round to whole ones: sides sized with those ran into their foot on paper.
    // Playwright's deviceScaleFactor leaves the layout as it is, so this test
    // starts the browser the way such a screen does.
    test.skip(info.project.name !== 'chromium', 'a wide screen');
    test.setTimeout(120_000);
    const seen = [];
    for (const scale of [1, 1.25, 1.5]) {
        const browser = await playwright.chromium.launch({ args: [`--force-device-scale-factor=${scale}`] });
        try {
            const context = await browser.newContext({ baseURL, viewport: null, deviceScaleFactor: undefined });
            await prepareContext(context);
            await installFakeFirebase(context);
            const page = await context.newPage();
            await openPrint(page);
            expect(await page.evaluate(() => window.devicePixelRatio)).toBe(scale);
            const sides = [];
            for (const [id, lang, version] of [['hvac-refrigeration-03', 'el', 'ASYMMETRIC'], ['tourism-01', 'en', 'SYMMETRIC']]) {
                await show(page, id, lang, version);
                await expect(page.locator('#cards-print-note'), id).not.toContainText(TROUBLE);
                sides.push(...await page.locator('#physical-cards-output .cm-sheet').evaluateAll((s) => s.map((x) => [
                    `${x.dataset.cm} ${x.dataset.station || ''} ${x.dataset.face || ''}`,
                    [...x.querySelectorAll('.cm-body, .cm-card-in')].map((box) => box.style.fontSize).join(' '),
                    [...x.querySelectorAll('.cm-scene')].map((box) => box.style.height).join(' '),
                    [...x.querySelectorAll('.cm-lines')].map((box) => box.children.length).join(' '),
                ].join(' | '))));
            }
            seen.push(sides);
        } finally {
            await browser.close();
        }
    }
    expect(seen[0]).toHaveLength(20);
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
});

test('phone: the same sheets as on a wide screen, and the screen does not slide sideways', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile-chrome', 'a phone\'s screen');
    test.setTimeout(60_000);
    await openPrint(page);
    for (const version of VERSIONS) {
        await show(page, 'tourism-01', 'el', version);
        await settled(page);
        expect(await sides(page)).toHaveLength(10);
        expect(await faults(page)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        const widths = await page.locator('#physical-cards-output .cm-sheet').evaluateAll((s) => s.map((x) => Math.round(x.getBoundingClientRect().width)));
        expect(Math.max(...widths), 'a side is no wider than the screen').toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
        for (const name of ['Print the team sheets', 'Print the teacher sheet']) await expect(page.getByRole('button', { name })).toBeVisible();
    }
});
