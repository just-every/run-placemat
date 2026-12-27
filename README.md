# <img src="public/brand/mark.svg" alt="" width="44" height="44" align="top"> Placemat

Every table, filled. Placemat is restaurant reservations, the host stand, the waitlist and guest history for US restaurants: a 100% free, open source alternative to OpenTable, Resy and SevenRooms, MIT licensed, on your own computer or in your own Cloudflare account. [CONTRACT.md](CONTRACT.md) is the product it is being built towards; [ACCEPTANCE.md](ACCEPTANCE.md) says which journeys work today. This release has no payments, deposits, card holds or provider sends.

Not in Placemat: online ordering, gift cards or the POS itself. Placemat sells no gift cards, stored-value cards or vouchers and takes no online food orders. Gift cards, online ordering and check taking stay in the restaurant’s POS or its payment provider’s own products; connected loyalty stays there too. This release has no payment collection or booking balances. A staff-recorded “ordering” or “paid” stage is only a service observation, never an order or processor payment.

The owner guides are in [docs/](docs/site.json), starting with [Getting started](docs/getting-started.md); the run site publishes them at `/docs`.

The run site is at https://run-placemat.com. Its run page, https://run-placemat.com/run, gives the install and `rer dev` steps; to run it on your own computer, follow **Clone and run** below.

## Clone and run

You need Git and internet access on macOS, Linux or Windows with WSL2. RER selects this project's pinned Node **22.20.0** and pnpm **10.12.4**; you do not need to change your global Node version.

From the root of the checkout you want to edit, install the runner once and launch the current branch:

```sh
npx -y @runeditrun/rer cli install
export PATH="$HOME/.local/bin:$PATH"
rer dev
```

