"""Convert one Harbor Desk history export to Placemat's guest-history CSV."""
import argparse
import csv
import io
import os
import sys
from datetime import date, datetime
from zoneinfo import ZoneInfo

COLUMNS = ("Customer ID", "Collector", "Email", "Phone", "Handoff note",
           "Pickup date", "Outcome", "Order number")
HEADER = ("guest_id", "name", "email", "phone", "notes", "visit_date",
          "party_size", "visit_status")
STATUS = {"Collected": "completed", "Missed": "no-show", "Cancelled": "cancelled"}


def convert(source):
    reader = csv.DictReader(source, strict=True)
    if sorted(reader.fieldnames or []) != sorted(COLUMNS):
        raise ValueError("Expected the Harbor Desk columns: " + ", ".join(COLUMNS))
    output = io.StringIO(newline="")
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(HEADER)
    count = 0
    seen_visits = set()
    today = datetime.now(ZoneInfo("America/New_York")).date()
    for count, row in enumerate(reader, start=1):
        if count > 100:
            raise ValueError("Split the export into batches of up to 100 rows. Keep each collector in one file.")
        if None in row or None in row.values():
            raise ValueError(f"Record {count}: unexpected number of fields.")
        customer, name, email, phone, notes, day, outcome, order = (
            row[key].strip() for key in COLUMNS)
        if not customer or not name:
            raise ValueError(f"Record {count}: missing customer ID or collector.")
        status = STATUS.get(outcome, "")
        if day or outcome or order:
            if not status or not day:
                raise ValueError(f"Record {count}: reconcile pending pickups before importing history.")
            try:
                collected = date.fromisoformat(day)
            except ValueError:
                raise ValueError(f"Record {count}: expected YYYY-MM-DD.") from None
            if collected.isoformat() != day or collected > today:
                raise ValueError(f"Record {count}: expected a historical date in YYYY-MM-DD format.")
            visit = (customer, day, status)
            if visit in seen_visits:
                raise ValueError(f"Record {count}: two pickups would become one visit. Reconcile them before importing.")
            seen_visits.add(visit)
        writer.writerow(("harbor-desk:" + customer, name, email, phone, notes,
                         day, "1" if day else "", status))
    data = output.getvalue().encode("utf-8")
    if not 1 <= count <= 100 or len(data) > 64 * 1024:
        raise ValueError("Use 1–100 rows and at most 64 KiB after conversion. Keep each collector in one file.")
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source")
    parser.add_argument("output", help="a new private CSV path")
    args = parser.parse_args()
    try:
        with open(args.source, encoding="utf-8-sig", newline="") as source:
            data = convert(source)
        with open(args.output, "xb", opener=lambda path, flags: os.open(path, flags, 0o600)) as dest:
            dest.write(data)
    except (OSError, UnicodeError, ValueError, csv.Error) as error:
        sys.exit(str(error))


if __name__ == "__main__":
    main()
