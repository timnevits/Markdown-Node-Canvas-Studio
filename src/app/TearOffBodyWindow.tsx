import { useEffect, useMemo, useRef, useState } from "react";
import { MarkdownBodyEditor } from "../components/MarkdownBodyEditor";
import { applyTagCommit, findTagQuery } from "../domain/tagInput";
import {
  appendBodyEditorDebugLog,
  emitTauriEvent,
  hasTauriRuntime,
  listenTauriEvent,
  takeBodyEditorBootstrap,
  type TearOffCommitTagPayload,
  type TearOffBodyUpdatePayload,
  type TearOffClosedPayload,
  type TearOffRequestPayload,
  type TearOffStatePayload
} from "../domain/tauriBridge";

const REQUEST_EVENT = "mnc://tearoff/request-state";
const STATE_EVENT = "mnc://tearoff/state";
const UPDATE_EVENT = "mnc://tearoff/update-body";
const COMMIT_TAG_EVENT = "mnc://tearoff/commit-tag";
const CLOSED_EVENT = "mnc://tearoff/closed";
const TEAROFF_BUS_CHANNEL = "mnc-tearoff-bus-v1";

type TearOffBusMessage =
  | { kind: "request-state"; nodeId: string; requesterLabel: string }
  | {
      kind: "state";
      nodeId: string;
      title: string;
      body: string;
      exists: boolean;
      textFont?: string;
      titleFont?: string;
      requesterLabel: string;
    }
  | { kind: "update-body"; nodeId: string; body: string }
  | { kind: "closed"; nodeId: string; requesterLabel: string };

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
  const closeEmittedRef = useRef(false);
  const receivedStateRef = useRef(false);
  const isHydratedRef = useRef(false);
  const lastSyncedBodyRef = useRef("");
  const lastSyncedTitleRef = useRef("");
  const existsRef = useRef(true);
  const textFontRef = useRef("inherit");
  const titleFontRef = useRef("inherit");
  const tearOffBusRef = useRef<BroadcastChannel | null>(null);

  existsRef.current = exists;
  textFontRef.current = textFont;
  titleFontRef.current = titleFont;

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
        if (
          payload.title === lastSyncedTitleRef.current &&
          payload.body === lastSyncedBodyRef.current &&
          payload.exists === existsRef.current &&
          nextTextFont === textFontRef.current &&
          nextTitleFont === titleFontRef.current
        ) {
          return;
        }
        lastSyncedTitleRef.current = payload.title;
        lastSyncedBodyRef.current = payload.body;
        setTextFont(nextTextFont);
        setTitleFont(nextTitleFont);
        setTitle(payload.title);
        setBody(payload.body);
        setExists(payload.exists);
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
        setTextFont(bootstrap.text_font ?? "inherit");
        setTitleFont(bootstrap.title_font ?? "inherit");
        setTitle(bootstrap.title);
        setBody(bootstrap.body);
        setExists(true);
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
      if (
        payload.title === lastSyncedTitleRef.current &&
        payload.body === lastSyncedBodyRef.current &&
        payload.exists === existsRef.current &&
        nextTextFont === textFontRef.current &&
        nextTitleFont === titleFontRef.current
      ) {
        return;
      }
      lastSyncedTitleRef.current = payload.title;
      lastSyncedBodyRef.current = payload.body;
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
  }, [mainLabel, nodeId, selfLabel]);

  if (!hasTauriRuntime()) {
    return <main className="tearoff-shell">Tear-off windows require Tauri runtime.</main>;
  }

  return (
    <main className="tearoff-shell" data-testid="tearoff-window-root">
      <header className="tearoff-header" style={{ fontFamily: titleFont }}>
        {title || "Node Text"}
      </header>
      {!exists ? (
        <div className="tearoff-missing">Node no longer exists.</div>
      ) : (
        <MarkdownBodyEditor
          className="tearoff-body"
          value={body}
          onChange={(next) => {
            setBody(next);
            if (!isHydratedRef.current) return;
            lastSyncedBodyRef.current = next;
            if (!selfLabel) return;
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
          onKeyDown={(event, currentText, cursor) => {
            if (event.key === "Enter" || event.key === "Tab" || event.key === " " || /[.,;:!?]/.test(event.key)) {
              const query = findTagQuery(currentText, cursor);
              if (query && query.query.trim().length > 0) {
                const next = applyTagCommit(currentText, query, { preserveTrailingSpace: event.key === " " });
                event.preventDefault();
                setBody(next);
                lastSyncedBodyRef.current = next;
                void emitTauriEvent<TearOffCommitTagPayload>(COMMIT_TAG_EVENT, {
                  nodeId,
                  body: currentText,
                  cursor,
                  triggerKey: event.key
                });
                return;
              }
            }
            if (event.key === "Escape") {
              event.preventDefault();
              window.close();
            }
          }}
          style={{ fontFamily: textFont }}
        />
      )}
    </main>
  );
}
