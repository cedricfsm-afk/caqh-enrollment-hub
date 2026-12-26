# ProviderKeep: handover guide

For the developer who takes over this app. It covers running, changing, publishing and transferring it. For what is where in the code, see [the app map](APP-MAP.md).

## 1. What you are getting

- A web app that runs entirely in the user's browser. There is no server, no user accounts, no API keys and no monthly bill beyond hosting.
- Built with React, TypeScript and Vite. Data is stored with Dexie, in the browser's own database.
- Two pages: the app at `/`, and Admin HQ at `/hq/`.
- Nobody but each user can see that user's records. You can't look them up, and you can't reset a user's passcode.

## 2. Run it on your computer

You need [Node.js](https://nodejs.org), the version in `.node-version` (22), and Git.

```bash
npm ci           # install the exact library versions
npm run dev      # start the app, then open the address it prints
```

Set any username and passcode, then open **Settings** (the gear) and press **Load Synthetic Sample Data** to get made-up records. Admin HQ is at `/hq/` on the same address.

There are no secrets or settings files to ask for.

## 3. Make a change

1. Create a branch. Never work on `main`, because `main` is what users get.
2. Find the place in part 5 of [the app map](APP-MAP.md).
3. Change the code, and add or update a test beside it in `tests/`.
4. Check it:

   ```bash
   npm run build    # type check and build. Do this before the tests: one of them reads the build
   npm test         # unit tests, about a minute
   npx playwright install chromium   # once per computer
   npm run e2e      # clicks through the real app
   ```

5. Open a pull request. GitHub runs the same checks, and also runs them in Chrome and Edge on Windows.
6. Merge when everything is green.

If you add a tab, a database table or a code folder, add it to the map too. A test reminds you.

### Changes that need extra care

| Change | What to do |
|---|---|
| A new optional field on a record | Add it to `src/core/model/types.ts` with a `?`. Old records don't have it, so handle it being missing |
| A new table, or a new index on one | Add a new version at the end of the list in `src/core/db/db.ts`. Never edit an earlier version. Add the table to backups in `src/backup/backup.ts` |
| Anything in `src/core/crypto/` | Get it reviewed. A mistake can lock every user out of their data |
| The backup format | Files made by older versions must still open. The tests in `tests/backup/` check this |
| A new library | Check that its license allows commercial use, then add it to `public/THIRD-PARTY-NOTICES.txt` |
| The name or look | The name is written in several screens, so search for `ProviderKeep`. Icons are in `public/`, and the install name is in `vite.config.ts`. Leave the database names alone |

The full list of rules that must not be broken is in part 6 of [the app map](APP-MAP.md).

## 4. Publish it

Hosting is Cloudflare Pages. Merging to `main` builds and publishes by itself.

### Set it up in your own account

1. In the Cloudflare dashboard, open **Workers & Pages** and create a Pages project connected to your GitHub repository. Cloudflare's own steps are in its [Pages guide](https://developers.cloudflare.com/pages/get-started/guide/).
2. Use these settings:

   | Setting | Value |
   |---|---|
   | Production branch | `main` |
   | Build command | `npm run build` |
   | Output directory | `dist` |
   | Environment variables | none |

3. Add your own web address under **Custom domains**. Do this before you have users (see part 5).

Any host that serves plain files over HTTPS works too. Upload the `dist` folder. For a host that serves the app from a subfolder, set `BASE_PATH` when building, for example `BASE_PATH=/app/ npm run build`.

### After publishing

- Open apps show **Reload to update**. The app never reloads by itself, so nobody loses what they are typing.
- Check that both pages open, unlock, and show existing records.
- The version in Settings comes from `package.json`. Raise it when you publish something users should know about.

### If a release is bad

Revert the pull request on GitHub, and the previous code is published again. There are two limits:

- If the bad release raised the database version, older code may misread a browser that already upgraded. Fix the problem in a new release instead.
- Never go back to a version older than database version 6. That code can't read encrypted records.

## 5. The web address matters most

A browser ties saved records to the exact web address. At a different address, the app opens empty.

- **With your own domain,** the address stays the same when the owner or the host changes, and users notice nothing.
- **With a free `pages.dev` address,** Cloudflare does not let you [change the name](https://developers.cloudflare.com/pages/platform/known-issues), and we found no way to move it to another account. A new owner should plan for a new address.

To move users to a new address:

1. Publish the app at the new address. Keep the old one running.
2. Each user chooses **Data**, **Export Encrypted Backup** at the old address.
3. Each user sets up the app at the new address, then chooses **Data**, **Restore Backup**.
4. Each user picks the automatic backup folder again and installs the app again. Team members paste the Admin HQ invite code again.
5. Admin HQ has its own backup, so back it up and restore it separately.
6. Close the old address only after every user confirms that their records are there.

## 6. Regular upkeep

| How often | What | Where |
|---|---|---|
| Every few months | Open the links in Find a Form, fix the dead ones, and update the "checked" date | `src/forms/finder/catalog.ts` |
| When CAQH changes its PDF | Update the reader, using a made-up PDF with the new layout | `src/imports/caqh/parser/` |
| When a payer changes its roster | Update the columns | `src/forms/roster/presets.ts` |
| When document rules change | Update the checklists | `src/credentialing/checklists/` |
| Every few months | Run `npm outdated`, update libraries, run all the tests | `package.json` |

Questions users ask most:

- **Forgot the passcode:** they use their recovery code on the lock screen. Without both, the records can't be opened by anyone.
- **New computer:** they restore a backup file.
- **Records are gone:** check that they are using the same browser, the same browser profile and the same web address.

## 7. Taking over ownership

### Seller

- [ ] Sign a contract that transfers the copyright in the code and the ProviderKeep name. Have a lawyer write it.
- [ ] Tell the buyer that much of the code was written with AI help. In the US, [copyright protection depends on human authorship](https://copyright.gov/newsnet/2025/1060.html), so the contract should cover this.
- [ ] Hand over the code in one of two ways:
  - **With its history:** on GitHub, **Settings**, **Danger Zone**, **Transfer**. The buyer must [accept within one day](https://docs.github.com/en/enterprise-cloud@latest/repositories/creating-and-managing-repositories/transferring-a-repository). This shows the seller's username.
  - **Without its history:** make a clean copy, which leaves out the usernames in the change history:

    ```bash
    git archive --format=zip -o providerkeep.zip main
    ```

- [ ] Transfer the web address, if there is one.
- [ ] Hand over the user guide and the list of customers, if the contract includes them.
- [ ] Never include your own provider records, backup files, passcodes or recovery codes.

### Buyer

- [ ] Put the code in your own GitHub account, in a private repository.
- [ ] Follow parts 2 and 3, and confirm that every test passes.
- [ ] Set up hosting (part 4) and the web address (part 5).
- [ ] Update the owner in `LICENSE` and at the top of `public/THIRD-PARTY-NOTICES.txt` if the business name changes.
- [ ] Agree with the seller on when the old address closes.
- [ ] Get your own legal advice on privacy rules. The app keeps records on each user's computer, but users still handle sensitive data such as Social Security numbers.
