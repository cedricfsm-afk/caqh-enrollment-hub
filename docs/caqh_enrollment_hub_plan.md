# Local Multi-Provider CAQH Enrollment Hub — Master Build Plan

> Original phase plan, all six phases built. The current spec is [credentialing-hub-spec-v4.1.md](credentialing-hub-spec-v4.1.md).

> **How to use this file in Claude Code:**  
> Save this file in your project root as `caqh_enrollment_hub_plan.md` and tell Claude Code:  
> `"Read caqh_enrollment_hub_plan.md and build Phase [X] only. Keep code modular for upcoming phases."`

---

## Global Architecture Rules (All Phases)
- **100% local, client-side web app** (HTML/CSS/JS or React/Vite).
- **Zero backend server, zero external API calls, zero cloud storage** — all data stays in browser **IndexedDB**.
- Use local/bundled libraries: `pdf.js` (CAQH parsing), `pdf-lib` (fillable PDF forms), `JSZip` (batch PDF zip), Web Crypto API (encrypted backups).
- Never store raw unmasked SSNs in audit logs or working CSV exports (mask as `***-**-1234` by default with explicit show/hide toggle).
- Include a built-in **Load Synthetic Sample Data** button (3 fake providers, 2 fake clinic locations) for safe testing before dropping live PDFs.

---

## Phase 1 — Core Schema, 14 Payers & Batch PDF Workspace

### Normalized IndexedDB Stores
1. `providers` (key: `provider_id`):
   - `legal_last_name`, `legal_first_name`, `middle_name`, `suffix`, `dob`, `ssn_masked`, `individual_npi`, `taxonomy_primary`, `taxonomy_secondary`, `caqh_id`, `caqh_status`, `caqh_last_attest_date`, `primary_license_state`, `primary_license_number`, `primary_license_exp`, `dea_number`, `dea_exp`, `dea_tx_address_match`, `malpractice_carrier`, `malpractice_policy_no`, `malpractice_per_claim`, `malpractice_aggregate`, `malpractice_exp`, `oig_sam_cleared`, `adverse_action_disclosed`, `pecos_enrolled`, `ptan_medicare`, `medicaid_id`, `pcp_or_specialist`
   - `work_history`: `[{ id, organization, role, start_date: "YYYY-MM", end_date: "YYYY-MM" | "Present", gap_explanation: "" }]`
   - `documents`: `[{ doc_type, file_present: boolean, expires_on: "YYYY-MM-DD" | null, verified_at: "YYYY-MM-DD" | null }]`
     - Seed types: `Photo ID`, `CAQH Summary`, `State License`, `DEA Certificate`, `State CSR`, `Board Cert`, `Malpractice COI`, `W-9`, `IRS CP-575/147C`, `EFT / Voided Check`, `CV`, `Gap Explanation`, `ECFMG / Diploma`, `Signed Attestation`, `OIG/SAM Check`, `5%+ Ownership Disclosure`
2. `locations` (key: `location_id`):
   - `group_name`, `dba_name`, `group_npi`, `ein_tin`, `service_location_name`, `service_address_1`, `service_address_2`, `service_city`, `service_state`, `service_zip`, `service_county`, `service_phone`, `service_fax`, `billing_address_same`, `billing_address_1`, `billing_city`, `billing_state`, `billing_zip`
3. `assignments` (bridge: `provider_id` + `location_id`):
   - `is_primary_location`, `schedule_hours`, `accepting_new_patients`, `location_effective_date`, `location_status`
4. `enrollments` (`provider_id` + `location_id` + `payer_id`):
   - `enrollment_action`, `effective_date_requested`, `packet_ready`, `missing_items_note`, `submission_channel`, `date_submitted`, `tracking_ref_no`, `status` (`Draft`, `Submitted`, `In Review`, `Approved`, `Denied`), `effective_date_actual`, `owner_analyst`
