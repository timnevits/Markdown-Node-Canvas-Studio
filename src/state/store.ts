import { create } from "zustand";
import { NEW_NODE_MIN_HEIGHT, NEW_NODE_MIN_WIDTH } from "../canvas/titleLayout";
import { DEFAULT_TAG_NAME, DEFAULT_TAG_STYLE_PROPS } from "../domain/defaultStyle";
import { nextNodeId } from "../domain/nodeId";
import { sampleDoc } from "../domain/sampleDoc";
import {
  chooseSaveMncFileWithBackend,
  canonicalizeWithBackend,
  openMncFileWithBackend,
  parseWithBackend,
  saveMncFileWithBackend
} from "../domain/tauriBridge";
import type { MncDocument, NodeId, Viewport } from "../domain/types";

interface HistoryState {
  past: MncDocument[];
  future: MncDocument[];
}

interface NodePositionUpdate {
  id: NodeId;
  x: number;
  y: number;
}

interface NodeSizeUpdate {
  id: NodeId;
  width: number;
  height: number;
}

interface AppState {
  doc: MncDocument;
  documentBackground: string;
  selectedIds: NodeId[];
  selectedEdgeId: string | null;
  viewport: Viewport;
  history: HistoryState;
  linkModeSource: NodeId | null;
  validationError: string | null;
  isReadOnly: boolean;
  currentFilePath: string | null;
  updateNodePosition: (id: NodeId, x: number, y: number) => void;
  updateNodePositions: (updates: NodePositionUpdate[]) => void;
  updateNodeSize: (update: NodeSizeUpdate) => void;
  selectSingle: (id: NodeId) => void;
  toggleSelected: (id: NodeId) => void;
  setSelection: (ids: NodeId[]) => void;
  clearSelection: () => void;
  selectEdge: (edgeId: string) => void;
  clearEdgeSelection: () => void;
  deleteSelectedNodes: () => void;
  deleteSelectedEdge: () => void;
  setViewport: (viewport: Partial<Viewport>) => void;
  createNode: (x: number, y: number) => NodeId;
  setDocumentTitle: (title: string) => void;
  setDocumentBackground: (color: string) => void;
  setDocumentViewSetting: (
    key:
      | "hideTagPreview"
      | "hideTextPreview"
      | "hideResizeCorner"
      | "styleTagPreviews"
      | "showMultipleEmoji"
      | "showLineBreaksInTextPreview",
    value: boolean
  ) => void;
  addTagToNode: (id: NodeId, tag: string) => void;
  removeTagFromNode: (id: NodeId, tag: string) => void;
  moveTagOnNode: (id: NodeId, fromIndex: number, toIndex: number) => void;
  moveTagsOnNode: (id: NodeId, fromIndices: number[], toIndex: number) => void;
  setNodeTags: (id: NodeId, tags: string[]) => void;
  setNodeTitle: (id: NodeId, title: string) => void;
  setNodeTitleWithLayout: (id: NodeId, title: string, width: number, height: number) => void;
  setNodeBody: (id: NodeId, body: string) => void;
  addTagStyle: (tag?: string) => string;
  removeTagStyle: (tag: string) => void;
  renameTagStyle: (fromTag: string, toTag: string) => void;
  setStyleProp: (tag: string, key: string, value: string) => void;
  setStyleMagnet: (tag: string, enabled: boolean) => void;
  undo: () => void;
  redo: () => void;
  beginLinkMode: (id: NodeId) => void;
  endLinkMode: () => void;
  commitLink: (targetId: NodeId) => void;
  loadFromText: (text: string, sourcePath?: string | null) => Promise<void>;
  openFromBackend: () => Promise<boolean>;
  saveToBackend: () => Promise<boolean>;
  saveAsToBackend: () => Promise<boolean>;
  exportCanonical: () => Promise<string>;
}

function cloneDoc(doc: MncDocument): MncDocument {
  return {
    ...doc,
    nodes: doc.nodes.map((node) => ({ ...node })),
    edges: doc.edges.map((edge) => ({ ...edge })),
    styles: (doc.styles ?? []).map((style) => ({ name: style.name, props: { ...style.props } })),
    rules: (doc.rules ?? []).map((rule) => ({ ...rule })),
    documentState: { ...(doc.documentState ?? {}) }
  };
}

