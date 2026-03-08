# Markdown Node Canvas Studio

Local macOS desktop MVP editor for **Markdown Node Canvas (MNC) v0.3**.

The `.mncanvas` file is the single source of truth; canvas state is a deterministic projection.

## Runtime Mode

Runtime is **Tauri-first**:
- App commands for parse/canonical/open/save use Tauri Rust backend.
- Use `npm run dev` (Tauri) for local development.

## Repository Layout

- `src/`: React frontend
- `src/state/`: deterministic app state and undo/redo scaffold
- `src/domain/`: backend bridge + domain helpers
- `src-tauri/`: Tauri app + Rust workspace
- `src-tauri/crates/mnc_core/`: parser/graph/canonicalizer
- `tests/fixtures/`: copied MNC v0.3 fixtures
- `tests/unit/`: Vitest unit tests
- `tests/e2e/`: Playwright smoke tests
- `tests/perf/`: Playwright perf smoke test
- `docs/adr/`: architecture decisions

## Prerequisites (macOS)

- Node.js 20+
- npm 10+
- Rust stable (rustup)
- Xcode Command Line Tools

## Install

```bash
npm ci
cargo fetch --manifest-path src-tauri/crates/mnc_core/Cargo.toml
```

## Development (Tauri-only)

```bash
npm run dev
```

### Optional Markdown Body Editor (CodeMirror)

Body editors can be switched to CodeMirror markdown mode with:

```bash
VITE_MNC_USE_CM_BODY=1 npm run dev
```

CodeMirror is now default-on. To force legacy textarea behavior:

```bash
VITE_MNC_USE_CM_BODY=0 npm run dev
```


## Testing

```bash
npm run lint
npm run typecheck
npm run test
npm run test:e2e
npm run test:perf
cargo test --manifest-path src-tauri/crates/mnc_core/Cargo.toml
cargo check --manifest-path src-tauri/Cargo.toml
```

### Tauri Native Smoke (Local, non-WebDriver)

```bash
npm run test:tauri:e2e
```

What it validates:
- Rust integration roundtrip for parse/open/save file I/O helpers
- Tauri app binary boots in hidden smoke mode and exits cleanly

## Determinism Contract

- Canonical save always writes deterministic ordering.
- Node creation uses deterministic `n0001` sequence policy.
- Parse and graph derivation behavior is test-driven from fixtures.
- Validation failures force read-only mode; no silent best-effort repair.
