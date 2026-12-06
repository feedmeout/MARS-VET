// ============================================================================
// Scene library picker
// ============================================================================
// A teacher picks a complete, ready-drawn scene from a scene pack in place of
// uploading a photo, then places hotspots on it exactly as on any image.
//
// The picker knows nothing about any one pack. The page passes the manifest
// URLs, so another app (MARS-SET, MARS-PET) can load this same file with its
// own packs. Nothing here touches the database: the caller stores the
// returned path wherever it keeps an image.
//
// Pack manifest (JSON, served beside its SVG files):
//   {
//     "id": "stem-pack",
//     "name":   { "en": "...", "el": "..." },
//     "width": 1200, "height": 800,
//     "groups": [                        subjects, in the order of their buttons
//       { "id": "stem", "name": { "en": "STEM", "el": "..." } }     (optional)
//     ],
//     "scenes": [
//       { "id": "science-lab",
//         "name":   { "en": "Science lab", "el": "..." },
//         "group":  "stem",              one of the pack's groups (required
//                                        when the pack has groups)
//         "normal": "science-lab.svg",
//         "fault":  "science-lab-fault.svg",
//         "faultNote": { "en": "...", "el": "..." } }
//     ]
//   }
// File names are plain names in the manifest's own folder. The picker returns
// a page-relative path such as assets/scene-library/stem-pack/science-lab.svg,
// the same form the built-in scenes use (images/scenes/..., assets/scenes/...),
// so it resolves on every page that sits beside the hub.
//
// API (window.SceneLibrary):
//   validatePack(json)          -> string[]  problems, empty when the pack is fine
//   scenePath(manifestUrl, file) -> string   page-relative path of a scene file
//   loadPacks(urls)             -> Promise<Pack[]>  broken packs are skipped with a warning
//   open({ packs, lang, labels, opener }) -> Promise<Pick|null>
//     packs:  manifest URLs, relative to the page
//     lang:   'en' | 'el' for the scene names
//     labels: the dialog's words, already translated by the page:
//             { title, hint, normal, fault, close, loading, error, version,
//               groups, groupAll }   (the subject buttons and their All button)
//     opener: element that gets focus back when the dialog closes
//     Pick = { path, width, height, packId, sceneId, variant: 'normal'|'fault' }
// ============================================================================

