# Backup and restore

Use **Business CSV exports** to take records to another system for analysis. Use **Backup & restore** or the native RER commands to move the supported installation data. Keep the archive and the exact source revision together in private storage. A customized source tree, access configuration and records are separate parts of a move. [Business CSV exports](data-portability.md)

## Browser backup and restore

1. As owner, open **Settings → Backup & restore → Download venue backup** on the source. Leave the source available until you have verified the restore.
2. Start a fresh checkout of the corresponding source revision. Sign in as the new owner and complete **Finish setup**. Leave the venue and services empty.
3. Open **Settings → Backup & restore** and choose the downloaded JSON file under **Backup archive**. Type `RESTORE` and press **Restore backup**.
4. Compare a known booking reference, service policy and guest record with the source. Compare the CSVs for records covered by restore. Use the archive manifest to account for excluded records.

If restoring a backup older than a known erasure, also choose a later backup from the same source under **Trusted later backup for erasure journal**.

## Native local backup and restore

Run this from the source checkout. Stop the registered server first to pause writes. If it was started in a foreground terminal, stop it there with Ctrl-C and wait for it to exit before trying the stop again.

```sh
rer dev --stop
rer export --output exports/venue.rer
git rev-parse HEAD
```

In a separate, empty checkout at that source revision, use an absolute path to the archive. Import establishes the product data before setup establishes this installation's local owner and login settings.

```sh
rer install
rer import --input /absolute/path/to/venue.rer --yes
rer setup --owner-email owner@example.test
rer dev
```

Open the private owner link on this computer and complete **Finish setup**. Compare the records before transferring work. Keep archives outside public and server folders. Native `.rer` files travel through the CLI. The browser restore accepts the JSON download made in Settings.

## What follows the data

The archive records its schema and exclusions. It contains product data such as venue configuration, tables, services, bookings, waitlist, guest history, approvals and reminders. Auth identities, invitations, local configuration, agent keys and provider credentials stay with the original installation. Invite staff again and grant the required capabilities in the destination. The owner CSV includes group links, group grants, report schedules and delivery history for reconciliation. Restore omits these four collections. Reconnect group venues and providers, grant access again, and review new schedules before enabling delivery. Historical actor IDs remain as recorded. Analytics settings come back and delivery stays disabled until credentials are entered again. [Record-level exclusions](data-portability.md)

Restore checks integrity, relationships and destination emptiness before writing product records. Erasure fences prevent known older records from being restored. To supply the later archive to native import, add `--journal /absolute/path/to/later.rer`. Keep old files under the same private retention controls as other copies of guest data.
