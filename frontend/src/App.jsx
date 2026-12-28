import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Cpu,
  Flame,
  Gauge,
  History,
  Play,
  Pause,
  Radio,
  RefreshCw,
  Satellite,
  ShieldAlert,
  Wind,
  Zap,
} from "lucide-react";
import { api } from "./api";
import EarthGlobe from "./components/EarthGlobe";
import TelemetryCharts from "./components/TelemetryCharts";
import OperatorBriefing from "./components/OperatorBriefing";

function getGScale(kp) {
  if (kp >= 9) return { scale: "G5", label: "Extreme Storm", badge: "bg-red-500/20 text-red-300 border-red-500/50" };
  if (kp >= 8) return { scale: "G4", label: "Severe Storm", badge: "bg-red-500/20 text-red-300 border-red-500/50" };
  if (kp >= 7) return { scale: "G3", label: "Strong Storm", badge: "bg-orange-500/20 text-orange-300 border-orange-500/50" };
  if (kp >= 6) return { scale: "G2", label: "Moderate Storm", badge: "bg-amber-500/20 text-amber-300 border-amber-500/50" };
  if (kp >= 5) return { scale: "G1", label: "Minor Storm", badge: "bg-yellow-500/20 text-yellow-300 border-yellow-500/50" };
  return { scale: "G0", label: "Quiet / Nominal", badge: "bg-emerald-500/20 text-emerald-300 border-emerald-500/50" };
}

const RISK_BADGE = {
  CRITICAL: "bg-red-500/20 text-red-300 border-red-500/50",
  HIGH: "bg-orange-500/20 text-orange-300 border-orange-500/50",
  ELEVATED: "bg-yellow-500/20 text-yellow-300 border-yellow-500/50",
  LOW: "bg-emerald-500/20 text-emerald-300 border-emerald-500/50",
};

const SUN_SOURCES = [
  "https://sdo.gsfc.nasa.gov/assets/img/latest/latest_512_0193.jpg",
  "https://services.swpc.noaa.gov/images/animations/suvi/primary/195/latest.png",
];

