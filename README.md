# <img src="public/brand/mark.svg" alt="" width="44" height="44" align="top"> Placemat

Every table, filled. Placemat is restaurant reservations, the host stand, the waitlist and guest history for US restaurants: a 100% free, open source alternative to OpenTable, Resy and SevenRooms, MIT licensed, on your own computer or in your own Cloudflare account. [CONTRACT.md](CONTRACT.md) is the product it is being built towards; [ACCEPTANCE.md](ACCEPTANCE.md) says which journeys work today. This release has no payments, deposits, card holds or provider sends.

Not in Placemat: online ordering, gift cards or the POS itself. Placemat sells no gift cards, stored-value cards or vouchers and takes no online food orders. Gift cards, online ordering and check taking stay in the restaurant’s POS or its payment provider’s own products; connected loyalty stays there too. This release has no payment collection or booking balances. A staff-recorded “ordering” or “paid” stage is only a service observation, never an order or processor payment.

The owner guides are in [docs/](docs/site.json), starting with [Getting started](docs/getting-started.md); the run site publishes them at `/docs`.

The run site is at https://run-placemat.com. Its run page, https://run-placemat.com/run, gives the install and `rer dev` steps; to run it on your own computer, follow **Clone and run** below.

## Clone and run

You need Git and internet access on macOS, Linux or Windows with WSL2. RER selects this project's pinned Node **22.20.0** and pnpm **10.12.4**; you do not need to change your global Node version.

Install rer, the Run Edit Run command, then start Placemat. These are the same two lines as https://run-placemat.com/run:

```sh
curl -fsSL https://runeditrun.com/install.sh | sh
rer dev just-every/run-placemat
```

The installer adds rer for you alone, with its own Node if you have no Node 22 or later; if it prints an `export PATH=…` line, run that line before the second. Already have Node 22 or later? `npx -y @runeditrun/rer dev just-every/run-placemat` does both steps in one line.

To start it again later, run `cd run-placemat && rer dev`.