5. `payers` (editable, with **+ Add Custom Payer** button):
   1. Aetna *(Commercial / MA)*
   2. Amerigroup (Wellpoint) *(Medicaid MCO / Dual)*
   3. BCBS *(Commercial / MA)*
   4. BSW (First Care) *(Commercial / Medicaid)*
   5. Cigna *(Commercial)*
   6. Medicare *(Medicare FFS / PECOS)*
   7. Molina *(Medicaid MCO / Marketplace)*
   8. Multiplan *(PPO / Network)*
   9. Superior *(Medicaid MCO)*
   10. TMHP *(Texas Medicaid FFS)*
   11. Tricare *(Government / Military)*
   12. Triwest Healthcare Alliance *(VA CCN / Tricare)*
   13. UHC *(Commercial / MA / Medicaid)*
   14. Wellmed *(Medicare Advantage / IPA)*

### Core UI & Ingestion
- Multi-PDF drag-and-drop using `pdf.js` anchored to standard CAQH section headers (*Personal Information, Professional IDs, Practice Locations, Education & Training, Malpractice Insurance, Disclosures*).
- Highlight empty/uncertain parsed fields in light yellow with a **Needs Review** badge.
- Split-pane low-navigation workspace:
  - **Top Pinned Bar:** Active Group / Clinic Location selector + quick-copy `Group NPI`, `Tax ID/EIN`, `Billing Address`.
  - **Left Sidebar:** Searchable Provider Roster (Name, NPI, License Exp, missing-field badge).
  - **Center Panel:** Editable quick-copy cards with one-click **Copy** button + **Copied!** indicator, plus checkboxes for multi-location assignments.
  - **Right Panel:** Payer & Enrollment Matrix with checkboxes and status badges.

---

## Phase 2 — Roster Export Presets (CSV & Copy for Sheets TSV)

- Automatically join `providers` + `locations` + `assignments` + `enrollments` into flat rows (1 row per `Provider × Location × Payer`).
- Provide **Export CSV** and **Copy for Sheets (TSV)** buttons.
- Yellow highlight in preview table for any blank required preset column.

### Preset 1: Commercial (`Aetna, BCBS, Cigna, UHC, Multiplan`)
```csv
Update_Type,Effective_Date,Termination_Reason,Group_Legal_Name,Group_TIN_EIN,Group_NPI_Type2,Individual_NPI_Type1,CAQH_Provider_ID,CAQH_Last_Attest_Date,Provider_Last_Name,Provider_First_Name,Provider_Middle_Name,Degree_Suffix,DOB,Gender,Primary_Taxonomy_Code,Primary_Specialty,Secondary_Taxonomy_Code,Board_Certified_YN,Board_Cert_Expiration,State_License_State,State_License_Number,State_License_Exp,DEA_Number,DEA_Expiration,Malpractice_Carrier,Malpractice_Policy_No,Malpractice_Coverage_Limits,Malpractice_Exp,Primary_Hospital_Affiliation,Service_Location_Name,Service_Address_1,Service_Address_2,Service_City,Service_State,Service_Zip,Service_Phone,Service_Fax,Billing_Address_Same_YN,Billing_Address_1,Billing_City,Billing_State,Billing_Zip,Accepting_New_Patients_YN,Office_Hours,Languages_Spoken,Telehealth_Available_YN,Directory_Display_YN
```

### Preset 2: Texas Medicaid & MCO (`TMHP, Superior, Molina, Amerigroup/Wellpoint`)
```csv
Action_Type,Effective_Date,Payer_MCO_Name,TMHP_PEMS_Enrollment_Type,Medicaid_TPI_or_API,Group_Legal_Name,DBA_Name,Group_TIN_EIN,Group_NPI_Type2,Individual_NPI_Type1,Provider_Last_Name,Provider_First_Name,Provider_Middle_Name,Degree_Suffix,DOB,SSN_Last4_Masked,Primary_Taxonomy_Code,Texas_Specialty_Type,Secondary_Taxonomy_Code,TX_License_Number,TX_License_Effective_Date,TX_License_Expiration_Date,DEA_Number,DEA_TX_Address_Match_YN,DEA_Expiration_Date,Malpractice_Carrier,Malpractice_Policy_No,Malpractice_Exp,CLIA_Number_If_Applicable,OIG_SAM_Exclusion_Check_YN,PIF2_Ownership_Disclosed_YN,Service_Location_Name,Service_Address_1,Service_Address_2,Service_City,Service_State,Service_Zip,Service_County,Service_Phone,Service_Fax,Correspondence_Address_1,Correspondence_City,Correspondence_State,Correspondence_Zip,PayTo_Address_1,PayTo_City,PayTo_State,PayTo_Zip,Accepting_New_Patients_YN,Age_Range_Served,Office_Hours,After_Hours_Access_YN,Handicap_Accessible_YN,Languages_Spoken,Cultural_Competency_YN
```

