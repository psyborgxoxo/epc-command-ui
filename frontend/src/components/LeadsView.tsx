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
    return "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
  if (outcome === "BOUNCED" || outcome === "NO_REPLY")
    return "border-rose-500/40 bg-rose-500/15 text-rose-300";
  if (outcome === "SENT_MANUALLY") return "border-sky-500/40 bg-sky-500/15 text-sky-300";
  return "border-slate-700 bg-slate-800 text-slate-300";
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

    // Instant optimistic update — zero wait on Stage 3 subprocess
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
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-200">
              Apollo / CRM Contact Import (Staging Only)
            </h2>
            <p className="text-xs text-slate-400">
              Uploads sort SABIC & Jubail affiliates to Priority 1. Automated outbound email sending is disabled in staging.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-mono text-amber-300">
            <Lock className="h-3.5 w-3.5" />
            DRAFT_HOLD_NO_SEND
          </span>
        </div>

        <form onSubmit={handleUpload} className="flex flex-wrap items-center gap-3">
          <select
            value={dataMode}
            onChange={(e) => setDataMode(e.target.value as "DRY_RUN" | "REAL")}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          >
            <option value="DRY_RUN">DRY_RUN (Template / Test CSV)</option>
            <option value="REAL">REAL (Client Apollo Export)</option>
          </select>
          <input
            type="file"
            accept=".csv"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-300 file:mr-3 file:rounded file:border-0 file:bg-slate-800 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-100"
          />
          <button
            type="submit"
            disabled={uploading}
            className="inline-flex items-center gap-2 rounded bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            {uploading ? "Importing..." : "Import Contacts CSV"}
          </button>
        </form>

        {msg && (
          <div
            className={`mt-3 rounded border px-3 py-2 text-xs ${
              msg.kind === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/40 bg-rose-500/10 text-rose-300"
            }`}
          >
            {msg.text}
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {(["ALL", "REAL", "DRY_RUN"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModeFilter(m)}
                className={`rounded border px-2.5 py-1 text-xs font-medium ${
                  modeFilter === m
                    ? "border-sky-500/50 bg-sky-500/20 text-sky-200"
                    : "border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200"
                }`}
              >
                {m}
              </button>
            ))}
            <label className="ml-2 flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={sabicOnly}
                onChange={(e) => setSabicOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 accent-sky-500"
              />
              SABIC Priority-1 only
            </label>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search company, name, email..."
              className="rounded border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase tracking-wide text-slate-400">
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
            <tbody className="divide-y divide-slate-800/80">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                    No contacts loaded matching this filter. Upload{" "}
                    <code className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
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
                    <tr key={`${lead.data_mode}-${lead.email}`} className="hover:bg-slate-800/40">
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                            isSabic
                              ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                              : "border-slate-700 bg-slate-800 text-slate-400"
                          }`}
                        >
                          {isSabic ? "P1 SABIC" : lead.priority_tier ?? "STANDARD"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-100">{company}</td>
                      <td className="px-4 py-2.5">
                        <div className="text-slate-200">{lead.contact_name}</div>
                        <div className="text-xs text-slate-400">{lead.title ?? lead.contact_role ?? ""}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-400">{lead.email}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-400">{lead.data_mode}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <select
                            disabled={isSaving}
                            value={lead.outreach_outcome}
                            onChange={(e) =>
                              void updateOutcome(lead, e.target.value as OutreachOutcomeState, lead.outcome_notes)
                            }
                            className={`rounded border px-2 py-1 text-xs font-medium disabled:opacity-60 ${outcomeBadge(
                              lead.outreach_outcome
                            )}`}
                          >
                            {OUTCOMES.map((opt) => (
                              <option key={opt} value={opt} className="bg-slate-950 text-slate-100">
                                {opt}
                              </option>
                            ))}
                          </select>
                          {isSaving && <span className="text-[10px] text-sky-300">Saving…</span>}
                          {!isSaving && isSaved && <span className="text-[10px] text-emerald-300">Saved</span>}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={noteDraft}
                              onChange={(e) => setNoteDraft(e.target.value)}
                              className="w-40 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                            />
                            <button
                              type="button"
                              onClick={() => void updateOutcome(lead, lead.outreach_outcome, noteDraft)}
                              className="rounded bg-sky-600 px-2 py-1 text-[11px] font-medium text-white"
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
                            className="max-w-[180px] truncate text-left text-slate-400 hover:text-slate-200"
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