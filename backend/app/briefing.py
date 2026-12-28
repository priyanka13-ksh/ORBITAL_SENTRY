import os
import httpx
from typing import Any, Dict, List
from dotenv import load_dotenv

load_dotenv()


def _build_advisories(
    kp: float,
    peak_kp: float,
    bz: float,
    speed: float,
    flare_class: str,
) -> List[Dict[str, str]]:
    """Deterministic space-weather threshold rules for each operational domain."""
    is_x_flare = flare_class.startswith("X")
    is_m_flare = flare_class.startswith("M")

    # LEO: Thermospheric expansion & drag
    if peak_kp >= 7:
        leo = ("CRITICAL", "Severe thermospheric drag spike expected. Pause routine orbit-raising maneuvers and tighten ephemeris tracking intervals.")
    elif peak_kp >= 5:
        leo = ("WARNING", "Elevated upper-atmosphere drag. Monitor decay rates for sub-500 km assets and adjust collision-screening covariance.")
    elif bz <= -8 or speed >= 600:
        leo = ("WATCH", "Southward IMF or fast solar wind may trigger minor drag increases over the next 6–12 hours.")
    else:
        leo = ("NOMINAL", "Standard thermospheric density; proceed with planned LEO station-keeping and payload operations.")

    # MEO: Ionospheric scintillation & GNSS drift
    if peak_kp >= 8 or is_x_flare:
        meo = ("CRITICAL", "Strong ionospheric scintillation and TEC surges. Flag dual-frequency fallback and anticipate high-latitude GPS/GNSS lock loss.")
    elif peak_kp >= 5 or is_m_flare:
        meo = ("WATCH", "Moderate GNSS positioning drift likely near polar and equatorial crests. Cross-check precision timing feeds.")
    else:
        meo = ("NOMINAL", "Stable ionospheric electron content; GNSS timing and navigation accuracy remain within nominal bounds.")

    # GEO: Surface & deep-dielectric charging
    if peak_kp >= 7 or is_x_flare:
        geo = ("WARNING", "Elevated energetic electron flux increases surface and deep-dielectric charging risk. Defer non-essential mode transitions.")
    elif peak_kp >= 5 or is_m_flare:
        geo = ("WATCH", "Substorm particle injections possible around local midnight sector. Audit housekeeping telemetry for anomalies.")
    else:
        geo = ("NOMINAL", "Benign plasma charging environment across the geostationary belt.")

    # HF & Polar Comms
    if is_x_flare or peak_kp >= 8:
        hf = ("CRITICAL", "Wide-area dayside HF radio blackout and polar cap absorption possible. Reroute critical aviation/maritime comms via SATCOM.")
    elif is_m_flare or peak_kp >= 5:
        hf = ("WATCH", "Intermittent high-latitude HF attenuation and auroral absorption windows possible.")
    else:
        hf = ("NOMINAL", "HF propagation and polar communication corridors are clear.")

    return [
        {"domain": "LEO Drag & Tracking", "severity": leo[0], "action": leo[1]},
        {"domain": "MEO GNSS / Navigation", "severity": meo[0], "action": meo[1]},
        {"domain": "GEO Spacecraft Charging", "severity": geo[0], "action": geo[1]},
        {"domain": "HF & Polar Comms", "severity": hf[0], "action": hf[1]},
    ]


