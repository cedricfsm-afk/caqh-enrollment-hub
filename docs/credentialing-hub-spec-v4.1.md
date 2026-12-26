# ProviderKeep: Master Specification (v4.1)

Revision of v4, checked against `main` at PR 20 (`9dc9ac9`). The owner approved it on 12-22-2026, and it replaces v4. Steps 1 and 2 of the build order are built. The appendix lists every change from v4.

**Tags:** `[Built]` is live, so keep it as is. `[Change]` is live but needs an edit. `[New]` is not built yet.

## 0. Rules for every section

- **Local only.** IndexedDB, no backend, no API calls. No data leaves the browser except files the user saves. The NPI Registry link opens a tab only when clicked and sends no data.
- **Build only what is asked.** Work on the named section. Skip `[Built]` items. Reply with short diff summaries.
- **Data model.** Keep `providers`, `locations` and `assignments` normalized, and keep the 14 pre-loaded payers. Schema changes need a Dexie version bump, and old records and old backups must still load.
- **Dates.** Store `YYYY-MM-DD`. Show, export and fill `MM-DD-YYYY`. Month-only values stay `MM/YYYY`. Imports also accept `M/D/YYYY`, `YYYY-MM-DD` and Excel date cells.
- **Identifiers.** Tax ID, SSN and NPI are digits only.
- **Everything is encrypted on disk** with the key the passcode opens, except ids, sort fields and a few app settings. See `docs/history/specs/2026-12-23-encrypt-everything-design.md`.
- **SSN.** Provider and owner SSNs are stored encrypted, with the last 4 digits kept separately. Screens show `***-**-1234` with a timed Reveal for providers. A full SSN never appears in the audit log, CSV/TSV files or an unencrypted file. It goes into a PDF only when the user maps that field by hand.
- **Terms.** *Facility/Group* is the entity. *Facility/Group Name* is the field label. *Location* is one service address. Never write "Group/Clinic".
- **Sample data.** Keep Load Synthetic Sample Data (3 providers, 2 locations). Tests use synthetic data only.

### UI rules (from the PR 19 audit and PR 20 cleanup)

- One row of screen tabs. No second tab row inside a screen.
- One primary button per screen. Destructive actions are never next to routine ones.
- Dialogs use the shared `Modal`: focus moves in, Esc closes, focus returns.
- Status always has a text label, never color alone. Colors come from the tokens in `styles.css`. Red, orange, amber and green mean status only; subject symbols (`src/ui/topics.tsx`) use the theme color and sit on section labels only; the accent color marks the current tab, the to-do count and Import. Status everywhere is a small dot plus words, never a filled badge (the Expirations count tiles are the exception: filled color, one slim row); Expirations leaves readiness to the provider header. Filters put the label beside the box, on one row.
- Fields put the label beside the box. Long screens (Provider Info, Facility Info, the facility editor) have a pinned header with jump buttons: `src/ui/SectionNav.tsx` lists every `CardTitle` inside a `has-jump` element by itself.
- Every table and list defines its empty, loading and error states. Errors say what to do next.
- Must work at 1024 px wide and by keyboard alone.

## 1. Navigation and workspace

### Top bar `[Built]`

Tabs: **Facility Info | Provider Info | Expirations | Forms & Exports**

- Four tabs. Audit Log moves into the Data menu. Facility Info and Provider Info replace Workspace. Forms & Exports replaces PDF Forms and Excel/CSV Forms, and takes in the Roster Export button.
- Provider Info is the home screen. Clicking any tab closes an open dialog or sub-view, so no separate Back button is needed.
- If a dialog has unsaved edits, ask before closing it.
- Right side: Import menu (primary), Data menu, Settings, Lock.

### Import menu

One Import button with three choices: **CAQH PDFs** `[Built]`, **Existing Enrollments** `[Built]`, **Payers** `[Built]` (add many at once). Dropping CAQH PDFs on the page still works.

### Data menu `[Built]`

| Group | Items |
|---|---|
| Backup | Automatic Backups, Export Encrypted Backup, Restore Backup |
| History and team | Audit Log, Send Status to HQ |

Load Synthetic Sample Data is in Settings, away from daily work, since it adds made-up records next to real ones.

