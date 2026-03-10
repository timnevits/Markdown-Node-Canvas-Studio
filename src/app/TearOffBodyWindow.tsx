import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { NodeEditorSurface } from "../components/NodeEditorSurface";
import { applyTagCommitWithCursor, findTagQuery, matchingTags } from "../domain/tagInput";
import { textareaCaretClientRect, type CaretClientRect } from "../domain/caret";
import { chipThemeForNodeFill } from "../domain/chipTheme";
import { DEFAULT_TAG_NAME, DEFAULT_TAG_STYLE_PROPS } from "../domain/defaultStyle";
import { clampStyleExplanationAnchor, computeStyleExplanationAnchor, resolveNodeStyleExplanation } from "../domain/styleExplanation";
import {
  appendBodyEditorDebugLog,
  emitTauriEvent,
  hasTauriRuntime,
  listenTauriEvent,
  takeBodyEditorBootstrap,
  type TearOffBodyUpdatePayload,
  type TearOffEditSessionPayload,
  type TearOffTagsUpdatePayload,
  type TearOffTitleUpdatePayload,
  type TearOffClosedPayload,
  type TearOffRequestPayload,
  type TearOffStatePayload
} from "../domain/tauriBridge";
import type { MarkdownBodyEditorHandle, MarkdownBodyKeyEvent } from "../components/MarkdownBodyEditor";
import type { MncLegacyRule, MncNode, MncStyle } from "../domain/types";

const REQUEST_EVENT = "mnc://tearoff/request-state";
const STATE_EVENT = "mnc://tearoff/state";
const UPDATE_EVENT = "mnc://tearoff/update-body";
const UPDATE_TITLE_EVENT = "mnc://tearoff/update-title";
const UPDATE_TAGS_EVENT = "mnc://tearoff/update-tags";
const BEGIN_EDIT_EVENT = "mnc://tearoff/begin-edit";
const END_EDIT_EVENT = "mnc://tearoff/end-edit";
const CLOSED_EVENT = "mnc://tearoff/closed";
const TEAROFF_BUS_CHANNEL = "mnc-tearoff-bus-v1";
const INSPECTOR_TITLE_FONT_SIZE_PX = 28;
const TAG_CHIP_DRAG_START_DISTANCE = 4;
const FOCUS_NODE_EVENT = "mnc:focus-node";

type TearOffBusMessage =
  | { kind: "request-state"; nodeId: string; requesterLabel: string }
  | {
      kind: "state";
      nodeId: string;
      title: string;
      body: string;
      exists: boolean;
      nodeBg?: string;
      textFont?: string;
      titleFont?: string;
      tags?: string[];
      allTags?: string[];
      allNodes?: Array<{ id: string; title: string }>;
      styles?: MncStyle[];
      rules?: MncLegacyRule[];
      styleTagPreviews?: boolean;
      requesterLabel: string;
    }
  | { kind: "update-body"; nodeId: string; body: string }
  | { kind: "update-title"; nodeId: string; title: string }
  | { kind: "update-tags"; nodeId: string; tags: string[] }
  | { kind: "begin-edit"; nodeId: string; field: "title" | "body"; requesterLabel: string }
  | { kind: "end-edit"; nodeId: string; field: "title" | "body"; requesterLabel: string }
  | { kind: "closed"; nodeId: string; requesterLabel: string };

