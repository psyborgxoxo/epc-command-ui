from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
from pydantic import BaseModel, Field

PortalState = Literal["NOT_STARTED", "IN_PROGRESS", "APPROVED", "EXPIRED"]
ProofState = Literal["PENDING_PROOF", "VERIFIED", "CONFLICT_UNRESOLVED", "EXPIRED"]
CapacityState = Literal["UNSETTLED", "PARTIAL_CONFIRMED", "CONFIRMED_READY"]
OutreachOutcomeState = Literal[
    "DRAFT_HELD",
    "SENT_MANUALLY",
    "REPLIED",
    "MEETING_BOOKED",
    "NO_REPLY",
    "BOUNCED",
]


class PortalRecord(BaseModel):
    label: str
    status: PortalState = "IN_PROGRESS"
    reference: str = ""
    notes: str = ""


class DocumentProofRecord(BaseModel):
    label: str
    proof_status: ProofState = "PENDING_PROOF"
    recorded_value: str = ""
    evidence_ref: str = ""
    notes: str = ""


class DeliveryCapacityRecord(BaseModel):
    status: CapacityState = "UNSETTLED"
    equipment_availability_confirmed: bool = False
    certified_crews_confirmed: bool = False
    notes: str = "Confirm equipment, crane, and certified crew availability per package before bidding."


class MilestonesRecord(BaseModel):
    dry_run_25_apollo_completed: bool = False
    dry_run_sample_boq_completed: bool = False
    first_real_rfq_submitted: bool = False
    first_sabic_or_samsung_reply: bool = False


class ReadinessState(BaseModel):
    updated_at_utc: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    outbound_sending_enabled: bool = False
    send_policy: str = "DRAFT_HOLD_NO_SEND"
    portals: dict[str, PortalRecord] = Field(default_factory=dict)
    documents: dict[str, DocumentProofRecord] = Field(default_factory=dict)
    delivery_capacity: DeliveryCapacityRecord = Field(default_factory=DeliveryCapacityRecord)
    milestones: MilestonesRecord = Field(default_factory=MilestonesRecord)


def build_default_readiness() -> ReadinessState:
    return ReadinessState(
        outbound_sending_enabled=False,
        send_policy="DRAFT_HOLD_NO_SEND",
        portals={
            "sap_ariba": PortalRecord(
                label="SAP Ariba Portal",
                status="IN_PROGRESS",
                notes="Registration must be APPROVED before live portal bidding.",
            ),
            "sabic_achilles": PortalRecord(
                label="SABIC / Achilles Qualification",
                status="IN_PROGRESS",
                notes="Qualification status must be verified externally; automation does not expedite approval.",
            ),
            "saudi_aramco": PortalRecord(
                label="Saudi Aramco Vendor Portal",
                status="IN_PROGRESS",
                notes="Confirm active approval status and single official Vendor ID.",
            ),
        },
        documents={
            "aramco_vendor_id": DocumentProofRecord(
                label="Saudi Aramco Vendor ID",
                proof_status="CONFLICT_UNRESOLVED",
                recorded_value="10121275 (config/report)",
                notes="Conflicting Vendor IDs noted across documents; reconcile from official portal screenshot.",
            ),
            "cr_certificate": DocumentProofRecord(
                label="Commercial Registration (CR)",
                proof_status="PENDING_PROOF",
                recorded_value="7054851188",
                notes="Attach active CR PDF and expiry date.",
            ),
            "zatca_vat": DocumentProofRecord(
                label="ZATCA / VAT Certificate",
                proof_status="PENDING_PROOF",
                recorded_value="314919246900003",
                notes="Attach active ZATCA certificate PDF.",
            ),
            "gosi_certificate": DocumentProofRecord(
                label="GOSI Compliance Certificate",
                proof_status="PENDING_PROOF",
                notes="Verify current validity window prior to submission.",
            ),
            "iso_certs": DocumentProofRecord(
                label="ISO 9001 / 14001 / 45001",
                proof_status="PENDING_PROOF",
                notes="Confirm accredited certificates and expiry dates.",
            ),
            "trir_records": DocumentProofRecord(
                label="TRIR Safety Records",
                proof_status="PENDING_PROOF",
                notes="Auditable HSE log required; code caps (0.50/0.80/1.00) are unconfirmed defaults.",
            ),
            "group_ccc": DocumentProofRecord(
                label="Cybersecurity Compliance (CCC / SACS-210)",
                proof_status="PENDING_PROOF",
                notes="Confirm tier requirement directly on client portal.",
            ),
            "margin_policy_signoff": DocumentProofRecord(
                label="Margin Floors & Escalation Caps Sign-Off",
                proof_status="PENDING_PROOF",
                recorded_value="18% / 20% / 22% | 500k / 1M SAR",
                notes="Defaults written in code; awaiting Lusail Vertex management sign-off.",
            ),
            "quotation_export_schema": DocumentProofRecord(
                label="Quotation Software Import Columns",
                proof_status="PENDING_PROOF",
                recorded_value="9-column CSV/XLSX template",
                notes="Verify exact column order against live quotation software import sample.",
            ),
        },
        delivery_capacity=DeliveryCapacityRecord(),
        milestones=MilestonesRecord(),
    )


