from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

RESULT_MARKER = "__BRIDGE_JSON__:"


def _repo_python(repo_dir: Path) -> str:
    candidate = repo_dir / ".venv" / "Scripts" / "python.exe"
    return str(candidate) if candidate.exists() else sys.executable


def _invoke_repo_script(repo_dir: Path, script: str, payload: dict[str, Any]) -> Any:
    if not repo_dir.exists():
        raise FileNotFoundError(f"Repository directory not found: {repo_dir}")

    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"
    env["BRIDGE_PAYLOAD_JSON"] = json.dumps(payload)

    proc = subprocess.run(
        [_repo_python(repo_dir), "-"],
        input=script,
        cwd=str(repo_dir),
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
        timeout=60,
    )

    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "Unknown subprocess error").strip()
        raise RuntimeError(f"Bridge call failed in {repo_dir.name}: {detail[-800:]}")

    for line in reversed(proc.stdout.splitlines()):
        if line.startswith(RESULT_MARKER):
            return json.loads(line[len(RESULT_MARKER):])

    raise RuntimeError(f"Bridge call in {repo_dir.name} returned no structured JSON marker.")


def run_stage1_evaluate(stage1_dir: Path, dossier_dict: dict[str, Any]) -> dict[str, Any]:
    script = """
import json, os
from src.tier_compliance import VendorDossier, evaluate_tier_compliance

payload = json.loads(os.environ["BRIDGE_PAYLOAD_JSON"])
dossier = VendorDossier(**payload)
result = evaluate_tier_compliance(dossier)
if hasattr(result, "model_dump"):
    result = result.model_dump()
print("__BRIDGE_JSON__:" + json.dumps(result))
"""
    return _invoke_repo_script(stage1_dir, script, dossier_dict)


def run_stage2_apollo_load(
    stage2_dir: Path,
    csv_path: Path,
    output_json_path: Path,
    include_closed: bool = False,
) -> dict[str, Any]:
    script = """
import json, os
from pathlib import Path
from src.apollo_pipeline import export_prioritized_queue, load_and_prioritize_apollo_leads

payload = json.loads(os.environ["BRIDGE_PAYLOAD_JSON"])
leads = load_and_prioritize_apollo_leads(payload["csv_path"], include_closed=payload["include_closed"])
out_path = export_prioritized_queue(leads, payload["output_json_path"])
data = json.loads(out_path.read_text(encoding="utf-8"))
data["exported_path"] = str(out_path.resolve())
print("__BRIDGE_JSON__:" + json.dumps(data))
"""
    return _invoke_repo_script(
        stage2_dir,
        script,
        {
            "csv_path": str(csv_path.resolve()),
            "output_json_path": str(output_json_path.resolve()),
            "include_closed": include_closed,
        },
    )


def run_stage3_list_checkpoints(stage3_dir: Path, db_path: Path, data_mode_label: str) -> list[dict[str, Any]]:
    if not db_path.exists():
        return []
    script = """
import json, os, sqlite3
from pathlib import Path
from src.graph import build_rfq_graph

payload = json.loads(os.environ["BRIDGE_PAYLOAD_JSON"])
db_path = Path(payload["db_path"])
conn = sqlite3.connect(str(db_path))
try:
    cur = conn.execute("SELECT DISTINCT thread_id FROM checkpoints")
    thread_ids = [r[0] for r in cur.fetchall() if r[0]]
except sqlite3.OperationalError:
    thread_ids = []
finally:
    conn.close()

items = []
if thread_ids:
    graph = build_rfq_graph(db_path=db_path)
    for tid in thread_ids:
        snap = graph.get_state({"configurable": {"thread_id": tid}})
        vals = snap.values or {}
        rfq_obj = vals.get("rfq") or {}
        if not rfq_obj:
            continue
        is_paused = bool(snap.next)
        client_name = str(rfq_obj.get("client", "Unknown Client"))
        items.append({
            "rfq_id": rfq_obj.get("rfq_id", tid),
            "client": client_name,
            "project_name": rfq_obj.get("project_name", ""),
            "site_location": rfq_obj.get("site_location", "Al Jubail Industrial City"),
            "tier": int(rfq_obj.get("tier", 1)),
            "priority_account": rfq_obj.get(
                "priority_account",
                "PRIORITY_1_SABIC" if "sabic" in client_name.lower() else "STANDARD",
            ),
            "data_mode": rfq_obj.get("data_mode", payload["data_mode_label"]),
            "delivery_capacity_confirmed": bool(rfq_obj.get("delivery_capacity_confirmed", False)),
            "capacity_notes": rfq_obj.get("capacity_notes", ""),
            "total_cost_sar": vals.get("total_cost_sar", 0.0),
            "total_bid_sar": vals.get("total_bid_sar", 0.0),
            "gross_margin_pct": vals.get("gross_margin_pct", 0.0),
            "status": "PAUSED_HITL" if is_paused else vals.get("final_status", "COMPLETED"),
            "requires_hitl": is_paused or bool(vals.get("requires_hitl", False)),
            "escalation_reasons": vals.get("escalation_reasons", []),
            "override_notes": vals.get("override_notes", ""),
            "line_item_count": len(rfq_obj.get("line_items", [])),
            "source": "sqlite_checkpoint",
        })
print("__BRIDGE_JSON__:" + json.dumps(items))
"""
    return _invoke_repo_script(
        stage3_dir,
        script,
        {"db_path": str(db_path.resolve()), "data_mode_label": data_mode_label},
    )


