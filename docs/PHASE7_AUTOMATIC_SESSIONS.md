# Automatic session creation: disabled review implementation

> Historical bridge-based guidance. For the current Session_participants database, see [the participant adaptation guide](PHASE7_SESSION_PARTICIPANTS.md). Do not apply these former migration/deployment steps to the new database.

Prepared 26 October 2026. This branch is based on `phase-7-milestone-2` at `c0e2f4b7e453af5c787ea1e0d76ae166825b389d` (PR #11 Git head), above main `27ca1ae`. GitHub API access initially failed, then succeeded after api.github.com was added to the environment network configuration. PR #11 is confirmed draft against main, with one commit and 32 changed files; no reviews or comments were present at inspection. The existing PR is not merged or modified.

## Recovery and delivery status

PR #11 already supplies `backend/sessions/repository.js`, `validation.js`, session-planning endpoints, four-role scoped session lists/details, actual Timeslots choices, approved request selection and the learner join-window check. Existing middleware authenticates and refreshes role/library identity; all session write routes return 405. All Phase 7 workflow flags remain false. Its design proposal, rather than executable DDL, describes the two protection tables. This work reuses those eligibility and validation functions.

Added here:

- `backend/sessions/proposed-writer.js`: review-only parameterized SQL writer core. It is not imported by the application. The native copy adapter owns one SERIALIZABLE transaction, common exclusive application lock, exact candidate metadata guard, commit and rollback. No automatic transaction retry occurs.
- One Online_sessions insert with `OUTPUT INSERTED.session_id`, one schedule-context insert, and exactly one Sessions_meetings/binding pair per selected request. All defaults on inserted legacy rows are explicitly supplied; bridge status/note are NULL, without claiming attendance.
- SQL revalidation of approved service ownership, unique current Volunteer and learner roles, unique registered memberships, every selected request, real Timeslots and exactly one Scheduled status. No status rows are seeded by the writer. Dates/times remain within the existing South African scheduling policy.
- Durable UUID and SHA-256 canonical payload identity, including owner, slot IDs, stored slot strings and sorted request IDs. Identical authorized retries return the stored session even after its start; different owner/payload conflicts. Current authorization is required on replay. Changed Timeslots mappings conservatively invalidate replay rather than guessing prior values.
- Historical bridge references block request reuse regardless of recorded cancellation. Ambiguous historical intervals for an affected owner/learner block creation. Typed managed intervals and half-open overlap checks cover the owner and selected learners across services/libraries. Overlap enforcement depends on the exclusive common lock and the restricted writer boundary, not a SQL UNIQUE interval constraint.
- In-memory tests and explicitly gated native copy tests, plus LF/CRLF regression coverage. The original migration files are unchanged. Their byte comparison passes on Linux; CRLF conversion reproduces a false mismatch. Only CRLF is normalized; changed SQL, whitespace and lone CR still count as drift.

**This is not a production-ready or activated scheduler.** `Create Session` is not substituted for `Validate Session Plan`. No route, capability flag, default/reference data or production stage acceptance is added. The new schema deliberately fails production `detectStage`, so applying it before compatibility work would make the app fail closed. No live SQL connection or migration was attempted.

## Database review artifacts

`node scripts/prepare-session-writer.js --check` verifies the generated files in `migrations/phase7-session-writer/`. Omitting `--check` regenerates local files only. These are separate from the historical baseline migration, which is unsuitable for the desktop schema.

- `001-up.sql`: additive desktop-only extension. It changes no existing columns, defaults or records. Candidate unique indexes on PK-leading legacy tuples support composite, trusted NO ACTION foreign keys. New non-null extensions preserve exact service/owner/library, bridge tuple, request/service/learner and local membership. Unique operation UUID, session/request pair and filtered active request reservation protect identity and assignment. Typed interval and NULL-safe all-or-none release checks are included.
- `target-contract.json`: complete proposed structural target, generated from the unchanged reviewed desktop source plus explicit additions. It is a proposal, not a native-observed export. New temporal metadata and server-normalized CHECK definitions must be confirmed by native rehearsal. The rehearsal-only temporal expression grammar is opt-in; existing production guards keep their original grammar.
- `001-down-empty-only.sql`: requires the exact target and common lock; aborts if either extension contains any evidence. Drops only new objects/indexes, in dependency order. It never deletes application records. Once evidence exists, disable and forward-fix, or separately approve a backup restore with a cutover/replay plan. Do not delete evidence to force downgrade.

Both SQL artifacts require an explicit caller transaction and approval session context and reject the known live instance names. The adapter independently verifies the full before/after metadata; never execute a SQL file by itself. There are no implicit commits or deployment hooks.

Up denies INSERT/UPDATE/DELETE to public on the new tables and Online_sessions/Sessions_meetings. This deliberately prevents the application principal using the direct JS core. A separately reviewed execute-only stored procedure or equally constrained boundary is still required. A privileged owner/sysadmin is trusted and is used only for disposable rehearsal. The migration does not create/grant a production execution boundary. Preexisting permissions must be captured privately before rehearsal. Empty down retains legacy-table DENYs; permission restoration needs separate review against that capture, rather than blindly removing a preexisting deny. Metadata equality does not verify permissions.

## Create a separate desktop restored copy

No confirmed disposable copy exists. `SAVAGEZA\SQLEXPRESS`, including TIMETOCREDITDB or any similarly named database on that instance, is not a test target. Cloud access to the desktop has not been established. Do these steps locally after reviewing them; do not expose SQL Server to the Internet.

1. Install a **separate named SQL Server instance**, for example `SAVAGEZA\P7COPY`, using a supported SQL Server version compatible with the backup. Use its own data/log directories and sufficient disk space. Confirm SSMS is connected to that instance. A different database on SQLEXPRESS is insufficient: the guards require a separate instance and the reviewed database name.
2. Obtain an authorized private backup of the desktop TIMETOCREDITDB. Keep backups and data off Git and out of chat. Use SSMS Restore Database on P7COPY, target name TIMETOCREDITDB, relocating **every** data/log file to new copy-only paths. Inspect the backup file list privately first. Verify the target database does not already exist. Do not select overwrite/WITH REPLACE, existing live files, or restore over an existing database. If anything conflicts, stop and choose a new empty instance.
3. On the new instance, verify the server name and database and mark the copy. This batch deliberately aborts on the live instance:

   ```sql
   USE [TIMETOCREDITDB];
   IF LOWER(CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')))<>N'savageza\p7copy'
      OR DB_NAME()<>N'TIMETOCREDITDB'
      THROW 51000,'Wrong copy target: stop.',1;
   EXEC sys.sp_addextendedproperty
     @name=N'TIMETOCREDITAPP_DISPOSABLE_COPY',
     @value=N'desktop-session-writer-disposable-v1';
   ```

   Adjust the expected server literal only if a different **new separate** instance was intentionally created. Never place the marker on the live database. A marker is an additional check, not proof that a database is disposable.
4. In a separate local checkout of this branch, preserve your original `.env`. Use process-level settings in a **new PowerShell terminal** (do not change the live app's configuration). Node 24 LTS, Microsoft ODBC Driver 18 and matching Windows authentication are required. Use a privileged copy-only owner for DDL rehearsal; do not elevate the production application account.

   ```powershell
   $env:DB_SERVER='SAVAGEZA'
   $env:DB_INSTANCE='P7COPY'
   $env:DB_NAME='TIMETOCREDITDB'
   $env:PHASE7_COPY_SERVER='SAVAGEZA\P7COPY'
   $env:PHASE7_WRITER_COPY_TESTS='I_APPROVE_DESKTOP_WRITER_DISPOSABLE_COPY_TESTS'
   npm ci
   node scripts/prepare-session-writer.js --check
   node --test test/integration/proposed-session-writer.test.js
   ```

   Retain the repository's encrypted ODBC configuration and trusted certificate setup. Do not disable TLS or checksum verification. The default native tests fingerprint all original tables inside SQL Server without exporting records, rehearse up/empty-down, two request links/identity/replay/conflicting keys, refuse downgrade with evidence, inject a post-identity failure and verify rollback. They roll back all changes. They do not certify multi-connection concurrency.
5. Only for a disposable copy that can be recreated, enable the last test's **additional** opt-in:

   ```powershell
   $env:PHASE7_WRITER_CONCURRENCY='I_APPROVE_PERSISTENT_COPY_REHEARSAL'
   node --test test/integration/proposed-session-writer.test.js
   ```

   This final test commits expansion and synthetic test fixtures and launches independent pooled connections for same-key, changed-payload, same-request/different-key and overlapping-owner races. It asserts one session and the expected link count per winner. It **leaves evidence in the disposable copy**. Recreate the copy from the original backup before rerunning; do not empty tables or force down. The whole file must start from the source schema.
6. Remove these opt-ins and DB overrides/close the terminal after rehearsal. Keep a private metadata export, test results and permission review. Do not treat a skipped native test as a pass. If target contract verification fails, the transaction must roll back; investigate actual metadata rather than weakening guards.

Further native evidence remains required before activation: different Volunteers competing for the same learner, membership removal/role or approval change during creation, application-lock timeout/deadlock, failures at each bridge/binding insert and before commit, and direct DML denial under the intended least-privilege identity. Existing mocked concurrency and injected failures are not native evidence for these cases. Reference status ambiguity and historical malformed sessions must be reviewed without repairing live records to pass a test.

## Separate approvals and activation work

1. Review the conservative one-active-reservation-per-request policy, overlap behavior, operation fingerprint, immutable context, Scheduled status mapping and the exact schema/permission proposal. No release or cancellation writer is provided; elapsed time never releases reservations, certifies attendance or awards credits.
2. Run and review native restored-copy migration/rollback/preservation/concurrency/permission tests. Obtain a fresh private desktop schema export and verify it still matches the source. Resolve temporal metadata/definition differences with evidence, not a relaxed production guard.
3. Implement/review the execute-only boundary and extend all-role authentication/read/reference/history compatibility for the complete new schema. Recheck authorization and generic management against all composite FKs. Only then admit the new stage in production.
4. Approve live DDL separately, and reference initialization separately if needed. This branch never authorizes migration on SAVAGEZA\SQLEXPRESS.
5. Separately approve and implement writer route activation with existing authentication, Volunteer role, CSRF, fresh library validation and a durable client operation UUID retained across uncertain retries. Show created details on success and refresh the already scoped My Sessions/Available Sessions lists. Change the label to Create Session only then. Preserve the existing design and joining window. A join redirect must remain free of attendance/financial side effects.

Reviewing or merging this branch alone must not activate writes. No automatic merge is requested.

## Cloud validation evidence

- `npm test`: 389 passed, zero failed, 13 native tests skipped.
- `TEST_SCHEMA_STAGE=desktop-bridge-v1 npm test`: 389 passed, zero failed, 13 native tests skipped.
- All seven existing browser scripts passed using `/usr/bin/chromium`; the session suite passed eight four-role desktop/mobile cases. These use isolated fixtures, never desktop SQL or meeting services.
- Syntax checks, both migration generators' `--check`, and `git diff --check` passed. The 33 added offline tests include modeled serialization/retries, parameter validation, eligibility failures, rollback including simulated commit failure, contract drift, live-target rejection and CRLF handling.
- Production process startup returned HTTP 200 for homepage and login form, then the process was stopped. No database connection was needed for that check.
- `npm audit --omit=dev` still reports four inherited high-severity findings in @azure/identity, @azure/msal-node, mssql and tedious. Dependency declarations and lockfiles are unchanged; this scheduling review does not remediate those advisories.

Of the 13 skipped native tests, nine belong to the older baseline migration and four belong to the desktop writer proposal. The older migration remains unsuitable for desktop. No native Windows driver, migration, rollback, privilege or SQL-lock/concurrency success is claimed. The desktop procedure above is required before advancing activation review.
