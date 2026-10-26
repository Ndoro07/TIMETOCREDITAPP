# Group sessions: fixed statuses, checkbox selection and guarded SQL adapter

> Historical bridge-based guidance. For the current Session_participants database, see [the participant adaptation guide](PHASE7_SESSION_PARTICIPANTS.md). Do not apply these former migration/deployment steps to the new database.

This branch extends Phase 7 and Draft PR #13. It reuses existing session validation, ownership and membership queries, role/session/CSRF middleware, forms, shared styling and idempotency protections. No application recreation, live connection, migration, native SQL test or certificate setup was performed.

## Completed application code

- Volunteer navigation adds **Create Group Session** while preserving Schedule Session and existing menus. Both use the same planner, now with labeled checkboxes. Changing library/service clears selections; only eligible unassigned requests for that exact pair appear. One submission carries all selected IDs. Time choices still come from Timeslots, with server validation and the South African join/scheduling policy. Production shows Validate Session Plan because writes remain disabled.
- Library User navigation adds **My Sessions** while retaining Available Sessions and Joined Sessions. The alias uses the same authorized session endpoint and join checks. A group is displayed once and each linked learner receives the same meeting URL only during the authorized join window. A click is not attendance.
- Reference IDs are fixed: 1 Scheduled, 2 Live, 3 Awaiting Response, 4 Approved, 5 Rejected, 6 Online Session Completed, 7 Online Session Cancelled, 8 Credits Processed. Request displays use “Awaiting Response from Volunteer” and “Approved, Awaiting Scheduled Session.” The resolver accepts those longer labels without changing IDs. Missing, ambiguous, misnumbered or incompatible reference rows fail closed; no reference row is inserted or updated.
- Library User submissions use status 3, Volunteer decisions use 4/5, and the session writer uses 1. Approved service/request eligibility uses ID 4 and the reviewed reference names. Workflow counts use IDs, so longer labels do not make valid requests disappear from dashboards. Synthetic fixtures and tests now use these same IDs, replacing the earlier arbitrary fixture numbers.

## Guarded database adapter

`backend/sessions/sql-adapter.js` supplies the previously missing adapter behind `creation-service.js`. It does not reuse the privileged disposable-copy adapter. Before opening a connection it requires both the existing sessions capability and the separate immutable approval descriptor in `backend/config/session-writer-approval.js`. Both remain closed. Environment variables cannot activate this code.

Once separately approved in future, each call:

1. Starts one SERIALIZABLE transaction and obtains the common exclusive application lock.
2. Checks the full proposed schema contract, complete metadata visibility, the stored procedure's SHA-256 definition and exact typed parameter signature.
3. Requires execution permission but refuses direct INSERT/UPDATE/DELETE on Online_sessions, Sessions_meetings and the two scheduling protection tables. Owner/sysadmin, control/alter and impersonation privileges also fail closed. Unknown permissions count as failure.
4. Validates reference IDs and the submitted plan against real Timeslots within the same transaction, then calls only `dbo.Create_group_online_session` with typed parameters. It never grants itself rights or falls back to unrestricted INSERT statements.
5. Checks the result and returns success only after commit. Validation, constraints, execution, result or commit failures trigger rollback; no automatic retry invents another operation key.

`backend/database/proposals/create-group-online-session.sql` is an **unapplied review artifact**, not a startup migration. Its static SQL reuses the exact approved-request source, reloads current ownership/memberships/status, checks every selected request, retains request reservations, checks owner/learner overlaps and rejects ambiguous history. It inserts one Online_sessions row with `OUTPUT INSERTED.session_id`, then one bridge and exact membership binding per selected request. No internal commit, status seeding, credit posting or grants are included. The caller owns the transaction; the procedure requires its lock and transaction.

The procedure computes a version-2 canonical fingerprint including sorted request IDs and the exact selected slot mappings. Same-owner/same-payload keys replay the existing session only after fresh authorization and binding checks. Changed payload/owner conflicts. Earlier proposed JavaScript-core hashes are version 1: any preexisting managed operations would require explicit compatibility review, not silent rehashing or data updates. Neither writer has been activated here.

The adapter pins the eventual SQL module to the artifact hash approved after review. The descriptor deliberately has no approved hash today. The SQL artifact has **not** been compiled or executed on SQL Server; mocked execution cannot establish native syntax, metadata normalization, ownership chaining, isolation, encoding or concurrency behavior.

## What remains before real creation

- Review the existing two-table protections and the new procedure on a separate disposable restored copy, under separate future authorization. No such native testing is requested or performed now.
- Verify fresh source metadata and the exact target, then finish all-role production schema compatibility. The candidate target is still intentionally absent from production's accepted stages; merely applying it would make the current app fail closed.
- Review native procedure syntax, metadata/hash normalization, future idempotency compatibility, all failure/concurrency cases and the actual least-privilege application's permissions. Grant only a separately reviewed execution boundary; retain direct-DML denials. No permissions, accounts or certificates are changed by this branch.
- Obtain separate approval for schema/procedure deployment and any missing reference data. Do not execute these artifacts against SAVAGEZA\SQLEXPRESS or the original TIMETOCREDITDB automatically.
- Only after those checks and explicit activation approval, record the approved module hash and open the sessions capability as a reviewed code change. The frontend then uses the existing Create Session/success/retry flow.

## Credits remain separately guarded

Scheduling, approval and joining do not change balances, certify attendance or insert credit transactions. Completion status 6 alone is not proof of attendance or Librarian authorization. Status 8 is only a recorded status, not permission to post again. Existing attendance, certification and creditPosting capabilities remain false; no process-credits endpoint is introduced. Safe settlement still needs the reviewed ledger/attendance model, an explicit Librarian action and durable unique posting identity before any financial writer can be enabled.

## Offline validation scope

The default test suite uses isolated fixtures, SQLite for relational read/eligibility SQL, and a fake SQL driver for the new adapter. Native integration tests remain skipped. Browser checks use synthetic accounts and never open an external meeting URL. The adapter tests exercise permission denial, procedure/schema/signature drift, parameterization, result validation and rollback; they are not SQL Server certification.

Validation completed in this branch: **423 passed, zero failed and 13 native tests skipped** in each of the default and desktop-fixture runs. All seven existing browser suites passed after updating their synthetic status IDs/navigation expectations. The new creation/browser flow passed at desktop and mobile sizes with checkbox selection, lost-response replay and both selected learners viewing/joining the same shared session through My Sessions. Mobile form screenshots were inspected. Syntax, whitespace and both historical/candidate migration artifact consistency checks passed; those migration files, schema-stage acceptance, dependency files and closed capability flags are unchanged.
