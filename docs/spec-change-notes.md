# Spec Change Notes

This file tracks implementation changes that should be reflected in the formal MNC spec in a later update.

## Pending Spec Updates

1. Canvas-level background color
- Status: implemented in app state/UI.
- Need in spec: define a canonical document-level field/property for canvas background color and canonical save behavior.

2. Node title multiline editing
- Status: implemented in UI editing flow.
- Need in spec: clarify whether node titles may contain hard line breaks and how canonical save should represent them.

3. Title/body whitespace normalization
- Status: implemented in UI editing flow.
- Need in spec: clarify whether leading/trailing whitespace should be normalized on edit/save for title and body fields.

4. Magnetic behavior moved from node property to tag style property
- Status: implemented in app behavior + inspector UI.
- Need in spec: define `magnetic` as a tag/style property (not node-local), precedence resolution with multiple tags, and that legacy node-level `magnet` is tolerated on read but dropped from canonical save.

5. Style property key names normalized
- Status: implemented in app style model and inspector.
- Need in spec: use canonical property keys `titleFont`, `titleFontSize`, `textFont`, `textSize`, and `titleJustification`.

6. Shape removed; corner roundness introduced
- Status: implemented in renderer + tag inspector.
- Need in spec: remove `shape` and define `cornerRadius` behavior, including content insets so title/body/tag chips/ellipsis never overlap borders.

7. Null style values for non-default tags
- Status: implemented in tag inspector UX and state writes.
- Need in spec: clarify that non-`#default` tag properties are nullable/unset, inherit from precedence/default, and can be explicitly cleared to null.

8. Tag rename interaction semantics
- Status: implemented in tag inspector UX.
- Need in spec: tag rename should apply on blur/commit without explicit apply action, with leading `#` preserved and non-deletable.

9. `#default` magnetic guardrail
- Status: implemented in UI/state.
- Need in spec: `#default` cannot be magnetic; only non-default tags may set `magnetic=true`.

10. Inheritance UI semantics
- Status: implemented in inspector UX.
- Need in spec: inherited/unset style controls should indicate generic `inherit` (without binding to a specific source value), because cascade source depends on node tag order.

11. Tri-state style semantics for toggles
- Status: implemented for `shadow` and `magnetic`.
- Need in spec: define `inherit | on | off` behavior for toggle-like style properties and canonical serialized values.

12. Edge selection lifecycle
- Status: implemented in canvas interactions.
- Need in spec: define edge selection semantics and deletion behavior via keyboard (`Delete`/`Backspace`) in editable mode.

13. Directional edge rendering
- Status: implemented in canvas renderer.
- Need in spec: directional edges render with arrowheads at the ingress/target node border anchor.

14. Pointer-free edge creation gesture
- Status: implemented in canvas interactions.
- Need in spec: define per-node link handle affordance (appears on hover/selection near lower center border) and drag-to-target creation flow without modifier keys.

15. Initial viewport alignment after load/open
- Status: implemented in store load flow.
- Need in spec: on document open, viewport should align to top-left-most node/content rather than empty canvas origin.

16. Keyboard shortcut for inline title edit
- Status: implemented in canvas interactions.
- Need in spec: pressing `Enter` with exactly one selected node enters inline title editing for that node.

17. Edge hit testing and zoom-coupled stroke/arrow scaling
- Status: implemented in canvas renderer.
- Need in spec: edges expose a wider invisible hit target for reliable pointer selection; visible line and arrowhead widths scale with zoom.

18. Additive selection with platform modifier key
- Status: implemented in canvas interactions.
- Need in spec: `Cmd`/`Ctrl` click adds node(s) to selection and modifier-drag moves full selected set.

19. Link handle proximity and geometry
- Status: implemented in canvas interactions/renderer.
- Need in spec: link handle is a downward semicircle attached to the lower border, appears by cursor proximity to bottom-center region (including below node), independent of selection state.

20. Transparent style values for fill and border
- Status: implemented in tag inspector + renderer.
- Need in spec: support explicit transparent values (no fill / no border) distinct from inherit/unset.

21. Bezier ingress angle behavior at node borders
- Status: implemented in edge geometry.
- Need in spec: define endpoint tangent behavior: near side centers ingress/egress is near-perpendicular to border (about 90°), blending toward diagonal near corners (about 135° at corner) with smooth interpolation.

22. Document-level canvas preview visibility toggles
- Status: implemented in document inspector, renderer, and canonical save/load.
- Need in spec: define document-state booleans `hideTagPreview`, `hideTextPreview`, and `hideResizeCorner` with default `false` when absent; canonical form serializes enabled flags via document directive and omits disabled/default values.

## Template For Future Entries

Use this format for each new note:

```
N. <Short change title>
- Status: implemented/planned
- Need in spec: <normative requirement to add or modify>
```
