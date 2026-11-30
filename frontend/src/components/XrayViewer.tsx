import {
  ArrowUpRight, Circle, Eraser, Hand, Minus, Pencil, Redo2, RotateCcw, Save, Square, Sun, Contrast, Type, Undo2, ZoomIn, ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { fileUrl, type Shape, type Study } from "../lib/api";
import { Button, Segmented } from "./ui";

type View = "original" | "heatmap" | "boxes";
type Tool = "pan" | "pen" | "line" | "arrow" | "rect" | "ellipse" | "text" | "eraser";

const COLORS = ["#facc15", "#22d3ee", "#4ade80", "#f472b6", "#ffffff"];
const uid = () => Math.random().toString(36).slice(2, 10);

const TOOLS: { id: Tool; icon: ReactNode; label: string }[] = [
  { id: "pan", icon: <Hand className="h-4 w-4" />, label: "Pan" },
  { id: "pen", icon: <Pencil className="h-4 w-4" />, label: "Pen" },
  { id: "line", icon: <Minus className="h-4 w-4" />, label: "Line" },
  { id: "arrow", icon: <ArrowUpRight className="h-4 w-4" />, label: "Arrow" },
  { id: "rect", icon: <Square className="h-4 w-4" />, label: "Rectangle" },
  { id: "ellipse", icon: <Circle className="h-4 w-4" />, label: "Ellipse" },
  { id: "text", icon: <Type className="h-4 w-4" />, label: "Text" },
  { id: "eraser", icon: <Eraser className="h-4 w-4" />, label: "Eraser" },
];

export interface XrayViewerProps {
  study: Study;
  /** doctor can draw and save annotations */
  onSaveAnnotations?: (shapes: Shape[]) => Promise<void>;
  initialView?: View;
  heightClass?: string;
  /** no controls at all (report) */
  bare?: boolean;
  /** hide the box option (patients) */
  hideBoxes?: boolean;
  caption?: ReactNode;
}

export function XrayViewer({ study, onSaveAnnotations, initialView, heightClass = "h-[62vh] min-h-[360px]", bare, hideBoxes, caption }: XrayViewerProps) {
  const hasHeat = !!study.image_urls.heatmap;
  const editable = !!onSaveAnnotations;
  const [view, setView] = useState<View>(initialView && (hasHeat || initialView === "original") ? initialView : hasHeat ? "heatmap" : "original");
  const [opacity, setOpacity] = useState(0.7);
  const [bright, setBright] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [showMarks, setShowMarks] = useState(true);
  const [tool, setTool] = useState<Tool>("pan");
  const [color, setColor] = useState(COLORS[0]);

  // annotations + history
  const [shapes, setShapes] = useState<Shape[]>(study.annotations ?? []);
  const [past, setPast] = useState<Shape[][]>([]);
  const [future, setFuture] = useState<Shape[][]>([]);
  const [draft, setDraft] = useState<Shape | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setShapes(study.annotations ?? []);
    setPast([]);
    setFuture([]);
    setDirty(false);
  }, [study.id, study.annotations]);

  const commit = (next: Shape[]) => {
    setPast((p) => [...p.slice(-49), shapes]);
    setFuture([]);
    setShapes(next);
    setDirty(true);
  };
  const undo = () => {
    if (!past.length) return;
    setFuture((f) => [shapes, ...f]);
    setShapes(past[past.length - 1]);
    setPast((p) => p.slice(0, -1));
    setDirty(true);
  };
  const redo = () => {
    if (!future.length) return;
    setPast((p) => [...p, shapes]);
    setShapes(future[0]);
    setFuture((f) => f.slice(1));
    setDirty(true);
  };

  // geometry: natural image size, container size, fit + zoom/pan
  const [nat, setNat] = useState<{ w: number; h: number }>({ w: study.ai_finding?.image_width || 1000, h: study.ai_finding?.image_height || 1000 });
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [cs, setCs] = useState({ w: 600, h: 500 });
  const [z, setZ] = useState(1);
  const [t, setT] = useState({ x: 0, y: 0 });

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCs({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setCs({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const fit = Math.min(cs.w / nat.w, cs.h / nat.h);
  const bw = nat.w * fit;
  const bh = nat.h * fit;
  const left = (cs.w - bw) / 2;
  const top = (cs.h - bh) / 2;

  const zoomAt = useCallback(
    (factor: number, px?: number, py?: number) => {
      setZ((z0) => {
        const z1 = Math.min(8, Math.max(1, z0 * factor));
        const cx = px ?? cs.w / 2;
        const cy = py ?? cs.h / 2;
        setT((t0) => {
          if (z1 === 1) return { x: 0, y: 0 };
          const ux = (cx - left - t0.x) / z0;
          const uy = (cy - top - t0.y) / z0;
          return { x: cx - left - ux * z1, y: cy - top - uy * z1 };
        });
        return z1;
      });
    },
    [cs.w, cs.h, left, top],
  );

  useEffect(() => {
    const el = boxRef.current;
    if (!el || bare) return;
    // Ctrl/⌘ + scroll zooms; plain scroll keeps scrolling the page
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt, bare]);

  const resetView = () => {
    setZ(1);
    setT({ x: 0, y: 0 });
    setBright(100);
    setContrast(100);
  };

  // pointer handling
  const panStart = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const toImg = (e: RPointerEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
  };

  const drawing = editable && tool !== "pan" && tool !== "eraser";

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (bare) return;
    if (!drawing) {
      if (tool === "pan" && z > 1) {
        panStart.current = { x: e.clientX, y: e.clientY, tx: t.x, ty: t.y };
        (e.target as Element).setPointerCapture?.(e.pointerId);
      }
      return;
    }
    if (!svgRef.current) return;
    const p = toImg(e);
    if (tool === "text") {
      const text = window.prompt("Label text");
      if (text?.trim()) commit([...shapes, { id: uid(), type: "text", color, x: p.x, y: p.y, text: text.trim().slice(0, 80) }]);
      return;
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (tool === "pen") setDraft({ id: uid(), type: "pen", color, points: [[p.x, p.y]] });
    else setDraft({ id: uid(), type: tool, color, x1: p.x, y1: p.y, x2: p.x, y2: p.y });
  };

  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (panStart.current) {
      const s = panStart.current;
      setT({ x: s.tx + e.clientX - s.x, y: s.ty + e.clientY - s.y });
      return;
    }
    if (!draft) return;
    const p = toImg(e);
    if (draft.type === "pen") setDraft({ ...draft, points: [...draft.points, [p.x, p.y]] });
    else if (draft.type !== "text") setDraft({ ...draft, x2: p.x, y2: p.y });
  };

  const onUp = () => {
    panStart.current = null;
    if (!draft) return;
    const big =
      draft.type === "pen"
        ? draft.points.length > 2
        : draft.type !== "text" && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > Math.max(nat.w, nat.h) / 100;
    if (big) commit([...shapes, draft]);
    setDraft(null);
  };

  const erase = (id: string) => {
    if (editable && tool === "eraser") commit(shapes.filter((s) => s.id !== id));
  };

  const save = async () => {
    if (!onSaveAnnotations) return;
    setSaving(true);
    try {
      await onSaveAnnotations(shapes);
      setDirty(false);
    } finally {
      setSaving(false);
    }
  };

  const sw = Math.max(nat.w, nat.h) / 280;
  const boxes = study.ai_finding?.boxes ?? [];
  const showHeat = hasHeat && view !== "original";
  const showBoxes = view === "boxes" && !hideBoxes;

  const renderShape = (s: Shape, isDraft = false) => {
    const common = {
      stroke: s.color,
      strokeWidth: sw,
      fill: "none",
      strokeLinecap: "round" as const,
      strokeLinejoin: "round" as const,
      onPointerDown: isDraft ? undefined : (e: RPointerEvent) => { if (tool === "eraser") { e.stopPropagation(); erase(s.id); } },
      style: { cursor: editable && tool === "eraser" ? "not-allowed" : undefined, pointerEvents: editable && tool === "eraser" ? ("stroke" as const) : ("none" as const) },
    };
    switch (s.type) {
      case "pen":
        return <polyline key={s.id} points={s.points.map((p) => p.join(",")).join(" ")} {...common} />;
      case "line":
        return <line key={s.id} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} {...common} />;
      case "arrow":
        return <line key={s.id} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} {...common} markerEnd={`url(#ah-${s.color.slice(1)})`} />;
      case "rect":
        return <rect key={s.id} x={Math.min(s.x1, s.x2)} y={Math.min(s.y1, s.y2)} width={Math.abs(s.x2 - s.x1)} height={Math.abs(s.y2 - s.y1)} rx={sw} {...common} />;
      case "ellipse":
        return <ellipse key={s.id} cx={(s.x1 + s.x2) / 2} cy={(s.y1 + s.y2) / 2} rx={Math.abs(s.x2 - s.x1) / 2} ry={Math.abs(s.y2 - s.y1) / 2} {...common} />;
      case "text":
        return (
          <text key={s.id} x={s.x} y={s.y} fill={s.color} fontSize={sw * 7} fontWeight={700} paintOrder="stroke" stroke="#000" strokeWidth={sw * 0.9}
            onPointerDown={common.onPointerDown} style={{ cursor: common.style.cursor, pointerEvents: editable && tool === "eraser" ? "all" : "none" }}>
            {s.text}
          </text>
        );
    }
  };

  const cursor = bare ? "default" : drawing ? "crosshair" : tool === "eraser" ? "pointer" : z > 1 ? (panStart.current ? "grabbing" : "grab") : "default";

  return (
    <div className="flex flex-col gap-3">
      {!bare && (
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<View>
            value={view}
            onChange={setView}
            options={[
              { id: "original", label: "Original" },
              { id: "heatmap", label: "Heatmap", disabled: !hasHeat },
              ...(!hideBoxes ? [{ id: "boxes" as View, label: "Heatmap + box", disabled: !hasHeat }] : []),
            ]}
          />
          {showHeat && (
            <label className="flex items-center gap-2 text-xs font-semibold text-ink-500">
              Opacity
              <input type="range" min={0} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(+e.target.value)} className="w-24 accent-[#c2541b]" />
            </label>
          )}
          {study.annotations?.length > 0 || editable ? (
            <label className="flex items-center gap-1.5 text-xs font-semibold text-ink-500">
              <input type="checkbox" checked={showMarks} onChange={(e) => setShowMarks(e.target.checked)} className="accent-[#0f766e]" />
              Markings
            </label>
          ) : null}
          <div className="ml-auto flex items-center gap-1">
            <span className="mr-1 hidden text-[11px] text-ink-500 md:inline">Ctrl + scroll to zoom</span>
            <IconBtn label="Zoom out" onClick={() => zoomAt(1 / 1.3)}><ZoomOut className="h-4 w-4" /></IconBtn>
            <span className="w-10 text-center text-xs font-semibold text-ink-500">{Math.round(z * 100)}%</span>
            <IconBtn label="Zoom in" onClick={() => zoomAt(1.3)}><ZoomIn className="h-4 w-4" /></IconBtn>
            <IconBtn label="Reset view" onClick={resetView}><RotateCcw className="h-4 w-4" /></IconBtn>
          </div>
        </div>
      )}

      {!hasHeat && !bare && (
        <p className="text-xs text-ink-500">No heatmap: the AI did not find a suspected fracture area on this X-ray.</p>
      )}

      <div
        ref={boxRef}
        className={`relative overflow-hidden rounded-2xl bg-[#141110] ${heightClass} touch-none select-none`}
        style={{ cursor }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={onUp}
      >
        <div
          className="absolute"
          style={{ left, top, width: bw, height: bh, transform: `translate(${t.x}px, ${t.y}px) scale(${z})`, transformOrigin: "0 0" }}
        >
          <img
            src={fileUrl(study.image_urls.original)}
            alt={`${study.body_part_label} X-ray`}
            draggable={false}
            onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="block h-full w-full"
            style={{ filter: `brightness(${bright}%) contrast(${contrast}%)` }}
          />
          {showHeat && (
            <img src={fileUrl(study.image_urls.heatmap)} alt="AI heatmap" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" style={{ opacity }} />
          )}
          <svg ref={svgRef} viewBox={`0 0 ${nat.w} ${nat.h}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
            <defs>
              {COLORS.map((c) => (
                <marker key={c} id={`ah-${c.slice(1)}`} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
                  <path d="M0 0 L10 5 L0 10 z" fill={c} />
                </marker>
              ))}
            </defs>
            {showBoxes &&
              boxes.map((b, i) => (
                <rect key={i} x={b.x1} y={b.y1} width={b.x2 - b.x1} height={b.y2 - b.y1} fill="none" stroke="#fde68a" strokeWidth={sw * 0.8} strokeDasharray={`${sw * 3} ${sw * 2}`} rx={sw} />
              ))}
            {showMarks && shapes.map((s) => renderShape(s))}
            {draft && renderShape(draft, true)}
          </svg>
        </div>
        {showHeat && !bare && <HeatLegend />}
      </div>

      {caption}

      {editable && !bare && (
        <div className="flex flex-col gap-3 rounded-2xl border border-sand-200 bg-sand-100/60 p-3">
          <div className="flex flex-wrap items-center gap-1">
            {TOOLS.map((x) => (
              <IconBtn key={x.id} label={x.label} active={tool === x.id} onClick={() => setTool(x.id)}>
                {x.icon}
              </IconBtn>
            ))}
            <span className="mx-1 h-6 w-px bg-sand-300" />
            {COLORS.map((c) => (
              <button
                key={c}
                aria-label={`Colour ${c}`}
                onClick={() => setColor(c)}
                className={`h-6 w-6 rounded-full border-2 ${color === c ? "border-ink-900 scale-110" : "border-sand-300"}`}
                style={{ background: c }}
              />
            ))}
            <span className="mx-1 h-6 w-px bg-sand-300" />
            <IconBtn label="Undo" onClick={undo} disabled={!past.length}><Undo2 className="h-4 w-4" /></IconBtn>
            <IconBtn label="Redo" onClick={redo} disabled={!future.length}><Redo2 className="h-4 w-4" /></IconBtn>
            <Button size="sm" className="ml-auto" onClick={save} busy={saving} disabled={!dirty}>
              <Save className="h-4 w-4" /> {dirty ? "Save markings" : "Saved"}
            </Button>
          </div>
          <div className="flex flex-wrap gap-4">
            <Slider icon={<Sun className="h-4 w-4" />} label="Brightness" value={bright} onChange={setBright} />
            <Slider icon={<Contrast className="h-4 w-4" />} label="Contrast" value={contrast} onChange={setContrast} />
          </div>
        </div>
      )}
      {!editable && !bare && (
        <div className="flex flex-wrap gap-4">
          <Slider icon={<Sun className="h-4 w-4" />} label="Brightness" value={bright} onChange={setBright} />
          <Slider icon={<Contrast className="h-4 w-4" />} label="Contrast" value={contrast} onChange={setContrast} />
        </div>
      )}
    </div>
  );
}

function HeatLegend() {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-lg bg-black/55 px-2.5 py-1.5 text-[11px] font-semibold text-white">
      Less
      <span className="h-2 w-20 rounded-full" style={{ background: "linear-gradient(90deg,#000004,#56106e,#bb3754,#f98e09,#fcffa4)" }} />
      More suspicious
    </div>
  );
}

function IconBtn({ children, label, onClick, active, disabled }: { children: ReactNode; label: string; onClick: () => void; active?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-lg p-2 transition disabled:opacity-30 ${active ? "bg-teal-brand text-white" : "text-ink-700 hover:bg-sand-200"}`}
    >
      {children}
    </button>
  );
}

function Slider({ icon, label, value, onChange }: { icon: ReactNode; label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs font-semibold text-ink-500" title={label}>
      {icon}
      <span className="sr-only">{label}</span>
      <input type="range" min={40} max={200} value={value} onChange={(e) => onChange(+e.target.value)} className="w-28 accent-[#0f766e]" />
      <span className="w-9">{value}%</span>
    </label>
  );
}
