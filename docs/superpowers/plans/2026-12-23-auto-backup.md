# Automatic Backups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Save a verified, encrypted backup into a folder the user picks, every 12 hours of use.

**Architecture:** `backup.ts` is split so a payload can be fingerprinted before it is encrypted. `auto.ts` owns state, timing, writing and clearing. A hook runs it while unlocked; a dialog and the existing banner show it.

**Tech Stack:** React, Dexie, File System Access API, Web Crypto, Web Locks. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-23-auto-backup-design.md`

## Global Constraints

- No network calls. No Dexie version bump. Synthetic test data only.
- Due after 12 hours. Keep the newest 14 files plus the newest of each of the last 8 calendar weeks.
- File name: `providerkeep-auto-backup-YYYY-MM-DD-HHMM.enc.json`. Never overwrite a file; add `-2`, `-3`.
- State lives in `meta` under `auto_backup` and is not in `BACKED_UP_META`. The passcode is never stored.

## Review Focus

- Clock set back, so the last save is in the future: treat as due (Task 1).
- The latest file was deleted from the folder: save again even if the data is unchanged (Task 1).
- Another person's file has the same name in a shared folder: keep it, use a new name (Task 1).
- The app locks part way through: nothing is marked saved, no error shown (Task 1).
- Same folder picked again: keep the list of old copies; a different folder starts a new list (Task 1).

### Task 1: Engine

**Files:** Modify `src/backup/backup.ts`, `src/crypto/keyring.ts`. Create `src/backup/auto.ts`. Test `tests/backup/auto.test.ts`.

**Interfaces, produces:**
- `buildPayload(): Promise<Payload>`, `encryptPayload(p, passphrase): Promise<Blob>`, `fingerprint(p): Promise<string>` (SHA-256, leaves out `exported_at` and `app_version`); `exportBackup` keeps its signature.
- `keyringId(): Promise<string>`: the stored salt, which changes when the passcode changes.
- `loadAuto()`, `chooseFolder(dir)`, `setAutoOn(on)`, `nextDue(state)`, `toKeep(files)`, `runAuto({ force?, ask? }): Promise<AutoResult>`
- `AutoResult = 'saved' | 'unchanged' | 'not_due' | 'off' | 'locked' | 'busy' | 'failed'`; `state.error: 'permission' | 'missing' | 'write' | null`.

- [ ] Write failing tests: saves on first run and the file restores; not due before 12 h; unchanged is skipped; template-only change is saved; passcode change is due at once; clearing keeps 14 + 8 weeks and leaves other files; a file that fails the read-back is removed and old copies stay; each error kind; the Review Focus cases.
- [ ] Run `npx vitest run tests/backup/auto.test.ts`, expect failures; implement; expect pass; commit.

### Task 2: Runner, dialog, banner

**Files:** Create `src/backup/useAutoBackup.ts`, `src/workspace/AutoBackupDialog.tsx`. Modify `TopBar.tsx`, `Workspace.tsx`, `BackupBanner.tsx`, `App.tsx`. Test `tests/backup/auto-ui.test.tsx`, `e2e/auto-backup.spec.ts`.

**Interfaces, consumes:** Task 1. Hook `useAutoBackup()` runs with `ask: true` at unlock, then every 60 s and on focus or wake.

- [ ] Write failing UI tests: no-folder view, first save on pick, On/Off, Back Up Now, each banner error with its button, closing the folder window changes nothing.
- [ ] Implement; expect pass.
- [ ] End-to-end with a real browser folder (origin private file system): pick, save, edit, Back Up Now, reload and unlock, restore the saved file. No outside requests.
- [ ] Update `docs/credentialing-hub-spec-v4.1.md` and `README.md`; full build, unit and e2e run; screenshots; commit; pull request.
