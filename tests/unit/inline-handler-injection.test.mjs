/**
 * No script injection through inline event handlers or unescaped event text.
 *
 * A handler such as  onclick="fn('${value}')"  was not made safe by HTML-escaping
 * `value`: the browser decodes the attribute (&#39; becomes ') BEFORE it runs the text
 * as script, so a value holding a quote, or the text &#39;, ended the string and ran
 * whatever followed. The pages now hold no on…= attribute at all (the
 * Content-Security-Policy refuses them); a data-on-<event> attribute names a handler
 * in a registry by its exact text (js/event-actions.js) and is never run, so a value
 * spliced into one would only fail to find its handler. Values reach handlers through
 * data attributes instead, HTML-escaped, and are read back as text. A subject list that did that, with a subject id any
 * activated teacher could choose, would put script in other teachers' and the admin's
 * hub. And the Learning Analytics activity feed must not put an event's title into the
 * page unescaped: every field of an event is written by a student device, and the
 * events rule cannot vouch for their content, so an unknown eventType or a string
 * locationIndex would run as script in the teacher's session.
 * Pinned here:
 *   - the feed escapes the title and reads locationIndex as a number;
 *   - the subject list and the team panel take their ids from data attributes, never
 *     from text spliced into a handler;
 *   - the class list passes the class name through an escaped data attribute;
 *   - no handler attribute, of either kind, splices a value into its text.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource, loadMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

test('the activity feed escapes the title and reads locationIndex as a number', () => {
    const src = read('ar-app/analytics/teacher-dashboard.html');
    const at = src.indexOf("feed.innerHTML = recentEvents.map(e => {");
    assert.notEqual(at, -1, 'the activity feed moved: re-point this test');
    const body = src.slice(at, src.indexOf("}).join('');", at));
    assert.match(body, /<div class="activity-title">\$\{escapeHtml\(title\)\}<\/div>/);
    assert.match(body, /let title = String\(e\.eventType \|\| ''\)\.replace/);
    assert.match(body, /const locNum = Number\(e\.data && e\.data\.locationIndex\);/);
    assert.doesNotMatch(body, /e\.data\.locationIndex \|\| 0/);
    // Nothing else from the event reaches the HTML unescaped.
    for (const m of body.matchAll(/\$\{([^}]+)\}/g)) {
        const expr = m[1].trim();
        const ok = /^(escapeHtml\(|tdT\(|icon$|emoji$|time$|\(Number\.isInteger\(locNum\))/.test(expr);
        assert.ok(ok, `unescaped interpolation in the activity feed: \${${expr}}`);
    }
});

test('the subject list wires Edit and Delete by data attribute, never by an inline handler', () => {
    const src = hubSource();
    const at = src.indexOf('function renderSubjectsManager()');
    const body = src.slice(at, src.indexOf('\n        }\n', at));
    assert.doesNotMatch(body, /(?:\bon|data-on-)[a-z]+=/);
    assert.match(body, /data-subject-action="edit" data-subject-id="\$\{esc\(s\.id\)\}"/);
    assert.match(body, /data-subject-action="delete" data-subject-id="\$\{esc\(s\.id\)\}"/);
    assert.match(body, /querySelectorAll\('button\[data-subject-action\]'\)/);
    assert.match(body, /const trackColor = \/\^#\[0-9A-Fa-f\]\{3,8\}\$\/\.test/);
});

test('the class list passes the name through an escaped data attribute, so &#39; in a class name cannot end a string', () => {
    const src = hubSource();
    assert.equal(src.indexOf('const safeName = String(cls.name)'), -1, 'the old handler-string escape chain is gone');
    const tag = 'data-class-name="${mcV2Escape(cls.name)}" data-on-click="mcSelectClass(this.dataset.className)"';
    assert.ok(src.includes(tag), 'the class button carries the name as data, and its handler reads it back');
    const esc = src.match(/function mcV2Escape\(s\) \{[\s\S]*?\n {8}\}/);
    assert.ok(esc, 'mcV2Escape moved');
    const mcV2Escape = new Function('MV', `${esc[0]}; return mcV2Escape;`)(loadMV());
    // The attribute as the browser decodes it into dataset.className.
    const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    for (const name of ["x&#39;);globalThis.pwned=1;//", "O'Brien's class", 'back\\slash', 'a "quoted" name', '<b>bold</b> & co']) {
        const attr = mcV2Escape(name);
        assert.doesNotMatch(attr, /"/, 'the value cannot end the attribute');
        assert.equal(decode(attr), name, 'the handler receives the name exactly');
    }
});

test('the team panel passes the class id through a data attribute', () => {
    const src = read('ar-app/js/team-manager-ui.js');
    assert.doesNotMatch(src, /\('\$\{classId\}'\)/);
    assert.equal((src.match(/data-class-id="\$\{TeamManagerUI\._esc\(classId\)\}"/g) || []).length, 4);
});

function servedFiles(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (name === 'vendor' || name.startsWith('.')) continue;
        if (statSync(p).isDirectory()) out.push(...servedFiles(p));
        else if (/\.(html|js)$/.test(name)) out.push(p);
    }
    return out;
}

test('no handler attribute splices a value into its text', () => {
    // A data-on-<event> value is the key of its handler, so it must be the
    // same text every time: a value in it would also be a value in code if the
    // scheme ever changed. Values go in data attributes.
    const found = [];
    for (const file of servedFiles(resolve(repo, 'ar-app'))) {
        const rel = relative(repo, file).split('\\').join('/');
        const src = readFileSync(file, 'utf8');
        for (const m of src.matchAll(/(?:\bon|data-on-)[a-z]+=\\?"([^"]*)\$\{([^}]+)\}/g)) {
            found.push(`${rel}: \${${m[2].trim()}}`);
        }
    }
    assert.deepEqual(found, [], 'move the value to a data attribute and read it from this.dataset');
});
