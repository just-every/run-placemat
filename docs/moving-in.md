The venue owner can bring a single restaurant’s OpenTable Guestbook and future reservations into Placemat. Open **Move in**, select both CSV files, and press **Preview OpenTable import**. Publish the dated services and add your tables first. The preview lets you map the source service on each local date and the source table labels to destinations on your floor.

Review the CSV row report for excluded reservations and populated columns that require separate reconciliation. Correct any errors in the files or mapping, then preview again. The reconciliation shows the source and matched counts for guests, future reservations, covers, tags, notes, and email opt-in status. Check the guest and reservation previews, then approve the plan to apply it in a single save. The approved reservations appear on the floor and in the service timeline. A retry of the same approval cannot create another copy.

See the [OpenTable CSV formats](MOVE-IN.md#opentable-guestbook-and-future-reservations) for supported columns and sample rows. OpenTable email opt-in values are retained as source status only.

## Tablein guest history

Expand **Tablein guest history** in **Move in** to preview, apply, and undo a Tablein guest CSV.

## What you can bring

A CSV of guests and their past visits, with these columns:

```csv
guest_id,name,email,phone,notes,visit_date,party_size,visit_status
```

Each row is a guest, optionally with one past visit. Rows with the same `guest_id` are combined into one guest with all their visits. Placemat ships an example file, `fixtures/tablein-guests.csv`, with invented guests.

The columns follow the shape of a Tablein guest export, but the importer has only been tested with invented data, not a real export: check the preview carefully. Past visits become history only. The Tablein import records history only. The [CSV format](MOVE-IN.md) gives every rule and limit; one file can hold up to 100 rows.

## Preview

Expand **Tablein guest history** in **Move in**, choose the CSV file and press **Preview import**. Nothing is written yet. **Import preview** shows the counts, any problems found in particular rows, and the guests as they will be imported.

If the preview reports errors, fix the file and preview it again.

## Apply

When the preview is right, tick **I reviewed this plan and want to import these records.** and press **Apply reviewed import**. Placemat imports exactly the plan you reviewed. It never overwrites a guest who is already in Placemat.

## Undo

Expand **Import journal & undo** and press **Load import journal**. Each import is listed with its state. **View journal** shows its details; **Review undo** opens the undo for that import. Type `UNDO` and press **Undo import** to remove the records that import added.

If someone has edited an imported guest since, for example by adding notes, the undo stops rather than lose that edit.
