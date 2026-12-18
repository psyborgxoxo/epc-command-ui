from __future__ import annotations

import json
import os
import re
from datetime import datetime, timezone
from datetime import datetime, timezone
import shutil
from pathlib import Path
from typing import Any
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from backend.readiness import (
    CapacityState,
    OutreachOutcomeState,
    PortalState,
    ProofState,
    evaluate_bid_readiness,
    load_outreach_outcomes,
    load_readiness,
    save_outreach_outcome,
    save_readiness,
)
from backend.repo_bridge import (
    run_stage1_evaluate,
    run_stage2_apollo_load,
    run_stage3_decision,
    run_stage3_list_checkpoints,
    run_stage3_upload_boq,
)

KSA_ROOT = Path(os.getenv("KSA_WORKSPACE_ROOT", r"E:\ksa"))
STAGE1_DIR = KSA_ROOT / "epc-vendor-prequal-guard"
STAGE2_DIR = KSA_ROOT / "epc-b2b-outreach-crew"
REAL_APOLLO_QUEUE_PATH = STAGE2_DIR / "apollo_priority_queue.json"
MAX_UPLOAD_BYTES = int(os.getenv("COMMAND_UI_MAX_UPLOAD_BYTES", str(10 * 1024 * 1024)))
STAGE3_DIR = KSA_ROOT / "epc-rfq-triage-engine"

DATA_DIR = Path(os.getenv("COMMAND_UI_DATA_DIR", "data"))
UPLOADS_DIR = DATA_DIR / "uploads"
EXPORTS_DIR = DATA_DIR / "exports"
READINESS_PATH = DATA_DIR / "readiness_state.json"
OUTCOMES_PATH = DATA_DIR / "outreach_outcomes.json"
DRYRUN_DB_PATH = DATA_DIR / "dryrun_checkpoints.db"
DRYRUN_APOLLO_QUEUE_PATH = DATA_DIR / "dryrun_apollo_queue.json"
REAL_DB_PATH = STAGE3_DIR / "rfq_checkpoints.db"

RFQ_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,80}$")

app = FastAPI(
    title="Lusail Vertex - EPC Commercial Command Bridge",
    version="2.1.0-staging",
    description="Staging-only FastAPI bridge (DRAFT_HOLD_NO_SEND). Separates dry-run fixtures from real pipeline records.",
)

ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "COMMAND_UI_CORS_ORIGINS",
        "http://127.0.0.1:5173,http://localhost:5173",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


def _read_json_safe(path: Path) -> Any:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except Exception:
        return None


def _read_jsonl_safe(path: Path, limit: int = 50) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    records: list[dict[str, Any]] = []
    try:
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                records.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    except Exception:
        return []
    return records[-limit:]


def _sanitize_rfq_id(raw_id: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]+", "-", raw_id.strip()).strip("-")[:80]
    if not cleaned or not RFQ_ID_PATTERN.match(cleaned):
        raise HTTPException(status_code=400, detail="Invalid rfq_id format.")
    return cleaned


def get_stage1_status(stage1_dir: Path = STAGE1_DIR) -> dict[str, Any]:
    readiness = load_readiness(READINESS_PATH)
    artifact = _read_json_safe(stage1_dir / "stage1_prequal_output.json")
    bid_gate = evaluate_bid_readiness(readiness, "SABIC")

    if isinstance(artifact, dict):
        result = dict(artifact)
        result["audit_gate"] = bid_gate
        return result

    return {
        "stage": "STAGE_1_PREQUAL",
        "company_name": "Lusail Vertex Company",
        "client_name": "SABIC",
        "priority_account": "PRIORITY_1_SABIC",
        "tier": 1,
        "status": "PENDING_AUDIT_PROOF",
        "passed": False,
        "failures": [],
        "warnings": [
            "No verified stage1_prequal_output.json found. Submit dossier with real expiry dates and portal proof."
        ],
        "audit_gate": bid_gate,
    }


