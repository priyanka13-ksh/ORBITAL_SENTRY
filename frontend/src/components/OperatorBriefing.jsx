import { Bot, RefreshCw, ShieldCheck, AlertTriangle } from "lucide-react";

const SEVERITY_STYLES = {
  CRITICAL: "border-red-500/50 bg-red-500/15 text-red-300",
  WARNING: "border-orange-500/50 bg-orange-500/15 text-orange-300",
  WATCH: "border-yellow-500/50 bg-yellow-500/15 text-yellow-300",
  NOMINAL: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
};

export default function OperatorBriefing({ briefing, loading, onGenerate, mode }) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-400">
            <Bot className="w-4 h-4"/>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-100">
                Automated Operator Briefing
              </h3>
              {briefing && (
                <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-mono uppercase text-slate-300">
                  {briefing.engine === "gemini_llm" ? "Gemini LLM" : "Physics Rules Engine"}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Translates {mode === "replay" ? "May 2024 G5 Replay" : "live NOAA + AI forecast"} telemetry into orbital advisories
            </p>
          </div>
        </div>

        <button
          onClick={onGenerate}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Analyzing..." : briefing ? "Refresh Briefing" : "Generate Briefing"}
        </button>
      </div>

      {!briefing ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/40 p-4 text-xs text-slate-400">
          Click <span className="text-sky-300 font-semibold">Generate Briefing</span> to synthesize a tactical mission summary across LEO, MEO, GEO, and HF/Polar comms for the current timeline state.
        </div>
      ) : (
        <div className="space-y-3">
          <p className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3.5 text-xs sm:text-sm leading-relaxed text-slate-200">
            {briefing.summary}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {briefing.advisories.map((item) => (
              <div
                key={item.domain}
                className="rounded-xl border border-slate-800/80 bg-slate-900/50 p-3 flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-200 truncate">
                    {item.domain}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold font-mono shrink-0 ${
                      SEVERITY_STYLES[item.severity] || SEVERITY_STYLES.NOMINAL
                    }`}
                  >
                    {item.severity === "NOMINAL" ? (
                      <ShieldCheck className="w-3 h-3"/>
                    ) : (
                      <AlertTriangle className="w-3 h-3"/>
                    )}
                    {item.severity}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400">{item.action}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
