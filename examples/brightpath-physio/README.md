# Brightpath Physio

Brightpath is a fictional Leeds physiotherapy group with 30 practitioners across four clinics.

| Clinic | Appointment capacity per start |
| --- | ---: |
| Leeds City Centre | 8 |
| Headingley | 8 |
| Chapel Allerton | 7 |
| Roundhay | 7 |

Online appointments last 30 minutes. Patients choose a clinic and book at least 24 hours ahead so the reception team can plan its caseload. This example uses synthetic appointments and email addresses. Clinical notes, diagnoses, treatment records, payment and practitioner rotas are outside this walkthrough.

## Try it on a local checkout

From the repository root, stop any existing dev server and launch with the example profile:

```sh
rer dev --stop
PLACEMAT_BOOKING_PROFILE_FILE=examples/brightpath-physio/booking-profile.json rer dev
```

Use the pinned runtime fallback in [Run it locally](../../RUN-LOCALLY.md#recover-a-local-launch) when needed. If passing the profile to that launch, put the assignment before `npm exec`. Open the private owner link locally and complete **Finish setup** once. Use a fresh local installation for the example inventory.

1. In **Settings → Venue & access**, save **Brightpath Physio** and `Europe/London` in the venue form before creating a service.
2. In **Services & tables → Rooms**, use **Add room** to create one indoor room for each clinic. Then use **Add table** to add a one-seat resource for each bookable practitioner. Select the clinic as its **Area** and set a unique label such as **HD Practitioner 1**. For a quick manual walkthrough, add one resource per clinic. [The fixture](fixture.mjs) sets up all 30 through authenticated commands.
3. In **Create service**, enter a two-hour clinic session at least two days ahead, 30-minute turns and a cover limit of 120 for the full fixture. Expand **online booking rules**. Set minimum party, maximum party and the inquiry threshold to **1**, advance horizon to **30**, lead time to **1440**, and interval to **30**. Clear the same-day cutoff. Save the service, prepare publication, inspect the plan in **Approvals & reminders**, and approve it before sharing availability.
4. Open `/book` signed out, select the session date and a **Clinic**, and choose an available time. Use a fictional name and a test email such as `patient@example.test`. Confirm and check the clinic on the confirmation.
5. As owner, open **Floor & bookings → Service timeline**, select the session date and filter by **Clinic**. The booking row shows the requested location. In **Settings → Business CSV exports**, download the bookings CSV and inspect `requiredArea`. The same booking appears in the CSV with its selected clinic.

Use the venue form and per-service rules shown above. The separate **US restaurant setup** form requires a US contact number and USD. The example uses the public booking page, the staff timeline and the bookings CSV. Other Placemat surfaces, including sign-in, direct diner and inquiry routes, and pricing settings, retain their restaurant context.

## Run the example check

```sh
node --test tests/api/booking-profile.test.mjs
node tests/booking-profile-ui.mjs
```

The tests set up a fresh workerd/D1 installation, configure the fictional group through its owner commands, and exercise public checkout and staff reads. The browser check uses the pinned Playwright Chromium.
