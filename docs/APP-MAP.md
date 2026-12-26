# ProviderKeep: map of the app

Everything in the app and where its code lives. Part 1 needs no technical knowledge. Parts 2 to 6 are for whoever changes the code.

An automatic test (`tests/build/app-map.test.ts`) fails when a tab, database table or code folder is missing from this page, or when this page names a file that no longer exists.

## 1. What the user sees

### The way in

1. First visit: pick a passcode, a username, agree to the terms (`src/app/Terms.tsx`), and save the recovery code. Phones and browsers that may erase records get a warning first (`src/app/Unsupported.tsx`).
2. Later visits: unlock with the passcode. A forgotten passcode is reset with the recovery code.
3. After 4 hours without use the app saves an automatic backup and asks before it locks (`src/app/IdleLock.tsx`). With no answer in 5 minutes it locks by itself. HQ locks after 4 hours without asking.

### The tabs

| Tab | What it is for | Code |
|---|---|---|
| **Today** | What needs doing now and in the next 7 days, plus the user's own tasks and the monthly checks | `src/screens/today/` |
| **Facility Info** | One group or facility: addresses, IDs, contacts, hours, license, owners, documents | `src/screens/facility/` |
| **Provider Info** | One provider: every detail, documents, checks, and their payer enrollments. The home screen | `src/screens/provider/` |
| **Logins** | Website logins for CAQH, PECOS and payer portals | `src/screens/logins/` |
| **Expirations** | Licenses, DEA, insurance, documents and payer renewals by due date | `src/screens/expirations/` |
| **Payers** | Who Can Bill, Contracts & Payments, Report Changes, Payer Speed and Directory Checks | `src/screens/payers/` |
| **Forms & Exports** | Everything that makes a file for a payer or client (next table) | `src/screens/forms/` |

### Inside Forms & Exports

| Choice | What it makes | Code |
|---|---|---|
| **Find a Form** | Links to payers' official forms | `src/forms/finder/` |
| **PDF Forms** | A payer's own PDF, filled in | `src/forms/pdf/` |
| **Payer Spreadsheets** | A payer's own Excel or CSV file, filled in | `src/forms/sheet/` |
| **Packet** | One PDF with a cover sheet, forms and documents | `src/forms/packet/` |
| **Letters & Emails** | Letters to payers and emails to providers, offices and references, filled from the record | `src/forms/letters/` |
| **Roster Export** | A roster from the app's own data, one layout per payer | `src/forms/roster/` |
| **Status Report** | Where every enrollment stands, for a client | `src/forms/report/` |

### The Import menu

| Choice | What it reads | Code |
|---|---|---|
| CAQH PDFs | One CAQH PDF per provider | `src/imports/caqh/` |
| Providers Without CAQH | A list of providers | `src/imports/providers/` |
| Groups and Facilities | A list of places, or W-9 PDFs | `src/imports/facilities/` and `src/imports/w9/` |
| Existing Enrollments | A table of enrollments | `src/imports/enrollments/` |
| Payers | A list of payers | `src/imports/payers/` |

### The Data menu and Settings

| Item | What it does | Code |
|---|---|---|
| Audit Log | Every change, with Revert | `src/screens/audit/` |
| Automatic Backups, Export Encrypted Backup, Restore Backup | Save and bring back all data | `src/backup/` |
| Send Status to HQ | A locked file with this person's work, for the team lead | `src/team/` |
| Settings | Username, passcode, recovery code, Help and Report a Problem, Terms and Privacy, Load Synthetic Sample Data (`src/sample/`), Clear All Data | `src/app/` |

If a screen crashes, `src/app/ErrorScreen.tsx` offers Reload and a backup. The problem report (`src/app/problem-report.ts`) holds counts and code places only, never names, numbers or error messages.

### Admin HQ

A separate page at `/hq/` for whoever leads a team. It has two tabs, My Team and Customers, and its own passcode, database and backup. Code: `src/hq/`.

## 2. How the code is stacked

Each part may use only the parts below it. The same test enforces this, so a change to a screen can't break the data underneath.

