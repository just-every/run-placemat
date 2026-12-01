# Juniper Legal

Juniper Legal is a fictional 25-lawyer Toronto employment-law firm. The upgrade rehearsal starts at Placemat `v0.1.0`. Its intake coordinator uses Placemat to check the next consultation and find the right intake category. Clients can book a 30-minute introductory call. This example uses invented appointments and contacts.

## Apply the adaptation

Apply the overlay in a clean, editable Placemat checkout that includes this example. Keep it in a business commit so future release merges can compare source histories.

```sh
git apply --check examples/juniper-legal/consultations.patch
git apply examples/juniper-legal/consultations.patch
git add src/branding.json src/placemat/views.ts public
node scripts/edition-authoring/cli.mjs lock >/dev/null
node scripts/edition-authoring/cli.mjs check >/dev/null
git add sources.lock.json
```

The name uses `src/branding.json`. The indigo `#344477` also needs the frame and application CSS tokens. Appointment headings, instructions and confirmation copy are an overlay on the customer booking route and its public JS. The consultation selector and display are a source overlay on the shared booking-request UI. The values **Workplace dismissal**, **Workplace accommodation** and **Employer advice** use the existing `requests.occasion` field. This keeps old or empty values readable and keeps the field in search, CSV and backup without a schema change. The selector offers a fixed list in the UI. The existing API still accepts legacy free-text occasions.

## Set up the firm

1. Start `rer dev` in the edited checkout. Open the private owner sign-in on this computer and complete **Finish setup**.
2. In **Settings**, enter **Juniper Legal** under **Venue name** and **America/Toronto** under **Venue timezone**, then press **Save venue**.
3. Under **Services & tables**, create a two-seat table named **Intake line 1**. Create a weekday **Employment intake** service at least two days ahead, 9 AM to noon Toronto time, with a 30-minute turn. In **online booking rules**, set **Lead time (minutes)** to **1440**. Apply this 24-hour rule to each new dated intake service so staff can check the parties' names before the call. Prepare and approve publication.
4. Open **Guest booking page** in a separate browser profile. Pick an available time and **Workplace dismissal**, enter a fictional contact, acknowledge the intake terms and press **Confirm consultation**. The public policy shows the minimum notice before confirmation.
5. In **Floor & bookings**, set the timeline date and service, enter **Workplace dismissal** in the search, and apply the filters. The appointment shows **Consultation type** alongside the guest name. In **Settings → Business CSV exports**, download **bookings CSV** and check `requests_json.occasion`. In the all-records download, filter `kind=bookings` and check `data_json.requests.occasion`.

## Hand off and rehearse recovery

Assign the intake coordinator **Read-only staff**. They can review current bookings and categories in the timeline. Use the local sign-in picker in a different browser profile to rehearse that view as the invited coordinator, then check that owner downloads and writes are refused. A real invitation uses the installation's configured sign-in method. [People and access](../../docs/people-and-access.md)

Keep the applied source commit with the owner's private structured backup. Restore both into a fresh rehearsal copy, with its own owner. Compare the booking reference, consultation type and `bookingRules.online.leadMinutes` in the restored business CSV. Invite staff afresh in the destination. The newly restored account has its own native identity. [Backup and restore](../../docs/backup-and-restore.md)

For the release rehearsal, merge the candidate into a branch of the applied checkout. Make sure further copy edits preserve the intake prompt, then repeat creation, search, export and the staff role check. [Upgrade an adapted checkout](../../docs/upgrading-an-adaptation.md)

Run `node examples/juniper-legal/verify.mjs` after applying the overlay to rehearse the journey with workerd, D1 and Chromium. The test controls the mail boundary, including separate invitations in the source and restored installation. Install the checkout dependencies and run `pnpm exec playwright install chromium` before the first run.