def get_stage2_leads(stage2_dir: Path = STAGE2_DIR, mode: str = "ALL") -> dict[str, Any]:
    outcomes = load_outreach_outcomes(OUTCOMES_PATH)
    mode_upper = mode.upper()
    leads: list[dict[str, Any]] = []

    if mode_upper in {"ALL", "REAL"}:
        crm_queue = _read_json_safe(stage2_dir / "crm_outreach_queue.json")
        apollo_queue = _read_json_safe(stage2_dir / "apollo_priority_queue.json")
        real_items: list[dict[str, Any]] = []
        if isinstance(crm_queue, list):
            real_items = crm_queue
        elif isinstance(apollo_queue, dict) and isinstance(apollo_queue.get("leads"), list):
            real_items = apollo_queue["leads"]
        for item in real_items:
            row = dict(item)
            row["data_mode"] = "REAL"
            leads.append(row)

    if mode_upper in {"ALL", "DRY_RUN"}:
        dry_queue = _read_json_safe(DRYRUN_APOLLO_QUEUE_PATH)
        if isinstance(dry_queue, dict) and isinstance(dry_queue.get("leads"), list):
            for item in dry_queue["leads"]:
                row = dict(item)
                row["data_mode"] = "DRY_RUN"
                leads.append(row)

    enriched: list[dict[str, Any]] = []
    for item in leads:
        email = str(item.get("email", "")).strip().lower()
        outcome_rec = outcomes.get(email, {"outcome": "DRAFT_HELD", "notes": ""})
        row = dict(item)
        row["send_lock"] = "DRAFT_HOLD_NO_SEND"
        row["outreach_outcome"] = outcome_rec.get("outcome", "DRAFT_HELD")
        row["outcome_notes"] = outcome_rec.get("notes", "")
        enriched.append(row)

    def _sabic_first_key(item: dict[str, Any]) -> tuple[int, int, str]:
        company = str(item.get("company") or item.get("company_name") or "").lower()
        if "sabic" in company:
            rank = 0
        elif "aramco" in company or "samsung" in company:
            rank = 1
        else:
            rank = 2
        mode_rank = 0 if item.get("data_mode") == "REAL" else 1
        return (rank, mode_rank, company)

    enriched.sort(key=_sabic_first_key)
    sabic_count = sum(
        1 for item in enriched if "sabic" in str(item.get("company") or item.get("company_name") or "").lower()
    )
    replied_count = sum(1 for item in enriched if item.get("outreach_outcome") in {"REPLIED", "MEETING_BOOKED"})

    return {
        "stage": "STAGE_2_OUTREACH",
        "send_policy": "DRAFT_HOLD_NO_SEND",
        "total_leads": len(enriched),
        "sabic_priority_1_count": sabic_count,
        "ready_for_crm_count": sum(1 for item in enriched if item.get("status") == "READY_FOR_CRM"),
        "replied_or_meeting_count": replied_count,
        "leads": enriched,
    }


_STAGE3_CACHE: dict[tuple[Any, ...], list[dict[str, Any]]] = {}


def _db_sig(path: Path) -> tuple[Any, ...]:
    parts: list[Any] = [str(path.resolve())]
    for candidate in (path, Path(f"{path}-wal"), Path(f"{path}-shm")):
        if candidate.exists():
            st = candidate.stat()
            parts.append((candidate.name, st.st_mtime_ns, st.st_size))
        else:
            parts.append((candidate.name, None, None))
    return tuple(parts)


def invalidate_stage3_cache() -> None:
    _STAGE3_CACHE.clear()


