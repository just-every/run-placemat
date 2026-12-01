# Kettle & Crumb

Kettle & Crumb is a fictional independent bakery in Auckland's Morningside neighbourhood. It supplies sourdough and morning pastries to 40 cafés on scheduled delivery routes. Its wholesale team uses Placemat to book 30-minute tastings for café buyers and label their guest records for follow-up. The bakery schedules tastings Tuesday through Friday and asks for 48 hours' notice so it can set aside samples. Its existing order and delivery systems still handle wholesale orders.

## Apply the brand

From the root of a fresh local checkout on a business branch:

```sh
git apply --check examples/kettle-and-crumb/branding.patch
git apply examples/kettle-and-crumb/branding.patch
rer dev
```

Open the private owner link and finish setup. Open `/book` signed out to see **Kettle & Crumb**, the brick accent `#713421` and **Book a wholesale tasting**. The overlay uses the existing source branding and theme settings. It also edits the two guest booking templates because their headings and persistent instructions are source copy. [Regenerate the edition lock](../../ADAPTING.md#carry-the-adaptation-forward) and commit the applied files to keep the brand across updates.

## Configure the tasting calendar

1. In **Settings**, set **Venue name** to `Kettle & Crumb` and **Venue timezone** to `Pacific/Auckland`, then **Save venue** before creating services. Use the basic venue form. The full restaurant onboarding form expects US contact details and USD. This example uses free tasting appointments.
2. In **Services & tables → Rooms**, choose **Add room** and save an indoor room named **Tasting room**. Add two two-seat tables called **Tasting bench 1** and **Tasting bench 2** in that area, at 25% and 65% across and 40% down.
3. Under **Recurring shifts & seasons**, create a breakfast template named **Wholesale bakery tasting**. Pick a future season covering at least two weeks, select Tue–Fri, set **Starts** to 09:00, **Ends** to 11:00, **Turn duration** to 30, **Cover limit** to 8 and **Online lead time** to 2880 minutes.
4. **Preview generated services** for up to 31 days. Check that the exact plan shows 2880 minutes of online lead time, then approve it in **Approvals & reminders**. Open `/book` signed out. If the batch includes a tasting less than 48 hours away, that tasting has no online slot. Book one more than 48 hours away under the invented name **Morgan Reed, Fernline Café**, using `morgan@fernline.example.test`.

## Classify and carry the guest record forward

1. As a manager or owner, find the tasting guest under **Guests**. Expand the profile, add **Wholesale café** to **Tags**, and click **Save profile**. The existing guest tag field is the category. The example adds no database column.
2. Enter `Wholesale café` in **Filter by guest tag**. The café buyer appears, with the category on the expanded record. Try a partial tag, then clear the filter to see all guests again.
3. As owner, open **Business CSV exports** in **Settings**. Download **guests CSV**, **schedules CSV** and **services CSV**. Confirm the guest ID and `profile_json.tags` in the first CSV, `onlineLeadMinutes` in the second and the actual instance rule in `bookingRules_json.online.leadMinutes` in the third.
4. Download a structured backup. Rehearse an upgrade using the [backup guide](../../docs/backup-and-restore.md#rehearse-an-adapted-seed-upgrade). Check that the business branch still renders the tasting page, the restored buyer is found by tag, and the next schedule batch retains the 48-hour rule. The restore includes the venue and workflow, while Git carries the branding overlay.

[`scenario.json`](scenario.json) holds the example values used by the API journey. The generic seed supplies guest tag filtering and per-template lead time. No bakery values are applied by default.
