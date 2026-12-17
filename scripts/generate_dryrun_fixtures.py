from __future__ import annotations

import csv
from pathlib import Path
import openpyxl

OUT_DIR = Path("dryrun_inbox")
OUT_DIR.mkdir(parents=True, exist_ok=True)

# 25 non-routable dry-run contacts structured identically to Apollo.io CSV exports
# (10 SABIC & Jubail affiliates, 5 Saudi Aramco, 4 Samsung E&A, 6 KSA EPC contractors)
CONTACTS_SPEC = [
    ("Tariq", "Al-Harbi", "Turnaround Procurement Lead", "SABIC Petrokemya", "Al Jubail", "Petrochemical", "Qualified"),
    ("Nasser", "Al-Dosari", "Category Buyer - Lifting", "SABIC Agri-Nutrients", "Al Jubail", "Petrochemical", "New"),
    ("Sami", "Al-Zahrani", "Contracts Specialist", "SABIC Sharq", "Al Jubail", "Petrochemical", "New"),
    ("Khalid", "Al-Qahtani", "Maintenance Services Buyer", "SABIC Ibn Zahr", "Al Jubail", "Petrochemical", "Contacted"),
    ("Faisal", "Al-Ghamdi", "Vendor Qualification Lead", "SABIC", "Al Jubail", "Petrochemical", "Qualified"),
    ("Omar", "Al-Otaibi", "Shutdown Planning Manager", "SABIC Petrokemya", "Al Jubail", "Petrochemical", "New"),
    ("Majed", "Al-Shehri", "Equipment Rental Buyer", "SABIC Agri-Nutrients", "Al Jubail", "Petrochemical", "New"),
    ("Yasser", "Al-Mutairi", "Site Services Coordinator", "SABIC Sharq", "Al Jubail", "Petrochemical", "Contacted"),
    ("Waleed", "Al-Shammari", "Industrial Manpower Buyer", "SABIC Ibn Zahr", "Al Jubail", "Petrochemical", "New"),
    ("Adel", "Al-Sulaiman", "Strategic Sourcing Manager", "SABIC", "Riyadh", "Petrochemical", "New"),
    ("Hussain", "Al-Mansoor", "Contracting Representative", "Saudi Aramco", "Dhahran", "Oil & Energy", "Qualified"),
    ("Bader", "Al-Enazi", "Turnaround Logistics Lead", "Saudi Aramco", "Ras Tanura", "Oil & Energy", "New"),
    ("Rakan", "Al-Johani", "Rigging & Lifting Specialist", "Saudi Aramco", "Yanbu", "Oil & Energy", "New"),
    ("Fahad", "Al-Subaie", "Supplier Management Officer", "Saudi Aramco", "Abqaiq", "Oil & Energy", "Contacted"),
    ("Salman", "Al-Rashidi", "Facilities Maintenance Lead", "Saudi Aramco", "Dhahran", "Oil & Energy", "New"),
    ("Jihun", "Park", "Subcontracts Manager", "Samsung E&A", "Al Jubail", "EPC", "Qualified"),
    ("Minsoo", "Kim", "Heavy Lifting Lead", "Samsung E&A", "Al Jubail", "EPC", "New"),
    ("Ahmed", "Al-Malki", "Local Content Buyer", "Samsung E&A", "Al Khobar", "EPC", "New"),
    ("Daewoo", "Lee", "Mechanical Package Buyer", "Samsung E&A", "Al Jubail", "EPC", "Contacted"),
    ("Ali", "Hassan", "Procurement Manager", "Nesma & Partners", "Al Khobar", "EPC", "New"),
    ("Ibrahim", "Noor", "Construction Manager", "Kent KSA", "Al Jubail", "EPC", "New"),
    ("Ziad", "Salem", "Operations Director", "Al-Sharq Industrial Contracting", "Al Jubail", "EPC", "Contacted"),
    ("Kareem", "Farouk", "Subcontract Lead", "Sendan International", "Al Jubail", "Petrochemical", "New"),
    ("Yousef", "Hamad", "Plant Maintenance Buyer", "Gulf Petrochem Maintenance Co.", "Yanbu", "Petrochemical", "New"),
    ("Hamza", "Badr", "Site Support Manager", "Eastern Industrial Services", "Dammam", "EPC", "New"),
]

