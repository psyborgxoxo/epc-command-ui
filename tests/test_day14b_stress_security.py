import json
from pathlib import Path
from fastapi.testclient import TestClient

import backend.main as main


def _isolated_client(monkeypatch, tmp_path: Path) -> tuple[TestClient, Path]:
    data_dir = tmp_path / "data"
    uploads_dir = data_dir / "uploads"
    exports_dir = data_dir / "exports"
    data_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr(main, "DATA_DIR", data_dir)
    monkeypatch.setattr(main, "UPLOADS_DIR", uploads_dir)
    monkeypatch.setattr(main, "EXPORTS_DIR", exports_dir)
    monkeypatch.setattr(main, "READINESS_PATH", data_dir / "readiness_state.json")
    monkeypatch.setattr(main, "OUTCOMES_PATH", data_dir / "outreach_outcomes.json")
    monkeypatch.setattr(main, "DRYRUN_DB_PATH", data_dir / "dryrun_checkpoints.db")
    monkeypatch.setattr(main, "REAL_DB_PATH", data_dir / "real_checkpoints.db")
    monkeypatch.setattr(main, "DRYRUN_APOLLO_QUEUE_PATH", data_dir / "dryrun_apollo_queue.json")
    monkeypatch.setattr(main, "REAL_APOLLO_QUEUE_PATH", data_dir / "real_apollo_queue.json")
    main.invalidate_stage3_cache()
    return TestClient(main.app), data_dir


def test_cors_blocks_unlisted_origin_and_allows_localhost(monkeypatch, tmp_path):
    client, _ = _isolated_client(monkeypatch, tmp_path)
    evil = client.get("/api/health", headers={"Origin": "https://evil.example.com"})
    assert evil.status_code == 200
    assert evil.headers.get("access-control-allow-origin") is None

    ok = client.get("/api/health", headers={"Origin": "http://127.0.0.1:5173"})
    assert ok.status_code == 200
    assert ok.headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"


def test_upload_rejects_oversized_empty_and_wrong_extension(monkeypatch, tmp_path):
    client, data_dir = _isolated_client(monkeypatch, tmp_path)
    monkeypatch.setattr(main, "MAX_UPLOAD_BYTES", 128)

    # Oversized CSV & XLSX -> 413
    big = b"x" * 256
    r_big_csv = client.post(
        "/api/leads/upload",
        files={"file": ("big.csv", big, "text/csv")},
        data={"data_mode": "DRY_RUN"},
    )
    assert r_big_csv.status_code == 413, r_big_csv.text

    r_big_xlsx = client.post(
        "/api/rfqs/upload",
        files={"file": ("big.xlsx", big, "application/octet-stream")},
        data={"data_mode": "DRY_RUN"},
    )
    assert r_big_xlsx.status_code == 413, r_big_xlsx.text

    # Empty files -> 400
    r_empty_csv = client.post(
        "/api/leads/upload",
        files={"file": ("empty.csv", b"", "text/csv")},
        data={"data_mode": "DRY_RUN"},
    )
    assert r_empty_csv.status_code == 400

    r_empty_xlsx = client.post(
        "/api/rfqs/upload",
        files={"file": ("empty.xlsx", b"", "application/octet-stream")},
        data={"data_mode": "DRY_RUN"},
    )
    assert r_empty_xlsx.status_code == 400

    # Wrong extension -> 400
    assert client.post(
        "/api/leads/upload",
        files={"file": ("script.exe", b"mz", "application/octet-stream")},
        data={"data_mode": "DRY_RUN"},
    ).status_code == 400

    assert client.post(
        "/api/rfqs/upload",
        files={"file": ("notes.txt", b"hello", "text/plain")},
        data={"data_mode": "DRY_RUN"},
    ).status_code == 400

    # Invalid tier / data_mode -> 400
    assert client.post(
        "/api/rfqs/upload",
        files={"file": ("ok.csv", b"a,b\n1,2\n", "text/csv")},
        data={"tier": "9", "data_mode": "DRY_RUN"},
    ).status_code == 400

    assert client.post(
        "/api/rfqs/upload",
        files={"file": ("ok.csv", b"a,b\n1,2\n", "text/csv")},
        data={"tier": "1", "data_mode": "PROD"},
    ).status_code == 400

    assert not (data_dir / "uploads").exists() or list((data_dir / "uploads").iterdir()) == []


