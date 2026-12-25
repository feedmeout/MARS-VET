/**
 * Station cards: the printed cards the camera AR mode tracks (hub, QR section).
 *
 * Behind the camera safety switch (js/camera-ar-config.js). With the switch
 * off, mount() adds nothing and the QR section is exactly as it was.
 *
 * With the switch on, the QR section for AR conditions gains "Station cards":
 * pick a scenario and the hub prints one A4 sheet per station, each with
 *   - the station's neutral target art (the drawing the camera locks onto),
 *     230 mm wide on a landscape sheet (at least 18 cm, as the task asks);
 *   - the station number and the scenario name in small type, in the margin
 *     beside the art;
 *   - a teacher footer: "Print on matte paper. Do not laminate."
 * A class card has no QR code (owner's request, 11 December 2026): in class
 * the student app opens each station for the team and the camera then finds
 * the card, and the card's code opened the station on its own, outside the
 * app's way through the stations. The camera demo's sheets carry one, in the
 * margin beside the art, never on it, so it cannot disturb the tracking: a
 * visitor's phone opens the station from it (js/camera-demo.js passes the
 * address).
 * The stations are the ones with a compiled target (assets/mind/manifest.json),
 * so a card is printed exactly where the camera can find one. The printed set
 * of the paper conditions is a different generator and is not touched.
 *
 * Teacher surface: the button and the line beside it follow the teacher's
 * language (js/i18n-core.js); the printed cards follow the print language
 * (Print language, English unless the teacher picks Greek), like the station
 * kit and the QR card.
 */
