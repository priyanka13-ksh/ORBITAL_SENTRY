const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

async function fetchJson(path) {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`API ${res.status}:${errText}`);
  }
  return res.json();
}

export const api = {
  getLiveTelemetry: () => fetchJson("/api/telemetry/live"),
  getSatellites: (kpOverride = null, flareOverride = null) => {
    const params = new URLSearchParams();
    if (kpOverride !== null && kpOverride !== undefined) {
      params.set("kp_override", Number(kpOverride).toFixed(2));
    }
    if (flareOverride) {
      params.set("flare_override", flareOverride);
    }
    const qs = params.toString();
    return fetchJson(`/api/satellites${qs ? `?${qs}` : ""}`); }, getMay2024Replay: () => fetchJson("/api/replay/may2024"), getModelMetrics: () => fetchJson("/api/model/metrics"), generateBriefing: async (payload) => { const res = await fetch(`${API_BASE}/api/briefing`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`API ${res.status}:${errText}`);
    }
    return res.json();
  },
};