def test_corrupted_xlsx_malformed_csv_and_zero_cost_boq_return_422(monkeypatch, tmp_path):
    client, data_dir = _isolated_client(monkeypatch, tmp_path)

    # Corrupted XLSX bytes
    r_corrupt = client.post(
        "/api/rfqs/upload",
        files={"file": ("corrupt.xlsx", b"not-a-valid-zip-workbook", "application/octet-stream")},
        data={"rfq_id": "BAD-XLSX-1", "data_mode": "DRY_RUN"},
    )
    assert r_corrupt.status_code == 422, r_corrupt.text

    # Missing required BOQ headers
    r_bad_hdr = client.post(
        "/api/rfqs/upload",
        files={"file": ("bad_headers.csv", b"Foo,Bar\n1,2\n", "text/csv")},
        data={"rfq_id": "BAD-CSV-1", "data_mode": "DRY_RUN"},
    )
    assert r_bad_hdr.status_code == 422, r_bad_hdr.text

    # Non-numeric quantity
    bad_qty_csv = (
        b"Item_Code,Description,UOM,Qty,Unit_Cost_SAR,Unit_Bid_SAR\n"
        b"CRN-1,Crane,Day,abc,1000,1200\n"
    )
    r_bad_qty = client.post(
        "/api/rfqs/upload",
        files={"file": ("bad_qty.csv", bad_qty_csv, "text/csv")},
        data={"rfq_id": "BAD-CSV-2", "data_mode": "DRY_RUN"},
    )
    assert r_bad_qty.status_code == 422, r_bad_qty.text

    # Current schema rule: BOQLineItem enforces gt=0 for unit_cost_sar / unit_bid_sar
    zero_cost_csv = (
        b"Item_Code,Description,UOM,Qty,Unit_Cost_SAR,Unit_Bid_SAR\n"
        b"INC-1,Included Mobilization,Lot,1,0,1500\n"
    )
    r_zero = client.post(
        "/api/rfqs/upload",
        files={"file": ("zero_cost.csv", zero_cost_csv, "text/csv")},
        data={"rfq_id": "ZERO-COST-1", "data_mode": "DRY_RUN"},
    )
    assert r_zero.status_code == 422, r_zero.text

    # Corrupted uploads should be cleaned up from data/uploads
    uploads_dir = data_dir / "uploads"
    assert not uploads_dir.exists() or list(uploads_dir.iterdir()) == []


def test_path_traversal_rfq_id_stays_inside_uploads(monkeypatch, tmp_path):
    client, data_dir = _isolated_client(monkeypatch, tmp_path)
    valid_csv = (
        b"Item_Code,Description,UOM,Qty,Unit_Cost_SAR,Unit_Bid_SAR\n"
        b"CRN-100T,100T Crane,Day,10,8000,10000\n"
    )
    res = client.post(
        "/api/rfqs/upload",
        files={"file": ("../../escape.csv", valid_csv, "text/csv")},
        data={"rfq_id": "../../escape/evil", "client": "SABIC", "tier": "1", "data_mode": "DRY_RUN"},
    )
    assert res.status_code == 200, res.text
    assert not (tmp_path / "escape.csv").exists()
    assert not (tmp_path / "evil.csv").exists()
    saved_files = list((data_dir / "uploads").iterdir())
    assert len(saved_files) == 1
    assert saved_files[0].resolve().parent == (data_dir / "uploads").resolve()


def test_real_apollo_upload_backs_up_existing_queue(monkeypatch, tmp_path):
    client, data_dir = _isolated_client(monkeypatch, tmp_path)
    real_queue = data_dir / "real_apollo_queue.json"
    real_queue.write_text(json.dumps({"marker": "previous_real_queue", "leads": []}), encoding="utf-8")

    template_csv = Path("dryrun_inbox/apollo_sabic_25_dryrun_TEMPLATE.csv")
    assert template_csv.exists()
    with template_csv.open("rb") as f:
        res = client.post(
            "/api/leads/upload",
            files={"file": ("apollo_sabic_25_dryrun_TEMPLATE.csv", f, "text/csv")},
            data={"data_mode": "REAL"},
        )
    assert res.status_code == 200, res.text
    backups = list((data_dir / "backups").glob("apollo_priority_queue_*.json"))
    assert len(backups) == 1
    assert json.loads(backups[0].read_text(encoding="utf-8"))["marker"] == "previous_real_queue"


def test_stage1_prequal_evaluate_bridge_against_vendor_dossier(monkeypatch, tmp_path):
    client, _ = _isolated_client(monkeypatch, tmp_path)

    passing_dossier = {
        "company_name": "Lusail Vertex Company",
        "client_name": "SABIC",
        "tier": 1,
        "cr_valid": True,
        "zatca_vat_valid": True,
        "gosi_valid": True,
        "chamber_of_commerce_valid": True,
        "iso_certifications": ["ISO 9001", "ISO 14001", "ISO 45001"],
        "aramco_vendor_id": "10121275",
        "sabic_ariba_registered": True,
        "sabic_code_of_conduct_signed": True,
        "group_ccc_valid": True,
        "trir": 0.35,
        "aramco_rigger_operator_cards_valid": True,
        "third_party_lifting_certs_valid": True,
    }
    r_pass = client.post("/api/prequal/evaluate", json=passing_dossier)
    assert r_pass.status_code == 200, r_pass.text
    body_pass = r_pass.json()
    # Even a passing dossier payload must NOT bypass honestly blocked portal/proof readiness gates
    assert body_pass["audit_gate"]["ready_for_live_bid"] is False
    assert body_pass["audit_gate"]["blocker_count"] > 0

    failing_dossier = dict(passing_dossier, trir=1.25, iso_certifications=["ISO 9001"])
    r_fail = client.post("/api/prequal/evaluate", json=failing_dossier)
    assert r_fail.status_code == 200, r_fail.text
    body_fail = r_fail.json()
    assert len(body_fail.get("failures", [])) >= 2, body_fail

    r_invalid = client.post("/api/prequal/evaluate", json={"client_name": "SABIC", "tier": 99})
    assert r_invalid.status_code == 422, r_invalid.text
