import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, MouseEvent, WheelEvent } from "react";
import { DEFAULT_TAG_NAME, DEFAULT_TAG_STYLE_PROPS } from "../domain/defaultStyle";
import {
  estimateTitleLineCount,
  NEW_NODE_MIN_HEIGHT,
  NEW_NODE_MIN_WIDTH,
  sizeNodeForTitle
} from "./titleLayout";
import { getWheelIntent } from "./wheelGesture";
import { useAppStore } from "../state/store";
import type { MncEdge, MncLegacyRule, MncNode, MncStyle } from "../domain/types";
import { applyTagCommit, applyTagCommitWithCursor, findTagQuery, matchingTags, type TagQuery } from "../domain/tagInput";
import { effectiveNodeTags } from "../domain/tags";
import { clampStyleExplanationAnchor, computeStyleExplanationAnchor, resolveNodeStyleExplanation } from "../domain/styleExplanation";
import { chipThemeForNodeFill } from "../domain/chipTheme";
import { buildBodyLinkEdgeIdSet, buildBodyLinkEdges } from "../domain/bodyLinks";
import { buildTitleToNodeIds, commitWikiLink, extractWikiLinkTokens, findWikiLinkQuery, matchingNodeTitles, type WikiLinkQuery } from "../domain/wikiLinks";
import { edgeAnchor, edgeBezierPath, edgeScreenBezier, edgeSelfLoopBezier, worldToScreen, zoomViewportAtPoint } from "./geometry";
import { buildNodeBodyPreview } from "./nodeBodyPreview";
import { MarkdownBodyEditor, type MarkdownBodyEditorHandle } from "../components/MarkdownBodyEditor";
import { textareaCaretClientRect, type CaretClientRect } from "../domain/caret";
import {
  appendBodyEditorDebugLog,
  emitTauriEvent,
  hasTauriRuntime,
  listenTauriEvent,
  moveTearOffWindowToClientPoint,
  openBodyTearOffWindow,
  type TearOffBodyUpdatePayload,
  type TearOffEditSessionPayload,
  type TearOffTagsUpdatePayload,
  type TearOffTitleUpdatePayload,
  type TearOffCommitTagPayload,
  type TearOffClosedPayload,
  type TearOffRequestPayload
} from "../domain/tauriBridge";

interface CanvasViewProps {
  onTagChipDoubleClick?: (tag: string) => void;
}

interface DragState {
  movingIds: string[];
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  origins: Record<string, { x: number; y: number }>;
}

interface PanState {
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

interface LassoState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  mode: "contain" | "intersect";
}

interface ResizeState {
  id: string;
  startX: number;
  startY: number;
  originWidth: number;
  originHeight: number;
}

interface EdgeRender {
  id: string;
  edge: MncEdge;
  isBodyLink: boolean;
  laneOffset: number;
  testId: string;
}

interface NodeTagPopoverState {
  nodeId: string;
  query: string;
  activeIndex: number;
}

type DetailsPopoverFocusTarget = "body" | "tags";

interface InlineAutoSizeState {
  width: number;
  height: number;
  lineCount: number;
  wrapCooldown: number;
  lineLockUntilBoundary: boolean;
  pendingBoundaryGrow: boolean;
}

interface BodyEditorSize {
  width: number;
  height: number;
}

interface InlineTagAnchor {
  left: number;
  top: number;
  height: number;
}

interface TornOffEditor {
  nodeId: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

interface TornOffDragState {
  nodeId: string;
  startX: number;
  startY: number;
  originLeft: number;
  originTop: number;
}

interface TearOffGrabState {
  nodeId: string;
  startX: number;
  startY: number;
  nativeLabel?: string;
  creating?: boolean;
}

interface PendingTagChipDragState {
  nodeId: string;
  fromIndex: number;
  movingIndices: number[];
  tag: string;
  surface: "node" | "popover";
  startClientX: number;
  startClientY: number;
}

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

const AUTO_SIZE_MAX_WIDTH = 480;
const AUTO_SIZE_WIDTH_STEP = 16;
const AUTO_SIZE_WRAP_COOLDOWN_STEPS = 2;
const TEAROFF_REQUEST_EVENT = "mnc://tearoff/request-state";
const TEAROFF_STATE_EVENT = "mnc://tearoff/state";
const TEAROFF_UPDATE_EVENT = "mnc://tearoff/update-body";
const TEAROFF_UPDATE_TITLE_EVENT = "mnc://tearoff/update-title";
const TEAROFF_UPDATE_TAGS_EVENT = "mnc://tearoff/update-tags";
const TEAROFF_BEGIN_EDIT_EVENT = "mnc://tearoff/begin-edit";
const TEAROFF_END_EDIT_EVENT = "mnc://tearoff/end-edit";
const TEAROFF_COMMIT_TAG_EVENT = "mnc://tearoff/commit-tag";
const TEAROFF_CLOSED_EVENT = "mnc://tearoff/closed";
const TEAROFF_BUS_CHANNEL = "mnc-tearoff-bus-v1";
const BODY_DEBUG_STORAGE_KEY = "mnc:body-editor-debug";
const TAG_CHIP_DRAG_START_DISTANCE = 4;
const TAG_SELECTION_SURFACE_EVENT = "mnc:tag-selection-surface";
const FOCUS_NODE_EVENT = "mnc:focus-node";
type CanvasTagSelectionSurface = "node" | "popover";

function isUndoShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  const key = event.key.toLowerCase();
  return key === "z" && !event.shiftKey && (event.metaKey || event.ctrlKey);
}

function isRedoShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  const key = event.key.toLowerCase();
  return (key === "z" && event.shiftKey && (event.metaKey || event.ctrlKey)) || (key === "y" && event.ctrlKey && !event.metaKey);
}

function appendBodyDebug(event: string, payload?: Record<string, unknown>): void {
  const line = `${new Date().toISOString()} ${event}${payload ? ` ${JSON.stringify(payload)}` : ""}`;
  try {
    const existingRaw = localStorage.getItem(BODY_DEBUG_STORAGE_KEY);
    const existing = existingRaw ? (JSON.parse(existingRaw) as string[]) : [];
    const next = [...existing, line].slice(-500);
    localStorage.setItem(BODY_DEBUG_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // no-op
  }
  console.debug(`[mnc-body-editor] ${line}`);
  void appendBodyEditorDebugLog(line);
}

function clearTextSelection(): void {
  if (typeof window === "undefined") return;
  window.getSelection()?.removeAllRanges();
}

function intersects(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number }
): boolean {
  return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
}

function containsRect(
  outer: { left: number; right: number; top: number; bottom: number },
  inner: { left: number; right: number; top: number; bottom: number }
): boolean {
  return outer.left <= inner.left && outer.right >= inner.right && outer.top <= inner.top && outer.bottom >= inner.bottom;
}

function nodeRect(node: MncNode): { left: number; right: number; top: number; bottom: number } {
  return {
    left: node.x,
    right: node.x + node.width,
    top: node.y,
    bottom: node.y + node.height
  };
}

function overlapArea(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number }
): number {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (width <= 0 || height <= 0) return 0;
  return width * height;
}

function distanceBetweenNodeCenters(a: MncNode, b: MncNode): number {
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  return Math.hypot(ax - bx, ay - by);
}

function chooseOwningMagnetId(
  node: MncNode,
  nodesById: Map<string, MncNode>,
  magneticIds: Set<string>,
  previousOwnerId?: string
): string | null {
  const rect = nodeRect(node);
  const intersectingMagnets = [...magneticIds]
    .filter((magnetId) => magnetId !== node.id)
    .map((magnetId) => nodesById.get(magnetId))
    .filter((magnet): magnet is MncNode => Boolean(magnet))
    .filter((magnet) => intersects(rect, nodeRect(magnet)));

  if (intersectingMagnets.length === 0) return null;
  if (previousOwnerId && intersectingMagnets.some((magnet) => magnet.id === previousOwnerId)) {
    return previousOwnerId;
  }

  intersectingMagnets.sort((left, right) => {
    const areaDelta = overlapArea(nodeRect(right), rect) - overlapArea(nodeRect(left), rect);
    if (areaDelta !== 0) return areaDelta;
    const distanceDelta = distanceBetweenNodeCenters(left, node) - distanceBetweenNodeCenters(right, node);
    if (distanceDelta !== 0) return distanceDelta;
    return left.id.localeCompare(right.id);
  });
  return intersectingMagnets[0]?.id ?? null;
}

function sameMagnetOwnership(a: Record<string, string>, b: Record<string, string>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => a[key] === b[key]);
}

function computeMagneticOwnership(
  nodes: MncNode[],
  magneticIds: Set<string>,
  previousOwnership: Record<string, string> = {}
): Record<string, string> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const next: Record<string, string> = {};
  for (const node of nodes) {
    if (magneticIds.has(node.id)) continue;
    const ownerId = chooseOwningMagnetId(node, byId, magneticIds, previousOwnership[node.id]);
    if (ownerId) {
      next[node.id] = ownerId;
    }
  }
  return next;
}

function expandMovingIdsForMagnetics(
  baseIds: string[],
  nodes: MncNode[],
  magneticIds: Set<string>,
  attachedMagnetByNodeId: Record<string, string>
): string[] {
  const moving = new Set(baseIds);
  const movingMagnetIds = baseIds.filter((id) => magneticIds.has(id));
  if (movingMagnetIds.length === 0) {
    return nodes.filter((node) => moving.has(node.id)).map((node) => node.id);
  }

  for (const node of nodes) {
    if (moving.has(node.id) || magneticIds.has(node.id)) continue;
    const ownerId = attachedMagnetByNodeId[node.id];
    if (ownerId && movingMagnetIds.includes(ownerId)) {
      moving.add(node.id);
    }
  }

  return nodes.filter((node) => moving.has(node.id)).map((node) => node.id);
}

function resolveRawStylePropsByTag(doc: ReturnType<typeof useAppStore.getState>["doc"]): Map<string, Record<string, string>> {
  const styles = doc.styles ?? [];
  const unifiedByTag = new Map<string, Record<string, string>>();
  const legacyByName = new Map<string, Record<string, string>>();

  for (const style of styles) {
    if (style.name.startsWith("#")) {
      const merged = { ...(unifiedByTag.get(style.name) ?? {}) };
      Object.assign(merged, style.props);
      unifiedByTag.set(style.name, merged);
      continue;
    }
    const merged = { ...(legacyByName.get(style.name) ?? {}) };
    Object.assign(merged, style.props);
    legacyByName.set(style.name, merged);
  }

  const migratedByTag = new Map<string, Record<string, string>>();
  for (const rule of doc.rules ?? []) {
    const legacy = legacyByName.get(rule.style);
    if (!legacy) continue;
    const merged = { ...(migratedByTag.get(rule.tag) ?? {}) };
    Object.assign(merged, legacy);
    migratedByTag.set(rule.tag, merged);
  }

  for (const [tag, unified] of unifiedByTag) {
    const merged = { ...(migratedByTag.get(tag) ?? {}) };
    Object.assign(merged, unified);
    migratedByTag.set(tag, merged);
  }

  return migratedByTag;
}

function resolveStylePropsByTag(doc: ReturnType<typeof useAppStore.getState>["doc"]): Map<string, Record<string, string>> {
  const rawByTag = resolveRawStylePropsByTag(doc);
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

function resolveNodeStyleProps(node: MncNode, doc: ReturnType<typeof useAppStore.getState>["doc"]): Record<string, string> {
  const rawByTag = resolveRawStylePropsByTag(doc);
  const styleByTag = resolveStylePropsByTag(doc);

  const resolved: Record<string, string> = {};
  Object.assign(resolved, DEFAULT_TAG_STYLE_PROPS, styleByTag.get(DEFAULT_TAG_NAME) ?? {});
  const tags = effectiveNodeTags(node);
  const orderedTags = tags.length > 0 ? tags : [DEFAULT_TAG_NAME];
  for (let i = orderedTags.length - 1; i >= 0; i -= 1) {
    const tag = orderedTags[i];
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
  defaultStyleProps: Record<string, string>,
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
  const desiredTextColor = resolvedTitleColor && /^#[0-9a-fA-F]{6}$/.test(resolvedTitleColor)
    ? resolvedTitleColor
    : fallbackTheme.text;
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

function parseBooleanStyle(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes" || normalized === "on";
}

function nodeIsMagnetic(_node: MncNode, styleProps: Record<string, string>): boolean {
  return parseBooleanStyle(styleProps.magnetic ?? styleProps.magnet);
}

function nodeCornerRadius(node: MncNode, styleProps: Record<string, string>): number {
  const raw = Number.parseFloat(styleProps.cornerRadius ?? "8");
  const clamped = Number.isFinite(raw) ? raw : 8;
  return Math.max(0, Math.min(Math.round(clamped), Math.round(Math.min(node.width, node.height) / 2)));
}

function nodeContentInset(cornerRadius: number): number {
  return Math.max(10, Math.min(20, Math.round(cornerRadius * 0.7)));
}

function normalizeTextAlign(value: string | undefined): "left" | "center" | "right" {
  if (value === "center" || value === "right") return value;
  return "left";
}

function renderBodyPreviewWithWikiLinks(
  preview: string,
  wikiLinkNodes: Array<{ id: string; title: string }>,
  onFollow: (targetId: string) => void
): Array<string | JSX.Element> {
  const titleToIds = buildTitleToNodeIds(wikiLinkNodes);
  const tokens = extractWikiLinkTokens(preview, titleToIds);
  if (tokens.length === 0) return [preview];
  const parts: Array<string | JSX.Element> = [];
  let cursor = 0;
  for (const token of tokens) {
    if (token.start > cursor) {
      parts.push(preview.slice(cursor, token.start));
    }
    if (token.targetId) {
      parts.push(
        <button
          key={`${token.start}-${token.end}-${token.targetId}`}
          type="button"
          className="canvas-node-body-link canvas-node-body-link-resolved"
          onMouseDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onFollow(token.targetId!);
          }}
        >
          {token.displayText}
        </button>
      );
    } else {
      parts.push(
        <span key={`${token.start}-${token.end}-unresolved`} className="canvas-node-body-link canvas-node-body-link-unresolved">
          {token.displayText}
        </span>
      );
    }
    cursor = token.end;
  }
  if (cursor < preview.length) {
    parts.push(preview.slice(cursor));
  }
  return parts;
}

function isPopoverChipRemoveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(".node-tag-popover-chip-remove"));
}

function titleFontSizePx(styleProps: Record<string, string>): number {
  const raw = Number.parseFloat(styleProps.titleFontSize ?? styleProps.fontSize ?? "14");
  if (!Number.isFinite(raw)) return 14;
  return Math.max(8, Math.min(48, raw));
}

function styleTitleFont(styleProps: Record<string, string> | undefined): string {
  return styleProps?.titleFont ?? styleProps?.font ?? "inherit";
}

function styleTextFont(styleProps: Record<string, string> | undefined): string {
  return styleProps?.textFont ?? styleProps?.titleFont ?? styleProps?.font ?? "inherit";
}

function explicitStickerForTag(rawStyleByTag: Map<string, Record<string, string>>, tag: string): string {
  const sticker = rawStyleByTag.get(tag)?.sticker?.trim() ?? "";
  return sticker.length > 0 ? sticker : "";
}

function resolvedStickerForTag(resolvedStyleByTag: Map<string, Record<string, string>>, tag: string): string {
  const sticker = resolvedStyleByTag.get(tag)?.sticker?.trim() ?? "";
  return sticker.length > 0 ? sticker : "";
}

function titleStickerText(
  node: MncNode,
  rawStyleByTag: Map<string, Record<string, string>>,
  resolvedStyleByTag: Map<string, Record<string, string>>,
  showMultipleEmoji: boolean
): string {
  const stickers = effectiveNodeTags(node)
    .map((tag) => explicitStickerForTag(rawStyleByTag, tag))
    .filter((sticker) => sticker.length > 0);
  if (stickers.length > 0) {
    return showMultipleEmoji ? stickers.join(" ") : stickers[0];
  }
  return resolvedStickerForTag(resolvedStyleByTag, DEFAULT_TAG_NAME);
}

function tagChipLabel(tag: string, resolvedStyleByTag: Map<string, Record<string, string>>, styleTagPreviews: boolean): string {
  if (!styleTagPreviews) return tag;
  const sticker = resolvedStickerForTag(resolvedStyleByTag, tag);
  return sticker ? `${sticker} ${tag}` : tag;
}

function edgeId(edge: MncEdge): string {
  return `${edge.source}->${edge.target}${edge.directed ? "!" : ""}`;
}

function assignDirectionalLaneOffsets(
  renders: Array<{ isBodyLink: boolean; id: string }>,
  baseOffset: number,
  output: Map<string, number>
): void {
  const ordered = [...renders].sort((left, right) => Number(left.isBodyLink) - Number(right.isBodyLink));
  ordered.forEach((render, index) => {
    const extra = index === 0 ? 0 : Math.ceil(index / 2) * 8 * (index % 2 === 1 ? 1 : -1);
    output.set(render.id, baseOffset + extra);
  });
}

function assignSharedLaneOffsets(
  renders: Array<{ isBodyLink: boolean; id: string }>,
  output: Map<string, number>
): void {
  const ordered = [...renders].sort((left, right) => Number(left.isBodyLink) - Number(right.isBodyLink));
  if (ordered.length === 1) {
    output.set(ordered[0].id, 0);
    return;
  }
  ordered.forEach((render, index) => {
    if (index === 0) {
      output.set(render.id, 0);
      return;
    }
    const magnitude = Math.ceil(index / 2) * 10;
    const sign = index % 2 === 1 ? 1 : -1;
    output.set(render.id, magnitude * sign);
  });
}