def get_stage3_rfqs(
    stage3_dir: Path = STAGE3_DIR,
    real_db_path: Path | None = None,
    dryrun_db_path: Path | None = None,
) -> list[dict[str, Any]]:
    resolved_real = real_db_path if real_db_path is not None else (stage3_dir / "rfq_checkpoints.db")
    resolved_dry = dryrun_db_path if dryrun_db_path is not None else DRYRUN_DB_PATH
    cache_key = (str(stage3_dir.resolve()), _db_sig(resolved_real), _db_sig(resolved_dry))
    if cache_key in _STAGE3_CACHE:
        return [dict(item) for item in _STAGE3_CACHE[cache_key]]
    rfq_map: dict[str, dict[str, Any]] = {}

    for label, db_file in (("REAL_RFQ", resolved_real), ("DRY_RUN", resolved_dry)):
        if not db_file.exists():
            continue
        try:
            items = run_stage3_list_checkpoints(stage3_dir, db_file, data_mode_label=label)
            for item in items:
                rfq_map[item["rfq_id"]] = item
        except Exception as exc:
            rfq_map[f"ERROR-{label}"] = {
                "rfq_id": f"ERROR-{label}",
                "client": "System Bridge Error",
                "project_name": str(exc),
                "data_mode": label,
                "status": "BRIDGE_ERROR",
                "total_cost_sar": 0.0,
                "total_bid_sar": 0.0,
                "gross_margin_pct": 0.0,
                "requires_hitl": False,
                "escalation_reasons": [str(exc)],
            }

    rfqs = list(rfq_map.values())
    rfqs.sort(
        key=lambda r: (
            0 if r.get("status") == "PAUSED_HITL" else 1,
            0 if r.get("data_mode") == "REAL_RFQ" else 1,
            0 if r.get("priority_account") == "PRIORITY_1_SABIC" else 1,
            r.get("rfq_id", ""),
        )
    )
    if not any(r.get("status") == "BRIDGE_ERROR" for r in rfqs):
        _STAGE3_CACHE[cache_key] = [dict(item) for item in rfqs]
    return rfqs


def get_aggregated_telemetry(
    stage2_dir: Path = STAGE2_DIR,
    stage3_dir: Path = STAGE3_DIR,
    limit: int = 50,
) -> dict[str, Any]:
    s2_events = _read_jsonl_safe(stage2_dir / "logs" / "pipeline_telemetry.jsonl", limit=limit)
    s3_events = _read_jsonl_safe(stage3_dir / "logs" / "pipeline_telemetry.jsonl", limit=limit)
    combined = sorted(
        s2_events + s3_events,
        key=lambda e: str(e.get("timestamp_utc", "")),
        reverse=True,
    )[:limit]

    total_tokens = sum(int(e.get("total_tokens", 0)) for e in combined)
    total_cost_usd = round(sum(float(e.get("estimated_cost_usd", 0.0)) for e in combined), 6)
    avg_latency_ms = (
        round(sum(float(e.get("latency_ms", 0.0)) for e in combined) / len(combined), 2)
        if combined
        else 0.0
    )

    return {
        "event_count": len(combined),
        "total_tokens": total_tokens,
        "total_estimated_cost_usd": total_cost_usd,
        "avg_latency_ms": avg_latency_ms,
        "events": combined,
    }


class PortalUpdate(BaseModel):
    status: PortalState
    reference: str | None = None
    notes: str | None = None


class DocumentUpdate(BaseModel):
    proof_status: ProofState
    recorded_value: str | None = None
    evidence_ref: str | None = None
    notes: str | None = None


class CapacityUpdate(BaseModel):
    status: CapacityState
    equipment_availability_confirmed: bool
    certified_crews_confirmed: bool
    notes: str = ""


class MilestonesUpdate(BaseModel):
    dry_run_25_apollo_completed: bool | None = None
    dry_run_sample_boq_completed: bool | None = None
    first_real_rfq_submitted: bool | None = None
    first_sabic_or_samsung_reply: bool | None = None


class ReadinessPatchPayload(BaseModel):
    portals: dict[str, PortalUpdate] | None = None
    documents: dict[str, DocumentUpdate] | None = None
    delivery_capacity: CapacityUpdate | None = None
    milestones: MilestonesUpdate | None = None


