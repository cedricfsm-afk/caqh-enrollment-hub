# Automatic encrypted backups: short design

Status: approved by the owner on 2026-12-23, for automatic backups only (rosters, PDFs and reports still go to Downloads).

## Why

Backups depend on remembering to click Export. The owner wants them to happen by themselves, to be covered against all three: a dead or stolen Mac, Chrome wiping its data, and a bad edit.

## Goals

- A locked backup saves itself about every 12 hours of use, with no clicks once set up.
- Each user chooses where backups go: a folder on their computer or a cloud folder (the owner, 2026-12-23). They can change it any time.
- Old copies are kept, so there is a version from before a mistake.
- When a backup can't be saved, the app says so. It never fails silently.

## Not goals

- No server, cloud account, sign-in or network call. The app only writes to a folder; a sync program the user already has may copy it.
- No backup while the app is closed or locked. The passcode is never saved to make that possible.
- No change to the backup file format, Restore, or the manual Export.

## Approaches

| Way | Trade-off |
|---|---|
| **Save into a folder picked once (the owner's pick, 2026-12-23)** | Can clear old copies, and can be a synced folder. Works best with the installed app, where Chrome keeps the folder permission. |
| Drop files in Downloads | No setup, but files pile up, Chrome may ask to allow them, and they usually stay on one Mac. |
| Upload to a cloud account | Ruled out: breaks the local-only, no-network rule. |

## What the user sees

Data menu, under Backup, a new item **Automatic Backups**:

```
Automatic Backups                          [On]
Folder       Hub Backups          [Change folder]
Last saved   12-23-2026, 9:14 AM
Next due     12-23-2026, 9:14 PM

On this computer: any folder. Lost if the computer is lost.
In the cloud: a folder in iCloud Drive, Google Drive,
OneDrive or Dropbox. Survives a lost computer.

Backups open with the app passcode you had that day.

                      [Back Up Now]  [Close]
```

Before a folder is picked it shows only the two choices explained and one **Choose folder** button; the same folder window reaches both. Picking one saves the first backup right away.

If a backup fails, the existing amber banner says why and offers the fix: **Allow folder**, **Choose folder** or **Try again**.

## Rules

1. **When.** 12 hours after the last good automatic backup. Checked at unlock, every minute while unlocked, and when the Mac wakes. If one came due while closed or locked, it runs at the next unlock.
2. **Skip if nothing changed.** Compare a fingerprint of the data with the last saved one. The edit counter is not enough: templates and renewal statuses do not count as edits.
3. **Passcode.** Uses the app passcode held in memory. Changing the passcode saves a fresh backup at once; older files still need the old passcode.
4. **Safe write.** Read the file back and unlock it before calling it saved. Clear old copies only after that.
5. **Old copies.** Keep the newest 14, plus the newest from each of the last 8 weeks. Delete only files this browser wrote and has on its list, never anything else in the folder.
6. **Names.** `providerkeep-auto-backup-YYYY-MM-DD-HHMM.enc.json`, to match the new app name the owner chose.
7. **Reminder.** A good automatic backup resets the 7-day / 15-edit reminder. With automatic backups off, the reminder works as it does today.
8. **Permission.** If Chrome wants to ask again, ask on the Unlock click. If refused, show the banner.
9. **One at a time.** Two open tabs must not both save.
10. **This browser only.** Folder, list and settings stay out of backups. Clear All Data forgets them and leaves the files alone.

## Limits

- A cloud folder needs that service's own app on the computer. The hub never signs in to a cloud account; that app does the upload.
- A synced folder puts the locked file on that sync service. It is only as strong as the passcode.
- A new Mac needs the file and its passcode. A forgotten passcode can't be recovered.
- Replace All from an old backup also removes good work done since. For one bad edit, use Undo in the Audit Log.
- Up to about 12 hours of work can be lost. Back Up Now closes that gap.
- Chrome blocks some folders, such as the top level of Documents or Downloads; a folder inside them is fine. Chrome's current source code allows iCloud Drive and the Mac's shared cloud folder location (`Library/CloudStorage`), used by Google Drive and others. Not yet tried on a real Mac.
- If the browser data is wiped, the list of old copies is lost too, so files from before then are never cleared automatically.

## Size (measured with fake data)

0.7 MB for 25 providers, 2.7 MB for 100, 14 MB for 100 plus 1,000 provider edits. About 22 copies are kept.

## Testing

Synthetic data only. Unit tests for timing, skipping, clearing, failures and passcode change. An end-to-end test that saves to a real browser folder and restores the file. No network calls.

## Left to the builder

File layout, wording of small messages, and how the fingerprint is made. No database version change is expected: settings fit in the existing `meta` table. The code must not assume a Mac, because a Windows version may follow.
