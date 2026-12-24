# ProviderKeep

A local-only, offline-capable web app for managing multi-provider CAQH credentialing data, clinic locations and payer enrollments. **All provider data stays in your browser (IndexedDB).** The hosted page serves code only.

- Supported browsers: **Chrome and Microsoft Edge, on Windows and macOS**. Install it from the address bar ("Install app" in Chrome, "App available" in Edge) after the first visit. CI runs the browser tests in both on Windows.
- Spec: `docs/credentialing-hub-spec-v4.1.md` (current). `docs/caqh_enrollment_hub_plan.md` is the original phase plan. Design: `docs/superpowers/specs/`. Plans: `docs/superpowers/plans/`.
- **Screens**: Today (what needs you, monthly checks), Facility Info, Provider Info (home), Expirations, and Forms & Exports (PDF Forms, Payer Spreadsheets, Roster Export, Find a Form, Status Report). PDF Forms and Payer Spreadsheets can be filled for providers, or for a group or facility alone. The Import menu adds data; the Data menu has the Audit Log, backups (by hand, or saved automatically into a folder you pick) and sample data.
- **Roster Export**: one editable column layout per payer, one row per provider × location × payer enrollment. Export CSV or Copy for Sheets (TSV). Yellow cells = required but blank. Column getters, required columns and action codes live in `src/export/presets.ts`.
- **Readiness checks** (Phase 3): READY / WARN / BLOCKED pills per provider × location × payer (sidebar shows the worst). Click a pill for issues + fixes. Rules in `src/readiness/` (hygiene, global, TMHP/MCO, Medicare, TriWest/Tricare, WellMed). Duplicate finder with a Merge / Resolve window. Exports with BLOCKED rows ask Fix First or Export Anyway (Flagged).
- **Admin HQ** (`/hq/`): a separate page for whoever leads a team. My Team shows each person's work from the locked status file they save with Data → Send Status to HQ. Customers is a typed-in list. It has its own database, passcode, recovery code and backup. Code: `src/hq/`, `src/team/`. Design: `docs/superpowers/specs/2026-12-23-admin-hq-design.md`.

## Develop

```bash
npm ci
npm run dev      # local dev server (CSP is stripped in dev only)
npm run build    # production build to dist/
npm test         # unit tests (run after build; one test scans dist/ for external URLs)
npm run e2e      # Playwright, Chromium only, against the production build
                 # (set CHROME_PATH=/path/to/chrome to use an installed Chrome)
```

## Host (one-time)

Any static host works. Recommended: **Cloudflare Pages** connected to this private repo.

1. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → pick this repo.
2. Framework preset: none. Build command: `npm run build`. Output directory: `dist`.
3. Share the resulting `https://<name>.pages.dev` URL with your colleague. Each person's data is separate and never leaves their browser.

New versions show a "Reload to update" toast; the app never reloads mid-edit.

## Hosting (GitHub Pages)

`.github/workflows/deploy-pages.yml` builds with `BASE_PATH=/caqh-enrollment-hub/`, runs the unit tests and deploys `dist` on every push to `main`. One-time setup: repo Settings → Pages → Source: **GitHub Actions**. Live at https://cedricfsm-afk.github.io/caqh-enrollment-hub/. Data still stays only in each user's browser.

## Copyright

This is not open-source software. The code is public to view, but it may not be copied, changed, shared, sold or reused without written permission from the owner. See [LICENSE](LICENSE).

Outside libraries keep their own licenses, listed in [THIRD-PARTY-NOTICES.txt](public/THIRD-PARTY-NOTICES.txt).
