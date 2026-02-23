import type { MncDocument } from "./types";

const ID_PATTERN = /^n(\d{4})$/;

export function nextNodeId(doc: MncDocument): string {
  const max = doc.nodes
    .map((node) => node.id.match(ID_PATTERN))
    .filter((match): match is RegExpMatchArray => Boolean(match))
    .map((match) => Number.parseInt(match[1], 10))
    .reduce((current, value) => Math.max(current, value), 0);

  return `n${String(max + 1).padStart(4, "0")}`;
}
