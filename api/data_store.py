"""Read-only cached loader for precomputed HEATWISE analytical outputs.

No Earth Engine calls are ever made from the API runtime.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Dict, List, Optional

import pandas as pd

from pipeline.config import DATASET_MANIFEST_PATH, PROCESSED_DIR


def _clean_value(v: Any) -> Any:
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    if hasattr(v, "item"):
        val = v.item()
        if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
            return None
        return val
    return v


def _clean_record(rec: Dict[str, Any]) -> Dict[str, Any]:
    return {k: _clean_value(v) for k, v in rec.items()}


class HeatwiseDataStore:
    """In-memory read-only store initialized lazily from precomputed disk outputs."""

    def __init__(self, processed_dir: Path = PROCESSED_DIR, manifest_path: Path = DATASET_MANIFEST_PATH) -> None:
        self.processed_dir = processed_dir
        self.manifest_path = manifest_path
        self._loaded = False

        self.master_df: Optional[pd.DataFrame] = None
        self.historical_df: Optional[pd.DataFrame] = None
        self.interventions_df: Optional[pd.DataFrame] = None
        self.sensitivity_df: Optional[pd.DataFrame] = None
        self.era5_seasonal_df: Optional[pd.DataFrame] = None
        self.hotspot_80_df: Optional[pd.DataFrame] = None
        self.modis_daily_strict_df: Optional[pd.DataFrame] = None
        self.hotspot_summary: Dict[str, Any] = {}
        self.validation_metrics: Dict[str, Any] = {}
        self.spot_checks: Dict[str, Any] = {}
        self.spot_checks_rows_df: Optional[pd.DataFrame] = None
        self.modis_robust_stats: Dict[str, Any] = {}
        self.priority_sensitivity_summary: Dict[str, Any] = {}
        self.optimization_scenarios: Dict[str, Any] = {}
        self.manifest: Dict[str, Any] = {}
        self.geojson_data: Dict[str, Any] = {}

    def _read_csv_if_exists(self, filename: str) -> Optional[pd.DataFrame]:
        p = self.processed_dir / filename
        if p.exists() and p.stat().st_size > 10:
            return pd.read_csv(p)
        return None

    def _read_json_if_exists(self, path: Path) -> Dict[str, Any]:
        if path.exists() and path.stat().st_size > 2:
            with path.open("r", encoding="utf-8") as fh:
                return json.load(fh)
        return {}

    def load(self, force: bool = False) -> None:
        if self._loaded and not force:
            return
        self.master_df = self._read_csv_if_exists("ward_master_2025.csv")
        self.historical_df = self._read_csv_if_exists("ward_historical_2022_2026.csv")
        self.interventions_df = self._read_csv_if_exists("intervention_recommendations.csv")
        self.sensitivity_df = self._read_csv_if_exists("priority_sensitivity.csv")
        self.era5_seasonal_df = self._read_csv_if_exists("era5_land_seasonal_summary_2022_2026.csv")
        self.hotspot_80_df = self._read_csv_if_exists("ward_hotspot_sensitivity_80.csv")
        if self.hotspot_80_df is None:
            self.hotspot_80_df = self._read_csv_if_exists("ward_hotspot_persistence_80.csv")
        self.modis_daily_strict_df = self._read_csv_if_exists("modis_daily_validation_strict_2025.csv")
        if self.modis_daily_strict_df is None:
            self.modis_daily_strict_df = self._read_csv_if_exists("modis_daily_validation.csv")

        self.hotspot_summary = self._read_json_if_exists(self.processed_dir / "hotspot_sensitivity_summary.json")
        self.validation_metrics = self._read_json_if_exists(self.processed_dir / "validation_metrics.json")
        self.spot_checks = self._read_json_if_exists(self.processed_dir / "spatial_spot_checks_summary.json")
        self.spot_checks_rows_df = self._read_csv_if_exists("spatial_spot_checks_25_wards.csv")
        self.modis_robust_stats = self._read_json_if_exists(self.processed_dir / "modis_robust_stats_2025.json")
        self.priority_sensitivity_summary = self._read_json_if_exists(self.processed_dir / "priority_sensitivity_summary.json")
        self.optimization_scenarios = self._read_json_if_exists(self.processed_dir / "optimization_scenarios.json")
        self.manifest = self._read_json_if_exists(self.manifest_path)
        self.geojson_data = self._read_json_if_exists(self.processed_dir / "ward_master_2025.geojson")
        self._loaded = True

    def availability(self) -> Dict[str, bool]:
        self.load()
        return {
            "ward_master_2025": self.master_df is not None,
            "ward_historical_2022_2026": self.historical_df is not None,
            "intervention_recommendations": self.interventions_df is not None,
            "priority_sensitivity": self.sensitivity_df is not None,
            "era5_seasonal": self.era5_seasonal_df is not None,
            "hotspot_sensitivity": bool(self.hotspot_summary),
            "validation_metrics": bool(self.validation_metrics),
            "geojson": bool(self.geojson_data),
            "manifest": bool(self.manifest),
        }

    def ward_summary_dict(self, row: pd.Series) -> Dict[str, Any]:
        return _clean_record({
            "ward_id": int(row["ward_id"]),
            "ward_name": str(row["ward_name"]),
            "area_km2": row.get("area_km2"),
            "lst_c_mean": row.get("LST_C_mean"),
            "lst_c_p90": row.get("LST_C_p90"),
            "ndvi_primary": row.get("ndvi_primary"),
            "ndvi_primary_source": row.get("ndvi_primary_source"),
            "estimated_population": row.get("estimated_population"),
            "population_density": row.get("population_density"),
            "built_up_fraction": row.get("built_up_fraction"),
            "hotspot_persistence_pct": row.get("hotspot_persistence_pct"),
            "priority_score": row.get("priority_score"),
            "priority_rank": int(row["priority_rank"]) if pd.notna(row.get("priority_rank")) else None,
            "priority_category": row.get("priority_category"),
            "data_quality_score": row.get("data_quality_score"),
            "uncertainty_flags": row.get("uncertainty_flags"),
            "eligible": bool(row["eligible"]) if pd.notna(row.get("eligible")) else None,
        })

    def get_ward_row(self, ward_id: int) -> Optional[pd.Series]:
        self.load()
        if self.master_df is None:
            return None
        match = self.master_df[self.master_df["ward_id"] == ward_id]
        if match.empty:
            return None
        return match.iloc[0]

    def get_ward_attributes(self, ward_id: int) -> Optional[Dict[str, Any]]:
        row = self.get_ward_row(ward_id)
        if row is None:
            return None
        return _clean_record(row.to_dict())

    def get_modis_daily_records(self) -> List[Dict[str, Any]]:
        self.load()
        if self.modis_daily_strict_df is None:
            return []
        return [_clean_record(r) for r in self.modis_daily_strict_df.to_dict("records")]

    def get_era5_seasonal_records(self) -> List[Dict[str, Any]]:
        self.load()
        if self.era5_seasonal_df is None:
            return []
        return [_clean_record(r) for r in self.era5_seasonal_df.to_dict("records")]
