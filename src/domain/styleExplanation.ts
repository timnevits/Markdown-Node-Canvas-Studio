import { DEFAULT_TAG_NAME } from "./defaultStyle";
import { effectiveNodeTags } from "./tags";
import type { MncNode } from "./types";

export interface StyleExplanationEntry {
  label: string;
  tags: string[];
}

const STYLE_EXPLANATION_VIEWPORT_PADDING = 12;
const STYLE_EXPLANATION_GAP = 8;

export function computeStyleExplanationAnchor(rect: DOMRect, estimatedHeight = 240): { left: number; top: number } {
  const width = 360;
  const left = Math.max(
    STYLE_EXPLANATION_VIEWPORT_PADDING,
    Math.min(window.innerWidth - width - STYLE_EXPLANATION_VIEWPORT_PADDING, rect.right - width)
  );
  const spaceBelow = window.innerHeight - rect.bottom - STYLE_EXPLANATION_VIEWPORT_PADDING;
  const spaceAbove = rect.top - STYLE_EXPLANATION_VIEWPORT_PADDING;
  const openAbove = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
  const top = openAbove
    ? Math.max(STYLE_EXPLANATION_VIEWPORT_PADDING, rect.top - estimatedHeight - STYLE_EXPLANATION_GAP)
    : Math.min(window.innerHeight - estimatedHeight - STYLE_EXPLANATION_VIEWPORT_PADDING, rect.bottom + STYLE_EXPLANATION_GAP);
  return { left, top };
}

export function clampStyleExplanationAnchor(
  anchor: { left: number; top: number },
  size: { width: number; height: number }
): { left: number; top: number } {
  const maxLeft = Math.max(STYLE_EXPLANATION_VIEWPORT_PADDING, window.innerWidth - size.width - STYLE_EXPLANATION_VIEWPORT_PADDING);
  const maxTop = Math.max(STYLE_EXPLANATION_VIEWPORT_PADDING, window.innerHeight - size.height - STYLE_EXPLANATION_VIEWPORT_PADDING);
  return {
    left: Math.min(Math.max(anchor.left, STYLE_EXPLANATION_VIEWPORT_PADDING), maxLeft),
    top: Math.min(Math.max(anchor.top, STYLE_EXPLANATION_VIEWPORT_PADDING), maxTop)
  };
}

export function resolveNodeStyleExplanation(
  node: MncNode,
  rawByTag: Map<string, Record<string, string>>,
  showMultipleEmoji: boolean
): StyleExplanationEntry[] {
  const orderedTags = effectiveNodeTags(node).filter((tag) => tag !== DEFAULT_TAG_NAME);
  if (orderedTags.length === 0) return [];

  const resolveSource = (...keys: string[]): string | null => {
    for (const tag of orderedTags) {
      const props = rawByTag.get(tag);
      if (!props) continue;
      if (keys.some((key) => isExplicitStyleValue(props[key]))) {
        return tag;
      }
    }
    return null;
  };

  const rows: StyleExplanationEntry[] = [];
  const addSingle = (label: string, ...keys: string[]): void => {
    const tag = resolveSource(...keys);
    if (!tag) return;
    rows.push({ label, tags: [tag] });
  };

  addSingle("Background", "bg");
  addSingle("Border Color", "border");
  addSingle("Border Style", "borderStyle");
  addSingle("Border Width", "borderWidth");
  addSingle("Corner Radius", "cornerRadius");
  addSingle("Opacity", "opacity");
  addSingle("Shadow", "shadow");
  addSingle("Title Font", "titleFont", "font");
  addSingle("Title Size", "titleFontSize", "fontSize");
  addSingle("Title Color", "titleColor", "color");
  addSingle("Title Alignment", "titleJustification");
  addSingle("Text Font", "textFont", "titleFont", "font");
  addSingle("Text Size", "textSize", "fontSize");
  addSingle("Text Color", "color");
  addSingle("Magnetic", "magnetic", "magnet");

  const emojiTags = orderedTags.filter((tag) => isExplicitStyleValue(rawByTag.get(tag)?.sticker));
  if (emojiTags.length > 0) {
    rows.push({
      label: "Emoji",
      tags: showMultipleEmoji ? emojiTags : [emojiTags[0]]
    });
  }

  return rows;
}

function isExplicitStyleValue(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 && normalized !== "default";
}
