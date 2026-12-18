import type {
  CapacityState,
  HealthResponse,
  LeadsResponse,
  MilestonesRecord,
  OutreachOutcomeState,
  PortalState,
  ProofState,
  ReadinessResponse,
  RfqsResponse,
  TelemetryResponse,
} from "./types";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (errBody && typeof errBody.detail === "string") {
        message = errBody.detail;
      }
    } catch {
      const text = await res.text();
      if (text) message = text.slice(0, 300);
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => requestJson<HealthResponse>("/api/health"),

  readiness: (client = "SABIC") =>
    requestJson<ReadinessResponse>(`/api/readiness?client=${encodeURIComponent(client)}`),

  patchReadiness: (
    payload: {
      portals?: Record<string, { status: PortalState; reference?: string; notes?: string }>;
      documents?: Record<
        string,
        { proof_status: ProofState; recorded_value?: string; evidence_ref?: string; notes?: string }
      >;
      delivery_capacity?: {
        status: CapacityState;
        equipment_availability_confirmed: boolean;
        certified_crews_confirmed: boolean;
        notes: string;
      };
      milestones?: Partial<MilestonesRecord>;
    },
    client = "SABIC"
  ) =>
    requestJson<ReadinessResponse>(`/api/readiness?client=${encodeURIComponent(client)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  leads: (mode: "ALL" | "REAL" | "DRY_RUN" = "ALL") =>
    requestJson<LeadsResponse>(`/api/leads?mode=${mode}`),

  uploadLeads: (file: File, dataMode: "DRY_RUN" | "REAL") => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("data_mode", dataMode);
    return requestJson<{ total_active_leads: number; sabic_priority_1_count: number; data_mode: string }>(
      "/api/leads/upload",
      { method: "POST", body: fd }
    );
  },

  updateLeadOutcome: (email: string, outcome: OutreachOutcomeState, notes: string) =>
    requestJson<{ saved: unknown; send_policy: string }>(
      `/api/leads/${encodeURIComponent(email)}/outcome`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outcome, notes }),
      }
    ),

  rfqs: () => requestJson<RfqsResponse>("/api/rfqs"),

  uploadRfqBoq: (fd: FormData) =>
    requestJson<Record<string, unknown>>("/api/rfqs/upload", { method: "POST", body: fd }),

  decideRfq: (rfqId: string, decision: "approved" | "rejected", notes: string, dataMode: string) =>
    requestJson<{
      rfq_id: string;
      final_status: string;
      gross_margin_pct: number;
      brief: string;
      exports: Record<string, string>;
    }>(`/api/rfqs/${encodeURIComponent(rfqId)}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, notes, data_mode: dataMode }),
    }),

  telemetry: () => requestJson<TelemetryResponse>("/api/telemetry"),
};

export function formatSar(value: number): string {
  return new Intl.NumberFormat("en-SA", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}