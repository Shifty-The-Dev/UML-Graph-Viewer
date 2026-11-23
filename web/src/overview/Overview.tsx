import { useEffect, useRef, useState } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { useGraph } from "../app/GraphProvider";
import {
  componentColor,
  inheritanceEdges,
  matchingNodeIds,
  nodePath,
  relatedIds,
  siblingIds,
  visibleNodeIds,
} from "../model/graph";
import type { GraphPayload } from "../model/types";
import {
  boundsOfIds,
  easeOutCubic,
  fitCamera,
  fitRelated,
  lerpCamera,
  screenToWorld,
  worldToScreen,
  zoomAt,
  type Camera,
} from "./camera";
import { layoutGraph, type LayoutRequest, type LayoutResult, type Point } from "./layout";

type HoverInfo = {
  id: string;
  label: string;
  kind: string;
  x: number;
  y: number;
};

type CameraAnim = {
  from: Camera;
  to: Camera;
  dimFrom: number;
  dimTo: number;
  start: number;
  dur: number;
  raf: number;
  onDone?: () => void;
};

const HIT_PX = 16;
const DIM_ALPHA = 0.12;
const SIBLING_ALPHA = 0.5;
const ANIM_MS = 260;
const SEARCH_GRAY = "#4e4a54";
const SEARCH_DIM = 0.16;

