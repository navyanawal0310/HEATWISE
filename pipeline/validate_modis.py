"""Legacy MODIS extraction wrapper delegating to side-effect-free investigate_modis."""

from __future__ import annotations

from pipeline.investigate_modis import run_modis_validation


if __name__ == "__main__":
    run_modis_validation(force=True)
