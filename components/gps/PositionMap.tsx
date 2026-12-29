"use client";

import { useEffect, useRef } from "react";
import type * as L from "leaflet";
import "leaflet/dist/leaflet.css";

export function PositionMap({ lat, lon }: { lat: number; lon: number }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.CircleMarker | null>(null);
  const position = useRef<[number, number]>([lat, lon]);
  position.current = [lat, lon];

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((leaflet) => {
      if (cancelled || !container.current) return;
      const instance = leaflet.map(container.current).setView(position.current, 15);
      leaflet.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
      }).addTo(instance);
      marker.current = leaflet.circleMarker(position.current, {
        radius: 9, color: "#fff", weight: 2, fillColor: "#087e83", fillOpacity: 1,
      }).addTo(instance);
      map.current = instance;
    }).catch(() => {});
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  useEffect(() => {
    marker.current?.setLatLng([lat, lon]);
    map.current?.panTo([lat, lon], { animate: false });
  }, [lat, lon]);

  return <div ref={container} role="img" aria-label={`Ferry position at ${lat}, ${lon}`}
    className="relative z-0 h-80 w-full overflow-hidden rounded-xl border border-line bg-slate-100" />;
}
