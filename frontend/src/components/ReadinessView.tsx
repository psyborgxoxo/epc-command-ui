import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ShieldAlert } from "lucide-react";
import { api } from "../api";
import type {
  CapacityState,
  MilestonesRecord,
  PortalState,
  ProofState,
  ReadinessResponse,
} from "../types";

interface Props {
  data: ReadinessResponse | null;
  clientScope: string;
  onClientScopeChange: (c: string) => void;
  onApply: (next: ReadinessResponse) => void;
}

const PORTAL_OPTIONS: PortalState[] = ["NOT_STARTED", "IN_PROGRESS", "APPROVED", "EXPIRED"];
const PROOF_OPTIONS: ProofState[] = ["PENDING_PROOF", "VERIFIED", "CONFLICT_UNRESOLVED", "EXPIRED"];
const CAPACITY_OPTIONS: CapacityState[] = ["UNSETTLED", "PARTIAL_CONFIRMED", "CONFIRMED_READY"];

function statusSelectStyle(status: ProofState | PortalState | CapacityState): string {
  if (status === "VERIFIED" || status === "APPROVED" || status === "CONFIRMED_READY")
    return "border-[#B7DFB7] bg-[#EEF7EE] text-[#136E13]";
  if (status === "CONFLICT_UNRESOLVED" || status === "EXPIRED")
    return "border-[#EBB8B8] bg-[#FDF0F0] text-[#BB0000]";
  if (status === "IN_PROGRESS" || status === "PARTIAL_CONFIRMED")
    return "border-[#F5CEA3] bg-[#FEF5EC] text-[#9F4F00]";
  return "border-[#CFD8E2] bg-[#F0F3F6] text-[#4D647D]";
}

function statusBorderAccent(status: ProofState | PortalState | CapacityState): string {
  if (status === "VERIFIED" || status === "APPROVED" || status === "CONFIRMED_READY")
    return "border-l-[#188918]";
  if (status === "CONFLICT_UNRESOLVED" || status === "EXPIRED")
    return "border-l-[#BB0000]";
  if (status === "IN_PROGRESS" || status === "PARTIAL_CONFIRMED")
    return "border-l-[#FF9700]";
  return "border-l-[#788FA6]";
}

