## Body Editor / Tear-Off Debug Checkpoint (2026-02-19)

### Confirmed from logs
- Anchored body editor resize is in a feedback loop:
  - `anchored.resize.observer` repeatedly shrinks width/height in fixed steps after open/resize.
  - `anchored.metrics.clamped` fires repeatedly with min-clamped values (`280x210`).
- Native tear-off lifecycle is churning:
  - Each tear-off logs `open`, then immediate `close`, then `open` again for same label.
  - This matches React StrictMode double-mount behavior in dev.
- Stale tear-off tracking causes follow-on behavior:
  - `hasTornOff: true` on later `T` clicks keeps opening native windows.
  - This explains "pre-torn-off" behavior after close.

### User-reported current problems to fix next
1. Still sometimes need 2 clicks on `T` to open body editor.
2. Anchored body editor still shrinks/snap-backs after resize.
3. Tear-off opens but drag-to-tearoff does not feel like single continuous operation.
4. Torn-off window sometimes shows odd/empty content state.

### Planned fixes (next session)
1. Replace anchored resize implementation:
   - Remove `ResizeObserver`-driven size updates for anchored popover.
   - Remove CSS `resize: both` on anchored popover.
   - Add explicit bottom-right resize handle with deterministic drag math.
   - Commit size from drag state, not observer.
2. Remove resize-related viewport feedback loop:
   - Remove/limit auto-pan effect that tries to keep anchored editor in-frame while resizing.
   - Avoid impossible-fit loops when editor width exceeds canvas pane.
3. Make `T` deterministic on first input:
   - Open/toggle body editor on handle `mousedown` path.
   - Suppress duplicate `click` action after handled `mousedown`.
4. Stabilize native tear-off lifecycle:
   - Disable StrictMode for tear-off windows (keep for main app if desired).
   - In tear-off window, register listener first, then request initial state.
   - Remove interval polling; rely on initial request + main-window state pushes.
   - Emit closed event only on actual unload/close path, not transient remount cleanup.
5. Tear-off UX polish:
   - Ensure initial native window position is spawned at drag pointer (single gesture feel).
   - Validate body/title payload arrives immediately on open.

### Key files to patch first
- `src/canvas/CanvasView.tsx`
- `src/styles/app.css`
- `src/app/TearOffBodyWindow.tsx`
- `src/main.tsx`
- `src/domain/tauriBridge.ts`
- `src-tauri/src/lib.rs` (optional for initial tear-off spawn position args)

