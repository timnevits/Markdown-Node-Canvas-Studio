import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { HighlightStyle, defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { markdown } from "@codemirror/lang-markdown";
import { Compartment, EditorState, Extension, Prec, RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, ViewUpdate, keymap, type DecorationSet } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, type CSSProperties } from "react";
import { textareaCaretClientRect, type CaretClientRect } from "../domain/caret";
import { buildTitleToNodeIds, extractWikiLinkTokens } from "../domain/wikiLinks";

const useCodeMirrorBodyEditor = (() => {
  const raw = import.meta.env.VITE_MNC_USE_CM_BODY;
  if (raw == null || raw === "") return true;
  return raw !== "0" && raw.toLowerCase() !== "false";
})();

const markdownHighlightStyle = HighlightStyle.define([
  { tag: t.heading, fontWeight: "760", color: "#0b3b8c" },
  { tag: t.heading1, fontSize: "1.12em", fontWeight: "800", color: "#0b3b8c" },
  { tag: t.heading2, fontSize: "1.08em", fontWeight: "760", color: "#0f4c81" },
  { tag: t.heading3, fontWeight: "720", color: "#164e63" },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: "700", color: "#1f2937" },
  { tag: [t.strong], fontWeight: "700", color: "#0f172a" },
  { tag: [t.emphasis], fontStyle: "italic", color: "#1f2937" },
  { tag: [t.link, t.url], color: "#1d4ed8", textDecoration: "underline" },
  { tag: [t.monospace, t.string, t.literal], color: "#7c2d12" },
  { tag: [t.quote], color: "#475569", fontStyle: "italic" },
  { tag: [t.list], color: "#0f4c81" },
  { tag: [t.meta], color: "#6b7280" },
  { tag: [t.processingInstruction, t.special(t.string)], color: "#4b5563" }
]);

const markdownMarkerDecoration = Decoration.mark({ class: "cm-md-marker" });
const markdownHeadingDecoration = Decoration.mark({ class: "cm-md-heading-line" });
const markdownHeadingMarkerDecoration = Decoration.mark({ class: "cm-md-heading-marker" });
const markdownListMarkerDecoration = Decoration.mark({ class: "cm-md-list-marker" });
const markdownRuleDecoration = Decoration.mark({ class: "cm-md-rule-line" });
const markdownQuoteMarkerDecoration = Decoration.mark({ class: "cm-md-quote-marker" });
const markdownQuoteLineDecoration = Decoration.mark({ class: "cm-md-quote-line" });

const markdownDecorationPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildMarkdownDecorations(view);
    }
    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildMarkdownDecorations(update.view);
      }
    }
  },
  {
    decorations: (value) => value.decorations
  }
);

export interface MarkdownBodyKeyEvent {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  preventDefault: () => void;
  readonly defaultPrevented: boolean;
}

export interface MarkdownBodyEditorHandle {
  focus: () => void;
  focusEnd: () => void;
  getCursorClientRect: (cursor?: number) => CaretClientRect | null;
  setCursor: (cursor: number) => void;
}

interface MarkdownBodyEditorProps {
  value: string;
  className?: string;
  testId?: string;
  style?: CSSProperties;
  disabled?: boolean;
  wikiLinkNodes?: Array<{ id: string; title: string }>;
  onNavigateWikiLink?: (targetId: string, label: string) => void;
  onChange: (value: string, cursor: number) => void;
  onKeyDown?: (event: MarkdownBodyKeyEvent, value: string, cursor: number) => void;
  onBlur?: (value: string, cursor: number) => void;
}

