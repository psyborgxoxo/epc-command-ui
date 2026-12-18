import { useCallback, useEffect, useState } from "react";
import { Activity, FileSpreadsheet, Lock, RefreshCw, ShieldAlert, Users } from "lucide-react";
import { api, formatSar } from "./api";
import { BrandLogo } from "./components/BrandLogo";
import { LeadsView } from "./components/LeadsView";
import { ReadinessView } from "./components/ReadinessView";
import { RfqsView } from "./components/RfqsView";
import { TelemetryView } from "./components/TelemetryView";
import type {
  HealthResponse,
  LeadsResponse,
  ReadinessResponse,
  RfqsResponse,
  TelemetryResponse,
} from "./types";

type TabKey = "rfqs" | "readiness" | "leads" | "telemetry";

export default function App() {
  const [tab, setTab] = useState<TabKey>("rfqs");
  const [clientScope, setClientScope] = useState("SABIC");
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [readiness, setReadiness] = useState<ReadinessResponse | null>(null);
  const [leads, setLeads] = useState<LeadsResponse | null>(null);
  const [rfqs, setRfqs] = useState<RfqsResponse | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryResponse | null>(null);

  const refreshAll = useCallback(async (scope: string) => {
    setLoading(true);
    setApiError(null);
    try {
      const [h, r, l, q, t] = await Promise.all([
        api.health(),
        api.readiness(scope),
        api.leads("ALL"),
        api.rfqs(),
        api.telemetry(),
      ]);
      setHealth(h);
      setReadiness(r);
      setLeads(l);
      setRfqs(q);
      setTelemetry(t);
    } catch (err) {
      setApiError(
        err instanceof Error
          ? `Backend unreachable (${err.message}). Verify FastAPI is running on 127.0.0.1:8000.`
          : String(err)
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshReadiness = useCallback(async (scope: string) => {
    try {
      const r = await api.readiness(scope);
      setReadiness(r);
      setApiError(null);
    } catch (err) {
      setApiError(err instanceof Error ? `Readiness fetch failed (${err.message}).` : String(err));
    }
  }, []);

  const refreshLeads = useCallback(async () => {
    try {
      const l = await api.leads("ALL");
      setLeads(l);
      setApiError(null);
    } catch (err) {
      setApiError(err instanceof Error ? `Leads fetch failed (${err.message}).` : String(err));
    }
  }, []);

  const refreshRfqs = useCallback(async () => {
    try {
      const q = await api.rfqs();
      setRfqs(q);
      setApiError(null);
    } catch (err) {
      setApiError(err instanceof Error ? `RFQs fetch failed (${err.message}).` : String(err));
    }
  }, []);

  const handleClientScopeChange = useCallback(
    (nextScope: string) => {
      setClientScope(nextScope);
      void refreshReadiness(nextScope);
    },
    [refreshReadiness]
  );

  useEffect(() => {
    void refreshAll("SABIC");
  }, [refreshAll]);

  const navItems: { key: TabKey; label: string; icon: typeof FileSpreadsheet }[] = [
    { key: "rfqs", label: "RFQ Triage & HITL", icon: FileSpreadsheet },
    { key: "readiness", label: "Readiness & Audit Gates", icon: ShieldAlert },
    { key: "leads", label: "Outreach Queue (No Send)", icon: Users },
    { key: "telemetry", label: "Telemetry & Health", icon: Activity },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="border-b border-amber-500/30 bg-amber-950/40 px-6 py-2 text-xs text-amber-200">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-medium">
            <Lock className="h-3.5 w-3.5 text-amber-300" />
            STAGING / DRY-RUN MODE — <code className="font-mono text-amber-300">DRAFT_HOLD_NO_SEND</code> (Automated outbound sending disabled)
          </span>
          <span className="text-amber-200/80">
            Real RFQs and Dry-Run fixtures are isolated; verify portal approvals & docs before live bidding.
          </span>
        </div>
      </div>

      <header className="border-b border-slate-800 bg-slate-900/80 px-6 py-4">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo />
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-100">
                {health?.company ?? "Lusail Vertex Company"} — EPC Operations Console
              </h1>
              <p className="text-xs text-slate-400">
                Pre-Qualification Audit · B2B Staging Queue · BOQ Triage & Margin Guardrail
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refreshAll(clientScope)}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-6">
        {apiError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {apiError}
          </div>
        )}

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <div className="text-xs text-slate-400">Real Bid Pipeline</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-sky-300">
              {formatSar(rfqs?.real_bid_pipeline_sar ?? 0)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">SAR · {rfqs?.real_count ?? 0} real RFQs</div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <div className="text-xs text-slate-400">Dry-Run Totals (Test Only)</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-300">
              {formatSar(rfqs?.dryrun_bid_pipeline_sar ?? 0)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">SAR · {rfqs?.dryrun_count ?? 0} simulated</div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <div className="text-xs text-slate-400">Paused HITL Reviews</div>
            <div
              className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                (rfqs?.paused_hitl_count ?? 0) > 0 ? "text-amber-300" : "text-emerald-300"
              }`}
            >
              {rfqs?.paused_hitl_count ?? 0}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">Awaiting human sign-off</div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <div className="text-xs text-slate-400">Audit Blockers ({clientScope})</div>
            <div
              className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                (readiness?.bid_gate.blocker_count ?? 0) > 0 ? "text-rose-300" : "text-emerald-300"
              }`}
            >
              {readiness?.bid_gate.blocker_count ?? "—"}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {readiness?.bid_gate.ready_for_live_bid ? "Ready for live bid" : "Portals/docs/capacity open"}
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
            <div className="text-xs text-slate-400">Outreach Replies Tracked</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-300">
              {leads?.replied_or_meeting_count ?? 0}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {leads?.sabic_priority_1_count ?? 0} P1 SABIC of {leads?.total_leads ?? 0} leads
            </div>
          </div>
        </section>

        <nav className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex items-center gap-2 rounded-md border px-3.5 py-2 text-xs font-medium transition-colors ${
                  active
                    ? "border-sky-500/50 bg-sky-500/15 text-sky-200"
                    : "border-transparent bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </nav>

        {tab === "rfqs" && (
          <RfqsView data={rfqs} bidGate={readiness?.bid_gate ?? null} onRefresh={refreshRfqs} />
        )}
        {tab === "readiness" && (
          <ReadinessView
            data={readiness}
            clientScope={clientScope}
            onClientScopeChange={handleClientScopeChange}
            onApply={setReadiness}
          />
        )}
        {tab === "leads" && (
          <LeadsView data={leads} onApply={setLeads} onRefresh={refreshLeads} />
        )}
        {tab === "telemetry" && <TelemetryView health={health} telemetry={telemetry} />}
      </main>
    </div>
  );
}