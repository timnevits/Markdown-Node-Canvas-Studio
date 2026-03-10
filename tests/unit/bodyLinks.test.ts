import { describe, expect, it } from "vitest";
import { buildBodyLinkEdgeIdSet, extractBodyLinkReferences } from "../../src/domain/bodyLinks";
import type { MncDocument } from "../../src/domain/types";

describe("bodyLinks", () => {
  it("extracts wiki body links while skipping code fences", () => {
    const refs = extractBodyLinkReferences(
      [
        "Go [[Target Node|there]]",
        "```md",
        "[[Ignored Node|Ignore]]",
        "```",
        "And [[Source Node|back]]"
      ].join("\n"),
      new Map([
        ["Target Node", ["N002"]],
        ["Ignored Node", ["N003"]],
        ["Source Node", ["N001"]]
      ])
    );

    expect(refs).toEqual([
      { target: "N002" },
      { target: "N001" }
    ]);
  });

  it("ignores ambiguous wiki body links", () => {
    const doc: MncDocument = {
      title: "Ambiguous Test",
      versionMajor: 0,
      versionMinor: 3,
      raw: "",
      nodes: [
        { id: "N001", title: "Source", body: "Next [[Target Node|jump]]", x: 0, y: 0, width: 220, height: 120 },
        { id: "N002", title: "Target Node", body: "", x: 320, y: 0, width: 220, height: 120 },
        { id: "N003", title: "Target Node", body: "", x: 640, y: 0, width: 220, height: 120 }
      ],
      edges: [],
      styles: [],
      rules: [],
      documentState: {}
    };

    expect([...buildBodyLinkEdgeIdSet(doc)]).toEqual([]);
  });

  it("includes resolved wiki links with display text in body-link edge ids", () => {
    const doc: MncDocument = {
      title: "Wiki Test",
      versionMajor: 0,
      versionMinor: 3,
      raw: "",
      nodes: [
        { id: "N001", title: "Source", body: "Route to [[Target Node|the grove path]]", x: 0, y: 0, width: 220, height: 120 },
        { id: "N002", title: "Target Node", body: "", x: 320, y: 0, width: 220, height: 120 }
      ],
      edges: [],
      styles: [],
      rules: [],
      documentState: {}
    };

    expect([...buildBodyLinkEdgeIdSet(doc)]).toEqual(["N001|>|N002|"]);
  });
});
