import { describe, expect, it } from "vitest";
import {
  edgeAnchor,
  edgeScreenLine,
  edgeWorldLine,
  nodeCenter,
  worldToScreen,
  zoomViewportAtPoint
} from "../../src/canvas/geometry";

describe("canvas geometry", () => {
  it("computes node centers deterministically", () => {
    const center = nodeCenter({
      id: "n0001",
      title: "A",
      body: "",
      x: 100,
      y: 50,
      width: 220,
      height: 120
    });

    expect(center).toEqual({ x: 210, y: 110 });
  });

  it("maps world coordinates to screen coordinates", () => {
    const point = worldToScreen({ x: 210, y: 110 }, { x: 20, y: -10, scale: 2 });
    expect(point).toEqual({ x: 440, y: 210 });
  });

  it("computes edge world endpoints from node boundaries", () => {
    const line = edgeWorldLine(
      { id: "n0001", title: "A", body: "", x: 100, y: 100, width: 220, height: 120 },
      { id: "n0002", title: "B", body: "", x: 600, y: 280, width: 220, height: 120 },
    );

    expect(line.x1).toBeCloseTo(320, 6);
    expect(line.y1).toBeCloseTo(199.6, 6);
    expect(line.x2).toBeCloseTo(600, 6);
    expect(line.y2).toBeCloseTo(300.4, 6);
  });

  it("anchors to left/right edges for horizontal links", () => {
    const source = { id: "n0001", title: "A", body: "", x: 100, y: 100, width: 220, height: 120 };
    const target = { id: "n0002", title: "B", body: "", x: 600, y: 100, width: 220, height: 120 };
    const sourceCenter = nodeCenter(source);
    const targetCenter = nodeCenter(target);

    expect(edgeAnchor(source, targetCenter)).toEqual({ x: 320, y: 160 });
    expect(edgeAnchor(target, sourceCenter)).toEqual({ x: 600, y: 160 });
  });

  it("applies pan/zoom transform to boundary anchors", () => {
    const line = edgeScreenLine(
      { id: "n0001", title: "A", body: "", x: 100, y: 100, width: 220, height: 120 },
      { id: "n0002", title: "B", body: "", x: 600, y: 100, width: 220, height: 120 },
      { x: 40, y: -20, scale: 1.5 }
    );

    expect(line).toEqual({ x1: 520, y1: 220, x2: 940, y2: 220 });
  });

  it("zooms around cursor point without moving that world point on screen", () => {
    const viewport = { x: 40, y: -30, scale: 1 };
    const cursor = { x: 500, y: 260 };
    const next = zoomViewportAtPoint(viewport, cursor, 1.5);

    const worldBefore = {
      x: (cursor.x - viewport.x) / viewport.scale,
      y: (cursor.y - viewport.y) / viewport.scale
    };
    const screenAfter = worldToScreen(worldBefore, next);

    expect(screenAfter.x).toBeCloseTo(cursor.x, 6);
    expect(screenAfter.y).toBeCloseTo(cursor.y, 6);
    expect(next.scale).toBe(1.5);
  });
});
