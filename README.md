# Orbital Sentry

**AI Space Weather Intelligence & Satellite Risk Monitor**

Orbital Sentry ingests live NOAA SWPC solar wind telemetry and CelesTrak orbital catalogs, forecasts planetary geomagnetic activity (`Kp`) up to 12 hours ahead with LightGBM, propagates 50 real-world satellites in 3D via SGP4, and translates storm conditions into actionable domain advisories.

* **Live Dashboard:** https://orbital-sentry.vercel.app
* **Live API:** https://orbital-sentry.onrender.com
* **Interactive API Docs (Swagger):** https://orbital-sentry.onrender.com/docs

## Key Features

* **Real-Time Telemetry & Alerts:** Streams planetary Kp index, IMF GSM magnetic field (`Bx`, `By`, `Bz`), solar wind speed/density/temperature, GOES X-ray flux/flare class, and active NOAA SWPC alerts (including `ALTEF3` and geomagnetic `G`-scale bulletins).
* **Multi-Horizon AI Forecasting:** Predicts geomagnetic `Kp` at **+3h**, **+6h**, and **+12h** using LightGBM regression models served via FastAPI.
* **3D Orbital Risk Monitor:** Propagates a 50-satellite fleet across **LEO**, **MEO**, and **GEO** regimes using SGP4, with orbital-regime filtering, per-satellite risk scoring, and clickable threat inspection.
* **Resilient TLE Caching:** Combines CelesTrak live TLE fetching (`3s` connect / `4s` read timeout) with a bundled `tle_cache.json` stale-cache fallback and 10-minute backoff so cloud deployments remain responsive under upstream rate limits.
* **May 2024 G5 Storm Replay:** Scrub through 144 hourly records from the **May 2024 G5 Geomagnetic Storm (Gannon Storm)** to inspect predicted vs. actual Kp evolution and spacecraft stress across storm peak (`Kp 9.00`, `X5.8`).
* **Automated Operator Briefing:** Synthesizes telemetry and forecast context across four operational domains (**LEO Drag & Tracking**, **MEO GNSS / Navigation**, **GEO Spacecraft Charging**, and **HF & Polar Comms**) using a built-in **Physics Rules Engine** (with optional Gemini LLM support via environment variables).
* **Solar Corona Context:** Displays extreme ultraviolet (193 Å / 195 Å) solar corona imagery alongside 24-hour `Kp + AI`, `IMF Bz`, and solar wind trend charts.

## System Architecture

```mermaid
flowchart LR
    subgraph Sources["External Data & Archives"]
        NOAA["NOAA SWPC Live Feeds"]
        CT["CelesTrak TLE Catalog"]
        G5["May 2024 G5 Archive (144 hrs)"]
    end

    subgraph Backend["FastAPI Backend (Render / Docker)"]
        API["REST API (Uvicorn)"]
        ML["LightGBM Models (+3h/+6h/+12h)"]
        SGP4["SGP4 Propagator + tle_cache.json"]
        BRIEF["Briefing Engine (Physics Rules / Optional Gemini)"]
    end

    subgraph Frontend["React + Vite Dashboard (Vercel)"]
        GLOBE["3D Orbital Risk Monitor"]
        CHARTS["Forecast & Telemetry Charts"]
        PANEL["Automated Operator Briefing"]
    end

    NOAA --> API
    CT --> SGP4
    G5 --> API
    API --> ML
    API --> SGP4
    API --> BRIEF
    API --> GLOBE
    API --> CHARTS
    API --> PANEL
