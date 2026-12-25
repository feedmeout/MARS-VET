import { hubSource, loadFn, loadUmd } from './source.mjs';

const hub = hubSource();
const noop = () => {};

export function sessionBatch() {
    const ops = [];
    return {
        update: (ref, data) => ops.push(() => ref.update(data)),
        set: (ref, data) => ops.push(() => ref.set(data)),
        commit: () => Promise.all(ops.map(write => write()))
    };
}

export function startLesson({ priorClass = 'B2', newClass = 'B3', confirms = true, update = noop, db: override, siteTime = null, prior = {}, saveClasses = noop, classRecord } = {}) {
    const updates = [], messages = [], confirmsAsked = [], warnings = [], published = [], saved = [];
    const docs = priorClass === newClass
        ? [{ id: 'sess_prior', ref: { id: 'sess_prior' }, data: () => ({ state: 'active', classId: 'C01' }) }] : [];
    const db = override === null ? null : {
        collection: () => ({ doc: id => ({ id, get: async () => classRecord() }), where: () => ({ get: async () => ({ docs }) }) }),
        batch: () => ({
            update: (ref, data) => updates.push({ id: ref.id, data }),
            set: (ref, data) => published.push(data),
            commit: async () => {
                if (published.length !== 1 || updates.length !== (prior.state === 'locked' && !confirmsAsked.length ? 0 : 1)) throw new Error('incomplete batch');
                if (updates.length) await update(updates[0].data);
            }
        })
    };
    const scope = {
        db, currentSession: { className: priorClass, sessionId: 'sess_prior', state: 'active', ...prior },
        SESSION_STATES: { ACTIVE: 'active', LOCKED: 'locked', ENDED: 'ended' }, window: { currentTeacher: { uid: 'teacher' } },
        console: { warn: m => warnings.push(m), error: m => warnings.push(m) },
        saveClasses,
        sessionAutoLockTimer: null, clearTimeout: noop, setTimeout: noop, getClasses: () => [],
        generateSessionCode: () => 'code', localStorage: { setItem(key, value) {
            if (key === 'marsvet-active-session') saved.push(JSON.parse(value));
        } },
        mcUpdateSessionUI: noop, startSessionUpdateInterval: noop, watchClassSessionDoc: noop,
        mvConfirm: async (msg, opts) => { confirmsAsked.push({ msg, opts }); return confirms; },
        mcShowSessionMessage: (msg, kind) => messages.push({ msg, kind }),
        hubT: (_k, fallback) => fallback, mcShownClassName: name => name,
        hubWithTimeout: loadFn(hub, 'hubWithTimeout'), HUB_SAVE_TIMEOUT_MS: 60
    };
    // The site's answer, which carries the right time (null: no answer). As in
    // Chrome 90 and Safari 15, there is no AbortSignal.timeout.
    if (siteTime !== null) scope.AppState = loadUmd('ar-app/js/app-state.js', {
        AbortController, AbortSignal: {}, setTimeout, clearTimeout,
        fetch: async () => ({ headers: { get: name => name === 'date' ? new Date(siteTime()).toUTCString() : null } }) }).AppState;
    scope._sessionWrite = loadFn(hub, '_sessionWrite', scope);
    scope.lessonRuns = loadFn(hub, 'lessonRuns', scope);
    const p = loadFn(hub, 'startClassSession', scope)({ className: newClass, scenarioId: 's', classId: 'C01' });
    return { p, updates, messages, confirmsAsked, warnings, published, saved };
}

// A single-device transaction reads the lesson this browser last saved.
export function lessonControls(storage) {
    const { AppState } = loadUmd('ar-app/js/app-state.js');
    const change = AppState.changeLesson;
    AppState.changeLesson = (db, session, fields) => {
        db.runTransaction = async cb => {
            const batch = sessionBatch();
            const data = () => JSON.parse(storage.getItem('marsvet-active-session') || '{"state":"active"}');
            await cb({ ...batch, get: async () => ({ exists: true, data }) });
            await batch.commit();
        };
        return change(db, session, fields);
    };
    return AppState;
}
