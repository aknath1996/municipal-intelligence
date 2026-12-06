"use client";

import { useEffect, useRef } from "react";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { LeadProject } from "@/lib/validators";
import { priorityLabel } from "@/lib/priority";

// OpenFreeMap: free public tiles, no API key, no cookies. Attribution is shown by MapLibre.
const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const DALLAS_CENTER: [number, number] = [-96.797, 32.7767];

const PIN_COLOR: Record<string, string> = {
  Hot: "#059669",
  Strong: "#0284c7",
  Possible: "#64748b",
  Low: "#94a3b8",
};

interface LeadMapProps {
  leads: LeadProject[];
  selectedId: string | null;
  onSelect: (projectId: string) => void;
}

export function LeadMap({ leads, selectedId, onSelect }: LeadMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const maplibre = await import("maplibre-gl");
      if (cancelled || !container.current || map.current) return;
      // Served from public/ (copied by scripts/copy-maplibre-worker.mjs before dev/build).
      maplibre.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      const created = new maplibre.Map({
        container: container.current,
        style: STYLE_URL,
        center: DALLAS_CENTER,
        zoom: 10,
        cooperativeGestures: true,
      });
      created.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
      map.current = created;
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const maplibre = await import("maplibre-gl");
      // Wait for the map created in the first effect.
      for (let i = 0; i < 50 && !map.current && !cancelled; i++) await new Promise((r) => setTimeout(r, 50));
      if (cancelled || !map.current) return;

      markers.current.forEach((m) => m.remove());
      markers.current = [];
      const placed = leads.filter((l) => l.latitude !== null && l.longitude !== null);
      const bounds = new maplibre.LngLatBounds();

      for (const lead of placed) {
        const selected = lead.project_id === selectedId;
        const el = document.createElement("button");
        el.type = "button";
        el.setAttribute("aria-label", `${lead.title}, priority ${lead.priority}`);
        el.style.cssText = `width:${selected ? 22 : 16}px;height:${selected ? 22 : 16}px;border-radius:9999px;border:2px solid white;box-shadow:0 1px 4px rgba(0,0,0,.35);cursor:pointer;background:${PIN_COLOR[priorityLabel(lead.priority)]};${selected ? "outline:3px solid #0f172a;" : ""}`;
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          onSelectRef.current(lead.project_id);
        });
        const lngLat: [number, number] = [lead.longitude as number, lead.latitude as number];
        markers.current.push(new maplibre.Marker({ element: el }).setLngLat(lngLat).addTo(map.current));
        bounds.extend(lngLat);
      }
      if (placed.length > 1 && !selectedId) map.current.fitBounds(bounds, { padding: 48, maxZoom: 13, duration: 0 });
    })();
    return () => {
      cancelled = true;
    };
  }, [leads, selectedId]);

  return (
    <div
      ref={container}
      className="h-[420px] w-full overflow-hidden rounded-xl border border-slate-200 sm:h-[520px]"
      role="region"
      aria-label="Map of jobs"
    />
  );
}
