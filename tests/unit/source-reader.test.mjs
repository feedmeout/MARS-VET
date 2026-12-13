/**
 * The tests' one source reader (unit/source.mjs) reads what the old reads
 * did, and finds functions by syntax, not by indentation.
 *
 * Hundreds of unit tests read app.js or hub.html themselves and cut a
 * function out with a brace counter of their own. The next changes move
 * shared helpers into ar-app/js/shared/ and split app.js into files under
 * ar-app/js/app/; each of those copies would have to learn the new layout.
 * source.mjs is the one place that knows it:
 *
 *   - appSource() is app.js byte for byte today, and is built from the
 *     script tags of index.html, so a split changes index.html, not the
 *     tests (case 1);
 *   - hubSource() is readSource('ar-app/hub.html'): the page with its
 *     ar-app/js/pages/ code inline, as the CSP move left it (case 2);
 *   - fn() and method() parse the source with acorn, so a brace inside a
 *     string, a comment or a regular expression does not end a function
 *     early, and a method is found in a class or an object literal alike,
 *     whatever its indentation (cases 3 to 5);
 *   - loadFn() and loadMethod() compile what they find with the scope the
 *     test gives (case 6), and loadUmd() runs a classic script in a context
 *     of its own and hands back its window (case 7).
 *
 * Fails against the unmodified tree: every case (7 of 7), as source.mjs did
 * not exist.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    REPO, appFiles, appSource, hubSource, repoSource, readSource,
    fn, method, fnBody, methodBody, loadFn, loadMethod, loadUmd,
} from './source.mjs';

test('case 1: appSource() is app.js as on disk, from index.html\'s script tags', () => {
    assert.deepEqual(appFiles(), [resolve(REPO, 'ar-app', 'app.js')]);
    assert.equal(appSource(), readFileSync(resolve(REPO, 'ar-app', 'app.js'), 'utf8'));
    assert.equal(repoSource('ar-app/app.js'), appSource());
    assert.match(appSource(), /class MARSVETApp\b/);
});

test('case 2: hubSource() is the hub with its pages code inline', () => {
    assert.equal(hubSource(), readSource(resolve(REPO, 'ar-app', 'hub.html')));
    assert.equal(repoSource('ar-app/hub.html'), hubSource());
    assert.doesNotMatch(hubSource(), /<script[^>]*src="js\/pages\/hub\/controller\.js"/);
    assert.equal(repoSource('firestore.rules'), readFileSync(resolve(REPO, 'firestore.rules'), 'utf8'));
});

const SAMPLE = [
    'function plain(a) {',
    '    const re = /[{]+/g;      // a brace in a regex: }',
    '    const s = "}" + \'{\' + `${a}}`;',
    '    /* } */',
    '    return s.replace(re, "");',
    '}',
    'const arrow = (x) => {',
    '    return x * 2;',
    '};',
    'window.assigned = function (y) { return y + 1; };',
    'class Thing {',
    '    static async make() { return new Thing(); }',
    '    get size() { return 3; }',
    '    _esc(s) { return String(s).replace(/[<]/g, "&lt;"); }',
    '}',
    'const Other = {',
    '        _esc(s) { return "other:" + s; },',
    '        held: function (n) { return n; },',
    '};',
].join('\n');

test('case 3: fn() returns the whole function, braces in strings, comments and regexes included', () => {
    const plain = fn(SAMPLE, 'plain');
    assert.ok(plain.startsWith('function plain(a) {'));
    assert.ok(plain.endsWith('return s.replace(re, "");\n}'));
    assert.equal(fn(SAMPLE, 'arrow'), 'const arrow = (x) => {\n    return x * 2;\n}');
    assert.equal(fn(SAMPLE, 'assigned'), 'window.assigned = function (y) { return y + 1; }');
    assert.equal(fn(SAMPLE, 'window.assigned'), fn(SAMPLE, 'assigned'));
    assert.equal(fnBody(SAMPLE, 'arrow'), '{\n    return x * 2;\n}');
    assert.throws(() => fn(SAMPLE, 'missing'), /no function named "missing"/);
    assert.throws(() => fn(SAMPLE, 'make'), /there is a method of that name/);
});

test('case 4: method() finds class and object members, the first in source order unless told where', () => {
    assert.equal(method(SAMPLE, 'make'), 'static async make() { return new Thing(); }');
    assert.equal(method(SAMPLE, 'size'), 'get size() { return 3; }');
    assert.match(method(SAMPLE, '_esc'), /&lt;/);
    assert.equal(method(SAMPLE, '_esc', { in: 'Other' }), '_esc(s) { return "other:" + s; }');
    assert.equal(method(SAMPLE, 'held'), 'held: function (n) { return n; }');
    assert.equal(methodBody(SAMPLE, 'size'), '{ return 3; }');
});

test('case 5: it reads an HTML page\'s inline scripts and the text an earlier call returned', () => {
    const page = '<!DOCTYPE html>\n<p>{ not code }</p>\n<script>\nfunction inPage() { return 1; }\n</script>\n'
        + '<script type="application/json">{"x": 1}</script>\n<script src="x.js"></script>\n';
    assert.equal(fn(page, 'inPage'), 'function inPage() { return 1; }');
    const lifted = method(SAMPLE, '_esc');
    assert.equal(method(lifted, '_esc'), lifted);
    const nested = fn('function outer() {\n    const esc = (s) => "<" + s;\n    return esc;\n}', 'esc');
    assert.equal(nested, 'const esc = (s) => "<" + s');
    // The real files: the hub's controller and app.js parse whole.
    assert.match(method(appSource(), '_escapeHtml'), /^_escapeHtml\(s\) \{/);
    assert.match(fn(hubSource(), 'mcV2Escape'), /^function mcV2Escape\(s\) \{/);
});

test('case 6: loadFn() and loadMethod() compile what they find, with the scope given', () => {
    assert.equal(loadFn(SAMPLE, 'plain')('{a}'), '}a}}');
    assert.equal(loadFn(SAMPLE, 'arrow')(21), 42);
    assert.equal(loadFn('function f() { return base + 1; }', 'f', { base: 41 })(), 42);
    assert.equal(loadMethod(SAMPLE, '_esc')('<b>'), '&lt;b>');
    assert.equal(loadMethod(SAMPLE, 'held')(7), 7);
    assert.equal(loadMethod(SAMPLE, 'size').call({}), 3);
    const self = { n: 2 };
    assert.equal(loadMethod('class A { twice() { return this.n * 2; } }', 'twice').call(self), 4);
});

test('case 7: loadUmd() runs a classic script in its own context and returns its window', () => {
    const win = loadUmd('ar-app/js/team-size.js');
    assert.equal(typeof win.TeamSize, 'object');
    assert.equal(win.window, win);
    const withModule = loadUmd('ar-app/js/team-size.js', { module: { exports: {} } });
    assert.equal(withModule.module.exports, withModule.TeamSize);
});
