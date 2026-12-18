import { useEffect, useRef, useState, type FormEvent } from "react";
import { Lock, Search, Upload } from "lucide-react";
import { api } from "../api";
import type { LeadRecord, LeadsResponse, OutreachOutcomeState } from "../types";

interface Props {
  data: LeadsResponse | null;
  onApply: (next: LeadsResponse) => void;
  onRefresh: () => Promise<void>;
}

const OUTCOMES: OutreachOutcomeState[] = [
  "DRAFT_HELD",
  "SENT_MANUALLY",
  "REPLIED",
  "MEETING_BOOKED",
  "NO_REPLY",
  "BOUNCED",
];

function outcomeBadge(outcome: OutreachOutcomeState): string {
  if (outcome === "REPLIED" || outcome === "MEETING_BOOKED")
    return "border-[#B7DFB7] bg-[#EEF7EE] text-[#136E13]";
  if (outcome === "BOUNCED" || outcome === "NO_REPLY")
    return "border-[#EBB8B8] bg-[#FDF0F0] text-[#BB0000]";
  if (outcome === "SENT_MANUALLY")
    return "border-[#B3D2F8] bg-[#EBF3FE] text-[#0047AF]";
  return "border-[#CFD8E2] bg-[#F0F3F6] text-[#4D647D]";
}

