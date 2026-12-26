"use client";

/**
 * World map for Admin → Analytics. Countries are shaded by how many people
 * came from them; cities are dots sized the same way. Click a country or a
 * dot to filter the whole page. The country shapes ship with the site (no
 * outside request), and load only when this page is opened.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import { Minus, Plus, RotateCcw } from "lucide-react";

import { A2_TO_NUM } from "@/lib/analytics/iso-numeric";

const W = 960, H = 480;
const NUM_TO_A2 = Object.fromEntries(Object.entries(A2_TO_NUM).map(([a, n]) => [String(Number(n)), a]));
/** Five steps of the brand blue, light to dark. Works on the light and the dark theme. */
export const MAP_STEPS = [28, 44, 62, 80, 100].map((p) => `color-mix(in oklch, var(--primary) ${p}%, var(--card))`);
const EMPTY = "color-mix(in oklch, var(--muted-foreground) 16%, var(--card))";

const clamp = (v: { k: number; x: number; y: number }) => {
  const k = Math.min(8, Math.max(1, v.k));
  const w = W / k, h = H / k;
  return { k, x: Math.min(W - w, Math.max(0, v.x)), y: Math.min(H - h, Math.max(0, v.y)) };
};

type Shape = { id: string; d: string; a2?: string; name: string; box: [number, number, number, number] };
let cache: Shape[] | null = null;

