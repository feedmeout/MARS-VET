# AR Scene Playbook

Reference for building and maintaining the AR observation scenes: engine
conventions, the per-scene pipeline, and the visual/interaction rules every
scene follows. Read the playbook plus one reference scene before adding a
scene, and update the relevant section when a convention changes.

---

## 0. Approach

1. **Engine (once):** the overlay engine is *config-driven*, so adding a scene means
   adding a small **scene config + a neutral SVG**, never editing the engine. (§11)
2. **Per scene (repeatable):** follow the pipeline in §3, open one PR
   on its own branch. (§3)
3. **Content already exists** for most scenes (`observationPrompt` /
   `expectedDiagnosis` / `vocabularyLink`, EN+EL) — per-scene work is mostly **visual
   config** (anchors + which animation), not writing.
4. **Design tooling (Figma, etc.):** *optional, for artwork only.* Not the backbone. (§12)

---

## 1. The reference implementation (what "done" looks like)

**Scene:** HVAC & Refrigeration · Week 1 · Location 0 — *Walk-in Cooler Interior*
(`scenario=hvac-refrigeration-01`, `location=0`, role-aware).

It is the gold standard. Every new scene should match its quality bar:

- A **neutral redraw** of the scene art (faults removed) is swapped in, and the
  engine draws the faults as live AR (glowing gauge, drifting frost + spinning fan,
  defrost readout, infiltration, gasket root-cause).
- **Numbered hotspots** sit *beside* their machine (not over it), are all tappable,
  and each tap logs a real observation (feeds the existing tracker / research export).
- **Callouts** are placed adaptively (never cover the machine, the gauges, or another
  ring) and reflow for phone / tablet / desktop.
- **Role-aware jigsaw:** each role sees only its faults; roles without the root cause
  get a "share with your team" nudge.
- **One language at a time** (English default, Greek on toggle), and the toggle is
  logged to the research DB.

Files that make it work:

| File | Role |
|---|---|
| `ar-app/js/ar-overlay.js` | The engine: timeline, render, hotspots, callouts, placement, interaction. Scene-agnostic: the gate and `VISUALS` for each scene come from its config in `js/ar-scenes/` (§11). |
| `ar-app/js/ar-overlay-spec.js` | `window.AR_SLICE_SPEC` — coordinate space, motion params, status palette meta for the scene. |
| `ar-app/images/scenes/hvac-refrigeration-01_walk_in_cooler_target.svg` | The **neutral redraw** for the reference scene (each scene-location has its own `_target.svg`). |
| `ar-app/scene-viewer.html` | Calls `AROverlay.maybeActivate({...})`; owns the EN/EL toggle + telemetry. |
| `tests/e2e/ar-overlay.spec.mjs` | The behavioural guardrails (activation, role-awareness, single-language, hotspot interaction, feature gate). |

---

## 2. How the engine works (mental model)

```
scene-viewer.html
  └─ maybeActivate({ scenarioId, locationId, locationIndex, role, lang, hotspots, wrapperEl, onReport })
        └─ isGated(ctx)?  ── no ─▶ leave the scene untouched (feature gate)
              │ yes
              ▼
        swap #scene-image → neutral _target.svg, add .arov-on
        buildFaults(hotspots, role)  →  filter by VISUALS + role, sort by `order`, assign t0/t1
        build()  →  draw SVG/DOM (corners, hotspots, callouts, guide, CTA, per-fault visuals)
        loop()   →  timeline render at ~60fps (or one settled frame under reduced-motion)
```

- **Coordinate space:** `1200 × 800` (`SPEC.scene.coordinateSpace`). *All anchors are in
  the `1200 × 800` space and map 1:1 to the neutral SVG's viewBox.*
- **Timeline shape:** `INTRO_END = 6s`, `PER_FAULT = 7s`, `REPORT = 4.5s`;
  `duration = INTRO_END + faults·PER_FAULT + REPORT`. Fault *i*: `t0 = 6 + i·7`.
- **Hotspots** reveal together after the intro (~6s) and stay tappable. Tapping a ring
  toggles a **pin** on that fault (odd taps pin → inspect; even taps un-pin → resume the
  auto-tour exactly where it paused). The first tap also delegates a one-way `.click()`
  to the underlying `.scene-hotspot` (observation logging / research export — the ✓ never
  un-logs). Tapping is idempotent and unlimited: any number of taps just toggles.
