# CLAUDE.md — Seatmap Pro

Production venue seatmap editor. React + TypeScript (strict) + HTML5 Canvas + Zustand, shadcn-style UI layer (Radix + Tailwind v4 + motion). Built against `prompt.md`-style requirements; README.md have full feature table + measured perf numbers.

## Commands

Package manager **pnpm** (pinned via `packageManager` in `package.json`). Never `npm install` here.

- `pnpm dev` — Vite dev server (port 5173)
- `pnpm typecheck` — `tsc --noEmit` (must stay clean)
- `pnpm lint` — ESLint (flat config, `eslint.config.js`)
- `pnpm format` / `pnpm format:write` — Prettier
- `pnpm build` — typecheck + production bundle

## Hard rules

- **Strict TS, zero `any`.** `noUnusedLocals` / `noUnusedParameters` on. Use `unknown` + narrowing for raw JSON (see `persistence/json.ts`).
- **React never touch canvas.** All rendering/interaction live in `src/editor/engine/`; React read store state, dispatch actions. Never trigger React re-render from pointermove.
- **Canvas colours come from `--canvas-*` / `--seat-*` tokens** via `engine/palette.ts`, cached. Never hardcode a colour in the renderer, and never call `getComputedStyle` per frame — engine invalidate the cache on theme change.
- **Cross-component signals go through `bundle.events`** (typed emitter), never `window.dispatchEvent`. Keyboard go through `ShortcutManager`, never a raw listener — it own hold keys (space-to-pan) and `anyShift` (nudge step).
- **A node belong to at most one block.** `models/membership.ts` hold the rule; `detachFrom` on new-block creation, `doubleClaimed` assert it. Fuzz test check it every step.
- **Every document mutation go through command pattern** (`command(label, execute, undo)` + `HistoryManager`). Live drag mutate in place, then `commit*` record one undoable command (`history.record`, not `push`, since effect already applied).
- **Validate before claim done:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`. See Testing pattern below.

## Architecture map

- `src/editor/models/` — types (`index.ts`), factories, geometry. Node `(x, y)` = **center**; rotation in **radians** about center; width/height = the size, **no scale factor** (removed T2.9 — one representation only). Document pure serializable JSON (camera included).
- `src/editor/engine/` — `EditorEngine` (canvas ownership, pointer/wheel/pinch, RAF loop with dirty flag), `CanvasRenderer` (layered draw, culling, fast path for unrotated preset seats), `Camera`, `SpatialIndex` (uniform grid), `SelectionManager`, `ShortcutManager`, `HistoryManager`, `gizmo.ts` (handle geometry shared by renderer + engine), `snapping.ts` (pure, tested).
- `src/store/` — zustand **vanilla** store, split into slices. `seatmap.store.ts` is the composition root (shared closures + wiring), `types.ts` all the exported types, `context.ts` the `SliceContext` every slice receive, `derive.ts` selection summary + doc stats, `scopes.ts` the `ChangeScope` constants. Actions live in `slices/`: selection, creation, move, transform, edits, properties, layout, io. **Add an action to its slice, not to the store.** Store re-export everything from `types.ts`, so `import ... from "@/store/seatmap.store"` still work.
- `seatmap.store.ts` detail: bundle carry store + index + history + camera + `onDirty`/`requestFit` callbacks. `rev` counter drive React updates. **Persistent id→object Maps** (`idMaps()`) rebuilt only on structural change in `afterChange(true)` — never do `Array.find` per id in bulk paths.
- `src/persistence/` — `json.ts` = **interchange contract** (Export/Import; validate/migrate arbitrary input, drop unknown node types, prune dangling `block.nodeIds`, de-dup colliding ids, clamp camera zoom, `MIGRATIONS` map = version hook). `compact.ts` + `columns.ts` = **storage only** (columnar, 16.5x smaller; 10k venue 263 KB vs 4.3 MB). `documentStore.ts` = IndexedDB with localStorage fallback + one-time migration, and the debounced autosaver. **Never make Export write the compact form** — that format is not a contract.
- **Save failures are reported, never swallowed.** `createAutoSaver` announce `saving`/`saved`/`failed`; toolbar show it, `App` raise a persistent banner with an Export escape hatch. The old silent `catch` is how work disappeared., `localStorage.ts` (debounced autosave, key `seatmap-editor-state`).
- `src/components/` — app UI; `src/components/ui/` — vendored shadcn-style primitives (button/input/select/dialog/tooltip/separator/label, plus `management-bar` = top action bar and `radial-context-menu` = node context menu, both wired to the store). Use these, don't add new UI deps.
- `src/hooks/useEditor.tsx` — `EditorProvider` (bundle, autosave, shortcut wiring via custom events `seatmap:open` / `seatmap:clear` / `seatmap:contextmenu` — last one fires only for blocks/empty canvas; node right-clicks go through `bundle.contextHit`), `useEditorStore(selector)`, `useMountEngine`.

## Performance invariants (don't regress)

Measured at 10,000 nodes (2026-09-02): `moveBy` ≈ 1.1 ms/frame, `renameRow` ≈ 0.33 ms, 20-seat `commitMove` in a 10k venue ≈ 0.05 ms.

M6 numbers (2026-09-05, same 10k venue): `buildSeatThemes` on a fully themed doc ≈ **1.26 ms** (unthemed = 0, no map built); `setBlockRows` 12→60 rows on a 100-wide bank (1,200→6,000 seats) ≈ **16.8 ms**, one gesture not per frame; `seatsAlong` full-width drag across a 100-seat row ≈ **0.27 ms**/frame. Keep it that way:

- Bulk ops use `idMaps()`, never linear scans.
- **Commands declare `ChangeScope`** (`membership` / `geometry` + `touched` / `order`). Absent scope = `FULL_CHANGE` = rebuild everything, so declaring nothing is always safe. Narrow only when sure — wrong scope leave stale spatial index, show up as clicks landing on nothing.
- `SpatialIndex.update(node)` incremental, but only cheaper while touched set small. Past `INCREMENTAL_INDEX_RATIO` (a third of document) `afterChange` rebuild instead — updating all 10k one-by-one measured 9.8 ms vs ~2 ms rebuild.
- **Marquee drag never write to store.** Engine hold `pendingSelection`, renderer paint it, store written once on pointerup. Put `select()` back on the pointermove path and every React panel re-render every frame.
- **Undo payloads packed, never object-per-node.** `packPositions`/`packTransforms` in `editor/commands/snapshots.ts` use `Float64Array`. Move commands store before-snapshot + `(dx, dy)`; redo replay `before + delta`, NOT `current + delta` — re-deriving from current drift over repeated undo/redo. History stack capped at `DEFAULT_HISTORY_LIMIT` (100).
- **Panels read `selectionSummary` / `stats` from store, never filter `doc.nodes` in render.** Summary computed via `idMaps()` = O(selection), not O(document).
- Renderer fast path (unrotated, non-custom, undecorated seats → single fill, no save/restore) must survive refactors.
- Snapping query spatial index around drag box only.
- `commitMove`/`commitTransform` no-op (rebuild index only) when nothing changed.

## Known sharp edges

- **Blocks own their members.** `deleteSelected` on a block deletes the nodes inside it; `ungroupBlock(id)` is the detach path. Deleting nodes prunes their ids from every block that claimed them. Undo splices removals back at their original index — never append, that reorders the draw order.
- Clipboard is `{ nodes, blocks }`, not seats. Copies get fresh `rowId`/`columnId` (keeping the display names) so renaming the original row don't rename the copy. `instantiate()` in `models/clone.ts` own all of that.
- **Never call `history.push`/`history.record` directly.** Use `pushCmd`/`recordCmd` in the store — they wrap the command so undo restore the pre-command selection. Camera deliberately NOT in that snapshot (undo would yank viewport after a pan); `clearCanvas` handle its own camera restore inside the command.
- Node draw order sort gated on `bundle.hasCustomZ` (recomputed on structural change). Renderer sort only when something actually raised/lowered — don't remove the gate, sorting 10k culled nodes per frame is the trap.
- `TextField`/`NumberField` in PropertiesPanel resync local state when upstream value change — keep that, or undo/bulk-rename leave stale inputs.
- Resize gizmo work on world-axis-aligned selection box (children keep own rotation) — intentional; oriented-box resize known possible refinement.
- Dirty-_rectangle_ rendering intentionally not implemented (dirty-flag full repaint + culling hold 60fps at 10k); deferred because need visual verification.
- `CanvasNode.selected` removed (T1.10). `migrate()` still accept it from old files and ignore it; selection truth is store's `Set<string>`.

## Venue structure + pricing (M6)

- `models/venue.ts` — `VenueFloor` + `VenueSection`, **grouping metadata over blocks, never a node type**. Block still own its nodes; M2 invariant untouched.
- **Section membership rule live in `models/membership.ts`**, beside the node rule (`detachBlocksFrom`, `doubleClaimedBlocks`) — two membership files drift. Section's `floorId` need no rule: one field = single-parent by construction. Fuzz test check block-in-two-sections every step.
- **Delete a section, keep its blocks. Delete a floor, keep its sections.** Opposite of block/node rule, deliberate: block own nodes, section only reference blocks.
- **Floor is a filter, never a fourth zoom level** — balcony overlap stalls in world space, so zoom cannot tell them apart. `activeFloorId` in **store state, not doc, not undoable** (a lens). Hidden floor leave draw pass **and** hit test together (`SelectionManager.hiddenNodes/hiddenBlocks`, refreshed in `afterChange` on membership scope). Block on no floor stay visible from every floor.
- `blocks/layout.ts` — one place block presentation live. Block store a **partial override** (`BlockLayoutOverride`), resolve to a full `BlockLayout` through `block → document default → built-in`. Storing a resolved copy freeze the block against later default change. Empty name = **no title**, branch before measuring. Nine title anchors, never free coordinates — free position cannot be aligned across twelve blocks.
- **Padding is layout, not geometry.** `frameBox` = seating box + padding; outline, title and edge labels all placed against it. Never move a seat, never touch spatial index. `computeBlockAlignment` take the frame, so aligning line up what a person see.
- `blocks/labels.ts` — block draw its own row/column labels from its seats, formatted through `rows/numbering.ts` (never a second formatter). Lanes grouped by `rowId`/`columnId`, ordered by position. **Cached per block per document rev** in the renderer — deriving walk the block's seats.
- `rows/reconcile.ts` — resize a bank by **diff, never rebuild**. `Block.generation` keep the recipe. Surviving seat keep its id, so status/category/price survive. **Seats off the tail of a row, rows off the back of the bank** — off the front renumber the house. `bankPlacements` shared by generate and resize; two placement routines drift by a pixel.
- `blocks/transform.ts` — curvature/stretch/flip/presets all decide **what path a row follow**, then M4's walk-the-path place seats. `arc` flatten toward back (larger radius); `horseshoe` deliberately curl harder; `fan` and `trapezoid` widen with depth, fan also bow and face centre. Stretch scale **spacing, not seat size** — the aisle, not the chair. **Flip mirror positions AND reverse numbering** (mirror leaving seat 1 on wrong side is useless); doing both make it an involution, and a test assert it. Transform only meaningful on generated blocks — panel say why for hand-placed.
- `engine/blockTheme.ts` — `seat override → block → section → category colour → status token`. **Status win** for sold/held/killed: house style must not hide what is not for sale. **`hasThemes` is the cheap exit** — unthemed venue build no map and pay nothing. **Resolve once per block, not per seat**; seats in a block share one frozen object. **`plain` flag keep the renderer fast path** (colour-only theme = one fill, no save/restore).
- `models/pricing.ts` — no second pricing concept: `Category` already is the tier. `Block.priceId`/`VenueSection.priceId` make "this hall is Premium" one field, not 4,000 writes. `SeatMetadata.priceOverride` is a **number, never a tier** (a tier per exception grow a price list to 200 rows). `resolvePrice` return `{ price, source, from }` — a number with no provenance cannot be trusted when wrong.
- **Zero is a price; absent is absent.** Never collapse `0` and `undefined` — free venue vs unpriced venue. Hold in resolution, CSV (empty cell vs `0`), json, and compact (sentinel `NaN`, never `0`).
- `#/pricing` — third route, third engine/renderer pair, same reason as preview. Seats painted by tier colour only: no status decoration, no labels, no gizmo, one fill each. **Paint set live in the engine, never the store**; live count written **straight to the DOM**, React hear about the selection once per gesture. `EditorProvider shortcuts="safe"` there — undo/redo/save on, delete off.
- **Paint-drag sample along the segment** between last two pointer positions, step = 0.4 seat. Pointer-only sampling leave a dotted line of misses at 60fps. Row/column handles drawn by the pricing view itself (click targets, not decoration) and carry the lane **id**; recomputed on hover change only.
- `DOC_VERSION` **1.1**. M6 migration purely additive — every new field mean inherit/none when absent — so the entry only stamp the version. Entry exist anyway: next change may not be additive, and a chain with a hole cannot be walked.
- `toSvg` resolve seat colour through `themedFill` (same function as canvas) and draw block titles per layout. Export must be the map on screen.