(function (global) {
    'use strict';

    var MANIFEST_URL = 'assets/mind/manifest.json';
    var SHEET = { artWidthMm: 230, qrMm: 40 };

    function cfg() { return global.CameraARConfig || null; }
    function screenLang() {
        try { return (global.MarsI18n && typeof global.MarsI18n.lang === 'function' && global.MarsI18n.lang() === 'el') ? 'el' : 'en'; } catch (e) { return 'en'; }
    }
    function printLang() {
        try { return (typeof global.pmPrintLang === 'function' && global.pmPrintLang() === 'el') ? 'el' : 'en'; } catch (e) { return 'en'; }
    }
    function t(key) {
        var c = cfg();
        if (!c) return '';
        var printed = /^cards(Title|Station|Footer|QrAlt)$/.test(key);
        return c.copy(printed ? printLang() : screenLang(), key);
    }
    function enabled() { var c = cfg(); return !!(c && c.enabled()); }

    function el(doc, tag, cls, text) {
        var n = doc.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    }

    /** Built-in scenarios, one entry per id (week 0 sits in every subject). */
    function scenarioList() {
        var out = [], seen = {};
        var data = global.SCENARIOS_DATA || {};
        Object.keys(data).forEach(function (subject) {
            ((data[subject] && data[subject].scenarios) || []).forEach(function (s) {
                if (!s || !s.id || seen[s.id]) return;
                seen[s.id] = true;
                var story = global.mcStoryForClass ? global.mcStoryForClass(s) : s;
                if (story) out.push(story);
            });
        });
        return out;
    }

    /** A scenario's name in `lang` (English unless given), or the one it has. */
    function scenarioName(s, lang) {
        if (!s || !s.name) return '';
        return typeof s.name === 'object' ? (s.name[lang || 'en'] || s.name.en || s.name.el || '') : String(s.name);
    }

    var manifestPromise = null;
    function loadManifest() {
        if (!manifestPromise) {
            manifestPromise = fetch(MANIFEST_URL, { cache: 'no-cache' })
                .then(function (r) { if (!r.ok) throw new Error('manifest ' + r.status); return r.json(); })
                .catch(function (e) { manifestPromise = null; throw e; });
        }
        return manifestPromise;
    }

    function stationsFor(manifest, scenarioId) {
        var targets = (manifest && manifest.targets) || {};
        return Object.keys(targets).map(function (k) { return targets[k]; })
            .filter(function (x) { return x && x.scenarioId === scenarioId; })
            .sort(function (a, b) { return a.locationIndex - b.locationIndex; });
    }

    var CSS = [
        '@page{size:A4 landscape;margin:10mm}',
        '.sc-sheet{box-sizing:border-box;width:277mm;height:190mm;display:grid;grid-template-columns:' + SHEET.artWidthMm + 'mm 1fr;grid-template-rows:1fr auto;column-gap:7mm;font-family:"Commissioner",system-ui,sans-serif;color:#121A24;break-after:page;page-break-after:always;background:#fff}',
        '.sc-sheet:last-child{break-after:auto;page-break-after:auto}',
        '.sc-art{grid-column:1;grid-row:1;align-self:start;display:block;width:' + SHEET.artWidthMm + 'mm;height:' + (SHEET.artWidthMm * 2 / 3) + 'mm;background:#fff}',
        '.sc-margin{grid-column:2;grid-row:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:3mm;padding-top:2mm}',
        '.sc-qr{display:block;width:' + SHEET.qrMm + 'mm;height:' + SHEET.qrMm + 'mm;image-rendering:pixelated}',
        '.sc-station{font-size:9pt;font-weight:700;text-align:center}',
        '.sc-scenario{font-size:7.5pt;text-align:center;line-height:1.25}',
        '.sc-footer{grid-column:1 / span 2;grid-row:2;font-size:8pt;color:#3E4A57;border-top:0.3mm solid #C9CED6;padding-top:2mm}',
        '@media screen{.sc-sheet{margin:0 auto 8mm;box-shadow:0 1px 6px rgba(0,0,0,.25);padding:6mm;width:290mm;height:auto}}'
    ].join('\n');

    /**
     * The sheets for one scenario, as DOM in `doc`. `qrFor` (optional, the
     * camera demo's) gives the address a station's QR code carries; without
     * it a sheet has none (a class card). QR images are filled in by the
     * returned promise (the QR library draws asynchronously).
     */
    function buildSheets(doc, scenario, stations, qrFor) {
        var name = scenarioName(scenario, printLang());
        var frag = doc.createDocumentFragment();
        var pending = [];
        stations.forEach(function (st) {
            var n = st.locationIndex + 1;
            var sheet = el(doc, 'section', 'sc-sheet');
            sheet.dataset.station = String(n);
            sheet.dataset.scenario = scenario.id;
            var art = el(doc, 'img', 'sc-art');
            art.alt = '';
            art.src = st.art;
            sheet.appendChild(art);
            var margin = el(doc, 'div', 'sc-margin');
            var qr = null, url = typeof qrFor === 'function' ? qrFor(st) : '';
            if (url) {
                qr = el(doc, 'img', 'sc-qr');
                qr.alt = t('cardsQrAlt').replace('{n}', n);
                qr.dataset.url = url;
                margin.appendChild(qr);
            }
            margin.appendChild(el(doc, 'div', 'sc-station', t('cardsStation').replace('{n}', n)));
            margin.appendChild(el(doc, 'div', 'sc-scenario', name));
            sheet.appendChild(margin);
            sheet.appendChild(el(doc, 'div', 'sc-footer', t('cardsFooter')));
            frag.appendChild(sheet);
            // The hub's self-hosted QR library (vendor/qrcode.min.js) draws onto
            // a canvas; the sheet carries the drawing as an image, so the print
            // window gets it too.
            if (qr && global.QRCode && typeof global.QRCode.toCanvas === 'function') {
                var canvas = doc.createElement('canvas');
                pending.push(Promise.resolve(global.QRCode.toCanvas(canvas, url, { width: 320, margin: 1 }))
                    .then(function () { qr.src = canvas.toDataURL('image/png'); }));
            }
        });
        return { fragment: frag, ready: Promise.all(pending) };
    }

    // The print window, written whole as the hub's other print window is
    // (printQRs). The preview's markup was built with
    // textContent, so its serialisation is escaped; <base> resolves the art's
    // relative paths against the hub. It prints once every image has loaded,
    // or after a few seconds with what has.
    function printSheets(win, previewEl) {
        var doc = win.document;
        var base = new URL('.', global.location.href).href;
        var title = doc.createElement('title');
        title.textContent = t('cardsTitle');
        doc.open();
        doc.write('<!DOCTYPE html><html><head><meta charset="utf-8"><base href="' + base.replace(/"/g, '&quot;') + '">' +
            title.outerHTML + '<style>' + CSS + '\nbody{margin:0}</style></head><body>' + previewEl.innerHTML + '</body></html>');
        doc.close();
        return new Promise(function (ok) {
            var started = Date.now();
            (function wait() {
                var all = Array.prototype.every.call(doc.images, function (im) { return im.complete; });
                if (all || Date.now() - started > 8000) { ok(); return; }
                global.setTimeout(wait, 100);
            })();
        }).then(function () { win.focus(); win.print(); });
    }

    // Set by mount(): the block in the teacher's language again.
    var relabel = function () {};

    /** Add the "Station cards" block to the hub's QR section (switch on only). */
    function mount(doc) {
        doc = doc || global.document;
        if (!enabled() || !doc) return null;
        var section = doc.getElementById('qr-section');
        if (!section || doc.getElementById('station-cards')) return doc.getElementById('station-cards');
        var style = doc.createElement('style');
        style.id = 'station-cards-styles';
        style.textContent = CSS + '\n#station-cards{margin-top:18px;padding-top:14px;border-top:1px solid var(--border,#d6dbe2)}' +
            '\n#station-cards .sc-controls{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:8px}' +
            '\n#station-cards select{padding:10px 15px;border:2px solid var(--border,#d6dbe2);border-radius:6px;font:inherit;max-width:100%}' +
            '\n#station-cards-output{margin-top:14px;overflow:auto}' +
            // The browser's own print command: the sheets as the print window has them, after the QR card if there is one.
            '\n@media print{#station-cards{margin:0;padding:0;border:0}#station-cards>:not(#station-cards-output){display:none}' +
            '#station-cards-output{margin:0;overflow:visible}#qr-output:not(:empty)+#station-cards .sc-sheet:first-child{break-before:page}}';
        doc.head.appendChild(style);

        var box = el(doc, 'div', null);
        box.id = 'station-cards';
        var note = el(doc, 'div', null);
        note.id = 'station-cards-preset-note';
        note.setAttribute('role', 'status');
        box.appendChild(note);
        var label = el(doc, 'label', 'materials-label', t('cardsLabel'));
        label.htmlFor = 'station-cards-scenario';
        box.appendChild(label);
        var controls = el(doc, 'div', 'sc-controls');
        var select = el(doc, 'select');
        select.id = 'station-cards-scenario';
        select.appendChild(el(doc, 'option', null, '—'));
        select.firstChild.value = '';
        var manifest = null;
        var btn = el(doc, 'button', 'btn btn-primary', t('cardsButton'));
        btn.type = 'button';
        btn.id = 'station-cards-btn';
        controls.appendChild(select);
        controls.appendChild(btn);
        box.appendChild(controls);
        var msg = el(doc, 'div', 'sc-msg');
        msg.setAttribute('role', 'status');
        box.appendChild(msg);
        var out = el(doc, 'div', null);
        out.id = 'station-cards-output';
        box.appendChild(out);
        section.appendChild(box);

        // The line under the button. It keeps what it says as a function, so a
        // language switch can say it again.
        var said = null;
        function say(words) { said = words; msg.textContent = words ? words() : ''; }
        function noCards() {
            say(function () {
                return typeof global.hubT === 'function'
                    ? global.hubT('hub.pm.noStations', 'The scenario has no station cards.')
                    : 'The scenario has no station cards.';
            });
        }
        relabel = function () {
            label.textContent = t('cardsLabel');
            btn.textContent = t('cardsButton');
            say(said);
            scenarioList().forEach(function (s) {
                Array.prototype.forEach.call(select.options, function (o) {
                    if (o.value === s.id) o.textContent = scenarioName(s, screenLang());
                });
            });
        };
        loadManifest().then(function (data) {
            manifest = data;
            scenarioList().forEach(function (s) {
                if (!stationsFor(data, s.id).length) return;
                var o = el(doc, 'option', null, scenarioName(s, screenLang()));
                o.value = s.id;
                select.appendChild(o);
            });
            if (select.dataset && select.dataset.preset) select.value = select.dataset.preset;
            if (!select.value && ((select.dataset && select.dataset.preset) || select.children.length === 1)) noCards();
        }).catch(noCards);

        btn.addEventListener('click', function () {
            say(null);
            var id = select.value;
            var scenario = scenarioList().filter(function (s) { return s.id === id; })[0];
            if (!scenario) { say(function () { return t('cardsPick'); }); return; }
            if (!stationsFor(manifest, id).length) { noCards(); return; }
            // Opened inside the click so a pop-up blocker lets it through; the
            // sheets are written once they are built.
            var win = null;
            try { win = global.open('', '_blank'); } catch (e) { win = null; }
            generate(scenario).then(function () {
                if (win) return printSheets(win, out);
                say(function () {
                    return (typeof global.hubT === 'function')
                        ? global.hubT('hub.print.popupBlocked', 'Your browser blocked the print window. Allow pop-ups for the hub, then print again.')
                        : 'Your browser blocked the print window. Allow pop-ups for the hub, then print again.';
                });
            }).catch(function (e) {
                if (win) { try { win.close(); } catch (e2) { /* gone */ } }
                console.error('[StationCards] could not build the cards:', e);
            });
        });
        return box;
    }

    /** Build the preview sheets for a scenario (the class cards: no QR code). */
    function generate(scenario) {
        var doc = global.document;
        var out = doc.getElementById('station-cards-output');
        return loadManifest().then(function (manifest) {
            var built = buildSheets(doc, scenario, stationsFor(manifest, scenario.id));
            out.textContent = '';
            out.appendChild(built.fragment);
            return built.ready;
        });
    }

    if (global.document && global.document.addEventListener) {
        var onReady = function () { mount(); };
        if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', onReady);
        else onReady();
    }

    var api = {
        mount: mount, relabel: function () { relabel(); }, generate: generate, stationsFor: stationsFor, SHEET: SHEET,
        // For the camera demo (js/camera-demo.js), which prints the same sheets.
        buildSheets: buildSheets, printSheets: printSheets, loadManifest: loadManifest,
        scenarioList: scenarioList, scenarioName: scenarioName
    };
    global.StationCards = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