The Data button is highlighted while Audit Log is open. "Import Backup" is renamed Restore Backup, so "Import" always means adding data.

Clear All Data stays in Settings, behind typing DELETE. `[Built]`

### Facility Info `[Built]`

- View with a Copy button per field, and Edit. `[Built]`
- Holds type, signer, credentialing contact, weekly schedule, license, liability insurance and owners. `[Built]`
- The location bar (picker, Group NPI, Tax ID, Billing) stays on Facility Info and Provider Info. `[Built]`
- When a group-level field changes (license, liability, signer, owners) and other locations share the Tax ID, offer **Copy to the other N locations**, with a preview of what will change. `[Built]`

### Provider Info `[Built]`

- Sidebar grouped by location with counts, quick-copy cards, and the enrollment matrix with 14 payers plus custom ones. Each provider row shows only name, title and NPI; the open provider's header says its readiness and missing count in plain text. The matrix shows status as plain text with a small dot, and readiness as plain text; no colored badges.
- A provider at two locations is listed under both. Providers with no location sit under "No location assigned".
- **Terminate** hides the provider from rosters and Expirations until shown. **Delete** asks first, and one Revert restores everything.
- A facility can be terminated or deleted the same way, from Facility Info. Its providers stay active; deleting it also removes its assignments and enrollments. `[Built]`
- When a provider is terminated, list their live enrollments and offer to set each one's action to `Termination`. `[Built]`

### Defaults `[Built]`

- Language `English`, ADA accessible `Yes`, limitations `None`, ethnicity `N/A`. `[Built]`
- Contracting Contact fields fill from the Credentialing Contact. `[Built]`
- Show a small "Default" tag on a defaulted value until someone confirms or edits it. The form review lists the defaults it used, because ADA access and limitations are statements made to a payer. `[Built]`

## 2. Data model

`src/core/model/types.ts` is the source of truth for fields. Do not remove a field because it is missing here. Additions:

| Store | Add | Why |
|---|---|---|
| `payers` | `aliases[]`, `payer_type`, `portal_url`, `submission_channel`, `notes` | The bulk payer import needs somewhere to save them |
| `audit_log` | `batch_id`, plus `BULK_ENROLLMENT_IMPORT` and `BULK_PAYER_IMPORT` actions | Undo a whole import at once |

Keep as they are:

- `log_id` is a random ID, not auto-increment, so merged backups cannot collide.
- W-9, IRS letter, EFT and Ownership Disclosure live on `locations.documents`. All other documents live on `providers.documents`.
- `enrollment_action`: `Initial`, `Add Location`, `Update`, `Reassignment`, `Recredential`, `Termination` (with `termination_reason`).
- Enrollment `status`: `Draft`, `Submitted`, `In Review`, `Approved`, `Denied`.
- `payers.layout` and `payers.state`; `pdf_templates` and `sheet_templates`.
- Audit entries cannot be edited. They can be pruned, and a revert adds a new entry.

**Pre-loaded payers:** Aetna, Amerigroup (Wellpoint), BCBS, BSW (First Care), Cigna, Medicare, Molina, Multiplan, Superior, TMHP, Tricare, Triwest Healthcare Alliance, UHC, Wellmed.

## 3. Forms & Exports `[Built]`

One screen with a four-way switcher. The choices do different jobs, so keep all four.

| Choice | Use it when |
|---|---|
| **PDF Forms** | The payer sent a fillable PDF |
| **Payer Spreadsheets** | The payer sent their own Excel or CSV file to fill in |
| **Roster Export** | You need a roster built from your data |
| **Find a Form** | You need the payer's own join form. Search by payer, state, individual or group/facility, specialty and file type. Rows link to the payer's site; nothing is copied or fetched. The list is `src/forms/finder/catalog.ts` |

Keep the picked location and providers when switching.

### PDF Forms

- Field mapping, matched automatically on open and marked Auto until checked, saved templates, Texas (TSCA) preset, Keep Fields Editable on by default, optional Flatten, `.zip` for several, sample test PDF. `[Built]`
- Notice by the upload button: `[Built]`
  > Use the original fillable PDF from the payer. A scanned, faxed or flattened copy has no fields to fill.
