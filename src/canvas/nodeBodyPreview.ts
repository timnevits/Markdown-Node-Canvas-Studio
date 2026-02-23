import type { MncNode } from "../domain/types";

function normalizeBody(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function buildNodeBodyPreview(node: MncNode): string | null {
  const body = normalizeBody(node.body);
  if (!body) return null;
  return body;
}