csv_path = OUT_DIR / "apollo_sabic_25_dryrun_TEMPLATE.csv"
headers = [
    "First Name", "Last Name", "Title", "Company Name", "Email",
    "City", "Country", "Industry", "# Employees", "Annual Revenue", "Keywords", "Status",
]
with csv_path.open("w", encoding="utf-8-sig", newline="") as f:
    writer = csv.writer(f)
    writer.writerow(headers)
    for idx, (first, last, title, company, city, industry, status) in enumerate(CONTACTS_SPEC, start=1):
        slug = company.lower().replace(" ", "-").replace("&", "and").replace(".", "")
        writer.writerow([
            first,
            last,
            title,
            company,
            f"dryrun.{idx:02d}.{slug}@example.invalid",
            city,
            "Saudi Arabia",
            industry,
            1200 if "SABIC" in company or "Aramco" in company or "Samsung" in company else 350,
            25000000 if "SABIC" in company or "Aramco" in company else 8000000,
            "[DRY-RUN PLACEHOLDER] turnaround, cranes, rigging, manpower, industrial support",
            status,
        ])

# Multi-tab BOQ workbook (Total Cost: 622,500 SAR | Total Bid: 739,950 SAR | Margin: 15.87% -> triggers HITL)
xlsx_path = OUT_DIR / "sabic_sample_boq_dryrun.xlsx"
wb = openpyxl.Workbook()

ws_cover = wb.active
ws_cover.title = "Cover_Instructions"
ws_cover.append(["DRY-RUN SAMPLE ONLY - NOT A LIVE CLIENT RFQ"])
ws_cover.append(["Client", "SABIC Petrokemya (Simulated Dry Run)"])
ws_cover.append(["Package", "Turnaround Crane, Rigging & Manpower Support (30 Days)"])
ws_cover.append(["Note", "Covers multi-tab aggregation, TOTAL footer skip, 15.87% margin hold, and 15% VAT export."])

ws_cranes = wb.create_sheet("Cranes_Equipment")
ws_cranes.append(["Item Code", "Description", "UOM", "Qty", "Unit Cost", "Unit Bid"])
ws_cranes.append(["CRN-100T", "100T Mobile Crane + Operator", "Day", 30, 8500, 10000])
ws_cranes.append(["CRN-50T", "50T Mobile Crane + Operator", "Day", 30, 4800, 5700])
ws_cranes.append(["MANLIFT-26M", "26M Telescopic Manlift", "Day", 20, 1100, 1350])
ws_cranes.append(["TOTAL", "Subtotal Cranes & Equipment", "", "", "", 498000])

ws_rig = wb.create_sheet("Rigging_Manpower")
ws_rig.append(["Item Code", "Description", "UOM", "Qty", "Unit Cost", "Unit Bid"])
ws_rig.append(["RIG-CREW", "Certified Rigging Crew (4-person)", "Day", 30, 3600, 4300])
ws_rig.append(["HSE-OFF", "Site HSE Officer", "Day", 30, 950, 1150])
ws_rig.append(["WELD-6G", "6G Certified Welder Team", "Day", 25, 1200, 1450])
ws_rig.append(["SUBTOTAL", "Subtotal Manpower", "", "", "", 199750])

ws_site = wb.create_sheet("Site_Cabins_Logistics")
ws_site.append(["Item Code", "Description", "UOM", "Qty", "Unit Cost", "Unit Bid"])
ws_site.append(["CAB-OFF", "Portable Site Office Cabin (12m)", "Month", 2, 4500, 5500])
ws_site.append(["LOWBED-MOB", "Lowbed Mobilization & Demobilization", "Lot", 4, 6500, 7800])
ws_site.append(["GRAND TOTAL", "Subtotal Site Support", "", "", "", 42200])

wb.save(xlsx_path)
wb.close()

print(f"[OK] Created 25-contact dry-run CSV -> {csv_path.resolve()}")
print(f"[OK] Created multi-tab sample BOQ   -> {xlsx_path.resolve()}")