export const MarkdownBodyEditor = forwardRef<MarkdownBodyEditorHandle, MarkdownBodyEditorProps>(function MarkdownBodyEditor(
  { value, className, testId, style, disabled = false, wikiLinkNodes = [], onNavigateWikiLink, onChange, onKeyDown, onBlur },
  ref
) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const valueRef = useRef(value);
  const disabledRef = useRef(disabled);
  const onChangeRef = useRef(onChange);
  const onBlurRef = useRef(onBlur);
  const onKeyDownRef = useRef(onKeyDown);
  const wikiLinkNodesRef = useRef(wikiLinkNodes);
  const onNavigateWikiLinkRef = useRef(onNavigateWikiLink);

  const editableCompartment = useMemo(() => new Compartment(), []);
  const keyHandlerCompartment = useMemo(() => new Compartment(), []);
  const wikiLinkCompartment = useMemo(() => new Compartment(), []);

  valueRef.current = value;
  disabledRef.current = disabled;
  onChangeRef.current = onChange;
  onBlurRef.current = onBlur;
  onKeyDownRef.current = onKeyDown;
  wikiLinkNodesRef.current = wikiLinkNodes;
  onNavigateWikiLinkRef.current = onNavigateWikiLink;

  useImperativeHandle(ref, () => ({
    focus: () => {
      if (!useCodeMirrorBodyEditor) {
        textareaRef.current?.focus();
        return;
      }
      viewRef.current?.focus();
    },
    focusEnd: () => {
      if (!useCodeMirrorBodyEditor) {
        const textarea = textareaRef.current;
        if (!textarea) return;
        textarea.focus();
        const end = textarea.value.length;
        textarea.setSelectionRange(end, end);
        return;
      }
      const view = viewRef.current;
      if (!view) return;
      const end = view.state.doc.length;
      view.dispatch({ selection: { anchor: end, head: end }, scrollIntoView: true });
      view.focus();
    },
    getCursorClientRect: (cursor?: number) => {
      if (!useCodeMirrorBodyEditor) {
        const textarea = textareaRef.current;
        if (!textarea) return null;
        const pos = Math.max(0, Math.min(cursor ?? textarea.selectionStart ?? textarea.value.length, textarea.value.length));
        return textareaCaretClientRect(textarea, pos);
      }
      const view = viewRef.current;
      if (!view) return null;
      const head = Math.max(0, Math.min(cursor ?? view.state.selection.main.head, view.state.doc.length));
      const rect = view.coordsAtPos(head);
      if (!rect) return null;
      return {
        left: rect.left,
        top: rect.top,
        height: Math.max(16, rect.bottom - rect.top)
      };
    },
    setCursor: (cursor: number) => {
      if (!useCodeMirrorBodyEditor) {
        const textarea = textareaRef.current;
        if (!textarea) return;
        const pos = Math.max(0, Math.min(cursor, textarea.value.length));
        textarea.focus();
        textarea.setSelectionRange(pos, pos);
        return;
      }
      const view = viewRef.current;
      if (!view) return;
      const pos = Math.max(0, Math.min(cursor, view.state.doc.length));
      view.dispatch({ selection: { anchor: pos, head: pos }, scrollIntoView: true });
      view.focus();
    }
  }));

  useEffect(() => {
    if (!useCodeMirrorBodyEditor) return;
    const view = viewRef.current;
    if (!view) return;
    if (view.state.doc.toString() === value) return;
    const head = view.state.selection.main.head;
    const nextHead = Math.min(head, value.length);
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      selection: { anchor: nextHead, head: nextHead }
    });
  }, [value]);

  useEffect(() => {
    if (!useCodeMirrorBodyEditor) return;
    const view = viewRef.current;
    if (!view) return;
    void view.dispatch({
      effects: [
        editableCompartment.reconfigure(EditorView.editable.of(!disabled)),
        keyHandlerCompartment.reconfigure(Prec.high(createKeyHandlerExtension()))
      ]
    });
  }, [disabled, editableCompartment, keyHandlerCompartment]);

  useEffect(() => {
    if (!useCodeMirrorBodyEditor) return;
    const host = hostRef.current;
    if (!host) return;

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: valueRef.current,
        extensions: [
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({
            autocapitalize: "off",
            autocorrect: "off",
            autocomplete: "off",
            spellcheck: "false",
            "data-gramm": "false"
          }),
          history(),
          markdown(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          syntaxHighlighting(markdownHighlightStyle),
          markdownDecorationPlugin,
          wikiLinkCompartment.of(createWikiLinkExtension()),
          editableCompartment.of(EditorView.editable.of(!disabledRef.current)),
          keyHandlerCompartment.of(Prec.high(createKeyHandlerExtension())),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.updateListener.of((update: ViewUpdate) => {
            if (!update.docChanged) return;
            const nextValue = update.state.doc.toString();
            valueRef.current = nextValue;
            onChangeRef.current(nextValue, update.state.selection.main.head);
          })
        ]
      })
    });

    viewRef.current = view;
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, [editableCompartment, keyHandlerCompartment, wikiLinkCompartment]);

  useEffect(() => {
    if (!useCodeMirrorBodyEditor) return;
    const view = viewRef.current;
    if (!view) return;
    void view.dispatch({
      effects: [wikiLinkCompartment.reconfigure(createWikiLinkExtension())]
    });
  }, [wikiLinkCompartment, wikiLinkNodes, onNavigateWikiLink]);

  useEffect(() => {
    if (!useCodeMirrorBodyEditor) return;
    const content = viewRef.current?.contentDOM;
    if (!content) return;
    content.setAttribute("autocapitalize", "off");
    content.setAttribute("autocorrect", "off");
    content.setAttribute("autocomplete", "off");
    content.setAttribute("spellcheck", "false");
    content.setAttribute("data-gramm", "false");
    content.setAttribute("data-native-undo", "true");
    if (testId) {
      content.setAttribute("data-testid", testId);
    } else {
      content.removeAttribute("data-testid");
    }
  }, [testId]);

  if (!useCodeMirrorBodyEditor) {
    return (
      <textarea
        ref={textareaRef}
        data-native-undo="true"
        data-testid={testId}
        className={className}
        style={style}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-gramm="false"
        value={value}
        disabled={disabled}
        onChange={(event) => {
          const nextValue = event.target.value;
          onChange(nextValue, event.currentTarget.selectionStart ?? nextValue.length);
        }}
        onKeyDown={(event) => {
          let prevented = false;
          const normalized: MarkdownBodyKeyEvent = {
            key: event.key,
            shiftKey: event.shiftKey,
            altKey: event.altKey,
            metaKey: event.metaKey,
            ctrlKey: event.ctrlKey,
            preventDefault: () => {
              prevented = true;
              event.preventDefault();
            },
            get defaultPrevented() {
              return prevented;
            }
          };
          onKeyDown?.(normalized, event.currentTarget.value, event.currentTarget.selectionStart ?? event.currentTarget.value.length);
        }}
        onBlur={(event) => {
          onBlur?.(event.currentTarget.value, event.currentTarget.selectionStart ?? event.currentTarget.value.length);
        }}
        onWheel={(event) => {
          event.stopPropagation();
        }}
      />
    );
  }

  return (
    <div
      className={className}
      style={style}
      ref={hostRef}
      onWheelCapture={(event) => {
        event.stopPropagation();
      }}
    />
  );

  function createKeyHandlerExtension(): Extension {
    return EditorView.domEventHandlers({
      keydown: (nativeEvent) => {
        if (!onKeyDownRef.current) return false;
        let prevented = false;
        const normalized: MarkdownBodyKeyEvent = {
          key: nativeEvent.key,
          shiftKey: nativeEvent.shiftKey,
          altKey: nativeEvent.altKey,
          metaKey: nativeEvent.metaKey,
          ctrlKey: nativeEvent.ctrlKey,
          preventDefault: () => {
            prevented = true;
            nativeEvent.preventDefault();
          },
          get defaultPrevented() {
            return prevented;
          }
        };
        const currentValue = valueRef.current;
        const cursor = viewRef.current?.state.selection.main.head ?? currentValue.length;
        onKeyDownRef.current(normalized, currentValue, cursor);
        return normalized.defaultPrevented;
      },
      blur: () => {
        if (!onBlurRef.current) return false;
        const view = viewRef.current;
        if (!view) return false;
        onBlurRef.current(view.state.doc.toString(), view.state.selection.main.head);
        return false;
      }
    });
  }

