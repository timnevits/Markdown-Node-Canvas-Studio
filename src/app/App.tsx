import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { CanvasView } from "../canvas/CanvasView";
import { InspectorPanel, type InspectorTab } from "../components/InspectorPanel";
import {
  GRAPH_CLIPBOARD_MIME,
  buildGraphClipboardPayload,
  getStashedGraphClipboardPayload,
  graphClipboardToMarkdown,
  parseGraphClipboardPayload,
  stashGraphClipboardPayload
} from "../domain/graphClipboard";
import { hasBackendInvoke, subscribeNativeMenu } from "../domain/tauriBridge";
import { TearOffBodyWindow } from "./TearOffBodyWindow";
import { useAppStore } from "../state/store";

const DEFAULT_INSPECTOR_WIDTH = 360;

function isTextEditingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return (
    Boolean(element.closest("[data-native-undo='true']")) ||
    element.tagName === "INPUT" ||
    element.tagName === "TEXTAREA" ||
    element.isContentEditable === true
  );
}

function isToggleInspectorShortcut(event: KeyboardEvent): boolean {
  const isIKey = event.code === "KeyI" || event.key.toLowerCase() === "i";
  if (!isIKey) return false;
  const mac = navigator.platform.toLowerCase().includes("mac");
  if (mac) {
    return event.metaKey && event.altKey && !event.ctrlKey;
  }
  return event.ctrlKey && event.shiftKey && !event.metaKey;
}

function isUndoShortcut(event: KeyboardEvent): boolean {
  const isZKey = event.code === "KeyZ" || event.key.toLowerCase() === "z";
  return isZKey && !event.shiftKey && (event.metaKey || event.ctrlKey);
}

function isCopyShortcut(event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  return key === "c" && (event.metaKey || event.ctrlKey) && !event.shiftKey;
}

function isCutShortcut(event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  return key === "x" && (event.metaKey || event.ctrlKey) && !event.shiftKey;
}

function isPasteShortcut(event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  return key === "v" && (event.metaKey || event.ctrlKey) && !event.shiftKey;
}

function isRedoShortcut(event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  const isShiftedZ = (event.code === "KeyZ" || key === "z") && event.shiftKey && (event.metaKey || event.ctrlKey);
  const isCtrlY = key === "y" && event.ctrlKey && !event.metaKey;
  return isShiftedZ || isCtrlY;
}

function isNavigateBackShortcut(event: KeyboardEvent): boolean {
  const key = event.key;
  const bracket = (event.code === "BracketLeft" || key === "[") && (event.metaKey || event.ctrlKey) && !event.shiftKey;
  const arrow = key === "ArrowLeft" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey;
  return bracket || arrow;
}

function isNavigateForwardShortcut(event: KeyboardEvent): boolean {
  const key = event.key;
  const bracket = (event.code === "BracketRight" || key === "]") && (event.metaKey || event.ctrlKey) && !event.shiftKey;
  const arrow = key === "ArrowRight" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey;
  return bracket || arrow;
}

export function App() {
  const isTearOffWindow = new URLSearchParams(window.location.search).get("tearoff") === "body";
  if (isTearOffWindow) return <TearOffBodyWindow />;
  return <MainApp />;
}