export default function App() {
  const [mode, setMode] = useState("live"); // "live" | "replay"
  const [liveData, setLiveData] = useState(null);
  const [replayData, setReplayData] = useState([]);
  const [replayIdx, setReplayIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const [satPayload, setSatPayload] = useState({ satellites: [], summary: {} });
  const [selectedSat, setSelectedSat] = useState(null);
  const [regimeFilter, setRegimeFilter] = useState("ALL");
  const [metrics, setMetrics] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sunSrcIdx, setSunSrcIdx] = useState(0);

  const [briefing, setBriefing] = useState(null);
  const [briefingLoading, setBriefingLoading] = useState(false);

  // Initial load: Live Telemetry + Satellites + Replay + ML Metrics
  const loadInitial = async () => {
    setLoading(true);
    setError(null);
    try {
      const [live, sats, replay, modelMetrics] = await Promise.all([
        api.getLiveTelemetry(),
        api.getSatellites(),
        api.getMay2024Replay(),
        api.getModelMetrics(),
      ]);
      setLiveData(live);
      setSatPayload(sats);
      setMetrics(modelMetrics);

      const recs = replay.records || [];
      setReplayData(recs);
      // Pre-position replay scrubber 6 hours before peak G5 storm for immediate drama
      const peakIdx = recs.reduce((best, r, i) => (r.kp_current > (recs[best]?.kp_current ?? 0) ? i : best), 0);
      setReplayIdx(Math.max(0, peakIdx - 6));
    } catch (err) {
      setError(err.message || "Unable to connect to Orbital Sentry FastAPI backend.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInitial();
  }, []);

  // Auto-advance timer when Replay Mode is playing
  useEffect(() => {
    if (mode !== "replay" || !isPlaying || replayData.length === 0) return;
    const timer = setInterval(() => {
      setReplayIdx((prev) => (prev + 1) % replayData.length);
    }, 1100);
    return () => clearInterval(timer);
  }, [mode, isPlaying, replayData.length]);

  // Active replay frame
  const activeReplay = replayData[replayIdx] || null;

  // Recompute satellite risk scores whenever mode or replay frame changes (debounced)
  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        if (mode === "replay" && activeReplay) {
          const effKp = Math.max(activeReplay.kp_current, activeReplay.kp_pred_3h);
          const flare = effKp >= 8 ? "X5.8" : effKp >= 6 ? "M4.2" : "C3.5";
          const updated = await api.getSatellites(effKp, flare);
          setSatPayload(updated);
        } else if (mode === "live" && liveData) {
          const updated = await api.getSatellites();
          setSatPayload(updated);
        }
      } catch {
        // Keep last valid satellite frame if transient error occurs
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [mode, replayIdx, activeReplay, liveData]);

  // Unified telemetry view model (seamlessly switches between Live & May 2024 Replay)
  const view = useMemo(() => {
    if (mode === "replay" && activeReplay) {
      const start = Math.max(0, replayIdx - 23);
      const slice = replayData.slice(start, replayIdx + 1).map((r) => ({
        timestamp: r.timestamp,
        kp: r.kp_current,
        bz_gsm: r.bz_gsm,
        speed: r.speed,
        density: r.density,
      }));
      const forecast = {
        kp_pred_3h: activeReplay.kp_pred_3h,
        kp_pred_6h: activeReplay.kp_pred_6h,
        kp_pred_12h: activeReplay.kp_pred_12h,
      };
      const peakKp = Math.max(activeReplay.kp_current, forecast.kp_pred_3h, forecast.kp_pred_6h);
      const g = getGScale(peakKp);
      return {
        timestamp: activeReplay.timestamp,
        kp: activeReplay.kp_current,
        bz: activeReplay.bz_gsm,
        speed: activeReplay.speed,
        density: activeReplay.density,
        flareClass: peakKp >= 8 ? "X5.8" : peakKp >= 6 ? "M4.2" : "C3.5",
        rScale: peakKp >= 8 ? "R3" : peakKp >= 6 ? "R1" : "R0",
        gScale: g,
        forecast,
        history: slice,
      };
    }

    if (!liveData) return null;
    const peakKp = Math.max(
      liveData.current.kp,
      liveData.forecast.kp_pred_3h,
      liveData.forecast.kp_pred_6h,
      liveData.forecast.kp_pred_12h
    );
    return {
      timestamp: liveData.timestamp_utc,
      kp: liveData.current.kp,
      bz: liveData.current.bz_gsm,
      speed: liveData.current.speed_kms,
      density: liveData.current.density_cm3,
      flareClass: liveData.current.flare_class,
      rScale: liveData.scales.r_scale,
      gScale: getGScale(peakKp),
      forecast: liveData.forecast,
      history: liveData.history_24h || [],
    };
  }, [mode, activeReplay, replayData, replayIdx, liveData]);

  const sortedSatellites = useMemo(() => {
    const list =
      regimeFilter === "ALL"
        ? satPayload.satellites
        : satPayload.satellites.filter((s) => s.regime === regimeFilter);
    return [...list].sort((a, b) => b.risk_score - a.risk_score);
  }, [satPayload.satellites, regimeFilter]);

  const jumpToPeak = () => {
    if (!replayData.length) return;
    const peakIdx = replayData.reduce(
      (best, r, i) => (r.kp_current > (replayData[best]?.kp_current ?? 0) ? i : best),
      0
    );
    setReplayIdx(peakIdx);
    setIsPlaying(false);
  };

  const handleGenerateBriefing = async () => {
    if (!view) return;
    setBriefingLoading(true);
    try {
      const res = await api.generateBriefing({
        mode,
        kp: view.kp,
        kp_pred_3h: view.forecast.kp_pred_3h,
        kp_pred_6h: view.forecast.kp_pred_6h,
        kp_pred_12h: view.forecast.kp_pred_12h,
        bz_gsm: view.bz,
        speed_kms: view.speed,
        density_cm3: view.density,
        flare_class: view.flareClass,
        total_satellites: satPayload.summary?.total ?? 50,
        critical_count: satPayload.summary?.critical ?? 0,
        high_count: satPayload.summary?.high ?? 0,
      });
      setBriefing(res);
    } catch {
      setBriefing(null);
    } finally {
      setBriefingLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#030712] text-slate-300 gap-3">
        <Satellite className="w-10 h-10 text-sky-400 animate-pulse" />
        <div className="text-sm font-mono tracking-widest uppercase">Initializing Orbital Sentry Telemetry...</div>
      </div>
    );
  }

  if (error || !view) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#030712] p-6 text-center">
        <AlertTriangle className="w-10 h-10 text-red-400 mb-3" />
        <h1 className="text-lg font-bold text-white">Telemetry Link Offline</h1>
        <p className="text-sm text-slate-400 max-w-md mt-1">{error}</p>
        <p className="text-xs text-slate-500 mt-2 font-mono">
          Verify FastAPI is running on http://127.0.0.1:8000
        </p>
        <button
          onClick={loadInitial}
          className="mt-4 px-4 py-2 rounded-lg bg-sky-500 text-slate-950 font-semibold text-sm hover:bg-sky-400 cursor-pointer"
        >
          Retry Connection
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#030712] text-slate-100 pb-12">
      {/* Top Mission Control Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto max-w-[1440px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-400">
              <Satellite className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-widest text-white uppercase">
                  Orbital Sentry
                </h1>
                <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full border ${view.gScale.badge}`}>
                  {view.gScale.scale} · {view.gScale.label}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-mono">
                AI Space Weather Intelligence &amp; Satellite Risk Monitor · UTC{" "}
                {new Date(view.timestamp).toISOString().slice(0, 16).replace("T", " ")}
              </p>
            </div>
          </div>

          {/* Mode Toggle: Live vs May 2024 G5 Storm Replay */}
          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-slate-800 bg-slate-900 p-1">
              <button
                onClick={() => {
                  setMode("live");
                  setIsPlaying(false);
                }}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  mode === "live"
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${mode === "live" ? "bg-emerald-400 animate-pulse" : "bg-slate-600"}`} />
                LIVE NOAA FEED
              </button>
              <button
                onClick={() => setMode("replay")}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  mode === "replay"
                    ? "bg-red-500/20 text-red-300 border border-red-500/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <History className="w-3.5 h-3.5" />
                MAY 2024 G5 REPLAY
              </button>
            </div>

            {mode === "live" && (
              <button
                onClick={loadInitial}
                title="Refresh Live Feeds"
                className="p-2 rounded-xl border border-slate-800 bg-slate-900 text-slate-300 hover:text-sky-400 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Storm Replay Playback Bar */}
        {mode === "replay" && replayData.length > 0 && (
          <div className="border-t border-red-500/30 bg-red-950/25 px-4 py-2.5">
            <div className="mx-auto max-w-[1440px] flex flex-wrap items-center gap-3">
              <button
                onClick={() => setIsPlaying((p) => !p)}
                className="flex items-center gap-1.5 rounded-lg bg-red-500/20 border border-red-500/50 px-3 py-1 text-xs font-semibold text-red-200 hover:bg-red-500/30 cursor-pointer"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isPlaying ? "Pause" : "Play Storm"}
              </button>
              <button
                onClick={jumpToPeak}
                className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 cursor-pointer"
              >
                Jump to G5 Peak (Kp 9)
              </button>
              <input
                type="range"
                min={0}
                max={replayData.length - 1}
                value={replayIdx}
                onChange={(e) => {
                  setIsPlaying(false);
                  setReplayIdx(Number(e.target.value));
                }}
                className="flex-1 min-w-[180px] accent-red-500 cursor-pointer"
              />
              <span className="font-mono text-xs text-red-200">
                Hour {replayIdx + 1}/{replayData.length} ·{" "}
                {new Date(view.timestamp).toUTCString().slice(5, 22)} UTC
              </span>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-[1440px] px-4 pt-5 space-y-5">
        {/* KPI Telemetry Strip */}
        <section className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <KpiCard
            icon={<Gauge className="w-4 h-4 text-sky-400" />}
            label="Planetary Kp Index"
            value={view.kp.toFixed(2)}
            sub={`NOAA ${view.gScale.scale} · ${view.gScale.label}`}
            highlight={view.kp >= 5 ? "text-red-400" : "text-sky-300"}
          />
          <KpiCard
            icon={<Cpu className="w-4 h-4 text-rose-400" />}
            label="AI Forecast (+3h / +6h / +12h)"
            value={`${view.forecast.kp_pred_3h} / ${view.forecast.kp_pred_6h} / ${view.forecast.kp_pred_12h}`}
            sub="LightGBM multi-horizon Kp"
            highlight={view.forecast.kp_pred_3h >= 5 ? "text-rose-400" : "text-slate-100"}
          />
          <KpiCard
            icon={<Zap className="w-4 h-4 text-purple-400" />}
            label="IMF Bz (GSM)"
            value={`${view.bz.toFixed(1)} nT`}
            sub={view.bz <= -10 ? "Strong southward coupling!" : view.bz < 0 ? "Southward IMF" : "Northward (shielded)"}
            highlight={view.bz <= -10 ? "text-red-400" : view.bz < 0 ? "text-amber-300" : "text-emerald-300"}
          />
          <KpiCard
            icon={<Wind className="w-4 h-4 text-emerald-400" />}
            label="Solar Wind Speed"
            value={`${Math.round(view.speed)} km/s`}
            sub={`Proton density: ${view.density.toFixed(1)} /cm³`}
            highlight={view.speed >= 600 ? "text-orange-400" : "text-emerald-300"}
          />
          <KpiCard
            icon={<Flame className="w-4 h-4 text-amber-400" />}
            label="GOES X-Ray Flare"
            value={view.flareClass}
            sub={`Radio Blackout Scale: ${view.rScale}`}
            highlight={view.flareClass.startsWith("X") ? "text-red-400" : view.flareClass.startsWith("M") ? "text-amber-300" : "text-slate-100"}
          />
        </section>

        {/* Automated Operator Briefing (Phase 4) */}
        <OperatorBriefing
          briefing={briefing}
          loading={briefingLoading}
          onGenerate={handleGenerateBriefing}
          mode={mode}
        />

        {/* Main Center Workspace: 3D Globe + Charts & Live Sun */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7">
            <EarthGlobe
              satellites={satPayload.satellites}
              selectedSat={selectedSat}
              onSelectSat={setSelectedSat}
              regimeFilter={regimeFilter}
              onRegimeFilterChange={setRegimeFilter}
              summary={satPayload.summary}
            />
          </div>

          <div className="lg:col-span-5 flex flex-col gap-5">
            <TelemetryCharts historyData={view.history} forecast={view.forecast} mode={mode} />

            {/* Live Solar Corona Imagery Card */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 flex items-center gap-4 shadow-xl">
              <div className="relative h-28 w-28 shrink-0 rounded-full overflow-hidden border border-amber-500/40 bg-black flex items-center justify-center">
                {sunSrcIdx < SUN_SOURCES.length ? (
                  <img
                    src={SUN_SOURCES[sunSrcIdx]}
                    alt="Live Solar Corona AIA 193A"
                    onError={() => setSunSrcIdx((i) => i + 1)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="h-20 w-20 rounded-full bg-gradient-to-tr from-amber-600 via-orange-400 to-yellow-200 blur-[1px]" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400">
                  <Activity className="w-3.5 h-3.5" />
                  Solar Corona Live Feed
                </div>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Extreme ultraviolet observation (193 Å / 195 Å) tracking coronal holes and active flare regions feeding the Earth-directed solar wind.
                </p>
                <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-mono text-slate-400">
                  <span className="rounded bg-slate-900 px-2 py-0.5 border border-slate-800">
                    Tracked Fleet: {satPayload.summary?.total ?? 0} Sats
                  </span>
                  <span className="rounded bg-slate-900 px-2 py-0.5 border border-slate-800">
                    Eff. Kp: {satPayload.effective_kp ?? view.kp}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Bottom Workspace: Fleet Risk Table + Alerts & ML Benchmarks */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Highest-Risk Tracked Spacecraft Table */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-950/90 overflow-hidden shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 bg-slate-900/50">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-100">
                  Satellite Risk Assessment Matrix ({sortedSatellites.length})
                </h3>
              </div>
              <span className="text-xs text-slate-400">Click row to lock globe</span>
            </div>
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-900 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5">Spacecraft</th>
                    <th className="px-3 py-2.5">Orbit</th>
                    <th className="px-3 py-2.5">Altitude</th>
                    <th className="px-3 py-2.5">Risk Score</th>
                    <th className="px-4 py-2.5">Operational Threat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {sortedSatellites.map((sat) => (
                    <tr
                      key={sat.norad_id}
                      onClick={() => setSelectedSat(sat)}
                      className={`cursor-pointer transition hover:bg-slate-900/80 ${
                        selectedSat?.norad_id === sat.norad_id ? "bg-sky-500/10" : ""
                      }`}
                    >
                      <td className="px-4 py-2.5 font-medium text-slate-100">{sat.name}</td>
                      <td className="px-3 py-2.5 font-mono text-sky-300">{sat.regime}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-300">{sat.alt_km} km</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold font-mono ${
                            RISK_BADGE[sat.risk_level]
                          }`}
                        >
                          {sat.risk_level} · {sat.risk_score}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-400">{sat.primary_threat}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right Column: ML Evaluation Benchmarks + Live NOAA Alerts */}
          <div className="lg:col-span-5 flex flex-col gap-5">
            {metrics && (
              <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 shadow-xl">
                <div className="flex items-center gap-2 mb-3">
                  <Cpu className="w-4 h-4 text-sky-400" />
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-100">
                    LightGBM Forecast Validation (2024–2025 Unseen Test Set)
                  </h3>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  {["kp_3h", "kp_6h", "kp_12h"].map((key) => {
                    const m = metrics[key];
                    if (!m) return null;
                    return (
                      <div key={key} className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
                        <div className="text-[11px] font-mono text-sky-400 uppercase">
                          +{key.replace("kp_", "")} Horizon
                        </div>
                        <div className="text-lg font-bold font-mono text-white mt-0.5">
                          {m.rmse_ml} <span className="text-[10px] text-slate-400 font-normal">RMSE</span>
                        </div>
                        <div className="text-[11px] font-semibold text-emerald-400">
                          {m.rmse_improvement_pct >= 0 ? "+" : ""}
                          {m.rmse_improvement_pct}% vs baseline
                        </div>
                        <div className="text-[10px] text-slate-400 mt-1">
                          Storm RMSE: {m.storm_rmse_ml}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 flex-1 shadow-xl">
              <div className="flex items-center gap-2 mb-3">
                <Radio className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-100">
                  Live NOAA SWPC Bulletins
                </h3>
              </div>
              <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                {(liveData?.alerts || []).map((a, idx) => (
                  <div key={idx} className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
                    <div className="flex items-center justify-between text-[10px] font-mono text-amber-400">
                      <span>{a.product_id}</span>
                      <span className="text-slate-500">{a.issue_datetime?.slice(0, 16)}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-100 mt-1">{a.headline}</div>
                    <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">{a.message}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

function KpiCard({ icon, label, value, sub, highlight }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-3.5 shadow-lg">
      <div className="flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">{label}</span>
        {icon}
      </div>
      <div className={`mt-1.5 text-xl font-bold font-mono ${highlight}`}>{value}</div>
      <div className="mt-0.5 text-[11px] text-slate-400 truncate">{sub}</div>
    </div>
  );
}