If Node is unavailable, install the runner with `curl -fsSL https://runeditrun.com/install.sh | sh`, then use the same PATH and launch commands. To download a fresh copy from outside a checkout, use `rer dev just-every/run-placemat` or the one-line `npx -y @runeditrun/rer dev just-every/run-placemat`. See [Recover a local launch](RUN-LOCALLY.md#recover-a-local-launch) for runtime downloads and Linux container process cleanup.

The first run installs dependencies, applies every D1 migration and creates a local review owner. Give it up to ten minutes. Open the printed `RER_OPEN` link on this computer, check the owner on **Finish setup**, tick its confirmation and click **Finish setup**. You arrive at `/app`. The runner can print the same private sign-in link twice. Keep both copies private. Local development sends no email. A fresh installation is empty.

If `rer` is not on your shell's PATH after installation, run `export PATH="$HOME/.local/bin:$PATH"`. Start again with `rer dev` in the `run-placemat` folder; it resumes a partial launch. The saved port is printed as `RER_READY`; use that address throughout, not a guessed port. Stop with `rer dev --stop` or Ctrl-C.

For a real owner’s first installation in this checkout, run `rer install` and `rer setup`, answer the owner-email prompt, then run `rer dev`. Setup preserves existing data on reruns. To check local roles, open `/signin` in the browser started by the private owner link and choose a manager, a read-only team member or the owner. Open `/book` in a private window for the customer view.

To open Placemat already filled for a restaurant, pass a `company` object (`name`, `timeZone`, `hours`, `tables`) in `rer setup --answers FILE --non-interactive` (see `src/first-run.json`).
On its first start Placemat creates those rooms, tables and published services so `/book` takes reservations immediately, without overwriting anything the owner sets.

## Adapt it for a business

Start with the [booking profile and inventory guide](docs/ADAPTING.md) for the customer page, categories, rules and CSVs. [Saltmarsh Outdoor Co.](examples/saltmarsh-outdoor/RUNBOOK.md) takes an online retailer from its old pickup ledger to a booked warehouse pickup in Maine. [Brightpath Physio](examples/brightpath-physio/README.md) uses the same settings for four clinics. For guest tags, recurring rules and release upgrades, see [Adapt Placemat](ADAPTING.md).

## Run Friday dinner

1. In **Settings**, save the venue name and an IANA timezone, for example `America/New_York`. The app displays and accepts venue time even when your computer uses another timezone. Set it before creating a service.
2. In **Services & tables**, add an indoor room such as **Dining room**. Add four two-seat tables, T1–T4, select that room as their **Area**, and set distinct floor positions such as 15%, 38%, 61% and 84% across, 40% down. Create a future **Friday dinner**, 6:00 PM–10:00 PM, 90-minute turns and eight covers. Click **Prepare publication**, follow **Approvals & reminders**, expand **Exact plan**, and **Approve plan**. A draft is private until approved.
3. Check **Guest booking page** (`/book`) in a private window for a two-person start at 6:00 PM. Allow for the service’s same-day cutoff and lead time. Guests can book there. To practice in **Floor & bookings**, choose Friday dinner and use **Add a staff reservation** for three parties of two at 6:00 PM. When a fourth pair arrives, use **Add a walk-in** to seat them. Verify four assignments and 8 / 8 covers.
4. Under **Waitlist → Add a waiting party**, queue another pair. When one reservation cancels, use **Update service → Next service step → cancelled → Record service step** on that booking. Confirm 6 / 8 covers and the freed table. The pair stays queued.
5. When the pair is present, use **Seat waiting party** on its row. Check the arrival, choose the table and press **Seat party**. Refresh and check the assignment, cancelled booking and 8 / 8 covers. The [floor guide](docs/floor-and-bookings.md#the-waitlist) covers seating roles, interrupted saves and a two-person handover.
6. Under **Approvals & reminders**, **Prepare reminder batch**, review its exact bookings and approve it. **Download reminders CSV** gives contacts and approved messages for your venue's own sender. Placemat records approval and export; it does not deliver email or SMS. Cancelled/no-show/erased guests are omitted. Each booking also has a **Calendar** download.
7. Under **Guests**, expand a guest to read visits and save notes. Managers can issue a dated complimentary return offer, optionally link a recovery case and record one redemption after the guest is seated or completes the return visit. Owners can explicitly erase personal details there. Staff cannot erase guests.

Publication fixes the service's hours, cover limit and turn duration. Plan the cover limit for all turns in the service. A separate service has its own count and shares the room. Draft edits invalidate old publication proposals. Only approved combinations can join multiple tables.

## Move in and undo

To move your guestbook from OpenTable, download **Reporting → Guest Export → All guest profiles** and upload the CSV in **Move in**. Placemat previews names, contacts, tags, notes and visit summaries before you approve the import. [Moving in guide](docs/moving-in.md)

In **Move in**, choose [`fixtures/tablein-guests.csv`](fixtures/tablein-guests.csv), click **Preview import**, inspect guests, diagnostics and counts, then **Apply reviewed import**. No guest is written by the preview. The journal records the exact source and checkpoint; a partial job can be resumed by applying the same reviewed CSV. **Review undo** opens the exact job; type `UNDO` and submit. A guest edited after import blocks strict undo and the staff edit survives.

This is a **Tablein-shaped guest and historical-visit kit**, using invented data. It has not been tested against a real Tablein export. It never creates active future reservations or assumes marketing consent. See [MOVE-IN.md](docs/MOVE-IN.md) for its documented columns, limits and HTTP commands.

## People and agents

The owner can invite people under **Settings → People & invitations**. **Owner** controls move-in, erasure, backups and agent keys; **admin** is the floor manager; **member** can read venue operations. Every private server handler checks its session and role. Guests can only read published availability and create their own booking.

An owner creates a preparation key under **Settings → Agent preparation keys**, copies it once into private agent storage, and can revoke it there. A bearer key can read `/api/state` and POST `/api/commands` with `proposal.prepare`. It cannot approve, change the floor directly, erase, import or back up. Plans are `service.publish`, `table.assign` and `reminders`. A native owner/admin approves from the UI; changed plans or clashes require another proposal. [AGENTS-API.md](docs/AGENTS-API.md) documents the requests.

## Backup, restore and erasure

**Settings → Backup & restore** downloads a Base portability JSON archive. On an empty product installation, choose it, type `RESTORE` and submit. Restores check integrity, schema, relationships, emptiness and erasure fences. If restoring an older backup elsewhere, also choose a trusted later backup in the optional journal field. Auth identities, agent secrets, rate-limit state, local settings and mail outboxes are excluded. Set up a fresh owner separately.

For a native transfer of local domain data, stop the server first:

```sh
rer dev --stop
rer export --output exports/venue.rer
# In a fresh checkout with no product data:
rer import --input /absolute/path/venue.rer --yes
rer setup --owner-email you@example.com
rer dev
```

Both interfaces use the same product policy. Keep archives private and outside public/server folders. Erasure anonymizes a guest's live history, notes and import custody, withdraws affected original CSVs, and records contact hashes that block reimport. Known older backups are refused. When restoring an offline backup elsewhere, supply a trusted later archive via `rer import --journal /path/to/later.rer`; an isolated old backup cannot know later erasures. Erasure cannot delete files already downloaded outside the installation. Do not use `rer reset` as an erasure or migration workflow: it removes local owner/data/settings after confirmation.

Keep the adapted source revision as well as a data backup. See the [upgrade rehearsal](docs/backup-and-restore.md#rehearse-an-adapted-seed-upgrade) for what to save and how to test a candidate upgrade.

## Deploy to your Cloudflare account

No domain purchase is needed for the Worker app. `rer deploy` uses Base's owner-account deploy kit, creates its declared D1, applies numbered migrations and checks the deployed health and assets. It does not run tests. Deployment needs your Cloudflare account and scoped API token.

1. Stop local dev. Choose an outbound mail provider and verified sender through setup, or add `MAIL_PROVIDER=none` to your private deployment environment. Keep the declared project, Worker and D1 identities. Commit source changes before a real deployment.
2. Create a private mode-0600 `.env.deploy` using an editor, with `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `OWNER_EMAIL`, `SESSION_SECRET`, `SETUP_TOKEN` and, if you enabled mail, the provider credentials. Session and setup secrets must be separate strong random values of at least 32 characters. The Cloudflare token must be scoped to your intended account with Worker and D1 deployment permissions. Never commit this file or put values into CLI arguments.
3. Run:

```sh
rer deploy --dry-run --env-file .env.deploy
rer deploy --env-file .env.deploy
rer signin --env-file .env.deploy
```

The dry run builds and validates without provider calls. The real deploy prints its Worker URL. Open the one-time owner link printed by `rer signin`, complete **Finish setup**, and use `/app`. Keep the link private. Ordinary sign-in uses your configured email provider; confirm its sending-domain setup first. Provider setup is described in [OPERATIONS.md](OPERATIONS.md) and the installed `node_modules/@runeditrun/rer/modules/deploy-kit` documentation. A local passing check does not claim real provider delivery.

## Development checks

Run these from the checkout root with the Node and pnpm versions in `package.json`. An ordinary shell can still have different versions after `rer dev`. In that case prefix the commands that use Node or pnpm with `npm exec --yes --package=node@22.20.0 --package=pnpm@10.12.4 --`. For browser journeys, run `pnpm exec playwright install chromium --only-shell` to install the revision required by the checkout.

```sh
rer dev --stop
SEED_VERIFY_SHARD=source pnpm run verify:app
pnpm test:api
rer verify
```

Each `tests/api/*.test.mjs` file covers one area, such as `bookings`, `checkout`, `experiences`, `fees`, `refunds`, `staff-access`, `data-custody` or `integrations`. After a change, run only the file for the area you changed, for example `node --test tests/api/checkout.test.mjs`. One file takes minutes. `pnpm test:api` runs every area, and CI runs all of them on each push.

The API tests use real workerd/D1 and fake outbound provider and network calls. They cover bookings and floor service, sign-in and access boundaries, imports and restores, and payment and mail behavior. GitHub **Verify** runs source, API, run-site and built-runtime shards in parallel on branch pushes. Installer journeys also run nightly and on release tags. The source shard enforces the 200-test cap across both tiers. No tests run during build or deploy.

To run the bakery journey, use `node --test tests/api/adaptation.test.mjs`.

The checkout's RER pin is the `@runeditrun/rer` version in [package.json](package.json). The foundation revision and shared modules are documented in [SOURCES.md](docs/SOURCES.md).
