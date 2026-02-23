import type { MncNode, Viewport } from "../domain/types";

export interface Point {
  x: number;
  y: number;
}

export interface ScreenLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type WorldLine = ScreenLine;

export interface CubicBezier {
  x1: number;
  y1: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
  x2: number;
  y2: number;
}

export function nodeCenter(node: MncNode): Point {
  return {
    x: node.x + node.width / 2,
    y: node.y + node.height / 2
  };
}

export function worldToScreen(point: Point, viewport: Viewport): Point {
  return {
    x: point.x * viewport.scale + viewport.x,
    y: point.y * viewport.scale + viewport.y
  };
}

export function zoomViewportAtPoint(viewport: Viewport, screenPoint: Point, nextScale: number): Viewport {
  const worldX = (screenPoint.x - viewport.x) / viewport.scale;
  const worldY = (screenPoint.y - viewport.y) / viewport.scale;

  return {
    x: screenPoint.x - worldX * nextScale,
    y: screenPoint.y - worldY * nextScale,
    scale: nextScale
  };
}

export function edgeAnchor(node: MncNode, toward: Point): Point {
  const center = nodeCenter(node);
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;

  if (dx === 0 && dy === 0) {
    return center;
  }

  const halfW = node.width / 2;
  const halfH = node.height / 2;
  const scale = 1 / Math.max(Math.abs(dx) / halfW, Math.abs(dy) / halfH);

  return {
    x: center.x + dx * scale,
    y: center.y + dy * scale
  };
}

export function edgeWorldLine(source: MncNode, target: MncNode): WorldLine {
  const sourceCenter = nodeCenter(source);
  const targetCenter = nodeCenter(target);
  const from = edgeAnchor(source, targetCenter);
  const to = edgeAnchor(target, sourceCenter);

  return {
    x1: from.x,
    y1: from.y,
    x2: to.x,
    y2: to.y
  };
}

export function edgeScreenLine(source: MncNode, target: MncNode, viewport: Viewport): ScreenLine {
  const world = edgeWorldLine(source, target);
  const from = worldToScreen({ x: world.x1, y: world.y1 }, viewport);
  const to = worldToScreen({ x: world.x2, y: world.y2 }, viewport);

  return {
    x1: from.x,
    y1: from.y,
    x2: to.x,
    y2: to.y
  };
}

export function edgeScreenBezier(source: MncNode, target: MncNode, viewport: Viewport): CubicBezier {
  const sourceCenterWorld = nodeCenter(source);
  const targetCenterWorld = nodeCenter(target);
  const sourceAnchorWorld = edgeAnchor(source, targetCenterWorld);
  const targetAnchorWorld = edgeAnchor(target, sourceCenterWorld);
  const sourceNormalWorld = endpointNormal(source, sourceAnchorWorld);
  const targetNormalWorld = endpointNormal(target, targetAnchorWorld);

  const line = {
    ...edgeScreenLine(source, target, viewport),
    x1: sourceAnchorWorld.x * viewport.scale + viewport.x,
    y1: sourceAnchorWorld.y * viewport.scale + viewport.y,
    x2: targetAnchorWorld.x * viewport.scale + viewport.x,
    y2: targetAnchorWorld.y * viewport.scale + viewport.y
  };
  const dx = line.x2 - line.x1;
  const dy = line.y2 - line.y1;
  const distance = Math.hypot(dx, dy);
  const control = Math.max(36, Math.min(160, distance * 0.35));
  const sourceNormal = { x: sourceNormalWorld.x * viewport.scale, y: sourceNormalWorld.y * viewport.scale };
  const targetNormal = { x: targetNormalWorld.x * viewport.scale, y: targetNormalWorld.y * viewport.scale };

  return {
    x1: line.x1,
    y1: line.y1,
    cx1: line.x1 + sourceNormal.x * control,
    cy1: line.y1 + sourceNormal.y * control,
    cx2: line.x2 + targetNormal.x * control,
    cy2: line.y2 + targetNormal.y * control,
    x2: line.x2,
    y2: line.y2
  };
}

export function edgeBezierPath(bezier: CubicBezier): string {
  return `M ${bezier.x1} ${bezier.y1} C ${bezier.cx1} ${bezier.cy1}, ${bezier.cx2} ${bezier.cy2}, ${bezier.x2} ${bezier.y2}`;
}

function endpointNormal(node: MncNode, anchor: Point): Point {
  const center = nodeCenter(node);
  const dx = anchor.x - center.x;
  const dy = anchor.y - center.y;
  const halfW = Math.max(1, node.width / 2);
  const halfH = Math.max(1, node.height / 2);
  const ax = Math.abs(dx) / halfW;
  const ay = Math.abs(dy) / halfH;

  const sideNormal =
    ax >= ay
      ? { x: Math.sign(dx) || 1, y: 0 }
      : { x: 0, y: Math.sign(dy) || 1 };

  const diag = {
    x: Math.sign(dx) || sideNormal.x || 1,
    y: Math.sign(dy) || sideNormal.y || 0
  };
  const diagLen = Math.hypot(diag.x, diag.y) || 1;
  const diagNormal = { x: diag.x / diagLen, y: diag.y / diagLen };

  const cornerness = Math.max(0, Math.min(1, Math.min(ax, ay)));
  const blend = Math.pow(cornerness, 2);
  return normalize({
    x: sideNormal.x * (1 - blend) + diagNormal.x * blend,
    y: sideNormal.y * (1 - blend) + diagNormal.y * blend
  });
}

function normalize(point: Point): Point {
  const len = Math.hypot(point.x, point.y) || 1;
  return { x: point.x / len, y: point.y / len };
}
