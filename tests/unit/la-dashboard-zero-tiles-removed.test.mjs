/**
 * The analytics dashboard has no tiles that read zero on every real class.
 *
 * The Storytelling Engagement card of analytics/teacher-dashboard.html does not
 * carry Character Views, Discoveries or Stakes Viewed. They would be counted
 * from `content_interaction` events by `data.contentType`, whose only producer is
 * LA.trackContentInteraction, whose only caller is app.js togglePanel, which
 * nothing in the app calls. Only the dashboard's own demo generator would fill
 * them.
 *
 * Nor does the page carry the Story Refs tile ("manual") or the vocabulary's
 * In Writing tile ("privacy"): nothing in the app ever filled either, so both
 * read "—" for ever, and the second told teachers that the students' text is not
 * stored, beside a tab that shows it.
 *
 * The premise pins below are the condition for bringing the tiles back: if a
 * live producer of content_interaction appears, they fail, and the tiles can
 * return fed by real data. The two premise pins hold either way; they exist so
 * that a live producer appearing is noticed.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const TD = read('ar-app/analytics/teacher-dashboard.html');

const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function appFiles() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (['node_modules', 'vendor'].includes(name)) continue;
            const p = join(dir, name);
            if (statSync(p).isDirectory()) walk(p);
            else if (/\.(html|js)$/.test(name)) out.push(p);
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out;
}

test('premise — nothing calls togglePanel, the only path to content_interaction', () => {
    const callers = appFiles().filter((p) => {
        const src = strip(readSource(p, 'utf8')).replace(/function togglePanel\(/g, '');
        return /\btogglePanel\b/.test(src);
    });
    assert.deepEqual(callers, [],
        'togglePanel has a caller now: content_interaction is live, and the story tiles could return');
});

test('premise — trackContentInteraction has no caller but togglePanel', () => {
    const callers = appFiles().filter((p) => {
        const src = strip(readSource(p, 'utf8'))
            .replace(/trackContentInteraction\(contentType, action, details = \{\}\) \{/g, '');
        return /trackContentInteraction\(/.test(src);
    }).map((p) => p.slice(p.indexOf('ar-app')).replace(/\\/g, '/'));
    assert.deepEqual(callers, ['ar-app/app.js'], 'only app.js togglePanel calls it');
});

test('the three tiles are gone from the markup', () => {
    const markup = strip(TD);
    for (const id of ['stat-char-interactions', 'stat-discovery-moments', 'stat-stakes-views']) {
        assert.ok(!markup.includes(id), `#${id} is still on the page`);
    }
    for (const id of ['stat-story-refs', 'stat-vocab-in-writing']) {
        assert.ok(!markup.includes(id), `#${id}, which nothing fills, is still on the page`);
    }
});

test('and so are their labels, in both languages', () => {
    for (const key of ['td.story.charViews', 'td.story.discoveries', 'td.story.stakesViewed',
                       'td.story.storyRefs', 'td.vocab.inWriting', 'td.label.manual', 'td.label.privacy']) {
        assert.ok(!TD.includes(`'${key}'`), `${key} is still in the dashboard's i18n table`);
        assert.ok(!TD.includes(`data-i18n="${key}"`), `${key} still labels an element`);
    }
});

test('updateStorytellingMetrics no longer feeds them', () => {
    const at = TD.indexOf('function updateStorytellingMetrics(allData) {');
    assert.notEqual(at, -1, 'the storytelling updater moved');
    const body = strip(TD.slice(at, TD.indexOf('function updateLanguageLearningMetrics', at)));
    assert.ok(!/contentType === '(character|discovery|stakes)'/.test(body), 'the dead counters remain');
    assert.ok(!/stat-(char-interactions|discovery-moments|stakes-views)/.test(body),
        'a write to a removed element would throw on every refresh');
    // The arc bars it still draws are untouched.
    assert.match(body, /narrative-bar-\$\{i\}/);
});
