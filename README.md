# Seatmap Pro — Venue Editor

A production-grade, CAD-like venue seatmap editor built to spec: **React + TypeScript (strict, no `any`) + HTML5 Canvas + Zustand**, with a clean separation between the React UI and the canvas engine.

## UI stack

Per a later revision of the requirements, the UI was rebuilt on a **shadcn-style component layer in the animate-ui manner** — components are vendored into `src/components/ui/` (button, input, select, dialog, tooltip, separator, field) rather than installed from a registry, built on:

- **Tailwind CSS v4** (`@tailwindcss/vite`) with a dark design-token theme
- **Radix primitives** (Dialog, Select, Tooltip, Separator) for accessibility & behavior
- **motion** (Framer Motion successor) for spring animations — dialog scale-in, context-menu pop, button tap feedback
- **lucide-react** icons, **cva** variants, `cn()` (clsx + tailwind-merge)

This supersedes the original "avoid UI libraries" constraint at the owner's request. The canvas engine remains dependency-free.

## Performance

Measured headless in Node against a 10,000-node venue (2026-09-02):

| Hot path                              | Cost                        |
| ------------------------------------- | --------------------------- |
| `moveBy` (whole document, per frame)  | **~1.1 ms**                 |
| `renameRow`                           | **~0.33 ms**                |
| `commitMove`, 20 seats in a 10k venue | **~0.05 ms**                |
| Compact autosave, 10k venue           | **263 KB** (4.3 MB verbose) |

What buys it:

- **Persistent id→object Maps** rebuilt only on structural change, replacing the per-frame
  `Array.find` that made bulk paths O(n·m) — hundreds of milliseconds per frame at this scale.
- **Commands declare a `ChangeScope`**, so a move of twenty seats rebuilds twenty index cells
  rather than the whole grid. Declaring nothing falls back to a full rebuild, which is always
  correct and never silently wrong.
- The spatial index updates incrementally, but only up to a third of the document — past that
  a full rebuild is genuinely cheaper (measured: 9.8 ms of incremental updates against ~2 ms
  to rebuild).
- **Marquee drag never writes to the store.** The engine holds the pending selection and the
  renderer paints it; the store is written once, on pointerup.
- **Undo payloads are packed into `Float64Array`s**, not an object per node.
- A **fast path in the seat renderer** draws unrotated preset seats with a single fill and no
  `save`/`translate`/`restore` — most of the seats on a zoomed-out venue.

## Run it

```bash
pnpm install
pnpm dev           # http://localhost:5173
```

This repo uses **pnpm** (`pnpm-lock.yaml` and `pnpm-workspace.yaml` are committed, and
`package.json` pins `packageManager`). If `pnpm install` aborts with
`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`, your `node_modules` is in a state pnpm wants
to rebuild from scratch — delete it, or set `CI=true` for that one command.

Other scripts:

```bash
pnpm typecheck     # tsc --noEmit (strict)
pnpm lint          # eslint
pnpm test          # vitest run
pnpm test:coverage # vitest run --coverage
pnpm format        # prettier --check
pnpm build         # typecheck + production bundle to dist/
pnpm preview       # serve the built bundle
```

Gates, all green: `tsc --noEmit` (strict, `noUnusedLocals`/`noUnusedParameters` on),
`eslint .` with zero errors, **487 tests** across 32 files, and `vite build`.

## Architecture

React drives the UI only; the engine owns rendering and interaction. State flows one way through Zustand.

```
React (ManagementBar, Panels, dialogs)
        │  actions
        ▼
Zustand store  ── SpatialIndex ── HistoryManager
        │  reads doc/selection/tool each frame
        ▼
EditorEngine (canvas, pointer/wheel/touch, RAF)
        ├─ Camera            world<->screen, zoom/pan/fit
        ├─ CanvasRenderer    layered draw + culling
        └─ SelectionManager  hit-test + marquee
```

- **React never repaints the canvas.** The engine runs a `requestAnimationFrame` loop that only redraws on a dirty flag. Dragging 10k seats mutates the document in place and marks dirty — no React re-render per mouse move.
- **Everything on the canvas is a `CanvasNode`** with `(x,y)` = center, `width`/`height` and a `rotation` in radians about that center. There is no scale factor — size has exactly one representation. `SeatNode` adds `shape`, `svg`, `status`, `row`/`column` and `metadata`; `ZoneNode`, `FurnitureNode` and `ImageNode` cover the parts of a venue that are not seats.
- **Blocks** are logical groups created from a selection (bounding box + `nodeIds`); moving/aligning a block carries its member seats.
- **Undo/redo** is the command pattern (`{ execute, undo }`); every structural edit and alignment goes through `HistoryManager`.

