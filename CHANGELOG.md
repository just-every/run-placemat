# Changelog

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
