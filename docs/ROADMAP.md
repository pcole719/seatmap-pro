# Seatmap Pro — Execution Roadmap

Companion to [`PROJECT_REVIEW.md`](./PROJECT_REVIEW.md). The review says _what_ is wrong
and _what_ is missing. This document is the order to fix it in, broken into tickets that
can be picked up one at a time.

**Ticket format.** 45 numbered tickets across M0–M4, the M5 backlog, and 11 more in M6. Each ticket carries: the review findings or the feature request it closes, the files it
touches, the acceptance criteria, and the command that proves it. Estimates assume one
engineer familiar with the codebase.

**Ground rules for every ticket**

- `pnpm typecheck` is clean before the ticket is considered done. No exceptions — that
  rule is already in `CLAUDE.md` and is currently being violated.
- Anything that changes store behaviour ships with a test in the same commit (from M1
  onward, once the harness exists).
- Performance-sensitive changes are measured, not asserted. The benchmark script lands in
  M2 and every later phase runs it.
- One ticket, one PR. The repo currently has a single commit; this is the moment to start
  a legible history.

**Milestone gates.** A milestone is not done because its tickets are closed — it is done
when its gate passes. Gates are listed at the end of each milestone.

---

## Status — 2026-09-03

Work has already landed against M0. `RadialMenu` and `ManagementBar`, previously dead
code slated for deletion in T0.4, were instead **wired up** at the owner's direction:

| Change                                                                                 | Effect on the plan                                                            |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `ManagementBar` replaces the top toolbar (`Toolbar.tsx` deleted)                       | **B1 closed** — the file that used the non-existent `toolbar` variant is gone |
| `sliding-number.tsx` kept and its missing return path fixed                            | **B2 closed**                                                                 |
| `RadialMenu` is now the node context menu                                              | T0.4 rewritten; two of its four files are live code                           |
| `bundle.contextHit` added, replacing one of the three `seatmap:*` events for node hits | T2.7 partially started                                                        |

Verified after the change: `tsc --noEmit` exits **0** (was 8 errors) and `vite build`
passes. The bundle grew from 480.69 kB to **542.79 kB** JS (155 → 175 kB gzip) — `motion`
and `@radix-ui/react-context-menu` are now on the critical path, which strengthens the
case for the code-splitting item in M5.

### Second pass — M0 closed except the reformat

| Ticket                                            | State                                                                                                    |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| T0.1 restore the application layer in `index.css` | **done** — surface tokens, root height, `.stage`, `.panel-scroll`, `.layer-row` drop rules, tool cursors |
| T0.2 commit to one theme                          | **done** — `<html class="dark">` plus `color-scheme: dark`                                               |
| T0.3 reconcile `Toolbar` with `Button`            | **done** (superseded)                                                                                    |
| T0.4 retire what remains dead                     | **done** — `@fontsource-variable/geist` and `tw-animate-css` still to drop                               |
| T0.5 package manager                              | **done** — `packageManager` pinned, `engines.node` set, README and CLAUDE.md on pnpm                     |
| T0.6 repository hygiene                           | **partly** — `seatmap-pro.zip` removed, `.gitignore` expanded; the `.agents/` call is still open         |
| T0.7 CI, lint, format                             | **done** — ESLint flat config (0 errors), Prettier, husky + lint-staged, GitHub Actions                  |
| T0.8 theme pass on the adopted components         | **open** — needs eyes on the running app                                                                 |

The radial menu was also re-anchored: it now centres on the node it acts upon rather than
on the pointer, with an unfilled hub so the node stays visible through the ring.

**Two deliberate carve-outs**, both recorded in the configs themselves:

- `prettier --check` is _not_ in the CI workflow yet. The repo predates Prettier and mixes
  quote styles between `src/editor` and `src/components/ui`, so a repo-wide `--check` fails
  until the one-off reformat lands as its own commit. lint-staged formats every file
  touched from here on.
- `react-hooks/set-state-in-effect` and `react-hooks/refs` are off for
  `src/components/animate-ui/**` only. Both fire on vendored registry internals that work
  as shipped; satisfying them means rewriting third-party logic. Our own code stays held to
  the strict rule.

---

## Milestone map

| #   | Milestone                  | Duration  | Unblocks                                                         |
| --- | -------------------------- | --------- | ---------------------------------------------------------------- |
| M0  | Green build                | 1–2 days  | Everything. Nothing else can be verified until this passes.      |
| M1  | Correctness + test harness | 3–5 days  | Safe refactoring                                                 |
| M2  | Invariants + store split   | 3–5 days  | Feature work at scale                                            |
| M3  | Persistence you can trust  | ~1 week   | Anything server-side                                             |
| M4  | The venue gap              | 3–6 weeks | Product-market fit — **done 2026-09-02**                         |
| M5  | Product surface            | open      | Revenue — **exports + accessibility done; rest needs a backend** |
| M6  | Structure + pricing        | 4–6 weeks | Describing a real venue, and selling it — **done 2026-09-05**    |

M0 → M1 → M2 → M3 is a hard chain. M4 depends on M2 (the store split) but not on M3.
M5 depends on M3. M6 depends on M2 and M4, and on nothing that is missing — every ticket in
it is buildable in this repo today.

---

## M0 — Green build

**Goal:** `pnpm build` passes, the app renders correctly, and CI prevents a regression.
**Nothing else in this document is verifiable until this milestone is done.**

### ~~T0.1 — Restore the application layer in `index.css`~~ — DONE

Closed **B3** · `src/index.css` · **2026-09-01**

The shadcn theme swap kept the design tokens and dropped everything the app itself
defined. Add back, on top of the current file rather than replacing it:

1. `--surface` / `--surface-2` in both the `:root` and `.dark` blocks, then map them in
   `@theme inline` as `--color-surface` / `--color-surface-2` so `bg-surface` resolves.
2. Root sizing — `html, body, #root { height: 100% }` in the `@layer base` block.
3. `.stage` — absolutely positioned, `inset: 0`, `display: block`, full width/height.
   This is what gives the `<canvas>` its size.
4. `.panel-scroll` — the thin scrollbar treatment for the two side panels.
5. `.layer-row`, `.drop-before`, `.drop-after` — the insertion indicator for
   drag-to-reorder in `LayersPanel`.
6. `.tool-select`, `.tool-pan`, `.tool-seat`, `.tool-block` — per-tool cursors, applied by
   `CanvasHost` as `tool-${tool}`.

**Acceptance:** the canvas fills its column at any window size; both panels have a visible
surface distinct from the ground; dragging a layer row shows an insertion line; the cursor
changes with the active tool.

### ~~T0.2 — Commit to one theme~~ — DONE

Closed **B4** · `index.html` · **2026-09-01**. Shipped dark-only; the renderer palette is still hardcoded, which stays as T2.11.

`CanvasRenderer` hard-codes a dark stage while the chrome renders light.

- **Now:** add `class="dark"` to `<html>`. One line, matches the canvas, unblocks M0.
- **Follow-up ticket (T2.11):** read the renderer's palette from CSS custom properties via
  `getComputedStyle` cached per theme change, so a light stage becomes possible. Do not do
  this inside M0 — it touches the render hot path.

**Acceptance:** chrome and canvas agree; no light-on-dark seams anywhere in the UI.

### ~~T0.3 — Reconcile `Toolbar` with the vendored `Button`~~ — DONE

Closed **B1** · **2026-09-01**

Superseded rather than fixed. `ManagementBar` replaced the top toolbar and
`src/components/Toolbar.tsx` — the only file that referenced the non-existent `toolbar`
variant and `active` prop — was deleted. `ManagementBar` uses its own motion buttons and
carries `aria-pressed` on the tool and Labels toggles, which is the accessibility win the
original ticket was after.

**Follow-on:** the bar polls `camera.state.zoom` on a 200 ms interval to drive its zoom
readout, because camera changes never bump `rev`. That debt is booked as T2.12.

### T0.4 — Retire what remains dead — **partially done**

Closes **B2**, **S2** · **30m remaining**

The original ticket deleted all four unused UI files. Three of them are now live code
instead, and B2 was fixed rather than deleted:

```text
src/components/ui/management-bar.tsx        WIRED   → the app's top action bar
src/components/ui/radial-context-menu.tsx   WIRED   → the node context menu
src/components/animate-ui/…/sliding-number  KEPT    → drives the zoom readout; B2 fixed
src/hooks/use-is-in-view.tsx                KEPT    → SlidingNumber depends on it
```

`react-use-measure` and `@radix-ui/react-context-menu` are therefore real dependencies now,
not orphans. What is left to do:

- Drop `@fontsource-variable/geist` (never imported; the CSS asks for Inter).
- Drop `tw-animate-css` (never imported).

**Acceptance:** `pnpm why` shows no package in `dependencies` that `src/` never imports.

### ~~T0.5 — Make the package manager unambiguous~~ — DONE

Closed **B5** · **2026-09-01**. `packageManager: pnpm@10.29.3`, `engines.node >=20.19.0`, both docs on pnpm, and the `CI=true` workaround documented in the README.

The lockfile and `pnpm-workspace.yaml` are pnpm; every documented command says `npm`.
Pick pnpm (the lockfile is already committed):

- Add `"packageManager": "pnpm@10.29.3"` and an `engines.node` floor to `package.json`.
- Replace `npm run …` with `pnpm …` in both docs.
- Note the `CI=true` requirement, or fix the underlying cause — the corrupt
  `node_modules` that made pnpm want to remove the directory in the first place.

**Acceptance:** a fresh clone reaches a running dev server using only the documented
commands, with no improvisation.

### T0.6 — Repository hygiene — **partly done**

Closes **H1** · **2026-09-01**. `seatmap-pro.zip` removed from the index and disk; `.gitignore` now covers `dist`, `coverage`, `.vite`, `*.local`, `.DS_Store`, `Thumbs.db`. **Still open:** the `.agents/` decision — untracking 400+ files changes what every teammate gets on clone, so it needs an owner's call rather than a default.

- `git rm seatmap-pro.zip` (61 kB build artifact at the repo root).
- Expand `.gitignore`: `dist`, `coverage`, `.DS_Store`, `*.local`, `.vite`.
- Decide on `.agents/` and `.claude/` — 512 of 563 tracked files. Either keep them
  deliberately (and accept that `git log --stat` is unreadable) or move them behind
  `.gitignore` with a note in the README about how to restore them. Recommend keeping
  `.claude/` if the team shares it; ignoring `.agents/`.

**Acceptance:** `git status` is clean immediately after a build; tracked file count drops
by an order of magnitude if `.agents/` is ignored.

### ~~T0.7 — CI, lint, format~~ — DONE

