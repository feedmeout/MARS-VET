/**
 * The student's text size reaches the progress page.
 *
 * The control on the first screen (100, 125 or 150 %) sizes the app and the AR
 * page. The progress page draws its text in the same units but never read the
 * choice, so a student who needs 150 % got the small text back there.
 *
 *  1. The page's own scripts put the stored choice on the page before its text.
 *  2. The score ring in Standings grows with the text, and its number stays on
 *     one line: at 150 % "66%" broke into three lines and ran out of the ring.
 *
 * Fails against the unmodified tree: 2 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { REPO } from './source.mjs';

const read = (rel) => readFileSync(join(REPO, 'ar-app', rel), 'utf8');

test('1. the progress page applies the stored text size before its text', () => {
    const page = read('student-progress.html');
    const own = [...page.matchAll(/<script src="(js\/pages\/[^"]+)"><\/script>/g)]
        .filter((m) => existsSync(join(REPO, 'ar-app', m[1])) && read(m[1]).includes('marsvet-font-scale'));
    assert.equal(own.length, 1, 'one script reads the choice');
    assert.ok(own[0].index < page.indexOf('<h1'), 'it runs before the page is drawn');
    for (const [stored, shown] of [['1.5', '1.5'], ['1.25', '1.25'], [null, '1']]) {
        const attrs = {};
        vm.runInNewContext(read(own[0][1]), {
            localStorage: { getItem: (k) => (k === 'marsvet-font-scale' ? stored : null) },
            document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } },
        });
        assert.equal(attrs['data-font-scale'], shown);
    }
    assert.match(page, /<link rel="stylesheet" href="app-styles\.css">/, 'the sheet that sizes the text by it');
});

test('2. the score ring grows with the text and keeps its number on one line', () => {
    const css = read('app-styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (sel) => css.match(new RegExp(`(?:^|\\})\\s*\\${sel} \\{([^}]*)\\}`))[1];
    for (const side of ['width', 'height']) {
        assert.match(rule('.lb8-score-ring'), new RegExp(`${side}: calc\\(100px \\* var\\(--font-scale, 1\\)\\);`));
    }
    assert.match(rule('.lb8-ring-label'), /white-space: nowrap;/);
});
