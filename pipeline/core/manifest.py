"""Dataset provenance manifest and version tracking."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from pipeline.config import DATASET_MANIFEST_PATH, PIPELINE_VERSION, PROJECT_ROOT
from pipeline.core.io_utils import read_json, sha256_file, stable_param_hash, write_json


def _rel_path(path: Path) -> str:
    try:
        return path.resolve().relative_to(PROJECT_ROOT.resolve()).as_posix()
    except ValueError:
        return path.as_posix()


def load_manifest(path: Path = DATASET_MANIFEST_PATH) -> Dict[str, Any]:
    """Load existing dataset manifest or return a fresh skeleton."""
    if path.exists():
        return read_json(path)
    return {
        "schema_version": "1.0",
        "pipeline_version": PIPELINE_VERSION,
        "updated_at_utc": datetime.now(timezone.utc).isoformat(),
        "datasets": {},
    }


def register_dataset(
    dataset_key: str,
    file_path: Path,
    source: str,
    processing_params: Optional[Dict[str, Any]] = None,
    record_count: Optional[int] = None,
    crs: Optional[str] = None,
    temporal_coverage: Optional[str] = None,
    spatial_resolution: Optional[str] = None,
    notes: Optional[str] = None,
    license_info: Optional[str] = None,
    version: Optional[str] = None,
    manifest_path: Path = DATASET_MANIFEST_PATH,
) -> Dict[str, Any]:
    """Register or update a dataset entry in data/manifests/dataset_manifest.json."""
    manifest = load_manifest(manifest_path)
    now_iso = datetime.now(timezone.utc).isoformat()
    params = processing_params or {}

    entry: Dict[str, Any] = {
        "dataset_key": dataset_key,
        "path": _rel_path(file_path),
        "source": source,
        "version": version or PIPELINE_VERSION,
        "recorded_at_utc": now_iso,
        "file_exists": file_path.exists(),
        "file_size_bytes": file_path.stat().st_size if file_path.exists() else None,
        "sha256": sha256_file(file_path) if file_path.exists() else None,
        "record_count": record_count,
        "crs": crs,
        "temporal_coverage": temporal_coverage,
        "spatial_resolution": spatial_resolution,
        "license": license_info,
        "param_hash": stable_param_hash(params) if params else None,
        "processing_params": params,
        "notes": notes,
    }
    manifest["pipeline_version"] = PIPELINE_VERSION
    manifest["updated_at_utc"] = now_iso
    manifest.setdefault("datasets", {})[dataset_key] = entry
    write_json(manifest_path, manifest)
    return entry


def list_missing_datasets(manifest_path: Path = DATASET_MANIFEST_PATH) -> List[str]:
    """Return keys of registered datasets whose files are currently missing."""
    manifest = load_manifest(manifest_path)
    missing: List[str] = []
    for key, meta in manifest.get("datasets", {}).items():
        p = PROJECT_ROOT / meta.get("path", "")
        if not p.exists():
            missing.append(key)
    return missing