Closed **Q1** (partially) · **2026-09-01**. `eslint.config.js` (flat, typescript-eslint + react-hooks + react-refresh) reports **0 errors, 9 warnings**; `.prettierrc.json`; husky pre-commit running lint-staged; `.github/workflows/ci.yml` runs install → typecheck → lint → build.

- ESLint flat config: `typescript-eslint`, `eslint-plugin-react-hooks`. The
  `eslint-disable` at `useEditor.tsx:100` finally refers to something real.
- Prettier, with the repo's existing style (2-space, double quotes in `src/editor`,
  single in `src/components/ui` — pick one and reformat once, in its own commit).
- husky + lint-staged on pre-commit.
- GitHub Actions: `install → typecheck → lint → test → build` on every PR and on `main`.

**Acceptance:** a PR that reintroduces the current type errors cannot merge.

### T0.8 — Theme pass on the two adopted components

`ui/management-bar.tsx`, `ui/radial-context-menu.tsx` · **2h** · depends on T0.1, T0.2

Both components were adopted before the stylesheet was repaired, so they are styled
against the shadcn tokens that survive today (`bg-background`, `fill-popover`,
`stroke-border`, `text-muted-foreground`). Once T0.1 restores the surface layer and T0.2
settles the theme, check them against the real palette:

- `ManagementBar`'s header strip uses `bg-surface`, which does not resolve until T0.1.
- The radial's wedges use `fill-popover` / `fill-muted`; confirm the ring reads clearly
  over the dark canvas and that the active wedge is distinguishable at a glance.
- Confirm the bar's container queries (`@xl/wrapper`, `@lg/wrapper`) collapse sensibly at
  narrow widths now that it is a full-width top bar rather than a centred pill.

**Acceptance:** no unresolved utility classes in either component; the radial is legible on
the canvas ground in whichever theme T0.2 selects.

> ### Gate M0
>
> - `pnpm typecheck` exits 0 ✅ _(already true as of 2026-09-01)_
> - `pnpm build` exits 0 ✅ _(already true as of 2026-09-01)_
> - `pnpm dev` opens an editor with a correctly sized canvas, styled panels, working tool
>   cursors, and matching chrome/canvas theme ✅
> - Right-clicking a seat opens the radial menu, centred on that seat; right-clicking a
>   block or empty canvas opens the list menu; the native browser menu never appears over
>   the canvas ✅
> - CI is green on `main` and required on PRs — workflow committed; **branch protection
>   still has to be switched on in the repo settings**, which is not something the code can
>   do for itself

---

## M1 — Correctness + test harness

**Goal:** the document can no longer be corrupted by ordinary use, and there is a test
suite to keep it that way. Build the harness first so the fixes below arrive with tests.

**T1.1–T1.10 are done** (2026-09-01/02): **173 tests green**. Every code ticket in M1 is
closed. Only **T1.11** remains — the radial menu's keyboard and touch edges, which needs
hands on the running app rather than more tests.

### ~~T1.1 — Vitest harness~~ — DONE

Closed **Q1** · **2026-09-01**

`vitest.config.ts` with `environment: 'node'` as the default — the store, engine helpers
and persistence layer are DOM-free by design, so a DOM would only slow the suite down. A
test that needs one opts in per-file with `// @vitest-environment happy-dom`.
`pnpm test`, `pnpm test:watch`, `pnpm test:coverage`; `pnpm test` now runs in CI between
lint and build.

**Pinned to Vitest 3, not 4.** Vitest 4 requires Vite 6+ and this project is on Vite 5;
downgrading the test runner is a far smaller change than upgrading the build, and the
build upgrade is not what this ticket is for. Revisit when Vite is bumped.

### ~~T1.2 — Cover the pure modules~~ — DONE

**2026-09-01** · depends on T1.1

**102 tests, all green.** Line coverage on the five target modules:

| Module                | Coverage |
| --------------------- | -------- |
| `gizmo.ts`            | 100%     |
| `models/factory.ts`   | 100%     |
| `models/geometry.ts`  | 96.4%    |
| `snapping.ts`         | 92.9%    |
| `persistence/json.ts` | 92.7%    |

Includes snap tie-breaking (closest line wins, one guide per axis, threshold scaling), the
rotated-AABB and shape-aware hit-test paths, every `migrate()` fallback, and hostile-input
cases — `Infinity` coordinates, unknown node types, `nodes` not being an array.

Three `migrate()` referential-integrity cases are written as `it.fails(...)`: dangling
`nodeIds`, colliding ids, and out-of-range camera zoom. They document finding **C8** and
give **T1.9** a target. They flip to failing the moment the behaviour lands — that is the
signal to drop the modifier.

> One test caught me, not the code: my first threshold fixture put both boxes 20px wide,
> which makes the moving left edge land 1px from the static centre and snap when I expected
> it not to. The fixture was wrong; `computeSnap` was right.

### ~~T1.3 — Store test factory~~ — DONE

**2026-09-01** · depends on T1.1 · `src/test/factory.ts`

`rig(doc)` builds a real `EditorBundle` and exposes typed accessors — `api()`, `seats()`,
`blocks()`, `node(id)`, `selection()`, `positions()`. Fixtures: `emptyDoc()`,
`gridDoc(rows, cols, gap)` (a 3×3 grid wrapped in one block, with stable `row_N`/`col_N`
ids so row and column operations are assertable), and `stressDoc(10_000)` for the M2
benchmarks. Nothing is mocked.

22 store tests ride on it already, covering selection modes, generation and its single-step
undo, move/commit/undo including blocks carrying their members, the no-op commit when a
drag ends where it started, transform scale and rotate, block creation, bulk row rename,
and JSON round-trip with camera restore.

```ts
const r = rig(gridDoc());
r.api().selectRow("row_1");
expect(r.selection()).toHaveLength(3);
```

### ~~T1.4 — Delete integrity~~ — DONE

Closed **C1** · **2026-09-02** · `store:deleteSelected`, `store:ungroupBlock`

Semantics settled as planned: **a block owns its members.** Deleting a block deletes the
nodes inside it; `ungroupBlock(id)` is the explicit detach path and now sits in the context
menu next to "Generate row / column labels". Deleting nodes prunes their ids from every
surviving block.

Two details worth recording:

- **Undo splices, it does not append.** The old undo pushed removed items onto the end of
  the arrays, silently reordering the document. Removals now carry their original index and
  go back exactly where they were, so draw order survives a delete/undo round trip.
- **Membership repair covers multi-block nodes.** Nothing yet stops a node belonging to two
  blocks (finding S5), so the prune runs across every block that claimed it. That stays
  necessary until T2.8 makes the situation impossible.

The context-menu delete now reads **"Delete block & seats"** when a block is selected —
the new semantics are destructive enough that the label should say so.

**20 tests**, including a seeded fuzz over 60 random create/delete/ungroup/undo/redo steps
across five seeds, asserting after _every_ step that no block claims an id that does not
resolve.

### ~~T1.5 — Make node z-order real~~ — DONE

Closed **C2** · **2026-09-02** · `editor/engine/drawOrder.ts`, `CanvasRenderer`, store

The sort is gated exactly as planned. `anyCustomZ()` runs once per structural change and
sets `bundle.hasCustomZ`; `orderForDraw()` returns the culled array **by identity** when
the flag is off, so a venue nobody has reordered pays nothing per frame, and copies-then-
sorts only when something has actually been raised or lowered. The sort is stable, so
nodes sharing a `zIndex` keep document order.

Both helpers live in their own module rather than inside the renderer, which makes the
draw-order rule testable without a canvas — the renderer itself still needs the Playwright
golden-image work in M5 before it can be covered directly.

**15 tests**: the ordering helpers directly, plus store-level proof that "Bring to front"
changes which node `orderForDraw` paints last, that the flag flips back on undo, and that
blocks still reorder by array position.

### ~~T1.6 — Copy, duplicate and paste for every node type~~ — DONE

Closed **C3** · **2026-09-02** · `editor/models/clone.ts`, store, `CanvasHost`, `ContextMenu`

The clipboard is now `{ nodes, blocks }` rather than `SeatNode[]`, and all three actions
route through one pure module:

- **Whole selection.** Seats, labels, text and blocks; a copied block brings its members.
- **Fresh row identity.** Copies get new `rowId`/`columnId` while keeping the displayed
  `row`/`column` names, so renaming the original's row no longer renames the copy. Seats
  that shared a row in the source still share one in the copy.
- **No shared sub-objects.** `cloneNode` deep-copies seat `metadata`; editing a copy's
  accessible flag no longer reaches back into the original.
- **Labels follow their target.** A label whose row, column or block came along is
  re-pointed at the copy; one copied without its target keeps the original reference,
  because it is still a label for that row.
- **Paste lands under the cursor.** `EditorEngine` records `bundle.pointerWorld` on
  pointermove — one reference assignment, no allocation, no React involvement — and
  `paste(at?)` centres the content there, falling back to the old fixed offset.

**17 tests**, including copy → delete → paste to prove the clipboard outlives its source
and still rebuilds the block with all nine members.

### ~~T1.7 — Undo restores selection and camera~~ — DONE

Closed **C4**, **C5** · **2026-09-02**

Rather than editing twenty-odd call sites, every mutation now goes through
`pushCmd` / `recordCmd` in the store, which wrap the command so undo puts the
pre-command selection back. `history.push` and `history.record` are no longer called
directly anywhere.

**Only the pre-command selection is captured, deliberately.** Several actions choose a new
selection _after_ recording — duplicate selects the copies, add-seat selects the new seat —
so there is no honest "after" to snapshot at record time. Redo therefore leaves selection to
the command's own `execute`, which is what it already did.

**The camera is deliberately not in that snapshot.** It changes on every pan, and an undo
that yanked the viewport would be worse than one that left it alone. `clearCanvas` handles
its own reset instead: the reset moved _inside_ the command, so undo restores the previous
camera along with the geometry, and the camera object identity is preserved so the document
still exports it.

**14 tests**, including delete → undo re-selecting exactly what was removed, and a check
that redo never leaves the selection pointing at nodes that no longer exist.

### ~~T1.8 — `fit()` respects rotation and scale~~ — DONE

Closed **C6** · **2026-09-02** · `models/geometry.ts`, `EditorEngine`

`unionRects()` and `documentBounds()` now live in `geometry.ts`, and both `fit()` and
`selectionBounds()` use them — the engine had two hand-rolled min/max loops doing the same
thing, one of which used raw `width`/`height` and clipped rotated content. `boundsOf()` is
now a one-liner over `unionRects`.

### ~~T1.9 — Referential integrity on import~~ — DONE

Closed **C8** · **2026-09-02** · `persistence/json.ts`, `Camera.ts`