### Folder layout

```
src/
├── editor/
│   ├── engine/    EditorEngine, CanvasRenderer, Camera, SpatialIndex,
│   │              SelectionManager, ShortcutManager, HistoryManager,
│   │              gizmo.ts, snapping.ts, drawOrder.ts, marquee.ts,
│   │              palette.ts, events.ts
│   ├── models/    types (index.ts), factory, geometry, membership,
│   │              clone, categories, capacity
│   ├── rows/      geometry.ts (path + sagitta), numbering.ts
│   ├── commands/  command() helper, snapshots.ts (packed undo payloads)
│   └── alignment/ node-layout strategies + block align/distribute
├── store/         seatmap.store.ts (composition root), types.ts, context.ts,
│                  derive.ts, scopes.ts, slices/ (selection, creation, move,
│                  transform, edits, properties, layout, io)
├── persistence/   json.ts (the interchange contract), compact.ts + columns.ts
│                  (columnar storage), documentStore.ts (IndexedDB + fallback
│                  + autosaver), exporters.ts (SVG / PNG / CSV)
├── preview/       the read-only seat picker: PreviewEngine, PreviewRenderer,
│                  levels.ts (the three views), transition.ts (camera flights),
│                  availability.ts (the 15%), basket.ts, palette.ts
├── components/    ManagementBar, LayersPanel, PropertiesPanel, CanvasHost,
│                  SvgUpload, ErrorBoundary, preview/ (picker UI),
│                  ui/ (vendored primitives)
├── hooks/         useEditor.tsx (provider, store binding, engine mount)
└── test/          factory.ts — builds a real headless EditorBundle
```

Two rules hold the shape:

- **React never touches the canvas.** All rendering and interaction live in
  `src/editor/engine/`; React reads store state and dispatches actions. Nothing on the
  pointermove path triggers a React render.
- **Every document mutation goes through the command pattern**, so undo is a property of the
  architecture rather than something each feature remembers to implement.

````

## Features (mapped to the spec)

| Area                                                                                                                                                              | Status |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Node/seat/block/label/text model, serializable document                                                                                                           | ✅     |
| Canvas engine: camera (zoom/pan/fit/wheel/pinch), RAF loop, dirty-flag                                                                                            | ✅     |
| Spatial index + viewport culling (10k+ seats — try the stress-test button)                                                                                        | ✅     |
| Select: click, shift multi-select, marquee, Ctrl+A, Esc, delete                                                                                                   | ✅     |
| Move nodes & blocks (blocks carry their seats)                                                                                                                    | ✅     |
| **Resize + rotate gizmo** — 8 handles + rotate knob, around any selection; blocks scale their member seats; undoable                                              | ✅     |
| **Snapping + alignment guides** while dragging (edges & centers to nearby objects; hold Alt to disable)                                                           | ✅     |
| **Arrow-key nudge** (Shift = 10× step), undoable                                                                                                                  | ✅     |
| Seat shapes: circle / square / rounded / rectangle / **custom SVG**                                                                                               | ✅     |
| SVG upload with type validation, stored in JSON, rendered on canvas                                                                                               | ✅     |
| Blocks from selection (bbox, nodeIds, preserve positions) + draw-a-zone tool                                                                                      | ✅     |
| Block align/distribute (L/R/T/B, center H/V, distribute H/V)                                                                                                      | ✅     |
| Seat/node **align + distribute** within a free selection (Properties → Arrange)                                                                                   | ✅     |
| Layers panel: multi-select (shift-click) + **native drag-to-reorder** block z-order                                                                               | ✅     |
| Node layouts inside blocks: grid / roundedRectangle / circle (strategy system)                                                                                    | ✅     |
| Rows/columns (shared IDs) + **auto row/column labels** (move with block, export to JSON)                                                                          | ✅     |
| **Bulk rename rows/columns** — one edit updates every seat in the row/column, recomposes seat labels, and updates canvas labels; select-entire-row/column helpers | ✅     |
| Properties editor (seat & block); rename seats then regenerate labels                                                                                             | ✅     |
| Centralized ShortcutManager (all spec shortcuts)                                                                                                                  | ✅     |
| Undo/redo (command pattern) for edits, moves, alignments                                                                                                          | ✅     |
| JSON export/import with schema validation + migration; camera restore                                                                                             | ✅     |
| localStorage autosave (debounced) + restore on load + version migration                                                                                           | ✅     |
| Clear canvas with confirmation dialog (`Ctrl+Shift+Del`)                                                                                                          | ✅     |
| UI: shadcn-style vendored components (Radix + Tailwind v4 + motion), animated dialog/menu/tooltips                                                                | ✅     |
| Right-click **context menu** — context-sensitive (create block, labels, lock/hide, duplicate, copy/paste, bring-to-front / send-to-back, delete)                  | ✅     |

