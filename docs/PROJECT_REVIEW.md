# Seatmap Pro — Project Review & Roadmap

**Date:** 2026-09-01 · **Commit reviewed:** `1b71be8` (branch `main`, clean tree)
**Scope:** full read of `src/` (38 files, 5,366 lines), configs, and build verification.

This document is a technical assessment of the repository as it stands today: what is
genuinely good and should be protected, what is broken or needs restructuring, and the
feature surface a product of this kind is likely to require.

Every claim about current behaviour below was verified by reading the code or running
the toolchain — not inferred from the README.

---

## 1. Verified state of the build

| Check           | Result                                                                                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm install`  | Fails with `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY` unless `CI=true` is set. The committed `node_modules` was in a corrupted half-state (0-byte entries) before reinstall. |
| `tsc --noEmit`  | **FAILS — 8 errors.**                                                                                                                                                          |
| `vite build`    | Succeeds: 2,366 modules, `480.69 kB` JS (155 kB gzip), `40.45 kB` CSS.                                                                                                         |
| `npm run build` | **FAILS** — it runs `tsc --noEmit` first.                                                                                                                                      |

The typecheck errors:

```
src/components/Toolbar.tsx(47,21):  error TS2322: Type '"toolbar"' is not assignable to type
  '"link" | "default" | "outline" | "secondary" | "ghost" | "destructive" | null | undefined'.
  … same at lines 58, 63, 73, 78, 83, 88
src/components/animate-ui/primitives/texts/sliding-number.tsx(193,19):
  error TS7030: Not all code paths return a value.
```

> **Update 2 — 2026-09-01, later the same day.** **B3, B4, B5 and most of H1 and Q1 are
> now closed too.** `index.css` regained its application layer (surface tokens, root
> height, `.stage`, `.panel-scroll`, `.layer-row` drop rules, tool cursors); `<html>`
> carries `class="dark"`, so chrome and canvas finally agree; the docs and `package.json`
> are on pnpm; `seatmap-pro.zip` is gone and `.gitignore` is real; ESLint, Prettier, a
> husky pre-commit hook and a GitHub Actions workflow are in place, with lint at 0 errors.
> **The app now builds _and_ renders.** What is left of §4.1 is the `.agents/` tracking
> decision and a one-off Prettier reformat. Everything in §4.2 onward still stands.

> **Update — 2026-09-01, after this review was written.** `RadialMenu` and
> `ManagementBar` were wired up rather than deleted: `ManagementBar` replaced the top
> toolbar (so `Toolbar.tsx`, and with it **B1**, is gone) and `sliding-number.tsx` was kept
> with its missing return path fixed (**B2** closed). `tsc --noEmit` now exits 0 and
> `vite build` passes; the bundle grew to 542.79 kB JS (175 kB gzip). **B3, B4 and B5 are
> still open**, so the consequences described below — the unsized canvas and the
> chrome/canvas theme mismatch — still hold. See [`ROADMAP.md`](./ROADMAP.md) for the
> current state of each ticket.

**Root cause.** `src/components/ui/button.tsx` was replaced with a stock shadcn
(`radix-nova`) button. That version has no `toolbar` variant and no `active` prop, but
`Toolbar.tsx` still uses both on seven buttons. The project's own hard rule — _"typecheck
must stay clean"_ (`CLAUDE.md`) — is currently violated on `main`.

**The same replacement broke the stylesheet.** `src/index.css` is now a generic shadcn
token file. Every application-specific class the components rely on is gone:

| Used in code                                | Defined in `index.css`?               |
| ------------------------------------------- | ------------------------------------- |
| `bg-surface`, `bg-surface-2`                | ❌ (`--color-surface*` tokens absent) |
| `.stage` (canvas sizing)                    | ❌                                    |
| `.panel-scroll`                             | ❌                                    |
| `.layer-row`, `.drop-before`, `.drop-after` | ❌                                    |
| `.tool-select` / `.tool-pan` / … (cursors)  | ❌                                    |
| `html, body, #root { height: 100% }`        | ❌                                    |

