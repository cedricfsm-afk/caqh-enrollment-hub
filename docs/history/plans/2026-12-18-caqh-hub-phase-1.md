# CAQH Enrollment Hub — Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a Chrome-installable, offline, local-only app that holds providers, locations, assignments, enrollments and 14 payers. It must import CAQH PDFs, protect full SSNs behind a passcode, and back up to an encrypted file.

**Architecture:** Vite + React + TypeScript single-page app, served as a static PWA. All data is in IndexedDB via Dexie. All writes go through one repository module that also writes `audit_log`. Crypto is Web Crypto only. The CAQH parser is pure functions over pdf.js text items, driven by one field-map config.

**Tech Stack:** Vite 6, React 19, TypeScript (strict), Dexie 4, pdfjs-dist, pdf-lib (test fixtures + Phase 5), vite-plugin-pwa, Vitest + @testing-library/react + fake-indexeddb, Playwright (Chrome only).

**Spec:** `/mnt/project-files/design/2026-12-18-caqh-enrollment-hub-design.md` (wins over) `/mnt/project-files/caqh_multi_provider_enrollment_hub_master_build_plan.md` — read Phase 1 + Global Rules only.

## Global Constraints

- No runtime network calls except same-origin app assets. CSP: `default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'`.
- No CDN fonts/scripts, no analytics, no error reporting. pdf.js worker bundled locally.
- The full SSN never appears in audit logs, CSV/TSV, unencrypted files, `console.*`, or on screen without Reveal. Mask format is `***-**-1234`.
- PBKDF2-SHA-256, 250,000 iterations, 16-byte salt. AES-GCM with 12-byte IV.
- Dates are stored as `YYYY-MM-DD`. Work history uses `YYYY-MM` or `"Present"`.
- Preserve the normalized model: `providers`, `locations`, `assignments` (+ `enrollments`, `payers`). Seed exactly 14 payers.
- Chrome on macOS is the only supported browser.
- Tests use synthetic data only.

## Review Focus

1. **A scanned or non-CAQH PDF is dropped.** Expect a clear per-file error ("No readable CAQH text found") and no provider created. Test in Task 8.
2. **The same provider's PDF appears twice in one drop batch.** Expect one provider, with the second file offered as a diff, never a duplicate. Test in Task 9.
3. **SSN is typed or pasted with dashes or spaces, or has the wrong length.** Normalize to 9 digits and reject anything else with an inline error. Test in Task 5.
4. **Restore with the wrong passphrase, or a corrupt file.** Expect an error and existing data untouched (the restore is one Dexie transaction). Test in Task 10.
5. **Clipboard write is rejected.** The Copy button falls back to selecting the text and shows "Press ⌘C". Test in Task 13.

---

### Task 1: Scaffold, CSP, PWA, CI

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/version.ts`, `.github/workflows/ci.yml`, `README.md`
- Test: `tests/build/no-external-urls.test.ts`, `tests/build/csp.test.ts`

**Interfaces:**
- Produces: `APP_VERSION: string` from `src/version.ts` (injected from package.json). `npm test` runs Vitest, `npm run e2e` runs Playwright, and `npm run build` writes to `dist/`.

- [ ] **Step 1:** Write `csp.test.ts`. It reads `index.html` and asserts the `<meta http-equiv="Content-Security-Policy">` content equals the Global Constraints string exactly.
- [ ] **Step 2:** Write `no-external-urls.test.ts`. It runs after `npm run build`, scans every `dist/**/*.{js,css,html}`, and asserts there is no `https?://` other than the allowlist `['http://www.w3.org/', 'https://github.com/mozilla/pdf.js']` (namespace/license strings). Document any additions in the test.
- [ ] **Step 3:** Run `npm test`. Expect FAIL (no files).
- [ ] **Step 4:** Scaffold Vite React-TS. Add vite-plugin-pwa with `registerType: 'prompt'` and precache of all assets. Copy the pdf.js worker into the bundle via `?url` import. Add the CSP meta.
- [ ] **Step 5:** Run `npm run build && npm test`. Expect PASS.
- [ ] **Step 6:** CI workflow on push: `npm ci && npm run build && npm test && npm run e2e`. The README covers hosting on Cloudflare Pages from a private repo (build `npm run build`, output `dist`). The owner connects the host himself.
- [ ] **Step 7:** Commit `chore: scaffold app with CSP and PWA`.

