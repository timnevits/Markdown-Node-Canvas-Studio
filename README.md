# MNC Studio

Minimal, high-performance desktop editor for the Markdown Node Canvas (`.mnc.md`) format.

## Status

Early MVP (macOS local development).

## Goals

- Fast and smooth with hundreds of nodes
- Deterministic `.mnc.md` load/save behavior
- Clean, minimal canvas UI
- Strong automated test coverage for domain logic and UI

## Tech Stack

- **Desktop shell:** Tauri (Rust)
- **UI:** React + TypeScript
- **Canvas rendering:** PixiJS
- **State:** Zustand (or equivalent)
- **Testing:** Rust tests, Vitest, Playwright

## Platform

- Primary: macOS (Apple Silicon + Intel)
- Future: cross-platform builds via Tauri (Windows/Linux)

## Prerequisites (macOS)

- Xcode + Command Line Tools
- Homebrew
- Node.js LTS
- pnpm
- Rust (`rustup`)
- git

## Development Principles

- Test-first or test-alongside implementation
- Deterministic behavior over convenience
- Small, reversible iterations
- Performance is a feature

## Testing Requirements

Every feature must include:
1. Domain/backend tests (parse/validate/serialize semantics)
2. Frontend/unit tests (state and component behavior)
3. E2E coverage for user-visible behavior

No untested feature is considered done.

## Planned MVP Scope

- Open/save `.mnc.md`
- Render nodes/edges on canvas
- Create/select/move nodes with mouse
- Edit node markdown in pane/window
- Inspector for node/style properties
- Stable undo/redo

## Performance Target (MVP)

- Interactive editing remains smooth at 300+ nodes on a typical modern computer
- No major frame drops during pan/zoom/drag

## Repository Structure (initial)

- `src/` frontend app
- `src/canvas/` Pixi rendering layer
- `src/state/` app/domain state
- `src/features/` UI feature modules
- `src-tauri/` Rust/Tauri backend
- `tests/` frontend/unit/e2e tests
- `docs/adr/` architecture decision records

## License

MIT