def load_readiness(path: Path) -> ReadinessState:
    if not path.exists():
        state = build_default_readiness()
        save_readiness(path, state)
        return state
    raw = json.loads(path.read_text(encoding="utf-8-sig"))
    state = ReadinessState.model_validate(raw)
    state.outbound_sending_enabled = False
    state.send_policy = "DRAFT_HOLD_NO_SEND"
    return state


def save_readiness(path: Path, state: ReadinessState) -> ReadinessState:
    path.parent.mkdir(parents=True, exist_ok=True)
    state.updated_at_utc = datetime.now(timezone.utc).isoformat()
    state.outbound_sending_enabled = False
    state.send_policy = "DRAFT_HOLD_NO_SEND"
    path.write_text(state.model_dump_json(indent=2), encoding="utf-8")
    return state


def evaluate_bid_readiness(state: ReadinessState, client_name: str = "") -> dict:
    blockers: list[str] = []
    client_lower = client_name.lower()

    if "sabic" in client_lower:
        required_portals = ("sap_ariba", "sabic_achilles")
    elif "aramco" in client_lower:
        required_portals = ("saudi_aramco",)
    else:
        required_portals = tuple(state.portals.keys())

    for key in required_portals:
        portal = state.portals.get(key)
        if portal and portal.status != "APPROVED":
            blockers.append(f"Portal '{portal.label}' is {portal.status} (must be APPROVED before live bidding).")

    for doc in state.documents.values():
        if doc.proof_status == "CONFLICT_UNRESOLVED":
            blockers.append(f"Audit conflict: '{doc.label}' is CONFLICT_UNRESOLVED.")
        elif doc.proof_status == "EXPIRED":
            blockers.append(f"Audit failure: '{doc.label}' is EXPIRED.")
        elif doc.proof_status == "PENDING_PROOF":
            blockers.append(f"Audit gap: '{doc.label}' is PENDING_PROOF.")

    if state.delivery_capacity.status != "CONFIRMED_READY":
        blockers.append(
            f"Delivery capacity is {state.delivery_capacity.status} "
            "(equipment/crews must be confirmed per package before submission)."
        )

    return {
        "client": client_name or "General KSA EPC",
        "ready_for_live_bid": len(blockers) == 0,
        "blocker_count": len(blockers),
        "blockers": blockers,
    }


def load_outreach_outcomes(path: Path) -> dict[str, dict]:
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except Exception:
        return {}


def save_outreach_outcome(
    path: Path,
    email: str,
    outcome: OutreachOutcomeState,
    notes: str = "",
) -> dict:
    path.parent.mkdir(parents=True, exist_ok=True)
    outcomes = load_outreach_outcomes(path)
    key = email.strip().lower()
    entry = {
        "email": key,
        "outcome": outcome,
        "notes": notes.strip(),
        "updated_at_utc": datetime.now(timezone.utc).isoformat(),
    }
    outcomes[key] = entry
    path.write_text(json.dumps(outcomes, indent=2), encoding="utf-8")
    return entry
