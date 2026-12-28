import time
import httpx
import numpy as np
import pandas as pd
from typing import Any, Dict, List, Tuple

NOAA_URLS = {
    "plasma": "https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json",
    "mag": "https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json",
    "kp": "https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json",
    "xrays": "https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json",
    "alerts": "https://services.swpc.noaa.gov/products/alerts.json",
}

CACHE_TTL_SECONDS = 300  # Refresh live NOAA feeds every 5 minutes
_cache: Dict[str, Tuple[float, Any]] = {}


def _fetch_json(key: str) -> Any:
    now = time.time()
    if key in _cache and (now - _cache[key][0]) < CACHE_TTL_SECONDS:
        return _cache[key][1]

    with httpx.Client(timeout=20.0, headers={"User-Agent": "OrbitalSentry/1.0"}) as client:
        resp = client.get(NOAA_URLS[key])
        resp.raise_for_status()
        data = resp.json()

    _cache[key] = (now, data)
    return data


def _swpc_to_df(raw: list) -> pd.DataFrame:
    """Safely parse both list-of-dicts and header-row list-of-lists from NOAA SWPC."""
    if not raw:
        return pd.DataFrame()
    if isinstance(raw[0], dict):
        df = pd.DataFrame(raw)
    else:
        df = pd.DataFrame(raw[1:], columns=raw[0])
    df.columns = [str(c).strip().lower() for c in df.columns]
    return df


def _filter_active_source(df: pd.DataFrame) -> pd.DataFrame:
    """RTSW feeds can contain multiple spacecraft; prefer rows marked active=True."""
    if "active" in df.columns:
        active_df = df[df["active"] == True]  # noqa: E712
        if not active_df.empty:
            return active_df.copy()
    return df


def _pick_col(df: pd.DataFrame, candidates: List[str]) -> pd.Series:
    for name in candidates:
        if name in df.columns:
            return pd.to_numeric(df[name], errors="coerce")
    return pd.Series(np.nan, index=df.index)


def classify_xray_flare(flux: float) -> Tuple[str, str]:
    """Map GOES 1-8 Angstrom X-ray flux (W/m^2) to flare class and NOAA R-scale."""
    if flux is None or np.isnan(flux) or flux <= 0:
        return "A0.0", "R0"
    if flux >= 1e-4:
        val = flux / 1e-4
        r_scale = "R5" if val >= 20 else "R4" if val >= 10 else "R3"
        return f"X{val:.1f}", r_scale
    if flux >= 1e-5:
        val = flux / 1e-5
        r_scale = "R2" if val >= 5 else "R1"
        return f"M{val:.1f}", r_scale
    if flux >= 1e-6:
        return f"C{flux / 1e-6:.1f}", "R0"
    if flux >= 1e-7:
        return f"B{flux / 1e-7:.1f}", "R0"
    return f"A{flux / 1e-8:.1f}", "R0"


def classify_g_scale(kp: float) -> Tuple[str, str]:
    """Map planetary Kp index to official NOAA Geomagnetic Storm Scale (G0-G5)."""
    if kp >= 9.0:
        return "G5", "Extreme Storm"
    if kp >= 8.0:
        return "G4", "Severe Storm"
    if kp >= 7.0:
        return "G3", "Strong Storm"
    if kp >= 6.0:
        return "G2", "Moderate Storm"
    if kp >= 5.0:
        return "G1", "Minor Storm"
    return "G0", "Quiet / Unsettled"


def get_hourly_telemetry() -> pd.DataFrame:
    """
    Fetch and merge live NOAA RTSW plasma, IMF (GSM), and planetary Kp data,
    resampled to clean 1-hour bins matching the Phase 1 OMNI2 training schema.
    """
    plasma_df = _filter_active_source(_swpc_to_df(_fetch_json("plasma")))
    mag_df = _filter_active_source(_swpc_to_df(_fetch_json("mag")))
    kp_df = _swpc_to_df(_fetch_json("kp"))

    for frame in (plasma_df, mag_df, kp_df):
        frame["timestamp"] = pd.to_datetime(frame["time_tag"], utc=True, errors="coerce")
        frame.dropna(subset=["timestamp"], inplace=True)
        frame.set_index("timestamp", inplace=True)
        frame.sort_index(inplace=True)

    plasma_clean = pd.DataFrame(
        {
            "density": _pick_col(plasma_df, ["proton_density", "density"]),
            "speed": _pick_col(plasma_df, ["proton_speed", "speed"]),
            "temperature": _pick_col(plasma_df, ["proton_temperature", "temperature"]),
        },
        index=plasma_df.index,
    )

    mag_clean = pd.DataFrame(
        {
            "bx_gsm": _pick_col(mag_df, ["bx_gsm"]),
            "by_gsm": _pick_col(mag_df, ["by_gsm"]),
            "bz_gsm": _pick_col(mag_df, ["bz_gsm"]),
        },
        index=mag_df.index,
    )

    kp_clean = pd.DataFrame(
        {
            "kp": _pick_col(kp_df, ["kp", "kp_index"]),
        },
        index=kp_df.index,
    )

    # Resample 1-minute RTSW telemetry and 3-hour Kp to hourly UTC bins
    plasma_h = plasma_clean.resample("1h").mean()
    mag_h = mag_clean.resample("1h").mean()
    kp_h = kp_clean.resample("1h").ffill()

    # Keep the overlapping window anchored to the latest solar wind telemetry
    merged = mag_h.join(plasma_h, how="outer").join(kp_h, how="left").sort_index()
    merged = merged.interpolate(method="linear", limit=6).ffill().bfill()

    # Safety fallback in case a single sensor channel is fully offline
    defaults = {
        "bx_gsm": 0.0,
        "by_gsm": 0.0,
        "bz_gsm": 0.0,
        "density": 5.0,
        "speed": 400.0,
        "temperature": 100000.0,
        "kp": 2.0,
    }
    return merged.fillna(defaults)


def get_latest_xray() -> Dict[str, Any]:
    """Return latest GOES primary 0.1-0.8nm (1-8 Angstrom) X-ray flux and flare class."""
    try:
        raw = _fetch_json("xrays")
        df = pd.DataFrame(raw)
        if df.empty:
            return {"flux": 0.0, "flare_class": "A0.0", "r_scale": "R0", "timestamp": None}

        if "energy" in df.columns:
            primary = df[df["energy"] == "0.1-0.8nm"]
            if not primary.empty:
                df = primary

        latest = df.iloc[-1]
        flux = float(latest.get("flux", 0.0))
        flare_class, r_scale = classify_xray_flare(flux)
        return {
            "flux": flux,
            "flare_class": flare_class,
            "r_scale": r_scale,
            "timestamp": latest.get("time_tag"),
        }
    except Exception:
        return {"flux": 0.0, "flare_class": "A0.0", "r_scale": "R0", "timestamp": None}


def get_recent_alerts(limit: int = 8) -> List[Dict[str, Any]]:
    """Return the most recent NOAA SWPC space weather alerts."""
    try:
        raw = _fetch_json("alerts")
        alerts = []
        for item in raw[:limit]:
            msg = str(item.get("message", "")).strip()
            first_line = next((line.strip() for line in msg.splitlines() if line.strip()), "Space Weather Bulletin")
            alerts.append({
                "product_id": item.get("product_id", "SWPC"),
                "issue_datetime": item.get("issue_datetime"),
                "headline": first_line,
                "message": msg[:450],
            })
        return alerts
    except Exception:
        return []