Consequences, in order of severity:

1. **The canvas has no height.** `App.tsx` roots the layout in `div.flex.h-full`, but
   nothing gives `#root` a height, and `.stage` no longer sizes the `<canvas>`. The
   editor surface collapses.
2. **Light chrome, dark canvas.** `.dark` is never applied to `<html>`, so the UI renders
   in the light palette while `CanvasRenderer` hard-codes a dark stage
   (`#0e1116`, `CanvasRenderer.ts:96`). The two halves of the app disagree.
3. Panels, dialogs, tooltips and inputs all fall back to transparent backgrounds.

> **This is the single highest-priority item.** The engine underneath is in good shape;
> the presentation layer was swapped out mid-flight and left disconnected.

---

## 2. Architecture at a glance

```
React  (Toolbar · LayersPanel · PropertiesPanel · ContextMenu · Dialog)
  │  dispatch actions                 ▲ read via useEditorStore(selector), gated on `rev`
  ▼                                   │
Zustand vanilla store  (seatmap.store.ts — document + selection + all mutations)
  │        ├── HistoryManager   command pattern: {label, execute, undo}
  │        ├── SpatialIndex     uniform grid, rebuilt on structural change
  │        └── idMaps()         persistent id→object Maps for bulk paths
  ▼  polled once per frame
EditorEngine   owns <canvas>, pointer/wheel/pinch, RAF loop with dirty flag
  ├── Camera            world↔screen, zoom/pan/fit  (renderer-agnostic)
  ├── CanvasRenderer    layered draw + viewport culling
  ├── SelectionManager  hit-test + marquee queries
  └── snapping.ts       pure geometry, no state
```

Layer sizes: engine 1,158 lines · store 1,091 · UI 1,435 (of which **807 are dead**,
see §4) · models 398 · persistence 219.

---

## 3. What is genuinely good

These are the parts worth protecting through any refactor.

**3.1 The React/canvas boundary is real, not aspirational.**
`EditorEngine` reads `bundle.store.getState()` once per frame and writes through store
actions. A 10,000-seat drag mutates the document in place and sets a dirty flag; React is
never involved. This is the correct architecture for this problem and most codebases in
this space get it wrong.

**3.2 The command pattern is applied consistently, with the right subtlety.**
`HistoryManager` distinguishes `push` (execute then record) from `record` (register a
command whose effect is already applied live). That distinction is exactly what live
dragging needs, and `commitMove` / `commitTransform` correctly no-op when nothing moved
(`seatmap.store.ts:436`, `:539`). Very few hand-rolled editors get this right.

**3.3 The bulk-path performance work is well-targeted.**

- `idMaps()` — persistent `Map<string, AnyNode>` rebuilt only on structural change, so
  `moveBy` over 10k ids does zero linear scans (`seatmap.store.ts:161-176`).
- Renderer fast path — unrotated, non-custom, undecorated seats draw as a single fill with
  no `save`/`translate`/`restore` (`CanvasRenderer.ts:186-206`). This is ~99% of seats on a
  zoomed-out venue.
- Snapping queries the spatial index around the drag box only, not the whole document
  (`EditorEngine.ts:279-292`).

**3.4 The domain model is clean and honestly serializable.**
`(x, y)` = centre, rotation in radians about centre, `scaleX/scaleY` multiply extents.
Nothing in `models/` imports React or canvas. The whole document — camera included — is
plain JSON. This is what makes a future WebGL backend or a server round-trip cheap.

**3.5 Import is defensive.**
`persistence/json.ts` narrows every field from `unknown` with typed helpers, validates
enums against allow-lists, and drops unknown node types rather than trusting input. No
`as any`, no `JSON.parse` straight into a typed variable.

**3.6 Pure, testable geometry.**
`snapping.ts`, `gizmo.ts`, `geometry.ts` and `alignment/` are free of state and DOM. They
can be unit-tested without a browser — the cheapest possible test surface, currently
unused.