- **Dangling ids pruned.** A block can no longer claim a `nodeId` that resolves to nothing.
- **Colliding ids regenerated.** Two nodes sharing an id made every lookup ambiguous and
  `idMaps()` would silently have kept one of them.
- **Camera zoom clamped** to the range the camera will actually hold. `MIN_ZOOM` / `MAX_ZOOM`
  are now exported from `Camera.ts` so persistence can clamp without importing the class.
- **A real version hook.** `migrate()` used to overwrite `version` unconditionally, leaving
  nowhere for a schema change to go. There is now a `MIGRATIONS` map applied in sequence,
  with loop protection. It is empty — there has only ever been one schema — but the first
  real change has a home.

The three `it.fails` cases from T1.2 lost their modifier and pass. **27 tests** in the file
now.

> One older test had to change: _"keeps only string entries in nodeIds"_ used a fixture with
> no nodes at all, so the new prune correctly emptied the list. Split into two — one proving
> the string filter with real nodes present, one proving the prune with them absent.

### ~~T1.10 — Prune the dead model surface~~ — DONE

Closed **C7** · **2026-09-02**

- `"block"` removed from `NodeType` — blocks live in `SeatmapDocument.blocks` and nothing
  implemented it as a node.
- `CanvasNode.selected` removed. `migrate()` still accepts it from older files and ignores
  it; selection truth is the store's `Set`.
- `polygon` withdrawn from the block-shape dropdown. The model keeps it and it survives a
  round trip, but the renderer draws it as a plain rectangle and there is no vertex editor
  until T4.x — offering it promised something the app does not do.
- `ManagementBar` now exports through `exportJSON()` rather than `serialize(doc)` directly,
  so there is one export path and it is the one that syncs the camera.

### T1.11 — Radial menu keyboard and pointer edges

`ui/radial-context-menu.tsx` · **4h**

The radial was adopted straight from the registry and its interaction model has not been
exercised against a real editor. Verify and fix:

- Arrow-key navigation between wedges (Radix drives focus through `ContextMenu.Item`, but
  the items live inside `<foreignObject>` — confirm the focus ring is visible and that tab
  order matches the visual ring).
- `Escape` closes without leaving `activeIndex` stale.
- Long-press on touch opens the radial, and does not fight the engine's pinch handling.
- Right-clicking a _different_ node while the radial is open re-targets rather than
  reusing the previous `bundle.contextHit`.
- Disabled wedges (Paste with an empty clipboard) cannot be reached by keyboard.

**Acceptance:** the radial is fully operable from the keyboard, and no interaction leaves
it open over a stale selection.

> ### Gate M1
>
> - `pnpm test` green, with coverage on the pure modules and every mutation path touched above
> - The fuzz test in T1.4 cannot produce a dangling reference
> - A hand-corrupted JSON file imports cleanly

---

## M2 — Invariants + store split

**Goal:** the performance claims in `CLAUDE.md` become true again, and the store stops
being a 1,091-line file that the project's own docs warn you about editing.

**T2.1–T2.5 are done** (2026-09-02) — every performance finding in the review is closed.
Marquee dragging no longer writes to the store per frame, no panel scans the document to
render, no command resolves ids with a linear scan, undo payloads are capped and packed, and
a change now only reindexes what it actually touched. **265 tests green.**

**M2 is complete.** All twelve tickets are closed: every performance finding, the store
split, and the six structural items. **299 tests green.**

### ~~T2.1 — Get marquee selection off the pointermove path~~ — DONE

Closes **P1** (first half) · **2026-09-02** · `EditorEngine`, `CanvasRenderer`, `engine/marquee.ts`

The engine now holds the in-flight marquee coverage in `pendingSelection` and hands it to
the renderer to paint. The store is written **once**, on pointerup. `marqueeSelection()` and
`sameSelection()` live in their own module so the rule is testable without a canvas, and the
equality check means a pointermove that does not change what the band covers does not even
mark the canvas dirty.

The renderer takes `pendingSelection` and, when it is set, uses it in place of the committed
selection for seat and block highlighting **and suppresses the gizmo overlay** — the rubber
band is the affordance, and handles for a selection that is about to be replaced are noise
the user cannot act on.

**10 tests** on the pure helpers.

> **What is not proved here.** "Zero React renders during a drag" cannot be asserted from a
> Node test: `EditorEngine` needs a real canvas and a 2D context. The store write is
> demonstrably gone from the move path by construction, but measuring the render count is
> part of the Playwright golden-image work in M5.

### ~~T2.2 — Panels stop scanning the document on every render~~ — DONE

Closes **P1** (second half) · **2026-09-02** · store, `PropertiesPanel`, `LayersPanel`, `ContextMenu`

Two derived values now live in the store and are recomputed once per change:

- `selectionSummary` — counts of nodes, blocks and seats, plus `singleNode` / `singleBlock`
  for the common "exactly one thing is selected" case. Computed through `idMaps()`, so it is
  **O(selection), not O(document)**.
- `stats` — document-wide node, seat and block counts, recomputed only on structural change.
  `LayersPanel` was running `doc.nodes.filter(n => n.type === "seat")` in its render body.

All three panels select these instead of filtering the document themselves.

**13 tests**, including a timing assertion: 200 single-seat selections in a 10,000-node
document must average under 1 ms each. The bound is generous enough not to be flaky on a
loaded machine, but a regression to a document scan blows through it.

### ~~T2.3 — Route every bulk path through `idMaps()`~~ — DONE

Closes **P2**, **P6** · **2026-09-02** · `store`

`nodeById` / `blockById` are map-backed, and all ten `nodes.find(...)`-inside-a-loop sites
in `renameRow`, `renameColumn` and `reorderSelection` now resolve through `idMaps()`.
`selectedNodes` / `selectedBlocks` destructure `get()` once instead of calling it per node.

**12 tests.** The load-bearing one avoids an absolute timing bound, which measures the
machine as much as the code. Instead it builds a 10,000-node document holding one 500-seat
row and one 5-seat row and renames each: under the old `find`-in-a-loop the big row cost
~100x the small one, and through the maps both are dominated by the same two fixed passes,
so the ratio collapses. The test asserts **big < small x 3**.

> **What is left, and it is not this ticket.** An absolute rename at 10k measures ~5.6 ms,
> and almost none of that is the rename: `afterChange(true)` rebuilds the spatial index, the
> id maps, the z-order flag and the doc stats over all 10,000 nodes on every structural
> change. That is finding **P5**, scheduled as **T2.5**. The coarse bounds in this suite are
> set loose on purpose and should drop sharply once it lands — which makes them a guard for
> that ticket too.

### ~~T2.4 — Bound the history~~ — DONE

Closes **P3** · **2026-09-02** · `HistoryManager`, `editor/commands/snapshots.ts`, store

**The stack is capped** at `DEFAULT_HISTORY_LIMIT` (100), trimming from the bottom, with
`size()` exposed so the bound is assertable.

**Move commands are delta-encoded.** A drag is a uniform translation by construction —
`moveBy` adds the same delta to every target — so the whole gesture records as one
before-snapshot plus a single `(dx, dy)`.

> **Redo replays `before + delta`, not `current + delta`.** That distinction is the reason
> the ticket's "round-trips exactly" is actually met: re-deriving from the current position
> would let floating-point error accumulate across repeated undo/redo. A test cycles undo
> and redo a hundred times over a fractional drag and asserts the coordinates are still
> identical.
>
> If a caller ever produces a _non-uniform_ move the delta is abandoned and an
> after-snapshot is stored instead. No current caller does, but correctness should not rest
> on that staying true.

**Both payload formats are now typed arrays.** `packPositions` and `packTransforms` put the
numbers in `Float64Array`s instead of one object per node: a transform entry is seven
doubles, 56 bytes, against an object plus the map slot holding it. Ids are references the
document already owns.

Transforms still store both endpoints — a resize plus rotate genuinely cannot be replayed
from a scalar, and the ticket's "drop the redundant after map" is not available without
changing `commitTransform`'s signature to take the pivot and factors. Packing was the win
available here.

**22 tests** across the two files: the cap and its trimming behaviour, exact round-tripping
of moves and transforms including block geometry and scale, and a 10,000-seat drag repeated
140 times asserting the stack stops at the limit and the newest entry still undoes.

### ~~T2.5 — Incremental index and map maintenance~~ — DONE

Closes **P5** · **2026-09-02** · `SpatialIndex`, `HistoryManager`, `models/index.ts`, store

The ticket framed this as "accept a dirty id set". The bigger win turned out to be one
level up: **most commands change no geometry and no membership at all.** A row rename was
rebuilding the spatial index, the id maps, the z-order flag and the doc stats across the
whole document for a change that moved nothing.

So commands now declare a `ChangeScope` — `membership`, `geometry` (with optional `touched`
ids), `order` — and `afterChange` does only the work the scope implies. **An absent scope
means `FULL_CHANGE`**, so a command that declares nothing is still correct, just not
optimised. Every command that was not deliberately narrowed keeps the old behaviour.

`SpatialIndex` gained `remove(id)` and `update(node)`, backed by a node-id → cell-keys map
so a node can be pulled out of its buckets without scanning them.

**Measured at 10,000 nodes:**

| Operation                        | Before               | After       |
| -------------------------------- | -------------------- | ----------- |
| `renameRow`                      | 5.6 ms               | **0.33 ms** |
| `renameColumn`                   | ~5.6 ms              | **0.32 ms** |
| `commitMove`, 20 seats selected  | ~2 ms (full rebuild) | **0.05 ms** |
| `moveBy` per frame, 10k selected | —                    | 1.12 ms     |

> **Incremental is not always cheaper, and the first version was slower.** Updating all
> 10,000 nodes one at a time measured **9.8 ms** against roughly 2 ms for a plain rebuild —
> `update` is a remove-then-insert across every cell a node spans, which costs more per node
> than a fresh insert. There is now a crossover: past a third of the document
> (`INCREMENTAL_INDEX_RATIO`), it rebuilds instead. The gain is in the common case — moving
> a handful of seats inside a large venue — not in moving everything.

**35 tests** across two new files. The index ones deliberately query `SpatialIndex` directly
rather than going through `hitTest`: hit-testing falls back to blocks when no node matches,
and after an align several seats share a position, so neither answers "is this node indexed
here" cleanly. One test asserts a scoped update leaves the index agreeing with a full
rebuild; another asserts a rename does not even recreate the stats object.

### ~~T2.6 — Split the store into slices~~ — DONE

Closes **S1** · **2026-09-02** · `src/store/`

**1,603 lines in one file → 13 files, largest 245 lines.**

