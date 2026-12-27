**Floor & bookings** is where service runs: the room at a chosen time, every booking for the service, and walk-ins. Online bookings, walk-ins and the waitlist all share the same tables.

## How guests book

Every Placemat has a guest booking page at `/book`; the **Guest booking page ↗** link at the top of the staff app opens it. Share that address with guests, for example from your website.

A guest chooses a **Party size**, a **Service** and an **Available arrival time**, gives their name, email and an optional phone number, and presses **Confirm booking**. Placemat shows **Booking confirmed** with a booking reference.

The page lists eligible starts at the service’s online interval (normally 15 minutes). A whole turn and reset must fit. Placemat can use a single table or an approved combination. When a slot is gone, the guest needs to choose another time. Search again after a change to see the current choices.

## Put booking on your own website

The venue owner chooses which websites may show the booking widget. In **Settings → Website booking widget**, list each website origin on its own line, such as `https://www.example.com`, and press **Save allowed websites**. Only exact `https://` origins are accepted: no `http://`, wildcards, paths or local addresses such as `localhost`. If your site builder places custom code inside its own frame, the browser checks that frame’s origin too, so add it as well. Every change is recorded with who made it and when.

Paste the snippet shown there into a custom HTML or code block on the page (for example a WordPress Custom HTML block, a Squarespace Code block, Wix Embed HTML or your own site). The widget is the booking page itself: the same tables, rules, pacing and times, so a time booked in the widget disappears from `/book` and the other way round. Both pages list a **Booking policy** for each service in the search: the online party sizes, when a larger party sends a group inquiry, how far ahead and how late on the day guests can book, the minimum notice and the arrival interval, taken from the service’s online booking rules. Guests choose a time and press **Confirm booking** themselves; nothing is booked before that. The bookings list shows where each online booking came from: “website widget on https://…” or “booking page”. The widget shows no staff links, and staff pages refuse to open inside another website.

### Booking analytics (GA4 and Meta)

The venue owner can send booking events to Google Analytics 4 and Meta. In **Settings → Booking analytics (GA4 and Meta)**, tick **Send GA4 events** and enter the GA4 measurement ID (G-…) and a Measurement Protocol API secret, and/or tick **Send Meta events** and enter the Meta dataset (Pixel) ID and a Conversions API access token, then press **Save analytics settings**. Keys are write-only: Placemat never shows them again, and backups and CSV exports leave them out, so enter them again after restoring a backup. Leave a key blank to keep the saved one. Switching a provider off stops its events; its saved key stays until you enter a new one or press **Remove saved GA4 API secret** / **Remove saved Meta access token** (owner only). Removing a key leaves the provider’s other settings as they are: if it is still switched on, the settings say a key is needed, guests are not asked about that provider and nothing is sent to it until you enter a new key. Every change, including a removal, is recorded with who made it and when; the key itself never is.

When analytics is on, the booking page and the widget ask each guest once per visit whether to share booking analytics, naming GA4 and/or Meta and what is sent. Nothing is sent unless the guest presses **Accept**. Then Placemat’s server, not a script on your page, sends three events: search, checkout start (choosing a time) and completed booking. Each carries only the party size, where the guest booked (the booking page, or the website showing the widget) and a random visit ID, plus the browser’s user agent for Meta. Guest names, contact details, IP addresses, cookies, booking references and reservation times are never sent. A provider that is slow or down never holds up a booking.

To test, tick **Test mode** for GA4 (events then appear in GA4 DebugView) or enter a Meta **test event code** from Events Manager → Test events. The settings show each provider’s latest answer: GA4 never confirms events, so check DebugView; Meta reports how many events it received.

## Read the floor

Choose **Service** and **View at**. The floor opens at the current quarter hour during service and at the start otherwise. It shows the room at that instant across all services. A table marked **available** may have a later booking that prevents a full turn. Check the time, table size, required access and any setup or reset before promising it.

