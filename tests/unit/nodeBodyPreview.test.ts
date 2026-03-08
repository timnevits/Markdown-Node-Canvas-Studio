import { describe, expect, test } from "vitest";
import { buildNodeBodyPreview } from "../../src/canvas/nodeBodyPreview";

describe("buildNodeBodyPreview", () => {
  test("returns null when body is empty", () => {
    const preview = buildNodeBodyPreview({
      id: "n0001",
      title: "Title",
      body: "   ",
      x: 0,
      y: 0,
      width: 240,
      height: 140
    });
    expect(preview).toBeNull();
  });

  test("returns normalized body even when node is short", () => {
    const preview = buildNodeBodyPreview({
      id: "n0001",
      title: "Title",
      body: "Body text should not fit.",
      x: 0,
      y: 0,
      width: 220,
      height: 58
    });
    expect(preview).toBe("Body text should not fit.");
  });

  test("returns normalized full text (no truncation in helper)", () => {
    const preview = buildNodeBodyPreview({
      id: "n0001",
      title: "Title",
      body: "This is a long body that should be truncated once it exceeds the available room in the node preview area.",
      x: 0,
      y: 0,
      width: 180,
      height: 96
    });
    expect(preview).not.toBeNull();
    expect(preview).toBe(
      "This is a long body that should be truncated once it exceeds the available room in the node preview area."
    );
  });

  test("preserves line breaks when requested", () => {
    const preview = buildNodeBodyPreview(
      {
        id: "n0001",
        title: "Title",
        body: "First line\nSecond   line\n\nThird line",
        x: 0,
        y: 0,
        width: 180,
        height: 96
      },
      true
    );
    expect(preview).toBe("First line\nSecond line\n\nThird line");
  });
});