function nodeLinkHandleStyle(
  fillColor: string | undefined,
  viewportScale: number
): CSSProperties & Record<"--link-handle-scale", string> {
  const fallback = "#f8fafc";
  const color = /^#[0-9a-fA-F]{6}$/.test(fillColor ?? "") ? fillColor! : fallback;
  const r = Number.parseInt(color.slice(1, 3), 16);
  const g = Number.parseInt(color.slice(3, 5), 16);
  const b = Number.parseInt(color.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const safeScale = Number.isFinite(viewportScale) && viewportScale > 0 ? viewportScale : 1;
  const visualScale = Math.max(1, Math.min(6, 1.1 / safeScale));
  return {
    background: luminance > 0.58 ? "#334155" : "#475569",
    borderColor: luminance > 0.58 ? "#334155" : "#475569",
    color: luminance > 0.58 ? "#334155" : "#475569",
    "--link-handle-scale": `${visualScale}`
  };
}

function isAdditiveSelectionGesture(event: MouseEvent): boolean {
  return event.shiftKey || event.metaKey || event.ctrlKey;
}

function estimateTagChipWidth(tag: string): number {
  return Math.max(26, 22 + tag.length * 6);
}

function isUserVisibleNodeTag(tag: string): boolean {
  return tag !== DEFAULT_TAG_NAME;
}

function userVisibleNodeTagEntries(tags: string[] | undefined): Array<{ tag: string; rawIndex: number }> {
  if (!tags || tags.length === 0) return [];
  return tags
    .map((tag, rawIndex) => ({ tag, rawIndex }))
    .filter((entry) => isUserVisibleNodeTag(entry.tag));
}

function visibleNodeTagChips(node: MncNode, reserveRightPx = 0): { tags: Array<{ tag: string; rawIndex: number }>; hasOverflow: boolean } {
  const tags = userVisibleNodeTagEntries(node.tags);
  if (tags.length === 0) return { tags: [], hasOverflow: false };
  const rowWidth = Math.max(0, node.width - 20 - reserveRightPx);
  const overflowChipWidth = 22;
  if (rowWidth < overflowChipWidth) return { tags: [], hasOverflow: true };

  const visible: Array<{ tag: string; rawIndex: number }> = [];
  let used = 0;
  for (let index = 0; index < tags.length; index += 1) {
    const tag = tags[index];
    const chipWidth = estimateTagChipWidth(tag.tag);
    const remaining = tags.length - index - 1;
    const reserveOverflow = remaining > 0 ? overflowChipWidth : 0;
    const gap = visible.length > 0 ? 4 : 0;
    if (used + gap + chipWidth + reserveOverflow > rowWidth) break;
    used += gap + chipWidth;
    visible.push(tag);
  }

  if (visible.length === 0) return { tags: [], hasOverflow: true };
  return { tags: visible, hasOverflow: visible.length < tags.length };
}

function movedTagIndicesAfterReorder(fromIndices: number[], toIndex: number, totalCount: number): number[] {
  const sorted = [...new Set(fromIndices)].filter((index) => index >= 0 && index < totalCount).sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const maxFrom = sorted[sorted.length - 1];
  let insertAt = toIndex;
  if (toIndex > maxFrom) {
    const removedBeforeOrAtTarget = sorted.filter((index) => index <= toIndex).length;
    insertAt = toIndex - removedBeforeOrAtTarget + 1;
  } else {
    const removedBeforeTarget = sorted.filter((index) => index < toIndex).length;
    insertAt = toIndex - removedBeforeTarget;
  }
  const maxInsert = Math.max(0, totalCount - sorted.length);
  insertAt = Math.max(0, Math.min(insertAt, maxInsert));
  return Array.from({ length: sorted.length }, (_, offset) => insertAt + offset);
}

function titleEditorMetrics(node: MncNode, fontSize = 14): { height: number; overflowY: "hidden" | "auto" } {
  const lines = estimateTitleLineCount(node.title, node.width, fontSize);
  const lineHeight = Math.max(18, Math.round(fontSize * 1.56));
  const contentHeight = Math.max(26, 12 + lines * lineHeight);
  const hasBottomLane = (node.tags?.length ?? 0) > 0 || node.body.trim().length > 0;
  const maxHeight = Math.max(26, node.height - (hasBottomLane ? 44 : 12));
  return {
    height: Math.min(contentHeight, maxHeight),
    overflowY: contentHeight > maxHeight ? "auto" : "hidden"
  };
}

function lineHeightForFont(fontSize: number): number {
  return Math.max(18, Math.round(fontSize * 1.56));
}

function titleDisplayLineClamp(node: MncNode, contentInset: number, hasBottomLane: boolean, fontSize: number): number {
  const availableHeight = node.height - contentInset * 2 - (hasBottomLane ? 24 : 0);
  return Math.max(1, Math.floor(availableHeight / lineHeightForFont(fontSize)));
}

function bodyDisplayLineClamp(
  node: MncNode,
  contentInset: number,
  renderedTitleLines: number,
  hasBottomLane: boolean,
  titleFontSize: number,
  textFontSize = 13
): number {
  const titleHeight = renderedTitleLines * lineHeightForFont(titleFontSize);
  const bodyLineHeight = Math.max(14, Math.round(textFontSize * 1.25));
  const availableHeight = node.height - contentInset * 2 - titleHeight - (hasBottomLane ? 24 : 0) - 2;
  return Math.max(0, Math.floor(availableHeight / bodyLineHeight));
}

function normalizeNodeTag(value: string): string {
  const cleaned = value.trim().replace(/^#+/, "");
  if (!cleaned) return "";
  return `#${cleaned}`;
}

function isBoundaryInput(prev: string, next: string): boolean {
  if (next.length <= prev.length) return false;
  const delta = next.slice(prev.length);
  const ch = (delta.length > 0 ? delta[delta.length - 1] : next[next.length - 1]) ?? "";
  return /\s|[.,;:!?)]/.test(ch) || ch === "\n";
}

export function CanvasView({ onTagChipDoubleClick }: CanvasViewProps) {
  const doc = useAppStore((state) => state.doc);
  const selectedIds = useAppStore((state) => state.selectedIds);
  const selectedEdgeId = useAppStore((state) => state.selectedEdgeId);
  const viewport = useAppStore((state) => state.viewport);
  const isReadOnly = useAppStore((state) => state.isReadOnly);
  const setViewport = useAppStore((state) => state.setViewport);
  const selectSingle = useAppStore((state) => state.selectSingle);
  const toggleSelected = useAppStore((state) => state.toggleSelected);
  const setSelection = useAppStore((state) => state.setSelection);
  const selectSingleAsNavigation = useAppStore((state) => state.selectSingleAsNavigation);
  const updateNodePositions = useAppStore((state) => state.updateNodePositions);
  const updateNodeSize = useAppStore((state) => state.updateNodeSize);
  const beginHistoryTransaction = useAppStore((state) => state.beginHistoryTransaction);
  const endHistoryTransaction = useAppStore((state) => state.endHistoryTransaction);
  const undo = useAppStore((state) => state.undo);
  const redo = useAppStore((state) => state.redo);
  const setFocusedNode = useAppStore((state) => state.setFocusedNode);
  const navigateToNode = useAppStore((state) => state.navigateToNode);
  const pendingNavigationNodeId = useAppStore((state) => state.pendingNavigationNodeId);
  const consumePendingNavigationNode = useAppStore((state) => state.consumePendingNavigationNode);
  const createNode = useAppStore((state) => state.createNode);
  const setNodeTitle = useAppStore((state) => state.setNodeTitle);
  const setNodeTitleWithLayout = useAppStore((state) => state.setNodeTitleWithLayout);
  const setNodeBody = useAppStore((state) => state.setNodeBody);
  const setNodeTags = useAppStore((state) => state.setNodeTags);
  const addTagToNode = useAppStore((state) => state.addTagToNode);
  const removeTagFromNode = useAppStore((state) => state.removeTagFromNode);
  const moveTagsOnNode = useAppStore((state) => state.moveTagsOnNode);
  const clearSelection = useAppStore((state) => state.clearSelection);
  const selectEdge = useAppStore((state) => state.selectEdge);
  const clearEdgeSelection = useAppStore((state) => state.clearEdgeSelection);
  const deleteSelectedNodes = useAppStore((state) => state.deleteSelectedNodes);
  const deleteSelectedEdge = useAppStore((state) => state.deleteSelectedEdge);
  const beginLinkMode = useAppStore((state) => state.beginLinkMode);
  const endLinkMode = useAppStore((state) => state.endLinkMode);
  const commitLink = useAppStore((state) => state.commitLink);
  const linkModeSource = useAppStore((state) => state.linkModeSource);
  const hideTagPreview = Boolean(doc.documentState?.hideTagPreview);
  const hideTextPreview = Boolean(doc.documentState?.hideTextPreview);
  const hideResizeCorner = Boolean(doc.documentState?.hideResizeCorner);
  const styleTagPreviews = Boolean(doc.documentState?.styleTagPreviews);
  const showMultipleEmoji = Boolean(doc.documentState?.showMultipleEmoji);
  const showLineBreaksInTextPreview = Boolean(doc.documentState?.showLineBreaksInTextPreview);
  const alwaysShowBodyLinks = Boolean(doc.documentState?.alwaysShowBodyLinks);

  const [dragState, setDragState] = useState<DragState | null>(null);
  const [panState, setPanState] = useState<PanState | null>(null);
  const [lassoState, setLassoState] = useState<LassoState | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [linkKeyPressed, setLinkKeyPressed] = useState(false);
  const [pointerWorld, setPointerWorld] = useState<{ x: number; y: number } | null>(null);
  const [hoverLinkTarget, setHoverLinkTarget] = useState<string | null>(null);
  const [linkStartsFromHandle, setLinkStartsFromHandle] = useState(false);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [autoLayoutEditingNodeId, setAutoLayoutEditingNodeId] = useState<string | null>(null);
  const [inlineTagQuery, setInlineTagQuery] = useState<{ start: number; end: number; query: string } | null>(null);
  const [inlineTagIndex, setInlineTagIndex] = useState(0);
  const [inlineTagAnchor, setInlineTagAnchor] = useState<InlineTagAnchor | null>(null);
  const [bodyInlineTagState, setBodyInlineTagState] = useState<{ nodeId: string; query: TagQuery; anchor: CaretClientRect } | null>(null);
  const [bodyInlineTagIndex, setBodyInlineTagIndex] = useState(0);
  const [bodyWikiLinkState, setBodyWikiLinkState] = useState<{ nodeId: string; query: WikiLinkQuery; anchor: CaretClientRect } | null>(null);
  const [bodyWikiLinkIndex, setBodyWikiLinkIndex] = useState(0);
  const [selectedNodeTagChips, setSelectedNodeTagChips] = useState<Array<{ nodeId: string; tag: string }>>([]);
  const [selectedPopoverTagChips, setSelectedPopoverTagChips] = useState<Array<{ nodeId: string; tag: string }>>([]);
  const [activeTagSelectionSurface, setActiveTagSelectionSurface] = useState<CanvasTagSelectionSurface | null>(null);
  const [attachedMagnetByNodeId, setAttachedMagnetByNodeId] = useState<Record<string, string>>({});
  const [draggingTagChip, setDraggingTagChip] = useState<{
    nodeId: string;
    fromIndex: number;
    hoverIndex: number;
    movingIndices: number[];
    tag: string;
    surface: "node" | "popover";
    clientX: number;
    clientY: number;
  } | null>(null);
  const [animatedTagChip, setAnimatedTagChip] = useState<{ nodeId: string; tag: string } | null>(null);
  const [nodeTagPopover, setNodeTagPopover] = useState<NodeTagPopoverState | null>(null);
  const [bodyEditorNodeId, setBodyEditorNodeId] = useState<string | null>(null);
  const [detailsPopoverFocusTarget, setDetailsPopoverFocusTarget] = useState<DetailsPopoverFocusTarget>("body");
  const [nodeTagInputAnchor, setNodeTagInputAnchor] = useState<CaretClientRect | null>(null);
  const [nodeTagInputFocusedNodeId, setNodeTagInputFocusedNodeId] = useState<string | null>(null);
  const [bodyEditorSizeByNodeId, setBodyEditorSizeByNodeId] = useState<Record<string, BodyEditorSize>>({});
  const [nativeTearOffWindows, setNativeTearOffWindows] = useState<Array<{ nodeId: string; label: string }>>([]);
  const [tearOffGrab, setTearOffGrab] = useState<TearOffGrabState | null>(null);
  const [anchoredBodyResizing, setAnchoredBodyResizing] = useState(false);
  const [tornOffEditors, setTornOffEditors] = useState<TornOffEditor[]>([]);
  const [tornOffDrag, setTornOffDrag] = useState<TornOffDragState | null>(null);
  const [styleExplanationSurface, setStyleExplanationSurface] = useState<{ kind: "popover" | "tearoff"; nodeId: string } | null>(null);
  const [styleExplanationAnchor, setStyleExplanationAnchor] = useState<{ left: number; top: number } | null>(null);
  const [resizeState, setResizeState] = useState<ResizeState | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const bodyEditorRef = useRef<MarkdownBodyEditorHandle | null>(null);
  const nodeTagInputRef = useRef<HTMLInputElement | null>(null);
  const nodeTagInputQueryRef = useRef("");
  const bodyEditorPopoverRef = useRef<HTMLDivElement | null>(null);
  const tearOffBodyEditorRef = useRef<(node: MncNode) => Promise<void>>(async () => {});
  const suppressGrabClickRef = useRef(false);
  const tearOffBusRef = useRef<BroadcastChannel | null>(null);
  const nativeTearOffLastStateRef = useRef<
    Record<
      string,
      {
        title: string;
        body: string;
        exists: boolean;
        textFont: string;
        titleFont: string;
        nodeBg: string;
        tagsKey: string;
        allTagsKey: string;
        allNodesKey: string;
        stylesKey: string;
        rulesKey: string;
        styleTagPreviews: boolean;
      }
    >
  >({});
  const draggingTagChipRef = useRef<typeof draggingTagChip>(null);
  const pendingTagChipDragRef = useRef<PendingTagChipDragState | null>(null);
  const tagPopoverAssignedRef = useRef<HTMLDivElement | null>(null);
  const styleExplanationRef = useRef<HTMLDivElement | null>(null);
  const tagPopoverChipRefs = useRef<Map<string, HTMLElement>>(new Map());
  const tagPopoverPendingRectsRef = useRef<Map<string, DOMRect> | null>(null);
  const tagPopoverFlipFrameRef = useRef<number | null>(null);
  const popoverPauseTimerRef = useRef<number | null>(null);
  const popoverSettleTimerRef = useRef<number | null>(null);
  const popoverSettlingRef = useRef(false);
  const popoverPendingDropRef = useRef<{ clientX?: number; clientY?: number } | null>(null);
  const lastInlineEnterRef = useRef<{ nodeId: string; at: number; x: number; y: number; height: number } | null>(null);
  const inlineAutoSizeRef = useRef<Record<string, InlineAutoSizeState>>({});
  const inlineTitleHistoryNodeRef = useRef<string | null>(null);
  const bodyEditorHistoryNodeRef = useRef<string | null>(null);
  const dragHistoryActiveRef = useRef(false);
  const resizeHistoryActiveRef = useRef(false);
  const nativeTearOffEditSessionsRef = useRef<Set<string>>(new Set());
  const styleExplanationPopoverRef = useRef<HTMLDivElement | null>(null);
  const bodyWikiLinkPopoverRef = useRef<HTMLDivElement | null>(null);
  const suppressNextBodyWikiLinkQueryNodeIdRef = useRef<string | null>(null);
  const activeSelectedTagChips = useMemo(
    () =>
      activeTagSelectionSurface === "popover"
        ? selectedPopoverTagChips
        : activeTagSelectionSurface === "node"
          ? selectedNodeTagChips
          : [],
    [activeTagSelectionSurface, selectedNodeTagChips, selectedPopoverTagChips]
  );

  const handleDocumentUndoCapture = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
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

  const beginNativeTearOffHistorySession = useCallback(
    ({ nodeId, field, requesterLabel }: TearOffEditSessionPayload): void => {
      const key = `${requesterLabel}:${nodeId}:${field}`;
      if (nativeTearOffEditSessionsRef.current.has(key)) return;
      nativeTearOffEditSessionsRef.current.add(key);
      beginHistoryTransaction();
    },
    [beginHistoryTransaction]
  );

  const endNativeTearOffHistorySession = useCallback(
    ({ nodeId, field, requesterLabel }: TearOffEditSessionPayload): void => {
      const key = `${requesterLabel}:${nodeId}:${field}`;
      if (!nativeTearOffEditSessionsRef.current.delete(key)) return;
      endHistoryTransaction();
    },
    [endHistoryTransaction]
  );

  const endNativeTearOffHistorySessionsForRequester = useCallback(
    (requesterLabel: string): void => {
      const endedKeys = [...nativeTearOffEditSessionsRef.current].filter((key) => key.startsWith(`${requesterLabel}:`));
      if (endedKeys.length === 0) return;
      for (const key of endedKeys) {
        nativeTearOffEditSessionsRef.current.delete(key);
        endHistoryTransaction();
      }
    },
    [endHistoryTransaction]
  );

  const renderedNodes = useMemo(() => {
    if (!dragState) return doc.nodes;
    const moving = new Set(dragState.movingIds);
    return doc.nodes.map((node) =>
      moving.has(node.id)
        ? {
            ...node,
            x: dragState.origins[node.id].x + dragState.dx,
            y: dragState.origins[node.id].y + dragState.dy
          }
        : node
    );
  }, [doc.nodes, dragState]);
  const nodeById = useMemo(() => new Map(renderedNodes.map((node) => [node.id, node])), [renderedNodes]);
  const derivedBodyEdges = useMemo(() => buildBodyLinkEdges(doc), [doc]);
  const bodyLinkEdgeIds = useMemo(() => buildBodyLinkEdgeIdSet(doc), [doc]);
  const centerNodeInCanvas = useCallback(
    (nodeId: string) => {
      const node = nodeById.get(nodeId);
      if (!node) return;
      const rootRect = rootRef.current?.getBoundingClientRect();
      if (!rootRect) return;
      setViewport({
        x: rootRect.width / 2 - (node.x + node.width / 2) * viewport.scale,
        y: rootRect.height / 2 - (node.y + node.height / 2) * viewport.scale
      });
    },
    [nodeById, setViewport, viewport.scale]
  );
  const focusNodeInCanvas = useCallback(
    (nodeId: string, recordHistory = false) => {
      if (recordHistory) {
        navigateToNode(nodeId);
        return;
      }
      selectSingle(nodeId);
      setFocusedNode(nodeId);
      centerNodeInCanvas(nodeId);
    },
    [centerNodeInCanvas, navigateToNode, selectSingle, setFocusedNode]
  );
  const sourceNode = linkModeSource ? nodeById.get(linkModeSource) ?? null : null;
  useEffect(() => {
    const onFocusNode = (event: Event) => {
      const custom = event as CustomEvent<{ nodeId?: string }>;
      if (!custom.detail?.nodeId) return;
      focusNodeInCanvas(custom.detail.nodeId, true);
    };
    window.addEventListener(FOCUS_NODE_EVENT, onFocusNode as EventListener);
    return () => window.removeEventListener(FOCUS_NODE_EVENT, onFocusNode as EventListener);
  }, [focusNodeInCanvas]);
  useEffect(() => {
    if (!pendingNavigationNodeId) return;
    centerNodeInCanvas(pendingNavigationNodeId);
    consumePendingNavigationNode();
  }, [centerNodeInCanvas, consumePendingNavigationNode, pendingNavigationNodeId]);
  const tempEdgeSourcePoint = useMemo(() => {
    if (!sourceNode || !pointerWorld) return null;
    if (linkStartsFromHandle) {
      return {
        x: sourceNode.x + sourceNode.width / 2,
        y: sourceNode.y + sourceNode.height + 12
      };
    }
    return edgeAnchor(sourceNode, pointerWorld);
  }, [linkStartsFromHandle, pointerWorld, sourceNode]);
  const editingNode = editingNodeId ? nodeById.get(editingNodeId) ?? null : null;
  const allKnownTags = useMemo(() => {
    const set = new Set<string>();
    for (const style of doc.styles ?? []) {
      if (style.name.startsWith("#") && isUserVisibleNodeTag(style.name)) set.add(style.name);
    }
    for (const node of renderedNodes) {
      for (const tag of effectiveNodeTags(node)) {
        if (isUserVisibleNodeTag(tag)) set.add(tag);
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [renderedNodes, doc.styles]);
  const inlineTagSuggestions = useMemo(() => {
    if (!inlineTagQuery) return [];
    return matchingTags(allKnownTags, inlineTagQuery.query);
  }, [allKnownTags, inlineTagQuery]);
  const wikiLinkNodes = useMemo(() => doc.nodes.map((node) => ({ id: node.id, title: node.title })), [doc.nodes]);
  const inlineTagCreateTag = useMemo(() => {
    const normalized = normalizeNodeTag(inlineTagQuery?.query ?? "");
    if (!normalized) return null;
    if (allKnownTags.includes(normalized)) return null;
    return normalized;
  }, [allKnownTags, inlineTagQuery?.query]);
  const inlineTagOptions = useMemo(() => {
    const options = [];
    if (inlineTagCreateTag) options.push(inlineTagCreateTag);
    options.push(...inlineTagSuggestions);
    return options;
  }, [inlineTagCreateTag, inlineTagSuggestions]);
  const bodyInlineTagSuggestions = useMemo(() => {
    if (!bodyInlineTagState) return [];
    return matchingTags(allKnownTags, bodyInlineTagState.query.query);
  }, [allKnownTags, bodyInlineTagState]);
  const bodyInlineTagCreateTag = useMemo(() => {
    const normalized = normalizeNodeTag(bodyInlineTagState?.query.query ?? "");
    if (!normalized) return null;
    if (allKnownTags.includes(normalized)) return null;
    return normalized;
  }, [allKnownTags, bodyInlineTagState?.query.query]);
  const bodyInlineTagOptions = useMemo(() => {
    const options = [];
    if (bodyInlineTagCreateTag) options.push(bodyInlineTagCreateTag);
    options.push(...bodyInlineTagSuggestions);
    return options;
  }, [bodyInlineTagCreateTag, bodyInlineTagSuggestions]);
  const bodyWikiLinkSuggestions = useMemo(() => {
    if (!bodyWikiLinkState) return [];
    return matchingNodeTitles(
      wikiLinkNodes.filter((node) => node.id !== bodyWikiLinkState.nodeId),
      bodyWikiLinkState.query.query
    );
  }, [bodyWikiLinkState, wikiLinkNodes]);
  const nodeTagPopoverNode = useMemo(() => {
    const nodeId = nodeTagPopover?.nodeId ?? bodyEditorNodeId;
    if (!nodeId) return null;
    return nodeById.get(nodeId) ?? null;
  }, [bodyEditorNodeId, nodeById, nodeTagPopover]);
  const nodeTagPopoverAssigned = useMemo(() => userVisibleNodeTagEntries(nodeTagPopoverNode?.tags), [nodeTagPopoverNode]);
  const nodeTagPopoverAssignedNames = useMemo(() => nodeTagPopoverAssigned.map((entry) => entry.tag), [nodeTagPopoverAssigned]);
  const nodeTagPopoverSuggestions = useMemo(() => {
    if (!nodeTagPopoverNode) return [];
    const matched = matchingTags(allKnownTags, nodeTagPopover?.query ?? "");
    return matched.filter((tag) => !nodeTagPopoverAssignedNames.includes(tag));
  }, [allKnownTags, nodeTagPopover?.query, nodeTagPopoverAssignedNames, nodeTagPopoverNode]);
  const nodeTagPopoverCreateTag = useMemo(() => {
    const normalized = normalizeNodeTag(nodeTagPopover?.query ?? "");
    if (!normalized) return null;
    if (!isUserVisibleNodeTag(normalized)) return null;
    if (allKnownTags.includes(normalized) || nodeTagPopoverAssignedNames.includes(normalized)) return null;
    return normalized;
  }, [allKnownTags, nodeTagPopover?.query, nodeTagPopoverAssignedNames]);
  const nodeTagPopoverOptions = useMemo(() => {
    const options = [];
    if (nodeTagPopoverCreateTag) options.push(nodeTagPopoverCreateTag);
    options.push(...nodeTagPopoverSuggestions);
    return options;
  }, [nodeTagPopoverCreateTag, nodeTagPopoverSuggestions]);
  const commitBodyTag = useCallback(
    (nodeId: string, currentBody: string, cursor: number, triggerKey?: string): string | null => {
      const query = findTagQuery(currentBody, cursor);
      if (!query) return null;
      if (!query.query.trim()) return null;
      const normalized = normalizeNodeTag(query.query);
      if (!normalized) return null;
      addTagToNode(nodeId, normalized);
      setAnimatedTagChip({ nodeId, tag: normalized });
      window.setTimeout(() => setAnimatedTagChip((current) => (current?.nodeId === nodeId ? null : current)), 260);
      return applyTagCommit(currentBody, query, { preserveTrailingSpace: triggerKey === " " });
    },
    [addTagToNode]
  );
  const commitBodyInlineTag = useCallback(
    (forcedTag?: string, triggerKey?: string): boolean => {
      if (!bodyInlineTagState) return false;
      const node = nodeById.get(bodyInlineTagState.nodeId);
      if (!node) return false;
      const selected =
        normalizeNodeTag(forcedTag ?? "") ||
        bodyInlineTagOptions[bodyInlineTagIndex] ||
        normalizeNodeTag(bodyInlineTagState.query.query);
      if (!selected) return false;
      addTagToNode(node.id, selected);
      setAnimatedTagChip({ nodeId: node.id, tag: selected });
      window.setTimeout(() => setAnimatedTagChip((current) => (current?.nodeId === node.id ? null : current)), 260);
      const next = applyTagCommitWithCursor(node.body, bodyInlineTagState.query, { preserveTrailingSpace: triggerKey === " " });
      setNodeBody(node.id, next.text);
      window.requestAnimationFrame(() => bodyEditorRef.current?.setCursor(Math.min(next.cursor, next.text.length)));
      setBodyInlineTagState(null);
      setBodyInlineTagIndex(0);
      return true;
    },
    [addTagToNode, bodyInlineTagIndex, bodyInlineTagOptions, bodyInlineTagState, nodeById, setNodeBody]
  );
  const createLinkedNodeNear = useCallback(
    (sourceNodeId: string, title: string): string | null => {
      const source = nodeById.get(sourceNodeId);
      if (!source) return null;
      const trimmed = title.trim();
      if (!trimmed) return null;
      const createdId = createNode(source.x + source.width + 80, source.y + 36);
      if (!createdId) return null;
      setNodeTitle(createdId, trimmed);
      selectSingle(source.id);
      return createdId;
    },
    [createNode, nodeById, selectSingle, setNodeTitle]
  );
  const commitBodyWikiLink = useCallback(
    (optionIndex?: number): boolean => {
      if (!bodyWikiLinkState) return false;
      const node = nodeById.get(bodyWikiLinkState.nodeId);
      if (!node) return false;
      const selected = bodyWikiLinkSuggestions[optionIndex ?? bodyWikiLinkIndex];
      const title = (selected?.title ?? bodyWikiLinkState.query.query).trim();
      if (!title) return false;
      if (!selected) {
        createLinkedNodeNear(node.id, title);
      }
      const next = commitWikiLink(node.body, bodyWikiLinkState.query, title);
      suppressNextBodyWikiLinkQueryNodeIdRef.current = node.id;
      setNodeBody(node.id, next.text);
      window.requestAnimationFrame(() => bodyEditorRef.current?.setCursor(Math.min(next.cursor, next.text.length)));
      setBodyWikiLinkState(null);
      setBodyWikiLinkIndex(0);
      return true;
    },
    [bodyWikiLinkIndex, bodyWikiLinkState, bodyWikiLinkSuggestions, createLinkedNodeNear, nodeById, setNodeBody]
  );

  useEffect(() => {
    if (inlineTagOptions.length === 0) {
      setInlineTagIndex(0);
    } else if (inlineTagIndex >= inlineTagOptions.length) {
      setInlineTagIndex(0);
    }
  }, [inlineTagIndex, inlineTagOptions.length]);

  useEffect(() => {
    if (bodyInlineTagOptions.length === 0) {
      setBodyInlineTagIndex(0);
    } else if (bodyInlineTagIndex >= bodyInlineTagOptions.length) {
      setBodyInlineTagIndex(0);
    }
  }, [bodyInlineTagIndex, bodyInlineTagOptions.length]);
  useEffect(() => {
    if (bodyWikiLinkSuggestions.length === 0) {
      setBodyWikiLinkIndex(0);
    } else if (bodyWikiLinkIndex >= bodyWikiLinkSuggestions.length) {
      setBodyWikiLinkIndex(0);
    }
  }, [bodyWikiLinkIndex, bodyWikiLinkSuggestions.length]);
  const bodyEditorNode = useMemo(
    () => (bodyEditorNodeId ? nodeById.get(bodyEditorNodeId) ?? null : null),
    [bodyEditorNodeId, nodeById]
  );
  useEffect(() => {
    if (!bodyInlineTagState) return;
    if (!bodyEditorNodeId || bodyInlineTagState.nodeId !== bodyEditorNodeId) {
      setBodyInlineTagState(null);
      setBodyInlineTagIndex(0);
    }
  }, [bodyEditorNodeId, bodyInlineTagState]);
  useEffect(() => {
    if (!bodyWikiLinkState) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (target && bodyWikiLinkPopoverRef.current?.contains(target)) return;
      setBodyWikiLinkState(null);
      setBodyWikiLinkIndex(0);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [bodyWikiLinkState]);
  const nativeTornOffNodeIds = useMemo(
    () => new Set(nativeTearOffWindows.map((entry) => entry.nodeId)),
    [nativeTearOffWindows]
  );
  const tornOffNodeIds = useMemo(() => new Set(tornOffEditors.map((entry) => entry.nodeId)), [tornOffEditors]);
  const anyTornOffNodeIds = useMemo(() => {
    const ids = new Set<string>([...tornOffNodeIds]);
    for (const id of nativeTornOffNodeIds) ids.add(id);
    return ids;
  }, [nativeTornOffNodeIds, tornOffNodeIds]);

  const anchoredBodyEditorMetrics = useMemo(() => {
    if (!bodyEditorNode) return null;
    const rootWidth = rootRef.current?.clientWidth ?? 1200;
    const rootHeight = rootRef.current?.clientHeight ?? window.innerHeight;
    const defaultWidth = Math.min(640, Math.max(280, bodyEditorNode.width * viewport.scale));
    const stored = bodyEditorSizeByNodeId[bodyEditorNode.id];
    const width = Math.max(280, stored?.width ?? defaultWidth);
    const height = Math.max(400, stored?.height ?? 420);
    const nodeTop = bodyEditorNode.y * viewport.scale + viewport.y;
    const nodeBottom = (bodyEditorNode.y + bodyEditorNode.height) * viewport.scale + viewport.y;
    const maxTop = Math.max(12, rootHeight - height - 12);
    const belowTop = nodeBottom + 12;
    const aboveTop = nodeTop - height - 12;
    const top = belowTop <= maxTop ? belowTop : aboveTop >= 12 ? aboveTop : maxTop;
    return {
      width,
      height,
      left: Math.max(
        12,
        Math.min(rootWidth - width - 12, bodyEditorNode.x * viewport.scale + viewport.x)
      ),
      top
    };
  }, [bodyEditorNode, bodyEditorSizeByNodeId, viewport.scale, viewport.x, viewport.y]);

  const rawStyleByTag = useMemo(() => resolveRawStylePropsByTag(doc), [doc.rules, doc.styles]);
  const resolvedStyleByTag = useMemo(() => resolveStylePropsByTag(doc), [doc.rules, doc.styles]);
  const defaultStyleProps = useMemo(
    () => resolvedStyleByTag.get(DEFAULT_TAG_NAME) ?? DEFAULT_TAG_STYLE_PROPS,
    [resolvedStyleByTag]
  );
  const resolvedStyleByNodeId = useMemo(() => {
    const output: Record<string, Record<string, string>> = {};
    for (const node of doc.nodes) {
      output[node.id] = resolveNodeStyleProps(node, doc);
    }
    return output;
  }, [doc]);
  const bodyEditorChipTheme = useMemo(
    () => chipThemeForNodeFill(bodyEditorNode ? resolvedStyleByNodeId[bodyEditorNode.id]?.bg : undefined),
    [bodyEditorNode, resolvedStyleByNodeId]
  );
  const bodyEditorNodeStyleProps = useMemo(
    () => (bodyEditorNode ? resolvedStyleByNodeId[bodyEditorNode.id] ?? defaultStyleProps : defaultStyleProps),
    [bodyEditorNode, defaultStyleProps, resolvedStyleByNodeId]
  );
  const bodyEditorStyleExplanation = useMemo(
    () => (bodyEditorNode ? resolveNodeStyleExplanation(bodyEditorNode, rawStyleByTag, showMultipleEmoji) : []),
    [bodyEditorNode, rawStyleByTag, showMultipleEmoji]
  );

  const refreshNodeTagInputAnchor = useCallback(() => {
    const input = nodeTagInputRef.current;
    if (!input) return;
    const caret = input.selectionStart ?? input.value.length;
    setNodeTagInputAnchor(textareaCaretClientRect(input, caret));
  }, []);

  useEffect(() => {
    if (!bodyEditorNode || !anchoredBodyEditorMetrics) return;
    const stored = bodyEditorSizeByNodeId[bodyEditorNode.id];
    if (!stored) return;
    if (
      Math.abs(stored.width - anchoredBodyEditorMetrics.width) > 2 ||
      Math.abs(stored.height - anchoredBodyEditorMetrics.height) > 2
    ) {
      appendBodyDebug("anchored.metrics.clamped", {
        nodeId: bodyEditorNode.id,
        storedWidth: stored.width,
        storedHeight: stored.height,
        renderedWidth: anchoredBodyEditorMetrics.width,
        renderedHeight: anchoredBodyEditorMetrics.height
      });
    }
  }, [anchoredBodyEditorMetrics, bodyEditorNode, bodyEditorSizeByNodeId]);

  useEffect(() => {
    if (!editingNodeId) return;
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    editor.select();
  }, [editingNodeId]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(TEAROFF_BUS_CHANNEL);
    tearOffBusRef.current = channel;
    channel.onmessage = (event: MessageEvent<TearOffBusMessage>) => {
      const payload = event.data;
      if (!payload || typeof payload !== "object") return;
      if (payload.kind === "request-state") {
        const node = useAppStore.getState().doc.nodes.find((entry) => entry.id === payload.nodeId);
        appendBodyDebug("tearoff.bus.request", {
          nodeId: payload.nodeId,
          requesterLabel: payload.requesterLabel,
          exists: Boolean(node),
          bodyLength: node?.body.length ?? 0
        });
        const message: TearOffBusMessage = {
          kind: "state",
          nodeId: payload.nodeId,
          title: node?.title ?? "",
          body: node?.body ?? "",
          exists: Boolean(node),
          nodeBg: node ? resolvedStyleByNodeId[node.id]?.bg ?? "" : "",
          textFont: node ? styleTextFont(resolvedStyleByNodeId[node.id]) : "inherit",
          titleFont: node ? styleTitleFont(resolvedStyleByNodeId[node.id]) : "inherit",
          tags: node?.tags ?? [],
          allTags: allKnownTags,
          styles: doc.styles ?? [],
          rules: doc.rules ?? [],
          styleTagPreviews,
          requesterLabel: payload.requesterLabel
        };
        channel.postMessage(message);
        return;
      }
      if (payload.kind === "update-body") {
        setNodeBody(payload.nodeId, payload.body);
        return;
      }
      if (payload.kind === "update-title") {
        setNodeTitle(payload.nodeId, payload.title);
        return;
      }
      if (payload.kind === "update-tags") {
        setNodeTags(payload.nodeId, payload.tags);
        return;
      }
      if (payload.kind === "begin-edit") {
        beginNativeTearOffHistorySession(payload);
        return;
      }
      if (payload.kind === "end-edit") {
        endNativeTearOffHistorySession(payload);
        return;
      }
      if (payload.kind === "closed") {
        endNativeTearOffHistorySessionsForRequester(payload.requesterLabel);
        setNativeTearOffWindows((current) => current.filter((entry) => entry.label !== payload.requesterLabel));
      }
    };
    return () => {
      channel.close();
      if (tearOffBusRef.current === channel) {
        tearOffBusRef.current = null;
      }
    };
  }, [
    allKnownTags,
    beginNativeTearOffHistorySession,
    doc.rules,
    doc.styles,
    endNativeTearOffHistorySession,
    endNativeTearOffHistorySessionsForRequester,
    resolvedStyleByNodeId,
    setNodeBody,
    setNodeTags,
    setNodeTitle,
    styleTagPreviews
  ]);

  useEffect(() => {
    if (!hasTauriRuntime()) return;
    let unlistenRequest: (() => void) | null = null;
    let unlistenUpdate: (() => void) | null = null;
    let unlistenUpdateTitle: (() => void) | null = null;
    let unlistenUpdateTags: (() => void) | null = null;
    let unlistenBeginEdit: (() => void) | null = null;
    let unlistenEndEdit: (() => void) | null = null;
    let unlistenCommitTag: (() => void) | null = null;
    let unlistenClosed: (() => void) | null = null;
    let disposed = false;

    void listenTauriEvent<TearOffRequestPayload>(TEAROFF_REQUEST_EVENT, (payload) => {
      if (disposed) return;
      const node = useAppStore.getState().doc.nodes.find((entry) => entry.id === payload.nodeId);
      appendBodyDebug("tearoff.state.request", {
        nodeId: payload.nodeId,
        requesterLabel: payload.requesterLabel,
        exists: Boolean(node),
        bodyLength: node?.body.length ?? 0
      });
      void emitTauriEvent(TEAROFF_STATE_EVENT, {
        nodeId: payload.nodeId,
        title: node?.title ?? "",
        body: node?.body ?? "",
        exists: Boolean(node),
        nodeBg: node ? resolvedStyleByNodeId[node.id]?.bg ?? "" : "",
        textFont: node ? styleTextFont(resolvedStyleByNodeId[node.id]) : "inherit",
        titleFont: node ? styleTitleFont(resolvedStyleByNodeId[node.id]) : "inherit",
        tags: node?.tags ?? [],
        allTags: allKnownTags,
        styles: doc.styles ?? [],
        rules: doc.rules ?? [],
        styleTagPreviews,
        requesterLabel: payload.requesterLabel
      });
      tearOffBusRef.current?.postMessage({
        kind: "state",
        nodeId: payload.nodeId,
        title: node?.title ?? "",
        body: node?.body ?? "",
        exists: Boolean(node),
        nodeBg: node ? resolvedStyleByNodeId[node.id]?.bg ?? "" : "",
        textFont: node ? styleTextFont(resolvedStyleByNodeId[node.id]) : "inherit",
        titleFont: node ? styleTitleFont(resolvedStyleByNodeId[node.id]) : "inherit",
        tags: node?.tags ?? [],
        allTags: allKnownTags,
        styles: doc.styles ?? [],
        rules: doc.rules ?? [],
        styleTagPreviews,
        requesterLabel: payload.requesterLabel
      } satisfies TearOffBusMessage);
    }).then((fn) => {
      unlistenRequest = fn;
    });

    void listenTauriEvent<TearOffBodyUpdatePayload>(TEAROFF_UPDATE_EVENT, (payload) => {
      if (disposed) return;
      setNodeBody(payload.nodeId, payload.body);
    }).then((fn) => {
      unlistenUpdate = fn;
    });

    void listenTauriEvent<TearOffTitleUpdatePayload>(TEAROFF_UPDATE_TITLE_EVENT, (payload) => {
      if (disposed) return;
      setNodeTitle(payload.nodeId, payload.title);
    }).then((fn) => {
      unlistenUpdateTitle = fn;
    });

    void listenTauriEvent<TearOffTagsUpdatePayload>(TEAROFF_UPDATE_TAGS_EVENT, (payload) => {
      if (disposed) return;
      setNodeTags(payload.nodeId, payload.tags);
    }).then((fn) => {
      unlistenUpdateTags = fn;
    });

    void listenTauriEvent<TearOffEditSessionPayload>(TEAROFF_BEGIN_EDIT_EVENT, (payload) => {
      if (disposed) return;
      beginNativeTearOffHistorySession(payload);
    }).then((fn) => {
      unlistenBeginEdit = fn;
    });

    void listenTauriEvent<TearOffEditSessionPayload>(TEAROFF_END_EDIT_EVENT, (payload) => {
      if (disposed) return;
      endNativeTearOffHistorySession(payload);
    }).then((fn) => {
      unlistenEndEdit = fn;
    });

    void listenTauriEvent<TearOffCommitTagPayload>(TEAROFF_COMMIT_TAG_EVENT, (payload) => {
      if (disposed) return;
      const next = commitBodyTag(payload.nodeId, payload.body, payload.cursor, payload.triggerKey);
      if (next != null) {
        setNodeBody(payload.nodeId, next);
      }
    }).then((fn) => {
      unlistenCommitTag = fn;
    });

    void listenTauriEvent<TearOffClosedPayload>(TEAROFF_CLOSED_EVENT, (payload) => {
      if (disposed) return;
      appendBodyDebug("tearoff.native.closed.event", payload as unknown as Record<string, unknown>);
      endNativeTearOffHistorySessionsForRequester(payload.requesterLabel);
      setNativeTearOffWindows((current) => current.filter((entry) => entry.label !== payload.requesterLabel));
    }).then((fn) => {
      unlistenClosed = fn;
    });

    return () => {
      disposed = true;
      unlistenRequest?.();
      unlistenUpdate?.();
      unlistenUpdateTitle?.();
      unlistenUpdateTags?.();
      unlistenBeginEdit?.();
      unlistenEndEdit?.();
      unlistenCommitTag?.();
      unlistenClosed?.();
    };
  }, [
    allKnownTags,
    beginNativeTearOffHistorySession,
    commitBodyTag,
    endNativeTearOffHistorySession,
    endNativeTearOffHistorySessionsForRequester,
    resolvedStyleByNodeId,
    setNodeBody,
    setNodeTags,
    setNodeTitle
  ]);

  useEffect(() => {
    if (!bodyEditorNodeId) return;
    appendBodyDebug("anchored.open", { nodeId: bodyEditorNodeId, focusTarget: detailsPopoverFocusTarget });
    const id = window.requestAnimationFrame(() => {
      if (detailsPopoverFocusTarget === "tags") {
        nodeTagInputRef.current?.focus();
        return;
      }
      bodyEditorRef.current?.focusEnd();
    });
    return () => window.cancelAnimationFrame(id);
  }, [bodyEditorNodeId, detailsPopoverFocusTarget]);

  useEffect(() => {
    if (!bodyEditorNodeId) {
      setNodeTagInputFocusedNodeId(null);
      setNodeTagPopover(null);
      return;
    }
    setNodeTagPopover((current) =>
      current && current.nodeId === bodyEditorNodeId
        ? current
        : {
            nodeId: bodyEditorNodeId,
            query: "",
            activeIndex: 0
          }
    );
  }, [bodyEditorNodeId]);

  useEffect(() => {
    if (!anchoredBodyResizing || !bodyEditorNodeId) return;
    let frame = 0;
    const pump = (): void => {
      const rect = bodyEditorPopoverRef.current?.getBoundingClientRect();
      if (rect) {
        setBodyEditorSizeByNodeId((current) => ({
          ...current,
          [bodyEditorNodeId]: { width: Math.round(rect.width), height: Math.round(rect.height) }
        }));
      }
      frame = window.requestAnimationFrame(pump);
    };
    frame = window.requestAnimationFrame(pump);
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [anchoredBodyResizing, bodyEditorNodeId]);

  useEffect(() => {
    if (!nodeTagPopover) return;
    const limit = Math.max(0, nodeTagPopoverOptions.length - 1);
    if (nodeTagPopover.activeIndex > limit) {
      setNodeTagPopover((current) => (current ? { ...current, activeIndex: 0 } : current));
    }
  }, [nodeTagPopover, nodeTagPopoverOptions.length]);

  useEffect(() => {
    draggingTagChipRef.current = draggingTagChip;
  }, [draggingTagChip]);

  useEffect(() => {
    const clearPopoverTimers = (): void => {
      if (popoverPauseTimerRef.current != null) {
        window.clearTimeout(popoverPauseTimerRef.current);
        popoverPauseTimerRef.current = null;
      }
      if (popoverSettleTimerRef.current != null) {
        window.clearTimeout(popoverSettleTimerRef.current);
        popoverSettleTimerRef.current = null;
      }
      popoverSettlingRef.current = false;
      popoverPendingDropRef.current = null;
    };

    const captureTagPopoverRects = (nodeId: string): Map<string, DOMRect> => {
      const container = tagPopoverAssignedRef.current;
      if (!container) return new Map();
      const rects = new Map<string, DOMRect>();
      for (const [key, element] of tagPopoverChipRefs.current.entries()) {
        if (!key.startsWith(`${nodeId}:`)) continue;
        if (!container.contains(element)) continue;
        rects.set(key, element.getBoundingClientRect());
      }
      return rects;
    };

    const animateTagPopoverReflow = (nodeId: string): void => {
      if (tagPopoverFlipFrameRef.current != null) {
        window.cancelAnimationFrame(tagPopoverFlipFrameRef.current);
      }
      const pendingRects = tagPopoverPendingRectsRef.current;
      if (!pendingRects || pendingRects.size === 0) return;
      tagPopoverFlipFrameRef.current = window.requestAnimationFrame(() => {
        const container = tagPopoverAssignedRef.current;
        if (!container) return;
        const moving: HTMLElement[] = [];
        for (const [key, element] of tagPopoverChipRefs.current.entries()) {
          if (!key.startsWith(`${nodeId}:`)) continue;
          if (!container.contains(element)) continue;
          const prevRect = pendingRects.get(key);
          if (!prevRect) continue;
          const nextRect = element.getBoundingClientRect();
          const dx = prevRect.left - nextRect.left;
          const dy = prevRect.top - nextRect.top;
          if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
          element.style.transition = "none";
          element.style.transform = `translate(${dx}px, ${dy}px)`;
          moving.push(element);
        }
        if (moving.length > 0) {
          // Force layout before playing transform transition.
          // eslint-disable-next-line @typescript-eslint/no-unused-expressions
          container.getBoundingClientRect();
          for (const element of moving) {
            element.style.transition = "transform 150ms cubic-bezier(0.2, 0, 0, 1)";
            element.style.transform = "translate(0, 0)";
          }
          window.setTimeout(() => {
            for (const element of moving) {
              element.style.transition = "";
              element.style.transform = "";
            }
          }, 180);
        }
        tagPopoverPendingRectsRef.current = null;
        tagPopoverFlipFrameRef.current = null;
      });
    };

    const releaseTagDrag = (clientX?: number, clientY?: number): void => {
      const currentTagDrag = draggingTagChipRef.current;
      if (!currentTagDrag) {
        pendingTagChipDragRef.current = null;
        return;
      }
      if (currentTagDrag.surface === "popover" && popoverSettlingRef.current) {
        popoverPendingDropRef.current = { clientX, clientY };
        return;
      }
      clearPopoverTimers();
      if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
        const hovered = document
          .elementFromPoint(clientX as number, clientY as number)
          ?.closest<HTMLElement>("[data-tag-chip-node][data-tag-chip-index]");
        const hoveredNodeId = hovered?.dataset.tagChipNode;
        const hoveredIndex = hovered?.dataset.tagChipIndex ? Number.parseInt(hovered.dataset.tagChipIndex, 10) : Number.NaN;
        if (hoveredNodeId === currentTagDrag.nodeId && Number.isFinite(hoveredIndex)) {
          if (currentTagDrag.fromIndex !== hoveredIndex || currentTagDrag.movingIndices.length > 1) {
            moveTagsOnNode(currentTagDrag.nodeId, currentTagDrag.movingIndices, hoveredIndex);
          }
          draggingTagChipRef.current = null;
          setDraggingTagChip(null);
          return;
        }
      }
      if (currentTagDrag.fromIndex !== currentTagDrag.hoverIndex || currentTagDrag.movingIndices.length > 1) {
        moveTagsOnNode(currentTagDrag.nodeId, currentTagDrag.movingIndices, currentTagDrag.hoverIndex);
      }
      draggingTagChipRef.current = null;
      pendingTagChipDragRef.current = null;
      setDraggingTagChip(null);
    };

    const schedulePopoverPauseCommit = (): void => {
      if (popoverPauseTimerRef.current != null) {
        window.clearTimeout(popoverPauseTimerRef.current);
      }
      popoverPauseTimerRef.current = window.setTimeout(() => {
        const currentTagDrag = draggingTagChipRef.current;
        if (!currentTagDrag || currentTagDrag.surface !== "popover") return;
        if (popoverSettlingRef.current) return;
        if (currentTagDrag.fromIndex === currentTagDrag.hoverIndex) return;
        const nextIndex = currentTagDrag.hoverIndex;
        const tagCount = nodeById.get(currentTagDrag.nodeId)?.tags?.length ?? 0;
        const nextMovingIndices = movedTagIndicesAfterReorder(currentTagDrag.movingIndices, nextIndex, tagCount);
        popoverSettlingRef.current = true;
        tagPopoverPendingRectsRef.current = captureTagPopoverRects(currentTagDrag.nodeId);
        moveTagsOnNode(currentTagDrag.nodeId, currentTagDrag.movingIndices, nextIndex);
        animateTagPopoverReflow(currentTagDrag.nodeId);
        setDraggingTagChip((current) =>
          current && current.nodeId === currentTagDrag.nodeId && current.surface === "popover"
            ? {
                ...current,
                fromIndex: nextMovingIndices[0] ?? nextIndex,
                hoverIndex: nextMovingIndices[0] ?? nextIndex,
                movingIndices: nextMovingIndices.length > 0 ? nextMovingIndices : [nextIndex]
              }
            : current
        );
        if (popoverSettleTimerRef.current != null) {
          window.clearTimeout(popoverSettleTimerRef.current);
        }
        popoverSettleTimerRef.current = window.setTimeout(() => {
          popoverSettlingRef.current = false;
          const pending = popoverPendingDropRef.current;
          if (pending) {
            popoverPendingDropRef.current = null;
            releaseTagDrag(pending.clientX, pending.clientY);
            return;
          }
          const latestDrag = draggingTagChipRef.current;
          if (
            latestDrag &&
            latestDrag.surface === "popover" &&
            latestDrag.nodeId === currentTagDrag.nodeId &&
            latestDrag.fromIndex !== latestDrag.hoverIndex
          ) {
            schedulePopoverPauseCommit();
          }
        }, 150);
      }, 110);
    };

    const onWindowMouseMove = (event: globalThis.MouseEvent): void => {
      let currentTagDrag = draggingTagChipRef.current;
      if (!currentTagDrag) {
        const pendingTagDrag = pendingTagChipDragRef.current;
        if (!pendingTagDrag) return;
        if ((event.buttons & 1) === 0) {
          pendingTagChipDragRef.current = null;
          return;
        }
        const dx = event.clientX - pendingTagDrag.startClientX;
        const dy = event.clientY - pendingTagDrag.startClientY;
        if (Math.hypot(dx, dy) < TAG_CHIP_DRAG_START_DISTANCE) return;
        pendingTagChipDragRef.current = null;
        currentTagDrag = {
          nodeId: pendingTagDrag.nodeId,
          fromIndex: pendingTagDrag.fromIndex,
          hoverIndex: pendingTagDrag.fromIndex,
          movingIndices: pendingTagDrag.movingIndices,
          tag: pendingTagDrag.tag,
          surface: pendingTagDrag.surface,
          clientX: event.clientX,
          clientY: event.clientY
        };
        draggingTagChipRef.current = currentTagDrag;
        setDraggingTagChip(currentTagDrag);
      }
      const hovered = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>("[data-tag-chip-node][data-tag-chip-index]");
      const hoveredNodeId = hovered?.dataset.tagChipNode;
      const hoveredIndex = hovered?.dataset.tagChipIndex ? Number.parseInt(hovered.dataset.tagChipIndex, 10) : Number.NaN;
      const nextHoverIndex =
        hoveredNodeId === currentTagDrag.nodeId && Number.isFinite(hoveredIndex) ? hoveredIndex : currentTagDrag.hoverIndex;
      setDraggingTagChip({
        ...currentTagDrag,
        clientX: event.clientX,
        clientY: event.clientY,
        hoverIndex: nextHoverIndex
      });
      if (currentTagDrag.surface === "popover" && hoveredNodeId === currentTagDrag.nodeId && Number.isFinite(hoveredIndex)) {
        if (!popoverSettlingRef.current) {
          schedulePopoverPauseCommit();
        }
      }
    };

    const onWindowMouseUp = (event: globalThis.MouseEvent): void => {
      const currentLinkSource = useAppStore.getState().linkModeSource;
      if (dragState && !currentLinkSource) {
        const updates = dragState.movingIds.map((id) => ({
          id,
          x: dragState.origins[id].x + dragState.dx,
          y: dragState.origins[id].y + dragState.dy
        }));
        updateNodePositions(updates);
      }
      if (currentLinkSource) {
        const dropNodeId = document
          .elementFromPoint(event.clientX, event.clientY)
          ?.closest<HTMLElement>("[data-node-id]")
          ?.getAttribute("data-node-id");
        if (dropNodeId && dropNodeId !== currentLinkSource) {
          commitLink(dropNodeId);
        } else {
          endLinkMode();
        }
        setLinkStartsFromHandle(false);
        setHoverLinkTarget(null);
      }
      if (dragHistoryActiveRef.current) {
        dragHistoryActiveRef.current = false;
        endHistoryTransaction();
      }
      if (resizeHistoryActiveRef.current) {
        resizeHistoryActiveRef.current = false;
        endHistoryTransaction();
      }
      setDragState(null);
      setPanState(null);
      setResizeState(null);
      setAnchoredBodyResizing(false);
      releaseTagDrag(event.clientX, event.clientY);
    };

    const onWindowPointerUp = (event: globalThis.PointerEvent): void => {
      setAnchoredBodyResizing(false);
      releaseTagDrag(event.clientX, event.clientY);
    };

    const onWindowPointerCancel = (): void => {
      setAnchoredBodyResizing(false);
      releaseTagDrag();
    };

    const onWindowBlur = (): void => {
      setAnchoredBodyResizing(false);
      releaseTagDrag();
    };

    window.addEventListener("mousemove", onWindowMouseMove);
    window.addEventListener("mouseup", onWindowMouseUp);
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerCancel);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      clearPopoverTimers();
      if (tagPopoverFlipFrameRef.current != null) {
        window.cancelAnimationFrame(tagPopoverFlipFrameRef.current);
        tagPopoverFlipFrameRef.current = null;
      }
      tagPopoverPendingRectsRef.current = null;
      window.removeEventListener("mousemove", onWindowMouseMove);
      window.removeEventListener("mouseup", onWindowMouseUp);
      window.removeEventListener("pointerup", onWindowPointerUp);
      window.removeEventListener("pointercancel", onWindowPointerCancel);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [commitLink, dragState, endLinkMode, moveTagsOnNode, nodeById, updateNodePositions]);

  useEffect(() => {
    const active = Boolean(
      dragState || panState || lassoState || resizeState || linkModeSource || draggingTagChip || tornOffDrag || anchoredBodyResizing
    );
    const draggingTag = Boolean(draggingTagChip);
    document.body.classList.toggle("mnc-no-select", active);
    document.body.classList.toggle("mnc-dragging-tag-chip", draggingTag);
    return () => {
      document.body.classList.remove("mnc-no-select");
      document.body.classList.remove("mnc-dragging-tag-chip");
    };
  }, [anchoredBodyResizing, dragState, panState, lassoState, resizeState, linkModeSource, draggingTagChip, tornOffDrag]);

  useEffect(() => {
    if (!nodeTagPopover) return;
    const onWindowMouseDown = (event: globalThis.MouseEvent): void => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-node-tag-popover]")) return;
      if (target.closest("[data-node-tag-handle]")) return;
      if (target.closest("[data-node-body-popover]")) return;
      if (target.closest("[data-node-body-tearoff]")) return;
      if (target.closest("[data-node-text-handle]")) return;
      setNodeTagPopover(null);
    };
    window.addEventListener("mousedown", onWindowMouseDown);
    return () => window.removeEventListener("mousedown", onWindowMouseDown);
  }, [nodeTagPopover]);

  useEffect(() => {
    if (!styleExplanationSurface) return;
    const onWindowMouseDown = (event: globalThis.MouseEvent): void => {
      const target = event.target as Node | null;
      if (styleExplanationRef.current?.contains(target)) return;
      if (styleExplanationPopoverRef.current?.contains(target)) return;
      setStyleExplanationSurface(null);
      setStyleExplanationAnchor(null);
    };
    const onWindowKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        setStyleExplanationSurface(null);
        setStyleExplanationAnchor(null);
      }
    };
    window.addEventListener("mousedown", onWindowMouseDown);
    window.addEventListener("keydown", onWindowKeyDown);
    return () => {
      window.removeEventListener("mousedown", onWindowMouseDown);
      window.removeEventListener("keydown", onWindowKeyDown);
    };
  }, [styleExplanationSurface]);

  useLayoutEffect(() => {
    if (!styleExplanationSurface || !styleExplanationAnchor || !styleExplanationPopoverRef.current) return;
    const rect = styleExplanationPopoverRef.current.getBoundingClientRect();
    const nextAnchor = clampStyleExplanationAnchor(styleExplanationAnchor, { width: rect.width, height: rect.height });
    if (nextAnchor.left !== styleExplanationAnchor.left || nextAnchor.top !== styleExplanationAnchor.top) {
      setStyleExplanationAnchor(nextAnchor);
    }
  }, [styleExplanationAnchor, styleExplanationSurface, bodyEditorStyleExplanation.length, tornOffEditors.length]);

  useEffect(() => {
    const onGlobalKeyDown = (event: globalThis.KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const isTextEditingTarget =
        target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable === true;
      if (isTextEditingTarget) return;

      if (event.key === "Enter" && !event.shiftKey && !editingNodeId) {
        const recent = lastInlineEnterRef.current;
        if (recent && Date.now() - recent.at < 900) {
          event.preventDefault();
          if (!isReadOnly) {
            const createdId = createNode(recent.x, recent.y + recent.height + 24);
            if (createdId) {
              setEditingNodeId(createdId);
              setAutoLayoutEditingNodeId(createdId);
              const createdNode = useAppStore.getState().doc.nodes.find((entry) => entry.id === createdId);
              const root = rootRef.current;
              if (createdNode && root) {
                const currentViewport = useAppStore.getState().viewport;
                const margin = 24;
                const screenLeft = createdNode.x * currentViewport.scale + currentViewport.x;
                const screenTop = createdNode.y * currentViewport.scale + currentViewport.y;
                const screenRight = (createdNode.x + createdNode.width) * currentViewport.scale + currentViewport.x;
                const screenBottom = (createdNode.y + createdNode.height) * currentViewport.scale + currentViewport.y;
                let dx = 0;
                let dy = 0;
                if (screenRight > root.clientWidth - margin) dx = root.clientWidth - margin - screenRight;
                if (screenLeft < margin) dx = margin - screenLeft;
                if (screenBottom > root.clientHeight - margin) dy = root.clientHeight - margin - screenBottom;
                if (screenTop < margin) dy = margin - screenTop;
                if (dx !== 0 || dy !== 0) {
                  setViewport({ x: currentViewport.x + dx, y: currentViewport.y + dy });
                }
              }
            }
          }
          lastInlineEnterRef.current = null;
          return;
        }
        if (!isReadOnly && selectedIds.length === 1) {
          event.preventDefault();
          setEditingNodeId(selectedIds[0]);
          setAutoLayoutEditingNodeId(null);
          clearEdgeSelection();
          return;
        }
      }

      if (event.key === "Delete" || event.key === "Backspace") {
        if (selectedEdgeId) {
          event.preventDefault();
          deleteSelectedEdge();
          return;
        }
        if (selectedIds.length > 0 && activeSelectedTagChips.length === 0) {
          event.preventDefault();
          deleteSelectedNodes();
          return;
        }
      }
      if (event.key === "Escape" && linkModeSource) {
        event.preventDefault();
        endLinkMode();
        setHoverLinkTarget(null);
        setLinkStartsFromHandle(false);
        return;
      }
      if (event.key === "Escape" && nodeTagPopover) {
        setNodeTagPopover(null);
        setBodyEditorNodeId(null);
      }
      if (event.key === "Tab" && !event.shiftKey && selectedIds.length === 1) {
        event.preventDefault();
        const nodeId = selectedIds[0];
        if (!anyTornOffNodeIds.has(nodeId)) {
          setDetailsPopoverFocusTarget("body");
          setBodyEditorNodeId(nodeId);
        }
        clearEdgeSelection();
      }
    };

    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [
    clearEdgeSelection,
    createNode,
    deleteSelectedEdge,
    deleteSelectedNodes,
    editingNodeId,
    isReadOnly,
    selectedEdgeId,
    selectedIds,
    activeSelectedTagChips.length,
    endLinkMode,
    linkModeSource,
    setViewport,
    nodeTagPopover,
    setHoverLinkTarget,
    anyTornOffNodeIds
  ]);

  useEffect(() => {
    if (activeSelectedTagChips.length === 0) return;
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== "Backspace" && event.key !== "Delete") return;
      const seen = new Set<string>();
      for (const chip of activeSelectedTagChips) {
        const key = `${chip.nodeId}:${chip.tag}`;
        if (seen.has(key)) continue;
        seen.add(key);
        removeTagFromNode(chip.nodeId, chip.tag);
      }
      setSelectedNodeTagChips([]);
      setSelectedPopoverTagChips([]);
      setActiveTagSelectionSurface(null);
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeSelectedTagChips, removeTagFromNode]);

  useEffect(() => {
    if (!bodyEditorNodeId) return;
    const exists = doc.nodes.some((node) => node.id === bodyEditorNodeId);
    if (!exists) {
      appendBodyDebug("anchored.close.missing-node", { nodeId: bodyEditorNodeId });
      setBodyEditorNodeId(null);
    }
  }, [bodyEditorNodeId, doc.nodes]);

  useEffect(() => {
    if (editingNodeId == null && inlineTitleHistoryNodeRef.current != null) {
      inlineTitleHistoryNodeRef.current = null;
      endHistoryTransaction();
    }
  }, [editingNodeId, endHistoryTransaction]);

  useEffect(() => {
    if (bodyEditorNodeId == null && bodyEditorHistoryNodeRef.current != null) {
      bodyEditorHistoryNodeRef.current = null;
      endHistoryTransaction();
    }
  }, [bodyEditorNodeId, endHistoryTransaction]);

  useEffect(() => {
    const existing = new Set(doc.nodes.map((node) => node.id));
    setTornOffEditors((current) => current.filter((entry) => existing.has(entry.nodeId)));
    setNativeTearOffWindows((current) => current.filter((entry) => existing.has(entry.nodeId)));
  }, [doc.nodes]);

  useEffect(() => {
    if (!hasTauriRuntime()) return;
    for (const { nodeId, label } of nativeTearOffWindows) {
      const node = doc.nodes.find((entry) => entry.id === nodeId);
      const textFont = node ? styleTextFont(resolvedStyleByNodeId[node.id]) : "inherit";
      const titleFont = node ? styleTitleFont(resolvedStyleByNodeId[node.id]) : "inherit";
      const tags = node?.tags ?? [];
      const nodeBg = node ? resolvedStyleByNodeId[node.id]?.bg ?? "" : "";
      const tagsKey = tags.join("\u0000");
      const allTagsKey = allKnownTags.join("\u0000");
      const allNodesKey = wikiLinkNodes.map((node) => `${node.id}\u0001${node.title}`).join("\u0000");
      const stylesKey = JSON.stringify(doc.styles ?? []);
      const rulesKey = JSON.stringify(doc.rules ?? []);
      const payload = {
        nodeId,
        title: node?.title ?? "",
        body: node?.body ?? "",
        exists: Boolean(node),
        nodeBg,
        textFont,
        titleFont,
        tags,
        allTags: allKnownTags,
        allNodes: wikiLinkNodes,
        styles: doc.styles ?? [],
        rules: doc.rules ?? [],
        styleTagPreviews,
        requesterLabel: label
      };
      const prev = nativeTearOffLastStateRef.current[label];
      if (
        prev &&
        prev.title === payload.title &&
        prev.body === payload.body &&
        prev.exists === payload.exists &&
        prev.textFont === payload.textFont &&
        prev.titleFont === payload.titleFont &&
        prev.nodeBg === payload.nodeBg &&
        prev.tagsKey === tagsKey &&
        prev.allTagsKey === allTagsKey &&
        prev.allNodesKey === allNodesKey &&
        prev.stylesKey === stylesKey &&
        prev.rulesKey === rulesKey &&
        prev.styleTagPreviews === styleTagPreviews
      ) {
        continue;
      }
      nativeTearOffLastStateRef.current[label] = {
        title: payload.title,
        body: payload.body,
        exists: payload.exists,
        textFont: payload.textFont,
        titleFont: payload.titleFont,
        nodeBg: payload.nodeBg,
        tagsKey,
        allTagsKey,
        allNodesKey,
        stylesKey,
        rulesKey,
        styleTagPreviews
      };
      void emitTauriEvent(TEAROFF_STATE_EVENT, payload);
      tearOffBusRef.current?.postMessage({
        kind: "state",
        ...payload
      } satisfies TearOffBusMessage);
    }
  }, [allKnownTags, doc.nodes, doc.rules, doc.styles, nativeTearOffWindows, resolvedStyleByNodeId, styleTagPreviews, wikiLinkNodes]);

  useEffect(() => {
    if (!bodyEditorNode || !anchoredBodyEditorMetrics) return;
    if (anchoredBodyResizing) return;
    const root = rootRef.current;
    if (!root) return;
    const margin = 12;
    const maxVisibleWidth = root.clientWidth - margin * 2;
    const maxVisibleHeight = root.clientHeight - margin * 2;
    const right = anchoredBodyEditorMetrics.left + anchoredBodyEditorMetrics.width;
    const bottom = anchoredBodyEditorMetrics.top + anchoredBodyEditorMetrics.height;
    let dx = 0;
    let dy = 0;
    if (anchoredBodyEditorMetrics.width <= maxVisibleWidth) {
      if (right > root.clientWidth - margin) dx = root.clientWidth - margin - right;
      if (anchoredBodyEditorMetrics.left < margin) dx = margin - anchoredBodyEditorMetrics.left;
    }
    if (anchoredBodyEditorMetrics.height <= maxVisibleHeight) {
      if (bottom > root.clientHeight - margin) dy = root.clientHeight - margin - bottom;
      if (anchoredBodyEditorMetrics.top < margin) dy = margin - anchoredBodyEditorMetrics.top;
    }
    if (dx !== 0 || dy !== 0) {
      setViewport({ x: viewport.x + dx, y: viewport.y + dy });
    }
  }, [anchoredBodyEditorMetrics, anchoredBodyResizing, bodyEditorNode, setViewport, viewport.x, viewport.y]);

  useEffect(() => {
    if (!bodyEditorNodeId) return;
    const element = bodyEditorPopoverRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      if (anchoredBodyResizing) return;
      const entry = entries[0];
      if (!entry) return;
      const target = entry.target as HTMLElement;
      // Read border-box size so we do not feed content-box dimensions back into
      // the controlled width/height style and create a shrink loop.
      const rect = target.getBoundingClientRect();
      const next = { width: Math.round(rect.width), height: Math.round(rect.height) };
      appendBodyDebug("anchored.resize.observer", { nodeId: bodyEditorNodeId, width: next.width, height: next.height });
      setBodyEditorSizeByNodeId((current) => {
        const prev = current[bodyEditorNodeId];
        if (prev && prev.width === next.width && prev.height === next.height) return current;
        return { ...current, [bodyEditorNodeId]: next };
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [anchoredBodyResizing, bodyEditorNodeId]);

  useEffect(() => {
    if (!nodeTagPopover || !nodeTagInputFocusedNodeId) return;
    refreshNodeTagInputAnchor();
  }, [
    anchoredBodyEditorMetrics?.height,
    anchoredBodyEditorMetrics?.left,
    anchoredBodyEditorMetrics?.top,
    anchoredBodyEditorMetrics?.width,
    nodeTagInputFocusedNodeId,
    nodeTagPopover,
    refreshNodeTagInputAnchor,
    viewport.scale,
    viewport.x,
    viewport.y
  ]);

  useEffect(() => {
    if (!tornOffDrag) return;
    const onMove = (event: globalThis.MouseEvent): void => {
      const dx = event.clientX - tornOffDrag.startX;
      const dy = event.clientY - tornOffDrag.startY;
      setTornOffEditors((current) =>
        current.map((entry) =>
          entry.nodeId === tornOffDrag.nodeId
            ? {
                ...entry,
                left: Math.round(tornOffDrag.originLeft + dx),
                top: Math.round(tornOffDrag.originTop + dy)
              }
            : entry
        )
      );
    };
    const onUp = (): void => setTornOffDrag(null);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [tornOffDrag]);

  const scheduleNativeTearOffStateSync = useCallback((label: string, node: MncNode): void => {
    const styleProps = resolvedStyleByNodeId[node.id];
    const textFont = styleTextFont(styleProps);
    const titleFont = styleTitleFont(styleProps);
    const payload = {
      nodeId: node.id,
      title: node.title,
      body: node.body,
      tags: node.tags ?? [],
      allTags: allKnownTags,
      allNodes: wikiLinkNodes,
      exists: true,
      nodeBg: resolvedStyleByNodeId[node.id]?.bg ?? "",
      textFont,
      titleFont,
      styles: doc.styles ?? [],
      rules: doc.rules ?? [],
      styleTagPreviews,
      requesterLabel: label
    };
    const delays = [0, 120, 320, 700];
    for (const delay of delays) {
      window.setTimeout(() => {
        void emitTauriEvent(TEAROFF_STATE_EVENT, payload);
        tearOffBusRef.current?.postMessage({
          kind: "state",
          ...payload
        } satisfies TearOffBusMessage);
      }, delay);
    }
    appendBodyDebug("tearoff.native.state.sync.scheduled", {
      nodeId: node.id,
      label,
      bodyLength: node.body.length,
      tagCount: (node.tags ?? []).length
    });
  }, [allKnownTags, doc.rules, doc.styles, resolvedStyleByNodeId, styleTagPreviews, wikiLinkNodes]);

  useEffect(() => {
    if (!tearOffGrab) return;
    let creating = Boolean(tearOffGrab.creating);
    let nativeLabel = tearOffGrab.nativeLabel ?? null;
    let latestX = tearOffGrab.startX;
    let latestY = tearOffGrab.startY;
    appendBodyDebug("tearoff.grab.start", {
      nodeId: tearOffGrab.nodeId,
      nativeLabel,
      creating
    });

    const onMove = (event: globalThis.MouseEvent): void => {
      latestX = event.clientX;
      latestY = event.clientY;
      const dx = event.clientX - tearOffGrab.startX;
      const dy = event.clientY - tearOffGrab.startY;
      if (Math.hypot(dx, dy) < 2 && !nativeLabel && !creating) return;
      suppressGrabClickRef.current = true;
      if (nativeLabel) {
        void moveTearOffWindowToClientPoint(nativeLabel, latestX, latestY);
        return;
      }
      if (creating) return;

      const node = useAppStore.getState().doc.nodes.find((entry) => entry.id === tearOffGrab.nodeId);
      if (!node) return;
      creating = true;
      void (async () => {
        try {
          if (hasTauriRuntime()) {
            appendBodyDebug("tearoff.native.open.request", { nodeId: node.id, title: node.title });
            const styleProps = resolvedStyleByNodeId[node.id];
            const label = await openBodyTearOffWindow(
              node.id,
              node.title,
              node.body,
              resolvedStyleByNodeId[node.id]?.bg ?? "",
              styleTextFont(styleProps),
              styleTitleFont(styleProps),
              node.tags ?? [],
              allKnownTags,
              wikiLinkNodes,
              doc.styles ?? [],
              doc.rules ?? [],
              styleTagPreviews,
              showMultipleEmoji
            );
            nativeLabel = label;
            setNativeTearOffWindows((current) => [...current.filter((entry) => entry.label !== label), { nodeId: node.id, label }]);
            setBodyEditorNodeId((current) => (current === node.id ? null : current));
            scheduleNativeTearOffStateSync(label, node);
            await moveTearOffWindowToClientPoint(label, latestX, latestY);
            appendBodyDebug("tearoff.drag.native.attach", { nodeId: node.id, label, x: latestX, y: latestY });
            return;
          }
          await tearOffBodyEditorRef.current(node);
          setTearOffGrab(null);
        } catch (error) {
          console.error("Failed during tear-off drag.", error);
          setTearOffGrab(null);
        } finally {
          creating = false;
        }
      })();
    };
    const onUp = (): void => {
      if (nativeLabel) {
        void moveTearOffWindowToClientPoint(nativeLabel, latestX, latestY);
      }
      appendBodyDebug("tearoff.grab.end", {
        nodeId: tearOffGrab.nodeId,
        nativeLabel,
        x: latestX,
        y: latestY
      });
      setTearOffGrab(null);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [allKnownTags, doc.rules, doc.styles, resolvedStyleByNodeId, scheduleNativeTearOffStateSync, styleTagPreviews, tearOffGrab]);

  const visibleNodes = useMemo(() => {
    const viewLeft = -viewport.x / viewport.scale;
    const viewTop = -viewport.y / viewport.scale;
    const viewRight = viewLeft + 2400 / viewport.scale;
    const viewBottom = viewTop + 1600 / viewport.scale;

    return renderedNodes.filter((node) => {
      const right = node.x + node.width;
      const bottom = node.y + node.height;
      return right >= viewLeft && node.x <= viewRight && bottom >= viewTop && node.y <= viewBottom;
    });
  }, [renderedNodes, viewport.x, viewport.y, viewport.scale]);

  const magneticNodeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const node of doc.nodes) {
      if (nodeIsMagnetic(node, resolvedStyleByNodeId[node.id] ?? {})) {
        ids.add(node.id);
      }
    }
    return ids;
  }, [doc.nodes, resolvedStyleByNodeId]);

  useEffect(() => {
    setAttachedMagnetByNodeId((current) => {
      const next = computeMagneticOwnership(doc.nodes, magneticNodeIds, current);
      return sameMagnetOwnership(current, next) ? current : next;
    });
  }, [doc.nodes, magneticNodeIds]);

  const visibleMagneticNodes = useMemo(
    () => visibleNodes.filter((node) => magneticNodeIds.has(node.id)),
    [magneticNodeIds, visibleNodes]
  );
  const visibleRegularNodes = useMemo(
    () => visibleNodes.filter((node) => !magneticNodeIds.has(node.id)),
    [magneticNodeIds, visibleNodes]
  );
  const hoverOverNodeId = useMemo(() => {
    if (!pointerWorld) return null;
    const candidates = [...visibleMagneticNodes, ...visibleRegularNodes];
    for (let i = candidates.length - 1; i >= 0; i -= 1) {
      const node = candidates[i];
      if (
        pointerWorld.x >= node.x &&
        pointerWorld.x <= node.x + node.width &&
        pointerWorld.y >= node.y &&
        pointerWorld.y <= node.y + node.height
      ) {
        return node.id;
      }
    }
    return null;
  }, [pointerWorld, visibleMagneticNodes, visibleRegularNodes]);
  const handleHoverNodeId = useMemo(() => {
    if (!pointerWorld) return null;
    const thresholdX = 56 / viewport.scale;
    const upperBand = -12 / viewport.scale;
    const lowerBand = 78 / viewport.scale;
    const candidates = [...visibleRegularNodes, ...visibleMagneticNodes];
    for (let i = candidates.length - 1; i >= 0; i -= 1) {
      const node = candidates[i];
      const cx = node.x + node.width / 2;
      const by = node.y + node.height;
      const dy = pointerWorld.y - by;
      if (Math.abs(pointerWorld.x - cx) <= thresholdX && dy >= upperBand && dy <= lowerBand) {
        return node.id;
      }
    }
    return null;
  }, [pointerWorld, viewport.scale, visibleMagneticNodes, visibleRegularNodes]);
  const draggedNodeIds = useMemo(() => new Set(dragState?.movingIds ?? []), [dragState?.movingIds]);
  const isNodeDragActive = useMemo(() => {
    if (!dragState) return false;
    return Math.abs(dragState.dx) + Math.abs(dragState.dy) >= 3;
  }, [dragState]);

  const shiftedBehindIds = useMemo(() => {
    if (!isNodeDragActive) return new Set<string>();
    const leadId = dragState?.movingIds[0];
    if (!leadId) return new Set<string>();
    const lead = nodeById.get(leadId);
    if (!lead) return new Set<string>();
    const leadIsMagnetic = magneticNodeIds.has(leadId);
    const leadRect = nodeRect(lead);
    const shifted = new Set<string>();
    for (const node of renderedNodes) {
      if (draggedNodeIds.has(node.id) || node.id === leadId) continue;
      if (!magneticNodeIds.has(node.id)) continue;
      if (leadIsMagnetic) continue;
      if (intersects(leadRect, nodeRect(node))) shifted.add(node.id);
    }
    return shifted;
  }, [dragState?.movingIds, draggedNodeIds, isNodeDragActive, magneticNodeIds, nodeById, renderedNodes]);
  const bodyLinkFocusIds = useMemo(() => {
    const ids = new Set<string>(selectedIds);
    if (hoverOverNodeId) ids.add(hoverOverNodeId);
    if (editingNodeId) ids.add(editingNodeId);
    if (bodyEditorNodeId) ids.add(bodyEditorNodeId);
    return ids;
  }, [bodyEditorNodeId, editingNodeId, hoverOverNodeId, selectedIds]);
  const selectedNodeIdSet = useMemo(() => new Set<string>(selectedIds), [selectedIds]);

  const edgeBuckets = useMemo(() => {
    const back: EdgeRender[] = [];
    const front: EdgeRender[] = [];
    const allRenders: Array<{ edge: MncEdge; isBodyLink: boolean; id: string }> = [
      ...doc.edges.map((edge) => ({ edge, isBodyLink: false, id: edgeId(edge) })),
      ...derivedBodyEdges.map((edge, index) => ({
        edge,
        isBodyLink: true,
        id: `${edgeId(edge)}|body|${index}`
      }))
    ];
    const pairBuckets = new Map<string, Array<{ edge: MncEdge; isBodyLink: boolean; id: string }>>();
    for (const render of allRenders) {
      const pairKey =
        render.edge.source === render.edge.target
          ? `self:${render.edge.source}`
          : [render.edge.source, render.edge.target].sort().join("|");
      const bucket = pairBuckets.get(pairKey) ?? [];
      bucket.push(render);
      pairBuckets.set(pairKey, bucket);
    }
    const laneOffsetById = new Map<string, number>();
    for (const [pairKey, renders] of pairBuckets.entries()) {
      if (pairKey.startsWith("self:")) {
        renders.forEach((render, index) => {
          laneOffsetById.set(render.id, index * 10);
        });
        continue;
      }
      const forward = renders.filter((render) => render.edge.source < render.edge.target);
      const reverse = renders.filter((render) => render.edge.source > render.edge.target);
      if (forward.length > 0 && reverse.length > 0) {
        assignDirectionalLaneOffsets(forward, 10, laneOffsetById);
        assignDirectionalLaneOffsets(reverse, -10, laneOffsetById);
      } else {
        assignSharedLaneOffsets(renders, laneOffsetById);
      }
    }
    for (const render of allRenders) {
      const edge = render.edge;
      const source = nodeById.get(edge.source);
      const target = nodeById.get(edge.target);
      if (!source || !target) continue;
      if (
        !alwaysShowBodyLinks &&
        render.isBodyLink &&
        selectedEdgeId !== render.id &&
        !bodyLinkFocusIds.has(source.id) &&
        !bodyLinkFocusIds.has(target.id)
      ) {
        continue;
      }
      const testId =
        render.isBodyLink && doc.edges.some((candidate) => edgeId(candidate) === edgeId(edge))
          ? `edge-body-${edge.source}-${edge.target}`
          : `edge-${edge.source}-${edge.target}`;
      const renderEdge: EdgeRender = {
        id: render.id,
        edge,
        isBodyLink: render.isBodyLink,
        laneOffset: laneOffsetById.get(render.id) ?? 0,
        testId
      };
      if (!render.isBodyLink && (magneticNodeIds.has(source.id) || magneticNodeIds.has(target.id))) {
        back.push(renderEdge);
      } else {
        front.push(renderEdge);
      }
    }
    return { back, front };
  }, [alwaysShowBodyLinks, bodyLinkFocusIds, derivedBodyEdges, doc.edges, magneticNodeIds, nodeById, selectedEdgeId]);

  const toWorld = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = rootRef.current?.getBoundingClientRect();
    const x = clientX - (rect?.left ?? 0);
    const y = clientY - (rect?.top ?? 0);
    return {
      x: (x - viewport.x) / viewport.scale,
      y: (y - viewport.y) / viewport.scale
    };
  };

  const toLocal = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = rootRef.current?.getBoundingClientRect();
    return {
      x: clientX - (rect?.left ?? 0),
      y: clientY - (rect?.top ?? 0)
    };
  };

  const closeInlineEditor = (): void => {
    if (!editingNodeId) return;
    editorRef.current?.blur();
  };

  const finalizeInlineNodeTitle = useCallback(
    (node: MncNode): void => {
      const trimmedTitle = node.title.trim();
      if (autoLayoutEditingNodeId === node.id) {
        const size = sizeNodeForTitle(trimmedTitle, titleFontSizePx(resolvedStyleByNodeId[node.id] ?? {}));
        setNodeTitleWithLayout(node.id, trimmedTitle, size.width, size.height);
        delete inlineAutoSizeRef.current[node.id];
      } else {
        setNodeTitle(node.id, trimmedTitle);
      }
      setEditingNodeId(null);
      setAutoLayoutEditingNodeId(null);
      setInlineTagQuery(null);
      if (inlineTitleHistoryNodeRef.current === node.id) {
        inlineTitleHistoryNodeRef.current = null;
        endHistoryTransaction();
      }
    },
    [autoLayoutEditingNodeId, endHistoryTransaction, resolvedStyleByNodeId, setNodeTitle, setNodeTitleWithLayout]
  );

  const commitCanvasTagDrag = useCallback((toIndex?: number): void => {
    const currentTagDrag = draggingTagChipRef.current;
    if (!currentTagDrag) {
      pendingTagChipDragRef.current = null;
      return;
    }
    const targetIndex = typeof toIndex === "number" ? toIndex : currentTagDrag.hoverIndex;
    if (currentTagDrag.fromIndex !== targetIndex || currentTagDrag.movingIndices.length > 1) {
      moveTagsOnNode(currentTagDrag.nodeId, currentTagDrag.movingIndices, targetIndex);
    }
    draggingTagChipRef.current = null;
    pendingTagChipDragRef.current = null;
    setDraggingTagChip(null);
  }, [moveTagsOnNode]);

  const commitCanvasTagDragFromPoint = useCallback((clientX?: number, clientY?: number): void => {
    const currentTagDrag = draggingTagChipRef.current;
    if (!currentTagDrag) return;
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      const hovered = document
        .elementFromPoint(clientX as number, clientY as number)
        ?.closest<HTMLElement>("[data-tag-chip-node][data-tag-chip-index]");
      const hoveredNodeId = hovered?.dataset.tagChipNode;
      const hoveredIndex = hovered?.dataset.tagChipIndex ? Number.parseInt(hovered.dataset.tagChipIndex, 10) : Number.NaN;
      if (hoveredNodeId === currentTagDrag.nodeId && Number.isFinite(hoveredIndex)) {
        commitCanvasTagDrag(hoveredIndex);
        return;
      }
    }
    commitCanvasTagDrag(currentTagDrag.hoverIndex);
  }, [commitCanvasTagDrag]);

  const tagChipShiftClass = (nodeId: string, index: number, surface: "node" | "popover"): string => {
    if (!draggingTagChip || draggingTagChip.nodeId !== nodeId || draggingTagChip.surface !== surface) return "";
    if (draggingTagChip.movingIndices.includes(index)) return " drag-hidden";
    const { fromIndex, hoverIndex } = draggingTagChip;
    if (hoverIndex > fromIndex && index > fromIndex && index <= hoverIndex) return " shift-left";
    if (hoverIndex < fromIndex && index >= hoverIndex && index < fromIndex) return " shift-right";
    return "";
  };

  const draggingTagGhostLabel = useMemo(() => {
    if (!draggingTagChip) return "";
    if (draggingTagChip.movingIndices.length <= 1) {
      return draggingTagChip.tag;
    }
    const node = nodeById.get(draggingTagChip.nodeId);
    if (!node?.tags || node.tags.length === 0) return draggingTagChip.tag;
    const sorted = [...draggingTagChip.movingIndices].sort((a, b) => a - b);
    const leftmostTag = node.tags[sorted[0]] ?? draggingTagChip.tag;
    const extraCount = sorted.length - 1;
    return extraCount > 0 ? `${leftmostTag} +${extraCount}` : leftmostTag;
  }, [draggingTagChip, nodeById]);

  const onCanvasMouseDown = (event: MouseEvent<HTMLDivElement>): void => {
    if (linkModeSource && linkStartsFromHandle) {
      setLinkStartsFromHandle(false);
    }
    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable) &&
      !event.currentTarget.contains(active)
    ) {
      active.blur();
    }
    if (editingNodeId) {
      closeInlineEditor();
    }
    clearCanvasTagChipSelections();
    setNodeTagPopover(null);
    const targetElement = event.target as HTMLElement | null;
    if (!targetElement?.closest("[data-node-body-popover]") && !targetElement?.closest("[data-node-body-tearoff]")) {
      setBodyEditorNodeId(null);
    }
    event.preventDefault();
    const isMiddle = event.button === 1;
    if (isMiddle || spacePressed) {
      clearTextSelection();
      setPanState({ startX: event.clientX, startY: event.clientY, originX: viewport.x, originY: viewport.y });
      return;
    }

    const isCanvasLikeTarget =
      event.target === event.currentTarget || Boolean(targetElement?.closest("svg.edge-layer"));

    if (isCanvasLikeTarget) {
      clearTextSelection();
      const local = toLocal(event.clientX, event.clientY);
      setLassoState({
        startX: local.x,
        startY: local.y,
        currentX: local.x,
        currentY: local.y,
        mode: event.altKey ? "intersect" : "contain"
      });
      if (!event.shiftKey) {
        clearSelection();
      }
    }
  };

  const onEdgeMouseDown = (event: MouseEvent<SVGPathElement>, id: string): void => {
    event.preventDefault();
    event.stopPropagation();
    if (editingNodeId) {
      closeInlineEditor();
    }
    clearCanvasTagChipSelections();
    selectEdge(id);
  };

  const onEdgeDoubleClick = (event: MouseEvent<SVGPathElement>, edge: MncEdge): void => {
    event.preventDefault();
    event.stopPropagation();
    if (!edge.directed) return;
    clearCanvasTagChipSelections();
    setNodeTagPopover(null);
    setBodyEditorNodeId(null);
    focusNodeInCanvas(edge.target, true);
  };

  const onCanvasDoubleClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget || isReadOnly) return;
    const world = toWorld(event.clientX, event.clientY);
    const id = createNode(world.x - 60, world.y - 27);
    if (id) {
      setEditingNodeId(id);
      setAutoLayoutEditingNodeId(id);
    }
  };

  const onCanvasMouseMove = (event: MouseEvent<HTMLDivElement>): void => {
    if (anchoredBodyResizing) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("[data-node-body-popover]") || target?.closest("[data-node-body-tearoff]")) {
      return;
    }
    const world = toWorld(event.clientX, event.clientY);
    setPointerWorld(world);

    if (panState) {
      const dx = event.clientX - panState.startX;
      const dy = event.clientY - panState.startY;
      setViewport({ x: panState.originX + dx, y: panState.originY + dy });
      return;
    }

    if (lassoState) {
      const local = toLocal(event.clientX, event.clientY);
      setLassoState((current) =>
        current
          ? {
              ...current,
              currentX: local.x,
              currentY: local.y
            }
          : current
      );
      return;
    }

    if (resizeState) {
      if ((event.buttons & 1) === 0) {
        setResizeState(null);
        if (resizeHistoryActiveRef.current) {
          resizeHistoryActiveRef.current = false;
          endHistoryTransaction();
        }
        return;
      }
      const resizedNode = doc.nodes.find((entry) => entry.id === resizeState.id);
      if (!resizedNode) {
        setResizeState(null);
        if (resizeHistoryActiveRef.current) {
          resizeHistoryActiveRef.current = false;
          endHistoryTransaction();
        }
        return;
      }
      const dw = (event.clientX - resizeState.startX) / viewport.scale;
      const dh = (event.clientY - resizeState.startY) / viewport.scale;
      const nextWidth = Math.max(NEW_NODE_MIN_WIDTH, Math.round(resizeState.originWidth + dw));
      const minHeight = NEW_NODE_MIN_HEIGHT;
      updateNodeSize({
        id: resizeState.id,
        width: nextWidth,
        height: Math.max(minHeight, Math.round(resizeState.originHeight + dh))
      });
      return;
    }

    if (dragState && !linkModeSource) {
      const dx = (event.clientX - dragState.startX) / viewport.scale;
      const dy = (event.clientY - dragState.startY) / viewport.scale;
      setDragState((current) => (current ? { ...current, dx, dy } : current));
    }
  };

  const onCanvasMouseLeave = (): void => {
    setPointerWorld(null);
  };

  const commitLassoSelection = useCallback((): void => {
    if (!lassoState) return;
    const selectionRect = {
      left: Math.min(lassoState.startX, lassoState.currentX),
      right: Math.max(lassoState.startX, lassoState.currentX),
      top: Math.min(lassoState.startY, lassoState.currentY),
      bottom: Math.max(lassoState.startY, lassoState.currentY)
    };

    const matched = doc.nodes
      .filter((node) => {
        const nodeRect = {
          left: node.x * viewport.scale + viewport.x,
          right: (node.x + node.width) * viewport.scale + viewport.x,
          top: node.y * viewport.scale + viewport.y,
          bottom: (node.y + node.height) * viewport.scale + viewport.y
        };
        return lassoState.mode === "intersect" ? intersects(selectionRect, nodeRect) : containsRect(selectionRect, nodeRect);
      })
      .map((node) => node.id);

    setSelection(matched);
    setLassoState(null);
  }, [doc.nodes, lassoState, setSelection, viewport.scale, viewport.x, viewport.y]);

  useEffect(() => {
    if (!lassoState) return;

    const handleWindowMouseUp = (): void => {
      commitLassoSelection();
    };

    window.addEventListener("mouseup", handleWindowMouseUp);
    return () => {
      window.removeEventListener("mouseup", handleWindowMouseUp);
    };
  }, [commitLassoSelection, lassoState]);

  const onCanvasMouseUp = (event: MouseEvent<HTMLDivElement>): void => {
    if (dragState && !linkModeSource) {
      const updates = dragState.movingIds.map((id) => ({
        id,
        x: dragState.origins[id].x + dragState.dx,
        y: dragState.origins[id].y + dragState.dy
      }));
      updateNodePositions(updates);
    }
    setDragState(null);
    if (dragHistoryActiveRef.current) {
      dragHistoryActiveRef.current = false;
      endHistoryTransaction();
    }
    setPanState(null);
    setResizeState(null);
    if (resizeHistoryActiveRef.current) {
      resizeHistoryActiveRef.current = false;
      endHistoryTransaction();
    }
    commitCanvasTagDragFromPoint(event.clientX, event.clientY);

    commitLassoSelection();

    if (linkModeSource) {
      if (hoverLinkTarget) {
        commitLink(hoverLinkTarget);
      } else {
        endLinkMode();
      }
      setLinkStartsFromHandle(false);
      setHoverLinkTarget(null);
    }
  };

  const onNodeMouseDown = (event: MouseEvent<HTMLDivElement>, node: MncNode): void => {
    if (linkModeSource && linkStartsFromHandle) {
      setLinkStartsFromHandle(false);
    }
    if (editingNodeId && editingNodeId !== node.id) {
      closeInlineEditor();
    }
    clearCanvasTagChipSelections();
    setNodeTagPopover((current) => (current?.nodeId === node.id ? current : null));
    setBodyEditorNodeId((current) => (current === node.id ? current : null));
    event.stopPropagation();
    event.preventDefault();
    if (editingNodeId === node.id) return;

    const linkGesture = event.altKey || linkKeyPressed;
    if (linkGesture) {
      if (!isReadOnly) {
        clearTextSelection();
        beginLinkMode(node.id);
        setLinkStartsFromHandle(false);
      }
      return;
    }

    if (event.shiftKey) {
      toggleSelected(node.id);
      return;
    }
    const additive = isAdditiveSelectionGesture(event);
    let movingSelection: string[] = [node.id];
    if (additive) {
      if (selectedIds.includes(node.id)) {
        movingSelection = [...selectedIds];
      } else {
        movingSelection = [...selectedIds, node.id];
        setSelection(movingSelection);
      }
    } else {
      selectSingleAsNavigation(node.id);
      movingSelection = selectedIds.includes(node.id) && selectedIds.length > 1 ? selectedIds : [node.id];
    }

    if (isReadOnly) return;

    clearTextSelection();
    const baseMovingIds = movingSelection;
    const movingIds = expandMovingIdsForMagnetics(baseMovingIds, doc.nodes, magneticNodeIds, attachedMagnetByNodeId);
    const origins: Record<string, { x: number; y: number }> = {};
    for (const id of movingIds) {
      const found = doc.nodes.find((entry) => entry.id === id);
      if (found) {
        origins[id] = { x: found.x, y: found.y };
      }
    }

    setDragState({
      movingIds,
      startX: event.clientX,
      startY: event.clientY,
      dx: 0,
      dy: 0,
      origins
    });
    beginHistoryTransaction();
    dragHistoryActiveRef.current = true;
  };

  const applyNodeSelectionFromTagChipClick = useCallback(
    (event: MouseEvent<HTMLElement>, nodeId: string): void => {
      if (event.shiftKey) {
        toggleSelected(nodeId);
        return;
      }
      if (isAdditiveSelectionGesture(event)) {
        if (!selectedIds.includes(nodeId)) {
          setSelection([...selectedIds, nodeId]);
        }
        return;
      }
      selectSingleAsNavigation(nodeId);
    },
    [selectSingleAsNavigation, selectedIds, setSelection, toggleSelected]
  );

  const clearCanvasTagChipSelections = useCallback((): void => {
    setSelectedNodeTagChips([]);
    setSelectedPopoverTagChips([]);
    setActiveTagSelectionSurface(null);
  }, []);

  const isTagChipSelected = useCallback(
    (nodeId: string, tag: string, surface: CanvasTagSelectionSurface): boolean => {
      const source = surface === "popover" ? selectedPopoverTagChips : selectedNodeTagChips;
      return source.some((chip) => chip.nodeId === nodeId && chip.tag === tag);
    },
    [selectedNodeTagChips, selectedPopoverTagChips]
  );

  const applyTagChipSelectionFromClick = useCallback(
    (event: MouseEvent<HTMLElement>, nodeId: string, tag: string, surface: CanvasTagSelectionSurface): void => {
      window.dispatchEvent(new CustomEvent<string>(TAG_SELECTION_SURFACE_EVENT, { detail: "canvas" }));
      applyNodeSelectionFromTagChipClick(event, nodeId);
      setActiveTagSelectionSurface(surface);
      const setCurrent = surface === "popover" ? setSelectedPopoverTagChips : setSelectedNodeTagChips;
      const clearOther = surface === "popover" ? setSelectedNodeTagChips : setSelectedPopoverTagChips;
      clearOther([]);
      if (isAdditiveSelectionGesture(event)) {
        setCurrent((current) => {
          const exists = current.some((chip) => chip.nodeId === nodeId && chip.tag === tag);
          return exists ? current.filter((chip) => !(chip.nodeId === nodeId && chip.tag === tag)) : [...current, { nodeId, tag }];
        });
        return;
      }
      setCurrent([{ nodeId, tag }]);
    },
    [applyNodeSelectionFromTagChipClick]
  );

  useEffect(() => {
    const onSurfaceChange = (event: Event): void => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail === "inspector") {
        setSelectedNodeTagChips([]);
        setSelectedPopoverTagChips([]);
        setActiveTagSelectionSurface(null);
      }
    };
    window.addEventListener(TAG_SELECTION_SURFACE_EVENT, onSurfaceChange);
    return () => window.removeEventListener(TAG_SELECTION_SURFACE_EVENT, onSurfaceChange);
  }, []);

  const selectedTagIndicesForNode = useCallback(
    (nodeId: string, surface: CanvasTagSelectionSurface): number[] => {
      const node = nodeById.get(nodeId);
      if (!node?.tags || node.tags.length === 0) return [];
      const source = surface === "popover" ? selectedPopoverTagChips : selectedNodeTagChips;
      const selected = new Set(source.filter((chip) => chip.nodeId === nodeId).map((chip) => chip.tag));
      if (selected.size === 0) return [];
      return (node.tags ?? [])
        .map((tag, index) => ({ tag, index }))
        .filter((entry) => isUserVisibleNodeTag(entry.tag) && selected.has(entry.tag))
        .map((entry) => entry.index);
    },
    [nodeById, selectedNodeTagChips, selectedPopoverTagChips]
  );

  const onLinkHandleMouseDown = (event: MouseEvent<HTMLButtonElement>, node: MncNode): void => {
    event.preventDefault();
    event.stopPropagation();
    if (isReadOnly) return;
    clearTextSelection();
    clearCanvasTagChipSelections();
    setNodeTagPopover(null);
    setBodyEditorNodeId(null);
    selectSingle(node.id);
    beginLinkMode(node.id);
    setLinkStartsFromHandle(true);
    setPointerWorld(toWorld(event.clientX, event.clientY));
    setHoverLinkTarget(null);
  };

  const onLinkHandleClick = (event: MouseEvent<HTMLButtonElement>, node: MncNode): void => {
    event.preventDefault();
    event.stopPropagation();
    if (isReadOnly) return;
    clearCanvasTagChipSelections();
    setNodeTagPopover(null);
    setBodyEditorNodeId(null);
    selectSingle(node.id);
    beginLinkMode(node.id);
    setLinkStartsFromHandle(true);
  };

  const openTagPopoverForNode = useCallback(
    (node: MncNode): void => {
      if (isReadOnly) return;
      clearCanvasTagChipSelections();
      selectSingle(node.id);
      clearEdgeSelection();
      setDetailsPopoverFocusTarget("tags");
      setBodyEditorNodeId(node.id);
      setNodeTagPopover({
        nodeId: node.id,
        query: "",
        activeIndex: 0
      });
    },
    [clearCanvasTagChipSelections, clearEdgeSelection, isReadOnly, selectSingle]
  );

  const openBodyEditorFromNodeBodyInteraction = useCallback(
    (node: MncNode): void => {
      if (isReadOnly) return;
      clearCanvasTagChipSelections();
      selectSingle(node.id);
      clearEdgeSelection();
      setDetailsPopoverFocusTarget("body");
      setBodyEditorNodeId(node.id);
    },
    [clearCanvasTagChipSelections, clearEdgeSelection, isReadOnly, selectSingle]
  );

  async function tearOffBodyEditor(node: MncNode): Promise<void> {
    if (hasTauriRuntime()) {
      try {
        appendBodyDebug("tearoff.native.open.request", { nodeId: node.id, title: node.title });
        const styleProps = resolvedStyleByNodeId[node.id];
        const label = await openBodyTearOffWindow(
          node.id,
          node.title,
          node.body,
          resolvedStyleByNodeId[node.id]?.bg ?? "",
          styleTextFont(styleProps),
          styleTitleFont(styleProps),
          node.tags ?? [],
          allKnownTags,
          wikiLinkNodes,
          doc.styles ?? [],
          doc.rules ?? [],
          styleTagPreviews,
          showMultipleEmoji
        );
        setNativeTearOffWindows((current) => [...current.filter((entry) => entry.label !== label), { nodeId: node.id, label }]);
        setBodyEditorNodeId((current) => (current === node.id ? null : current));
        scheduleNativeTearOffStateSync(label, node);
        appendBodyDebug("tearoff.native.open.success", { nodeId: node.id, label });
        return;
      } catch (error) {
        appendBodyDebug("tearoff.native.open.error", { nodeId: node.id, error: String(error) });
        console.error("Failed to open native tear-off window.", error);
        return;
      }
    }

    const root = rootRef.current;
    const metrics = anchoredBodyEditorMetrics;
    const fallbackLeft = 24;
    const fallbackTop = 88;
    const baseWidth = Math.round(metrics?.width ?? 360);
    const baseHeight = Math.round(metrics?.height ?? 248);
    const maxLeft = root ? Math.max(8, root.clientWidth - baseWidth - 8) : fallbackLeft;
    const maxTop = root ? Math.max(8, root.clientHeight - baseHeight - 8) : fallbackTop;
    const next: TornOffEditor = {
      nodeId: node.id,
      left: Math.min(Math.max(8, Math.round(metrics?.left ?? fallbackLeft)), maxLeft),
      top: Math.min(Math.max(8, Math.round(metrics?.top ?? fallbackTop)), maxTop),
      width: baseWidth,
      height: baseHeight
    };
    setTornOffEditors((current) => {
      const existing = current.find((entry) => entry.nodeId === node.id);
      if (existing) {
        return current.map((entry) => (entry.nodeId === node.id ? { ...entry, ...next } : entry));
      }
      return [...current, next];
    });
    setBodyEditorNodeId((current) => (current === node.id ? null : current));
  }
  tearOffBodyEditorRef.current = tearOffBodyEditor;

  const onResizeHandleMouseDown = (event: MouseEvent<HTMLDivElement>, node: MncNode): void => {
    if (editingNodeId) {
      closeInlineEditor();
    }
    event.stopPropagation();
    event.preventDefault();
    if (isReadOnly) return;
    clearTextSelection();
    setNodeTagPopover(null);
    selectSingle(node.id);
    setResizeState({
      id: node.id,
      startX: event.clientX,
      startY: event.clientY,
      originWidth: node.width,
      originHeight: node.height
    });
    beginHistoryTransaction();
    resizeHistoryActiveRef.current = true;
  };

  const onNodeTitleDoubleClick = (event: MouseEvent<HTMLDivElement>, node: MncNode): void => {
    event.stopPropagation();
    if (isReadOnly) return;
    const target = event.target as HTMLElement | null;
    const inTitleRegion = Boolean(
      target?.closest(".canvas-node-title") || target?.closest(".title-edit-wrap") || target?.closest(".canvas-node-title-editor")
    );
    const titleIsEmpty = node.title.trim().length === 0;
    if (inTitleRegion || titleIsEmpty) {
      setEditingNodeId(node.id);
      setAutoLayoutEditingNodeId(null);
      selectSingle(node.id);
      return;
    }
    openBodyEditorFromNodeBodyInteraction(node);
  };

  const onNodeMouseUp = (event: MouseEvent<HTMLDivElement>, node: MncNode): void => {
    event.stopPropagation();
    if (lassoState) {
      commitLassoSelection();
      return;
    }
    if (draggingTagChipRef.current) {
      commitCanvasTagDragFromPoint(event.clientX, event.clientY);
      return;
    }
    if (linkModeSource) {
      commitLink(node.id);
      setLinkStartsFromHandle(false);
      setHoverLinkTarget(null);
      return;
    }
    if (dragState) {
      const updates = dragState.movingIds.map((id) => ({
        id,
        x: dragState.origins[id].x + dragState.dx,
        y: dragState.origins[id].y + dragState.dy
      }));
      updateNodePositions(updates);
      setDragState(null);
      if (dragHistoryActiveRef.current) {
        dragHistoryActiveRef.current = false;
        endHistoryTransaction();
      }
    }
  };

  const onWheel = (event: WheelEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement | null;
    if (target?.closest(".tag-suggest-popover")) {
      return;
    }
    event.preventDefault();
    const intent = getWheelIntent({
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      ctrlKey: event.ctrlKey
    });

    if (intent === "pan") {
      setViewport({
        x: viewport.x - event.deltaX,
        y: viewport.y - event.deltaY
      });
      return;
    }

    const factor = event.deltaY > 0 ? 0.95 : 1.05;
    const nextScale = Math.min(2.5, Math.max(0.25, viewport.scale * factor));
    const local = toLocal(event.clientX, event.clientY);
    const nextViewport = zoomViewportAtPoint(viewport, local, nextScale);
    setViewport(nextViewport);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement | null;
    const isTextEditingTarget =
      target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable === true;
    if (isTextEditingTarget) {
      return;
    }

    if (event.code === "Space") {
      setSpacePressed(true);
      event.preventDefault();
    }
    if (event.code === "KeyL") {
      setLinkKeyPressed(true);
    }
    if (event.code === "Escape") {
      clearSelection();
      endLinkMode();
      setLinkStartsFromHandle(false);
      setLassoState(null);
      setHoverLinkTarget(null);
      clearCanvasTagChipSelections();
      setNodeTagPopover(null);
      setBodyEditorNodeId(null);
    }
  };

  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.code === "Space") {
      setSpacePressed(false);
      event.preventDefault();
    }
    if (event.code === "KeyL") {
      setLinkKeyPressed(false);
    }
  };

  const commitInlineTag = (tag: string, currentTitle: string, triggerKey?: string): void => {
    if (!editingNode || !inlineTagQuery) return;
    const cleanTag = normalizeNodeTag(tag);
    if (!cleanTag) return;
    addTagToNode(editingNode.id, cleanTag);
    const nextTitle = applyTagCommit(currentTitle, inlineTagQuery, { preserveTrailingSpace: triggerKey === " " });
    setNodeTitleWithLayout(editingNode.id, nextTitle, editingNode.width, editingNode.height);
    inlineAutoSizeRef.current[editingNode.id] = {
      width: editingNode.width,
      height: editingNode.height,
      lineCount: estimateTitleLineCount(nextTitle, editingNode.width, titleFontSizePx(resolvedStyleByNodeId[editingNode.id] ?? {})),
      wrapCooldown: 0,
      lineLockUntilBoundary: false,
      pendingBoundaryGrow: false
    };
    setInlineTagQuery(null);
    setInlineTagAnchor(null);
    setInlineTagIndex(0);
    setAnimatedTagChip({ nodeId: editingNode.id, tag: cleanTag });
    window.setTimeout(() => setAnimatedTagChip((current) => (current?.nodeId === editingNode.id ? null : current)), 260);
  };

  const syncInlineTitleTagQuery = useCallback((input: HTMLTextAreaElement, title: string): void => {
    const caret = input.selectionStart ?? title.length;
    const query = findTagQuery(title, caret);
    setInlineTagQuery(query);
    if (query) {
      const anchor = textareaCaretClientRect(input, caret);
      if (anchor) {
        setInlineTagAnchor(anchor);
      } else {
        const rect = input.getBoundingClientRect();
        const lineHeight =
          Number.parseFloat(window.getComputedStyle(input).lineHeight || "0") ||
          Number.parseFloat(window.getComputedStyle(input).fontSize || "16") * 1.2;
        setInlineTagAnchor({
          left: rect.left + 12,
          top: rect.top + 8,
          height: lineHeight
        });
      }
    } else {
      setInlineTagAnchor(null);
    }
  }, []);

  const commitNodeTagPopoverTag = (tag: string): void => {
    const targetNodeId = nodeTagPopover?.nodeId ?? bodyEditorNodeId;
    if (!targetNodeId || !nodeById.has(targetNodeId)) return;
    addTagToNode(targetNodeId, tag);
    setAnimatedTagChip({ nodeId: targetNodeId, tag });
    window.setTimeout(
      () => setAnimatedTagChip((current) => (current?.nodeId === targetNodeId ? null : current)),
      260
    );
    setNodeTagPopover((current) =>
      current && current.nodeId === targetNodeId ? { ...current, query: "", activeIndex: 0 } : current
    );
    nodeTagInputQueryRef.current = "";
  };

  const commitNodeTagPopoverOption = (optionIndex?: number): void => {
    const index = typeof optionIndex === "number" ? optionIndex : nodeTagPopover?.activeIndex ?? 0;
    const option = nodeTagPopoverOptions[index];
    if (!option) return;
    commitNodeTagPopoverTag(option);
  };

  const applyInlineAutoSize = (node: MncNode, nextTitle: string, fontSize: number): void => {
    const current =
      inlineAutoSizeRef.current[node.id] ?? {
        width: node.width,
        height: node.height,
        lineCount: estimateTitleLineCount(node.title, node.width, fontSize),
        wrapCooldown: 0,
        lineLockUntilBoundary: false,
        pendingBoundaryGrow: false
      };
    const hasBottomLane = (node.tags?.length ?? 0) > 0 || node.body.trim().length > 0;
    const lineHeight = lineHeightForFont(fontSize);
    const targetWidth = sizeNodeForTitle(nextTitle, fontSize).width;
    const linesAtCurrentWidth = estimateTitleLineCount(nextTitle, current.width, fontSize);
    const lineIncreased = linesAtCurrentWidth > current.lineCount;
    const severeOverflow = targetWidth > current.width + 80;
    const boundary = isBoundaryInput(node.title, nextTitle);
    const inCooldown = current.wrapCooldown > 0;

    let nextWidth = current.width;
    let nextLineLockUntilBoundary = current.lineLockUntilBoundary;
    let nextPendingBoundaryGrow = current.pendingBoundaryGrow;

    if (lineIncreased) {
      nextLineLockUntilBoundary = true;
      nextPendingBoundaryGrow = targetWidth > current.width;
      if (severeOverflow && targetWidth > current.width) {
        nextWidth = Math.min(AUTO_SIZE_MAX_WIDTH, Math.max(current.width + AUTO_SIZE_WIDTH_STEP, targetWidth));
        nextLineLockUntilBoundary = false;
        nextPendingBoundaryGrow = false;
      }
    } else if (nextLineLockUntilBoundary) {
      if (boundary) {
        nextLineLockUntilBoundary = false;
        nextPendingBoundaryGrow = targetWidth > current.width;
      }
    } else if (targetWidth > current.width) {
      const canBoundaryGrow =
        boundary &&
        !inCooldown &&
        (current.lineCount <= 1 || nextPendingBoundaryGrow);
      if (severeOverflow || canBoundaryGrow) {
        nextWidth = Math.min(AUTO_SIZE_MAX_WIDTH, Math.max(current.width + AUTO_SIZE_WIDTH_STEP, targetWidth));
        nextPendingBoundaryGrow = false;
      }
    }

    const linesForLayout = estimateTitleLineCount(nextTitle, nextWidth, fontSize);
    const requiredHeight = Math.max(
      NEW_NODE_MIN_HEIGHT,
      Math.round(16 + linesForLayout * lineHeight + (hasBottomLane ? 24 : 12))
    );
    const nextHeight = Math.max(current.height, requiredHeight);

    let nextWrapCooldown = Math.max(0, current.wrapCooldown - 1);
    if (lineIncreased) {
      nextWrapCooldown = AUTO_SIZE_WRAP_COOLDOWN_STEPS;
    }

    inlineAutoSizeRef.current[node.id] = {
      width: nextWidth,
      height: nextHeight,
      lineCount: linesForLayout,
      wrapCooldown: nextWrapCooldown,
      lineLockUntilBoundary: nextLineLockUntilBoundary,
      pendingBoundaryGrow: nextPendingBoundaryGrow
    };
    setNodeTitleWithLayout(node.id, nextTitle, nextWidth, nextHeight);
  };

  const lassoRect = lassoState
    ? {
        left: Math.min(lassoState.startX, lassoState.currentX),
        top: Math.min(lassoState.startY, lassoState.currentY),
        width: Math.abs(lassoState.currentX - lassoState.startX),
        height: Math.abs(lassoState.currentY - lassoState.startY)
      }
    : null;
  const inlineTitlePopoverStyle = useMemo(() => {
    if (!inlineTagAnchor || !editorRef.current) return undefined;
    const editorRect = editorRef.current.getBoundingClientRect();
    return {
      left: inlineTagAnchor.left - editorRect.left,
      top: inlineTagAnchor.top - editorRect.top + inlineTagAnchor.height + 4
    };
  }, [inlineTagAnchor]);
  const worldUnitsForScreenPx = (px: number): number => px / Math.max(0.25, viewport.scale);
  const selectionHaloSpread = worldUnitsForScreenPx(2);
  const selectionHaloBlur = worldUnitsForScreenPx(10);
  const selectedNodeBorderFloor = worldUnitsForScreenPx(2.1);
  const baseEdgeStrokeWidth = 2.5 * viewport.scale;
  const selectedEdgeStrokeBonus = 2;

  return (
    <div
      ref={rootRef}
      className="canvas-pane"
      onMouseDown={onCanvasMouseDown}
      onDoubleClick={onCanvasDoubleClick}
      onMouseMove={onCanvasMouseMove}
      onMouseLeave={onCanvasMouseLeave}
      onMouseUpCapture={onCanvasMouseUp}
      onWheel={onWheel}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      tabIndex={0}
      data-testid="canvas-root"
    >
      <svg className="edge-layer edge-layer-back" data-testid="edge-layer-back">
        <defs>
          <marker
            id="edge-arrow-back"
            markerWidth={4}
            markerHeight={4}
            refX={3.4}
            refY={2}
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 0 L 4 2 L 0 4 z" fill="#334155" />
          </marker>
          <marker
            id="edge-arrow-back-selected"
            markerWidth={4}
            markerHeight={4}
            refX={3.4}
            refY={2}
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 0 L 4 2 L 0 4 z" fill="#2563eb" />
          </marker>
          <marker
            id="edge-arrow-back-body"
            markerWidth={6}
            markerHeight={6}
            refX={5}
            refY={3}
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 0 L 6 3 L 0 6 z" fill="#94a3b8" />
          </marker>
        </defs>
        {edgeBuckets.back.map(({ edge, id, isBodyLink, laneOffset, testId }, index) => {
          const source = nodeById.get(edge.source);
          const target = nodeById.get(edge.target);
          if (!source || !target) return null;
          const path = edgeBezierPath(
            edge.source === edge.target
              ? edgeSelfLoopBezier(source, viewport, { laneOffset })
              : edgeScreenBezier(source, target, viewport, { laneOffset })
          );
          const selected = selectedEdgeId === id || (selectedNodeIdSet.has(edge.source) && selectedNodeIdSet.has(edge.target));
          return (
            <g key={`edge-back-${index}`}>
              <path
                data-testid={testId}
                d={path}
                className="canvas-edge-path"
                stroke={selected ? "#2563eb" : isBodyLink ? "#94a3b8" : "#334155"}
                strokeWidth={selected ? baseEdgeStrokeWidth + selectedEdgeStrokeBonus : isBodyLink ? baseEdgeStrokeWidth - 0.35 : baseEdgeStrokeWidth}
                fill="none"
                markerEnd={
                  edge.directed
                    ? selected
                      ? "url(#edge-arrow-back-selected)"
                      : isBodyLink
                        ? "url(#edge-arrow-back-body)"
                        : "url(#edge-arrow-back)"
                    : undefined
                }
                strokeDasharray={isBodyLink ? "8 7" : undefined}
                opacity={isBodyLink && !selected ? 0.9 : 1}
                strokeLinecap="round"
              />
              <path
                d={path}
                className="canvas-edge-hit-path"
                strokeWidth={16}
                onMouseDown={(event) => onEdgeMouseDown(event, id)}
                onDoubleClick={(event) => onEdgeDoubleClick(event, edge)}
              />
            </g>
          );
        })}

        {sourceNode && pointerWorld && tempEdgeSourcePoint ? (
          <line
            data-testid="edge-temp"
            x1={worldToScreen(tempEdgeSourcePoint, viewport).x}
            y1={worldToScreen(tempEdgeSourcePoint, viewport).y}
            x2={worldToScreen(pointerWorld, viewport).x}
            y2={worldToScreen(pointerWorld, viewport).y}
            stroke="#0ea5e9"
            strokeWidth="2"
          />
        ) : null}
      </svg>

      <div
        className="world-layer world-layer-magnetic"
        data-testid="world-layer-magnetic"
        style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`, transformOrigin: "0 0" }}
      >
        {[...visibleMagneticNodes].map((node) => {
            const styleProps = resolvedStyleByNodeId[node.id] ?? {};
            const cornerRadius = nodeCornerRadius(node, styleProps);
            const contentInset = nodeContentInset(cornerRadius);
            const borderWidth = Number.parseInt(styleProps.borderWidth ?? "2", 10);
            const selectedNode = selectedIds.includes(node.id);
            const titleFont = styleProps.titleFont ?? styleProps.font;
            const titleFontSize = titleFontSizePx(styleProps);
            const textFont = styleProps.textFont ?? titleFont;
            const textSize = styleProps.textSize;
            const textSizePx = Number.isFinite(Number.parseFloat(textSize ?? "13")) ? Number.parseFloat(textSize ?? "13") : 13;
            const titleColor = styleProps.titleColor ?? styleProps.color;
            const textColor = styleProps.color;
            const titleJustification = normalizeTextAlign(styleProps.titleJustification);
            const chipTheme = chipThemeForNodeFill(styleProps.bg);
            const titleSticker = titleStickerText(node, rawStyleByTag, resolvedStyleByTag, showMultipleEmoji);
            const hasBottomLane = (node.tags?.length ?? 0) > 0 || node.body.trim().length > 0;
            const titleClamp = titleDisplayLineClamp(node, contentInset, hasBottomLane, titleFontSize);
            const estimatedTitleLines = estimateTitleLineCount(node.title, node.width, titleFontSize);
            const renderedTitleLines = Math.min(estimatedTitleLines, titleClamp);
            const bodyLineClamp = bodyDisplayLineClamp(
              node,
              contentInset,
              renderedTitleLines,
              hasBottomLane,
              titleFontSize,
              textSizePx
            );
            const isTitleTruncated = estimatedTitleLines > titleClamp;
            const baseShadow =
              styleProps.shadow === "hard"
                ? "0 8px 22px rgba(15, 23, 42, 0.42)"
                : styleProps.shadow === "soft"
                  ? "0 4px 12px rgba(15, 23, 42, 0.24)"
                  : "none";
            const selectionHalo = `0 0 0 ${selectionHaloSpread}px rgba(37, 99, 235, 0.72), 0 0 ${selectionHaloBlur}px rgba(37, 99, 235, 0.4)`;
            const showNodeHandles =
              !isReadOnly &&
              !editingNodeId &&
              (handleHoverNodeId === node.id ||
                hoverOverNodeId === node.id ||
                linkModeSource === node.id ||
                nodeTagPopover?.nodeId === node.id ||
                bodyEditorNodeId === node.id);
            return (
            <div
              key={node.id}
              data-node-id={node.id}
              data-testid={`node-${node.id}`}
              className={`canvas-node${isNodeDragActive && draggedNodeIds.has(node.id) ? " drag-active" : ""}${shiftedBehindIds.has(node.id) ? " shift-behind" : ""}`}
              style={{
                left: node.x,
                top: node.y,
                width: node.width,
                height: node.height,
                padding: `${contentInset}px`,
                zIndex: selectedNode ? 20 : 10,
                borderColor:
                  hoverLinkTarget === node.id && node.id !== linkModeSource
                    ? "#f59e0b"
                    : selectedNode
                      ? "#2563eb"
                      : styleProps.border ?? "#1e293b",
                background: styleProps.bg ?? "#f8fafc",
                borderRadius: cornerRadius,
                borderWidth: selectedNode
                  ? Math.max(Number.isFinite(borderWidth) ? borderWidth : 2, selectedNodeBorderFloor)
                  : Number.isFinite(borderWidth)
                    ? borderWidth
                    : 2,
                borderStyle: styleProps.borderStyle ?? "solid",
                opacity: Number.isFinite(Number.parseFloat(styleProps.opacity ?? "1"))
                  ? Number.parseFloat(styleProps.opacity ?? "1")
                  : 1,
                boxShadow: selectedNode
                  ? baseShadow === "none"
                    ? selectionHalo
                    : `${baseShadow}, ${selectionHalo}`
                  : baseShadow
              }}
              onMouseDown={(event) => onNodeMouseDown(event, node)}
              onMouseUp={(event) => onNodeMouseUp(event, node)}
              onDoubleClick={(event) => onNodeTitleDoubleClick(event, node)}
              onMouseEnter={() => {
                if (linkModeSource && linkModeSource !== node.id) setHoverLinkTarget(node.id);
              }}
              onMouseLeave={() => {
                if (hoverLinkTarget === node.id) setHoverLinkTarget(null);
              }}
            >
              {editingNodeId === node.id ? (
                <div className="title-edit-wrap">
                  {(() => {
                    const metrics = titleEditorMetrics(node, titleFontSize);
                    return (
                  <textarea
                    ref={editorRef}
                    data-native-undo="true"
                    data-testid={`node-title-editor-${node.id}`}
                    className="canvas-node-title-editor"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-gramm="false"
                    value={node.title}
                    style={{
                      height: metrics.height,
                      overflowY: metrics.overflowY,
                      fontFamily: titleFont ?? "inherit",
                      fontSize: titleFontSize ? `${titleFontSize}px` : undefined,
                      color: titleColor,
                      textAlign: titleJustification
                    }}
                    onMouseDown={(event) => event.stopPropagation()}
                    onChange={(event) => {
                      const title = event.target.value;
                      if (inlineTitleHistoryNodeRef.current !== node.id) {
                        beginHistoryTransaction();
                        inlineTitleHistoryNodeRef.current = node.id;
                      }
                      if (autoLayoutEditingNodeId === node.id) {
                        applyInlineAutoSize(node, title, titleFontSize);
                      } else {
                        setNodeTitle(node.id, title);
                      }
                      syncInlineTitleTagQuery(event.currentTarget, title);
                    }}
                    onFocus={(event) => syncInlineTitleTagQuery(event.currentTarget, event.currentTarget.value)}
                    onClick={(event) => syncInlineTitleTagQuery(event.currentTarget, event.currentTarget.value)}
                    onKeyUp={(event) => syncInlineTitleTagQuery(event.currentTarget, event.currentTarget.value)}
                    onBlur={() => {
                      if (inlineTagQuery && editingNode?.id === node.id) {
                        const selected = inlineTagOptions[inlineTagIndex] ?? `#${inlineTagQuery.query}`;
                        commitInlineTag(selected, node.title);
                      }
                      setInlineTagAnchor(null);
                      finalizeInlineNodeTitle(node);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Tab" && !event.shiftKey) {
                        event.preventDefault();
                        if (inlineTagQuery) {
                          const selected = inlineTagOptions[inlineTagIndex] ?? `#${inlineTagQuery.query}`;
                          commitInlineTag(selected, node.title, event.key);
                        }
                        editorRef.current?.blur();
                        if (!anyTornOffNodeIds.has(node.id)) {
                          setDetailsPopoverFocusTarget("body");
                          setBodyEditorNodeId(node.id);
                        }
                        return;
                      }
                      if (inlineTagQuery) {
                        if (event.key === "ArrowDown") {
                          event.preventDefault();
                          if (inlineTagOptions.length > 0) {
                            setInlineTagIndex((value) => (value + 1) % inlineTagOptions.length);
                          }
                          return;
                        }
                        if (event.key === "ArrowUp") {
                          event.preventDefault();
                          if (inlineTagOptions.length > 0) {
                            setInlineTagIndex((value) => (value - 1 + inlineTagOptions.length) % inlineTagOptions.length);
                          }
                          return;
                        }
                        if ((event.key === "Enter" && !event.shiftKey) || /[.,;:!?]/.test(event.key)) {
                          event.preventDefault();
                          const selected = inlineTagOptions[inlineTagIndex] ?? `#${inlineTagQuery.query}`;
                          commitInlineTag(selected, node.title, event.key);
                          return;
                        }
                      }
                      if (event.key === "Enter" && event.shiftKey) {
                        return;
                      }
                      if (event.key === "Enter" || event.key === "Escape") {
                        event.preventDefault();
                        if (event.key === "Enter") {
                          lastInlineEnterRef.current = { nodeId: node.id, at: Date.now(), x: node.x, y: node.y, height: node.height };
                        }
                        editorRef.current?.blur();
                      }
                    }}
                  />
                    );
                  })()}
                  {inlineTagQuery ? (
                    <div
                      className="tag-suggest-popover tag-suggest-inline-node"
                      data-testid="tag-suggestions-inline"
                      onWheelCapture={(event) => {
                        event.stopPropagation();
                      }}
                      style={inlineTitlePopoverStyle}
                    >
                      {(inlineTagOptions.length > 0 ? inlineTagOptions : [`#${inlineTagQuery.query}`]).map((tag, index) => (
                        <button
                          type="button"
                          key={tag}
                          className={`${index === inlineTagIndex ? "active" : ""}${inlineTagCreateTag === tag ? " create-option" : ""}`}
                          onMouseDown={(event) => {
                            event.preventDefault();
                            commitInlineTag(tag, node.title);
                          }}
                        >
                          {inlineTagCreateTag === tag ? `Create ${tag}` : tag}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div
                  className="canvas-node-title"
                  style={{
                    fontFamily: titleFont ?? "inherit",
                    fontSize: titleFontSize ? `${titleFontSize}px` : undefined,
                    color: titleColor,
                    textAlign: titleJustification,
                    overflow: "hidden",
                    display: "-webkit-box",
                    WebkitBoxOrient: "vertical",
                    WebkitLineClamp: titleClamp
                  }}
                >
                  {titleSticker ? `${titleSticker} ` : ""}
                  {node.title}
                </div>
              )}
              {(() => {
                const preview = buildNodeBodyPreview(node, showLineBreaksInTextPreview);
                const hasBodyPreview = !hideTextPreview && !isTitleTruncated && Boolean(preview) && bodyLineClamp > 0;
                const hasBodyIndicator = !hideTextPreview && node.body.trim().length > 0 && !hasBodyPreview;
                const visibleTags = hideTagPreview ? { tags: [], hasOverflow: false } : visibleNodeTagChips(node, 0);
                return (
                  <>
                    {hasBodyPreview ? (
                      <div
                        className="canvas-node-body"
                        data-testid={`node-body-${node.id}`}
                        style={{
                          fontFamily: textFont ?? "inherit",
                          fontSize: textSize ? `${textSize}px` : undefined,
                          color: textColor,
                          overflow: "hidden",
                          display: "-webkit-box",
                          WebkitBoxOrient: "vertical",
                          WebkitLineClamp: bodyLineClamp,
                          whiteSpace: showLineBreaksInTextPreview ? "pre-line" : "normal"
                        }}
                        onDoubleClick={(event) => {
                          event.stopPropagation();
                          openBodyEditorFromNodeBodyInteraction(node);
                        }}
                      >
                        {renderBodyPreviewWithWikiLinks(preview, wikiLinkNodes, (targetId) => focusNodeInCanvas(targetId, true))}
                      </div>
                    ) : null}
                    <div
                      className="canvas-node-footer"
                      style={{ left: contentInset, right: contentInset, bottom: contentInset }}
                    >
                      {hasBodyIndicator ? (
                        <button
                          type="button"
                          className="canvas-node-body-indicator"
                          data-node-text-handle={node.id}
                          onMouseDown={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                          }}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            openBodyEditorFromNodeBodyInteraction(node);
                          }}
                          aria-label={`Open body editor for ${node.title}`}
                        >
                          …
                        </button>
                      ) : null}
                      <div className="canvas-node-tags" data-testid={`node-tags-${node.id}`}>
                        {visibleTags.tags.map(({ tag, rawIndex }, index) => (
                          <span
                            key={`${node.id}-${tag}`}
                            data-testid={`tag-chip-${node.id}-${index}`}
                            data-tag-chip-node={node.id}
                            data-tag-chip-index={rawIndex}
                            className={`tag-chip${isTagChipSelected(node.id, tag, "node") ? " selected" : ""}${
                              animatedTagChip?.nodeId === node.id && animatedTagChip?.tag === tag ? " animate-in" : ""
                            }${tagChipShiftClass(node.id, rawIndex, "node")}`}
                            style={
                              styleTagPreviews
                                ? styleTagPreviewChipStyle(
                                    tag,
                                    isTagChipSelected(node.id, tag, "node"),
                                    rawStyleByTag,
                                    defaultStyleProps,
                                    styleProps,
                                    chipTheme
                                  )
                                : isTagChipSelected(node.id, tag, "node")
                                  ? { background: chipTheme.selectedBg, borderColor: chipTheme.selectedBorder, color: chipTheme.selectedText }
                                  : { background: chipTheme.bg, borderColor: chipTheme.border, color: chipTheme.text }
                            }
                            onClick={(event) => {
                              event.stopPropagation();
                              applyTagChipSelectionFromClick(event, node.id, tag, "node");
                            }}
                            onDoubleClick={(event) => {
                              event.stopPropagation();
                              onTagChipDoubleClick?.(tag);
                            }}
                            onMouseDown={(event) => {
                              event.stopPropagation();
                              event.preventDefault();
                              clearTextSelection();
                              const selectedIndices = isTagChipSelected(node.id, tag, "node")
                                ? selectedTagIndicesForNode(node.id, "node")
                                : [];
                              pendingTagChipDragRef.current = {
                                nodeId: node.id,
                                fromIndex: rawIndex,
                                movingIndices: selectedIndices.length > 1 ? selectedIndices : [rawIndex],
                                tag,
                                surface: "node",
                                startClientX: event.clientX,
                                startClientY: event.clientY
                              };
                            }}
                            onMouseEnter={() => {
                              setDraggingTagChip((current) =>
                                current && current.nodeId === node.id && current.surface === "node" ? { ...current, hoverIndex: rawIndex } : current
                              );
                            }}
                            onMouseMove={() => {
                              setDraggingTagChip((current) =>
                                current && current.nodeId === node.id && current.surface === "node" ? { ...current, hoverIndex: rawIndex } : current
                              );
                            }}
                            onMouseUp={(event) => {
                              event.stopPropagation();
                              pendingTagChipDragRef.current = null;
                              commitCanvasTagDrag(rawIndex);
                            }}
                            onPointerUp={(event) => {
                              event.stopPropagation();
                              pendingTagChipDragRef.current = null;
                              commitCanvasTagDragFromPoint(event.clientX, event.clientY);
                            }}
                          >
                            {tagChipLabel(tag, resolvedStyleByTag, styleTagPreviews)}
                          </span>
                        ))}
                        {visibleTags.hasOverflow ? (
                          <button
                            type="button"
                            className="tag-chip overflow"
                            data-node-tag-handle={node.id}
                            style={{ background: chipTheme.bg, borderColor: chipTheme.border, color: chipTheme.text }}
                            onMouseDown={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                            }}
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              openTagPopoverForNode(node);
                            }}
                            aria-label={`Open tags for ${node.title}`}
                          >
                            …
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </>
                );
              })()}
              {!isReadOnly ? (
                <div
                  className="canvas-node-resize-handle"
                  data-testid={`node-resize-${node.id}`}
                  style={hideResizeCorner ? { opacity: 0 } : undefined}
                  onMouseDown={(event) => onResizeHandleMouseDown(event, node)}
                />
              ) : null}
              {showNodeHandles ? (
                <button
                  type="button"
                  className="canvas-node-link-handle"
                  data-testid={`node-link-handle-${node.id}`}
                  style={nodeLinkHandleStyle(styleProps.bg, viewport.scale)}
                  onMouseDown={(event) => onLinkHandleMouseDown(event, node)}
                  onClick={(event) => onLinkHandleClick(event, node)}
                  aria-label={`Create link from ${node.title}`}
                />
              ) : null}
            </div>
          );
          })}
      </div>

      <svg className="edge-layer edge-layer-front" data-testid="edge-layer-front">
        <defs>
          <marker
            id="edge-arrow-front"
            markerWidth={4}
            markerHeight={4}
            refX={3.4}
            refY={2}
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 0 L 4 2 L 0 4 z" fill="#334155" />
          </marker>
          <marker
            id="edge-arrow-front-selected"
            markerWidth={4}
            markerHeight={4}
            refX={3.4}
            refY={2}
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 0 L 4 2 L 0 4 z" fill="#2563eb" />
          </marker>
          <marker
            id="edge-arrow-front-body"
            markerWidth={6}
            markerHeight={6}
            refX={5}
            refY={3}
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 0 L 6 3 L 0 6 z" fill="#94a3b8" />
          </marker>
        </defs>
        {edgeBuckets.front.map(({ edge, id, isBodyLink, laneOffset, testId }, index) => {
          const source = nodeById.get(edge.source);
          const target = nodeById.get(edge.target);
          if (!source || !target) return null;
          const path = edgeBezierPath(
            edge.source === edge.target
              ? edgeSelfLoopBezier(source, viewport, { laneOffset })
              : edgeScreenBezier(source, target, viewport, { laneOffset })
          );
          const selected = selectedEdgeId === id || (selectedNodeIdSet.has(edge.source) && selectedNodeIdSet.has(edge.target));
          return (
            <g key={`edge-front-${index}`}>
              <path
                data-testid={testId}
                d={path}
                className="canvas-edge-path"
                stroke={selected ? "#2563eb" : isBodyLink ? "#94a3b8" : "#334155"}
                strokeWidth={selected ? baseEdgeStrokeWidth + selectedEdgeStrokeBonus : isBodyLink ? baseEdgeStrokeWidth - 0.35 : baseEdgeStrokeWidth}
                fill="none"
                markerEnd={
                  edge.directed
                    ? selected
                      ? "url(#edge-arrow-front-selected)"
                      : isBodyLink
                        ? "url(#edge-arrow-front-body)"
                        : "url(#edge-arrow-front)"
                    : undefined
                }
                strokeDasharray={isBodyLink ? "8 7" : undefined}
                opacity={isBodyLink && !selected ? 0.9 : 1}
                strokeLinecap="round"
              />
              <path
                d={path}
                className="canvas-edge-hit-path"
                strokeWidth={16}
                onMouseDown={(event) => onEdgeMouseDown(event, id)}
                onDoubleClick={(event) => onEdgeDoubleClick(event, edge)}
              />
            </g>
          );
        })}
      </svg>

      <div
        className="world-layer world-layer-regular"
        data-testid="world-layer-regular"
        style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`, transformOrigin: "0 0" }}
      >
        {[...visibleRegularNodes].map((node) => {
          const styleProps = resolvedStyleByNodeId[node.id] ?? {};
          const cornerRadius = nodeCornerRadius(node, styleProps);
          const contentInset = nodeContentInset(cornerRadius);
          const borderWidth = Number.parseInt(styleProps.borderWidth ?? "2", 10);
          const selectedNode = selectedIds.includes(node.id);
          const titleFont = styleProps.titleFont ?? styleProps.font;
          const titleFontSize = titleFontSizePx(styleProps);
          const textFont = styleProps.textFont ?? titleFont;
          const textSize = styleProps.textSize;
          const textSizePx = Number.isFinite(Number.parseFloat(textSize ?? "13")) ? Number.parseFloat(textSize ?? "13") : 13;
          const titleColor = styleProps.titleColor ?? styleProps.color;
          const textColor = styleProps.color;
          const titleJustification = normalizeTextAlign(styleProps.titleJustification);
          const chipTheme = chipThemeForNodeFill(styleProps.bg);
          const titleSticker = titleStickerText(node, rawStyleByTag, resolvedStyleByTag, showMultipleEmoji);
          const hasBottomLane = (node.tags?.length ?? 0) > 0 || node.body.trim().length > 0;
          const titleClamp = titleDisplayLineClamp(node, contentInset, hasBottomLane, titleFontSize);
          const estimatedTitleLines = estimateTitleLineCount(node.title, node.width, titleFontSize);
          const renderedTitleLines = Math.min(estimatedTitleLines, titleClamp);
          const bodyLineClamp = bodyDisplayLineClamp(
            node,
            contentInset,
            renderedTitleLines,
            hasBottomLane,
            titleFontSize,
            textSizePx
          );
          const isTitleTruncated = estimatedTitleLines > titleClamp;
          const baseShadow =
            styleProps.shadow === "hard"
              ? "0 8px 22px rgba(15, 23, 42, 0.42)"
              : styleProps.shadow === "soft"
                ? "0 4px 12px rgba(15, 23, 42, 0.24)"
                : "none";
          const selectionHalo = `0 0 0 ${selectionHaloSpread}px rgba(37, 99, 235, 0.72), 0 0 ${selectionHaloBlur}px rgba(37, 99, 235, 0.4)`;
          const showNodeHandles =
            !isReadOnly &&
            !editingNodeId &&
            (handleHoverNodeId === node.id ||
              hoverOverNodeId === node.id ||
              linkModeSource === node.id ||
              nodeTagPopover?.nodeId === node.id ||
              bodyEditorNodeId === node.id);
          return (
            <div
              key={node.id}
              data-node-id={node.id}
              data-testid={`node-${node.id}`}
              className={`canvas-node${isNodeDragActive && draggedNodeIds.has(node.id) ? " drag-active" : ""}${shiftedBehindIds.has(node.id) ? " shift-behind" : ""}`}
              style={{
                left: node.x,
                top: node.y,
                width: node.width,
                height: node.height,
                padding: `${contentInset}px`,
                zIndex: selectedNode ? 40 : 30,
                borderColor:
                  hoverLinkTarget === node.id && node.id !== linkModeSource
                    ? "#f59e0b"
                    : selectedNode
                      ? "#2563eb"
                      : styleProps.border ?? "#1e293b",
                background: styleProps.bg ?? "#f8fafc",
                borderRadius: cornerRadius,
                borderWidth: selectedNode
                  ? Math.max(Number.isFinite(borderWidth) ? borderWidth : 2, selectedNodeBorderFloor)
                  : Number.isFinite(borderWidth)
                    ? borderWidth
                    : 2,
                borderStyle: styleProps.borderStyle ?? "solid",
                opacity: Number.isFinite(Number.parseFloat(styleProps.opacity ?? "1"))
                  ? Number.parseFloat(styleProps.opacity ?? "1")
                  : 1,
                boxShadow: selectedNode
                  ? baseShadow === "none"
                    ? selectionHalo
                    : `${baseShadow}, ${selectionHalo}`
                  : baseShadow
              }}
              onMouseDown={(event) => onNodeMouseDown(event, node)}
            onMouseUp={(event) => onNodeMouseUp(event, node)}
            onDoubleClick={(event) => onNodeTitleDoubleClick(event, node)}
            onMouseEnter={() => {
              if (linkModeSource && linkModeSource !== node.id) setHoverLinkTarget(node.id);
            }}
            onMouseLeave={() => {
              if (hoverLinkTarget === node.id) setHoverLinkTarget(null);
            }}
          >
              {editingNodeId === node.id ? (
                <div className="title-edit-wrap">
                  {(() => {
                    const metrics = titleEditorMetrics(node, titleFontSize);
                    return (
                      <textarea
                        ref={editorRef}
                        data-native-undo="true"
                        data-testid={`node-title-editor-${node.id}`}
                        className="canvas-node-title-editor"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-gramm="false"
                        value={node.title}
                        style={{
                          height: metrics.height,
                          overflowY: metrics.overflowY,
                          fontFamily: titleFont ?? "inherit",
                          fontSize: titleFontSize ? `${titleFontSize}px` : undefined,
                          color: titleColor,
                          textAlign: titleJustification
                        }}
                        onMouseDown={(event) => event.stopPropagation()}
                        onChange={(event) => {
                          const title = event.target.value;
                          if (inlineTitleHistoryNodeRef.current !== node.id) {
                            beginHistoryTransaction();
                            inlineTitleHistoryNodeRef.current = node.id;
                          }
                          if (autoLayoutEditingNodeId === node.id) {
                            applyInlineAutoSize(node, title, titleFontSize);
                          } else {
                            setNodeTitle(node.id, title);
                          }
                      syncInlineTitleTagQuery(event.currentTarget, title);
                    }}
                    onFocus={(event) => syncInlineTitleTagQuery(event.currentTarget, event.currentTarget.value)}
                    onClick={(event) => syncInlineTitleTagQuery(event.currentTarget, event.currentTarget.value)}
                    onKeyUp={(event) => syncInlineTitleTagQuery(event.currentTarget, event.currentTarget.value)}
                    onBlur={() => {
                      if (inlineTagQuery && editingNode?.id === node.id) {
                        const selected = inlineTagOptions[inlineTagIndex] ?? `#${inlineTagQuery.query}`;
                        commitInlineTag(selected, node.title);
                      }
                      setInlineTagAnchor(null);
                      finalizeInlineNodeTitle(node);
                    }}
                        onKeyDown={(event) => {
                          if (event.key === "Tab" && !event.shiftKey) {
                            event.preventDefault();
                            if (inlineTagQuery) {
                              const selected = inlineTagOptions[inlineTagIndex] ?? `#${inlineTagQuery.query}`;
                              commitInlineTag(selected, node.title, event.key);
                            }
                            editorRef.current?.blur();
                            if (!anyTornOffNodeIds.has(node.id)) {
                              setDetailsPopoverFocusTarget("body");
                              setBodyEditorNodeId(node.id);
                            }
                            return;
                          }
                          if (inlineTagQuery) {
                            if (event.key === "ArrowDown") {
                              event.preventDefault();
                              if (inlineTagOptions.length > 0) {
                                setInlineTagIndex((value) => (value + 1) % inlineTagOptions.length);
                              }
                              return;
                            }
                            if (event.key === "ArrowUp") {
                              event.preventDefault();
                              if (inlineTagOptions.length > 0) {
                                setInlineTagIndex((value) => (value - 1 + inlineTagOptions.length) % inlineTagOptions.length);
                              }
                              return;
                            }
                            if ((event.key === "Enter" && !event.shiftKey) || /[.,;:!?]/.test(event.key)) {
                              event.preventDefault();
                              const selected = inlineTagOptions[inlineTagIndex] ?? `#${inlineTagQuery.query}`;
                              commitInlineTag(selected, node.title, event.key);
                              return;
                            }
                          }
                          if (event.key === "Enter" && event.shiftKey) {
                            return;
                          }
                          if (event.key === "Enter" || event.key === "Escape") {
                            event.preventDefault();
                            if (event.key === "Enter") {
                              lastInlineEnterRef.current = {
                                nodeId: node.id,
                                at: Date.now(),
                                x: node.x,
                                y: node.y,
                                height: node.height
                              };
                            }
                            editorRef.current?.blur();
                          }
                        }}
                      />
                    );
                  })()}
                  {inlineTagQuery ? (
                    <div
                      className="tag-suggest-popover tag-suggest-inline-node"
                      data-testid="tag-suggestions-inline"
                      onWheelCapture={(event) => {
                        event.stopPropagation();
                      }}
                      style={inlineTitlePopoverStyle}
                    >
                      {(inlineTagOptions.length > 0 ? inlineTagOptions : [`#${inlineTagQuery.query}`]).map((tag, index) => (
                        <button
                          type="button"
                          key={tag}
                          className={`${index === inlineTagIndex ? "active" : ""}${inlineTagCreateTag === tag ? " create-option" : ""}`}
                          onMouseDown={(event) => {
                            event.preventDefault();
                            commitInlineTag(tag, node.title);
                          }}
                        >
                          {inlineTagCreateTag === tag ? `Create ${tag}` : tag}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div
                  className="canvas-node-title"
                  style={{
                    fontFamily: titleFont ?? "inherit",
                    fontSize: titleFontSize ? `${titleFontSize}px` : undefined,
                    color: titleColor,
                    textAlign: titleJustification,
                    overflow: "hidden",
                    display: "-webkit-box",
                    WebkitBoxOrient: "vertical",
                    WebkitLineClamp: titleClamp
                  }}
                >
                  {titleSticker ? `${titleSticker} ` : ""}
                  {node.title}
                </div>
              )}
              {(() => {
                const preview = buildNodeBodyPreview(node, showLineBreaksInTextPreview);
                const hasBodyPreview = !hideTextPreview && !isTitleTruncated && Boolean(preview) && bodyLineClamp > 0;
                const hasBodyIndicator = !hideTextPreview && node.body.trim().length > 0 && !hasBodyPreview;
                const visibleTags = hideTagPreview ? { tags: [], hasOverflow: false } : visibleNodeTagChips(node, 0);
                return (
                  <>
                    {hasBodyPreview ? (
                      <div
                        className="canvas-node-body"
                        data-testid={`node-body-${node.id}`}
                        style={{
                          fontFamily: textFont ?? "inherit",
                          fontSize: textSize ? `${textSize}px` : undefined,
                          color: textColor,
                          overflow: "hidden",
                          display: "-webkit-box",
                          WebkitBoxOrient: "vertical",
                          WebkitLineClamp: bodyLineClamp,
                          whiteSpace: showLineBreaksInTextPreview ? "pre-line" : "normal"
                        }}
                        onDoubleClick={(event) => {
                          event.stopPropagation();
                          openBodyEditorFromNodeBodyInteraction(node);
                        }}
                      >
                        {renderBodyPreviewWithWikiLinks(preview, wikiLinkNodes, (targetId) => focusNodeInCanvas(targetId, true))}
                      </div>
                    ) : null}
                    <div
                      className="canvas-node-footer"
                      style={{ left: contentInset, right: contentInset, bottom: contentInset }}
                    >
                      {hasBodyIndicator ? (
                        <button
                          type="button"
                          className="canvas-node-body-indicator"
                          data-node-text-handle={node.id}
                          onMouseDown={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                          }}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            openBodyEditorFromNodeBodyInteraction(node);
                          }}
                          aria-label={`Open body editor for ${node.title}`}
                        >
                          …
                        </button>
                      ) : null}
                      <div className="canvas-node-tags" data-testid={`node-tags-${node.id}`}>
                        {visibleTags.tags.map(({ tag, rawIndex }, index) => (
                          <span
                            key={`${node.id}-${tag}`}
                            data-testid={`tag-chip-${node.id}-${index}`}
                            data-tag-chip-node={node.id}
                            data-tag-chip-index={rawIndex}
                            className={`tag-chip${isTagChipSelected(node.id, tag, "node") ? " selected" : ""}${
                              animatedTagChip?.nodeId === node.id && animatedTagChip?.tag === tag ? " animate-in" : ""
                            }${tagChipShiftClass(node.id, rawIndex, "node")}`}
                            style={
                              styleTagPreviews
                                ? styleTagPreviewChipStyle(
                                    tag,
                                    isTagChipSelected(node.id, tag, "node"),
                                    rawStyleByTag,
                                    defaultStyleProps,
                                    styleProps,
                                    chipTheme
                                  )
                                : isTagChipSelected(node.id, tag, "node")
                                  ? { background: chipTheme.selectedBg, borderColor: chipTheme.selectedBorder, color: chipTheme.selectedText }
                                  : { background: chipTheme.bg, borderColor: chipTheme.border, color: chipTheme.text }
                            }
                            onClick={(event) => {
                              event.stopPropagation();
                              applyTagChipSelectionFromClick(event, node.id, tag, "node");
                            }}
                            onDoubleClick={(event) => {
                              event.stopPropagation();
                              onTagChipDoubleClick?.(tag);
                            }}
                            onMouseDown={(event) => {
                              event.stopPropagation();
                              event.preventDefault();
                              clearTextSelection();
                              const selectedIndices = isTagChipSelected(node.id, tag, "node")
                                ? selectedTagIndicesForNode(node.id, "node")
                                : [];
                              pendingTagChipDragRef.current = {
                                nodeId: node.id,
                                fromIndex: rawIndex,
                                movingIndices: selectedIndices.length > 1 ? selectedIndices : [rawIndex],
                                tag,
                                surface: "node",
                                startClientX: event.clientX,
                                startClientY: event.clientY
                              };
                            }}
                            onMouseEnter={() => {
                              setDraggingTagChip((current) =>
                                current && current.nodeId === node.id && current.surface === "node" ? { ...current, hoverIndex: rawIndex } : current
                              );
                            }}
                            onMouseMove={() => {
                              setDraggingTagChip((current) =>
                                current && current.nodeId === node.id && current.surface === "node" ? { ...current, hoverIndex: rawIndex } : current
                              );
                            }}
                            onMouseUp={(event) => {
                              event.stopPropagation();
                              pendingTagChipDragRef.current = null;
                              commitCanvasTagDrag(rawIndex);
                            }}
                            onPointerUp={(event) => {
                              event.stopPropagation();
                              pendingTagChipDragRef.current = null;
                              commitCanvasTagDragFromPoint(event.clientX, event.clientY);
                            }}
                          >
                            {tagChipLabel(tag, resolvedStyleByTag, styleTagPreviews)}
                          </span>
                        ))}
                        {visibleTags.hasOverflow ? (
                          <button
                            type="button"
                            className="tag-chip overflow"
                            data-node-tag-handle={node.id}
                            style={{ background: chipTheme.bg, borderColor: chipTheme.border, color: chipTheme.text }}
                            onMouseDown={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                            }}
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              openTagPopoverForNode(node);
                            }}
                            aria-label={`Open tags for ${node.title}`}
                          >
                            …
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </>
                );
              })()}
            {!isReadOnly ? (
              <div
                className="canvas-node-resize-handle"
                data-testid={`node-resize-${node.id}`}
                style={hideResizeCorner ? { opacity: 0 } : undefined}
                onMouseDown={(event) => onResizeHandleMouseDown(event, node)}
              />
            ) : null}
            {showNodeHandles ? (
              <button
                type="button"
                className="canvas-node-link-handle"
                data-testid={`node-link-handle-${node.id}`}
                style={nodeLinkHandleStyle(styleProps.bg, viewport.scale)}
                onMouseDown={(event) => onLinkHandleMouseDown(event, node)}
                onClick={(event) => onLinkHandleClick(event, node)}
                aria-label={`Create link from ${node.title}`}
              />
            ) : null}
          </div>
        );
        })}
      </div>

      {draggingTagChip ? (
        <div
          className="tag-chip tag-chip-drag-ghost"
          style={{
            left: draggingTagChip.clientX + 10,
            top: draggingTagChip.clientY + 10
          }}
        >
          {draggingTagGhostLabel}
        </div>
      ) : null}

      <div className="canvas-overlay-layer">
        {bodyEditorNode && anchoredBodyEditorMetrics ? (
          <>
            <div
              ref={bodyEditorPopoverRef}
              className="node-body-popover"
              data-node-body-popover={bodyEditorNode.id}
              data-testid={`node-body-popover-${bodyEditorNode.id}`}
              style={{
                left: anchoredBodyEditorMetrics.left,
                top: anchoredBodyEditorMetrics.top,
                width: anchoredBodyEditorMetrics.width,
                height: anchoredBodyEditorMetrics.height
              }}
              onMouseDown={(event) => {
                event.stopPropagation();
                const rect = event.currentTarget.getBoundingClientRect();
                const nearResizeCorner = rect.right - event.clientX <= 22 && rect.bottom - event.clientY <= 22;
                if (nearResizeCorner) {
                  setAnchoredBodyResizing(true);
                  appendBodyDebug("anchored.resize.start", {
                    nodeId: bodyEditorNode.id,
                    x: event.clientX,
                    y: event.clientY,
                    width: Math.round(rect.width),
                    height: Math.round(rect.height)
                  });
                } else {
                  setAnchoredBodyResizing(false);
                }
              }}
              onMouseUp={(event) => {
                const target = event.currentTarget;
                const rect = target.getBoundingClientRect();
                setBodyEditorSizeByNodeId((current) => ({
                  ...current,
                  [bodyEditorNode.id]: {
                    width: Math.round(rect.width),
                    height: Math.round(rect.height)
                  }
                }));
                appendBodyDebug("anchored.resize.commit.mouseup", {
                  nodeId: bodyEditorNode.id,
                  width: Math.round(rect.width),
                  height: Math.round(rect.height)
                });
                setAnchoredBodyResizing(false);
              }}
              onPointerUp={(event) => {
                const target = event.currentTarget;
                const rect = target.getBoundingClientRect();
                setBodyEditorSizeByNodeId((current) => ({
                  ...current,
                  [bodyEditorNode.id]: {
                    width: Math.round(rect.width),
                    height: Math.round(rect.height)
                  }
                }));
                appendBodyDebug("anchored.resize.commit.pointerup", {
                  nodeId: bodyEditorNode.id,
                  width: Math.round(rect.width),
                  height: Math.round(rect.height)
                });
                setAnchoredBodyResizing(false);
                event.stopPropagation();
              }}
              onKeyDownCapture={handleDocumentUndoCapture}
            >
            <div
              className="node-body-popover-grab"
              data-testid={`node-body-popover-tearoff-grab-${bodyEditorNode.id}`}
              aria-label={`Tear off body editor for ${bodyEditorNode.title}`}
              onMouseDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
                suppressGrabClickRef.current = false;
                setTearOffGrab({
                  nodeId: bodyEditorNode.id,
                  startX: event.clientX,
                  startY: event.clientY
                });
              }}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (suppressGrabClickRef.current) {
                  suppressGrabClickRef.current = false;
                  return;
                }
                void tearOffBodyEditor(bodyEditorNode);
              }}
            />
            <MarkdownBodyEditor
              ref={bodyEditorRef}
              className="node-body-popover-editor"
              testId={`node-body-editor-${bodyEditorNode.id}`}
              value={bodyEditorNode.body}
              wikiLinkNodes={wikiLinkNodes}
              onNavigateWikiLink={(targetId) => {
                setBodyEditorNodeId(null);
                focusNodeInCanvas(targetId, true);
              }}
              style={{
                fontFamily: styleTextFont(resolvedStyleByNodeId[bodyEditorNode.id])
              }}
              onChange={(nextValue, caret) => {
                if (bodyEditorHistoryNodeRef.current !== bodyEditorNode.id) {
                  beginHistoryTransaction();
                  bodyEditorHistoryNodeRef.current = bodyEditorNode.id;
                }
                setNodeBody(bodyEditorNode.id, nextValue);
                const query = findTagQuery(nextValue, caret);
                const suppressWikiQuery = suppressNextBodyWikiLinkQueryNodeIdRef.current === bodyEditorNode.id;
                if (suppressWikiQuery) {
                  suppressNextBodyWikiLinkQueryNodeIdRef.current = null;
                }
                const wikiQuery = suppressWikiQuery ? null : findWikiLinkQuery(nextValue, caret);
                const anchor = bodyEditorRef.current?.getCursorClientRect(caret);
                if (query && anchor) {
                  setBodyInlineTagState({ nodeId: bodyEditorNode.id, query, anchor });
                } else {
                  setBodyInlineTagState((current) => (current?.nodeId === bodyEditorNode.id ? null : current));
                }
                if (wikiQuery && anchor) {
                  setBodyWikiLinkState({ nodeId: bodyEditorNode.id, query: wikiQuery, anchor });
                  setBodyWikiLinkIndex(0);
                } else {
                  setBodyWikiLinkState((current) => (current?.nodeId === bodyEditorNode.id ? null : current));
                }
              }}
              onKeyDown={(event, currentValue, cursor) => {
                if (bodyWikiLinkState?.nodeId === bodyEditorNode.id) {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    if (bodyWikiLinkSuggestions.length > 0) {
                      setBodyWikiLinkIndex((value) => (value + 1) % bodyWikiLinkSuggestions.length);
                    }
                    return;
                  }
                  if (event.key === "ArrowUp") {
                    event.preventDefault();
                    if (bodyWikiLinkSuggestions.length > 0) {
                      setBodyWikiLinkIndex((value) => (value - 1 + bodyWikiLinkSuggestions.length) % bodyWikiLinkSuggestions.length);
                    }
                    return;
                  }
                  if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
                    event.preventDefault();
                    if (commitBodyWikiLink()) {
                      return;
                    }
                  }
                }
                if (bodyInlineTagState?.nodeId === bodyEditorNode.id) {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    if (bodyInlineTagOptions.length > 0) {
                      setBodyInlineTagIndex((value) => (value + 1) % bodyInlineTagOptions.length);
                    }
                    return;
                  }
                  if (event.key === "ArrowUp") {
                    event.preventDefault();
                    if (bodyInlineTagOptions.length > 0) {
                      setBodyInlineTagIndex((value) => (value - 1 + bodyInlineTagOptions.length) % bodyInlineTagOptions.length);
                    }
                    return;
                  }
                  if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab" || /[.,;:!?]/.test(event.key)) {
                    event.preventDefault();
                    if (commitBodyInlineTag(undefined, event.key)) {
                      return;
                    }
                  }
                }
                if (event.key === "Enter" || event.key === "Tab" || /[.,;:!?]/.test(event.key)) {
                  const next = commitBodyTag(bodyEditorNode.id, currentValue, cursor, event.key);
                  if (next != null) {
                    event.preventDefault();
                    setNodeBody(bodyEditorNode.id, next);
                    setBodyInlineTagState(null);
                    setBodyInlineTagIndex(0);
                    return;
                  }
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  if (bodyInlineTagState?.nodeId === bodyEditorNode.id) {
                    setBodyInlineTagState(null);
                    setBodyInlineTagIndex(0);
                    return;
                  }
                  if (bodyWikiLinkState?.nodeId === bodyEditorNode.id) {
                    setBodyWikiLinkState(null);
                    setBodyWikiLinkIndex(0);
                    return;
                  }
                  setNodeTagPopover(null);
                  setBodyEditorNodeId(null);
                }
              }}
              onBlur={(currentValue, cursor) => {
                if (bodyWikiLinkState?.nodeId === bodyEditorNode.id) {
                  commitBodyWikiLink();
                }
                if (bodyInlineTagState?.nodeId === bodyEditorNode.id) {
                  const committed = commitBodyInlineTag();
                  if (!committed) {
                    const next = commitBodyTag(bodyEditorNode.id, currentValue, cursor);
                    if (next != null) setNodeBody(bodyEditorNode.id, next);
                  }
                }
                setBodyInlineTagState((current) => (current?.nodeId === bodyEditorNode.id ? null : current));
                setBodyWikiLinkState((current) => (current?.nodeId === bodyEditorNode.id ? null : current));
                if (bodyEditorHistoryNodeRef.current === bodyEditorNode.id) {
                  bodyEditorHistoryNodeRef.current = null;
                  endHistoryTransaction();
                }
              }}
            />
            {bodyWikiLinkState?.nodeId === bodyEditorNode.id ? (
              <div
                ref={bodyWikiLinkPopoverRef}
                className="tag-suggest-popover tag-suggest-inline"
                data-testid={`wiki-link-suggestions-body-inline-${bodyEditorNode.id}`}
                onWheelCapture={(event) => {
                  event.stopPropagation();
                }}
                style={{
                  left: bodyWikiLinkState.anchor.left,
                  top: bodyWikiLinkState.anchor.top + bodyWikiLinkState.anchor.height + 4
                }}
              >
                {(bodyWikiLinkSuggestions.length > 0
                  ? bodyWikiLinkSuggestions
                  : [{ id: "__create__", title: bodyWikiLinkState.query.query.trim() }]).map((node, index) => (
                  <button
                    type="button"
                    key={`${node.id}-${node.title}`}
                    className={`${index === bodyWikiLinkIndex ? "active" : ""}${node.id === "__create__" ? " create-option" : ""}`}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      commitBodyWikiLink(index);
                    }}
                  >
                    {node.id === "__create__" ? `Create node "${node.title}"` : node.title}
                  </button>
                ))}
              </div>
            ) : null}
            {bodyInlineTagState?.nodeId === bodyEditorNode.id ? (
              <div
                className="tag-suggest-popover tag-suggest-inline"
                data-testid={`tag-suggestions-body-inline-${bodyEditorNode.id}`}
                onWheelCapture={(event) => {
                  event.stopPropagation();
                }}
                style={{
                  left: bodyInlineTagState.anchor.left,
                  top: bodyInlineTagState.anchor.top + bodyInlineTagState.anchor.height + 4
                }}
              >
                {(bodyInlineTagOptions.length > 0 ? bodyInlineTagOptions : [`#${bodyInlineTagState.query.query}`]).map((tag, index) => (
                  <button
                    type="button"
                    key={tag}
                    className={`${index === bodyInlineTagIndex ? "active" : ""}${bodyInlineTagCreateTag === tag ? " create-option" : ""}`}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      commitBodyInlineTag(tag);
                    }}
                  >
                    {bodyInlineTagCreateTag === tag ? `Create ${tag}` : tag}
                  </button>
                ))}
              </div>
            ) : null}
            <div
              className="node-body-popover-tags"
              data-testid={`node-details-tags-${bodyEditorNode.id}`}
              ref={
                styleExplanationSurface?.kind === "popover" && styleExplanationSurface.nodeId === bodyEditorNode.id
                  ? styleExplanationRef
                  : undefined
              }
            >
            <div className="node-style-explain-toolbar">
            {nodeTagPopoverAssigned.length > 0 ? (
              <div
                ref={tagPopoverAssignedRef}
                className={`node-tag-popover-assigned${
                  draggingTagChip?.surface === "popover" && draggingTagChip.nodeId === bodyEditorNode.id ? " dragging" : ""
                }`}
                data-testid={`node-tag-popover-assigned-${bodyEditorNode.id}`}
              >
                {nodeTagPopoverAssigned.map(({ tag, rawIndex }) => (
                  <span
                    key={`assigned-${bodyEditorNode.id}-${tag}`}
                    data-tag-chip-node={bodyEditorNode.id}
                    data-tag-chip-index={rawIndex}
                    ref={(element) => {
                      const key = `${bodyEditorNode.id}:${tag}`;
                      if (element) {
                        tagPopoverChipRefs.current.set(key, element);
                      } else {
                        tagPopoverChipRefs.current.delete(key);
                      }
                    }}
                    className={`tag-chip node-tag-popover-chip${isTagChipSelected(bodyEditorNode.id, tag, "popover") ? " selected" : ""}${tagChipShiftClass(bodyEditorNode.id, rawIndex, "popover")}`}
                    style={
                      styleTagPreviews
                        ? styleTagPreviewChipStyle(
                            tag,
                            isTagChipSelected(bodyEditorNode.id, tag, "popover"),
                            rawStyleByTag,
                            defaultStyleProps,
                            bodyEditorNodeStyleProps,
                            bodyEditorChipTheme
                          )
                        : isTagChipSelected(bodyEditorNode.id, tag, "popover")
                          ? {
                              background: bodyEditorChipTheme.selectedBg,
                              borderColor: bodyEditorChipTheme.selectedBorder,
                              color: bodyEditorChipTheme.selectedText
                            }
                          : {
                              background: bodyEditorChipTheme.bg,
                              borderColor: bodyEditorChipTheme.border,
                              color: bodyEditorChipTheme.text
                            }
                    }
                    onClick={(event) => {
                      if (isPopoverChipRemoveTarget(event.target)) {
                        return;
                      }
                      event.stopPropagation();
                      applyTagChipSelectionFromClick(event, bodyEditorNode.id, tag, "popover");
                    }}
                    onDoubleClick={(event) => {
                      if (isPopoverChipRemoveTarget(event.target)) {
                        return;
                      }
                      event.stopPropagation();
                      onTagChipDoubleClick?.(tag);
                    }}
                    onMouseDown={(event) => {
                      if (isPopoverChipRemoveTarget(event.target)) {
                        return;
                      }
                      event.stopPropagation();
                      event.preventDefault();
                      clearTextSelection();
                      const selectedIndices = isTagChipSelected(bodyEditorNode.id, tag, "popover")
                        ? selectedTagIndicesForNode(bodyEditorNode.id, "popover")
                        : [];
                      pendingTagChipDragRef.current = {
                        nodeId: bodyEditorNode.id,
                        fromIndex: rawIndex,
                        movingIndices: selectedIndices.length > 1 ? selectedIndices : [rawIndex],
                        tag,
                        surface: "popover",
                        startClientX: event.clientX,
                        startClientY: event.clientY
                      };
                    }}
                    onMouseEnter={() => {
                      setDraggingTagChip((current) =>
                        current && current.nodeId === bodyEditorNode.id && current.surface === "popover"
                          ? { ...current, hoverIndex: rawIndex }
                          : current
                      );
                    }}
                    onMouseMove={() => {
                      setDraggingTagChip((current) =>
                        current && current.nodeId === bodyEditorNode.id && current.surface === "popover"
                          ? { ...current, hoverIndex: rawIndex }
                          : current
                      );
                    }}
                  >
                    <span>{tagChipLabel(tag, resolvedStyleByTag, styleTagPreviews)}</span>
                    <button
                      type="button"
                      className="node-tag-popover-chip-remove"
                      onPointerDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        pendingTagChipDragRef.current = null;
                        removeTagFromNode(bodyEditorNode.id, tag);
                      }}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        pendingTagChipDragRef.current = null;
                      }}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        pendingTagChipDragRef.current = null;
                      }}
                      aria-label={`Remove ${tag}`}
                    >
                      x
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
              <button
                type="button"
                className={`node-style-explain-button${
                  styleExplanationSurface?.kind === "popover" && styleExplanationSurface.nodeId === bodyEditorNode.id ? " active" : ""
                }`}
                data-testid={`node-body-popover-explain-button-${bodyEditorNode.id}`}
                aria-label="Show style sources"
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  const rect = event.currentTarget.getBoundingClientRect();
                  setStyleExplanationAnchor(computeStyleExplanationAnchor(rect));
                  setStyleExplanationSurface((current) =>
                    current?.kind === "popover" && current.nodeId === bodyEditorNode.id ? null : { kind: "popover", nodeId: bodyEditorNode.id }
                  );
                }}
              >
                ?
              </button>
            </div>
            <div className="node-body-popover-tag-picker" data-testid={`node-tag-picker-${bodyEditorNode.id}`}>
              <div className="node-tag-popover-input-wrap">
                <span className="node-tag-popover-input-prefix">#</span>
                <input
                  className="node-tag-input"
                  ref={nodeTagInputRef}
                  data-testid={`node-tag-popover-input-${bodyEditorNode.id}`}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-gramm="false"
                  value={nodeTagPopover?.nodeId === bodyEditorNode.id ? nodeTagPopover.query : ""}
                  placeholder="Select or create tags"
                  onFocus={(event) => {
                    setDetailsPopoverFocusTarget("tags");
                    setNodeTagInputFocusedNodeId(bodyEditorNode.id);
                    const caret = event.currentTarget.selectionStart ?? event.currentTarget.value.length;
                    setNodeTagInputAnchor(textareaCaretClientRect(event.currentTarget, caret));
                    nodeTagInputQueryRef.current = "";
                    setNodeTagPopover((current) =>
                      current && current.nodeId === bodyEditorNode.id
                        ? current
                        : { nodeId: bodyEditorNode.id, query: "", activeIndex: 0 }
                    );
                  }}
                  onChange={(event) => {
                    const query = event.target.value.replace(/^#+/, "");
                    nodeTagInputQueryRef.current = query;
                    const caret = event.currentTarget.selectionStart ?? event.currentTarget.value.length;
                    setNodeTagInputAnchor(textareaCaretClientRect(event.currentTarget, caret));
                    setNodeTagPopover((current) =>
                      current && current.nodeId === bodyEditorNode.id
                        ? { ...current, query, activeIndex: 0 }
                        : { nodeId: bodyEditorNode.id, query, activeIndex: 0 }
                    );
                  }}
                  onBlur={() => {
                    setNodeTagInputFocusedNodeId((current) => (current === bodyEditorNode.id ? null : current));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      if (nodeTagPopoverOptions.length > 0) {
                        setNodeTagPopover((current) =>
                          current && current.nodeId === bodyEditorNode.id
                            ? { ...current, activeIndex: (current.activeIndex + 1) % nodeTagPopoverOptions.length }
                            : { nodeId: bodyEditorNode.id, query: "", activeIndex: 0 }
                        );
                      }
                      return;
                    }
                    if (event.key === "ArrowUp") {
                      event.preventDefault();
                      if (nodeTagPopoverOptions.length > 0) {
                        setNodeTagPopover((current) =>
                          current && current.nodeId === bodyEditorNode.id
                            ? {
                                ...current,
                                activeIndex: (current.activeIndex - 1 + nodeTagPopoverOptions.length) % nodeTagPopoverOptions.length
                              }
                            : { nodeId: bodyEditorNode.id, query: "", activeIndex: 0 }
                        );
                      }
                      return;
                    }
                    if (event.key === "Enter" || event.key === "Tab" || /[.,;:!?]/.test(event.key)) {
                      event.preventDefault();
                      commitNodeTagPopoverOption();
                      return;
                    }
                    if (event.key === "Escape") {
                      event.preventDefault();
                      setNodeTagPopover((current) =>
                        current && current.nodeId === bodyEditorNode.id ? { ...current, query: "", activeIndex: 0 } : current
                      );
                    }
                  }}
                />
              </div>
            </div>
            {nodeTagPopover?.nodeId === bodyEditorNode.id && nodeTagInputFocusedNodeId === bodyEditorNode.id ? (
              <div
                className="tag-suggest-popover tag-suggest-inline"
                data-testid={`node-tag-popover-options-${bodyEditorNode.id}`}
                onWheelCapture={(event) => {
                  event.stopPropagation();
                }}
                style={
                  nodeTagInputAnchor
                    ? {
                        left: nodeTagInputAnchor.left,
                        top: nodeTagInputAnchor.top + nodeTagInputAnchor.height + 4
                      }
                    : undefined
                }
              >
                {nodeTagPopoverOptions.map((tag, index) => (
                  <button
                    type="button"
                    key={`option-${bodyEditorNode.id}-${tag}`}
                    className={nodeTagPopover?.activeIndex === index ? "active" : ""}
                    onMouseEnter={() => {
                      setNodeTagPopover((current) =>
                        current && current.nodeId === bodyEditorNode.id ? { ...current, activeIndex: index } : current
                      );
                    }}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      commitNodeTagPopoverOption(index);
                    }}
                  >
                    {tag === nodeTagPopoverCreateTag ? `Create ${tag}` : tag}
                  </button>
                ))}
                {nodeTagPopoverOptions.length === 0 ? <div className="node-tag-popover-empty">No matching tags</div> : null}
              </div>
            ) : null}
            </div>
            </div>
            {styleExplanationSurface?.kind === "popover" && styleExplanationSurface.nodeId === bodyEditorNode.id ? (
              <div
                className="node-style-explain-popover"
                data-testid={`node-body-popover-explain-panel-${bodyEditorNode.id}`}
                ref={styleExplanationPopoverRef}
                style={styleExplanationAnchor ? { left: styleExplanationAnchor.left, top: styleExplanationAnchor.top } : undefined}
              >
                {bodyEditorStyleExplanation.length > 0 ? (
                  bodyEditorStyleExplanation.map((entry) => (
                    <div key={entry.label} className="inspector-node-explain-row">
                      <span className="inspector-node-explain-label">{entry.label}</span>
                      <div className="inspector-node-explain-sources">
                        {entry.tags.map((tag) => (
                          <button
                            key={`${entry.label}-${tag}`}
                            type="button"
                            className="inspector-node-explain-tag"
                            onClick={() => {
                              setStyleExplanationSurface(null);
                              onTagChipDoubleClick?.(tag);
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
          </>
        ) : null}

        {tornOffEditors.map((editor) => {
          const node = nodeById.get(editor.nodeId);
          if (!node) return null;
          const styleProps = resolvedStyleByNodeId[editor.nodeId] ?? defaultStyleProps;
          const chipTheme = chipThemeForNodeFill(styleProps.bg);
          const visibleTags = userVisibleNodeTagEntries(node.tags);
          const styleExplanation = resolveNodeStyleExplanation(node, rawStyleByTag, showMultipleEmoji);
          return (
            <Fragment key={`tearoff-fragment-${editor.nodeId}`}>
            <div
              className="node-body-popover node-body-popover-tearoff"
              data-node-body-tearoff={editor.nodeId}
              data-testid={`node-body-tearoff-${editor.nodeId}`}
              style={{
                left: editor.left,
                top: editor.top,
                width: editor.width,
                height: editor.height
              }}
              onMouseDown={(event) => event.stopPropagation()}
              onKeyDownCapture={handleDocumentUndoCapture}
              onMouseUp={(event) => {
                const target = event.currentTarget;
                const rect = target.getBoundingClientRect();
                setTornOffEditors((current) =>
                  current.map((entry) =>
                    entry.nodeId === editor.nodeId
                      ? {
                          ...entry,
                          width: Math.round(rect.width),
                          height: Math.round(rect.height)
                        }
                      : entry
                  )
                );
              }}
            >
              <div
                className="node-body-popover-header"
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setTornOffDrag({
                    nodeId: editor.nodeId,
                    startX: event.clientX,
                    startY: event.clientY,
                    originLeft: editor.left,
                    originTop: editor.top
                  });
                }}
              >
                <span>{node.title}</span>
                <div className="node-body-popover-actions">
                  <button
                    type="button"
                    className="node-body-popover-action"
                    data-testid={`node-body-tearoff-close-${editor.nodeId}`}
                    onMouseDown={(event) => {
                      event.stopPropagation();
                    }}
                    onClick={() => setTornOffEditors((current) => current.filter((entry) => entry.nodeId !== editor.nodeId))}
                    aria-label={`Close body editor for ${node.title}`}
                  >
                    Close
                  </button>
                </div>
              </div>
              <MarkdownBodyEditor
                className="node-body-popover-editor"
                testId={`node-body-tearoff-editor-${editor.nodeId}`}
                value={node.body}
                wikiLinkNodes={wikiLinkNodes}
                onNavigateWikiLink={(targetId) => {
                  setTornOffEditors((current) => current.filter((entry) => entry.nodeId !== editor.nodeId));
                  focusNodeInCanvas(targetId, true);
                }}
                style={{
                  fontFamily: styleTextFont(resolvedStyleByNodeId[editor.nodeId])
                }}
                onChange={(nextValue) => setNodeBody(editor.nodeId, nextValue)}
                onKeyDown={(event, currentValue, cursor) => {
                  if (event.key === "Enter" || event.key === "Tab" || /[.,;:!?]/.test(event.key)) {
                    const next = commitBodyTag(editor.nodeId, currentValue, cursor, event.key);
                    if (next != null) {
                      event.preventDefault();
                      setNodeBody(editor.nodeId, next);
                      return;
                    }
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setTornOffEditors((current) => current.filter((entry) => entry.nodeId !== editor.nodeId));
                  }
                }}
              />
              {visibleTags.length > 0 || styleExplanation.length > 0 ? (
                <div
                  className="node-body-popover-tags"
                  data-testid={`node-body-tearoff-tags-${editor.nodeId}`}
                  ref={
                    styleExplanationSurface?.kind === "tearoff" && styleExplanationSurface.nodeId === editor.nodeId
                      ? styleExplanationRef
                      : undefined
                  }
                >
                  <div className="node-style-explain-toolbar">
                  <div className="inspector-node-tags-row">
                    {visibleTags.map(({ tag }) => (
                      <span
                        key={`tearoff-tag-${editor.nodeId}-${tag}`}
                        className="tag-chip node-tag-popover-chip"
                        style={
                          styleTagPreviews
                            ? styleTagPreviewChipStyle(tag, false, rawStyleByTag, defaultStyleProps, styleProps, chipTheme)
                            : {
                                background: chipTheme.bg,
                                borderColor: chipTheme.border,
                                color: chipTheme.text
                              }
                        }
                      >
                        {tagChipLabel(tag, resolvedStyleByTag, styleTagPreviews)}
                      </span>
                    ))}
                  </div>
                    <button
                      type="button"
                      className={`node-style-explain-button${
                        styleExplanationSurface?.kind === "tearoff" && styleExplanationSurface.nodeId === editor.nodeId ? " active" : ""
                      }`}
                      data-testid={`node-body-tearoff-explain-button-${editor.nodeId}`}
                      aria-label="Show style sources"
                      onMouseDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const rect = event.currentTarget.getBoundingClientRect();
                        setStyleExplanationAnchor(computeStyleExplanationAnchor(rect));
                        setStyleExplanationSurface((current) =>
                          current?.kind === "tearoff" && current.nodeId === editor.nodeId ? null : { kind: "tearoff", nodeId: editor.nodeId }
                        );
                      }}
                    >
                      ?
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
            {styleExplanationSurface?.kind === "tearoff" && styleExplanationSurface.nodeId === editor.nodeId ? (
              <div
                key={`tearoff-explain-${editor.nodeId}`}
                className="node-style-explain-popover"
                data-testid={`node-body-tearoff-explain-panel-${editor.nodeId}`}
                ref={styleExplanationPopoverRef}
                style={styleExplanationAnchor ? { left: styleExplanationAnchor.left, top: styleExplanationAnchor.top } : undefined}
              >
                {styleExplanation.length > 0 ? (
                  styleExplanation.map((entry) => (
                    <div key={entry.label} className="inspector-node-explain-row">
                      <span className="inspector-node-explain-label">{entry.label}</span>
                      <div className="inspector-node-explain-sources">
                        {entry.tags.map((tag) => (
                          <button
                            key={`${entry.label}-${tag}`}
                            type="button"
                            className="inspector-node-explain-tag"
                            onClick={() => {
                              setStyleExplanationSurface(null);
                              onTagChipDoubleClick?.(tag);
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
            </Fragment>
          );
        })}
      </div>

      {lassoRect && lassoRect.width > 2 && lassoRect.height > 2 ? (
        <div
          className="lasso-rect"
          style={{
            left: lassoRect.left,
            top: lassoRect.top,
            width: lassoRect.width,
            height: lassoRect.height
          }}
        />
      ) : null}
      {selectedIds.length > 1 ? (
        <div className="selection-count-badge" data-testid="selection-count-badge">
          {selectedIds.length} selected
        </div>
      ) : null}
    </div>
  );
}
