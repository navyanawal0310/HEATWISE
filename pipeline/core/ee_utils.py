"""Earth Engine initialization, retry, and safe FeatureCollection extraction helpers."""

from __future__ import annotations

import logging
import time
from typing import Any, Callable, Dict, List, Optional, TypeVar

from pipeline.config import EE_MAX_RETRIES, EE_PROJECT, EE_RETRY_BACKOFF_S

T = TypeVar("T")
_logger = logging.getLogger("heatwise.ee")
_initialized_project: Optional[str] = None


def init_ee(project: str = EE_PROJECT, force: bool = False) -> None:
    """Initialize Earth Engine lazily (idempotent)."""
    global _initialized_project
    import ee

    if _initialized_project == project and not force:
        return

    def _do_init() -> None:
        ee.Initialize(project=project)

    retry_call(_do_init, label=f"ee.Initialize({project})")
    _initialized_project = project


def retry_call(
    fn: Callable[[], T],
    max_retries: int = EE_MAX_RETRIES,
    backoff_s: float = EE_RETRY_BACKOFF_S,
    label: str = "EE operation",
) -> T:
    """Execute a callable with exponential backoff on transient errors."""
    last_exc: Optional[BaseException] = None
    for attempt in range(1, max_retries + 1):
        try:
            return fn()
        except Exception as exc:  # pragma: no cover - network dependent
            last_exc = exc
            if attempt == max_retries:
                _logger.error("%s failed after %d attempts: %s", label, attempt, exc)
                raise
            wait = backoff_s * (2 ** (attempt - 1))
            _logger.warning(
                "%s failed (attempt %d/%d): %s — retrying in %.1fs",
                label,
                attempt,
                max_retries,
                exc,
                wait,
            )
            time.sleep(wait)
    assert last_exc is not None
    raise last_exc


def fc_to_records(fc: Any, label: str = "FeatureCollection.getInfo") -> List[Dict[str, Any]]:
    """Fetch feature properties from an Earth Engine FeatureCollection with retries."""
    info = retry_call(lambda: fc.getInfo(), label=label)
    features = info.get("features", [])
    return [f.get("properties", {}) for f in features]


def reduce_regions_to_records(
    image: Any,
    collection: Any,
    reducer: Any,
    scale: float,
    crs: str,
    tile_scale: int = 4,
    label: str = "reduceRegions",
) -> List[Dict[str, Any]]:
    """Run EE reduceRegions and return a list of property dictionaries."""
    reduced = image.reduceRegions(
        collection=collection,
        reducer=reducer,
        scale=scale,
        crs=crs,
        tileScale=tile_scale,
    )
    return fc_to_records(reduced, label=label)