- Flat, locked and unreadable PDFs each get their own error. `[Built]`
- File name: `[LastName]_[FirstName]_[TemplateName]_[MM-DD-YYYY].pdf`. `[Built]`

### Payer Spreadsheets `[Built]`

- Fills the payer's own `.xlsx` or `.csv` in place, with column mapping, saved templates, and one row per provider or per provider and location.

### Roster Export `[Built]`

- **One editable layout per payer:** add, remove and reorder columns, and mark columns required. The Commercial, Medicaid (any state), Texas Medicaid and Medicare lists are only starting templates.
- Location, provider and payer pickers, "No enrollment" rows, one CSV per payer (zipped), Copy for Sheets, and yellow for blank required cells.
- When `Termination` enrollments are left out because the provider is terminated, say how many and offer to include them. `[Built]`

## 4. Validator and readiness `[Built]`

- NPI: 10 digits plus Luhn. Blank or invalid is `BLOCKER`. Provider and group NPI the same is `WARN`.
- Address: PO Box as service address is `BLOCKER`. Billing differs from service is `WARN` **only when "Billing same as service" is Yes**. A separate billing address is normal.
- Duplicates: found across all providers, with side-by-side Merge / Resolve.

| Check | BLOCKER | WARN |
|---|---|---|
| License | Expired, blank, or 30 days or less | 31–60 days |
| DEA, malpractice | Expired | Blank, or 30 days or less |
| CAQH attestation | | Blank, or over 120 days (over 90 for WellMed) |
| Work history gap over 6 months | No explanation | |

DEA rules skip `Exempt` and `N/A`. Payer rules for TMHP and the Texas Medicaid plans, Medicare, TriWest/TRICARE and WellMed are in `src/credentialing/readiness/engine.ts`. Change them there and update this section.

**Pre-export gate:** lists `BLOCKED` rows, then Fix First or Export Anyway (Flagged). The flag goes in the audit log, never in the file sent to the payer.

## 5. Expirations and missing documents `[Built]`

- Cards for Expired, 0–30d, 31–60d, 61–90d and 90+d, calendar, sortable queue with inline date and status edits, CSV, and `.ics` with no PHI. `[Built]`
- Terminated providers are left out. `[Built]`
- Add **group license** and **group liability insurance** expirations. `[Built]`
- **Affected payers** column: the payers a provider (or anyone at a location) is enrolled with. Termination requests do not count. `[Built]`
- Add a **Missing Docs** card, set apart from the date cards. `[Built]`
  - Count a document only when a payer the provider is enrolled with requires it, using the readiness rules.
  - One row per missing document, not per payer. A group document counts once per location.
  - A document on file but past its date counts as Expired, not missing. **Mark on file** clears a row.
  - These rows have no date, so they show in the queue but not in the calendar or `.ics`.

## 6. Onboarding, imports and backup

### First-run card `[Built]`

- Shows in the empty workspace after the passcode is set. Steps: 1. Add a Facility/Group, or load sample data. 2. Import CAQH PDFs. 3. Import existing enrollments (optional). 4. Add more payers (optional).
- Steps tick themselves off from real data. It can be dismissed, and reopened from Settings.

### Import Existing Enrollments `[Built]`

1. **Source:** `.csv`, `.xlsx` or pasted rows. A template can be downloaded.
2. **Map columns.** Auto-matched, then editable. Status and action words that are not recognized get mapped here.
3. **Preview.** Nothing is saved yet. Every row is one of: New, Update, Unchanged, Needs a match, Error. Show counts, and allow filtering to problems.
4. **Resolve.** Match provider by NPI, then name. Match location by Group NPI plus name, because one Group NPI can cover several locations. Match payer by name or alias. More than one hit means the user picks; never guess.
5. **Existing rows:** Skip (default) or Update. Update never blanks a filled field.
6. **Save** in one transaction. Create a missing provider-location assignment and say so. Do not create providers. Offer the unmatched rows as a CSV.

One Revert undoes the whole import. If a row was edited later, warn before undoing it.

