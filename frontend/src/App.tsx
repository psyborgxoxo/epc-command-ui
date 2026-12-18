import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, FileSpreadsheet, Lock, RefreshCw, ShieldAlert, ShieldCheck, Users } from "lucide-react";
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

  // Live audit gate distribution computed from readiness state
  const auditStats = useMemo(() => {
    if (!readiness) return { total: 0, verified: 0, inProgress: 0, pending: 0, conflict: 0 };
    const { portals, documents, delivery_capacity } = readiness.readiness;
    let verified = 0;
    let inProgress = 0;
    let pending = 0;
    let conflict = 0;

    for (const p of Object.values(portals)) {
      if (p.status === "APPROVED") verified += 1;
      else if (p.status === "IN_PROGRESS") inProgress += 1;
      else if (p.status === "EXPIRED") conflict += 1;
      else pending += 1;
    }
    for (const d of Object.values(documents)) {
      if (d.proof_status === "VERIFIED") verified += 1;
      else if (d.proof_status === "CONFLICT_UNRESOLVED" || d.proof_status === "EXPIRED") conflict += 1;
      else pending += 1;
    }
    if (delivery_capacity.status === "CONFIRMED_READY") verified += 1;
    else if (delivery_capacity.status === "PARTIAL_CONFIRMED") inProgress += 1;
    else pending += 1;

    return { total: verified + inProgress + pending + conflict, verified, inProgress, pending, conflict };
  }, [readiness]);

  // Live outreach queue breakdown computed from leads state
  const leadStats = useMemo(() => {
    const items = leads?.leads ?? [];
    let engaged = 0;
    let sent = 0;
    let draftSabic = 0;
    let draftOther = 0;
    let closed = 0;

    for (const l of items) {
      const company = String(l.company_name ?? l.company ?? "").toLowerCase();
      if (l.outreach_outcome === "REPLIED" || l.outreach_outcome === "MEETING_BOOKED") engaged += 1;
      else if (l.outreach_outcome === "SENT_MANUALLY") sent += 1;
      else if (l.outreach_outcome === "NO_REPLY" || l.outreach_outcome === "BOUNCED") closed += 1;
      else if (company.includes("sabic")) draftSabic += 1;
      else draftOther += 1;
    }
    return { total: items.length, engaged, sent, draftSabic, draftOther, closed };
  }, [leads]);

  const connectedRepos = health
    ? Object.values(health.repositories).filter(Boolean).length
    : 0;
  const totalRepos = health ? Object.keys(health.repositories).length : 3;

  const navItems: { key: TabKey; label: string; icon: typeof FileSpreadsheet; badge?: string | number; badgeTone?: string }[] = [
    {
      key: "rfqs",
      label: "RFQ Triage & HITL",
      icon: FileSpreadsheet,
      badge: rfqs ? rfqs.paused_hitl_count : undefined,
      badgeTone:
        (rfqs?.paused_hitl_count ?? 0) > 0
          ? "bg-[#FEF5EC] text-[#9F4F00] border-[#F5CEA3]"
          : "bg-[#EEF7EE] text-[#136E13] border-[#B7DFB7]",
    },
    {
      key: "readiness",
      label: "Readiness & Audit Gates",
      icon: ShieldAlert,
      badge: readiness ? readiness.bid_gate.blocker_count : undefined,
      badgeTone:
        (readiness?.bid_gate.blocker_count ?? 0) > 0
          ? "bg-[#FDF0F0] text-[#BB0000] border-[#EBB8B8]"
          : "bg-[#EEF7EE] text-[#136E13] border-[#B7DFB7]",
    },
    {
      key: "leads",
      label: "Outreach Queue (No Send)",
      icon: Users,
      badge: leads ? leads.total_leads : undefined,
      badgeTone: "bg-[#EBF3FE] text-[#0047AF] border-[#C2DAF8]",
    },
    {
      key: "telemetry",
      label: "Telemetry & Health",
      icon: Activity,
      badge: health ? `${connectedRepos}/${totalRepos}` : undefined,
      badgeTone: "bg-[#F0F3F6] text-[#4D647D] border-[#CFD8E2]",
    },
  ];

  const isGateReady = Boolean(readiness?.bid_gate.ready_for_live_bid);
  const pct = (part: number, total: number) => (total > 0 ? `${(part / total) * 100}%` : "0%");

  return (
    <div className="min-h-screen bg-[#F5F6F7] text-[#1D2D3E]">
      {/* SABIC Royal Blue Enterprise Shell Bar */}
      <div className="bg-[#0047AF] text-white">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-3 px-6 py-2">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FF9700]/70 bg-[#FF9700]/20 px-2.5 py-0.5 font-semibold tracking-wide text-white">
              <Lock className="h-3 w-3 text-[#FFBE55]" />
              STAGING · DRAFT_HOLD_NO_SEND
            </span>
            <span className="text-white/85">
              Automated outbound email sending is disabled. Simulated &amp; real pipelines are strictly isolated.
            </span>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="hidden rounded border border-white/25 bg-white/10 px-2 py-0.5 font-mono text-[11px] text-white/90 sm:inline-block">
              Al Jubail · KSA · v2.0.0-rc1
            </span>
            <button
              type="button"
              onClick={() => void refreshAll(clientScope)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/30 bg-white/10 px-3 py-1 font-medium text-white transition hover:bg-white/20 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh All
            </button>
          </div>
        </div>
        <div className="sabic-flow-bar" />
      </div>

      {/* Crisp White Executive Masthead — transparent Lusail logo renders at full contrast */}
      <header className="border-b border-[#DDE3E9] bg-white">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex min-w-0 items-center gap-4">
            <BrandLogo />
            <div className="hidden h-10 w-px bg-[#DDE3E9] sm:block" />
            <div className="min-w-0">
              <h1 className="truncate text-[19px] font-semibold tracking-tight text-[#1D2D3E]">
                {health?.company ?? "Lusail Vertex Company"} — EPC Operations Console
              </h1>
              <p className="text-xs font-medium text-[#556B82]">
                Pre-Qualification Audit Gates · B2B Outreach Staging Queue · BOQ Triage &amp; Margin Guardrail
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="rounded-lg border border-[#DDE3E9] bg-[#F5F6F7] px-3 py-1.5 text-right">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#556B82]">
                Active Gate Scope
              </div>
              <div className="text-xs font-semibold text-[#0047AF]">{clientScope}</div>
            </div>
            <div
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${
                isGateReady
                  ? "border-[#B7DFB7] bg-[#EEF7EE] text-[#136E13]"
                  : "border-[#EBB8B8] bg-[#FDF0F0] text-[#BB0000]"
              }`}
            >
              {isGateReady ? (
                <ShieldCheck className="h-4 w-4 text-[#188918]" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-[#BB0000]" />
              )}
              {readiness
                ? isGateReady
                  ? "LIVE BID READY"
                  : `BID GATE BLOCKED (${readiness.bid_gate.blocker_count})`
                : "CHECKING GATE…"}
            </div>
          </div>
        </div>

        {/* SAP Fiori Horizon Icon Tab Bar */}
        <div className="border-t border-[#E8EDF1] bg-white">
          <div className="mx-auto max-w-[1380px] overflow-x-auto px-6">
            <nav className="flex gap-1" aria-label="Console sections">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = tab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTab(item.key)}
                    className={`relative inline-flex shrink-0 items-center gap-2 px-4 py-3 text-[13px] transition-colors ${
                      active
                        ? "bg-[#EBF3FE]/60 font-semibold text-[#0070F2]"
                        : "font-medium text-[#556B82] hover:bg-[#F5F6F7] hover:text-[#1D2D3E]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                    {item.badge !== undefined && (
                      <span
                        className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none ${
                          item.badgeTone ?? "border-[#CFD8E2] bg-[#F0F3F6] text-[#4D647D]"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                    {active && (
                      <span className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-sm bg-[#0070F2]" />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </header>

      {/* Main Low-Glare Enterprise Workspace */}
      <main className="mx-auto max-w-[1380px] space-y-5 px-6 py-5">
        {apiError && (
          <div className="rounded-lg border border-[#EBB8B8] border-l-4 border-l-[#BB0000] bg-[#FDF0F0] px-4 py-3 text-sm font-medium text-[#920000]">
            {apiError}
          </div>
        )}

        {/* Executive KPI Row */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="fiori-card fiori-card-hover overflow-hidden">
            <div className="h-1 bg-[#0047AF]" />
            <div className="p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#556B82]">
                  Real Bid Pipeline
                </span>
                <span className="rounded-md bg-[#EBF3FE] p-1.5 text-[#0047AF]">
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2 font-mono text-[22px] font-bold tabular-nums tracking-tight text-[#0047AF]">
                {formatSar(rfqs?.real_bid_pipeline_sar ?? 0)}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-[#EDF1F4] pt-2 text-[11px] text-[#556B82]">
                <span>SAR excl. VAT</span>
                <span className="font-semibold text-[#1D2D3E]">{rfqs?.real_count ?? 0} real RFQs</span>
              </div>
            </div>
          </div>

          <div className="fiori-card fiori-card-hover overflow-hidden">
            <div className="h-1 bg-[#788FA6]" />
            <div className="p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#556B82]">
                  Dry-Run Totals (Test)
                </span>
                <span className="rounded-md bg-[#F0F3F6] p-1.5 text-[#556B82]">
                  <Activity className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2 font-mono text-[22px] font-bold tabular-nums tracking-tight text-[#1D2D3E]">
                {formatSar(rfqs?.dryrun_bid_pipeline_sar ?? 0)}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-[#EDF1F4] pt-2 text-[11px] text-[#556B82]">
                <span>Isolated fixture</span>
                <span className="font-semibold text-[#1D2D3E]">{rfqs?.dryrun_count ?? 0} simulated</span>
              </div>
            </div>
          </div>

          <div className="fiori-card fiori-card-hover overflow-hidden">
            <div
              className={`h-1 ${
                (rfqs?.paused_hitl_count ?? 0) > 0 ? "bg-[#E9730C]" : "bg-[#188918]"
              }`}
            />
            <div className="p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#556B82]">
                  Paused HITL Reviews
                </span>
                <span
                  className={`rounded-md p-1.5 ${
                    (rfqs?.paused_hitl_count ?? 0) > 0
                      ? "bg-[#FEF5EC] text-[#E9730C]"
                      : "bg-[#EEF7EE] text-[#188918]"
                  }`}
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                </span>
              </div>
              <div
                className={`mt-2 font-mono text-[22px] font-bold tabular-nums tracking-tight ${
                  (rfqs?.paused_hitl_count ?? 0) > 0 ? "text-[#9F4F00]" : "text-[#136E13]"
                }`}
              >
                {rfqs?.paused_hitl_count ?? 0}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-[#EDF1F4] pt-2 text-[11px] text-[#556B82]">
                <span>Approval gate</span>
                <span className="font-medium text-[#1D2D3E]">
                  {(rfqs?.paused_hitl_count ?? 0) > 0 ? "Human review due" : "Queue clear"}
                </span>
              </div>
            </div>
          </div>

          <div className="fiori-card fiori-card-hover overflow-hidden">
            <div
              className={`h-1 ${
                (readiness?.bid_gate.blocker_count ?? 0) > 0 ? "bg-[#BB0000]" : "bg-[#188918]"
              }`}
            />
            <div className="p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#556B82]">
                  Audit Blockers ({clientScope})
                </span>
                <span
                  className={`rounded-md p-1.5 ${
                    (readiness?.bid_gate.blocker_count ?? 0) > 0
                      ? "bg-[#FDF0F0] text-[#BB0000]"
                      : "bg-[#EEF7EE] text-[#188918]"
                  }`}
                >
                  <Lock className="h-3.5 w-3.5" />
                </span>
              </div>
              <div
                className={`mt-2 font-mono text-[22px] font-bold tabular-nums tracking-tight ${
                  (readiness?.bid_gate.blocker_count ?? 0) > 0 ? "text-[#BB0000]" : "text-[#136E13]"
                }`}
              >
                {readiness?.bid_gate.blocker_count ?? "—"}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-[#EDF1F4] pt-2 text-[11px] text-[#556B82]">
                <span>Pre-qual status</span>
                <span className="font-medium text-[#1D2D3E]">
                  {isGateReady ? "Ready for live bid" : "Proofs / portals open"}
                </span>
              </div>
            </div>
          </div>

          <div className="fiori-card fiori-card-hover overflow-hidden">
            <div className="h-1 bg-[#FF9700]" />
            <div className="p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#556B82]">
                  Outreach Replies
                </span>
                <span className="rounded-md bg-[#FFF5E6] p-1.5 text-[#D97F00]">
                  <Users className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2 font-mono text-[22px] font-bold tabular-nums tracking-tight text-[#1D2D3E]">
                {leads?.replied_or_meeting_count ?? 0}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-[#EDF1F4] pt-2 text-[11px] text-[#556B82]">
                <span className="font-semibold text-[#9F4F00]">
                  {leads?.sabic_priority_1_count ?? 0} P1 SABIC
                </span>
                <span>of {leads?.total_leads ?? 0} leads</span>
              </div>
            </div>
          </div>
        </section>

        {/* Analytical Portfolio Strip (Live Data Only — SAP Horizon Ordered Palette) */}
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="fiori-card px-5 py-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#1D2D3E]">
                Compliance &amp; Audit Gate Mix
              </span>
              <span className="font-mono text-[11px] font-semibold text-[#556B82]">
                {auditStats.verified}/{auditStats.total} verified
              </span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#EAEEF2]">
              <div
                style={{ width: pct(auditStats.verified, auditStats.total) }}
                title={`Verified / Approved: ${auditStats.verified}`}
                className="bg-[#188918] transition-all duration-300"
              />
              <div
                style={{ width: pct(auditStats.inProgress, auditStats.total) }}
                title={`In Progress / Partial: ${auditStats.inProgress}`}
                className="bg-[#FF9700] transition-all duration-300"
              />
              <div
                style={{ width: pct(auditStats.pending, auditStats.total) }}
                title={`Pending / Not Started: ${auditStats.pending}`}
                className="bg-[#788FA6] transition-all duration-300"
              />
              <div
                style={{ width: pct(auditStats.conflict, auditStats.total) }}
                title={`Conflict / Expired: ${auditStats.conflict}`}
                className="bg-[#BB0000] transition-all duration-300"
              />
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#556B82]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#188918]" />
                Verified ({auditStats.verified})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#FF9700]" />
                In Progress ({auditStats.inProgress})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#788FA6]" />
                Pending ({auditStats.pending})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#BB0000]" />
                Conflict / Expired ({auditStats.conflict})
              </span>
            </div>
          </div>

          <div className="fiori-card px-5 py-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#1D2D3E]">
                Outreach Queue Segmentation (No Send)
              </span>
              <span className="font-mono text-[11px] font-semibold text-[#556B82]">
                {leadStats.total} staged contacts
              </span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#EAEEF2]">
              <div
                style={{ width: pct(leadStats.engaged, leadStats.total) }}
                title={`Replied / Meeting Booked: ${leadStats.engaged}`}
                className="bg-[#19A979] transition-all duration-300"
              />
              <div
                style={{ width: pct(leadStats.sent, leadStats.total) }}
                title={`Sent Manually: ${leadStats.sent}`}
                className="bg-[#0070F2] transition-all duration-300"
              />
              <div
                style={{ width: pct(leadStats.draftSabic, leadStats.total) }}
                title={`Draft Held (P1 SABIC): ${leadStats.draftSabic}`}
                className="bg-[#FF9700] transition-all duration-300"
              />
              <div
                style={{ width: pct(leadStats.draftOther, leadStats.total) }}
                title={`Draft Held (Standard): ${leadStats.draftOther}`}
                className="bg-[#5899DA] transition-all duration-300"
              />
              <div
                style={{ width: pct(leadStats.closed, leadStats.total) }}
                title={`No Reply / Bounced: ${leadStats.closed}`}
                className="bg-[#BB0000] transition-all duration-300"
              />
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#556B82]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#19A979]" />
                Replied/Booked ({leadStats.engaged})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#0070F2]" />
                Sent Manually ({leadStats.sent})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#FF9700]" />
                Held P1 SABIC ({leadStats.draftSabic})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#5899DA]" />
                Held Standard ({leadStats.draftOther})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#BB0000]" />
                Closed ({leadStats.closed})
              </span>
            </div>
          </div>
        </section>

        {/* Active Section View */}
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

      <footer className="mt-6 border-t border-[#DDE3E9] bg-white/80">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-2 px-6 py-3 text-[11px] text-[#556B82]">
          <span>Lusail Vertex Company · EPC Commercial Staging Console (Morning Horizon / SABIC Enterprise Theme)</span>
          <span className="font-mono">Offline staging lock active · 0 automated sends</span>
        </div>
      </footer>
    </div>
  );
}