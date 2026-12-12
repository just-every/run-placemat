Your venue's data lives in your own installation. Keep a backup, and restore it onto a new installation when you move. Backups and restores are for the owner.

## Download a backup

Open **Settings**, expand **Backup & restore** and press **Download venue backup**. The file holds the venue, tables, services, bookings, waitlist, guests and their history, approvals and reminders. It does not hold sign-in identities, agent keys or local settings.

Keep backups private: they contain your guests' contact details.

## Restore a backup

A backup restores only into an empty installation, so it can never overwrite a venue in use.

1. Start a fresh Placemat and finish its setup.
2. Open **Settings**, expand **Backup & restore** and choose the **Backup archive**.
3. Type `RESTORE` and press **Restore backup**.

Placemat checks the file's integrity and that it fits together before restoring anything, and refuses a damaged file. Booking analytics keys (the GA4 API secret and Meta access token) are never part of a backup either: the analytics settings come back, but nothing is sent and guests are not asked until you enter the keys again in **Settings → Booking analytics**. People and agent keys are not part of a backup: invite your staff again in the new installation.

Instagram and Facebook profile links keep their IDs, campaigns and revocation status. Reservation attribution still refers to the original link. If the venue changes its domain, copy active links from Settings and update them on the social profiles.

Settings restores require a compatible Placemat schema. For an older archive, use the Placemat version that created it or run `rer import` on a fresh local installation to check whether it can apply the intervening migrations safely.

## Recover Business agent access

Installer-issued agent grants stay with the original installation. A venue backup includes recorded Business bearer denials. For a same-installation recovery, use a backup that includes every acknowledged denial whose token is still unexpired. If restoring older data without all those denials, keep Business bearer access closed by leaving `RER_OWNER_CLAIM_ISSUER`, `RER_OWNER_CLAIM_INSTALLATION_ID` and `RER_OWNER_CLAIM_PUBLIC_KEYS` unset until the outstanding tokens expire. Use the later erasure journal for guest erasures. Keep denial enforcement in service through the last expiry before going back to a Worker that does not support it.

## Erased guests and older backups

When you erase a guest, Placemat refuses to restore an older backup it knows still holds that guest. When restoring an older backup somewhere new, also choose a later backup in **Trusted later backup for erasure journal**, so the new installation learns of erasures made since.

## From the command line

To move a local installation's domain data, stop it first, then export and import with `rer`:

```sh
rer dev --stop
rer export --output exports/venue.rer
# in a fresh checkout with no venue data:
rer import --input /absolute/path/venue.rer --yes
rer setup --owner-email you@example.com
rer dev
```

Keep archives outside the project's public and server folders. `rer reset` is not a way to erase guests or move data: it removes the local owner, data and settings.

If stopping the app reports an error, run `rer dev --stop` again to confirm it is stopped before taking the archive. Use `rer preview --stop` if you were running a production preview.

## Rehearse an adapted seed upgrade

Keep these items before updating:

- The exact Git commit for the adapted source, including branding, configuration and forward migrations. An archive carries database records and migration history. It does not carry source files.
- A fresh structured archive from the running version. Business CSVs let you inspect or transfer individual collections. Use the structured archive to restore the relationships and erasure journal.
- The owner and integration setup instructions in private storage. The target needs its own local configuration, owner sign-in, staff invitations and provider credentials.

1. Commit the adaptation and merge the prospective seed update into a separate branch. Keep already-applied SQL migrations byte-for-byte. Put new schema changes in forward migrations.
2. In a separate empty checkout of the candidate, run `rer install`, then `rer import --input /absolute/path/venue.rer --yes`. Add `--journal /absolute/path/later.rer` to the import if the archive predates the most recent trusted erasure journal. Run `rer setup --owner-email you@example.com`, start with `rer dev`, and finish owner setup.
3. Compare an adapted record before and after. Check the staff list and search, the owner's business CSV, and a new record made under the candidate's workflow. Use stable record IDs to compare the structured data. Keep the original checkout and its data until those checks pass.
4. If import refuses schema or migration history, keep the original and the archive intact. Rehearse the candidate's forward migrations on disposable data from the original revision or add and test an explicit archive upgrade for the changed schema. A fresh installation alone cannot verify upgrade compatibility.
