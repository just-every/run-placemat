# Adapt Placemat for a business

Start with a dedicated Git branch and a disposable local installation from that checkout. Work through the three changes in the [Kettle & Crumb example](examples/kettle-and-crumb/README.md) to see which values belong in source and which belong in the venue database.

## Brand and customer wording

For a customer booking page, first try the [booking profile](docs/ADAPTING.md#booking-profile). It supplies the name, colour, search wording and optional arrival instructions for both standalone and embedded checkout. See the [Saltmarsh runbook](examples/saltmarsh-outdoor/RUNBOOK.md) for a complete local handoff.

For edition-wide sign-in and setup changes, the setup adapter reads and writes the name and colour in `src/branding.json`. Apply source branding before first setup and keep it in the business branch. For markup beyond the profile fields, edit the standalone and embedded `/book` views in `src/placemat/views.ts`. The browser replaces the venue line with the saved venue name and timezone, so place lasting instructions in a separate paragraph. The booking page styles use the `--pm-*` tokens in `public/fonts/fonts.css`. The sign-in and setup surfaces use `public/rer-theme.css`. Check the resulting page in a signed-out window.

## Add a business category

Use **Guests → Tags** for staff-maintained categories that describe a customer across visits. Create the guest through the usual booking, waitlist or move-in flow, then save the tag from the expanded profile. **Filter by guest tag** takes the full tag, ignoring case and surrounding whitespace. It can be combined with the existing name, email or phone search. The filtered rows still open the same guest profiles.

For an agent, the existing `guest.profile` command replaces the tag array when supplied. Read the current tags before writing so you can retain the labels the business already uses. `GET /api/guests?tag=...` lists current matching profiles. The owner's `guests.csv` contains `profile_json.tags`. The structured backup restores the tags with their guest IDs and provenance. A merge keeps the selected profile's tags and records the other profile's tags in the merge journal. Erasure removes the tags from the erased profile and its retained merge snapshots. See [Guest history](docs/guests.md) and the [HTTP contract](docs/HTTP-CONTRACT.md#guest-002-profiles-and-normalized-search).

## Set a rule for recurring services

In **Services & tables → Recurring shifts & seasons**, create a template with **Online lead time (minutes, optional)**. Enter a number when the workflow needs more or less notice than the venue default, including `0` for no advance notice. Preview a range and inspect the lead time before approving publication. Every newly generated service, including a holiday exception, receives the template's lead time. Existing services retain their saved rules. Change a template before generating the next batch.

The template appears in the owner's `schedules.csv` under `onlineLeadMinutes`. The generated service has the applied policy in `services.csv` under `bookingRules_json.online.leadMinutes`. Both records travel in the structured archive.

## Carry the adaptation forward

Keep the business source commit and the structured archive together as separate backups. For an upgrade, merge the candidate into a separate branch and rehearse [restore and comparison](docs/backup-and-restore.md#rehearse-an-adapted-seed-upgrade) in an empty checkout. Save the same files that define the business, including any forward migrations. A category that uses guest tags and a schedule lead time both use existing JSON records and require no new SQL migration.

After staging adapted source files, regenerate the edition lock with `node scripts/edition-authoring/cli.mjs lock`. Run `node scripts/edition-authoring/cli.mjs check`, then include `sources.lock.json` in the business commit.
