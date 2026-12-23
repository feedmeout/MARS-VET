/**
 * AR scene config — HVAC & Refrigeration · Extension (outside the six-week
 * sequence) · Location 1 · Pipe Run and Pressure Test.
 *
 * Self-registers into window.AR_SCENES. See docs/AR_SCENE_PLAYBOOK.md.
 *
 * Installation work on a new cold room: the pipe run is one hour into its
 * nitrogen pressure test. Role jigsaw (from the location's
 * hotspot.roleVisibility): every role reads the test gauge (the shared core);
 * the narrator and recorder find the leaking tee J4 (the root cause, so the
 * other two roles get the "share with your team" nudge), the navigator and
 * critic the oxidised joint J7, the recorder and critic the unsupported span,
 * and the navigator and narrator the open wall sleeve W2.
 *
 * Anchors are read from the neutral target art (1200×800):
 * images/scenes/hvac-refrigeration-x1_pipe_run_target.svg.
 */
(function () {
    var entry = {
        scenarioId: 'hvac-refrigeration-x1',
        locationId: 'pipe_run',
        locationIndex: 0,
        targetImg: 'images/scenes/hvac-refrigeration-x1_pipe_run_target.svg',

        // Background-art props the CTA/ring/chip placement passes must not
        // bury (scene coords, 1200×800).
        keepClear: [
            { x: 270, y: 310, w: 120, h: 120 },  // nitrogen test gauge dial
            { x: 680, y: 430, w: 140, h: 100 },  // installation drawing M-03
            { x: 488, y: 108, w: 64, h: 64 },    // wall clock (09:00)
            { x: 1048, y: 112, w: 64, h: 30 }    // CR-2 panel plate
        ],

        // Lively clues (js/ar-lively.js; every station, seam LIVELY-ALL): the unclipped span is measured
        // between the two clips that hold its ends, black scale flakes off
        // joint J7, and the wall clock ticks on.
        lively: {
            students: true,
            // The wall clock (centre 520, 140; face r 27), at 09:00 as printed.
            clocks: [{ x: 520, y: 140, r: 22, color: '#d0342c', from: 5 }],
            visuals: {
                // From the clip at x 343-357 to the clip at x 793-807, just above the pipes
                // (with them in the 3D room: inside their part).
                x1_unsupported_span: { kind: 'measure', base: 'hide', x1: 357, y1: 198, x2: 793, y2: 198 },
                // Off the joint's lower edge (222-258 at y 238).
                x1_oxidised_joint_j7: { kind: 'flakes', base: 'hide', x: 224, y: 237, w: 32, n: 6, fall: 30, seed: 11 }
            }
        },

        // The 3D room (js/ar-depth.js; every station, seam DEPTH-ALL): the corridor's wall and the new
        // cold room deep in the card, the pipe run on its clips just off the
        // wall, the test gauge hanging from it, the cylinder, the trolley and
        // the toolbox on the floor in front. The test gauge's fall is marked
        // below the gauge: its box reaches down to it.
        depth: {
            students: true,
            wall: { y: 640, z: -430 },
            floorNear: 200,
            floor: [{ section: 'Floor' }],
            parts: [
                { id: 'clock', section: 'Wall clock', z: -418, thick: 6, shadow: true, box: { x: 487, y: 107, w: 66, h: 66 } },
                { id: 'drawing', section: 'Installation drawing M-03', z: -414, shadow: true, box: { x: 677, y: 427, w: 146, h: 106 } },
                { id: 'pipes', section: 'Pipe run: suction line', z: -405, thick: 8, shadow: true, box: { x: 81, y: 51, w: 883, h: 240 }, clues: ['x1_unsupported_span'] },
                { id: 'copper', section: 'exposed copper where the insulation', z: -405, box: { x: 81, y: 188, w: 883, h: 78 }, clues: ['x1_oxidised_joint_j7'] },
                { id: 'couplings', section: 'liquid-line couplings', z: -405, box: { x: 591, y: 273, w: 18, h: 22 } },
                { id: 'clips', section: 'Pipe clips', z: -405, box: { x: 187, y: 206, w: 746, h: 76 } },
                { id: 'access', section: 'Access tee and Schrader valve', z: -405, box: { x: 318, y: 251, w: 24, h: 46 } },
                { id: 'j4', section: 'Tee J4 near the cold-room wall', z: -405, box: { x: 869, y: 251, w: 22, h: 58 }, clues: ['x1_leaking_tee_j4'] },
                { id: 'sleeve', section: 'Wall sleeve W2', z: -405, box: { x: 927, y: 197, w: 70, h: 121 }, clues: ['x1_open_wall_sleeve'] },
                { id: 'hose', section: 'Test hose from the regulator', z: -250, box: { x: 216, y: 288, w: 120, h: 130 } },
                { id: 'gauge', section: 'Nitrogen test gauge', z: -250, thick: 10, shadow: true, box: { x: 266, y: 300, w: 193, h: 168 }, clues: ['x1_test_pressure_fall'] }, // keep box
                { id: 'bottle', section: 'Leak-detection spray bottle', base: 705, shadow: true, box: { x: 1001, y: 638, w: 43, h: 69 } },
                { id: 'cylinder', section: 'Oxygen-free nitrogen cylinder', base: 710, shadow: true, box: { x: 156, y: 385, w: 84, h: 327 } },
                { id: 'trolley', section: 'Brazing set on a trolley', base: 730, thick: 20, shadow: true, box: { x: 406, y: 543, w: 223, h: 189 } },
                { id: 'toolbox', section: 'Toolbox', base: 759, thick: 30, shadow: true, box: { x: 692, y: 678, w: 136, h: 83 } }
            ]
        },

        visuals: {
            // Test gauge — the readout sits under the dial so the needle stays visible.
            x1_test_pressure_fall: {
                anim: 'gauge', anchor: { x: 330, y: 462 }, status: 'danger', order: 1,
                readout: { from: 30, to: 27.5, unit: ' bar', decimals: 1, chip: { en: 'TEST<br>30 bar · 60 min', el: 'ΔΟΚΙΜΗ<br>30 bar · 60 λεπ.' } },
                ringOff: { x: 118, y: 30 },
                reading: { en: '27.5 bar', el: '27,5 bar' },
                observed: { en: '27.5 bar at 09:00', el: '27,5 bar στις 09:00' },
                expected: { en: '30 bar held', el: 'σταθερά 30 bar' },
                judge: {
                    q: { en: 'Nitrogen test after one hour?', el: 'Δοκιμή αζώτου μετά από μία ώρα;' },
                    opts: [
                        { label: { en: 'Failed — falling', el: 'Απέτυχε — πέφτει' }, ok: true },
                        { label: { en: 'Passed — holding', el: 'Πέρασε — σταθερή' }, ok: false, why: { en: '“Passed” would mean the gauge still shows 30 bar — but it reads 27.5 bar.', el: 'το «Πέρασε» θα σήμαινε ότι το μανόμετρο δείχνει ακόμη 30 bar — όμως δείχνει 27,5 bar.' } }
                    ]
                },
                note: {
                    term: { en: 'decayed', el: 'υποχωρήσει' },
                    gloss: { en: 'fallen slowly and steadily over time', el: 'πέσει αργά και σταθερά με τον χρόνο' },
                    pre: { en: 'The nitrogen pressure has ', el: 'Η πίεση του αζώτου έχει ' },
                    post: { en: ' from 30 to 27.5 bar in one hour.', el: ' από 30 σε 27,5 bar σε μία ώρα.' },
                    hint: { en: '30 bar at 08:00, 27.5 bar at 09:00 — the pressure has ___.', el: '30 bar στις 08:00, 27,5 bar στις 09:00 — η πίεση έχει ___.' },
                    options: [
                        { word: { en: 'decayed', el: 'υποχωρήσει' }, ok: true },
                        { word: { en: 'stabilised', el: 'σταθεροποιηθεί' }, ok: false, why: { en: 'to stabilise is to stop changing — but the reading kept falling all hour.', el: 'το «σταθεροποιηθεί» σημαίνει ηρεμεί και δεν αλλάζει πια — όμως η ένδειξη συνέχισε να κατεβαίνει όλη την ώρα.' } },
                        { word: { en: 'peaked', el: 'κορυφωθεί' }, ok: false, why: { en: 'to peak is to reach the highest point — but the reading went down, not up.', el: 'το «κορυφωθεί» σημαίνει φτάνει στο ψηλότερο σημείο — όμως η ένδειξη κατέβηκε, δεν ανέβηκε.' } }
                    ]
                }
            },
            // Tee J4 on the liquid line — leak-detection foam drips off the joint.
            x1_leaking_tee_j4: {
                anim: 'leak', anchor: { x: 880, y: 266 }, status: 'danger', order: 2, root: true,
                mark: { fall: 30, color: '#dff0f6', pool: false }, ringOff: { x: 0, y: -112 },
                // The foam on the joint, as on the printed picture.
                art: [
                    ['ellipse', { cx: 880, cy: 262, rx: 19, ry: 13, fill: '#eef7fa', stroke: '#9fc7d6', 'stroke-width': 1.5, opacity: 0.95 }],
                    ['g', { fill: '#ffffff', stroke: '#8fbdcd', 'stroke-width': 1.2 }, [
                        ['circle', { cx: 870, cy: 255, r: 5 }], ['circle', { cx: 883, cy: 251, r: 6 }], ['circle', { cx: 893, cy: 259, r: 4.5 }],
                        ['circle', { cx: 875, cy: 268, r: 4 }], ['circle', { cx: 889, cy: 270, r: 5 }], ['circle', { cx: 898, cy: 250, r: 3 }],
                        ['circle', { cx: 862, cy: 263, r: 3 }]
                    ]]
                ],
                reading: { en: 'FOAM at J4', el: 'ΑΦΡΟΣ στο J4' },
                observed: { en: 'foam growing', el: 'αφρός που μεγαλώνει' },
                expected: { en: 'clear film', el: 'διάφανη μεμβράνη' },
                judge: {
                    q: { en: 'Condition of tee J4 under the leak spray?', el: 'Κατάσταση του ταφ J4 με το σπρέι ανίχνευσης;' },
                    opts: [
                        { label: { en: 'Leaking', el: 'Διαρρέει' }, ok: true },
                        { label: { en: 'Tight', el: 'Στεγανό' }, ok: false, why: { en: '“Tight” would mean the spray film stays clear — but foam keeps growing on J4.', el: 'το «Στεγανό» θα σήμαινε ότι το σπρέι μένει διάφανο — όμως ο αφρός μεγαλώνει πάνω στο ταφ J4.' } }
                    ]
                },
                note: {
                    term: { en: 'bubbling', el: 'αφρίζει' },
                    gloss: { en: 'forming small pockets of gas inside a liquid', el: 'βγάζει μικρές φυσαλίδες αερίου μέσα σε υγρό' },
                    pre: { en: 'The leak-detection spray on tee J4 is ', el: 'Το σπρέι ανίχνευσης διαρροών στο ταφ J4 ' },
                    post: { en: ' steadily on the liquid line.', el: ' συνεχώς πάνω στη γραμμή υγρού.' },
                    hint: { en: 'Gas escapes, so the soapy film is ___.', el: 'Το αέριο που διαφεύγει μέσα από σαπουνάδα την κάνει να ___.' },
                    options: [
                        { word: { en: 'bubbling', el: 'αφρίζει' }, ok: true },
                        { word: { en: 'sweating', el: 'ιδρώνει' }, ok: false, why: { en: 'a sweating pipe collects water drops from damp air — but the pipes are not cold.', el: 'το «ιδρώνει» σημαίνει μαζεύει σταγόνες νερού από τον υγρό αέρα — όμως οι σωλήνες δεν είναι κρύοι.' } },
                        { word: { en: 'sparking', el: 'σπινθηρίζει' }, ok: false, why: { en: 'to spark is to give off electric flashes — but no power reaches tee J4.', el: 'το «σπινθηρίζει» σημαίνει βγάζει ηλεκτρικές λάμψεις — όμως στο ταφ J4 δεν φτάνει ρεύμα.' } }
                    ]
                }
            },
            // Brazed joint J7 on the suction line — reticle hugs the coupling.
            x1_oxidised_joint_j7: {
                anim: 'mark', anchor: { x: 240, y: 230 }, status: 'danger', order: 3,
                mark: { w: 30, h: 22, text: { en: 'J7 · SUCTION', el: 'J7 · ΑΝΑΡΡΟΦΗΣΗ' } }, ringOff: { x: -72, y: 84 },
                // The dark, flaking scale round the joint, as on the printed picture.
                art: [
                    ['rect', { x: 222, y: 222, width: 36, height: 16, fill: '#4a3427' }],
                    ['rect', { x: 222, y: 222, width: 36, height: 4, fill: '#6a4c38' }],
                    ['rect', { x: 232, y: 219, width: 16, height: 22, rx: 3, fill: '#2b2420', stroke: '#15110e', 'stroke-width': 1.5 }],
                    ['g', { fill: '#1a1512' }, [
                        ['ellipse', { cx: 240, cy: 230, rx: 17, ry: 9, opacity: 0.55 }], ['ellipse', { cx: 228, cy: 228, rx: 5, ry: 3 }],
                        ['ellipse', { cx: 253, cy: 233, rx: 4, ry: 3 }], ['ellipse', { cx: 237, cy: 236, rx: 6, ry: 2.5 }]
                    ]],
                    ['g', { fill: '#7a6656', opacity: 0.9 }, [
                        ['path', { d: 'M225 224 l4 -3 l3 4 z' }], ['path', { d: 'M246 223 l5 1 l-2 4 z' }], ['path', { d: 'M250 235 l5 2 l-4 3 z' }]
                    ]],
                    ['g', { fill: '#0e0c0a', opacity: 0.8 }, [
                        ['circle', { cx: 214, cy: 224, r: 2 }], ['circle', { cx: 265, cy: 234, r: 2.2 }], ['circle', { cx: 242, cy: 244, r: 1.8 }]
                    ]]
                ],
                reading: { en: 'J7 dark scale', el: 'J7 σκούρα επικάθιση' },
                observed: { en: 'black, flaking copper', el: 'μαύρος χαλκός που ξεφλουδίζει' },
                expected: { en: 'bright, clean joint', el: 'λαμπερή, καθαρή σύνδεση' },
                judge: {
                    q: { en: 'Brazed joint J7?', el: 'Συγκόλληση J7;' },
                    opts: [
                        { label: { en: 'Oxidised', el: 'Οξειδωμένη' }, ok: true },
                        { label: { en: 'Clean', el: 'Καθαρή' }, ok: false, why: { en: '“Clean” would mean bright copper like its neighbours — but J7 is black and flaking.', el: 'το «Καθαρή» θα σήμαινε λαμπερό χαλκό, όπως στις διπλανές — όμως η J7 είναι μαύρη και ξεφλουδίζει.' } }
                    ]
                },
                note: {
                    term: { en: 'discoloured', el: 'μαυρίσει' },
                    gloss: { en: 'changed to a darker, unusual colour', el: 'πάρει σκούρο, σχεδόν μαύρο χρώμα' },
                    pre: { en: 'The copper around joint J7 is ', el: 'Ο χαλκός γύρω από τη συγκόλληση J7 έχει ' },
                    post: { en: ' and flaking, unlike the clean joints beside it.', el: ' και ξεφλουδίζει, σε αντίθεση με τις διπλανές.' },
                    hint: { en: 'Bright copper elsewhere, dark copper at J7 — the joint is ___.', el: 'Λαμπερός χαλκός αλλού, σκούρος στη J7 — ο χαλκός έχει ___.' },
                    options: [
                        { word: { en: 'discoloured', el: 'μαυρίσει' }, ok: true },
                        { word: { en: 'dented', el: 'βουλιάξει' }, ok: false, why: { en: 'dented means pushed in by a knock — but the pipe at J7 is still round.', el: 'το «βουλιάξει» σημαίνει ότι πατήθηκε από χτύπημα — όμως ο σωλήνας στη J7 μένει στρογγυλός.' } },
                        { word: { en: 'insulated', el: 'μονωθεί' }, ok: false, why: { en: 'insulated means wrapped in foam — but J7 is bare copper, open for the test.', el: 'το «μονωθεί» σημαίνει τυλίχτηκε σε αφρώδες υλικό — όμως ο χαλκός στη J7 μένει γυμνός για τη δοκιμή.' } }
                    ]
                }
            },
            // The 4.5 m span between the clips at 350 and 800 — a region read on the sag.
            x1_unsupported_span: {
                anim: 'mark', anchor: { x: 575, y: 262 }, status: 'beacon', order: 4,
                mark: { w: 210, h: 40, text: { en: 'SPAN 4.5 M', el: 'ΑΝΟΙΓΜΑ 4,5 M' } }, ringOff: { x: 0, y: 92 },
                reading: { en: 'SPAN 4.5 m', el: 'ΑΝΟΙΓΜΑ 4,5 m' },
                observed: { en: 'no clips for 4.5 m', el: 'χωρίς στηρίγματα για 4,5 m' },
                expected: { en: 'clip every 1.5 m', el: 'στήριγμα ανά 1,5 m' },
                judge: {
                    q: { en: 'Support of the pipe run between the clips?', el: 'Στήριξη του δικτύου ανάμεσα στα στηρίγματα;' },
                    opts: [
                        { label: { en: 'Unsupported', el: 'Χωρίς στήριξη' }, ok: true },
                        { label: { en: 'Supported', el: 'Στηριγμένο' }, ok: false, why: { en: '“Supported” would mean clips every 1.5 m — but a 4.5 m span has none.', el: 'το «Στηριγμένο» θα σήμαινε στηρίγματα ανά 1,5 m — όμως ένα άνοιγμα 4,5 m δεν έχει κανένα.' } }
                    ]
                },
                note: {
                    term: { en: 'sagging', el: 'κάνουν κοιλιά' },
                    gloss: { en: 'bending down in the middle under their own weight', el: 'λυγίζουν προς τα κάτω στη μέση από το βάρος τους' },
                    pre: { en: 'With no clips over 4.5 m, the pipes are ', el: 'Χωρίς στηρίγματα σε άνοιγμα 4,5 m, οι σωλήνες ' },
                    post: { en: ' in the middle.', el: ' στη μέση.' },
                    hint: { en: 'Nothing holds the middle of the run up — the pipes are ___.', el: 'Τίποτα δεν κρατά τη μέση του δικτύου — οι σωλήνες ___.' },
                    options: [
                        { word: { en: 'sagging', el: 'κάνουν κοιλιά' }, ok: true },
                        { word: { en: 'expanding', el: 'διαστέλλονται' }, ok: false, why: { en: 'to expand is to grow longer with heat — but the corridor stays at 19 °C.', el: 'το «διαστέλλονται» σημαίνει μακραίνουν με τη ζέστη — όμως ο διάδρομος μένει σταθερά στους 19 °C.' } },
                        { word: { en: 'vibrating', el: 'δονούνται' }, ok: false, why: { en: 'to vibrate is to shake quickly — but the system is not running yet.', el: 'το «δονούνται» σημαίνει τρέμουν γρήγορα πέρα δώθε — όμως το σύστημα δεν λειτουργεί ακόμη.' } }
                    ]
                }
            },
            // Wall sleeve W2 — corridor air through the open gap around the pipes.
            x1_open_wall_sleeve: {
                anim: 'gasket', anchor: { x: 962, y: 296 }, status: 'info', order: 5,
                ringOff: { x: 0, y: 100 },
                // The gap inside the sleeve, with the pipes through it, as on the printed picture.
                art: [
                    ['rect', { x: 940, y: 210, width: 44, height: 76, rx: 2, fill: '#1c2126' }],
                    ['path', { d: 'M944 214 L952 282', stroke: '#46505a', 'stroke-width': 2, opacity: 0.6 }],
                    ['rect', { x: 940, y: 223, width: 22, height: 14, fill: '#c47c4a' }],
                    ['rect', { x: 940, y: 257, width: 22, height: 10, fill: '#a85f33' }]
                ],
                reading: { en: 'GAP at W2', el: 'ΚΕΝΟ στο W2' },
                observed: { en: 'open gap round pipes', el: 'ανοιχτό κενό γύρω από τους σωλήνες' },
                expected: { en: 'filled on both faces', el: 'γεμισμένο και στις δύο πλευρές' },
                judge: {
                    q: { en: 'Wall sleeve W2 around the pipes?', el: 'Χιτώνιο διέλευσης W2 γύρω από τους σωλήνες;' },
                    opts: [
                        { label: { en: 'Gap open', el: 'Ανοιχτό κενό' }, ok: true },
                        { label: { en: 'Sealed', el: 'Σφραγισμένο' }, ok: false, why: { en: '“Sealed” would mean filled on both faces — but an open gap runs round the pipes.', el: 'το «Σφραγισμένο» θα σήμαινε γεμάτο και στις δύο πλευρές — όμως γύρω από τους σωλήνες υπάρχει κενό.' } }
                    ]
                },
                note: {
                    term: { en: 'unsealed', el: 'ασφράγιστο' },
                    gloss: { en: 'not closed up, so air can pass through', el: 'δεν έχει κλείσει, οπότε περνά αέρας' },
                    pre: { en: 'Wall sleeve W2 is ', el: 'Το χιτώνιο διέλευσης W2 είναι ' },
                    post: { en: ', with a gap all round the pipes.', el: ', με κενό γύρω γύρω από τους σωλήνες.' },
                    hint: { en: 'Nothing fills the space around the pipes — the sleeve is ___.', el: 'Τίποτα δεν γεμίζει τον χώρο γύρω από τους σωλήνες — το χιτώνιο είναι ___.' },
                    options: [
                        { word: { en: 'unsealed', el: 'ασφράγιστο' }, ok: true },
                        { word: { en: 'flooded', el: 'πλημμυρισμένο' }, ok: false, why: { en: 'flooded means filled with water — but the sleeve is dry and empty.', el: 'το «πλημμυρισμένο» σημαίνει γεμάτο νερό — όμως το χιτώνιο είναι στεγνό και άδειο.' } },
                        { word: { en: 'overloaded', el: 'υπερφορτωμένο' }, ok: false, why: { en: 'overloaded means carrying too much weight — but the sleeve carries no load.', el: 'το «υπερφορτωμένο» σημαίνει σηκώνει περισσότερο βάρος απ’ όσο πρέπει — όμως το χιτώνιο δεν σηκώνει φορτίο.' } }
                    ]
                }
            }
        }
    };

    var R = (window.AR_SCENES = window.AR_SCENES || {});
    var byScn = (R[entry.scenarioId] = R[entry.scenarioId] || {});
    byScn[entry.locationIndex] = entry;
    byScn[entry.locationId] = entry;
})();
