import { nextNodeId } from "./nodeId";
import { rewriteWikiLinks } from "./wikiLinks";
import type { MncDocument, MncEdge, MncNode, NodeId } from "./types";

export const GRAPH_CLIPBOARD_MIME = "application/x-mncanvas-graph";
const GRAPH_CLIPBOARD_VERSION = 1;
const DEFAULT_PASTE_OFFSET = 36;

export interface GraphClipboardPayload {
  kind: "mncanvas-graph";
  version: number;
  clipboardId: string;
  nodes: MncNode[];
  edges: MncEdge[];
}

export interface GraphPasteResult {
  doc: MncDocument;
  selectedIds: NodeId[];
}

let inMemoryGraphClipboard: GraphClipboardPayload | null = null;
let lastPastedClipboardId: string | null = null;
let lastPastedRepeatCount = 0;

export function buildGraphClipboardPayload(doc: MncDocument, selectedIds: NodeId[]): GraphClipboardPayload | null {
  const uniqueIds = [...new Set(selectedIds)];
  if (uniqueIds.length === 0) return null;
  const selectedSet = new Set(uniqueIds);
  const nodes = doc.nodes
    .filter((node) => selectedSet.has(node.id))
    .map((node) => ({
      ...node,
      tags: node.tags ? [...node.tags] : undefined
    }));
  if (nodes.length === 0) return null;
  const edges = doc.edges
    .filter((edge) => selectedSet.has(edge.source) && selectedSet.has(edge.target))
    .map((edge) => ({ ...edge }));
  return {
    kind: "mncanvas-graph",
    version: GRAPH_CLIPBOARD_VERSION,
    clipboardId: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    nodes,
    edges
  };
}

export function graphClipboardToMarkdown(payload: GraphClipboardPayload): string {
  return [...payload.nodes]
    .sort((left, right) => left.y - right.y || left.x - right.x || left.title.localeCompare(right.title))
    .map((node) => {
      const title = node.title.trim() || "Untitled";
      const body = node.body.replace(/\r\n?/g, "\n");
      return body.trim().length > 0 ? `# ${title}\n\n${body}` : `# ${title}`;
    })
    .join("\n\n");
}

export function stashGraphClipboardPayload(payload: GraphClipboardPayload | null): void {
  inMemoryGraphClipboard = payload
    ? {
        ...payload,
        nodes: payload.nodes.map((node) => ({ ...node, tags: node.tags ? [...node.tags] : undefined })),
        edges: payload.edges.map((edge) => ({ ...edge }))
      }
    : null;
  if (!payload) {
    lastPastedClipboardId = null;
    lastPastedRepeatCount = 0;
  }
}

export function getStashedGraphClipboardPayload(): GraphClipboardPayload | null {
  return inMemoryGraphClipboard
    ? {
        ...inMemoryGraphClipboard,
        nodes: inMemoryGraphClipboard.nodes.map((node) => ({ ...node, tags: node.tags ? [...node.tags] : undefined })),
        edges: inMemoryGraphClipboard.edges.map((edge) => ({ ...edge }))
      }
    : null;
}

export function parseGraphClipboardPayload(raw: string | null | undefined): GraphClipboardPayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as GraphClipboardPayload;
    if (
      parsed.kind !== "mncanvas-graph" ||
      parsed.version !== GRAPH_CLIPBOARD_VERSION ||
      !Array.isArray(parsed.nodes) ||
      !Array.isArray(parsed.edges)
    ) {
      return null;
    }
    return {
      ...parsed,
      nodes: parsed.nodes.map((node) => ({ ...node, tags: node.tags ? [...node.tags] : undefined })),
      edges: parsed.edges.map((edge) => ({ ...edge }))
    };
  } catch {
    return null;
  }
}

export function duplicateGraphClipboardPayload(doc: MncDocument, payload: GraphClipboardPayload): GraphPasteResult {
  const offsetMultiplier = payload.clipboardId === lastPastedClipboardId ? lastPastedRepeatCount + 1 : 1;
  lastPastedClipboardId = payload.clipboardId;
  lastPastedRepeatCount = offsetMultiplier;
  return duplicateGraphClipboardPayloadWithOffset(doc, payload, DEFAULT_PASTE_OFFSET * offsetMultiplier);
}