function withDefaultStyle(doc: MncDocument): MncDocument {
  const next = cloneDoc(doc);
  next.styles = next.styles ?? [];
  const existing = next.styles.find((style) => style.name === DEFAULT_TAG_NAME);
  if (!existing) {
    next.styles.unshift({ name: DEFAULT_TAG_NAME, props: { ...DEFAULT_TAG_STYLE_PROPS } });
    return next;
  }
  existing.props = { ...DEFAULT_TAG_STYLE_PROPS, ...existing.props };
  existing.props.magnetic = "false";
  return next;
}

function pushHistory(state: AppState): HistoryState {
  return {
    past: [...state.history.past, cloneDoc(state.doc)],
    future: []
  };
}

function moveNodeIdsToFront(doc: MncDocument, ids: NodeId[]): MncDocument {
  if (ids.length === 0) return doc;
  const selectedSet = new Set(ids);
  const keep = doc.nodes.filter((node) => !selectedSet.has(node.id));
  const front = doc.nodes.filter((node) => selectedSet.has(node.id));
  return {
    ...doc,
    nodes: [...keep, ...front]
  };
}

export const useAppStore = create<AppState>((set, get) => ({
  doc: sampleDoc,
  documentBackground: "#f3f5f8",
  selectedIds: [],
  selectedEdgeId: null,
  viewport: { x: 0, y: 0, scale: 1 },
  history: { past: [], future: [] },
  linkModeSource: null,
  validationError: null,
  isReadOnly: false,
  currentFilePath: null,

  updateNodePosition: (id, x, y) => {
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = cloneDoc(state.doc);
      const node = nextDoc.nodes.find((entry) => entry.id === id);
      if (!node) return state;
      node.x = x;
      node.y = y;
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  updateNodePositions: (updates) => {
    set((state) => {
      if (state.isReadOnly || updates.length === 0) return state;
      const nextDoc = cloneDoc(state.doc);
      let changed = false;
      for (const update of updates) {
        const node = nextDoc.nodes.find((entry) => entry.id === update.id);
        if (!node) continue;
        if (node.x !== update.x || node.y !== update.y) {
          node.x = update.x;
          node.y = update.y;
          changed = true;
        }
      }
      if (!changed) return state;
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  updateNodeSize: (update) => {
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = cloneDoc(state.doc);
      const node = nextDoc.nodes.find((entry) => entry.id === update.id);
      if (!node) return state;
      if (node.width === update.width && node.height === update.height) return state;
      node.width = update.width;
      node.height = update.height;
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  selectSingle: (id) =>
    set((state) => ({
      selectedIds: [id],
      selectedEdgeId: null,
      doc: moveNodeIdsToFront(state.doc, [id])
    })),

  toggleSelected: (id) => {
    set((state) => {
      if (state.selectedIds.includes(id)) {
        return { selectedIds: state.selectedIds.filter((value) => value !== id), selectedEdgeId: null };
      }
      const nextSelected = [...state.selectedIds, id];
      return {
        selectedIds: nextSelected,
        selectedEdgeId: null,
        doc: moveNodeIdsToFront(state.doc, [id])
      };
    });
  },

  setSelection: (ids) => {
    set((state) => {
      const unique = [...new Set(ids)];
      return {
        selectedIds: unique,
        selectedEdgeId: null,
        doc: moveNodeIdsToFront(state.doc, unique)
      };
    });
  },

  clearSelection: () => set({ selectedIds: [], selectedEdgeId: null }),

  selectEdge: (edgeId) =>
    set({
      selectedEdgeId: edgeId,
      selectedIds: []
    }),

  clearEdgeSelection: () => set({ selectedEdgeId: null }),

  deleteSelectedNodes: () => {
    set((state) => {
      if (state.isReadOnly || state.selectedIds.length === 0) return state;
      const selected = new Set(state.selectedIds);
      const nextDoc = cloneDoc(state.doc);
      const nextNodes = nextDoc.nodes.filter((node) => !selected.has(node.id));
      if (nextNodes.length === nextDoc.nodes.length) return state;
      nextDoc.nodes = nextNodes;
      nextDoc.edges = nextDoc.edges.filter((edge) => !selected.has(edge.source) && !selected.has(edge.target));
      return { doc: nextDoc, selectedIds: [], selectedEdgeId: null, history: pushHistory(state) };
    });
  },

  deleteSelectedEdge: () => {
    set((state) => {
      if (state.isReadOnly || !state.selectedEdgeId) return state;
      const nextDoc = cloneDoc(state.doc);
      const nextEdges = nextDoc.edges.filter((edge) => edgeId(edge) !== state.selectedEdgeId);
      if (nextEdges.length === nextDoc.edges.length) return state;
      nextDoc.edges = nextEdges;
      return { doc: nextDoc, selectedEdgeId: null, history: pushHistory(state) };
    });
  },

  setViewport: (viewport) => {
    set((state) => ({ viewport: { ...state.viewport, ...viewport } }));
  },

  createNode: (x, y) => {
    if (get().isReadOnly) {
      return "";
    }
    const id = nextNodeId(get().doc);
    set((state) => {
      const nextDoc = cloneDoc(state.doc);
      nextDoc.nodes.push({
        id,
        title: "Untitled",
        body: "",
        x,
        y,
        width: NEW_NODE_MIN_WIDTH,
        height: NEW_NODE_MIN_HEIGHT,
        magnet: false
      });
      return {
        doc: nextDoc,
        selectedIds: [id],
        selectedEdgeId: null,
        history: pushHistory(state)
      };
    });
    return id;
  },

  setDocumentTitle: (title) => {
    set((state) => {
      if (state.isReadOnly || state.doc.title === title) return state;
      const nextDoc = cloneDoc(state.doc);
      nextDoc.title = title;
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  setDocumentBackground: (color) => {
    set(() => ({ documentBackground: color }));
  },

  setDocumentViewSetting: (key, value) => {
    set((state) => {
      if (state.isReadOnly) return state;
      const current = Boolean(state.doc.documentState?.[key]);
      if (current === value) return state;
      const nextDoc = cloneDoc(state.doc);
      nextDoc.documentState = {
        ...(nextDoc.documentState ?? {}),
        [key]: value
      };
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  addTagToNode: (id, tag) => {
    const cleanTag = tag.trim().replace(/^([^#])/, "#$1");
    if (!cleanTag || cleanTag === "#" || cleanTag === DEFAULT_TAG_NAME) return;
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = cloneDoc(state.doc);
      const node = nextDoc.nodes.find((entry) => entry.id === id);
      if (!node) return state;
      node.tags = node.tags ?? [];
      if (!node.tags.includes(cleanTag)) {
        node.tags.push(cleanTag);
      }
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  removeTagFromNode: (id, tag) => {
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = cloneDoc(state.doc);
      const node = nextDoc.nodes.find((entry) => entry.id === id);
      if (!node) return state;
      const current = node.tags ?? [];
      const next = current.filter((entry) => entry !== tag);
      if (next.length === current.length) return state;
      node.tags = next;
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  moveTagOnNode: (id, fromIndex, toIndex) => {
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = cloneDoc(state.doc);
      const node = nextDoc.nodes.find((entry) => entry.id === id);
      if (!node || !node.tags) return state;
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= node.tags.length ||
        toIndex >= node.tags.length ||
        fromIndex === toIndex
      ) {
        return state;
      }
      const nextTags = [...node.tags];
      const [moved] = nextTags.splice(fromIndex, 1);
      nextTags.splice(toIndex, 0, moved);
      node.tags = nextTags;
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  moveTagsOnNode: (id, fromIndices, toIndex) => {
    set((state) => {
      if (state.isReadOnly || fromIndices.length === 0) return state;
      const nextDoc = cloneDoc(state.doc);
      const node = nextDoc.nodes.find((entry) => entry.id === id);
      if (!node || !node.tags || node.tags.length < 2) return state;

      const normalizedFrom = [...new Set(fromIndices)]
        .filter((index) => index >= 0 && index < node.tags!.length)
        .sort((a, b) => a - b);
      if (normalizedFrom.length === 0) return state;

      const minFrom = normalizedFrom[0];
      const maxFrom = normalizedFrom[normalizedFrom.length - 1];
      if (toIndex >= minFrom && toIndex <= maxFrom) return state;

      const selectedSet = new Set(normalizedFrom);
      const moved = normalizedFrom.map((index) => node.tags![index]);
      const remaining = node.tags.filter((_, index) => !selectedSet.has(index));

      let insertAt = toIndex;
      if (toIndex > maxFrom) {
        const removedBeforeOrAtTarget = normalizedFrom.filter((index) => index <= toIndex).length;
        insertAt = toIndex - removedBeforeOrAtTarget + 1;
      } else {
        const removedBeforeTarget = normalizedFrom.filter((index) => index < toIndex).length;
        insertAt = toIndex - removedBeforeTarget;
      }
      insertAt = Math.max(0, Math.min(insertAt, remaining.length));

      const nextTags = [...remaining];
      nextTags.splice(insertAt, 0, ...moved);
      if (nextTags.every((tag, index) => tag === node.tags![index])) return state;
      node.tags = nextTags;
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  setNodeTags: (id, tags) => {
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = cloneDoc(state.doc);
      const node = nextDoc.nodes.find((entry) => entry.id === id);
      if (!node) return state;
      const normalized = tags
        .map((tag) => tag.trim())
        .filter(Boolean)
        .map((tag) => (tag.startsWith("#") ? tag : `#${tag}`))
        .filter((tag) => tag !== DEFAULT_TAG_NAME);
      const unique: string[] = [];
      const seen = new Set<string>();
      for (const tag of normalized) {
        if (seen.has(tag)) continue;
        seen.add(tag);
        unique.push(tag);
      }
      const current = node.tags ?? [];
      if (current.length === unique.length && current.every((tag, index) => tag === unique[index])) {
        return state;
      }
      node.tags = unique;
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  setNodeTitle: (id, title) => {
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = cloneDoc(state.doc);
      const node = nextDoc.nodes.find((entry) => entry.id === id);
      if (!node) return state;
      node.title = title;
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  setNodeTitleWithLayout: (id, title, width, height) => {
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = cloneDoc(state.doc);
      const node = nextDoc.nodes.find((entry) => entry.id === id);
      if (!node) return state;
      if (node.title === title && node.width === width && node.height === height) {
        return state;
      }
      node.title = title;
      node.width = width;
      node.height = height;
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  setNodeBody: (id, body) => {
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = cloneDoc(state.doc);
      const node = nextDoc.nodes.find((entry) => entry.id === id);
      if (!node) return state;
      node.body = body;
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  addTagStyle: (tag) => {
    const cleanTag = (tag && tag.trim().length > 0 ? tag.trim() : DEFAULT_TAG_NAME).replace(/^([^#])/, "#$1");
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = withDefaultStyle(state.doc);
      nextDoc.styles = nextDoc.styles ?? [];
      if (!nextDoc.styles.some((entry) => entry.name === cleanTag)) {
        nextDoc.styles.push({
          name: cleanTag,
          props: cleanTag === DEFAULT_TAG_NAME ? { ...DEFAULT_TAG_STYLE_PROPS } : {}
        });
      }
      return { doc: nextDoc, history: pushHistory(state) };
    });
    return cleanTag;
  },

  removeTagStyle: (tag) => {
    const cleanTag = tag.replace(/^([^#])/, "#$1");
    if (cleanTag === DEFAULT_TAG_NAME) return;
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = cloneDoc(state.doc);
      nextDoc.styles = (nextDoc.styles ?? []).filter((style) => style.name !== cleanTag);
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  renameTagStyle: (fromTag, toTag) => {
    const from = fromTag.replace(/^([^#])/, "#$1").trim();
    const to = toTag.replace(/^([^#])/, "#$1").trim();
    if (!from || !to || from === DEFAULT_TAG_NAME || to === DEFAULT_TAG_NAME || from === to) return;
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = withDefaultStyle(state.doc);
      nextDoc.styles = nextDoc.styles ?? [];

      const fromStyles = nextDoc.styles.filter((style) => style.name === from);
      const toStyles = nextDoc.styles.filter((style) => style.name === to);
      const mergedProps = Object.assign({}, ...toStyles.map((style) => style.props), ...fromStyles.map((style) => style.props));

      nextDoc.styles = nextDoc.styles.filter((style) => style.name !== from && style.name !== to);
      nextDoc.styles.push({ name: to, props: mergedProps });

      nextDoc.nodes = nextDoc.nodes.map((node) => ({
        ...node,
        tags: (node.tags ?? []).map((tag) => (tag === from ? to : tag))
      }));
      nextDoc.rules = (nextDoc.rules ?? []).map((rule) => (rule.tag === from ? { ...rule, tag: to } : rule));

      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  setStyleProp: (tag, key, value) => {
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = withDefaultStyle(state.doc);
      nextDoc.styles = nextDoc.styles ?? [];
      const cleanTag = tag.startsWith("#") ? tag : `#${tag}`;
      if (cleanTag === DEFAULT_TAG_NAME && key === "magnetic") {
        return state;
      }
      let style = [...nextDoc.styles].reverse().find((entry) => entry.name === cleanTag);
      if (!style) {
        style = { name: cleanTag, props: {} };
        nextDoc.styles.push(style);
      }
      if (value.trim().length === 0) {
        delete style.props[key];
      } else {
        style.props[key] = value;
      }
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  setStyleMagnet: (tag, enabled) => {
    set((state) => {
      if (state.isReadOnly) return state;
      const nextDoc = withDefaultStyle(state.doc);
      nextDoc.styles = nextDoc.styles ?? [];
      const cleanTag = tag.startsWith("#") ? tag : `#${tag}`;
      let style = [...nextDoc.styles].reverse().find((entry) => entry.name === cleanTag);
      if (!style) {
        style = { name: cleanTag, props: {} };
        nextDoc.styles.push(style);
      }
      style.props.magnet = enabled ? "true" : "false";
      return { doc: nextDoc, history: pushHistory(state) };
    });
  },

  undo: () => {
    set((state) => {
      const previous = state.history.past[state.history.past.length - 1];
      if (!previous) return state;
      return {
        doc: previous,
        history: {
          past: state.history.past.slice(0, -1),
          future: [cloneDoc(state.doc), ...state.history.future]
        }
      };
    });
  },

  redo: () => {
    set((state) => {
      const [next, ...rest] = state.history.future;
      if (!next) return state;
      return {
        doc: next,
        history: {
          past: [...state.history.past, cloneDoc(state.doc)],
          future: rest
        }
      };
    });
  },

  beginLinkMode: (id) => {
    if (get().isReadOnly) return;
    set({ linkModeSource: id });
  },

  endLinkMode: () => set({ linkModeSource: null }),

  commitLink: (targetId) => {
    set((state) => {
      if (state.isReadOnly) return { linkModeSource: null };
      if (!state.linkModeSource || state.linkModeSource === targetId) {
        return { linkModeSource: null };
      }

      const nextDoc = cloneDoc(state.doc);
      const exists = nextDoc.edges.some(
        (edge) => edge.source === state.linkModeSource && edge.target === targetId && edge.directed
      );
      if (!exists) {
        nextDoc.edges.push({ source: state.linkModeSource, target: targetId, directed: true });
      }

      return {
        doc: nextDoc,
        linkModeSource: null,
        history: pushHistory(state)
      };
    });
  },

  loadFromText: async (text, sourcePath = null) => {
    try {
      const parsed = await parseWithBackend(text);
      set((state) => ({
        doc: withDefaultStyle(parsed),
        selectedIds: [],
        selectedEdgeId: null,
        viewport: alignViewportToTopLeft(parsed.nodes),
        validationError: null,
        isReadOnly: false,
        currentFilePath: sourcePath,
        history: {
          past: [...state.history.past, cloneDoc(state.doc)],
          future: []
        }
      }));
    } catch (error) {
      set({
        validationError: error instanceof Error ? error.message : "Unknown parse error",
        isReadOnly: true
      });
    }
  },

  openFromBackend: async () => {
    const payload = await openMncFileWithBackend();
    if (!payload) return false;
    await get().loadFromText(payload.content, payload.path);
    const state = get();
    if (state.validationError) {
      throw new Error(state.validationError);
    }
    return true;
  },

  saveToBackend: async () => {
    if (get().isReadOnly) return false;
    const canonical = await get().exportCanonical();
    const doc = get().doc;
    const suggested = `${doc.title.replace(/\s+/g, "-").toLowerCase()}.mncanvas`;
    const savedPath = await saveMncFileWithBackend(suggested, canonical, get().currentFilePath);
    if (savedPath) {
      set({ currentFilePath: savedPath });
      return true;
    }
    return false;
  },

  saveAsToBackend: async () => {
    if (get().isReadOnly) return false;
    const doc = get().doc;
    const suggested = `${doc.title.replace(/\s+/g, "-").toLowerCase()}.mncanvas`;
    const chosenPath = await chooseSaveMncFileWithBackend(suggested);
    if (!chosenPath) return false;
    const canonical = await get().exportCanonical();
    const savedPath = await saveMncFileWithBackend(suggested, canonical, chosenPath);
    if (savedPath) {
      set({ currentFilePath: savedPath });
      return true;
    }
    return false;
  },

  exportCanonical: async () => canonicalizeWithBackend(get().doc)
}));

function edgeId(edge: { source: string; target: string; directed: boolean; type?: string }): string {
  return `${edge.source}|${edge.directed ? ">" : "-"}|${edge.target}|${edge.type ?? ""}`;
}

function alignViewportToTopLeft(nodes: Array<{ x: number; y: number }>): Viewport {
  if (nodes.length === 0) return { x: 0, y: 0, scale: 1 };
  const minX = Math.min(...nodes.map((node) => node.x));
  const minY = Math.min(...nodes.map((node) => node.y));
  const margin = 24;
  return {
    x: margin - minX,
    y: margin - minY,
    scale: 1
  };
}
