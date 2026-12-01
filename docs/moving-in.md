Bring the guests and past visits from your current system into Placemat. You preview the import first, apply it only when you have checked it, and can undo it. Moving in is for the owner.

## What you can bring

A CSV of guests and their past visits, with these columns:

```csv
guest_id,name,email,phone,notes,visit_date,party_size,visit_status
```

Each row is a guest, optionally with one past visit. Rows with the same `guest_id` are combined into one guest with all their visits. Placemat ships an example file, `fixtures/tablein-guests.csv`, with invented guests.

The columns follow the shape of a Tablein guest export, but the importer has only been tested with invented data, not a real export: check the preview carefully. Past visits become history only. Placemat never creates future reservations from an import and never assumes marketing consent. The [CSV format](MOVE-IN.md) gives every rule and limit; one file can hold up to 100 rows.

## Preview

Open **Move in**, choose the CSV file and press **Preview import**. Nothing is written yet. **Import preview** shows the counts, any problems found in particular rows, and the guests as they will be imported.

If the preview reports errors, fix the file and preview it again.

## Apply

When the preview is right, tick **I reviewed this plan and want to import these records.** and press **Apply reviewed import**. Placemat imports exactly the plan you reviewed. It never overwrites a guest who is already in Placemat.

## Undo

Expand **Import journal & undo** and press **Load import journal**. Each import is listed with its state. **View journal** shows its details; **Review undo** opens the undo for that import. Type `UNDO` and press **Undo import** to remove the records that import added.

Undo stops if a guest was edited or is linked to a booking, waitlist entry or privacy request. If undo pauses between batches, choose **Resume undo** in the journal.

## Move in from Resy

In the **Resy OS Dashboard**, open **Guests → Guestbook** with the **Manage guestbook** permission. On the guestbook report, choose **Download data** and select **CSV**. Use **All results** under **Advanced data options** to export every row that matches your filters. Export one restaurant at a time. [Resy’s Guestbook download instructions](https://helpdesk.resy.com/en_us/guestbook-download-faq-rkHePTch)

In Placemat, sign in as the owner and upload the CSV in **Move in**. Use **Preview import**, review the guests and any row warnings, then confirm and apply. If the import pauses, apply the same reviewed file again to resume. An exact re-upload reuses the import, and **Import journal & undo** lets you review or undo it.

Placemat brings in names, contact details, VIP status, visit totals, last-visit dates and first-time guest flags. It includes guest notes and tags when supplied. Visit summaries appear in guest notes. Preview identifies columns kept only in the retained source file, such as POS spend, and reports unrecognized visit or VIP values by row. Marketing permission in Placemat remains unrecorded. Individual reservations, waitlist entries and payments require separate handling.

Each UTF-8 CSV upload can contain up to 100 data rows and 64 KiB. For larger exports, split the CSV into files with the same header and keep each guest in one file. Date-range filters can select the same guest more than once. Keep the exact reviewed file until apply finishes so you can resume after a reload. The invented fixture at `fixtures/resy-guestbook.csv` follows the CSV example in Resy’s documentation. [Resy’s Guestbook-to-Mailchimp example](https://helpdesk.resy.com/en_us/how-to-send-an-email-blast-BJGSDmUd)
