# ProviderKeep

A local-only, offline-capable web app for managing multi-provider CAQH credentialing data, clinic locations and payer enrollments. **All provider data stays in your browser (IndexedDB).** The hosted page serves code only.

- Supported browsers: **Chrome and Microsoft Edge, on Windows and macOS**. Install it from the address bar ("Install app" in Chrome, "App available" in Edge) after the first visit. CI runs the browser tests in both on Windows.
- **Start with the map: [docs/APP-MAP.md](docs/APP-MAP.md).** It lists every screen, code folder and database table, and where to change what.
- **Taking over or publishing the app: [docs/HANDOVER.md](docs/HANDOVER.md).**
- Spec: `docs/credentialing-hub-spec-v4.1.md` (current). Older plans and designs: `docs/history/`.
- **Roster Export**: one editable column layout per payer, one row per provider × location × payer enrollment. Export CSV or Copy for Sheets (TSV). Yellow cells = required but blank. Column getters, required columns and action codes live in `src/forms/roster/presets.ts`.
- **Readiness checks**: READY / WARN / BLOCKED pills per provider × location × payer (sidebar shows the worst). Click a pill for issues + fixes. Rules in `src/credentialing/readiness/` (hygiene, global, TMHP/MCO, Medicare, TriWest/Tricare, WellMed). Duplicate finder with a Merge / Resolve window. Exports with BLOCKED rows ask Fix First or Export Anyway (Flagged).
- **Admin HQ** (`/hq/`): a separate page for whoever leads a team. My Team shows each person's work from the locked status file they save with Data → Send Status to HQ. Customers is a typed-in list. It has its own database, passcode, recovery code and backup. Code: `src/hq/`, `src/team/`. Design: `docs/history/specs/2026-12-23-admin-hq-design.md`.

## Develop

```bash
npm ci
npm run dev      # local dev server (CSP is stripped in dev only)
npm run build    # production build to dist/
npm test         # unit tests (run after build; one test scans dist/ for external URLs)
npm run e2e      # Playwright, Chromium only, against the production build
                 # (set CHROME_PATH=/path/to/chrome to use an installed Chrome)
```

## Hosting (Cloudflare Pages)

Cloudflare Pages builds and publishes `main` on every push. Data still stays only in each user's browser.

- Build command: `npm run build`. Output directory: `dist`. Node version: `.node-version`.
- Preview builds for other branches are off.
- Browser data belongs to the web address. If the address ever changes, everyone must save a backup at the old address and restore it at the new one before the old address closes.

New versions show a "Reload to update" toast; the app never reloads mid-edit.

## Copyright

This is not open-source software. The code may not be copied, changed, shared, sold or reused without written permission from the owner. See [LICENSE](LICENSE).

Outside libraries keep their own licenses, listed in [THIRD-PARTY-NOTICES.txt](public/THIRD-PARTY-NOTICES.txt).