**3.7 Small, considered touches.**
Category colours are memoised by hash (`CanvasRenderer.ts:29-38`); `localStorage` access
is wrapped so private-mode never crashes the app; the autosaver coalesces writes; the
`Camera` is deliberately renderer-agnostic so culling and hit-testing share one transform.

---

## 4. What needs to change

### 4.1 Blockers (fix before anything else)

| #   | Issue                                                                                                                   | Location                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| B1  | Typecheck fails: `variant="toolbar"` / `active` no longer exist on `Button`                                             | `Toolbar.tsx:47,58,63,73,78,83,88`       |
| B2  | Typecheck fails: missing return path                                                                                    | `sliding-number.tsx:193`                 |
| B3  | `index.css` lost every app class and token (`surface`, `.stage`, `.panel-scroll`, `.layer-row`, `.tool-*`, root height) | `src/index.css`                          |
| B4  | `.dark` never applied; UI light, canvas hard-coded dark                                                                 | `index.html` / `CanvasRenderer.ts:96`    |
| B5  | Install is pnpm (lockfile + workspace file) but every script and doc says `npm`                                         | `package.json`, `README.md`, `CLAUDE.md` |

Fix for B1/B3 is a decision, not a patch: either restore the bespoke toolbar variant and
surface tokens on top of the new shadcn base, or migrate `Toolbar` to
`variant="ghost"` + `data-state`/`aria-pressed` styling and add `--color-surface*` to the
`@theme inline` block. The second is cleaner and keeps the vendored primitives stock.

### 4.2 Correctness bugs

**C1 — Deleting is not referentially safe.** `deleteSelected` (`store:570`) removes
selected nodes and selected blocks, but:

- deleting a **block** leaves its member seats orphaned on the canvas;
- deleting **seats** does not strip their ids from surviving blocks' `nodeIds`.

The result is stale references that surface later as wrong counts in the Layers panel and
as block moves that try to translate ids that no longer exist. Blocks need a documented
delete policy (cascade, or detach-and-keep) and `nodeIds` must be reconciled either way.

**C2 — Node z-order is a no-op.** `reorderSelection` writes `node.zIndex` (`store:633`),
but `CanvasRenderer` iterates `index.queryRect(vp)` in grid-bucket order and never sorts
by `zIndex`. "Bring to front" changes hit-test priority (`SelectionManager.ts:23`) and
nothing else. Either sort the seat/label layers by `zIndex` or drop the control.

**C3 — Copy / duplicate / paste silently drop everything that isn't a seat.**
All three route through `selectedSeats()` (`store:593,647,648`). Duplicating a block does
nothing; duplicating labels or text does nothing, with no feedback. Worse, copies keep the
original `rowId`/`columnId`, so a later `renameRow` renames the original _and_ the copy.

**C4 — Undo does not restore the camera on Clear.** `clearCanvas` mutates
`bundle.camera.state` outside the command (`store:684-686`), so undo brings the geometry
back but leaves the viewport reset.

**C5 — Undo does not restore selection.** Delete → undo returns the nodes deselected.
Cheap to fix; commands should snapshot the selection set.

**C6 — `Camera.fit` ignores rotation and scale.** `EditorEngine.fit` (`:95`) builds rects
from raw `width`/`height` instead of `nodeAABB`, so rotated or scaled content is clipped
at the edges of "fit to content".

**C7 — Dead model surface.** `NodeType` includes `"block"` with no matching interface;
`TextNode` and `ImageNode` are modelled, migrated and (for text) rendered, but nothing can
create them; `Block.points` exists for `shape: "polygon"` but the renderer falls through
to a plain rectangle and there is no vertex editor — yet `polygon` is offered in the
Properties dropdown. `CanvasNode.selected` is serialised and never read.
`exportJSON()` is declared, implemented, and called by nobody (the Toolbar calls
`serialize(doc)` directly).

**C8 — `migrate()` does not check referential integrity.** Dangling `block.nodeIds`,
duplicate ids and out-of-range camera zoom all survive import. `DOC_VERSION` is
unconditionally overwritten, so there is no hook for a real future migration.