class OutreachOutcomePayload(BaseModel):
    outcome: OutreachOutcomeState
    notes: str = ""


class RFQDecisionPayload(BaseModel):
    decision: str = Field(..., description="approved/a/y or rejected/r/n")
    notes: str = Field(default="", description="Required justification for overrides")
    data_mode: str = Field(default="AUTO", description="AUTO, DRY_RUN, or REAL_RFQ")


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    prod_cfg = _read_json_safe(STAGE3_DIR / "config" / "lusail_vertex_prod.json") or {}
    company = prod_cfg.get("company_profile", {}).get("legal_name", "Lusail Vertex Company")
    p1_accounts = prod_cfg.get("lead_pipeline", {}).get("priority_1_accounts", ["SABIC"])

    return {
        "status": "ok",
        "mode": "STAGING_DRAFT_ONLY_NO_SEND",
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "company": company,
        "priority_1_accounts": p1_accounts,
        "repositories": {
            "stage1_prequal": STAGE1_DIR.exists(),
            "stage2_outreach": STAGE2_DIR.exists(),
            "stage3_rfq_triage": STAGE3_DIR.exists(),
        },
    }


@app.get("/api/readiness")
def api_get_readiness(client: str = Query(default="SABIC")) -> dict[str, Any]:
    state = load_readiness(READINESS_PATH)
    return {
        "readiness": state.model_dump(),
        "bid_gate": evaluate_bid_readiness(state, client_name=client),
    }


@app.patch("/api/readiness")
def api_patch_readiness(
    payload: ReadinessPatchPayload,
    client: str = Query(default="SABIC"),
) -> dict[str, Any]:
    state = load_readiness(READINESS_PATH)

    if payload.portals:
        for key, upd in payload.portals.items():
            if key not in state.portals:
                raise HTTPException(status_code=404, detail=f"Unknown portal key '{key}'.")
            state.portals[key].status = upd.status
            if upd.reference is not None:
                state.portals[key].reference = upd.reference
            if upd.notes is not None:
                state.portals[key].notes = upd.notes

    if payload.documents:
        for key, upd in payload.documents.items():
            if key not in state.documents:
                raise HTTPException(status_code=404, detail=f"Unknown document key '{key}'.")
            state.documents[key].proof_status = upd.proof_status
            if upd.recorded_value is not None:
                state.documents[key].recorded_value = upd.recorded_value
            if upd.evidence_ref is not None:
                state.documents[key].evidence_ref = upd.evidence_ref
            if upd.notes is not None:
                state.documents[key].notes = upd.notes

    if payload.delivery_capacity is not None:
        state.delivery_capacity = state.delivery_capacity.model_copy(
            update=payload.delivery_capacity.model_dump()
        )

    if payload.milestones is not None:
        updates = {k: v for k, v in payload.milestones.model_dump().items() if v is not None}
        state.milestones = state.milestones.model_copy(update=updates)

    saved = save_readiness(READINESS_PATH, state)
    return {"readiness": saved.model_dump(), "bid_gate": evaluate_bid_readiness(saved, client_name=client)}


@app.get("/api/prequal")
def api_prequal() -> dict[str, Any]:
    return get_stage1_status()


@app.post("/api/prequal/evaluate")
def api_prequal_evaluate(dossier: dict[str, Any]) -> dict[str, Any]:
    try:
        stage1_result = run_stage1_evaluate(STAGE1_DIR, dossier)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    readiness = load_readiness(READINESS_PATH)
    client_name = str(dossier.get("client_name", "SABIC"))
    stage1_result["audit_gate"] = evaluate_bid_readiness(readiness, client_name)
    return stage1_result


@app.get("/api/leads")
def api_leads(mode: str = Query(default="ALL")) -> dict[str, Any]:
    return get_stage2_leads(mode=mode)


