// ============================================================================
// Object pool
// ============================================================================
// Separate drawn objects (a fan, a tap, a warning light) that a teacher drags
// onto a scene in the Scene Builder and gives a motion: blink, pulse, spin,
// sway, drip, steam or bubbles.
// On save the page joins the background, the objects and their motions into
// ONE SVG picture with the motion as CSS inside it. Students see that picture
// through the plain <img> every scene already uses: an SVG's own CSS
// animations play inside an <img>, and nothing outside the file is loaded, so
// the background travels inside it too (the library scene's own markup, or
// the uploaded photo as an embedded data URL). Phones set to reduce motion,
// and printouts, get a still pose.
//
// Like js/scene-library.js, this file knows nothing about any one pack and
// never touches the database: the page passes the pack manifest URLs and
// stores what compose returns wherever it keeps a picture. MARS-SET and
// MARS-PET can load it with their own packs.
//
// Pack manifest (JSON, served beside its SVG files):
//   {
//     "id": "stem-pack",
//     "name": { "en": "...", "el": "..." },
//     "groups": [                           subject groups, in the order the
//       { "id": "physics",                  page shows them (optional)
//         "name": { "en": "Physics", "el": "..." } }
//     ],
//     "objects": [
//       { "id": "water-tap",
//         "name": { "en": "Water tap", "el": "..." },
//         "group": "everyday",              one of the pack's groups (required
//                                           when the pack has groups)
//         "file": "water-tap.svg",
//         "width": 240, "height": 240,      the file's viewBox size
//         "motion": "drip",                 the motion it starts with (optional)
//         "emit": [0.89, 0.75],             where drops, steam or bubbles start,
//                                           as fractions of the width and
//                                           height (optional)
//         "pivot": "bottom",                what a pulse or a sway turns or grows
//                                           about: center, bottom, top, left or
//                                           right (optional; sway's own default
//                                           is bottom, pulse's is center)
//         "size": 0.12 }                    starting width as a fraction of the
//                                           scene's width (optional)
//     ]
//   }
// An object file is one SVG with no words, scripts, styles or outside links.
// The part that moves is one <g class="mv-part"> with no transform attribute
// (the motion CSS sets the transform); without one the whole object moves.
//
// A placed object is { pack, id, x, y, w, motion }: x and y are its centre and
// w its width, all in percent of the scene's width (x, w) and height (y).
//
// API (window.ObjectPool):
//   MOTIONS, MAX_OBJECTS, MAX_IMAGE_CHARS, PREVIEW_PAD
//   validatePool(json)            -> string[]  problems, empty when the pack is fine
//   objectPath(manifestUrl, file) -> string    page-relative path of an object file
//   loadPools(urls)               -> Promise<Pool[]>  broken packs are skipped with a warning
//       Pool = { url, id, name, groups: [{ id, name }], objects: [Def] }
//   loadSvg(path)                 -> Promise<string>  the file's text (cached)
//   parseSvg(text)                -> { viewBox: [x, y, w, h], inner }
//   prefixIds(markup, prefix)     -> markup with every id and #reference prefixed
//   composeScene(opts)            -> string  the joined SVG picture
//       opts = { width, height,
//                base: { svg: text, src: path } (a library scene) or { href: dataUrl } (a photo),
//                objects: [{ def, svg: text, x, y, w, motion }] }
//   composePreview(def, svg, motion) -> string  one object alone, padded by PREVIEW_PAD
//   toDataUrl(svg) / fromDataUrl(url)
//   baseHref(svg) / baseSrc(svg)  -> the embedded photo / the library path, or ''
//   tidyPlaced(list)              -> placed objects from stored data, checked and clamped
//   foldText(s)                   -> s as the search compares it (lower case, no accents)
//   matchesQuery(def, query)      -> true when every word of query is in the EN or EL name
// ============================================================================