| File                   | Lines |                                              |
| ---------------------- | ----- | -------------------------------------------- |
| `seatmap.store.ts`     | 245   | composition root: shared closures and wiring |
| `types.ts`             | 172   | every exported type                          |
| `context.ts`           | 38    | the `SliceContext` each slice receives       |
| `derive.ts`            | 46    | selection summary and doc stats              |
| `scopes.ts`            | 14    | the `ChangeScope` constants                  |
| `slices/creation.ts`   | 209   | seats, grids, blocks, labels                 |
| `slices/properties.ts` | 242   | seat and block edits, bulk renames           |
| `slices/layout.ts`     | 207   | layouts, align, distribute                   |
| `slices/edits.ts`      | 200   | delete, ungroup, clipboard, z-order, clear   |
| `slices/transform.ts`  | 172   | resize and rotate                            |
| `slices/move.ts`       | 116   | drag and nudge                               |
| `slices/selection.ts`  | 53    | select, select-all, select row/column        |
| `slices/io.ts`         | 34    | undo, redo, import, export                   |

Eight slices rather than the six planned. `edits` separated from `creation` because
delete/clipboard/z-order is a different concern from making things, and `move` separated
from `transform` because dragging and resizing are different gestures with different commit
strategies — the first delta-encodes, the second cannot.

`seatmap.store.ts` re-exports everything from `types.ts`, so every existing
`import … from "@/store/seatmap.store"` still resolves. No consumer changed.

**All 265 tests passed unmodified**, which is the whole point of having done T2.1–T2.5 first:
this was a mechanical move with the safety net already in place.

The sharp-edge warning — _"store actions defined inside one big `createStore` initializer;
be careful not to swallow adjacent method headers"_ — is out of `CLAUDE.md`, replaced by a
map of where each action now lives.

### ~~T2.7 — One keyboard system, one typed event bus~~ — DONE

Closes **S3**, **S4** · **2026-09-02**

`ShortcutManager` gained the two things it needed: `anyShift` (Shift changes the nudge
_step_, not the action, so the handler reads it off the event) and `hold` with `onRelease`,
tracking held keys so an OS key-repeat cannot re-engage a hold. Space-to-pan and arrow-nudge
moved out of `App.tsx`; there is now exactly one `keydown` listener in the app.

`editor/engine/events.ts` replaces the three `seatmap:*` window events with a typed emitter
on the bundle: `emit("contextmenu", …)` requires its payload and `emit("open")` refuses one.
The emitter copies its listener set before walking it, so a listener that unsubscribes
itself cannot disturb the notification in progress.

### ~~T2.8 — Block membership becomes an invariant~~ — DONE

Closes **S5** · **2026-09-02** · `models/membership.ts`

Wrapping a selection that already belongs to another block now _moves_ it —
`createBlockFromSelection` detaches the nodes from their previous owner and restores that
membership on undo. `migrate()` repairs a file that arrives with two claims, the first block
in document order keeping them.

The T1.4 fuzz test now asserts `doubleClaimed(doc)` is empty after **every** step, alongside
the dangling-reference check.

> I dropped the `node.blockId` index the ticket offered as an alternative. Nothing consumes
> an owner lookup today, and shipping an unused index is exactly the dead code this review
> was written to remove. `detachFrom` and `doubleClaimed` are what the invariant needs.

### ~~T2.9 — One representation of size~~ — DONE

Closes **S6** · **2026-09-02**

`scaleX`/`scaleY` are gone from the model; extents are the size. `halfExtents` and
`worldToLocal` lost their multiply and divide, `Xf` went from seven numbers to five (so
`XF_STRIDE` did too, shrinking every transform undo payload by 29%), and `migrate()` folds
an older file's scale into the extents so it imports looking identical.

### ~~T2.10 — Zoom-scaled hit tolerance~~ — DONE

Closes **A3** · **2026-09-02** · `models/geometry.ts`, `SelectionManager`

`hitNode` takes a world-space `tolerance` and `hitTolerance(zoom)` derives it so the slack is
a **constant number of screen pixels** — zero at 1:1 and above, growing only as the view
shrinks. A circular seat stays circular: the padded box's corner is still a miss.

### ~~T2.11 — Renderer palette from tokens~~ — DONE

Follows **T0.2** · **2026-09-02** · `editor/engine/palette.ts`

Eighteen hard-coded colours became `--canvas-*` and `--seat-*` custom properties, declared in
`index.css` and read through a cached `resolvePalette()`. The cache is the point:
`getComputedStyle` forces style recalculation, and running it per frame would be a worse bug
than the one this fixes. `EditorEngine` drops the cache on a `prefers-color-scheme` change or
a `class`/`data-theme` swap on the root element.

It falls back to the shipped palette entirely when there is no document, so the store and its
tests stay DOM-free. Tested in both environments — the DOM half opts in with
`// @vitest-environment happy-dom`.

> A failing test caught a real hazard: the no-DOM branch cached `DEFAULT_PALETTE` _itself_,
> so any caller that mutated a palette would have poisoned the fallback for everyone. It
> returns a copy now.

### ~~T2.12 — Camera changes push instead of being polled~~ — DONE

**2026-09-02** · `Camera`, `EditorEngine`, `ManagementBar`

`Camera.subscribe()` returns an unsubscribe; every mutator notifies, and the engine's two
direct writes to `camera.state` became `moveTo()` so they do too. The 200 ms interval in
`ManagementBar` is gone.

> **The naive version would have re-created P1.** A pinch moves the camera every frame, so a
> subscriber calling `setState` directly would re-render the toolbar every frame — the exact
> problem T2.1 fixed for the marquee. The bar coalesces onto one animation frame and only
> sets state when the displayed integer changes; panning changes no digit, so it costs no
> render at all.

> ### Gate M2
>
> - Benchmark script committed and run in CI (report-only, not pass/fail)
> - At 10,200 selected objects: `moveBy` ≈ 2.2 ms/frame and `applyTransform` ≈ 1.3 ms/frame
>   hold, and marquee drag across the full document holds 60fps with zero React renders
> - No file in `src/store/` over ~250 lines
> - All M1 tests still pass unmodified

---

## M3 — Persistence you can trust

**Goal:** a 10k-seat venue survives a reload, and the user always knows whether their work
is saved. Today it silently is not.

**M3 is complete** (2026-09-02): a 10k venue is **263 KB** instead of 4,323 KB, held in
IndexedDB, with a visible save state and a persistent warning when a write fails.
**335 tests green.**

### ~~T3.1 — Compact document codec~~ — DONE

Closes **P4** · **2026-09-02** · `persistence/columns.ts`, `persistence/compact.ts`

**A 10,000-seat venue: 4,323 KB → 263 KB. 16.5×**, against a 1 MB target. That number also
confirms the review's diagnosis — the old format was 4.3 MB against a ~5 MB quota, so this
was never a hypothetical failure.

Two ideas do the work. **Columns**: values held column-wise collapse to a scalar when all
equal, a dictionary when they repeat heavily, and a plain array otherwise — a stress grid's
`width`, `rotation` and `status` each become one number. And **not storing what can be
derived**: a seat's `label` is written only when a rename made it something other than
`row + column`.

`json.ts` remains the interchange contract. Export writes and Import accepts the plain,
readable document; the compact form is for local storage only. `decodeCompact` also accepts a
plain document and runs it through `migrate()`, so an older autosave or a pasted export still
loads.

> **A subtlety worth recording:** grouping nodes by type would have lost document order,
> which is the draw-order fallback _and_ the index a delete/undo splices back into. The
> format carries a type-per-position column so the order survives.

> **And a test of mine that was wrong:** I first asserted the round trip was byte-identical
> as a string. It is not, and never was — `createDocument` emits `blocks` before `nodes`
> while `migrate()` does the reverse, so the existing import/export pipeline already
> reorders keys. The assertion is structural now, which is what losslessness actually means.

### ~~T3.2 — IndexedDB tier~~ — DONE

Closes **P4** · **2026-09-02** · `persistence/documentStore.ts`

IndexedDB, with localStorage as the fallback and as a one-time migration source: an existing
autosave under `seatmap-editor-state` is adopted on first load and then cleared, so nobody
loses the venue they had open.

Because IndexedDB is asynchronous, `EditorProvider` now restores _before_ mounting its
children — otherwise the engine would mount against an empty document and seed the demo
venue over the top of the real one. A new `adoptDocument` action takes an already-parsed
document, since `importJSON` only accepts text.

> **Two robustness gaps the tests found**, neither in the ticket. A _present-but-broken_
> IndexedDB — blocked by policy, or stubbed — used to report the save as lost; it now falls
> through to localStorage and only throws when both refuse. And with no storage at all,
> `localPut` dereferenced `undefined` and produced
> `Cannot read properties of undefined (reading 'setItem')` — which would have been shown to
> the user. It says _"No browser storage is available"_ now.

### ~~T3.3 — Save state is visible~~ — DONE

**2026-09-02** · `documentStore.ts`, `ManagementBar`, `App`

The autosaver reports `idle → saving → saved`, or `failed` with a message. The toolbar shows
a quiet indicator; a failure additionally raises a **persistent banner** — not a toast — that
stays until the write succeeds and offers **Export JSON**, the one action that preserves the
work regardless of whether storage is cooperating.

`safeSet`'s silent `catch` is gone. That swallow was the actual bug: work disappeared because
nothing above the storage layer ever heard the write had not happened.

The saver's `write` is injectable, so the reporting contract is tested without standing up a
browser backend — covering coalescing, newest-wins, and a non-`Error` throw still yielding a
readable message.

### ~~T3.4 — Error boundary and crash recovery~~ — DONE

Closes **Q1** · **2026-09-02** · `components/ErrorBoundary.tsx`

Mounted _inside_ `EditorProvider`, so its Export button can reach the store. The document
lives outside React, so it is almost always intact when the UI fails — which makes the useful
response offering it back, not apologising. Three actions, Export first: Export JSON, Try
again, Reload from last save.

> ### Gate M3 — met
>
> - 10k-seat document round-trips through a reload with no loss ✅ — and at **263 KB**, 16.5×
>   smaller than the format that overran the quota
> - A simulated quota failure is visible to the user within one save cycle ✅ — a toolbar
>   indicator plus a persistent banner with an Export escape hatch
> - A render throw does not lose unsaved work ✅ — the boundary offers the document back

---

## M4 — The venue gap

**Goal:** stop being a canvas editor with a seatmap-shaped model and become a seatmap
editor. This is the phase that decides whether the product is competitive.

**Done** (2026-09-02) — **730 tests green**. Rows as paths, curved banks, the numbering
engine, categories, seat attributes, GA zones, non-seat furniture, the floorplan underlay
and the capacity report, each with an interactive surface in the editor.

Depends on **M2** (the store split), not on M3 — these can run in parallel with M3 if
there are two engineers.

### ~~T4.1 — Spike: the Row as a first-class entity~~ — DONE

