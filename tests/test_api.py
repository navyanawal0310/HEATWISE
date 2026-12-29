"""Automated tests for all 11 FastAPI endpoints, schemas, and error handling."""

from __future__ import annotations

from fastapi.testclient import TestClient

from api.main import app

client = TestClient(app)


def test_health_and_metadata():
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["wards_loaded"] == 225

    m = client.get("/api/v1/metadata")
    assert m.status_code == 200
    mb = m.json()
    assert mb["ward_count"] == 225
    assert mb["project_code"] == "GRSS-SW-02"
    assert "resolution_notes" in mb


def test_wards_and_ward_detail_and_404():
    r = client.get("/api/v1/wards?limit=10")
    assert r.status_code == 200
    assert len(r.json()) == 10

    d = client.get("/api/v1/wards/96")
    assert d.status_code == 200
    assert d.json()["ward_id"] == 96
    assert "HAL Airport" in d.json()["ward_name"]

    bad = client.get("/api/v1/wards/999")
    assert bad.status_code == 404


def test_ward_history_and_interventions():
    h = client.get("/api/v1/wards/138/history")
    assert h.status_code == 200
    hb = h.json()
    assert len(hb["records"]) == 5

    iv = client.get("/api/v1/wards/138/interventions")
    assert iv.status_code == 200
    ivb = iv.json()
    assert len(ivb["interventions"]) == 7
    assert ivb["interventions"][0]["site_feasibility_required"] is True


def test_rankings_hotspots_validation_geojson():
    rk = client.get("/api/v1/rankings?top_n=10&scenario=equal_33_33_33")
    assert rk.status_code == 200
    assert len(rk.json()["rankings"]) == 10

    rk_bad = client.get("/api/v1/rankings?scenario=nonexistent")
    assert rk_bad.status_code == 400

    hs = client.get("/api/v1/hotspots?top_n=10")
    assert hs.status_code == 200
    assert len(hs.json()["top_wards"]) == 10

    va = client.get("/api/v1/validation")
    assert va.status_code == 200
    assert "spatial_spot_checks" in va.json()

    gj = client.get("/api/v1/geojson?simplify_tolerance=0.001")
    assert gj.status_code == 200
    assert gj.json()["type"] == "FeatureCollection"
    assert len(gj.json()["features"]) == 225


def test_optimize_endpoint():
    r = client.post(
        "/api/v1/optimize",
        json={
            "budget_lakh": 3000.0,
            "max_ward_budget_share": 0.15,
            "min_wards_served": 10,
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "optimal"
    assert body["constraints_satisfied"] is True
    assert body["total_expenditure_lakh"] <= 3000.0 + 1e-2

    # Invalid negative budget returns 422 validation error
    bad = client.post("/api/v1/optimize", json={"budget_lakh": -50.0})
    assert bad.status_code == 422
