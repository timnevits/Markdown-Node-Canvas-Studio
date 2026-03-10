import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";
import emojiData from "@emoji-mart/data";
import { Picker as EmojiMartPicker } from "emoji-mart";
import { DEFAULT_TAG_NAME, DEFAULT_TAG_STYLE_PROPS } from "../domain/defaultStyle";
import { chipThemeForNodeFill } from "../domain/chipTheme";
import { applyTagCommit, findTagQuery, matchingTags } from "../domain/tagInput";
import { effectiveNodeTags } from "../domain/tags";
import { clampStyleExplanationAnchor, computeStyleExplanationAnchor, resolveNodeStyleExplanation } from "../domain/styleExplanation";
import { commitWikiLink, findWikiLinkQuery, matchingNodeTitles, type WikiLinkQuery } from "../domain/wikiLinks";
import type { MncNode } from "../domain/types";
import { type MarkdownBodyEditorHandle, type MarkdownBodyKeyEvent } from "./MarkdownBodyEditor";
import { NodeEditorSurface } from "./NodeEditorSurface";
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
const TAG_CHIP_DRAG_START_DISTANCE = 4;
const TAG_SELECTION_SURFACE_EVENT = "mnc:tag-selection-surface";
const INSPECTOR_TITLE_FONT_SIZE_PX = 28;
const FOCUS_NODE_EVENT = "mnc:focus-node";

function isUndoShortcut(event: ReactKeyboardEvent<HTMLElement>): boolean {
  const key = event.key.toLowerCase();
  return key === "z" && !event.shiftKey && (event.metaKey || event.ctrlKey);
}

