import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";
import { MarkdownBodyEditor, type MarkdownBodyEditorHandle, type MarkdownBodyKeyEvent } from "./MarkdownBodyEditor";

interface NodeEditorSurfaceProps {
  className?: string;
  title?: string;
  titleTestId?: string;
  titleClassName?: string;
  titleDisplayClassName?: string;
  titleEditing?: boolean;
  onTitleDisplayClick?: () => void;
  titleAutoFocus?: boolean;
  onTitleChange?: (value: string, caret: number, element: HTMLTextAreaElement) => void;
  onTitleBlur?: (value: string) => void;
  onTitleKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>, value: string) => void;
  titleStyle?: CSSProperties;
  titleDisplayStyle?: CSSProperties;
  body: string;
  wikiLinkNodes?: Array<{ id: string; title: string }>;
  onNavigateWikiLink?: (targetId: string, label: string) => void;
  onBodyChange: (value: string, caret: number) => void;
  onBodyKeyDown?: (event: MarkdownBodyKeyEvent, value: string, cursor: number) => void;
  onBodyBlur?: (value: string, cursor: number) => void;
  bodyStyle?: CSSProperties;
  bodyTestId?: string;
  bodyClassName?: string;
  bodyEditorRef?: RefObject<MarkdownBodyEditorHandle | null>;
  disabled?: boolean;
  overlay?: ReactNode;
  footer?: ReactNode;
}

