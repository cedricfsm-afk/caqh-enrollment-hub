# Username and Recovery Code Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Nobody is locked out for good by a forgotten passcode, and the app greets its user by name.

**Architecture:** `src/crypto/recovery-code.ts` makes and cleans codes; `keyring.ts` owns both wrappings of the data key; `backup.ts` adds an optional second lock; screens live in `src/app`.

**Tech Stack:** React, Dexie `meta` rows, Web Crypto. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-23-username-recovery-code-design.md`

## Global Constraints

- No network calls, no Dexie version bump, synthetic data only. The plain code and passcode are never stored.

## Review Focus

- Code typed in lower case, without dashes, or with O/0 and I/L/1 mixed up: accepted (Task 1).
- Wrong code: nothing changes, still locked (Task 1).
- Backup file from before this change: still opens (Task 2).
- New code or passcode: automatic backup is due at once (Task 1, `keyringId`).
- No code was ever made: the forgot screen says so and offers start over (Task 3).

### Task 1: Keyring
- [ ] Tests in `tests/crypto/recovery.test.ts`, then `newRecoveryCode()`, `normalizeCode(s)`, `setRecoveryCode(code)`, `recoveryInfo()`, `recoveryCode()`, `resetWithCode(code, next): Promise<boolean>`, `checkPasscode(p)`; `keyringId` covers both.

### Task 2: Backups
- [ ] Tests in `tests/backup/recovery.test.ts`; `encryptPayload` adds `recovery`, `readBackup` tries the passphrase, then the code.

### Task 3: Screens
- [ ] Tests in `tests/app/account.test.tsx`; `username.ts`, `RecoveryCode.tsx`, `FinishSetup.tsx`, `ForgotPasscode.tsx`, changes to `FirstRun`, `LockScreen`, `App`, `Settings`, `TopBar`, `TodayView`, `BackupDialog`.

### Task 4: Real browser
- [ ] `e2e/account.spec.ts` plus a shared `e2e/setup.ts` used by every spec; full build, unit and e2e run; screenshots; spec and README; pull request.
