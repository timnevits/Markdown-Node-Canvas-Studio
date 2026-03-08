import type { MncNode } from "../domain/types";

function normalizeBody(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function normalizeBodyWithLineBreaks(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[^\S\n]+/g, " ").trim())
    .join("\n")
    .trim();
}

export function buildNodeBodyPreview(node: MncNode, preserveLineBreaks = false): string | null {
  const body = preserveLineBreaks ? normalizeBodyWithLineBreaks(node.body) : normalizeBody(node.body);
  if (!body) return null;
  return body;
}
