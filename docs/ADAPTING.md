# Adapt Placemat for your business

Start from an editable checkout and launch it using [Clone and run](../README.md#clone-and-run). Finish first-run owner setup, then test one availability search, booking and staff read before changing the app. [Brightpath Physio](../examples/brightpath-physio/README.md) is a worked example with its own profile, inventory and rules.

## Choose the smallest extension

| Change | Entry point | Verify |
| --- | --- | --- |
| Public booking brand and vocabulary | Set `PLACEMAT_BOOKING_PROFILE_FILE` to a public JSON file before starting Vite through `rer dev` | Open `/book` and complete checkout signed out |
| Booking category that constrains allocation, such as a branch | In **Services & tables**, add a room and select it as the **Area** on physical resources. Public search and booking accept `area`. | Select the category on `/book`, filter the staff timeline, then check `requiredArea` in the bookings CSV |
| New service rules | Use **online booking rules** when creating a service, or **US restaurant setup** to save defaults for new services | Search and attempt to book both sides of the rule before publishing broadly |

### Booking profile

Copy [booking-profile.json](../examples/brightpath-physio/booking-profile.json) into your example or edition. It carries public configuration only. Set `name`, `primaryColor` (a six-digit hex colour), `heading`, `intro`, `areaLabel`, `bookingNoun` (singular) and `locale` (for example `en-GB`). Set the optional `arrivalInstructions` to a short plain-text message (up to 240 characters) for customers to read after confirmation, including when they reopen the confirmed checkout in the same tab. The three switches are:

- `requiresArea` prompts for a location on the search form and requires it for public availability, new holds and bookings. API clients pass `area` to both `/api/public/search` and `/api/public/services` to get available starts.
- `singleGuest` renders a one-person booking form. Set the online service rules to enforce a party size of one on the server.
- `showDiningOptions` displays the existing dining experience, requests, pre-orders, optional phone intake, reviews and diner links in the public booking flow.

Pass the file path on each start or local build that should use the profile. Stop the current dev instance before switching profiles. An unset path uses the standard Placemat experience. Vite validates and embeds the public values as a Worker binding. The public booking page and staff shell consume the profile. The separate run site, owner setup and direct restaurant feature pages have their own presentation.

`src/branding.json` still supplies Base setup and sign-in branding. Its accent is a fallback, while `public/rer-theme.css` and `public/placemat.css` also declare theme colours. For a full edition rebrand, read [ONBOARDING.md](../ONBOARDING.md) and review those surfaces independently.

### Booking categories and workflow

For a category that must control availability, start with physical inventory. Set its **Area** to the option the customer should choose. The public search filters resources by the exact string, and the checkout applies the same constraint before saving. Physical bookings keep the requested area in `Booking.requiredArea`. Keep that key in the bookings CSV and use the [structured backup](backup-and-restore.md) to restore bookings, policies and their linked inventory into an empty installation. Supply the booking profile separately when launching a restored installation. The [guest-history CSV](MOVE-IN.md#tablein-shaped-csv) has no booking area column. Use the separate [OpenTable future reservations workflow](MOVE-IN.md#opentable-guestbook-and-future-reservations) when importing active reservations with mapped service and table IDs. Counter and pool inventory have their own assignment semantics.

Use the venue name/timezone form for an installation outside the US and enter rule values explicitly on each service or in your fixture. Service creation accepts `bookingRules.online`; a service inherits saved venue rules when the command supplies none. Published services keep the approved rules. [The example fixture](../examples/brightpath-physio/fixture.mjs) shows the command payloads and the person-approved publication sequence. `leadMinutes` counts elapsed minutes, while `horizonDays` counts local calendar days.

For a new field with different semantics, trace the write and read paths together before changing the schema:

- `src/placemat/http.ts` routes public availability, hold and checkout requests. `reservation-search.ts`, `booking-holds.ts` and `commands.ts` apply the constraints.
- `src/placemat/model.ts` and `store.ts` define and persist bookings. Check existing rows, [archive policy](../src/placemat/archive-policy.mjs), and the guest erasure path when extending persisted records.
- `public/placemat-search.js` owns the public form. `timeline.ts` and `public/placemat-timeline.js` own staff filtering and display. `business-export.ts` owns the stable owner CSV schema.

Run the tests for the paths you touch and the [development checks](../README.md#development-checks). If you change the product contract, follow [AGENTS.md](../AGENTS.md#changed-contract-rows) to regenerate the acceptance and claims views and check the source lock.

### Bring a different incumbent export

Export one location and decide which rows represent people, past visits and open commitments. For guest and historical data, map a copy to the [eight-column guest-history format](MOVE-IN.md#tablein-shaped-csv). Use a stable source customer ID with a prefix for your source system. Keep one customer’s history in one batch. Map only outcomes you understand and reconcile open commitments separately. Keep the incumbent export privately for fields outside the mapping. The import journal retains the converted file.

[Saltmarsh’s runbook and converter](../examples/saltmarsh-outdoor/RUNBOOK.md#move-in) show the source file, field decisions, expected preview counts, exact retry and undo. For a different export, copy the converter into your own example and change its header and outcome map. Verify the counts before making the first new booking.
