# Admin HQ: design

Approved by the owner on 2026-12-23 ("Okay proceed"), from mock-ups with made-up names.

**Why.** the owner and one teammate each run ProviderKeep in their own browser with their own providers. The owner wants one place to see both people's work, and his customers once he sells. It must run on the current free setup.

**Goals.** See who has what to do, what is late and what is expiring. Keep a customer list. No server, no subscription, no network calls.

**Not now.** License keys, payments, emailed receipts, shared or merged provider records, live updates.

## Approaches

1. **Its own page on the same site (picked).** Free. Staff and customers do not see it in the app. It can read the owner's own work, because it is the same browser and site.
2. A tab inside the app. Less to build, but every customer would see an owner's screen.
3. An online HQ. Live, but needs a server, sign-ins and a monthly bill, and would hold staff data online.

## How it works

- **Page:** `/hq/`, a second HTML entry with the same strict CSP. Database `providerkeep-hq`, with its own passcode, recovery code and backup. Clear All Data in the app does not touch it, and the other way round.
- **At rest:** team members and customers are encrypted with a key that the HQ passcode opens. The backup is those same encrypted rows, so it opens with the passcode or recovery code of the day it was made.
- **Add Team Member** makes an invite code: HQ's public key, a random member id and the name. It is not secret from the teammate, and cannot open anything.
- **Send Status to HQ** (Data menu in the app) asks for the invite code once, then saves a file locked to HQ (one-time ECDH P-256 key, HKDF-SHA-256, AES-256-GCM). The teammate emails it.
- **Open Status Files** reads one or more. Keeps the newest per person. Refuses files for another HQ, damaged files, and people not on the team.
- **Own work** is read live from the app's database in the same browser. No file.

**In the file:** provider and clinic names, payers, type of work, reason, days waiting, due dates, possible exclusion matches (a count, with the list's name), missing and expiring documents by name.
**Never in the file:** SSNs, birth dates, passwords, license, DEA, NPI and Tax ID numbers, PDFs, call notes. The file is built from a fixed list of fields. A credential's detail text holds its number, so it is left out.

**Dates keep counting.** Lateness, days waiting and "expires in" are worked out for the day HQ is looked at, not the day the file was made.

**Customers** are typed in: name, email, country, plan, status (Trying it, Active, Ended), paid, paid on, renews on, notes. "Renews in N days" shows by itself from 30 days before.

**Known limits.** The page's address is public like the app's: anyone can open it, and gets their own empty HQ. HQ sees the work as of each person's last file.