### 4.3 Performance regressions against the project's own invariants

**P1 — Marquee dragging re-renders every React panel, every frame.**
`EditorEngine.onMove` calls `api.select(...)` on each pointermove during a marquee
(`EditorEngine.ts:299-301`). `select` ends in `afterChange(false)`, which bumps `rev`
(`store:170-174`). `LayersPanel`, `PropertiesPanel` and `ContextMenu` all subscribe to
`rev`, and `PropertiesPanel` then runs `doc.nodes.filter(...)` over the full document
(`PropertiesPanel.tsx:196`). At 10k nodes this is an O(n) React render per mouse move —
a direct violation of the stated invariant _"never trigger React re-renders from
pointermove."_ Fix: throttle marquee selection to the RAF boundary, or keep the pending
marquee selection in the engine and commit once on pointerup.

**P2 — Rename and reorder are O(n·m).** `renameRow` / `renameColumn` / `reorderSelection`
call `dd.nodes.find(...)` **inside a loop** (`store:632,640,794,801,808,815,835,842,849,856`).
Renaming a 130-seat row in a 10k-node document is ~1.3M scans, twice (execute + undo).
`idMaps()` already exists and is not used on these paths. Same for `nodeById` /
`blockById` (`store:193-194`), which back `patchSeat`, `applyLayout` and most undo
closures.

**P3 — History is unbounded.** No cap on the command stack, and move/transform commands
store a full before **and** after snapshot of every affected object. A hundred drags of a
10k selection retains tens of megabytes. Cap the stack (~100 entries) and delta-encode
moves (`dx, dy` + id list beats two position maps).

**P4 — Autosave will exceed the localStorage quota.** `createAutoSaver` serialises the
entire document on every `rev` change. A 10k-seat venue is several megabytes of pretty-
printed JSON against a ~5 MB quota; `safeSet` swallows the failure silently
(`localStorage.ts:15-21`). The user loses work with no signal. Needs IndexedDB, a compact
on-disk schema (omit defaults, or columnar arrays), and a visible save state.

**P5 — Full index + map rebuild on every property edit.** `afterChange(true)` rebuilds
the spatial index and both id maps over the whole document. Fine at 10k, wasteful for a
single `patchSeat`. A dirty-set incremental update is the natural next step.

**P6 — `selectedNodes()` calls `get()` once per node** (`store:198`). Harmless in
isolation, but it is on paths that run at 10k scale.

### 4.4 Structure and maintainability

**S1 — The store is a 1,091-line single `createStore` initializer.** `CLAUDE.md` already
flags this as a sharp edge ("be careful not to swallow adjacent method headers"). That
warning is a design smell, not a coding tip. Split into slices with a shared context:
`selection`, `creation`, `transform`, `properties`, `layout`, `io`. Each becomes
independently testable and the merge-conflict surface collapses.

**S2 — 807 lines of dead UI (≈15% of `src`).** None of these are imported anywhere:
`ui/management-bar.tsx` (155 lines, hard-coded `TOTAL_PAGES = 10` demo),
`ui/radial-context-menu.tsx` (274), `animate-ui/primitives/texts/sliding-number.tsx`
(353, and the source of typecheck error B2), `hooks/use-is-in-view.tsx` (25). Either wire
them up deliberately or delete them — they currently cost a failing build and two
dependencies.

**S3 — Three parallel keyboard systems.** `ShortcutManager` exists and is centralised, yet
`App.tsx` adds two more raw `keydown` listeners (space-to-pan `:36`, arrow-nudge `:60`),
each re-implementing its own `isEditable` check. Fold both into `ShortcutManager` and give
it key-down/key-up actions.

**S4 — Untyped global event bus.** Cross-component signalling goes through
`window.dispatchEvent(new CustomEvent("seatmap:open" | "seatmap:clear" |
"seatmap:contextmenu"))`. It works, but it is invisible to the type system and to anyone
reading either end. A small typed emitter on `EditorBundle` costs ~20 lines.