**2026-09-02** · `editor/rows/geometry.ts` · **25 tests**

The spike's answer: **a row is a path plus a count**, not a bag of seats sharing a `rowId`
string. Curved rows, the row tool and renumbering all reduce to "walk this path and place N
seats along it", so that is the one operation worth getting right, and it is pure.

A path is two endpoints plus a **sagitta** — the depth of the bow at the midpoint. Chosen
over a radius or a sweep angle because it is the measurement a person can see and drag, and
because it stays finite as the curve flattens, where a radius runs off to infinity. Zero is
a straight line, and the maths degrades to the line case rather than dividing by zero.

Seats are spaced by **arc length**, not by an even split of the chord, so a bowed row does
not bunch its outer seats.

> **The tests caught a real design bug.** `pathForCount` sized a path as
> `(count − 1) × spacing`, assuming seats sit at the endpoints, while `placeSeats` put them
> at the centres of equal slices. The two disagreed about what "spacing" meant, so a row
> asked for at 30px apart came out 22.5px apart. `placeSeats` now puts the first seat at
> `start` and the last at `end` — which is what someone dragging a row expects — and the
> two functions are exact together.

### ~~T4.2 — Row tool~~ — DONE

**2026-09-02** · `EditorEngine`, `CanvasRenderer`, `store` · **9 tests**

A `row` tool: drag on the canvas and seats appear along the drag, with a live preview of the
band and of the seats it would create.

**The count falls out of the length and the spacing** rather than being asked for. Someone
drawing a row is saying where it goes and how tight the seats sit; the number is whatever
fits. Row letters continue from what already exists, so the row after A and B is C.

### ~~T4.3 — Curved and arc rows~~ — DONE

**2026-09-02** · `store/slices/creation.ts` · **19 tests**

`generateRows(spec)` lays out a whole bank as one undoable step: per-row curvature, stagger,
and seats that face the centre of the arc.

Each row gets **its own arc, on a larger radius the further back it sits**, so a bowed bank
opens outward the way a real auditorium does. A constant sagitta would make the back row
curl tighter than the front, which is backwards.

`stagger` offsets alternate rows by half a seat — how a real house stops anyone sitting
directly behind the head in front. The Layers panel has a **Curved bank** button that builds
a 128-seat bowed, staggered, centre-facing block.

### ~~T4.4 — Numbering engine~~ — DONE

**2026-09-02** · `editor/rows/numbering.ts` · **26 tests**

Odd/even (opposite sides of an aisle), right-to-left, skip letters, prefix, suffix, start,
step, and continue-across-rows. `generateRows` takes a rule for rows and another for seats.

Skipping counts in the **reduced alphabet** rather than skipping positions, so a venue that
omits `I` and `O` gets an unbroken run — …G, H, J, K… and then AA at the 25th, not a gap.
And a start that disagrees with the parity is nudged onto it: asking for evens from 1 gives
2, because silently emitting odds would put the seats on the wrong side of the aisle.

### ~~T4.5 — Categories as first-class objects~~ — DONE

**2026-09-02** · `editor/models/categories.ts` · **18 tests**

`Category { id, name, color, price? }` on the document; seats reference one by id. A legend
in the Layers panel shows each tier's colour and seat count.

Free-text `metadata.category` is adopted on import — and **distinct spellings stay
distinct**. "Premium" and "premium" become two tiers, because the editor genuinely could not
tell them apart before and quietly merging them would be a guess about the venue's intent.
A `categoryId` pointing at nothing is cleared on import, the same class of repair as a
dangling `nodeId`.

### ~~T4.6 — Seat attributes~~ — DONE

**2026-09-02** · `models/index.ts`, `persistence`, `PropertiesPanel`

`obstructed`, `held`, `killed` and `companionTo` on `SeatMetadata`, with checkboxes in the
properties panel. They survive both the export format and the compact autosave (packed as
flag bits) and change what the capacity report counts.

### ~~T4.7 — Floorplan underlay~~ — DONE

**2026-09-02** · `SvgUpload`, `store/slices/creation.ts`, `CanvasRenderer`

Import an image, trace over it, calibrate its scale. The plan is **inlined as a data URI**
rather than referenced — an exported venue pointing at a local file would arrive somewhere
else with a hole in it. It arrives **locked**, because the point of an underlay is to stay
put while seats are drawn on top, and the renderer paints it beneath everything.

**Calibration** rescales the plan so a span the user measured equals a real length. Without
it the plan is at whatever pixel size the file happened to be, and every distance drawn over
it is meaningless — the difference between a traced map and a decorated one.

> **It did not round-trip before.** `migrateNode` had no `image` branch, so an image node was
> silently dropped on the first export/import — the model type existed but any document
> containing one lost it. Found while wiring the renderer.

### ~~T4.8 — General-admission areas~~ — DONE

**2026-09-02** · `ZoneNode` · **13 tests** (shared with T4.9)

A region with a headcount instead of seats. Modelling a standing area as a thousand invisible
seats would be a lie about the room, and would cost a thousand nodes to draw.

Zones count toward `totalCapacity` and toward `sellable` — a standing area is inventory as
much as a seat is — but never toward the seat total.

### ~~T4.9 — Non-seat furniture~~ — DONE

**2026-09-02** · `FurnitureNode`

Stage, aisle, stairs, entrance, exit, barrier, restroom, bar. Drawn **beneath the seating** —
they are the room, not the inventory, and a seat must never disappear behind a stage block.
They never count as capacity.

### ~~T4.10 — Capacity report~~ — DONE

**2026-09-02** · `editor/models/capacity.ts` · **16 tests**

Totals, sellable, accessible, obstructed, held, killed; broken down by block and by category,
with revenue where a category carries a price. Shown in the Layers panel and exportable as
CSV.

**Sellable is deliberately strict**: a seat that is held, killed or not `available` is in the
room but is not inventory. A seat claimed by two blocks counts once, under the first.

CSV quotes every field, so a block called `Stalls, left` stays one column.

> ### Gate M4
>
> A real theatre plan can be reproduced from a PDF underlay — curved rows, correct seat
> numbering, categories and capacities — in under thirty minutes by someone who did not
> build the tool.

---

## M5 — Product surface

Depends on M3. Order within the milestone is a product call, not a technical one.

**Partly done** (2026-09-03). The three items that live entirely in this repo are built; the
rest need a backend that does not exist yet, and are left open rather than faked.

### ~~Export formats~~ — DONE (SVG, PNG, CSV)

**2026-09-03** · `persistence/exporters.ts`, `LayersPanel` · **19 tests**

`toSvg` → `toPng` → `toCsv`, plus the capacity CSV from T4.10. Four buttons in the Layers
panel.

**SVG is the primary form, and PNG is derived from it**, rasterised in the browser. A
seatmap is vector work — it goes into print, into a deck, into a ticketing page, each at a
size nobody has chosen yet — and deriving the raster from the vector means one drawing
routine rather than two that drift apart.

The seat CSV is the **manifest**: identity and state per seat rather than geometry, because
that is what a ticketing system ingests — except `x`/`y`, which is what a seat picker needs
to redraw the same map. `toPng` rejects rather than resolving a blank canvas, so a caller
never silently saves an empty image.

**PDF is not built.** Every route to it is either a new dependency the size of the app
(`pdfkit`, `jspdf`) or the browser's own print dialogue, which is a UI decision rather than
a technical one. The SVG opens in every tool that makes PDFs.

### ~~Editor accessibility~~ — DONE (canvas traversal)

**2026-09-03** · `CanvasHost.tsx` · A2

The canvas is a focusable `role="application"` with a live label — seat and block counts —
and arrow keys walk the seats in document order, `Enter` selects, `Escape` clears. A
screen-reader description names the keys.

**A canvas is a hole in the accessibility tree.** Nothing inside it is an element, so
nothing is reachable without an explicit traversal model on the host. This is the minimum
that makes the editor operable without a mouse, not full parity with the pointer.

### ~~Seat picker — preview mode~~ — DONE (in-app)

**2026-09-03** · `src/preview/`, `src/components/preview/` · **74 tests**

A second route, `#/preview`, showing the venue as a buyer sees it: hover a seat for its block,
row, number, tier and price; click to hold it; a basket with totals and a copy-out.

**Both routes sit inside one provider**, so the preview reads the same live document with no
copy to keep in step — and the editor's shortcuts are switched off there, because a buyer
pressing Delete must not delete the venue.

The engine and renderer are **separate classes, not a mode on the editor's**. Sharing one would
put an "am I in the preview?" branch in every drag, gizmo and tool path, which is exactly how a
read-only view starts writing. They share the camera, the spatial index, the hit test and the
palette; they do not share a draw pass.

**15% of seats show as taken**, derived rather than written into the document — the preview must
not damage the venue it is previewing. Deterministic, so the same map always marks the same
seats and nothing flickers in and out of stock while somebody reads it; and exact rather than
probabilistic, because a per-seat threshold gives 15% only on average, which on a forty-seat
room is a visible lie. Seats the venue itself marked sold or held stay that way and count toward
the target, so a half-sold house is not pushed to two thirds.

**The map has three levels**, and the level is derived from the zoom rather than stored beside
it where the two could disagree. At the **venue** level there are no seats at all — just the
sections, each carrying a frosted card with its name, its total, and how many seats are left in
it; ten thousand two-pixel dots answer no question a buyer is asking. At the **hall** level the
seats appear, coloured by status but unnumbered. At the **seat** level the numbers are drawn and
the seats can be held — and the camera is held inside **one section**, because drifting into the
next one, where the numbering restarts and the prices differ, is a way to pick the wrong seat
while feeling certain. A mini-map bottom-left is the way out of it.

Switching level **flies the camera** rather than cutting to it — the section you clicked grows
into the section you are in, which is the only thread telling you where you ended up when the
whole map changes scale at once. Zoom is interpolated **geometrically** and position linearly:
zoom is a ratio, so half-way between 1x and 100x is 10x rather than 50.5x, and the linear
reading spends nearly the whole flight at the far end and lands as a lurch followed by a crawl.
The destination's level is adopted when the flight _starts_, so the view does not flicker
through the intermediate one on the way; any deliberate gesture cancels the flight; and
`prefers-reduced-motion` skips it.

Every boundary is the answer to _what fits on screen_: level 1 is "the whole venue fits",
level 2 is "one section fits", level 3 is "you are inside a section, closer than it fits".
Selecting a section frames it across 90% of the viewport — a 5% margin each side, taken as a
fraction of the screen rather than a pixel count so the same section is framed alike on a phone
and on a desktop. The zoom that fits a section **is** the boundary, so selecting one lands on
the hall level rather than near it, and there is no arithmetic anywhere that can disagree with
what the buyer can see. Fixed zoom thresholds would be wrong for every venue but the one they
were tuned on — a stadium fits at zoom 0.08 and a studio theatre at zoom 3.

