import { describe, expect, test } from "vitest";
import { chipThemeForNodeFill } from "../../src/domain/chipTheme";

describe("chipThemeForNodeFill", () => {
  test("returns grayscale chips for white/black node fills", () => {
    const white = chipThemeForNodeFill("#ffffff");
    const black = chipThemeForNodeFill("#000000");

    expect(isNearGray(white.bg)).toBe(true);
    expect(isNearGray(white.border)).toBe(true);
    expect(isNearGray(white.text)).toBe(true);
    expect(isNearGray(black.bg)).toBe(true);
    expect(isNearGray(black.border)).toBe(true);
    expect(isNearGray(black.text)).toBe(true);
  });

  test("follows node hue family for yellow and blue fills", () => {
    const yellow = chipThemeForNodeFill("#facc15");
    const blue = chipThemeForNodeFill("#2563eb");

    const y = hexToRgb(yellow.bg);
    const b = hexToRgb(blue.bg);
    expect(y.r).toBeGreaterThanOrEqual(y.b);
    expect(y.g).toBeGreaterThanOrEqual(y.b);
    expect(b.b).toBeGreaterThanOrEqual(b.r);
    expect(b.b).toBeGreaterThanOrEqual(b.g);
  });
});

function isNearGray(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  return Math.abs(r - g) <= 12 && Math.abs(g - b) <= 12 && Math.abs(r - b) <= 12;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16)
  };
}
