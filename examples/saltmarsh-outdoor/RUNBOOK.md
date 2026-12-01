# Saltmarsh warehouse pickups

Saltmarsh Outdoor Co. sells outdoor gear online. Its Rockland, Maine warehouse needs two hours to stage each order. One collector books one station for 30 minutes. Orders and payments stay in the store.

## Start locally

Run from the checkout root. Keep the profile exported for each Saltmarsh start or build.

```sh
rer dev --stop
export PLACEMAT_BOOKING_PROFILE_FILE=examples/saltmarsh-outdoor/booking-profile.json
rer dev
```

Open the printed private owner link on this computer and complete **Finish setup**. Staff use **/app**. Customers use **/book**. A review launch creates a local owner. For a real owner, follow [owner setup](../../RUN-LOCALLY.md#install-for-a-real-owner) before first launch. [Container launch recovery](../../RUN-LOCALLY.md#recover-a-local-launch)

## Set up the warehouse once

1. As owner, open **Settings → US restaurant setup**. Enter the business details from [warehouse.json](warehouse.json), including `America/New_York`. Under **online booking rules**, set minimum, maximum and inquiry threshold to 1, horizon to 14 days, interval to 30 minutes and lead time to 120 minutes. Clear the same-day cutoff, review, acknowledge and save.
2. In **Services & tables**, add two indoor rooms named **Gear counter** and **Loading bay**. Add one single-seat table per room labelled **Gear counter 1** or **Loading bay 1**. Select its room as **Area**.
3. Create **Warehouse pickups** on a future working day, **10 AM to noon**, with 30-minute turns and a cover limit of 8 (two stations × four starts). Check the inherited online rules. Save, **Prepare publication**, review **Approvals & reminders → Exact plan** and approve. Repeat for each working day.
4. Under **Settings → People & invitations**, invite Maren Reed (`shift@saltmarsh.example.test`) as **Manager** to publish shifts and Eli Cove (`crew@saltmarsh.example.test`) as **Read-only staff** to find pickups. The owner runs imports and exports. Local mail is suppressed. Open **/signin** in the browser started by the private owner link to switch between the named staff and owner.

## Move in

Convert the fictional [Harbor Desk export](harbor-desk.csv) with Python 3.9+. Choose a new private output path each time.

```sh
mkdir -p -m 700 "$HOME/saltmarsh-move-in"
python3 examples/saltmarsh-outdoor/map-history.py \
  examples/saltmarsh-outdoor/harbor-desk.csv "$HOME/saltmarsh-move-in/history.csv"
```

Customer IDs gain a `harbor-desk:` prefix. Contacts and handoff notes belong to the collector. Each dated pickup becomes one visit. Collected, Missed and Cancelled map to completed, no-show and cancelled. Keep the original ledger privately for order numbers. Reconcile pending orders there before cutover.

In **Move in**, choose the converted file in the single **CSV file** control. **Preview import** should show **4 rows, 3 guest profiles**. In **Guest preview**, check Rowan’s two completed pickups, Devon’s no-show and Alex’s contact-only record. Confirm and **Apply reviewed import**. Check **Import journal & undo** for **completed, 3 / 3**. Retrying the exact file reuses the job. To reverse it, **Review undo** and enter `UNDO` before booking or editing those collectors. [Import and undo details](../../docs/MOVE-IN.md#http-contract)

## Run a shift

Customers open **/book**, select the date and **Pickup station**, and book with their order-ready email address. The confirmation shows their reference, station and arrival directions. Crew open **Floor & bookings → Service timeline**, set the venue date and filter by station. The owner’s **Settings → Business CSV exports → bookings CSV** download carries the same booking ID and `requiredArea`.

Keep the [booking profile](booking-profile.json), this source revision and a [structured backup](../../docs/backup-and-restore.md). Stop with `rer dev --stop`. For a local release rehearsal, keep the profile exported, run `rer build` then `rer preview`, and check **/health** and **/book**. Run `rer preview --stop` before returning to dev.

To rehearse in an isolated database, install the [checkout’s browser revision](../../README.md#development-checks) and run `node tests/saltmarsh-ui.mjs`.
