import type { MncDocument, MncEdge, MncLegacyRule, MncNode, MncStyle } from "./types";

interface RustVersion {
  major: number;
  minor: number;
}

interface RustHeader {
  title: string;
  version: RustVersion;
}

interface RustNode {
  id: string;
  title: string;
  props: Array<[string, string | null]>;
  body: string;
}

interface RustEdgeKey {
  source: string;
  target: string;
  directed: boolean;
  id: string | null;
}

interface RustEdge {
  key: RustEdgeKey;
  props: Record<string, string>;
}

interface RustDocument {
  header: RustHeader;
  styles: Array<{
    name: string;
    props: Array<[string, string]>;
  }>;
  rules: Array<{
    tag: string;
    style: string;
  }>;
  settings?: RustDocumentSettings;
  nodes: RustNode[];
}

interface RustDocumentSettings {
  hide_tag_preview?: boolean;
  hide_text_preview?: boolean;
  hide_resize_corner?: boolean;
  style_tag_previews?: boolean;
  show_multiple_emoji?: boolean;
  show_line_breaks_in_text_preview?: boolean;
  always_show_body_links?: boolean;
}

interface RustGraph {
  edges: RustEdge[];
}

interface RustParseResponse {
  canonical: string;
  document: RustDocument;
  graph: RustGraph;
}

export interface BackendFilePayload {
  path: string;
  content: string;
}

interface MenuHandlers {
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onToggleInspector: () => void;
}

export interface TearOffStatePayload {
  nodeId: string;
  title: string;
  body: string;
  exists: boolean;
  nodeBg?: string;
  textFont?: string;
  titleFont?: string;
  tags?: string[];
  allTags?: string[];
  styles?: MncStyle[];
  rules?: MncLegacyRule[];
  allNodes?: Array<{ id: string; title: string }>;
  styleTagPreviews?: boolean;
  showMultipleEmoji?: boolean;
  alwaysShowBodyLinks?: boolean;
  requesterLabel?: string;
}

export interface TearOffRequestPayload {
  nodeId: string;
  requesterLabel: string;
}

export interface TearOffBodyUpdatePayload {
  nodeId: string;
  body: string;
}

export interface TearOffEditSessionPayload {
  nodeId: string;
  field: "title" | "body";
  requesterLabel: string;
}

export interface TearOffTagsUpdatePayload {
  nodeId: string;
  tags: string[];
}

export interface TearOffTitleUpdatePayload {
  nodeId: string;
  title: string;
}

export interface TearOffCommitTagPayload {
  nodeId: string;
  body: string;
  cursor: number;
  triggerKey: string;
}

export interface TearOffClosedPayload {
  nodeId: string;
  requesterLabel: string;
}

interface RustProjectionNode {
  id: string;
  title: string;
  body: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tags: string[];
}

interface RustProjectionEdge {
  source: string;
  target: string;
  directed: boolean;
  edge_type: string | null;
}

interface RustProjectionDocument {
  title: string;
  version_major: number;
  version_minor: number;
  settings?: {
    hide_tag_preview?: boolean;
    hide_text_preview?: boolean;
    hide_resize_corner?: boolean;
    style_tag_previews?: boolean;
    show_multiple_emoji?: boolean;
    show_line_breaks_in_text_preview?: boolean;
    always_show_body_links?: boolean;
  };
  styles: Array<{ name: string; props: Array<[string, string]> }>;
  rules: Array<{ tag: string; style: string }>;
  nodes: RustProjectionNode[];
  edges: RustProjectionEdge[];
}

export interface BodyEditorBootstrapPayload {
  node_id: string;
  title: string;
  body: string;
  node_bg?: string;
  text_font?: string;
  title_font?: string;
  tags?: string[];
  all_tags?: string[];
  all_nodes?: Array<{ id: string; title: string }>;
  styles?: MncStyle[];
  rules?: MncLegacyRule[];
  style_tag_previews?: boolean;
  show_multiple_emoji?: boolean;
}

export async function parseWithBackend(text: string): Promise<MncDocument> {
  const rust = await invokeRustParse(text);
  return mapRustToDoc(rust);
}

