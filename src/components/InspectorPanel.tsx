import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { DEFAULT_TAG_NAME, DEFAULT_TAG_STYLE_PROPS } from "../domain/defaultStyle";
import { chipThemeForNodeFill } from "../domain/chipTheme";
import { applyTagCommit, findTagQuery, matchingTags } from "../domain/tagInput";
import { effectiveNodeTags } from "../domain/tags";
import type { MncNode } from "../domain/types";
import { MarkdownBodyEditor, type MarkdownBodyEditorHandle, type MarkdownBodyKeyEvent } from "./MarkdownBodyEditor";
import { useAppStore } from "../state/store";
import { textareaCaretClientRect, type CaretClientRect } from "../domain/caret";

export type InspectorTab = "document" | "node" | "tags" | "edges";

interface InspectorPanelProps {
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  width: number;
  onWidthChange: (width: number) => void;
  requestedTag?: string | null;
  onRequestedTagHandled?: () => void;
  onRequestBodyFocus?: () => void;
  focusBodyRequestToken?: number;
}

const FONT_OPTIONS = ["SF Pro Text", "Helvetica Neue", "Arial", "Georgia", "Avenir Next", "Menlo", "Monaco", "Times New Roman"];
const FONT_SIZE_OPTIONS = ["11", "12", "13", "14", "16", "18", "20", "24", "28", "32"];
const JUSTIFICATION_OPTIONS = ["left", "center", "right"];
const BORDER_SIZE_OPTIONS = ["1", "2", "3", "4", "6", "8"];
const CORNER_RADIUS_OPTIONS = ["0", "4", "8", "12", "16", "24", "32"];
const STICKER_OPTIONS = ["", "⭐", "🔥", "✅", "⚠️", "🧠", "📌", "🚧", "💡", "📝"];
const TAG_CHIP_DRAG_START_DISTANCE = 4;
const TAG_SELECTION_SURFACE_EVENT = "mnc:tag-selection-surface";

