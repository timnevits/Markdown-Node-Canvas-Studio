import { create } from "zustand";
import type { TemporalState } from "zundo";
import { temporal } from "zundo";
import { NEW_NODE_MIN_HEIGHT, NEW_NODE_MIN_WIDTH } from "../canvas/titleLayout";
import { DEFAULT_TAG_NAME, DEFAULT_TAG_STYLE_PROPS } from "../domain/defaultStyle";
import { nextNodeId } from "../domain/nodeId";
import { sampleDoc } from "../domain/sampleDoc";
import { duplicateGraphClipboardPayload, type GraphClipboardPayload } from "../domain/graphClipboard";
import {
  chooseSaveMncFileWithBackend,
  canonicalizeWithBackend,
  openMncFileWithBackend,
  parseWithBackend,
  saveMncFileWithBackend
} from "../domain/tauriBridge";
import type { MncDocument, NodeId, Viewport } from "../domain/types";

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
  focusedNodeId: NodeId | null;
  navigationBackStack: NodeId[];
  navigationForwardStack: NodeId[];
  pendingNavigationNodeId: NodeId | null;
  viewport: Viewport;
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
  setFocusedNode: (id: NodeId | null) => void;
  selectSingleAsNavigation: (id: NodeId) => void;
  navigateToNode: (id: NodeId) => void;
  navigateBack: () => void;
  navigateForward: () => void;
  consumePendingNavigationNode: () => void;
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
      | "showLineBreaksInTextPreview"
      | "alwaysShowBodyLinks",
    value: boolean
  ) => void;
  addTagToNode: (id: NodeId, tag: string) => void;
  addTagToNodes: (ids: NodeId[], tag: string) => void;
  removeTagFromNodes: (ids: NodeId[], tag: string) => void;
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
  beginHistoryTransaction: () => void;
  endHistoryTransaction: () => void;
  undo: () => void;
  redo: () => void;
  beginLinkMode: (id: NodeId) => void;
  endLinkMode: () => void;
  commitLink: (targetId: NodeId) => void;
  pasteGraphClipboardPayload: (payload: GraphClipboardPayload) => void;
  loadFromText: (text: string, sourcePath?: string | null) => Promise<void>;
  openFromBackend: () => Promise<boolean>;
  saveToBackend: () => Promise<boolean>;
  saveAsToBackend: () => Promise<boolean>;
  exportCanonical: () => Promise<string>;
}

type TrackedState = Pick<AppState, "doc">;

const HISTORY_LIMIT = 200;
const HISTORY_DEBOUNCE_MS = 250;

let historyEpoch = 0;
let historyTransactionDepth = 0;
let historyTransactionStart: MncDocument | null = null;
let pendingHistoryTimer: number | null = null;
let pendingHistoryFlush: (() => void) | null = null;
let pendingHistoryCancel: (() => void) | null = null;

function cloneDoc(doc: MncDocument): MncDocument {
  return {
    ...doc,
    nodes: doc.nodes.map((node) => ({
      ...node,
      tags: node.tags ? [...node.tags] : undefined
    })),
    edges: doc.edges.map((edge) => ({ ...edge })),
    styles: (doc.styles ?? []).map((style) => ({ name: style.name, props: { ...style.props } })),
    rules: (doc.rules ?? []).map((rule) => ({ ...rule })),
    documentState: { ...(doc.documentState ?? {}) }
  };
}

