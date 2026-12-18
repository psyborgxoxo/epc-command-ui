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

function proofStyle(status: ProofState | PortalState | CapacityState): string {
  if (status === "VERIFIED" || status === "APPROVED" || status === "CONFIRMED_READY")
    return "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
  if (status === "CONFLICT_UNRESOLVED" || status === "EXPIRED")
    return "border-rose-500/40 bg-rose-500/15 text-rose-300";
  return "border-amber-500/40 bg-amber-500/15 text-amber-300";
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
      <div className="rounded-lg border border-slate-800 bg-slate-900 p-6 text-sm text-slate-400">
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
    if (busyKey === key) return <span className="text-[10px] text-sky-300">Saving…</span>;
    if (savedKey === key) return <span className="text-[10px] text-emerald-300">Saved</span>;
    return null;
  };

  const milestoneItems: { key: keyof MilestonesRecord; label: string }[] = [
    { key: "dry_run_25_apollo_completed", label: "Dry run completed with 25-contact Apollo CSV template" },
    { key: "dry_run_sample_boq_completed", label: "Dry run completed with multi-tab sample BOQ Excel workbook" },
    { key: "first_real_rfq_submitted", label: "Milestone 1: First real RFQ priced & submitted (human sign-off at each step)" },
    { key: "first_sabic_or_samsung_reply", label: "Milestone 2: First reply received from a SABIC or Samsung E&A contact" },
  ];

  return (
    <div className="space-y-6">
      <div
        className={`rounded-lg border p-5 ${
          bid_gate.ready_for_live_bid
            ? "border-emerald-500/40 bg-emerald-500/10"
            : "border-rose-500/40 bg-rose-500/10"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {bid_gate.ready_for_live_bid ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-300" />
            ) : (
              <ShieldAlert className="h-5 w-5 text-rose-300" />
            )}
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Live Bid Gate ({bid_gate.client}):{" "}
                {bid_gate.ready_for_live_bid ? "READY" : `BLOCKED — ${bid_gate.blocker_count} unresolved items`}
              </h2>
              <p className="text-xs text-slate-300">
                Outbound policy: <span className="font-mono">{readiness.send_policy}</span> · Hard-locked off in staging.
              </p>
            </div>
          </div>
          <select
            value={clientScope}
            onChange={(e) => onClientScopeChange(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
          >
            <option value="SABIC">Gate Scope: SABIC (Ariba + Achilles)</option>
            <option value="Saudi Aramco">Gate Scope: Saudi Aramco</option>
            <option value="General">Gate Scope: All Portals</option>
          </select>
        </div>

        {!bid_gate.ready_for_live_bid && (
          <ul className="mt-3 grid gap-1.5 text-xs text-rose-100/90 md:grid-cols-2">
            {bid_gate.blockers.map((b, i) => (
              <li key={i} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
        )}
        {feedback && <div className="mt-3 text-xs text-rose-300">Error: {feedback}</div>}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-200">
            1. Client Portal Registrations
          </h3>
          <div className="space-y-3">
            {Object.entries(readiness.portals).map(([key, p]) => (
              <div key={key} className="rounded border border-slate-800 bg-slate-950 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-100">{p.label}</span>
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
                    className={`rounded border px-2 py-1 text-xs font-medium disabled:opacity-60 ${proofStyle(p.status)}`}
                  >
                    {PORTAL_OPTIONS.map((opt) => (
                      <option key={opt} value={opt} className="bg-slate-950 text-slate-100">
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="mt-1 text-xs text-slate-400">{p.notes}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-200">
                2. Delivery Capacity Gate
              </h3>
              {renderBadge("capacity")}
            </div>
            <div className="space-y-3 rounded border border-slate-800 bg-slate-950 p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-200">Overall Capacity Status</span>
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
                  className={`rounded border px-2 py-1 text-xs font-medium disabled:opacity-60 ${proofStyle(
                    readiness.delivery_capacity.status
                  )}`}
                >
                  {CAPACITY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt} className="bg-slate-950 text-slate-100">
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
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
                  className="h-4 w-4 rounded border-slate-600 bg-slate-950 accent-sky-500"
                />
                Cranes / heavy equipment availability confirmed
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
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
                  className="h-4 w-4 rounded border-slate-600 bg-slate-950 accent-sky-500"
                />
                Certified crews & manpower availability confirmed
              </label>
              <p className="text-xs text-slate-400">{readiness.delivery_capacity.notes}</p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-200">
              3. Business Milestones
            </h3>
            <div className="space-y-2">
              {milestoneItems.map((m) => (
                <label
                  key={m.key}
                  className="flex cursor-pointer items-start justify-between gap-2.5 rounded border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-200 hover:border-slate-700"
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
                      className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-950 accent-sky-500"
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

      <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
        <h3 className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-200">
          4. Auditable Documents & Policy Sign-Offs
        </h3>
        <p className="mb-4 text-xs text-slate-400">
          Mark VERIFIED only after reviewing official certificates, portal screenshots, or written management sign-off.
        </p>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {Object.entries(readiness.documents).map(([key, d]) => (
            <div key={key} className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="mb-2 flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-100">{d.label}</div>
                  {d.recorded_value && (
                    <div className="mt-0.5 font-mono text-[11px] text-slate-400">{d.recorded_value}</div>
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
                className={`mb-2 w-full rounded border px-2 py-1 text-xs font-medium disabled:opacity-60 ${proofStyle(
                  d.proof_status
                )}`}
              >
                {PROOF_OPTIONS.map((opt) => (
                  <option key={opt} value={opt} className="bg-slate-950 text-slate-100">
                    {opt}
                  </option>
                ))}
              </select>
              <p className="text-[11px] leading-relaxed text-slate-400">{d.notes}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}