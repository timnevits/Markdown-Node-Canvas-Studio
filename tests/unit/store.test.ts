import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildGraphClipboardPayload } from "../../src/domain/graphClipboard";
import { useAppStore } from "../../src/state/store";

const defaultInvoke = window.__TAURI_INTERNALS__?.invoke;

describe("app store", () => {
  beforeEach(() => {
    vi.useRealTimers();
    useAppStore.setState(useAppStore.getInitialState());
    useAppStore.temporal.getState().clear();
    if (defaultInvoke) {
      window.__TAURI_INTERNALS__ = { invoke: defaultInvoke };
    }
  });

  it("creates node with deterministic id", () => {
    const id = useAppStore.getState().createNode(120, 80);
    expect(id).toBe("n0002");
    expect(useAppStore.getState().doc.nodes.some((node) => node.id === id)).toBe(true);
  });

  it("creates directed edge in link mode", () => {
    const store = useAppStore.getState();
    store.createNode(280, 180);
    store.beginLinkMode("n0001");
    store.commitLink("n0002");

    const edges = useAppStore.getState().doc.edges;
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({ source: "n0001", target: "n0002", directed: true });
  });

  it("resizes node by updating width and height", () => {
    useAppStore.getState().updateNodeSize({ id: "n0001", width: 300, height: 160 });
    const node = useAppStore.getState().doc.nodes.find((n) => n.id === "n0001");
    expect(node).toBeDefined();
    if (!node) return;
    expect(node.width).toBe(300);
    expect(node.height).toBe(160);
  });

  it("loads malformed text with validation error", async () => {
    const bad = "= canvas: Bad v0.2\n\n== A01: Broken (style=\"Dark Panel tags=#x)\nBody\n";
    await useAppStore.getState().loadFromText(bad);
    expect(useAppStore.getState().validationError).toMatch(/Malformed|malformed/i);
    expect(useAppStore.getState().isReadOnly).toBe(true);
  });

  it("does not save while read-only after validation failure", async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "save_mnc_file") {
        throw new Error("save should not be called in read-only mode");
      }
      if (cmd === "canonicalize_projection_mnc") {
        return "= canvas: Any v0.2\n";
      }
      return null;
    });
    window.__TAURI_INTERNALS__ = { invoke };

    const bad = "= canvas: Bad v0.2\n\n== A01: Broken (style=\"Dark Panel tags=#x)\nBody\n";
    await useAppStore.getState().loadFromText(bad);
    await useAppStore.getState().saveToBackend();

    expect(useAppStore.getState().isReadOnly).toBe(true);
    expect(invoke).not.toHaveBeenCalledWith("save_mnc_file", expect.anything());
  });

  it("renames tag style except #default", () => {
    const store = useAppStore.getState();
    store.addTagStyle("#x");
    store.setStyleProp("#x", "border", "#ff0000");
    store.renameTagStyle("#x", "#lime");

    const after = useAppStore.getState().doc.styles ?? [];
    expect(after.some((style) => style.name === "#x")).toBe(false);
    const lime = after.find((style) => style.name === "#lime");
    expect(lime).toBeDefined();
    expect(lime?.props.border).toBe("#ff0000");

    store.renameTagStyle("#default", "#never");
    expect((useAppStore.getState().doc.styles ?? []).some((style) => style.name === "#never")).toBe(false);
  });

  it("deletes selected nodes and their connected edges", () => {
    const store = useAppStore.getState();
    store.createNode(300, 180);
    store.beginLinkMode("n0001");
    store.commitLink("n0002");
    store.setSelection(["n0001"]);
    store.deleteSelectedNodes();

    const state = useAppStore.getState();
    expect(state.doc.nodes.some((node) => node.id === "n0001")).toBe(false);
    expect(state.doc.edges.some((edge) => edge.source === "n0001" || edge.target === "n0001")).toBe(false);
    expect(state.selectedIds).toEqual([]);
  });

  it("save as routes through save_as_mnc_file and updates current path", async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "canonicalize_projection_mnc") {
        return "= canvas: Any v0.2\n";
      }
      if (cmd === "choose_save_mnc_file") {
        return "/tmp/any.mncanvas";
      }
      if (cmd === "save_mnc_file") {
        return "/tmp/any.mncanvas";
      }
      return null;
    });
    window.__TAURI_INTERNALS__ = { invoke };

    const ok = await useAppStore.getState().saveAsToBackend();
    expect(ok).toBe(true);
    expect(invoke).toHaveBeenCalledWith("choose_save_mnc_file", expect.anything());
    expect(invoke).toHaveBeenCalledWith("save_mnc_file", expect.anything());
    expect(useAppStore.getState().currentFilePath).toBe("/tmp/any.mncanvas");
  });

  it("aligns viewport to top-left-most node when loading a document", async () => {
    const text = [
      "= canvas: Loaded v0.2",
      "",
      "== n0001: One (pos=300,220 size=180x120)",
      "Body",
      "",
      "== n0002: Two (pos=640,480 size=180x120)",
      "Body",
      ""
    ].join("\n");
    await useAppStore.getState().loadFromText(text);

    const viewport = useAppStore.getState().viewport;
    expect(viewport.scale).toBe(1);
    expect(viewport.x).toBe(24 - 300);
    expect(viewport.y).toBe(24 - 220);
  });

  it("undoes and redoes document changes without reparsing from disk", () => {
    vi.useFakeTimers();
    const store = useAppStore.getState();
    const before = store.doc.nodes.find((node) => node.id === "n0001");
    expect(before).toBeDefined();
    if (!before) return;

    store.updateNodePosition("n0001", 480, 360);
    vi.advanceTimersByTime(300);

    let node = useAppStore.getState().doc.nodes.find((entry) => entry.id === "n0001");
    expect(node?.x).toBe(480);
    expect(node?.y).toBe(360);

    useAppStore.getState().undo();
    node = useAppStore.getState().doc.nodes.find((entry) => entry.id === "n0001");
    expect(node?.x).toBe(before.x);
    expect(node?.y).toBe(before.y);

    useAppStore.getState().redo();
    node = useAppStore.getState().doc.nodes.find((entry) => entry.id === "n0001");
    expect(node?.x).toBe(480);
    expect(node?.y).toBe(360);
  });

  it("clears undo history when a new document is loaded", async () => {
    vi.useFakeTimers();
    const store = useAppStore.getState();
    store.setDocumentTitle("Changed again");
    vi.advanceTimersByTime(300);
    expect(useAppStore.temporal.getState().pastStates.length).toBeGreaterThan(0);

    const text = [
      "= canvas: Loaded v0.2",
      "",
      "== n0001: One (pos=120,140 size=180x120)",
      "Body",
      ""
    ].join("\n");

    await useAppStore.getState().loadFromText(text);
    expect(useAppStore.temporal.getState().pastStates).toHaveLength(0);

    useAppStore.getState().undo();
    expect(useAppStore.getState().doc.title).toBe("Loaded");
  });

  it("does not enqueue the pre-open canvas into history after the debounce window", async () => {
    vi.useFakeTimers();
    const text = [
      "= canvas: Loaded v0.2",
      "",
      "== n0001: One (pos=120,140 size=180x120)",
      "Body",
      ""
    ].join("\n");

    await useAppStore.getState().loadFromText(text);
    vi.advanceTimersByTime(300);
    expect(useAppStore.temporal.getState().pastStates).toHaveLength(0);

    useAppStore.getState().updateNodePosition("n0001", 300, 220);
    vi.advanceTimersByTime(300);
    expect(useAppStore.temporal.getState().pastStates).toHaveLength(1);

    useAppStore.getState().undo();
    expect(useAppStore.getState().doc.title).toBe("Loaded");
    useAppStore.getState().undo();
    expect(useAppStore.getState().doc.title).toBe("Loaded");
    expect(useAppStore.getState().doc.nodes[0]).toMatchObject({ id: "n0001", title: "One", body: "Body" });
  });

  it("groups explicit history transactions into a single undo step", () => {
    const store = useAppStore.getState();
    store.beginHistoryTransaction();
    store.updateNodePosition("n0001", 300, 220);
    store.updateNodePosition("n0001", 360, 260);
    store.endHistoryTransaction();

    const nodeAfter = useAppStore.getState().doc.nodes.find((node) => node.id === "n0001");
    expect(nodeAfter).toMatchObject({ x: 360, y: 260 });

    useAppStore.getState().undo();
    const nodeUndone = useAppStore.getState().doc.nodes.find((node) => node.id === "n0001");
    expect(nodeUndone).toMatchObject({ x: 80, y: 80 });
  });

  it("does not create undo entries for no-op history transactions", () => {
    const store = useAppStore.getState();
    store.beginHistoryTransaction();
    store.endHistoryTransaction();

    expect(useAppStore.temporal.getState().pastStates).toHaveLength(0);
    store.undo();
    expect(useAppStore.getState().doc.title).toBe("MNC Studio Scratch");
  });

  it("pastes copied nodes and enclosed edges as a single undoable graph duplication", () => {
    const store = useAppStore.getState();
    store.createNode(280, 180);
    store.beginLinkMode("n0001");
    store.commitLink("n0002");

    const payload = buildGraphClipboardPayload(useAppStore.getState().doc, ["n0001", "n0002"]);
    expect(payload).not.toBeNull();
    if (!payload) return;

    store.pasteGraphClipboardPayload(payload);

    let state = useAppStore.getState();
    expect(state.selectedIds).toEqual(["n0003", "n0004"]);
    expect(state.doc.nodes.map((node) => node.title)).toEqual(["Start", "Untitled", "Start Copy", "Untitled Copy"]);
    expect(state.doc.edges.some((edge) => edge.source === "n0003" && edge.target === "n0004" && edge.directed)).toBe(true);

    store.undo();
    state = useAppStore.getState();
    expect(state.doc.nodes).toHaveLength(2);
    expect(state.doc.edges).toHaveLength(1);
  });

  it("deletes selected nodes as a single immediate undo step", () => {
    const store = useAppStore.getState();
    store.createNode(280, 180);
    store.beginLinkMode("n0001");
    store.commitLink("n0002");
    store.setSelection(["n0001"]);

    store.deleteSelectedNodes();

    let state = useAppStore.getState();
    expect(state.doc.nodes.map((node) => node.id)).toEqual(["n0002"]);
    expect(state.doc.edges).toHaveLength(0);

    store.undo();
    state = useAppStore.getState();
    expect([...state.doc.nodes.map((node) => node.id)].sort()).toEqual(["n0001", "n0002"]);
    expect(state.doc.edges).toEqual([{ source: "n0001", target: "n0002", directed: true }]);
  });

  it("records discrete tag edits as immediate undo steps", () => {
    vi.useFakeTimers();
    const store = useAppStore.getState();
    store.addTagToNode("n0001", "#undo-tag");

    expect(useAppStore.getState().doc.nodes.find((node) => node.id === "n0001")?.tags ?? []).toContain("#undo-tag");
    expect(useAppStore.temporal.getState().pastStates.length).toBeGreaterThanOrEqual(1);

    store.undo();

    expect(useAppStore.getState().doc.nodes.find((node) => node.id === "n0001")?.tags ?? []).not.toContain("#undo-tag");
  });

  it("applies a tag to multiple nodes as a single undo step", () => {
    const store = useAppStore.getState();
    store.createNode(280, 180);

    store.addTagToNodes(["n0001", "n0002"], "#bulk");

    let state = useAppStore.getState();
    expect(state.doc.nodes.find((node) => node.id === "n0001")?.tags ?? []).toContain("#bulk");
    expect(state.doc.nodes.find((node) => node.id === "n0002")?.tags ?? []).toContain("#bulk");

    store.undo();
    state = useAppStore.getState();
    expect(state.doc.nodes.find((node) => node.id === "n0001")?.tags ?? []).not.toContain("#bulk");
    expect(state.doc.nodes.find((node) => node.id === "n0002")?.tags ?? []).not.toContain("#bulk");
  });

  it("removes a tag from multiple nodes as a single undo step", () => {
    const store = useAppStore.getState();
    store.createNode(280, 180);
    store.addTagToNodes(["n0001", "n0002"], "#bulk");

    store.removeTagFromNodes(["n0001", "n0002"], "#bulk");

    let state = useAppStore.getState();
    expect(state.doc.nodes.find((node) => node.id === "n0001")?.tags ?? []).not.toContain("#bulk");
    expect(state.doc.nodes.find((node) => node.id === "n0002")?.tags ?? []).not.toContain("#bulk");

    store.undo();
    state = useAppStore.getState();
    expect(state.doc.nodes.find((node) => node.id === "n0001")?.tags ?? []).toContain("#bulk");
    expect(state.doc.nodes.find((node) => node.id === "n0002")?.tags ?? []).toContain("#bulk");
  });

  it("undoes node tag add, remove, and reorder as single steps", () => {
    const store = useAppStore.getState();

    store.addTagToNode("n0001", "#alpha");
    store.addTagToNode("n0001", "#beta");
    expect(useAppStore.getState().doc.nodes.find((node) => node.id === "n0001")?.tags).toEqual(["#alpha", "#beta"]);

    store.moveTagOnNode("n0001", 1, 0);
    expect(useAppStore.getState().doc.nodes.find((node) => node.id === "n0001")?.tags).toEqual(["#beta", "#alpha"]);
    store.undo();
    expect(useAppStore.getState().doc.nodes.find((node) => node.id === "n0001")?.tags).toEqual(["#alpha", "#beta"]);

    store.removeTagFromNode("n0001", "#beta");
    expect(useAppStore.getState().doc.nodes.find((node) => node.id === "n0001")?.tags).toEqual(["#alpha"]);
    store.undo();
    expect(useAppStore.getState().doc.nodes.find((node) => node.id === "n0001")?.tags).toEqual(["#alpha", "#beta"]);

    store.undo();
    expect(useAppStore.getState().doc.nodes.find((node) => node.id === "n0001")?.tags).toEqual(["#alpha"]);
    store.undo();
    expect(useAppStore.getState().doc.nodes.find((node) => node.id === "n0001")?.tags ?? []).toEqual([]);
  });

  it("undoes tag style add, modify, rename, and delete", () => {
    const store = useAppStore.getState();

    store.addTagStyle("#cat");
    expect((useAppStore.getState().doc.styles ?? []).some((style) => style.name === "#cat")).toBe(true);

    store.setStyleProp("#cat", "titleFont", "Georgia");
    expect((useAppStore.getState().doc.styles ?? []).find((style) => style.name === "#cat")?.props.titleFont).toBe("Georgia");

    store.renameTagStyle("#cat", "#kitten");
    expect((useAppStore.getState().doc.styles ?? []).some((style) => style.name === "#cat")).toBe(false);
    expect((useAppStore.getState().doc.styles ?? []).find((style) => style.name === "#kitten")?.props.titleFont).toBe(
      "Georgia"
    );

    store.removeTagStyle("#kitten");
    expect((useAppStore.getState().doc.styles ?? []).some((style) => style.name === "#kitten")).toBe(false);

    store.undo();
    expect((useAppStore.getState().doc.styles ?? []).find((style) => style.name === "#kitten")?.props.titleFont).toBe(
      "Georgia"
    );

    store.undo();
    expect((useAppStore.getState().doc.styles ?? []).find((style) => style.name === "#cat")?.props.titleFont).toBe("Georgia");

    store.undo();
    expect((useAppStore.getState().doc.styles ?? []).find((style) => style.name === "#cat")?.props.titleFont).toBeUndefined();

    store.undo();
    expect((useAppStore.getState().doc.styles ?? []).some((style) => style.name === "#cat")).toBe(false);
  });

  it("resets in-flight history transactions when loading a new document", async () => {
    const store = useAppStore.getState();
    store.beginHistoryTransaction();
    store.setNodeBody("n0001", "Transient edit");

    const text = [
      "= canvas: Loaded v0.2",
      "",
      "== n0001: One (pos=120,140 size=180x120)",
      "Body",
      ""
    ].join("\n");

    await useAppStore.getState().loadFromText(text);
    store.endHistoryTransaction();

    expect(useAppStore.temporal.getState().pastStates).toHaveLength(0);
    useAppStore.getState().undo();

    const state = useAppStore.getState();
    expect(state.doc.title).toBe("Loaded");
    expect(state.doc.nodes).toHaveLength(1);
    expect(state.doc.nodes[0]).toMatchObject({ id: "n0001", title: "One", body: "Body" });
  });
});