function stringArrayEqual(a: string[] | undefined, b: string[] | undefined): boolean {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

function recordEqual(a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined): boolean {
  const left = a ?? {};
  const right = b ?? {};
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  for (let i = 0; i < leftKeys.length; i += 1) {
    const key = leftKeys[i];
    if (key !== rightKeys[i] || left[key] !== right[key]) return false;
  }
  return true;
}

function docsEqual(a: MncDocument, b: MncDocument): boolean {
  if (a.title !== b.title || a.versionMajor !== b.versionMajor || a.versionMinor !== b.versionMinor) return false;
  if (!recordEqual(a.documentState as Record<string, unknown> | undefined, b.documentState as Record<string, unknown> | undefined)) {
    return false;
  }
  if (a.nodes.length !== b.nodes.length || a.edges.length !== b.edges.length) return false;
  if ((a.styles ?? []).length !== (b.styles ?? []).length || (a.rules ?? []).length !== (b.rules ?? []).length) return false;

  for (let i = 0; i < a.nodes.length; i += 1) {
    const left = a.nodes[i];
    const right = b.nodes[i];
    if (
      left.id !== right.id ||
      left.title !== right.title ||
      left.body !== right.body ||
      left.x !== right.x ||
      left.y !== right.y ||
      left.width !== right.width ||
      left.height !== right.height ||
      !stringArrayEqual(left.tags, right.tags)
    ) {
      return false;
    }
  }

  for (let i = 0; i < a.edges.length; i += 1) {
    const left = a.edges[i];
    const right = b.edges[i];
    if (
      left.source !== right.source ||
      left.target !== right.target ||
      Boolean(left.directed) !== Boolean(right.directed) ||
      (left.type ?? null) !== (right.type ?? null)
    ) {
      return false;
    }
  }

  for (let i = 0; i < (a.styles ?? []).length; i += 1) {
    const left = a.styles?.[i];
    const right = b.styles?.[i];
    if (!left || !right || left.name !== right.name || !recordEqual(left.props, right.props)) return false;
  }

  for (let i = 0; i < (a.rules ?? []).length; i += 1) {
    const left = a.rules?.[i];
    const right = b.rules?.[i];
    if (!left || !right || left.tag !== right.tag || left.style !== right.style) return false;
  }

  return true;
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

function edgeId(edge: { source: string; target: string; directed?: boolean }): string {
  return `${edge.source}->${edge.target}${edge.directed ? "!" : ""}`;
}

function popValidNavigationTarget(stack: NodeId[], doc: MncDocument): { target: NodeId | null; remaining: NodeId[] } {
  const remaining = [...stack];
  while (remaining.length > 0) {
    const candidate = remaining.pop() ?? null;
    if (!candidate) continue;
    if (doc.nodes.some((node) => node.id === candidate)) {
      return { target: candidate, remaining };
    }
  }
  return { target: null, remaining };
}

function alignViewportToTopLeft(nodes: MncDocument["nodes"]): Viewport {
  const left = nodes.length ? Math.min(...nodes.map((node) => node.x)) : 0;
  const top = nodes.length ? Math.min(...nodes.map((node) => node.y)) : 0;
  return { x: 24 - left, y: 24 - top, scale: 1 };
}

function invalidatePendingHistory(): void {
  historyEpoch += 1;
  pendingHistoryCancel?.();
  pendingHistoryCancel = null;
  pendingHistoryFlush = null;
}

function createDebouncedTemporalHandleSet(handleSet: (...args: unknown[]) => void) {
  return (
    pastState: TrackedState | Partial<TrackedState> | ((state: TrackedState) => TrackedState | Partial<TrackedState>),
    replace?: boolean,
    currentState?: TrackedState,
    deltaState?: Partial<TrackedState> | null
  ): void => {
    const scheduledEpoch = historyEpoch;
    const flush = (): void => {
      if (pendingHistoryTimer != null) {
        window.clearTimeout(pendingHistoryTimer);
        pendingHistoryTimer = null;
      }
      pendingHistoryFlush = null;
      pendingHistoryCancel = null;
      if (scheduledEpoch !== historyEpoch) return;
      handleSet(pastState, replace, currentState, deltaState);
    };
    const cancel = (): void => {
      if (pendingHistoryTimer != null) {
        window.clearTimeout(pendingHistoryTimer);
        pendingHistoryTimer = null;
      }
    };
    pendingHistoryCancel?.();
    pendingHistoryFlush = flush;
    pendingHistoryCancel = cancel;
    pendingHistoryTimer = window.setTimeout(flush, HISTORY_DEBOUNCE_MS);
  };
}

export const useAppStore = create<AppState>()(
  temporal<AppState, [], [], TrackedState>(
    (set, get) => ({
      doc: sampleDoc,
      documentBackground: "#f3f5f8",
      selectedIds: [],
      selectedEdgeId: null,
      focusedNodeId: null,
      navigationBackStack: [],
      navigationForwardStack: [],
      pendingNavigationNodeId: null,
      viewport: { x: 0, y: 0, scale: 1 },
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
          if (node.x === x && node.y === y) return state;
          node.x = x;
          node.y = y;
          return { doc: nextDoc };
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
          return { doc: nextDoc };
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
          return { doc: nextDoc };
        });
      },

      selectSingle: (id) =>
        runWithoutHistory(() =>
          set((state) => ({
            selectedIds: [id],
            selectedEdgeId: null,
            focusedNodeId: id,
            doc: moveNodeIdsToFront(state.doc, [id])
          }))
        ),

      toggleSelected: (id) =>
        runWithoutHistory(() => {
          set((state) => {
            if (state.selectedIds.includes(id)) {
              return { selectedIds: state.selectedIds.filter((value) => value !== id), selectedEdgeId: null };
            }
            const nextSelected = [...state.selectedIds, id];
            return {
              selectedIds: nextSelected,
              selectedEdgeId: null,
              focusedNodeId: nextSelected.length === 1 ? nextSelected[0] : state.focusedNodeId,
              doc: moveNodeIdsToFront(state.doc, [id])
            };
          });
        }),

      setSelection: (ids) =>
        runWithoutHistory(() => {
          set((state) => {
            const unique = [...new Set(ids)];
            return {
              selectedIds: unique,
              selectedEdgeId: null,
              focusedNodeId: unique.length === 1 ? unique[0] : state.focusedNodeId,
              doc: moveNodeIdsToFront(state.doc, unique)
            };
          });
        }),

      clearSelection: () => set({ selectedIds: [], selectedEdgeId: null }),

      selectEdge: (edgeId) =>
        set({
          selectedEdgeId: edgeId,
          selectedIds: []
        }),

      clearEdgeSelection: () => set({ selectedEdgeId: null }),

      deleteSelectedNodes: () => {
        runDocChangeWithImmediateHistory(() =>
          set((state) => {
            if (state.isReadOnly || state.selectedIds.length === 0) return state;
            const selected = new Set(state.selectedIds);
            const nextDoc = cloneDoc(state.doc);
            const nextNodes = nextDoc.nodes.filter((node) => !selected.has(node.id));
            if (nextNodes.length === nextDoc.nodes.length) return state;
            nextDoc.nodes = nextNodes;
            nextDoc.edges = nextDoc.edges.filter((edge) => !selected.has(edge.source) && !selected.has(edge.target));
            return { doc: nextDoc, selectedIds: [], selectedEdgeId: null };
          })
        );
      },

      deleteSelectedEdge: () => {
        set((state) => {
          if (state.isReadOnly || !state.selectedEdgeId) return state;
          const nextDoc = cloneDoc(state.doc);
          const nextEdges = nextDoc.edges.filter((edge) => edgeId(edge) !== state.selectedEdgeId);
          if (nextEdges.length === nextDoc.edges.length) return state;
          nextDoc.edges = nextEdges;
          return { doc: nextDoc, selectedEdgeId: null };
        });
      },

      setFocusedNode: (id) => set({ focusedNodeId: id }),

      selectSingleAsNavigation: (id) =>
        runWithoutHistory(() =>
          set((state) => {
            if (!state.doc.nodes.some((node) => node.id === id)) return state;
            const current = state.focusedNodeId ?? (state.selectedIds.length === 1 ? state.selectedIds[0] : null);
            const nextBack = current && current !== id ? [...state.navigationBackStack, current] : state.navigationBackStack;
            return {
              selectedIds: [id],
              selectedEdgeId: null,
              focusedNodeId: id,
              navigationBackStack: nextBack,
              navigationForwardStack: current && current !== id ? [] : state.navigationForwardStack,
              doc: moveNodeIdsToFront(state.doc, [id])
            };
          })
        ),

      navigateToNode: (id) =>
        runWithoutHistory(() =>
          set((state) => {
            if (!state.doc.nodes.some((node) => node.id === id)) return state;
            const current = state.focusedNodeId ?? (state.selectedIds.length === 1 ? state.selectedIds[0] : null);
            const nextBack = current && current !== id ? [...state.navigationBackStack, current] : state.navigationBackStack;
            return {
              selectedIds: [id],
              selectedEdgeId: null,
              focusedNodeId: id,
              navigationBackStack: nextBack,
              navigationForwardStack: current && current !== id ? [] : state.navigationForwardStack,
              pendingNavigationNodeId: id,
              doc: moveNodeIdsToFront(state.doc, [id])
            };
          })
        ),

      navigateBack: () =>
        runWithoutHistory(() =>
          set((state) => {
            const { target, remaining } = popValidNavigationTarget(state.navigationBackStack, state.doc);
            if (!target) return { navigationBackStack: remaining };
            const current = state.focusedNodeId ?? (state.selectedIds.length === 1 ? state.selectedIds[0] : null);
            const nextForward =
              current && current !== target ? [...state.navigationForwardStack, current] : state.navigationForwardStack;
            return {
              selectedIds: [target],
              selectedEdgeId: null,
              focusedNodeId: target,
              navigationBackStack: remaining,
              navigationForwardStack: nextForward,
              pendingNavigationNodeId: target,
              doc: moveNodeIdsToFront(state.doc, [target])
            };
          })
        ),

      navigateForward: () =>
        runWithoutHistory(() =>
          set((state) => {
            const { target, remaining } = popValidNavigationTarget(state.navigationForwardStack, state.doc);
            if (!target) return { navigationForwardStack: remaining };
            const current = state.focusedNodeId ?? (state.selectedIds.length === 1 ? state.selectedIds[0] : null);
            const nextBack = current && current !== target ? [...state.navigationBackStack, current] : state.navigationBackStack;
            return {
              selectedIds: [target],
              selectedEdgeId: null,
              focusedNodeId: target,
              navigationBackStack: nextBack,
              navigationForwardStack: remaining,
              pendingNavigationNodeId: target,
              doc: moveNodeIdsToFront(state.doc, [target])
            };
          })
        ),

      consumePendingNavigationNode: () => set({ pendingNavigationNodeId: null }),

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
            height: NEW_NODE_MIN_HEIGHT
          });
          return {
            doc: nextDoc,
            selectedIds: [id],
            selectedEdgeId: null
          };
        });
        return id;
      },

      setDocumentTitle: (title) => {
        set((state) => {
          if (state.isReadOnly || state.doc.title === title) return state;
          const nextDoc = cloneDoc(state.doc);
          nextDoc.title = title;
          return { doc: nextDoc };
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
          return { doc: nextDoc };
        });
      },

      addTagToNode: (id, tag) => {
        const cleanTag = tag.trim().replace(/^([^#])/, "#$1");
        if (!cleanTag || cleanTag === "#" || cleanTag === DEFAULT_TAG_NAME) return;
        runDocChangeWithImmediateHistory(() =>
          set((state) => {
            if (state.isReadOnly) return state;
            const nextDoc = cloneDoc(state.doc);
            const node = nextDoc.nodes.find((entry) => entry.id === id);
            if (!node) return state;
            node.tags = node.tags ?? [];
            if (node.tags.includes(cleanTag)) return state;
            node.tags.push(cleanTag);
            return { doc: nextDoc };
          })
        );
      },

      addTagToNodes: (ids, tag) => {
        const cleanTag = tag.trim().replace(/^([^#])/, "#$1");
        const uniqueIds = [...new Set(ids)];
        if (!cleanTag || cleanTag === "#" || cleanTag === DEFAULT_TAG_NAME || uniqueIds.length === 0) return;
        runDocChangeWithImmediateHistory(() =>
          set((state) => {
            if (state.isReadOnly) return state;
            const selectedSet = new Set(uniqueIds);
            const nextDoc = cloneDoc(state.doc);
            let changed = false;
            for (const node of nextDoc.nodes) {
              if (!selectedSet.has(node.id)) continue;
              node.tags = node.tags ?? [];
              if (node.tags.includes(cleanTag)) continue;
              node.tags.push(cleanTag);
              changed = true;
            }
            if (!changed) return state;
            return { doc: nextDoc };
          })
        );
      },

      removeTagFromNodes: (ids, tag) => {
        const cleanTag = tag.trim().replace(/^([^#])/, "#$1");
        const uniqueIds = [...new Set(ids)];
        if (!cleanTag || cleanTag === "#" || cleanTag === DEFAULT_TAG_NAME || uniqueIds.length === 0) return;
        runDocChangeWithImmediateHistory(() =>
          set((state) => {
            if (state.isReadOnly) return state;
            const selectedSet = new Set(uniqueIds);
            const nextDoc = cloneDoc(state.doc);
            let changed = false;
            for (const node of nextDoc.nodes) {
              if (!selectedSet.has(node.id) || !node.tags?.length) continue;
              const nextTags = node.tags.filter((entry) => entry !== cleanTag);
              if (nextTags.length === node.tags.length) continue;
              node.tags = nextTags;
              changed = true;
            }
            if (!changed) return state;
            return { doc: nextDoc };
          })
        );
      },

      removeTagFromNode: (id, tag) => {
        runDocChangeWithImmediateHistory(() =>
          set((state) => {
            if (state.isReadOnly) return state;
            const nextDoc = cloneDoc(state.doc);
            const node = nextDoc.nodes.find((entry) => entry.id === id);
            if (!node) return state;
            const current = node.tags ?? [];
            const next = current.filter((entry) => entry !== tag);
            if (next.length === current.length) return state;
            node.tags = next;
            return { doc: nextDoc };
          })
        );
      },

      moveTagOnNode: (id, fromIndex, toIndex) => {
        runDocChangeWithImmediateHistory(() =>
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
            return { doc: nextDoc };
          })
        );
      },

      moveTagsOnNode: (id, fromIndices, toIndex) => {
        runDocChangeWithImmediateHistory(() =>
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
            if (nextTags.every((entry, index) => entry === node.tags![index])) return state;
            node.tags = nextTags;
            return { doc: nextDoc };
          })
        );
      },

      setNodeTags: (id, tags) => {
        runDocChangeWithImmediateHistory(() =>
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
            return { doc: nextDoc };
          })
        );
      },

      setNodeTitle: (id, title) => {
        set((state) => {
          if (state.isReadOnly) return state;
          const nextDoc = cloneDoc(state.doc);
          const node = nextDoc.nodes.find((entry) => entry.id === id);
          if (!node || node.title === title) return state;
          node.title = title;
          return { doc: nextDoc };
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
          return { doc: nextDoc };
        });
      },

      setNodeBody: (id, body) => {
        set((state) => {
          if (state.isReadOnly) return state;
          const nextDoc = cloneDoc(state.doc);
          const node = nextDoc.nodes.find((entry) => entry.id === id);
          if (!node || node.body === body) return state;
          node.body = body;
          return { doc: nextDoc };
        });
      },

      addTagStyle: (tag) => {
        const cleanTag = (tag && tag.trim().length > 0 ? tag.trim() : DEFAULT_TAG_NAME).replace(/^([^#])/, "#$1");
        runDocChangeWithImmediateHistory(() =>
          set((state) => {
            if (state.isReadOnly) return state;
            const nextDoc = withDefaultStyle(state.doc);
            nextDoc.styles = nextDoc.styles ?? [];
            if (nextDoc.styles.some((entry) => entry.name === cleanTag)) return { doc: nextDoc };
            nextDoc.styles.push({
              name: cleanTag,
              props: cleanTag === DEFAULT_TAG_NAME ? { ...DEFAULT_TAG_STYLE_PROPS } : {}
            });
            return { doc: nextDoc };
          })
        );
        return cleanTag;
      },

      removeTagStyle: (tag) => {
        const cleanTag = tag.replace(/^([^#])/, "#$1");
        if (cleanTag === DEFAULT_TAG_NAME) return;
        runDocChangeWithImmediateHistory(() =>
          set((state) => {
            if (state.isReadOnly) return state;
            const nextDoc = cloneDoc(state.doc);
            const nextStyles = (nextDoc.styles ?? []).filter((style) => style.name !== cleanTag);
            if (nextStyles.length === (nextDoc.styles ?? []).length) return state;
            nextDoc.styles = nextStyles;
            nextDoc.nodes = nextDoc.nodes.map((node) => ({
              ...node,
              tags: (node.tags ?? []).filter((entry) => entry !== cleanTag)
            }));
            nextDoc.rules = (nextDoc.rules ?? []).filter((rule) => rule.tag !== cleanTag);
            return { doc: nextDoc };
          })
        );
      },

      renameTagStyle: (fromTag, toTag) => {
        const from = fromTag.replace(/^([^#])/, "#$1").trim();
        const to = toTag.replace(/^([^#])/, "#$1").trim();
        if (!from || !to || from === DEFAULT_TAG_NAME || to === DEFAULT_TAG_NAME || from === to) return;
        runDocChangeWithImmediateHistory(() =>
          set((state) => {
            if (state.isReadOnly) return state;
            const nextDoc = withDefaultStyle(state.doc);
            nextDoc.styles = nextDoc.styles ?? [];

            const fromStyles = nextDoc.styles.filter((style) => style.name === from);
            if (fromStyles.length === 0) return state;
            const toStyles = nextDoc.styles.filter((style) => style.name === to);
            const mergedProps = Object.assign({}, ...toStyles.map((style) => style.props), ...fromStyles.map((style) => style.props));

            nextDoc.styles = nextDoc.styles.filter((style) => style.name !== from && style.name !== to);
            nextDoc.styles.push({ name: to, props: mergedProps });

            nextDoc.nodes = nextDoc.nodes.map((node) => ({
              ...node,
              tags: (node.tags ?? []).map((tag) => (tag === from ? to : tag))
            }));
            nextDoc.rules = (nextDoc.rules ?? []).map((rule) => (rule.tag === from ? { ...rule, tag: to } : rule));

            return { doc: nextDoc };
          })
        );
      },

      setStyleProp: (tag, key, value) => {
        runDocChangeWithImmediateHistory(() =>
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
            const trimmed = value.trim();
            if (trimmed.length === 0) {
              if (!(key in style.props)) return state;
              delete style.props[key];
            } else if (style.props[key] === value) {
              return state;
            } else {
              style.props[key] = value;
            }
            return { doc: nextDoc };
          })
        );
      },

      setStyleMagnet: (tag, enabled) => {
        runDocChangeWithImmediateHistory(() =>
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
            const nextValue = enabled ? "true" : "false";
            if (style.props.magnet === nextValue) return state;
            style.props.magnet = nextValue;
            return { doc: nextDoc };
          })
        );
      },

      beginHistoryTransaction: () => {
        beginHistoryTransaction();
      },

      endHistoryTransaction: () => {
        endHistoryTransaction();
      },

      undo: () => {
        flushPendingHistory();
        const temporalState = useAppStore.temporal.getState();
        temporalState.undo();
      },

      redo: () => {
        flushPendingHistory();
        const temporalState = useAppStore.temporal.getState();
        temporalState.redo();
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
          } else {
            return { linkModeSource: null };
          }

          return {
            doc: nextDoc,
            linkModeSource: null
          };
        });
      },

      pasteGraphClipboardPayload: (payload) => {
        runDocChangeWithImmediateHistory(() =>
          set((state) => {
            if (state.isReadOnly || payload.nodes.length === 0) return state;
            const result = duplicateGraphClipboardPayload(state.doc, payload);
            if (result.selectedIds.length === 0) return state;
            return {
              doc: result.doc,
              selectedIds: result.selectedIds,
              selectedEdgeId: null,
              focusedNodeId: result.selectedIds.length === 1 ? result.selectedIds[0] : result.selectedIds[0]
            };
          })
        );
      },

      loadFromText: async (text, sourcePath = null) => {
        try {
          const parsed = await parseWithBackend(text);
          resetHistoryTracking();
          runWithoutHistory(() =>
            set({
              doc: withDefaultStyle(parsed),
              selectedIds: [],
              selectedEdgeId: null,
              focusedNodeId: null,
              navigationBackStack: [],
              navigationForwardStack: [],
              pendingNavigationNodeId: null,
              viewport: alignViewportToTopLeft(parsed.nodes),
              validationError: null,
              isReadOnly: false,
              currentFilePath: sourcePath
            })
          );
          clearTemporalHistory();
        } catch (error) {
          resetHistoryTracking();
          clearTemporalHistory();
          runWithoutHistory(() =>
            set({
              validationError: error instanceof Error ? error.message : "Unknown parse error",
              isReadOnly: true,
              focusedNodeId: null,
              navigationBackStack: [],
              navigationForwardStack: [],
              pendingNavigationNodeId: null
            })
          );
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
    }),
    {
      partialize: (state) => ({ doc: state.doc }),
      equality: (pastState, currentState) => docsEqual(pastState.doc, currentState.doc),
      limit: HISTORY_LIMIT,
      handleSet: createDebouncedTemporalHandleSet as never
    }
  )
);

function getTemporalState(): TemporalState<TrackedState> {
  return useAppStore.temporal.getState();
}

function clearTemporalHistory(): void {
  pendingHistoryCancel?.();
  pendingHistoryCancel = null;
  pendingHistoryFlush = null;
  getTemporalState().clear();
}

function resetHistoryTracking(): void {
  invalidatePendingHistory();
  historyTransactionDepth = 0;
  historyTransactionStart = null;
  const temporalState = getTemporalState();
  if (!temporalState.isTracking) {
    temporalState.resume();
  }
}

function flushPendingHistory(): void {
  pendingHistoryFlush?.();
}

function runDocChangeWithImmediateHistory(action: () => void): void {
  flushPendingHistory();
  const before = cloneDoc(useAppStore.getState().doc);
  runWithoutHistory(action);
  const after = useAppStore.getState().doc;
  if (!docsEqual(before, after)) {
    saveHistorySnapshot(before, after);
  }
}

function saveHistorySnapshot(pastDoc: MncDocument, currentDoc: MncDocument): void {
  const temporalStore = useAppStore.temporal as typeof useAppStore.temporal & {
    setState: (
      partial:
        | Partial<
            TemporalState<TrackedState> & {
              _onSave?: (pastState: TrackedState, currentState: TrackedState) => void;
            }
          >
        | ((
            state: TemporalState<TrackedState> & {
              _onSave?: (pastState: TrackedState, currentState: TrackedState) => void;
            }
          ) => Partial<
            TemporalState<TrackedState> & {
              _onSave?: (pastState: TrackedState, currentState: TrackedState) => void;
            }
          >),
      replace?: boolean
    ) => void;
  };
  const snapshot = { doc: cloneDoc(pastDoc) };
  const nextCurrent = { doc: cloneDoc(currentDoc) };
  const temporalState = temporalStore.getState() as TemporalState<TrackedState> & {
    _onSave?: (pastState: TrackedState, currentState: TrackedState) => void;
  };
  temporalState._onSave?.(snapshot, nextCurrent);
  temporalStore.setState((state) => {
    const nextPast = [...state.pastStates, snapshot];
    if (nextPast.length > HISTORY_LIMIT) {
      nextPast.shift();
    }
    return {
      pastStates: nextPast,
      futureStates: []
    };
  });
}

function runWithoutHistory(action: () => void): void {
  const temporalState = getTemporalState();
  const wasTracking = temporalState.isTracking;
  temporalState.pause();
  try {
    action();
  } finally {
    if (wasTracking) {
      temporalState.resume();
    }
  }
}

function beginHistoryTransaction(): void {
  invalidatePendingHistory();
  const temporalState = getTemporalState();
  if (historyTransactionDepth === 0) {
    historyTransactionStart = cloneDoc(useAppStore.getState().doc);
    temporalState.pause();
  }
  historyTransactionDepth += 1;
}

function endHistoryTransaction(): void {
  if (historyTransactionDepth === 0) return;
  historyTransactionDepth -= 1;
  if (historyTransactionDepth > 0) return;
  const temporalState = getTemporalState();
  const startDoc = historyTransactionStart;
  historyTransactionStart = null;
  temporalState.resume();
  if (!startDoc) return;
  const currentDoc = useAppStore.getState().doc;
  if (docsEqual(currentDoc, startDoc)) return;
  saveHistorySnapshot(startDoc, currentDoc);
}