export function InspectorPanel({
  activeTab,
  onTabChange,
  width,
  onWidthChange,
  requestedTag,
  onRequestedTagHandled,
  onRequestBodyFocus,
  focusBodyRequestToken
}: InspectorPanelProps) {
  const doc = useAppStore((state) => state.doc);
  const selectedIds = useAppStore((state) => state.selectedIds);
  const documentBackground = useAppStore((state) => state.documentBackground);
  const setDocumentTitle = useAppStore((state) => state.setDocumentTitle);
  const setDocumentBackground = useAppStore((state) => state.setDocumentBackground);
  const addTagToNode = useAppStore((state) => state.addTagToNode);
  const removeTagFromNode = useAppStore((state) => state.removeTagFromNode);
  const moveTagsOnNode = useAppStore((state) => state.moveTagsOnNode);
  const setNodeTitle = useAppStore((state) => state.setNodeTitle);
  const setNodeBody = useAppStore((state) => state.setNodeBody);
  const addTagStyle = useAppStore((state) => state.addTagStyle);
  const removeTagStyle = useAppStore((state) => state.removeTagStyle);
  const renameTagStyle = useAppStore((state) => state.renameTagStyle);
  const setStyleProp = useAppStore((state) => state.setStyleProp);
  const validationError = useAppStore((state) => state.validationError);
  const isReadOnly = useAppStore((state) => state.isReadOnly);

  const resizeStateRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const draggingNodeTagRef = useRef<{
    fromIndex: number;
    hoverIndex: number;
    movingIndices: number[];
    tag: string;
    clientX: number;
    clientY: number;
  } | null>(null);
  const pendingNodeTagDragRef = useRef<{
    fromIndex: number;
    movingIndices: number[];
    tag: string;
    startClientX: number;
    startClientY: number;
  } | null>(null);
  const selectedNodeIdRef = useRef<string | null>(null);
  const bodyEditorRef = useRef<MarkdownBodyEditorHandle | null>(null);
  const lastFocusBodyTokenRef = useRef<number | null>(focusBodyRequestToken ?? null);
  const styleTagPopoverRef = useRef<HTMLDivElement | null>(null);
  const styleTagInputRef = useRef<HTMLInputElement | null>(null);
  const styleTagOptionsRef = useRef<HTMLDivElement | null>(null);
  const tagsSectionRef = useRef<HTMLElement | null>(null);

  const selectedNode = useMemo(
    () => doc.nodes.find((node) => selectedIds.length === 1 && node.id === selectedIds[0]) ?? null,
    [doc.nodes, selectedIds]
  );

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const style of doc.styles ?? []) {
      if (style.name.startsWith("#")) set.add(style.name);
    }
    for (const node of doc.nodes) {
      for (const tag of effectiveNodeTags(node)) set.add(tag);
    }
    set.add(DEFAULT_TAG_NAME);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [doc.nodes, doc.styles]);

  const [selectedTag, setSelectedTag] = useState<string>(DEFAULT_TAG_NAME);
  const [renameValue, setRenameValue] = useState<string>(DEFAULT_TAG_NAME);
  const [selectedNodeTags, setSelectedNodeTags] = useState<string[]>([]);
  const [draggingNodeTag, setDraggingNodeTag] = useState<{
    fromIndex: number;
    hoverIndex: number;
    movingIndices: number[];
    tag: string;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [inspectorAnimatedTag, setInspectorAnimatedTag] = useState<string | null>(null);

  const [nodeTagQuery, setNodeTagQuery] = useState<{ field: "title" | "body"; start: number; end: number; query: string } | null>(null);
  const [nodeTagIndex, setNodeTagIndex] = useState(0);
  const [nodeTagAnchor, setNodeTagAnchor] = useState<CaretClientRect | null>(null);
  const [styleTagOpen, setStyleTagOpen] = useState(false);
  const [styleTagQuery, setStyleTagQuery] = useState("");
  const [styleTagIndex, setStyleTagIndex] = useState(0);
  const [styleTagListMaxHeight, setStyleTagListMaxHeight] = useState(170);

  useEffect(() => {
    if (!availableTags.includes(selectedTag)) {
      setSelectedTag(availableTags[0] ?? DEFAULT_TAG_NAME);
    }
  }, [availableTags, selectedTag]);

  useEffect(() => {
    if (!requestedTag) return;
    if (!availableTags.includes(requestedTag)) return;
    setSelectedTag(requestedTag);
    onTabChange("tags");
    onRequestedTagHandled?.();
  }, [availableTags, onRequestedTagHandled, onTabChange, requestedTag]);

  useEffect(() => {
    setRenameValue(selectedTag);
  }, [selectedTag]);

  useEffect(() => {
    if (!styleTagOpen) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (!styleTagPopoverRef.current?.contains(event.target as Node)) {
        setStyleTagOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setStyleTagOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [styleTagOpen]);

  useEffect(() => {
    if (!styleTagOpen) return;
    const update = (): void => {
      const sectionRect = tagsSectionRef.current?.getBoundingClientRect();
      const optionsRect = styleTagOptionsRef.current?.getBoundingClientRect();
      if (!sectionRect || !optionsRect) return;
      const available = Math.floor(sectionRect.bottom - optionsRect.top - 8);
      const next = Math.max(120, available);
      setStyleTagListMaxHeight((prev) => (Math.abs(prev - next) > 2 ? next : prev));
    };
    update();
    const raf = window.requestAnimationFrame(update);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [styleTagOpen]);

  useEffect(() => {
    if (!styleTagOpen) return;
    const id = window.requestAnimationFrame(() => styleTagInputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [styleTagOpen]);

  useEffect(() => {
    if (!selectedNode || selectedNodeTags.length === 0) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      const seen = new Set<string>();
      for (const tag of selectedNodeTags) {
        if (seen.has(tag)) continue;
        seen.add(tag);
        removeTagFromNode(selectedNode.id, tag);
      }
      setSelectedNodeTags([]);
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [removeTagFromNode, selectedNode, selectedNodeTags]);

  useEffect(() => {
    draggingNodeTagRef.current = draggingNodeTag;
  }, [draggingNodeTag]);

  useEffect(() => {
    selectedNodeIdRef.current = selectedNode?.id ?? null;
  }, [selectedNode]);

  useEffect(() => {
    setSelectedNodeTags([]);
  }, [selectedNode?.id]);

  useEffect(() => {
    const onSurfaceChange = (event: Event): void => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail === "canvas") {
        setSelectedNodeTags([]);
      }
    };
    window.addEventListener(TAG_SELECTION_SURFACE_EVENT, onSurfaceChange);
    return () => window.removeEventListener(TAG_SELECTION_SURFACE_EVENT, onSurfaceChange);
  }, []);

  useEffect(() => {
    if (focusBodyRequestToken == null) return;
    if (lastFocusBodyTokenRef.current === focusBodyRequestToken) return;
    lastFocusBodyTokenRef.current = focusBodyRequestToken;
    if (activeTab !== "node" || !selectedNode) return;
    const id = window.requestAnimationFrame(() => {
      bodyEditorRef.current?.focusEnd();
    });
    return () => window.cancelAnimationFrame(id);
  }, [activeTab, focusBodyRequestToken, selectedNode]);

  useEffect(() => {
    const releaseTagDrag = (clientX?: number, clientY?: number): void => {
      const current = draggingNodeTagRef.current;
      const nodeId = selectedNodeIdRef.current;
      if (!current || !nodeId) {
        pendingNodeTagDragRef.current = null;
        return;
      }
      if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
        const hovered = document.elementFromPoint(clientX as number, clientY as number)?.closest<HTMLElement>("[data-inspector-tag-index]");
        const hoveredIndex = hovered?.dataset.inspectorTagIndex ? Number.parseInt(hovered.dataset.inspectorTagIndex, 10) : Number.NaN;
        if (Number.isFinite(hoveredIndex)) {
          if (current.fromIndex !== hoveredIndex || current.movingIndices.length > 1) {
            moveTagsOnNode(nodeId, current.movingIndices, hoveredIndex);
          }
          draggingNodeTagRef.current = null;
          setDraggingNodeTag(null);
          return;
        }
      }
      if (current.fromIndex !== current.hoverIndex || current.movingIndices.length > 1) {
        moveTagsOnNode(nodeId, current.movingIndices, current.hoverIndex);
      }
      draggingNodeTagRef.current = null;
      pendingNodeTagDragRef.current = null;
      setDraggingNodeTag(null);
    };

    const onMove = (event: globalThis.MouseEvent): void => {
      let current = draggingNodeTagRef.current;
      if (!current) {
        const pending = pendingNodeTagDragRef.current;
        if (!pending) return;
        if ((event.buttons & 1) === 0) {
          pendingNodeTagDragRef.current = null;
          return;
        }
        const dx = event.clientX - pending.startClientX;
        const dy = event.clientY - pending.startClientY;
        if (Math.hypot(dx, dy) < TAG_CHIP_DRAG_START_DISTANCE) return;
        pendingNodeTagDragRef.current = null;
        current = {
          fromIndex: pending.fromIndex,
          hoverIndex: pending.fromIndex,
          movingIndices: pending.movingIndices,
          tag: pending.tag,
          clientX: event.clientX,
          clientY: event.clientY
        };
        draggingNodeTagRef.current = current;
        setDraggingNodeTag(current);
      }
      const hovered = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-inspector-tag-index]");
      const hoveredIndex = hovered?.dataset.inspectorTagIndex ? Number.parseInt(hovered.dataset.inspectorTagIndex, 10) : Number.NaN;
      setDraggingNodeTag({
        ...current,
        clientX: event.clientX,
        clientY: event.clientY,
        hoverIndex: Number.isFinite(hoveredIndex) ? hoveredIndex : current.hoverIndex
      });
    };
    const onUp = (event: globalThis.MouseEvent): void => {
      releaseTagDrag(event.clientX, event.clientY);
    };
    const onPointerUp = (event: globalThis.PointerEvent): void => {
      releaseTagDrag(event.clientX, event.clientY);
    };
    const onPointerCancel = (): void => {
      releaseTagDrag();
    };
    const onBlur = (): void => {
      releaseTagDrag();
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", onBlur);
    };
  }, [moveTagsOnNode]);

  useEffect(() => {
    if (!draggingNodeTag) return;
    document.body.classList.add("mnc-no-select");
    return () => document.body.classList.remove("mnc-no-select");
  }, [draggingNodeTag]);

  const selectedStyle = useMemo(() => {
    const matching = (doc.styles ?? []).filter((style) => style.name === selectedTag);
    return matching.length > 0 ? matching[matching.length - 1] : null;
  }, [doc.styles, selectedTag]);

  const defaultStyle = useMemo(() => {
    const matching = (doc.styles ?? []).filter((style) => style.name === DEFAULT_TAG_NAME);
    return matching.length > 0 ? matching[matching.length - 1] : null;
  }, [doc.styles]);

  const selectedStyleOwn = useMemo(() => selectedStyle?.props ?? {}, [selectedStyle?.props]);
  const selectedStyleEffective = useMemo(
    () => ({ ...DEFAULT_TAG_STYLE_PROPS, ...(defaultStyle?.props ?? {}), ...selectedStyleOwn }),
    [defaultStyle?.props, selectedStyleOwn]
  );
  const selectedNodeStyleEffective = useMemo(
    () => (selectedNode ? resolveNodeStyleProps(selectedNode, doc.styles ?? []) : DEFAULT_TAG_STYLE_PROPS),
    [doc.styles, selectedNode]
  );
  const inspectorChipTheme = useMemo(
    () => chipThemeForNodeFill(selectedNodeStyleEffective.bg),
    [selectedNodeStyleEffective.bg]
  );
  const isDefaultTag = selectedTag === DEFAULT_TAG_NAME;
  const hasOwn = useCallback(
    (key: string) => Object.prototype.hasOwnProperty.call(selectedStyleOwn, key),
    [selectedStyleOwn]
  );

  const allTagOptions = useMemo(() => {
    const set = new Set<string>(availableTags);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [availableTags]);

  const nodeTagSuggestions = useMemo(() => {
    if (!nodeTagQuery) return [];
    return matchingTags(allTagOptions, nodeTagQuery.query);
  }, [allTagOptions, nodeTagQuery]);
  const nodeTagCreateTag = useMemo(() => {
    const normalized = normalizeTag(nodeTagQuery?.query ?? "");
    if (!normalized || normalized === "#") return null;
    if (allTagOptions.includes(normalized)) return null;
    return normalized;
  }, [allTagOptions, nodeTagQuery?.query]);
  const nodeTagOptions = useMemo(() => {
    const options = [];
    if (nodeTagCreateTag) options.push(nodeTagCreateTag);
    options.push(...nodeTagSuggestions);
    return options;
  }, [nodeTagCreateTag, nodeTagSuggestions]);

  const styleTagOptions = useMemo(() => {
    const matches = matchingTags(allTagOptions, styleTagQuery);
    const normalized = normalizeTag(styleTagQuery);
    if (!styleTagQuery.trim() || allTagOptions.includes(normalized)) {
      return matches.map((tag) => ({ tag, create: false }));
    }
    return [{ tag: normalized, create: true }, ...matches.map((tag) => ({ tag, create: false }))];
  }, [allTagOptions, styleTagQuery]);

  useEffect(() => {
    if (nodeTagOptions.length === 0) {
      setNodeTagIndex(0);
    } else if (nodeTagIndex >= nodeTagOptions.length) {
      setNodeTagIndex(0);
    }
  }, [nodeTagIndex, nodeTagOptions.length]);

  useEffect(() => {
    if (styleTagOptions.length === 0) {
      setStyleTagIndex(0);
    } else if (styleTagIndex >= styleTagOptions.length) {
      setStyleTagIndex(0);
    }
  }, [styleTagIndex, styleTagOptions.length]);

  const edgeStyleOptions = useMemo(() => {
    const set = new Set<string>(["default"]);
    for (const edge of doc.edges) {
      if (edge.type && edge.type.trim()) set.add(edge.type.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [doc.edges]);
  const [selectedEdgeStyle, setSelectedEdgeStyle] = useState("default");

  const commitInspectorTagDrag = useCallback((toIndex?: number): void => {
    const current = draggingNodeTagRef.current;
    const nodeId = selectedNodeIdRef.current;
    if (!current || !nodeId) {
      pendingNodeTagDragRef.current = null;
      return;
    }
    const targetIndex = typeof toIndex === "number" ? toIndex : current.hoverIndex;
    if (current.fromIndex !== targetIndex || current.movingIndices.length > 1) {
      moveTagsOnNode(nodeId, current.movingIndices, targetIndex);
    }
    draggingNodeTagRef.current = null;
    pendingNodeTagDragRef.current = null;
    setDraggingNodeTag(null);
  }, [moveTagsOnNode]);

  const commitInspectorTagDragFromPoint = useCallback((clientX?: number, clientY?: number): void => {
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      const hovered = document.elementFromPoint(clientX as number, clientY as number)?.closest<HTMLElement>("[data-inspector-tag-index]");
      const hoveredIndex = hovered?.dataset.inspectorTagIndex ? Number.parseInt(hovered.dataset.inspectorTagIndex, 10) : Number.NaN;
      if (Number.isFinite(hoveredIndex)) {
        commitInspectorTagDrag(hoveredIndex);
        return;
      }
    }
    commitInspectorTagDrag();
  }, [commitInspectorTagDrag]);

  const startResize = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (activeTab !== "node") return;
    event.preventDefault();
    resizeStateRef.current = { startX: event.clientX, startWidth: width };

    const onMouseMove = (moveEvent: MouseEvent): void => {
      const state = resizeStateRef.current;
      if (!state) return;
      const dx = state.startX - moveEvent.clientX;
      onWidthChange(Math.max(300, Math.min(640, Math.round(state.startWidth + dx))));
    };

    const onMouseUp = (): void => {
      resizeStateRef.current = null;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const commitNodeTagFromField = (field: "title" | "body", currentText: string, triggerKey?: string): string => {
    if (!selectedNode || !nodeTagQuery || nodeTagQuery.field !== field) return currentText;
    const selected = nodeTagOptions[nodeTagIndex] ?? `#${nodeTagQuery.query}`;
    if (!normalizeTag(selected)) return currentText;
    addTagToNode(selectedNode.id, selected);
    setInspectorAnimatedTag(selected);
    window.setTimeout(() => setInspectorAnimatedTag((current) => (current === selected ? null : current)), 260);
    const next = applyTagCommit(currentText, nodeTagQuery, { preserveTrailingSpace: triggerKey === " " });
    setNodeTagQuery(null);
    setNodeTagAnchor(null);
    setNodeTagIndex(0);
    return next;
  };

  const onNodeTextKeyDown = (field: "title" | "body", event: MarkdownBodyKeyEvent, currentText: string): void => {
    if (!nodeTagQuery || nodeTagQuery.field !== field) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
      if (nodeTagOptions.length === 0) return;
      setNodeTagIndex((value) => (value + 1) % nodeTagOptions.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
      if (nodeTagOptions.length === 0) return;
      setNodeTagIndex((value) => (value - 1 + nodeTagOptions.length) % nodeTagOptions.length);
        return;
      }
    if (event.key === "Enter" || event.key === "Tab" || event.key === " " || /[.,;:!?]/.test(event.key)) {
      event.preventDefault();
      const next = commitNodeTagFromField(field, currentText, event.key);
      if (field === "title") setNodeTitle(selectedNode!.id, next);
      else setNodeBody(selectedNode!.id, next);
    }
  };

  const opacityValue = parseFloat(selectedStyleOwn.opacity ?? selectedStyleEffective.opacity ?? "1");

  const commitTagRename = useCallback(() => {
    const normalized = normalizeTag(renameValue);
    if (normalized === selectedTag) return;
    if (selectedTag === DEFAULT_TAG_NAME || normalized === DEFAULT_TAG_NAME) {
      setRenameValue(selectedTag);
      return;
    }
    renameTagStyle(selectedTag, normalized);
    setSelectedTag(normalized);
    setRenameValue(normalized);
  }, [renameTagStyle, renameValue, selectedTag]);

  const commitStyleTagSelection = useCallback(
    (rawTag: string): void => {
      const normalized = normalizeTag(rawTag);
      if (!normalized || normalized === "#") return;
      const nextTag = allTagOptions.includes(normalized) ? normalized : addTagStyle(normalized);
      setSelectedTag(nextTag);
      setStyleTagOpen(false);
      setStyleTagQuery("");
      setStyleTagIndex(0);
    },
    [addTagStyle, allTagOptions]
  );

  const isInspectorTagSelected = useCallback(
    (tag: string): boolean => selectedNodeTags.includes(tag),
    [selectedNodeTags]
  );

  const selectedInspectorTagIndices = useMemo(() => {
    if (!selectedNode?.tags || selectedNodeTags.length === 0) return [];
    const selected = new Set(selectedNodeTags);
    return selectedNode.tags
      .map((tag, index) => ({ tag, index }))
      .filter((entry) => selected.has(entry.tag))
      .map((entry) => entry.index);
  }, [selectedNode?.tags, selectedNodeTags]);

  const draggingInspectorTagGhostLabel = useMemo(() => {
    if (!draggingNodeTag || !selectedNode?.tags || selectedNode.tags.length === 0) return draggingNodeTag?.tag ?? "";
    if (draggingNodeTag.movingIndices.length <= 1) return draggingNodeTag.tag;
    const sorted = [...draggingNodeTag.movingIndices].sort((a, b) => a - b);
    const leftmostTag = selectedNode.tags[sorted[0]] ?? draggingNodeTag.tag;
    const extra = sorted.length - 1;
    return extra > 0 ? `${leftmostTag} +${extra}` : leftmostTag;
  }, [draggingNodeTag, selectedNode?.tags]);

  const inspectorTagShiftClass = (index: number): string => {
    if (!draggingNodeTag) return "";
    if (draggingNodeTag.movingIndices.includes(index)) return " drag-hidden";
    if (draggingNodeTag.hoverIndex > draggingNodeTag.fromIndex && index > draggingNodeTag.fromIndex && index <= draggingNodeTag.hoverIndex) {
      return " shift-left";
    }
    if (draggingNodeTag.hoverIndex < draggingNodeTag.fromIndex && index >= draggingNodeTag.hoverIndex && index < draggingNodeTag.fromIndex) {
      return " shift-right";
    }
    return "";
  };

  return (
    <aside className="inspector-pane" data-testid="inspector-pane" style={{ width }}>
      {activeTab === "node" ? <div className="inspector-resize-handle" data-testid="inspector-resize-handle" onMouseDown={startResize} /> : null}

      <div className="inspector-tabs" role="tablist" aria-label="Inspector tabs">
        <button type="button" role="tab" aria-selected={activeTab === "document"} onClick={() => onTabChange("document")}>Document</button>
        <button type="button" role="tab" data-testid="inspector-mode-node" aria-selected={activeTab === "node"} onClick={() => onTabChange("node")}>Node</button>
        <button type="button" role="tab" data-testid="inspector-mode-style" aria-selected={activeTab === "tags"} onClick={() => onTabChange("tags")}>Tags</button>
        <button type="button" role="tab" aria-selected={activeTab === "edges"} onClick={() => onTabChange("edges")}>Edges</button>
      </div>

      {validationError ? <div className="status-row">Validation error: {validationError}</div> : null}

      {activeTab === "document" ? (
        <section className="inspector-section" data-testid="inspector-document">
          <label htmlFor="doc-title">Title</label>
          <input id="doc-title" value={doc.title} onChange={(event) => setDocumentTitle(event.target.value)} disabled={isReadOnly} />

          <label htmlFor="doc-bg">Background Color</label>
          <input id="doc-bg" type="color" value={safeColor(documentBackground)} onChange={(event) => setDocumentBackground(event.target.value)} disabled={isReadOnly} />
        </section>
      ) : null}

      {activeTab === "node" ? (
        <section className="inspector-section" data-testid="inspector-node">
          {selectedNode ? (
            <>
              <textarea
                data-testid="inspector-title"
                className="title-area"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-gramm="false"
                value={selectedNode.title}
                onChange={(event) => {
                  const value = event.target.value;
                  const caret = event.currentTarget.selectionStart ?? value.length;
                  const query = findTagQuery(value, caret);
                  setNodeTagQuery(query ? { field: "title", ...query } : null);
                  setNodeTagAnchor(query ? textareaCaretClientRect(event.currentTarget, caret) : null);
                  setNodeTitle(selectedNode.id, value);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Tab" && !event.shiftKey) {
                    event.preventDefault();
                    if (nodeTagQuery?.field === "title") {
                      const next = commitNodeTagFromField("title", selectedNode.title, event.key);
                      setNodeTitle(selectedNode.id, next);
                    }
                    onRequestBodyFocus?.();
                    return;
                  }
                  onNodeTextKeyDown("title", event, selectedNode.title);
                }}
                onBlur={() => {
                  let nextTitle = selectedNode.title;
                  if (nodeTagQuery?.field === "title") {
                    nextTitle = commitNodeTagFromField("title", selectedNode.title);
                  }
                  setNodeTagAnchor(null);
                  const trimmed = nextTitle.trim();
                  if (trimmed !== nextTitle) {
                    setNodeTitle(selectedNode.id, trimmed);
                  } else if (nodeTagQuery?.field === "title") {
                    setNodeTitle(selectedNode.id, nextTitle);
                  }
                }}
                disabled={isReadOnly}
                style={{
                  textAlign: normalizeTextAlign(selectedNodeStyleEffective.titleJustification),
                  fontFamily: selectedNodeStyleEffective.titleFont ?? selectedNodeStyleEffective.font ?? "inherit",
                  fontSize: selectedNodeStyleEffective.titleFontSize
                    ? `${selectedNodeStyleEffective.titleFontSize}px`
                    : undefined
                }}
              />

              <MarkdownBodyEditor
                ref={bodyEditorRef}
                testId="inspector-body"
                className="body-area"
                value={selectedNode.body}
                onChange={(value, caret) => {
                  const query = findTagQuery(value, caret);
                  setNodeTagQuery(query ? { field: "body", ...query } : null);
                  setNodeTagAnchor(query ? bodyEditorRef.current?.getCursorClientRect(caret) ?? null : null);
                  setNodeBody(selectedNode.id, value);
                }}
                onKeyDown={(event, currentText) => onNodeTextKeyDown("body", event, currentText)}
                onBlur={(currentText) => {
                  let nextBody = currentText;
                  if (nodeTagQuery?.field === "body") {
                    nextBody = commitNodeTagFromField("body", currentText);
                  }
                  setNodeTagAnchor(null);
                  const trimmed = nextBody.trim();
                  if (trimmed !== nextBody) {
                    setNodeBody(selectedNode.id, trimmed);
                  } else if (nodeTagQuery?.field === "body") {
                    setNodeBody(selectedNode.id, nextBody);
                  }
                }}
                disabled={isReadOnly}
                style={{
                  fontFamily:
                    selectedNodeStyleEffective.textFont ??
                    selectedNodeStyleEffective.titleFont ??
                    selectedNodeStyleEffective.font ??
                    "inherit"
                }}
              />

              {nodeTagQuery ? (
                <div
                  className="tag-suggest-popover tag-suggest-inline"
                  data-testid="tag-suggestions-inspector"
                  onWheelCapture={(event) => {
                    event.stopPropagation();
                  }}
                  style={
                    nodeTagAnchor
                      ? {
                          left: nodeTagAnchor.left,
                          top: nodeTagAnchor.top + nodeTagAnchor.height + 4
                        }
                      : undefined
                  }
                >
                  {(nodeTagOptions.length > 0 ? nodeTagOptions : [`#${nodeTagQuery.query}`]).map((tag, index) => (
                    <button
                      type="button"
                      key={tag}
                      className={`${index === nodeTagIndex ? "active" : ""}${nodeTagCreateTag === tag ? " create-option" : ""}`}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        const next = commitNodeTagFromField(nodeTagQuery.field, nodeTagQuery.field === "title" ? selectedNode.title : selectedNode.body);
                        if (nodeTagQuery.field === "title") setNodeTitle(selectedNode.id, next);
                        else setNodeBody(selectedNode.id, next);
                      }}
                    >
                      {nodeTagCreateTag === tag ? `Create ${tag}` : tag}
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="inspector-node-tags-row" data-testid="inspector-node-tags">
                {(selectedNode.tags ?? []).map((tag, index) => (
                  <span
                    key={`${selectedNode.id}-${tag}-${index}`}
                    data-inspector-tag-index={index}
                    className={`tag-chip${isInspectorTagSelected(tag) ? " selected" : ""}${inspectorAnimatedTag === tag ? " animate-in" : ""}${inspectorTagShiftClass(index)}`}
                    style={
                      isInspectorTagSelected(tag)
                        ? {
                            background: inspectorChipTheme.selectedBg,
                            borderColor: inspectorChipTheme.selectedBorder,
                            color: inspectorChipTheme.selectedText
                          }
                        : {
                            background: inspectorChipTheme.bg,
                            borderColor: inspectorChipTheme.border,
                            color: inspectorChipTheme.text
                          }
                    }
                    onClick={(event) => {
                      window.dispatchEvent(new CustomEvent<string>(TAG_SELECTION_SURFACE_EVENT, { detail: "inspector" }));
                      if (event.shiftKey || event.metaKey || event.ctrlKey) {
                        setSelectedNodeTags((current) => (current.includes(tag) ? current.filter((entry) => entry !== tag) : [...current, tag]));
                        return;
                      }
                      setSelectedNodeTags([tag]);
                    }}
                    onDoubleClick={() => {
                      setSelectedTag(tag);
                      onTabChange("tags");
                    }}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      const movingIndices = isInspectorTagSelected(tag) && selectedInspectorTagIndices.length > 1 ? selectedInspectorTagIndices : [index];
                      pendingNodeTagDragRef.current = {
                        fromIndex: index,
                        movingIndices,
                        tag,
                        startClientX: event.clientX,
                        startClientY: event.clientY
                      };
                    }}
                    onPointerUp={(event) => {
                      pendingNodeTagDragRef.current = null;
                      commitInspectorTagDragFromPoint(event.clientX, event.clientY);
                    }}
                  >
                    {tag}
                  </span>
                ))}
              </div>
              {draggingNodeTag ? (
                <div
                  className="tag-chip tag-chip-drag-ghost"
                  style={{
                    left: draggingNodeTag.clientX + 10,
                    top: draggingNodeTag.clientY + 10
                  }}
                >
                  {draggingInspectorTagGhostLabel}
                </div>
              ) : null}
            </>
          ) : (
            <div className="status-row">Select one node to edit it.</div>
          )}
        </section>
      ) : null}

      {activeTab === "tags" ? (
        <section
          className="inspector-section"
          data-testid="inspector-tags"
          ref={(node) => {
            tagsSectionRef.current = node;
          }}
        >
          <div className="tag-picker-row" ref={styleTagPopoverRef}>
            <button
              type="button"
              className="style-tag-trigger"
              data-testid="style-tag-trigger"
              onClick={() => {
                if (isReadOnly) return;
                setStyleTagOpen((open) => !open);
                setStyleTagQuery("");
                setStyleTagIndex(0);
              }}
              disabled={isReadOnly}
            >
              <span>Select or Create Tag</span>
              <span aria-hidden="true" className="style-tag-trigger-caret">
                ▾
              </span>
            </button>
            {styleTagOpen ? (
              <div
                className="style-tag-popover"
                data-testid="style-tag-popover"
                onWheelCapture={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
              >
                <div className="node-tag-popover-input-wrap">
                  <span className="node-tag-popover-input-prefix" aria-hidden="true">
                    #
                  </span>
                  <input
                    ref={styleTagInputRef}
                    data-testid="style-tag-input"
                    type="text"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-gramm="false"
                    placeholder="Select or create tag"
                    value={styleTagQuery}
                    onChange={(event) => {
                      setStyleTagQuery(event.target.value);
                      setStyleTagIndex(0);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        if (styleTagOptions.length > 0) {
                          setStyleTagIndex((value) => (value + 1) % styleTagOptions.length);
                        }
                        return;
                      }
                      if (event.key === "ArrowUp") {
                        event.preventDefault();
                        if (styleTagOptions.length > 0) {
                          setStyleTagIndex((value) => (value - 1 + styleTagOptions.length) % styleTagOptions.length);
                        }
                        return;
                      }
                      if (event.key === "Enter") {
                        event.preventDefault();
                        const chosen = styleTagOptions[styleTagIndex]?.tag ?? normalizeTag(styleTagQuery);
                        commitStyleTagSelection(chosen);
                        return;
                      }
                      if (event.key === "Escape") {
                        event.preventDefault();
                        setStyleTagOpen(false);
                      }
                    }}
                  />
                </div>
                <div
                  className="tag-suggest-popover style-tag-options"
                  data-testid="style-tag-options"
                  ref={styleTagOptionsRef}
                  style={{ maxHeight: `${styleTagListMaxHeight}px` }}
                  onWheel={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.scrollTop += event.deltaY;
                  }}
                  onWheelCapture={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                  }}
                >
                  {styleTagOptions.length > 0 ? (
                    styleTagOptions.map((option, index) => (
                      <button
                        key={`${option.tag}-${option.create ? "create" : "existing"}`}
                        type="button"
                        className={index === styleTagIndex ? "active" : ""}
                        data-testid={index === styleTagIndex ? "style-tag-option-active" : undefined}
                        onClick={() => commitStyleTagSelection(option.tag)}
                      >
                        {option.create ? `Create ${option.tag}` : option.tag}
                      </button>
                    ))
                  ) : (
                    <div className="node-tag-popover-empty">No tags</div>
                  )}
                </div>
              </div>
            ) : null}
          </div>

          <label htmlFor="tag-rename">Tag Name</label>
          <div className="tag-rename-row">
            <div className="row-single tag-rename-field">
              <span className="tag-rename-prefix" aria-hidden="true">
                #
              </span>
              <input
                id="tag-rename"
                data-testid="style-rename-input"
                className="tag-rename-input"
                value={renameValue.replace(/^#/, "")}
                onChange={(event) => setRenameValue(normalizeTagInput(event.target.value))}
                onBlur={commitTagRename}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    commitTagRename();
                    (event.currentTarget as HTMLInputElement).blur();
                  }
                }}
                disabled={isReadOnly || selectedTag === DEFAULT_TAG_NAME}
              />
            </div>
            <button
              type="button"
              data-testid="style-remove-tag"
              aria-label="Remove tag"
              onClick={() => removeTagStyle(selectedTag)}
              disabled={isReadOnly || selectedTag === DEFAULT_TAG_NAME}
            >
              -
            </button>
          </div>

          <label htmlFor="tag-bg">Color</label>
          <div className={`row-inline ${!isDefaultTag && !hasOwn("bg") ? "inherited" : ""}`}>
            <input
              id="tag-bg"
              data-testid="style-prop-bg"
              type="color"
              value={safeColor(selectedStyleOwn.bg ?? selectedStyleEffective.bg)}
              onChange={(event) => setStyleProp(selectedTag, "bg", event.target.value)}
              disabled={isReadOnly}
            />
            <div className="row-actions">
              <button
                type="button"
                className={selectedStyleOwn.bg === "transparent" ? "active" : ""}
                onClick={() => setStyleProp(selectedTag, "bg", "transparent")}
                disabled={isReadOnly}
              >
                none
              </button>
              {hasOwn("bg") ? (
                <button type="button" onClick={() => setStyleProp(selectedTag, "bg", "")} disabled={isReadOnly || isDefaultTag}>
                  clear
                </button>
              ) : null}
            </div>
          </div>

          <label htmlFor="tag-opacity">Opacity</label>
          <div className={`row-inline ${!isDefaultTag && !hasOwn("opacity") ? "inherited" : ""}`}>
            <input
              id="tag-opacity"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={Number.isFinite(opacityValue) ? clamp(opacityValue, 0, 1) : 1}
              onChange={(event) => setStyleProp(selectedTag, "opacity", event.target.value)}
              disabled={isReadOnly}
            />
            {hasOwn("opacity") ? (
              <button type="button" onClick={() => setStyleProp(selectedTag, "opacity", "")} disabled={isReadOnly || isDefaultTag}>
                clear
              </button>
            ) : (
              <span />
            )}
          </div>

          <label htmlFor="tag-shadow-mode">Shadow</label>
          <select
            id="tag-shadow-mode"
            value={selectedStyleOwn.shadow === undefined ? "" : selectedStyleOwn.shadow === "none" ? "off" : "on"}
            onChange={(event) => {
              if (event.target.value === "") {
                setStyleProp(selectedTag, "shadow", "");
                return;
              }
              setStyleProp(selectedTag, "shadow", event.target.value === "on" ? "hard" : "none");
            }}
            disabled={isReadOnly}
          >
            {!isDefaultTag ? <option value="">inherit</option> : null}
            <option value="on">on</option>
            <option value="off">off</option>
          </select>

          <label htmlFor="tag-magnetic-mode">Magnetic</label>
          <select
            id="tag-magnetic-mode"
            value={
              isDefaultTag
                ? "off"
                : selectedStyleOwn.magnetic === undefined
                  ? ""
                  : selectedStyleOwn.magnetic === "true"
                    ? "on"
                    : "off"
            }
            onChange={(event) => {
              if (isDefaultTag) return;
              if (event.target.value === "") {
                setStyleProp(selectedTag, "magnetic", "");
                return;
              }
              setStyleProp(selectedTag, "magnetic", event.target.value === "on" ? "true" : "false");
            }}
            disabled={isReadOnly || isDefaultTag}
          >
            {!isDefaultTag ? <option value="">inherit</option> : null}
            <option value="on">on</option>
            <option value="off">off</option>
          </select>

          <label htmlFor="tag-title-font">Title Font</label>
          <select
            id="tag-title-font"
            value={selectedStyleOwn.titleFont ?? selectedStyleOwn.font ?? ""}
            onChange={(event) => setStyleProp(selectedTag, "titleFont", event.target.value)}
            disabled={isReadOnly}
          >
            {!isDefaultTag ? <option value="">inherit</option> : null}
            {FONT_OPTIONS.map((font) => (
              <option key={font} value={font}>
                {font}
              </option>
            ))}
          </select>

          <label htmlFor="tag-title-font-size">Title Font Size</label>
          <input
            id="tag-title-font-size"
            list="mnc-title-font-size-options"
            value={selectedStyleOwn.titleFontSize ?? selectedStyleOwn.fontSize ?? ""}
            placeholder={!isDefaultTag ? "inherit" : undefined}
            onChange={(event) => setStyleProp(selectedTag, "titleFontSize", event.target.value)}
            disabled={isReadOnly}
          />
          <datalist id="mnc-title-font-size-options">
            {FONT_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size} />
            ))}
          </datalist>

          <label htmlFor="tag-text-font">Text Font</label>
          <select
            id="tag-text-font"
            value={selectedStyleOwn.textFont ?? ""}
            onChange={(event) => setStyleProp(selectedTag, "textFont", event.target.value)}
            disabled={isReadOnly}
          >
            {!isDefaultTag ? <option value="">inherit</option> : null}
            {FONT_OPTIONS.map((font) => (
              <option key={font} value={font}>
                {font}
              </option>
            ))}
          </select>

          <label htmlFor="tag-text-size">Text Size</label>
          <input
            id="tag-text-size"
            list="mnc-text-size-options"
            value={selectedStyleOwn.textSize ?? ""}
            placeholder={!isDefaultTag ? "inherit" : undefined}
            onChange={(event) => setStyleProp(selectedTag, "textSize", event.target.value)}
            disabled={isReadOnly}
          />
          <datalist id="mnc-text-size-options">
            {FONT_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size} />
            ))}
          </datalist>

          <label htmlFor="tag-title-justification">Title Justification</label>
          <select
            id="tag-title-justification"
            value={selectedStyleOwn.titleJustification ?? ""}
            onChange={(event) => setStyleProp(selectedTag, "titleJustification", event.target.value)}
            disabled={isReadOnly}
          >
            {!isDefaultTag ? <option value="">inherit</option> : null}
            {JUSTIFICATION_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>

          <label htmlFor="tag-corner-radius">Corner Roundness</label>
          <select
            id="tag-corner-radius"
            value={selectedStyleOwn.cornerRadius ?? ""}
            onChange={(event) => setStyleProp(selectedTag, "cornerRadius", event.target.value)}
            disabled={isReadOnly}
          >
            {!isDefaultTag ? <option value="">inherit</option> : null}
            {CORNER_RADIUS_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>

          <label htmlFor="tag-border-size">Border Size</label>
          <select
            id="tag-border-size"
            value={selectedStyleOwn.borderWidth ?? ""}
            onChange={(event) => setStyleProp(selectedTag, "borderWidth", event.target.value)}
            disabled={isReadOnly}
          >
            {!isDefaultTag ? <option value="">inherit</option> : null}
            {BORDER_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>

          <label htmlFor="tag-border-color">Border Color</label>
          <div className={`row-inline ${!isDefaultTag && !hasOwn("border") ? "inherited" : ""}`}>
            <input id="tag-border-color" data-testid="style-prop-border" type="color" value={safeColor(selectedStyleOwn.border ?? selectedStyleEffective.border)} onChange={(event) => setStyleProp(selectedTag, "border", event.target.value)} disabled={isReadOnly} />
            <div className="row-actions">
              <button
                type="button"
                className={selectedStyleOwn.border === "transparent" ? "active" : ""}
                onClick={() => setStyleProp(selectedTag, "border", "transparent")}
                disabled={isReadOnly}
              >
                none
              </button>
              {hasOwn("border") ? (
                <button type="button" onClick={() => setStyleProp(selectedTag, "border", "")} disabled={isReadOnly || isDefaultTag}>
                  clear
                </button>
              ) : null}
            </div>
          </div>

          <label htmlFor="tag-border-style">Border Style</label>
          <select
            id="tag-border-style"
            value={selectedStyleOwn.borderStyle ?? ""}
            onChange={(event) => setStyleProp(selectedTag, "borderStyle", event.target.value)}
            disabled={isReadOnly}
          >
            {!isDefaultTag ? <option value="">inherit</option> : null}
            <option value="solid">solid</option>
            <option value="dashed">dashed</option>
            <option value="dotted">dotted</option>
            <option value="double">double</option>
          </select>

          <label htmlFor="tag-sticker">Sticker</label>
          <select id="tag-sticker" value={selectedStyleOwn.sticker ?? ""} onChange={(event) => setStyleProp(selectedTag, "sticker", event.target.value)} disabled={isReadOnly}>
            {!isDefaultTag ? <option value="">inherit</option> : null}
            {STICKER_OPTIONS.map((emoji) => (
              <option key={emoji || "none"} value={emoji}>
                {emoji || "none"}
              </option>
            ))}
          </select>
        </section>
      ) : null}

      {activeTab === "edges" ? (
        <section className="inspector-section" data-testid="inspector-edges">
          <label htmlFor="edge-style">Style</label>
          <select id="edge-style" value={selectedEdgeStyle} onChange={(event) => setSelectedEdgeStyle(event.target.value)}>
            {edgeStyleOptions.map((style) => (
              <option key={style} value={style}>
                {style}
              </option>
            ))}
          </select>
          <div className="status-row">Edge style editing will apply once edge selection inspector is wired.</div>
        </section>
      ) : null}
    </aside>
  );
}