### Venue modelling

| Area                                                                                                        | Status |
| ----------------------------------------------------------------------------------------------------------- | ------ |
| **Rows as paths** — two endpoints plus a sagitta (bow depth); seats spaced by arc length, never chord split | ✅     |
| **Row tool** — drag on the canvas; the seat count falls out of the drag length and the spacing              | ✅     |
| **Curved banks** — `generateRows` lays out a whole bank in one undoable step, deeper rows on larger radii   | ✅     |
| **Numbering engine** — odd/even, right-to-left, skip letters, prefix/suffix, start, step, continue-across   | ✅     |
| **Categories** as first-class objects — colour, price, legend, per-tier capacity                            | ✅     |
| **Seat attributes** — accessible, obstructed, held, killed, companion-to                                    | ✅     |
| **General-admission zones** — a headcount instead of seats; counts as inventory, never as seats            | ✅     |
| **Non-seat furniture** — stage, aisle, stairs, entrance, exit, barrier, restroom, bar; drawn beneath seats | ✅     |
| **Floorplan underlay** — inlined as a data URI, imported locked, rescalable against a measured span        | ✅     |
| **Capacity report** — totals, sellable, by block, by category, with revenue; exportable                     | ✅     |

### Persistence, export and access

| Area                                                                                                     | Status |
| ---------------------------------------------------------------------------------------------------------- | ------ |
| JSON export/import — validated, migrated, dangling ids pruned, colliding ids de-duplicated               | ✅     |
| **Compact columnar storage** — 16.5× smaller than the verbose form (263 KB vs 4.3 MB at 10k)            | ✅     |
| **IndexedDB autosave** with a localStorage fallback and a one-time migration                              | ✅     |
| **Save failures are surfaced**, never swallowed — status in the action bar, banner with an export escape | ✅     |
| **SVG export** (primary) and **PNG** derived from it, so there is one drawing routine                     | ✅     |
| **CSV seat manifest** — identity and state per seat, for ticketing hand-off                              | ✅     |
| **Canvas keyboard access** — focusable `role="application"`, arrow-key seat traversal, live count label  | ✅     |
| **Preview / seat picker** (`#/preview`) — hover a seat for its details, click to hold it, basket with totals | ✅     |
| **Three zoom levels** in the preview — venue overview, hall, seat selection; animated transitions; mini-map | ✅     |
| PDF export                                                                                                | —      |

### Keyboard shortcuts

`Ctrl+A` select all · `Del` delete · `Ctrl+C/V` copy/paste · `Ctrl+D` duplicate · `Ctrl+Z` / `Ctrl+Shift+Z` undo/redo · `Ctrl+S` export · `Ctrl+O` import · `Esc` clear selection · hold `Space` to pan · `Ctrl+Shift+Del` clear canvas · **arrow keys** nudge (Shift = 10×) · hold **Alt while dragging** to bypass snapping · **right-click** for the radial menu.

### Preview mode

The **Preview** button in the action bar (or the `#/preview` hash) opens the venue as a ticket
buyer sees it: the same live document, read-only. Hovering a seat shows its block, row, number,
price tier and whether it can be bought; clicking an available seat holds it, and clicking it
again lets it go. The basket totals the selection and copies it as a tab-separated list.

**The map has three levels**, and the level is derived from the zoom rather than stored
beside it:

| Level         | What you see                                                                                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1 · Venue** | Sections only, no seats. Each carries a frosted card: its name, its total, how many are left, and how many are already yours.                                          |
| **2 · Hall**  | The chosen section fitted to the screen. Seats appear, coloured by status — free, taken, not for sale — but not yet numbered.                                                                                   |
| **3 · Seats** | Seat numbers, and seats you can hold. The camera stays inside **one section**; the rest of the house dims, and a mini-map bottom-left moves you to another section.     |