def run_stage3_upload_boq(
    stage3_dir: Path,
    *,
    boq_path: Path,
    rfq_id: str | None,
    client: str,
    project_name: str,
    site_location: str,
    tier: int,
    data_mode: str,
    delivery_capacity_confirmed: bool,
    capacity_notes: str,
    db_path: Path,
    export_dir: Path,
) -> dict[str, Any]:
    script = """
import json, os
from pathlib import Path
from src.config_loader import load_production_config
from src.graph import build_rfq_graph
from src.loader import load_rfq_from_boq
from src.quotation_exporter import export_quotation_files

payload = json.loads(os.environ["BRIDGE_PAYLOAD_JSON"])
prod_cfg = load_production_config("config/lusail_vertex_prod.json")
rfq_data = load_rfq_from_boq(
    payload["boq_path"],
    rfq_id=payload["rfq_id"] or None,
    client=payload["client"],
    project_name=payload["project_name"],
    site_location=payload["site_location"],
    multi_sheet=prod_cfg.boq_and_quotation.multi_sheet_enabled,
)
rfq_data["tier"] = payload["tier"]
rfq_data["data_mode"] = payload["data_mode"]
rfq_data["delivery_capacity_confirmed"] = payload["delivery_capacity_confirmed"]
rfq_data["capacity_notes"] = payload["capacity_notes"]
rfq_data["priority_account"] = (
    "PRIORITY_1_SABIC"
    if any(acct.lower() in rfq_data["client"].lower() for acct in prod_cfg.lead_pipeline.priority_1_accounts)
    else f"TIER_{payload['tier']}_STANDARD"
)

db_path = Path(payload["db_path"])
db_path.parent.mkdir(parents=True, exist_ok=True)
graph = build_rfq_graph(db_path=db_path)
cfg = {"configurable": {"thread_id": rfq_data["rfq_id"]}}
state = graph.invoke({"rfq": rfq_data}, config=cfg)
snap = graph.get_state(cfg)
is_paused = bool(snap.next)

exports = {}
if not is_paused:
    out_dir = Path(payload["export_dir"]) / rfq_data["rfq_id"]
    csv_path, xlsx_path = export_quotation_files(state, output_dir=out_dir, config=prod_cfg)
    exports = {"csv": str(csv_path.resolve()), "xlsx": str(xlsx_path.resolve())}

result = {
    "rfq_id": rfq_data["rfq_id"],
    "client": rfq_data["client"],
    "project_name": rfq_data["project_name"],
    "site_location": rfq_data["site_location"],
    "tier": rfq_data["tier"],
    "priority_account": rfq_data["priority_account"],
    "data_mode": rfq_data["data_mode"],
    "delivery_capacity_confirmed": rfq_data["delivery_capacity_confirmed"],
    "line_item_count": len(rfq_data["line_items"]),
    "total_cost_sar": state.get("total_cost_sar", 0.0),
    "total_bid_sar": state.get("total_bid_sar", 0.0),
    "gross_margin_pct": state.get("gross_margin_pct", 0.0),
    "status": "PAUSED_HITL" if is_paused else state.get("final_status", "AUTO_APPROVED"),
    "requires_hitl": is_paused,
    "escalation_reasons": state.get("escalation_reasons", []),
    "exports": exports,
}
print("__BRIDGE_JSON__:" + json.dumps(result))
"""
    return _invoke_repo_script(
        stage3_dir,
        script,
        {
            "boq_path": str(boq_path.resolve()),
            "rfq_id": rfq_id,
            "client": client,
            "project_name": project_name,
            "site_location": site_location,
            "tier": tier,
            "data_mode": data_mode,
            "delivery_capacity_confirmed": delivery_capacity_confirmed,
            "capacity_notes": capacity_notes,
            "db_path": str(db_path.resolve()),
            "export_dir": str(export_dir.resolve()),
        },
    )


