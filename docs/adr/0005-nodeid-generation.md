# ADR 0005: Deterministic NODEID Generation

- Date: 2026-02-13
- Status: Accepted

## Context
Node creation must be deterministic and collision-free for canonical save consistency.

## Decision
MVP uses `nNNNN` identifiers.
Generation policy: scan current document IDs matching `n\d{4}`, take max numeric suffix, assign next value.
Example: existing `n0001`, `n0003` => next `n0004`.

## Consequences
Pros:
- deterministic and easy to validate
- independent of UI timing or random generators

Cons:
- non-matching custom IDs are ignored for sequence progression