Press **Refresh** to get current bookings. The floor also checks for changes every three seconds and waits while you edit. If another stand changes the floor, refresh and confirm the party, size, service and time before acting again.

## The bookings list

**Bookings** lists just the selected service. Its cover count includes booked, seated and completed parties. A queued party uses no covers. A waiting party with a live table offer has a separate hold. For a future booking use **Add a staff reservation**, enter the party and arrival, review the request acknowledgement and choose **Create reservation**. Check the assigned tables in the saved row.

On the correct booking, press **Update service**, choose the **Next service step** and press **Record service step**.

- Choose **cancelled** when the guest cancels. Use **no show** for an absent party after any grace period. The booking stays in the list and in the guest’s history. **Service history** shows who recorded the change and when. Its tables and covers are released once.
- Choose **seated** when the party sits, then **completed** when they leave. After bussing, record **ready**. An early finish preserves the booked turn and reset. A party still seated or awaiting bussing prevents physical seating even if a later reservation is on the books.

**Calendar** downloads the booking as a calendar file. **Change assignment** lets a host or manager move, swap or lock an assignment directly. Choose the exact tables and submit once; the live floor, fit, access needs and overlapping turns are checked before the move. A stale floor requires Refresh. Unlock before moving a locked party. Assignment history records each actor, time, before/after tables and optional reason. Preparation keys still prepare exact proposals for a manager to approve.

## Seat a walk-in

Expand **Add a walk-in**, enter the guest's name and party size (email and phone are optional) and the arrival time, and press **Seat walk-in**. Leave **Tables** empty and Placemat assigns the tables, or choose them yourself. The walk-in is seated straight away.

## The waitlist

1. Check the selected service. Under **Waitlist → Add a waiting party**, enter the party and size, then **Add to waitlist**. Confirm one queued row. Hosts and managers can record intake and cancellations. An owner, manager, seating lead or host with the pacing grant can seat the party. If you can add a party but cannot see **Seat waiting party** on a queued row, have the manager check it with you.
2. After a cancellation, check the freed table and covers. Nobody is promoted automatically. The queue shows a forecast for the indicated time. Fitting parties appear first, then higher priority, earlier quoted deadline and earlier join time. **Review live wait** helps estimate a wait. A forecast reserves nothing.
3. Confirm the intended party is present. Open its **Seat waiting party**, check **Arrival** and select the freed table or leave **Tables** empty for automatic assignment. Press **Seat party**. This seats the party immediately. Before service opens, the queue does not hold a table. During service, the separate **Offer a freed table** action can hold a table for up to ten minutes for a reply from the next fitting party. It is unnecessary for manual seating.
4. Check **Assigned to** on the seated row and compare it with **Bookings** and the floor at that time. The other parties keep their places. Physical overlaps cannot be overridden.

If a save gets no confirmation, retry the **same form unchanged**. **Already saved** means the action was recorded. If you have refreshed, switched service or changed the form, first check the current list and history. A new form starts a separate action, even for two parties with the same name and size. After a restore or downgrade, check the book with the other stand before re-entering anything.

### Run a two-person handover

Try this in an empty practice venue with invented party labels. At 5:45 PM venue time, use T2 (two seats) and T4 (four). Publish Dinner 6–9 PM and Later 7:30–9 PM, each with six covers, 90-minute turns and no reset. For this exercise set both online cutoffs to 8 PM and lead times to zero before publishing.

1. Reserve Copper for four and Stone for two at 6 PM. Dinner shows 6 / 6 and a new search for four at `/book` omits Dinner at 6 PM. Queue Mint for three. Cancel Copper. Dinner now shows 2 / 6, T4 is free at 6 PM and the search offers that start. Mint is still queued.
2. On the second screen open Mint’s seating form and select T4. On the first screen use **Record queue update** to change Mint to four. The older form refuses to seat. Refresh, verify four, then seat Mint once for 6 PM. Dinner returns to 6 / 6, Copper stays cancelled and the 6 PM choice disappears.
3. Reserve Lime for four under Later at 7:30 PM. Reopen **Floor & bookings** and select the service and time again. Dinner shows Mint at T4 at 6 PM. Later shows Lime at T4 at 7:30 PM and 4 / 6 covers. The second operator still checks that the first party has left and the table is ready before seating Lime.

