# Draft PR #16: integration with main — 27 October 2026

## Branch reconciliation

The inspected `origin/main` is `0bf4988` (PR #15). It includes PR #11 and the existing Phase 7 planning, group application, status mapping and guarded adapter work. Its tree is identical to `fa91b56`, PR #16’s former base. The only main-only commits were merge commits `243da3b` and `0bf4988`; there were no main-only content changes to overwrite.

`main` was merged **into** `phase-7-session-participants` as `3870d53`, without conflicts or a tree change. No commits were discarded or force-pushed. PR #16 can target `main` directly; this is not a merge of PR #16 into main. It must remain draft and unmerged.

The integration follow-up also corrects two read SQL identifiers to the verified participant casing (`dirty.SESSION_ID`, `existing.REQUEST_ID`), removing an assumption about case-insensitive catalog collation. The dormant native test query is aligned too, without running it. A regression test inspects actual emitted list/planning SQL because SQLite alone would accept the incorrect casing.

## Preserved functionality

| Area | Review and isolated evidence |
| --- | --- |
| Authentication, dashboards, routes, navigation, styling | `frontend`, `backend/auth`, `backend/config`, `backend/app.js`, `package.json` and lockfile are identical to current main. Existing four-role unit/API/browser suites remain in place. |
| Volunteer request decisions and planning | Existing approved service/library ownership, membership, approval/rejection, actual Timeslots, checkboxes and multiple approved/unassigned request validation remain. |
| Group session creation core | One generated Online_sessions ID is used for every selected Session_participants row in one modeled transaction. Rollback, revalidation, operation-key replay, duplicate request and owner/learner overlap protection remain covered by API/core/fake-adapter tests. |
| Session access | Lists/counts/details retain four-role library scope, whole-session participant validation, learner ownership, shared eligible joining and joining-window checks. Backup rows never authorize access. |
| Statuses and credits | Numeric status mappings 1–8 are unchanged; scheduling uses 1 and eligible requests use 4. Scheduling/joining/completion do not certify attendance or post credits. |
| Closed production boundaries | `sessions`, attendance and credit capabilities remain false; native approval remains false/hash null; no default reviewed target exists; fixture contracts cannot activate the adapter. Native opt-ins were explicitly unset for these test runs. |

These findings confirm retained application behavior in isolation, not that the new live database is currently supported. The participant schema is deliberately absent from production `detectStage`. With an unmatched live schema, database-dependent login/dashboard/session reads can remain unavailable until full metadata is reviewed. This integration does not relax that guard.

## Verification

- Default full `npm test`: **431 passed, 0 failed, 13 native SQL Server tests skipped** (444 total).
- Historical desktop configuration (`TEST_SCHEMA_STAGE=desktop-bridge-v1`): **431 passed, 0 failed, 13 native tests skipped**. Current session tests explicitly inject the new participant model in both configurations.
- The full test command includes isolated HTTP/API integration, production read queries against SQLite, modeled writer transactions and fake-driver adapter integration. The skipped `test/integration` tests require native SQL Server and were not executed.
- All **eight browser suites passed** on fixture-only apps: general dashboard, Admin writes, sidebar, Librarian, Volunteer, Library User, sessions, and group creation/retry. Group creation covers desktop/mobile, one session/two participants, lost-response replay and both learners’ My Sessions/shared joining link.
- JavaScript syntax, `prepare-session-migration.js --check`, `prepare-session-writer.js --check` and both working/PR diff whitespace checks pass.

## Requirements still blocking production activation

1. Review a full metadata-only export, including backup dependencies and all authentication/library/service/Timeslots/status dependencies. The supplied partial definitions are preserved in `backend/database/contracts/participants-verified-partial.json`; they do not establish the full physical catalog, FK actions/trust, checks/triggers or indexes.
2. Verify default names and SQL expressions, remaining identity seeds/increments, schema names and varchar/database collations. The current inspector records default presence/names and identity flags, not default expressions or seed/increment, so this evidence still needs explicit verification before production contract approval.
3. Establish exact reviewed source and protected target contracts. Keep the fixture-only model out of production admission. Review all roles’ read/reference/history behavior, including the backup table, without using backup rows as participants.
4. Inventory durable protection tables or equivalents. `UQ_Session_Request(SESSION_ID, REQUEST_ID)` prevents repeated pairs but does not prevent the same request being assigned to another session, identify retries or serialize overlapping sessions. Keep the operation/reservation/frozen-context protections; never discard existing protection evidence.
5. Produce and review a source-specific non-destructive deployment. Current participant migration artifacts remain blocked sketches that THROW before DDL. They are not approved to run; historical bridge artifacts must not be applied to this schema.
6. Separately authorize native verification on a disposable restored copy: procedure compilation, generated IDs, preservation, complete rollback, retries, independent-connection duplicate/overlap races and current authorization changes. Native tests are not authorized or completed here.
7. Review the execute-only procedure, exact definition/hash/signature, ownership chain and real app identity’s effective EXECUTE/direct-DML/DDL/impersonation privileges. Supply the reviewed target and separately approve activation only after these checks pass.

No live SQL connection, migration, destructive SQL, certificate setup, backup removal, production activation or PR merge was performed. See [the participant guide](PHASE7_SESSION_PARTICIPANTS.md) for the complete adaptation inventory and deployment restrictions.
