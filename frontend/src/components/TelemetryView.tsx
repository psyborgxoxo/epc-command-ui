import { CheckCircle2, XCircle } from "lucide-react";
import type { HealthResponse, TelemetryResponse } from "../types";

interface Props {
  health: HealthResponse | null;
  telemetry: TelemetryResponse | null;
}

export function TelemetryView({ health, telemetry }: Props) {
  const repos = health?.repositories;
  const repoRows = [
    { label: "Stage 1 — epc-vendor-prequal-guard", ok: repos?.stage1_prequal ?? false },
    { label: "Stage 2 — epc-b2b-outreach-crew", ok: repos?.stage2_outreach ?? false },
    { label: "Stage 3 — epc-rfq-triage-engine", ok: repos?.stage3_rfq_triage ?? false },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-200">
            Connected Repository Health
          </h2>
          <div className="space-y-2 text-sm">
            {repoRows.map((r) => (
              <div
                key={r.label}
                className="flex items-center justify-between rounded border border-slate-800 bg-slate-950 px-3 py-2"
              >
                <span className="font-mono text-xs text-slate-200">{r.label}</span>
                {r.ok ? (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Connected
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-rose-300">
                    <XCircle className="h-3.5 w-3.5" /> Missing
                  </span>
                )}
              </div>
            ))}
          </div>
          <div className="mt-3 text-xs text-slate-400">
            Mode: <code className="text-amber-300">{health?.mode ?? "UNKNOWN"}</code> · Priority-1 Accounts:{" "}
            {health?.priority_1_accounts?.join(", ") ?? "—"}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-200">
            LLM & Search Telemetry Summary
          </h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-400">Recorded Events</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-100">
                {telemetry?.event_count ?? 0}
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-400">Total Tokens</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-100">
                {(telemetry?.total_tokens ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-400">Avg Latency</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-100">
                {(telemetry?.avg_latency_ms ?? 0).toFixed(1)} ms
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-950 p-3">
              <div className="text-slate-400">Est. Cost (USD)</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-100">
                ${(telemetry?.total_estimated_cost_usd ?? 0).toFixed(5)}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
        <div className="border-b border-slate-800 px-5 py-3 text-sm font-semibold text-slate-200">
          Recent JSONL Telemetry Events
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/60 uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Audit ID</th>
                <th className="px-4 py-2.5">Stage</th>
                <th className="px-4 py-2.5">Operation</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Latency</th>
                <th className="px-4 py-2.5 text-right">Tokens</th>
                <th className="px-4 py-2.5">Timestamp (UTC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {!telemetry || telemetry.events.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No live Groq/Tavily telemetry events logged yet (offline runs do not write API logs).
                  </td>
                </tr>
              ) : (
                telemetry.events.map((ev, idx) => (
                  <tr key={ev.audit_id ?? idx} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2 font-mono text-slate-300">{ev.audit_id ?? "—"}</td>
                    <td className="px-4 py-2 text-slate-300">{ev.stage ?? "—"}</td>
                    <td className="px-4 py-2 text-slate-200">{ev.operation ?? "—"}</td>
                    <td className="px-4 py-2 text-emerald-300">{ev.status ?? "—"}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-300">
                      {ev.latency_ms ?? 0} ms
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-300">
                      {ev.total_tokens ?? 0}
                    </td>
                    <td className="px-4 py-2 font-mono text-slate-400">{ev.timestamp_utc ?? "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}