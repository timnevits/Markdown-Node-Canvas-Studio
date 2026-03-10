# Markdown Node Canvas Studio Roadmap

This roadmap is a working product plan, not a frozen spec.

Current rule:
- the codebase is the source of truth
- this roadmap tracks priorities, goals, and intended sequencing
- `docs/spec-change-notes.md` may lag behind implementation details

## Product Direction

The near-term goal is to make the canvas reliable and fast for dense thinking work:
- writing and linking
- navigating large canvases
- understanding relationships
- preventing self-inflicted unreadability
- safely editing without losing structure

The current product already has strong foundations in:
- node editing
- tag-driven styling
- body/wiki links
- navigation history
- undo/redo
- internal graph copy/cut/paste

The next roadmap focuses on discoverability, safety, and graph control before visual polish.

## V1 Priorities

### Phase 1: Navigation and Graph Comprehension

#### 1. Search
Goal:
- quickly find nodes in large canvases

Expected scope:
- search inspector or equivalent search surface
- search by title, body, tags
- click result to select and center node
- keyboard-friendly navigation through results

Why first:
- highest day-to-day usability win
- reduces need for minimap before the graph is very large

#### 2. Links Pop-up
Goal:
- show all ingresses and egresses for a node in one place

Expected scope:
- explicit edges
- body/text/wiki links
- incoming and outgoing sections
- clickable items that navigate to the linked node

Why early:
- body links and explicit edges are now important enough to need inspection

#### 3. Edge Editing Basics
Goal:
- make edges fully editable without deleting and redrawing

Expected scope:
- reverse edge direction
- convert directed to undirected
- convert undirected to directed

Why early:
- core graph editing functionality
- should exist before richer edge styling

### Phase 2: Safety and Readability

#### 4. Readability and Validation Safety Rails
Goal:
- prevent users from making the canvas unreadable or inconsistent

Expected scope:
- ensure text remains at least slightly visible against node/canvas background
- ensure edges remain at least slightly visible
- define max tag length
- define allowed tag characters
- define case handling for tags

Recommended tag rule:
- tags should be case-insensitive for identity
- preserve user-entered casing for display if desired
- store or canonicalize in one normalized form

#### 5. Auto Color Modes
Goal:
- let the app intelligently preserve readability

Expected scope:
- `auto` text color based on node fill
- possibly `auto` edge color based on document background / edge theme

Why here:
- this is the cleanest long-term answer to many contrast problems

#### 6. Tag-Level Node Lock
Goal:
- prevent accidental movement/resizing of protected nodes

Expected scope:
- lock via tag style, not per-node property
- locked nodes cannot be dragged
- likely cannot be resized
- editing text may remain allowed
- linking to/from locked nodes should probably remain allowed

Open design question:
- whether locked nodes can still be selected normally

### Phase 3: Layout and Edge Expression

#### 7. Poster Mode
Goal:
- support a non-magnetic background-layer attachment mode

Current intent:
- similar to a back-layer magnetic feel
- not sticky in the same way
- does not attach to magnets

Why later:
- useful, but more specialized than search/inspection/safety

#### 8. Document-Wide Edge Styling
Goal:
- allow edge visuals to be tuned consistently across a document

Expected scope:
- document-level controls only for now
- no tag-level edge styles in V1
- possible settings: shadow, opacity, stroke emphasis, maybe curve strength later

Rationale:
- document-level keeps the system simpler and more coherent for V1

#### 9. Unresolved Link Management
Goal:
- make broken/missing wiki links visible and actionable

Expected scope:
- list or filter for unresolved links
- quick create target
- quick relink to existing node

Why this phase:
- becomes more important as body links grow

### Phase 4: Large-Canvas Ergonomics and Polish

#### 10. Mini-map or Split-Pane Navigation
Goal:
- make distant canvas regions easier to access

Current recommendation:
- do this after search proves insufficient

Why not earlier:
- search is the faster and more important win

#### 11. UI Beautification
Goal:
- make inspector and supporting UI more polished, more intuitive, and more Mac-like

Why later:
- polish is valuable, but current functionality still has higher leverage

## Additional Product Principles

### Tag System
- prefer tag-driven behavior over per-node configuration
- `#default` remains editable in the Tags inspector
- `#default` should not be assignable to nodes

### Clipboard and Interop
- internal clipboard should preserve graph structure
- external clipboard should remain plain text friendly
- text copy/export format should stay clean markdown-like

### Links
- internal node links use wiki links
- markdown links and wiki links should remain distinct
- unresolved links are useful placeholders, not hard errors

### History
- user-intent actions should map to single undo steps
- noisy gestures should stay grouped semantically

## Current Recommended Next Steps

1. Search
2. Links pop-up
3. Edge reverse / direction toggle

## Open Questions to Revisit

- exact search UI shape: inspector, floating palette, or both
- final semantics of tag case preservation vs canonical storage
- exact interaction rules for locked nodes
- whether poster mode should participate in other layout systems
- whether `auto` should be the default text color for new styles