- **Pinned ≠ frozen.** While pinned, the timeline POSITION is held (focused-reveal shows
  that fault alone, the tour does not advance), but the rAF loop keeps running and renders
  a live clock parked inside the fault's settled window, so the augmentation's looping
  motion keeps playing (bolt flicker, scan sweep, IR breathe). Do NOT go back to
  `pause()`-on-pin: freezing a single frame stranded oscillating primitives on their
  invisible phase — tapping a ring looked like it killed the animation (field report,
  2026-06). Guarded by the ar-overlay.spec regression ("a pinned fault must keep
  its motion alive"; `audit-pin-animation.mjs` is not in the repo).
- **Focused reveal (cognitive-load guard):** a fault's augmentation is painted only
  during its own beat or while pinned — never accumulated. By the report beat the
  scene shows just the rings + CTA (+ nudge); the rings are the persistent map and
  re-open their augmentation on tap. Do not regress to a cumulative reveal: with
  ~5 faults it stacks every reticle/chip/heat-map at once.
- **Callout placement** is computed (collision-aware) from the measured box in
  frame-relative space — see §6.

---

## 3. Per-scene pipeline (the repeatable checklist)

> Do **one scene/location per branch**, one PR. Tick §10 when merged.

1. **Pick the next scene** from the tracker (§10). Note `scenarioId`, `locationIndex`,
   and the location's hotspots (already in the scenario data).
2. **Confirm the content exists** — open the scenario data, check each hotspot has
   `label`/`observationPrompt`/`expectedDiagnosis`/`vocabularyLink` in EN **and** EL,
   and a role-visibility intent. If a field is missing, author it (match the reference
   tone; keep EL a real translation, not transliteration).
3. **Create the neutral redraw** `…_<location>_target.svg` (§4). Remove baked-in fault
   cues that the engine will now animate; keep the static environment.
4. **Author the scene's visual config** (§5): for each hotspot id → `anchor {x,y}`
   (in 1200×800 space), an `anim` from the catalog (§5b), `ringOff`, `status`, `order`,
   `root?`, and any sub-coords (e.g. `fan`).
5. **Map every fault to an animation.** If a fault needs a visual the catalog doesn't
   have, build a new primitive (§5c) — small, reusable, named.
6. **Register the scene** in `window.AR_SCENES` (§11) so `isGated` returns true and
   the right `_target.svg` + config load.
7. **Set the role jigsaw** (§7): each role sees only its faults; ensure exactly one role
   carries the root cause and others get the collaboration nudge.
8. **Verify single-language + telemetry** still hold (§8) — no simultaneous EN/EL.
9. **Test** (§9): extend `ar-overlay.spec.mjs` with the new scene (activation, role
   split, hotspot interaction). Screenshot phone + desktop.
10. **PR** on a fresh branch `ar-scene-<id>` → review → merge → tick §10.

---

## 4. The neutral redraw (`*_target.svg`)

- **Why:** the engine *draws* the faults as live AR, so the static art must be the
  "healthy / unannotated" version — otherwise the fault is shown twice.
- **Coordinate space:** author/redraw on a `0 0 1200 800` viewBox so anchors line up.
- **What to remove:** the painted-in problem cues (e.g. the frost, the alarm colour,
  the "DEFROST" overlay text) — anything the animation will represent.
- **What to keep:** the environment + the equipment bodies (the gauge housing, the
  evaporator box, the panel), because anchors and ring offsets reference their extents.
- **Tip:** record each machine's box (group `translate(x,y)` + first `rect`'s `w/h`) —
  you'll need those extents to choose `anchor` and `ringOff`. (Reference: evaporator
  `translate(260,156)` 240×88; defrost panel `translate(900,170)` 170×130.)

---

## 5. The scene visual config (schema)

### 5a. Per-hotspot entry

```js
'<hotspot_id>': {
  anim: 'gauge'|'ice'|'timer'|'infil'|'gasket'|<new>,  // which primitive draws it
  anchor: { x: <0..1200>, y: <0..800> },               // the machine/effect centre
  status: 'danger'|'info'|'beacon'|'success',          // colour role (palette §6)
  order:  <int>,                                        // canonical inspection order
  root:   true,                                         // optional — the root-cause fault
  ringOff:{ x: 0, y: <±> },                             // push the numbered ring CLEAR of the machine
  fan:    { x, y },                                     // optional sub-coords some anims use
  art:    [ [tag, attributes, [children]], … ],         // optional — the item's own look, drawn while the clue is open
}
```

`art` is for a clue whose words name something that the neutral redraw leaves out and no primitive
draws: foam on a joint, dark scale on copper, a gap left open. Copy it from the printed picture, at the
same coordinates. Without it the open clue says one thing and the picture shows the opposite.

### 5b. Animation catalog (current primitives)

