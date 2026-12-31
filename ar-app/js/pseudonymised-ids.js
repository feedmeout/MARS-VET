/**
 * MARS-VET Pseudonymised ID System
 *
 * Central module for managing pseudonymised research IDs.
 * All research-facing data (analytics, exports, stored records) must use
 * the pseudonymised IDs instead of internal random identifiers.
 *
 * Required ID Formats (caps are the MAX_* constants below):
 * - Students: S001–S500 (500 students max; paper arm: P_xxxxxxxx)
 * - Teams: T001–T150 (150 teams max)
 * - Classrooms: C01–C89 (89 classrooms; C00 is the Default Class sandbox)
 * - Schools: SCH1–SCH2 (2 schools)
 * - Teachers: TCH1–TCH2 (2 teachers)
 *
 * Storage: localStorage (local cache) + Firebase Firestore (shared state)
 */

const PseudonymisedIds = {
    STORAGE_KEY: 'marsvet_pseudonymised_ids',

    // The built-in testing sandbox ("Default Class") gets a FIXED, reserved
    // classroom id instead of an allocated C## one. Why: the normal C## ids are
    // handed out from a per-device counter (nextClassroomNum) in whatever order
    // classes are first touched, and that counter is wiped whenever the browser
    // storage is cleared. So the SAME "Default Class" could resolve to C01 on
    // one device (or before a storage clear) and C03 on another (or after) —
    // which would silently break the live session: the teacher's session.classId and
    // the student's seeded team.classId are both derived from
    // getClassroomPseudoId('Default Class'), and when those two derivations
    // happen in different counter states they disagree, so the student's
    // `classSessions where classId == teamClassId` query finds nothing and the
    // student sits on "Waiting for your teacher…" while the session is live.
    //
    // 'C00' is deterministic, identical on every device and across storage
    // clears, still matches CLASSROOM_ID_REGEX (so analytics/leaderboard treat
    // it as a valid classroom), and is NEVER auto-allocated because the counter
    // starts at 1 (first auto id is C01). It is therefore reserved exclusively
    // for the Default Class sandbox.
    DEFAULT_CLASSROOM_NAME: 'Default Class',
    DEFAULT_CLASSROOM_ID: 'C00',

    // Maximum counts per entity type.
    //
    // Originally sized for a single 80-student research cohort (4 sections
    // × 20 students in 2 schools). Raised to realistic deployment numbers
    // for real teaching use across multiple Greek lykeio grades and
    // multiple sections (e.g. Α/Β/Γ Λυκείου × several τμήματα). The ID
    // format regexes below still constrain the upper bound:
    //   S### → S001–S999   T### → T001–T999   C## → C01–C99
    //   SCH# → SCH1–SCH9   TCH# → TCH1–TCH9
    // Schools and teachers were at 2 each while nothing assigned either
    // pseudonym. Once every teacher's first hub sign-in reserved one
    // (ensureTeacherId), and every school a teacher names on their profile
    // reserves one (ensureSchoolId), 2 would have run out at the third — the
    // owner's own and the evaluation accounts sign in too — so both caps are
    // the 1-digit format's own bound, 9.
    MAX_STUDENTS: 500,    // ~25 sections × 20 students

    // Central-reservation tuning. Sized against the real burst: one
    // class signing in together, so ~30 devices contending on one counter.
    RESERVE_ATTEMPTS: 6,        // worst case ~4s of waiting, then provisional
    RESERVE_PROBES: 40,         // > a class, so one pass clears a full burst
                                // (firestore.rules counterMovedByClaim bounds a
                                // student's counter move by the same 40)
    RESERVE_BACKOFF_MS: 120,    // first retry lands somewhere in [0, 120)
    RESERVE_BACKOFF_MAX_MS: 2000,
    MAX_TEAMS: 150,       // ~25 sections × 6 teams
    MAX_CLASSROOMS: 89,   // every class a teacher ever made: a number is not
                          // used again, and C90 up is kept for the demo
    MAX_SCHOOLS: 9,       // the 1-digit SCH# format's bound (SCH1..SCH9)
    MAX_TEACHERS: 9,      // the 1-digit TCH# format's bound (TCH1..TCH9)

    // ID format regexes (format bound: S001–S999 / T001–T999 / C01–C99;
    // the MAX_* constants above are the operative caps)
    STUDENT_ID_REGEX: /^S\d{3}$/,
    TEAM_ID_REGEX: /^T\d{3}$/,
    CLASSROOM_ID_REGEX: /^C\d{2}$/,
    SCHOOL_ID_REGEX: /^SCH\d$/,
    TEACHER_ID_REGEX: /^TCH\d$/,

    // Deterministic paper-arm student id (e.g. "P_1f4a9c22"): minted from
    // the kiosk identity's own opaque key (opaqueLocalKey's FNV-1a hash of
    // the canonicalised class+name), so the SAME typed identity yields the
    // SAME code on every kiosk device and every wave. The positional P###
    // counter it replaces was device-local: two kiosks both minted P001 for
    // two different children (merging them in every analysis keyed on
    // student_id), while one child using two kiosks got two codes (her T1
    // and T2 rows never joined). Counter-minted P### codes already assigned
    // are kept — the never-re-key rule — so both shapes appear in exports.
    PAPER_STUDENT_ID_REGEX: /^P_[0-9a-f]{8}$/,

    // Device-suffixed PROVISIONAL student id (e.g. "S001-k3f9x2q"): the
    // offline fallback for student-ID minting. Final S### ids are handed out
    // by a CENTRAL Firestore reservation (reserveStudentId) so two fresh
    // devices can never both claim S001; when that reservation is
    // unreachable, a provisional id is minted instead. The random device
    // suffix makes it collision-free by construction, and because it is NOT
    // spec format (isSpecFormat → false) every safety net keeps retrying the
    // central reservation until the provisional is upgraded to a real S###.
    PROVISIONAL_STUDENT_ID_REGEX: /^S\d{3}-[a-z0-9]{4,}$/,

    // Firestore doc (in `pseudonymised_ids_meta`) holding the shared S###
    // allocation counter for the deployment.
    STUDENT_COUNTER_DOC: 'studentCounter',

    // One reservation per account: studentIdClaims/{uid} = { pseudoId,
    // claimedAt }, written in the reservation transaction (firestore.rules
    // refuses a student_S### doc without it). An account that holds one gets
    // that id back instead of a second.
    STUDENT_CLAIMS_COLLECTION: 'studentIdClaims',

    /**
     * Test whether an ID is a device-provisional student id awaiting its
     * central S### reservation.
     * @param {string} id
     * @returns {boolean}
     */
    isProvisionalStudentId(id) {
        if (!id || typeof id !== 'string') return false;
        return this.PROVISIONAL_STUDENT_ID_REGEX.test(id);
    },

    /**
     * Test whether a given ID already matches the spec pseudonymised format
     * for any entity type.
     * @param {string} id
     * @returns {boolean}
     */
    isSpecFormat(id) {
        if (!id || typeof id !== 'string') return false;
        return this.STUDENT_ID_REGEX.test(id) ||
               this.TEAM_ID_REGEX.test(id) ||
               this.CLASSROOM_ID_REGEX.test(id) ||
               this.SCHOOL_ID_REGEX.test(id) ||
               this.TEACHER_ID_REGEX.test(id);
    },

    /**
     * May the given value be written into an export `*_id` column?
     *
     * SEPARATE FROM `isSpecFormat` ON PURPOSE. `isSpecFormat` is a STRICT test
     * for a final, centrally-reserved id, and ten call sites across `app.js`,
     * `hub.html` and the team manager rely on that strictness to decide whether
     * a value is a class id or a class NAME. Loosening it would change all of
     * them.
     *
     * The export boundary needs a different question. `translate()` returns a
     * device-PROVISIONAL id ("S001-k3f9x2q") unchanged, deliberately: it IS the
     * pseudonym until the reservation lands, and it is what the rows written in
     * that window actually carry. The export modules share this one
     * definition of the spec-format test, which accepts both: testing only
     * `^S\\d{3}$` would judge a provisional "not a pseudonym" and the row
     * would FAIL CLOSED, blanking `participant_id` for every offline-minted
     * row. `data-export.js` is the module `hub.html` and the teacher dashboard
     * actually load.
     *
     * One definition, used by all three export modules, so they cannot drift
     * apart.
     *
     * @param {string} id
     * @returns {boolean} true when `id` is a final pseudonym OR a provisional
     */
    isExportablePseudonym(id) {
        return this.isSpecFormat(id) || this.isProvisionalStudentId(id) ||
               this.PAPER_STUDENT_ID_REGEX.test(id);
    },

    /**
     * Decide what may be persisted as `internalId` in the shared pseudonym
     * map.
     *
     * Some callers pass a legitimately non-identifying token that downstream
     * research joins rely on — notably reserveStudentId, which records the
     * device's PROVISIONAL id ("S001-k3f9x2q") so rows written before the
     * reservation can be joined to the final S###. Others passed real text:
     * the kiosk pages sent a typed student name, and the teacher / school
     * paths send internal names.
     *
     * So the check is an allowlist of shapes, not a blanket replacement: anything
     * recognisably a pseudonym, a provisional, or an opaque local key passes
     * through; everything else collapses to the pseudonym itself.
     *
     * @param {string} value - The caller-supplied internal id
     * @param {string} pseudoId - Fallback when the value is not opaque
     * @returns {string} A safe value to persist
     */
    _safeInternalId(value, pseudoId) {
        if (typeof value === 'string' && value) {
            if (this.isSpecFormat(value) ||
                this.isProvisionalStudentId(value) ||
                this.PAPER_STUDENT_ID_REGEX.test(value) ||
                /^k_[0-9a-f]{8}$/.test(value)) {
                return value;
            }
        }
        return pseudoId;
    },

    /**
     * Fold a free-text identifier (a typed student name on the kiosk pages)
     * into a stable, non-identifying local key.
     *
     * The kiosk pages are shared devices: a teacher types one student name
     * after another, and the local mapping must not keep each name verbatim
     * in localStorage. The Firestore write path persists only the
     * pseudonym as internalId, so the fold covers the
     * copy that stays on the device.
     *
     * SALTED, because the digest does not stay local.
     *
     * The replaced paragraph conceded that an unsalted digest of a short
     * name is recoverable against a known class roster, and scoped that
     * concession to the on-device copy. But the paper arm's EXPORTED
     * pseudonym is the same value with its prefix swapped:
     * getStudentPseudoIdForFreeText promotes k_<hex8> to P_<hex8>. So the
     * digest was in the research file, and anyone holding that file plus a
     * class list recovered every paper participant's name by hashing the
     * roster — checked by running both functions over a four-name class.
     * The other caller folds an unresolvable EMAIL through here, which is
     * worse again.
     *
     * WHAT THE SALT DOES AND DOES NOT BUY. It defeats the realistic
     * disclosure path: the exported dataset, shared with collaborators,
     * supervisors, a journal or a repository, without the application source.
     * It does NOT hide anything from someone who has the source — the app is a
     * static site, so that includes every student. The salt is a research-data
     * control, not a security boundary, and it is still a fast
     * non-cryptographic hash; SubtleCrypto is unavailable here because
     * getStudentPseudoId and its whole caller chain are synchronous.
     *
     * ROTATING IT RE-KEYS EVERY PAPER PARTICIPANT. The value below is mixed
     * into the identity before hashing, so changing it hands every already-
     * surveyed student a brand-new P_ code and orphans their earlier waves —
     * the exact failure the never-re-key rule elsewhere in the module exists to
     * prevent. Set it ONCE, before the first data-collection day, and never
     * again for the life of the study.
     *
     * @param {string} raw - Free text (e.g. a typed name, optionally "class::name")
     * @returns {string} A stable opaque key, e.g. "k_1f4a9c22"
     */
    ID_SALT: '770e15aedd919074608b986befec3627',

    opaqueLocalKey(raw) {
        const s = String(raw == null ? '' : raw).trim().toLowerCase();
        if (!s) return '';
        // The salt is mixed into the INPUT rather than the offset basis: the
        // output shape is contracted in four places (PAPER_STUDENT_ID_REGEX
        // here, the export's exportable-pseudonym test, firestore.rules and
        // the id-namespace tests all match ^P_[0-9a-f]{8}$), so the digest
        // stays exactly eight hex characters.
        // '\u0000' as the escape, not a literal NUL byte in the source: the
        // runtime string is identical, so every derived P_ id is unchanged,
        // but a raw NUL made grep and ripgrep treat the whole file as
        // binary and skip it in every content search over the repo.
        const salted = this.ID_SALT + '\u0000' + s;
        // FNV-1a, 32-bit.
        let h = 0x811c9dc5;
        for (let i = 0; i < salted.length; i++) {
            h ^= salted.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        return 'k_' + h.toString(16).padStart(8, '0');
    },

    /**
     * An account id for a research file: eight digits, the same for the same
     * account in every export and on every device.
     */
    accountCodeForExport(uid) {
        return uid ? this.opaqueLocalKey(uid).slice(2) : null;
    },

    /**
     * The id of a questionnaire answer for a research file. The document's own
     * id holds the account id of the teacher (q_<wave>_<uid>_<student code>);
     * the file has the account's code in that place, so the ids stay unique
     * and the tables of the hub and of the dashboard still join on them.
     *
     * @param {string} id
     * @returns {string|null}
     */
    responseIdForExport(id) {
        if (!id) return null;
        // Without a student code at the end, all that follows the wave is folded.
        const m = /^(q_[^_]+_)(.+?)(_(?:S\d|P\d|P_)[^_]*)?$/.exec(String(id));
        if (!m || (m[2] === 'none' && m[3])) return String(id);
        return m[1] + this.accountCodeForExport(m[2]) + (m[3] || '');
    },

    /**
     * Test whether a given ID matches a legacy random-format identifier
     * (e.g., "p_1708123456_ab12", "student_1708123456_abc12",
     * "team_1708123456_abc12"). Such IDs must be re-minted.
     * @param {string} id
     * @returns {boolean}
     */
    isLegacyFormat(id) {
        if (!id || typeof id !== 'string') return false;
        return /^p_\d+_[a-z0-9]+$/i.test(id) ||
               /^student_\d+_[a-z0-9]+$/i.test(id) ||
               /^team_\d+_[a-z0-9]+$/i.test(id);
    },

    // ==========================================
    // INITIALIZATION
    // ==========================================

    /**
     * Get stored ID mappings from localStorage.
     * @returns {Object} Stored mappings object
     */
    _getStoredMappings() {
        try {
            const raw = localStorage.getItem(this.STORAGE_KEY);
            if (raw) {
                return JSON.parse(raw);
            }
        } catch (e) {
            console.warn('[PseudonymisedIds] Error reading stored mappings:', e);
        }
        return {
            students: {},       // internalId → "S001"
            teams: {},          // internalTeamId → "T001"
            classrooms: {},     // internalClassId → "C01"
            schools: {},        // internalSchoolId → "SCH1"
            teachers: {},       // internalTeacherId → "TCH1"
            reverseStudents: {}, // "S001" → internalId
            reverseTeams: {},    // "T001" → internalTeamId
            nextStudentNum: 1,
            // `#33b` — the paper arm's own counter. Separate from
            // nextStudentNum so a kiosk's Pnnn can never be an AR student's
            // Snnn: the AR arm reserves its numbers centrally, the kiosks
            // cannot (they are deliberately unauthenticated), and both used to
            // count from 1 into the same namespace.
            nextPaperNum: 1,
            nextTeamNum: 1,
            nextClassroomNum: 1,
            nextSchoolNum: 1,
            nextTeacherNum: 1
        };
    },

    /**
     * Save ID mappings to localStorage.
     * @param {Object} mappings - The mappings object to save
     */
    _saveMappings(mappings) {
        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(mappings));
        } catch (e) {
            console.error('[PseudonymisedIds] Error saving mappings:', e);
        }
    },

    // ==========================================
    // STUDENT ID MANAGEMENT
    // ==========================================

    /**
     * Assign a pseudonymised student ID for an internal ID.
     * If already assigned, returns the existing pseudonymised ID.
     *
     * @param {string} internalId - The internal student ID (e.g., "student_1708123456_abc12" or "p_1708123456_ab12")
     * @param {string} [classroomId] - Optional classroom ID for grouping
     * @returns {string} Pseudonymised ID in format "S001"–"S500" (MAX_STUDENTS)
     */
    assignStudentId(internalId, classroomId, options) {
        if (!internalId) {
            console.warn('[PseudonymisedIds] Cannot assign student ID: no internal ID provided');
            return null;
        }

        const mappings = this._getStoredMappings();

        // Check if already assigned
        if (mappings.students[internalId]) {
            return mappings.students[internalId];
        }

        // A device-provisional id must NEVER consume a local-counter S### —
        // it is already a valid (non-colliding) identity awaiting its central
        // reservation. Return it unchanged; ensureReservedStudentId upgrades it.
        if (this.isProvisionalStudentId(internalId)) {
            return internalId;
        }

        // A final S### IS the pseudonym (its number came from the central
        // reservation): return it unchanged, never re-mint it from the
        // device-local counter below — that minted a colliding second code
        // and synced a bogus student_S### reservation doc for it.
        if (this.STUDENT_ID_REGEX.test(internalId)) {
            return internalId;
        }

        // `#33b` — WHICH NAMESPACE. The paper arm gets its own.
        //
        // The counter below is DEVICE-LOCAL. The AR arm survives that because
        // its final numbers come from a central Firestore transaction
        // (reserveStudentId); the paper kiosks are deliberately
        // unauthenticated, so they cannot reserve anything and mint from the local
        // counter starting at 1. A kiosk's S001 and an AR student's reserved
        // S001 are therefore TWO DIFFERENT CHILDREN wearing one code, and any
        // analysis keyed on student_id silently merges them.
        //
        // The rule: a separate namespace going forward, never a rewrite of
        // what already exists — the same treatment the other discontinuity
        // received. `P###` cannot collide with `S###` by
        // construction, and the seam is described in the export metadata so an
        // analyst meets it in the data rather than in a repo file.
        const paper = !!(options && options.paperArm);

        // The paper counter below is ALSO device-local, and the kiosks
        // are exactly the place devices multiply: a second tablet, a shared
        // link, a between-waves reset. Each fresh counter re-minted P001, so
        // two children in one class wore the same code (their psychometric
        // rows silently merge in every analysis keyed on student_id) while
        // one child on two devices got two codes (her waves never join).
        // Kiosk identities arrive here as opaqueLocalKey's device-independent
        // hash of the canonicalised class+name — derive the pseudonym FROM
        // that key, so the same identity yields the same code everywhere.
        // Students already holding a counter-minted P### keep it via the
        // existing-mapping check above (the never-re-key rule); distinct
        // identities collide only on a 32-bit hash collision, negligible at
        // class scale.
        if (paper && /^k_[0-9a-f]{8}$/.test(internalId)) {
            const pseudoId = 'P_' + internalId.slice(2);
            mappings.students[internalId] = pseudoId;
            mappings.reverseStudents[pseudoId] = internalId;
            if (classroomId) {
                if (!mappings.studentClassrooms) mappings.studentClassrooms = {};
                mappings.studentClassrooms[pseudoId] = classroomId;
            }
            this._saveMappings(mappings);
            this._syncToFirebase('student', internalId, pseudoId);
            return pseudoId;
        }

        const counterKey = paper ? 'nextPaperNum' : 'nextStudentNum';
        const prefix = paper ? 'P' : 'S';

        // Assign next available ID
        const num = mappings[counterKey] || 1;
        if (num > this.MAX_STUDENTS) {
            console.error('[PseudonymisedIds] Maximum student count exceeded:', this.MAX_STUDENTS);
            return null;
        }

        const pseudoId = prefix + String(num).padStart(3, '0');

        // Store forward and reverse mappings
        mappings.students[internalId] = pseudoId;
        mappings.reverseStudents[pseudoId] = internalId;

        // Track classroom association if provided
        if (classroomId) {
            if (!mappings.studentClassrooms) mappings.studentClassrooms = {};
            mappings.studentClassrooms[pseudoId] = classroomId;
        }

        mappings[counterKey] = num + 1;
        this._saveMappings(mappings);

        // Sync to Firebase
        this._syncToFirebase('student', internalId, pseudoId);

        return pseudoId;
    },

    /**
     * Mint the device's pseudonymised student ID without requiring an
     * internal ID (the pseudonymised ID IS the canonical identifier).
     *
     * CROSS-DEVICE SAFETY: final S### numbers are allocated
     * by a CENTRAL Firestore transaction (reserveStudentId), never from the
     * device-local counter — a per-device counter meant every fresh device
     * minted "S001", which collapsed whole teams into a single member
     * (dedupe on m.id), defeated duplicate-role blocking and corrupted the
     * rotation history. Because mintStudentId must stay synchronous for its
     * legacy callers, it returns:
     *   1. the centrally reserved S### if one has landed for the device, or
     *   2. the device's PROVISIONAL id (device-suffixed, cannot collide),
     *      minting it on first call and REUSING it afterwards so one device
     *      never forks into two identities. A background reservation attempt
     *      is scheduled so the provisional upgrades to a real S### on the
     *      first successful sync (see ensureReservedStudentId).
     *
     * @param {string} [classroomId] - Optional classroom ID for grouping
     * @returns {string|null} The device's student id (reserved S### or
     *   provisional), or null if the cap is reached
     */
    mintStudentId(classroomId) {
        const mappings = this._getStoredMappings();

        // A central reservation already landed for the device — that IS the
        // device identity; hand it to every caller.
        if (mappings.reservedStudentId &&
            this.STUDENT_ID_REGEX.test(mappings.reservedStudentId)) {
            if (classroomId) {
                if (!mappings.studentClassrooms) mappings.studentClassrooms = {};
                if (!mappings.studentClassrooms[mappings.reservedStudentId]) {
                    mappings.studentClassrooms[mappings.reservedStudentId] = classroomId;
                    this._saveMappings(mappings);
                }
            }
            return mappings.reservedStudentId;
        }

        // Reuse the existing provisional (one device = one identity) and
        // keep retrying the central reservation in the background.
        if (mappings.provisionalStudentId) {
            this._scheduleStudentIdUpgrade(classroomId);
            return mappings.provisionalStudentId;
        }

        const num = mappings.nextStudentNum;
        if (num > this.MAX_STUDENTS) {
            console.error('[PseudonymisedIds] Maximum student count exceeded:', this.MAX_STUDENTS);
            return null;
        }

        // Device-suffixed provisional: the numeric part is cosmetic (the
        // device's local counter), the random suffix guarantees no two
        // devices can mint the same id even fully offline.
        const suffix = Date.now().toString(36).slice(-4) +
            Math.random().toString(36).slice(2, 7);
        const pseudoId = 'S' + String(num).padStart(3, '0') + '-' + suffix;

        // Identity mapping so translate(provisional) resolves consistently;
        // upgraded in place to provisional → S### once the reservation lands.
        mappings.students[pseudoId] = pseudoId;
        mappings.reverseStudents[pseudoId] = pseudoId;
        mappings.provisionalStudentId = pseudoId;

        if (classroomId) {
            if (!mappings.studentClassrooms) mappings.studentClassrooms = {};
            mappings.studentClassrooms[pseudoId] = classroomId;
        }

        mappings.nextStudentNum = num + 1;
        this._saveMappings(mappings);

        // NOTE: provisionals are deliberately NOT synced as mapping docs —
        // the central reservation writes the real `student_S###` doc (with
        // the provisional recorded as internalId) when it succeeds.
        this._scheduleStudentIdUpgrade(classroomId);

        return pseudoId;
    },

    /**
     * Guarantee the device holds a CENTRALLY RESERVED, collision-free S###
     * (the async preferred path; mintStudentId is the sync fallback).
     *
     * Resolution order:
     *   1. the reservation already recorded for the device;
     *   2. a fresh central reservation via the Firestore transaction —
     *      upgrading any provisional id the device minted while offline;
     *   3. offline/auth-unavailable → the device provisional (never a
     *      colliding local-counter S###).
     *
     * @param {string} [classroomId] - Optional classroom ID for grouping
     * @returns {Promise<string|null>} Final S### when reserved, otherwise the
     *   provisional id (or null only when the id space is exhausted)
     */
    async ensureReservedStudentId(classroomId) {
        // Coalesce: one device must never run two reservations at once. The
        // consent-time background upgrade (_scheduleStudentIdUpgrade) and a
        // join-time ensure call can otherwise race, each committing its own
        // transaction — the ids stayed distinct but every race burned an S###
        // and left an orphan reservation doc pointing at the same provisional.
        if (this._ensureReservedPromise) return this._ensureReservedPromise;
        this._ensureReservedPromise = this._ensureReservedStudentIdInner(classroomId)
            .finally(() => { this._ensureReservedPromise = null; });
        return this._ensureReservedPromise;
    },

    /**
     * Adopt an ALREADY-PUBLISHED student id as the device's identity.
     *
     * Rejoin continuity: when a signed-in student lands on a device with no
     * local identity (new phone, cleared storage, browser crash) the roster
     * auto-place finds the member record their old device published into the
     * team doc — same email, carrying the id their role claim, pending
     * submissions and research rows are keyed under. Minting a fresh id
     * instead forked the student into two identities: their own role claim
     * read as "taken by a teammate", every option greyed out, and Start
     * Learning could never enable — a mid-lesson dead end.
     *
     * Local-only on purpose, so the pseudonymisation design holds: the
     * email → id linkage the function reads already lives in the team doc (the
     * teacher's roster panel depends on it); nothing new is written to
     * Firestore here.
     *
     * @param {string} id - Final S### or device-provisional student id
     * @returns {boolean} true when the id is now the device's identity
     */
    adoptStudentId(id) {
        if (!id || typeof id !== 'string') return false;
        const mappings = this._getStoredMappings();
        if (this.STUDENT_ID_REGEX.test(id)) {
            if (mappings.reservedStudentId !== id) {
                // Record the supersession before overwriting. The
                // device may already hold a provisional id, and rows written
                // under it are real: without the record, translate(provisional)
                // keeps returning the provisional forever and the two halves
                // of one student's data never join back together.
                // _adoptReservedStudentId already does exactly the same on the
                // reservation path; adopting a final id from the roster
                // reached the same state and did not.
                //
                // Local only, and deliberately so: adoptStudentId writes
                // nothing to Firestore, and the rules let a non-teacher
                // update only assignedAt/updatedAt, so a student cannot
                // record the link centrally. The teacher's export now emits
                // the crosswalk from the collection instead — the local record
                // keeps the LOCAL device's own joins correct.
                //
                // Identity mapping first, as _adoptReservedStudentId writes
                // it: without it getStudentPseudoId(id) found no entry and
                // minted a second, device-local S### for the same student.
                mappings.students[id] = id;
                mappings.reverseStudents[id] = id;
                const prov = mappings.provisionalStudentId;
                if (prov && prov !== id) {
                    mappings.students[prov] = id;
                    Object.keys(mappings.students).forEach((k) => {
                        if (mappings.students[k] === prov) mappings.students[k] = id;
                    });
                    if (mappings.reverseStudents[prov] === prov) delete mappings.reverseStudents[prov];
                    mappings.reverseStudents[id] = prov;
                    delete mappings.provisionalStudentId;
                }
                mappings.reservedStudentId = id;
                this._saveMappings(mappings);
            }
            return true;
        }
        if (this.isProvisionalStudentId(id)) {
            // A final reservation on the device outranks a provisional from
            // the roster — adopting backwards would resurrect the split.
            if (mappings.reservedStudentId &&
                this.STUDENT_ID_REGEX.test(mappings.reservedStudentId)) return false;
            if (mappings.provisionalStudentId !== id) {
                mappings.provisionalStudentId = id;
                this._saveMappings(mappings);
            }
            this._scheduleStudentIdUpgrade();
            return true;
        }
        return false;
    },

    /**
     * The provisional id this device published before its final S### was
     * reserved: the link the reservation (or the roster adoption) recorded
     * in the device's own mappings. Null when there is none. Only the device
     * that minted a provisional holds the link, so no other learner can claim
     * it through here.
     *
     * @param {string} finalId - the device's final S###
     * @returns {string|null}
     */
    ownProvisionalFor(finalId) {
        try {
            if (!finalId || !this.STUDENT_ID_REGEX.test(finalId)) return null;
            const m = this._getStoredMappings();
            const prov = m.reverseStudents && m.reverseStudents[finalId];
            return (prov && prov !== finalId && this.isProvisionalStudentId(prov)) ? prov : null;
        } catch (e) { return null; }
    },

    /** @private — body of ensureReservedStudentId (see coalescing wrapper). */
    async _ensureReservedStudentIdInner(classroomId) {
        let mappings = this._getStoredMappings();
        if (mappings.reservedStudentId &&
            this.STUDENT_ID_REGEX.test(mappings.reservedStudentId)) {
            return mappings.reservedStudentId;
        }

        // A background upgrade is already in flight — wait for it instead of
        // opening a competing transaction.
        if (this._studentUpgradePromise) {
            await this._studentUpgradePromise.catch(() => null);
            mappings = this._getStoredMappings();
            if (mappings.reservedStudentId &&
                this.STUDENT_ID_REGEX.test(mappings.reservedStudentId)) {
                return mappings.reservedStudentId;
            }
        }

        const provisional = mappings.provisionalStudentId || null;
        const finalId = await this.reserveStudentId(classroomId, provisional || undefined);
        if (finalId) {
            this._adoptReservedStudentId(finalId, provisional, classroomId);
            return finalId;
        }

        // Central reservation unreachable — fall back to the (reused)
        // provisional so the caller still gets a non-colliding identity.
        return this.mintStudentId(classroomId);
    },

    /**
     * Reserve the next free S### CENTRALLY via a Firestore transaction, so
     * concurrent fresh devices always receive distinct numbers.
     *
     * Contract (mirrored in firestore.rules + tests/firestore-rules):
     *   - `pseudonymised_ids_meta/studentCounter` holds { next: <int> } and
     *     may only move FORWARD (monotonic) from non-teacher clients;
     *   - the reservation itself is the `pseudonymised_ids/student_S###`
     *     mapping doc — create-once, identity fields immutable from
     *     non-teacher clients — written in the SAME transaction, so the
     *     first device to commit owns the number;
     *   - the transaction probes past mapping docs written by older clients
     *     whose device-local counters lagged the shared counter.
     *
     * Pseudonymisation is preserved: the reservation doc carries the same
     * shape _syncToFirebase always wrote ({entityType, internalId, pseudoId,
     * assignedAt}) — no auth identity is recorded.
     *
     * @param {string} [classroomId] - Optional classroom ID for grouping
     * @param {string} [internalId] - Internal/provisional id to record on the
     *   reservation doc (defaults to the reserved S### itself). It
     *   passes through _safeInternalId, so a pseudonym/provisional/opaque key
     *   is kept and anything else collapses to the pseudonym.
     * @returns {Promise<string|null>} The reserved S###, or null when the
     *   reservation could not be made (offline, guest, denied, exhausted)
     */
    async reserveStudentId(classroomId, internalId) {
        const db = this._getDb();
        if (!db || typeof db.runTransaction !== 'function') return null;

        // The counter read/update and reservation create require auth
        // (firestore.rules). ensureAuth awaits auth rehydration and never
        // downgrades a real session; it returns null in guest mode — guests
        // keep their provisional id and never write research data.
        let user = null;
        if (window.FirebaseService && window.FirebaseService.ensureAuth) {
            user = await window.FirebaseService.ensureAuth();
            if (!user) return null;
        }

        const meta = db.collection('pseudonymised_ids_meta').doc(this.STUDENT_COUNTER_DOC);
        const coll = db.collection('pseudonymised_ids');
        // The account's claim (see STUDENT_CLAIMS_COLLECTION). Without an
        // account there is nothing to claim with, and the rules would refuse
        // the reservation anyway.
        let uid = user && user.uid;
        if (!uid) {
            try { uid = window.firebase && firebase.auth && firebase.auth().currentUser && firebase.auth().currentUser.uid; } catch (_) { uid = null; }
        }
        if (!uid) return null;
        const claimRef = db.collection(this.STUDENT_CLAIMS_COLLECTION).doc(uid);
        const seed = await this._reservationSeed(coll, user);

        // Retry in the loop below, not on Firestore's internal budget.
        //
        // A class signs in together. Every device reads the same counter,
        // probes forward over the same reservation docs, and picks the same
        // free slot — a concurrent create is invisible to `tx.get` until it
        // commits. One device wins; the rest hit contention and Firestore
        // re-runs them IMMEDIATELY, at which point they all collide again on
        // the next slot. The herd stays in lockstep, resolves one device per
        // round, and the tail runs out of internal retries and gives up.
        //
        // That is the stampede: a device with no reservation keeps its
        // PROVISIONAL id, so its research rows are keyed to a different
        // identity from the same student's later rows. Splitting an identity
        // is far worse than a slow sign-in.
        //
        // Backoff with FULL JITTER breaks the lockstep in time. Deliberately
        // NOT in id-space: starting each retry at a random offset would also
        // de-synchronise, but the counter only ever moves forward, so a
        // jittered winner would drag it past slots nobody claimed and leave
        // permanent holes in the S### space. Spreading the retries in time
        // keeps the ids dense, which is what the probe loop already achieves
        // once the losers can actually see the winner's doc.
        let lastError = null;
        for (let attempt = 0; attempt < this.RESERVE_ATTEMPTS; attempt++) {
            try {
                const reserved = await db.runTransaction(
                    (tx) => this._reserveOnce(tx, meta, coll, seed, internalId, claimRef));
                return reserved;
            } catch (e) {
                lastError = e;
                // Genuinely full is not a retryable condition, and saying so
                // matters: 'exhausted' is raised only for a really full space, not for
                // CONTENTION (which would report a nearly-empty id space as full).
                if (e && (e.message === 'student-id-space-exhausted' ||
                          e.message === 'student-id-claim-orphaned')) break;
                if (attempt === this.RESERVE_ATTEMPTS - 1) break;
                await this._reserveBackoff(attempt);
            }
        }
        console.warn('[PseudonymisedIds] Central student-ID reservation failed after ' +
            this.RESERVE_ATTEMPTS + ' attempts:', (lastError && lastError.message) || lastError);
        return null;
    },

    /**
     * One reservation attempt, inside a transaction.
     *
     * Firestore requires every read to precede the first write, which is why
     * the probe loop returns immediately after claiming a slot.
     * @private
     */
    async _reserveOnce(tx, meta, coll, seed, internalId, claimRef) {
        // One reservation per account. An account that already holds one
        // gets THAT id back: the same student on a second device, or a device
        // that lost its local mapping, keeps one identity, and a script cannot
        // take a second id with the same account.
        if (claimRef) {
            const claimSnap = await tx.get(claimRef);
            const held = claimSnap.exists && (claimSnap.data() || {}).pseudoId;
            if (held && this.STUDENT_ID_REGEX.test(held)) {
                const heldSnap = await tx.get(coll.doc('student_' + held));
                if (heldSnap.exists) return held;
                // The reservation it names is gone (only a teacher can remove
                // one). The slot can now go to someone else, so the id is not
                // safe to wear, and an account gets one claim: stay
                // provisional rather than share an id.
                throw new Error('student-id-claim-orphaned');
            }
        }
        const counterSnap = await tx.get(meta);
        const rawCounter = (counterSnap.exists &&
            parseInt(counterSnap.data().next, 10)) || 1;
        // The counter is a low-water HINT; the reservation doc is the
        // reservation. Obeying a counter past the id space made the probe loop
        // below unreachable, so a single write of `{next: 100000}` by any
        // signed-in client stopped every student in the cohort from ever
        // getting a canonical S###. Out of range means corrupt or hostile, not
        // "we are full": ignore it and let the seed (computed from the
        // reservation docs that actually exist) decide, which also heals the
        // counter on the way past.
        const counterNext = (rawCounter >= 1 && rawCounter <= this.MAX_STUDENTS)
            ? rawCounter : 1;
        if (counterNext !== rawCounter) {
            console.warn('[PseudonymisedIds] studentCounter out of range (' +
                rawCounter + ') — ignoring it and re-probing from the reservations');
        }
        // Where the rules let a student move the counter (counterMovedByClaim):
        // within the probe window past the hint, or anywhere when healing a
        // hint already past the id space.
        const mayMoveCounter = (n) => rawCounter > this.MAX_STUDENTS ||
            (n >= counterNext && n < counterNext + this.RESERVE_PROBES);
        // A teacher's seed (computed from the reservation docs) can start the
        // probe past the window; the rules let a teacher move the counter
        // anywhere forward.
        const seeded = seed > counterNext;
        let next = Math.max(counterNext, seed, 1);

        for (let probes = 0; probes < this.RESERVE_PROBES && next <= this.MAX_STUDENTS;
             probes++, next++) {
            const pseudoId = 'S' + String(next).padStart(3, '0');
            const resSnap = await tx.get(coll.doc('student_' + pseudoId));
            if (resSnap.exists) continue;
            this._claimStudentSlot(tx, { meta, coll, claimRef, n: next, pseudoId, internalId,
                moveCounter: seeded || mayMoveCounter(next) });
            return pseudoId;
        }

        // The window past the hint is full, or the hint points past the id
        // space. Either the hint lags far behind the reservations, or someone
        // moved it: any signed-in client can, one account at a time. Find the
        // real frontier instead of giving the student a provisional id. A
        // binary search over the reservation docs (at most 9 reads) lands on a
        // taken→free boundary, and the free side of any boundary is free.
        const frontier = await this._studentFrontier(tx, coll);
        if (frontier <= this.MAX_STUDENTS) {
            const pseudoId = 'S' + String(frontier).padStart(3, '0');
            this._claimStudentSlot(tx, { meta, coll, claimRef, n: frontier, pseudoId, internalId,
                moveCounter: mayMoveCounter(frontier) });
            return pseudoId;
        }

        // Two very different failures, told apart. Running off the END
        // of the id space is terminal; running out of PROBES while slots
        // remain is a busy window, and retrying after a jittered pause is
        // exactly the right response. Conflating them made a class-sized
        // sign-in burst log "id space exhausted" with 460 ids free.
        throw new Error(next > this.MAX_STUDENTS
            ? 'student-id-space-exhausted'
            : 'student-slot-window-busy');
    },

    /**
     * The writes that take slot `n`: the reservation doc, the account's claim
     * on it, and (where the rules allow a student to move it) the counter.
     * All three in the caller's transaction, because the rules check each
     * against the others: a reservation needs its claim, and a claim must be
     * created with the reservation it names.
     * @private
     */
    _claimStudentSlot(tx, { meta, coll, claimRef, n, pseudoId, internalId, moveCounter }) {
        if (moveCounter) {
            tx.set(meta, {
                next: n + 1,
                updatedAt: new Date().toISOString()
            }, { merge: true });
        }
        // The provisional id is recorded here so rows written before the
        // reservation still join to the final S###. It goes through the
        // same shape guard as every other write, so a name can never take
        // its place.
        tx.set(coll.doc('student_' + pseudoId), {
            entityType: 'student',
            internalId: this._safeInternalId(internalId, pseudoId),
            pseudoId: pseudoId,
            assignedAt: new Date().toISOString()
        });
        if (claimRef) {
            tx.set(claimRef, { pseudoId: pseudoId, claimedAt: this._serverTime() });
        }
    },

    /**
     * First free slot by binary search: `lo` is known taken (or 0), `hi`
     * known free (or past the end). Returns MAX_STUDENTS + 1 when every slot
     * on the search path was taken.
     * @private
     */
    async _studentFrontier(tx, coll) {
        let lo = 0;
        let hi = this.MAX_STUDENTS + 1;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            const snap = await tx.get(coll.doc('student_S' + String(mid).padStart(3, '0')));
            if (snap.exists) lo = mid; else hi = mid;
        }
        return hi;
    },

    /** The server's clock for a Firestore write, where the SDK is on the page. @private */
    _serverTime() {
        try {
            if (typeof firebase !== 'undefined' && firebase.firestore && firebase.firestore.FieldValue) {
                return firebase.firestore.FieldValue.serverTimestamp();
            }
        } catch (_) { /* fall through */ }
        return new Date().toISOString();
    },

    /**
     * The pre-transaction seed, which for a student was a query that
     * could never succeed.
     *
     * It ran `pseudonymised_ids.where('entityType','==','student').get()` — a
     * LIST, and list is teacher-only precisely because one query
     * returning the whole map was the exploit. firestore.rules even says so
     * next to the rule. Students sign in ANONYMOUSLY, so for every student,
     * on every sign-in, the query was a guaranteed round-trip to a
     * PERMISSION_DENIED that landed in a catch and left `seed` at 1.
     *
     * It also grew without bound: had it been permitted, it would have read
     * every student mapping in the deployment on every reservation — a whole
     * class signing in at once turning into thousands of reads for a number
     * the counter already provides.
     *
     * So it is now skipped for anonymous clients. It is KEPT for signed-in
     * teachers, where it succeeds and does its real job: healing a counter
     * that lags mapping docs written by older clients with device-local
     * counters. The in-transaction probe protects correctness either way —
     * the seed only ever saves probes.
     * @private
     */
    async _reservationSeed(coll, user) {
        if (!user || user.isAnonymous) return 1;
        try {
            const snap = await coll.where('entityType', '==', 'student').get();
            let seed = 1;
            snap.forEach((d) => {
                const p = (d.data() || {}).pseudoId;
                if (p && this.STUDENT_ID_REGEX.test(p)) {
                    const n = parseInt(p.slice(1), 10);
                    if (n + 1 > seed) seed = n + 1;
                }
            });
            return seed;
        } catch (e) {
            // Non-fatal — the in-transaction probe still protects us.
            return 1;
        }
    },

    /**
     * Exponential backoff with FULL jitter: a uniform draw from
     * [0, base * 2^attempt), capped. Full jitter rather than
     * "delay ± a bit" because a herd that all waits ~the same time is still a
     * herd — the spread has to be the whole window to actually de-synchronise
     * thirty devices.
     * @private
     */
    _reserveBackoff(attempt) {
        const window_ = Math.min(this.RESERVE_BACKOFF_MS * Math.pow(2, attempt),
            this.RESERVE_BACKOFF_MAX_MS);
        return new Promise((r) => setTimeout(r, Math.floor(Math.random() * window_)));
    },

    /**
     * Record a successful central reservation locally: adopt the final S###
     * as the device's identity, map any provisional id forward (so
     * translate(provisional) → S###), and propagate the upgrade to the
     * well-known localStorage identity keys + the live LA module so events
     * logged after the upgrade carry the final id.
     * @private
     */
    _adoptReservedStudentId(finalId, provisional, classroomId) {
        const mappings = this._getStoredMappings();
        // A join that stopped waiting for the number went on under a
        // provisional made after the reservation began: the caller does not
        // know it, the device does. Without the link the student's own seat
        // reads as someone else's after the next page load.
        provisional = provisional || mappings.provisionalStudentId || null;
        mappings.reservedStudentId = finalId;
        mappings.students[finalId] = finalId;
        mappings.reverseStudents[finalId] = finalId;
        if (provisional) {
            // Forward-map the provisional (and anything that pointed at it).
            mappings.students[provisional] = finalId;
            Object.keys(mappings.students).forEach((k) => {
                if (mappings.students[k] === provisional) mappings.students[k] = finalId;
            });
            if (mappings.reverseStudents[provisional] === provisional) {
                delete mappings.reverseStudents[provisional];
            }
            mappings.reverseStudents[finalId] = provisional;
            if (mappings.studentClassrooms && mappings.studentClassrooms[provisional]) {
                mappings.studentClassrooms[finalId] =
                    mappings.studentClassrooms[finalId] || mappings.studentClassrooms[provisional];
            }
            delete mappings.provisionalStudentId;
        }
        if (classroomId) {
            if (!mappings.studentClassrooms) mappings.studentClassrooms = {};
            if (!mappings.studentClassrooms[finalId]) {
                mappings.studentClassrooms[finalId] = classroomId;
            }
        }
        const num = parseInt(finalId.slice(1), 10);
        if (isFinite(num) && num + 1 > mappings.nextStudentNum) {
            mappings.nextStudentNum = num + 1;
        }
        this._saveMappings(mappings);

        // Upgrade the device-wide identity keys if they still hold the
        // provisional (or nothing) — la-module and app.js both read the keys.
        try {
            const laKey = 'marsvet-participant-id';
            const appKey = 'marsvet-student-id';
            [laKey, appKey].forEach((k) => {
                const cur = localStorage.getItem(k);
                if (!cur || cur === provisional || !this.STUDENT_ID_REGEX.test(cur)) {
                    localStorage.setItem(k, finalId);
                }
            });
            if (window.LA && (!window.LA.participantId ||
                window.LA.participantId === provisional ||
                !this.STUDENT_ID_REGEX.test(window.LA.participantId))) {
                window.LA.participantId = finalId;
            }
        } catch (e) { /* storage unavailable — mappings copy still holds it */ }
    },

    /**
     * Fire-and-forget: try to upgrade the device's provisional student id
     * to a central reservation. Coalesces concurrent callers.
     * @private
     */
    _scheduleStudentIdUpgrade(classroomId) {
        if (this._studentUpgradePromise) return this._studentUpgradePromise;
        // An explicit ensureReservedStudentId run is already reserving —
        // don't open a second, competing transaction from the mint path.
        if (this._ensureReservedPromise) return this._ensureReservedPromise;
        const mappings = this._getStoredMappings();
        if (!mappings.provisionalStudentId || mappings.reservedStudentId) return null;
        const provisional = mappings.provisionalStudentId;
        this._studentUpgradePromise = this.reserveStudentId(classroomId, provisional)
            .then((finalId) => {
                if (finalId) this._adoptReservedStudentId(finalId, provisional, classroomId);
                return finalId;
            })
            .catch(() => null)
            .finally(() => { this._studentUpgradePromise = null; });
        return this._studentUpgradePromise;
    },

    /**
     * Kiosk entry point: map a FREE-TEXT identity (a typed student name, or
     * "class::name") to its S### without ever storing that text.
     *
     * Folds the text to an opaque key first, then migrates any mapping a
     * previous build stored under the raw text across to it. That migration is
     * the point: the same student must keep the same S### across T1/T2/T3, so
     * re-keying without it would mint a second pseudonym for anyone already
     * surveyed and silently break the wave joins. The raw entry is deleted on
     * the way, which is what removes the name from a shared kiosk's storage.
     *
     * @param {string} rawText - Typed name, optionally "class::name"
     * @returns {string|null} Pseudonymised ID (e.g., "S001")
     */
    getStudentPseudoIdForFreeText(rawText, legacyForms, options) {
        const key = this.opaqueLocalKey(rawText);
        if (!key) return null;

        const mappings = this._getStoredMappings();
        const raw = String(rawText == null ? '' : rawText);

        // Adopt an existing mapping so a student already in the study keeps
        // their code. Candidates, in order:
        //   1. the raw text itself, from before it was folded to an opaque key;
        //   2. any LEGACY derivation of the same identity — the two
        //      kiosk pages derived DIFFERENT raw ids for one student,
        //      so re-keying to a canonical form without the legacy lookup
        //      would hand them a brand-new S### mid-study and orphan every row
        //      they had already answered under the old one.
        if (!mappings.students[key]) {
            const candidates = [raw];
            if (Array.isArray(legacyForms)) {
                legacyForms.forEach((form) => {
                    const f = String(form == null ? '' : form);
                    if (!f) return;
                    candidates.push(f);                       // legacy raw text
                    const folded = this.opaqueLocalKey(f);    // folded opaque key
                    if (folded && folded !== key) candidates.push(folded);
                });
            }
            for (const candidate of candidates) {
                if (!candidate || candidate === key) continue;
                const existing = mappings.students[candidate];
                if (!existing) continue;
                mappings.students[key] = existing;
                if (mappings.reverseStudents) mappings.reverseStudents[existing] = key;
                delete mappings.students[candidate];
                this._saveMappings(mappings);
                break;
            }
        }
        return this.getStudentPseudoId(key, options);
    },

    /**
     * The ONE canonical identity a kiosk page derives from a typed class +
     * name.
     *
     * The two paper-arm pages (paper-survey.html and research-
     * questionnaire.html) share this one derivation. Different raw text
     * means a different opaque key, which means a different S###, so one
     * student's micro-survey rows and their T1/T2/T3 questionnaire rows
     * would carry two different codes and not join to each other (the paper
     * arm's within-subject analysis would read two half-people).
     *
     * The class name is normalised HARD, to its letters and digits
     * (typedClassKey). A teacher writing "Β2 - Τουρισμός" at the kiosk and a
     * student writing "β2 τουρισμός" in the questionnaire are not naming two
     * classes, and a kiosk identity is re-typed at every wave.
     *
     * Accents go from both: Greek capitals carry none, so "ΜΑΡΙΑ" and "Μαρία"
     * are one student only without them, and a phone keyboard drops them too.
     *
     * The NAME is otherwise normalised only for case and whitespace. Stripping its
     * punctuation too would risk merging two real students (O'Brien and
     * OBrien), and the name is the field actually doing the discriminating —
     * splitting one participant is the bug here, but merging two is worse.
     *
     * NOT a security boundary: see opaqueLocalKey, which does the folding.
     *
     * @param {string} className - Free text from the class field (may be blank)
     * @param {string} name - Free text from the name/number field
     * @param {boolean} [keepAccents] - The key as it was made before 25 Dec 2026
     * @returns {string} A canonical raw identity, or '' when there is no name
     */
    freeTextIdentityKey(className, name, keepAccents) {
        const text = (v) => {
            const s = String(v == null ? '' : v).trim();
            return (keepAccents ? s : s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).toLowerCase();
        };
        const person = text(name).replace(/\s+/g, ' ');
        if (!person) return '';
        const klass = !keepAccents ? this.typedClassKey(className) : text(className)
            .replace(/[^\p{L}\p{N}]+/gu, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 40);
        return (klass ? klass + '::' : '') + person;
    },

    /**
     * Resolve a kiosk page's typed class + name to the student's S###, using
     * the canonical identity above and adopting whatever either page had
     * already assigned them.
     *
     * Both paper-arm pages call resolveFreeTextStudentId rather than deriving
     * their own raw id — that duplication is what the row is about.
     *
     * @param {string} className - Free text from the class field
     * @param {string} name - Free text from the name/number field
     * @returns {string|null} The student's S###, or null with no name
     */
    resolveFreeTextStudentId(className, name) {
        const canonical = this.freeTextIdentityKey(className, name);
        if (!canonical) return null;
        const rawName = String(name == null ? '' : name).trim();
        const rawClass = String(className == null ? '' : className).trim();
        // Exactly the derivations that shipped, so nobody already in the
        // study is re-keyed. Kept literal rather than generated: if a third
        // page ever appears, its form belongs on the list explicitly.
        const legacy = [
            rawName,                                                     // paper-survey.html
            (rawClass ? rawClass + '::' : '') + rawName.toLowerCase(),   // research-questionnaire.html
            this.freeTextIdentityKey(className, name, true),             // both pages, accents kept
        ];
        // `#33b` — every caller of the resolver is a paper-arm kiosk
        // (paper-survey.html and research-questionnaire.html; verified by
        // grep, and a test pins it). The AR arm never comes through here: it
        // has an authenticated identity and reserves its S### centrally.
        return this.getStudentPseudoIdForFreeText(canonical, legacy, { paperArm: true });
    },

    /**
     * The codes under which the answers of a typed class and name can stand,
     * for the hub's deletion form: the one the paper pages make now, the one
     * they made while accents counted, and the one this device gave. Only
     * reads: unlike the resolver above it keeps and sends nothing.
     *
     * @param {string} className - The class, as typed at the survey
     * @param {string} name - The name or number, as typed at the survey
     * @returns {string[]} P_ codes, without repeats; none without a class or a name
     */
    paperCodesFor(className, name) {
        if (!this.typedClassKey(className)) return [];
        const kept = this._getStoredMappings().students || {};
        const codes = [false, true]
            .map((accents) => this.opaqueLocalKey(this.freeTextIdentityKey(className, name, accents)))
            .filter(Boolean)
            .flatMap((key) => ['P_' + key.slice(2), kept[key]]);
        return [...new Set(codes)].filter((code) => this.PAPER_STUDENT_ID_REGEX.test(code));
    },

    /**
     * Get the pseudonymised student ID for an internal ID.
     * If not yet assigned, assigns a new one.
     *
     * @param {string} internalId - The internal student ID
     * @returns {string} Pseudonymised ID (e.g., "S001")
     */
    getStudentPseudoId(internalId, options) {
        if (!internalId) return null;

        const mappings = this._getStoredMappings();

        // Return existing mapping. `#33b` — the lookup is what keeps the namespace
        // change free of a re-key: a paper student who already has an S###
        // keeps it, and only students arriving after the namespace change are minted
        // into P###. That IS the seam, and it is why nothing historical moves.
        if (mappings.students[internalId]) {
            return mappings.students[internalId];
        }

        // Auto-assign if not yet mapped
        return this.assignStudentId(internalId, undefined, options);
    },

    /**
     * Get the internal ID from a pseudonymised student ID.
     *
     * @param {string} pseudoId - The pseudonymised ID (e.g., "S001")
     * @returns {string|null} The internal ID, or null if not found
     */
    getStudentInternalId(pseudoId) {
        if (!pseudoId) return null;
        const mappings = this._getStoredMappings();
        return mappings.reverseStudents[pseudoId] || null;
    },

    // ==========================================
    // TEAM ID MANAGEMENT
    // ==========================================

    /**
     * Assign a pseudonymised team ID for an internal team ID.
     * If already assigned, returns the existing pseudonymised ID.
     *
     * @param {string} internalTeamId - The internal team ID (e.g., "team_1708123456_abc12")
     * @param {string} [classroomId] - Optional classroom ID for grouping
     * @returns {string} Pseudonymised ID in format "T001"–"T150" (MAX_TEAMS)
     */
    assignTeamId(internalTeamId, classroomId) {
        if (!internalTeamId) {
            console.warn('[PseudonymisedIds] Cannot assign team ID: no internal ID provided');
            return null;
        }

        const mappings = this._getStoredMappings();

        // Check if already assigned
        if (mappings.teams[internalTeamId]) {
            return mappings.teams[internalTeamId];
        }

        // Assign next available ID
        const num = mappings.nextTeamNum;
        if (num > this.MAX_TEAMS) {
            console.error('[PseudonymisedIds] Maximum team count exceeded:', this.MAX_TEAMS);
            return null;
        }

        const pseudoId = 'T' + String(num).padStart(3, '0');

        // Store forward and reverse mappings
        mappings.teams[internalTeamId] = pseudoId;
        mappings.reverseTeams[pseudoId] = internalTeamId;

        // Track classroom association if provided
        if (classroomId) {
            if (!mappings.teamClassrooms) mappings.teamClassrooms = {};
            mappings.teamClassrooms[pseudoId] = classroomId;
        }

        mappings.nextTeamNum = num + 1;
        this._saveMappings(mappings);

        // Sync to Firebase
        this._syncToFirebase('team', internalTeamId, pseudoId);

        return pseudoId;
    },

    /**
     * Mint a fresh pseudonymised team ID without requiring an internal ID.
     * Use mintTeamId at team creation so T### is the canonical team.id.
     *
     * @param {string} [classroomId] - Optional classroom ID for grouping
     * @returns {string|null} A newly minted T### ID, or null if the cap is reached
     */
    mintTeamId(classroomId) {
        const mappings = this._getStoredMappings();
        const num = mappings.nextTeamNum;
        if (num > this.MAX_TEAMS) {
            console.error('[PseudonymisedIds] Maximum team count exceeded:', this.MAX_TEAMS);
            return null;
        }

        const pseudoId = 'T' + String(num).padStart(3, '0');

        // Identity mapping for symmetric lookups.
        mappings.teams[pseudoId] = pseudoId;
        mappings.reverseTeams[pseudoId] = pseudoId;

        if (classroomId) {
            if (!mappings.teamClassrooms) mappings.teamClassrooms = {};
            mappings.teamClassrooms[pseudoId] = classroomId;
        }

        mappings.nextTeamNum = num + 1;
        this._saveMappings(mappings);

        this._syncToFirebase('team', pseudoId, pseudoId);

        return pseudoId;
    },

    /**
     * Raise the T### mint counter so the NEXT minted team id is at least
     * `minNext`. Monotonic — never lowers the counter.
     *
     * Why: the counter lives in device-local localStorage, so a fresh
     * browser restarts at T001 and mintTeamId would re-mint ids that
     * already exist in Firestore for the same (or another) class — and
     * TeamManager.syncToFirebase's set() would silently OVERWRITE those
     * cloud teams. TeamManager calls bumpTeamCounterTo after hydrating cloud teams
     * (and before creating) with max(existing T##) + 1.
     *
     * @param {number} minNext - Minimum acceptable value for nextTeamNum
     */
    bumpTeamCounterTo(minNext) {
        const n = parseInt(minNext, 10);
        if (!isFinite(n) || n <= 0) return;
        const mappings = this._getStoredMappings();
        if (n > mappings.nextTeamNum) {
            mappings.nextTeamNum = n;
            this._saveMappings(mappings);
        }
    },

    /**
     * Raise the C## mint counter so the NEXT minted classroom id is at least
     * `minNext`. Monotonic — never lowers the counter.
     *
     * Why: like the team counter, the classroom counter lives in device-local
     * localStorage. A teacher's second browser restarts at C01 while the
     * class list it hydrated from teacherClasses already carries C01, so the
     * next class created there took the research id of an existing class.
     * The hub calls bumpClassroomCounterTo from saveClasses with
     * max(C## in the list) + 1 before it mints.
     *
     * @param {number} minNext - Minimum acceptable value for nextClassroomNum
     */
    bumpClassroomCounterTo(minNext) {
        const n = parseInt(minNext, 10);
        if (!isFinite(n) || n <= 0) return;
        const mappings = this._getStoredMappings();
        if (n > mappings.nextClassroomNum) {
            mappings.nextClassroomNum = n;
            this._saveMappings(mappings);
        }
    },

    /**
     * Set the T### mint counter from a COMPLETE census of live teams —
     * lowering it when numbers above the census are no longer in use.
     *
     * bumpTeamCounterTo is monotonic and deleteTeam never lowered it, so
     * every Create/Delete-All cycle burned counter values that nothing was
     * using. After MAX_TEAMS total mints on one device (≈25 cycles of ordinary
     * setup churn) mintTeamId returned null and TeamManager fell back to a
     * legacy `team_<ts>_<rand>` id, invisible to every T###-keyed export.
     *
     * The method is the ONLY way the counter may go down, and the caller carries the
     * whole obligation: `next` must be one past the highest T### across BOTH
     * the cloud collection and the local store, and past every number the
     * registry marks retired (highestRetiredTeamNum). TeamManager.
     * syncTeamCounterFromCloud is the only caller, because it is the only
     * place that builds a complete census: the id registry walked from the
     * top (each entry checked against its team doc, dead ones pruned), the
     * teacher's own teams and the local store. A partial census would
     * re-mint a live id, and TeamManager.syncToFirebase's set() would silently
     * overwrite that team — the exact collision bumpTeamCounterTo exists to
     * prevent.
     *
     * @param {number} next - One past the highest live (or retired) T### number
     */
    setTeamCounterFromLiveSet(next) {
        const n = parseInt(next, 10);
        // Never below 1: T001 is the first id, so `next` of 0 or less is a
        // miscount, not an empty deployment (an empty one is exactly 1).
        if (!isFinite(n) || n < 1) return;
        const mappings = this._getStoredMappings();
        if (n === mappings.nextTeamNum) return;
        if (n < mappings.nextTeamNum) {
        }
        mappings.nextTeamNum = n;
        this._saveMappings(mappings);
    },

    /**
     * Mark a team's T### retired in the shared registry
     * (`pseudonymised_ids/team_T###`), so the census never hands it out again
     * once the team is deleted.
     *
     * Why: the census counts the teams that EXIST and reclaims every number
     * above them, but deleting a team removes only its teams/{id} doc — its
     * events, sessions and drafts stay keyed on the T###. When the
     * highest-numbered team was deleted after it had played, the next
     * "Create Teams" minted its id onto a new group, and an export keyed on
     * team id merged the two. TeamManager.deleteTeam calls retireTeamId for a team
     * that had members, and TeamManager.stripMemberFromTeamCloud whenever it
     * frees a seat (it erases the trace the delete would look for); a team
     * nobody ever sat on stays reclaimable.
     *
     * An update, not a set: mintTeamId already wrote the doc, firestore.rules
     * lets a teacher update any field of it (a student only the timestamps),
     * and the create rule's key allowlist has no `retired`. A T### whose
     * mint-time write never landed has no doc to update, so it is registered
     * in the minted shape first and then marked.
     *
     * @param {string} pseudoId - The team's T###
     * @returns {Promise<boolean>} true when the mark landed
     */
    async retireTeamId(pseudoId) {
        if (!/^T\d{3,}$/.test(pseudoId || '')) return false;
        const db = this._getDb();
        if (!db) return false;
        const ref = db.collection('pseudonymised_ids').doc('team_' + pseudoId);
        const mark = { retired: true, retiredAt: new Date().toISOString() };
        try {
            await ref.update(mark);
            return true;
        } catch (e) {
            if (!e || e.code !== 'not-found') {
                console.warn('[PseudonymisedIds] Could not retire team id ' + pseudoId + ':', e);
                return false;
            }
        }
        try {
            await this._syncToFirebase('team', pseudoId, pseudoId);
            await ref.update(mark);
            return true;
        } catch (e) {
            console.warn('[PseudonymisedIds] Could not retire team id ' + pseudoId + ':', e);
            return false;
        }
    },

    /**
     * The highest T### the registry marks retired: 0 when none is, null when
     * the registry could not be read (the census must then not lower the
     * counter, because it cannot see the floor).
     *
     * Only the retired docs are read — one equality filter, served by the
     * automatic single-field index, at most one doc per team a student ever
     * sat on. The census also walks every team_T### doc, but prunes the ones
     * whose team is gone; this floor stands on its own so that a registry it
     * cannot read never lowers the counter. `list` on the collection is
     * teacher-only.
     *
     * @returns {Promise<number|null>}
     */
    async highestRetiredTeamNum() {
        const db = this._getDb();
        if (!db) return null;
        try {
            const snapshot = await db.collection('pseudonymised_ids')
                .where('retired', '==', true).get();
            let max = 0;
            snapshot.docs.forEach(doc => {
                const m = /^team_T(\d{3,})$/.exec(doc.id || '');
                if (m) {
                    const n = parseInt(m[1], 10);
                    if (n > max) max = n;
                }
            });
            return max;
        } catch (e) {
            console.warn('[PseudonymisedIds] Retired team ids could not be read:', e);
            return null;
        }
    },

    /**
     * Get the pseudonymised team ID for an internal team ID.
     * If not yet assigned, assigns a new one.
     *
     * @param {string} internalTeamId - The internal team ID
     * @returns {string} Pseudonymised ID (e.g., "T001")
     */
    getTeamPseudoId(internalTeamId) {
        if (!internalTeamId) return null;

        const mappings = this._getStoredMappings();

        // Return existing mapping
        if (mappings.teams[internalTeamId]) {
            return mappings.teams[internalTeamId];
        }

        // Auto-assign if not yet mapped
        return this.assignTeamId(internalTeamId);
    },

    /**
     * Get the internal ID from a pseudonymised team ID.
     *
     * @param {string} pseudoId - The pseudonymised ID (e.g., "T001")
     * @returns {string|null} The internal ID, or null if not found
     */
    getTeamInternalId(pseudoId) {
        if (!pseudoId) return null;
        const mappings = this._getStoredMappings();
        return mappings.reverseTeams[pseudoId] || null;
    },

    // ==========================================
    // CLASSROOM, SCHOOL, TEACHER IDS
    // ==========================================

    /**
     * Assign a pseudonymised classroom ID.
     *
     * @param {string} internalClassId - The internal classroom identifier
     * @returns {string} Pseudonymised ID in format "C01"–"C89" (MAX_CLASSROOMS)
     */
    assignClassroomId(internalClassId) {
        if (!internalClassId) return null;

        // The Default Class sandbox is pinned to a fixed reserved id (C00) so it
        // never consumes a counter slot and resolves identically everywhere.
        if (internalClassId === this.DEFAULT_CLASSROOM_NAME
            || internalClassId === this.DEFAULT_CLASSROOM_ID) {
            return this.DEFAULT_CLASSROOM_ID;
        }

        const mappings = this._getStoredMappings();

        if (mappings.classrooms[internalClassId]) {
            return mappings.classrooms[internalClassId];
        }

        const num = mappings.nextClassroomNum;
        if (num > this.MAX_CLASSROOMS) {
            console.error('[PseudonymisedIds] Maximum classroom count exceeded');
            return null;
        }

        const pseudoId = 'C' + String(num).padStart(2, '0');
        mappings.classrooms[internalClassId] = pseudoId;
        mappings.nextClassroomNum = num + 1;
        this._saveMappings(mappings);
        this._syncToFirebase('classroom', internalClassId, pseudoId);

        return pseudoId;
    },

    // Store only the id confirmed by the class list transaction.
    rememberClassroomId(name, id) {
        const mappings = this._getStoredMappings();
        mappings.classrooms[name] = id;
        mappings.nextClassroomNum = Math.max(mappings.nextClassroomNum || 1, Number(id.slice(1)) + 1);
        this._saveMappings(mappings);
        this._syncToFirebase('classroom', name, id);
    },

    /**
     * Mint a fresh pseudonymised classroom ID without requiring an internal ID.
     * @returns {string|null} A newly minted C## ID, or null if the cap is reached
     */
    mintClassroomId() {
        const mappings = this._getStoredMappings();
        const num = mappings.nextClassroomNum;
        if (num > this.MAX_CLASSROOMS) {
            console.error('[PseudonymisedIds] Maximum classroom count exceeded');
            return null;
        }

        const pseudoId = 'C' + String(num).padStart(2, '0');
        mappings.classrooms[pseudoId] = pseudoId;
        mappings.nextClassroomNum = num + 1;
        this._saveMappings(mappings);
        this._syncToFirebase('classroom', pseudoId, pseudoId);

        return pseudoId;
    },

    /**
     * Get pseudonymised classroom ID.
     * @param {string} internalClassId - The internal classroom ID
     * @returns {string} Pseudonymised classroom ID (e.g., "C01")
     */
    getClassroomPseudoId(internalClassId) {
        if (!internalClassId) return null;
        // Default Class sandbox → fixed reserved id (see DEFAULT_CLASSROOM_ID).
        if (internalClassId === this.DEFAULT_CLASSROOM_NAME
            || internalClassId === this.DEFAULT_CLASSROOM_ID) {
            return this.DEFAULT_CLASSROOM_ID;
        }
        const mappings = this._getStoredMappings();
        if (mappings.classrooms[internalClassId]) {
            return mappings.classrooms[internalClassId];
        }
        return this.assignClassroomId(internalClassId);
    },

    /**
     * Read the pseudonymised classroom ID WITHOUT triggering an allocation.
     *
     * Meant for UI code that just wants to look up an existing mapping
     * (e.g. rendering a class list, resolving the selected class for a
     * query). Unlike getClassroomPseudoId, it never calls assignClassroomId,
     * so it cannot trip the MAX_CLASSROOMS cap and will not log the
     * "Maximum classroom count exceeded" error on hot render paths.
     *
     * @param {string} internalClassId
     * @returns {string|null} The existing spec C## id, or null if unmapped
     */
    lookupClassroomPseudoId(internalClassId) {
        if (!internalClassId) return null;
        // Default Class sandbox → fixed reserved id (see DEFAULT_CLASSROOM_ID).
        if (internalClassId === this.DEFAULT_CLASSROOM_NAME
            || internalClassId === this.DEFAULT_CLASSROOM_ID) {
            return this.DEFAULT_CLASSROOM_ID;
        }
        const mappings = this._getStoredMappings();
        return mappings.classrooms[internalClassId] || null;
    },

    /**
     * A class as somebody typed it at a paper page, by its letters and digits
     * alone: without capitals, accents, spaces and marks, and with one letter
     * for the Greek and the Latin capital that look the same. "Β2" from a
     * Greek keyboard, "B2" and "B 2" are one class.
     */
    typedClassKey(text) {
        const latin = { α: 'a', β: 'b', ε: 'e', ζ: 'z', η: 'h', ι: 'i', κ: 'k', μ: 'm', ν: 'n', ο: 'o', ρ: 'p', τ: 't', υ: 'y', χ: 'x', ς: 'σ' };
        return String(text == null ? '' : text).normalize('NFD').toLowerCase()
            .replace(/[^\p{L}\p{N}]+/gu, '')
            .replace(/[αβεζηικμνορτυχς]/g, (c) => latin[c])
            .slice(0, 40);
    },

    /**
     * The C## of the class somebody typed at a paper page, or null: no class of
     * the device is written that way, or more than one is.
     */
    classroomIdForTyped(text) {
        const key = this.typedClassKey(text);
        const found = new Set(Object.entries(this._getStoredMappings().classrooms || {})
            .filter(([name]) => key && this.typedClassKey(name) === key).map(([, id]) => id));
        return found.size === 1 ? [...found][0] : null;
    },

    /**
     * Assign a pseudonymised school ID.
     *
     * @param {string} internalSchoolId - The internal school identifier
     * @returns {string} Pseudonymised ID in format "SCH1"–"SCH9"
     */
    assignSchoolId(internalSchoolId, reservedId) {
        if (!internalSchoolId) return null;

        const mappings = this._getStoredMappings();

        // A number reserved centrally (ensureSchoolId) is recorded as given,
        // never re-minted from the device's own counter — see assignTeacherId.
        if (reservedId !== undefined) {
            if (typeof reservedId !== 'string' || !this.SCHOOL_ID_REGEX.test(reservedId)) return null;
            mappings.schools[internalSchoolId] = reservedId;
            const n = Number(reservedId.slice(3));
            if (n >= mappings.nextSchoolNum) mappings.nextSchoolNum = n + 1;
            this._saveMappings(mappings);
            return reservedId;
        }

        if (mappings.schools[internalSchoolId]) {
            return mappings.schools[internalSchoolId];
        }

        const num = mappings.nextSchoolNum;
        if (num > this.MAX_SCHOOLS) {
            console.error('[PseudonymisedIds] Maximum school count exceeded');
            return null;
        }

        const pseudoId = 'SCH' + num;
        mappings.schools[internalSchoolId] = pseudoId;
        mappings.nextSchoolNum = num + 1;
        this._saveMappings(mappings);
        this._syncToFirebase('school', internalSchoolId, pseudoId);

        return pseudoId;
    },

    /**
     * Assign a pseudonymised teacher ID.
     *
     * @param {string} internalTeacherId - The internal teacher identifier
     * @returns {string} Pseudonymised ID in format "TCH1"–"TCH2"
     */
    assignTeacherId(internalTeacherId, reservedId) {
        if (!internalTeacherId) return null;

        const mappings = this._getStoredMappings();

        // A number reserved centrally (ensureTeacherId) or already stamped on
        // the teacher's own doc is recorded as given — never re-minted from
        // the device's own counter, which would hand two teachers on two devices
        // the same TCH1. The counter only moves past it.
        if (reservedId !== undefined) {
            if (typeof reservedId !== 'string' || !this.TEACHER_ID_REGEX.test(reservedId)) return null;
            mappings.teachers[internalTeacherId] = reservedId;
            const n = Number(reservedId.slice(3));
            if (n >= mappings.nextTeacherNum) mappings.nextTeacherNum = n + 1;
            this._saveMappings(mappings);
            return reservedId;
        }

        if (mappings.teachers[internalTeacherId]) {
            return mappings.teachers[internalTeacherId];
        }

        const num = mappings.nextTeacherNum;
        if (num > this.MAX_TEACHERS) {
            console.error('[PseudonymisedIds] Maximum teacher count exceeded');
            return null;
        }

        const pseudoId = 'TCH' + num;
        mappings.teachers[internalTeacherId] = pseudoId;
        mappings.nextTeacherNum = num + 1;
        this._saveMappings(mappings);
        this._syncToFirebase('teacher', internalTeacherId, pseudoId);

        return pseudoId;
    },

    /**
     * The opaque key of a school name: the name folded (case, accents,
     * punctuation, spacing — "1ο ΕΠΑΛ Αθηνών" and "1ο επαλ αθηνων." are one
     * school) and salted into a k_<hex8> digest by opaqueLocalKey. The key,
     * never the name, is what the shared registry holds; '' for a blank name.
     */
    schoolKey(name) {
        const folded = String(name == null ? '' : name)
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/ς/g, 'σ')
            .replace(/[.,;:·'"«»()\-–—_/\\]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return folded ? this.opaqueLocalKey('school::' + folded) : '';
    },

    /**
     * The SCH# pseudonym of a school, the same for every teacher who names
     * it and on every device.
     *
     * The owner's decision: a School field on the teacher
     * profile, and only the SCH# pseudonym leaves the platform. assignSchoolId
     * alone cannot give that: its counter is per device, so two teachers of
     * one school would get different numbers and two schools the same one.
     * So the number is RESERVED in the shared registry, keyed by the school's
     * opaque key (schoolKey): the `pseudonymised_ids/school_SCH#` doc whose
     * internalId is the key is the school's number; a school not seen yet takes
     * the first free SCH#, in one transaction, so two teachers naming two new
     * schools at once cannot both win it. The registry holds the salted key,
     * never the name (the rules accept only opaque tokens there). The number
     * is then recorded in the local mapping through assignSchoolId.
     *
     * @param {string} schoolName as the teacher typed it
     * @returns {Promise<string|null>} 'SCH#', or null (blank name, offline,
     *   or every number taken)
     */
    async ensureSchoolId(schoolName) {
        const key = this.schoolKey(schoolName);
        if (!key) return null;
        const mapped = this._getStoredMappings().schools[key];
        if (mapped && this.SCHOOL_ID_REGEX.test(mapped)
            && await this._isStillReserved('school_' + mapped, key)) return mapped;
        const reserved = await this._reserveSchoolNumber(key);
        return reserved ? this.assignSchoolId(key, reserved) : null;
    },

    /**
     * Does the shared registry hold the number the device remembers? It holds
     * none after the live data was cleared (scripts/wipe-firebase.mjs), while
     * the browser and a kept account go on: the remembered number was used
     * again, unreserved, and the next teacher or school was given the same one.
     * A registry that cannot be read (offline) leaves the device's word.
     * @returns {Promise<boolean>}
     */
    async _isStillReserved(docId, internalId) {
        try {
            const snap = await this._getDb().collection('pseudonymised_ids').doc(docId).get();
            if (snap.metadata && snap.metadata.fromCache) return true;
            return snap.exists && (snap.data() || {}).internalId === internalId;
        } catch (e) {
            return true;
        }
    },

    /**
     * Find or reserve the school's number in one transaction: read every
     * `school_SCH<n>` doc, return the one holding the key, else create the
     * first free one with it.
     * @returns {Promise<string|null>}
     */
    async _reserveSchoolNumber(key) {
        const db = this._getDb();
        if (!db || typeof db.runTransaction !== 'function') return null;
        const max = this.MAX_SCHOOLS;
        try {
            const found = await db.runTransaction(async (tx) => {
                const refs = [];
                for (let n = 1; n <= max; n++) {
                    refs.push(db.collection('pseudonymised_ids').doc('school_SCH' + n));
                }
                const snaps = [];
                for (const ref of refs) snaps.push(await tx.get(ref));
                for (let i = 0; i < snaps.length; i++) {
                    const d = snaps[i].exists ? (snaps[i].data() || {}) : null;
                    if (d && d.internalId === key) return 'SCH' + (i + 1);
                }
                for (let i = 0; i < snaps.length; i++) {
                    if (snaps[i].exists) continue;
                    const pseudoId = 'SCH' + (i + 1);
                    tx.set(refs[i], {
                        entityType: 'school',
                        internalId: key,
                        pseudoId,
                        assignedAt: new Date().toISOString()
                    });
                    return pseudoId;
                }
                return null;
            });
            if (!found) {
                console.error('[PseudonymisedIds] every school pseudonym (SCH1–SCH' + max + ') is reserved');
            }
            return found;
        } catch (e) {
            console.warn('[PseudonymisedIds] school pseudonym reservation failed:', e);
            return null;
        }
    },

    /**
     * The signed-in teacher's pseudonymous id, made the same on every device
     * and distinct from every other teacher's.
     *
     * The export's teacher level (analysis_main.teacher_id) translates the
     * owning teacher's uid through `mappings.teachers`, and nothing ever
     * filled it, so the column was empty on every row. assignTeacherId alone
     * cannot fill it safely: its counter is per device, so two teachers on
     * two devices both mint TCH1. The hub calls ensureTeacherId at a signed-in
     * teacher's start instead (hub.html gateEnsureTeacherPseudonym):
     *
     *   1. the number stamped on the teacher's own `teachers/{uid}` doc
     *      (`pseudonymousTeacherId`) wins — it is the one the teacher already
     *      holds, on whichever device it was reserved;
     *   2. else the local mapping, if it has one and the registry still
     *      holds the number (the hub stamps it);
     *   3. else a number is RESERVED centrally: the first `TCH#` whose
     *      `pseudonymised_ids/teacher_TCH#` doc does not exist, created in a
     *      transaction, so two teachers reserving at once cannot both win it.
     *      The doc holds no uid (the rules accept only opaque tokens), so
     *      the stamp on the teacher's doc is what ties the number to the
     *      account across devices.
     *
     * Whichever source it comes from, the number is recorded in the local
     * mapping through assignTeacherId. Offline or without a database it
     * resolves null and nothing is minted locally — an empty teacher_id is
     * honest, a device-local TCH1 is a collision waiting to happen.
     *
     * @param {string} internalTeacherId the teacher's auth uid
     * @param {string} [stampedId] `teachers/{uid}.pseudonymousTeacherId`, if any
     * @returns {Promise<string|null>} 'TCH#', or null
     */
    async ensureTeacherId(internalTeacherId, stampedId) {
        if (!internalTeacherId) return null;
        if (typeof stampedId === 'string' && this.TEACHER_ID_REGEX.test(stampedId)) {
            return this.assignTeacherId(internalTeacherId, stampedId);
        }
        const mapped = this._getStoredMappings().teachers[internalTeacherId];
        if (mapped && this.TEACHER_ID_REGEX.test(mapped)
            && await this._isStillReserved('teacher_' + mapped, mapped)) return mapped;
        const reserved = await this._reserveTeacherNumber();
        return reserved ? this.assignTeacherId(internalTeacherId, reserved) : null;
    },

    /**
     * Reserve the first free TCH# centrally (see ensureTeacherId). One
     * transaction per candidate: read `pseudonymised_ids/teacher_TCH<n>`,
     * create it when absent. A transaction that loses a race is retried by
     * the SDK, sees the doc, and the loop moves on to the next number.
     * @returns {Promise<string|null>}
     */
    async _reserveTeacherNumber() {
        const db = this._getDb();
        if (!db || typeof db.runTransaction !== 'function') return null;
        try {
            for (let n = 1; n <= this.MAX_TEACHERS; n++) {
                const pseudoId = 'TCH' + n;
                const ref = db.collection('pseudonymised_ids').doc('teacher_' + pseudoId);
                const won = await db.runTransaction(async (tx) => {
                    const snap = await tx.get(ref);
                    if (snap.exists) return false;
                    tx.set(ref, {
                        entityType: 'teacher',
                        internalId: pseudoId,
                        pseudoId,
                        assignedAt: new Date().toISOString()
                    });
                    return true;
                });
                if (won) return pseudoId;
            }
            console.error('[PseudonymisedIds] every teacher pseudonym (TCH1–TCH' +
                this.MAX_TEACHERS + ') is reserved');
        } catch (e) {
            console.warn('[PseudonymisedIds] teacher pseudonym reservation failed:', e);
        }
        return null;
    },

    // ==========================================
    // BULK / CONVENIENCE METHODS
    // ==========================================

    /**
     * Translate any internal ID to its pseudonymised form.
     * Detects the ID type from its prefix and returns the correct pseudonymised ID.
     *
     * Fail closed. translate() does not end in `return internalId`: handing back
     * whatever it was given when it has no mapping would be wrong. The mappings live in
     * the CALLING device's localStorage, which never holds every learner's, so
     * a raw Firebase uid, a typed student name or an email address would pass
     * straight through a function whose entire job is to stop exactly that —
     * and every one of the module's callers feeds an `*_id` export column or
     * an analytics event field, so none of them ever wants the raw value.
     *
     * An unmappable value returns null. Callers that need something to
     * write fall through to their own hashed fallback, which is what they
     * do when the module is absent.
     *
     * A device-provisional id ("S001-k3f9x2q") still passes through: it IS the
     * pseudonym until the central reservation lands, and dropping it would
     * blank the participant column for every offline-minted row.
     *
     * @param {string} internalId - Any internal ID
     * @returns {string|null} The pseudonymised ID, or null when the value
     *   cannot be resolved to one
     */
    translate(internalId) {
        if (!internalId) return null;

        // Already a pseudonymised ID?
        if (/^S\d{3}$/.test(internalId) ||
            /^T\d{3}$/.test(internalId) ||
            /^C\d{2}$/.test(internalId) ||
            /^SCH\d$/.test(internalId) ||
            /^TCH\d$/.test(internalId)) {
            return internalId;
        }

        // Detect type and translate
        if (internalId.startsWith('student_') || internalId.startsWith('p_')) {
            return this.getStudentPseudoId(internalId);
        }
        if (internalId.startsWith('team_')) {
            return this.getTeamPseudoId(internalId);
        }

        // Check if it's in any mapping
        const mappings = this._getStoredMappings();
        if (mappings.students[internalId]) return mappings.students[internalId];
        if (mappings.teams[internalId]) return mappings.teams[internalId];
        if (mappings.classrooms[internalId]) return mappings.classrooms[internalId];
        if (mappings.schools[internalId]) return mappings.schools[internalId];
        if (mappings.teachers[internalId]) return mappings.teachers[internalId];

        // A provisional id is the device's pseudonym until the reservation
        // lands — non-identifying by construction, and the value the rows
        // written in that window actually carry. Checked AFTER the mappings,
        // never before: _adoptReservedStudentId forward-maps provisional →
        // final, and short-circuiting here would make translate(provisional)
        // keep returning the provisional forever, breaking the upgrade the
        // whole reservation mechanism exists to deliver.
        if (this.isProvisionalStudentId(internalId)) return internalId;

        // A PAPER-arm id ("P_1f4a9c22") IS the pseudonym, and it was
        // falling through to the null below on every device, including the
        // kiosk that minted it. The mint stores `students['k_…'] = 'P_…'`, so
        // a lookup BY the P_ value never hits a forward map, and the
        // `startsWith('p_')` branch above is lowercase. isExportablePseudonym
        // already accepts the P_ shape — but every consumer calls translate()
        // first, so that acceptance was unreachable.
        //
        // The cost was one whole level of the medium factor: analysis_main
        // drops any row whose participant key is null, so every paper-kiosk
        // student vanished from the flagship one-row-per-student file, and
        // every paper T1/T2/T3 questionnaire row exported student_id = null,
        // making the within-subject join for that arm unrecoverable. All of
        // it announced by a single console.warn.
        //
        // Checked AFTER the mappings for the same reason as the provisional
        // above: a pass-through that short-circuits first can never be
        // superseded by a future forward map.
        if (this.PAPER_STUDENT_ID_REGEX.test(internalId)) return internalId;

        // No mapping, no pseudonym. Returning `internalId` here is what
        // let raw identifiers through the firewall.
        return null;
    },

    /**
     * Get all current ID mappings (for debugging/admin).
     * @returns {Object} All mappings
     */
    /**
     * Every distinct student id the LOCAL DEVICE has written research data under,
     * newest first.
     *
     * A device that could not reach the central reservation logs events
     * and sessions under a PROVISIONAL id ("S001-k3f9x2q"). When the
     * reservation lands, _adoptReservedStudentId rewrites the live
     * participantId to the final S### — but it cannot rewrite the Firestore
     * docs already written. ConsentManager.revokeConsent then filed a deletion
     * request carrying only the FINAL id, and the cascade's
     * `where participantId == 'S005'` never matched the provisional-era docs.
     * They survived an erasure the student had asked for and been told was
     * done.
     *
     * DELIBERATELY narrow. The method returns only ids that are unambiguously the
     * device's own: the reserved id, the provisional it upgraded from, and
     * whatever the live analytics module is stamping. It does NOT walk the
     * `students` map, which on a shared kiosk holds OTHER students' codes —
     * filing an erasure for one of those would delete a third party's research
     * data on the strength of them having once used the same browser.
     *
     * @param {Object} [extra] - Additional ids the caller knows about (e.g.
     *   the live LA participantId, which is not stored in the mappings).
     * @returns {string[]} Distinct ids, most-specific first
     */
    getDeviceStudentIds(extra) {
        const out = [];
        const push = (v) => {
            if (typeof v !== 'string') return;
            const id = v.trim();
            if (!id) return;
            // Shape guard: only ever file an erasure for something that looks
            // like one of our own ids. A stray raw value here would be a
            // deletion request naming a real person.
            if (!this.STUDENT_ID_REGEX.test(id) && !this.isProvisionalStudentId(id)) return;
            if (out.indexOf(id) === -1) out.push(id);
        };

        if (extra) {
            if (Array.isArray(extra)) extra.forEach(push);
            else push(extra);
        }

        let mappings = null;
        try { mappings = this._getStoredMappings(); } catch (_) { mappings = null; }
        if (mappings) {
            push(mappings.reservedStudentId);
            push(mappings.provisionalStudentId);
            // The forward map the upgrade wrote: provisional → final. Only
            // entries whose VALUE is the device's reserved id qualify, which
            // is what keeps a shared kiosk's other students out.
            const reserved = mappings.reservedStudentId;
            if (reserved && mappings.students) {
                Object.keys(mappings.students).forEach((k) => {
                    if (mappings.students[k] === reserved) push(k);
                });
            }
        }
        return out;
    },

    getAllMappings() {
        return this._getStoredMappings();
    },

    /**
     * Get a summary of assigned IDs.
     * @returns {Object} Summary counts and ranges
     */
    getSummary() {
        const mappings = this._getStoredMappings();
        return {
            students: {
                assigned: Object.keys(mappings.students).length,
                max: this.MAX_STUDENTS,
                nextId: 'S' + String(mappings.nextStudentNum).padStart(3, '0')
            },
            teams: {
                assigned: Object.keys(mappings.teams).length,
                max: this.MAX_TEAMS,
                nextId: 'T' + String(mappings.nextTeamNum).padStart(3, '0')
            },
            classrooms: {
                assigned: Object.keys(mappings.classrooms).length,
                max: this.MAX_CLASSROOMS
            },
            schools: {
                assigned: Object.keys(mappings.schools).length,
                max: this.MAX_SCHOOLS
            },
            teachers: {
                assigned: Object.keys(mappings.teachers).length,
                max: this.MAX_TEACHERS
            }
        };
    },

    // ==========================================
    // ID CONSISTENCY VALIDATION
    // ==========================================

    /**
     * Validate consistency of ID mappings across all stored data.
     * Checks that:
     * - All forward mappings have reverse mappings
     * - No duplicate pseudonymised IDs
     * - IDs are in the correct format
     * - Stored analytics data uses pseudonymised IDs consistently
     *
     * Console diagnostic only — no page or script calls it. A student
     * pseudonym may be a final S###, a device-provisional S###-suffix, a
     * paper-arm P_xxxxxxxx or a legacy counter-minted P###; and one pseudonym
     * legitimately has several forward keys (the upgrade maps the provisional
     * onto the final, kiosk re-keying maps legacy forms onto the canonical
     * key), with the reverse map naming just one of them.
     *
     * @returns {Object} Validation result with issues array
     */
    validateIdConsistency() {
        const issues = [];
        const mappings = this._getStoredMappings();

        // Check forward/reverse mapping consistency for students
        Object.entries(mappings.students).forEach(([internal, pseudo]) => {
            const back = mappings.reverseStudents[pseudo];
            if (!back) {
                issues.push({
                    type: 'missing_reverse',
                    entity: 'student',
                    pseudoId: pseudo,
                    internalId: internal
                });
            } else if (back !== internal && mappings.students[back] !== pseudo) {
                // The reverse entry may name a sibling forward key of the
                // same pseudonym (provisional → final); it must not name a
                // key that maps elsewhere.
                issues.push({
                    type: 'reverse_mismatch',
                    entity: 'student',
                    pseudoId: pseudo,
                    expected: internal,
                    actual: back
                });
            }
            if (!this.isExportablePseudonym(pseudo) && !/^P\d{3}$/.test(pseudo)) {
                issues.push({
                    type: 'invalid_format',
                    entity: 'student',
                    pseudoId: pseudo
                });
            }
        });

        // Check forward/reverse mapping consistency for teams
        Object.entries(mappings.teams).forEach(([internal, pseudo]) => {
            if (!mappings.reverseTeams[pseudo]) {
                issues.push({
                    type: 'missing_reverse',
                    entity: 'team',
                    pseudoId: pseudo,
                    internalId: internal
                });
            }
            if (mappings.reverseTeams[pseudo] !== internal) {
                issues.push({
                    type: 'reverse_mismatch',
                    entity: 'team',
                    pseudoId: pseudo,
                    expected: internal,
                    actual: mappings.reverseTeams[pseudo]
                });
            }
            if (!/^T\d{3}$/.test(pseudo)) {
                issues.push({
                    type: 'invalid_format',
                    entity: 'team',
                    pseudoId: pseudo
                });
            }
        });

        // Check for duplicate pseudonymised IDs. A forward alias (a superseded
        // provisional or legacy pseudonym keyed onto its final id) is one
        // student under two keys, not two students under one code.
        const studentPseudoIds = Object.entries(mappings.students)
            .filter(([internal, pseudo]) =>
                internal === pseudo || !this.isExportablePseudonym(internal))
            .map(([, pseudo]) => pseudo);
        const uniqueStudentIds = new Set(studentPseudoIds);
        if (uniqueStudentIds.size !== studentPseudoIds.length) {
            issues.push({
                type: 'duplicate_pseudo_id',
                entity: 'student',
                count: studentPseudoIds.length - uniqueStudentIds.size
            });
        }

        const teamPseudoIds = Object.values(mappings.teams);
        const uniqueTeamIds = new Set(teamPseudoIds);
        if (uniqueTeamIds.size !== teamPseudoIds.length) {
            issues.push({
                type: 'duplicate_pseudo_id',
                entity: 'team',
                count: teamPseudoIds.length - uniqueTeamIds.size
            });
        }

        // Check stored analytics sessions for ID consistency
        try {
            const sessions = JSON.parse(localStorage.getItem('la_sessions') || '[]');
            sessions.forEach(sessionId => {
                const raw = localStorage.getItem(`la_session_${sessionId}`);
                if (!raw) return;
                const parsed = JSON.parse(raw);
                const sd = parsed.session || {};

                // Check if participantId has a mapping
                if (sd.participantId && !mappings.students[sd.participantId]) {
                    issues.push({
                        type: 'unmapped_participant',
                        sessionId: sessionId,
                        participantId: sd.participantId
                    });
                }
            });
        } catch (e) {
            issues.push({ type: 'error_checking_sessions', message: e.message });
        }

        return {
            valid: issues.length === 0,
            issueCount: issues.length,
            issues: issues,
            summary: this.getSummary()
        };
    },

    // ==========================================
    // FIREBASE SYNC
    // ==========================================

    /**
     * Persist the full current mapping table to Firestore.
     *
     * Called at first consent so that survey-battery joins can rely on the
     * pseudonymised mapping existing server-side before any event is logged.
     *
     * Writes each entity mapping under collection `pseudonymised_ids` plus a
     * summary doc at `pseudonymised_ids_meta/latest` recording the consenting
     * student/team/classroom so cross-device consistency is maintained.
     *
     * @returns {Promise<boolean>} true if persistence succeeded
     */
    async persistAllMappingsToFirestore() {
        const db = this._getDb();
        if (!db) {
            console.warn('[PseudonymisedIds] Cannot persist to Firestore: no DB available');
            return false;
        }

        // pseudonymised_ids / _meta rules require auth for create/update.
        // Establish an anonymous session once up front (idempotent) so the
        // batch below isn't denied. _syncToFirebase also guards individually.
        if (window.FirebaseService && window.FirebaseService.ensureAuth) {
            await window.FirebaseService.ensureAuth();
        }

        const mappings = this._getStoredMappings();
        const writes = [];

        Object.entries(mappings.students || {}).forEach(([internalId, pseudoId]) => {
            // Provisional (device-suffixed) ids are never synced as mapping
            // docs: the CENTRAL reservation writes the real student_S### doc
            // — with the provisional recorded as internalId — when it lands.
            if (this.isProvisionalStudentId(pseudoId)) return;
            writes.push(this._syncToFirebase('student', internalId, pseudoId));
        });
        Object.entries(mappings.teams || {}).forEach(([internalId, pseudoId]) => {
            writes.push(this._syncToFirebase('team', internalId, pseudoId));
        });
        Object.entries(mappings.classrooms || {}).forEach(([internalId, pseudoId]) => {
            writes.push(this._syncToFirebase('classroom', internalId, pseudoId));
        });
        Object.entries(mappings.schools || {}).forEach(([internalId, pseudoId]) => {
            writes.push(this._syncToFirebase('school', internalId, pseudoId));
        });
        Object.entries(mappings.teachers || {}).forEach(([internalId, pseudoId]) => {
            writes.push(this._syncToFirebase('teacher', internalId, pseudoId));
        });

        try {
            await Promise.all(writes);
            await db.collection('pseudonymised_ids_meta').doc('latest').set({
                updatedAt: new Date().toISOString(),
                counts: {
                    students: Object.keys(mappings.students || {}).length,
                    teams: Object.keys(mappings.teams || {}).length,
                    classrooms: Object.keys(mappings.classrooms || {}).length
                }
            }, { merge: true });
            return true;
        } catch (e) {
            console.warn('[PseudonymisedIds] Full mapping persistence failed:', e);
            return false;
        }
    },

    /**
     * Sync an ID mapping to Firebase Firestore.
     * @param {string} entityType - 'student', 'team', 'classroom', 'school', 'teacher'
     * @param {string} internalId - The internal ID
     * @param {string} pseudoId - The pseudonymised ID
     */
    async _syncToFirebase(entityType, internalId, pseudoId) {
        const db = this._getDb();
        if (!db) return;

        // Ensure an anonymous session before the write (rules require auth).
        // ensureAuth() coalesces concurrent callers, so the parallel batch in
        // persistAllMappingsToFirestore() triggers at most one sign-in.
        if (window.FirebaseService && window.FirebaseService.ensureAuth) {
            await window.FirebaseService.ensureAuth();
        } else if (typeof window.MARSVET_ensureKioskAuth === 'function') {
            // The questionnaire and paper-survey pages have no FirebaseService:
            // their own anonymous sign-in (js/kiosk-auth.js). Without it the
            // kiosk's student_P_<hex8> mapping was always refused.
            await window.MARSVET_ensureKioskAuth();
        }

        try {
            // Never persist a caller internalId that could identify
            // anyone. The kiosk pages passed a typed student name here, and
            // the team / classroom / school / teacher paths pass whatever
            // internal name they hold; in a collection any signed-in client
            // could read, that was a name -> S### reverse map for the cohort.
            // _safeInternalId keeps the non-identifying tokens some research
            // joins depend on and collapses everything else to the pseudonym.
            //
            // The local mapping in localStorage still holds whatever key the
            // caller used — that is what makes lookups stable — it simply
            // never leaves the device.
            await db.collection('pseudonymised_ids').doc(`${entityType}_${pseudoId}`).set({
                entityType,
                internalId: this._safeInternalId(internalId, pseudoId),
                pseudoId,
                assignedAt: new Date().toISOString()
            }, { merge: true });
        } catch (e) {
            console.warn('[PseudonymisedIds] Firebase sync failed:', e);
        }
    },

    // `loadFromFirebase()` USED TO BE HERE, and its deletion is the point.
    //
    // It read the WHOLE `pseudonymised_ids` collection and rebuilt
    // `mappings.reverseStudents[pseudoId] = internalId` in localStorage —
    // which is precisely the name -> pseudonym reverse map the rules exist to
    // prevent, assembled on the device rather than stored on the server. It
    // had no callers, so it was a loaded gun rather than a live one.
    //
    // Two things kill it rather than leaving it unused:
    //
    //   1. `list` on that collection is closed to teachers only, so on a
    //      student device it could no longer work anyway — a function that
    //      silently no-ops is worse than one that is gone, because the next
    //      author debugs it instead of questioning it.
    //   2. It is now actively WRONG. It derived counters with
    //      `parseInt(pseudoId.replace('S', ''), 10)`, so once the
    //      paper arm got its own `P###` namespace a paper id yields NaN, no
    //      counter advances, and paper mappings land in the AR bookkeeping.
    //      Reviving it would silently re-merge the two namespaces that had
    //      just been separated.
    //
    // Calling loadFromFirebase() from the paper arm to share the allocation
    // was considered and rejected: `#33b` gave the paper arm a namespace
    // instead, precisely so the kiosks never need to read the collection.

    /**
     * Get the Firestore database reference.
     * @returns {Object|null} Firestore DB or null
     */
    _getDb() {
        if (window.db) return window.db;
        try {
            if (window.firebase && firebase.apps.length) {
                return firebase.firestore();
            }
        } catch (e) { /* ignore */ }
        return null;
    },

    // ==========================================
    // ADMIN / RESET
    // ==========================================

    /**
     * Clear all ID mappings (admin/testing only).
     * WARNING: Clearing will break ID consistency for any existing data.
     */
    clearAllMappings() {
        localStorage.removeItem(this.STORAGE_KEY);
        console.warn('[PseudonymisedIds] All ID mappings cleared');
    }
};

// Make available globally
window.PseudonymisedIds = PseudonymisedIds;