Template columns: `Individual_NPI, Provider_Last_Name, Provider_First_Name, Facility_Group_Name, Group_NPI, Payer_Name, Enrollment_Action, Status, Date_Submitted, Effective_Date_Requested, Effective_Date_Actual, Tracking_Ref_No, Submission_Channel, Owner_Analyst, Missing_Items_Note`

### Bulk Add Payers `[Built]`

- Paste a list or use a CSV: `Payer_Name, Category, Payer_Type, State, Aliases, Portal_URL, Submission_Channel, Notes`.
- Preview each row as Add, Skip (already there) or Check (looks similar). The user decides on Check rows.
- Never rename, overwrite or duplicate the 14 pre-loaded payers.
- Payers from any state are allowed. New payers start with a blank roster layout.

### Audit log `[Built]`

- Filter, before/after view, one-click Revert, prune over 90 days, CSV with masked SSNs.
- Warn before pruning that pruned changes can no longer be reverted. `[Built]`
- Show dates as `MM-DD-YYYY` and left-align the page title. `[Built]`

### Backup `[Built]`

- Reminder after more than 7 days or 15 edits, with a 24-hour snooze.
- Encrypted file (PBKDF2 and AES-GCM). Uses the app passcode by default, or a separate one. The passcode is never saved.
- Import detects encrypted or plain files, previews the contents, then Replace All or Merge. Merge adds new IDs and leaves existing records alone.
- Automatic Backups: every 12 hours while open and unlocked, into a local or cloud-synced folder the user picks. Design: `docs/history/specs/2026-12-23-auto-backup-design.md`.
- With a recovery code, a backup opens with the passcode or the code it was made with. Design: `docs/history/specs/2026-12-23-username-recovery-code-design.md`.
- No plain JSON export. It would put provider data in a readable file.

### Username, passcode and recovery code `[Built]`

- Setup asks for a username and passcode, then shows a recovery code once. The username is for greeting only and stays on this computer.
- Lock screen: Forgot passcode (recovery code plus a new passcode, all data stays) and Start over (erases this browser).
- Settings: change username, change passcode, make a new recovery code.

## 7. Build order (only what is left)

| Step | Work | Done when |
|---|---|---|
| 1 (built) | Tabs, Import and Data menus, Forms & Exports screen, PDF notice and file name | Every old screen is one click away, or two for Audit Log and imports; there is one tab row, and saved templates still open |
| 2 (built) | Missing Docs, group license and liability dates, Affected payers | A provider with no enrollments shows 0 missing documents, and a group license expiring in 20 days shows in 0–30d |
| 3 (built) | Import Existing Enrollments with preview and batch undo | A mixed test file sorts into all five row types, and one Revert restores the exact prior data |
| 4 (built) | Bulk Add Payers with aliases | Importing "Wellpoint" adds no duplicate of Amerigroup (Wellpoint) |
| 5 (built) | Default tags, copy to other locations, termination prompts, first-run card, prune warning | Defaults used on a form are listed before saving, and terminating a provider lists their live enrollments |

Every step: unit and end-to-end tests pass, no network calls, and an old backup still restores.

## Appendix: what changed from v4

**Would have undone your decisions**

1. Three grouped presets are now one editable layout per payer (PRs 13 and 14).
2. The pinned Back to Workspace button is gone (PR 20). Audit Log moves into the Data menu, as v4 had it (owner, 12-21-2026).
3. The payer Excel/CSV form filler was missing. Added (PR 17).
4. `ssn_masked` and plain-text owner `ssn` are now encrypted storage. v4 as written would lose the full SSN that PDF filling needs.
5. Plain JSON export removed. The approved design keeps full SSNs out of unencrypted files.

**Would have caused wrong results**

6. Billing mismatch warned on every separate billing address. The "same as service" condition is restored.
7. Missing Docs counted anything absent from the checklist, so every provider would show many false gaps. It now follows payer rules.
8. Auto-increment `log_id` can collide when backups merge. Random IDs kept.
9. Payer import had columns with no place to be saved. Fields added.
10. The audit log was called "immutable" but also pruned. Reworded.
11. "Limitations: No (or None)" is now `None`, matching the app.
12. DEA, malpractice and blank-date thresholds were missing. Added from the app.

**Gaps filled**

