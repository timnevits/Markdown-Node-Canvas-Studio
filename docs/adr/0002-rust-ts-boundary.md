# ADR 0002: Rust vs TypeScript Boundary

- Date: 2026-02-13
- Status: Accepted

## Context
Parsing, graph derivation, and canonical save require deterministic implementation and strong correctness testing.

## Decision
Implement normative MNC semantics in Rust (`mnc_core`) and expose command APIs through Tauri.
TypeScript layer handles interaction/view state and delegates parse/open/save/canonicalization to Rust as the source of truth.

Current boundary commands:
- `parse_mnc`: strict parse + graph derivation + canonical text from file content.
- `canonicalize_projection_mnc`: canonicalization from projected UI document state (title/version/nodes/edges).
- `open_mnc_file` / `save_mnc_file`: local file system dialog + I/O.

Runtime policy:
- Local development and app runtime are Tauri-first (`npm run dev` / `npm run tauri:dev`).
- No browser-only fallback path is part of the supported runtime contract.

## Consequences
Pros:
- correctness-critical logic in strongly typed core
- fixture/property testing in Rust without UI coupling
- one authoritative backend contract for deterministic behavior

Cons:
- dual-language integration and serialization overhead
