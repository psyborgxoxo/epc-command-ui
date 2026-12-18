# Lusail Vertex Company — EPC Operations Console (`epc-command-ui`)

Staging operations dashboard unifying Lusail Vertex's three deterministic EPC backend workflows under one React/TypeScript/Tailwind UI and FastAPI subprocess bridge.

> **Current Status:** `STAGING_DRAFT_ONLY_NO_SEND` (`DRAFT_HOLD_NO_SEND`) — **Release Candidate `v2.0.0-rc1`**.  
> Automated outbound sending is disabled in staging. Portal approvals, document proofs, delivery capacity, and commercial policy defaults remain unconfirmed until Lusail Vertex management supplies signed-off proof and real files.

## Architecture (4 Isolated Repositories)

| Repository | Role | Baseline Offline Tests |
| :--- | :--- | ---: |
| `epc-vendor-prequal-guard` | Stage 1 — Tier 1–3 vendor compliance & expiry checks | 12 |
| `epc-b2b-outreach-crew` | Stage 2 — Apollo/CRM staging queue (`DRAFT_HOLD_NO_SEND`) | 18 |
| `epc-rfq-triage-engine` | Stage 3 — Multi-tab BOQ triage, margin/value HITL gates, VAT quotation export | 19 |
| `epc-command-ui` | FastAPI subprocess bridge + React 19 / Vite / Tailwind v4 console | 11 |

Each backend runs in its own `.venv` via isolated subprocess calls (`backend/repo_bridge.py`). No shared `sys.path` mutation occurs across repos.

## Safety Locks & Hardening

- **No-Send Lock:** `POST /api/leads/upload` and manual reply tracking never send emails (`DRAFT_HOLD_NO_SEND`).
- **Real vs. Dry-Run Isolation:** `DRY_RUN` uploads write to `data/dryrun_checkpoints.db` and `data/dryrun_apollo_queue.json`, never touching `REAL_RFQ` or production Stage 2 queues.
- **Honest Readiness Gates:** `Real Bid Pipeline` excludes simulated runs, and `Live Bid Gate` stays blocked until portal approvals, document proofs, policy sign-offs, and per-package delivery capacity are marked verified from real evidence.
- **API Hardening:** `CORSMiddleware` restricted to `[http://127.0.0.1:5173](http://127.0.0.1:5173)` and `http://localhost:5173` (override via `COMMAND_UI_CORS_ORIGINS`), upload size capped at `10 MB` (`COMMAND_UI_MAX_UPLOAD_BYTES`, `HTTP 413`), `0`-byte and disallowed extensions rejected (`HTTP 400`), failed uploads deleted (`HTTP 422`), `rfq_id` path traversal contained within `data/uploads/`, and `REAL` Apollo uploads backed up to `data/backups/` before overwrite.
- **Sanitized Quotation Exports:** `quotation_import.csv` (9 cols, no footer row) and `quotation_import.xlsx` (9 cols + `GRAND_TOTAL` row) preserve source `UOM` values and strip internal unit costs and margins.
- **Performance:** Optimistic UI updates with inline `Saving…`/`Saved` states, per-slice refreshers, and `mtime_ns`/size-keyed SQLite checkpoint caching.

## Local Setup & Launch

Prerequisites: Windows PowerShell, Python `.venv` configured inside each of the four `E:\ksa\*` repositories, and Node.js (`npm`).

```powershell
# Launch FastAPI (127.0.0.1:8000) and Vite UI (127.0.0.1:5173)
Set-Location E:\ksa\epc-command-ui
.\launch_command_center.ps1
```

Open `[http://127.0.0.1:5173](http://127.0.0.1:5173)`.

### Branding (Logo Slot)

Drop the official transparent PNG logo at:

```text
frontend/public/lusail-vertex-logo.png
```

Until that file is placed, the header renders a temporary geometric `LV` placeholder SVG. No code change is required once the PNG is added.

### Regenerate Gitignored Dry-Run Fixtures (Optional)

