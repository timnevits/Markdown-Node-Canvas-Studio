# ADR 0004: Pixi Rendering, Scene Graph, and Culling

- Date: 2026-02-13
- Status: Accepted

## Context
MVP requires smooth interaction with 300+ nodes.

## Decision
Use Pixi scene graph with:
- a world container transformed by viewport (pan/zoom)
- node primitives (`Graphics`, `Text`) for MVP
- simple viewport culling by world bounds to reduce draw/update pressure
- dedicated edge layer rendered behind node layer for stable visual stacking

## Consequences
Pros:
- direct control over interaction rendering
- incremental path to batching and pooling

Cons:
- custom interaction wiring effort vs DOM-based rendering