const names = typeof Intl !== "undefined" ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
export function countryLabel(a2: string | null | undefined) {
  if (!a2) return "Unknown";
  try { return names?.of(a2.toUpperCase()) ?? a2; } catch { return a2; }
}
export const flag = (a2: string | null | undefined) => (a2 && /^[A-Z]{2}$/.test(a2) ? String.fromCodePoint(...[...a2].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "🌐");

export type MapCountry = { key: string; value: number };
export type MapCity = { city: string; country: string; lat: number; lon: number; value: number };

export function WorldMap({ countries, cities, mode, unit, selected, onPickCountry, onPickCity }: {
  countries: MapCountry[]; cities: MapCity[]; mode: "countries" | "cities"; unit: [string, string];
  selected?: string; onPickCountry?: (a2: string) => void; onPickCity?: (city: MapCity) => void;
}) {
  const [shapes, setShapes] = useState<Shape[] | null>(cache);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null);
  const projection = useMemo(() => geoNaturalEarth1().scale(178).translate([W / 2, H / 2 + 24]), []);

  useEffect(() => {
    if (cache) return;
    let alive = true;
    void import("world-atlas/countries-110m.json").then((m) => {
      const topo = (m.default ?? m) as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>;
      const fc = feature(topo, topo.objects.countries) as unknown as { features: { id: string; properties: { name: string } }[] };
      const path = geoPath(projection);
      cache = fc.features.filter((f) => f.properties.name !== "Antarctica")
        .map((f) => {
          const [[x0, y0], [x1, y1]] = path.bounds(f as unknown as GeoPermissibleObjects);
          return { id: String(f.id), d: path(f as unknown as GeoPermissibleObjects) || "", a2: NUM_TO_A2[String(Number(f.id))], name: f.properties.name, box: [x0, y0, x1, y1] as [number, number, number, number] };
        });
      if (alive) setShapes(cache);
    });
    return () => { alive = false; };
  }, [projection]);

  const byA2 = useMemo(() => new Map(countries.map((c) => [c.key, c.value])), [countries]);
  const max = Math.max(1, ...countries.map((c) => c.value));
  const cityMax = Math.max(1, ...cities.map((c) => c.value));
  const fill = (v?: number) => (!v ? EMPTY : MAP_STEPS[Math.min(4, Math.floor(Math.sqrt(v / max) * 4.999))]!);
  const count = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? unit[0] : unit[1]}`;

  const zoom = (factor: number) => setView((v) => {
    const k = Math.min(8, Math.max(1, v.k * factor));
    const cx = v.x + W / v.k / 2, cy = v.y + H / v.k / 2;
    return clamp({ k, x: cx - W / k / 2, y: cy - H / k / 2 });
  });
  // Filtering to a country brings it into view; clearing the filter shows the world again.
  const focusKey = `${selected ?? ""}|${shapes ? 1 : 0}`;
  const [focused, setFocused] = useState(focusKey);
  if (focused !== focusKey) {
    setFocused(focusKey);
    const shape = selected ? shapes?.find((s) => s.a2 === selected) : null;
    if (!shape) setView({ k: 1, x: 0, y: 0 });
    else {
      const [x0, y0, x1, y1] = shape.box;
      // Countries that cross the date line (Russia, Fiji) span the whole map: leave those zoomed out.
      const k = x1 - x0 > W * 0.8 ? 1 : Math.min(6, Math.max(1, 0.5 / Math.max((x1 - x0) / W, (y1 - y0) / H)));
      setView(clamp({ k, x: (x0 + x1) / 2 - W / k / 2, y: (y0 + y1) / 2 - H / k / 2 }));
    }
  }

  const hover = (e: React.PointerEvent, text: string) => {
    if (drag.current?.moved) return;
    const r = box.current!.getBoundingClientRect();
    setTip({ x: Math.min(e.clientX - r.left + 14, r.width - 230), y: e.clientY - r.top + 14, text });
  };

  return (
    <div ref={box} className="relative select-none" onPointerLeave={() => setTip(null)}>
      <svg
        viewBox={`${view.x} ${view.y} ${W / view.k} ${H / view.k}`} role="img"
        aria-label={`World map by ${mode === "countries" ? "country" : "city"}. The same numbers are in the list beside it.`}
        className={view.k > 1 ? "w-full cursor-grab touch-none active:cursor-grabbing" : "w-full"}
        onPointerDown={(e) => { if (view.k > 1) { drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; (e.currentTarget as Element).setPointerCapture(e.pointerId); } }}
        onPointerMove={(e) => {
          const d = drag.current; if (!d) return;
          const scale = (W / view.k) / box.current!.clientWidth;
          if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) { d.moved = true; setTip(null); }
          setView((v) => clamp({ k: v.k, x: d.vx - (e.clientX - d.x) * scale, y: d.vy - (e.clientY - d.y) * scale }));
        }}
        onPointerUp={() => { const d = drag.current; setTimeout(() => { if (drag.current === d) drag.current = null; }, 0); }}
      >
        {!shapes ? <text x={W / 2} y={H / 2} textAnchor="middle" fill="var(--muted-foreground)" fontSize="16">Loading map…</text> : null}
        {shapes?.map((s) => {
          const v = s.a2 ? byA2.get(s.a2) : undefined;
          const on = Boolean(s.a2 && s.a2 === selected);
          const pick = () => { if (!drag.current?.moved && v && s.a2) onPickCountry?.(s.a2); };
          return (
            <path
              key={s.id} d={s.d} fill={mode === "countries" ? fill(v) : EMPTY}
              stroke={on ? "var(--foreground)" : "var(--card)"} strokeWidth={(on ? 1.6 : 0.6) / Math.sqrt(view.k)} vectorEffect="non-scaling-stroke"
              className={v && onPickCountry && mode === "countries" ? "cursor-pointer outline-none transition-opacity hover:opacity-75 focus-visible:opacity-60" : "outline-none"}
              tabIndex={v && onPickCountry && mode === "countries" ? 0 : undefined}
              role={v && onPickCountry && mode === "countries" ? "button" : undefined}
              aria-label={v && mode === "countries" ? `${countryLabel(s.a2)}: ${count(v)}. Filter to this country.` : undefined}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } }}
              onPointerMove={(e) => hover(e, `${s.a2 ? countryLabel(s.a2) : s.name}: ${v ? count(v) : `no ${unit[1]}`}`)}
              onClick={mode === "countries" ? pick : undefined}
            />
          );
        })}
        {shapes && mode === "cities" ? [...cities].reverse().map((c) => {
          const p = projection([c.lon, c.lat]);
          if (!p) return null;
          const r = (3.5 + Math.sqrt(c.value / cityMax) * 11) / Math.sqrt(view.k);
          return (
            <circle
              key={`${c.city}|${c.country}`} cx={p[0]} cy={p[1]} r={r} fill="var(--primary)" fillOpacity={0.7} stroke="var(--card)" strokeWidth={1.2} vectorEffect="non-scaling-stroke"
              className={onPickCity ? "cursor-pointer hover:fill-opacity-100" : undefined}
              onPointerMove={(e) => hover(e, `${c.city}, ${countryLabel(c.country)}: ${count(c.value)}`)}
              onClick={() => { if (!drag.current?.moved) onPickCity?.(c); }}
            />
          );
        }) : null}
      </svg>

      {tip ? <div className="pointer-events-none absolute z-10 max-w-56 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs font-medium shadow-md" style={{ left: Math.max(0, tip.x), top: tip.y }}>{tip.text}</div> : null}

      <div className="absolute right-2 top-2 flex flex-col overflow-hidden rounded-md border border-border bg-card shadow-sm">
        <button type="button" onClick={() => zoom(1.6)} disabled={view.k >= 8} aria-label="Zoom in" className="grid size-8 place-items-center hover:bg-accent disabled:opacity-40"><Plus className="size-4" /></button>
        <button type="button" onClick={() => zoom(1 / 1.6)} disabled={view.k <= 1} aria-label="Zoom out" className="grid size-8 place-items-center border-t border-border hover:bg-accent disabled:opacity-40"><Minus className="size-4" /></button>
        <button type="button" onClick={() => setView({ k: 1, x: 0, y: 0 })} disabled={view.k === 1} aria-label="Reset map" className="grid size-8 place-items-center border-t border-border hover:bg-accent disabled:opacity-40"><RotateCcw className="size-3.5" /></button>
      </div>

      {mode === "countries" ? (
        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground" aria-hidden>
          <span>Fewer</span>{MAP_STEPS.map((c) => <i key={c} className="h-2 w-6 rounded-sm" style={{ background: c }} />)}<span>More</span>
        </div>
      ) : <p className="mt-1 text-[11px] text-muted-foreground">Bigger dot, more {unit[1]}. Positions are approximate, to the nearest city.</p>}
    </div>
  );
}