**S5 — No node↔block back-pointer.** Membership lives only in `Block.nodeIds`. Nothing
prevents a node belonging to two blocks, and every "which block owns this?" query is a
scan. Add `node.blockId` (or an index) and enforce single membership.

**S6 — Two competing ways to express size.** `applyTransform` scales `width`/`height`
(`store:507-509`) while the model documents `scaleX/scaleY` as the multiplier. `scaleX/scaleY`
are read by `geometry.ts` and written by nothing. Pick one and delete the other.

**S7 — Labels have inconsistent ownership.** `generateGrid` creates row/column labels that
belong to no block; `generateLabelsForBlock` pushes them into `block.nodeIds`. Same node
type, two lifecycles.

### 4.5 Quality gates that do not exist

- **No tests.** `CLAUDE.md` describes throwaway esbuild scripts under `_test/`; the
  directory is not in the repo. The pure modules (`snapping`, `geometry`, `alignment`,
  `gizmo`, `json`) are trivially testable and untested.
- **No linter.** `useEditor.tsx:100` carries an `eslint-disable` comment for an ESLint that
  is not installed.
- **No formatter, no pre-commit hook, no CI.** Nothing prevents the current broken
  `main` from happening again.
- **No error boundary.** A render throw blanks the app and loses unsaved work.

### 4.6 Security & accessibility

**A1 — SVG ingest is unsanitised.** `SvgUpload` checks only that the text contains
`<svg`, then stores the raw markup in the document, in `localStorage`, and in every
export. Rendering today goes through `new Image()` with a `data:` URL, which does not
execute script — so this is _currently_ safe. It becomes stored XSS the moment anyone
renders that markup inline (`innerHTML`, `dangerouslySetInnerHTML`, or an inline `<svg>`
for print/export). Sanitise on ingest, cap the size, and strip `<script>`, event handlers
and external references.

**A2 — The editor is unusable without a mouse.** The canvas has no `role`, no
`aria-label`, no focus ring, no keyboard traversal of seats, and no screen-reader
alternative to the map. For a ticketing product this is frequently a legal requirement
(WCAG 2.1 AA), and it applies doubly to any future public seat-picker view.

**A3 — No hit tolerance at low zoom.** `hitNode` is pixel-exact, so selecting an 18px seat
at 10% zoom means hitting a ~2px target. Scale the tolerance with zoom.

### 4.7 Repository hygiene

- `seatmap-pro.zip` (61 KB) is committed at the repo root.
- **512 of 563 tracked files** are `.agents/` and `.claude/` tooling. The 38 source files
  are a rounding error in `git log --stat`.
- `.gitignore` contains one line (`node_modules`). `dist/` is not ignored.
- Unused dependencies: `@fontsource-variable/geist` (never imported — the CSS asks for
  `Inter`), `tw-animate-css` (never imported). `react-use-measure` and
  `@radix-ui/react-context-menu` exist only for the dead components in S2.
- One commit in history (`feat: inital commit` — typo in the subject).
- 480 kB JS in a single chunk, no code-splitting.

---

## 5. Feature roadmap

Grouped by theme. **Effort**: S ≈ ≤1 day, M ≈ 2–5 days, L ≈ 1–3 weeks, XL ≈ >3 weeks.

### 5.1 Editing fundamentals still missing

| Feature                                                        | Why                                                 | Effort |
| -------------------------------------------------------------- | --------------------------------------------------- | ------ |
| Snap-to-grid + configurable grid size, toggle in toolbar       | Currently only object-to-object snapping            | S      |
| Shift = aspect-lock resize; rotation snapped to 15° increments | Standard editor expectation                         | S      |
| Rulers + user-drawn guides                                     | CAD-parity                                          | M      |
| Numeric transform entry for a multi-selection (X/Y/W/H/angle)  | Panel only edits single objects                     | S      |
| Group / ungroup, nested groups                                 | Blocks are one flat level                           | M      |
| Oriented-bounding-box resize (rotated selections)              | Known limitation, documented in README              | M      |
| Polygon block editor with vertex handles                       | `Block.points` is modelled but unreachable (C7)     | M      |
| Text tool + image/`ImageNode` placement                        | Both types exist in the model, neither is creatable | S      |
| Copy-style / paste-style, "select similar"                     | Bulk editing ergonomics                             | S      |
| Find-seat-by-label, jump-to-seat                               | Unusable at 10k without it                          | S      |
| Minimap                                                        | Orientation at low zoom                             | M      |