function MainApp() {
  const loadFromText = useAppStore((state) => state.loadFromText);
  const openFromBackend = useAppStore((state) => state.openFromBackend);
  const saveToBackend = useAppStore((state) => state.saveToBackend);
  const saveAsToBackend = useAppStore((state) => state.saveAsToBackend);
  const undo = useAppStore((state) => state.undo);
  const redo = useAppStore((state) => state.redo);
  const navigateBack = useAppStore((state) => state.navigateBack);
  const navigateForward = useAppStore((state) => state.navigateForward);
  const pasteGraphClipboardPayload = useAppStore((state) => state.pasteGraphClipboardPayload);
  const deleteSelectedNodes = useAppStore((state) => state.deleteSelectedNodes);
  const doc = useAppStore((state) => state.doc);
  const currentFilePath = useAppStore((state) => state.currentFilePath);
  const isReadOnly = useAppStore((state) => state.isReadOnly);
  const documentBackground = useAppStore((state) => state.documentBackground);
  const [activeTab, setActiveTab] = useState<InspectorTab>("node");
  const [nodeInspectorWidth, setNodeInspectorWidth] = useState<number>(DEFAULT_INSPECTOR_WIDTH);
  const [requestedTag, setRequestedTag] = useState<string | null>(null);
  const [focusNodeBodyToken, setFocusNodeBodyToken] = useState(0);
  const [inspectorVisible, setInspectorVisible] = useState(true);
  const [startupPromptVisible, setStartupPromptVisible] = useState(false);
  const [startupAction, setStartupAction] = useState<"open" | "create" | null>(null);
  const [startupError, setStartupError] = useState<string | null>(null);
  const tauriAvailable = hasBackendInvoke();
  const showWebMenuBar = !tauriAvailable;
  const autosaveTimerRef = useRef<number | null>(null);
  const autosaveMaxTimerRef = useRef<number | null>(null);
  const autosaveInFlightRef = useRef(false);
  const autosavePendingRef = useRef(false);
  const inspectorWidth = useMemo(
    () => (activeTab === "node" ? nodeInspectorWidth : DEFAULT_INSPECTOR_WIDTH),
    [activeTab, nodeInspectorWidth]
  );

  useEffect(() => {
    if (tauriAvailable) {
      setStartupPromptVisible(true);
      return;
    }
    const saved = localStorage.getItem("mnc:lastSaved");
    if (saved) {
      void loadFromText(saved);
    }
  }, [loadFromText, tauriAvailable]);

  useEffect(() => {
    if (!tauriAvailable) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;

    void subscribeNativeMenu({
      onOpen: () => {
        void openFromBackend();
      },
      onSave: () => {
        if (isReadOnly) return;
        void saveToBackend();
      },
      onSaveAs: () => {
        if (isReadOnly) return;
        void saveAsToBackend();
      },
      onToggleInspector: () => {
        setInspectorVisible((value) => !value);
      }
    }).then((cleanup) => {
      if (disposed) {
        cleanup?.();
        return;
      }
      unlisten = cleanup;
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [isReadOnly, openFromBackend, saveAsToBackend, saveToBackend, tauriAvailable]);

  useEffect(() => {
    if (!tauriAvailable || startupPromptVisible || isReadOnly || !currentFilePath) return;

    const clearDebounce = (): void => {
      if (autosaveTimerRef.current != null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };

    const clearMax = (): void => {
      if (autosaveMaxTimerRef.current != null) {
        window.clearTimeout(autosaveMaxTimerRef.current);
        autosaveMaxTimerRef.current = null;
      }
    };

    const flush = async (): Promise<void> => {
      if (autosaveInFlightRef.current) {
        autosavePendingRef.current = true;
        return;
      }
      autosaveInFlightRef.current = true;
      autosavePendingRef.current = false;
      clearDebounce();
      clearMax();
      try {
        await saveToBackend();
      } finally {
        autosaveInFlightRef.current = false;
        if (autosavePendingRef.current) {
          autosavePendingRef.current = false;
          void flush();
        }
      }
    };

    autosavePendingRef.current = true;
    clearDebounce();
    autosaveTimerRef.current = window.setTimeout(() => {
      void flush();
    }, 500);
    if (autosaveMaxTimerRef.current == null) {
      autosaveMaxTimerRef.current = window.setTimeout(() => {
        void flush();
      }, 3500);
    }
    return () => {
      clearDebounce();
    };
  }, [currentFilePath, doc, isReadOnly, saveToBackend, startupPromptVisible, tauriAvailable]);

  useEffect(
    () => () => {
      if (autosaveTimerRef.current != null) {
        window.clearTimeout(autosaveTimerRef.current);
      }
      if (autosaveMaxTimerRef.current != null) {
        window.clearTimeout(autosaveMaxTimerRef.current);
      }
    },
    []
  );

  useEffect(() => {
    const copySelectedSubgraph = (): boolean => {
      const state = useAppStore.getState();
      const payload = buildGraphClipboardPayload(state.doc, state.selectedIds);
      if (!payload) return false;
      stashGraphClipboardPayload(payload);
      void navigator.clipboard?.writeText(graphClipboardToMarkdown(payload)).catch(() => {
        // The clipboard event path still handles real system clipboard writes where supported.
      });
      return true;
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (isTextEditingTarget(event.target)) return;
      if (isCopyShortcut(event)) {
        if (!copySelectedSubgraph()) return;
        event.preventDefault();
        return;
      }
      if (isCutShortcut(event)) {
        if (!copySelectedSubgraph()) return;
        event.preventDefault();
        deleteSelectedNodes();
        return;
      }
      if (isPasteShortcut(event)) {
        const payload = getStashedGraphClipboardPayload();
        if (!payload) return;
        event.preventDefault();
        pasteGraphClipboardPayload(payload);
        return;
      }
      if (isToggleInspectorShortcut(event)) {
        event.preventDefault();
        setInspectorVisible((value) => !value);
        return;
      }
      if (isUndoShortcut(event)) {
        event.preventDefault();
        undo();
        return;
      }
      if (isRedoShortcut(event)) {
        event.preventDefault();
        redo();
        return;
      }
      if (isNavigateBackShortcut(event)) {
        event.preventDefault();
        navigateBack();
        return;
      }
      if (isNavigateForwardShortcut(event)) {
        event.preventDefault();
        navigateForward();
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [deleteSelectedNodes, navigateBack, navigateForward, pasteGraphClipboardPayload, redo, undo]);

  useEffect(() => {
    const copySelectedSubgraph = (clipboardData: DataTransfer | null): boolean => {
      const state = useAppStore.getState();
      const payload = buildGraphClipboardPayload(state.doc, state.selectedIds);
      if (!payload) return false;
      stashGraphClipboardPayload(payload);
      const markdown = graphClipboardToMarkdown(payload);
      if (clipboardData) {
        clipboardData.setData(GRAPH_CLIPBOARD_MIME, JSON.stringify(payload));
        clipboardData.setData("text/plain", markdown);
      } else {
        void navigator.clipboard?.writeText(markdown);
      }
      return true;
    };

    const onCopy = (event: ClipboardEvent): void => {
      if (isTextEditingTarget(event.target)) return;
      if (!copySelectedSubgraph(event.clipboardData)) return;
      event.preventDefault();
    };

    const onCut = (event: ClipboardEvent): void => {
      if (isTextEditingTarget(event.target)) return;
      if (!copySelectedSubgraph(event.clipboardData)) return;
      event.preventDefault();
      deleteSelectedNodes();
    };

    const onPaste = (event: ClipboardEvent): void => {
      if (isTextEditingTarget(event.target)) return;
      const rawPayload = event.clipboardData?.getData(GRAPH_CLIPBOARD_MIME) ?? null;
      const payload = parseGraphClipboardPayload(rawPayload) ?? getStashedGraphClipboardPayload();
      if (!payload) return;
      event.preventDefault();
      pasteGraphClipboardPayload(payload);
    };

    window.addEventListener("copy", onCopy, { capture: true });
    window.addEventListener("cut", onCut, { capture: true });
    window.addEventListener("paste", onPaste, { capture: true });
    return () => {
      window.removeEventListener("copy", onCopy, { capture: true });
      window.removeEventListener("cut", onCut, { capture: true });
      window.removeEventListener("paste", onPaste, { capture: true });
    };
  }, [deleteSelectedNodes, pasteGraphClipboardPayload]);

  const requestNodeBodyFocus = (): void => {
    setInspectorVisible(true);
    setActiveTab("node");
    setFocusNodeBodyToken((value) => value + 1);
  };

  const handleStartupOpen = async (): Promise<void> => {
    setStartupAction("open");
    setStartupError(null);
    try {
      const opened = await openFromBackend();
      if (!opened) return;
      setStartupPromptVisible(false);
    } catch (error) {
      setStartupError(error instanceof Error ? error.message : String(error));
    } finally {
      setStartupAction(null);
    }
  };

  const handleStartupCreate = async (): Promise<void> => {
    setStartupAction("create");
    setStartupError(null);
    try {
      const created = await saveAsToBackend();
      if (!created) {
        setStartupError("No file was created. Choose a save location to continue.");
        return;
      }
      setStartupPromptVisible(false);
    } catch (error) {
      setStartupError(error instanceof Error ? error.message : String(error));
    } finally {
      setStartupAction(null);
    }
  };

  return (
    <main
      className={`app-shell${showWebMenuBar ? " with-web-menu" : ""}`}
      style={
        {
          "--doc-bg": documentBackground
        } as CSSProperties
      }
    >
      {showWebMenuBar ? (
        <header className="app-menubar" data-testid="web-menu-bar">
          <details className="app-menu">
            <summary>File</summary>
            <div className="app-menu-list">
              <button type="button" data-testid="menu-open-file" disabled={!tauriAvailable} onClick={() => void openFromBackend()}>
                Open...
              </button>
              <button
                type="button"
                data-testid="menu-save-file"
                disabled={!tauriAvailable || isReadOnly}
                onClick={() => void saveToBackend()}
              >
                Save
              </button>
              <button
                type="button"
                data-testid="menu-save-as-file"
                disabled={!tauriAvailable || isReadOnly}
                onClick={() => void saveAsToBackend()}
              >
                Save As...
              </button>
            </div>
          </details>
          <details className="app-menu">
            <summary>View</summary>
            <div className="app-menu-list">
              <button type="button" data-testid="menu-toggle-inspector" onClick={() => setInspectorVisible((value) => !value)}>
                {inspectorVisible ? "Hide Inspector" : "Show Inspector"}
              </button>
            </div>
          </details>
        </header>
      ) : null}
      <div className="app-content" style={{ gridTemplateColumns: inspectorVisible ? `minmax(0, 1fr) ${inspectorWidth}px` : "minmax(0, 1fr)" }}>
        <CanvasView
          onTagChipDoubleClick={(tag) => {
            setInspectorVisible(true);
            setActiveTab("tags");
            setRequestedTag(tag);
          }}
        />
        {inspectorVisible ? (
          <InspectorPanel
            activeTab={activeTab}
            onTabChange={setActiveTab}
            width={inspectorWidth}
            onWidthChange={setNodeInspectorWidth}
            requestedTag={requestedTag}
            onRequestedTagHandled={() => setRequestedTag(null)}
            onRequestBodyFocus={requestNodeBodyFocus}
            focusBodyRequestToken={focusNodeBodyToken}
          />
        ) : null}
      </div>
      {tauriAvailable && startupPromptVisible ? (
        <div className="startup-overlay" data-testid="startup-file-prompt">
          <div className="startup-card">
            <h2>Open Or Create File</h2>
            <p>Select an existing `.mncanvas` file or choose where to create a new one.</p>
            <div className="startup-actions">
              <button
                type="button"
                data-testid="startup-open-file"
                className={startupAction === "open" ? "is-busy" : ""}
                disabled={startupAction !== null}
                onClick={() => void handleStartupOpen()}
              >
                {startupAction === "open" ? "Opening..." : "Open Existing..."}
              </button>
              <button
                type="button"
                data-testid="startup-new-file"
                className={startupAction === "create" ? "is-busy" : ""}
                disabled={startupAction !== null}
                onClick={() => void handleStartupCreate()}
              >
                {startupAction === "create" ? "Creating..." : "Create New..."}
              </button>
            </div>
            {startupError ? (
              <p className="startup-error" data-testid="startup-file-error">
                {startupError}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </main>
  );
}