If you already cloned Placemat to edit it, run `rer dev` from the checkout root to start the branch you are working on. See [Recover a local launch](RUN-LOCALLY.md#recover-a-local-launch) if a runtime download fails.

The first run installs dependencies, applies every D1 migration and creates a local review owner. Give it up to ten minutes. Open the printed `RER_OPEN` link on this computer, check the owner on **Finish setup**, tick its confirmation and click **Finish setup**. You arrive at `/app`. The runner can print the same private sign-in link twice. Keep both copies private. Local development sends no email. A standard installation starts empty.

If `rer` is not on your shell's PATH after installation, run `export PATH="$HOME/.local/bin:$PATH"`. Start again with `rer dev` in the `run-placemat` folder; it resumes a partial launch. The saved port is printed as `RER_READY`; use that address throughout, not a guessed port. Stop with `rer dev --stop` or Ctrl-C.

For an installation belonging to a real person, run `npx -y @runeditrun/rer setup just-every/run-placemat` in place of the one line and answer its owner-email prompt, then `cd run-placemat && rer dev`. Setup preserves existing data on reruns. `rer dev --as admin` and `rer dev --as member` provide local manager and read-only personas; `rer dev --as signed-out` opens the guest view. Return to the owner with `rer dev --as owner`.

## Adapt it for a business

Give `rer setup --answers FILE --non-interactive` a private JSON file inside the checkout with `OWNER_EMAIL` and a `company` object. Placemat uses the trading name, timezone, public contact details, description, weekly hours and dining option names. For example, `hours.fri` can be `["12:00-14:30", "17:00-22:00"]`. Only include details you want guests to see.

The claimed installation opens the guest booking page. Guests can send a reservation request and save its private conversation link. Staff see the requests in **Group inquiries** and the regular hours in **Services & tables**. Add the actual tables and approve a dated service to open instant reservations. Managers can edit the public description, hours and dining options in **Settings**. Setup leaves saved venue operations intact.

Use the [adaptation guide](docs/ADAPTING.md) to find the booking profile, inventory categories and booking rules, and trace changes through checkout, staff search and export. [Brightpath Physio](examples/brightpath-physio/README.md) is a runnable example for a fictional four-clinic group in Leeds.

To change the seed for your own business, follow [Adapt Placemat](ADAPTING.md). The guide covers branding, guest categories, recurring rules and preserving your adaptation through a restore or upgrade.

## Run Friday dinner

1. In **Settings**, save the venue name and an IANA timezone, for example `America/New_York`. The app displays and accepts venue time even when your computer uses another timezone. Set it before creating a service.
2. In **Services & tables**, add an indoor room such as **Dining room**. Add four two-seat tables, T1–T4, select that room as their **Area**, and set distinct floor positions such as 15%, 38%, 61% and 84% across, 40% down. Create a future **Friday dinner**, 6:00 PM–10:00 PM, 90-minute turns and eight covers. Click **Prepare publication**, follow **Approvals & reminders**, expand **Exact plan**, and **Approve plan**. A draft is private until approved.
3. Open **Guest booking page** (`/book`) in a private browser window. Book three parties of two at 6:00 PM with distinct guest emails. Each success displays its booking reference. The page lists only available 15-minute starts that fit a complete turn. Staff click **Refresh** to see new bookings.
4. In **Floor & bookings**, expand **Add a walk-in** and seat a fourth party of two at 6:00 PM. Leave Tables empty for automatic assignment. The floor shows booked and seated tables at the selected time. Table combinations are automatic when one table cannot fit a party; table clashes and the service's cumulative cover limit cannot be overridden.
5. In **Waitlist**, add the next party. In the bookings list change one booked party to **no-show**. Seat the waiting party at 6:00 PM. The no-show stays in guest history and its freed capacity is available. Staff can mark a booked guest seated, then completed; cancelled and no-show bookings remain in history.
6. Under **Approvals & reminders**, **Prepare reminder batch**, review its exact bookings and approve it. **Download reminders CSV** gives contacts and approved messages for your venue's own sender. Placemat records approval and export; it does not deliver email or SMS. Cancelled/no-show/erased guests are omitted. Each booking also has a **Calendar** download.
7. Under **Guests**, expand a guest to read visits and save notes. Managers can issue a dated complimentary return offer, optionally link a recovery case and record one redemption after the guest is seated or completes the return visit. Owners can explicitly erase personal details there. Staff cannot erase guests.

Publication fixes the service's hours, cover limit and turn duration. To offer another sitting, create another service. Draft edits invalidate old publication proposals. Tables with booking history are kept unchanged; add a new table when the physical layout changes.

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

```sh
rer dev --stop
SEED_VERIFY_SHARD=source pnpm run verify:app
pnpm test:api
rer verify
```

Each `tests/api/*.test.mjs` file covers one area, such as `bookings`, `checkout`, `experiences`, `fees`, `refunds`, `staff-access`, `data-custody` or `integrations`. After a change, run only the file for the area you changed, for example `node --test tests/api/checkout.test.mjs`. One file takes minutes. `pnpm test:api` runs every area, and CI runs all of them on each push.

The API tests use real workerd/D1 and fake outbound provider and network calls. They cover bookings and floor service, sign-in and access boundaries, imports and restores, and payment and mail behavior. GitHub **Verify** runs source, API, run-site and built-runtime shards in parallel on branch pushes. Installer journeys also run nightly and on release tags. The source shard enforces the 200-test cap across both tiers. No tests run during build or deploy.
For source checks, run `SEED_VERIFY_SHARD=source pnpm verify:app`.

To run the bakery journey, use `node --test tests/api/adaptation.test.mjs`.

The checkout's RER pin is the `@runeditrun/rer` version in [package.json](package.json). The foundation revision and shared modules are documented in [SOURCES.md](docs/SOURCES.md).
