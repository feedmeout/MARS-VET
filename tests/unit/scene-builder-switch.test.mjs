/**
 * A station can change while the browser processes a photo or the saved
 * scene is still loading. Only the current picture belongs in its preview.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadUmd, MV_CORE } from './source.mjs';

const noop = () => {};
const wait = () => new Promise(resolve => setImmediate(resolve));
function pending() {
    let resolve, reject;
    const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
    return { promise, resolve, reject };
}

function builder() {
    const fields = {};
    const field = id => fields[id] || (fields[id] = { style: {}, value: '', textContent: '' });
    const ctx = loadUmd([MV_CORE, 'ar-app/js/custom-scenes.js', 'ar-app/js/pages/hub/controller.js'], {
        currentTeacher: { uid: 'teacher' },
        document: { readyState: 'loading', addEventListener: noop, getElementById: field, querySelectorAll: () => [] },
        setTimeout: noop, clearTimeout: noop, console: { warn: noop, log: noop, error: noop },
        mvConfirm: async () => true
    });
    const run = text => vm.runInContext(text, ctx);
    run('db = {}');
    const read = (_scenario, id) => Promise.resolve({ image: 'photo-' + id, imageW: 600, imageH: 400 });
    const reads = fn => {
        ctx.CustomScenes.readForLocation = fn;
        ctx.CustomScenes.getForLocation = (...args) => fn(...args).catch(() => null);
    };
    reads(read);
    ctx.hubNextStep = noop;
    ctx.sbRefreshEditor = () => {
        field('sb-editor').style.display = run("sbState?.image ? 'block' : 'none'");
    };
    const open = id => {
        field('sb-scenario-select').value = 'story';
        field('sb-location-select').value = id;
        return ctx.sbSelectLocation();
    };
    const upload = name => ctx.sbHandleImageUpload({ files: [{ name }], value: name });
    return { ctx, run, field, reads, open, upload, state: () => run('sbState') };
}

test('a late photo cannot replace the picture or dimensions at another station', async () => {
    for (const phase of ['resize', 'upload']) {
        const h = builder(), processing = pending();
        await h.open('one');
        h.ctx.sbDownscaleImage = async () => {
            if (phase === 'resize') await processing.promise;
            return { dataUrl: 'new-photo', w: 960, h: 540 };
        };
        h.ctx.MARSVET_uploadImageAsset = async data => {
            if (phase === 'upload') await processing.promise;
            return data;
        };
        const before = h.upload('file');
        await wait();
        await h.open('two');
        processing.resolve();
        await before;
        assert.equal(h.state().image, 'photo-two', phase);
        assert.equal(h.state().imageW, 600);
        assert.equal(h.state().imageH, 400);
        assert.equal(h.run('sceneUnsaved()'), false);
    }
});

test('the most recent upload or library picture wins if the first file is slow', async () => {
    for (const library of [true, false]) {
        const h = builder(), first = pending();
        await h.open('one');
        h.ctx.sbDownscaleImage = async file => file.name === 'first' ? first.promise : { dataUrl: 'second', w: 3, h: 4 };
        const before = h.upload('first');
        if (library) {
            h.ctx.SceneLibrary = { open: async () => ({ path: 'second', width: 3, height: 4 }) };
            await h.ctx.sbOpenLibrary();
        } else await h.upload('second');
        first.resolve({ dataUrl: 'first', w: 1, h: 2 });
        await before;
        assert.equal(h.state().image, 'second');
        assert.equal(h.state().imageW, 3);
        assert.equal(h.state().imageH, 4);
        assert.equal(h.run('sceneUnsaved()'), true);
    }
});

test('Publish cannot send the previous picture while the new file is processing', async () => {
    const h = builder(), processing = pending();
    await h.open('one');
    let published;
    h.ctx.sbDownscaleImage = () => processing.promise;
    h.ctx.sbValidate = () => { published = h.state().image; return ['stop']; };
    const uploading = h.upload('file');
    await h.ctx.sbSaveScene();
    assert.equal(published, undefined);
    processing.resolve({ dataUrl: 'new-photo', w: 960, h: 540 });
    await uploading;
    await h.ctx.sbSaveScene();
    assert.equal(published, 'new-photo');
});

test('going back to a station before its first read finishes keeps the new picture and hotspot edits', async () => {
    const h = builder(), slow = pending();
    let first = true;
    h.reads(async (_scenario, id) => {
        if (first) { first = false; return slow.promise; }
        return { image: 'current-' + id, hotspots: [] };
    });
    const earlier = h.open('one');
    await h.open('two');
    await h.open('one');
    h.state().hotspots.push({ n: 1, label: { en: 'Read this dial' } });
    slow.resolve({ image: 'stale-one' });
    await earlier;
    assert.equal(h.state().image, 'current-one');
    assert.equal(h.state().hotspots[0].label.en, 'Read this dial');
    assert.equal(h.run('sceneUnsaved()'), true);
});

test('the previous photo is hidden while reading a station and a failed read offers retry, not a new scene', async () => {
    const h = builder(), slow = pending();
    await h.open('one');
    assert.equal(h.field('sb-editor').style.display, 'block');
    h.reads(() => slow.promise);
    const loading = h.open('two');
    assert.equal(h.field('sb-editor').style.display, 'none');
    assert.equal(h.field('sb-image-input').disabled, true);
    assert.equal(h.field('sb-library-btn').disabled, true);
    slow.reject(new Error('no connection'));
    await loading;
    assert.match(h.field('sb-status').textContent, /could not.*scene/i);
    assert.equal(h.field('sb-retry').hidden, false);
    assert.equal(h.state(), null);
    h.reads(async () => ({ image: 'restored' }));
    await h.ctx.sbSelectLocation();
    assert.equal(h.field('sb-image-input').disabled, false);
    assert.equal(h.field('sb-library-btn').disabled, false);
    assert.equal(h.field('sb-retry').hidden, true);
    assert.equal(h.state().image, 'restored');
});

/**
 * The builder stays on "Objects" when the next station opens, and there a click
 * on the picture places nothing, so a scene without hotspots has to say which
 * of the two buttons places them.
 * Fails against the unmodified tree: 1 of 1.
 */
test('a scene without hotspots says that "Hotspots" is chosen before the click', async () => {
    const { HubI18n } = loadUmd([MV_CORE, 'ar-app/js/hub-i18n.js'], {
        document: { readyState: 'loading', addEventListener: noop }
    });
    for (const lang of ['en', 'el']) {
        const h = builder();
        h.ctx.i18nT = (key, fallback) => HubI18n.map[key]?.[lang] || fallback;
        await h.open('one');
        h.ctx.sbRenderHotspotList();
        assert.ok(h.field('sb-hotspot-list').innerHTML.includes(HubI18n.map['hub.sb.mode.hotspots'][lang] + (lang === 'en' ? '”' : '»')), lang);
    }
});
