/* ============================================================
   template-block-editor.js — block builder for scaffolding templates
   --------------------------------------------------------------
   Teachers author the HIGH-scaffolding "fill-in" template as raw text
   (HEADINGS, "Label: ___" fields, "[ ] item" checkboxes, sentence
   starters with ___). Typing that by hand is error-prone and the student
   UI looks bad when the structure is off. The module adds an OPT-IN block editor
   over an existing <textarea>: a "Text / Blocks" toggle (default Text, so
   nothing changes unless the teacher opts in), with add / reorder
   (drag + ↑↓) / remove of typed blocks. It serialises to the SAME text the
   student app already parses (app.js renderStructuredTemplate), so there's
   no new data model and no new rendering path.

   API:  TemplateBlockEditor.attach(textareaEl)
   Pure helpers (TemplateBlockEditor.parse / serialize) are exported so they
   can be unit-tested.
   ============================================================ */
(function () {
    'use strict';

    // ── parse / serialize (pure, round-trippable) ──────────────────────────
    function parseLine(line) {
        const trimmed = line.trim();
        if (trimmed === '') return { type: 'spacer' };
        const cb = /^\[([ xX])\]\s?(.*)$/.exec(trimmed);
        if (cb) return { type: 'checkbox', checked: cb[1].toLowerCase() === 'x', label: cb[2] };
        // "Label: ___" — a field is a label followed by a single trailing blank.
        const fld = /^(.+?):\s*_{3,}\s*$/.exec(line);
        if (fld) return { type: 'field', label: fld[1].trim() };
        if (line.indexOf('___') !== -1) return { type: 'sentence', text: line };
        return { type: 'heading', text: line };
    }
    function parse(text) {
        return String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n').map(parseLine);
    }
    function serializeBlock(b) {
        switch (b.type) {
            case 'spacer':   return '';
            case 'checkbox': return '[' + (b.checked ? 'x' : ' ') + '] ' + (b.label || '');
            case 'field':    return (b.label || '') + ': ___';
            case 'sentence': return b.text || '';
            case 'heading':  return b.text || '';
            default:         return b.text || '';
        }
    }
    function serialize(blocks) {
        return (blocks || []).map(serializeBlock).join('\n');
    }

    // ── styles (injected once) ─────────────────────────────────────────────
    function ensureStyle() {
        if (document.getElementById('tbe-style')) return;
        const st = document.createElement('style');
        st.id = 'tbe-style';
        st.textContent = [
            '.tbe-wrap{border:1px solid #E2C3C1;border-radius:8px;background:#fff;margin-top:6px;overflow:hidden;}',
            '.tbe-toggle{display:flex;gap:4px;padding:6px;background:#F7F2F1;border-bottom:1px solid #EAD9D7;}',
            '.tbe-toggle button{flex:0 0 auto;border:1px solid #E2C3C1;background:#fff;color:#8E2F26;border-radius:6px;padding:4px 12px;font:inherit;font-size:0.78rem;font-weight:600;cursor:pointer;}',
            '.tbe-toggle button.on{background:#8E2F26;color:#fff;border-color:#8E2F26;}',
            '.tbe-add{display:flex;flex-wrap:wrap;gap:6px;padding:8px;border-bottom:1px dashed #EAD9D7;}',
            '.tbe-add button{border:1px dashed #C9928C;background:#FCF7F6;color:#8E2F26;border-radius:6px;padding:4px 10px;font:inherit;font-size:0.76rem;cursor:pointer;}',
            '.tbe-add button:hover{background:#F6E9E7;}',
            '.tbe-list{padding:8px;display:flex;flex-direction:column;gap:6px;max-height:420px;overflow-y:auto;}',
            '.tbe-row{display:flex;align-items:center;gap:8px;border:1px solid #ECEFF3;border-radius:8px;padding:7px 9px;background:#fff;}',
            '.tbe-row.tbe-drag-over{border-color:#8E2F26;box-shadow:0 0 0 2px rgba(142,47,38,.15);}',
            '.tbe-row.tbe-spacer{background:#F7F8FA;border-style:dashed;color:#57626E;font-size:0.78rem;justify-content:center;}',
            '.tbe-handle{cursor:grab;color:#B6BDC6;font-size:1.05rem;line-height:1;user-select:none;flex:none;}',
            '.tbe-tag{flex:none;font-size:0.75rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#8E2F26;background:#F6E9E7;border-radius:4px;padding:2px 6px;min-width:62px;text-align:center;}',
            '.tbe-row input[type=text]{flex:1;min-width:0;border:1px solid #D8DEE5;border-radius:6px;padding:5px 8px;font:inherit;font-size:0.85rem;}',
            '.tbe-blank{flex:none;font-family:monospace;color:#8E2F26;background:#F6E9E7;border-radius:4px;padding:2px 8px;font-size:0.8rem;}',
            '.tbe-mini{flex:none;border:1px solid #D8DEE5;background:#fff;color:#5B6470;border-radius:6px;width:26px;height:26px;line-height:1;font-size:0.9rem;cursor:pointer;padding:0;}',
            '.tbe-mini:hover{background:#F2F4F7;}',
            '.tbe-mini.tbe-del{color:#B3261E;border-color:#E2C3C1;}',
            '.tbe-hint{font-size:0.75rem;color:#57626E;padding:0 8px 8px;}',
            // On a phone the text gets a line of its own: beside the type's
            // name and the buttons it had no room left.
            '@media (max-width:600px){.tbe-row{flex-wrap:wrap;}.tbe-row input[type=text]{flex:1 1 100%;}}'
        ].join('');
        document.head.appendChild(st);
    }

    // Labels resolve through the page's i18n at RENDER time, not module
    // load (the i18n applier loads after the module) — the block editor
    // rendered English-only on the Greek hub.
    function tbeT(key, fallback) {
        return (typeof window.i18nT === 'function') ? window.i18nT(key, fallback) : fallback;
    }

    const TYPE_META = {
        heading:  { tagKey: 'hub.tbe.tag.heading',  tag: 'Heading',  addKey: 'hub.tbe.add.heading',  add: '+ Heading' },
        field:    { tagKey: 'hub.tbe.tag.field',    tag: 'Field',    addKey: 'hub.tbe.add.field',    add: '+ Field' },
        sentence: { tagKey: 'hub.tbe.tag.sentence', tag: 'Sentence', addKey: 'hub.tbe.add.sentence', add: '+ Sentence' },
        checkbox: { tagKey: 'hub.tbe.tag.checkbox', tag: 'Checkbox', addKey: 'hub.tbe.add.checkbox', add: '+ Checkbox' },
        spacer:   { tagKey: 'hub.tbe.tag.spacer',   tag: 'Blank',    addKey: 'hub.tbe.add.spacer',   add: '+ Blank line' }
    };

    const attached = [];

    function attach(textarea) {
        if (!textarea || textarea.dataset.tbeAttached === '1') return;
        ensureStyle();
        textarea.dataset.tbeAttached = '1';

        const wrap = document.createElement('div');
        wrap.className = 'tbe-wrap';
        const ctx = { textarea, blocks: [], mode: 'text', dragFrom: -1, wrap: wrap };
        // Reachable from outside, so a caller that replaces .value can tell us
        // (see resync at the foot of the file).
        textarea.__tbeCtx = ctx;

        // toggle bar
        const toggle = document.createElement('div');
        toggle.className = 'tbe-toggle';
        const btnText = mkBtn(() => setMode(ctx, 'text'));
        const btnBlocks = mkBtn(() => setMode(ctx, 'blocks'));
        toggle.appendChild(btnText); toggle.appendChild(btnBlocks);
        ctx.btnText = btnText; ctx.btnBlocks = btnBlocks;

        // block panel (add toolbar + list)
        const panel = document.createElement('div');
        panel.style.display = 'none';
        const addBar = document.createElement('div');
        addBar.className = 'tbe-add';
        ctx.addButtons = ['heading', 'field', 'sentence', 'checkbox', 'spacer'].map(type => {
            const btn = addBar.appendChild(mkBtn(() => addBlock(ctx, type)));
            return { type, btn };
        });
        const list = document.createElement('div');
        list.className = 'tbe-list';
        const hint = document.createElement('div');
        hint.className = 'tbe-hint';
        panel.appendChild(addBar); panel.appendChild(list); panel.appendChild(hint);
        ctx.panel = panel; ctx.list = list; ctx.hint = hint;
        attached.push(ctx);
        label(ctx);

        // mount: insert the wrap right after the textarea, move the textarea inside it
        textarea.parentNode.insertBefore(wrap, textarea.nextSibling);
        wrap.appendChild(toggle);
        wrap.appendChild(textarea);     // textarea lives inside the wrap (text mode)
        wrap.appendChild(panel);

        setMode(ctx, 'text');
        return ctx;
    }

    function mkBtn(onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.addEventListener('click', onClick);
        return b;
    }

    // The words around the rows. The rows carry their own (rowFor).
    function label(ctx) {
        ctx.btnText.textContent = tbeT('hub.tbe.text', '📝 Text');
        ctx.btnBlocks.textContent = tbeT('hub.tbe.blocks', '🧱 Blocks');
        ctx.addButtons.forEach(({ type, btn }) => { btn.textContent = tbeT(TYPE_META[type].addKey, TYPE_META[type].add); });
        ctx.hint.textContent = tbeT('hub.tbe.hint', 'Drag ⠿ or use ↑↓ to reorder. A Field shows students a blank to fill; a Sentence can contain ___ where they write.');
    }

    /** After a language switch: every editor on the page in the new language. */
    function relabel() {
        attached.forEach(ctx => {
            label(ctx);
            if (ctx.mode === 'blocks') render(ctx);
        });
    }

    function setMode(ctx, mode) {
        if (mode === 'blocks') {
            // entering blocks → parse the current textarea text
            ctx.blocks = parse(ctx.textarea.value);
            ctx.mode = 'blocks';
            ctx.textarea.style.display = 'none';
            ctx.panel.style.display = '';
            render(ctx);
        } else {
            // leaving blocks → make sure the textarea reflects the blocks
            if (ctx.mode === 'blocks') sync(ctx);
            ctx.mode = 'text';
            ctx.panel.style.display = 'none';
            ctx.textarea.style.display = '';
        }
        ctx.btnText.classList.toggle('on', ctx.mode === 'text');
        ctx.btnBlocks.classList.toggle('on', ctx.mode === 'blocks');
    }

    // serialise blocks → textarea, and fire 'input' so existing autosave/listeners run
    function sync(ctx) {
        ctx.textarea.value = serialize(ctx.blocks);
        try { ctx.textarea.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    }

    function addBlock(ctx, type) {
        const b = { type: type };
        if (type === 'field' || type === 'checkbox') b.label = '';
        if (type === 'sentence') b.text = '___';
        if (type === 'heading') b.text = '';
        if (type === 'checkbox') b.checked = false;
        ctx.blocks.push(b);
        sync(ctx); render(ctx);
    }

    function move(ctx, from, to) {
        if (to < 0 || to >= ctx.blocks.length) return;
        const [b] = ctx.blocks.splice(from, 1);
        ctx.blocks.splice(to, 0, b);
        sync(ctx); render(ctx);
    }

    function render(ctx) {
        const list = ctx.list;
        list.innerHTML = '';
        ctx.blocks.forEach((b, i) => list.appendChild(rowFor(ctx, b, i)));
    }

    function rowFor(ctx, b, i) {
        const row = document.createElement('div');
        row.className = 'tbe-row' + (b.type === 'spacer' ? ' tbe-spacer' : '');
        row.draggable = true;
        row.addEventListener('dragstart', () => { ctx.dragFrom = i; });
        row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('tbe-drag-over'); });
        row.addEventListener('dragleave', () => row.classList.remove('tbe-drag-over'));
        row.addEventListener('drop', (e) => {
            e.preventDefault(); row.classList.remove('tbe-drag-over');
            if (ctx.dragFrom > -1 && ctx.dragFrom !== i) move(ctx, ctx.dragFrom, i);
            ctx.dragFrom = -1;
        });

        const handle = document.createElement('span');
        handle.className = 'tbe-handle'; handle.textContent = '⠿'; handle.title = tbeT('hub.tbe.drag', 'Drag to reorder');
        row.appendChild(handle);

        if (b.type === 'spacer') {
            const lbl = document.createElement('span');
            lbl.style.flex = '1'; lbl.textContent = tbeT('hub.tbe.blankLine', '— blank line —');
            row.appendChild(lbl);
        } else {
            const tag = document.createElement('span');
            tag.className = 'tbe-tag'; tag.textContent = tbeT(TYPE_META[b.type].tagKey, TYPE_META[b.type].tag);
            row.appendChild(tag);

            if (b.type === 'checkbox') {
                const cbx = document.createElement('input');
                cbx.type = 'checkbox'; cbx.checked = !!b.checked; cbx.title = tbeT('hub.tbe.prechecked', 'Pre-checked?');
                cbx.addEventListener('change', () => { b.checked = cbx.checked; sync(ctx); });
                row.appendChild(cbx);
            }

            const input = document.createElement('input');
            input.type = 'text';
            input.value = (b.type === 'field' || b.type === 'checkbox') ? (b.label || '') : (b.text || '');
            input.placeholder = b.type === 'field' ? tbeT('hub.tbe.ph.field', 'Field label (e.g. Patient Name)')
                : b.type === 'heading' ? tbeT('hub.tbe.ph.heading', 'Heading (e.g. OBSERVATIONS:)')
                : b.type === 'checkbox' ? tbeT('hub.tbe.ph.checkbox', 'Checklist item')
                : tbeT('hub.tbe.ph.sentence', 'Sentence — use ___ where students write');
            input.addEventListener('input', () => {
                if (b.type === 'field' || b.type === 'checkbox') b.label = input.value;
                else b.text = input.value;
                sync(ctx);
            });
            row.appendChild(input);

            if (b.type === 'field') {
                const blank = document.createElement('span');
                blank.className = 'tbe-blank'; blank.textContent = '___';
                row.appendChild(blank);
            }
            if (b.type === 'sentence') {
                const ins = document.createElement('button');
                ins.type = 'button'; ins.className = 'tbe-mini'; ins.textContent = '＿'; ins.title = tbeT('hub.tbe.insertBlank', 'Insert a blank (___)');
                ins.addEventListener('click', () => {
                    b.text = (b.text || '') + (b.text && !/\s$/.test(b.text) ? ' ' : '') + '___';
                    sync(ctx); render(ctx);
                });
                row.appendChild(ins);
            }
        }

        const up = document.createElement('button');
        up.type = 'button'; up.className = 'tbe-mini'; up.textContent = '↑'; up.title = tbeT('hub.tbe.up', 'Move up');
        up.addEventListener('click', () => move(ctx, i, i - 1));
        const down = document.createElement('button');
        down.type = 'button'; down.className = 'tbe-mini'; down.textContent = '↓'; down.title = tbeT('hub.tbe.down', 'Move down');
        down.addEventListener('click', () => move(ctx, i, i + 1));
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'tbe-mini tbe-del'; del.textContent = '×'; del.title = tbeT('hub.tbe.remove', 'Remove');
        del.addEventListener('click', () => { ctx.blocks.splice(i, 1); sync(ctx); render(ctx); });
        row.appendChild(up); row.appendChild(down); row.appendChild(del);

        return row;
    }

    /**
     * A caller that sets `textarea.value` programmatically (the hub
     * loading a DIFFERENT scenario into the same editor) must say so.
     *
     * ctx.blocks is re-parsed in exactly one place: entering blocks mode. A
     * teacher who was already in blocks mode, then opened another scenario,
     * kept looking at the PREVIOUS scenario's rows over the new text — and the
     * next edit called sync(), serialising those rows back into the textarea.
     * Save then wrote one scenario's HIGH-scaffolding template into another.
     *
     * A no-op in text mode, so the default path is untouched.
     */
    function resync(textarea) {
        const ctx = textarea && textarea.__tbeCtx;
        if (!ctx || ctx.mode !== 'blocks') return;
        ctx.blocks = parse(ctx.textarea.value);
        render(ctx);
    }

    window.TemplateBlockEditor = { attach: attach, parse: parse, serialize: serialize, resync: resync, relabel: relabel };
}());