13. Import preview, match states, ambiguous matches and batch undo.
14. Group license and liability expirations.
15. Group details drifting between locations that share a Tax ID.
16. Terminated providers dropping off the rosters meant to report the termination.
17. Unconfirmed defaults going onto payer forms unnoticed.
18. UI, accessibility, empty-state and error rules, plus a "done when" for each step.
19. Clear All Data kept away from everyday menu items.
20. The build order rebuilt finished phases. It now lists only what is left.

## Added 12-23-2026: every state, every specialty

Asked for by the owner ("Build it all"). It widens the older "Texas license and one DEA" rule.

- **Tabs:** Today | Facility Info | Provider Info (home) | Expirations | Forms & Exports.
- **Today** (`src/screens/today/`): one list of what needs a person: exclusion matches, follow-ups, denials, packets ready to send, payer renewals (120 days ahead), expiring credentials (30 days ahead) and unfinished records. At most one line per enrollment. Monthly checks sit below it.
- **Any state** (`src/core/model/credentials.ts`): readiness, rosters and forms use the license, DEA and state drug permit of the location's state. Texas Medicaid rules run only in Texas. Payers of other states are tucked away.
- **No Texas-first rules** (12-23-2026, owner: "it has to be across all state"): a CAQH import takes the main license from the state most practice locations are in, and the DEA that matches it. New payers can use a Medicaid (any state) roster layout. Fields only Texas asks for (`state: 'TX'` in `src/core/model/fields.ts`) show only for a provider with a Texas license, clinic or saved value. The 14 pre-loaded payers are unchanged.
- **Enrollments** (`src/credentialing/enrollments/`): follow-up log, next follow-up date, days with the payer, renewal date (entered, or estimated from the payer's cycle: 60 months for Medicare and state Medicaid, else 36), and past requests.
- **Checklists** (`src/credentialing/checklists/`): documents by provider type, editable. They count as missing only after someone sets the type.
- **Monthly checks** (`src/credentialing/checks/`): the user downloads the OIG, SAM.gov or CMS file; the app compares it on the computer. A short OIG file is refused, so a cut-off download never reads as "clear".
- **Status Report** (`src/forms/report/`): PDF or Excel for a client. No SSN, birth date, license, DEA or policy numbers. Notes only when ticked. **Email report** copies the same report, or only the items needed, as a formatted message for the user's own mail; the app sends nothing.
- **Data:** new fields are optional on existing records, so there is no database version change and old backups still load.
- **Going back** (`src/app/places.ts`, `src/ui/remember.ts`): Back and Forward sit in the top bar and use the browser history, so the browser's own Back does the same. A place keeps its provider, location, form choice, filters, open rows and scroll, also after a lock. An open dialog closes first. Forms & Exports stays loaded once opened. New screens keep their filters with `useRemembered`.
- **Import instructions** (`src/imports/shared/ImportGuide.tsx`): every Import window starts with numbered steps, what to know, and an example, and shows the current step on top. CAQH PDFs has its own first window.
- **Providers without CAQH** (`src/screens/provider/AddProvider.tsx`, `src/imports/providers/`): "+ Add Provider" opens a short form where only the name is needed; Import, Providers Without CAQH reads a list from Excel, CSV or pasted rows. `Provider.no_caqh` marks them: nothing asks for a CAQH ID or attestation, and the mark is ignored once a CAQH ID is on file. A list never changes providers already in the app, never imports SSNs, and is undone as one batch; undo keeps a provider who has enrollments. The Contact card (email, phones, home address) is stored in `caqh_profile`, like the CAQH import does.
- **Groups and Facilities import** (`src/imports/facilities/`, `src/imports/facilities/LocationImport.tsx`): Import, Groups and Facilities reads a list from Excel, CSV or pasted rows into Facility Info. It takes every box on that form. A row is matched to a saved location by name, address, group NPI and Tax ID: new places are added, known places get blank boxes filled, and a value that differs is shown and kept unless the user picks "Use the file" for that row. Unsure matches wait for a choice. Opening hours, owners and SSNs are not read from a list, and a Tax ID written like an SSN is left out. The import is undone as one batch; undo keeps an added location that has providers.