def _rule_summary(payload: Dict[str, Any], peak_kp: float, g_scale: str) -> str:
    mode_label = "May 2024 G5 Replay" if payload.get("mode") == "replay" else "Live NOAA telemetry"
    kp = payload["kp"]
    bz = payload["bz_gsm"]
    speed = payload["speed_kms"]
    flare = payload["flare_class"]
    crit = payload.get("critical_count", 0)
    high = payload.get("high_count", 0)
    total = payload.get("total_satellites", 50)

    if peak_kp >= 7:
        outlook = (
            f"Active severe geomagnetic disturbance ({g_scale} tier) detected on {mode_label}. "
            f"With current Kp at {kp:.2f} (projected peak {peak_kp:.2f}), IMF Bz at {bz:.1f} nT, "
            f"solar wind at {speed:.0f} km/s, and flare class {flare}, {crit + high} of {total} tracked "
            f"spacecraft face HIGH or CRITICAL operational stress. Shift mission operations to storm-watch posture."
        )
    elif peak_kp >= 5:
        outlook = (
            f"Minor-to-moderate storm conditions ({g_scale}) indicated on {mode_label}. "
            f"Current Kp is {kp:.2f} with forecast peak {peak_kp:.2f}, IMF Bz at {bz:.1f} nT, "
            f"and wind speed {speed:.0f} km/s ({flare} X-ray flux). {crit + high} of {total} tracked assets "
            f"show elevated exposure; prioritize LEO drag and high-latitude GNSS monitoring."
        )
    else:
        outlook = (
            f"Nominal geomagnetic conditions ({g_scale}) across {mode_label}. "
            f"Current Kp holds at {kp:.2f} with AI forecasts peaking at {peak_kp:.2f}, "
            f"IMF Bz at {bz:.1f} nT, solar wind at {speed:.0f} km/s, and {flare} X-ray background. "
            f"All {total} tracked spacecraft remain within low-risk envelopes ({crit} critical, {high} high)."
        )
    return outlook


def _try_gemini_summary(payload: Dict[str, Any], peak_kp: float, g_scale: str) -> str | None:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    model_id = os.getenv("GEMINI_MODEL", "").strip()
    if not api_key or not model_id:
        return None

    prompt = (
        "You are an orbital space-weather mission officer writing a concise 3-sentence tactical briefing. "
        "Be concrete, neutral, and strictly grounded in the provided telemetry (no bullet points, no markdown):\n"
        f"- Mode: {payload.get('mode')}\n"
        f"- Current Kp: {payload['kp']:.2f}, Peak Forecast Kp: {peak_kp:.2f} ({g_scale})\n"
        f"- Forecast (+3h / +6h / +12h): {payload['kp_pred_3h']} / {payload['kp_pred_6h']} / {payload['kp_pred_12h']}\n"
        f"- IMF Bz (GSM): {payload['bz_gsm']:.1f} nT\n"
        f"- Solar Wind Speed: {payload['speed_kms']:.0f} km/s, Density: {payload['density_cm3']:.1f} /cm^3\n"
        f"- GOES Flare Class: {payload['flare_class']}\n"
        f"- Fleet Status: {payload.get('critical_count', 0)} CRITICAL, {payload.get('high_count', 0)} HIGH out of {payload.get('total_satellites', 50)} tracked satellites."
    )

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent?key={api_key}"
    try:
        with httpx.Client(timeout=12.0) as client:
            resp = client.post(
                url,
                json={"contents": [{"parts": [{"text": prompt}]}]},
            )
            resp.raise_for_status()
            data = resp.json()
            text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
            return text if text else None
    except Exception:
        return None


def generate_operator_briefing(payload: Dict[str, Any]) -> Dict[str, Any]:
    peak_kp = max(
        float(payload["kp"]),
        float(payload["kp_pred_3h"]),
        float(payload["kp_pred_6h"]),
        float(payload["kp_pred_12h"]),
    )
    if peak_kp >= 9:
        g_scale = "G5"
    elif peak_kp >= 8:
        g_scale = "G4"
    elif peak_kp >= 7:
        g_scale = "G3"
    elif peak_kp >= 6:
        g_scale = "G2"
    elif peak_kp >= 5:
        g_scale = "G1"
    else:
        g_scale = "G0"

    llm_text = _try_gemini_summary(payload, peak_kp, g_scale)
    if llm_text:
        summary = llm_text
        engine = "gemini_llm"
    else:
        summary = _rule_summary(payload, peak_kp, g_scale)
        engine = "rule_engine"

    advisories = _build_advisories(
        kp=float(payload["kp"]),
        peak_kp=peak_kp,
        bz=float(payload["bz_gsm"]),
        speed=float(payload["speed_kms"]),
        flare_class=str(payload["flare_class"]),
    )

    return {
        "g_scale": g_scale,
        "peak_kp": round(peak_kp, 2),
        "engine": engine,
        "summary": summary,
        "advisories": advisories,
    }