### 5.2 Venue-domain features (the real product gap)

| Feature                                                                                                                       | Why                                                                                              | Effort |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------ |
| **Curved / arc rows** — draw a row along an arc, per-row curvature, stagger                                                   | The #1 thing real venues need and this editor cannot express. Theatres and arenas are not grids. | L      |
| **Row tool** — draw a row of N seats along a path, with spacing                                                               | Faster and more accurate than grid-then-nudge                                                    | M      |
| **Numbering engine** — schemes per row/block: odd/even, skip `I`/`O`, RTL, continue-across-rows, prefixes, renumber-selection | Currently a fixed `A1, A2…`; every venue has its own convention                                  | L      |
| **Categories / price tiers as first-class objects**, with a colour legend                                                     | Today `metadata.category` is free text hashed to an HSL colour — no legend, no rename, no reuse  | M      |
| **Seat attributes**: obstructed view, companion/wheelchair pairs, holds & kills, house seats                                  | Ticketing table stakes                                                                           | M      |
| **GA (general-admission) areas** with a capacity number instead of seats                                                      | Standing areas, lawns, boxes                                                                     | M      |
| **Non-seat furniture**: stage, aisles, stairs, entrances, restrooms, barriers                                                 | A map is not just seats                                                                          | M      |
| **Floorplan underlay** — import PDF/PNG/SVG, set opacity, calibrate scale, trace over it                                      | How real venues are digitised. `ImageNode` already exists.                                       | L      |
| **Real-world units + measure tool** (m/ft, document scale)                                                                    | Aisle-width and egress compliance                                                                | M      |
| **Capacity report** — seats by block / category / status, exportable                                                          | First question every operator asks                                                               | S      |
| **Venue templates** — theatre, arena, stadium, banquet, GA                                                                    | Time-to-first-map                                                                                | M      |
| DXF / SVG venue-plan import                                                                                                   | Migration from CAD                                                                               | L      |

### 5.3 Rendering & scale

| Feature                                                  | Why                                                                       | Effort |
| -------------------------------------------------------- | ------------------------------------------------------------------------- | ------ |
| Dirty-rectangle rendering                                | Deliberately deferred; full repaint holds 60fps at 10k but not beyond     | M      |
| WebGL/WebGPU instanced renderer                          | The `CanvasRenderer` seam already exists for this; needed past ~50k seats | L      |
| LOD — aggregate seats into density blobs when zoomed out | Cheaper _and_ more readable than 10k 2px dots                             | M      |
| `OffscreenCanvas` + worker rendering                     | Keeps the main thread free during large edits                             | L      |
| DPR-change listener (window moved between monitors)      | Currently only `ResizeObserver`                                           | S      |

### 5.4 Persistence, collaboration, product

| Feature                                                   | Why                                        | Effort |
| --------------------------------------------------------- | ------------------------------------------ | ------ |
| Server persistence + projects + named versions            | localStorage is a demo-grade store (P4)    | L      |
| IndexedDB + compact schema as the local tier              | Fixes the quota cliff today                | M      |
| Realtime multi-user editing (CRDT/Yjs) + presence cursors | The command pattern is a decent foundation | XL     |
| Comments / annotations pinned to the map                  | Review workflow                            | M      |
| Roles, permissions, draft vs published states, audit log  | Any team deployment                        | L      |
| Document name editing, multi-document switcher            | `doc.name` is never editable in the UI     | S      |

### 5.5 Integration & output