## Venue model (M4)

- `src/editor/rows/` — **row = path + count**, not seats sharing a `rowId`. `geometry.ts`: path is two endpoints + **sagitta** (bow depth at midpoint; 0 = straight). `placeSeats` put first seat at `start`, last at `end` — this is what make `pathForCount` exact. Seats spaced by **arc length**, never by chord split. `numbering.ts`: odd/even, RTL, skip letters (count in reduced alphabet, no gaps), prefix/suffix, continue-across-rows.
- `store.generateRows(spec)` — whole bank, one undoable step. Deeper rows get **larger radius**, so bow flatten toward the back; constant sagitta would curl the back row tighter, which is backwards.
- `models/categories.ts` — `Category` on the document, seats reference by `categoryId`. Legacy free-text adopted on import; **distinct spellings stay distinct** (merging would guess at intent).
- `models/capacity.ts` — `sellable` deliberately strict: held/killed/non-available seat is in the room but not inventory.
- Renderer draw `ImageNode` **beneath all seats** (underlay is traced over). `migrateNode` used to drop image nodes silently — keep the branch.
- `capacityOf` count `ZoneNode.capacity` into `standing`, `totalCapacity` and `sellable` — standing area is inventory — but **never into the seat total**. Zone/furniture never a seat.
- `FurnitureNode` (stage/aisle/stairs/entrance/exit/barrier/restroom/bar) draw **beneath seating** and never count as capacity. Room, not inventory.
- Floorplan underlay inline as **data URI**, never a file reference — exported venue must not arrive with a hole. Import it **locked**; `calibrateUnderlay` rescale so a measured span equal a real length (uncalibrated plan make every distance over it meaningless).
- `row` tool: count fall out of drag length / `ROW_SEAT_SPACING`, never asked for. Row letters continue from what exist.