### Task 2: Types and IndexedDB schema

**Files:**
- Create: `src/model/types.ts`, `src/db/db.ts`
- Test: `tests/db/schema.test.ts`

**Interfaces:**
- Produces:
  - Types `Provider`, `Location`, `Assignment`, `Enrollment`, `Payer`, `AuditEntry`, `DocItem`, `WorkHistoryItem`, `CaqhPracticeLocation`, `YesNo = 'Yes'|'No'|''`, `EnrollmentStatus = 'Draft'|'Submitted'|'In Review'|'Approved'|'Denied'`, `EnrollmentAction = 'Initial'|'Add Location'|'Update'|'Reassignment'|'Recredential'|'Termination'`.
  - `db: HubDB` (Dexie) with tables `providers` (`provider_id`, index `individual_npi`, `caqh_id`), `locations` (`location_id`), `assignments` (`[provider_id+location_id]`), `enrollments` (`[provider_id+location_id+payer_id]`, index `payer_id`), `payers` (`payer_id`), `audit_log` (`log_id`, index `timestamp`), `meta` (`key`).
  - `DOC_TYPES` (the 16 seed names). `GROUP_DOC_TYPES = ['W-9','IRS CP-575/147C','EFT / Voided Check','5%+ Ownership Disclosure']`. These group-level documents live on `Location.documents`, and the rest live on `Provider.documents`.

- [ ] **Step 1:** Test `opens with all stores`. It asserts `db.tables.map(t=>t.name).sort()` equals the 7 names above.
- [ ] **Step 2:** Test `compound keys`. Put an assignment, then `db.assignments.get(['p1','l1'])` returns it. The same check applies to enrollments.
- [ ] **Step 3:** Run, expect FAIL.
- [ ] **Step 4:** Implement the types with every field from build plan §Phase 1 plus design §6.1 and §11. `ssn_masked` is replaced by `ssn_encrypted: {iv:string,ct:string}|null` and `ssn_last4: string`. Each field that the parser can fill has a sibling map `Provider.field_confidence: Record<string,'parsed'|'uncertain'|'missing'|'confirmed'>`.
- [ ] **Step 5:** Run, expect PASS. Commit `feat: data model and IndexedDB schema`.

### Task 3: Payers seed and custom payers

**Files:**
- Create: `src/db/payers.ts`
- Test: `tests/db/payers.test.ts`

**Interfaces:**
- Consumes: `db`, `Payer`.
- Produces: `SEED_PAYERS: Payer[]` and `seedPayers(): Promise<void>` (idempotent). `addCustomPayer(name: string, category: string, preset: Payer['preset']): Promise<Payer>`.

- [ ] **Step 1:** Test `seeds 14 in build-plan order`. Names and categories are verbatim from build plan §5. The presets are Aetna, BCBS, Cigna, UHC, Multiplan, BSW, Tricare=`commercial`, TMHP, Superior, Molina, Amerigroup (Wellpoint)=`tx_medicaid`, Medicare, Wellmed=`medicare`, and Triwest Healthcare Alliance=`none`.
- [ ] **Step 2:** Test `seed twice → still 14`. Test `custom payer has is_custom true and persists`.
- [ ] **Step 3:** Run (FAIL), implement, run (PASS). Commit `feat: seed 14 payers`.

### Task 4: Repository with audit logging

**Files:**
- Create: `src/db/repo.ts`, `src/model/ssn.ts`
- Test: `tests/db/repo.test.ts`

**Interfaces:**
- Consumes: `db`, types.
- Produces:
  - `upsert<T>(table: EntityTable, entity: T, source: 'ui'|'import'|'sample'|'restore'): Promise<void>`, `remove(table, id, source): Promise<void>`, `logAction(entry: Omit<AuditEntry,'log_id'|'timestamp'>)`.
  - `EntityTable = 'providers'|'locations'|'assignments'|'enrollments'|'payers'`.
  - `maskSsn(last4: string): string` → `***-**-${last4}` (in `ssn.ts`).