function createWikiLinkExtension(): Extension {
    const titleToIds = buildTitleToNodeIds(wikiLinkNodesRef.current);
    const updateFollowCursor = (view: EditorView, event?: MouseEvent | KeyboardEvent): void => {
      const dom = view.dom;
      if (!event) {
        dom.classList.remove("cm-wiki-link-follow-cursor");
        return;
      }
      if (!(event.metaKey || event.ctrlKey)) {
        dom.classList.remove("cm-wiki-link-follow-cursor");
        return;
      }
      if (!("clientX" in event)) return;
      const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (position == null) {
        dom.classList.remove("cm-wiki-link-follow-cursor");
        return;
      }
      const token = extractWikiLinkTokens(view.state.doc.toString(), titleToIds).find(
        (entry) => position >= entry.start && position <= entry.end
      );
      dom.classList.toggle("cm-wiki-link-follow-cursor", Boolean(token?.targetId));
    };
    const decorationPlugin = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = buildWikiLinkDecorations(view, titleToIds);
        }
        update(update: ViewUpdate): void {
          if (update.docChanged || update.viewportChanged) {
            this.decorations = buildWikiLinkDecorations(update.view, titleToIds);
          }
          if (update.focusChanged && !update.view.hasFocus) {
            update.view.dom.classList.remove("cm-wiki-link-follow-cursor");
          }
        }
      },
      {
        decorations: (value) => value.decorations
      }
    );

    return [
      decorationPlugin,
      EditorView.domEventHandlers({
        click: (event, view) => {
          if (!(event.metaKey || event.ctrlKey)) return false;
          const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (position == null) return false;
          const token = extractWikiLinkTokens(view.state.doc.toString(), titleToIds).find(
            (entry) => position >= entry.start && position <= entry.end
          );
          if (!token?.targetId) return false;
          event.preventDefault();
          onNavigateWikiLinkRef.current?.(token.targetId, token.displayText);
          return true;
        },
        mousemove: (event, view) => {
          updateFollowCursor(view, event);
          return false;
        },
        mouseleave: (_event, view) => {
          view.dom.classList.remove("cm-wiki-link-follow-cursor");
          return false;
        },
        keydown: (event, view) => {
          if (event.key === "Meta" || event.key === "Control") {
            updateFollowCursor(view, event);
          }
          return false;
        },
        keyup: (_event, view) => {
          view.dom.classList.remove("cm-wiki-link-follow-cursor");
          return false;
        }
      })
    ];
  }
});

function buildMarkdownDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const text = view.state.doc.toString();
  const lines = text.split("\n");
  let offset = 0;

  for (const line of lines) {
    const lineStart = offset;
    const lineEnd = lineStart + line.length;

    const headingMatch = line.match(/^\s{0,3}(#{1,6})(?=\s|$)/);
    if (headingMatch) {
      const markerStart = lineStart + (headingMatch.index ?? 0);
      builder.add(markerStart, markerStart + headingMatch[1].length, markdownHeadingMarkerDecoration);
      builder.add(lineStart, lineEnd, markdownHeadingDecoration);
      builder.add(lineStart, lineStart, Decoration.line({ class: `cm-md-heading-depth-${headingMatch[1].length}` }));
    }

    const listMatch = line.match(/^\s{0,3}(?:[-+*]|\d+\.)\s/);
    if (listMatch) {
      const markerToken = listMatch[0].match(/[-+*]|\d+\./)?.[0] ?? null;
      if (markerToken) {
        const markerStart = lineStart + (listMatch.index ?? 0) + listMatch[0].indexOf(markerToken);
        builder.add(markerStart, markerStart + markerToken.length, markdownListMarkerDecoration);
      }
    }

    if (/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      builder.add(lineStart, lineEnd, markdownRuleDecoration);
    }

    const quoteMatch = line.match(/^\s{0,3}>\s?/);
    if (quoteMatch) {
      const quoteStart = lineStart + (quoteMatch.index ?? 0);
      builder.add(quoteStart, quoteStart + quoteMatch[0].length, markdownQuoteMarkerDecoration);
      builder.add(lineStart, lineEnd, markdownQuoteLineDecoration);
    }

    const markerRegex = /(\*\*|__|~~|`{1,3}|\*|_)/g;
    let markerMatch: RegExpExecArray | null;
    while ((markerMatch = markerRegex.exec(line)) !== null) {
      const start = lineStart + markerMatch.index;
      const end = start + markerMatch[0].length;
      builder.add(start, end, markdownMarkerDecoration);
    }

    offset = lineEnd + 1;
  }

  return builder.finish();
}

function buildWikiLinkDecorations(view: EditorView, titleToIds: Map<string, string[]>): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const token of extractWikiLinkTokens(view.state.doc.toString(), titleToIds)) {
    builder.add(
      token.start,
      token.end,
      Decoration.mark({
        class: token.targetId ? "cm-wiki-link cm-wiki-link-resolved" : "cm-wiki-link cm-wiki-link-unresolved"
      })
    );
  }
  return builder.finish();
}