export function ReadinessView({ data, clientScope, onClientScopeChange, onApply }: Props) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!data) {
    return (
      <div className="fiori-card p-6 text-sm text-[#556B82]">
        Loading readiness gates...
      </div>
    );
  }

  const { readiness, bid_gate } = data;

  async function commitPatch(
    key: string,
    optimisticNext: ReadinessResponse,
    patchFn: () => Promise<ReadinessResponse>
  ) {
    const previous = data!;
    setBusyKey(key);
    setSavedKey(null);
    setFeedback(null);
    onApply(optimisticNext);

    try {
      const serverNext = await patchFn();
      onApply(serverNext);
      setSavedKey(key);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setSavedKey(null), 1500);
    } catch (err) {
      onApply(previous);
      setFeedback(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }

  const renderBadge = (key: string) => {
    if (busyKey === key) {
      return (
        <span className="rounded bg-[#EBF3FE] px-1.5 py-0.5 text-[10px] font-semibold text-[#0070F2]">
          Saving…
        </span>
      );
    }
    if (savedKey === key) {
      return (
        <span className="rounded bg-[#EEF7EE] px-1.5 py-0.5 text-[10px] font-semibold text-[#136E13]">
          Saved
        </span>
      );
    }
    return null;
  };

  const milestoneItems: { key: keyof MilestonesRecord; label: string }[] = [
    { key: "dry_run_25_apollo_completed", label: "Dry run completed with 25-contact Apollo CSV template" },
    { key: "dry_run_sample_boq_completed", label: "Dry run completed with multi-tab sample BOQ Excel workbook" },
    { key: "first_real_rfq_submitted", label: "Milestone 1: First real RFQ priced & submitted (human sign-off at each step)" },
    { key: "first_sabic_or_samsung_reply", label: "Milestone 2: First reply received from a SABIC or Samsung E&A contact" },
  ];

  return (
    <div className="space-y-5">
      <div
        className={`fiori-card border-l-4 p-5 ${
          bid_gate.ready_for_live_bid
            ? "border-l-[#188918] bg-[#F5FBF5]"
            : "border-l-[#BB0000] bg-[#FEF8F8]"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            {bid_gate.ready_for_live_bid ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#188918]" />
            ) : (
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#BB0000]" />
            )}
            <div>
              <h2 className="text-sm font-semibold text-[#1D2D3E]">
                Live Bid Gate ({bid_gate.client}):{" "}
                <span className={bid_gate.ready_for_live_bid ? "text-[#136E13]" : "text-[#BB0000]"}>
                  {bid_gate.ready_for_live_bid
                    ? "READY"
                    : `BLOCKED — ${bid_gate.blocker_count} unresolved items`}
                </span>
              </h2>
              <p className="mt-0.5 text-xs text-[#556B82]">
                Outbound policy:{" "}
                <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#1D2D3E] ring-1 ring-[#DDE3E9]">
                  {readiness.send_policy}
                </span>{" "}
                · Hard-locked off in staging.
              </p>
            </div>
          </div>
          <select
            value={clientScope}
            onChange={(e) => onClientScopeChange(e.target.value)}
            className="rounded-md border border-[#BFCBD6] bg-white px-3 py-2 text-xs font-semibold text-[#1D2D3E] shadow-xs focus:border-[#0070F2] focus:outline-none focus:ring-2 focus:ring-[#0070F2]/20"
          >
            <option value="SABIC">Gate Scope: SABIC (Ariba + Achilles)</option>
            <option value="Saudi Aramco">Gate Scope: Saudi Aramco</option>
            <option value="General">Gate Scope: All Portals</option>
          </select>
        </div>

        {!bid_gate.ready_for_live_bid && (
          <ul className="mt-4 grid gap-2 text-xs text-[#1D2D3E] md:grid-cols-2">
            {bid_gate.blockers.map((b, i) => (
              <li
                key={i}
                className="flex items-start gap-2 rounded-md border border-[#EBB8B8]/80 bg-white px-3 py-2"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#BB0000]" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
        )}
        {feedback && (
          <div className="mt-3 rounded border border-[#EBB8B8] bg-white px-3 py-2 text-xs font-medium text-[#BB0000]">
            Error: {feedback}
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="fiori-card p-5">
          <div className="mb-3 flex items-center justify-between border-b border-[#EDF1F4] pb-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0047AF]">
              1. Client Portal Registrations
            </h3>
            <span className="text-[11px] text-[#556B82]">Official approval proof required</span>
          </div>
          <div className="space-y-3">
            {Object.entries(readiness.portals).map(([key, p]) => (
              <div
                key={key}
                className={`rounded-lg border border-[#DDE3E9] border-l-4 bg-[#FAFBFD] p-3.5 ${statusBorderAccent(p.status)}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#1D2D3E]">{p.label}</span>
                    {renderBadge(key)}
                  </div>
                  <select
                    disabled={busyKey === key}
                    value={p.status}
                    onChange={(e) => {
                      const nextStatus = e.target.value as PortalState;
                      void commitPatch(
                        key,
                        {
                          ...data,
                          readiness: {
                            ...readiness,
                            portals: {
                              ...readiness.portals,
                              [key]: { ...p, status: nextStatus },
                            },
                          },
                        },
                        () => api.patchReadiness({ portals: { [key]: { status: nextStatus } } }, clientScope)
                      );
                    }}
                    className={`rounded-md border px-2.5 py-1 text-xs font-semibold disabled:opacity-60 ${statusSelectStyle(p.status)}`}
                  >
                    {PORTAL_OPTIONS.map((opt) => (
                      <option key={opt} value={opt} className="bg-white text-[#1D2D3E]">
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="mt-1.5 text-xs text-[#556B82]">{p.notes}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-5">
          <div className="fiori-card p-5">
            <div className="mb-3 flex items-center justify-between border-b border-[#EDF1F4] pb-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0047AF]">
                2. Delivery Capacity Gate
              </h3>
              {renderBadge("capacity")}
            </div>
            <div
              className={`space-y-3 rounded-lg border border-[#DDE3E9] border-l-4 bg-[#FAFBFD] p-4 ${statusBorderAccent(
                readiness.delivery_capacity.status
              )}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#1D2D3E]">Overall Capacity Status</span>
                <select
                  disabled={busyKey === "capacity"}
                  value={readiness.delivery_capacity.status}
                  onChange={(e) => {
                    const nextCap = {
                      ...readiness.delivery_capacity,
                      status: e.target.value as CapacityState,
                    };
                    void commitPatch(
                      "capacity",
                      { ...data, readiness: { ...readiness, delivery_capacity: nextCap } },
                      () => api.patchReadiness({ delivery_capacity: nextCap }, clientScope)
                    );
                  }}
                  className={`rounded-md border px-2.5 py-1 text-xs font-semibold disabled:opacity-60 ${statusSelectStyle(
                    readiness.delivery_capacity.status
                  )}`}
                >
                  {CAPACITY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt} className="bg-white text-[#1D2D3E]">
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[#E6ECF1] bg-white px-3 py-2 text-xs font-medium text-[#1D2D3E] hover:border-[#BFCBD6]">
                <input
                  type="checkbox"
                  disabled={busyKey === "capacity"}
                  checked={readiness.delivery_capacity.equipment_availability_confirmed}
                  onChange={(e) => {
                    const nextCap = {
                      ...readiness.delivery_capacity,
                      equipment_availability_confirmed: e.target.checked,
                    };
                    void commitPatch(
                      "capacity",
                      { ...data, readiness: { ...readiness, delivery_capacity: nextCap } },
                      () => api.patchReadiness({ delivery_capacity: nextCap }, clientScope)
                    );
                  }}
                  className="h-4 w-4 rounded border-[#BFCBD6] accent-[#0070F2]"
                />
                Cranes / heavy equipment availability confirmed
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[#E6ECF1] bg-white px-3 py-2 text-xs font-medium text-[#1D2D3E] hover:border-[#BFCBD6]">
                <input
                  type="checkbox"
                  disabled={busyKey === "capacity"}
                  checked={readiness.delivery_capacity.certified_crews_confirmed}
                  onChange={(e) => {
                    const nextCap = {
                      ...readiness.delivery_capacity,
                      certified_crews_confirmed: e.target.checked,
                    };
                    void commitPatch(
                      "capacity",
                      { ...data, readiness: { ...readiness, delivery_capacity: nextCap } },
                      () => api.patchReadiness({ delivery_capacity: nextCap }, clientScope)
                    );
                  }}
                  className="h-4 w-4 rounded border-[#BFCBD6] accent-[#0070F2]"
                />
                Certified crews &amp; manpower availability confirmed
              </label>
              <p className="text-xs text-[#556B82]">{readiness.delivery_capacity.notes}</p>
            </div>
          </div>

          <div className="fiori-card p-5">
            <div className="mb-3 border-b border-[#EDF1F4] pb-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0047AF]">
                3. Business Milestones
              </h3>
            </div>
            <div className="space-y-2">
              {milestoneItems.map((m) => (
                <label
                  key={m.key}
                  className="flex cursor-pointer items-start justify-between gap-2.5 rounded-lg border border-[#DDE3E9] bg-[#FAFBFD] p-3 text-xs font-medium text-[#1D2D3E] transition hover:border-[#0070F2]/50 hover:bg-[#EBF3FE]/30"
                >
                  <span className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      disabled={busyKey === m.key}
                      checked={readiness.milestones[m.key]}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        void commitPatch(
                          m.key,
                          {
                            ...data,
                            readiness: {
                              ...readiness,
                              milestones: { ...readiness.milestones, [m.key]: checked },
                            },
                          },
                          () => api.patchReadiness({ milestones: { [m.key]: checked } }, clientScope)
                        );
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-[#BFCBD6] accent-[#0070F2]"
                    />
                    <span>{m.label}</span>
                  </span>
                  <span className="shrink-0">{renderBadge(m.key)}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="fiori-card p-5">
        <div className="mb-4 border-b border-[#EDF1F4] pb-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#0047AF]">
            4. Auditable Documents &amp; Policy Sign-Offs
          </h3>
          <p className="mt-0.5 text-xs text-[#556B82]">
            Mark <strong className="text-[#136E13]">VERIFIED</strong> only after reviewing official certificates, portal screenshots, or written management sign-off.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {Object.entries(readiness.documents).map(([key, d]) => (
            <div
              key={key}
              className={`rounded-lg border border-[#DDE3E9] border-l-4 bg-[#FAFBFD] p-3.5 ${statusBorderAccent(d.proof_status)}`}
            >
              <div className="mb-2 flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#1D2D3E]">{d.label}</div>
                  {d.recorded_value && (
                    <div className="mt-0.5 font-mono text-[11px] font-medium text-[#556B82]">
                      {d.recorded_value}
                    </div>
                  )}
                </div>
                {renderBadge(key)}
              </div>
              <select
                disabled={busyKey === key}
                value={d.proof_status}
                onChange={(e) => {
                  const nextStatus = e.target.value as ProofState;
                  void commitPatch(
                    key,
                    {
                      ...data,
                      readiness: {
                        ...readiness,
                        documents: {
                          ...readiness.documents,
                          [key]: { ...d, proof_status: nextStatus },
                        },
                      },
                    },
                    () => api.patchReadiness({ documents: { [key]: { proof_status: nextStatus } } }, clientScope)
                  );
                }}
                className={`mb-2 w-full rounded-md border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60 ${statusSelectStyle(
                  d.proof_status
                )}`}
              >
                {PROOF_OPTIONS.map((opt) => (
                  <option key={opt} value={opt} className="bg-white text-[#1D2D3E]">
                    {opt}
                  </option>
                ))}
              </select>
              <p className="text-[11px] leading-relaxed text-[#556B82]">{d.notes}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}