## Who can do what

Owners and managers run the floor. An owner can grant or remove host access for an active member under Settings → People & invitations. Hosts can change assignments and record service observations; they cannot approve plans, administer the venue or export guests. Read-only staff see the same floor and bookings but cannot change them. See [People and agent keys](people-and-access.md).

## Timeline and an overdue turn

The service timeline shows original commitments beside expected times and actual staff observations. Search a party/contact/table, select a venue day/service or room, and change the time division to zoom. Late arrivals, overdue seated parties and collisions name the affected reservations. Server filters gain populated assignments with FLOOR-004 sections.

For a seated party, expand **Extend turn**, record a later expected departure and a reason. The original booking and reset stay in history; no other party moves. Open **Change assignment** for the next arrival to move it directly to a fitting replacement, then read both assignment/turn histories. Cleanup follows the extended forecast; an ongoing seated party keeps its physical table occupied even after the forecast.

The header opens the parties behind seated covers now, covers due in the configurable inclusive next window, and average actual turn today. The average uses actual corrected seating-to-completed observations in venue time; missing times are not invented. Labels round elapsed minutes to the nearest minute. Use **Update service** for the full append-only observation history and corrections.

## Guests joining the queue

Under Waitlist, expand **Public queue joining** for the service’s website link and QR. Guests use `/queue`, state their party/preferences and optional queue contact permission, then save the private status link. The link permits updates or leaving that party; **Replace private link** invalidates the old link. No table or message delivery is promised. Shared names/phones never merge people; an active exact-guest/service duplicate directs the guest to their link or the host.

A manager can **Pause online joining** while staff continue **Add a waiting party**. An owner-granted host can add a party or update party size, but cannot pause public joining or approve plans. Staff intake shows a private link once to hand to the guest; Refresh removes that one-time display. Preferred time/area are preferences. Declared required access tags are preserved when seating and moving tables. Guest erasure invalidates the link and clears guest-linked queue preferences/permission/history values.

Open **Reservation reports → Service performance** to compare expected and actual turns, arrival lateness and quoted versus actual waits. Open a distribution observation to read its original status history and corrections. Server and section attendance stays attributed to the server who seated the party; a later move is visible separately. Missing observations are shown, never treated as zero. Seating utilization measures occupied physical table-seat time, with known ongoing observations identified. Queue outcomes, pacing intervals and staff exceptions open their contributing parties.

Choose **Publish current service facts** to retain an attributed snapshot. Saved reports stay fixed after corrections. **Refresh live report** shows the corrected facts; publish again to retain the adjustment beside the original. Reports contain reservation references and staff observations without guest names, contacts or private note text. Owner backups carry the saved reports.


## Before service

Open **Pre-shift sheet** from Operations and choose the venue-local service date. The sheet shows the current guest flags and unverified requests, table and section assignments, expected covers and pacing. **Open sheet** refreshes it after bookings change. Use **Print sheet** or **Download PDF** for the same authorized view. Managers see guest notes, tags and contacts; owner-granted hosts receive a reduced sheet without them. A read-only member or preparation key cannot open it. PDFs are generated on demand and never stored by Placemat. Deposits, kitchen notes and counter seats will join the sheet when their introducing capabilities ship.

The booking list shows how many reservations are new since you opened the staff page and marks them **New** on the floor and in the list. This count follows the selected service and includes all sources and statuses. Refreshing keeps the same baseline; reopening the page starts it again. Live changes wait while you finish an open edit, and the floor status shows the last successful sync or a connection warning. Offline booking and pending-action reconciliation are not available.