| Feature                                                                                                               | Why                                                                    | Effort |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------ |
| Export to SVG / PNG / PDF                                                                                             | Print, marketing, ops                                                  | M      |
| CSV seat manifest export                                                                                              | Hand-off to ticketing systems                                          | S      |
| **Public read-only seat-picker view** — availability from an API, hover tooltips, price by category, selection basket | This is the revenue side of a seatmap editor and it does not exist yet | L      |
| Embeddable widget + headless SDK                                                                                      | Distribution                                                           | L      |
| Realtime seat-status sync (sold/held)                                                                                 | Keeps the picker honest                                                | M      |

### 5.6 Engineering quality

| Feature                                                                | Why                                                     | Effort |
| ---------------------------------------------------------------------- | ------------------------------------------------------- | ------ |
| Vitest + happy-dom; port the README's described suites into real tests | Pure modules are trivially testable and untested        | M      |
| Playwright golden-image tests for the canvas                           | The only way to catch renderer regressions              | M      |
| ESLint + Prettier + husky/lint-staged                                  | An `eslint-disable` already exists for an absent ESLint | S      |
| CI: typecheck → lint → test → build                                    | Would have caught the current broken `main`             | S      |
| Error boundary + crash-recovery from the last autosave                 | A render throw currently loses work                     | S      |
| Undo-history panel + command palette                                   | Discoverability at this feature count                   | M      |
| Keyboard navigation + ARIA for the canvas; high-contrast theme         | A2 — likely a compliance requirement                    | L      |
| i18n                                                                   | Any non-English venue                                   | M      |

---

## 6. Suggested sequencing

**Phase 0 — get `main` green (1–2 days).**
B1–B5. Restore the surface tokens and app classes in `index.css`, reconcile `Button` with
`Toolbar`, decide the fate of the four dead components (S2), fix the `sliding-number`
return path or delete the file, align the docs on pnpm. Add CI immediately afterward so
this cannot recur.

**Phase 1 — correctness (3–5 days).**
C1 (block/node delete integrity) and C2 (z-order) are user-visible data bugs. C3
(copy/paste beyond seats) is a daily-use gap. Add referential validation to `migrate()`
(C8). Land vitest and cover `snapping`, `geometry`, `alignment`, and the delete/duplicate
paths while fixing them.

**Phase 2 — the invariants you already documented (3–5 days).**
P1 (marquee re-render storm) is the biggest live-feel regression. P2 (O(n·m) renames)
and P3 (unbounded history) follow. Then split the store (S1) — with tests in place the
split is mechanical rather than risky.

**Phase 3 — persistence you can trust (1 week).**
P4: IndexedDB, a compact schema, a visible save indicator, and crash recovery. This is
the prerequisite for anything server-side.

**Phase 4 — the venue gap (3–6 weeks).**
Curved rows, the row tool, the numbering engine, and categories-as-objects. These four
are what separate "a canvas editor that happens to draw circles" from "a seatmap editor".
The floorplan underlay pairs naturally with them.

**Phase 5 — product surface.**
The public seat-picker view, export formats, and server persistence. Accessibility work
(A2) should be scoped _into_ the picker from the start rather than retrofitted.

---

## 7. Summary

The foundation is better than the current build state suggests. The engine/React split,
the command pattern, the spatial index, and the bulk-path optimisations are the parts of
a project like this that are expensive to get right, and they are right here. The model is
clean, serializable, and free of framework leakage.

What is wrong is concentrated in two places: a half-finished UI-library migration that
took the build and the stylesheet down with it, and a set of correctness gaps around
object lifecycle (delete, duplicate, z-order, block membership) that only appear once
someone uses the editor for real work. Both are bounded and fixable in under two weeks.

The larger question is product scope. As it stands this is an excellent _canvas editor_
with a seatmap-shaped domain model. Turning it into a _seatmap editor_ means curved rows,
a numbering engine, categories as real objects, and a floorplan underlay — none of which
the current model forbids, and all of which get harder to add after the store is any
larger than its current 1,091 lines.
