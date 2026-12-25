# CAQH Multi-Provider Enrollment Hub — Design

Date: 2026-12-18 · Owner: The owner · Source spec: `caqh_multi_provider_enrollment_hub_master_build_plan.md` (the "build plan"). This document refines that plan and wins where they differ.

## 1. Intent and why

the owner is a credentialing specialist working for multi-site groups, mostly in Texas. Today the same CAQH data gets retyped into 14 different payer formats, and expirations or missing documents surface only after a packet is rejected. The hub is a private tool that:

- takes CAQH summary PDFs for many providers and turns them into clean, editable records,
- links each provider to one or more clinic locations,
- tracks enrollment status per provider × location × payer,
- produces each payer family's roster export, fills payer PDF applications, and
- flags what would block a submission before it goes out.

Provider PHI/PII (including full SSNs) must never leave the user's computer.

## 2. Users

- The owner, on a Mac, is the primary user.
- One other credentialing specialist will also use it. **They work separate provider sets.** Sharing means giving them the same app. Each person has their own independent data. There is no sync, no shared database and no handoff between users. *(Decided by the owner.)*

## 3. Goals, non-goals, anti-goals

**Goals**
- All six phases of the build plan, delivered phase by phase, each phase usable on its own.
- Fast, low-click copy/paste workflow for portal data entry (the quick-copy cards are central, not decoration).
- Exports that payer roster teams accept without rework.

**Non-goals**
- Multi-user collaboration, sync, accounts, server-side anything.
- Direct submission to payer portals or calling payer, NPPES, CAQH, PECOS or OIG APIs.
- Mobile layout (desktop browser is the target, ≥1280px wide).

**Anti-goals (failure even if it "works")**
- Any provider data transmitted off the machine: telemetry, error reporting, CDN fonts or scripts, or remote PDF workers.
- A full SSN appearing in a CSV/TSV export, the audit log, an unencrypted backup, the console, or on screen without a deliberate reveal.
- Silent data loss: browser storage eviction, an update wiping data, or a parser overwriting user edits without a trace.

## 4. Approaches considered

1. **Hosted static web app, offline-capable (PWA). Chosen by the owner.** The code is served from a static host and data lives only in each user's browser (IndexedDB). It's installable to the Dock and works offline after first load. Updates reach both users automatically. Its stable origin keeps storage and the passcode intact across updates. Tradeoff: the app's code is publicly reachable. No data is.
2. **Single double-click HTML file.** Easiest to hand over, but `file://` storage is unreliable (Safari may refuse or clear it, and moving or renaming the file strands data), and every phase means resending the file. Rejected because of full-SSN storage and the six-phase roadmap.
3. **Mac desktop app (Tauri/Electron).** Has the sturdiest storage, but it's heavy to build and sign, and it would need a second build if the colleague is on Windows. Rejected.

## 5. Decided constraints