(function (global) {
    'use strict';

    var ID_RE = /^[a-z0-9][a-z0-9-]*$/;
    var FILE_RE = /^[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)*\.svg$/;

    function isText(v) { return typeof v === 'string' && v.trim().length > 0; }
    function isPair(v) { return !!v && typeof v === 'object' && isText(v.en) && isText(v.el); }

    /** Problems with a manifest, as short English sentences (for tests and logs). */
    function validatePack(json) {
        var problems = [];
        if (!json || typeof json !== 'object') return ['the manifest is not an object'];
        if (!isText(json.id) || !ID_RE.test(json.id)) problems.push('pack id must be lower-case letters, digits and dashes');
        if (!isPair(json.name)) problems.push('pack name needs en and el');
        ['width', 'height'].forEach(function (k) {
            if (!(Number.isInteger(json[k]) && json[k] > 0)) problems.push('pack ' + k + ' must be a positive whole number');
        });
        if (!Array.isArray(json.scenes) || !json.scenes.length) {
            problems.push('pack has no scenes');
            return problems;
        }
        var groupIds = null;
        if (json.groups != null) {
            if (!Array.isArray(json.groups) || !json.groups.length) {
                problems.push('groups must be a list of groups');
            } else {
                groupIds = {};
                json.groups.forEach(function (g, i) {
                    var where = 'group ' + (i + 1);
                    if (!g || typeof g !== 'object') { problems.push(where + ' is not an object'); return; }
                    if (!isText(g.id) || !ID_RE.test(g.id)) problems.push(where + ': id must be lower-case letters, digits and dashes');
                    else if (groupIds[g.id]) problems.push(where + ': id ' + g.id + ' is used twice');
                    else groupIds[g.id] = true;
                    if (!isPair(g.name)) problems.push(where + ': name needs en and el');
                });
            }
        }
        var seen = {};
        json.scenes.forEach(function (s, i) {
            var where = 'scene ' + (i + 1);
            if (!s || typeof s !== 'object') { problems.push(where + ' is not an object'); return; }
            if (!isText(s.id) || !ID_RE.test(s.id)) problems.push(where + ': id must be lower-case letters, digits and dashes');
            else if (seen[s.id]) problems.push(where + ': id ' + s.id + ' is used twice');
            else seen[s.id] = true;
            if (!isPair(s.name)) problems.push(where + ': name needs en and el');
            ['normal', 'fault'].forEach(function (v) {
                if (!isText(s[v]) || !FILE_RE.test(s[v])) problems.push(where + ': ' + v + ' must be a plain .svg file name');
            });
            if (s.normal && s.normal === s.fault) problems.push(where + ': normal and fault are the same file');
            if (s.faultNote != null && !isPair(s.faultNote)) problems.push(where + ': faultNote needs en and el');
            if (groupIds && !(isText(s.group) && groupIds[s.group])) problems.push(where + ': group must be one of the pack\'s groups');
            if (!groupIds && s.group != null) problems.push(where + ': group given, but the pack has no groups');
        });
        return problems;
    }

    /** Page-relative path of a file named in the manifest at manifestUrl. */
    function scenePath(manifestUrl, file) {
        if (!FILE_RE.test(String(file))) throw new Error('not a plain .svg file name: ' + file);
        var base = String(manifestUrl).replace(/[?#].*$/, '');
        return base.slice(0, base.lastIndexOf('/') + 1) + file;
    }

    function normalise(url, json) {
        return {
            url: url,
            id: json.id,
            name: json.name,
            width: json.width,
            height: json.height,
            groups: (json.groups || []).map(function (g) { return { id: g.id, name: g.name }; }),
            scenes: json.scenes.map(function (s) {
                return {
                    id: s.id,
                    name: s.name,
                    group: s.group || null,
                    faultNote: s.faultNote || null,
                    normal: scenePath(url, s.normal),
                    fault: scenePath(url, s.fault)
                };
            })
        };
    }

    var packCache = {};   // url -> Promise<Pack|null>

    function loadPack(url) {
        if (packCache[url]) return packCache[url];
        var p = Promise.resolve()
            .then(function () { return global.fetch(url, { cache: 'no-cache' }); })
            .then(function (res) {
                if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
                return res.json();
            })
            .then(function (json) {
                var problems = validatePack(json);
                if (problems.length) throw new Error(problems.join('; '));
                return normalise(url, json);
            })
            .catch(function (err) {
                delete packCache[url];   // let a later open() try again
                if (typeof console !== 'undefined') console.warn('[SceneLibrary] pack skipped:', url, err && err.message);
                return null;
            });
        packCache[url] = p;
        return p;
    }

    function loadPacks(urls) {
        return Promise.all((urls || []).map(loadPack)).then(function (packs) {
            return packs.filter(Boolean);
        });
    }

    // ── Dialog ──────────────────────────────────────────────────────────

    var CSS = '' +
        '.slib-overlay{position:fixed;inset:0;background:rgba(15,22,38,.55);display:flex;align-items:flex-start;justify-content:center;z-index:100000;padding:20px;overflow-y:auto}' +
        '.slib-dialog{background:#fff;border-radius:14px;width:100%;max-width:980px;margin:auto;box-shadow:0 18px 50px -12px rgba(0,0,0,.45);padding:20px 22px 22px;font-family:inherit;color:#1a2233}' +
        '.slib-head{display:flex;align-items:center;justify-content:space-between;gap:12px}' +
        '.slib-head h2{margin:0;font-size:1.15rem}' +
        '.slib-close{border:1px solid #cdd4de;background:#fff;border-radius:9px;width:36px;height:36px;font-size:1.3rem;line-height:1;cursor:pointer;color:#1a2233}' +
        '.slib-hint{margin:6px 0 14px;font-size:.9rem;color:#5b6470}' +
        '.slib-variant{display:inline-flex;border:1px solid #cdd4de;border-radius:10px;overflow:hidden;margin-bottom:16px}' +
        '.slib-variant button{border:0;background:#fff;padding:8px 16px;font:inherit;font-size:.9rem;font-weight:600;cursor:pointer;color:#1a2233}' +
        '.slib-variant button[aria-checked="true"]{background:#0D5DC1;color:#fff}' +
        '.slib-pack h3{margin:6px 0 10px;font-size:.95rem;color:#5b6470;font-weight:600}' +
        '.slib-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px;margin-bottom:12px}' +
        '.slib-card{display:flex;flex-direction:column;align-items:stretch;text-align:left;border:1px solid #E1E7ED;border-radius:10px;background:#fff;padding:0;overflow:hidden;cursor:pointer;font:inherit;color:inherit}' +
        '.slib-card:hover{border-color:#0D5DC1;box-shadow:0 0 0 1px #0D5DC1}' +
        '.slib-card[hidden]{display:none}' +
        '.slib-groups{display:flex;flex-wrap:wrap;gap:6px;margin:-6px 0 14px}' +
        '.slib-groups[hidden]{display:none}' +
        '.slib-chip{border:1px solid #B6C0CA;border-radius:999px;background:#fff;padding:4px 12px;font:inherit;font-size:.85rem;font-weight:600;color:#1A2233;cursor:pointer}' +
        '.slib-chip[aria-pressed="true"]{background:#0D5DC1;border-color:#0D5DC1;color:#fff}' +
        '.slib-card img{display:block;width:100%;aspect-ratio:3/2;object-fit:cover;background:#eef2f5}' +
        '.slib-name{display:block;padding:8px 10px 2px;font-weight:600;font-size:.9rem}' +
        '.slib-note{display:block;padding:0 10px 9px;font-size:.8rem;color:#5b6470;min-height:4px}' +
        '.slib-state{padding:24px 4px;color:#5b6470;font-size:.95rem}' +
        '.slib-close:focus-visible,.slib-variant button:focus-visible,.slib-card:focus-visible,.slib-chip:focus-visible{outline:2px solid #0D5DC1;outline-offset:2px}';

    function injectStyles(doc) {
        if (doc.getElementById('slib-styles')) return;
        var s = doc.createElement('style');
        s.id = 'slib-styles';
        s.textContent = CSS;
        (doc.head || doc.documentElement).appendChild(s);
    }

    function label(labels, key, fallback) {
        return (labels && isText(labels[key])) ? labels[key] : fallback;
    }

    function pick(pair, lang) {
        if (!pair) return '';
        return pair[lang] || pair.en || '';
    }

    var openDialog = null;   // only one dialog at a time

    function open(opts) {
        opts = opts || {};
        var doc = global.document;
        if (!doc) return Promise.resolve(null);
        if (openDialog) openDialog.close(null);
        injectStyles(doc);
        var lang = opts.lang === 'el' ? 'el' : 'en';
        var L = opts.labels || {};
        var variant = 'normal';
        var subject = 'all';   // 'all' or 'packId/groupId'
        var packs = [];

        return new Promise(function (resolve) {
            var overlay = doc.createElement('div');
            overlay.className = 'slib-overlay';
            overlay.setAttribute('data-scene-library', '');
            var dialog = doc.createElement('div');
            dialog.className = 'slib-dialog';
            dialog.setAttribute('role', 'dialog');
            dialog.setAttribute('aria-modal', 'true');
            dialog.setAttribute('aria-labelledby', 'slib-title');
            overlay.appendChild(dialog);

            var head = doc.createElement('div');
            head.className = 'slib-head';
            var h2 = doc.createElement('h2');
            h2.id = 'slib-title';
            h2.textContent = label(L, 'title', 'Scene library');
            var closeBtn = doc.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'slib-close';
            closeBtn.setAttribute('aria-label', label(L, 'close', 'Close'));
            closeBtn.textContent = '×';
            head.appendChild(h2);
            head.appendChild(closeBtn);
            dialog.appendChild(head);

            var hint = doc.createElement('p');
            hint.className = 'slib-hint';
            hint.textContent = label(L, 'hint', 'Pick a scene. You place the hotspots yourself, as on a photo.');
            dialog.appendChild(hint);

            var group = doc.createElement('div');
            group.className = 'slib-variant';
            group.setAttribute('role', 'radiogroup');
            group.setAttribute('aria-label', label(L, 'version', 'Version'));
            var radios = ['normal', 'fault'].map(function (v) {
                var b = doc.createElement('button');
                b.type = 'button';
                b.setAttribute('role', 'radio');
                b.setAttribute('data-variant', v);
                b.textContent = v === 'normal' ? label(L, 'normal', 'Normal') : label(L, 'fault', 'With a fault');
                b.addEventListener('click', function () { setVariant(v); });
                group.appendChild(b);
                return b;
            });
            dialog.appendChild(group);

            // Subject buttons (All, then each pack's groups), as in the hub's
            // object pool; shown only when a pack has groups.
            var chipsBox = doc.createElement('div');
            chipsBox.className = 'slib-groups';
            chipsBox.setAttribute('role', 'group');
            chipsBox.setAttribute('aria-label', label(L, 'groups', 'Subjects'));
            chipsBox.hidden = true;
            dialog.appendChild(chipsBox);

            var body = doc.createElement('div');
            body.className = 'slib-body';
            dialog.appendChild(body);

            function state(text) {
                body.innerHTML = '';
                var p = doc.createElement('p');
                p.className = 'slib-state';
                p.textContent = text;
                body.appendChild(p);
            }

            function renderChips() {
                chipsBox.innerHTML = '';
                var keys = [];
                packs.forEach(function (p) {
                    (p.groups || []).forEach(function (g) { keys.push({ key: p.id + '/' + g.id, name: pick(g.name, lang) }); });
                });
                chipsBox.hidden = !keys.length;
                if (!keys.length) return;
                [{ key: 'all', name: label(L, 'groupAll', 'All') }].concat(keys).forEach(function (k) {
                    var chip = doc.createElement('button');
                    chip.type = 'button';
                    chip.className = 'slib-chip';
                    chip.setAttribute('data-group', k.key);
                    chip.textContent = k.name;
                    chip.addEventListener('click', function () { setSubject(k.key); });
                    chipsBox.appendChild(chip);
                });
            }

            function setSubject(key) {
                var chips = chipsBox.querySelectorAll('.slib-chip');
                if (!Array.prototype.some.call(chips, function (c) { return c.getAttribute('data-group') === key; })) key = 'all';
                subject = key;
                Array.prototype.forEach.call(chips, function (c) {
                    c.setAttribute('aria-pressed', c.getAttribute('data-group') === key ? 'true' : 'false');
                });
                Array.prototype.forEach.call(body.querySelectorAll('.slib-card'), function (card) {
                    card.hidden = key !== 'all' && card.getAttribute('data-group') !== key;
                });
            }

            function setVariant(v) {
                variant = v;
                radios.forEach(function (b) {
                    var on = b.getAttribute('data-variant') === v;
                    b.setAttribute('aria-checked', on ? 'true' : 'false');
                    b.tabIndex = on ? 0 : -1;
                });
                render();
            }

            function render() {
                if (!packs.length) return;
                body.innerHTML = '';
                packs.forEach(function (pack) {
                    var section = doc.createElement('section');
                    section.className = 'slib-pack';
                    section.setAttribute('data-pack', pack.id);
                    if (packs.length > 1) {
                        var h3 = doc.createElement('h3');
                        h3.textContent = pick(pack.name, lang);
                        section.appendChild(h3);
                    }
                    var grid = doc.createElement('div');
                    grid.className = 'slib-grid';
                    pack.scenes.forEach(function (scene) {
                        var card = doc.createElement('button');
                        card.type = 'button';
                        card.className = 'slib-card';
                        card.setAttribute('data-scene', scene.id);
                        card.setAttribute('data-variant', variant);
                        if (scene.group) card.setAttribute('data-group', pack.id + '/' + scene.group);
                        var img = doc.createElement('img');
                        img.alt = '';
                        img.loading = 'lazy';
                        img.src = scene[variant];
                        var name = doc.createElement('span');
                        name.className = 'slib-name';
                        name.textContent = pick(scene.name, lang);
                        var note = doc.createElement('span');
                        note.className = 'slib-note';
                        note.textContent = (variant === 'fault') ? pick(scene.faultNote, lang) : '';
                        card.appendChild(img);
                        card.appendChild(name);
                        card.appendChild(note);
                        card.setAttribute('aria-label', pick(scene.name, lang) + ' — ' +
                            (variant === 'fault' ? label(L, 'fault', 'With a fault') : label(L, 'normal', 'Normal')));
                        card.addEventListener('click', function () {
                            finish({
                                path: scene[variant],
                                width: pack.width,
                                height: pack.height,
                                packId: pack.id,
                                sceneId: scene.id,
                                variant: variant
                            });
                        });
                        grid.appendChild(card);
                    });
                    section.appendChild(grid);
                    body.appendChild(section);
                });
                setSubject(subject);
            }

            function focusables() {
                return Array.prototype.filter.call(
                    dialog.querySelectorAll('button'),
                    function (el) { return el.tabIndex !== -1 && !el.disabled && !el.hidden; });
            }

            function onKey(e) {
                if (e.key === 'Escape') { e.preventDefault(); finish(null); return; }
                if (e.key === 'Tab') {
                    var f = focusables();
                    if (!f.length) return;
                    var first = f[0], last = f[f.length - 1];
                    if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
                    else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
                }
                if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && group.contains(doc.activeElement)) {
                    e.preventDefault();
                    var next = variant === 'normal' ? 'fault' : 'normal';
                    setVariant(next);
                    radios[next === 'normal' ? 0 : 1].focus();
                }
            }

            var done = false;
            function finish(result) {
                if (done) return;
                done = true;
                openDialog = null;
                doc.removeEventListener('keydown', onKey, true);
                if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
                try { if (opts.opener && opts.opener.focus) opts.opener.focus(); } catch (e) { /* gone */ }
                resolve(result);
            }

            closeBtn.addEventListener('click', function () { finish(null); });
            overlay.addEventListener('click', function (e) { if (e.target === overlay) finish(null); });
            doc.addEventListener('keydown', onKey, true);
            openDialog = { close: finish };

            setVariant('normal');
            state(label(L, 'loading', 'Loading scenes…'));
            doc.body.appendChild(overlay);
            radios[0].focus();

            loadPacks(opts.packs).then(function (loaded) {
                if (done) return;
                packs = loaded;
                if (!packs.length) { state(label(L, 'error', 'The scene library could not be loaded. Check the connection and try again.')); return; }
                renderChips();
                render();
            });
        });
    }

    global.SceneLibrary = {
        validatePack: validatePack,
        scenePath: scenePath,
        loadPacks: loadPacks,
        open: open
    };
})(typeof window !== 'undefined' ? window : this);