export async function canonicalizeWithBackend(doc: MncDocument): Promise<string> {
  const invoke = requireInvoke();
  const payload: RustProjectionDocument = {
    title: doc.title,
    version_major: doc.versionMajor,
    version_minor: doc.versionMinor,
    settings: {
      hide_tag_preview: Boolean(doc.documentState?.hideTagPreview),
      hide_text_preview: Boolean(doc.documentState?.hideTextPreview),
      hide_resize_corner: Boolean(doc.documentState?.hideResizeCorner),
      style_tag_previews: Boolean(doc.documentState?.styleTagPreviews),
      show_multiple_emoji: Boolean(doc.documentState?.showMultipleEmoji),
      show_line_breaks_in_text_preview: Boolean(doc.documentState?.showLineBreaksInTextPreview),
      always_show_body_links: Boolean(doc.documentState?.alwaysShowBodyLinks)
    },
    styles: (doc.styles ?? []).map((style) => ({
      name: style.name,
      props: Object.entries(style.props)
    })),
    rules: (doc.rules ?? []).map((rule) => ({
      tag: rule.tag,
      style: rule.style
    })),
    nodes: doc.nodes.map((node) => ({
      id: node.id,
      title: node.title,
      body: node.body,
      x: Math.round(node.x),
      y: Math.round(node.y),
      width: Math.round(node.width),
      height: Math.round(node.height),
      tags: node.tags ?? []
    })),
    edges: doc.edges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      directed: edge.directed,
      edge_type: edge.type ?? null
    }))
  };

  return (await invoke("canonicalize_projection_mnc", { input: payload })) as string;
}

export async function openMncFileWithBackend(): Promise<BackendFilePayload | null> {
  const invoke = requireInvoke();
  return (await invoke("open_mnc_file")) as BackendFilePayload | null;
}

export async function saveMncFileWithBackend(
  defaultName: string,
  content: string,
  currentPath: string | null
): Promise<string | null> {
  const invoke = requireInvoke();
  return (await invoke("save_mnc_file", {
    defaultName,
    content,
    currentPath
  })) as string | null;
}

export async function chooseSaveMncFileWithBackend(defaultName: string): Promise<string | null> {
  const invoke = requireInvoke();
  return (await invoke("choose_save_mnc_file", {
    defaultName
  })) as string | null;
}

export async function saveAsMncFileWithBackend(defaultName: string, content: string): Promise<string | null> {
  const invoke = requireInvoke();
  return (await invoke("save_as_mnc_file", {
    defaultName,
    content
  })) as string | null;
}

export function hasBackendInvoke(): boolean {
  return typeof window.__TAURI_INTERNALS__?.invoke === "function";
}

export function hasTauriRuntime(): boolean {
  return hasBackendInvoke();
}

export async function subscribeNativeMenu(handlers: MenuHandlers): Promise<(() => void) | null> {
  if (!hasBackendInvoke()) {
    return null;
  }
  const { listen } = await import("@tauri-apps/api/event");
  const unlistenOpen = await listen("mnc://menu/open", () => handlers.onOpen());
  const unlistenSave = await listen("mnc://menu/save", () => handlers.onSave());
  const unlistenSaveAs = await listen("mnc://menu/save-as", () => handlers.onSaveAs());
  const unlistenToggleInspector = await listen("mnc://menu/toggle-inspector", () => handlers.onToggleInspector());
  return () => {
    unlistenOpen();
    unlistenSave();
    unlistenSaveAs();
    unlistenToggleInspector();
  };
}

export async function openBodyTearOffWindow(
  nodeId: string,
  title: string,
  body: string,
  nodeBg: string,
  textFont: string,
  titleFont: string,
  tags: string[],
  allTags: string[],
  allNodes: Array<{ id: string; title: string }>,
  styles: MncStyle[],
  rules: MncLegacyRule[],
  styleTagPreviews: boolean,
  showMultipleEmoji: boolean
): Promise<string> {
  if (!hasTauriRuntime()) {
    throw new Error("Tauri runtime is unavailable");
  }
  const invoke = requireInvoke();
  return (await invoke("open_body_editor_window", {
    nodeId,
    title,
    body,
    nodeBg,
    textFont,
    titleFont,
    tags,
    allTags,
    allNodes,
    styles,
    rules,
    styleTagPreviews,
    showMultipleEmoji,
    mainLabel: "main"
  })) as string;
}

export async function takeBodyEditorBootstrap(label: string): Promise<BodyEditorBootstrapPayload | null> {
  if (!hasTauriRuntime()) return null;
  const invoke = requireInvoke();
  return (await invoke("take_body_editor_bootstrap", { label })) as BodyEditorBootstrapPayload | null;
}

export async function moveTearOffWindowToClientPoint(
  label: string,
  clientX: number,
  clientY: number,
  offsetX = 22,
  offsetY = 12
): Promise<void> {
  if (!hasTauriRuntime()) return;
  const [{ getCurrentWindow }] = await Promise.all([import("@tauri-apps/api/window")]);
  const origin = await getCurrentWindow().outerPosition();
  const invoke = requireInvoke();
  await invoke("move_body_editor_window", {
    label,
    x: Math.round(origin.x + clientX + offsetX),
    y: Math.round(origin.y + clientY + offsetY)
  });
}

