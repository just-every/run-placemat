Each person signs in with their own account and sees what their role allows. The server checks the role on every request.

## Roles

| Role | In Settings | What they can do |
| --- | --- | --- |
| Owner | Owner | Everything, including move-in, erasing guests, backups and agent keys |
| Manager | Manager | Run the floor, set up tables and services, approve plans, keep notes, invite read-only staff |
| Host | Host (owner-granted capability) | Directly move, swap and lock assignments, record service observations, add waiting parties and update their party preferences; no plan approval, administration or bulk export |
| Read-only staff | Read-only staff | See the floor, bookings, waitlist and guests; change nothing |

## Invite people

Open **Settings** and expand **People & invitations**. Enter the **Person name**, **Email** and **Role**, and press **Invite person**. The person receives a sign-in email from your installation's mail provider; a local Placemat sends no email. Everyone invited is listed with their role and status.

The owner can grant or remove host access beside an active read-only member under **People & invitations**. This is a venue capability; the underlying native member role stays unchanged. Removing the capability takes effect on the next request.

## Hand off to read-only staff

Use **Read-only staff** for someone who needs to find appointments and read the floor, bookings, waitlist and guest history. The native role code is `member`. Read-only staff can see guest information on those operational screens. Assign it only to people who need that data. Bulk CSV, backup, restore and write commands require stronger roles.

For an actual handoff, have the invited person open their sign-in link in their own browser profile. Sign in separately as the owner to confirm their entry is active under **People & invitations**. On an installation without mail, use an enabled workforce sign-in method for the invited address. A recorded invitation alone leaves the invite pending.

To rehearse locally, run `rer dev --as member` from the checkout. Open its private sign-in link in a separate browser profile on this computer, then check the timeline and the venue Settings. The local persona is a preconfigured test member. Local mail is suppressed, so it does not redeem a named invitation. Return to the owner with `rer dev --as owner`.

After a restore, invite the staff member again on the destination. Recheck access there before the team switches over. [Backup and restore](backup-and-restore.md)

## Agent preparation keys

An agent, such as an assistant you run yourself, can prepare work for a person to approve: a service publication, a table reassignment or a reminder batch. It cannot approve anything, change the floor directly, erase guests, import or back up.

The owner creates a key under **Settings → Agent preparation keys**: enter a **Key name** and press **Create preparation key**. Copy the key at once; it is shown only once. Each key is listed as **Active** until you press **Revoke key**.

What an agent prepares appears under **Approvals & reminders**, where an owner or manager reads the **Exact plan** and presses **Approve plan** or **Decline**. The [agent preparation API](AGENTS-API.md) documents the requests.