function normalizeTag(value: string): string | null {
  const stripped = value.replace(/^#+/, "").replace(/\s+/g, "");
  if (!stripped) return null;
  return `#${stripped}`;
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function TearOffBodyWindow() {
  const query = useMemo(() => new URLSearchParams(window.location.search), []);
  const nodeId = query.get("nodeId") ?? "";
  const mainLabel = query.get("mainLabel") ?? "main";
  const selfLabel = query.get("selfLabel") ?? "unknown-tearoff";
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [exists, setExists] = useState(true);
  const [textFont, setTextFont] = useState<string>("inherit");
  const [titleFont, setTitleFont] = useState<string>("inherit");
  const [nodeBg, setNodeBg] = useState<string>("");
  const [tags, setTags] = useState<string[]>([]);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [allNodes, setAllNodes] = useState<Array<{ id: string; title: string }>>([]);
  const [styles, setStyles] = useState<MncStyle[]>([]);
  const [rules, setRules] = useState<MncLegacyRule[]>([]);
  const [styleTagPreviews, setStyleTagPreviews] = useState(false);
  const [styleExplanationOpen, setStyleExplanationOpen] = useState(false);
  const [styleExplanationAnchor, setStyleExplanationAnchor] = useState<{ left: number; top: number } | null>(null);
  const [titleEditing, setTitleEditing] = useState(false);
  const [nodeTagQuery, setNodeTagQuery] = useState<{ field: "title" | "body"; start: number; end: number; query: string } | null>(null);
  const [nodeTagIndex, setNodeTagIndex] = useState(0);
  const [nodeTagAnchor, setNodeTagAnchor] = useState<CaretClientRect | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [tagInputFocused, setTagInputFocused] = useState(false);
  const [tagInputIndex, setTagInputIndex] = useState(0);
  const [tagInputSuggestStyle, setTagInputSuggestStyle] = useState<CSSProperties | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tearoffTagDrag, setTearoffTagDrag] = useState<{
    tag: string;
    fromIndex: number;
    hoverIndex: number;
    movingIndices: number[];
    clientX: number;
    clientY: number;
  } | null>(null);

  const closeEmittedRef = useRef(false);
  const receivedStateRef = useRef(false);
  const isHydratedRef = useRef(false);
  const lastSyncedBodyRef = useRef("");
  const lastSyncedTitleRef = useRef("");
  const lastSyncedTagsRef = useRef<string[]>([]);
  const allTagsRef = useRef<string[]>([]);
  const allNodesRef = useRef<Array<{ id: string; title: string }>>([]);
  const existsRef = useRef(true);
  const textFontRef = useRef("inherit");
  const titleFontRef = useRef("inherit");
  const nodeBgRef = useRef("");
  const stylesRef = useRef<MncStyle[]>([]);
  const rulesRef = useRef<MncLegacyRule[]>([]);
  const styleTagPreviewsRef = useRef(false);
  const tearOffBusRef = useRef<BroadcastChannel | null>(null);
  const bodyEditorRef = useRef<MarkdownBodyEditorHandle | null>(null);
  const titleTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const tagInputRef = useRef<HTMLInputElement | null>(null);
  const styleExplanationPopoverRef = useRef<HTMLDivElement | null>(null);
  const tearoffTagDragRef = useRef<typeof tearoffTagDrag>(null);
  const titleEditSessionActiveRef = useRef(false);
  const bodyEditSessionActiveRef = useRef(false);
  const pendingTearoffTagDragRef = useRef<{
    fromIndex: number;
    movingIndices: number[];
    tag: string;
    startClientX: number;
    startClientY: number;
  } | null>(null);
  const styleExplanationRef = useRef<HTMLDivElement | null>(null);

  existsRef.current = exists;
  textFontRef.current = textFont;
  titleFontRef.current = titleFont;
  nodeBgRef.current = nodeBg;
  allTagsRef.current = allTags;
  allNodesRef.current = allNodes;
  stylesRef.current = styles;
  rulesRef.current = rules;
  styleTagPreviewsRef.current = styleTagPreviews;
  const visibleTags = useMemo(() => tags.filter((tag) => tag !== DEFAULT_TAG_NAME), [tags]);
  const visibleAllTags = useMemo(() => allTags.filter((tag) => tag !== DEFAULT_TAG_NAME), [allTags]);
  const rawStyleByTag = useMemo(() => resolveRawStylePropsByTag(styles, rules), [rules, styles]);
  const resolvedStyleByTag = useMemo(() => resolveStylePropsByTag(styles, rules), [rules, styles]);
  const nodeStyleProps = useMemo(
    () => resolveNodeStyleProps({ id: nodeId, title, body, x: 0, y: 0, width: 0, height: 0, tags }, styles, rules),
    [body, nodeId, rules, styles, tags, title]
  );
  const styleExplanation = useMemo(
    () => resolveNodeStyleExplanation({ id: nodeId, title, body, x: 0, y: 0, width: 0, height: 0, tags }, rawStyleByTag, false),
    [body, nodeId, rawStyleByTag, tags, title]
  );

  const nodeTagOptions = useMemo(() => {
    if (!nodeTagQuery) return [];
    const matches = matchingTags(visibleAllTags, nodeTagQuery.query).filter((tag) => !visibleTags.includes(tag));
    const normalized = normalizeTag(nodeTagQuery.query);
    if (!normalized) return matches;
    if (normalized !== DEFAULT_TAG_NAME && !visibleTags.includes(normalized) && !matches.includes(normalized)) {
      return [normalized, ...matches];
    }
    return matches;
  }, [nodeTagQuery, visibleAllTags, visibleTags]);

  const nodeTagCreateTag = useMemo(() => {
    if (!nodeTagQuery) return null;
    const normalized = normalizeTag(nodeTagQuery.query);
    if (!normalized || normalized === DEFAULT_TAG_NAME || visibleTags.includes(normalized) || visibleAllTags.includes(normalized)) return null;
    return normalized;
  }, [nodeTagQuery, visibleAllTags, visibleTags]);

  const tagInputOptions = useMemo(() => {
    const matches = matchingTags(visibleAllTags, tagInput).filter((tag) => !visibleTags.includes(tag));
    const normalized = normalizeTag(tagInput);
    if (!normalized) return matches;
    if (normalized !== DEFAULT_TAG_NAME && !visibleTags.includes(normalized) && !matches.includes(normalized)) {
      return [normalized, ...matches];
    }
    return matches;
  }, [tagInput, visibleAllTags, visibleTags]);
  const chipTheme = useMemo(() => chipThemeForNodeFill(nodeBg), [nodeBg]);

  useEffect(() => {
    tearoffTagDragRef.current = tearoffTagDrag;
  }, [tearoffTagDrag]);

  useEffect(() => {
    setSelectedTags((current) => current.filter((tag) => visibleTags.includes(tag)));
  }, [visibleTags]);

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
  }, [styleExplanationAnchor, styleExplanationOpen, styleExplanation.length]);

  const reorderedTags = useCallback((fromIndices: number[], toIndex: number): string[] | null => {
    if (visibleTags.length < 2 || fromIndices.length === 0) return null;
    const normalizedFrom = [...new Set(fromIndices)]
      .filter((index) => index >= 0 && index < visibleTags.length)
      .sort((a, b) => a - b);
    if (normalizedFrom.length === 0) return null;

    const minFrom = normalizedFrom[0];
    const maxFrom = normalizedFrom[normalizedFrom.length - 1];
    if (toIndex >= minFrom && toIndex <= maxFrom) return null;

    const selectedSet = new Set(normalizedFrom);
    const moved = normalizedFrom.map((index) => visibleTags[index]);
    const remaining = visibleTags.filter((_, index) => !selectedSet.has(index));

    let insertAt = toIndex;
    if (toIndex > maxFrom) {
      const removedBeforeOrAtTarget = normalizedFrom.filter((index) => index <= toIndex).length;
      insertAt = toIndex - removedBeforeOrAtTarget + 1;
    } else {
      const removedBeforeTarget = normalizedFrom.filter((index) => index < toIndex).length;
      insertAt = toIndex - removedBeforeTarget;
    }
    insertAt = Math.max(0, Math.min(insertAt, remaining.length));

    const next = [...remaining];
    next.splice(insertAt, 0, ...moved);
    if (next.length === visibleTags.length && next.every((tag, index) => tag === visibleTags[index])) {
      return null;
    }
    return next;
  }, [visibleTags]);

  const tearoffTagShiftClass = useCallback(
    (index: number): string => {
      if (!tearoffTagDrag) return "";
      if (tearoffTagDrag.movingIndices.includes(index)) return " drag-hidden";
      if (tearoffTagDrag.hoverIndex > tearoffTagDrag.fromIndex && index > tearoffTagDrag.fromIndex && index <= tearoffTagDrag.hoverIndex) {
        return " shift-left";
      }
      if (tearoffTagDrag.hoverIndex < tearoffTagDrag.fromIndex && index >= tearoffTagDrag.hoverIndex && index < tearoffTagDrag.fromIndex) {
        return " shift-right";
      }
      return "";
    },
    [tearoffTagDrag]
  );

  const syncTags = useCallback(
    (nextTags: string[]) => {
      const sanitized = nextTags.filter((tag) => tag !== DEFAULT_TAG_NAME);
      setTags(sanitized);
      lastSyncedTagsRef.current = sanitized;
      if (!isHydratedRef.current) return;
      void emitTauriEvent<TearOffTagsUpdatePayload>(UPDATE_TAGS_EVENT, {
        nodeId,
        tags: sanitized
      });
      tearOffBusRef.current?.postMessage({
        kind: "update-tags",
        nodeId,
        tags: sanitized
      } satisfies TearOffBusMessage);
    },
    [nodeId]
  );

  const addTag = useCallback(
    (raw: string) => {
      const normalized = normalizeTag(raw);
      if (!normalized || normalized === DEFAULT_TAG_NAME) return false;
      if (visibleTags.includes(normalized)) return true;
      syncTags([...visibleTags, normalized]);
      return true;
    },
    [syncTags, visibleTags]
  );

  const removeTag = useCallback(
    (tag: string) => {
      syncTags(visibleTags.filter((entry) => entry !== tag));
    },
    [syncTags, visibleTags]
  );

  const commitNodeTagFromField = useCallback(
    (field: "title" | "body", currentText: string, triggerKey?: string): string => {
      if (!nodeTagQuery || nodeTagQuery.field !== field) return currentText;
      const selected = nodeTagOptions[nodeTagIndex] ?? nodeTagCreateTag;
      const normalized = normalizeTag(selected ?? nodeTagQuery.query);
      if (!normalized) return currentText;
      if (normalized !== DEFAULT_TAG_NAME && !visibleTags.includes(normalized)) {
        syncTags([...visibleTags, normalized]);
      }

      const result = applyTagCommitWithCursor(currentText, nodeTagQuery, {
        preserveTrailingSpace: triggerKey === " "
      });

      if (field === "title") {
        window.requestAnimationFrame(() => {
          const target = titleTextareaRef.current;
          if (!target) return;
          target.focus();
          target.setSelectionRange(result.cursor, result.cursor);
        });
      } else {
        window.requestAnimationFrame(() => {
          bodyEditorRef.current?.setCursor(result.cursor);
        });
      }

      setNodeTagQuery(null);
      setNodeTagIndex(0);
      setNodeTagAnchor(null);
      return result.text;
    },
    [nodeTagCreateTag, nodeTagIndex, nodeTagOptions, nodeTagQuery, syncTags, visibleTags]
  );

  const commitTagInput = useCallback(
    (index?: number) => {
      const selected = tagInputOptions[index ?? tagInputIndex] ?? tagInput;
      if (!addTag(selected)) return;
      setTagInput("");
      setTagInputIndex(0);
    },
    [addTag, tagInput, tagInputIndex, tagInputOptions]
  );

  const beginEditSession = useCallback(
    (field: "title" | "body") => {
      const activeRef = field === "title" ? titleEditSessionActiveRef : bodyEditSessionActiveRef;
      if (!isHydratedRef.current || activeRef.current) return;
      activeRef.current = true;
      void emitTauriEvent<TearOffEditSessionPayload>(BEGIN_EDIT_EVENT, {
        nodeId,
        field,
        requesterLabel: selfLabel
      });
      tearOffBusRef.current?.postMessage({
        kind: "begin-edit",
        nodeId,
        field,
        requesterLabel: selfLabel
      } satisfies TearOffBusMessage);
    },
    [nodeId, selfLabel]
  );

  const endEditSession = useCallback(
    (field: "title" | "body") => {
      const activeRef = field === "title" ? titleEditSessionActiveRef : bodyEditSessionActiveRef;
      if (!activeRef.current) return;
      activeRef.current = false;
      void emitTauriEvent<TearOffEditSessionPayload>(END_EDIT_EVENT, {
        nodeId,
        field,
        requesterLabel: selfLabel
      });
      tearOffBusRef.current?.postMessage({
        kind: "end-edit",
        nodeId,
        field,
        requesterLabel: selfLabel
      } satisfies TearOffBusMessage);
    },
    [nodeId, selfLabel]
  );

  const updateTagInputSuggestPosition = useCallback(() => {
    const input = tagInputRef.current;
    if (!input) {
      setTagInputSuggestStyle(null);
      return;
    }
    const rect = input.getBoundingClientRect();
    const viewportPadding = 8;
    const gap = 4;
    const preferredMaxHeight = 220;
    const minHeight = 96;
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
    const spaceAbove = rect.top - viewportPadding;
    const placeAbove = spaceBelow < 140 && spaceAbove > spaceBelow;
    const available = Math.max(minHeight, (placeAbove ? spaceAbove : spaceBelow) - gap);
    const maxHeight = Math.min(preferredMaxHeight, available);
    const width = Math.max(180, Math.min(rect.width, window.innerWidth - viewportPadding * 2));
    const left = Math.min(Math.max(viewportPadding, rect.left), window.innerWidth - viewportPadding - width);
    const top = placeAbove
      ? Math.max(viewportPadding, rect.top - maxHeight - gap)
      : Math.min(window.innerHeight - viewportPadding - maxHeight, rect.bottom + gap);
    setTagInputSuggestStyle({
      left,
      top,
      width,
      maxHeight
    });
  }, []);

  useEffect(() => {
    if (!tagInputFocused) {
      setTagInputSuggestStyle(null);
      return;
    }
    updateTagInputSuggestPosition();
    const onViewportChange = () => updateTagInputSuggestPosition();
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [tagInputFocused, updateTagInputSuggestPosition]);

  useEffect(() => {
    if (!tagInputFocused) return;
    updateTagInputSuggestPosition();
  }, [tagInputFocused, tagInput, tags, body, title, updateTagInputSuggestPosition]);

  const onNodeTextKeyDown = useCallback(
    (field: "title" | "body", event: MarkdownBodyKeyEvent | React.KeyboardEvent<HTMLTextAreaElement>, currentText: string) => {
      if (event.key === "Escape") {
        setNodeTagQuery(null);
        setNodeTagAnchor(null);
        if (field === "title") {
          event.preventDefault();
          setTitleEditing(false);
          endEditSession("title");
        }
        return;
      }

      const isCommitTrigger = event.key === "Enter" || event.key === "Tab" || /[.,;:!?]/.test(event.key);
      if (!isCommitTrigger) return;

      if (!nodeTagQuery || nodeTagQuery.field !== field || nodeTagQuery.query.trim().length === 0) {
        return;
      }

      event.preventDefault();
      const next = commitNodeTagFromField(field, currentText, event.key);
      if (field === "title") {
        setTitle(next);
      } else {
        setBody(next);
      }
    },
    [commitNodeTagFromField, endEditSession, nodeTagQuery]
  );

  const commitTearoffTagDrag = useCallback((toIndex?: number): void => {
    const current = tearoffTagDragRef.current;
    if (!current) {
      pendingTearoffTagDragRef.current = null;
      return;
    }
    const targetIndex = typeof toIndex === "number" ? toIndex : current.hoverIndex;
    const next = reorderedTags(current.movingIndices, targetIndex);
    if (next) syncTags(next);
    tearoffTagDragRef.current = null;
    pendingTearoffTagDragRef.current = null;
    setTearoffTagDrag(null);
  }, [reorderedTags, syncTags]);

  const commitTearoffTagDragFromPoint = useCallback((clientX?: number, clientY?: number): void => {
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      const hovered = document.elementFromPoint(clientX as number, clientY as number)?.closest<HTMLElement>("[data-tearoff-tag-index]");
      const hoveredIndex = hovered?.dataset.tearoffTagIndex ? Number.parseInt(hovered.dataset.tearoffTagIndex, 10) : Number.NaN;
      if (Number.isFinite(hoveredIndex)) {
        commitTearoffTagDrag(hoveredIndex);
        return;
      }
    }
    commitTearoffTagDrag();
  }, [commitTearoffTagDrag]);

  useEffect(() => {
    const onMove = (event: MouseEvent): void => {
      let current = tearoffTagDragRef.current;
      if (!current) {
        const pending = pendingTearoffTagDragRef.current;
        if (!pending) return;
        if ((event.buttons & 1) === 0) {
          pendingTearoffTagDragRef.current = null;
          return;
        }
        const dx = event.clientX - pending.startClientX;
        const dy = event.clientY - pending.startClientY;
        if (Math.hypot(dx, dy) < TAG_CHIP_DRAG_START_DISTANCE) return;
        pendingTearoffTagDragRef.current = null;
        current = {
          tag: pending.tag,
          fromIndex: pending.fromIndex,
          hoverIndex: pending.fromIndex,
          movingIndices: pending.movingIndices,
          clientX: event.clientX,
          clientY: event.clientY
        };
        tearoffTagDragRef.current = current;
        setTearoffTagDrag(current);
      }

      event.preventDefault();
      window.getSelection()?.removeAllRanges();
      const hovered = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-tearoff-tag-index]");
      const hoveredIndex = hovered?.dataset.tearoffTagIndex ? Number.parseInt(hovered.dataset.tearoffTagIndex, 10) : Number.NaN;
      const nextHover = Number.isFinite(hoveredIndex) ? hoveredIndex : current.hoverIndex;
      setTearoffTagDrag({
        ...current,
        clientX: event.clientX,
        clientY: event.clientY,
        hoverIndex: nextHover
      });
    };

    const onUp = (event: MouseEvent): void => {
      commitTearoffTagDragFromPoint(event.clientX, event.clientY);
    };

    const onPointerUp = (event: PointerEvent): void => {
      commitTearoffTagDragFromPoint(event.clientX, event.clientY);
    };

    const onPointerCancel = (): void => {
      commitTearoffTagDrag();
    };

    const onBlur = (): void => {
      commitTearoffTagDrag();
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
  }, [commitTearoffTagDrag, commitTearoffTagDragFromPoint]);

  useEffect(() => {
    if (!nodeId || !selfLabel || !hasTauriRuntime()) return;
    let disposed = false;
    let unlistenState: (() => void) | null = null;

    const requestState = async (): Promise<void> => {
      void appendBodyEditorDebugLog(`[tearoff-window] request-state node=${nodeId} self=${selfLabel} main=${mainLabel}`);
      await emitTauriEvent<TearOffRequestPayload>(REQUEST_EVENT, {
        nodeId,
        requesterLabel: selfLabel
      });
      tearOffBusRef.current?.postMessage({
        kind: "request-state",
        nodeId,
        requesterLabel: selfLabel
      } satisfies TearOffBusMessage);
    };

    const emitClosed = (): void => {
      if (closeEmittedRef.current) return;
      closeEmittedRef.current = true;
      endEditSession("title");
      endEditSession("body");
      void emitTauriEvent<TearOffClosedPayload>(CLOSED_EVENT, {
        nodeId,
        requesterLabel: selfLabel
      });
      tearOffBusRef.current?.postMessage({
        kind: "closed",
        nodeId,
        requesterLabel: selfLabel
      } satisfies TearOffBusMessage);
      void appendBodyEditorDebugLog(`[tearoff-window] close node=${nodeId} self=${selfLabel}`);
    };

    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(TEAROFF_BUS_CHANNEL);
      tearOffBusRef.current = channel;
      channel.onmessage = (event: MessageEvent<TearOffBusMessage>) => {
        const payload = event.data;
        if (!payload || payload.kind !== "state") return;
        if (payload.nodeId !== nodeId) return;
        if (payload.requesterLabel !== selfLabel) return;
        receivedStateRef.current = true;
        isHydratedRef.current = true;
        const nextTextFont = payload.textFont ?? "inherit";
        const nextTitleFont = payload.titleFont ?? "inherit";
        const nextTags = Array.isArray(payload.tags) ? payload.tags : lastSyncedTagsRef.current;
        const nextAllTags = Array.isArray(payload.allTags) ? payload.allTags : allTagsRef.current;
        const nextAllNodes = Array.isArray(payload.allNodes) ? payload.allNodes : allNodesRef.current;
        const nextNodeBg = payload.nodeBg ?? nodeBgRef.current;
        const nextStyles = payload.styles ?? stylesRef.current;
        const nextRules = payload.rules ?? rulesRef.current;
        const nextStyleTagPreviews = Boolean(payload.styleTagPreviews);

        if (
          payload.title === lastSyncedTitleRef.current &&
          payload.body === lastSyncedBodyRef.current &&
          payload.exists === existsRef.current &&
          nextNodeBg === nodeBgRef.current &&
          nextTextFont === textFontRef.current &&
          nextTitleFont === titleFontRef.current &&
          arraysEqual(nextTags, lastSyncedTagsRef.current) &&
          JSON.stringify(nextAllNodes) === JSON.stringify(allNodesRef.current) &&
          JSON.stringify(nextStyles) === JSON.stringify(stylesRef.current) &&
          JSON.stringify(nextRules) === JSON.stringify(rulesRef.current) &&
          nextStyleTagPreviews === styleTagPreviewsRef.current
        ) {
          return;
        }

        lastSyncedTitleRef.current = payload.title;
        lastSyncedBodyRef.current = payload.body;
        lastSyncedTagsRef.current = nextTags;
        setTextFont(nextTextFont);
        setTitleFont(nextTitleFont);
        setNodeBg(nextNodeBg);
        setTitle(payload.title);
        setBody(payload.body);
        setExists(payload.exists);
        setTags(nextTags);
        setAllTags(nextAllTags);
        setAllNodes(nextAllNodes);
        setStyles(nextStyles);
        setRules(nextRules);
        setStyleTagPreviews(nextStyleTagPreviews);
      };
    }

    void (async () => {
      try {
        const bootstrap = await takeBodyEditorBootstrap(selfLabel);
        if (disposed || !bootstrap) return;
        if (bootstrap.node_id !== nodeId) return;
        receivedStateRef.current = true;
        isHydratedRef.current = true;
        lastSyncedTitleRef.current = bootstrap.title;
        lastSyncedBodyRef.current = bootstrap.body;
        lastSyncedTagsRef.current = bootstrap.tags ?? [];
        setTextFont(bootstrap.text_font ?? "inherit");
        setTitleFont(bootstrap.title_font ?? "inherit");
        setNodeBg(bootstrap.node_bg ?? "");
        setTitle(bootstrap.title);
        setBody(bootstrap.body);
        setExists(true);
        setTags(bootstrap.tags ?? []);
        setAllTags(bootstrap.all_tags ?? []);
        setAllNodes(bootstrap.all_nodes ?? []);
        setStyles(bootstrap.styles ?? []);
        setRules(bootstrap.rules ?? []);
        setStyleTagPreviews(Boolean(bootstrap.style_tag_previews));
        void appendBodyEditorDebugLog(
          `[tearoff-window] bootstrap-applied node=${nodeId} titleLen=${bootstrap.title.length} bodyLen=${bootstrap.body.length}`
        );
      } catch (error) {
        void appendBodyEditorDebugLog(`[tearoff-window] bootstrap-error node=${nodeId} error=${String(error)}`);
      }
    })();

    void listenTauriEvent<TearOffStatePayload>(STATE_EVENT, (payload) => {
      if (disposed) return;
      if (payload.nodeId !== nodeId) return;
      if (payload.requesterLabel && payload.requesterLabel !== selfLabel) return;
      receivedStateRef.current = true;
      isHydratedRef.current = true;
      const nextTextFont = payload.textFont ?? "inherit";
      const nextTitleFont = payload.titleFont ?? "inherit";
      const nextTags = Array.isArray(payload.tags) ? payload.tags : lastSyncedTagsRef.current;
      const nextAllTags = Array.isArray(payload.allTags) ? payload.allTags : allTagsRef.current;
      const nextAllNodes = Array.isArray(payload.allNodes) ? payload.allNodes : allNodesRef.current;
      const nextNodeBg = payload.nodeBg ?? nodeBgRef.current;
      const nextStyles = payload.styles ?? stylesRef.current;
      const nextRules = payload.rules ?? rulesRef.current;
      const nextStyleTagPreviews = Boolean(payload.styleTagPreviews);

      if (
        payload.title === lastSyncedTitleRef.current &&
        payload.body === lastSyncedBodyRef.current &&
        payload.exists === existsRef.current &&
        nextNodeBg === nodeBgRef.current &&
        nextTextFont === textFontRef.current &&
        nextTitleFont === titleFontRef.current &&
        arraysEqual(nextTags, lastSyncedTagsRef.current) &&
        JSON.stringify(nextAllNodes) === JSON.stringify(allNodesRef.current) &&
        JSON.stringify(nextStyles) === JSON.stringify(stylesRef.current) &&
        JSON.stringify(nextRules) === JSON.stringify(rulesRef.current) &&
        nextStyleTagPreviews === styleTagPreviewsRef.current
      ) {
        return;
      }

      lastSyncedTitleRef.current = payload.title;
      lastSyncedBodyRef.current = payload.body;
      lastSyncedTagsRef.current = nextTags;
      void appendBodyEditorDebugLog(
        `[tearoff-window] receive-state node=${nodeId} titleLen=${payload.title.length} bodyLen=${payload.body.length} exists=${String(
          payload.exists
        )}`
      );
      setTitle(payload.title);
      setBody(payload.body);
      setExists(payload.exists);
      setTextFont(nextTextFont);
      setTitleFont(nextTitleFont);
      setNodeBg(nextNodeBg);
      setTags(nextTags);
      setAllTags(nextAllTags);
      setAllNodes(nextAllNodes);
      setStyles(nextStyles);
      setRules(nextRules);
      setStyleTagPreviews(nextStyleTagPreviews);
    }).then((fn) => {
      if (disposed) {
        fn?.();
        return;
      }
      unlistenState = fn;
      void requestState();
    });

    void appendBodyEditorDebugLog(`[tearoff-window] open node=${nodeId} self=${selfLabel} main=${mainLabel}`);
    void requestState();
    const retryTimeouts = [120, 260, 520, 900, 1400].map((delayMs) =>
      window.setTimeout(() => {
        if (disposed || receivedStateRef.current) return;
        void requestState();
      }, delayMs)
    );
    const onBeforeUnload = (): void => emitClosed();
    const onUnload = (): void => emitClosed();
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("unload", onUnload);

    return () => {
      disposed = true;
      unlistenState?.();
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("unload", onUnload);
      for (const timeout of retryTimeouts) {
        window.clearTimeout(timeout);
      }
      tearOffBusRef.current?.close();
      tearOffBusRef.current = null;
    };
  }, [endEditSession, mainLabel, nodeId, selfLabel]);

  if (!hasTauriRuntime()) {
    return <main className="tearoff-shell">Tear-off windows require Tauri runtime.</main>;
  }

  return (
    <main className="tearoff-shell" data-testid="tearoff-window-root">
      {!exists ? (
        <div className="tearoff-missing">Node no longer exists.</div>
      ) : (
        <NodeEditorSurface
          className="inspector-node-editor-surface tearoff-surface"
          title={title}
          titleTestId={`node-body-tearoff-title-${nodeId}`}
          titleClassName="title-area title-area-inline"
          titleDisplayClassName="title-area-display"
          titleEditing={titleEditing}
          titleAutoFocus={titleEditing}
          onTitleDisplayClick={() => setTitleEditing(true)}
          onTitleChange={(next, caret, element) => {
            titleTextareaRef.current = element;
            const tagQuery = findTagQuery(next, caret);
            setNodeTagQuery(tagQuery ? { field: "title", ...tagQuery } : null);
            setNodeTagAnchor(tagQuery ? textareaCaretClientRect(element, caret) : null);
            setTitle(next);
            if (!isHydratedRef.current) return;
            beginEditSession("title");
            lastSyncedTitleRef.current = next;
            void emitTauriEvent<TearOffTitleUpdatePayload>(UPDATE_TITLE_EVENT, { nodeId, title: next });
            tearOffBusRef.current?.postMessage({ kind: "update-title", nodeId, title: next } satisfies TearOffBusMessage);
          }}
          onTitleKeyDown={(event, value) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              const nextTitle = nodeTagQuery?.field === "title" ? commitNodeTagFromField("title", value, event.key) : value;
              setNodeTagAnchor(null);
              const trimmed = nextTitle.trim();
              setTitle(trimmed);
              setTitleEditing(false);
              if (!isHydratedRef.current) return;
              lastSyncedTitleRef.current = trimmed;
              void emitTauriEvent<TearOffTitleUpdatePayload>(UPDATE_TITLE_EVENT, { nodeId, title: trimmed });
              tearOffBusRef.current?.postMessage({ kind: "update-title", nodeId, title: trimmed } satisfies TearOffBusMessage);
              endEditSession("title");
              return;
            }
            if (event.key === "Tab" && !event.shiftKey) {
              event.preventDefault();
              const nextTitle = nodeTagQuery?.field === "title" ? commitNodeTagFromField("title", value, event.key) : value;
              setTitle(nextTitle);
              setTitleEditing(false);
              bodyEditorRef.current?.focusEnd();
              return;
            }
            onNodeTextKeyDown("title", event as unknown as MarkdownBodyKeyEvent, value);
          }}
          onTitleBlur={(value) => {
            const nextTitle = nodeTagQuery?.field === "title" ? commitNodeTagFromField("title", value) : value;
            const trimmed = nextTitle.trim();
            setNodeTagAnchor(null);
            setTitle(trimmed);
            setTitleEditing(false);
            if (!isHydratedRef.current) return;
            lastSyncedTitleRef.current = trimmed;
            void emitTauriEvent<TearOffTitleUpdatePayload>(UPDATE_TITLE_EVENT, { nodeId, title: trimmed });
            tearOffBusRef.current?.postMessage({ kind: "update-title", nodeId, title: trimmed } satisfies TearOffBusMessage);
            endEditSession("title");
          }}
          titleStyle={{
            fontFamily: titleFont,
            fontSize: `${INSPECTOR_TITLE_FONT_SIZE_PX}px`,
            lineHeight: 1.24,
            textAlign: "left"
          }}
          titleDisplayStyle={{
            fontFamily: titleFont,
            fontSize: `${INSPECTOR_TITLE_FONT_SIZE_PX}px`,
            lineHeight: 1.24,
            textAlign: "left"
          }}
          body={body}
          wikiLinkNodes={allNodes}
          onNavigateWikiLink={(targetId) => {
            window.dispatchEvent(new CustomEvent(FOCUS_NODE_EVENT, { detail: { nodeId: targetId } }));
          }}
          bodyEditorRef={bodyEditorRef}
          bodyTestId={`node-body-tearoff-editor-${nodeId}`}
          bodyClassName="node-body-popover-editor body-area"
          onBodyChange={(next, caret) => {
            const tagQuery = findTagQuery(next, caret);
            setNodeTagQuery(tagQuery ? { field: "body", ...tagQuery } : null);
            setNodeTagAnchor(tagQuery ? bodyEditorRef.current?.getCursorClientRect(caret) ?? null : null);
            setBody(next);
            if (!isHydratedRef.current) return;
            beginEditSession("body");
            lastSyncedBodyRef.current = next;
            void emitTauriEvent<TearOffBodyUpdatePayload>(UPDATE_EVENT, {
              nodeId,
              body: next
            });
            tearOffBusRef.current?.postMessage({
              kind: "update-body",
              nodeId,
              body: next
            } satisfies TearOffBusMessage);
          }}
          onBodyKeyDown={(event, currentText) => {
            onNodeTextKeyDown("body", event, currentText);
          }}
          onBodyBlur={(currentText) => {
            const next = nodeTagQuery?.field === "body" ? commitNodeTagFromField("body", currentText) : currentText;
            const trimmed = next.trim();
            setNodeTagAnchor(null);
            setBody(trimmed);
            if (!isHydratedRef.current) return;
            lastSyncedBodyRef.current = trimmed;
            void emitTauriEvent<TearOffBodyUpdatePayload>(UPDATE_EVENT, {
              nodeId,
              body: trimmed
            });
            tearOffBusRef.current?.postMessage({
              kind: "update-body",
              nodeId,
              body: trimmed
            } satisfies TearOffBusMessage);
            endEditSession("body");
          }}
          bodyStyle={{ fontFamily: textFont }}
          overlay={
            nodeTagQuery && nodeTagAnchor ? (
              <div
                className="tag-suggest-popover tag-suggest-inline"
                data-testid={`node-body-tearoff-tag-suggest-${nodeId}`}
                style={{
                  left: nodeTagAnchor.left,
                  top: nodeTagAnchor.top + nodeTagAnchor.height + 4
                }}
              >
                {(nodeTagOptions.length > 0 ? nodeTagOptions : [`#${nodeTagQuery.query}`]).map((tag, index) => {
                  const isCreate = nodeTagCreateTag === tag;
                  return (
                    <button
                      type="button"
                      key={`${tag}-${index}`}
                      className={`${index === nodeTagIndex ? "active" : ""}${isCreate ? " create-option" : ""}`}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        if (nodeTagQuery.field === "title") {
                          setTitle(commitNodeTagFromField("title", title));
                        } else {
                          setBody(commitNodeTagFromField("body", body));
                        }
                      }}
                    >
                      {isCreate ? `Create ${tag}` : tag}
                    </button>
                  );
                })}
              </div>
            ) : null
          }
          footer={
            <div className="inspector-node-tags-block" data-testid={`node-body-tearoff-tags-${nodeId}`} ref={styleExplanationRef}>
                    <div className="node-style-explain-toolbar">
                    <div
                      className={`inspector-node-tags-row${tearoffTagDrag ? " dragging" : ""}`}
                    >
                      {visibleTags.map((tag, index) => (
                  <span
                    key={`${tag}-${index}`}
                    data-tearoff-tag-index={index}
                    className={`tag-chip node-tag-popover-chip${selectedTags.includes(tag) ? " selected" : ""}${tearoffTagShiftClass(index)}`}
                    style={
                      styleTagPreviews
                        ? styleTagPreviewChipStyle(tag, selectedTags.includes(tag), rawStyleByTag, nodeStyleProps, chipTheme)
                        : {
                            background: selectedTags.includes(tag) ? chipTheme.selectedBg : chipTheme.bg,
                            borderColor: selectedTags.includes(tag) ? chipTheme.selectedBorder : chipTheme.border,
                            color: selectedTags.includes(tag) ? chipTheme.selectedText : chipTheme.text
                          }
                    }
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest(".node-tag-popover-chip-remove")) return;
                      if (event.shiftKey || event.metaKey || event.ctrlKey) {
                        setSelectedTags((current) => (current.includes(tag) ? current.filter((entry) => entry !== tag) : [...current, tag]));
                        return;
                      }
                      setSelectedTags([tag]);
                    }}
                    onMouseDown={(event) => {
                      if ((event.target as HTMLElement).closest(".node-tag-popover-chip-remove")) return;
                      event.preventDefault();
                      event.stopPropagation();
                      window.getSelection()?.removeAllRanges();
                      const nextSelected = selectedTags.includes(tag) && selectedTags.length > 0 ? selectedTags : [tag];
                        setSelectedTags(nextSelected);
                        const movingIndices = nextSelected.length > 1
                        ? visibleTags
                            .map((entry, idx) => ({ entry, idx }))
                            .filter((entry) => nextSelected.includes(entry.entry))
                            .map((entry) => entry.idx)
                        : [index];
                      pendingTearoffTagDragRef.current = {
                        fromIndex: index,
                        movingIndices: movingIndices.length > 1 ? movingIndices : [index],
                        tag,
                        startClientX: event.clientX,
                        startClientY: event.clientY
                      };
                    }}
                    onPointerUp={(event) => {
                      pendingTearoffTagDragRef.current = null;
                      commitTearoffTagDragFromPoint(event.clientX, event.clientY);
                    }}
                  >
                    <span>{tagChipLabel(tag, resolvedStyleByTag, styleTagPreviews)}</span>
                    <button
                      type="button"
                      className="node-tag-popover-chip-remove"
                      onPointerDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        removeTag(tag);
                      }}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                    }}
                    onPointerUp={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      pendingTearoffTagDragRef.current = null;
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
                        data-testid={`node-body-tearoff-explain-button-${nodeId}`}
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
                  data-testid={`node-body-tearoff-explain-panel-${nodeId}`}
                  ref={styleExplanationPopoverRef}
                  style={styleExplanationAnchor ? { left: styleExplanationAnchor.left, top: styleExplanationAnchor.top } : undefined}
                >
                  {styleExplanation.length > 0 ? (
                    styleExplanation.map((entry) => (
                      <div key={entry.label} className="inspector-node-explain-row">
                        <span className="inspector-node-explain-label">{entry.label}</span>
                        <div className="inspector-node-explain-sources">
                          {entry.tags.map((tag) => (
                            <span key={`${entry.label}-${tag}`} className="inspector-node-explain-tag static">
                              {tag}
                            </span>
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
                  ref={(element) => {
                    tagInputRef.current = element;
                  }}
                  className="node-tag-input"
                  data-testid={`node-body-tearoff-tag-input-${nodeId}`}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-gramm="false"
                  placeholder="Select or create tags"
                  value={tagInput}
                  onFocus={() => {
                    setNodeTagQuery(null);
                    setNodeTagAnchor(null);
                    setNodeTagIndex(0);
                    setTagInputFocused(true);
                    setTagInputIndex(0);
                    window.requestAnimationFrame(() => updateTagInputSuggestPosition());
                  }}
                  onBlur={() => {
                    window.setTimeout(() => setTagInputFocused(false), 0);
                  }}
                  onChange={(event) => {
                    setTagInput(event.currentTarget.value.replace(/^#+/, ""));
                    setTagInputIndex(0);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      if (tagInputOptions.length > 0) {
                        setTagInputIndex((value) => (value + 1) % tagInputOptions.length);
                      }
                      return;
                    }
                    if (event.key === "ArrowUp") {
                      event.preventDefault();
                      if (tagInputOptions.length > 0) {
                        setTagInputIndex((value) => (value - 1 + tagInputOptions.length) % tagInputOptions.length);
                      }
                      return;
                    }
                    if (event.key === "Enter" || event.key === "Tab") {
                      event.preventDefault();
                      commitTagInput();
                    }
                  }}
                />
                {tagInputFocused ? (
                  <div
                    className="tag-suggest-popover tag-suggest-inline"
                    data-testid={`node-body-tearoff-tag-options-${nodeId}`}
                    onWheelCapture={(event) => {
                      event.stopPropagation();
                    }}
                    style={tagInputSuggestStyle ?? undefined}
                  >
                    {tagInputOptions.length > 0 ? (
                      tagInputOptions.map((tag, index) => {
                        const normalized = normalizeTag(tagInput);
                        const isCreate = normalized === tag && !allTags.includes(tag);
                        return (
                          <button
                            type="button"
                            key={`${tag}-${index}`}
                            className={`${index === tagInputIndex ? "active" : ""}${isCreate ? " create-option" : ""}`}
                            onMouseEnter={() => {
                              setTagInputIndex(index);
                            }}
                            onMouseDown={(event) => {
                              event.preventDefault();
                              commitTagInput(index);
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
              {tearoffTagDrag ? (
                <span
                  className="tag-chip tag-chip-drag-ghost"
                  style={{
                    left: tearoffTagDrag.clientX + 10,
                    top: tearoffTagDrag.clientY + 10,
                    background: chipTheme.selectedBg,
                    borderColor: chipTheme.selectedBorder,
                    color: chipTheme.selectedText
                  }}
                >
                  {tearoffTagDrag.tag}
                </span>
              ) : null}
            </div>
          }
        />
      )}
    </main>
  );
}

function effectiveNodeTags(node: MncNode): string[] {
  const explicit = (node.tags ?? []).filter((tag) => tag !== DEFAULT_TAG_NAME);
  return explicit.length > 0 ? explicit : [DEFAULT_TAG_NAME];
}

function isExplicitStyleValue(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 && normalized !== "default";
}

function resolveRawStylePropsByTag(styles: MncStyle[], rules: MncLegacyRule[]): Map<string, Record<string, string>> {
  const unifiedByTag = new Map<string, Record<string, string>>();
  const legacyByName = new Map<string, Record<string, string>>();

  for (const style of styles) {
    if (style.name.startsWith("#")) {
      unifiedByTag.set(style.name, { ...(unifiedByTag.get(style.name) ?? {}), ...style.props });
      continue;
    }
    legacyByName.set(style.name, { ...(legacyByName.get(style.name) ?? {}), ...style.props });
  }

  const migratedByTag = new Map<string, Record<string, string>>();
  for (const rule of rules) {
    const legacy = legacyByName.get(rule.style);
    if (!legacy) continue;
    migratedByTag.set(rule.tag, { ...(migratedByTag.get(rule.tag) ?? {}), ...legacy });
  }

  for (const [tag, unified] of unifiedByTag) {
    migratedByTag.set(tag, { ...(migratedByTag.get(tag) ?? {}), ...unified });
  }

  return migratedByTag;
}

function resolveStylePropsByTag(styles: MncStyle[], rules: MncLegacyRule[]): Map<string, Record<string, string>> {
  const rawByTag = resolveRawStylePropsByTag(styles, rules);
  const resolvedByTag = new Map<string, Record<string, string>>();
  const defaultProps = { ...DEFAULT_TAG_STYLE_PROPS, ...(rawByTag.get(DEFAULT_TAG_NAME) ?? {}) };
  resolvedByTag.set(DEFAULT_TAG_NAME, defaultProps);
  for (const [tag, props] of rawByTag) {
    const resolved = { ...defaultProps };
    for (const [key, value] of Object.entries(props)) {
      if (!isExplicitStyleValue(value)) continue;
      resolved[key] = value;
    }
    resolvedByTag.set(tag, resolved);
  }
  return resolvedByTag;
}

function resolveNodeStyleProps(node: MncNode, styles: MncStyle[], rules: MncLegacyRule[]): Record<string, string> {
  const rawByTag = resolveRawStylePropsByTag(styles, rules);
  const styleByTag = resolveStylePropsByTag(styles, rules);
  const resolved: Record<string, string> = {};
  Object.assign(resolved, DEFAULT_TAG_STYLE_PROPS, styleByTag.get(DEFAULT_TAG_NAME) ?? {});
  for (let i = effectiveNodeTags(node).length - 1; i >= 0; i -= 1) {
    const tag = effectiveNodeTags(node)[i];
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

function parseHexColor(value: string | undefined): { r: number; g: number; b: number } | null {
  if (!value || value === "transparent") return null;
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) return null;
  return {
    r: Number.parseInt(value.slice(1, 3), 16),
    g: Number.parseInt(value.slice(3, 5), 16),
    b: Number.parseInt(value.slice(5, 7), 16)
  };
}

function relativeLuminance({ r, g, b }: { r: number; g: number; b: number }): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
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
  rawStyleByTag: Map<string, Record<string, string>>,
  winningNodeStyle: Record<string, string>,
  fallbackTheme: ReturnType<typeof chipThemeForNodeFill>
): CSSProperties {
  const tagRaw = rawStyleByTag.get(tag) ?? {};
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
  const desiredTextColor = resolvedTitleColor && /^#[0-9a-fA-F]{6}$/.test(resolvedTitleColor) ? resolvedTitleColor : fallbackTheme.text;
  const textColor = contrastRatio(bg, desiredTextColor) < 2.8 ? fallbackTheme.text : desiredTextColor;
  const selectedBg = selected ? (bg === fallbackTheme.bg ? fallbackTheme.selectedBg : bg) : bg;
  return {
    background: selectedBg,
    borderColor,
    borderStyle,
    color: textColor,
    fontFamily,
    boxShadow: selected ? "inset 0 0 0 2px #2563eb" : undefined
  };
}

function resolvedStickerForTag(resolvedStyleByTag: Map<string, Record<string, string>>, tag: string): string {
  const sticker = resolvedStyleByTag.get(tag)?.sticker?.trim() ?? "";
  return sticker.length > 0 ? sticker : "";
}

function tagChipLabel(tag: string, resolvedStyleByTag: Map<string, Record<string, string>>, styleTagPreviews: boolean): string {
  if (!styleTagPreviews) return tag;
  const sticker = resolvedStickerForTag(resolvedStyleByTag, tag);
  return sticker ? `${sticker} ${tag}` : tag;
}
