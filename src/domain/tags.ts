import type { MncNode } from "./types";

const TAG_RE = /#[A-Za-z0-9_-]+/g;

export function extractTagsFromText(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const matches = text.match(TAG_RE) ?? [];
  for (const tag of matches) {
    if (seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

export function effectiveNodeTags(node: MncNode): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tag of node.tags ?? []) {
    if (seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}
