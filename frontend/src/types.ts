export type PortalState = "NOT_STARTED" | "IN_PROGRESS" | "APPROVED" | "EXPIRED";
export type ProofState = "PENDING_PROOF" | "VERIFIED" | "CONFLICT_UNRESOLVED" | "EXPIRED";
export type CapacityState = "UNSETTLED" | "PARTIAL_CONFIRMED" | "CONFIRMED_READY";
export type OutreachOutcomeState =
  | "DRAFT_HELD"
  | "SENT_MANUALLY"
  | "REPLIED"
  | "MEETING_BOOKED"
  | "NO_REPLY"
  | "BOUNCED";

export interface HealthResponse {
  status: string;
  mode: string;
  timestamp_utc: string;
  company: string;
  priority_1_accounts: string[];
  repositories: {
    stage1_prequal: boolean;
    stage2_outreach: boolean;
    stage3_rfq_triage: boolean;
  };
}

export interface PortalRecord {
  label: string;
  status: PortalState;
  reference: string;
  notes: string;
}

export interface DocumentProofRecord {
  label: string;
  proof_status: ProofState;
  recorded_value: string;
  evidence_ref: string;
  notes: string;
}

export interface DeliveryCapacityRecord {
  status: CapacityState;
  equipment_availability_confirmed: boolean;
  certified_crews_confirmed: boolean;
  notes: string;
}

export interface MilestonesRecord {
  dry_run_25_apollo_completed: boolean;
  dry_run_sample_boq_completed: boolean;
  first_real_rfq_submitted: boolean;
  first_sabic_or_samsung_reply: boolean;
}

export interface BidGate {
  client: string;
  ready_for_live_bid: boolean;
  blocker_count: number;
  blockers: string[];
}

export interface ReadinessResponse {
  readiness: {
    updated_at_utc: string;
    outbound_sending_enabled: boolean;
    send_policy: string;
    portals: Record<string, PortalRecord>;
    documents: Record<string, DocumentProofRecord>;
    delivery_capacity: DeliveryCapacityRecord;
    milestones: MilestonesRecord;
  };
  bid_gate: BidGate;
}

export interface LeadRecord {
  lead_id?: string;
  company?: string;
  company_name?: string;
  contact_name: string;
  title?: string;
  contact_role?: string;
  email: string;
  city?: string;
  status: string;
  priority_rank?: number;
  priority_tier?: string;
  data_mode: "REAL" | "DRY_RUN";
  send_lock: string;
  outreach_outcome: OutreachOutcomeState;
  outcome_notes: string;
}

export interface LeadsResponse {
  stage: string;
  send_policy: string;
  total_leads: number;
  sabic_priority_1_count: number;
  ready_for_crm_count: number;
  replied_or_meeting_count: number;
  leads: LeadRecord[];
}

export interface RfqRecord {
  rfq_id: string;
  client: string;
  project_name: string;
  site_location?: string;
  tier?: number;
  priority_account?: string;
  data_mode: "REAL_RFQ" | "DRY_RUN" | string;
  delivery_capacity_confirmed?: boolean;
  capacity_notes?: string;
  total_cost_sar: number;
  total_bid_sar: number;
  gross_margin_pct: number;
  status: string;
  requires_hitl: boolean;
  escalation_reasons: string[];
  override_notes?: string;
  line_item_count?: number;
  source?: string;
}

export interface RfqsResponse {
  count: number;
  real_count: number;
  dryrun_count: number;
  paused_hitl_count: number;
  total_bid_pipeline_sar: number;
  real_bid_pipeline_sar: number;
  dryrun_bid_pipeline_sar: number;
  rfqs: RfqRecord[];
}

export interface TelemetryEvent {
  audit_id?: string;
  timestamp_utc?: string;
  stage?: string;
  operation?: string;
  model?: string;
  status?: string;
  latency_ms?: number;
  total_tokens?: number;
  estimated_cost_usd?: number;
  metadata?: Record<string, unknown>;
}

export interface TelemetryResponse {
  event_count: number;
  total_tokens: number;
  total_estimated_cost_usd: number;
  avg_latency_ms: number;
  events: TelemetryEvent[];
}