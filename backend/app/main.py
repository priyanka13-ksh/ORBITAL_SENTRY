from pydantic import BaseModel
from app.briefing import generate_operator_briefing

from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from typing import Optional

from app.noaa_client import (
    classify_g_scale,
    get_hourly_telemetry,
    get_latest_xray,
    get_recent_alerts,
)
from app.forecaster import KpForecaster, load_json_artifact
from app.satellites import get_propagated_satellites

app = FastAPI(
    title="Orbital Sentry API",
    description="Real-time Space Weather Intelligence, ML Kp Forecasting & Satellite Risk Engine",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

forecaster = KpForecaster()


@app.get("/api/health")
def health_check():
    return {
        "status": "operational",
        "service": "Orbital Sentry",
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/telemetry/live")
def live_telemetry():
    """Live NOAA SWPC telemetry + LightGBM +3h/+6h/+12h Kp forecast + recent alerts."""
    try:
        hourly = get_hourly_telemetry()
        latest = hourly.iloc[-1]
        forecasts = forecaster.predict_from_hourly(hourly)
        xray = get_latest_xray()
        alerts = get_recent_alerts(limit=6)

        current_kp = round(float(latest["kp"]), 2)
        peak_forecast_kp = max(current_kp, *forecasts.values())
        g_scale, g_label = classify_g_scale(peak_forecast_kp)

        # Last 24 hours of telemetry for dashboard time-series charts
        history = []
        for ts, row in hourly.tail(24).iterrows():
            history.append({
                "timestamp": ts.isoformat(),
                "kp": round(float(row["kp"]), 2),
                "bz_gsm": round(float(row["bz_gsm"]), 2),
                "speed": round(float(row["speed"]), 1),
                "density": round(float(row["density"]), 2),
            })

        return {
            "timestamp_utc": hourly.index[-1].isoformat(),
            "current": {
                "kp": current_kp,
                "bz_gsm": round(float(latest["bz_gsm"]), 2),
                "bx_gsm": round(float(latest["bx_gsm"]), 2),
                "by_gsm": round(float(latest["by_gsm"]), 2),
                "speed_kms": round(float(latest["speed"]), 1),
                "density_cm3": round(float(latest["density"]), 2),
                "temperature_k": round(float(latest["temperature"]), 0),
                "xray_flux": xray["flux"],
                "flare_class": xray["flare_class"],
            },
            "scales": {
                "g_scale": g_scale,
                "g_label": g_label,
                "r_scale": xray["r_scale"],
            },
            "forecast": forecasts,
            "history_24h": history,
            "alerts": alerts,
        }
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Telemetry ingestion error: {exc}")


@app.get("/api/satellites")
def tracked_satellites(
    kp_override: Optional[float] = Query(default=None, ge=0.0, le=9.0),
    flare_override: Optional[str] = Query(default=None),
):
    """
    Live SGP4 satellite positions and orbit-specific risk scores.
    Pass kp_override (e.g., 9.0) during May 2024 Storm Replay mode.
    """
    try:
        if kp_override is not None:
            effective_kp = kp_override
            flare_class = flare_override or ("X5.8" if kp_override >= 8 else "M3.0" if kp_override >= 6 else "C2.0")
        else:
            hourly = get_hourly_telemetry()
            forecasts = forecaster.predict_from_hourly(hourly)
            effective_kp = max(float(hourly.iloc[-1]["kp"]), forecasts["kp_pred_3h"])
            flare_class = get_latest_xray()["flare_class"]

        sats = get_propagated_satellites(effective_kp, flare_class)
        summary = {
            "total": len(sats),
            "critical": sum(1 for s in sats if s["risk_level"] == "CRITICAL"),
            "high": sum(1 for s in sats if s["risk_level"] == "HIGH"),
            "elevated": sum(1 for s in sats if s["risk_level"] == "ELEVATED"),
            "low": sum(1 for s in sats if s["risk_level"] == "LOW"),
        }
        return {
            "effective_kp": round(effective_kp, 2),
            "flare_class": flare_class,
            "summary": summary,
            "satellites": sats,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Satellite propagation error: {exc}")


@app.get("/api/replay/may2024")
def may_2024_storm_replay():
    """Real telemetry + unseen model predictions from the May 2024 G5 Gannon Storm."""
    try:
        records = load_json_artifact("may_2024_replay.json")
        return {
            "event_name": "May 2024 G5 Geomagnetic Storm (Gannon Storm)",
            "total_hours": len(records),
            "records": records,
        }
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.get("/api/model/metrics")
def model_metrics():
    """Phase 1 benchmark results (LightGBM vs. Persistence Baseline)."""
    try:
        return load_json_artifact("metrics.json")
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    
class BriefingRequest(BaseModel):
    mode: str = "live"
    kp: float
    kp_pred_3h: float
    kp_pred_6h: float
    kp_pred_12h: float
    bz_gsm: float
    speed_kms: float
    density_cm3: float
    flare_class: str = "B1.0"
    total_satellites: int = 50
    critical_count: int = 0
    high_count: int = 0


@app.post("/api/briefing")
def operator_briefing(req: BriefingRequest):
    """Generate a tactical space-weather operator briefing (Gemini LLM with deterministic fallback)."""
    return generate_operator_briefing(req.model_dump())