function safeColor(value: string): string {
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value;
  return "#64748b";
}

function normalizeTagInput(value: string): string {
  const stripped = value.replace(/\s+/g, "");
  if (stripped.length === 0) return "#";
  return stripped.startsWith("#") ? stripped : `#${stripped}`;
}

function normalizeTag(value: string): string {
  const normalized = normalizeTagInput(value).replace(/^#*/, "#");
  return normalized.length > 1 ? normalized : DEFAULT_TAG_NAME;
}

function normalizeTextAlign(value: string | undefined): "left" | "center" | "right" {
  if (value === "center" || value === "right") return value;
  return "left";
}

function resolveNodeStyleProps(node: MncNode, styles: Array<{ name: string; props: Record<string, string> }>): Record<string, string> {
  const byTag = new Map<string, Record<string, string>>();
  for (const style of styles) {
    if (!style.name.startsWith("#")) continue;
    byTag.set(style.name, { ...(byTag.get(style.name) ?? {}), ...style.props });
  }

  const resolved: Record<string, string> = {};
  Object.assign(resolved, DEFAULT_TAG_STYLE_PROPS, byTag.get(DEFAULT_TAG_NAME) ?? {});
  const effectiveTags = effectiveNodeTags(node);
  const tags = effectiveTags.length > 0 ? effectiveTags : [DEFAULT_TAG_NAME];
  for (let i = tags.length - 1; i >= 0; i -= 1) {
    const props = byTag.get(tags[i]);
    if (props) Object.assign(resolved, props);
  }
  return resolved;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