async def _read_upload_bounded(file: UploadFile, max_bytes: int | None = None) -> bytes:
    limit = MAX_UPLOAD_BYTES if max_bytes is None else max_bytes
    payload = await file.read(limit + 1)
    if len(payload) > limit:
        label = f"{limit / (1024 * 1024):.1f} MB" if limit >= 1024 * 1024 else f"{limit} bytes"
        raise HTTPException(status_code=413, detail=f"Upload exceeds maximum allowed size of {label}.")
    if len(payload) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty (0 bytes).")
    return payload


@app.post("/api/leads/upload")
async def api_leads_upload(
    file: UploadFile = File(...),
    data_mode: str = Form(default="DRY_RUN"),
) -> dict[str, Any]:
    filename = Path(file.filename or "leads.csv").name
    if Path(filename).suffix.lower() != ".csv":
        raise HTTPException(status_code=400, detail="Only .csv Apollo/CRM exports are supported.")
    mode_norm = data_mode.upper()
    if mode_norm not in {"DRY_RUN", "REAL"}:
        raise HTTPException(status_code=400, detail="data_mode must be DRY_RUN or REAL.")

    payload = await _read_upload_bounded(file)
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", filename).strip("._") or "leads.csv"
    if not safe_name.lower().endswith(".csv"):
        safe_name = f"{safe_name}.csv"
    saved_csv = (UPLOADS_DIR / f"{mode_norm.lower()}_{safe_name}").resolve()
    if saved_csv.parent != UPLOADS_DIR.resolve():
        raise HTTPException(status_code=400, detail="Invalid upload path.")
    saved_csv.write_bytes(payload)

    out_queue = DRYRUN_APOLLO_QUEUE_PATH if mode_norm == "DRY_RUN" else REAL_APOLLO_QUEUE_PATH
    if mode_norm == "REAL" and out_queue.exists():
        backup_dir = DATA_DIR / "backups"
        backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        shutil.copy2(out_queue, backup_dir / f"apollo_priority_queue_{stamp}.json")

    try:
        result = run_stage2_apollo_load(STAGE2_DIR, saved_csv, out_queue)
    except Exception as exc:
        saved_csv.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    result["data_mode"] = mode_norm
    result["send_policy"] = "DRAFT_HOLD_NO_SEND"
    return result


@app.patch("/api/leads/{email}/outcome")
def api_lead_outcome(email: str, payload: OutreachOutcomePayload) -> dict[str, Any]:
    if "@" not in email:
        raise HTTPException(status_code=400, detail="Provide a valid contact email identifier.")
    saved = save_outreach_outcome(OUTCOMES_PATH, email, payload.outcome, payload.notes)
    return {"saved": saved, "send_policy": "DRAFT_HOLD_NO_SEND"}


@app.get("/api/rfqs")
def api_rfqs() -> dict[str, Any]:
    rfqs = get_stage3_rfqs()
    real_rfqs = [r for r in rfqs if r.get("data_mode") == "REAL_RFQ"]
    dryrun_rfqs = [r for r in rfqs if r.get("data_mode") == "DRY_RUN"]
    real_pipeline = round(sum(float(r.get("total_bid_sar", 0.0)) for r in real_rfqs), 2)
    dryrun_pipeline = round(sum(float(r.get("total_bid_sar", 0.0)) for r in dryrun_rfqs), 2)
    paused_count = sum(1 for r in rfqs if r.get("status") == "PAUSED_HITL")

    return {
        "count": len(rfqs),
        "real_count": len(real_rfqs),
        "dryrun_count": len(dryrun_rfqs),
        "paused_hitl_count": paused_count,
        "total_bid_pipeline_sar": real_pipeline,
        "real_bid_pipeline_sar": real_pipeline,
        "dryrun_bid_pipeline_sar": dryrun_pipeline,
        "rfqs": rfqs,
    }


