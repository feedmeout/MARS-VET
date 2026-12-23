import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withMV } from './source.mjs';

export function loadCards(...modules) {
    const timers = [];
    function element(tag) {
        const attrs = new Map();
        const handlers = {};
        const fields = {};
        const el = {
            tagName: tag.toUpperCase(), children: [], style: {}, innerHTML: '',
            get parentElement() { return el.parentNode; },
            get firstChild() { return el.children[0] || null; },
            get isConnected() { return el === document.body || !!el.parentNode?.isConnected; },
            setAttribute(k, v) { attrs.set(k, String(v)); },
            hasAttribute(k) { return attrs.has(k); },
            getAttribute(k) { return attrs.get(k) ?? null; },
            removeAttribute(k) { attrs.delete(k); },
            insertBefore(child, ref) {
                child.remove();
                el.children.splice(ref ? el.children.indexOf(ref) : el.children.length, 0, child);
                child.parentNode = el;
                return child;
            },
            appendChild(child) { return el.insertBefore(child, null); },
            append(...items) { items.forEach(el.appendChild); },
            after(child) { el.parentNode.insertBefore(child, el.parentNode.children[el.parentNode.children.indexOf(el) + 1]); },
            remove() {
                if (el.parentNode) el.parentNode.children.splice(el.parentNode.children.indexOf(el), 1);
                el.parentNode = null;
            },
            contains(node) { return node === el || el.children.some(c => c.contains(node)); },
            focus() { document.activeElement = el; },
            scrollIntoView(options) { el.scrolled = options; },
            closest() { return null; },
            matches() { return false; },
            addEventListener(k, fn) { (handlers[k] ||= new Set()).add(fn); },
            removeEventListener(k, fn) { handlers[k]?.delete(fn); },
            fire(k, event = {}) {
                for (const fn of [...(handlers[k] || [])]) fn({ target: el, preventDefault() {}, stopPropagation() {}, ...event });
            },
            querySelector(sel) {
                if (sel === '.screen.active') return screen;
                if (sel === 'button' && el.innerHTML.includes('<button')) return fields.button ||= el.appendChild(element('button'));
                if (!['.mv-dialog-input', '.mv-dialog-note', '[data-act="ok"]', '[data-act="cancel"]', '[data-act="other"]'].includes(sel)) return null;
                if (!el.innerHTML.includes(sel.replace(/^[.[]|\]$/g, ''))) return null;
                if (!fields[sel]) fields[sel] = el.appendChild(element(sel.startsWith('[') ? 'button' : 'input'));
                return fields[sel];
            },
            querySelectorAll() { return Object.values(fields); },
        };
        return el;
    }
    const document = Object.assign(element('document'), {
        readyState: 'complete', createElement: element, head: element('head'), body: element('body'),
        getElementById(id) { return [...document.head.children, ...document.body.children, ...screen.children].find(e => e.id === id); },
    });
    const app = document.body.appendChild(element('div'));
    app.id = 'app';
    const screen = app.appendChild(element('div'));
    const opener = screen.appendChild(element('button'));
    opener.focus();
    const ctx = { document, console, setTimeout(fn, ms) { timers.push({ fn, ms }); }, clearTimeout() {} };
    ctx.MutationObserver = class { constructor(fn) { ctx.mutate = fn; } observe() {} disconnect() {} };
    ctx.window = ctx;
    withMV(ctx);
    for (const file of ['ui-dialogs', ...modules]) {
        vm.runInContext(readFileSync(new URL('../../ar-app/js/' + file + '.js', import.meta.url), 'utf8'), ctx);
    }
    return { ...ctx, screen, opener, timers, card: () => screen.firstChild };
}
