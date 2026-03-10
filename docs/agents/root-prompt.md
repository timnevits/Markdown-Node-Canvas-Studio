You are implementing “Markdown Node Canvas Studio”: a local macOS desktop MVP editor for Markdown Node Canvas (MNC) v0.2 where the `.mncanvas` file is the single source of truth and the canvas UI is a deterministic projection of that file.

Repos:
- Spec + fixtures (read first): https://github.com/timnevits/MarkdownNodeCanvas
  - Read: spec/mnc-v0.2.md, spec/mnc-v0.2.ebnf, tests/fixtures/*
- App repo (you will modify): https://github.com/timnevits/Markdown-Node-Canvas-Studio

Stack / constraints:
- Tauri (Rust) + React + TypeScript + PixiJS
- Local macOS development first (Apple Silicon + Intel)
- Prioritize correctness + testability from day 1
- UI minimal, Scapple-like; do NOT do full visual design/UX flows yet

Non-negotiables:
1) Deterministic behavior for parsing, graph derivation, and save/load (canonical save).
2) Automated tests required for each feature; if it lacks tests, it is incomplete.
3) Smooth performance with 300+ nodes (pan/zoom/drag/select) with repeatable perf checks in CI.
4) Document major design decisions as ADRs in `docs/adr/`.

MNC v0.2 normative rules (do not guess; follow spec exactly):
- Structural directives count ONLY at column 0; leading spaces/tabs prevent directive recognition. Escaping uses leading backslash.
- Node blocks start with `== NODEID: Title (props)` at column 0; node body is raw Markdown until the next `== ` at column 0.
- Internal body links use wiki-link syntax `[[Target Node]]` or `[[Target Node|Display text]]`; link extraction MUST ignore fenced code blocks delimited by ``` or ~~~.
- Optional `- link:` lines can override edge metadata or create structural-only edges; merge rules are deterministic per spec.
- Canonical save must follow spec ordering (sections + nodes sorted, property ordering) while preserving node bodies byte-for-byte except newline normalization.

UI contract (deterministic; minimal but explicit):
Layout:
- 2-pane MVP: left canvas, right inspector/markdown panel (no docking system yet).

Canvas interactions:
- Pan: Space + drag (or middle mouse drag).
- Zoom: mouse wheel / trackpad pinch centered on cursor.
- Select:
  - Click selects one node.
  - Shift+click toggles.
  - Drag-lasso selects multiple.
  - ESC clears selection.
- Move:
  - Click+drag a node moves it.
  - If multiple selected, dragging any selected node moves the whole selection.
- Create node:
  - Double-click empty canvas creates a node centered at cursor.
  - Auto-generate a unique NODEID (deterministic policy: e.g., n0001, n0002… based on current document state).
  - After creation, focus title edit in inspector.
- Double-click on a node starts title edit (does NOT create a new node).

Link creation (MVP-safe, unambiguous gesture):
- Hold Option (or a dedicated “L” key) and drag from a node to another node to create an edge source -> target.
- Normal drag without modifier ALWAYS moves nodes.
- While linking, show a temporary line and highlight valid target node on hover.
- Drop on empty space cancels (creates nothing). ESC cancels.
- Default edge type only (e.g., empty or “default”); edge type editable later in inspector.

Editing scope (MVP):
- Inspector edits: title + body markdown (plain textarea OK).
- Node ID is read-only after creation in MVP.
- No rich text, no full UX flows, no advanced styling tools yet.

Persistence policy:
- Save ALWAYS writes canonical form.
- On validation failure: open read-only and show errors; do not silently “best-effort fix.”

What you must produce first (Milestone 1):
A) Repo scaffold:
- Tauri + React + TS + PixiJS wired up and running.
- Formatting + linting + typecheck.
- CI running: unit tests + e2e smoke + perf check (minimal).

B) Domain foundation (Rust):
- Create a standalone crate (e.g., `src-tauri/crates/mnc_core`) implementing:
  - parse -> AST/IR
  - derive_graph (nodes/edges/styles/metadata)
  - canonicalize/save
- Tests:
  - Fixture-driven golden/snapshot tests based on the spec repo’s tests/fixtures/*
  - Unit tests for edge cases (column-0 rules, escaping, code-fence ignore)
  - Property-based / fuzz tests for malformed props and malformed links (deterministic failure modes)

C) Frontend foundation (TypeScript):
- Single source of truth state model: nodes, edges, styles, selection, viewport, undo/redo.
- Pixi rendering layer:
  - pan/zoom
  - render node rectangles + labels
  - selection visuals
  - drag move
  - link-mode drag line and target highlight
  - viewport culling once node count is high (keep it simple but real)
- Right-side inspector panel shell:
  - shows selected node fields
  - title + body editing wired to state (no fancy editor yet)

D) E2E/UI tests (keep minimal at first):
- Playwright happy-path:
  - open app
  - double-click create 2 nodes
  - drag to reposition
  - Option-drag to create a link
  - edit title/body in inspector
  - save
  - reload
  - verify nodes + edge persist deterministically
- Regression/perf scene:
  - load a generated 300+ node document
  - basic scripted pan/zoom for N seconds
  - assert no crashes and a simple performance budget (define a pragmatic metric)

Architecture decisions required as ADRs in `docs/adr/`:
1) State model + undo/redo approach
2) Rust vs TS boundary and why
3) File I/O approach for `.mncanvas` (open/save, canonical save policy)
4) Pixi rendering approach (scene graph + culling/batching approach)
5) Deterministic NODEID generation policy

Operating contract:
- Work in small commits; each commit keeps tests green.
- Before adding a feature: define acceptance criteria + matching tests.
- Keep architecture simple and extensible; avoid premature complexity.
- Keep README up to date (dev, tests, e2e, CI).

Start by:
1) Implement Milestone 1A (scaffold + CI + tooling) in the smallest increments.
2) Add `mnc_core` with fixture-driven tests next.
3) Wire minimal open/parse/render pipeline for one file.
Provide a short plan, then begin implementing.

Lastly, be sure to create a sensible .gitignore file.
