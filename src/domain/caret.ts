export interface CaretClientRect {
  left: number;
  top: number;
  height: number;
}

export function textareaCaretClientRect(input: HTMLTextAreaElement | HTMLInputElement, cursor: number): CaretClientRect | null {
  if (typeof document === "undefined") return null;
  const doc = input.ownerDocument;
  if (!doc) return null;
  const win = doc.defaultView;
  if (!win) return null;
  const styles = win.getComputedStyle(input);
  const mirror = doc.createElement("div");
  const marker = doc.createElement("span");
  marker.textContent = "\u200b";

  const copiedStyles = [
    "boxSizing",
    "width",
    "height",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "borderTopWidth",
    "borderRightWidth",
    "borderBottomWidth",
    "borderLeftWidth",
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "lineHeight",
    "letterSpacing",
    "textTransform",
    "textIndent",
    "textAlign",
    "whiteSpace",
    "overflowWrap",
    "wordBreak"
  ] as const;

  mirror.style.position = "fixed";
  mirror.style.left = "-9999px";
  mirror.style.top = "0";
  mirror.style.visibility = "hidden";
  mirror.style.overflow = "hidden";
  const isTextarea = input.tagName === "TEXTAREA";
  mirror.style.whiteSpace = isTextarea ? "pre-wrap" : "pre";
  mirror.style.wordWrap = isTextarea ? "break-word" : "normal";
  mirror.style.pointerEvents = "none";

  for (const key of copiedStyles) {
    mirror.style[key] = styles[key];
  }
  mirror.style.width = `${input.clientWidth}px`;

  const textBefore = input.value.slice(0, cursor);
  mirror.textContent = textBefore;
  mirror.appendChild(marker);
  doc.body.appendChild(mirror);

  const markerRect = marker.getBoundingClientRect();
  const areaRect = input.getBoundingClientRect();
  const scrollTop = "scrollTop" in input ? input.scrollTop : 0;
  const scrollLeft = "scrollLeft" in input ? input.scrollLeft : 0;
  const lineHeight = Number.parseFloat(styles.lineHeight || "0") || Number.parseFloat(styles.fontSize || "16") * 1.2;

  const left = areaRect.left + (markerRect.left - mirror.getBoundingClientRect().left) - scrollLeft;
  const top = areaRect.top + (markerRect.top - mirror.getBoundingClientRect().top) - scrollTop;

  doc.body.removeChild(mirror);
  return { left, top, height: lineHeight };
}