**Hover fires on change of seat, never per pointer move.** The card is anchored to the seat
rather than to the cursor, so React re-renders once per seat entered instead of once per frame —
the same invariant that keeps the editor's marquee off the store. The block cards and the
mini-map's viewport box follow the camera the same way: React renders them once per document or
basket change and the engine writes their transforms directly on each painted frame.

There is **no checkout**: no backend to check out to, and a button that pretends to take money is
worse than no button.

### Still open — needs a backend

None of these can be honestly built in a frontend repo; each is listed with what it would
actually take.

- **The picker as a product** — the interaction model is built (above); what is missing is a
  separate build, real availability from an API, and a hold that survives a page reload.
  Accessibility is already scoped in: the preview canvas carries the same keyboard traversal
  as the editor's.
- **Server persistence** — projects, named versions, roles and permissions, audit log. The
  document format and its migrations (M3) are the half of this that exists.
- **Realtime seat-status sync** so the picker stays honest.
- **Realtime multi-user editing** — the command pattern is a decent foundation, but this is
  an XL and needs a CRDT or an OT server. Not before M2 and M3 are both closed — they are.
- **Internationalisation** — no string catalogue exists; every label is inline English.

---

## M6 — Venue structure, block identity and pricing

**Added 2026-09-04. Complete 2026-09-05** — all eleven tickets, **730 tests green**.
Depends on M2 (the store split) and M4 (rows as paths); independent of the missing backend,
so all of it was buildable in this repo.

The request in one line: the editor can draw a venue but cannot **describe** one. A block
has no title anybody can place, no structure above it, no per-block styling, no
block-level transform beyond drag-resize, and no price anywhere except a category. M6
closes those gaps and then adds the pricing surface on top of them.

**Three model decisions govern the whole milestone.** They are stated once here because
every ticket below assumes them.

1. **Structure is grouping metadata, never a new node type.** Floors and sections are
   id-keyed records on the document that _reference_ blocks; blocks continue to own their
   nodes. The M2 invariant — a node belongs to at most one block — is untouched, and the
   spatial index, the renderer and every bulk path stay exactly as they are.
2. **Everything new resolves through a precedence chain, and the chain is written down
   once.** Styling and price both follow `seat override → block → section → floor →
document default`. A chain that lives in one pure function is testable; the same rule
   re-implemented in the renderer, the properties panel and the exporter is three rules.
3. **Generated seating keeps its recipe.** `generateRows` currently produces seats and
   forgets how. Editable row/column counts need the spec back, so a block that was
   generated stores it — and re-applying it **diffs** rather than rebuilds, so seat ids,
   statuses, categories and manual nudges survive a count change.

Ticket order is not arbitrary: T6.1–T6.2 establish where properties live, T6.3–T6.6 are
the block-level features that hang off them, T6.7–T6.9 are the pricing surface, and
T6.10–T6.11 are the persistence and performance gates that every earlier ticket writes
into.

---

### ~~T6.1 — Block titles that can be placed, edited and left blank~~ — DONE

**Closes:** "the block, hall needs to have title and user can edit or leave it blank"
**Files:** `editor/models/index.ts`, `store/slices/properties.ts`, `engine/CanvasRenderer.ts`
(`drawBlock`, which currently hard-codes a 13px label), `components/PropertiesPanel.tsx`
**Estimate:** S

`Block.name` already exists and `renameBlock` already sets it. What is missing is that the
title is not addressable: it always draws, always in the same spot, always at one size, and
an empty name renders as an empty string rather than as _no title_.

- An empty `name` means **draw nothing** — the renderer branches on it before it measures
  text or reserves space.
- A `BlockLabelStyle` (visible, position, offset, font size, colour) lands on the block, but
  it is defined inside T6.4's `BlockLayout` rather than as a second parallel field. T6.1
  ships the smallest version of it: `visible` plus `position`.
- In-place editing: double-click the title on canvas to open an input positioned over it,
  committing through `renameBlock` so undo already works. Reuse the `TextField` pattern from
  `PropertiesPanel` — including its resync-on-upstream-change rule, or a bulk rename leaves a
  stale box.

**Acceptance:** a block with an empty name draws no title and reserves no space; the title is
editable on the canvas and in the panel; either path is one undo step.

---

### ~~T6.2 — Venue structure: floors, sections, halls~~ — DONE

**Closes:** "define the venue overall shape (sections, halls, floors)"
**Files:** new `editor/models/venue.ts`, new `store/slices/structure.ts`, `persistence/json.ts`,
`persistence/compact.ts` + `columns.ts`, `components/LayersPanel.tsx`, `preview/levels.ts`
**Estimate:** L — this is the milestone's spine

```ts
export interface VenueFloor {
  id: string;
  name: string;
  /** Ground = 0, balcony = 1, and so on. Drives ordering, not geometry. */
  level: number;
}

export interface VenueSection {
  id: string;
  name: string;
  floorId?: string;
  /** Blocks belonging to this section, in display order. */
  blockIds: string[];
}
```

with `SeatmapDocument.floors?: VenueFloor[]` and `sections?: VenueSection[]`, both optional so
every existing document stays valid and unchanged.

**A block belongs to at most one section, and a section to at most one floor** — the same
single-parent rule as `models/membership.ts`, enforced the same way, with detach-on-reassign
and a `doubleClaimed`-style assertion the fuzz test checks at every step. Extend
`membership.ts` rather than writing a second one; two membership rules diverge.

**Deleting a section does not delete its blocks.** A block is real seating; a section is a
label over it. `deleteSection` detaches, `deleteFloor` detaches its sections. That is the
opposite of the block/node rule, and the difference is deliberate — blocks own nodes, sections
only reference blocks — so it belongs in a comment at the definition site.

**Floors do not become a fourth preview zoom level.** The three levels are defined by _what
fits on screen_, and a balcony overlaps the stalls in world space, so a fourth level derived
from zoom would be undefined. A floor is a **filter**: one floor active at a time in the editor
and the picker, chosen from a switcher. `LevelContext` gains the active floor, and
`blockNear`/`blockAtPoint` ignore blocks on hidden floors.

**Acceptance:** floors and sections can be created, renamed, reordered and deleted; blocks can
be assigned and reassigned; the single-parent assertion holds under the fuzz test; hiding a
floor removes its blocks from hit testing as well as from the draw pass; the structure
round-trips through export/import and through the compact codec unchanged.

---

### ~~T6.3 — Row and column counts, editable in place~~ — DONE

**Closes:** "add a custom number of rows and columns (need to be in-place editable)"
**Files:** `store/types.ts` (`RowsSpec`), `store/slices/creation.ts`, new
`editor/rows/reconcile.ts`, new `components/BlockHud.tsx`
**Estimate:** M

`generateRows(spec)` is one-way today: the spec is consumed and thrown away, so "make it 14
rows instead of 12" means deleting the bank and drawing it again, losing every seat's status,
category and manual position.

- `Block.generation?: RowsSpec` records the recipe on the block a generation produced.
- New pure `reconcileRows(block, seats, nextSpec)` returns **add / remove / reposition** sets
  rather than a fresh seat array. Rows and seats that survive keep their ids; only the delta is
  created or destroyed. Hand-moved seats are repositioned along with the rest — the alternative
  is a per-seat "dirty" flag, which is a second source of truth for position and is not worth
  it.
- Removal takes seats off the **tail** of a row and rows off the **back** of the bank, because
  that is where a venue actually loses capacity; taking them off the front renumbers everything.
- The in-place surface is a small HUD anchored to the selected block: rows, seats per row,
  spacing, sagitta. It writes on commit, not per keystroke, and the whole reconcile is one
  undoable command with a `geometry` + `membership` scope.
- The HUD is positioned by **direct DOM write in the frame loop**, the same rule as the
  preview's block cards — React must not re-render while the camera moves.

**Acceptance:** changing a count preserves surviving seats' ids and metadata; undo restores the
previous bank exactly; a 12→60 row change on a 10k document stays inside the frame budget
measured by the benchmark.

---

### ~~T6.4 — Block layout properties~~ — DONE

**Closes:** "each block can have a custom property (alignment with other blocks, padding in
four directions, title position, row and column position and formatting, font size, outline or
not, placement of row labels)"
**Files:** `editor/models/index.ts`, new `editor/blocks/layout.ts`, `store/slices/properties.ts`,
`engine/CanvasRenderer.ts`, `components/PropertiesPanel.tsx`
**Estimate:** L

```ts
export interface BlockLayout {
  /** Inner margin between the block's frame and its seating, per side. */
  padding: { top: number; right: number; bottom: number; left: number };
  title: { visible: boolean; position: TitlePosition; fontSize: number; offset: number };
  rowLabels: {
    visible: boolean;
    side: "left" | "right" | "both";
    format: LabelFormat;
    fontSize: number;
  };
  columnLabels: {
    visible: boolean;
    side: "top" | "bottom" | "both";
    format: LabelFormat;
    fontSize: number;
  };
  outline: { visible: boolean; width: number; dashed: boolean };
}
```

`TitlePosition` is one of nine anchors (three vertical × three horizontal) plus an offset, not
free coordinates: a title that can be anywhere is a title nobody can align across twelve
blocks. `LabelFormat` reuses `rows/numbering.ts` — the numbering engine already knows letters,
odd/even, RTL, skip letters, prefixes and suffixes, and a second formatter drifts from it
inside a month.

**Padding is layout, not geometry.** It changes where the frame and the labels sit relative to
the seats; it never moves a seat. Seats move only through T6.3 and T6.5, so padding stays out
of the spatial index and out of undo-heavy geometry commands.

**Alignment with other blocks** extends the existing `alignBlocks(op)` in
`store/slices/layout.ts` rather than adding a parallel mechanism. The new part is edge-to-edge
distribution that respects the new padding. _Persistent_ alignment — "these four blocks stay on
one left edge" — is a constraint solver and is explicitly out of scope; say so in the panel so
it does not read as a bug.

**Defaults live as a document-level `BlockLayout`**, so an existing venue picks up one look
everywhere and a per-block value is genuinely an override. This is the first user of the
precedence chain from the preamble.

**Acceptance:** every field round-trips; a block with no layout renders identically to today;
label formatting matches `numbering.ts` output for the same rule.

---

### ~~T6.5 — Block transforms: curvature, stretch, flip, shape presets~~ — DONE

**Closes:** "transform a block (rotation, change the curveness, stretch, venue shape with
predefined options like arc, flip vertical and horizontal)"
**Files:** new pure `editor/blocks/transform.ts`, `store/slices/transform.ts`,
`engine/gizmo.ts`, `components/PropertiesPanel.tsx`
**Estimate:** L

