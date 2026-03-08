import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "../../src/state/store";

const defaultInvoke = window.__TAURI_INTERNALS__?.invoke;

describe("app store", () => {
  beforeEach(() => {
    useAppStore.setState(useAppStore.getInitialState());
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
});
