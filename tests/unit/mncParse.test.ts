import { describe, expect, it } from "vitest";
import { canonicalizeMnc, parseMnc } from "../../src/domain/mncParse";

describe("mnc parser", () => {
  it("parses header and nodes", () => {
    const input = "= canvas: Demo v0.2\n\n== A01: Start (pos=10,20 size=200x120)\nBody\n\n== A02: End\nDone\n";
    const doc = parseMnc(input);

    expect(doc.title).toBe("Demo");
    expect(doc.nodes).toHaveLength(2);
    expect(doc.nodes[0].x).toBe(10);
    expect(doc.nodes[0].y).toBe(20);
  });

  it("canonicalization is stable", () => {
    const input = "= canvas: Demo v0.2\n\n== B02: B (pos=20,20 size=200x120)\nBody\n\n== A01: A (pos=10,10 size=100x60)\nBody\n";
    const doc = parseMnc(input);

    const first = canonicalizeMnc(doc);
    const second = canonicalizeMnc(parseMnc(first));

    expect(second).toEqual(first);
  });

  it("fails on malformed quoted props", () => {
    const bad = "= canvas: Bad v0.2\n\n== A01: Broken (pos=10,10 style=\"Dark Panel tags=#x)\nBody\n";
    expect(() => parseMnc(bad)).toThrow(/Malformed properties/);
  });

  it("roundtrips document view settings directives", () => {
    const input =
      "= canvas: Demo v0.3\n- doc: hideTagPreview=true hideTextPreview=true showMultipleEmoji=true showLineBreaksInTextPreview=true\n\n== A01: Start\n";
    const doc = parseMnc(input);
    expect(doc.documentState?.hideTagPreview).toBe(true);
    expect(doc.documentState?.hideTextPreview).toBe(true);
    expect(doc.documentState?.hideResizeCorner).toBe(false);
    expect(doc.documentState?.showMultipleEmoji).toBe(true);
    expect(doc.documentState?.showLineBreaksInTextPreview).toBe(true);

    const canonical = canonicalizeMnc(doc);
    expect(canonical).toContain(
      "- doc: hideTagPreview=true hideTextPreview=true showMultipleEmoji=true showLineBreaksInTextPreview=true"
    );
    const reparsed = parseMnc(canonical);
    expect(reparsed.documentState?.hideTagPreview).toBe(true);
    expect(reparsed.documentState?.hideTextPreview).toBe(true);
    expect(reparsed.documentState?.showMultipleEmoji).toBe(true);
    expect(reparsed.documentState?.showLineBreaksInTextPreview).toBe(true);
  });
});
