import type { MncDocument, MncEdge } from "./types";
import { buildTitleToNodeIds, extractWikiLinkTokens } from "./wikiLinks";

export interface BodyLinkReference {
  target: string;
}

export function bodyLinkEdgeId(source: string, target: string, type?: string): string {
  return `${source}|>|${target}|${type ?? ""}`;
}

export function extractBodyLinkReferences(
  body: string,
  titleToIds: Map<string, string[]> = new Map()
): BodyLinkReference[] {
  return extractWikiLinkTokens(body, titleToIds)
    .filter((token) => token.targetId)
    .map((token) => ({ target: token.targetId! }));
}

export function buildBodyLinkEdgeIdSet(doc: MncDocument): Set<string> {
  return new Set(buildBodyLinkEdges(doc).map((edge) => bodyLinkEdgeId(edge.source, edge.target, edge.type)));
}

export function buildBodyLinkEdges(doc: MncDocument): MncEdge[] {
  const titleToIds = buildTitleToNodeIds(doc.nodes);
  const edges: MncEdge[] = [];
  for (const node of doc.nodes) {
    for (const ref of extractBodyLinkReferences(node.body, titleToIds)) {
      edges.push({
        source: node.id,
        target: ref.target,
        directed: true,
        type: ref.type
      });
    }
  }
  return edges;
}
