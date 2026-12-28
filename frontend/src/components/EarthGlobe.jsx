import { useEffect, useMemo, useRef, useState } from "react";
import Globe from "react-globe.gl";
import { RotateCw, Pause, Crosshair } from "lucide-react";

const RISK_COLORS = {
  CRITICAL: "#ef4444",
  HIGH: "#f97316",
  ELEVATED: "#eab308",
  LOW: "#22c55e",
};

function scaleAltitude(altKm, regime) {
  if (regime === "LEO") return 0.08 + Math.min(altKm, 2000) / 30000;
  if (regime === "MEO") return 0.24;
  return 0.4; // GEO
}

export default function EarthGlobe({
  satellites,
  selectedSat,
  onSelectSat,
  regimeFilter,
  onRegimeFilterChange,
  summary,
}) {
  const containerRef = useRef(null);
  const globeRef = useRef(null);
  const [size, setSize] = useState({ width: 640, height: 460 });
  const [autoRotate, setAutoRotate] = useState(true);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setSize({ width: Math.floor(width), height: Math.floor(height) });
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!globeRef.current) return;
    const controls = globeRef.current.controls();
    if (controls) {
      controls.autoRotate = autoRotate;
      controls.autoRotateSpeed = 0.5;
    }
  }, [autoRotate]);

  useEffect(() => {
    if (globeRef.current) {
      globeRef.current.pointOfView({ lat: 20, lng: 75, altitude: 2.35 }, 900);
    }
  }, []);

  const filteredSats = useMemo(() => {
    const base =
      regimeFilter === "ALL"
        ? satellites
        : satellites.filter((s) => s.regime === regimeFilter);
    return base.map((s) => ({
      ...s,
      _isSelected: selectedSat?.norad_id === s.norad_id,
    }));
  }, [satellites, regimeFilter, selectedSat?.norad_id]);

  const criticalRings = useMemo(
    () =>
      filteredSats
        .filter((s) => s.risk_level === "CRITICAL" || s.risk_level === "HIGH")
        .slice(0, 12),
    [filteredSats]
  );

  return (
    <div className="relative flex flex-col rounded-2xl border border-slate-800 bg-slate-950/90 overflow-hidden shadow-2xl">
      {/* Globe Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-3 bg-slate-900/60">
        <div>
          <h2 className="text-sm font-semibold tracking-wider text-slate-100 uppercase">
            3D Orbital Risk Monitor
          </h2>
          <p className="text-xs text-slate-400">
            Live SGP4 propagation · Click any orbiting dot to inspect threat telemetry
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {["ALL", "LEO", "MEO", "GEO"].map((r) => (
            <button
              key={r}
              onClick={() => onRegimeFilterChange(r)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                regimeFilter === r
                  ? "bg-sky-500/20 text-sky-300 border border-sky-500/50"
                  : "bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200"
              }`}
            >
              {r}
            </button>
          ))}
          <button
            onClick={() => setAutoRotate((v) => !v)}
            title={autoRotate ? "Pause rotation" : "Resume rotation"}
            className="ml-1 p-1.5 rounded-md border border-slate-800 bg-slate-900 text-slate-300 hover:text-sky-300 cursor-pointer"
          >
            {autoRotate ? <Pause className="w-3.5 h-3.5" /> : <RotateCw className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* 3D Canvas Area */}
      <div ref={containerRef} className="relative w-full h-[440px] md:h-[490px] bg-[#020617]">
        <Globe
          ref={globeRef}
          width={size.width}
          height={size.height}
          backgroundColor="rgba(2, 6, 23, 1)"
          globeImageUrl="https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg"
          atmosphereColor="#38bdf8"
          atmosphereAltitude={0.18}
          rendererConfig={{ antialias: true, powerPreference: "default" }}
          htmlElementsData={filteredSats}
          htmlLat="lat"
          htmlLng="lon"
          htmlAltitude={(d) => scaleAltitude(d.alt_km, d.regime)}
          htmlElement={(d) => {
            const color = RISK_COLORS[d.risk_level] || "#38bdf8";
            const el = document.createElement("button");
            el.type = "button";
            const px = d._isSelected ? 14 : d.regime === "GEO" ? 10 : 8;
            el.style.width = `${px}px`;
            el.style.height = `${px}px`;
            el.style.borderRadius = "9999px";
            el.style.backgroundColor = color;
            el.style.border = d._isSelected ? "2px solid #ffffff" : "1px solid rgba(15,23,42,0.85)";
            el.style.boxShadow = d._isSelected
              ? `0 0 14px ${color}, 0 0 22px #38bdf8`
              : `0 0 8px ${color}`;
            el.style.cursor = "pointer";
            el.style.pointerEvents = "auto";
            el.style.padding = "0";
            el.title = `${d.name} (${d.regime}) · ${d.risk_level} ${d.risk_score}/100 · ${d.primary_threat}`;
            el.onclick = () => {
              onSelectSat(d);
              if (globeRef.current) {
                globeRef.current.pointOfView({ lat: d.lat, lng: d.lon, altitude: 1.9 }, 700);
              }
            };
            return el;
          }}
          ringsData={criticalRings}
          ringLat="lat"
          ringLng="lon"
          ringAltitude={(d) => scaleAltitude(d.alt_km, d.regime)}
          ringColor={(d) => () => RISK_COLORS[d.risk_level]}
          ringMaxRadius={3.2}
          ringPropagationSpeed={1.8}
          ringRepeatPeriod={1400}
        />

        {/* Risk Summary Legend Overlay */}
        <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-1.5">
          {[
            { label: "CRITICAL", count: summary?.critical ?? 0, dot: "bg-red-500" },
            { label: "HIGH", count: summary?.high ?? 0, dot: "bg-orange-500" },
            { label: "ELEVATED", count: summary?.elevated ?? 0, dot: "bg-yellow-400" },
            { label: "LOW", count: summary?.low ?? 0, dot: "bg-emerald-500" },
          ].map((item) => (
            <div
              key={item.label}
              className="flex items-center gap-1.5 rounded-full border border-slate-800/90 bg-slate-950/85 px-2.5 py-1 text-[11px] backdrop-blur-sm"
            >
              <span className={`h-2 w-2 rounded-full ${item.dot}`} />
              <span className="text-slate-400">{item.label}</span>
              <span className="font-mono font-semibold text-slate-100">{item.count}</span>
            </div>
          ))}
        </div>

        {/* Selected Spacecraft Inspector Overlay */}
        {selectedSat && (
          <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-96 rounded-xl border border-sky-500/40 bg-slate-950/90 p-3.5 backdrop-blur-md shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs text-sky-400 font-mono">
                  <Crosshair className="w-3.5 h-3.5" />
                  NORAD #{selectedSat.norad_id} · {selectedSat.regime}
                </div>
                <div className="text-sm font-bold text-white mt-0.5">{selectedSat.name}</div>
              </div>
              <button
                onClick={() => onSelectSat(null)}
                className="text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg bg-slate-900/90 p-2">
                <div className="text-[10px] text-slate-400">ALTITUDE</div>
                <div className="font-mono font-semibold text-slate-100 whitespace-nowrap">
                  {selectedSat.alt_km} km
                </div>
              </div>
              <div className="rounded-lg bg-slate-900/90 p-2">
                <div className="text-[10px] text-slate-400">LAT / LON</div>
                <div className="font-mono text-[11px] font-semibold text-slate-100 whitespace-nowrap">
                  {selectedSat.lat.toFixed(1)}°, {selectedSat.lon.toFixed(1)}°
                </div>
              </div>
              <div className="rounded-lg bg-slate-900/90 p-2">
                <div className="text-[10px] text-slate-400">RISK</div>
                <div
                  className="font-mono font-bold whitespace-nowrap"
                  style={{ color: RISK_COLORS[selectedSat.risk_level] }}
                >
                  {selectedSat.risk_score}/100
                </div>
              </div>
            </div>
            <div className="mt-2 text-xs text-slate-300">
              <span className="text-slate-500">Primary Threat: </span>
              {selectedSat.primary_threat}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
