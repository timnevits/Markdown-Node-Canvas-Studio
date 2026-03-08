# ADR 0001: State Model and Undo/Redo

- Date: 2026-02-13
- Status: Accepted

## Context
The app must keep `.mncanvas` as source of truth while supporting predictable canvas interactions and testable edits.

## Decision
Use a single client store containing:
- loaded document (`nodes`, `edges`, metadata)
- transient UI state (`selection`, `viewport`, `linkModeSource`)
- undo/redo history snapshots of document state
- validation state (`validationError`, `isReadOnly`) and file context (`currentFilePath`)

Undo/redo is snapshot-based in MVP for deterministic behavior and simpler testing.
If backend parse validation fails, store transitions to read-only mode and blocks mutating/save actions.

## Consequences
Pros:
- deterministic transitions and simple tests
- straightforward persistence integration

Cons:
- snapshot history is memory-heavy for large docs
- future optimization required (operation log or structural sharing)