(function (global) {
    'use strict';

    var ID_RE = /^[a-z0-9][a-z0-9-]*$/;
    var FILE_RE = /^[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)*\.svg$/;
    // Blink, pulse, spin and sway move the object's moving part; drip, steam
    // and bubbles add drops, puffs or bubbles at its emit point.
    var MOTIONS = ['none', 'blink', 'pulse', 'spin', 'sway', 'drip', 'steam', 'bubbles'];
    var PART_MOTIONS = { blink: true, pulse: true, spin: true, sway: true };
    var PIVOTS = { center: '50% 50%', bottom: '50% 100%', top: '50% 0%', left: '0% 50%', right: '100% 50%' };
    // Where particles start when the object names no emit point.
    var EMIT_DEFAULT = { drip: [0.5, 1], steam: [0.5, 0], bubbles: [0.5, 0.85] };
    var MAX_OBJECTS = 12;
    // The database rules keep a scene's image under 400 000 characters.
    var MAX_IMAGE_CHARS = 400000;
    // A preview shows the object with room around it for drops and steam.
    var PREVIEW_PAD = 0.6;
    var MIN_W = 3;
    var MAX_W = 80;

    function isText(v) { return typeof v === 'string' && v.trim().length > 0; }
    function isPair(v) { return !!v && typeof v === 'object' && isText(v.en) && isText(v.el); }
    function isNum(v) { return typeof v === 'number' && isFinite(v); }
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function n(v) { return String(Math.round(v * 100) / 100); }
    // MV.html.escape with ' left alone and null written as "null", as this copy always has.
    function attr(v) {
        return MV.html.escape(v, { apostrophe: false, nullText: true });
    }

    /** Problems with a manifest, as short English sentences (for tests and logs). */
    function validatePool(json) {
        var problems = [];
        if (!json || typeof json !== 'object') return ['the manifest is not an object'];
        if (!isText(json.id) || !ID_RE.test(json.id)) problems.push('pack id must be lower-case letters, digits and dashes');
        if (!isPair(json.name)) problems.push('pack name needs en and el');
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
        if (!Array.isArray(json.objects) || !json.objects.length) {
            problems.push('pack has no objects');
            return problems;
        }
        var seen = {};
        json.objects.forEach(function (o, i) {
            var where = 'object ' + (i + 1);
            if (!o || typeof o !== 'object') { problems.push(where + ' is not an object'); return; }
            if (!isText(o.id) || !ID_RE.test(o.id)) problems.push(where + ': id must be lower-case letters, digits and dashes');
            else if (seen[o.id]) problems.push(where + ': id ' + o.id + ' is used twice');
            else seen[o.id] = true;
            if (!isPair(o.name)) problems.push(where + ': name needs en and el');
            if (!isText(o.file) || !FILE_RE.test(o.file)) problems.push(where + ': file must be a plain .svg file name');
            ['width', 'height'].forEach(function (k) {
                if (!(isNum(o[k]) && o[k] > 0)) problems.push(where + ': ' + k + ' must be a positive number');
            });
            if (o.motion != null && MOTIONS.indexOf(o.motion) === -1) problems.push(where + ': motion must be one of ' + MOTIONS.join(', '));
            if (o.emit != null && !(Array.isArray(o.emit) && o.emit.length === 2 &&
                o.emit.every(function (v) { return isNum(v) && v >= 0 && v <= 1; }))) {
                problems.push(where + ': emit must be two fractions between 0 and 1');
            }
            if (groupIds && !(isText(o.group) && groupIds[o.group])) problems.push(where + ': group must be one of the pack\'s groups');
            if (!groupIds && o.group != null) problems.push(where + ': group given, but the pack has no groups');
            if (o.pivot != null && !Object.prototype.hasOwnProperty.call(PIVOTS, o.pivot)) {
                problems.push(where + ': pivot must be one of ' + Object.keys(PIVOTS).join(', '));
            }
            if (o.size != null && !(isNum(o.size) && o.size >= MIN_W / 100 && o.size <= MAX_W / 100)) {
                problems.push(where + ': size must be a fraction between ' + (MIN_W / 100) + ' and ' + (MAX_W / 100));
            }
        });
        return problems;
    }

    /** Page-relative path of a file named in the manifest at manifestUrl. */
    function objectPath(manifestUrl, file) {
        if (!FILE_RE.test(String(file))) throw new Error('not a plain .svg file name: ' + file);
        var base = String(manifestUrl).replace(/[?#].*$/, '');
        return base.slice(0, base.lastIndexOf('/') + 1) + file;
    }

    function normalise(url, json) {
        return {
            url: url,
            id: json.id,
            name: json.name,
            groups: (json.groups || []).map(function (g) { return { id: g.id, name: g.name }; }),
            objects: json.objects.map(function (o) {
                return {
                    key: json.id + '/' + o.id,
                    pack: json.id,
                    id: o.id,
                    name: o.name,
                    path: objectPath(url, o.file),
                    width: o.width,
                    height: o.height,
                    motion: o.motion || 'none',
                    emit: o.emit || null,
                    pivot: o.pivot || null,
                    group: o.group || null,
                    size: o.size || 0.15
                };
            })
        };
    }

    var poolCache = {};   // url -> Promise<Pool|null>
    var svgCache = {};    // path -> Promise<string>

    function loadPool(url) {
        if (poolCache[url]) return poolCache[url];
        var p = Promise.resolve()
            .then(function () { return global.fetch(url, { cache: 'no-cache' }); })
            .then(function (res) {
                if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
                return res.json();
            })
            .then(function (json) {
                var problems = validatePool(json);
                if (problems.length) throw new Error(problems.join('; '));
                return normalise(url, json);
            })
            .catch(function (err) {
                delete poolCache[url];   // let a later call try again
                if (typeof console !== 'undefined') console.warn('[ObjectPool] pack skipped:', url, err && err.message);
                return null;
            });
        poolCache[url] = p;
        return p;
    }

    function loadPools(urls) {
        return Promise.all((urls || []).map(loadPool)).then(function (pools) {
            return pools.filter(Boolean);
        });
    }

    function loadSvg(path) {
        if (svgCache[path]) return svgCache[path];
        var p = Promise.resolve()
            .then(function () { return global.fetch(path); })
            .then(function (res) {
                if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
                return res.text();
            })
            .then(function (text) { parseSvg(text); return text; });
        p.catch(function () { delete svgCache[path]; });
        svgCache[path] = p;
        return p;
    }

    /** The root element's viewBox and everything inside it. */
    function parseSvg(text) {
        var t = String(text);
        var start = t.search(/<svg\b/);
        var open = start < 0 ? -1 : t.indexOf('>', start);
        var end = t.lastIndexOf('</svg>');
        if (start < 0 || open < 0 || end < open) throw new Error('not an SVG');
        var m = /\sviewBox="([^"]+)"/.exec(t.slice(start, open + 1));
        var vb = m ? m[1].trim().split(/[\s,]+/).map(Number) : [];
        if (vb.length !== 4 || vb.some(function (v) { return !isFinite(v); }) || vb[2] <= 0 || vb[3] <= 0) {
            throw new Error('the SVG has no usable viewBox');
        }
        return { viewBox: vb, inner: t.slice(open + 1, end) };
    }

    /** Comments out, and no whitespace between tags (the files hold no text). */
    function tidy(markup) {
        return String(markup).replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').trim();
    }

    /** Every id and every reference to one gets the prefix, so copies never clash. */
    function prefixIds(markup, prefix) {
        return String(markup)
            .replace(/(\s)id="([^"]+)"/g, function (m, s, id) { return s + 'id="' + prefix + id + '"'; })
            .replace(/url\(#([^)]+)\)/g, function (m, id) { return 'url(#' + prefix + id + ')'; })
            .replace(/(\shref=")#([^"]+)"/g, function (m, a, id) { return a + '#' + prefix + id + '"'; })
            .replace(/(\sxlink:href=")#([^"]+)"/g, function (m, a, id) { return a + '#' + prefix + id + '"'; });
    }

    // The motions. Each is CSS inside the picture. Under reduced motion and in
    // print every motion stops and the still pose shows what it means: the
    // lamp on, the drops falling, the steam and the bubbles rising.
    var MOTION_CSS = [
        '@keyframes mv-blink{0%,45%{opacity:1}55%,95%{opacity:.12}100%{opacity:1}}',
        '@keyframes mv-pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.14);opacity:.8}}',
        '@keyframes mv-spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}',
        '@keyframes mv-sway{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(6deg)}}',
        '@keyframes mv-drip{0%{transform:translate(0px,0px) scale(.2);opacity:0}' +
            '15%{transform:translate(0px,0px) scale(1);opacity:1}30%{transform:translate(0px,1px) scale(1);opacity:1}' +
            '85%{transform:translate(0px,58px) scale(1);opacity:1}100%{transform:translate(0px,68px) scale(.9);opacity:0}}',
        '@keyframes mv-steam{0%{transform:translate(0px,0px) scale(.4);opacity:0}20%{opacity:.95}' +
            '100%{transform:translate(8px,-64px) scale(1.7);opacity:0}}',
        '@keyframes mv-bubble{0%{transform:translate(0px,0px) scale(.4);opacity:0}15%{opacity:1}' +
            '50%{transform:translate(3px,-26px) scale(.9)}85%{opacity:1}100%{transform:translate(-2px,-52px) scale(1.1);opacity:0}}',
        '.mv-m-blink .mv-part{animation:mv-blink 1.2s linear infinite}',
        '.mv-m-pulse .mv-part{transform-box:fill-box;transform-origin:50% 50%;animation:mv-pulse 1.3s ease-in-out infinite}',
        '.mv-m-spin .mv-part{transform-box:fill-box;transform-origin:50% 50%;animation:mv-spin 1.4s linear infinite}',
        '.mv-m-sway .mv-part{transform-box:fill-box;transform-origin:50% 100%;animation:mv-sway 2.6s ease-in-out infinite}',
        // An object's own pivot, for pulse and sway; after the motions so it wins.
        Object.keys(PIVOTS).map(function (k) { return '.mv-p-' + k + ' .mv-part{transform-origin:' + PIVOTS[k] + '}'; }).join(''),
        '.mv-drop{transform-box:fill-box;transform-origin:50% 0%;animation:mv-drip 1.6s ease-in infinite}',
        '.mv-d2{animation-delay:-.8s}',
        '.mv-puff{transform-box:fill-box;transform-origin:50% 50%;animation:mv-steam 2.4s ease-out infinite}',
        '.mv-s2{animation-delay:-.8s}.mv-s3{animation-delay:-1.6s}',
        '.mv-bub{transform-box:fill-box;transform-origin:50% 50%;animation:mv-bubble 2s ease-in infinite}',
        '.mv-b2{animation-delay:-.5s}.mv-b3{animation-delay:-1s}.mv-b4{animation-delay:-1.5s}',
        '@media (prefers-reduced-motion:reduce),print{.mv-o,.mv-o *{animation:none!important}' +
            '.mv-d1{transform:translate(0px,3px)}.mv-d2{transform:translate(0px,30px)}' +
            '.mv-s1{transform:translate(0px,-8px) scale(.8)}.mv-s2{transform:translate(4px,-28px) scale(1.15)}' +
            '.mv-s3{transform:translate(8px,-50px) scale(1.5)}' +
            '.mv-b1{transform:translate(0px,-6px)}.mv-b2{transform:translate(0px,-20px)}' +
            '.mv-b3{transform:translate(0px,-34px)}.mv-b4{transform:translate(0px,-46px)}}'
    ].join('');

    var DROP = 'M0 0C-6 10-6 16 0 16C6 16 6 10 0 0Z';

    // Drops, puffs and bubbles start at the object's emit point and scale with
    // the object, so they look the same at any size.
    function particleGroup(def, vb, motion, attrs, inner) {
        var e = (def && def.emit) || EMIT_DEFAULT[motion];
        var x = vb[0] + e[0] * vb[2];
        var y = vb[1] + e[1] * vb[3];
        var k = vb[3] / 120;
        return '<g transform="translate(' + n(x) + ' ' + n(y) + ') scale(' + n(k) + ')" ' + attrs + '>' + inner + '</g>';
    }

    function particles(def, vb, motion) {
        if (motion === 'drip') {
            return particleGroup(def, vb, motion, 'fill="#5fb0d6" stroke="#2f7ea6" stroke-width="1.2"',
                '<path class="mv-drop mv-d1" d="' + DROP + '"/><path class="mv-drop mv-d2" d="' + DROP + '"/>');
        }
        if (motion === 'steam') {
            // Pale puffs with a soft outline, so they show on light walls and dark ones.
            return particleGroup(def, vb, motion, 'fill="#eef3f6" stroke="#9fb0bb" stroke-width="1.5" opacity=".9"',
                '<ellipse class="mv-puff mv-s1" rx="9" ry="7"/><ellipse class="mv-puff mv-s2" rx="9" ry="7"/>' +
                '<ellipse class="mv-puff mv-s3" rx="9" ry="7"/>');
        }
        if (motion === 'bubbles') {
            return particleGroup(def, vb, motion, 'fill="#ffffff" fill-opacity=".45" stroke="#3d8fb5" stroke-width="1.3"',
                '<circle class="mv-bub mv-b1" cx="-6" r="4"/><circle class="mv-bub mv-b2" cx="4" r="3"/>' +
                '<circle class="mv-bub mv-b3" r="5"/><circle class="mv-bub mv-b4" cx="7" r="3.5"/>');
        }
        return '';
    }

    /** One object's drawing with its motion, ids prefixed. */
    function objectBody(def, parsed, motion, prefix) {
        var markup = prefixIds(tidy(parsed.inner), prefix);
        if (markup.indexOf('class="mv-part"') === -1) markup = '<g class="mv-part">' + markup + '</g>';
        var m = MOTIONS.indexOf(motion) > 0 ? motion : 'none';
        var cls = '';
        if (PART_MOTIONS[m]) {
            cls = 'mv-m-' + m;
            // A pulse grows and a sway turns about the object's own pivot.
            if ((m === 'pulse' || m === 'sway') && def && def.pivot && PIVOTS[def.pivot]) cls += ' mv-p-' + def.pivot;
        }
        return '<g' + (cls ? ' class="' + cls + '"' : '') + '>' + markup + '</g>' + particles(def, parsed.viewBox, m);
    }

    function rootOpen(x, y, w, h) {
        return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
            'viewBox="' + n(x) + ' ' + n(y) + ' ' + n(w) + ' ' + n(h) + '" width="' + n(w) + '" height="' + n(h) + '">' +
            '<style>' + MOTION_CSS + '</style>';
    }

    /** The joined picture: background, then each object in order, top last. */
    function composeScene(opts) {
        var W = Number(opts && opts.width);
        var H = Number(opts && opts.height);
        if (!(W > 0 && H > 0)) throw new Error('the scene needs a width and a height');
        var base = (opts && opts.base) || {};
        var out = [rootOpen(0, 0, W, H)];
        if (base.svg) {
            var b = parseSvg(base.svg);
            out.push('<svg class="mv-base" data-src="' + attr(base.src || '') + '" x="0" y="0" width="' + n(W) +
                '" height="' + n(H) + '" viewBox="' + b.viewBox.map(n).join(' ') + '" preserveAspectRatio="none">' +
                prefixIds(tidy(b.inner), 'b-') + '</svg>');
        } else if (base.href) {
            if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(base.href)) {
                throw new Error('the photo must be an embedded JPEG, PNG or WebP');
            }
            out.push('<image class="mv-base" x="0" y="0" width="' + n(W) + '" height="' + n(H) +
                '" preserveAspectRatio="none" xlink:href="' + base.href + '"/>');
        } else {
            throw new Error('the scene needs a background');
        }
        (opts.objects || []).slice(0, MAX_OBJECTS).forEach(function (p, i) {
            var parsed = parseSvg(p.svg);
            var vb = parsed.viewBox;
            var w = clamp(Number(p.w) || 15, MIN_W, MAX_W) / 100 * W;
            var h = w * vb[3] / vb[2];
            var x = clamp(Number(p.x), 0, 100) / 100 * W - w / 2;
            var y = clamp(Number(p.y), 0, 100) / 100 * H - h / 2;
            out.push('<svg class="mv-o" data-obj="' + attr((p.def && p.def.key) || '') + '" x="' + n(x) + '" y="' + n(y) +
                '" width="' + n(w) + '" height="' + n(h) + '" viewBox="' + vb.map(n).join(' ') + '" overflow="visible">' +
                objectBody(p.def, parsed, p.motion, 'o' + (i + 1) + '-') + '</svg>');
        });
        out.push('</svg>');
        return out.join('');
    }

    /** One object alone with its motion, with PREVIEW_PAD of room on every side. */
    function composePreview(def, svg, motion) {
        var parsed = parseSvg(svg);
        var vb = parsed.viewBox;
        var pad = PREVIEW_PAD * Math.max(vb[2], vb[3]);
        return rootOpen(vb[0] - pad, vb[1] - pad, vb[2] + 2 * pad, vb[3] + 2 * pad) +
            '<g class="mv-o">' + objectBody(def, parsed, motion, 'p-') + '</g></svg>';
    }

    /**
     * A data URL that is safe anywhere a URL goes: in img.src, and inside the
     * double-quoted src="" the print kit writes into its page. Everything but
     * letters, digits and a few plain marks is percent-encoded; percent
     * (not base64) keeps an embedded photo's base64 at its own size.
     */
    function toDataUrl(svg) {
        var s = String(svg).replace(/[\r\n\t]+/g, ' ');
        return 'data:image/svg+xml;charset=utf-8,' + s.replace(
            /[\uD800-\uDBFF][\uDC00-\uDFFF]|[^A-Za-z0-9\-._~!$()*+,;=:@/?]/g,
            function (c) { return c === "'" ? '%27' : encodeURIComponent(c); });
    }

    function fromDataUrl(url) {
        var s = String(url || '');
        var comma = s.indexOf(',');
        if (s.indexOf('data:image/svg+xml') !== 0 || comma < 0) return '';
        var head = s.slice(0, comma);
        var body = s.slice(comma + 1);
        try {
            if (/;base64$/i.test(head)) {
                return decodeURIComponent(Array.prototype.map.call(global.atob(body), function (c) {
                    return '%' + ('0' + c.charCodeAt(0).toString(16)).slice(-2);
                }).join(''));
            }
            return decodeURIComponent(body);
        } catch (e) { return ''; }
    }

    /** The photo embedded as the background of a joined picture, or ''. */
    function baseHref(svg) {
        var m = /<image class="mv-base"[^>]*?\sxlink:href="(data:image\/[^"]+)"/.exec(String(svg || ''));
        return m ? m[1] : '';
    }

    /** The library scene a joined picture was drawn on, or ''. */
    function baseSrc(svg) {
        var m = /<svg class="mv-base" data-src="([^"]*)"/.exec(String(svg || ''));
        return m ? m[1].replace(/&amp;/g, '&') : '';
    }

    /**
     * Text as the pool's search compares it: lower case, without accents
     * (Greek tonos and dialytika too), final sigma as sigma, single spaces.
     * So a Greek name is found typed with or without accents, in any case.
     */
    function foldText(s) {
        var t = String(s == null ? '' : s).toLowerCase();
        if (typeof t.normalize === 'function') t = t.normalize('NFD').replace(/[̀-ͯ]/g, '');
        return t.replace(/ς/g, 'σ').replace(/\s+/g, ' ').trim();
    }

    /** True when every word of the query is part of the object's English or Greek name. */
    function matchesQuery(def, query) {
        var words = foldText(query).split(' ').filter(Boolean);
        if (!words.length) return true;
        var name = (def && def.name) || {};
        var hay = foldText((name.en || '') + ' ' + (name.el || ''));
        return words.every(function (w) { return hay.indexOf(w) !== -1; });
    }

    /** Placed objects from stored data: known shape only, numbers held in range. */
    function tidyPlaced(list) {
        if (!Array.isArray(list)) return [];
        return list.filter(function (o) {
            return o && typeof o === 'object' && isText(o.pack) && ID_RE.test(o.pack) && isText(o.id) && ID_RE.test(o.id);
        }).slice(0, MAX_OBJECTS).map(function (o) {
            return {
                pack: o.pack,
                id: o.id,
                x: Math.round(clamp(isNum(o.x) ? o.x : 50, 0, 100) * 10) / 10,
                y: Math.round(clamp(isNum(o.y) ? o.y : 50, 0, 100) * 10) / 10,
                w: Math.round(clamp(isNum(o.w) ? o.w : 15, MIN_W, MAX_W) * 10) / 10,
                motion: MOTIONS.indexOf(o.motion) !== -1 ? o.motion : 'none'
            };
        });
    }

    global.ObjectPool = {
        MOTIONS: MOTIONS.slice(),
        PIVOTS: Object.keys(PIVOTS),
        MAX_OBJECTS: MAX_OBJECTS,
        MAX_IMAGE_CHARS: MAX_IMAGE_CHARS,
        PREVIEW_PAD: PREVIEW_PAD,
        MIN_W: MIN_W,
        MAX_W: MAX_W,
        validatePool: validatePool,
        objectPath: objectPath,
        loadPools: loadPools,
        loadSvg: loadSvg,
        parseSvg: parseSvg,
        prefixIds: prefixIds,
        composeScene: composeScene,
        composePreview: composePreview,
        toDataUrl: toDataUrl,
        fromDataUrl: fromDataUrl,
        baseHref: baseHref,
        baseSrc: baseSrc,
        tidyPlaced: tidyPlaced,
        foldText: foldText,
        matchesQuery: matchesQuery
    };
})(typeof window !== 'undefined' ? window : this);