def run_stage3_decision(
    stage3_dir: Path,
    *,
    rfq_id: str,
    decision: str,
    notes: str,
    db_path: Path,
    export_dir: Path,
) -> dict[str, Any]:
    script = """
import json, os
from pathlib import Path
from langgraph.types import Command
from src.config_loader import load_production_config, parse_hitl_decision
from src.graph import build_rfq_graph
from src.quotation_exporter import export_quotation_files

payload = json.loads(os.environ["BRIDGE_PAYLOAD_JSON"])
prod_cfg = load_production_config("config/lusail_vertex_prod.json")
graph = build_rfq_graph(db_path=Path(payload["db_path"]))
cfg = {"configurable": {"thread_id": payload["rfq_id"]}}
snap = graph.get_state(cfg)
if not snap.values:
    raise ValueError(f"No checkpoint found for rfq_id '{payload['rfq_id']}'.")
if not snap.next:
    raise ValueError(f"RFQ '{payload['rfq_id']}' is not paused for HITL review.")

canonical = parse_hitl_decision(payload["decision"])
final_state = graph.invoke(
    Command(resume={"decision": canonical, "notes": payload["notes"]}),
    config=cfg,
)

out_dir = Path(payload["export_dir"]) / payload["rfq_id"]
out_dir.mkdir(parents=True, exist_ok=True)
csv_path, xlsx_path = export_quotation_files(final_state, output_dir=out_dir, config=prod_cfg)

rfq = final_state["rfq"]
brief_lines = [
    f"- RFQ {rfq['rfq_id']} ({rfq.get('data_mode', 'DRY_RUN')}) for {rfq['client']}: {final_state['final_status']}.",
    f"- Cost: {final_state['total_cost_sar']:,.2f} SAR | Bid (Excl. VAT): {final_state['total_bid_sar']:,.2f} SAR | Margin: {final_state['gross_margin_pct']}%.",
    f"- Override decision: {canonical} | Notes: {payload['notes'] or 'N/A'}.",
    f"- Delivery capacity confirmed: {bool(rfq.get('delivery_capacity_confirmed', False))}. No external submission performed.",
]
brief = "\\n".join(brief_lines)
(out_dir / "triage_brief.md").write_text(
    f"# Commercial Triage Brief - {rfq['rfq_id']}\\n\\n{brief}\\n",
    encoding="utf-8",
)
(out_dir / "triage_output.json").write_text(
    json.dumps({
        "rfq_id": rfq["rfq_id"],
        "client": rfq["client"],
        "data_mode": rfq.get("data_mode", "DRY_RUN"),
        "final_status": final_state["final_status"],
        "total_cost_sar": final_state["total_cost_sar"],
        "total_bid_sar": final_state["total_bid_sar"],
        "gross_margin_pct": final_state["gross_margin_pct"],
        "escalation_reasons": final_state.get("escalation_reasons", []),
        "override_notes": final_state.get("override_notes", ""),
        "executive_brief": brief,
    }, indent=2, ensure_ascii=False),
    encoding="utf-8",
)

print("__BRIDGE_JSON__:" + json.dumps({
    "rfq_id": rfq["rfq_id"],
    "client": rfq["client"],
    "data_mode": rfq.get("data_mode", "DRY_RUN"),
    "final_status": final_state["final_status"],
    "total_cost_sar": final_state["total_cost_sar"],
    "total_bid_sar": final_state["total_bid_sar"],
    "gross_margin_pct": final_state["gross_margin_pct"],
    "override_notes": final_state.get("override_notes", ""),
    "delivery_capacity_confirmed": bool(rfq.get("delivery_capacity_confirmed", False)),
    "brief": brief,
    "exports": {
        "csv": str(csv_path.resolve()),
        "xlsx": str(xlsx_path.resolve()),
        "brief_md": str((out_dir / "triage_brief.md").resolve()),
    },
}))
"""
    return _invoke_repo_script(
        stage3_dir,
        script,
        {
            "rfq_id": rfq_id,
            "decision": decision,
            "notes": notes,
            "db_path": str(db_path.resolve()),
            "export_dir": str(export_dir.resolve()),
        },
    )