export function Overview() {
  const { payload, showNoise, setFocusId, searchQuery } = useGraph();
  const navigate = useNavigate();
  const match = useMatch("/n/:id");
  const routeId = match?.params.id ?? null;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const layoutRef = useRef<LayoutResult | null>(null);
  const payloadRef = useRef<GraphPayload | null>(payload);
  const routeIdRef = useRef<string | null>(routeId);
  const relatedRef = useRef<Set<string> | null>(null);
  const siblingRef = useRef<Set<string>>(new Set());
  const dimRef = useRef(1);
  const hoverIdRef = useRef<string | null>(null);
  const drawRef = useRef<Set<string>>(new Set());
  const searchMatchRef = useRef<Set<string> | null>(null);
  const dragRef = useRef<{
    x: number;
    y: number;
    camX: number;
    camY: number;
    hitId: string | null;
  } | null>(null);
  const animRef = useRef<CameraAnim | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [dragging, setDragging] = useState(false);
  const [layingOut, setLayingOut] = useState(true);

  payloadRef.current = payload;
  routeIdRef.current = routeId;

  const cancelAnim = () => {
    const anim = animRef.current;
    if (!anim) return;
    cancelAnimationFrame(anim.raf);
    animRef.current = null;
  };

  const nodeRole = (id: string): "full" | "faded" | "gray" => {
    const matches = searchMatchRef.current;
    if (matches) return matches.has(id) ? "full" : "gray";
    const related = relatedRef.current;
    if (!related) return "full";
    if (related.has(id)) return "full";
    if (siblingRef.current.has(id)) return "faded";
    return "gray";
  };

  const isClickable = (id: string) => nodeRole(id) !== "gray";

  const paint = () => {
    const canvas = canvasRef.current;
    const layout = layoutRef.current;
    const graph = payloadRef.current;
    if (!canvas || !layout || !graph) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const camera = cameraRef.current;
    const hoverId = hoverIdRef.current;
    const focused = routeIdRef.current;
    const dim = dimRef.current;
    const drawable = drawRef.current;
    const fadeT = (1 - dim) / (1 - DIM_ALPHA);
    const siblingAlpha = 1 - Math.max(0, Math.min(1, fadeT)) * (1 - SIBLING_ALPHA);

    ctx.lineWidth = Math.max(0.6, Math.min(1.4, camera.zoom * 0.08));
    for (const edge of inheritanceEdges(graph)) {
      if (!drawable.has(edge.s) || !drawable.has(edge.t)) continue;
      const a = layout.positions[edge.s];
      const b = layout.positions[edge.t];
      if (!a || !b) continue;
      const highlighted = hoverId === edge.s || hoverId === edge.t;
      const sa = worldToScreen(a, camera, width, height);
      const sb = worldToScreen(b, camera, width, height);
      if (!inView(sa, width, height, 40) && !inView(sb, width, height, 40)) continue;
      const comp = layout.components[edge.s] ?? 0;
      const roleA = nodeRole(edge.s);
      const roleB = nodeRole(edge.t);
      const role =
        roleA === "gray" || roleB === "gray"
          ? "gray"
          : roleA === "faded" || roleB === "faded"
            ? "faded"
            : "full";
      ctx.strokeStyle = highlighted ? "#fff" : role === "gray" ? SEARCH_GRAY : componentColor(comp);
      if (highlighted) ctx.globalAlpha = 0.9;
      else if (role === "full") ctx.globalAlpha = relatedRef.current || searchMatchRef.current ? 0.55 : 0.28;
      else if (role === "faded") ctx.globalAlpha = 0.28 * siblingAlpha;
      else ctx.globalAlpha = searchMatchRef.current ? SEARCH_DIM : 0.28 * dim;
      ctx.beginPath();
      ctx.moveTo(sa.x, sa.y);
      ctx.lineTo(sb.x, sb.y);
      ctx.stroke();
    }

    const r = Math.max(1.6, Math.min(5.5, 3.2 * Math.sqrt(camera.zoom)));
    for (const [id, point] of Object.entries(layout.positions)) {
      if (!drawable.has(id)) continue;
      const screen = worldToScreen(point, camera, width, height);
      if (!inView(screen, width, height, 8)) continue;
      const isolate = layout.isolates?.[id];
      const comp = layout.components[id] ?? 0;
      const role = nodeRole(id);
      const color = isolate ? "#6f6a76" : componentColor(comp);
      if (role === "full") {
        ctx.globalAlpha = 1;
        ctx.fillStyle = color;
      } else if (role === "faded") {
        ctx.globalAlpha = siblingAlpha;
        ctx.fillStyle = color;
      } else {
        ctx.globalAlpha = searchMatchRef.current ? SEARCH_DIM : dim;
        ctx.fillStyle = SEARCH_GRAY;
      }
      ctx.beginPath();
      ctx.arc(screen.x, screen.y, hoverId === id ? r + 1.8 : r, 0, Math.PI * 2);
      ctx.fill();
      if (searchMatchRef.current?.has(id)) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, r + 3.2, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (id === focused && role !== "gray") {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  };

  const startAnim = (
    to: Camera,
    dimTo: number,
    onDone?: () => void,
  ) => {
    cancelAnim();
    const from = { ...cameraRef.current };
    const dimFrom = dimRef.current;
    const anim: CameraAnim = {
      from,
      to,
      dimFrom,
      dimTo,
      start: performance.now(),
      dur: ANIM_MS,
      raf: 0,
      onDone,
    };
    const tick = (now: number) => {
      if (animRef.current !== anim) return;
      const t = Math.min(1, (now - anim.start) / anim.dur);
      const e = easeOutCubic(t);
      cameraRef.current = lerpCamera(anim.from, anim.to, e);
      dimRef.current = anim.dimFrom + (anim.dimTo - anim.dimFrom) * e;
      paint();
      if (t < 1) {
        anim.raf = requestAnimationFrame(tick);
        return;
      }
      animRef.current = null;
      anim.onDone?.();
    };
    animRef.current = anim;
    anim.raf = requestAnimationFrame(tick);
  };

  const cameraForRoute = (id: string | null): Camera | null => {
    const canvas = canvasRef.current;
    const layout = layoutRef.current;
    const graph = payloadRef.current;
    if (!canvas || !layout) return null;
    if (id && graph) {
      const related = relatedIds(id, graph);
      const bounds = boundsOfIds(related, layout.positions);
      if (bounds) {
        return fitRelated(bounds, canvas.clientWidth, canvas.clientHeight);
      }
    }
    return fitCamera(layout.bounds, canvas.clientWidth, canvas.clientHeight);
  };

  useEffect(() => {
    const worker = new Worker(new URL("./layout.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;
    return () => {
      cancelAnim();
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!payload) return;
    const draw = visibleNodeIds(payload, showNoise);
    drawRef.current = new Set(draw);
    const request: LayoutRequest = {
      nodes: draw.map((id) => ({ id })),
      edges: inheritanceEdges(payload).map((e) => ({ s: e.s, t: e.t })),
    };
    setLayingOut(true);
    const worker = workerRef.current;
    const apply = (result: LayoutResult) => {
      layoutRef.current = result;
      setLayingOut(false);
      const next = cameraForRoute(routeIdRef.current);
      if (next) cameraRef.current = next;
      paint();
    };
    if (!worker) {
      void layoutGraph(request).then(apply);
      return;
    }
    const onMessage = (event: MessageEvent<LayoutResult>) => apply(event.data);
    const onError = () => {
      void layoutGraph(request).then(apply);
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.postMessage(request);
    return () => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
    };
  }, [payload, showNoise]);

  useEffect(() => {
    if (!payload || !searchQuery.trim()) {
      searchMatchRef.current = null;
      paint();
      return;
    }
    searchMatchRef.current = matchingNodeIds(payload, searchQuery, showNoise);
    paint();
  }, [payload, searchQuery, showNoise]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const { clientWidth, clientHeight } = wrap;
      canvas.width = Math.max(1, Math.floor(clientWidth * dpr));
      canvas.height = Math.max(1, Math.floor(clientHeight * dpr));
      canvas.style.width = `${clientWidth}px`;
      canvas.style.height = `${clientHeight}px`;
      const focused = routeIdRef.current;
      if (focused && !animRef.current) {
        const next = cameraForRoute(focused);
        if (next) cameraRef.current = next;
      }
      paint();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    resize();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setFocusId(routeId);
    const graph = payloadRef.current;
    const layout = layoutRef.current;
    const applyFocus = (id: string | null) => {
      if (id && graph) {
        relatedRef.current = relatedIds(id, graph);
        siblingRef.current = siblingIds(id, graph.index);
      } else {
        relatedRef.current = null;
        siblingRef.current = new Set();
      }
    };

    if (!layout) {
      applyFocus(routeId);
      dimRef.current = routeId ? DIM_ALPHA : 1;
      paint();
      return;
    }

    if (routeId && graph) {
      applyFocus(routeId);
      const next = cameraForRoute(routeId);
      if (next) startAnim(next, DIM_ALPHA);
      else paint();
      return;
    }

    const leaving = relatedRef.current !== null || dimRef.current !== 1;
    applyFocus(null);
    if (!leaving) {
      dimRef.current = 1;
      paint();
      return;
    }

    const next = cameraForRoute(null);
    if (next) startAnim(next, 1);
    else {
      dimRef.current = 1;
      paint();
    }
  }, [routeId, setFocusId]);

  useEffect(() => {
    const handler = () => {
      if (routeIdRef.current) return;
      cancelAnim();
      const next = cameraForRoute(null);
      if (next) cameraRef.current = next;
      paint();
    };
    window.addEventListener("overview-reset", handler);
    return () => window.removeEventListener("overview-reset", handler);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      cancelAnim();
      const rect = canvas.getBoundingClientRect();
      cameraRef.current = zoomAt(
        cameraRef.current,
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
        event.deltaY < 0 ? 1.12 : 1 / 1.12,
        canvas.clientWidth,
        canvas.clientHeight,
      );
      paint();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && routeIdRef.current) navigate("/");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  const hitTest = (screen: Point): string | null => {
    const canvas = canvasRef.current;
    const layout = layoutRef.current;
    if (!canvas || !layout) return null;
    const world = screenToWorld(
      screen,
      cameraRef.current,
      canvas.clientWidth,
      canvas.clientHeight,
    );
    const threshold = HIT_PX / cameraRef.current.zoom;
    const drawable = drawRef.current;
    let best: { id: string; d: number } | null = null;
    for (const [id, point] of Object.entries(layout.positions)) {
      if (!drawable.has(id) || !isClickable(id)) continue;
      const dx = point.x - world.x;
      const dy = point.y - world.y;
      const d = dx * dx + dy * dy;
      if (d <= threshold * threshold && (!best || d < best.d)) {
        best = { id, d };
      }
    }
    return best?.id ?? null;
  };

  return (
    <div className="overview-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        data-dragging={dragging ? "true" : "false"}
        onPointerDown={(event) => {
          cancelAnim();
          const rect = event.currentTarget.getBoundingClientRect();
          dragRef.current = {
            x: event.clientX,
            y: event.clientY,
            camX: cameraRef.current.x,
            camY: cameraRef.current.y,
            hitId: hitTest({
              x: event.clientX - rect.left,
              y: event.clientY - rect.top,
            }),
          };
          setDragging(true);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerUp={(event) => {
          const start = dragRef.current;
          dragRef.current = null;
          setDragging(false);
          event.currentTarget.releasePointerCapture(event.pointerId);
          if (!start) return;
          const moved =
            Math.abs(event.clientX - start.x) + Math.abs(event.clientY - start.y);
          if (moved > 4) return;
          const id = start.hitId;
          if (!id) return;
          if (id === routeIdRef.current) navigate("/");
          else navigate(nodePath(id));
        }}
        onPointerLeave={() => {
          dragRef.current = null;
          setDragging(false);
          hoverIdRef.current = null;
          setHover(null);
          paint();
        }}
        onPointerMove={(event) => {
          const canvas = canvasRef.current;
          const graph = payloadRef.current;
          if (!canvas || !graph) return;
          const rect = canvas.getBoundingClientRect();
          const screen = { x: event.clientX - rect.left, y: event.clientY - rect.top };
          if (dragRef.current) {
            const dx = event.clientX - dragRef.current.x;
            const dy = event.clientY - dragRef.current.y;
            cameraRef.current = {
              ...cameraRef.current,
              x: dragRef.current.camX - dx / cameraRef.current.zoom,
              y: dragRef.current.camY - dy / cameraRef.current.zoom,
            };
            paint();
            return;
          }
          const id = hitTest(screen);
          hoverIdRef.current = id;
          if (id) {
            const node = graph.nodes[id];
            setHover({
              id,
              label: node?.label ?? id,
              kind: node?.kind ?? "",
              x: screen.x,
              y: screen.y,
            });
          } else {
            setHover(null);
          }
          paint();
        }}
      />
      {layingOut && <div className="layout-banner">Laying out…</div>}
      {hover && (
        <div className="overview-tooltip" style={{ left: hover.x, top: hover.y }}>
          {hover.label}
          <small>{hover.kind}</small>
        </div>
      )}
    </div>
  );
}

function inView(point: Point, width: number, height: number, pad: number): boolean {
  return (
    point.x >= -pad &&
    point.y >= -pad &&
    point.x <= width + pad &&
    point.y <= height + pad
  );
}
