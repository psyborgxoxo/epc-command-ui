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
  if (status === "PAUSED_HITL") return "bg-[#FEF5EC] text-[#9F4F00] border-[#F5CEA3]";
  if (status === "AUTO_APPROVED" || status === "APPROVED_WITH_OVERRIDE")
    return "bg-[#EEF7EE] text-[#136E13] border-[#B7DFB7]";
  if (status === "REJECTED_BY_COMMERCIAL" || status === "BRIDGE_ERROR")
    return "bg-[#FDF0F0] text-[#BB0000] border-[#EBB8B8]";
  return "bg-[#F0F3F6] text-[#364A5E] border-[#CFD8E2]";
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
      <div className="rounded-lg border border-[#DDE3E9] bg-white shadow-xs p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#1D2D3E]">
              BOQ Triage Intake (.xlsx / .csv)
            </h2>
            <p className="text-xs text-[#556B82]">
              File-based intake only (not SAP Ariba integrated). Margin floors (18/20/22%) and caps (500k/1M SAR) are unconfirmed code defaults until management sign-off.
            </p>
          </div>
          {bidGate && !bidGate.ready_for_live_bid && (
            <span className="inline-flex items-center gap-1.5 rounded border border-[#F5CEA3] bg-[#FEF5EC] px-2.5 py-1 text-xs font-medium text-[#9F4F00]">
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
            className="rounded border border-[#CFD8E2] bg-[#FAFBFD] px-3 py-2 text-sm text-[#1D2D3E] placeholder:text-[#6B7E91] focus:border-[#0070F2] focus:outline-none"
          />
          <input
            type="text"
            placeholder="Client Name"
            value={client}
            onChange={(e) => setClient(e.target.value)}
            required
            className="rounded border border-[#CFD8E2] bg-[#FAFBFD] px-3 py-2 text-sm text-[#1D2D3E] placeholder:text-[#6B7E91] focus:border-[#0070F2] focus:outline-none"
          />
          <input
            type="text"
            placeholder="Project Name"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            className="rounded border border-[#CFD8E2] bg-[#FAFBFD] px-3 py-2 text-sm text-[#1D2D3E] placeholder:text-[#6B7E91] focus:border-[#0070F2] focus:outline-none"
          />
          <input
            type="text"
            placeholder="Site Location"
            value={siteLocation}
            onChange={(e) => setSiteLocation(e.target.value)}
            className="rounded border border-[#CFD8E2] bg-[#FAFBFD] px-3 py-2 text-sm text-[#1D2D3E] placeholder:text-[#6B7E91] focus:border-[#0070F2] focus:outline-none"
          />

          <select
            value={tier}
            onChange={(e) => setTier(e.target.value)}
            className="rounded border border-[#CFD8E2] bg-[#FAFBFD] px-3 py-2 text-sm text-[#1D2D3E] focus:border-[#0070F2] focus:outline-none"
          >
            <option value="1">Tier 1 — 18% Floor (SABIC/Aramco)</option>
            <option value="2">Tier 2 — 20% Floor (Turnaround)</option>
            <option value="3">Tier 3 — 22% Floor (Field Vendor)</option>
          </select>

          <select
            value={dataMode}
            onChange={(e) => setDataMode(e.target.value as "DRY_RUN" | "REAL_RFQ")}
            className="rounded border border-[#CFD8E2] bg-[#FAFBFD] px-3 py-2 text-sm text-[#1D2D3E] focus:border-[#0070F2] focus:outline-none"
          >
            <option value="DRY_RUN">DRY_RUN (Isolated Test DB)</option>
            <option value="REAL_RFQ">REAL_RFQ (Production DB)</option>
          </select>

          <input
            type="file"
            accept=".xlsx,.xlsm,.csv"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="rounded border border-[#CFD8E2] bg-[#FAFBFD] px-3 py-1.5 text-sm text-[#364A5E] file:mr-3 file:rounded file:border-0 file:border file:border-[#C2DAF8] file:bg-[#EBF3FE] file:px-3 file:py-1 file:text-xs file:font-semibold file:text-[#0047AF] md:col-span-2"
          />

          <label className="flex items-center gap-2 text-xs text-[#364A5E] md:col-span-2">
            <input
              type="checkbox"
              checked={capacityConfirmed}
              onChange={(e) => setCapacityConfirmed(e.target.checked)}
              className="h-4 w-4 rounded border-[#BFCBD6] bg-[#FAFBFD] accent-[#0070F2]"
            />
            Delivery capacity confirmed (cranes, equipment & certified crew verified for this package)
          </label>

          <input
            type="text"
            placeholder="Capacity notes (optional)"
            value={capacityNotes}
            onChange={(e) => setCapacityNotes(e.target.value)}
            className="rounded border border-[#CFD8E2] bg-[#FAFBFD] px-3 py-2 text-sm text-[#1D2D3E] placeholder:text-[#6B7E91] focus:border-[#0070F2] focus:outline-none"
          />

          <button
            type="submit"
            disabled={uploading}
            className="inline-flex items-center justify-center gap-2 rounded bg-[#0070F2] px-4 py-2 text-sm font-medium text-white hover:bg-[#0064D9] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            {uploading ? "Running Triage..." : "Upload & Triage BOQ"}
          </button>
        </form>

        {uploadMsg && (
          <div
            className={`mt-3 rounded border px-3 py-2 text-xs ${
              uploadMsg.kind === "ok"
                ? "border-[#B7DFB7] bg-[#EEF7EE] text-[#136E13]"
                : "border-[#EBB8B8] bg-[#FDF0F0] text-[#BB0000]"
            }`}
          >
            {uploadMsg.text}
          </div>
        )}
      </div>

      <div className={`grid gap-6 ${selected ? "lg:grid-cols-3" : "grid-cols-1"}`}>
        <div className={`${selected ? "lg:col-span-2" : ""} overflow-hidden rounded-lg border border-[#DDE3E9] bg-white shadow-xs`}>
          <div className="flex items-center justify-between border-b border-[#DDE3E9] px-5 py-3">
            <h3 className="text-sm font-semibold text-[#1D2D3E]">
              RFQ Queue ({rfqs.length})
            </h3>
            <span className="text-xs text-[#556B82]">
              PAUSED_HITL pinned first · REAL_RFQ isolated from DRY_RUN
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#DDE3E9] bg-[#F2F5F8] text-xs uppercase tracking-wide text-[#556B82]">
                <tr>
                  <th className="px-4 py-3">RFQ ID</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Client / Project</th>
                  <th className="px-4 py-3 text-right">Bid Excl. VAT (SAR)</th>
                  <th className="px-4 py-3 text-right">Margin</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1F4]">
                {rfqs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-[#6B7E91]">
                      No RFQs loaded yet. Upload{" "}
                      <code className="rounded bg-[#F0F3F6] px-1.5 py-0.5 text-[#364A5E]">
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
                        className={`cursor-pointer transition-colors hover:bg-[#EDF1F5] ${
                          isSelected ? "bg-slate-800/80" : ""
                        }`}
                      >
                        <td className="px-4 py-3 font-mono text-xs font-medium text-[#0047AF]">{r.rfq_id}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                              r.data_mode === "REAL_RFQ"
                                ? "border-[#B3D2F8] bg-[#EBF3FE] text-[#0047AF]"
                                : "border-[#BFCBD6] bg-[#F0F3F6] text-[#364A5E]"
                            }`}
                          >
                            {r.data_mode}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#1D2D3E]">{r.client}</div>
                          <div className="text-xs text-[#556B82]">{r.project_name}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#1D2D3E]">
                          {formatSar(r.total_bid_sar)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono tabular-nums ${
                            r.gross_margin_pct < 18 ? "text-[#9F4F00]" : "text-[#136E13]"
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
          <div className="rounded-lg border border-[#CFD8E2] bg-white shadow-xs p-5">
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs text-[#0047AF]">{selected.rfq_id}</div>
                <h3 className="text-base font-semibold text-[#1D2D3E]">{selected.client}</h3>
                <p className="text-xs text-[#556B82]">{selected.project_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="rounded p-1 text-[#556B82] hover:bg-[#F0F3F6] hover:text-[#1D2D3E]"
                aria-label="Close drawer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-2 rounded border border-[#DDE3E9] bg-[#FAFBFD] p-3 text-xs">
              <div>
                <span className="text-[#6B7E91]">Internal Cost</span>
                <div className="font-mono tabular-nums text-[#1D2D3E]">{formatSar(selected.total_cost_sar)} SAR</div>
              </div>
              <div>
                <span className="text-[#6B7E91]">Bid (Excl. VAT)</span>
                <div className="font-mono tabular-nums text-[#1D2D3E]">{formatSar(selected.total_bid_sar)} SAR</div>
              </div>
              <div>
                <span className="text-[#6B7E91]">Gross Margin</span>
                <div className="font-mono tabular-nums text-[#1D2D3E]">{selected.gross_margin_pct.toFixed(2)}%</div>
              </div>
              <div>
                <span className="text-[#6B7E91]">Capacity Verified</span>
                <div className={selected.delivery_capacity_confirmed ? "text-[#136E13]" : "text-[#9F4F00]"}>
                  {selected.delivery_capacity_confirmed ? "Confirmed" : "Unconfirmed"}
                </div>
              </div>
            </div>

            {selected.escalation_reasons?.length > 0 && (
              <div className="mb-4 rounded border border-[#F5CEA3] bg-[#FEF5EC] p-3">
                <div className="mb-1 text-xs font-semibold text-[#9F4F00]">Escalation Reasons</div>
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
                  <label className="mb-1 block text-xs font-medium text-[#364A5E]">
                    Override Decision Notes (Required)
                  </label>
                  <textarea
                    rows={3}
                    value={decisionNotes}
                    onChange={(e) => setDecisionNotes(e.target.value)}
                    placeholder="Document manager sign-off rationale or dry-run test note..."
                    className="w-full rounded border border-[#CFD8E2] bg-[#FAFBFD] p-2.5 text-sm text-[#1D2D3E] placeholder:text-[#6B7E91] focus:border-[#0070F2] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={deciding}
                    onClick={() => handleDecision("approved")}
                    className="inline-flex items-center justify-center gap-1.5 rounded bg-[#188918] px-3 py-2 text-xs font-semibold text-white hover:bg-[#136E13] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Approve Override
                  </button>
                  <button
                    type="button"
                    disabled={deciding}
                    onClick={() => handleDecision("rejected")}
                    className="inline-flex items-center justify-center gap-1.5 rounded bg-[#BB0000] px-3 py-2 text-xs font-semibold text-white hover:bg-[#990000] disabled:opacity-50"
                  >
                    <XCircle className="h-4 w-4" />
                    Reject Bid
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {selected.override_notes && (
                  <div className="rounded border border-[#DDE3E9] bg-[#FAFBFD] p-3 text-xs text-[#364A5E]">
                    <span className="font-semibold text-[#556B82]">Recorded Notes: </span>
                    {selected.override_notes}
                  </div>
                )}
                {canDownload(selected) && (
                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href={`/api/rfqs/${encodeURIComponent(selected.rfq_id)}/quotation/csv`}
                      className="inline-flex items-center justify-center gap-1.5 rounded border border-[#CFD8E2] bg-[#F0F3F6] px-3 py-2 text-xs font-medium text-[#1D2D3E] hover:bg-[#E2E8EF]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Quotation CSV
                    </a>
                    <a
                      href={`/api/rfqs/${encodeURIComponent(selected.rfq_id)}/quotation/xlsx`}
                      className="inline-flex items-center justify-center gap-1.5 rounded border border-[#CFD8E2] bg-[#F0F3F6] px-3 py-2 text-xs font-medium text-[#1D2D3E] hover:bg-[#E2E8EF]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Quotation XLSX
                    </a>
                  </div>
                )}
                <p className="text-[11px] text-[#6B7E91]">
                  Exports strip internal unit costs and margins. Verify exact 9-column header order against live quotation software before importing.
                </p>
              </div>
            )}

            {decisionMsg && (
              <div
                className={`mt-3 rounded border p-2.5 text-xs ${
                  decisionMsg.kind === "ok"
                    ? "border-[#B7DFB7] bg-[#EEF7EE] text-[#136E13]"
                    : "border-[#EBB8B8] bg-[#FDF0F0] text-[#BB0000]"
                }`}
              >
                <div>{decisionMsg.text}</div>
                {decisionMsg.brief && (
                  <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-[#1D2D3E]">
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