- **Delivery:** static PWA as above. Service worker precaches every asset. At runtime, the only network traffic allowed is fetching the app's own files from its origin. Enforce this with a Content-Security-Policy: `default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'`. No external fonts, analytics or CDNs. The pdf.js worker is bundled.
- **Stack:** React + TypeScript + Vite. IndexedDB via a thin wrapper (Dexie is the builder's call). Bundled `pdf.js`, `pdf-lib`, `JSZip`, and Web Crypto.
- **Full SSN is stored** *(decided by the owner)*:
  - Stored encrypted (AES-GCM) in the provider record (`ssn_encrypted`), alongside `ssn_last4` in plain text for display and exports.
  - Masked as `***-**-1234` everywhere by default. A per-field **Reveal** button shows it for 30 seconds or until the user navigates away. Copying is allowed from the revealed state.
  - The full SSN is used only by the Phase 5 PDF form filler, and only for fields explicitly mapped to `provider.ssn_full`.
  - Never written to audit log values (log `***-**-1234` and "SSN changed"), CSV/TSV, plain backups, or the console.
- **Passcode:** set on first run.
  - A random 256-bit data key encrypts SSNs. That key is wrapped by a passcode-derived key (PBKDF2-SHA-256, 250,000 iterations, 16-byte salt).
  - The app opens to a lock screen and **auto-locks after 15 minutes idle** *(my call)*.
  - Changing the passcode re-wraps the data key.
  - **A forgotten passcode means stored SSNs are unrecoverable.** The rest of the data stays readable. The first-run screen says this plainly.
  - *My call:* only SSNs are field-encrypted. Other data (DOB, licenses) is plain in IndexedDB and protected by the lock screen plus macOS FileVault. The app shows a one-time tip recommending FileVault.
- **Storage durability:** call `navigator.storage.persist()` on first run and show the result in Settings. Warn if persistence was not granted.
- **Dates:** all date math is in the user's local time zone using calendar days. Dates are stored as `YYYY-MM-DD` strings, and work history uses `YYYY-MM`.

## 6. Changes to the build plan

1. **Schema fields added in Phase 1**, because the Phase 2 presets need them. Otherwise those columns would always be blank.
   - `providers`: `gender`, `degree` (MD/DO/NP/PA/LCSW…), `primary_specialty`, `secondary_specialty`, `texas_specialty_type`, `primary_specialty_cms`, `board_certified` (Yes/No), `board_name`, `board_cert_exp`, `primary_license_effective`, `hospital_affiliation`, `languages` (string[]), `telehealth_available`, `directory_display`, `medical_school`, `graduation_year`, `residency_completion_year`, `medicaid_tpi_api`, `tmhp_pems_enrollment_type`, `reassignment_855r`, `eft_588_on_file`, `pif2_ownership_disclosed`, `age_range_served`, `ssn_encrypted`, `ssn_last4`. Replace `ssn_masked` with these last two.
   - `locations`: `correspondence_address_1/city/state/zip`, `payto_address_1/city/state/zip`, `clia_number`, `after_hours_access`, `handicap_accessible`, `cultural_competency`, `panel_id_or_ipa_site_code`.
   - `assignments`: `office_hours` (free text, e.g. "Mon–Fri 8–5"), replacing `schedule_hours`.
   - `enrollments`: `renewal_status` is not here. It belongs to expirations in Phase 4.
   - `payers`: `payer_id`, `name`, `category`, `preset` (`commercial` | `tx_medicaid` | `medicare` | `none`), `is_custom`. Mapping per the build plan: Commercial = Aetna, BCBS, Cigna, UHC, Multiplan. TX Medicaid = TMHP, Superior, Molina, Amerigroup. Medicare = Medicare, WellMed. *My call* for unlisted payers: BSW and Tricare → `commercial`, TriWest → `none` (TriWest's readiness rules still apply).
2. **A basic encrypted backup moves to Phase 1.** It covers export and import of the full DB using the Phase 6 file format (`caqh-roster-backup-YYYY-MM-DD.enc.json`, PBKDF2 + AES-GCM), with Replace All only. Phase 6 adds the reminder banner, the restore preview, and Merge/Skip. Reason: real PHI goes in from Phase 1, and browser storage can be cleared.
3. **The audit log store is created in Phase 1, but its UI waits.** Writes route through one data-access layer that records `{before, after}` from day one, so Phase 6's undo can cover history from the start. The Phase 6 UI is unchanged.
4. **Manual entry is first-class.** Every field the parser fills can be typed or edited by hand. The parser is an accelerator, not the only way in.

## 7. CAQH PDF parsing

- Anchor to CAQH section headers as the build plan says. Extract text with positions using pdf.js and map label → value pairs per section.
- Every parsed field carries a confidence: `parsed` (clean match), `uncertain` (pattern mismatch or multiple candidates), or `missing`. Uncertain and missing fields show light yellow with a **Needs Review** badge until the user edits or confirms them.
- **Re-import of an existing provider** (matched by NPI or CAQH ID) shows a field-by-field diff and lets the user accept per field. Edited fields are never silently overwritten. Accepted changes log `PDF_IMPORT_OVERWRITE`.
- **A real CAQH layout is needed.** the owner will provide at least one redacted CAQH ProView provider summary PDF. Until then, the parser is built and tested against synthetic PDFs generated to mimic the section structure, and its field map lives in one config file so it can be adjusted against the real sample.

## 8. Phases (scope otherwise as in the build plan)

- **Phase 1:** schema (with §6 additions), 14 payers plus custom, synthetic sample data (3 providers, 2 locations), CAQH multi-PDF import, the four-region workspace, passcode/lock, SSN handling, persistent storage request, and basic encrypted backup and restore. Deploy pipeline goes live in this phase.
- **Phase 2:** roster presets, CSV + Copy for Sheets (TSV). One row per provider × location × payer **for enrollments that exist**, filtered by the preset's payers. `*_YN` columns are `Y`/`N`. Dates in exports are `MM/DD/YYYY` *(my call: it's what most payer roster templates use; one constant to change)*. "Required" columns per preset are listed in a config file. The builder proposes a list, and the owner reviews it.
- **Phase 3:** validator + readiness engine exactly as in the build plan. `MISSING_DOC` is a fourth finding severity that rolls up to `WARN`. Readiness is evaluated per provider × location × payer. A sidebar pill shows the worst status across that provider's enrollments.
- **Phase 4:** expirations dashboard as in the build plan. The `.ics` export contains only credential type + provider initials + date.
- **Phase 5:** pdf-lib form filler as in the build plan, with `provider.ssn_full` available as a mappable source (requires an unlocked session).
- **Phase 6:** audit log UI + full backup features as in the build plan.

Each phase ships with unit tests for its logic (parser, joins, validators, date bucketing, crypto round-trip) and must pass on the synthetic sample data.

## 9. Hosting

- *My call:* private GitHub repo, deployed to a free static host that supports private repos (Cloudflare Pages or Netlify). GitHub Pages is fine instead if the owner has a paid plan or is comfortable with a public repo.
- The deployed URL is the one link the owner shares with the colleague. A version number is shown in Settings. When a new version is available, the app shows a "Reload to update" toast rather than reloading mid-edit.

## 10. Left to the builder

- Component structure, state management, styling system, and the IndexedDB wrapper.
- Exact visual design of the workspace within the four-region layout in the build plan.
- How synthetic test PDFs are generated.
- Precise fuzzy-match thresholds for near-duplicate detection (document the chosen values).

## 11. Builder-check calls (my calls, the owner to confirm)

- **enrollment_action vocabulary:** `Initial`, `Add Location`, `Update`, `Reassignment`, `Recredential`, `Termination`. Added fields on `enrollments`: `termination_reason`. Each preset has a code map (for example `Initial` → `Add`). It lives in config so the owner can tune it. `PECOS_Enrollment_Status` is derived from `pecos_enrolled`. `Accepting_New_Medicare_Patients_YN` uses the assignment's accepting flag. `Degree_Suffix` = `degree`, plus `suffix` if present ("MD", "Jr., MD").
- **Group/TIN-level documents** (`W-9`, `IRS CP-575/147C`, `EFT / Voided Check`, `5%+ Ownership Disclosure`) live on the **location's group** record, as a `documents` array on `locations`. Readiness checks the location for these, so a W-9 is marked once per group.
- **CAQH practice locations on import** are stored as a read-only snapshot on the provider (`caqh_practice_locations[]`). Phase 3's address-mismatch check compares against it. Each snapshot row has a "Create location from this" button. Nothing is auto-created.
- **Backups:** at export the user enters a backup passphrase, which may differ from the app passcode. SSNs are decrypted into the payload, and the whole payload is then encrypted under the backup passphrase. On restore, SSNs are re-encrypted under the local data key. A backup is self-contained: it restores into a fresh install or another browser, and a forgotten app passcode doesn't strand the backup.
- **Readiness for Tricare and custom payers:** global rules only. Tricare additionally gets the TriWest/TRICARE rule set.
- **Export rows:** every status except `Denied` by default, with a filter to change that.
- **DEA "Exempt"/"N/A":** `dea_number` may be `Exempt` or `N/A`. DEA rules and expirations then skip it.

## 12. The owner's answers (2026-12-18)

- **One format per payer.** There is no line of business per enrollment. Each payer maps to exactly one preset (§6.1).
- **Presets:** use the three column lists from the build plan as fixed layouts. No per-payer template layer.
- **Licenses/DEA:** Texas only. A single TX license and a single TX DEA per provider, as in the schema.
- **Browser:** Chrome on Mac, for both users. Chrome is the only supported browser and the only one in the test matrix. On first run, prompt the user to install the app (Chrome "Install app"). Still call `persist()`.
- The owner approved the design ("go build").