export async function emitToTauriWindow<T>(targetLabel: string, eventName: string, payload: T): Promise<void> {
  if (!hasTauriRuntime()) return;
  const [{ emitTo }, { WebviewWindow }, { Window }] = await Promise.all([
    import("@tauri-apps/api/event"),
    import("@tauri-apps/api/webviewWindow"),
    import("@tauri-apps/api/window")
  ]);

  // Most reliable path across main <-> tear-off: emit by label.
  try {
    await emitTo(targetLabel, eventName, payload);
    return;
  } catch {
    // fall through to window-handle-based emission
  }

  const webview = await WebviewWindow.getByLabel(targetLabel);
  if (webview) {
    await webview.emit(eventName, payload);
    return;
  }

  const windowRef = await Window.getByLabel(targetLabel);
  if (windowRef) {
    await windowRef.emit(eventName, payload);
  }
}

export async function emitTauriEvent<T>(eventName: string, payload: T): Promise<void> {
  if (!hasTauriRuntime()) return;
  const { emit } = await import("@tauri-apps/api/event");
  await emit(eventName, payload);
}

export async function listenTauriEvent<T>(
  eventName: string,
  handler: (payload: T) => void
): Promise<(() => void) | null> {
  if (!hasTauriRuntime()) return null;
  const { listen } = await import("@tauri-apps/api/event");
  const unlisten = await listen<T>(
    eventName,
    (event) => {
      handler(event.payload);
    },
    { target: { kind: "Any" } }
  );
  return unlisten;
}

export async function appendBodyEditorDebugLog(message: string): Promise<string | null> {
  if (!hasTauriRuntime()) return null;
  const invoke = requireInvoke();
  try {
    return (await invoke("append_debug_log", { message })) as string;
  } catch {
    return null;
  }
}

export async function getBodyEditorDebugLogPath(): Promise<string | null> {
  if (!hasTauriRuntime()) return null;
  const invoke = requireInvoke();
  try {
    return (await invoke("get_debug_log_path")) as string;
  } catch {
    return null;
  }
}

async function invokeRustParse(text: string): Promise<RustParseResponse> {
  const invoke = requireInvoke();
  return (await invoke("parse_mnc", { input: text })) as RustParseResponse;
}

function requireInvoke(): (cmd: string, args?: Record<string, unknown>) => Promise<unknown> {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (!invoke) {
    throw new Error("Tauri backend is unavailable in this runtime");
  }
  return invoke;
}

function mapRustToDoc(response: RustParseResponse): MncDocument {
  const nodes: MncNode[] = response.document.nodes.map((node) => {
    const props = new Map(node.props);
    const pos = (props.get("pos") ?? "80,80").split(",");
    const size = (props.get("size") ?? "220x120").split("x");

    return {
      id: node.id,
      title: node.title,
      body: node.body,
      x: Number.parseInt(pos[0] ?? "80", 10),
      y: Number.parseInt(pos[1] ?? "80", 10),
      width: Number.parseInt(size[0] ?? "220", 10),
      height: Number.parseInt(size[1] ?? "120", 10),
      tags: (props.get("tags") ?? "")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
    };
  });

  const edges: MncEdge[] = response.graph.edges.map((edge) => ({
    source: edge.key.source,
    target: edge.key.target,
    directed: edge.key.directed,
    type: edge.props.type
  }));

  const styles: MncStyle[] = (response.document.styles ?? []).map((style) => ({
    name: style.name,
    props: Object.fromEntries(style.props)
  }));

  const rules: MncLegacyRule[] = (response.document.rules ?? []).map((rule) => ({
    tag: rule.tag,
    style: rule.style
  }));

  return {
    title: response.document.header.title,
    versionMajor: response.document.header.version.major,
    versionMinor: response.document.header.version.minor,
    documentState: {
      hideTagPreview: Boolean(response.document.settings?.hide_tag_preview),
      hideTextPreview: Boolean(response.document.settings?.hide_text_preview),
      hideResizeCorner: Boolean(response.document.settings?.hide_resize_corner),
      styleTagPreviews: Boolean(response.document.settings?.style_tag_previews),
      showMultipleEmoji: Boolean(response.document.settings?.show_multiple_emoji),
      showLineBreaksInTextPreview: Boolean(response.document.settings?.show_line_breaks_in_text_preview),
      alwaysShowBodyLinks: Boolean(response.document.settings?.always_show_body_links)
    },
    nodes,
    edges,
    styles,
    rules,
    raw: response.canonical
  };
}
