# Upgrade an adapted Placemat checkout

An adapted checkout is an ordinary Git repository. Record the exact Placemat tag or commit you started from in your adaptation notes. Keep business changes in small commits, with source customizations separate from generated files. Venue configuration and bookings live in the database. Private runtime settings live with the installation. Keep both out of Git.

## Rehearse the release

First stop the live writer and take a private structured backup. For a rehearsal on another computer or checkout, restore it on the exact previous business version first. Save that source revision alongside the archive. Rehearse the source merge against that disposable installation and its restored data. [Backup and restore](backup-and-restore.md)

From your rehearsal repository, use a clean working tree and a temporary branch. If your Git history was copied without its original commits, restore the shared history first or replay the business commits onto a clean checkout of the release.

```sh
# Once, when your usual remote points at your business repository:
git remote add upstream https://github.com/just-every/run-placemat.git

# Substitute the next published tag:
git fetch upstream refs/tags/RELEASE_TAG
release=$(git rev-parse 'FETCH_HEAD^{commit}')
git switch -c upgrade/placemat
git merge --no-commit --no-ff "$release"
```

- **Separate files and nonoverlapping edits** usually merge automatically. A clean Git merge can still change the public form, the role policy, or how a saved booking rule is interpreted. Test your own journey on the merged checkout.
- **Shared source edits** can conflict. Run `git diff --name-only --diff-filter=U`. For each file, read the upstream change and reapply the business intent against the new code. For example, keep a release's new public form controls while reapplying your booking label and category. Stage each resolved file. Use `git merge --abort` to abandon a rehearsal that started from a clean tree.
- **Generated files** should reflect the resolved inputs. When `CONTRACT.md` changes, follow the clause-specific regenerate and check commands in the incoming `AGENTS.md` for `ACCEPTANCE.md` and `docs/CLAIMS.md`. If a generated view conflicts, start from the incoming view and regenerate every clause changed by either side. Keep any required acceptance text in the resolved contract rows. For a conflict in `sources.lock.json`, take the incoming lock as a temporary starting point with `git restore --source=MERGE_HEAD --staged --worktree sources.lock.json`. Stage resolved and new source files, run `node scripts/edition-authoring/cli.mjs lock` and `node scripts/edition-authoring/cli.mjs check`, and stage the resulting lock and any new retained snapshots.
- **Database migrations** need review even on a clean merge. Preserve migrations already applied to either installed lineage. If two branches allocated the same migration filename or version, inspect both histories before combining them. A business migration that has never been applied can move to an unused number. For an applied collision, design and rehearse a compatible forward migration before updating an existing installation.

## Prove the business still works

With the rehearsal server stopped, run `rer install` and rerun `rer setup` with the saved owner and port to apply the release's local migrations. Run `rer check --profile first-party` and the targeted checks from the project, then `rer verify` for the full suite.

Run `rer dev` on the rehearsal copy. Book as a customer, find the booking as the narrower staff role, confirm the member's denied actions, and compare the business CSV and backup with the pre-upgrade records. Save the merge commit after the rehearsal passes. Keep the old checkout and its pre-upgrade archive until you have proved the updated installation. To roll back a schema change, restore that archive into a fresh checkout of the old business revision.
