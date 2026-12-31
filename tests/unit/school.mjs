/**
 * A school in an in-memory Firestore, for the tests of what a teacher's page
 * makes of a whole programme: it filters, orders and limits as the queries ask,
 * and counts the documents it hands out (a query that finds none costs one).
 */
export const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();
export const iso = (ms) => new Date(ms).toISOString();
const stamp = (ms) => ({ toMillis: () => ms });

/** A school: classes of seven teams of four phones, a lesson a week. */
export function school() {
    const docs = { sessions: new Map(), events: new Map(), teacherClasses: new Map(), teacherConditions: new Map(),
        paperProgress: new Map(), teams: new Map(), classLeaderboards: new Map(), gradingDecisions: new Map(), teachers: new Map() };
    const s = {
        docs,
        classes: (uid, ...list) => docs.teacherClasses.set(uid, { classes: list.map(([specId, name]) => ({ specId, name })) }),
        lesson(week, specId, className, { uid = 'me', teams = 7, prefix = specId } = {}) {
            const start = NOW - (10 - week) * 7 * DAY - 2 * 60 * 60 * 1000 + Number(specId.slice(1)) * 60000;
            for (let t = 1; t <= teams; t++) for (let phone = 0; phone < 4; phone++) {
                const id = `${uid}-${specId}-w${week}-t${t}-p${phone}`;
                docs.sessions.set(id, { sessionId: id, participantId: `${uid}-${specId}-t${t}-p${phone}`, teacherUid: uid, classId: specId, className,
                    teamId: `${uid}-${specId}-T${t}`, teamName: `${prefix} Team ${t}`, scenarioId: `hvac-refrigeration-0${week}`,
                    startTime: iso(start + t * 4000 + phone * 1000), savedAt: stamp(start + 60 * 60 * 1000) });
                docs.events.set(id + '-e', { sessionId: id, teacherUid: uid, eventId: id + '-e',
                    timestamp: iso(start + 30 * 60 * 1000 + t * 4000 + phone * 1000),
                    ...(phone ? { eventType: 'decision_vote', data: { role: 'critic' } }
                        : { eventType: 'writing_submission', data: { locationIndex: 0, wordCount: 100 } }) });
            }
        },
    };
    return s;
}

/** Three classes of 28 for eight weeks: 672 sessions. */
export function threeClasses({ weeks = 8 } = {}) {
    const s = school();
    s.classes('me', ['C01', '3A'], ['C02', '3B'], ['C03', '3C']);
    for (let w = 1; w <= weeks; w++) for (const [id, name] of [['C01', '3A'], ['C02', '3B'], ['C03', '3C']]) s.lesson(w, id, name);
    return s;
}

/**
 * Firestore over that school. `fail` refuses, with that code, the reads of a
 * class by its id and of the sessions that a full window leaves out; what they
 * cost is in `reads.history` too.
 */
export function firestoreOf(s, { fail = null } = {}) {
    const reads = { sessions: 0, history: 0, events: 0 };
    const writes = [];
    const val = (v) => (v && v.toMillis ? v.toMillis() : v);
    const query = (name, st = { where: [] }) => ({
        where: (f, op, v) => query(name, { ...st, where: [...st.where, [f, op, v]] }),
        orderBy: (f, dir = 'asc') => query(name, { ...st, order: [f, dir] }),
        startAfter: (doc) => query(name, { ...st, after: doc.id }),
        limit: (n) => query(name, { ...st, limit: n }),
        get: async () => {
            const history = name === 'sessions' && st.where.some(([f, op]) => f === 'classId' || (f === 'startTime' && op === '<='));
            if (history && fail) throw Object.assign(new Error('refused'), { code: fail });
            let rows = [...s.docs[name]].filter(([, d]) => st.where.every(([f, op, v]) =>
                op === '==' ? d[f] === v : op === '>' ? val(d[f]) > v : op === '>=' ? val(d[f]) >= v : val(d[f]) <= v));
            if (st.order) {
                const [f, dir] = st.order;
                rows.sort((a, b) => (val(a[1][f]) < val(b[1][f]) ? -1 : 1) * (dir === 'desc' ? -1 : 1));
            }
            if (st.after) rows = rows.slice(rows.findIndex(([id]) => id === st.after) + 1);
            rows = rows.slice(0, st.limit ?? Infinity);
            const cost = Math.max(1, rows.length);
            if (name in reads) reads[name] += cost;
            if (history) reads.history += cost;
            return { size: rows.length, empty: !rows.length, docs: rows.map(([id, d]) => ({ id, data: () => ({ ...d }) })) };
        },
        doc: (id) => ({
            get: async () => ({ exists: s.docs[name].has(id), data: () => s.docs[name].get(id) }),
            set: async (d) => { s.docs[name].set(id, d); writes.push(id); },
            delete: async () => { s.docs[name].delete(id); },
        }),
    });
    return { db: { collection: (name) => query(name) }, reads, writes };
}
