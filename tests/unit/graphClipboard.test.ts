import { describe, expect, it } from "vitest";
import { buildGraphClipboardPayload, duplicateGraphClipboardPayload, graphClipboardToMarkdown } from "../../src/domain/graphClipboard";
import type { MncDocument } from "../../src/domain/types";

const baseDoc: MncDocument = {
  title: "Clipboard",
  versionMajor: 0,
  versionMinor: 2,
  raw: "",
  nodes: [
    { id: "n0001", title: "Alpha", body: "Go to [[Beta]].", x: 100, y: 80, width: 180, height: 120, tags: ["#one"] },
    { id: "n0002", title: "Beta", body: "Body", x: 360, y: 80, width: 180, height: 120, tags: ["#two"] },
    { id: "n0003", title: "Gamma", body: "", x: 620, y: 240, width: 180, height: 120, tags: ["#three"] }
  ],
  edges: [
    { source: "n0001", target: "n0002", directed: true },
    { source: "n0002", target: "n0003", directed: true }
  ]
};

describe("graph clipboard helpers", () => {
  it("builds a payload with only selected nodes and enclosed edges", () => {
    const payload = buildGraphClipboardPayload(baseDoc, ["n0001", "n0002"]);
    expect(payload).not.toBeNull();
    if (!payload) return;
    expect(payload.nodes.map((node) => node.id)).toEqual(["n0001", "n0002"]);
    expect(payload.edges).toEqual([{ source: "n0001", target: "n0002", directed: true }]);
  });

  it("formats plain text clipboard output as markdown headings and bodies", () => {
    const payload = buildGraphClipboardPayload(baseDoc, ["n0002", "n0001"]);
    expect(payload).not.toBeNull();
    if (!payload) return;
    expect(graphClipboardToMarkdown(payload)).toBe("# Alpha\n\nGo to [[Beta]].\n\n# Beta\n\nBody");
  });

  it("duplicates a selected subgraph with offset, unique titles, and rewritten copied wiki links", () => {
    const payload = buildGraphClipboardPayload(baseDoc, ["n0001", "n0002"]);
    expect(payload).not.toBeNull();
    if (!payload) return;

    const result = duplicateGraphClipboardPayload(baseDoc, payload);
    const pastedNodes = result.doc.nodes.filter((node) => result.selectedIds.includes(node.id));
    expect(pastedNodes).toHaveLength(2);
    expect(pastedNodes.map((node) => node.title)).toEqual(["Alpha Copy", "Beta Copy"]);

    const alphaCopy = pastedNodes.find((node) => node.title === "Alpha Copy");
    const betaCopy = pastedNodes.find((node) => node.title === "Beta Copy");
    expect(alphaCopy).toBeDefined();
    expect(betaCopy).toBeDefined();
    if (!alphaCopy || !betaCopy) return;
    expect(alphaCopy.x).toBe(136);
    expect(alphaCopy.y).toBe(116);
    expect(alphaCopy.body).toBe("Go to [[Beta Copy|Beta]].");

    expect(
      result.doc.edges.some((edge) => edge.source === alphaCopy.id && edge.target === betaCopy.id && edge.directed)
    ).toBe(true);
  });
});
