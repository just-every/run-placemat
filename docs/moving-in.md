The venue owner can bring a single restaurant’s OpenTable Guestbook and future reservations into Placemat. Open **Move in**, select both CSV files, and press **Preview OpenTable import**. Publish the dated services and add your tables first. The preview lets you map the source service on each local date and the source table labels to destinations on your floor.

Review the CSV row report for excluded reservations and populated columns that require separate reconciliation. Correct any errors in the files or mapping, then preview again. The reconciliation shows the source and matched counts for guests, future reservations, covers, tags, notes, and email opt-in status. Check the guest and reservation previews, then approve the plan to apply it in a single save. The approved reservations appear on the floor and in the service timeline. A retry of the same approval cannot create another copy.

See the [OpenTable CSV formats](MOVE-IN.md#opentable-guestbook-and-future-reservations) for supported columns and sample rows. OpenTable email opt-in values are retained as source status only.

## Tablein guest history

Expand **Tablein guest history** in **Move in** to preview, apply, and undo a Tablein guest CSV.

## From OpenTable

In OpenTable for Restaurants, go to **Reporting → Guest Export**, choose **All guest profiles** and click **Download**. Open the emailed link and save the CSV. Upload it in **Move in** using the steps below. Placemat brings over guest names, email addresses, phone numbers, notes, tags and available visit summaries. [OpenTable Guest Export instructions](https://support.opentable.com/s/article/Export-your-Guestbook?language=en_US)

Bring one venue’s guestbook at a time. For files over 100 data rows or 64 KiB, split the CSV into smaller files and keep the header in each. Use the [format reference](MOVE-IN.md) for supported fields and how duplicate guests are handled.

The preview compares source rows with planned guest profiles and lists populated columns that will stay in the original CSV. OpenTable marketing status stays in the CSV. Reservation and group reports require a separate migration.

## Tablein-shaped CSV

A CSV of guests and their past visits, with these columns:

```csv
guest_id,name,email,phone,notes,visit_date,party_size,visit_status
```

Each row is a guest, optionally with one past visit. Rows with the same `guest_id` are combined into one guest with all their visits. Placemat ships an example file, `fixtures/tablein-guests.csv`, with invented guests.

The test fixture uses invented data. Check the preview carefully before applying a customer export. Past visits appear in guest history. For future bookings, use the [OpenTable Guestbook and reservations workflow](MOVE-IN.md#opentable-guestbook-and-future-reservations). The [CSV format](MOVE-IN.md) lists the supported fields and limits.

## Preview

Expand **Tablein guest history** in **Move in**, choose the CSV file and press **Preview import**. Nothing is written yet. **Import preview** shows the counts, any problems found in particular rows, and the guests as they will be imported.

If the preview reports errors, fix the file and preview it again.

## Apply

When the preview is right, tick **I reviewed this plan and want to import these records.** and press **Apply reviewed import**. Placemat imports the plan you reviewed and protects existing guest records from overwrites. If the import pauses partway through, confirm and apply the same reviewed import again to resume.

## Undo

If undo pauses between batches, choose **Resume undo** in the import journal and confirm the same job again.

Expand **Import journal & undo** and press **Load import journal**. Each import is listed with its state. **View journal** shows its details; **Review undo** opens the undo for that import. Type `UNDO` and press **Undo import** to remove the records that import added.

Undo stops if a guest was edited or is linked to a booking, waitlist entry or privacy request. If undo pauses between batches, choose **Resume undo** in the journal.

## Move in from Resy

In the **Resy OS Dashboard**, open **Guests → Guestbook** with the **Manage guestbook** permission. On the guestbook report, choose **Download data** and select **CSV**. Use **All results** under **Advanced data options** to export every row that matches your filters. Export one restaurant at a time. [Resy’s Guestbook download instructions](https://helpdesk.resy.com/en_us/guestbook-download-faq-rkHePTch)

In Placemat, sign in as the owner and upload the CSV in **Move in**. Use **Preview import**, review the guests and any row warnings, then confirm and apply. If the import pauses, apply the same reviewed file again to resume. An exact re-upload reuses the import, and **Import journal & undo** lets you review or undo it.

Placemat brings in names, contact details, VIP status, visit totals, last-visit dates and first-time guest flags. It includes guest notes and tags when supplied. Visit summaries appear in guest notes. Preview identifies columns kept only in the retained source file, such as POS spend, and reports unrecognized visit or VIP values by row. Marketing permission in Placemat remains unrecorded. Individual reservations, waitlist entries and payments require separate handling.

Each UTF-8 CSV upload can contain up to 100 data rows and 64 KiB. For larger exports, split the CSV into files with the same header and keep each guest in one file. Date-range filters can select the same guest more than once. Keep the exact reviewed file until apply finishes so you can resume after a reload. The invented fixture at `fixtures/resy-guestbook.csv` follows the CSV example in Resy’s documentation. [Resy’s Guestbook-to-Mailchimp example](https://helpdesk.resy.com/en_us/how-to-send-an-email-blast-BJGSDmUd)

## Move in from SevenRooms

Export the venue's client list and date-filtered reservation reports. An agent
using the active Placemat owner session can preview the CSVs, review the
exceptions and apply the exact plan. Carried clients and terminal reservations
appear under **Guests**. Booked and seated reservations occupy their mapped
tables under **Floor & bookings**. The receipt lists each row that could not
be carried. [SevenRooms move-in commands and mapping](MOVE-IN.md#sevenrooms-client-and-reservation-reports)
