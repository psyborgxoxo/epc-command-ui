from pathlib import Path
from fastapi.testclient import TestClient
import backend.main as bridge_main


def _wire_isolated_data_dir(monkeypatch, tmp_path: Path):
    data_dir = tmp_path / "data"
    monkeypatch.setattr(bridge_main, "DATA_DIR", data_dir)
    monkeypatch.setattr(bridge_main, "UPLOADS_DIR", data_dir / "uploads")
    monkeypatch.setattr(bridge_main, "EXPORTS_DIR", data_dir / "exports")
    monkeypatch.setattr(bridge_main, "READINESS_PATH", data_dir / "readiness_state.json")
    monkeypatch.setattr(bridge_main, "OUTCOMES_PATH", data_dir / "outreach_outcomes.json")
    monkeypatch.setattr(bridge_main, "DRYRUN_DB_PATH", data_dir / "dryrun_checkpoints.db")
    monkeypatch.setattr(bridge_main, "DRYRUN_APOLLO_QUEUE_PATH", data_dir / "dryrun_apollo_queue.json")
    monkeypatch.setattr(bridge_main, "REAL_DB_PATH", data_dir / "real_checkpoints.db")
    return TestClient(bridge_main.app)


def test_readiness_starts_honestly_blocked_and_locks_sending(monkeypatch, tmp_path):
    client = _wire_isolated_data_dir(monkeypatch, tmp_path)
    resp = client.get("/api/readiness?client=SABIC")
    assert resp.status_code == 200
    data = resp.json()
    assert data["readiness"]["outbound_sending_enabled"] is False
    assert data["readiness"]["send_policy"] == "DRAFT_HOLD_NO_SEND"
    assert data["bid_gate"]["ready_for_live_bid"] is False
    assert any("CONFLICT_UNRESOLVED" in b for b in data["bid_gate"]["blockers"])
    assert any("IN_PROGRESS" in b for b in data["bid_gate"]["blockers"])
    assert any("UNSETTLED" in b for b in data["bid_gate"]["blockers"])


def test_25_sabic_apollo_dryrun_upload_and_manual_outcome_tracking(monkeypatch, tmp_path):
    client = _wire_isolated_data_dir(monkeypatch, tmp_path)
    fixture_csv = Path("dryrun_inbox/apollo_sabic_25_dryrun_TEMPLATE.csv")
    assert fixture_csv.exists()

    with fixture_csv.open("rb") as f:
        up = client.post(
            "/api/leads/upload",
            files={"file": ("apollo_sabic_25_dryrun_TEMPLATE.csv", f, "text/csv")},
            data={"data_mode": "DRY_RUN"},
        )
    assert up.status_code == 200, up.text
    payload = up.json()
    assert payload["total_active_leads"] == 25
    assert payload["sabic_priority_1_count"] == 10
    assert payload["send_policy"] == "DRAFT_HOLD_NO_SEND"

    leads_resp = client.get("/api/leads?mode=DRY_RUN")
    assert leads_resp.status_code == 200
    leads = leads_resp.json()["leads"]
    assert leads[0]["priority_tier"] == "PRIORITY_1_SABIC"
    assert leads[0]["send_lock"] == "DRAFT_HOLD_NO_SEND"
    assert leads[0]["outreach_outcome"] == "DRAFT_HELD"

    target_email = leads[0]["email"]
    patch_resp = client.patch(
        f"/api/leads/{target_email}/outcome",
        json={"outcome": "REPLIED", "notes": "Dry-run test reply tracking"},
    )
    assert patch_resp.status_code == 200
    after = client.get("/api/leads?mode=DRY_RUN").json()
    assert after["replied_or_meeting_count"] == 1


def test_sample_boq_upload_hitl_approval_and_sanitized_csv_download(monkeypatch, tmp_path):
    client = _wire_isolated_data_dir(monkeypatch, tmp_path)
    boq_xlsx = Path("dryrun_inbox/sabic_sample_boq_dryrun.xlsx")
    assert boq_xlsx.exists()

    with boq_xlsx.open("rb") as f:
        up = client.post(
            "/api/rfqs/upload",
            files={"file": ("sabic_sample_boq_dryrun.xlsx", f, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            data={
                "rfq_id": "DRYRUN-SABIC-001",
                "client": "SABIC Petrokemya",
                "project_name": "Turnaround Crane & Rigging Support",
                "tier": "1",
                "data_mode": "DRY_RUN",
                "delivery_capacity_confirmed": "false",
            },
        )
    assert up.status_code == 200, up.text
    res = up.json()
    assert res["line_item_count"] == 8
    assert res["total_cost_sar"] == 622500.0
    assert res["total_bid_sar"] == 739950.0
    assert res["gross_margin_pct"] == 15.87
    assert res["status"] == "PAUSED_HITL"
    assert res["bid_gate"]["ready_for_live_bid"] is False

    # Reject decision without notes
    bad_dec = client.post("/api/rfqs/DRYRUN-SABIC-001/decision", json={"decision": "a", "notes": "   "})
    assert bad_dec.status_code == 400

    # Approve with explicit audit notes
    ok_dec = client.post(
        "/api/rfqs/DRYRUN-SABIC-001/decision",
        json={"decision": "a", "notes": "Dry-run manager override test"},
    )
    assert ok_dec.status_code == 200, ok_dec.text
    final = ok_dec.json()
    assert final["final_status"] == "APPROVED_WITH_OVERRIDE"

    # Download sanitized quotation CSV (no internal costs leaked)
    dl = client.get("/api/rfqs/DRYRUN-SABIC-001/quotation/csv")
    assert dl.status_code == 200
    csv_text = dl.content.decode("utf-8-sig")
    assert "622500" not in csv_text
    assert "8500" not in csv_text
    assert "unit_cost" not in csv_text.lower()
    assert "850942.5" in csv_text or "345000.0" in csv_text