```
hq             Admin HQ, its own page
app            start, lock, settings, top bar
screens        one folder per tab            backup
forms          makes files                   imports     reads files      team   sample
credentialing  the rules of the work
ui             buttons, dialogs, icons       files       Excel, CSV, PDF
core           data, encryption, database
```

The app starts at `src/main.tsx`, which opens `src/App.tsx` (setup, lock or unlocked), which opens `src/app/Workspace.tsx` (the top bar and the current tab). All styling is in `src/styles.css`.

## 3. Every code folder

### Foundation

| Folder | What is in it |
|---|---|
| `src/core/model/` | What a provider, facility, enrollment and payer look like (`src/core/model/types.ts`), field labels, dates, names, states |
| `src/core/db/` | The database (`src/core/db/db.ts`), every save and delete (`src/core/db/repo.ts`), the 14 pre-loaded payers (`src/core/db/payers.ts`) |
| `src/core/crypto/` | Passcode, recovery code, and encryption of records |
| `src/core/validation/` | The NPI check |
| `src/ui/` | Shared buttons, dialogs, drop-downs, icons |
| `src/files/` | Reading and writing Excel, CSV and PDF files |

### Rules of the work

| Folder | What is in it |
|---|---|
| `src/credentialing/enrollments/` | Statuses, follow-ups, renewal dates, plans covered, who is not ready by a start date |
| `src/credentialing/readiness/` | READY, WARN and BLOCKED checks, duplicate finder and merge |
| `src/credentialing/checklists/` | Which documents each provider or facility type needs |
| `src/credentialing/documents/` | Files attached to a record, and payers' welcome letters |
| `src/credentialing/expirations/` | Every due date, worked out from the records |
| `src/credentialing/tasks/` | The to-do list that Today and Admin HQ show |
| `src/credentialing/checks/` | Exclusion lists and Medicare revalidation dates |
| `src/credentialing/changes/` | Which payers to tell when an address, owner or name changes, and by when |
| `src/credentialing/contracts/` | Each group's contract and payment setup with each payer |
| `src/credentialing/verification/` | Proof that a license or other credential was checked at its source, the monthly license check, CME hours |
| `src/credentialing/logins/` | Saving and opening logins |
| `src/credentialing/audit/` | Undo, log export and clean-up |

### Files in, files out

| Folder | What is in it |
|---|---|
| `src/imports/caqh/` | The CAQH import, its review window, filling a facility from CAQH |
| `src/imports/caqh/parser/` | Reads the CAQH PDF layouts |
| `src/imports/providers/` | Provider lists |
| `src/imports/facilities/` | Facility lists |
| `src/imports/w9/` | W-9 PDFs |
| `src/imports/enrollments/` | Enrollment tables |
| `src/imports/payers/` | Payer lists |
| `src/imports/shared/` | The steps all imports share: pick a file, match columns, solve conflicts |
| `src/forms/pdf/` | PDF Forms |
| `src/forms/pdf/presets/` | The ready-made match for the Texas standard application |
| `src/forms/sheet/` | Payer Spreadsheets |
| `src/forms/roster/` | Roster Export. Columns and payer layouts are in `src/forms/roster/presets.ts` |
| `src/forms/packet/` | Packet |
| `src/forms/letters/` | Letters & Emails |
| `src/forms/finder/` | Find a Form. The list of links is in `src/forms/finder/catalog.ts` |
| `src/forms/report/` | Status Report |
| `src/forms/shared/` | Picking who a form is for |

### Screens and the rest

| Folder | What is in it |
|---|---|
| `src/screens/today/` | Today |
| `src/screens/facility/` | Facility Info and its editor |
| `src/screens/provider/` | Provider Info, the provider list, the enrollment panel |
| `src/screens/logins/` | Logins |
| `src/screens/expirations/` | Expirations |
| `src/screens/payers/` | Payers |
| `src/screens/forms/` | The Forms & Exports tab, which opens the tools in `src/forms/` |
| `src/screens/audit/` | Audit Log |
| `src/screens/shared/` | The Terminate form for providers and facilities |
| `src/app/` | Setup, lock screen, settings, top bar, Back and Forward |
| `src/backup/` | Backups by hand and automatic, and restore |
| `src/team/` | The status file sent to Admin HQ |
| `src/hq/` | Admin HQ |
| `src/sample/` | Sample data |

