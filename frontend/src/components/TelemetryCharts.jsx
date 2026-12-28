import { useState } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";

function formatHour(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, "0")}:00`;
}

export default function TelemetryCharts({ historyData, forecast, mode }) {
  const [tab, setTab] = useState("kp");

  const kpSeries = [
    ...historyData.map((pt) => ({
      time: formatHour(pt.timestamp),
      actual: pt.kp,
      predicted: null,
    })),
  ];

  if (historyData.length > 0 && forecast) {
    const last = historyData[historyData.length - 1];
    // Anchor line visually from last observed Kp into ML forecast horizons
    kpSeries[kpSeries.length - 1] = {
      ...kpSeries[kpSeries.length - 1],
      predicted: last.kp,
    };
    kpSeries.push(
      { time: "+3h AI", actual: null, predicted: forecast.kp_pred_3h },
      { time: "+6h AI", actual: null, predicted: forecast.kp_pred_6h },
      { time: "+12h AI", actual: null, predicted: forecast.kp_pred_12h }
    );
  }

  const windSeries = historyData.map((pt) => ({
    time: formatHour(pt.timestamp),
    bz: pt.bz_gsm,
    speed: pt.speed,
  }));

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-semibold tracking-wider text-slate-100 uppercase">
            {tab === "kp"
              ? "AI Kp Forecast & Geomagnetic Trend"
              : tab === "bz"
              ? "Interplanetary Magnetic Field (Bz GSM)"
              : "Solar Wind Bulk Speed"}
          </h3>
          <p className="text-xs text-slate-400">
            {mode === "replay"
              ? "May 2024 G5 Storm Replay · Unseen test-set LightGBM predictions"
              : "Last 24h UTC NOAA RTSW + LightGBM +3h/+6h/+12h forecast"}
          </p>
        </div>

        <div className="flex gap-1">
          {[
            { id: "kp", label: "Kp + AI" },
            { id: "bz", label: "IMF Bz" },
            { id: "speed", label: "Wind Speed" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition ${
                tab === t.id
                  ? "bg-sky-500/20 text-sky-300 border border-sky-500/50"
                  : "bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {tab === "kp" ? (
            <ComposedChart data={kpSeries} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="time" stroke="#64748b" tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 9]} ticks={[0, 3, 5, 7, 9]} stroke="#64748b" tick={{ fontSize: 11 }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  border: "1px solid #334155",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <ReferenceLine
                y={5}
                stroke="#f59e0b"
                strokeDasharray="4 4"
                label={{ value: "G1 Storm (Kp 5)", fill: "#f59e0b", fontSize: 10, position: "insideTopRight" }}
              />
              <Area
                type="monotone"
                dataKey="actual"
                name="Observed Kp"
                stroke="#38bdf8"
                fill="#0284c7"
                fillOpacity={0.22}
                strokeWidth={2}
                connectNulls
              />
              <Line
                type="monotone"
                dataKey="predicted"
                name="AI Forecast Kp"
                stroke="#f43f5e"
                strokeWidth={2.5}
                strokeDasharray="5 4"
                dot={{ r: 4, fill: "#f43f5e" }}
                connectNulls
              />
            </ComposedChart>
          ) : tab === "bz" ? (
            <ComposedChart data={windSeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="time" stroke="#64748b" tick={{ fontSize: 11 }} />
              <YAxis stroke="#64748b" tick={{ fontSize: 11 }} unit=" nT" />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  border: "1px solid #334155",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <ReferenceLine y={0} stroke="#475569" />
              <ReferenceLine
                y={-10}
                stroke="#ef4444"
                strokeDasharray="4 4"
                label={{ value: "Southward Storm Driver (-10 nT)", fill: "#ef4444", fontSize: 10, position: "insideBottomRight" }}
              />
              <Area
                type="monotone"
                dataKey="bz"
                name="IMF Bz (nT)"
                stroke="#a855f7"
                fill="#7e22ce"
                fillOpacity={0.22}
                strokeWidth={2}
              />
            </ComposedChart>
          ) : (
            <ComposedChart data={windSeries} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="time" stroke="#64748b" tick={{ fontSize: 11 }} />
              <YAxis stroke="#64748b" tick={{ fontSize: 11 }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  border: "1px solid #334155",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <ReferenceLine
                y={600}
                stroke="#f97316"
                strokeDasharray="4 4"
                label={{ value: "High-Speed Stream (600 km/s)", fill: "#f97316", fontSize: 10, position: "insideTopRight" }}
              />
              <Area
                type="monotone"
                dataKey="speed"
                name="Wind Speed (km/s)"
                stroke="#10b981"
                fill="#059669"
                fillOpacity={0.22}
                strokeWidth={2}
              />
            </ComposedChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