@app.post("/api/rfqs/upload")
async def api_rfqs_upload(
    file: UploadFile = File(...),
    rfq_id: str = Form(default=""),
    client: str = Form(default="SABIC Petrokemya"),
    project_name: str = Form(default="EPC Industrial Support Package"),
    site_location: str = Form(default="Al Jubail Industrial City"),
    tier: int = Form(default=1),
    data_mode: str = Form(default="DRY_RUN"),
    delivery_capacity_confirmed: bool = Form(default=False),
    capacity_notes: str = Form(default=""),
) -> dict[str, Any]:
    filename = Path(file.filename or "boq.xlsx").name
    suffix = Path(filename).suffix.lower()
    if suffix not in {".xlsx", ".xlsm", ".csv"}:
        raise HTTPException(status_code=400, detail="Only .xlsx, .xlsm, or .csv BOQ files are supported.")
    if tier not in (1, 2, 3):
        raise HTTPException(status_code=400, detail="tier must be 1, 2, or 3.")
    mode_norm = data_mode.upper()
    if mode_norm not in {"DRY_RUN", "REAL_RFQ"}:
        raise HTTPException(status_code=400, detail="data_mode must be DRY_RUN or REAL_RFQ.")

    clean_rfq_id = _sanitize_rfq_id(rfq_id) if rfq_id.strip() else _sanitize_rfq_id(f"RFQ-{Path(filename).stem}")
    if not clean_rfq_id:
        raise HTTPException(status_code=400, detail="rfq_id contains no valid characters.")
    payload = await _read_upload_bounded(file)
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    saved_boq = (UPLOADS_DIR / f"{clean_rfq_id}{suffix}").resolve()
    if saved_boq.parent != UPLOADS_DIR.resolve():
        raise HTTPException(status_code=400, detail="Invalid upload path.")
    saved_boq.write_bytes(payload)

    target_db = DRYRUN_DB_PATH if mode_norm == "DRY_RUN" else REAL_DB_PATH
    try:
        result = run_stage3_upload_boq(
            STAGE3_DIR,
            boq_path=saved_boq,
            rfq_id=clean_rfq_id,
            client=client,
            project_name=project_name,
            site_location=site_location,
            tier=tier,
            data_mode=mode_norm,
            delivery_capacity_confirmed=delivery_capacity_confirmed,
            capacity_notes=capacity_notes,
            db_path=target_db,
            export_dir=EXPORTS_DIR,
        )
    except Exception as exc:
        saved_boq.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    invalidate_stage3_cache()
    readiness = load_readiness(READINESS_PATH)
    result["bid_gate"] = evaluate_bid_readiness(readiness, client)
    return result


@app.post("/api/rfqs/{rfq_id}/decision")
def api_rfq_decision(rfq_id: str, payload: RFQDecisionPayload) -> dict[str, Any]:
    clean_id = _sanitize_rfq_id(rfq_id)
    if not payload.notes.strip():
        raise HTTPException(status_code=400, detail="Override decision notes are required for audit trail.")

    candidates: list[Path] = []
    mode_norm = payload.data_mode.upper()
    if mode_norm == "DRY_RUN":
        candidates = [DRYRUN_DB_PATH]
    elif mode_norm == "REAL_RFQ":
        candidates = [REAL_DB_PATH]
    else:
        candidates = [DRYRUN_DB_PATH, REAL_DB_PATH]

    existing_rfqs = {r["rfq_id"]: r for r in get_stage3_rfqs()}
    if clean_id not in existing_rfqs:
        raise HTTPException(status_code=404, detail=f"RFQ '{clean_id}' not found.")

    record_mode = existing_rfqs[clean_id].get("data_mode", "DRY_RUN")
    target_db = DRYRUN_DB_PATH if record_mode == "DRY_RUN" else REAL_DB_PATH
    if target_db not in candidates and mode_norm != "AUTO":
        raise HTTPException(status_code=404, detail=f"RFQ '{clean_id}' is stored under {record_mode}.")

    try:
        decision_res = run_stage3_decision(
            STAGE3_DIR,
            rfq_id=clean_id,
            decision=payload.decision,
            notes=payload.notes.strip(),
            db_path=target_db,
            export_dir=EXPORTS_DIR,
        )
        invalidate_stage3_cache()
        return decision_res
    except Exception as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/rfqs/{rfq_id}/quotation/{fmt}")