### Outside `src/`

| Folder | What is in it |
|---|---|
| `tests/` | Fast tests, in the same folders as the code they test |
| `e2e/` | Tests that click through the real app in a browser |
| `scripts/` | Makes the fake CAQH PDFs that the tests use |
| `public/` | App icons and the licenses of outside libraries |
| `hq/` | The web page that opens Admin HQ |
| `docs/` | This map, the handover guide (`docs/HANDOVER.md`), the spec (`docs/credentialing-hub-spec-v4.1.md`), and older plans and designs in `docs/history/` |
| `.github/` | The checks that run on every change |

## 4. Where the data is

There is no server. Everything is in the browser's own database on each person's computer, encrypted with a key their passcode opens. Records at one web address can't be seen from another.

Three tables are the center. A provider and a location are linked by an assignment, and an enrollment is one provider, at one location, with one payer.

```
providers ──< assignments >── locations
     └──────< enrollments >──────┘
                   └── payers
```

| Table | What it holds |
|---|---|
| `providers` | One row per provider |
| `locations` | One row per facility or group location |
| `assignments` | Which provider works at which location |
| `enrollments` | Provider + location + payer: status, dates, plans covered, follow-ups, earlier rounds |
| `payers` | The 14 pre-loaded payers and any added |
| `logins` | Website logins |
| `doc_files` | Which files are attached to whom, and which enrollment a welcome letter is for |
| `doc_blobs` | The attached files themselves |
| `pdf_templates` | Blank PDF forms and how their boxes are matched |
| `sheet_templates` | Blank payer spreadsheets and how their columns are matched |
| `audit_log` | Every change |
| `meta` | Settings: locked keys, username, the user's own tasks, how long a check stays good, edited checklists and letters, backup folder |

Admin HQ has its own database, set up in `src/hq/db.ts`.

## 5. To change something, start here

| To change | Start in |
|---|---|
| A field on a provider or facility | `src/core/model/types.ts`, then its label in `src/core/model/fields.ts` |
| A pre-loaded payer | `src/core/db/payers.ts` |
| Roster columns or action codes | `src/forms/roster/presets.ts` |
| What makes an enrollment BLOCKED | `src/credentialing/readiness/engine.ts` |
| Documents a provider type needs | `src/credentialing/checklists/catalog.ts` |
| Documents a facility type needs | `src/credentialing/checklists/facilities.ts` |
| The deadlines for reporting a change | `src/credentialing/changes/rules.ts` |
| A letter's or email's wording | `src/forms/letters/templates.ts` |
| A link in Find a Form | `src/forms/finder/catalog.ts` |
| The CAQH reader, when CAQH changes its PDF | `src/imports/caqh/parser/` |
| The terms and privacy page | `src/app/Terms.tsx`, and raise `TERMS_DATE` in `src/core/db/terms.ts` so everyone is asked again |
| Which browsers get a warning | `keepsData` in `src/ui/device.ts` |
| Colors and spacing | `src/styles.css` |
| Tabs and menus | `src/app/TopBar.tsx` and `src/app/Workspace.tsx` |
| The jump menus on Provider Info | `SECTIONS` in `src/screens/provider/ProviderPanel.tsx` |

## 6. Rules that must not be broken

- **Keep the database names** `caqh-hub` and `providerkeep-hq`. Renaming one hides everyone's saved data.
- **Changing a table** needs a new version number in `src/core/db/db.ts`. Never edit an old version. New optional fields need no new version.
- **Save through** `src/core/db/repo.ts`, so every change reaches the Audit Log and can be undone.
- **Old backups must still open.** The tests check this.
- **No calls to other websites.** The app never sends or fetches data. Links open only when clicked.
- **Never put real provider data in the code or tests.** Use made-up data only.

To run, test, publish or take over the app, see [the handover guide](HANDOVER.md).
