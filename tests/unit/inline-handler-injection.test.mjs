/**
 * No script injection through inline event handlers or unescaped event text.
 *
 * An inline handler such as  onclick="fn('${value}')"  is not made safe by
 * HTML-escaping `value`: the browser decodes the attribute (&#39; becomes ') BEFORE it
 * runs the text as script, so a value holding a quote, or the text &#39;, ends the
 * string and runs whatever follows. A subject list that did that, with a subject id any
 * activated teacher could choose, would put script in other teachers' and the admin's
 * hub. And the Learning Analytics activity feed must not put an event's title into the
 * page unescaped: every field of an event is written by a student device, and the
 * events rule cannot vouch for their content, so an unknown eventType or a string
 * locationIndex would run as script in the teacher's session.
 * Pinned here:
 *   - the feed escapes the title and reads locationIndex as a number;
 *   - the subject list and the team panel take their ids from data attributes, never
 *     from text spliced into a handler;
 *   - the class list's handler escapes & as well as quotes;
 *   - every remaining handler that splices a value into a quoted string is on a
 *     reviewed list of values that cannot carry text (uids, fixed ids, counters). A
 *     new one fails here until it is reviewed.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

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
    const src = read('ar-app/hub.html');
    const at = src.indexOf('function renderSubjectsManager()');
    const body = src.slice(at, src.indexOf('\n        }\n', at));
    assert.doesNotMatch(body, /onclick=/);
    assert.match(body, /data-subject-action="edit" data-subject-id="\$\{esc\(s\.id\)\}"/);
    assert.match(body, /data-subject-action="delete" data-subject-id="\$\{esc\(s\.id\)\}"/);
    assert.match(body, /querySelectorAll\('button\[data-subject-action\]'\)/);
    assert.match(body, /const trackColor = \/\^#\[0-9A-Fa-f\]\{3,8\}\$\/\.test/);
});

test('the class list escapes & too, so &#39; in a class name cannot end the string', () => {
    const src = read('ar-app/hub.html');
    const at = src.indexOf('const safeName = String(cls.name)');
    assert.notEqual(at, -1);
    const end = src.indexOf(".replace(/\"/g, '&quot;');", at);
    assert.notEqual(end, -1, 'the escape chain no longer ends with the &quot; step');
    const chain = src.slice(at, end) + ".replace(/\"/g, '&quot;')";
    const fn = new Function('cls', `${chain}; return safeName;`);
    // The attribute as the browser decodes it, then run as the handler body.
    const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    for (const name of ["x&#39;);globalThis.pwned=1;//", "O'Brien's class", 'back\\slash', 'a "quoted" name']) {
        const handler = decode(`mcSelectClass('${fn({ name })}')`);
        let got = null;
        const ctx = vm.createContext({ mcSelectClass: (v) => { got = v; } });
        vm.runInContext(handler, ctx);
        assert.equal(ctx.pwned, undefined, name);
        assert.equal(got, name, 'the handler receives the name exactly');
    }
});

test('the team panel passes the class id through a data attribute', () => {
    const src = read('ar-app/js/team-manager-ui.js');
    assert.doesNotMatch(src, /\('\$\{classId\}'\)/);
    assert.equal((src.match(/data-class-id="\$\{TeamManagerUI\._esc\(classId\)\}"/g) || []).length, 4);
});

// Every handler left that splices a value into a quoted string, with why the
// value cannot carry text. Keyed by file and the exact spliced expression.
const REVIEWED = {
    'ar-app/hub.html': new Set([
        'safeName',          // escaped for exactly this context (test above)
        'g.gid',             // 'g' + an index
        't.id',              // a tab id from a fixed list, or a teacher's auth uid
        'esc(t.id)',         // a pending teacher's auth uid
    ]),
    'ar-app/app.js': new Set([
        'k',                 // a key of the fixed writing-support panel map
    ]),
    'ar-app/teacher-dashboard/dashboard.js': new Set([
        'alert.id',          // `alert_${Date.now()}`
    ]),
};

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

test('no other inline handler splices a value into a quoted string', () => {
    const found = [];
    for (const file of servedFiles(resolve(repo, 'ar-app'))) {
        const rel = relative(repo, file).split('\\').join('/');
        const src = readFileSync(file, 'utf8');
        for (const m of src.matchAll(/\bon[a-z]+="[^"]*'\$\{([^}]+)\}'/g)) {
            const expr = m[1].trim();
            if (!(REVIEWED[rel] && REVIEWED[rel].has(expr))) found.push(`${rel}: '\${${expr}}'`);
        }
    }
    assert.deepEqual(found, [], 'move the value to a data attribute, or review it and add it above');
});
