import { useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, Download, Upload, X, XCircle } from "lucide-react";
import { api, formatSar } from "../api";
import type { BidGate, RfqRecord, RfqsResponse } from "../types";

interface Props {
  data: RfqsResponse | null;
  bidGate: BidGate | null;
  onRefresh: () => Promise<void>;
}

function statusBadge(status: string): string {
  if (status === "PAUSED_HITL") return "bg-amber-500/15 text-amber-300 border-amber-500/40";
  if (status === "AUTO_APPROVED" || status === "APPROVED_WITH_OVERRIDE")
    return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
  if (status === "REJECTED_BY_COMMERCIAL" || status === "BRIDGE_ERROR")
    return "bg-rose-500/15 text-rose-300 border-rose-500/40";
  return "bg-slate-800 text-slate-300 border-slate-700";
}

export function RfqsView({ data, bidGate, onRefresh }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [rfqId, setRfqId] = useState("");
  const [client, setClient] = useState("SABIC Petrokemya");
  const [projectName, setProjectName] = useState("Turnaround Crane & Rigging Support");
  const [siteLocation, setSiteLocation] = useState("Al Jubail Industrial City");
  const [tier, setTier] = useState("1");
  const [dataMode, setDataMode] = useState<"DRY_RUN" | "REAL_RFQ">("DRY_RUN");
  const [capacityConfirmed, setCapacityConfirmed] = useState(false);
  const [capacityNotes, setCapacityNotes] = useState("");

  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decisionNotes, setDecisionNotes] = useState("");
  const [deciding, setDeciding] = useState(false);
  const [decisionMsg, setDecisionMsg] = useState<{ kind: "ok" | "err"; text: string; brief?: string } | null>(null);

  const rfqs = data?.rfqs ?? [];
  const selected: RfqRecord | null = rfqs.find((r) => r.rfq_id === selectedId) ?? null;

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setUploadMsg({ kind: "err", text: "Choose a .xlsx, .xlsm, or .csv BOQ file first." });
      return;
    }
    setUploading(true);
    setUploadMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("rfq_id", rfqId.trim());
      fd.append("client", client.trim());
      fd.append("project_name", projectName.trim());
      fd.append("site_location", siteLocation.trim());
      fd.append("tier", tier);
      fd.append("data_mode", dataMode);
      fd.append("delivery_capacity_confirmed", String(capacityConfirmed));
      fd.append("capacity_notes", capacityNotes.trim());

      const res = await api.uploadRfqBoq(fd);
      const uploadedId = String(res.rfq_id ?? "");
      setUploadMsg({
        kind: "ok",
        text: `Processed ${uploadedId} (${String(res.line_item_count ?? "")} lines, margin ${String(res.gross_margin_pct ?? "")}%, status: ${String(res.status ?? "")}).`,
      });
      await onRefresh();
      if (uploadedId) {
        setSelectedId(uploadedId);
        setDecisionNotes("");
        setDecisionMsg(null);
      }
      setFile(null);
    } catch (err) {
      setUploadMsg({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setUploading(false);
    }
  }

  async function handleDecision(decision: "approved" | "rejected") {
    if (!selected) return;
    if (!decisionNotes.trim()) {
      setDecisionMsg({ kind: "err", text: "Written override notes are required for the audit log." });
      return;
    }
    setDeciding(true);
    setDecisionMsg(null);
    try {
      const res = await api.decideRfq(selected.rfq_id, decision, decisionNotes.trim(), selected.data_mode);
      setDecisionMsg({
        kind: "ok",
        text: `Saved ${res.final_status} (${res.gross_margin_pct}% margin). Quotation exports ready.`,
        brief: res.brief,
      });
      await onRefresh();
    } catch (err) {
      setDecisionMsg({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setDeciding(false);
    }
  }

  const canDownload = (r: RfqRecord) => r.status !== "PAUSED_HITL" && r.status !== "BRIDGE_ERROR";

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-800 bg-slate-900 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-200">
              BOQ Triage Intake (.xlsx / .csv)
            </h2>
            <p className="text-xs text-slate-400">
              File-based intake only (not SAP Ariba integrated). Margin floors (18/20/22%) and caps (500k/1M SAR) are unconfirmed code defaults until management sign-off.
            </p>
          </div>
          {bidGate && !bidGate.ready_for_live_bid && (
            <span className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5" />
              Live Bid Gate: {bidGate.blocker_count} blockers open
            </span>
          )}
        </div>

        <form onSubmit={handleUpload} className="grid gap-3 md:grid-cols-4">
          <input
            type="text"
            placeholder="RFQ ID (optional)"
            value={rfqId}
            onChange={(e) => setRfqId(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
          <input
            type="text"
            placeholder="Client Name"
            value={client}
            onChange={(e) => setClient(e.target.value)}
            required
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
          <input
            type="text"
            placeholder="Project Name"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
          <input
            type="text"
            placeholder="Site Location"
            value={siteLocation}
            onChange={(e) => setSiteLocation(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />

          <select
            value={tier}
            onChange={(e) => setTier(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            <option value="1">Tier 1 — 18% Floor (SABIC/Aramco)</option>
            <option value="2">Tier 2 — 20% Floor (Turnaround)</option>
            <option value="3">Tier 3 — 22% Floor (Field Vendor)</option>
          </select>

          <select
            value={dataMode}
            onChange={(e) => setDataMode(e.target.value as "DRY_RUN" | "REAL_RFQ")}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            <option value="DRY_RUN">DRY_RUN (Isolated Test DB)</option>
            <option value="REAL_RFQ">REAL_RFQ (Production DB)</option>
          </select>

          <input
            type="file"
            accept=".xlsx,.xlsm,.csv"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-300 file:mr-3 file:rounded file:border-0 file:bg-slate-800 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-100 md:col-span-2"
          />

          <label className="flex items-center gap-2 text-xs text-slate-300 md:col-span-2">
            <input
              type="checkbox"
              checked={capacityConfirmed}
              onChange={(e) => setCapacityConfirmed(e.target.checked)}
              className="h-4 w-4 rounded border-slate-600 bg-slate-950 accent-sky-500"
            />
            Delivery capacity confirmed (cranes, equipment & certified crew verified for this package)
          </label>

          <input
            type="text"
            placeholder="Capacity notes (optional)"
            value={capacityNotes}
            onChange={(e) => setCapacityNotes(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />

          <button
            type="submit"
            disabled={uploading}
            className="inline-flex items-center justify-center gap-2 rounded bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            {uploading ? "Running Triage..." : "Upload & Triage BOQ"}
          </button>
        </form>

        {uploadMsg && (
          <div
            className={`mt-3 rounded border px-3 py-2 text-xs ${
              uploadMsg.kind === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/40 bg-rose-500/10 text-rose-300"
            }`}
          >
            {uploadMsg.text}
          </div>
        )}
      </div>

      <div className={`grid gap-6 ${selected ? "lg:grid-cols-3" : "grid-cols-1"}`}>
        <div className={`${selected ? "lg:col-span-2" : ""} overflow-hidden rounded-lg border border-slate-800 bg-slate-900`}>
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
            <h3 className="text-sm font-semibold text-slate-200">
              RFQ Queue ({rfqs.length})
            </h3>
            <span className="text-xs text-slate-400">
              PAUSED_HITL pinned first · REAL_RFQ isolated from DRY_RUN
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-4 py-3">RFQ ID</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Client / Project</th>
                  <th className="px-4 py-3 text-right">Bid Excl. VAT (SAR)</th>
                  <th className="px-4 py-3 text-right">Margin</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {rfqs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500">
                      No RFQs loaded yet. Upload{" "}
                      <code className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                        dryrun_inbox\sabic_sample_boq_dryrun.xlsx
                      </code>{" "}
                      above to test multi-tab BOQ triage.
                    </td>
                  </tr>
                ) : (
                  rfqs.map((r) => {
                    const isSelected = r.rfq_id === selectedId;
                    return (
                      <tr
                        key={r.rfq_id}
                        onClick={() => {
                          setSelectedId(r.rfq_id);
                          setDecisionNotes(r.override_notes ?? "");
                          setDecisionMsg(null);
                        }}
                        className={`cursor-pointer transition-colors hover:bg-slate-800/60 ${
                          isSelected ? "bg-slate-800/80" : ""
                        }`}
                      >
                        <td className="px-4 py-3 font-mono text-xs font-medium text-sky-300">{r.rfq_id}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                              r.data_mode === "REAL_RFQ"
                                ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                                : "border-slate-600 bg-slate-800 text-slate-300"
                            }`}
                          >
                            {r.data_mode}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-100">{r.client}</div>
                          <div className="text-xs text-slate-400">{r.project_name}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">
                          {formatSar(r.total_bid_sar)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums ${
                            r.gross_margin_pct < 18 ? "text-amber-300" : "text-emerald-300"
                          }`}
                        >
                          {r.gross_margin_pct.toFixed(2)}%
                        </td>
                        <td className="px-4 py-3">
                          <span className={`rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadge(r.status)}`}>
                            {r.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {selected && (
          <div className="rounded-lg border border-slate-700 bg-slate-900 p-5">
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs text-sky-300">{selected.rfq_id}</div>
                <h3 className="text-base font-semibold text-slate-100">{selected.client}</h3>
                <p className="text-xs text-slate-400">{selected.project_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                aria-label="Close drawer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-950 p-3 text-xs">
              <div>
                <span className="text-slate-500">Internal Cost</span>
                <div className="font-mono tabular-nums text-slate-200">{formatSar(selected.total_cost_sar)} SAR</div>
              </div>
              <div>
                <span className="text-slate-500">Bid (Excl. VAT)</span>
                <div className="font-mono tabular-nums text-slate-100">{formatSar(selected.total_bid_sar)} SAR</div>
              </div>
              <div>
                <span className="text-slate-500">Gross Margin</span>
                <div className="font-mono tabular-nums text-slate-200">{selected.gross_margin_pct.toFixed(2)}%</div>
              </div>
              <div>
                <span className="text-slate-500">Capacity Verified</span>
                <div className={selected.delivery_capacity_confirmed ? "text-emerald-300" : "text-amber-300"}>
                  {selected.delivery_capacity_confirmed ? "Confirmed" : "Unconfirmed"}
                </div>
              </div>
            </div>

            {selected.escalation_reasons?.length > 0 && (
              <div className="mb-4 rounded border border-amber-500/30 bg-amber-500/10 p-3">
                <div className="mb-1 text-xs font-semibold text-amber-300">Escalation Reasons</div>
                <ul className="list-disc space-y-1 pl-4 text-xs text-amber-100/90">
                  {selected.escalation_reasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}

            {selected.status === "PAUSED_HITL" ? (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Override Decision Notes (Required)
                  </label>
                  <textarea
                    rows={3}
                    value={decisionNotes}
                    onChange={(e) => setDecisionNotes(e.target.value)}
                    placeholder="Document manager sign-off rationale or dry-run test note..."
                    className="w-full rounded border border-slate-700 bg-slate-950 p-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={deciding}
                    onClick={() => handleDecision("approved")}
                    className="inline-flex items-center justify-center gap-1.5 rounded bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Approve Override
                  </button>
                  <button
                    type="button"
                    disabled={deciding}
                    onClick={() => handleDecision("rejected")}
                    className="inline-flex items-center justify-center gap-1.5 rounded bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    <XCircle className="h-4 w-4" />
                    Reject Bid
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {selected.override_notes && (
                  <div className="rounded border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300">
                    <span className="font-semibold text-slate-400">Recorded Notes: </span>
                    {selected.override_notes}
                  </div>
                )}
                {canDownload(selected) && (
                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href={`/api/rfqs/${encodeURIComponent(selected.rfq_id)}/quotation/csv`}
                      className="inline-flex items-center justify-center gap-1.5 rounded border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Quotation CSV
                    </a>
                    <a
                      href={`/api/rfqs/${encodeURIComponent(selected.rfq_id)}/quotation/xlsx`}
                      className="inline-flex items-center justify-center gap-1.5 rounded border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Quotation XLSX
                    </a>
                  </div>
                )}
                <p className="text-[11px] text-slate-500">
                  Exports strip internal unit costs and margins. Verify exact 9-column header order against live quotation software before importing.
                </p>
              </div>
            )}

            {decisionMsg && (
              <div
                className={`mt-3 rounded border p-2.5 text-xs ${
                  decisionMsg.kind === "ok"
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-300"
                }`}
              >
                <div>{decisionMsg.text}</div>
                {decisionMsg.brief && (
                  <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-slate-200">
                    {decisionMsg.brief}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}