- The UI and import must not write to `db` directly.

- [ ] **Step 1:** Test `create logs CREATE with snapshot_before null`.
- [ ] **Step 2:** Test `update logs only changed fields`. The `changes` array contains `{field, before, after}` for changed fields only.
- [ ] **Step 3:** Test `SSN never logged`. Updating `ssn_encrypted` writes the change as `{field:'ssn', before:'***-**-1111', after:'***-**-2222'}`. `JSON.stringify(entry)` matches no `/\d{3}-?\d{2}-?\d{4}/` and contains no ciphertext.
- [ ] **Step 4:** Run (FAIL), implement (each upsert is a Dexie transaction over the table plus `audit_log`), run (PASS). Commit `feat: repository with audit log`.

### Task 5: Keyring, passcode and SSN encryption

**Files:**
- Create: `src/crypto/kdf.ts`, `src/crypto/keyring.ts`, `src/crypto/ssn-crypto.ts`
- Modify: `src/model/ssn.ts`
- Test: `tests/crypto/keyring.test.ts`, `tests/model/ssn.test.ts`

**Interfaces:**
- Produces:
  - `deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey>` (PBKDF2 250000, AES-GCM 256).
  - `isPasscodeSet(): Promise<boolean>`, `setupPasscode(p: string): Promise<void>`, `unlock(p: string): Promise<boolean>`, `lock(): void`, `changePasscode(old: string, next: string): Promise<boolean>`, `getDataKey(): CryptoKey` (throws `LockedError` when locked).
  - `encryptSsn(ssn9: string): Promise<{iv,ct}>`, `decryptSsn(e): Promise<string>`.
  - `normalizeSsn(input: string): string | null` (9 digits or null).
- The wrapped data key is stored in `meta` under `keyring` as `{salt, iv, wrapped}`, all base64.

- [ ] **Step 1:** Tests:
  - `normalizeSsn('123-45-6789')==='123456789'` and `normalizeSsn(' 123 45 6789 ')==='123456789'`.
  - `normalizeSsn('12345678')===null` and `normalizeSsn('12345678a')===null`.
  - `normalizeSsn('000-00-0000')===null`, because area 000, 666 and 9xx are invalid.
- [ ] **Step 2:** Tests:
  - `setup → unlock right passcode true, wrong false`.
  - `encrypt/decrypt round trip`.
  - `changePasscode keeps old ciphertext decryptable`.
  - `getDataKey throws when locked`.
  - The PBKDF2 iteration count constant equals 250000.
- [ ] **Step 3:** Run (FAIL), implement, run (PASS). Commit `feat: passcode keyring and SSN encryption`.

### Task 6: Synthetic sample data

**Files:**
- Create: `src/sample/sample-data.ts`, `src/validation/npi.ts`
- Test: `tests/sample/sample.test.ts`

**Interfaces:**
- Consumes: `upsert`, `encryptSsn`.
- Produces: `loadSampleData(): Promise<void>` and `isValidNpi(npi: string): boolean` (CMS Luhn with `80840` prefix; Phase 3 reuses it).

- [ ] **Step 1:** Test `isValidNpi('1234567893')===true` and `isValidNpi('1234567890')===false`.
- [ ] **Step 2:** Test that after `loadSampleData` there are 3 providers and 2 locations (TX addresses, distinct group NPIs). Every NPI passes `isValidNpi`. Each provider has at least 1 assignment, and one provider has 2. There are at least 4 enrollments with mixed statuses. Names contain "SAMPLE". SSNs use the 900-series test range, stored encrypted.
- [ ] **Step 3:** Include one provider with an unexplained 7-month work gap and one with a license expiring within 30 days, so Phase 3 has cases.
- [ ] **Step 4:** Run (FAIL), implement, run (PASS). Commit `feat: synthetic sample data`.

