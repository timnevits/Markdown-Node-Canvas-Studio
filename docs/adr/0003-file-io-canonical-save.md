# ADR 0003: File I/O and Canonical Save

- Date: 2026-02-13
- Status: Accepted

## Context
`.mncanvas` is the only source of truth. Save behavior must be deterministic.

## Decision
- Open: parse file text strictly; on validation failure keep editor read-only and surface errors.
- Save: always serialize canonical format via Rust (`canonicalize_projection_mnc` + `save_mnc_file`).
- Node bodies are preserved byte-for-byte except newline normalization.
- In read-only mode, save is blocked in UI and store actions.
- Official Tauri E2E gate is native local smoke (`npm run test:tauri:e2e`) covering parse/open/save paths.

## Consequences
Pros:
- stable diffs and deterministic reloads
- eliminates accidental format drift
- no save-path behavior divergence between UI and backend

Cons:
- manual formatting at source may be reordered on save
