/**
 * A lesson started from a computer whose clock is wrong.
 *
 * The lesson's start is the computer's time, and every phone counts from it with
 * its own clock. A computer three hours behind (a wrong time zone, a flat battery)
 * started a lesson that was over for the whole class: each phone stayed on
 * "Waiting for your teacher…" while the hub said that the lesson was running, and
 * nothing named the reason. startClassSession now compares the computer's time
 * with the site's answer and asks first when they are five minutes apart or more.
 * It never blocks: without an answer the lesson starts as before.
 *
 * Fails against the unmodified tree: 2 of 3 (the third holds in both).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource, repoSource } from './source.mjs';
import { startLesson } from './session-start.mjs';

const MIN = 60 * 1000;
const start = async (siteTime, confirms) => {
    const lesson = startLesson({ priorClass: 'B3', newClass: 'B3', confirms, siteTime });
    await lesson.p;
    return lesson;
};

test('a computer three hours behind, or two days ahead, asks before the lesson starts', async () => {
    const behind = await start(() => Date.now() + 184 * MIN, false);
    assert.equal(behind.confirmsAsked.length, 1);
    assert.match(behind.confirmsAsked[0].msg, /is 3 h 4 min off\./);
    assert.deepEqual(behind.published, [], 'Cancel starts nothing');
    const ahead = await start(() => Date.now() - 48 * 60 * MIN, true);
    assert.match(ahead.confirmsAsked[0].msg, /is 48 h 0 min off\./);
    assert.equal(ahead.published.length, 1, 'Start anyway starts it');
});

test('the question is written in both languages, with the size of the error in each', () => {
    const table = repoSource('ar-app/js/hub-i18n.js');
    for (const key of ['clockTitle', 'clockMsg', 'clockOff']) {
        const at = table.indexOf(`'hub.mc.session.${key}':`);
        assert.ok(at > 0, key);
        const [en, el] = /en: (["'])(.*?)\1,\s*el: '(.*?)' \}/s.exec(table.slice(at, at + 700)).slice(2);
        const holes = (s) => (s.match(/\{\w+\}/g) || []).join();
        assert.equal(holes(en), holes(el), key);
        assert.ok(hubSource().includes(`'hub.mc.session.${key}'`), key);
    }
});

test('a right clock, a small difference and no answer start the lesson with no question', async () => {
    for (const siteTime of [() => Date.now(), () => Date.now() + 3 * MIN, null]) {
        const lesson = await start(siteTime, false);
        assert.deepEqual(lesson.confirmsAsked, []);
        assert.equal(lesson.published.length, 1);
    }
});
