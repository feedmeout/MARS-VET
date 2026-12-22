/**
 * Small pieces of the teacher side that spoke English on a Greek page.
 *
 * Whole screens are checked in a browser (tests/e2e/hub-language-switch.spec.mjs);
 * here are the ones a screen shows only when something goes wrong, or prints.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hubSource, loadFn, loadUmd, MV_CORE } from './source.mjs';

const HUB = hubSource();
const { HubI18n } = loadUmd([MV_CORE, 'ar-app/js/hub-i18n.js'], {
    document: { readyState: 'loading', addEventListener() {} },
});
const say = (lang) => (key, fallback) => {
    assert.equal(HubI18n.map[key]?.en, fallback, key + ': the table and the page say the same English');
    return HubI18n.map[key][lang];
};

test('why a save failed is said in the teacher’s language', () => {
    const text = loadFn(HUB, 'hubErrorText', { hubT: say('el') });
    for (const code of ['permission-denied', 'unauthenticated', 'unavailable', 'deadline-exceeded']) {
        const error = Object.assign(new Error('Missing or insufficient permissions.'), { code });
        assert.match(text(error), /^[α-ωά-ώ][^A-Za-z]+\.$/, code);
        assert.equal(text({ ...error, code: 'firestore/' + code }), text(error), 'with the service’s prefix too');
    }
    assert.equal(text(new Error('The picture is too large.')), 'The picture is too large.', 'any other error as it came');
    assert.equal(text('no message'), 'no message');
    assert.equal(text(undefined), '');
});

test('the editor of a ready story lists its stations in Greek, unless their English was changed', () => {
    const editTranslations = new WeakMap();
    const name = loadFn(HUB, 'editStationName', {
        editTranslations, hubT: say('el'), hubText: (v) => v?.el || v?.en || '', getText: (v) => v?.en || '',
    });
    const loc = { name: { en: 'Front desk', el: 'Υποδοχή' } };
    editTranslations.set(loc, { name: { en: 'Front desk' } });
    assert.equal(name(loc, 0), 'Υποδοχή');
    loc.name.en = 'Back office';
    assert.equal(name(loc, 0), 'Back office', 'the Greek still names the old place');
    assert.equal(name({ name: { en: 'Back office', el: 'Υποδοχή', elStale: true } }, 0), 'Back office', 'and after the story was saved');
    assert.equal(name({}, 2), 'Σταθμός 3', 'a station with no name goes by its number');
});

test('a student who cannot join a team: the roster says which reason it was', () => {
    const { TeamManager } = loadUmd('ar-app/js/team-manager.js', {
        document: { readyState: 'loading', addEventListener() {} },
        localStorage: { getItem: () => null, setItem() {} },
    });
    const teams = [
        { code: 'AAA', classId: 'k', name: 'Alpha', roster: ['one@school.gr'] },
        { code: 'BBB', classId: 'k', name: 'Beta', roster: [] },
    ];
    const add = (code) => {
        const { success, reason, team } = TeamManager.addToRoster.call(
            { getStoredData: () => ({ teams }), setStoredData() {}, syncRosterEntryToFirebase() {} }, code, 'one@school.gr');
        return { success, reason, team };
    };
    assert.deepEqual(add('BBB'), { success: false, reason: 'onTeam', team: 'Alpha' });
    assert.deepEqual(add('AAA'), { success: false, reason: 'onTeam', team: 'Alpha' });
    assert.deepEqual(add('CCC'), { success: false, reason: 'gone', team: undefined });
});

test('station cards name a story in the language asked for', () => {
    const { StationCards } = loadUmd('ar-app/js/station-cards.js', { document: undefined });
    const story = { name: { en: 'The cold room', el: 'Ο ψυκτικός θάλαμος' } };
    assert.equal(StationCards.scenarioName(story, 'el'), 'Ο ψυκτικός θάλαμος');
    assert.equal(StationCards.scenarioName(story, 'en'), 'The cold room');
    assert.equal(StationCards.scenarioName(story), 'The cold room', 'the camera demo asks for none');
    assert.equal(StationCards.scenarioName({ name: { en: 'Only English' } }, 'el'), 'Only English');
});
