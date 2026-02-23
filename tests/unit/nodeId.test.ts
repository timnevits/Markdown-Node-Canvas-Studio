import { describe, expect, it } from "vitest";
import { nextNodeId } from "../../src/domain/nodeId";

describe("nextNodeId", () => {
  it("generates deterministic next id", () => {
    const result = nextNodeId({
      title: "x",
      versionMajor: 0,
      versionMinor: 2,
      raw: "",
      nodes: [
        { id: "n0001", title: "A", body: "", x: 0, y: 0, width: 10, height: 10 },
        { id: "n0003", title: "B", body: "", x: 0, y: 0, width: 10, height: 10 }
      ],
      edges: []
    });

    expect(result).toBe("n0004");
  });
});
