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
        <div className="rounded-lg border border-[#DDE3E9] bg-white shadow-xs p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-[#1D2D3E]">
            Connected Repository Health
          </h2>
          <div className="space-y-2 text-sm">
            {repoRows.map((r) => (
              <div
                key={r.label}
                className="flex items-center justify-between rounded border border-[#DDE3E9] bg-[#FAFBFD] px-3 py-2"
              >
                <span className="font-mono text-xs text-[#1D2D3E]">{r.label}</span>
                {r.ok ? (
                  <span className="inline-flex items-center gap-1 text-xs text-[#136E13]">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Connected
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-[#BB0000]">
                    <XCircle className="h-3.5 w-3.5" /> Missing
                  </span>
                )}
              </div>
            ))}
          </div>
          <div className="mt-3 text-xs text-[#556B82]">
            Mode: <code className="text-[#9F4F00]">{health?.mode ?? "UNKNOWN"}</code> · Priority-1 Accounts:{" "}
            {health?.priority_1_accounts?.join(", ") ?? "—"}
          </div>
        </div>

        <div className="rounded-lg border border-[#DDE3E9] bg-white shadow-xs p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-[#1D2D3E]">
            LLM & Search Telemetry Summary
          </h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded border border-[#DDE3E9] bg-[#FAFBFD] p-3">
              <div className="text-[#556B82]">Recorded Events</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#1D2D3E]">
                {telemetry?.event_count ?? 0}
              </div>
            </div>
            <div className="rounded border border-[#DDE3E9] bg-[#FAFBFD] p-3">
              <div className="text-[#556B82]">Total Tokens</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#1D2D3E]">
                {(telemetry?.total_tokens ?? 0).toLocaleString()}
              </div>
            </div>
            <div className="rounded border border-[#DDE3E9] bg-[#FAFBFD] p-3">
              <div className="text-[#556B82]">Avg Latency</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#1D2D3E]">
                {(telemetry?.avg_latency_ms ?? 0).toFixed(1)} ms
              </div>
            </div>
            <div className="rounded border border-[#DDE3E9] bg-[#FAFBFD] p-3">
              <div className="text-[#556B82]">Est. Cost (USD)</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#1D2D3E]">
                ${(telemetry?.total_estimated_cost_usd ?? 0).toFixed(5)}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-[#DDE3E9] bg-white shadow-xs">
        <div className="border-b border-[#DDE3E9] px-5 py-3 text-sm font-semibold text-[#1D2D3E]">
          Recent JSONL Telemetry Events
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#DDE3E9] bg-[#F2F5F8] uppercase tracking-wide text-[#556B82]">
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
            <tbody className="divide-y divide-[#EDF1F4]">
              {!telemetry || telemetry.events.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#6B7E91]">
                    No live Groq/Tavily telemetry events logged yet (offline runs do not write API logs).
                  </td>
                </tr>
              ) : (
                telemetry.events.map((ev, idx) => (
                  <tr key={ev.audit_id ?? idx} className="hover:bg-[#EBF3FE]/45">
                    <td className="px-4 py-2 font-mono text-[#364A5E]">{ev.audit_id ?? "—"}</td>
                    <td className="px-4 py-2 text-[#364A5E]">{ev.stage ?? "—"}</td>
                    <td className="px-4 py-2 text-[#1D2D3E]">{ev.operation ?? "—"}</td>
                    <td className="px-4 py-2 text-[#136E13]">{ev.status ?? "—"}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-[#364A5E]">
                      {ev.latency_ms ?? 0} ms
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-[#364A5E]">
                      {ev.total_tokens ?? 0}
                    </td>
                    <td className="px-4 py-2 font-mono text-[#556B82]">{ev.timestamp_utc ?? "—"}</td>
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