### Task 7: Synthetic CAQH PDF fixture generator

**Files:**
- Create: `scripts/make-sample-caqh.ts`, `tests/fixtures/` (generated PDFs committed)
- Test: `tests/parser/fixture.test.ts`

**Interfaces:**
- Produces: `makeCaqhPdf(p: FixtureProvider, opts?: {omit?: string[]}): Promise<Uint8Array>` (pdf-lib). It draws section headers *Personal Information, Professional IDs, Practice Locations, Education & Training, Malpractice Insurance, Disclosures* with `Label: value` lines across 2 pages. Fixtures: `caqh_sample_a.pdf`, `caqh_sample_b.pdf`, `caqh_missing_fields.pdf`, `caqh_scanned.pdf` (image only, no text), `not_caqh.pdf`.

- [ ] **Step 1:** Test that each fixture loads in pdf.js. `caqh_scanned.pdf` yields 0 text items.
- [ ] **Step 2:** Implement, generate, run (PASS). Commit `test: synthetic CAQH PDF fixtures`.

### Task 8: CAQH parser

**Files:**
- Create: `src/parser/extract.ts`, `src/parser/caqh-field-map.ts`, `src/parser/parse-caqh.ts`
- Test: `tests/parser/parse-caqh.test.ts`

**Interfaces:**
- Consumes: pdfjs-dist, the Task 7 fixtures.
- Produces:
  - `extractLines(pdf: ArrayBuffer): Promise<TextLine[]>`, where each item is `{page, y, text}` and lines are grouped by y.
  - `parseCaqh(lines: TextLine[]): ParseResult`, where `ParseResult = {ok: true, provider: Partial<Provider>, confidence: Record<string,Confidence>, practiceLocations: CaqhPracticeLocation[]} | {ok: false, error: string}`.
  - `CAQH_FIELD_MAP: Array<{section, labels: string[], field: keyof Provider, pattern?: RegExp, normalize?: (s)=>string}>`. It is the only place labels live.

- [ ] **Step 1:** Tests:
  - `sample_a` parses NPI, CAQH ID, name, DOB (→ `YYYY-MM-DD`), license number/exp, DEA, and malpractice carrier/limits, all with confidence `parsed`.
  - SSN comes back as `ssn_last4` only, and the plain SSN is passed separately as `ssnPlain` for encryption by the caller.
  - `practiceLocations` has 2 entries.
- [ ] **Step 2:** Tests:
  - On `caqh_missing_fields` the omitted fields are `missing`.
  - A malformed NPI (9 digits) is `uncertain`.
- [ ] **Step 3:** Test that `caqh_scanned` and `not_caqh` return `{ok:false, error:'No readable CAQH text found'}`. "Not CAQH" means fewer than 3 of the 6 section headers were found.
- [ ] **Step 4:** Run (FAIL), implement, run (PASS). Commit `feat: CAQH parser`.

### Task 9: Import flow (match, diff, apply)

**Files:**
- Create: `src/import/import-batch.ts`
- Test: `tests/import/import-batch.test.ts`

**Interfaces:**
- Consumes: `parseCaqh`, `upsert`, `encryptSsn`, `db`.
- Produces:
  - `planImport(files: File[]): Promise<ImportPlanItem[]>`. Each item is `{fileName, kind: 'new'|'update'|'error', providerId?, diff?: FieldDiff[], error?}`, where `FieldDiff = {field, current, incoming, userEdited: boolean}`.
  - `applyImport(items: ImportPlanItem[], accepted: Record<string /*fileName*/, string[] /*fields*/>): Promise<void>`.

- [ ] **Step 1:** Test `new file → kind new; apply creates provider with confidences`.
- [ ] **Step 2:** Test re-import of the same NPI. It gives `kind update`. A field the user confirmed or edited has `userEdited:true` and is excluded unless it is in `accepted`. Applying accepted fields logs `PDF_IMPORT_OVERWRITE`.
- [ ] **Step 3:** Test with the same provider's PDF twice in one batch. The result is one `new` plus one `update` against the pending new record, and applying both leaves 1 provider.
- [ ] **Step 4:** Test an error file mixed with good files. The good files still import.
- [ ] **Step 5:** Run (FAIL), implement, run (PASS). Commit `feat: CAQH batch import with diffs`.