### Preset 3: Medicare & WellMed (`Medicare FFS/PECOS, MA, WellMed`)
```csv
Enrollment_Action,Effective_Date,Payer_Program,PECOS_Enrollment_Status,Medicare_PTAN,Group_Legal_Name,Group_TIN_EIN,Group_NPI_Type2,Individual_NPI_Type1,Provider_Last_Name,Provider_First_Name,Provider_Middle_Name,Degree_Suffix,DOB,SSN_Last4_Masked,Primary_Specialty_CMS,Primary_Taxonomy_Code,Medical_School_Name,Graduation_Year,Residency_Completion_Year,Board_Certified_YN,State_License_State,State_License_Number,State_License_Effective_Date,State_License_Expiration_Date,DEA_Number,DEA_Expiration_Date,Malpractice_Carrier,Malpractice_Policy_No,Malpractice_Coverage_Limits,Malpractice_Exp,OIG_SAM_Cleared_YN,Adverse_Action_Disclosed_YN,Reassignment_855R_YN,Service_Location_Name,Service_Address_1,Service_Address_2,Service_City,Service_State,Service_Zip,Service_Phone,Service_Fax,Correspondence_Address_1,Correspondence_City,Correspondence_State,Correspondence_Zip,Accepting_New_Medicare_Patients_YN,PCP_or_Specialist,Panel_ID_Or_IPA_Site_Code,EFT_588_On_File_YN
```

---

## Phase 3 — Data-Hygiene Validator & Pre-Submission Readiness Engine

### Data-Hygiene Validator
- **NPI Format & Luhn Check:** Validate 10-digit numeric format + CMS Luhn check (`80840` prefix) on `individual_npi` and `group_npi`. Flag `BLOCKER` if invalid/blank; `WARN` if `individual_npi === group_npi`.
- **Address Normalization & Mismatches:**
  - `BLOCKER` if PO Box pattern appears in `service_address_1`.
  - `WARN` if `billing_address_same` is `Yes` but normalized billing & service addresses differ.
  - `WARN` if parsed CAQH practice address differs from assigned `locations` record.
  - `WARN` for invalid 2-letter state, ZIP format, or inverted dates.
- **Cross-Batch Duplicate Detection:**
  - `BLOCKER` exact duplicate: matching `individual_npi` or `caqh_id`.
  - `WARN` near duplicate: matching `dob` + similar normalized name, or same license # + state.
  - Include side-by-side **Merge / Resolve Duplicates** modal.

### Readiness Engine: `evaluateReadiness(provider, location, payer)`
Return `{ status: "READY" | "WARN" | "BLOCKED", findings: [{ severity, rule, message, fix }] }`.

- **Global Rules:**
  - `primary_license_exp` expired or ≤ 30 days → `BLOCKER`; 31–60 days → `WARN`.
  - `dea_exp` or `malpractice_exp` expired → `BLOCKER`; ≤ 30 days → `WARN`.
  - `caqh_last_attest_date` > 120 days old → `WARN`.
  - `work_history` gap **> 6 months** without `gap_explanation` → `BLOCKER`.
- **TMHP / Texas Medicaid MCOs:**
  - `BLOCKER`: license ≤ 30 days, missing `IRS CP-575/147C` or `W-9`, `dea_tx_address_match === "No"`, missing `5%+ Ownership Disclosure`.
  - `MISSING_DOC`: `EFT / Voided Check`.
- **Medicare (PECOS):**
  - `BLOCKER`: blank `individual_npi`, `dob`, `group_npi`, `ein_tin`, or unanswered `adverse_action_disclosed`.
  - `WARN`: blank `ptan_medicare` on reassignment (note: use CMS-855I / PECOS workflow).
  - `MISSING_DOC`: `OIG/SAM Check`, `EFT / Voided Check`.