function isRedoShortcut(event: ReactKeyboardEvent<HTMLElement>): boolean {
  const key = event.key.toLowerCase();
  return (key === "z" && event.shiftKey && (event.metaKey || event.ctrlKey)) || (key === "y" && event.ctrlKey && !event.metaKey);
}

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
  const documentState = useAppStore((state) => state.doc.documentState);
  const setDocumentTitle = useAppStore((state) => state.setDocumentTitle);
  const setDocumentBackground = useAppStore((state) => state.setDocumentBackground);
  const setDocumentViewSetting = useAppStore((state) => state.setDocumentViewSetting);
  const selectSingle = useAppStore((state) => state.selectSingle);
  const addTagToNode = useAppStore((state) => state.addTagToNode);
  const addTagToNodes = useAppStore((state) => state.addTagToNodes);
  const removeTagFromNodes = useAppStore((state) => state.removeTagFromNodes);
  const removeTagFromNode = useAppStore((state) => state.removeTagFromNode);
  const moveTagsOnNode = useAppStore((state) => state.moveTagsOnNode);
  const createNode = useAppStore((state) => state.createNode);
  const setNodeTitle = useAppStore((state) => state.setNodeTitle);
  const setNodeBody = useAppStore((state) => state.setNodeBody);
  const beginHistoryTransaction = useAppStore((state) => state.beginHistoryTransaction);
  const endHistoryTransaction = useAppStore((state) => state.endHistoryTransaction);
  const undo = useAppStore((state) => state.undo);
  const redo = useAppStore((state) => state.redo);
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
  const emojiPickerButtonRef = useRef<HTMLButtonElement | null>(null);
  const emojiPickerPopoverRef = useRef<HTMLDivElement | null>(null);
  const emojiPickerMountRef = useRef<HTMLDivElement | null>(null);
  const tagsSectionRef = useRef<HTMLElement | null>(null);
  const inspectorTitleHistoryNodeRef = useRef<string | null>(null);
  const inspectorBodyHistoryNodeRef = useRef<string | null>(null);
  const wikiLinkPopoverRef = useRef<HTMLDivElement | null>(null);
  const suppressNextWikiLinkQueryRef = useRef(false);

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

  const tagsInUse = useMemo(() => {
    const set = new Set<string>();
    for (const node of doc.nodes) {
      for (const tag of effectiveNodeTags(node)) {
        if (tag !== DEFAULT_TAG_NAME) set.add(tag);
      }
    }
    return set;
  }, [doc.nodes]);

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
  const [wikiLinkQuery, setWikiLinkQuery] = useState<WikiLinkQuery | null>(null);
  const [wikiLinkAnchor, setWikiLinkAnchor] = useState<CaretClientRect | null>(null);
  const [wikiLinkIndex, setWikiLinkIndex] = useState(0);
  const [inspectorTitleEditing, setInspectorTitleEditing] = useState(false);
  const [inspectorTagInput, setInspectorTagInput] = useState("");
  const [inspectorTagInputFocused, setInspectorTagInputFocused] = useState(false);
  const [inspectorTagInputIndex, setInspectorTagInputIndex] = useState(0);
  const [styleTagOpen, setStyleTagOpen] = useState(false);
  const [styleTagQuery, setStyleTagQuery] = useState("");
  const [styleTagIndex, setStyleTagIndex] = useState(0);
  const [styleTagListMaxHeight, setStyleTagListMaxHeight] = useState(170);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [emojiPickerAnchor, setEmojiPickerAnchor] = useState<{ left: number; top: number; width: number } | null>(null);

  const handleDocumentUndoCapture = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-native-undo='true']")) return;
      if (isUndoShortcut(event)) {
        event.preventDefault();
        event.stopPropagation();
        undo();
        return;
      }
      if (isRedoShortcut(event)) {
        event.preventDefault();
        event.stopPropagation();
        redo();
      }
    },
    [redo, undo]
  );

  function updateEmojiPickerAnchor(source?: DOMRect | null): void {
    const rect = source ?? emojiPickerButtonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(352, window.innerWidth - 16);
    const estimatedHeight = 435;
    let left = rect.right - width;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    let top = rect.bottom + 8;
    if (top + estimatedHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - estimatedHeight - 8);
    }
    setEmojiPickerAnchor({ left, top, width });
  }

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
    if (!emojiPickerOpen) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node;
      if (emojiPickerButtonRef.current?.contains(target) || emojiPickerPopoverRef.current?.contains(target)) return;
      setEmojiPickerOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setEmojiPickerOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [emojiPickerOpen]);

  useLayoutEffect(() => {
    if (!emojiPickerOpen) return;
    const updateAnchor = (): void => updateEmojiPickerAnchor();
    updateAnchor();
    const raf = window.requestAnimationFrame(updateAnchor);
    window.addEventListener("resize", updateAnchor);
    window.addEventListener("scroll", updateAnchor, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", updateAnchor);
      window.removeEventListener("scroll", updateAnchor, true);
    };
  }, [emojiPickerOpen]);

  useEffect(() => {
    if (!emojiPickerOpen || !emojiPickerMountRef.current) return;
    const picker = new EmojiMartPicker({
      data: emojiData,
      autoFocus: true,
      dynamicWidth: true,
      previewPosition: "none",
      searchPosition: "sticky",
      navPosition: "bottom",
      theme: "light",
      set: "native",
      onEmojiSelect: (emoji: { native?: string }) => {
        setStyleProp(selectedTag, "sticker", emoji.native ?? "");
        setEmojiPickerOpen(false);
      }
    });
    const mount = emojiPickerMountRef.current;
    mount.replaceChildren(picker as unknown as Node);
    return () => {
      mount.replaceChildren();
    };
  }, [emojiPickerOpen, selectedTag, setStyleProp]);

  useEffect(() => {
    setEmojiPickerOpen(false);
  }, [selectedTag, activeTab]);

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
    setInspectorTitleEditing(false);
    setInspectorTagInput("");
    setInspectorTagInputFocused(false);
    setInspectorTagInputIndex(0);
    if (inspectorTitleHistoryNodeRef.current != null) {
      inspectorTitleHistoryNodeRef.current = null;
      endHistoryTransaction();
    }
    if (inspectorBodyHistoryNodeRef.current != null) {
      inspectorBodyHistoryNodeRef.current = null;
      endHistoryTransaction();
    }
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
  const rawStyleByTag = useMemo(() => resolveRawStylePropsByTag(doc.styles ?? []), [doc.styles]);
  const resolvedStyleByTag = useMemo(() => resolveStylePropsByTag(doc.styles ?? []), [doc.styles]);
  const defaultStyleProps = useMemo(
    () => resolvedStyleByTag.get(DEFAULT_TAG_NAME) ?? DEFAULT_TAG_STYLE_PROPS,
    [resolvedStyleByTag]
  );
  const inspectorChipTheme = useMemo(
    () => chipThemeForNodeFill(selectedNodeStyleEffective.bg),
    [selectedNodeStyleEffective.bg]
  );
  const styleTagPreviews = Boolean(documentState?.styleTagPreviews);
  const showMultipleEmoji = Boolean(documentState?.showMultipleEmoji);
  const isDefaultTag = selectedTag === DEFAULT_TAG_NAME;
  const canApplySelectedTagToNodes = !isReadOnly && !isDefaultTag && selectedIds.length > 0;
  const canRemoveSelectedTagFromNodes = !isReadOnly && !isDefaultTag && selectedIds.length > 0;
  const selectedTagUsageCount = useMemo(
    () => doc.nodes.filter((node) => (node.tags ?? []).includes(selectedTag)).length,
    [doc.nodes, selectedTag]
  );

  const confirmRemoveTagStyle = useCallback(() => {
    if (isReadOnly || selectedTag === DEFAULT_TAG_NAME) return;
    if (selectedTagUsageCount > 0) {
      const confirmed = window.confirm(
        `Delete ${selectedTag}?\n\nThis will remove the tag from ${selectedTagUsageCount} node${
          selectedTagUsageCount === 1 ? "" : "s"
        } and delete its style permanently.`
      );
      if (!confirmed) return;
    }
    removeTagStyle(selectedTag);
  }, [isReadOnly, removeTagStyle, selectedTag, selectedTagUsageCount]);
  const [styleExplanationOpen, setStyleExplanationOpen] = useState(false);
  const [styleExplanationAnchor, setStyleExplanationAnchor] = useState<{ left: number; top: number } | null>(null);
  const styleExplanationRef = useRef<HTMLDivElement | null>(null);
  const styleExplanationPopoverRef = useRef<HTMLDivElement | null>(null);
  const hasOwn = useCallback(
    (key: string) => Object.prototype.hasOwnProperty.call(selectedStyleOwn, key),
    [selectedStyleOwn]
  );
  const selectedNodeStyleExplanation = useMemo(
    () => (selectedNode ? resolveNodeStyleExplanation(selectedNode, rawStyleByTag, showMultipleEmoji) : []),
    [rawStyleByTag, selectedNode, showMultipleEmoji]
  );

  const allTagOptions = useMemo(() => {
    const set = new Set<string>(availableTags);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [availableTags]);
  const nodeAssignableTagOptions = useMemo(
    () => allTagOptions.filter((tag) => tag !== DEFAULT_TAG_NAME),
    [allTagOptions]
  );
  const visibleSelectedNodeTagEntries = useMemo(
    () =>
      (selectedNode?.tags ?? [])
        .map((tag, rawIndex) => ({ tag, rawIndex }))
        .filter((entry) => entry.tag !== DEFAULT_TAG_NAME),
    [selectedNode?.tags]
  );

  const nodeTagSuggestions = useMemo(() => {
    if (!nodeTagQuery) return [];
    return matchingTags(nodeAssignableTagOptions, nodeTagQuery.query);
  }, [nodeAssignableTagOptions, nodeTagQuery]);
  const nodeTagCreateTag = useMemo(() => {
    const normalized = normalizeTag(nodeTagQuery?.query ?? "");
    if (!normalized || normalized === "#") return null;
    if (normalized === DEFAULT_TAG_NAME || nodeAssignableTagOptions.includes(normalized)) return null;
    return normalized;
  }, [nodeAssignableTagOptions, nodeTagQuery?.query]);
  const wikiLinkNodes = useMemo(
    () => doc.nodes.filter((node) => node.id !== selectedNode?.id).map((node) => ({ id: node.id, title: node.title })),
    [doc.nodes, selectedNode?.id]
  );
  const wikiLinkOptions = useMemo(
    () => (wikiLinkQuery ? matchingNodeTitles(wikiLinkNodes, wikiLinkQuery.query) : []),
    [wikiLinkNodes, wikiLinkQuery]
  );
  const nodeTagOptions = useMemo(() => {
    const options = [];
    if (nodeTagCreateTag) options.push(nodeTagCreateTag);
    options.push(...nodeTagSuggestions);
    return options;
  }, [nodeTagCreateTag, nodeTagSuggestions]);
  const inspectorTagInputOptions = useMemo(() => {
    if (!selectedNode) return [];
    const matches = matchingTags(nodeAssignableTagOptions, inspectorTagInput).filter((tag) => !(selectedNode.tags ?? []).includes(tag));
    const normalized = normalizeTag(inspectorTagInput);
    if (!inspectorTagInput.trim() || !normalized || normalized === "#") {
      return matches;
    }
    if (normalized === DEFAULT_TAG_NAME || nodeAssignableTagOptions.includes(normalized) || (selectedNode.tags ?? []).includes(normalized)) {
      return matches;
    }
    return [normalized, ...matches];
  }, [inspectorTagInput, nodeAssignableTagOptions, selectedNode]);

  const styleTagOptions = useMemo(() => {
    const nonDefaultTags = allTagOptions.filter((tag) => tag !== DEFAULT_TAG_NAME);
    const matches = matchingTags(nonDefaultTags, styleTagQuery);
    const normalized = normalizeTag(styleTagQuery);
    if (!styleTagQuery.trim() || allTagOptions.includes(normalized)) {
      return [{ tag: DEFAULT_TAG_NAME, create: false }, ...matches.map((tag) => ({ tag, create: false }))];
    }
    return [{ tag: DEFAULT_TAG_NAME, create: false }, { tag: normalized, create: true }, ...matches.map((tag) => ({ tag, create: false }))];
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
      setStyleTagIndex(styleTagQuery.trim() ? Math.min(1, styleTagOptions.length - 1) : 0);
    }
  }, [styleTagIndex, styleTagOptions.length, styleTagQuery]);

  useEffect(() => {
    setStyleTagIndex(styleTagQuery.trim() ? Math.min(1, styleTagOptions.length - 1) : 0);
  }, [styleTagOptions.length, styleTagQuery]);

  useEffect(() => {
    if (inspectorTagInputOptions.length === 0) {
      setInspectorTagInputIndex(0);
    } else if (inspectorTagInputIndex >= inspectorTagInputOptions.length) {
      setInspectorTagInputIndex(0);
    }
  }, [inspectorTagInputIndex, inspectorTagInputOptions.length]);

  useEffect(() => {
    if (!selectedNode) {
      setStyleExplanationOpen(false);
      setStyleExplanationAnchor(null);
    }
  }, [selectedNode]);

  useEffect(() => {
    if (!styleExplanationOpen) return;
    const onWindowMouseDown = (event: MouseEvent): void => {
      const target = event.target as Node | null;
      if (styleExplanationRef.current?.contains(target)) return;
      setStyleExplanationOpen(false);
      setStyleExplanationAnchor(null);
    };
    const onWindowKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setStyleExplanationOpen(false);
        setStyleExplanationAnchor(null);
      }
    };
    window.addEventListener("mousedown", onWindowMouseDown);
    window.addEventListener("keydown", onWindowKeyDown);
    return () => {
      window.removeEventListener("mousedown", onWindowMouseDown);
      window.removeEventListener("keydown", onWindowKeyDown);
    };
  }, [styleExplanationOpen]);

  useLayoutEffect(() => {
    if (!styleExplanationOpen || !styleExplanationAnchor || !styleExplanationPopoverRef.current) return;
    const rect = styleExplanationPopoverRef.current.getBoundingClientRect();
    const nextAnchor = clampStyleExplanationAnchor(styleExplanationAnchor, { width: rect.width, height: rect.height });
    if (nextAnchor.left !== styleExplanationAnchor.left || nextAnchor.top !== styleExplanationAnchor.top) {
      setStyleExplanationAnchor(nextAnchor);
    }
  }, [styleExplanationAnchor, styleExplanationOpen, selectedNodeStyleExplanation.length]);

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

  const createLinkedNodeFromSelected = useCallback(
    (title: string): string | null => {
      if (!selectedNode) return null;
      const trimmed = title.trim();
      if (!trimmed) return null;
      const createdId = createNode(selectedNode.x + selectedNode.width + 80, selectedNode.y + 36);
      if (!createdId) return null;
      setNodeTitle(createdId, trimmed);
      selectSingle(selectedNode.id);
      return createdId;
    },
    [createNode, selectSingle, selectedNode, setNodeTitle]
  );

  const commitWikiLinkFromBody = useCallback(
    (currentText: string, optionIndex?: number): string => {
      if (!wikiLinkQuery) return currentText;
      const selected = wikiLinkOptions[optionIndex ?? wikiLinkIndex];
      const title = selected?.title ?? wikiLinkQuery.query.trim();
      if (!title) return currentText;
      if (!selected) {
        createLinkedNodeFromSelected(title);
      }
      const next = commitWikiLink(currentText, wikiLinkQuery, title);
      suppressNextWikiLinkQueryRef.current = true;
      setWikiLinkQuery(null);
      setWikiLinkAnchor(null);
      setWikiLinkIndex(0);
      return next.text;
    },
    [createLinkedNodeFromSelected, wikiLinkIndex, wikiLinkOptions, wikiLinkQuery]
  );

  useEffect(() => {
    if (!wikiLinkQuery) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (target && wikiLinkPopoverRef.current?.contains(target)) return;
      setWikiLinkQuery(null);
      setWikiLinkAnchor(null);
      setWikiLinkIndex(0);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [wikiLinkQuery]);

  const onNodeTextKeyDown = (field: "title" | "body", event: MarkdownBodyKeyEvent, currentText: string): void => {
    if (field === "body" && wikiLinkQuery) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (wikiLinkOptions.length > 0) {
          setWikiLinkIndex((value) => (value + 1) % wikiLinkOptions.length);
        }
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        if (wikiLinkOptions.length > 0) {
          setWikiLinkIndex((value) => (value - 1 + wikiLinkOptions.length) % wikiLinkOptions.length);
        }
        return;
      }
      if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
        event.preventDefault();
        setNodeBody(selectedNode!.id, commitWikiLinkFromBody(currentText));
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setWikiLinkQuery(null);
        setWikiLinkAnchor(null);
        setWikiLinkIndex(0);
        return;
      }
    }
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
    if (event.key === "Enter" || event.key === "Tab" || /[.,;:!?]/.test(event.key)) {
      event.preventDefault();
      const next = commitNodeTagFromField(field, currentText, event.key);
      if (field === "title") setNodeTitle(selectedNode!.id, next);
      else setNodeBody(selectedNode!.id, next);
    }
  };

  const commitInspectorInputTag = useCallback(
    (optionIndex?: number): void => {
      if (!selectedNode) return;
      const selected = inspectorTagInputOptions[optionIndex ?? inspectorTagInputIndex];
      const normalized = normalizeTag(selected ?? inspectorTagInput);
      if (!normalized || normalized === "#") return;
      addTagToNode(selectedNode.id, normalized);
      setInspectorAnimatedTag(normalized);
      window.setTimeout(() => setInspectorAnimatedTag((current) => (current === normalized ? null : current)), 260);
      setInspectorTagInput("");
      setInspectorTagInputIndex(0);
    },
    [addTagToNode, inspectorTagInput, inspectorTagInputIndex, inspectorTagInputOptions, selectedNode]
  );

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

  const styleTagOptionLabel = useCallback((tag: string, create: boolean): string => {
    if (create) return `Create ${tag}`;
    return tag === DEFAULT_TAG_NAME ? "default" : tag;
  }, []);

  const isInspectorTagSelected = useCallback(
    (tag: string): boolean => selectedNodeTags.includes(tag),
    [selectedNodeTags]
  );

  const selectedInspectorTagIndices = useMemo(() => {
    if (!selectedNode?.tags || selectedNodeTags.length === 0) return [];
    const selected = new Set(selectedNodeTags);
    return selectedNode.tags
      .map((tag, index) => ({ tag, index }))
      .filter((entry) => entry.tag !== DEFAULT_TAG_NAME && selected.has(entry.tag))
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

          <label className="inspector-checkbox">
            <input
              type="checkbox"
              data-testid="doc-hide-tag-preview"
              checked={Boolean(documentState?.hideTagPreview)}
              onChange={(event) => setDocumentViewSetting("hideTagPreview", event.target.checked)}
              disabled={isReadOnly}
            />
            Hide Tag Preview
          </label>
          <label className="inspector-checkbox">
            <input
              type="checkbox"
              data-testid="doc-hide-text-preview"
              checked={Boolean(documentState?.hideTextPreview)}
              onChange={(event) => setDocumentViewSetting("hideTextPreview", event.target.checked)}
              disabled={isReadOnly}
            />
            Hide Text Preview
          </label>
          <label className="inspector-checkbox">
            <input
              type="checkbox"
              data-testid="doc-hide-resize-corner"
              checked={Boolean(documentState?.hideResizeCorner)}
              onChange={(event) => setDocumentViewSetting("hideResizeCorner", event.target.checked)}
              disabled={isReadOnly}
            />
            Hide Resize Corner
          </label>
          <label className="inspector-checkbox">
            <input
              type="checkbox"
              data-testid="doc-style-tag-previews"
              checked={Boolean(documentState?.styleTagPreviews)}
              onChange={(event) => setDocumentViewSetting("styleTagPreviews", event.target.checked)}
              disabled={isReadOnly}
            />
            Style Tag Previews
          </label>
          <label className="inspector-checkbox">
            <input
              type="checkbox"
              data-testid="doc-show-multiple-emoji"
              checked={Boolean(documentState?.showMultipleEmoji)}
              onChange={(event) => setDocumentViewSetting("showMultipleEmoji", event.target.checked)}
              disabled={isReadOnly}
            />
            Show Multiple Emoji
          </label>
          <label className="inspector-checkbox">
            <input
              type="checkbox"
              data-testid="doc-show-line-breaks-in-text-preview"
              checked={Boolean(documentState?.showLineBreaksInTextPreview)}
              onChange={(event) => setDocumentViewSetting("showLineBreaksInTextPreview", event.target.checked)}
              disabled={isReadOnly}
            />
            Show Line Breaks in Text Preview
          </label>
          <label className="inspector-checkbox">
            <input
              type="checkbox"
              data-testid="doc-always-show-body-links"
              checked={Boolean(documentState?.alwaysShowBodyLinks)}
              onChange={(event) => setDocumentViewSetting("alwaysShowBodyLinks", event.target.checked)}
              disabled={isReadOnly}
            />
            Always Show Body Links
          </label>
        </section>
      ) : null}

      {activeTab === "node" ? (
        <section className="inspector-section" data-testid="inspector-node" onKeyDownCapture={handleDocumentUndoCapture}>
          {selectedNode ? (
            <>
              <NodeEditorSurface
                className="inspector-node-editor-surface"
                title={selectedNode.title}
                titleTestId="inspector-title"
                titleClassName="title-area title-area-inline"
                titleDisplayClassName="title-area-display"
                titleEditing={inspectorTitleEditing}
                titleAutoFocus={inspectorTitleEditing}
                onTitleDisplayClick={() => setInspectorTitleEditing(true)}
                onTitleChange={(value, caret, element) => {
                  const query = findTagQuery(value, caret);
                  setNodeTagQuery(query ? { field: "title", ...query } : null);
                  setNodeTagAnchor(query ? textareaCaretClientRect(element, caret) : null);
                  if (inspectorTitleHistoryNodeRef.current !== selectedNode.id) {
                    beginHistoryTransaction();
                    inspectorTitleHistoryNodeRef.current = selectedNode.id;
                  }
                  setNodeTitle(selectedNode.id, value);
                }}
                onTitleKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.blur();
                    return;
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setInspectorTitleEditing(false);
                    return;
                  }
                  if (event.key === "Tab" && !event.shiftKey) {
                    event.preventDefault();
                    if (nodeTagQuery?.field === "title") {
                      const next = commitNodeTagFromField("title", selectedNode.title, event.key);
                      setNodeTitle(selectedNode.id, next);
                    }
                    setInspectorTitleEditing(false);
                    onRequestBodyFocus?.();
                    return;
                  }
                  onNodeTextKeyDown("title", event as unknown as MarkdownBodyKeyEvent, selectedNode.title);
                }}
                onTitleBlur={(value) => {
                  let nextTitle = value;
                  if (nodeTagQuery?.field === "title") {
                    nextTitle = commitNodeTagFromField("title", value);
                  }
                  setNodeTagAnchor(null);
                  const trimmed = nextTitle.trim();
                  setNodeTitle(selectedNode.id, trimmed);
                  setInspectorTitleEditing(false);
                  if (inspectorTitleHistoryNodeRef.current === selectedNode.id) {
                    inspectorTitleHistoryNodeRef.current = null;
                    endHistoryTransaction();
                  }
                }}
                titleStyle={{
                  textAlign: normalizeTextAlign(selectedNodeStyleEffective.titleJustification),
                  fontFamily: selectedNodeStyleEffective.titleFont ?? selectedNodeStyleEffective.font ?? "inherit",
                  fontSize: `${INSPECTOR_TITLE_FONT_SIZE_PX}px`,
                  lineHeight: 1.24
                }}
                titleDisplayStyle={{
                  textAlign: normalizeTextAlign(selectedNodeStyleEffective.titleJustification),
                  fontFamily: selectedNodeStyleEffective.titleFont ?? selectedNodeStyleEffective.font ?? "inherit",
                  fontSize: `${INSPECTOR_TITLE_FONT_SIZE_PX}px`,
                  lineHeight: 1.24
                }}
                body={selectedNode.body}
                wikiLinkNodes={doc.nodes.map((node) => ({ id: node.id, title: node.title }))}
                onNavigateWikiLink={(targetId) => {
                  window.dispatchEvent(new CustomEvent(FOCUS_NODE_EVENT, { detail: { nodeId: targetId } }));
                }}
                bodyEditorRef={bodyEditorRef}
                bodyTestId="inspector-body"
                bodyClassName="node-body-popover-editor body-area"
                onBodyChange={(value, caret) => {
                  const query = findTagQuery(value, caret);
                  const suppressWikiQuery = suppressNextWikiLinkQueryRef.current;
                  if (suppressWikiQuery) {
                    suppressNextWikiLinkQueryRef.current = false;
                  }
                  const wikiQuery = suppressWikiQuery ? null : findWikiLinkQuery(value, caret);
                  const anchor = bodyEditorRef.current?.getCursorClientRect(caret) ?? null;
                  setNodeTagQuery(query ? { field: "body", ...query } : null);
                  setNodeTagAnchor(query ? anchor : null);
                  setWikiLinkQuery(wikiQuery);
                  setWikiLinkAnchor(wikiQuery ? anchor : null);
                  if (wikiQuery) setWikiLinkIndex(0);
                  if (inspectorBodyHistoryNodeRef.current !== selectedNode.id) {
                    beginHistoryTransaction();
                    inspectorBodyHistoryNodeRef.current = selectedNode.id;
                  }
                  setNodeBody(selectedNode.id, value);
                }}
                onBodyKeyDown={(event, currentText) => onNodeTextKeyDown("body", event, currentText)}
                onBodyBlur={(currentText) => {
                  let nextBody = currentText;
                  if (wikiLinkQuery) {
                    nextBody = commitWikiLinkFromBody(nextBody);
                  }
                  if (nodeTagQuery?.field === "body") {
                    nextBody = commitNodeTagFromField("body", nextBody);
                  }
                  setNodeTagAnchor(null);
                  setWikiLinkAnchor(null);
                  setNodeBody(selectedNode.id, nextBody.trim());
                  if (inspectorBodyHistoryNodeRef.current === selectedNode.id) {
                    inspectorBodyHistoryNodeRef.current = null;
                    endHistoryTransaction();
                  }
                }}
                disabled={isReadOnly}
                bodyStyle={{
                  fontFamily:
                    selectedNodeStyleEffective.textFont ??
                    selectedNodeStyleEffective.titleFont ??
                    selectedNodeStyleEffective.font ??
                    "inherit"
                }}
                overlay={
                  wikiLinkQuery ? (
                    <div
                      ref={wikiLinkPopoverRef}
                      className="tag-suggest-popover tag-suggest-inline"
                      data-testid="wiki-link-suggestions-inspector"
                      onWheelCapture={(event) => {
                        event.stopPropagation();
                      }}
                      style={
                        wikiLinkAnchor
                          ? {
                              left: wikiLinkAnchor.left,
                              top: wikiLinkAnchor.top + wikiLinkAnchor.height + 4
                            }
                          : undefined
                      }
                    >
                      {(wikiLinkOptions.length > 0 ? wikiLinkOptions : [{ id: "__create__", title: wikiLinkQuery.query.trim() }]).map((node, index) => {
                        const isCreate = node.id === "__create__";
                        return (
                          <button
                            type="button"
                            key={`${node.id}-${node.title}`}
                            className={`${index === wikiLinkIndex ? "active" : ""}${isCreate ? " create-option" : ""}`}
                            onMouseDown={(event) => {
                              event.preventDefault();
                              const next = commitWikiLinkFromBody(selectedNode.body, index);
                              setNodeBody(selectedNode.id, next);
                            }}
                          >
                            {isCreate ? `Create node "${node.title}"` : node.title}
                          </button>
                        );
                      })}
                    </div>
                  ) : nodeTagQuery ? (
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
                            const next = commitNodeTagFromField(
                              nodeTagQuery.field,
                              nodeTagQuery.field === "title" ? selectedNode.title : selectedNode.body
                            );
                            if (nodeTagQuery.field === "title") setNodeTitle(selectedNode.id, next);
                            else setNodeBody(selectedNode.id, next);
                          }}
                        >
                          {nodeTagCreateTag === tag ? `Create ${tag}` : tag}
                        </button>
                      ))}
                    </div>
                  ) : null
                }
                footer={
                  <div className="inspector-node-tags-block" data-testid="inspector-node-tags" ref={styleExplanationRef}>
                    <div className="node-style-explain-toolbar">
                      <div className="inspector-node-tags-row">
                      {visibleSelectedNodeTagEntries.map(({ tag, rawIndex }) => (
                        <span
                          key={`${selectedNode.id}-${tag}-${rawIndex}`}
                          data-inspector-tag-index={rawIndex}
                    className={`tag-chip node-tag-popover-chip${isInspectorTagSelected(tag) ? " selected" : ""}${inspectorAnimatedTag === tag ? " animate-in" : ""}${inspectorTagShiftClass(rawIndex)}`}
                      style={
                        styleTagPreviews
                        ? styleTagPreviewChipStyle(
                            tag,
                            isInspectorTagSelected(tag),
                            rawStyleByTag,
                            defaultStyleProps,
                            selectedNodeStyleEffective,
                            inspectorChipTheme
                          )
                        : isInspectorTagSelected(tag)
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
                            if ((event.target as HTMLElement).closest(".node-tag-popover-chip-remove")) return;
                            window.dispatchEvent(new CustomEvent<string>(TAG_SELECTION_SURFACE_EVENT, { detail: "inspector" }));
                            if (event.shiftKey || event.metaKey || event.ctrlKey) {
                              setSelectedNodeTags((current) =>
                                current.includes(tag) ? current.filter((entry) => entry !== tag) : [...current, tag]
                              );
                              return;
                            }
                            setSelectedNodeTags([tag]);
                          }}
                          onDoubleClick={() => {
                            setSelectedTag(tag);
                            onTabChange("tags");
                          }}
                          onMouseDown={(event) => {
                            if ((event.target as HTMLElement).closest(".node-tag-popover-chip-remove")) return;
                            event.preventDefault();
                            const movingIndices =
                              isInspectorTagSelected(tag) && selectedInspectorTagIndices.length > 1 ? selectedInspectorTagIndices : [rawIndex];
                            pendingNodeTagDragRef.current = {
                              fromIndex: rawIndex,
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
                          <span>{tagChipLabel(tag, resolvedStyleByTag, styleTagPreviews)}</span>
                          <button
                            type="button"
                            className="node-tag-popover-chip-remove"
                            onPointerDown={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              removeTagFromNode(selectedNode.id, tag);
                            }}
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                            }}
                            aria-label={`Remove ${tag}`}
                          >
                            x
                          </button>
                        </span>
                      ))}
                      </div>
                          <button
                            type="button"
                            className={`node-style-explain-button${styleExplanationOpen ? " active" : ""}`}
                            data-testid="inspector-node-explain-button"
                            aria-label="Show style sources"
                            onMouseDown={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              const rect = event.currentTarget.getBoundingClientRect();
                              setStyleExplanationAnchor(computeStyleExplanationAnchor(rect));
                              setStyleExplanationOpen((value) => !value);
                            }}
                          >
                            ?
                          </button>
                    </div>
                    {styleExplanationOpen ? (
                      <div
                        className="node-style-explain-popover"
                        data-testid="inspector-node-explain-panel"
                        ref={styleExplanationPopoverRef}
                        style={styleExplanationAnchor ? { left: styleExplanationAnchor.left, top: styleExplanationAnchor.top } : undefined}
                      >
                        {selectedNodeStyleExplanation.length > 0 ? (
                          selectedNodeStyleExplanation.map((entry) => (
                            <div key={entry.label} className="inspector-node-explain-row">
                              <span className="inspector-node-explain-label">{entry.label}</span>
                              <div className="inspector-node-explain-sources">
                                {entry.tags.map((tag) => (
                                  <button
                                    key={`${entry.label}-${tag}`}
                                    type="button"
                                    className="inspector-node-explain-tag"
                                    onClick={() => {
                                      setStyleExplanationOpen(false);
                                      setSelectedTag(tag);
                                      onTabChange("tags");
                                    }}
                                  >
                                    {tag}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))
                        ) : (
                          <div className="inspector-node-explain-empty">All current node styling is falling back to the default style.</div>
                        )}
                      </div>
                    ) : null}
                    <div className="node-tag-popover-input-wrap inspector-tag-input-wrap">
                      <span className="node-tag-popover-input-prefix" aria-hidden="true">
                        #
                      </span>
                      <input
                        className="node-tag-input"
                        data-testid="inspector-tag-input"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-gramm="false"
                        placeholder="Select or create tags"
                        value={inspectorTagInput}
                        onFocus={() => setInspectorTagInputFocused(true)}
                        onBlur={() => {
                          window.setTimeout(() => setInspectorTagInputFocused(false), 0);
                        }}
                        onChange={(event) => {
                          setInspectorTagInput(event.currentTarget.value.replace(/^#+/, ""));
                          setInspectorTagInputIndex(0);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "ArrowDown") {
                            event.preventDefault();
                            if (inspectorTagInputOptions.length > 0) {
                              setInspectorTagInputIndex((value) => (value + 1) % inspectorTagInputOptions.length);
                            }
                            return;
                          }
                          if (event.key === "ArrowUp") {
                            event.preventDefault();
                            if (inspectorTagInputOptions.length > 0) {
                              setInspectorTagInputIndex(
                                (value) => (value - 1 + inspectorTagInputOptions.length) % inspectorTagInputOptions.length
                              );
                            }
                            return;
                          }
                          if (event.key === "Enter" || event.key === "Tab") {
                            event.preventDefault();
                            commitInspectorInputTag();
                          }
                        }}
                      />
                      {inspectorTagInputFocused ? (
                        <div className="tag-suggest-popover inspector-tag-suggest inspector-tag-suggest-input" data-testid="inspector-tag-options">
                          {inspectorTagInputOptions.length > 0 ? (
                            inspectorTagInputOptions.map((tag, index) => {
                              const isCreate = normalizeTag(inspectorTagInput) === tag && !allTagOptions.includes(tag);
                              return (
                                <button
                                  type="button"
                                  key={tag}
                                  className={`${index === inspectorTagInputIndex ? "active" : ""}${isCreate ? " create-option" : ""}`}
                                  onMouseEnter={() => {
                                    setInspectorTagInputIndex(index);
                                  }}
                                  onMouseDown={(event) => {
                                    event.preventDefault();
                                    commitInspectorInputTag(index);
                                  }}
                                >
                                  {isCreate ? `Create ${tag}` : tag}
                                </button>
                              );
                            })
                          ) : (
                            <div className="node-tag-popover-empty">No matching tags</div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  </div>
                }
              />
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
          onKeyDownCapture={handleDocumentUndoCapture}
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
                    className="node-tag-input"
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
                      <Fragment key={`${option.tag}-${option.create ? "create" : "existing"}`}>
                        {index === 1 ? <div className="style-tag-options-divider" aria-hidden="true" /> : null}
                        <button
                          type="button"
                          className={index === styleTagIndex ? "active" : ""}
                          data-testid={index === styleTagIndex ? "style-tag-option-active" : undefined}
                          onClick={() => commitStyleTagSelection(option.tag)}
                        >
                          <span>{styleTagOptionLabel(option.tag, option.create)}</span>
                          {!option.create && option.tag !== DEFAULT_TAG_NAME && !tagsInUse.has(option.tag) ? (
                            <span className="style-tag-option-unused">unused</span>
                          ) : null}
                        </button>
                      </Fragment>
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
          </div>
          <div className="tag-membership-row">
            <button
              type="button"
              data-testid="style-apply-tag"
              onClick={() => addTagToNodes(selectedIds, selectedTag)}
              disabled={!canApplySelectedTagToNodes}
              title={
                isDefaultTag
                  ? "Default cannot be applied to nodes."
                  : selectedIds.length === 0
                    ? "Select one or more nodes to apply this tag."
                    : `Apply ${selectedTag} to ${selectedIds.length} selected node${selectedIds.length === 1 ? "" : "s"}.`
              }
            >
              {selectedIds.length > 0 ? `Apply to ${selectedIds.length} Selected` : "Apply to Selected"}
            </button>
            <button
              type="button"
              data-testid="style-remove-tag-from-selected"
              onClick={() => removeTagFromNodes(selectedIds, selectedTag)}
              disabled={!canRemoveSelectedTagFromNodes}
              title={
                isDefaultTag
                  ? "Default cannot be removed from nodes."
                  : selectedIds.length === 0
                    ? "Select one or more nodes to remove this tag."
                    : `Remove ${selectedTag} from ${selectedIds.length} selected node${selectedIds.length === 1 ? "" : "s"}.`
              }
            >
              {selectedIds.length > 0 ? `Remove from ${selectedIds.length} Selected` : "Remove from Selected"}
            </button>
          </div>
          <div className="tag-danger-row">
            <button
              type="button"
              data-testid="style-remove-tag"
              className="danger-button"
              onClick={confirmRemoveTagStyle}
              disabled={isReadOnly || selectedTag === DEFAULT_TAG_NAME}
            >
              Delete Tag…
            </button>
            <span className="tag-danger-copy">
              {selectedTagUsageCount > 0
                ? `Removes ${selectedTag} from ${selectedTagUsageCount} node${selectedTagUsageCount === 1 ? "" : "s"} and deletes it.`
                : "Deletes this tag definition from the document."}
            </span>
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

          <label htmlFor="tag-title-font-color">Title Font Color</label>
          <div className={`row-inline ${!isDefaultTag && !hasOwn("titleColor") ? "inherited" : ""}`}>
            <input
              id="tag-title-font-color"
              data-testid="style-prop-title-color"
              type="color"
              value={safeColor(selectedStyleOwn.titleColor ?? selectedStyleOwn.color ?? selectedStyleEffective.titleColor ?? selectedStyleEffective.color)}
              onChange={(event) => setStyleProp(selectedTag, "titleColor", event.target.value)}
              disabled={isReadOnly}
            />
            {hasOwn("titleColor") ? (
              <button type="button" onClick={() => setStyleProp(selectedTag, "titleColor", "")} disabled={isReadOnly || isDefaultTag}>
                clear
              </button>
            ) : (
              <span />
            )}
          </div>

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

          <label htmlFor="tag-text-font-color">Text Font Color</label>
          <div className={`row-inline ${!isDefaultTag && !hasOwn("color") ? "inherited" : ""}`}>
            <input
              id="tag-text-font-color"
              data-testid="style-prop-text-color"
              type="color"
              value={safeColor(selectedStyleOwn.color ?? selectedStyleEffective.color)}
              onChange={(event) => setStyleProp(selectedTag, "color", event.target.value)}
              disabled={isReadOnly}
            />
            {hasOwn("color") ? (
              <button type="button" onClick={() => setStyleProp(selectedTag, "color", "")} disabled={isReadOnly || isDefaultTag}>
                clear
              </button>
            ) : (
              <span />
            )}
          </div>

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

          <label htmlFor="tag-sticker">Emoji</label>
          <div className={`emoji-picker-row ${!isDefaultTag && !hasOwn("sticker") ? "inherited" : ""}`}>
            <input
              id="tag-sticker"
              data-testid="style-prop-emoji"
              value={selectedStyleOwn.sticker ?? ""}
              placeholder={!isDefaultTag ? "inherit or select emoji" : "Select emoji"}
              title="Select an emoji from the picker."
              readOnly
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                if (!emojiPickerOpen) {
                  updateEmojiPickerAnchor((event.currentTarget as HTMLInputElement).getBoundingClientRect());
                }
                setEmojiPickerOpen((value) => !value);
              }}
              disabled={isReadOnly}
            />
            <div className="row-actions">
              <button
                ref={emojiPickerButtonRef}
                type="button"
                className={`emoji-picker-button${emojiPickerOpen ? " active" : ""}`}
                data-testid="style-prop-emoji-picker"
                onClick={(event) => {
                  if (!emojiPickerOpen) {
                    updateEmojiPickerAnchor(event.currentTarget.getBoundingClientRect());
                  }
                  setEmojiPickerOpen((value) => !value);
                }}
                disabled={isReadOnly}
                aria-label="Open emoji picker"
              >
                😀
              </button>
              {hasOwn("sticker") ? (
                <button type="button" onClick={() => setStyleProp(selectedTag, "sticker", "")} disabled={isReadOnly || isDefaultTag}>
                  clear
                </button>
              ) : null}
            </div>
            {emojiPickerOpen && emojiPickerAnchor ? (
              <div
                ref={emojiPickerPopoverRef}
                className="emoji-picker-popover"
                data-testid="style-prop-emoji-popover"
                style={{ left: emojiPickerAnchor.left, top: emojiPickerAnchor.top, width: emojiPickerAnchor.width }}
              >
                <div ref={emojiPickerMountRef} className="emoji-picker-host" />
              </div>
            ) : null}
          </div>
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
  const rawByTag = resolveRawStylePropsByTag(styles);
  const byTag = resolveStylePropsByTag(styles);

  const resolved: Record<string, string> = {};
  Object.assign(resolved, DEFAULT_TAG_STYLE_PROPS, byTag.get(DEFAULT_TAG_NAME) ?? {});
  const effectiveTags = effectiveNodeTags(node);
  const tags = effectiveTags.length > 0 ? effectiveTags : [DEFAULT_TAG_NAME];
  for (let i = tags.length - 1; i >= 0; i -= 1) {
    const tag = tags[i];
    if (tag === DEFAULT_TAG_NAME) continue;
    const props = rawByTag.get(tag);
    if (!props) continue;
    for (const [key, value] of Object.entries(props)) {
      if (!isExplicitStyleValue(value)) continue;
      resolved[key] = value;
    }
  }
  return resolved;
}

function resolveRawStylePropsByTag(styles: Array<{ name: string; props: Record<string, string> }>): Map<string, Record<string, string>> {
  const byTag = new Map<string, Record<string, string>>();
  for (const style of styles) {
    if (!style.name.startsWith("#")) continue;
    byTag.set(style.name, { ...(byTag.get(style.name) ?? {}), ...style.props });
  }
  return byTag;
}

function resolveStylePropsByTag(styles: Array<{ name: string; props: Record<string, string> }>): Map<string, Record<string, string>> {
  const rawByTag = resolveRawStylePropsByTag(styles);
  const byTag = new Map<string, Record<string, string>>();
  const defaults = { ...DEFAULT_TAG_STYLE_PROPS, ...(rawByTag.get(DEFAULT_TAG_NAME) ?? {}) };
  byTag.set(DEFAULT_TAG_NAME, defaults);
  for (const [tag, props] of rawByTag) {
    const resolved = { ...defaults };
    for (const [key, value] of Object.entries(props)) {
      if (!isExplicitStyleValue(value)) continue;
      resolved[key] = value;
    }
    byTag.set(tag, resolved);
  }
  return byTag;
}

function isExplicitStyleValue(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 && normalized !== "default";
}

function parseHexColor(value: string | undefined): { r: number; g: number; b: number } | null {
  if (!value || value === "transparent") return null;
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) return null;
  return {
    r: Number.parseInt(value.slice(1, 3), 16),
    g: Number.parseInt(value.slice(3, 5), 16),
    b: Number.parseInt(value.slice(5, 7), 16)
  };
}

function relativeLuminance(color: { r: number; g: number; b: number }): number {
  return (0.299 * color.r + 0.587 * color.g + 0.114 * color.b) / 255;
}

function contrastRatio(a: string | undefined, b: string | undefined): number {
  const ca = parseHexColor(a);
  const cb = parseHexColor(b);
  if (!ca || !cb) return 99;
  const l1 = relativeLuminance(ca);
  const l2 = relativeLuminance(cb);
  const high = Math.max(l1, l2);
  const low = Math.min(l1, l2);
  return (high + 0.05) / (low + 0.05);
}

function styleTagPreviewChipStyle(
  tag: string,
  selected: boolean,
  rawByTag: Map<string, Record<string, string>>,
  defaultStyleProps: Record<string, string>,
  winningNodeStyle: Record<string, string>,
  fallbackTheme: ReturnType<typeof chipThemeForNodeFill>
): CSSProperties {
  const tagRaw = rawByTag.get(tag) ?? {};
  const resolvePreviewValue = (key: string): string | undefined => {
    const own = tagRaw[key];
    if (!isExplicitStyleValue(own)) {
      return winningNodeStyle[key];
    }
    return own;
  };

  const resolvedBg = resolvePreviewValue("bg");
  const resolvedBorderColor = resolvePreviewValue("border");
  const resolvedBorderStyle = resolvePreviewValue("borderStyle");
  const resolvedTitleFont = resolvePreviewValue("titleFont");
  const resolvedTitleColor = resolvePreviewValue("titleColor") ?? resolvePreviewValue("color");

  const bg = resolvedBg && resolvedBg !== "transparent" ? resolvedBg : fallbackTheme.bg;
  const borderColor = resolvedBorderColor && resolvedBorderColor !== "transparent" ? resolvedBorderColor : fallbackTheme.border;
  const requestedBorderStyle = resolvedBorderStyle && resolvedBorderStyle.trim().length > 0 ? resolvedBorderStyle : "solid";
  const borderStyle = ["solid", "dashed", "dotted", "double"].includes(requestedBorderStyle) ? requestedBorderStyle : "solid";
  const fontFamily = resolvedTitleFont && resolvedTitleFont.trim().length > 0 ? resolvedTitleFont : "inherit";
  const desiredTextColor =
    resolvedTitleColor && /^#[0-9a-fA-F]{6}$/.test(resolvedTitleColor) ? resolvedTitleColor : fallbackTheme.text;
  const textColor = contrastRatio(bg, desiredTextColor) < 2.8 ? fallbackTheme.text : desiredTextColor;
  return {
    background: selected ? (bg === fallbackTheme.bg ? fallbackTheme.selectedBg : bg) : bg,
    borderColor,
    borderStyle,
    color: textColor,
    fontFamily,
    boxShadow: selected ? "inset 0 0 0 2px #2563eb" : undefined
  };
}

function resolvedStickerForTag(resolvedByTag: Map<string, Record<string, string>>, tag: string): string {
  const sticker = resolvedByTag.get(tag)?.sticker?.trim() ?? "";
  return sticker.length > 0 ? sticker : "";
}

function tagChipLabel(tag: string, resolvedByTag: Map<string, Record<string, string>>, styleTagPreviews: boolean): string {
  if (!styleTagPreviews) return tag;
  const sticker = resolvedStickerForTag(resolvedByTag, tag);
  return sticker ? `${sticker} ${tag}` : tag;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