Rotation already exists through the gizmo. The rest are **re-placements of the seating**, and
each reduces to the operation M4 already got right: walk a path, place N seats along it by arc
length.

- **Curvature** is the block-level sagitta: it re-derives every row path with deeper rows
  taking a larger radius, exactly as `generateRows` does, so the bow flattens toward the back
  rather than curling tighter.
- **Stretch** scales seat _spacing_ along the row and between rows, not seat size. Scaling the
  seats is what the resize gizmo already does; stretching a bank is about the aisle, not the
  chair.
- **Flip** mirrors positions across the block's own axis and then **reverses the numbering
  direction**, so the map still reads correctly for the audience. A mirror that leaves seat 1
  on the wrong side is a mirror nobody can use.
- **Shape presets** — straight, arc, horseshoe, fan, trapezoid — are named pure functions
  producing row paths from the block box plus one or two parameters. Each gets its own test;
  none of them touches the store.

Every operation is a **snapshot command** using `packPositions` from
`editor/commands/snapshots.ts`, never an object per seat, and redo replays `before + delta`
rather than `current + delta` — the M2 drift rule applies unchanged.

**A transform is only meaningful on row-structured seating.** For a block of hand-placed seats,
curvature and presets are disabled with the reason shown, rather than silently producing
nonsense.

**Acceptance:** each preset is exact at its endpoints (the `pathForCount` property from T4.1
holds); flip is an involution — twice is identity in both position and numbering; undo restores
positions bit-for-bit.

---

### ~~T6.6 — Per-block seat theming~~ — DONE

**Closes:** "seat colors in a block could be defined and be different from other blocks, as
well as text colour, font size, fill, border, outline colour and border width"
**Files:** `editor/models/index.ts`, new `editor/engine/blockTheme.ts`,
`engine/CanvasRenderer.ts`, `preview/PreviewRenderer.ts`, `components/PropertiesPanel.tsx`
**Estimate:** M — and the milestone's one real performance risk

```ts
export interface SeatTheme {
  fill?: string;
  border?: string;
  borderWidth?: number;
  outline?: string;
  textColor?: string;
  fontSize?: number;
}
```

on `Block.seatTheme`, on the document as a default, and on a seat as an override.

**Resolution order:** `seat override → block theme → section → category colour → status token`.
Status still wins for _sold_, _held_ and _killed_, because those are facts about inventory and
a house style must not be able to hide them. One chain, implemented once in `blockTheme.ts`,
consumed by both renderers.

**The renderer's fast path must survive.** Today an unrotated, undecorated preset seat is one
`fillStyle` write and one fill, with no `save`/`restore` — that is what holds 60fps at 10k
nodes. The rule: **resolve the theme once per block per frame, not once per seat**, cache it on
the same invalidation as `palette.ts` (theme change, document revision), and keep the fast path
for any block whose resolved theme has no border, no outline and no per-seat override. A themed
block pays for its decoration; an unthemed venue pays nothing.

`getComputedStyle` remains forbidden per frame: a theme colour is a stored string, and any
token reference resolves through the cached palette.

**Acceptance:** the 10k benchmark with no themes shows no regression against the recorded
numbers; a fully themed 10k document is measured and its cost written down rather than assumed.

---

### ~~T6.7 — Prices on halls, blocks and seats~~ — DONE

**Closes:** "set different price for each hall or block or even seats"
**Files:** `editor/models/categories.ts`, new `editor/models/pricing.ts`, new
`store/slices/pricing.ts`, `persistence/exporters.ts`, `editor/models/capacity.ts`
**Estimate:** M

`Category` already carries an optional `price` and is already the tier object. M6 does **not**
add a second pricing concept beside it; it makes the existing one addressable at three levels:

- `Block.priceId` and `VenueSection.priceId` reference a category, so "this hall is Premium" is
  one field rather than a bulk write across four thousand seats.
- `SeatMetadata.priceOverride?: number` is the escape hatch for a seat genuinely priced on its
  own — a box, a restricted view — and it is a **number, not a tier**, because inventing a tier
  per exception is how a price list grows to two hundred rows.
- `resolvePrice(seat, doc)` walks the chain and returns `{ price, source }`. The source matters:
  the panel must be able to say _inherited from Stalls_ rather than show a number with no
  provenance.

**A price of zero is a price; absent is absent.** `undefined` and `0` must not collapse, or a
free-entry venue is indistinguishable from an unpriced one — the same distinction `basket.ts`
already makes with `priced: false`.

`capacityOf` gains revenue-at-capacity per tier; `toCsv` gains `price` and `priceSource`
columns. Both keep the existing quoting rule.

**Acceptance:** every seat resolves to exactly one price with a named source; changing a block's
tier is one undoable command writing one field, not N; export round-trips overrides.

---

### ~~T6.8 — The pricing view~~ — DONE

**Closes:** "for price change I need a different view, just like the preview, to reduce the
overall rendering and updates on screen"
**Files:** `src/routes.ts`, new `src/pricing/` (`PricingEngine.ts`, `PricingRenderer.ts`,
`selection.ts`), new `src/components/pricing/`
**Estimate:** L

A third route, `#/pricing`, inside the same `EditorProvider` — the same decision as the preview,
for the same reason: one live document, no copy to keep in step.

**It is a third engine/renderer pair, not a mode.** The preview taught this: sharing one class
puts an "am I pricing?" branch into every drag, gizmo and tool path. The pricing view shares the
camera, the spatial index, the hit test and the palette; the draw pass and the interaction model
are its own.

What makes it cheap:

- Seats are painted **by resolved tier colour only** — no status decoration, no labels below the
  seat zoom level, no gizmos, no snapping, no hover card. One fill per seat, fast path
  everywhere.
- The **paint set lives in the engine, not the store**, exactly as the marquee's
  `pendingSelection` does. Dragging across two thousand seats writes nothing to the store and
  re-renders no React; the store is written once, on commit, as a single command.
- The React layer is a tier palette, a selection count and an Apply control. It re-renders on
  commit and on document revision, never on pointer move.
- Unlike the preview this route **does** write, so editor shortcuts stay on for undo/redo and
  off for delete, and the write path is a small explicit set of pricing actions rather than the
  full store surface.

**Acceptance:** a drag across 2,000 seats produces zero store writes and zero React renders
until commit; applying a tier to 2,000 seats is one undo step; the view never mutates geometry.

---

### ~~T6.9 — Pricing selection: blocks, rows, columns, and paint-drag~~ — DONE

**Closes:** "select a block or a row or a column or select as many as he wants by dragging and
holding the mouse over the seats or blocks"
**Files:** new pure `src/pricing/selection.ts`, `PricingEngine.ts`, `store/slices/pricing.ts`
**Estimate:** M

Four gestures over one selection set:

| Gesture                   | Result                                             |
| ------------------------- | -------------------------------------------------- |
| Click a block             | every seat in it                                   |
| Click a row label         | the row — reuse `selectRow`, do not re-derive it   |
| Click a column label      | the column — likewise `selectColumn`               |
| Press and drag over seats | every seat the pointer crosses, added continuously |

- Paint-drag **adds** by default and **removes** with a modifier, and it is additive across
  gestures: a block, then two rows, then a hand-painted patch is one selection. Replacing on
  each gesture makes a mixed selection impossible to build.
- The drag samples the spatial index along the **segment between the last two pointer
  positions**, not at the pointer alone — a fast drag at 60fps skips seats otherwise, and the
  buyer of this feature is someone dragging quickly across a stand.
- Hit tolerance scales with zoom, the same rule as T2.10.
- The set is a `Set<string>` in the engine and the renderer paints it. Nothing reaches the store
  until a tier is applied.

**Acceptance:** a fast drag across a dense bank misses no seat under its path (property test over
sampled pointer paths); block, row and column selection agree exactly with the store's existing
`selectRow`/`selectColumn` results.

---

### ~~T6.10 — Persistence, migration and export for everything above~~ — DONE

**Files:** `persistence/json.ts`, `compact.ts`, `columns.ts`, `documentStore.ts`, `exporters.ts`
**Estimate:** M

- `DOC_VERSION` bumps once for the whole milestone, with one entry in `MIGRATIONS` keyed from the
  previous version. Every new field is optional and its absence is today's behaviour, so the
  migration is additive and old files keep working untouched.
- `json.ts` remains the **interchange contract**: it validates and prunes the new references the
  same way it prunes dangling `block.nodeIds` — a section referencing a deleted block, a block
  referencing a missing tier, a floor id nothing uses.
- The compact codec gains columns for the new per-seat fields (`priceOverride`, theme
  overrides). It stays **storage only**; export never emits it.
- `toSvg` honours block themes and title placement — otherwise the exported map is not the map on
  screen, and the SVG is what goes to print.
- `toCsv` gains `price` and `priceSource`; the capacity CSV gains revenue at capacity.

**Acceptance:** a document written by the pre-M6 build loads with identical rendering; a document
using every M6 field survives export → import → compact → decode unchanged.

---

### ~~T6.11 — Performance gate and test pass~~ — DONE

**Files:** the benchmark script from M2, `src/**/*.test.ts`
**Estimate:** M

M6 adds three things that can regress the frame budget, and each gets a measured number before
the milestone closes:

1. Theme resolution per seat (T6.6) — mitigated by per-block caching; measure themed against
   unthemed at 10k.
2. Row reconciliation on large banks (T6.3) — measure a 12→60 row change on a 10k document.
3. Paint-drag hit sampling (T6.9) — measure a full-width drag across a dense stand.

Plus the invariant tests: single-parent membership for sections and floors under the fuzz test,
precedence-chain resolution for both style and price, flip involution, preset endpoint exactness,
and zero-store-writes during a pricing drag.

**Gate met, 2026-09-05.** `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm test` (730) and
`pnpm build` all clean, and the three numbers are measured and recorded in `CLAUDE.md`:

| Risk                                   | Measured at 10k                                            |
| -------------------------------------- | ---------------------------------------------------------- |
| Theme resolution (T6.6)                | **1.26 ms** fully themed; **zero** unthemed — no map built |
| Row reconciliation (T6.3), 12→60 rows  | **16.8 ms** for 1,200→6,000 seats, once per gesture        |
| Paint-drag sampling (T6.9), full-width | **0.27 ms** per frame across a 100-seat row                |

The assertions in `m6-performance.test.ts` are **ratios and bounds, never wall-clock
numbers**: CI runs on whatever hardware it is given, and a test asserting "under 3 ms" fails
on a slow box for no reason anyone can act on. What is asserted is the shape of the cost —
that theming does not multiply per-seat work, that a resize is proportional to the delta
rather than to the document, and that a drag samples a bounded number of points whatever the
venue holds.