- **TriWest / TRICARE:**
  - `BLOCKER`: >6-month work gap without explanation, missing/expired `Malpractice COI`.
  - `MISSING_DOC`: `CV`, `State CSR`, `Board Cert`, `Signed Attestation`.
- **WellMed (MA / IPA):**
  - `BLOCKER`: `pecos_enrolled !== "Yes"`.
  - `WARN`: blank `pcp_or_specialist` or CAQH attestation > 90 days.
  - `MISSING_DOC`: `W-9`, `Malpractice COI`, `State License`, `OIG/SAM Check`.

### UI Gates
- Readiness pills (`READY` green, `WARN` amber, `BLOCKED` red) on sidebar rows and Enrollment Matrix.
- Pre-Export Gate modal on `Export CSV` / `Copy TSV` when any selected provider is `BLOCKED` (**Fix First** vs. **Export Anyway (Flagged)**).

---

## Phase 4 — Expiration Calendar Dashboard (30 / 60 / 90 Days)
- Aggregate `primary_license_exp`, `dea_exp` (skip `Exempt`/`N/A`), `malpractice_exp`, CAQH attestation age, and dated `documents`.
- Bucket by `days_remaining`: **Expired**, **0–30d**, **31–60d**, **61–90d**, **90+d**.
- Clickable KPI strip + **Monthly Calendar Grid** + **Sortable Action Queue Table**.
- Filters: credential type, window, search, payer.
- Inline expiration editing (persists to IndexedDB and updates readiness pills live), `renewal_status` (`Not Started`, `Requested`, `Received`, `Updated`), **Export Renewal CSV**, and optional PHI-free `.ics` export.

---

## Phase 5 — `pdf-lib` Fillable PDF Form Filler
- Upload blank AcroForm PDF → inspect `form.getFields()` → warn clearly if flat/non-fillable.
- Two-column visual field mapper (`PDF Field` → `provider.*` / `location.*` / `assignment.*` / `today_date`) + **Auto-Suggest Matches**.
- Save reusable mapping templates + raw PDF bytes in IndexedDB.
- Batch generate for 1+ providers: **Keep Fields Editable** (default ON) vs. **Flatten PDF**; multi-file `.zip` via `JSZip`.
- Naming: `[LastName]_[FirstName]_[TemplateName]_[YYYY-MM-DD].pdf`.
- Built-in **Download Sample Test PDF** button for instant local testing.

---

## Phase 6 — Audit Log (Undo/Revert) & Encrypted Local Backups

### Audit Log (`audit_log` IndexedDB store)
- Log `CREATE`, `UPDATE`, `DELETE`, `PDF_IMPORT_OVERWRITE`, `MERGE`, `BULK_ROSTER_EXPORT`, `REVERT`.
- Store `{ log_id, timestamp, action_type, entity_type, entity_id, entity_label, source, changes: [{ field, before, after }], snapshot_before, reverted }`.
- Mask SSNs in logs (`***-**-1234`).
- Expandable red/green Before/After diff view + **One-Click Revert** (restores `snapshot_before`, re-runs validation, logs `REVERT`).
- Warn at >1,000 entries; include **Prune Older Than 90 Days** & **Export Audit Log CSV**.

### Encrypted Backup & Reminder (Web Crypto API)
- Track `last_backup_at` and `edits_since_backup` in `localStorage`.
- Amber reminder banner at **> 7 days** OR **≥ 15 edits** with **Export Encrypted Backup** & **Snooze 24h**.
- Encrypt full IndexedDB snapshot via `window.crypto.subtle`: `PBKDF2` (`SHA-256`, `250,000` iterations, 16-byte salt) + `AES-GCM` (12-byte IV).
- Download `caqh-roster-backup-YYYY-MM-DD.enc.json` (`{ version: 1, encrypted: true, salt, iv, ciphertext }`).
- Auto-detect encrypted vs. plain JSON on **Import Backup** + **Restore Preview Modal** (**Replace All** vs. **Merge / Skip Existing IDs**).
- **Clear All Data** wipes every IndexedDB store including `audit_log` and PDF templates.