export function LeadsView({ data, onApply, onRefresh }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [dataMode, setDataMode] = useState<"DRY_RUN" | "REAL">("DRY_RUN");
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [modeFilter, setModeFilter] = useState<"ALL" | "REAL" | "DRY_RUN">("ALL");
  const [sabicOnly, setSabicOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [savingEmail, setSavingEmail] = useState<string | null>(null);
  const [savedEmail, setSavedEmail] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setMsg({ kind: "err", text: "Choose an Apollo.io or CRM .csv export first." });
      return;
    }
    setUploading(true);
    setMsg(null);
    try {
      const res = await api.uploadLeads(file, dataMode);
      setMsg({
        kind: "ok",
        text: `Loaded ${res.total_active_leads} active leads (${res.sabic_priority_1_count} PRIORITY_1_SABIC) in ${res.data_mode} mode. Sending remains locked.`,
      });
      await onRefresh();
      setFile(null);
    } catch (err) {
      setMsg({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setUploading(false);
    }
  }

  async function updateOutcome(lead: LeadRecord, outcome: OutreachOutcomeState, notes: string) {
    if (!data) return;
    const previous = data;
    const keyEmail = lead.email.toLowerCase();
    const nextLeads = data.leads.map((l) =>
      l.email.toLowerCase() === keyEmail
        ? { ...l, outreach_outcome: outcome, outcome_notes: notes }
        : l
    );
    const nextRepliedCount = nextLeads.filter(
      (l) => l.outreach_outcome === "REPLIED" || l.outreach_outcome === "MEETING_BOOKED"
    ).length;

    onApply({
      ...data,
      leads: nextLeads,
      replied_or_meeting_count: nextRepliedCount,
    });
    setEditingEmail(null);
    setSavingEmail(lead.email);
    setSavedEmail(null);
    setMsg(null);

    try {
      await api.updateLeadOutcome(lead.email, outcome, notes);
      setSavedEmail(lead.email);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setSavedEmail(null), 1500);
    } catch (err) {
      onApply(previous);
      setMsg({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSavingEmail(null);
    }
  }

  const allLeads = data?.leads ?? [];
  const filtered = allLeads.filter((lead) => {
    const company = String(lead.company_name ?? lead.company ?? "");
    if (modeFilter !== "ALL" && lead.data_mode !== modeFilter) return false;
    if (sabicOnly && !company.toLowerCase().includes("sabic")) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      const hay = `${company} ${lead.contact_name} ${lead.title ?? lead.contact_role ?? ""} ${lead.email}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="fiori-card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF1F4] pb-3">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#0047AF]">
              Apollo / CRM Contact Import (Staging Only)
            </h2>
            <p className="mt-0.5 text-xs text-[#556B82]">
              Uploads sort SABIC &amp; Jubail affiliates to Priority 1. Automated outbound email sending is disabled in staging.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F5CEA3] bg-[#FEF5EC] px-3 py-1 font-mono text-[11px] font-semibold text-[#9F4F00]">
            <Lock className="h-3 w-3 text-[#E9730C]" />
            DRAFT_HOLD_NO_SEND
          </span>
        </div>

        <form onSubmit={handleUpload} className="flex flex-wrap items-center gap-3">
          <select
            value={dataMode}
            onChange={(e) => setDataMode(e.target.value as "DRY_RUN" | "REAL")}
            className="rounded-md border border-[#BFCBD6] bg-white px-3 py-2 text-sm font-medium text-[#1D2D3E] focus:border-[#0070F2] focus:outline-none focus:ring-2 focus:ring-[#0070F2]/20"
          >
            <option value="DRY_RUN">DRY_RUN (Template / Test CSV)</option>
            <option value="REAL">REAL (Client Apollo Export)</option>
          </select>
          <input
            type="file"
            accept=".csv"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="flex-1 rounded-md border border-[#BFCBD6] bg-[#FAFBFD] px-3 py-1.5 text-sm text-[#556B82] file:mr-3 file:rounded file:border file:border-[#C2DAF8] file:bg-[#EBF3FE] file:px-3 file:py-1 file:text-xs file:font-semibold file:text-[#0047AF]"
          />
          <button
            type="submit"
            disabled={uploading}
            className="inline-flex items-center gap-2 rounded-md bg-[#0070F2] px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0064D9] disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            {uploading ? "Importing..." : "Import Contacts CSV"}
          </button>
        </form>

        {msg && (
          <div
            className={`mt-3 rounded-md border border-l-4 px-3.5 py-2 text-xs font-medium ${
              msg.kind === "ok"
                ? "border-[#B7DFB7] border-l-[#188918] bg-[#EEF7EE] text-[#136E13]"
                : "border-[#EBB8B8] border-l-[#BB0000] bg-[#FDF0F0] text-[#BB0000]"
            }`}
          >
            {msg.text}
          </div>
        )}
      </div>

      <div className="fiori-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDE3E9] bg-[#FAFBFD] px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {(["ALL", "REAL", "DRY_RUN"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModeFilter(m)}
                className={`rounded-md border px-3 py-1 text-xs font-semibold transition ${
                  modeFilter === m
                    ? "border-[#0070F2] bg-[#0070F2] text-white"
                    : "border-[#CFD8E2] bg-white text-[#556B82] hover:border-[#0070F2]/50 hover:text-[#1D2D3E]"
                }`}
              >
                {m}
              </button>
            ))}
            <label className="ml-2 flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#1D2D3E]">
              <input
                type="checkbox"
                checked={sabicOnly}
                onChange={(e) => setSabicOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[#BFCBD6] accent-[#0070F2]"
              />
              SABIC Priority-1 only
            </label>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#788FA6]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search company, name, email..."
              className="w-60 rounded-md border border-[#BFCBD6] bg-white py-1.5 pl-8 pr-3 text-xs text-[#1D2D3E] placeholder:text-[#788FA6] focus:border-[#0070F2] focus:outline-none focus:ring-2 focus:ring-[#0070F2]/20"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#DDE3E9] bg-[#F2F5F8] text-[11px] font-bold uppercase tracking-wider text-[#556B82]">
              <tr>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Mode</th>
                <th className="px-4 py-3">Manual Reply Tracker</th>
                <th className="px-4 py-3">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1F4]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#556B82]">
                    No contacts loaded matching this filter. Upload{" "}
                    <code className="rounded border border-[#DDE3E9] bg-[#F5F6F7] px-1.5 py-0.5 font-mono text-xs text-[#1D2D3E]">
                      dryrun_inbox\apollo_sabic_25_dryrun_TEMPLATE.csv
                    </code>{" "}
                    to test the 25-contact staging queue.
                  </td>
                </tr>
              ) : (
                filtered.map((lead) => {
                  const company = lead.company_name ?? lead.company ?? "";
                  const isSabic = company.toLowerCase().includes("sabic");
                  const isEditing = editingEmail === lead.email;
                  const isSaving = savingEmail === lead.email;
                  const isSaved = savedEmail === lead.email;
                  return (
                    <tr
                      key={`${lead.data_mode}-${lead.email}`}
                      className="transition-colors hover:bg-[#EBF3FE]/45"
                    >
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                            isSabic
                              ? "border-[#FF9700]/60 bg-[#FFF5E6] text-[#9F4F00]"
                              : "border-[#CFD8E2] bg-[#F0F3F6] text-[#4D647D]"
                          }`}
                        >
                          {isSabic ? "P1 SABIC" : lead.priority_tier ?? "STANDARD"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-[#1D2D3E]">{company}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-[#1D2D3E]">{lead.contact_name}</div>
                        <div className="text-xs text-[#556B82]">{lead.title ?? lead.contact_role ?? ""}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-[#4D647D]">{lead.email}</td>
                      <td className="px-4 py-2.5">
                        <span className="rounded bg-[#F0F3F6] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#556B82]">
                          {lead.data_mode}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <select
                            disabled={isSaving}
                            value={lead.outreach_outcome}
                            onChange={(e) =>
                              void updateOutcome(lead, e.target.value as OutreachOutcomeState, lead.outcome_notes)
                            }
                            className={`rounded-md border px-2 py-1 text-xs font-semibold disabled:opacity-60 ${outcomeBadge(
                              lead.outreach_outcome
                            )}`}
                          >
                            {OUTCOMES.map((opt) => (
                              <option key={opt} value={opt} className="bg-white text-[#1D2D3E]">
                                {opt}
                              </option>
                            ))}
                          </select>
                          {isSaving && (
                            <span className="text-[10px] font-semibold text-[#0070F2]">Saving…</span>
                          )}
                          {!isSaving && isSaved && (
                            <span className="text-[10px] font-semibold text-[#136E13]">Saved</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={noteDraft}
                              onChange={(e) => setNoteDraft(e.target.value)}
                              className="w-40 rounded-md border border-[#BFCBD6] bg-white px-2 py-1 text-xs text-[#1D2D3E] focus:border-[#0070F2] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void updateOutcome(lead, lead.outreach_outcome, noteDraft)}
                              className="rounded-md bg-[#0070F2] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0064D9]"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingEmail(lead.email);
                              setNoteDraft(lead.outcome_notes ?? "");
                            }}
                            className="max-w-[180px] truncate text-left text-[#556B82] hover:text-[#0070F2]"
                          >
                            {lead.outcome_notes ? lead.outcome_notes : "+ Add note"}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}