| `anim` | Use it for | Notes |
|---|---|---|
| `gauge` | Any out-of-range instrument (temp, pressure, …) | glowing value + target chip. **Parameterised** via `readout: { from, to, unit, decimals, chip }` (default = the °C thermometer). |
| `ice` | Frost / ice build-up on coils | drifting crystals + slow "sluggish" fan. Note: crystal/haze/fan positions are still Walk-in-Cooler-specific — generalise before reuse elsewhere. |
| `timer` | A control panel with a bad cycle/setting | right-anchored readout chip; chip text + x are Walk-in-specific — parameterise before reuse. |
| `infil` | Air infiltration / blocked airflow / leak | directional shimmer waves at the anchor (position-relative, reusable as-is). |
| `gasket` | A worn seal **root cause**, with connectors to its effects | beacon colour; gasket→coils→temp connectors are Walk-in-only (guarded so other roots don't draw them). |
| `mark` | **Generic workhorse** — physical evidence to flag/analyse | **AR scan-reticle**: corner brackets that "lock on" (scale-in) + a sweeping scan line + soft glow. Optional readout tag. Config: `mark: { r, text?, dx?, dy? }`. Reusable everywhere. *(Prefer a fit-for-purpose anim below when one matches.)* |
| `thermal` | Heat / thermal-camera readings | hot→cool radial heat map (screen blend) that breathes like a live IR feed + temperature tag. Config: `mark: { r, text?, dx?, dy? }`. |
| `electrical` | Burnt contactor, arcing terminal, shorted wiring | bracketed box + flickering lightning-bolt arcs. Config: `mark: { r, text? }`. |
| `leak` | Oil / refrigerant / water leak, low sight-glass | a drip that forms and falls on a loop into a growing pool. Config: `mark: { r, text?, fall?, dir?, color?, pool? }` (`dir` 1=down; `color` = what drips, where it is not the alert's colour; `pool: false` = it falls away). |
| `vibration` | Laboured compressor, loose mount, bearing wear | concentric arcs radiating outward in repeating pulses (machine "shaking"). Config: `mark: { r, text? }`. |
| `airflow` | Blocked / obstructed airflow path (cold aisle, duct, vent, supply throw) | parallel streamlines flow toward the obstruction and break into turbulent scatter where they strike it. Config: `mark: { r, text?, dir? }` (`dir` = `up`\|`down`\|`left`\|`right` travel direction; tag defaults to the upstream end). |

**Rule:** do **not** default everything to `mark`. Pick the primitive
that matches the physics of the fault (heat→`thermal`, electrical→`electrical`,
fluid→`leak`, mechanical strain→`vibration`, dial→`gauge`); use `mark` only when none
fit. All primitives respect reduced-motion (settle to a static frame).

### 5c. Adding a new primitive (when a fault doesn't fit the catalog)

- Add a branch in `build()` (DOM/SVG creation) and `renderFault()` (per-frame animation),
  keyed by the new `anim` string. Keep it **small, self-contained, reusable** across scenes.
- Respect: the status palette (§6), reduced-motion (must settle to a static frame),
  and the 1200×800 space.
- Document the new primitive in §5b in the same PR.

### 5d. Ring-offset rule of thumb

The numbered ring must sit **beside** its machine, never on top: gauges → ring below
or beside; tall units (evaporator) → ring above; panels → beside the panel, clear of
any on-panel readout. The placer also treats every ring as keep-clear so callouts
never cover them. Two more hard rules (unit-gated by
`tests/unit/ring-keepclear.test.mjs`, part of `npm run test:unit`):

- **Never author a ring over a `keepClear` box** (±26 scene units around
  `anchor + ringOff`): those boxes are the gauge dials / placards / memos the
  learner has to read.
- **Stay out of the report-CTA bottom band** (ring centre y ≤ 688 of 800): the
  CTA slides along that band at the report beat, so a ring authored there is
  guaranteed to be displaced at fit()-time — and a displaced ring is what ended
  up parked on the condenser gauge dial in the 2026-06 field screenshots.

Also author with **phone-scale clearance**: a ring is a fixed 40px box, which
is ±25 scene units on desktop but ±58 on Pixel-7 and ±64 on iPhone SE. A ring
that clears a keep-clear box by only a few units on desktop overlaps it on a
phone, triggering the fit()-time displacement cascade the rules above exist to
prevent. Aim for ≥64 units of clearance from keep-clear boxes and readout
chips (measure-geometry's phone viewports were the check; see §9 on the
scripts that are not in the repo).

### 5e. Lively clues

A scene config may add a `lively` block: moving parts that `js/ar-lively.js`
draws over the card art in the camera view, lined up with the printed parts.
They run in a camera-demo tab (or a local test server with `?lively=on`), and
for students only where the block says `students: true` (`CameraARConfig.lively`;
see architecture/05-ar-runtime.md): every station since 28 November 2026
(seam `LIVELY-ALL`; the two Week 0 stations first, `LIVELY-WEEK0`).

```js
lively: {
    students: true,                       // opened to students (the owner's decision, with an export seam)
    fans: [{ x, y, r, disc, guard, guardStroke }],   // the card's fan spins (r: the dark disc the blades turn in)
    glows: [{ x, y, rx, ry, color, min, max, period, phase, blink }],   // the card's lamps and lights
    clocks: [{ x, y, r, color, from }],   // a printed clock's second hand ticks on (its time stays as printed)
    visuals: {
        <hotspot id>: { kind: 'dial' | 'dust' | 'debris' | 'strain' | 'stamp' | 'count' | 'screen' | 'slot' | 'ticket' | 'loupe' | 'glint' | 'highlight' | 'ripple' | 'waves' | 'measure' | 'drips' | 'pin' | 'flow' | 'flakes' | 'pending', base: 'hide', extent: { w, h }, ... }
    }
}
```

- **dial** `{ x, y, cover, needle, min, max, start, sweep, from, value, labels, flutter, face, needleColor }`:
  a patch of dial face covers the printed needle, the numerals under the patch
  are drawn again (`labels`), and a needle swings from `from` to `value`
  (`flutter` 0: a still needle, as a stopped motor's).
- **dust** `{ x, y, w, h, n, seed }`: motes settle into clumps over the rect (the fins).
- **debris** `{ x, y, w, h, leaves, seed }`: leaves and dirt on a grille, air arriving from below.
- **strain** `{ x, y, w, h, rx }`: the body's outline judders twice and pauses.
- **stamp** `{ x, y, w, h, rotate }`: lands on a record; its text is the clue's `mark.text`.
- **count** `{ items: [{ x, y, w, h, rotate }], badges, badgeSide }`: the items the clue counts light up one by one, then together.
- **screen** `{ x, y, w, h, rx, bg, color, blink, lines: [{ text: {en, el}, size }] }`: a display shows the clue's reading, blinking (`blink: false`, steady: an info clue, not an alarm).
- **slot** `{ x, y, w, h, rx, rotate, color }`: dashes run round an empty place (a blank field, a missing room, an empty slot).
- **highlight** `{ items: [{ x, y, w, h, rotate }], color }`: a marker pen runs over the lines of a document, a board or a screen that the clue is about, one after another, then the strokes breathe, fade and are drawn again (pink, `#ff9ad5`, on yellow paper).
- **ripple** `{ x, y, rx, ry, n, period, from: { x, y } }`: rings spread over water from where drops land (`from`: a drop falls there first).
- **waves** `{ x, y, r0, r, dir, spread, both, rec: { x, y } }`: sound spreads from a device (a recording: `rec`, a red dot blinking).
- **measure** `{ x1, y1, x2, y2 }`: a dimension line draws out across the span the clue measures (a gap, a pipe run, an overlap, a route); the value stays on the clue's tag.
- **drips** `{ points: [{ x, y, len, color }], period }`: under each point a drop swells and falls `len` units, in turn (what thaws: melted ice cream, wet cardboard).
- **pin** `{ x, y, r, h, color }`: a map pin drops onto the place the clue notes (its tip at x, y) and bobs there.
- **flow** `{ path: [[x, y], ...], color, width, speed }`: dashes run along the line from its first point and end at its last (liquid arriving at a valve that lets nothing through; vapour drawn up to a cylinder's top valve).
- **flakes** `{ x, y, w, n, fall, seed, color }`: dark flakes come off the item's edge (x to x + w at y) and fall, tumbling and fading.
- **pending** `{ x, y, r, color, bg }`: a ring of dots where a bright one runs round, as a page waiting on something (a check not yet made, arrangements not yet in place).
- **ticket** `{ x, y, w, h, rotate, slotY, text }`: a ticket slides out of its slot below `slotY`.
- **loupe** `{ x, y, r, to: { x, y } }`: a magnifier shows the clue's observation (what is engraved or written small).
- **glint** `{ points: [{ x, y, s }] }`: twinkles on something new, never touched.

Read every coordinate from the `*_target.svg` (scene units), and keep each
effect to what its clue's label already says, never a link between clues. A
clue with no honest motion keeps its ordinary augmentation: a stopped
compressor and a bone-dry coil stay still, since motion there would say the
opposite of the clue (a unit test keeps those two the only ones). A fan turns
only where the card's unit runs. In the 3D room each piece of an effect moves
with its clue's surface where it stands, so an effect must lie on that
surface: on its part, the wall or the floor (a unit test checks every one).
`base: 'hide'` hides the clue's ordinary augmentation where the lively one
replaces it; `extent` is the region the camera view zooms onto. Add the
station's key to `LIVELY_STATIONS` in `js/camera-demo.js` (a unit test keeps
the two in step), and let `tests/unit/ar-lively.test.mjs` check the parts
against the printed art.

### 5f. The 3D room

A scene config may add a `depth` block: in the camera view `js/ar-depth.js`
draws the card's own art again over the pinned card as a small lit room, its
parts at depth, turning with the phone's tilt. In a phone test's `?room=live`
the room is cut from the camera's own picture of the card while the camera
sees it (the live picture, see architecture/05-ar-runtime.md); the block's
parts and depths serve both. It runs where
`CameraARConfig.depth()` says (every block in a camera-demo tab; for
students only a block with `students: true`, every station since
28 November 2026; none with `?depth=off`), and `DEPTH_ENABLED` in
`js/camera-ar-config.js` turns it off everywhere.

```js
depth: {
    students: true,                       // opened to students (the owner's decision, with an export seam)
    wall: { y: 560, z: -430 },            // the wall's foot in the art, and its depth (scene units, into the card negative)
    floorNear: 200,                       // the floor's depth at the card's lower edge (above 0: it comes out of the card)
    floor: [{ section: 'floor with perspective boards' }],   // the floor: turns as one plane from the wall's foot to the card's edge
    front: [{ section: 'soft vignette' }],                   // on the card itself (where the card has one)
    hole: { x, y, w, h, r },              // a window's glass, cut out of the wall: what lies behind shows through
    wallClues: ['licence_wall'],          // clues hanging flat on the wall
    floorClues: ['door_propping_evidence'],   // marks on the floor itself: they move with the floor under them
    parts: [
        { id, section, pick: [i], children: [i], base: y | z: depth, box: { x, y, w, h },
          thick, shadow, clues: [ids], behind, pad, extend: { bottom }, hover: { amp, period }, spin: [{ x, y, rx, ry }] }
    ]
}
```

- **Naming parts.** `section` is the start of one of the art's own section
  comments (`<!-- HOTSPOT FOCUS: BUREAU-TRON 3000 ... -->`), or with
  `exact: true` the whole comment (a section "Floor" beside "Floor water
  puddle ..."); `pick` takes some of the section's top-level elements
  (0-based), `nth` some of the matching elements in the art's order (three
  sections that share one comment, "Pin", "Pin", "Pin"), `children` some
  children of the one element picked. The art itself is never changed.
  Whatever no part, floor or front names stays in the room: before the floor
  in the art it is the wall, after it a decal at the wall's depth. A floor
  section takes whole elements, and the floor starts at `wall.y`: start it at
  the floor art's own top line (a line drawn two units above it is cut off).
- **No floor.** A card that is a desk seen from above, or a board filling the
  card, has none: `wall: { y: 800, z: -430 }` and `floor: []`. The wall (the
  desk top, the cork) is the backdrop down to the card's lower edge, and
  everything on it stands out at a depth of its own: papers a little, a
  stack of folders, a cup or a paperweight more, with `thick` as their sides.
- **A table seen from the front.** A desk or table top in front of the wall
  is the floor: it turns as a plane, and papers lying flat on it can be part
  of it (claim them with the floor, their clues in `floorClues`), while what
  stands on it (a monitor, a cup, a chart propped up) is a part with `base`.
  A paper that crosses the table's back edge must be a part: the floor is
  cut at `wall.y`.
- **Depth.** `base` is where a part stands on the floor (the y of its foot in
  the art): it then moves with the floor under it, so with `floorNear` above 0
  what stands near the card's lower edge stands out of the card. `z` is a
  depth of its own; above 0 the part stands out in front of the card. The room
  is shown from a little above and to the left when the phone is held still
  (`REST` in `js/ar-depth.js`), so keep parts clear of the card's edges by the
  room's largest turn or accept that they are cut there. Parts are drawn deepest
  first: where two overlap in the art, the deeper one must come first in the
  art too (`tests/unit/ar-depth.test.mjs` checks it from the boxes). A part
  the art draws over another stands in front of it.
- **Look.** `thick` gives a part an edge that shows as the view turns (leave
  it off labels and floating text: their edge looks like a ghost), `shadow` a
  soft shadow on the wall behind it. `behind` puts a part behind the wall
  (seen through `hole`), `pad` draws its edges on round its box (a sky that
  must fill the glass however the view turns), `extend.bottom` lets a figure
  go on down behind what hides its feet. `hover` and `spin` move a part on its
  own (Inspector Pixel and its rotors).
- **Clues.** Each clue stands at the depth of the part whose `clues` name it
  (or the wall's, `wallClues`), and its ring, reading, mark and lively effect
  move with it. Every clue must be named.
- **Boxes.** `box` is a part's extent in the art. Measure it, do not guess it:
  `tests/e2e/camera-depth-rooms.spec.mjs` draws every station's parts and
  checks each box holds its part, that the room straight on is the printed
  card and that it shows its depth from its rest view;
  `tests/e2e/camera-depth.spec.mjs` runs the Week 0 rooms through the camera.
  A box may be larger than its part: a clue whose anchor sits beside the item
  it marks (a reading below a gauge, a bend above a unit) is named by that
  part, with the box reaching out to the anchor, so its ring moves with it.
  Add the station's key to `DEPTH_STATIONS` in `js/camera-demo.js` (a unit
  test keeps the two in step).
- **Order.** Where two parts' boxes overlap, the one the art draws later must
  stand in front (or at the same depth, listed later): a wall-mounted shelf
  whose binder the monitor wall overlaps goes behind the monitor wall. Every
  object that crosses between depths (a hose from a wall-hung gauge to a
  cylinder on the floor) is cut somewhere: put it with the end that matters,
  or halfway.

---

## 6. Design system / tokens

- **Accent (orange):** `#E8A33D`; warm tint `#F3CD92`. **Text:** `#FCFAF5`.
  **Panel bg:** `rgba(15,22,38,.88–.92)` with `backdrop-filter: blur(10px)`.
- **Status palette** (`status` → `{line, fg}`):
  - `danger` `#B3261E` / `#FF7A6B` · `info` `#11657D` / `#6FD0DE`
  - `beacon` `#0D5DC1` / `#9FC3EE` · `success` `#1F7A4D` / `#5FCB99`
- **Fonts:** Commissioner (UI), JetBrains Mono (readouts/labels). Sizes use
  `clamp()` so everything scales phone→desktop.
- **The diagnosis card is foot-docked, not collision-solved.** It is a fixed
  panel below the scene and above the bottom controls bar
  (`.arov-callout{position:fixed;bottom:var(--arov-dock-bottom)}`, published by
  `scene-viewer.html` from the bar's measured height), re-parented out of the
  zoom/pan wrapper so it stays viewport-stable. It therefore never covers the
  scene at all, which is what the old placement solver was trying to achieve.
  Collision solving still runs — for the report CTA, the readout chips and the
  numbered rings — against every fault's **real extents** (reticle `w/h|r`,
  thermal radius, measured gauge/chip boxes, not a generic box).
- **Letterbox rule:** on viewports where the frame is letterboxed inside
  `#scene-image-wrapper` (portrait phones), the report CTA and the collab nudge
  may use the empty bars above/below the frame — guaranteed-empty screen space
  — sitting flush with the wrapper edge. The collab nudge re-centres into the
  top bar at fit() when it fits, which also stops deconflictRings displacing
  rings off their authored spots. On desktop everything stays inside the frame
  (an interior spot is almost always clean). The diagnosis card is unaffected:
  it docks below the frame in every layout.
- **One reading surface while pinned:** pinning a ring hides the guide bubble
  (the card is the focused reading; two text boxes on a phone-sized frame bury
  the scene). The guide bubble is only on screen during the scan-in (~4.6 s to
  6 s); the settled frame hides it so the report CTA owns the bottom margin,
  and an unpin repaints that settled frame — so after settling the guide stays
  hidden. Its × dismissal is per scene: the next station shows its own guide.
- **Report CTA** slides along the bottom edge (centre → right → left) to the
  least-covering slot so it never buries evidence — its obstacle list includes
  the scene's `keepClear` art, not just faults/rings/chips; rings deconflict
  against the collab nudge, the CTA and readout chips at fit()-time (from
  authored positions, never compounding).
- **Keep-clear art is engine-wide.** The `keepClear` boxes a
  scene authors are honoured by every placement pass: ring escapes off the
  nudge/CTA/chips prefer landings that don't cover a keep-clear box, a final
  fit()-time pass heals any ring still parked on one (minimum push, in-frame,
  off the chrome), and a chip lifted off the CTA slides sideways instead of
  onto a keep-clear box. On the smallest phone frames a scene may have no
  fully art-free spot — the passes then degrade to the old frame-bound
  behaviour rather than throwing a ring somewhere unrelated (the same graceful
  floor `placeCTA` accepts). Teacher-authored scenes have no `keepClear`, so
  they keep the plain chrome deconfliction.

---

## 7. Role jigsaw (collaborative asymmetry)

- Roles: **navigator, narrator, recorder, critic**. `buildFaults()` filters hotspots by
  `visibleToRole()` so each role sees only its slice — the whole point is that students
  must combine views to solve it.
- **Exactly one role holds the root cause** (`root: true`, drawn last as the "aha").
  Every role that does **not** see the root cause shows the `COLLAB` nudge
  ("Share what you found with your team…") at the report beat.
- When configuring a scene, decide the split deliberately and assert it in the test.

---

## 8. Single-language + i18n + telemetry (research integrity — do not regress)

- **One language on screen at a time.** English by default; Greek only when the learner
  toggles EN/EL. **Never** render EN and EL simultaneously (it gives the AR group a
  bilingual comprehension edge = a confound).
- Every UI string is bilingual in data (`{en, el}`); the engine shows the active one.
- **In Greek mode the English task stays English** (decision of Thanos, 3 Dec 2026). The
  findings card's Finding Builder shows its word choices, the term and the finding
  sentence in English, and the finding is logged for the report in English; its
  instructions, the definition that serves as the clue, the feedback, the judgement
  and the buttons are in Greek. Never both languages for the same text. Before, the
  cloze became a Greek exercise in Greek mode and findings were logged in Greek
  (user test of 3 Dec 2026). `task()` in `scene-viewer.html` reads those fields.
- **Log language switches** to the research DB via `window.LA.logEvent('language_changed', …)`
  (done in `toggleLanguage()`). Reuse `LA.logEvent` for any new research signal.

---

## 9. Testing checklist (per scene)

Extend `tests/e2e/ar-overlay.spec.mjs`:

- [ ] **Activates** on the scene; `#scene-image` swaps to the `_target.svg`; wrapper gets `.arov-on`.
- [ ] **Role split** — each role's `faults` map to the intended ids; exactly one role has the root cause.
- [ ] **Hotspots** — count matches the role's faults; tapping one keeps the others visible & tappable; tracker reaches N/N.
- [ ] **Single-language** — `.p1` follows the EN/EL toggle (no second language line present).
- [ ] **Reduced-motion** — settles to one frame, no rAF loop.
- [ ] **Pinned stays live** — tapping a ring keeps its looping augmentation animating
      (not frozen), and repeated taps just toggle pin/un-pin (ar-overlay.spec).
- [ ] **Feature gate** — other scenes/locations remain untouched.
- [ ] Screenshot **phone + desktop** (no overlap, callouts inside frame).

Run: `cd tests && BASE_URL=http://127.0.0.1:5051 npx playwright test e2e/ar-overlay.spec.mjs --project=chromium`
(serve `ar-app` on 5051). In CI, `e2e-smoke` + `firestore-rules` must be green.

**Static + runtime audits.** Only `unit/ring-keepclear.test.mjs` and
`e2e/ar-overlay.spec.mjs` below are in the repo. The `audit-*.mjs` and
`measure-geometry.mjs` scripts are NOT in the tree (`tests/` holds only the
copy, drift, live-surfaces and production-rules audits); what each checked is
recorded here so the checks can be rebuilt:

- **Reticle fit** — bracket reticles (anim mark|electrical) must hug a REAL
  rendered art box, browser-measured so that polygons and rotated groups are
  seen (a translate+rect parser is blind to them and blesses misaligned
  reticles). Intentional unions/sub-regions are allow-listed with a reason.
- **Pin animation** — pin every fault across every scene×role and assert that
  looping primitives keep animating while pinned (and survive 12 pin/un-pin
  cycles). Catches the "tapping a ring froze the animation" class.
- **Overlay config cross-check** — config↔art: chips/rings vs object-scale
  art, chip-chip, ring-chip (incl. a ring on its own chip), ring-gauge.
  Residual findings are the documented accepted set (in-situ readouts on
  display faces, ring grazes on object-scale cards, chips over background art
  like skylines/sofas).
- `cd tests && npm run test:unit` (CI gate) includes
  `unit/ring-keepclear.test.mjs`: no ring may be AUTHORED over a scene's
  `keepClear` box or inside the report-CTA bottom band (§5d). The test is the
  static half of the "info-point number on the gauge" guard; the runtime half
  is the RING-ART pass of the geometry measurement below.
- **Jigsaw** — role slices non-empty, single root, root-holder set.
- **Geometry measurement** — in-browser boxes across 4 viewports: off-frame
  chrome, ring/chip/CTA/nudge collisions, CTA-vs-augmentation, and a
  **pinned-callout pass** (taps every ring; the card must not cover the pinned
  fault's own augmentation/chips/rings). All four viewports (desktop, iPad,
  Pixel-7 **and** the 375px iPhone SE) must be **zero**. The last residuals
  were closed by re-authoring, not by a UX change: tourism-02 loc1's
  '6 BREACHES' chip moved ABOVE its contract table
  (the band between the table and the Wi-Fi/memo cards is too narrow at
  375px to hold both the chip and a phone-scale ring), and tourism-05 loc0's
  occupancy/VIP/PMS rings moved clear of their keep-clear edges at ±64-unit
  scale. When re-authoring a ring, remember it is a FIXED 40px box: ±25 scene
  units on desktop but ±58 on Pixel-7 and ±64 on iPhone SE — author with
  phone-scale clearance from keep-clear boxes and chips or fit()-time
  displacement (and its cascades) comes back. If a layout ever becomes so
  tiled that no clear spot exists, prefer moving the CHIP (`mark.dx`/`dy`)
  before falling back to a bottom-sheet card paradigm (a UX decision).

---

## 10. Status tracker

> Inventory: **HVAC-Refrigeration 01–06** and **Tourism 01–06**, each with **2 locations**
> (≈ 24 scene-locations). Update the status as scenes ship.

| Scenario | Loc 0 | Loc 1 |
|---|---|---|
| hvac-refrigeration-01 (Walk-in Cooler / Condenser) | Done (reference) | Done (condenser) |
| hvac-refrigeration-02 (Freezer / Compressor) | Done (freezer) | Done (compressor) |
| hvac-refrigeration-03 (Technician / Customer) | Done (technician) | Done (customer view) |
| hvac-refrigeration-04 (Outdoor / Indoor units) | Done (outdoor) | Done (indoor) |
| hvac-refrigeration-05 (Walk-in / Repair) | Done (walk-in TEV) | Done (repair) |
| hvac-refrigeration-06 (Server Room / Electrical Room) | Done (server-room, airflow primitive) | Done (electrical-room, all existing prims) |
| tourism-01 (VIP Check-In) | Done (guest-arrival, all existing `mark`) | Done (room-status board) |
| tourism-02 (Conference Disaster) | Done (evidence desk) | Done (root-cause corkboard, all existing `mark`) |
| tourism-03 (Missing Valuables mystery) | Done (Room 318 evidence) | Done (security office) |
| tourism-04 (Season Handover) | Done (reservations handover) | Done (housekeeping/F&B handover) |
| tourism-05 (Double-Booking Crisis) | Done (crisis desk) | Done (decision office, all existing `mark`) |
| tourism-06 (Aegean Flavours Festival) | Done (initial-briefings prep desk, all existing `mark`) | Done (negotiation room, all existing `mark`) |
| tourism-x1 (Four Out of Ten — library extension, outside the six weeks) | Done (review desk, all existing `mark`) | Done (recovery meeting, all existing `mark`) |
| hvac-refrigeration-x1 (The Commissioning — library extension, outside the six weeks) | Done (pipe run: `gauge`, `leak`, `mark`, `gasket`) | Done (condensing unit: `gauge`, `leak`, `mark`, `vibration`) |

---

## 11. The config-driven engine

The engine is scene-agnostic. Each scene self-registers into `window.AR_SCENES`
via `ar-app/js/ar-scenes/<scenarioId>_<location>.js`:

```js
window.AR_SCENES['<scenarioId>'][<locationIndex>] = {
  scenarioId, locationId, locationIndex,
  targetImg,                 // the neutral *_target.svg for this scene
  coils,                     // optional connector waypoint (gasket-style root cause)
  visuals: {                 // keyed by the location's hotspot ids
    '<hotspot_id>': { anim, anchor:{x,y}, status, order, root?, ringOff?:{x,y}, fan?:{x,y} }
  }
}; // also aliased under [locationId] for either lookup
```

`ar-overlay.js` resolves the active scene at activation (`sceneFor(ctx)` →
`isGated` / `maybeActivate`) and sets `TARGET_IMG` / `VISUALS` / `COILS` from it. Motion
and coordinate space stay shared in `ar-overlay-spec.js` (a scene may override later).

**To add a scene:** (1) drop `js/ar-scenes/<id>_<loc>.js` (config), (2) add its
`<script>` tag in `scene-viewer.html`, (3) add the neutral `_target.svg`, (4) extend the
test, (5) compile its camera target:
`node scripts/compile-mind-targets.mjs --only=<id>_<loc>`. **The engine is never
touched.** Reference config: `js/ar-scenes/hvac-refrigeration-01_walk_in_cooler.js`.

The camera AR mode (behind its switch; see `docs/architecture/05-ar-runtime.md`)
tracks the printed station card through a MindAR target compiled from the
`_target.svg`. Step (5) applies to a **redrawn** `_target.svg` too: the
target's manifest (`ar-app/assets/mind/manifest.json`) records the hash of the
art it was compiled from, and `tests/unit/camera-ar-targets.test.mjs` fails
until it is recompiled. A target needs enough detail to lock: the compiler
prints its feature count, and the same test fails a target with fewer than a
hundred feature points at full scale.

---

## 12. Is a design tool (Figma) needed?

**Short answer: optional — for artwork only, not the backbone.**

- The pipeline is **code + data driven**: neutral SVG + a small visual config + reused
  animation primitives. The educational content is already authored. None of that needs
  Figma.
- **Use a design tool (e.g. Figma) when** (a) a scene needs *new or higher-quality
  art* than the existing base SVG, or (b) you want to lock a shared **design-token sheet**
  / component kit so all scenes stay visually consistent. Export to SVG, then neutralise
  per §4.
- **Don't** gate the per-scene workflow on it — it adds a round-trip. Treat it as a tool
  in the box for art, not a required step.

**Recommended split:** keep the code template as the engine of record; reach for Figma
only at the art step of scenes whose base SVG isn't good enough, or once, to formalise
the design tokens in §6.

---

## 13. Teacher-authored scenes (Scene Builder)

Scenes are no longer developer-only. The hub's **Content Library → Scene
Builder** lets a teacher turn a workplace photo into an interactive
observation scene — image upload (client-side downscale to a ≤200 KB JPEG
data-URL in the `customScenes/{cs__<ownerUid>__<scenarioId>__<locationId>}` doc —
owner-keyed, so two teachers authoring the same built-in location no
longer share one document; the old global id is read-only fallback), click-to-place
numbered hotspots (≤8) with bilingual titles/prompts, per-hotspot role
visibility, and role-exclusive key details.

**The way there.** A scene belongs to a story, and a teacher's own subject
passes through four screens: Subjects, the Scenario editor, the Scene Builder
and My Classes (a class keeps the subject it was created with). Each screen
offers the next one as a single button, worked out from what the teacher
already has (`subjectNextStep` in `ar-app/js/pages/hub/controller.js`), and Help
lists the four steps. The Scene Builder lists the teacher's own stories first
and says why a subject without a story is not in its list. Students get a
teacher's story once they join a lesson of that teacher
(`app.js` `loadCustomScenarios`).

**Key invariant:** authored scenes compile onto the built-in schema —
`location.content.hotspots` (observation tracker + role gating),
`location.customSceneId` (image resolution in scene-viewer + the intro
illustration via `renderSceneIllustration`, which now also accepts an inline
scene object), and `location.content.narrativePerspectives[role].keyDetail`
(AR key detail + the role's printed card). There is **no second student-side code
path** — see `docs/architecture/05-ar-runtime.md` (§Scenario object shape,
§Teacher-authored scenes) for the full model, constraints, and
paper-condition parity (the printed case's picture and points, the role cards'
lines).

**Scene library.** In place of a photo, a teacher can pick a whole drawn
scene ("Choose from scene library"), in its normal version or the one with a
visible fault, and then place hotspots as on a photo. The picker is
`ar-app/js/scene-library.js`; it knows no pack and no database, so another app
can reuse it with its own packs. Each pack is a folder
`ar-app/assets/scene-library/<pack-id>/` holding `pack.json` (id, names in EN and
EL, size, and per scene the normal and fault file plus a one-line fault note)
and the SVGs. The hub lists its packs in `SB_LIBRARY_PACKS`. The scene doc then
stores the page-relative path (for example
`assets/scene-library/marsvet-stem/science-lab-fault.svg`) as `image`, with
`imageW` 1200 and `imageH` 800, and every student surface renders it through the
code that already shows an uploaded photo. Library drawings follow fixed rules,
pinned by `tests/unit/scene-library-pack.test.mjs`: 1200 × 800, no words in the
picture (one picture for both languages), 6 to 8 large objects well apart,
people with simple, friendly faces and skin from fair to olive (Thanos, 29 Nov
2026, in place of the first faceless figures), and both versions for every scene.

**Objects.** In the Scene Builder's Objects mode a teacher drags separate drawn
objects (a fan, a tap, a warning light) from the pool strip onto a library
scene or a photo, moves and resizes them, and gives each a motion: blink, pulse,
spin, sway, drip, steam or bubbles. The pool's objects come in groups
(physics, chemistry, biology, electronics and coding, earth and space,
engineering and robotics, everyday and safety, energy and environment, history,
environment and nature, and people); buttons above the strip show one group at
a time. The objects that have a 3D model
(`ar-app/assets/models/stock/models.json`) carry a 3D mark and have a button of
their own. On save
`ar-app/js/object-pool.js` joins the background, the objects
and their motions into ONE SVG, stored as the scene's `image` (a data-URL; the
photo travels inside it as an embedded JPEG, since an SVG shown through `<img>`
loads nothing from elsewhere). Students see it through the same `<img>` as any
scene picture: an SVG's own CSS animations play there, so no student code
changed. A `prefers-reduced-motion` rule inside the picture holds a still pose
(the lamp on, the drops falling, the steam and the bubbles rising); it follows
the device's own setting.
`objects` and `base` beside `image` let the teacher reopen the scene and move
the objects again. The motion is part of the picture, so it shows in every
condition, unlike the AR-only hotspot effects of §5. Like the scene library,
`object-pool.js` knows no pack and no database: a pack is a folder
`ar-app/assets/object-pool/<pack-id>/` holding `pack.json` (id, names in EN and
EL, its subject groups, and per object its group, file, size, starting motion,
the point where drops, steam or bubbles start, the pivot a pulse or a sway
turns about, and its starting width) and the SVGs, and the hub lists its packs
in `SB_OBJECT_PACKS`. Object drawings follow the library's rules (no words;
people with simple, friendly faces and skin from fair to olive), with the
moving part as one `<g class="mv-part">` without a transform of its own;
`tests/unit/object-pool-pack.test.mjs` pins them.

**Objects in 3D.** A scene with objects on it offers students "See in 3D" in
the screen view (`js/scene-3d.js`, see `05-ar-runtime.md` §A teacher's scene in
3D): the background stays where it is and each object stands out in front of
it, drawn as its 3D model where it has one, and the view turns with the
phone's tilt. Each joined object keeps its pool key (`data-obj`, pack and id)
and its place (`x`, `y`, `width`, `height`) on its `<svg class="mv-o">`, which
is what the 3D view reads. The models are listed in
`ar-app/assets/models/stock/models.json`: per pool object, its file (named
`<id>.<first 10 hex of its SHA-256>.glb`, meshopt with a WebP texture, under
400 KB), where the model stands in the object's own picture (`art`, fractions
of its viewBox) and how deep it is per unit of its width (`deep`); where they
came from is in `CREDITS.md` beside them. An object with no entry stands out
flat. `tests/unit/scene-3d.test.mjs` pins the list against the pool and the
files.

Teacher scenes use the static-dot observation layer (the playbook's hotspot
system), not the §5 animated overlay engine — `AR_SCENES` configs and
`_target.svg` redraws remain the developer pipeline for the built-in
curriculum's "live AR" treatment.