### Task 10: Basic encrypted backup and restore

**Files:**
- Create: `src/backup/backup.ts`
- Test: `tests/backup/backup.test.ts`

**Interfaces:**
- Consumes: `deriveKey`, `decryptSsn`, `encryptSsn`, `db`.
- Produces:
  - `exportBackup(passphrase: string): Promise<Blob>`, named `caqh-roster-backup-YYYY-MM-DD.enc.json` via `backupFileName(d: Date): string`.
  - `restoreBackup(file: Blob, passphrase: string): Promise<{ok:true, counts: Record<string,number>} | {ok:false, error:'wrong_passphrase'|'corrupt'|'unsupported_version'}>`.
- File format: `{version:1, encrypted:true, salt, iv, ciphertext}`. The plaintext is all tables except `meta`, with SSNs decrypted to `ssn_plain`. Restore is Replace All in one transaction and re-encrypts SSNs under the local data key.

- [ ] **Step 1:** Test `round trip into a fresh DB with a different passcode`. Export, wipe the DB, set up a new passcode, then restore. Counts match, and `decryptSsn` returns the original SSNs.
- [ ] **Step 2:** Test that the output file text does not contain any sample SSN.
- [ ] **Step 3:** Test that a wrong passphrase returns `wrong_passphrase` and the pre-existing rows are unchanged. A truncated file returns `corrupt` with rows unchanged.
- [ ] **Step 4:** Run (FAIL), implement, run (PASS). Commit `feat: encrypted backup and restore`.

### Task 11: First run, lock screen, auto-lock, storage

**Files:**
- Create: `src/app/FirstRun.tsx`, `src/app/LockScreen.tsx`, `src/app/useIdleLock.ts`, `src/app/storage.ts`, `src/app/UpdateToast.tsx`
- Modify: `src/App.tsx`
- Test: `tests/app/lock.test.tsx`

**Interfaces:**
- Consumes: the keyring, `seedPayers`.
- Produces: `IDLE_LOCK_MS = 15*60*1000`. `requestPersistence(): Promise<boolean>`, with the result stored in `meta.persisted`.
- First-run copy (exact): "If you forget this passcode, stored SSNs cannot be recovered. All other data stays available."

- [ ] **Step 1:** Test `first run shows passcode setup with exact warning copy`. Passcodes shorter than 8 characters are rejected.
- [ ] **Step 2:** Test with fake timers. After 15 minutes with no input the lock screen shows and `getDataKey` throws. Input at 14 minutes resets the timer.
- [ ] **Step 3:** Test that the update toast "New version available — Reload to update" appears when the SW `needRefresh` fires, and does not reload by itself.
- [ ] **Step 4:** The first run also shows the Chrome "Install app" tip and the FileVault tip (both dismissible) and calls `requestPersistence`. Settings shows `APP_VERSION` and the persistence status.
- [ ] **Step 5:** Run (FAIL), implement, run (PASS). Commit `feat: passcode lock and first run`.

### Task 12: Workspace shell — top bar and roster sidebar

**Files:**
- Create: `src/workspace/Workspace.tsx`, `src/workspace/TopBar.tsx`, `src/workspace/RosterSidebar.tsx`, `src/workspace/useLive.ts`, `src/ui/CopyButton.tsx`
- Test: `tests/workspace/sidebar.test.tsx`

**Interfaces:**
- Consumes: `db` (read via `useLiveQuery`), `loadSampleData`, `planImport`/`applyImport`, `exportBackup`/`restoreBackup`.
- Produces: `CopyButton({value: string, label: string})`. It shows "Copied!" for 1.5 s. A `missingCount(p: Provider): number` helper counts fields with confidence `missing`/`uncertain` plus blank required Phase 1 fields.
- Layout: a pinned top bar, then a three-column layout (sidebar 280px | center flex | right 420px). The top bar holds the location selector, Copy buttons for Group NPI, Tax ID/EIN and Billing Address, and the Import PDFs, Load Sample Data, Backup and Restore actions.