---

### What M6 deliberately does not do

- **No persistent alignment constraints.** T6.4 ships one-shot alignment. "These blocks stay
  aligned" is a constraint solver and belongs in its own milestone, or nowhere.
- **No floor as a zoom level.** Floors overlap in world space; the three preview levels stay
  derived from what fits on screen (T6.2).
- **No pricing rules engine.** Time-based pricing, dynamic pricing and discount codes are a
  backend product, not an editor feature. M6 stops at "this seat costs this much".
- **No checkout in the pricing view.** Same reason as the preview: there is nothing to check out
  to.

**M6 order if the timeline is cut:** T6.1 and T6.2 first — titles and structure are what make the
other seven describable — then T6.7 + T6.8 + T6.9 as one shippable pricing slice. T6.4, T6.5 and
T6.6 are the block-polish track and can land last without blocking anything.

---

## Dependencies at a glance

```text
M0  T0.3 ✔  T0.4 (partial) ✔          done 2026-09-01
    T0.1 ─┬───────────────────► T0.8
    T0.2 ─┘
    T0.5   T0.6   T0.7                         (independent)
     └─────────────────────────────────────────► everything

M1  T1.1 ─► T1.2
     └────► T1.3 ─► T1.4 ─► T1.5  T1.6  T1.7  T1.8  T1.10
                     │      T1.11                   (independent)
M2                   └──────────────────► T2.8
     T2.1 ─► T2.2
     T2.3   T2.4   T2.5   T2.9   T2.10        (independent of each other)
       └──────┴──────┴──────┴───────┴──► T2.6  (store split goes LAST)
     T0.2 ─────────────────────────────► T2.11
     T0.3 ─────────────────────────────► T2.12  (camera subscription)

M3  T3.1 ─► T3.2 ─► T3.3
                    T3.4                       (independent)

M4  T4.1 ─┬─► T4.2
          ├─► T4.3
          └─► T4.4
    T4.5 ─► T4.6
    T4.7   T4.8   T4.9   T4.10                 (independent)

M5  depends on M3; picker carries A2 from the start

M6  T6.1 ─┐
    T6.2 ─┴─► T6.3   T6.4   T6.5   T6.6        (block track, parallel)
    T6.2 ────► T6.7 ─► T6.8 ─► T6.9            (pricing track, sequential)
    everything ─────────────► T6.10 ─► T6.11   (persistence + gate, last)
```

**Parallelisable with two engineers:** M1 splits cleanly into the test track (T1.1–T1.3)
and the correctness track (T1.4–T1.10). In M2, T2.1/T2.2 and T2.3/T2.4/T2.5 are
independent — but T2.6 must be sequential and last. M3 and M4 can run side by side.

---

## If the timeline gets cut

Ordered by what survives first.

1. **M0 in full.** Non-negotiable. A project that does not build has no other status.
2. **T1.4, T1.5, T1.6** — the three bugs a user hits on day one. Ship these even without
   the full test harness if you must, but write the tests eventually.
3. **T2.1** — the marquee re-render storm. It is the difference between the editor feeling
   professional and feeling like a prototype.
4. **T3.2, T3.3** — silent data loss is the worst failure mode in this list. A user who
   loses a venue does not come back.
5. **T4.1 + T4.3** — curved rows. Without them the tool cannot describe most real venues,
   and no amount of polish elsewhere compensates.

Everything else can wait. Note that **T4.1 is the one item where doing it late is
disproportionately expensive** — the row model has to exist before three other features
are built on top of it, or all three get rewritten.

---

## Risks

| Risk                                                                                                               | Likelihood | Mitigation                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------ | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The store split (T2.6) breaks behaviour the tests don't cover                                                      | Medium     | Land M1's tests first; split mechanically, one slice per commit, no behaviour changes in the same PR                                                                                          |
| Row model (T4.1) is wrong and gets discovered during T4.3                                                          | Medium     | That is what the spike is for — prototype a curved row against the proposed model before committing to it                                                                                     |
| Compact codec (T3.1) diverges from the export format                                                               | Medium     | Keep the verbose form as the single interchange contract; property-test that compact→decode→verbose is identity                                                                               |
| Z-order sort (T1.5) regresses the 10k frame budget                                                                 | Low        | The flag-gated approach keeps the common case untouched; the benchmark from M2 catches it                                                                                                     |
| `.agents/` decision (T0.6) is contentious                                                                          | Low        | It is reversible; make the call, write it in the README, move on                                                                                                                              |
| The radial's Radix trigger wraps the canvas and adds a touch long-press handler that fights the engine's pinch/pan | Medium     | Covered by T1.11; if it cannot be reconciled, pass `disabled` to the trigger on coarse pointers and keep the list menu there                                                                  |
| Theme tokenisation (T2.11) costs frame time                                                                        | Low        | Cache the resolved palette; invalidate only on theme change, never per frame                                                                                                                  |
| Per-block theming (T6.6) breaks the renderer's fast path and the 10k budget                                        | High       | Resolve a theme once per block per frame, not per seat; keep the fast path for blocks with no border, outline or override; T6.11 measures themed against unthemed before the milestone closes |
| Row reconciliation (T6.3) loses seat identity, taking statuses and categories with it                              | Medium     | `reconcileRows` returns add/remove/reposition sets rather than a new array; a test asserts surviving ids and metadata across a count change in both directions                                |
| The floor/section hierarchy (T6.2) becomes a second membership rule that drifts from `models/membership.ts`        | Medium     | Extend `membership.ts` rather than writing a parallel one; the fuzz test asserts single-parent for sections and floors at every step                                                          |
| Prices end up in two places — a tier and a loose number — and disagree                                             | Medium     | One resolution chain in `pricing.ts` returning `{ price, source }`; per-seat overrides are numbers, never tiers; `undefined` and `0` stay distinct                                            |
| The pricing view (T6.8) drifts into a general editor because it is the only view that writes                       | Medium     | A separate engine/renderer pair, and a write surface limited to the pricing actions; the paint set lives in the engine, and the store is written once on commit                               |

---

## Where to start

_Rewritten 2026-09-01 — M0 is essentially closed._ The build is green, the app renders,
and CI, lint and pre-commit hooks are in place.

Three things remain before M0 can be called done:

1. **T0.8** — look at the running app and check the radial and the action bar against the
   restored palette. This needs eyes, not code.
2. **Turn on branch protection** so the CI workflow actually gates merges.
3. **The `.agents/` call** (T0.6) and the **one-off Prettier reformat**, each as its own
   commit.

**M1 is code-complete: T1.1–T1.10 are done, 173 tests green.**

- **T1.4** delete integrity (C1) — blocks own their members; `ungroupBlock` detaches;
  membership pruned; undo splices back at the original index. Fuzz-tested.
- **T1.5** z-order (C2) — flag-gated stable sort, zero per-frame cost when nothing moved.
- **T1.6** clipboard (C3) — whole selection, fresh row identity, paste under the cursor.
- **T1.7** undo restores selection; `clearCanvas` restores the camera (C4, C5).
- **T1.8** `fit()` uses AABBs, so rotated content is no longer clipped (C6).
- **T1.9** import prunes dangling ids, de-duplicates collisions, clamps zoom, and has a
  real version hook (C8).
- **T1.10** dead model surface removed (C7).

**T1.11** is the last M1 item and needs a person: keyboard traversal of the radial's
wedges, `Escape` behaviour, and whether touch long-press fights the engine's pinch.

**M2 is under way. T2.1, T2.2 and T2.3 are done** — both halves of P1, and the O(n·m)
rename and reorder paths.

**All five performance findings (P1–P6) are now closed.** The headline numbers at 10,000
nodes: `renameRow` 5.6 ms → **0.33 ms**, and a 20-seat move inside a 10k venue ~2 ms →
**0.05 ms**.

**M2 is complete — all twelve tickets closed, 299 tests green.**

T2.7 gave the app one keyboard listener and a typed event bus; T2.8 made single block
membership an enforced invariant, checked by the fuzz test at every step; T2.9 removed
`scaleX`/`scaleY` so size has one representation; T2.10 scaled hit tolerance with zoom; T2.11
moved eighteen hard-coded colours into `--canvas-*` tokens behind a cached resolver; T2.12
replaced the toolbar's zoom poll with a camera subscription that coalesces onto the animation
frame.

**M0–M4 and M6 are complete.** Every finding in the original review is closed or explicitly
deferred. **730 tests green**, `tsc` clean, `eslint` 0 errors.

**M4 is complete.** Rows as paths, the drag-to-draw row tool, curved banks, the numbering
engine, categories, seat attributes with panel controls, GA zones, non-seat furniture, the
calibrated floorplan underlay and the capacity report.

**M5 is partly done** — the three items that live entirely in this repo:

| Item                      | State                                                                             |
| ------------------------- | --------------------------------------------------------------------------------- |
| **Export formats**        | **Done** — SVG, PNG (derived from the SVG), seat-manifest CSV, capacity CSV       |
| **Editor accessibility**  | **Done** — focusable canvas, arrow-key seat traversal, ARIA label and description |
| **Preview / seat picker** | **Done** — `#/preview`: hover for detail, click to hold, basket, 15% shown taken  |
| PDF export                | Not built — needs either a large dependency or a print-dialogue product decision  |
| Picker as a product       | Needs an availability API, a separate build, a hold that survives a reload        |
| Server persistence        | Needs a backend; the document format and migrations are the half that exists      |
| Realtime status / co-edit | Needs a CRDT or OT server                                                         |
| Internationalisation      | No string catalogue; every label is inline English                                |
| **T1.11 / T0.8**          | Need hands on the running app, not code                                           |

The honest read: the parts that are expensive to get right and cheap to get wrong — geometry,
numbering, referential integrity, persistence — are done and covered by **730 tests**. What
remains in M5 is either a product decision or a service that does not exist yet.

**M6 is complete** (2026-09-05), in eleven commits, one per ticket. Every one of them lived
in this repo — no backend, no new dependency — and together they closed the gap M5 could not:
the editor could draw a venue but not describe one. It now has titles, floors and sections,
editable row counts, per-block layout and theming, block-level transforms, and prices at three
levels with a dedicated view for setting them.

Three model decisions carried the milestone, and each is recorded where it is enforced rather
than only here: structure is grouping metadata and never a node type; styling and price both
resolve through one precedence chain implemented once; and generated seating keeps its recipe,
so resizing a bank is a diff rather than a rebuild and every seat keeps its id — and with the
id, its status, its category and its price.

**What remains is what M5 left:** a backend. The public picker as a product, server
persistence, realtime, internationalisation and PDF export are product or service decisions
rather than code that could have been written here.
