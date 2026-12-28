import json
import joblib
import numpy as np
import pandas as pd
from pathlib import Path
from typing import Any, Dict

ROOT_DIR = Path(__file__).resolve().parents[2]
ARTIFACTS_DIR = ROOT_DIR / "ml_artifacts"


def engineer_features(data: pd.DataFrame) -> pd.DataFrame:
    """Identical physics-based feature pipeline used during Phase 1 training."""
    f = data.copy()

    f["bt"] = np.sqrt(f["bx_gsm"] ** 2 + f["by_gsm"] ** 2 + f["bz_gsm"] ** 2)
    f["bz_south"] = np.minimum(f["bz_gsm"], 0.0).abs()
    f["ey_coupling"] = (f["speed"] * f["bz_south"]) / 1000.0
    f["p_dyn"] = 1.6726e-6 * f["density"] * (f["speed"] ** 2)
    f["log_temp"] = np.log1p(f["temperature"].clip(lower=0))

    for w in [3, 6, 12, 24]:
        f[f"bz_south_mean_{w}h"] = f["bz_south"].rolling(w).mean()
        f[f"bz_south_max_{w}h"] = f["bz_south"].rolling(w).max()
        f[f"ey_mean_{w}h"] = f["ey_coupling"].rolling(w).mean()
        f[f"speed_mean_{w}h"] = f["speed"].rolling(w).mean()
        f[f"speed_max_{w}h"] = f["speed"].rolling(w).max()
        f[f"bt_mean_{w}h"] = f["bt"].rolling(w).mean()
        f[f"p_dyn_max_{w}h"] = f["p_dyn"].rolling(w).max()
        f[f"kp_mean_{w}h"] = f["kp"].rolling(w).mean()
        f[f"kp_max_{w}h"] = f["kp"].rolling(w).max()

    f["speed_diff_3h"] = f["speed"] - f["speed"].shift(3)
    f["bt_diff_3h"] = f["bt"] - f["bt"].shift(3)
    f["kp_diff_3h"] = f["kp"] - f["kp"].shift(3)

    doy = f.index.dayofyear
    f["doy_sin"] = np.sin(2 * np.pi * doy / 365.25)
    f["doy_cos"] = np.cos(2 * np.pi * doy / 365.25)

    return f


class KpForecaster:
    def __init__(self) -> None:
        model_path = ARTIFACTS_DIR / "kp_forecaster.joblib"
        if not model_path.exists():
            raise FileNotFoundError(
                f"Model file not found at {model_path}. "
                "Place kp_forecaster.joblib from Phase 1 into the ml_artifacts folder."
            )
        bundle = joblib.load(model_path)
        self.models = bundle["models"]
        self.feature_cols = bundle["feature_cols"]
        self.horizons = bundle["horizons"]
        self.metrics = bundle.get("metrics", {})

    def predict_from_hourly(self, hourly_df: pd.DataFrame) -> Dict[str, float]:
        feat_df = engineer_features(hourly_df).ffill().bfill()
        latest_row = feat_df[self.feature_cols].iloc[[-1]]

        forecasts: Dict[str, float] = {}
        for h in self.horizons:
            pred = float(self.models[f"kp_{h}h"].predict(latest_row)[0])
            forecasts[f"kp_pred_{h}h"] = round(float(np.clip(pred, 0.0, 9.0)), 2)
        return forecasts


def load_json_artifact(filename: str) -> Any:
    path = ARTIFACTS_DIR / filename
    if not path.exists():
        raise FileNotFoundError(f"Artifact not found: {path}")
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)