- [ ] **Step 1:** Test that the sidebar lists the sample providers with Name, NPI, License Exp and a missing badge. Searching "smith" filters by name or NPI substring, case-insensitively.
- [ ] **Step 2:** Test that changing the top-bar location updates the copy values to that location's group NPI and EIN.
- [ ] **Step 3:** Run (FAIL), implement, run (PASS). Commit `feat: workspace shell, top bar, roster`.

### Task 13: Provider quick-copy cards and assignments

**Files:**
- Create: `src/workspace/ProviderPanel.tsx`, `src/workspace/FieldCard.tsx`, `src/workspace/SsnField.tsx`, `src/workspace/WorkHistoryEditor.tsx`, `src/workspace/DocumentsChecklist.tsx`, `src/workspace/ImportReviewModal.tsx`
- Test: `tests/workspace/provider-panel.test.tsx`

**Interfaces:**
- Consumes: `upsert`, `decryptSsn`, `encryptSsn`, `normalizeSsn`, `CopyButton`, `planImport` output.
- Produces: `REVEAL_MS = 30000`.

- [ ] **Step 1:** Test that fields with confidence `missing`/`uncertain` render with class `needs-review` (light yellow) and a "Needs Review" badge. Editing or confirming a field sets it to `confirmed` and clears the badge.
- [ ] **Step 2:** Test that the SSN shows `***-**-` + last4. Reveal shows the full SSN and re-masks after 30 s or on provider change. Entering `12-345` shows the "Enter a 9-digit SSN" error and saves nothing.
- [ ] **Step 3:** Test that when `navigator.clipboard.writeText` rejects, the Copy button selects the text and shows "Press ⌘C".
- [ ] **Step 4:** Test that the location checkboxes create and delete assignments through `upsert`/`remove`. Primary location is a radio button among the checked ones.
- [ ] **Step 5:** Test that the import review modal lists diffs per file with checkboxes. User-edited fields are unchecked by default, and Apply calls `applyImport` with the checked fields.
- [ ] **Step 6:** Run (FAIL), implement, run (PASS). Commit `feat: provider cards, SSN reveal, assignments, import review`.

### Task 14: Payer and enrollment matrix

**Files:**
- Create: `src/workspace/EnrollmentMatrix.tsx`, `src/workspace/AddPayerDialog.tsx`
- Test: `tests/workspace/matrix.test.tsx`

**Interfaces:**
- Consumes: `db`, `upsert`, `addCustomPayer`.
- Produces: none. Phase 3 will add readiness pills to `EnrollmentMatrix` rows via a `renderStatusExtra?` prop slot.

- [ ] **Step 1:** Test that for the selected provider and location the matrix lists all payers. Checking one creates a `Draft` enrollment, and the status badge renders with the status text.
- [ ] **Step 2:** Test that editing status, action, dates and tracking ref persists. Unchecking a payer with a non-Draft status asks for confirmation before deleting.
- [ ] **Step 3:** Test that "+ Add Custom Payer" adds a row immediately.
- [ ] **Step 4:** Run (FAIL), implement, run (PASS). Commit `feat: payer enrollment matrix`.

### Task 15: End-to-end smoke (Chrome)

**Files:**
- Create: `e2e/phase1.spec.ts`, `playwright.config.ts` (chromium only)

- [ ] **Step 1:** The e2e test covers: set passcode, load sample data, drop `caqh_sample_a.pdf`, see a new provider with no Needs Review badges, assign it to both locations, enroll it in TMHP, export a backup, clear site data, set a new passcode, restore, and confirm the provider, assignments and enrollment are present and the SSN reveals correctly.
- [ ] **Step 2:** Assert that no request leaves the origin. Use `page.on('request')` and fail on any URL whose origin differs from the dev server.
- [ ] **Step 3:** Run `npm run e2e`. Expect PASS. Commit `test: phase 1 e2e smoke`.
