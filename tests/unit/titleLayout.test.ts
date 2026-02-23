import { describe, expect, it } from "vitest";
import { NEW_NODE_MIN_HEIGHT, NEW_NODE_MIN_WIDTH, sizeNodeForTitle } from "../../src/canvas/titleLayout";

describe("title layout", () => {
  it("uses minimum node size for empty title", () => {
    expect(sizeNodeForTitle("")).toEqual({
      width: NEW_NODE_MIN_WIDTH,
      height: NEW_NODE_MIN_HEIGHT
    });
  });

  it("stays one-line for short titles while keeping minimum height", () => {
    const size = sizeNodeForTitle("Short Name");
    expect(size.width).toBeGreaterThanOrEqual(NEW_NODE_MIN_WIDTH);
    expect(size.height).toBe(NEW_NODE_MIN_HEIGHT);
  });

  it("grows width and height for long titles", () => {
    const short = sizeNodeForTitle("Short Name");
    const long = sizeNodeForTitle(
      "A very long title that should wrap intelligently across lines while also expanding width"
    );

    expect(long.width).toBeGreaterThan(short.width);
    expect(long.height).toBeGreaterThan(short.height);
  });
});
