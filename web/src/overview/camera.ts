import type { Point } from "./layout";

export type Camera = {
  x: number;
  y: number;
  zoom: number;
};

export type Bounds = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

export function fitCamera(bounds: Bounds, width: number, height: number): Camera {
  const bw = Math.max(bounds.maxX - bounds.minX, 1);
  const bh = Math.max(bounds.maxY - bounds.minY, 1);
  const pad = 0.9;
  const zoom = Math.min((width * pad) / bw, (height * pad) / bh);
  return {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2,
    zoom: Math.max(zoom, 0.02),
  };
}

export function worldToScreen(
  point: Point,
  camera: Camera,
  width: number,
  height: number,
): Point {
  return {
    x: (point.x - camera.x) * camera.zoom + width / 2,
    y: (point.y - camera.y) * camera.zoom + height / 2,
  };
}

export function screenToWorld(
  point: Point,
  camera: Camera,
  width: number,
  height: number,
): Point {
  return {
    x: (point.x - width / 2) / camera.zoom + camera.x,
    y: (point.y - height / 2) / camera.zoom + camera.y,
  };
}

export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    zoom: a.zoom + (b.zoom - a.zoom) * t,
  };
}

export function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}

export function boundsOfIds(
  ids: Iterable<string>,
  positions: Record<string, Point>,
): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;
  for (const id of ids) {
    const point = positions[id];
    if (!point) continue;
    found = true;
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  if (!found) return null;
  return { minX, minY, maxX, maxY };
}

export function fitRelated(
  bounds: Bounds,
  width: number,
  height: number,
  opts?: { pad?: number; maxZoom?: number; minSpan?: number },
): Camera {
  const pad = opts?.pad ?? 0.72;
  const maxZoom = opts?.maxZoom ?? 3.6;
  const minSpan = opts?.minSpan ?? 12;
  const bw = Math.max(bounds.maxX - bounds.minX, minSpan);
  const bh = Math.max(bounds.maxY - bounds.minY, minSpan);
  const zoom = Math.min((width * pad) / bw, (height * pad) / bh, maxZoom);
  return {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2,
    zoom: Math.max(zoom, 0.02),
  };
}

export function zoomAt(
  camera: Camera,
  screen: Point,
  factor: number,
  width: number,
  height: number,
): Camera {
  const before = screenToWorld(screen, camera, width, height);
  const zoom = Math.min(12, Math.max(0.02, camera.zoom * factor));
  const next = { ...camera, zoom };
  const after = screenToWorld(screen, next, width, height);
  return {
    zoom,
    x: camera.x + (before.x - after.x),
    y: camera.y + (before.y - after.y),
  };
}