## Export + accessibility (M5)

- `persistence/exporters.ts` — **SVG is primary, PNG derived from it** (rasterised in browser). One drawing routine, not two that drift. `toPng` reject rather than resolve a blank canvas. `toCsv` = seat **manifest** (identity + state, plus `x`/`y` a picker need to redraw), not geometry dump. Quote every field — block named `Stalls, left` must stay one column.
- PDF deliberately not built (large dep or a print-dialogue product call). SVG open in every tool that make PDFs.
- Canvas is a hole in the accessibility tree — nothing inside it is an element. `CanvasHost` carry `role="application"`, live count label, `tabIndex={0}`, arrow-key seat traversal, `Enter` select, `Escape` clear. Keep it: without an explicit traversal model the editor is mouse-only.

## Preview / seat picker (M5)

- Two routes, one build: `src/routes.ts` hash router (`#/preview`). No router dep — eight lines. `main.tsx` put both surface **inside one `EditorProvider`**, so preview read same live doc, no copy to sync. `EditorProvider shortcuts={false}` on preview — shortcut act on store, buyer pressing Delete must not delete venue.
- `src/preview/` is **read-only. Nothing there dispatch a store action.** Only state page own is which seat buyer picked.
- **`PreviewEngine`/`PreviewRenderer` separate from editor's, deliberately.** Sharing one would put an "am I in preview?" branch in every drag/gizmo/tool path — how a read-only view start writing. Camera, `SpatialIndex`, `hitNode`, palette are shared; draw pass is not. Renderer keep its own fast path (undecorated seat = one fill).
- `availability.ts` — 15% of seats shown taken. **Deterministic**: FNV-1a hash of seat id + seed, seats ranked, exact count taken off the head. Per-seat threshold would give 15% only on average, visible lie on small room. Same doc + seed always mark same seats, so map never flicker between repaint. **Doc truth win**: sold/held/killed/disabled seat stay that way, and count toward the 15% target, so already-full venue not pushed fuller. **Never mutate the doc.**
- **Hover fire on change of seat, never per pointermove.** Card anchor to the _seat_, not cursor, so React re-render once per seat entered. Zoom/pan drop the hover rather than chase it. Put hover on raw move path and every frame re-render React.
- A11y overlay go **under** the canvas in `PreviewPage`. Both `absolute inset-0` — later sibling take every pointer event, map look alive but never respond. Cursor set on the element by the engine (`grab`/`grabbing`/`pointer`), never through React.
- `basket.ts` pure: `togglePick` (cap `MAX_BASKET`, removal always allowed — only way out of stale basket), `summarise` keep **pick order** (buyer's order, re-sorting renumber what they think they hold), `priced: false` when no line carry a price — never show confident `0.00` for unpriced map.
- **Three zoom levels** (`levels.ts`), and level **is** the zoom — derived, never stored beside it where the two could disagree. Level 1 venue: blocks only, no seats, React overlay card per block (name / total seats / how many left / how many yours). Level 2 hall: seats visible with status colour, **no numbers**. Level 3 seats: numbers drawn, seats pickable, **camera confined to one block**, others dimmed to 0.22 alpha and not hit-testable.
- **Every boundary is "what fits on screen".** L1 = venue fits (`fitZoom`, `Camera.fit`'s 80px padding + max-4 clamp). L2 = **one section fits** (`fitZoomWithin`, margin `HALL_FIT_MARGIN` = 5% of viewport **each side**, so section span 90% of the tighter axis; capped at camera `MAX_ZOOM`, not the venue cap — small section legitimately fit closer than any venue). L3 = closer than the section fits. Fixed zoom thresholds break on every venue but the tuned one — stadium fit at 0.08, studio at 3.
- **`zoomForLevel(2)` return exactly `fitZoomWithin(block)`** — same number the boundary use, so selecting a hall land _on_ the hall level, never near it. Wider view win the tie (section == whole venue → L1). `fitZoom` cap matter: without it a venue smaller than screen report a fit zoom camera never adopt, and L2/L3 unreachable.
- `LevelContext.block` = **section the levels are measured against**: the one selected (`hallBlockId`), else `blockNear(camera)`. `goToLevel` measure against the _target_ section, so "fit the hall" exact for that hall. L3 keep `hallBlockId = focusBlockId`, so zooming out cross the same boundary it came in by. `fit()` clear it — L1 is about the venue. Venue with no blocks fall back to `SEAT_PX_SEATS` (34px) seat rule.
- Known minor: at L2 panning across sections of very different size can flip L2/L3, since the reference section is the nearest one. L3 confine the camera so it cannot happen there.
- **Level change fly the camera** (`transition.ts` + `PreviewEngine` tween). **Zoom interpolate geometrically, position linearly** — zoom is a ratio, half of 1x..100x is 10x not 50.5x; linear zoom spend whole flight at far end, read as lurch then crawl. Ease `easeInOutCubic`, 420ms level change, 160ms seat step (arrow key repeat, full length leave camera behind cursor).
- **Destination level adopt at flight start, not on arrival** — buyer see where they going. `afterCameraChange` **suppressed while tween in air** (it would clamp camera off its path mid-flight); `settle()` reconcile once on landing. Target pose is block centre, always inside clamp range, so no jump at the end.
- **Any deliberate gesture cancel the tween** (wheel, pointerdown, pinch). Transition that fight pointer worse than none. Chained arrow keys re-tween from the _current interpolated_ pose, so they chain smooth.
- `prefersReducedMotion()` honoured — jump instant. Opening view `fit(false)`, instant: nothing to fly from. `zoomBy` (buttons) not animated — step small enough to read, animation only add latency to repeat click.
- Overlay fade: `tw-animate-css` **is not imported** in `index.css`, so `animate-in`/`fade-in` utilities do nothing. Card fade come from frame loop writing `opacity`; mini-map use the `.pick-fade-in` keyframe in `index.css` (mounted element have no previous value for a CSS transition to run from).
- **Below level 3 a click is navigation**, not selection — goes one level in on the clicked block. `seatAt` return null below level 3, so nothing lights up that cannot be picked.
- `clampToBounds` keep block and viewport **fully overlapping** on each axis: block bigger, viewport stay inside it; block fits, block stay inside viewport. Never snap to centre — that yank the view from someone who only nudged it.
- **Block cards + mini-map viewport box positioned by direct DOM write** in `onFrame`, never React state. React render them once per doc/basket change and hand elements back; engine write `transform`/attributes each painted frame. Handler **write only** — reading layout back force a reflow per frame. Effect that mount them must `markDirty()`, else card stay `visibility:hidden` until camera next move.
- Mini-map bottom-left, level 3 only. Click a block to move there without leaving the level. Keyboard follow the levels: below 3 arrows walk **sections** and Enter go one level in; at 3 arrows walk seats **within the focused block**, Enter pick, Escape back out.
- **No checkout.** No backend to check out to; a button that pretend to take money worse than no button. `Copy list` is the real hand-off.

## Testing pattern

**Vitest**, colocated as `src/**/*.test.ts`. `pnpm test` (run once), `pnpm test:watch`, `pnpm test:coverage`.

Default environment `node`, not DOM: store, engine helpers, persistence layer all DOM-free by design, must stay that way. Test that genuinely need document opt in with `// @vitest-environment happy-dom` at top of file.

`src/test/factory.ts` is the rig. `rig(doc)` build real `EditorBundle` headlessly, expose typed accessors (`seats()`, `blocks()`, `selection()`, `positions()`); `emptyDoc()`, `gridDoc()`, `stressDoc()` are fixtures. Nothing mocked — tests drive actual store.

Known-missing behaviour captured with `it.fails(...)` rather than left untested (see T1.9 block in `persistence/json.test.ts`). Those flip to failing moment behaviour lands — signal to drop modifier.
