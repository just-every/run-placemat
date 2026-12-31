# Changelog

## 0.1.8 — 2026-12-31

The list of openings now uses the same seating area as search and booking. If only the lounge has space and its seats require a choice, guests see those times when they select the lounge. Cancelling a dining room reservation makes the freed table available again.

## 0.1.7 — 2026-12-18

- The staff menu is grouped under Service (Floor & bookings, Waitlist, Pre-shift sheet), Guest relations (Group inquiries, Guests, Approvals & reminders) and Management (Reservation reports, Services & tables, Move in, Settings). On phones it folds into a Menu button that names the current section; choosing a section or pressing Escape closes it.
- Floor & bookings shows Service and View at above the plan. Room appears only when the venue has more than one room, and Section and Server only when the service has sections or servers. The selected service is shown in full and wraps on narrow screens. The Outage sheet link sits beside the heading, and the sync line gives its time in the venue time zone.
- A Floor plan / Table list switch replaces the table that repeated every table under the plan, beside a count of tables, ready and available. Each table on the plan shows its name, seats, status, timer and guest, with its section, and its room when there are several. Labels no longer overlap. Where the plan is narrower than 1040 pixels, such as on phones, tables flow in room, section and row order; saved positions are unchanged. The state legend under the plan is gone.
- Timers read in hours and minutes. When a time comes from the booking record rather than a recorded seating change it is labelled Booking age, and the plan shows such reserved tables as Reserved alone. The Table list gives each party its guest count and booked time range.
- The service timeline keeps Day, Service and search in view and moves booking source, status, room, server, timeline scale and next arrival window under More filters, which names any applied filters. Focus stays on the filter you used after applying.
- The guest booking policy shows the rules for the requested or selected service first and updates when a guest picks a time. Other services fold under Other services, with identical rules grouped. The access-feature hint appears only when features are listed, and the search form uses two columns on wider screens.

## 0.1.6 — 2026-12-12

Business can verify the active Placemat owner after setup and retire an individual agent access token. Pending approvals check the current Business before preparing a proposal. Venue backups retain token denials and exclude installer grants. Uses rer 0.2.245 so native owner Open in preview and demo follows Placemat to setup or staff operations.

Apply migrations 0066 and 0067 in order. Installer grant issuance remains disabled. See the backup guide before restoring agent access.

## 0.1.5 — 2026-12-04

- Uses rer 0.2.193. Company setup continues to open a branded venue with tables and bookable services.
- The coordinator continues to prepare plans for a person to approve. Explicitly disabled outbound mail is skipped during smoke checks.
- Migration `0065_owner_mail_proof.sql` adds installation-local owner-mail proof. A confirmed owner sign-in or a verified IdP installation claim records proof for the current owner. Upgraded and restored installations need fresh confirmation before an enabled mail check.

## 0.1.4 — 2026-12-04

- Uses rer 0.2.191. Company setup answers fill the venue name, rooms, tables and opening hours so the first booking page has available services.
- `rer smoke` checks owner-mail acceptance through the configured sender. Explicitly disabled mail is reported as skipped.
- Linked Auth sign-in uses the installation key and the forward migration for provider-key custody.
- The documented coordinator reads operations and prepares proposals for a person to approve. Local agent keys still require an explicit policy.
- Agent instructions cover adapting a company checkout, verifying it locally and rehearsing later releases on restored data.
- Migration `0063_agent_door_custody.sql` adds the pinned door's custody schema, including the replay horizon for previously completed calls.

## 0.1.3 — 2026-12-02

Signed-in surfaces carry the company name saved by setup.

- Staff page titles (finance, kitchen, costs, feedback, reviews, privacy, payment operations, pre-shift, shared device), the default venue name, the agent door and its docs page read the name and accent colour in `src/branding.json` instead of Placemat.
- First-run hook (`src/first-run.json` and `src/placemat/first-run.ts` via `@runeditrun/rer/modules/first-run` on rer 0.2.179): `rer setup --answers` with a `company` object creates the restaurant's rooms, tables and published services from its opening hours so `/book` opens immediately without overwriting owner edits, excluding `rer_first_run` from archives.

## 0.1.2 — 2026-12-02

Guest SMS permissions, return offers, saved guest segments, OpenTable and Resy move-in, POS check matching and pacing trials arrive, and a checkout that loses the race for the last table now gets a clear conflict instead of an error.

- Ask guests for SMS permission and let them withdraw it privately; issue single-use return offers; save guest segments with live membership.
- Move in from an OpenTable guest export or a Resy Guestbook CSV through the reviewed import door, with undo.
- Match recorded POS check splits to guest profiles, run reversible pacing trials, share trackable social booking links and forecast queue waits from recorded pace.
- When two guests race for the final table, the one who loses now gets a 409 conflict, not a server error, in checkout and experience ticket holds. Payment-link and fee commits answer the same way when their authority changes mid-request.
- Backups taken before this release restore across the new POS check tables.

## 0.1.1 — 2026-12-02

The staff console header fits a 390-pixel phone for a business name of any length.

- A longer business name now wraps in the header instead of pushing the page wider than the screen, so the phone booking form and every other staff page stay inside a 390 or 360 pixel screen.

## 0.1.0 — 2026-11-27

First release of Placemat, with a hosted demo and setup for a Business with or without a mail provider.

- Manage restaurant reservations, the host stand, waitlists and guest history.
- Deploy with a configured mail provider or set `MAIL_PROVIDER=none` and use `rer signin` for the owner.
- The hosted demo deploys from the published release tag.

This is the first tagged release. Apply all migrations on new installations and preserve any migration bytes already applied.
