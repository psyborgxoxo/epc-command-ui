import json
from fastapi.testclient import TestClient
from backend.main import app, get_aggregated_telemetry


client = TestClient(app)


def test_health_endpoint_enforces_no_send_staging_mode():
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["mode"] == "STAGING_DRAFT_ONLY_NO_SEND"
    assert data["company"] == "Lusail Vertex Company"
    assert "SABIC" in data["priority_1_accounts"]


def test_telemetry_aggregator_sums_tokens_and_latency(tmp_path):
    s2_logs = tmp_path / "s2" / "logs"
    s2_logs.mkdir(parents=True)
    (s2_logs / "pipeline_telemetry.jsonl").write_text(
        json.dumps(
            {
                "audit_id": "AUD-1",
                "timestamp_utc": "2026-12-16T17:00:00+00:00",
                "latency_ms": 200.0,
                "total_tokens": 300,
                "estimated_cost_usd": 0.00002,
            }
        )
        + "\n",
        encoding="utf-8",
    )
    agg = get_aggregated_telemetry(stage2_dir=tmp_path / "s2", stage3_dir=tmp_path / "s3")
    assert agg["event_count"] == 1
    assert agg["total_tokens"] == 300
    assert agg["avg_latency_ms"] == 200.0
