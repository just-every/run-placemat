# Placemat move-in

## OpenTable Guest Export

In OpenTable for Restaurants, choose **Reporting → Guest Export → All guest
profiles → Download**. Save the emailed CSV and upload it through Placemat’s
**Move in** screen as the destination venue’s owner. Preview the guests and
diagnostics, then confirm and apply the reviewed import. Keep each file to 100
data rows and 64 KiB. Split larger files with the header in each part. The test
fixture, `fixtures/opentable-guest-export.csv`, uses invented data based on the
publicly described US export fields. [OpenTable’s export guide](https://support.opentable.com/s/article/Export-your-Guestbook?language=en_US)

The reader finds columns by name, in any order. It uses `First Name` and
`Last Name` (or `Guest Name`), `Email`, `Phone Number` or `Mobile Phone`,
`Guestbook Notes`, and `Guest Tags` or `Tags`. Keep the email or phone column
even when a guest’s contact is blank. If a row has different values in multiple
columns for the same kind of contact, choose one email or phone before applying.
`First Visit Date`, `Most Recent Visit` and supported visit counts become a
labeled guest note. Dates accept US month/day/year and ISO year-month-day.

The preview compares CSV rows with the guest profiles, notes and tags in the
plan. It lists each populated column left in the original CSV, such as phonetic
name, company, birthday, anniversary, guest requests, individual visit notes and
POS spend. Row warnings identify any dates or counts that could not be mapped.
Marketing status stays in the source and grants no contact permission. Guest
Export files can include reservation columns. Those values stay in the source
and create no bookings. Use the one-venue Guest Export for this workflow.
The private original CSV is retained by the import journal, subject to erasure.

A guest ID is used when present. Otherwise Placemat matches by name and available
contact details, or the full row for contactless guests. Identical profiles
consolidate with a warning. Conflicting details under one identity block the plan.
Guests who share an email or phone can stay separate for review. Uploading the
same file again resumes or reuses its existing job.

## OpenTable Guestbook and future reservations

Export both reports for the same restaurant. For a reservation group report,
filter to one restaurant before uploading. If the exported columns differ, use
the headers below. The import has been tested with invented exports.

The Guestbook requires a unique **Guest ID** and **Name**, or separate **First
Name** and **Last Name** columns. Email, Phone, Tags, Notes, Email Opt-In, Visit
Count and Restaurant are optional. Separate tags with semicolons.

```csv
Guest ID,First Name,Last Name,Email,Phone,Tags,Notes,Email Opt-In,Visit Count,Restaurant
g-1,Ada,Reed,ada@example.test,+1 415 555 0123,Regular;Window,"Window seat, if free",Yes,3,Cedar & Salt
```

The reservation report requires **Reservation ID**, **Guest ID**, **Date**,
**Time**, **Service**, **Table**, **Covers** and **Status**. Confirmation Number,
Shift, Table Number and Party Size are accepted column names. The Guest ID must
match the Guestbook. Separate joined tables with semicolons and map them to an
approved combination. Use Booked, Confirmed, Accepted or Reserved for active bookings.
The import accepts dates in YYYY-MM-DD or MM/DD/YYYY and
times in HH:MM or h:mm AM/PM. Add a UTC Offset column for a repeated local time
during the daylight saving change. Restaurant, Restaurant ID and Reservation
Notes are optional. Keep a header-only reservation file when there are no
bookings to import. Restaurant names and IDs check file scope when present. When
the reports omit them, confirm both exports came from the same restaurant.

```csv
Reservation ID,Guest ID,Date,Time,Service,Table,Covers,Status,Reservation Notes,Restaurant
r-1,g-1,2026-12-18,6:00 PM,Dinner,Window A,2,Confirmed,Anniversary,Cedar & Salt
```

Use up to 100 data rows and 64 KiB per file with a 100 KiB combined request
limit. The preview treats earlier and inactive reservations as outside its future
totals and lists those rows in the report. The row report also names populated
columns outside the supported format, such as detailed visits, experiences and
payment references. It omits those cell values. Use the original export to
reconcile those details separately. Map the remaining rows to open, published services and available tables.
Unique matching names are suggested automatically. Correct every row error
before approving.

Guest reconciliation uses the OpenTable guest ID and unambiguous exact email or normalized phone and name matches. Review the proposed link before approval. Known
native names and contacts are preserved, and tags and notes are added to the
profile. Shared or conflicting contacts require correction. The latest reviewed email opt-in status is historical information for review,
including unknown values. The visit count is a reported total.
Experience terms and payments use the venue’s separate workflows.

Both OpenTable endpoints use the same native owner and same-origin controls as
Tablein. Post `{guestbook,reservations,services,tables}` to
`/api/import/opentable/dry-run` and obtain the mapping keys and preview
fingerprint. The optional `services` and `tables` objects map the preview keys
to native IDs. Post the same request with `confirm` set to the fingerprint to
`/api/import/opentable/apply`. The approval writes guest and floor changes
together, with an operations audit entry. The guest CSV undo journal covers the separate guest-only imports. Use normal booking and guest management to correct OpenTable
records.

## Tablein-shaped CSV

The included Tablein kit is **documented-shape only**. It demonstrates a guest and
historical-visit CSV contract using invented `example.test` identities. It is not
verified against a real Tablein customer export. No provider API is called, no
credentials are requested, and no future reservations or consent are inferred.
`fixtures/tablein-guests.csv` is the complete working shape fixture.

The exact header is:

```csv
guest_id,name,email,phone,notes,visit_date,party_size,visit_status
```

Use UTF-8, comma-separated fields, double quotes around fields containing commas
or line breaks, and doubled double quotes within quoted fields. CRLF/LF and one
UTF-8 BOM are accepted. Header spelling/order is exact; extra columns are rejected.
There are at most 100 data rows and 64 KiB of CSV bytes per request. The JSON body
is separately capped at 100 KiB. Empty physical records are ignored.

`guest_id` (up to 100 characters) must remain stable across exports. `name` is
required and at most 200 characters. Email is at most 254 characters, phone 80,
and notes 4,000. Contact fields are trimmed, and email is lowercased. Phone accepts
digits, `+`, parentheses, whitespace, dots and hyphens. Guests without contact
information produce a warning because matching can use only their source ID.
Different guest IDs sharing a normalized email or phone remain separate, with a
warning for manager duplicate review under GUEST-004. Contacts held by another
native profile also warn; they never authorize an overwrite or automatic merge.
Existing source IDs still cannot overwrite records changed after import.

A row without all three visit fields imports a guest only if all three are empty.
Otherwise `visit_date` must be a real `YYYY-MM-DD` date, `party_size` an integer
from 1 to 100, and `visit_status` one of `booked`, `seated`, `completed`, `cancelled`
or `no-show`. Repeated guest IDs consolidate history, provided their name,
contacts and notes agree exactly after normalization. Identical visits are
consolidated with a warning; distinct visits are sorted. Historical data remains
in `Guest.history`; it never creates an active reservation or triggers reminders.

## HTTP contract

All endpoints require an authenticated owner person. The parent handler must
authenticate and owner-authorize before calling
`importResponse(request, env, actor)`. The importer independently rejects agents,
checks the owner role, resolves the real operator session and binds that session,
operator version, active owner role, revocation and expiry into the real D1 kit's
transaction authority predicates. Every POST also requires `Origin` to equal
`env.AUTH_ORIGIN` exactly. Pass runtime-adjusted bindings in local development.
Responses are private and use `Cache-Control: no-store`.

Errors are `{ "error": "message" }` with a non-2xx status. Successes are
`{ "result": ... }`:

- `POST /api/import/dry-run`, body `{csv}`: result
  `{fingerprint,counts,diagnostics,preview,canApply}`. `preview` is the consolidated
  Guest array, and diagnostics have `severity`, `code`, `message` and optional
  `location` (`artifact`, `row`). CSV/parser failures return a 400/413 error;
  row validation errors are returned as diagnostics with `canApply:false`.
  Dry-run performs only native and kit SELECTs and creates no job or native rows.
- `POST /api/import/apply`, body `{csv,confirm:fingerprint}`: reruns the same
  deterministic review and requires its exact fingerprint. Any error diagnostic
  prevents publication. Result is `{job}`. The kit creates/reuses the fingerprint
  operation, retains the exact CSV bytes, and applies real native writes and kit
  journal/provenance in atomic D1 batches. It never overwrites an existing guest.
  An exact retry may reuse its own unchanged imported guests. A different CSV
  conflicting with an existing guest is rejected.
- `GET /api/import/journal`: result `{jobs}` contains the latest 30 jobs belonging
  to the acting owner in this destination across the supported formats. Each job is read through
  the kit's authority and integrity boundary.
- `GET /api/import/journal/:jobId`: result `{job}`.
- `POST /api/import/undo`, body
  `{jobId,confirm:"UNDO",fingerprint:job.fingerprint}`: result `{job}`. Completed
  imports use strict undo. Partial imports use rollback. The kit checks exact
  native values and revision, so a guest edited after import blocks reversal
  with a 409 whose `error` names the edited guests, says nothing was undone and that the edit was kept.

A job contains `id`, `fingerprint`, `destination`, `namespace`, `mappingVersion`,
`principalId`, `state`, `checkpoint`, `total`, `fence`, `error`, and optionally
`erasedRecords`. Application is bounded to 10 source records per batch and three
batches per request; D1 may return earlier under its request budget. If state is
`queued` or `applying`, repeat the same apply body to resume. If state is `undoing`
or `rolling_back`, repeat the same undo body until `undone` or `rolled_back`.
An HTTP success alone does not mean a partial job is complete. A failed reversal
may already have durable reversal intent; forward application is then prohibited.

## Erasure and retained custody

The native owner command calls
`eraseImportedGuest(db, guestId, actor, extraSqlDescriptors?)`. It requires an
owner person and fences the current active owner/version in SQL. The parent
must enforce the native session at the HTTP boundary. The optional descriptors
are inert `{sql,params?}` values executed in the same kit transaction.

The helper atomically scrubs the target's retained source records, provenance,
reversal before-images and related matching records; withdraws affected whole
CSV originals; inserts permanent contact tombstones in `pm_erased`; replaces the
native row with an erased pseudonym at the same ID and incremented native version;
and removes its kit revision attachment. The adapter treats that pseudonym as a
logically absent import target, preserving references from historical bookings.
The result is `{erasedRecords,identityHashes}`. Repeating an erase of an already
anonymized row is safe; existing tombstones remain permanent.

`guestIdentityHashes(guest)` returns independent SHA-256 digests of
`"email:" + trim(email).toLowerCase()` and `"phone:" + phone.replace(/\D/g, "")`,
omitting empty contacts. A match on either tombstone prohibits reimport even if
the other contact changed. The kit's own erased target/source identities add
replay protection for records without contacts. Tombstones retain no cleartext
contact. Same-person identification across different IDs and entirely changed
contact details cannot be inferred from this shape.

Native publication checks permanent erasure tombstones inside its D1 transaction;
shared contacts stay separate until an explicitly reviewed manager merge. Strict undo never restores erased custody.
Erasure withdraws an affected original artifact in full, including bytes belonging
to other guests in that CSV; other non-erased structured guest records remain.
Raw CSV files outside this installation are outside its custody.

Base portability currently returns opaque prepared statements rather than the
kit's inert SQL descriptors. The parent integration fences Base retained backups
and transfer snapshots before and after the kit erasure, and returns success only
after the final checkpoint. This is a shared-module composition gap; this helper
cannot claim a single atomic transaction encompassing opaque portability writes.

## Pinned module and migration evidence

`src/modules/import-kit/src` and `src/modules/d1-transport/index.{mjs,d.mts}` are
copied without application replacements from Base commit
`c7cb0613120074c5ffca63f610533802afbda6bd`. `kit.ts` uses its Worker-safe D1 entry,
never its synchronous SQLite engine. The native adapter writes `pm_guests` and
`pm_import_guest_revisions` in the same real D1 transaction as the journal.
Numeric native versions map to the kit's opaque revisions through the attachment
table; guards compare every JSON field/array position as well as native version.
No fake database, mock adapter, provider fallback or retry engine is used.

The foundation had **no import-kit migrations**, although the pinned module
exports the schema. New migration `0021_import_kit.sql` materializes these
exports verbatim in the initializer's order:

1. `d1Schema` (including preserved-undo evolution, plan/original chunks, ownership
   history and atomic assertions).
2. `d1ErasureSchema`.
3. `d1StreamOriginSchema`.
4. `d1LegacyStreamReceiptUpgrade`.
5. `d1StagingSchema`.
6. `d1NativeStagingSchema`.
7. `d1CustodyStateSchema`.
8. `d1ReversalFenceSchema`.
9. `d1PreparationSchema`.
10. `d1PreparationStepsSchema`.
11. `d1RetirementSchema`.
12. `d1ErasureProgressSchema`.

The migration then adds the product-owned `pm_import_guest_revisions` table.
This closes the missing foundation schema and D1 transport-copy gaps without
rewriting any applied migration or modifying the pinned module. The migration
must run once through the normal numbered migration runner; preserved-undo ALTER
statements are deliberately not reapplied on every HTTP request.


## SevenRooms client and reservation reports

Export the full venue list from **Clients → Export**, including clients who
have opted out. In **Reporting → Search Reservations**, export the reservation
date ranges you need with all statuses and tags. Include the report's
confirmation number, guest contact or client ID, date, covers and status.
Include local arrival times and table assignments for live reservations. Select
CSV when available. For a spreadsheet download, save its report sheet as
UTF-8 CSV with the original headings and text values. [SevenRooms export guide](https://go.sevenrooms.com/rs/519-YNM-008/images/SevenRooms%20Help%20Guide%20-%20March%202020.pdf#page=10)

SevenRooms shows the download workflow and example report fields publicly.
The complete download schema and API reference require source account access.
Placemat's [synthetic export pair](../fixtures/sevenrooms) uses the report
headings visible in that guide plus modeled optional columns. The fixture
covers one venue and has no customer data. Header overrides let the agent use
original CSVs when report variants label their columns differently.
[SevenRooms API documentation](https://api-docs.sevenrooms.com/)

**Do not land the SevenRooms import until redacted client and reservation
downloads from two real venues reconcile in rehearsal.** Preserve the original headings, cell formats, status and
consent values when redacting. The 977-row rehearsal establishes the counts
for the synthetic fixture only.

### Review and apply

Configure the destination venue's IANA timezone and publish the destination
services and tables before importing live reservations. Download a private
Placemat backup before applying to an installation with existing data. Use
the destination's active native owner session and send the exact installation
origin. Placemat preparation keys have no move-in authority.

Post JSON to `/api/import/sevenrooms/dry-run` with `sourceVenue`, `clients` and
`reservations`. Pass the CSV file contents as strings. Use a stable source
venue name across runs. When a Venue column is present, each carried row must name the selected venue. When the column is absent, confirm the file came from that venue before previewing it.
Review the counts, the row-level exceptions and any planned live allocations.
Then post the same payload to `/api/import/sevenrooms/apply` with `confirm` set
to the review's fingerprint. Apply commits the reviewed subset in one
transaction. A changed plan needs a fresh review. Applying the same completed
plan again leaves the database unchanged.

The command below reads a file containing the authorized owner session's
Cookie header value. Keep the file private. It prints a receipt with counts,
source row numbers, source IDs, destination IDs, allocation times and reasons.
Run it again with `--confirm FINGERPRINT` after reviewing the same files and
mapping. Use `--mapping MAP.json` for the optional mappings.

```sh
node scripts/move-in-sevenrooms.mjs \
  --origin http://127.0.0.1:8787 --session-file /private/owner-session \
  --venue 'Orchard & Tide' --clients clients.csv --reservations reservations.csv
```

Each UTF-8 CSV can contain up to 2,500 rows and 256 KiB. For live reservations,
Placemat matches a shift to a published service covering the source arrival and
matches each assigned table by label. Provide an explicit destination ID when
labels differ or more than one candidate matches. Services use `YYYY-MM-DD ·
source shift` keys. The destination service supplies turn duration and cleanup
time. Ambiguous clock times need their original UTC offset. A date-only
terminal reservation can be carried with a date-only history entry.

```json
{
  "columns": {
    "clients": { "notes": "Private profile notes" },
    "reservations": { "status": "Status (4-tier)", "time": "Local Time" }
  },
  "services": { "2026-12-11 · Dinner": "destination-service-id" },
  "tables": { "Table 3": "destination-table-id" }
}
```

Available client mappings are `id`, `name` or `first` and `last`, `email`,
`phone`, `notes`, `tags`, `marketing`, `visits`, `vip`, `status` and `venue`.
Reservation mappings are `id`, `client`, `name` or `first` and `last`, `email`,
`phone`, `date`, `time`, `offset`, `timezone`, `service`, `bookedBy`, `tables`, `covers`,
`status`, `notes`, `tags` and `venue`. Placemat recognizes common report
heading variants. An explicit mapping selects the heading when several match.

### How records arrive

| Source | Placemat |
| --- | --- |
| Client ID and contacts | Stable import identity scoped to the source venue. Where ID is absent, the name and available contacts identify the client. A collision with a pre-existing profile is reported for owner review. |
| Client notes, tags, and VIP | Guest profile, with imported provenance. |
| Marketing opt-in or subscription text | Original export status on the guest profile, including opt-outs. No sending permission, email, text or confirmation is created. |
| Booked, confirmed or seated reservations | Live floor bookings using the mapped service and table, subject to the destination capacity and staffing rules. |
| Completed, cancelled and no-show reservations | Guest history with source reference, status, covers, local date, time and offset when supplied, table labels, tags and notes. These entries do not occupy current tables. |
| Duplicate rows or an archived, deleted or erased profile | The receipt identifies the row and why it did not create another record. Conflicting rows for one stable source ID require reconciliation. |
| Unsupported populated columns, including attachments and source confirmation URLs | Column and row in the field exception report. The importer does not retrieve those resources. |
| Standalone floor plans, waitlist and staff access | Outside the documented client and reservation reports. Source account credentials and booking-management links remain with SevenRooms. |

Reservation contacts and names must agree with their referenced source client
where both reports supply them. Without a client ID, a contact shared with an
omitted profile can leave the reservation unresolved. The receipt lists the row
for review. On replay the receipt shows the current table IDs and cover count,
and flags changes to the source assignment. Erasure or a changed outcome
requires a fresh preview.

A guest already in Placemat keeps current profile edits. A changed source row
under the same ID is reported for reconciliation. An identical re-upload
recognizes the existing rows. New valid rows can come in after a fresh review.
Placemat erasures fence both imported guest and reservation identities.

For an applied move-in that needs reversal, use the pre-import restore point
in a fresh installation per [Backup and restore](backup-and-restore.md).
