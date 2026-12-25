# Encrypt all saved provider details: design

the owner said yes on 2026-12-23. Before this, only SSNs and saved logins were encrypted in the browser.

**Goal.** Someone who copies the browser's files, or opens its storage while the app is locked, learns nothing about a provider. Existing records carry over by themselves. No new steps for the user.

## Approaches

1. **Encrypt each row just above IndexedDB, below Dexie (picked).** No screen, import, backup or undo code changes. Needs an AES that is not asynchronous, because waiting for Web Crypto inside an IndexedDB transaction commits it early: `@noble/ciphers` (MIT, no dependencies).
2. Encrypt in each place that reads or saves. Same result, but over a hundred places to get right, and every new one can forget.
3. One encrypted blob for the whole database. Simple, but every edit rewrites everything, and two tabs would overwrite each other.

## How it works

- `src/db/sealed.ts`: every row is stored as its ids and sort fields, a marker `e`, and AES-256-GCM ciphertext of the full row. The table name and id are bound in, so a row can't pass as another. The key is the data key that the passcode and recovery code already open.
- **Still readable on disk:** record ids (random), payer ids (`tmhp`), which ids belong together, payer order, Audit Log times, the number of records. Of the `meta` rows: the locked keys, username, storage answer, backup folder name and file names, HQ's public key and the status sealed for HQ (`PLAIN_META`).
- **Database version 6** drops the indexes on names, NPI, CAQH ID and form names, since an index keeps its values readable.
- **Existing records** (`src/db/seal-existing.ts`): encrypted right after the next unlock, in one transaction. Each row is opened again and compared first. If anything fails nothing changes, the records still open, and a notice offers Try again. It runs at every unlock and finds nothing to do, unless an old tab left a plain row.
- **Backups:** same format. Old files restore, new files open in the same way as before.
- **Passcode change and recovery code:** the data key stays the same, so no row is touched.
- **Start Over in another tab** locks this one, so an old key can't write into the new database.

## Admin HQ

HQ has its own passcode, so it can't read the app's records any more. Now HQ leaves its public key for the app, the app asks once ("Show your work in ProviderKeep HQ?"), and after a yes it keeps a status that only that HQ can open, the same content a teammate's file has. A new HQ has to be agreed to again, so nobody can set up an HQ on a locked app and get the list. It can be changed in Settings.

## Limits

- Chrome may keep old, unencrypted copies in its files for a while after the update, until it tidies them. In a test they were gone after Chrome was restarted twice.
- The app must not go back to a version before this one: older code can't read the rows. The way back is a backup file.
- Files the user saves (rosters, filled forms, reports) are not encrypted. Backups are.
