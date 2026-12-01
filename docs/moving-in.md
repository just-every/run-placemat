Bring the guests and past visits from your current system into Placemat. You preview the import first, apply it only when you have checked it, and can undo it. Moving in is for the owner.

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

The test fixture uses invented data. Check the preview carefully before applying a customer export. Past visits appear in guest history. The [CSV format](MOVE-IN.md) lists the supported fields and limits.

## Preview

Open **Move in**, choose the CSV file and press **Preview import**. Nothing is written yet. **Import preview** shows the counts, any problems found in particular rows, and the guests as they will be imported.

If the preview reports errors, fix the file and preview it again.

## Apply

When the preview is right, tick **I reviewed this plan and want to import these records.** and press **Apply reviewed import**. Placemat imports the plan you reviewed and protects existing guest records from overwrites. If the import pauses partway through, confirm and apply the same reviewed import again to resume.

## Undo

If undo pauses between batches, choose **Resume undo** in the import journal and confirm the same job again.

Expand **Import journal & undo** and press **Load import journal**. Each import is listed with its state. **View journal** shows its details; **Review undo** opens the undo for that import. Type `UNDO` and press **Undo import** to remove the records that import added.

If someone has edited an imported guest since, for example by adding notes, the undo stops rather than lose that edit.