def api_download_quotation(rfq_id: str, fmt: str) -> FileResponse:
    clean_id = _sanitize_rfq_id(rfq_id)
    fmt_lower = fmt.lower()
    if fmt_lower not in {"csv", "xlsx"}:
        raise HTTPException(status_code=400, detail="Format must be 'csv' or 'xlsx'.")

    target = EXPORTS_DIR / clean_id / f"quotation_import.{fmt_lower}"
    if not target.exists():
        raise HTTPException(
            status_code=404,
            detail=f"Quotation export not generated yet for '{clean_id}'. Approve or auto-approve the RFQ first.",
        )

    media_type = (
        "text/csv"
        if fmt_lower == "csv"
        else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    return FileResponse(path=target, filename=f"{clean_id}_quotation_import.{fmt_lower}", media_type=media_type)


@app.get("/api/telemetry")
def api_telemetry() -> dict[str, Any]:
    return get_aggregated_telemetry()


@app.get("/api/pipeline/overview")
def api_pipeline_overview() -> dict[str, Any]:
    readiness = load_readiness(READINESS_PATH)
    stage1 = get_stage1_status()
    stage2 = get_stage2_leads()
    rfqs = get_stage3_rfqs()
    telemetry = get_aggregated_telemetry(limit=25)

    real_rfqs = [r for r in rfqs if r.get("data_mode") == "REAL_RFQ"]
    dryrun_rfqs = [r for r in rfqs if r.get("data_mode") == "DRY_RUN"]
    paused_rfqs = [r for r in rfqs if r.get("status") == "PAUSED_HITL"]

    return {
        "company": "Lusail Vertex Company",
        "mode": "STAGING_DRAFT_ONLY_NO_SEND",
        "priority_focus": "PRIORITY_1_SABIC",
        "readiness_summary": {
            "outbound_sending_enabled": readiness.outbound_sending_enabled,
            "sabic_bid_gate": evaluate_bid_readiness(readiness, "SABIC"),
            "delivery_capacity_status": readiness.delivery_capacity.status,
            "milestones": readiness.milestones.model_dump(),
        },
        "nodes": {
            "stage_1": {
                "name": "Pre-Qualification & Audit Gate",
                "status": stage1.get("status", "PENDING_AUDIT_PROOF"),
                "tier": stage1.get("tier", 1),
                "client": stage1.get("client_name", "SABIC"),
                "blocker_count": stage1.get("audit_gate", {}).get("blocker_count", 0),
            },
            "stage_2": {
                "name": "B2B Outreach Staging (No Auto-Send)",
                "status": "DRAFT_HOLD_NO_SEND",
                "total_leads": stage2["total_leads"],
                "sabic_priority_1_count": stage2["sabic_priority_1_count"],
                "replied_or_meeting_count": stage2["replied_or_meeting_count"],
            },
            "stage_3": {
                "name": "RFQ Triage & Margin Guard",
                "status": "HITL_ATTENTION" if paused_rfqs else "NOMINAL",
                "real_rfq_count": len(real_rfqs),
                "dryrun_rfq_count": len(dryrun_rfqs),
                "paused_hitl_count": len(paused_rfqs),
                "real_bid_pipeline_sar": round(sum(float(r.get("total_bid_sar", 0.0)) for r in real_rfqs), 2),
                "dryrun_bid_pipeline_sar": round(sum(float(r.get("total_bid_sar", 0.0)) for r in dryrun_rfqs), 2),
            },
        },
        "rfqs": rfqs,
        "telemetry": telemetry,
    }