```powershell
.\.venv\Scripts\python.exe scripts\generate_dryrun_fixtures.py
```

Outputs stay gitignored in `dryrun_inbox/`:
- `apollo_sabic_25_dryrun_TEMPLATE.csv` (25 synthetic contacts; 10 `PRIORITY_1_SABIC`)
- `sabic_sample_boq_dryrun.xlsx` (multi-tab BOQ; 8 lines, 622,500.00 cost / 739,950.00 bid excl. VAT / 15.87% margin)

### Run Automated Tests & Frontend Build

```powershell
Set-Location E:\ksa\epc-command-ui\frontend
npm run build
Set-Location E:\ksa\epc-command-ui
.\.venv\Scripts\pytest.exe -v
```

*(Run `.\.venv\Scripts\pytest.exe -v` inside the other three repos as well when updating backend schemas or policies.)*

## 5-Minute Staging Walkthrough Script (Honest Demo)

1. **Safety & Readiness (0:00–1:00):** Point out the amber `DRAFT_HOLD_NO_SEND` banner, `Real Bid Pipeline: 0.00 SAR`, and `Audit Blockers (SABIC): 12`. Explain clearly that the console tracks real portal/proof blockers honestly rather than faking approvals.
2. **BOQ Upload & HITL Pause (1:00–2:30):** On **RFQ Triage & HITL**, upload `dryrun_inbox/sabic_sample_boq_dryrun.xlsx` in `DRY_RUN` mode. Show that it extracts 8 lines across multiple tabs, skips totals/cover sheets, calculates `15.87%` margin (`739,950.00 SAR` excl. VAT), and pauses (`PAUSED_HITL`) against default thresholds (`18%` floor / `500k SAR` cap).
3. **Override & Sanitized Export (2:30–3:30):** Enter written override notes to approve, then show **Quotation CSV / XLSX** exports with preserved units (`Day`, `Month`, `Lot`), 15% VAT (`850,942.50 SAR` incl. VAT), and zero internal costs or margins exposed.
4. **No-Send Outreach Queue (3:30–4:30):** On **Outreach Queue (No Send)**, show the 25 staged contacts (10 `P1 SABIC` sorted first), confirm there is no automated send button, and toggle a contact's **Manual Reply Tracker** to `REPLIED` to show instant KPI updates.
5. **Health & Next Inputs (4:30–5:00):** Open **Telemetry & Health** (all 3 backends connected; `0` live API events expected during offline staging), then request the 4 management inputs below to move from `v2.0.0-rc1` staging to `v2.0.0` live pilot.

## Pending Inputs Before Live Cutover (`DRY_RUN` to `REAL_RFQ`)

1. Written sign-off on margin floors (currently unconfirmed defaults: `18% / 20% / 22%`) and approval thresholds (`500k / 1M SAR`).
2. Client TRIR limits (defaults: `0.50 / 0.80 / 1.00`), certificate expiry warning window (`30 / 45 / 60` days), and reconciliation of the Saudi Aramco Vendor ID conflict (`CONFLICT_UNRESOLVED`) from an official portal screenshot.
3. Official sender identity (name, title, phone/email) for manual outreach drafts and signature blocks.
4. Three real files: one past client BOQ `.xlsx`, one quotation software import template (confirm whether a `GRAND_TOTAL` footer row is wanted), and one real Apollo/CRM `.csv` export — plus the official logo PNG (`frontend/public/lusail-vertex-logo.png`).

## Known Notes

- `BOQLineItem` enforces `unit_cost_sar > 0` and `unit_bid_sar > 0`; revisit `epc-rfq-triage-engine/src/schemas.py` only if real client BOQs include `0.00 SAR` included items.
- Live Groq/Tavily telemetry logging has not been exercised in offline staging runs (`0` events is expected).
- `POST /api/prequal/evaluate` is wired and integration-tested, but does not yet have a dedicated UI form (compliance proofs are currently tracked in **Readiness & Audit Gates**).