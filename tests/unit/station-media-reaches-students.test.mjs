// Every kind of media a teacher can add to a station reaches the students' Station Info panel. The Story Creator offered "Diagram" and "Document" while the
// panel drew only images and videos, and it invited a file name, which the panel drops: what the teacher had added was never seen by anyone.
// Fails against the unmodified tree: 5 of 5.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource, loadFn, loadUmd, MV_CORE, repoSource } from './source.mjs';

const HUB = hubSource();
const VIEWER = repoSource('ar-app/js/pages/scene-viewer/controller.js');
const { MV } = loadUmd([MV_CORE]);
const { HubI18n } = loadUmd([MV_CORE, 'ar-app/js/hub-i18n.js'], { document: { readyState: 'loading', addEventListener() {} } });

/** The kinds each "media type" menu offers: scene 1 and 2 in the page, and the row "+ Add Media" builds. */
const menus = () => [...HUB.matchAll(/<select class="media-type"[^>]*>([\s\S]*?)<\/select>/g)]
    .map(([, options]) => [...options.matchAll(/<option value="(\w+)"/g)].map((m) => m[1]));

/** The page's own word for a key, from its two tables. */
const word = (key, lang) => [...VIEWER.matchAll(new RegExp(`\\b${key}: '([^']*)'`, 'g'))].map((m) => m[1])[lang === 'el' ? 1 : 0];

/** What the panel shows a student for these entries. */
function panel(arObjects, lang = 'en') {
    const content = { innerHTML: '' };
    loadFn(VIEWER, 'populateInfoPanel', {
        document: { getElementById: () => content }, MV, currentLang: lang, currentLocation: 0, t: (key) => word(key, lang),
        locations: [{}], currentScenario: { locations: [{ arObjects }] }
    })();
    return content.innerHTML;
}

test('every kind the menus offer is shown to the students, with its caption', () => {
    assert.equal(menus().length, 3);
    for (const kinds of menus()) {
        assert.deepEqual(kinds, menus()[0], 'the menus differ from each other');
        for (const type of kinds) {
            const html = panel([{ type, url: 'https://example.org/a', caption: { en: 'The <plan>' } }]);
            assert.match(html, /(src|href)="https:\/\/example\.org\/a"/, type + ' never reaches a student');
            assert.match(html, /The &lt;plan&gt;/, type);
        }
    }
});

test('a diagram is drawn like a picture, a document opens from a link of its own', () => {
    assert.match(panel([{ type: 'diagram', url: 'https://example.org/a.png' }]), /<img src="https:\/\/example\.org\/a\.png"/);
    const doc = panel([{ type: 'document', url: 'https://example.org/a.pdf', caption: { en: 'Notes' } }]);
    assert.match(doc, /<a href="https:\/\/example\.org\/a\.pdf" target="_blank" rel="noopener noreferrer"/);
    assert.match(doc, /micon-file-text/);
    assert.match(panel([{ type: 'video', url: 'https://example.org/v' }]), /micon-play/);
});

// A picture without a caption had no text for a screen reader here, and an
// English one on the station page in Greek.
// Fails against the unmodified tree: 1 of 1.
test('a picture without a caption is announced, in the page\'s language', () => {
    const picture = [{ type: 'image', url: 'https://example.org/a.png' }];
    assert.match(panel(picture), / alt="Scenario image"/);
    assert.match(panel(picture, 'el'), / alt="Εικόνα του σεναρίου"/);
    const { LoginI18n } = loadUmd([MV_CORE, 'ar-app/js/login-i18n.js'], { document: { readyState: 'loading', addEventListener() {} } });
    assert.deepEqual({ ...LoginI18n.map['app.arImageAltFallback'] }, { en: 'Scenario image', el: 'Εικόνα του σεναρίου' });
});

test('the rule that warns the teacher is the one the students\' page follows', () => {
    const unseen = loadFn(HUB, 'unseenMedia', { STATION_MEDIA: menus()[0] });
    for (const type of menus()[0]) {
        for (const url of ['photo.jpg', 'javascript:alert(1)', 'data:text/html,x', 'ftp://example.org/a', '//example.org/a', 'https://example.org/a b']) {
            assert.equal(!unseen([{ type, url }]), panel([{ type, url }]) !== '', type + ' ' + url);
        }
        assert.equal(unseen([{ type, url: '  ' }, { type }]), undefined, 'an empty row is not a mistake');
    }
    // The browser refuses a picture over http (firebase.json, img-src), though the panel would draw it.
    assert.match(repoSource('firebase.json'), /img-src 'self' data: blob: https:;/);
    for (const type of ['image', 'diagram']) assert.ok(unseen([{ type, url: 'http://example.org/a.png' }]), type);
    for (const type of ['video', 'document']) assert.equal(unseen([{ type, url: 'http://example.org/a' }]), undefined, type);
    assert.equal(unseen([{ type: 'text_annotation', url: 'x' }]), undefined);
    assert.equal(unseen(undefined), undefined);
});

test('the address fields ask for a web address, in both languages', () => {
    for (const key of ['hub.ce.ph.mediaUrl', 'hub.ce.row.ph.mediaUrl']) {
        assert.ok(HUB.includes(`data-i18n-placeholder="${key}"`), key);
        for (const lang of ['en', 'el']) {
            assert.match(HubI18n.map[key][lang], /https:\/\//, key);
            assert.doesNotMatch(HubI18n.map[key][lang], /filename|αρχείου/, key);
        }
    }
    for (const lang of ['en', 'el']) assert.ok(HubI18n.map['hub.ce.err.mediaAddress'][lang].includes('{url}'), lang);
});

test('the editor\'s texts name a tab, for its tabs carry names and no numbers', () => {
    for (const [key, text] of Object.entries(HubI18n.map)) {
        if (!key.startsWith('hub.ce.')) continue;
        assert.doesNotMatch(text.en, /\bStep \d/, key);
        assert.doesNotMatch(text.el, /Βήμα \d/, key);
    }
    for (const [key, tab] of [['hub.ce.i.scenes', 'characters'], ['hub.ce.pub.needScene', 'scenes'], ['hub.ce.pub.needBlank', 'challenges'],
        ['hub.ce.s2.assignHint', 'scenes'], ['hub.ce.row.assignHint', 'scenes'], ['hub.ce.row.addLocFirst', 'scenes']]) {
        assert.ok(HubI18n.map[key].en.includes(`“${HubI18n.map['hub.ce.step.' + tab].en}”`), key);
        assert.ok(HubI18n.map[key].el.includes(`«${HubI18n.map['hub.ce.step.' + tab].el}»`), key);
    }
});
