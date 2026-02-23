import { describe, expect, it } from "vitest";
import { getWheelIntent } from "../../src/canvas/wheelGesture";

describe("wheel gesture intent", () => {
  it("treats ctrl+wheel as zoom (pinch)", () => {
    expect(getWheelIntent({ deltaX: 0, deltaY: -5, ctrlKey: true })).toBe("zoom");
  });

  it("treats small non-ctrl deltas as pan (trackpad two-finger)", () => {
    expect(getWheelIntent({ deltaX: 0, deltaY: 12, ctrlKey: false })).toBe("pan");
    expect(getWheelIntent({ deltaX: 8, deltaY: 0, ctrlKey: false })).toBe("pan");
  });

  it("treats large non-ctrl wheel deltas as zoom (mouse wheel)", () => {
    expect(getWheelIntent({ deltaX: 0, deltaY: -120, ctrlKey: false })).toBe("zoom");
  });
});
