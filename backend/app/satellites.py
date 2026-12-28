import json
import math
import time
import httpx
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List
from sgp4.api import Satrec, jday

CACHE_FILE = Path(__file__).resolve().parent / "tle_cache.json"
TLE_CACHE_TTL_SECONDS = 6 * 3600  # 6-hour disk cache to respect CelesTrak rate limits

CELESTRAK_GROUPS = [
    ("stations", "LEO", 6),    # ISS, Tiangong, etc.
    ("starlink", "LEO", 24),   # Representative Starlink shell
    ("gps-ops", "MEO", 14),    # Operational GPS navigation satellites
    ("goes", "GEO", 8),        # Weather & space-weather geostationary satellites
]


def _parse_tle_text(text: str, default_regime: str, limit: int) -> List[Dict[str, str]]:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    sats = []
    i = 0
    while i + 2 < len(lines) and len(sats) < limit:
        name, l1, l2 = lines[i], lines[i + 1], lines[i + 2]
        if l1.startswith("1 ") and l2.startswith("2 "):
            sats.append({"name": name, "line1": l1, "line2": l2, "group_regime": default_regime})
            i += 3
        else:
            i += 1
    return sats


def load_tle_catalog() -> List[Dict[str, str]]:
    """Load satellite TLEs from disk cache if fresh, otherwise fetch from CelesTrak with stale-cache fallback."""
    now = time.time()
    stale_catalog: List[Dict[str, str]] = []

    if CACHE_FILE.exists():
        try:
            cached = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
            cached_sats = cached.get("satellites") or []
            if cached_sats:
                if (now - cached.get("fetched_at", 0)) < TLE_CACHE_TTL_SECONDS:
                    return cached_sats
                stale_catalog = cached_sats
        except Exception:
            pass

    # If a recent CelesTrak fetch failed, reuse cached TLEs for 10 minutes
    last_fail = getattr(load_tle_catalog, "_last_fail_ts", 0.0)
    if stale_catalog and (now - last_fail) < 600:
        return stale_catalog

    catalog: List[Dict[str, str]] = []
    timeout = httpx.Timeout(4.0, connect=3.0)
    with httpx.Client(timeout=timeout, headers={"User-Agent": "OrbitalSentry/1.0"}) as client:
        for group, regime, limit in CELESTRAK_GROUPS:
            url = f"https://celestrak.org/NORAD/elements/gp.php?GROUP={group}&FORMAT=tle"
            try:
                resp = client.get(url)
                resp.raise_for_status()
                catalog.extend(_parse_tle_text(resp.text, regime, limit))
            except Exception:
                # Bail out quickly if CelesTrak is unreachable and we have cached TLEs
                if stale_catalog and not catalog:
                    break
                continue

    if catalog and (not stale_catalog or len(catalog) >= int(len(stale_catalog) * 0.8)):
        load_tle_catalog._last_fail_ts = 0.0
        CACHE_FILE.write_text(
            json.dumps({"fetched_at": now, "satellites": catalog}, indent=2),
            encoding="utf-8",
        )
        return catalog

    if stale_catalog:
        load_tle_catalog._last_fail_ts = now
        return stale_catalog

    return catalog


    # Fall back to expired cache if CelesTrak is momentarily unreachable
    if CACHE_FILE.exists():
        return json.loads(CACHE_FILE.read_text(encoding="utf-8")).get("satellites", [])
    return []


def _eci_to_geodetic(r_km: tuple, jd: float, fr: float) -> tuple:
    """Convert SGP4 TEME position vector (km) into (lat_deg, lon_deg, alt_km)."""
    x, y, z = r_km
    d = (jd - 2451545.0) + fr
    gmst = math.radians((280.46061837 + 360.98564736629 * d) % 360.0)

    x_ecef = x * math.cos(gmst) + y * math.sin(gmst)
    y_ecef = -x * math.sin(gmst) + y * math.cos(gmst)
    z_ecef = z

    lon = math.degrees(math.atan2(y_ecef, x_ecef))
    lat = math.degrees(math.atan2(z_ecef, math.hypot(x_ecef, y_ecef)))
    alt_km = math.sqrt(x_ecef**2 + y_ecef**2 + z_ecef**2) - 6371.0
    return round(lat, 3), round(lon, 3), round(alt_km, 1)


def _classify_orbit(alt_km: float, fallback: str) -> str:
    if alt_km < 2000:
        return "LEO"
    if alt_km < 30000:
        return "MEO"
    if alt_km >= 30000:
        return "GEO"
    return fallback


def compute_orbit_risk(regime: str, kp: float, lat: float, flare_class: str) -> Dict[str, Any]:
    """
    Translate space weather telemetry into an actionable 0-100 risk score
    tailored to the physics of each orbital regime.
    """
    kp_norm = min(max(kp, 0.0), 9.0) / 9.0
    high_lat_bonus = 12.0 if abs(lat) >= 55.0 and kp >= 4.0 else 0.0
    flare_bonus = 18.0 if flare_class.startswith("X") else 9.0 if flare_class.startswith("M") else 0.0

    if regime == "LEO":
        # Thermospheric heating & atmospheric drag scale steeply above Kp 5
        score = (kp_norm ** 1.45) * 85.0 + high_lat_bonus + flare_bonus * 0.4
        threat = "Thermospheric Drag & Orbit Decay" if kp >= 5 else "Nominal Atmospheric Drag"
    elif regime == "MEO":
        # Ionospheric scintillation & Total Electron Content (TEC) GPS degradation
        score = (kp_norm ** 1.3) * 75.0 + high_lat_bonus + flare_bonus * 0.7
        threat = "Ionospheric Scintillation & GPS Drift" if kp >= 5 or flare_bonus > 0 else "Nominal Navigation Lock"
    else:  # GEO
        # Surface and deep-dielectric spacecraft charging during substorms & flares
        score = (kp_norm ** 1.35) * 78.0 + flare_bonus * 1.1
        threat = "Surface & Deep-Dielectric Charging" if kp >= 5 or flare_bonus > 0 else "Nominal Plasma Environment"

    score = round(min(max(score, 5.0), 99.0), 1)
    if score >= 75:
        level = "CRITICAL"
    elif score >= 50:
        level = "HIGH"
    elif score >= 28:
        level = "ELEVATED"
    else:
        level = "LOW"

    return {"risk_score": score, "risk_level": level, "primary_threat": threat}


def get_propagated_satellites(effective_kp: float, flare_class: str = "B1.0") -> List[Dict[str, Any]]:
    """Propagate all tracked satellites to current UTC time and attach risk assessments."""
    catalog = load_tle_catalog()
    now = datetime.now(timezone.utc)
    jd, fr = jday(now.year, now.month, now.day, now.hour, now.minute, now.second + now.microsecond / 1e6)

    results = []
    for entry in catalog:
        try:
            sat = Satrec.twoline2rv(entry["line1"], entry["line2"])
            err, r_km, _ = sat.sgp4(jd, fr)
            if err != 0:
                continue
            lat, lon, alt_km = _eci_to_geodetic(r_km, jd, fr)
            regime = _classify_orbit(alt_km, entry["group_regime"])
            risk = compute_orbit_risk(regime, effective_kp, lat, flare_class)

            results.append({
                "name": entry["name"],
                "norad_id": int(sat.satnum),
                "regime": regime,
                "lat": lat,
                "lon": lon,
                "alt_km": alt_km,
                **risk,
            })
        except Exception:
            continue

    return results