function duplicateGraphClipboardPayloadWithOffset(
  doc: MncDocument,
  payload: GraphClipboardPayload,
  offset: number
): GraphPasteResult {
  const nextDoc: MncDocument = {
    ...doc,
    nodes: doc.nodes.map((node) => ({ ...node, tags: node.tags ? [...node.tags] : undefined })),
    edges: doc.edges.map((edge) => ({ ...edge })),
    styles: doc.styles ? doc.styles.map((style) => ({ name: style.name, props: { ...style.props } })) : undefined,
    rules: doc.rules ? doc.rules.map((rule) => ({ ...rule })) : undefined,
    documentState: { ...(doc.documentState ?? {}) }
  };

  const usedTitles = new Set(nextDoc.nodes.map((node) => node.title.trim() || "Untitled"));
  const usedIds = new Set(nextDoc.nodes.map((node) => node.id));
  const sourceTitleCounts = new Map<string, number>();
  for (const node of payload.nodes) {
    const title = node.title.trim() || "Untitled";
    sourceTitleCounts.set(title, (sourceTitleCounts.get(title) ?? 0) + 1);
  }

  const oldIdToNewId = new Map<string, string>();
  const oldIdToNewTitle = new Map<string, string>();
  const uniqueSourceTitleToNewTitle = new Map<string, string>();
  const selectedIds: NodeId[] = [];

  for (const node of payload.nodes) {
    const originalTitle = node.title.trim() || "Untitled";
    const newId = nextAvailableNodeId(nextDoc, usedIds);
    const newTitle = uniqueCopyTitle(originalTitle, usedTitles);
    usedTitles.add(newTitle);
    usedIds.add(newId);
    oldIdToNewId.set(node.id, newId);
    oldIdToNewTitle.set(node.id, newTitle);
    if ((sourceTitleCounts.get(originalTitle) ?? 0) === 1) {
      uniqueSourceTitleToNewTitle.set(originalTitle, newTitle);
    }
    selectedIds.push(newId);
  }

  for (const node of payload.nodes) {
    const newId = oldIdToNewId.get(node.id);
    if (!newId) continue;
    const newTitle = oldIdToNewTitle.get(node.id) ?? `${node.title.trim() || "Untitled"} Copy`;
    const rewrittenBody = rewriteWikiLinks(node.body, ({ targetTitle, displayText, usedAlias }) => {
      const remappedTitle = uniqueSourceTitleToNewTitle.get(targetTitle);
      if (!remappedTitle) return null;
      return {
        targetTitle: remappedTitle,
        displayText: usedAlias ? displayText : targetTitle
      };
    });
    nextDoc.nodes.push({
      ...node,
      id: newId,
      title: newTitle,
      body: rewrittenBody,
      x: node.x + offset,
      y: node.y + offset,
      tags: node.tags ? [...node.tags] : undefined
    });
  }

  for (const edge of payload.edges) {
    const newSource = oldIdToNewId.get(edge.source);
    const newTarget = oldIdToNewId.get(edge.target);
    if (!newSource || !newTarget) continue;
    nextDoc.edges.push({
      ...edge,
      source: newSource,
      target: newTarget
    });
  }

  return {
    doc: nextDoc,
    selectedIds
  };
}

function uniqueCopyTitle(baseTitle: string, usedTitles: Set<string>): string {
  const normalizedBase = baseTitle.trim() || "Untitled";
  let candidate = `${normalizedBase} Copy`;
  if (!usedTitles.has(candidate)) return candidate;
  let index = 2;
  while (usedTitles.has(`${normalizedBase} Copy ${index}`)) {
    index += 1;
  }
  return `${normalizedBase} Copy ${index}`;
}

function nextAvailableNodeId(doc: MncDocument, usedIds: Set<string>): string {
  let candidate = nextNodeId(doc);
  while (usedIds.has(candidate)) {
    const nextNumeric = Number.parseInt(candidate.slice(1), 10) + 1;
    candidate = `n${String(nextNumeric).padStart(4, "0")}`;
  }
  return candidate;
}