Switching level **flies the camera** rather than cutting to it: the section you clicked grows
into the section you are in, which is the thread that tells you where you ended up. Zoom is
interpolated geometrically and position linearly — zoom is a ratio, so half-way between 1x and
100x is 10x, not 50.5x, and the linear reading spends the whole flight at the far end. Any
deliberate gesture cancels the flight, and `prefers-reduced-motion` skips it entirely.

Every boundary is the answer to *what fits on screen*: level 1 is "the whole venue fits",
level 2 is "one section fits", level 3 is "you are inside a section, closer than it fits".
Selecting a section frames it across **90% of the viewport** — a 5% margin on each side, a
fraction of the screen rather than a pixel count, so the same section is framed alike on a
phone and on a desktop. Because the zoom that fits a section is the same number as the
boundary, selecting one lands *on* the hall level rather than near it. A fixed threshold would
be wrong for every venue but the one it was tuned on — a stadium fits at zoom 0.08 and a studio
theatre at zoom 3. Below level 3 a click is navigation rather than selection: it takes you one
level closer to the seats.

**15% of the seats show as taken** so the map does not look implausibly empty. That share is
derived, never written into the document — the preview cannot damage the venue it is previewing.
It is also deterministic: the same document always marks the same seats, so nothing flickers in
and out of stock while somebody is reading the map. Seats the venue itself marked sold, held or
killed stay that way and count toward the 15%, so a half-sold venue is not pushed to two thirds.

There is **no checkout**, because there is no backend to check out to.

In the preview the keyboard follows the levels: above the seat level the **arrow keys** walk
*sections* and **Enter** opens one; at the seat level they walk the seats inside the section,
**Enter** holds or releases the focused seat, and **Escape** goes back out to the hall.

The canvas itself is focusable. Tab to it and the **arrow keys** walk the seats in document order, **Enter** selects the one under the cursor, **Escape** clears — a canvas is a hole in the accessibility tree, so without an explicit traversal model the editor would be mouse-only.

### Row / column labels

Generating a grid now emits one **row label** per row (left of the row, `A, B, C…`) and one **column label** per column (above, `1, 2, 3…`). Seats in the same row share a `rowId`; seats in the same column share a `columnId`, and each label references that id. Labels are ordinary `LabelNode`s, so they cull, select, move, and export to JSON like anything else.

For an existing block, **Properties → Labels → “Generate row / column labels”** derives labels from the current seat `row`/`column` names, replaces any stale ones, and attaches them to the block’s `nodeIds` so they travel with it. Rename seats in the properties panel, hit regenerate, and the labels update. The action bar's **Labels** button toggles their visibility globally.

## Testing

**Vitest**, colocated as `src/**/*.test.ts`. The default environment is `node`, not DOM — the
store, the engine helpers and the persistence layer are DOM-free by design and must stay that
way; the few tests that genuinely need a document opt in with `// @vitest-environment happy-dom`.

`src/test/factory.ts` is the rig: `rig(doc)` builds a real `EditorBundle` headlessly and
exposes typed accessors. Nothing is mocked — the tests drive the actual store.

```bash
pnpm test          # 487 tests, 32 files
pnpm test:watch
pnpm test:coverage
````

## Honest scope notes

The model, engine, store, persistence, venue modelling, undo/redo and the export path are
complete and covered. What is deliberately not here:

- **PDF export.** Every route to it is either a dependency the size of the app or the
  browser's own print dialogue, which is a product decision rather than a technical one. The
  SVG opens in every tool that makes PDFs.
- **Anything needing a server** — multi-user editing, realtime availability, roles and audit
  logging. The document format and its migrations are the half of that which exists. The
  in-app preview is the picker's interaction model against the local document; turning it
  into a public page means an availability API and a separate build, not new UI.
- **Internationalisation.** There is no string catalogue; every label is inline English.
- **Dirty-_rectangle_ rendering.** A dirty-_flag_ full repaint with culling holds 60fps at
  10k seats; region invalidation is the next optimisation, deferred because verifying it
  needs eyes on a running canvas.
- **A WebGL backend.** `CanvasRenderer` is isolated behind the engine, so an instanced
  renderer can be dropped in without touching the store or the model.
- **Oriented-box resize.** The gizmo works on the world-axis-aligned selection box while
  children keep their own rotation — the predictable behaviour for a seating tool, and the
  one remaining refinement.

Data is JSON end to end, so none of those are blocked by anything in here.
