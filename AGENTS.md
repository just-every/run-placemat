# Placemat: agent instructions

Placemat is a Run Edit Run seed at just-every/run-placemat with the run site run-placemat.com.
Run commands from the seed root. Use the exact `@runeditrun/rer` version in
`package.json` for package-mode seeds. For example, run
`npx -y --cache .rer-home/npm @runeditrun/rer@PIN dev` with the recorded pin.

## Launch for review

Run `rer dev` for a local look. It sets up a fresh checkout on its own.
Share the ready address and keep `RER_OPEN`, a sign-in credential, private to
the owner. Stop with `rer dev --stop` before building or verifying.

## Set up for a company

Run `rer install`, then `rer setup --answers PATH --non-interactive` with
a private mode-0600 JSON file keyed by `rer-setup.json`. Use the company's
approved details and owner mailbox. Keep answers, credentials and sign-in
links out of Git and logs. Use `rer dev` to check setup and sign-in locally.
Follow [bring-it-up](https://github.com/runeditrun/agent-harness/blob/main/skills/bring-it-up/SKILL.md)
for handover and owner approvals.

## Change, deploy and prove

Read `CONTRACT.md` and the seed notes below. Change the UI, rules, schema or
infrastructure to meet the company’s requirements. Run typecheck, the affected
journeys and `rer build`. Use the owner-approved account and settings for
`rer deploy`. After an authorized deployment, run `rer smoke` against that
environment and check the declared job and its cleanup. Use synthetic records
and local mail sinks during development. The owner handles provider sign-in
and payments.

## Take an update

Follow [take-update](https://github.com/runeditrun/agent-harness/blob/main/skills/take-update/SKILL.md)
to merge the release tag and rehearse schema changes on restored data.
For a rer pin move, run `node /path/to/base/foundation/pin-move.mjs --to VERSION`
from the seed root. Review the reported migrations and run the door tests.
Regenerate the edition source lock after the last source or documentation change.

## Agent door and data

Keep the shared [agent door](https://github.com/runeditrun/base/blob/main/modules/agent-door/ADOPTING.md)
and its declared conformance journey current with the rer pin. Enforce live
authority, scoped grants and consent at the server. Require native human
approval when the door declares it. Preserve audit and erasure guarantees.

Keep applied migrations byte-for-byte and put schema changes in new numbered
files. Back up before destructive work and rehearse restore in an empty
destination. Use the product’s signed-in move-in flow to review and reconcile
incoming records. Keep exports private and follow
[backup-and-restore](https://github.com/runeditrun/agent-harness/blob/main/skills/backup-and-restore/SKILL.md).
List new Markdown in `docs/site.json` as a page or GitHub-only file.

<!-- The sections above are Base's, regenerated from Base's foundation/template/AGENTS.md. Everything below is this seed's own and is kept as it is. -->

## Work on Placemat

Read [ONBOARDING.md](ONBOARDING.md) for the setup adapter and [ADAPTING.md](ADAPTING.md)
for worked examples. Keep `rer-setup.json` as the single manifest for owner,
branding and provider settings. In the private answers file, a `company` object
can supply the venue name, IANA `timeZone`, opening `hours` and `tables`. See
`src/first-run.json` for defaults. Services are bookable at `/book`. Once the
first content is applied, keep owner edits and existing bookings.

The product id is `hospitality/placemat` and the catalogue id is `placemat`.
Booking and guest logic lives in `src/placemat`, browser code in `public/` and
numbered D1 migrations in `migrations/core`. Use the contract ids in
`CONTRACT.md` and the matching checks in `tests/api` for product changes.

Enforce native actor roles in each private service, including direct server
function calls. Keep session, device, guest and payment data in server-only
modules. Use the owner backup and reviewed move-in flows for guest data.
Never change applied SQL or make provider calls from local development.

The coordinator at `/mcp` is declared in `agent-surface.json`. See
[agent scope and policy](docs/agents.md). Local keys need an explicit policy
before tool calls. Native approval and execution stay with signed-in people.

Lander-Regenerate: node scripts/contract-docs.mjs write REPORT-008 REPORT-005 CRM-005 BOOK-007 DIST-002 DIST-003 DIST-004 FLOOR-008 WAIT-004 MSG-008 EXP-004 CRM-001 CRM-006 REPORT-003 REPORT-006 MIG-002 MIG-003 ROLE-009 AGENT-003 AGENT-008 POS-006 GUEST-004