export function NodeEditorSurface({
  className,
  title,
  titleTestId,
  titleClassName,
  titleDisplayClassName,
  titleEditing = true,
  onTitleDisplayClick,
  titleAutoFocus = false,
  onTitleChange,
  onTitleBlur,
  onTitleKeyDown,
  titleStyle,
  titleDisplayStyle,
  body,
  wikiLinkNodes,
  onNavigateWikiLink,
  onBodyChange,
  onBodyKeyDown,
  onBodyBlur,
  bodyStyle,
  bodyTestId,
  bodyClassName,
  bodyEditorRef,
  disabled = false,
  overlay,
  footer
}: NodeEditorSurfaceProps) {
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const titleDisplayRef = useRef<HTMLButtonElement | null>(null);
  const [titleDisplayTruncated, setTitleDisplayTruncated] = useState(false);
  const [titleDisplayValue, setTitleDisplayValue] = useState(title ?? "");
  const showTitle = typeof title === "string";

  const measureTextHeight = useCallback((element: HTMLTextAreaElement, text: string): number => {
    const width = element.clientWidth;
    if (width <= 0) return element.scrollHeight;
    const computed = window.getComputedStyle(element);
    const probe = document.createElement("div");
    probe.style.position = "fixed";
    probe.style.left = "-99999px";
    probe.style.top = "0";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    probe.style.width = `${width}px`;
    probe.style.boxSizing = "border-box";
    probe.style.padding = "0";
    probe.style.border = "0";
    probe.style.whiteSpace = "pre-wrap";
    probe.style.overflowWrap = computed.overflowWrap;
    probe.style.wordBreak = computed.wordBreak;
    probe.style.fontFamily = computed.fontFamily;
    probe.style.fontSize = computed.fontSize;
    probe.style.fontWeight = computed.fontWeight;
    probe.style.fontStyle = computed.fontStyle;
    probe.style.letterSpacing = computed.letterSpacing;
    probe.style.lineHeight = computed.lineHeight;
    probe.textContent = text.length > 0 ? text : " ";
    document.body.appendChild(probe);
    const height = probe.scrollHeight;
    probe.remove();
    return height;
  }, []);

  const autosizeTitle = useCallback((textOverride?: string): void => {
    const element = titleRef.current;
    if (!element) return;
    const computed = window.getComputedStyle(element);
    const maxHeight = Number.parseFloat(computed.maxHeight);
    const minHeight = Number.parseFloat(computed.minHeight);
    const safeMin = Number.isFinite(minHeight) ? minHeight : 24;
    const safeMax = Number.isFinite(maxHeight) ? maxHeight : Number.POSITIVE_INFINITY;
    const sourceText = textOverride ?? element.value;
    const measuredHeight = measureTextHeight(element, sourceText);
    const targetHeight = Math.max(measuredHeight, safeMin);
    const clampedHeight = Math.min(targetHeight, safeMax);
    element.style.height = `${clampedHeight}px`;
    element.style.overflowY = targetHeight > safeMax ? "auto" : "hidden";
  }, [measureTextHeight]);

  useLayoutEffect(() => {
    if (!titleEditing) return;
    autosizeTitle(title ?? "");
  }, [autosizeTitle, title, titleEditing]);

  const recomputeDisplayTitle = useCallback(() => {
    if (titleEditing) {
      setTitleDisplayValue(title ?? "");
      setTitleDisplayTruncated(false);
      return;
    }
    const element = titleDisplayRef.current;
    if (!element) {
      setTitleDisplayValue(title ?? "");
      setTitleDisplayTruncated(false);
      return;
    }
    const raw = title ?? "";
    const width = element.clientWidth;
    const computed = window.getComputedStyle(element);
    const configuredMaxHeight = Number.parseFloat(computed.maxHeight);
    const maxHeight = Number.isFinite(configuredMaxHeight) ? configuredMaxHeight : element.clientHeight;
    if (width <= 0 || maxHeight <= 0) {
      setTitleDisplayValue(raw);
      setTitleDisplayTruncated(false);
      return;
    }
    const probe = document.createElement("div");
    probe.style.position = "fixed";
    probe.style.left = "-99999px";
    probe.style.top = "0";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    probe.style.width = `${width}px`;
    probe.style.boxSizing = "border-box";
    probe.style.padding = "0";
    probe.style.border = "0";
    probe.style.whiteSpace = computed.whiteSpace;
    probe.style.overflowWrap = computed.overflowWrap;
    probe.style.wordBreak = computed.wordBreak;
    probe.style.fontFamily = computed.fontFamily;
    probe.style.fontSize = computed.fontSize;
    probe.style.fontWeight = computed.fontWeight;
    probe.style.fontStyle = computed.fontStyle;
    probe.style.letterSpacing = computed.letterSpacing;
    probe.style.lineHeight = computed.lineHeight;
    probe.style.textTransform = computed.textTransform;
    probe.style.textIndent = computed.textIndent;
    document.body.appendChild(probe);

    const fits = (value: string): boolean => {
      probe.textContent = value;
      return probe.scrollHeight <= maxHeight + 1;
    };

    try {
      if (fits(raw)) {
        setTitleDisplayValue(raw);
        setTitleDisplayTruncated(false);
        return;
      }

      let low = 0;
      let high = raw.length;
      let best = "\u2026";
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const base = raw.slice(0, mid).trimEnd();
        const candidate = `${base}\u2026`;
        if (fits(candidate)) {
          best = candidate;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
      setTitleDisplayValue(best);
      setTitleDisplayTruncated(true);
    } finally {
      probe.remove();
    }
  }, [title, titleEditing]);

  useLayoutEffect(() => {
    recomputeDisplayTitle();
  }, [recomputeDisplayTitle]);

  useEffect(() => {
    if (titleEditing) return;
    const element = titleDisplayRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      recomputeDisplayTitle();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [recomputeDisplayTitle, titleEditing]);

  return (
    <div className={`node-editor-surface ${className ?? ""}`}>
      {showTitle ? (
        titleEditing ? (
          <textarea
            ref={titleRef}
            data-native-undo="true"
            data-testid={titleTestId}
            className={titleClassName ?? "node-editor-surface-title"}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            data-gramm="false"
            value={title}
            autoFocus={titleAutoFocus}
            onChange={(event) => {
              const value = event.currentTarget.value;
              const caret = event.currentTarget.selectionStart ?? value.length;
              autosizeTitle(value);
              onTitleChange?.(value, caret, event.currentTarget);
            }}
            onBlur={(event) => onTitleBlur?.(event.currentTarget.value)}
            onKeyDown={(event) => onTitleKeyDown?.(event, event.currentTarget.value)}
            disabled={disabled}
            style={titleStyle}
          />
        ) : (
          <button
            ref={titleDisplayRef}
            type="button"
            data-testid={titleTestId}
            className={`${titleDisplayClassName ?? "node-editor-surface-title-display"}${titleDisplayTruncated ? " truncated" : ""}`}
            onClick={onTitleDisplayClick}
            style={titleDisplayStyle}
            disabled={disabled}
          >
            {titleDisplayValue}
          </button>
        )
      ) : null}
      <MarkdownBodyEditor
        ref={bodyEditorRef}
        className={bodyClassName ?? "node-editor-surface-body"}
        testId={bodyTestId}
        value={body}
        wikiLinkNodes={wikiLinkNodes}
        onNavigateWikiLink={onNavigateWikiLink}
        onChange={onBodyChange}
        onKeyDown={onBodyKeyDown}
        onBlur={onBodyBlur}
        disabled={disabled}
        style={bodyStyle}
      />
      {overlay}
      {footer}
    </div>
  );
}
