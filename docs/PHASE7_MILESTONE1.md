# Phase 7 Milestone 1: compatibility and migration preparation

Prepared 24 October 2026 (Africa/Johannesburg), from merged main `7780901` (design PR #7), on `phase-7-milestone-1`. Follow [the approved design proposal](PHASE7_DATABASE_DESIGN.md), especially sections 4, 8.1 and 9–11. This milestone implements compatibility, proposes migration artifacts and provides restored-copy tests. It does **not** authorize or execute production SQL changes.

> **25 October 2026 investigation hold:** the user reports pre-existing request/participant relationships and four defaults absent from the historical baseline. The attachment received afterward is the identical 82-column historical export; the newer 86-column source is still pending. It also confirms four historical defaults omitted by the no-default contract assumption. Existing SQL artifacts are not applicable to that variation and must not be executed. Contracts/migrations have not been changed to admit it. See [PHASE7_SCHEMA_RECONCILIATION.md](PHASE7_SCHEMA_RECONCILIATION.md) for the read-only comparison, reuse assessment and review sequence. PR #8 is already merged; investigation corrections require a separate unmerged review.

> **Current desktop access, 26 October:** desktop-bridge-v1 separately supports the verified 19-table bridge schema for existing login/CRUD. See [DESKTOP_SCHEMA_COMPATIBILITY.md](DESKTOP_SCHEMA_COMPATIBILITY.md). This does not authorize or adapt the historical migration; it remains inapplicable to that source.

## Scope and activation

The existing four roles, username/bcrypt login, Windows Authentication, server-side sessions, credential rotation, CSRF, parameterized queries and assigned/registered-library restrictions are preserved. Internal `Operator` and Operators remain; the UI continues to display Librarian. No frontend, theme, sidebar, nested menu, form or table file changes.

All capabilities in `backend/config/phase7.js` are immutable **false**: sessions, attendance, session reporting, package certification, account enrollment and credit posting. An environment variable cannot enable an unfinished workflow. Admin session reporting no longer activates through FK-path discovery. Other roles retain truthful unavailable states. There are no session-writing/joining/attendance/financial endpoints in this milestone, and the Phase 6 request writer leaves new provenance columns NULL until a later approved writer exists.

No reference initialization, ownership backfill, wallet enrollment, opening acknowledgment, starter grant, balance update or credit transfer is included. Starter-credit/funding policy and once-per-request package pricing remain unresolved/provisional as documented in the design. Neither migration nor account approval resolves those business policies. Later milestone implementation, DDL execution, reference initialization, educational activation, opening enrollment and live posting each require separate concrete approval.

## Contracts and expected before/after

| Contract | Tables | Columns | Indexes (objects) | FKs (objects / column pairs) | Checks / triggers |
| --- | --- | --- | --- | --- | --- |
| `baseline-v1` | 17 | 82 | 17 | 24 / 24 | 0 / 0 |
| `session-mvp-v1` | 20 | 130 | 31 | 44 / 49 | 10 / 0 |

`backend/database/contracts/baseline-v1.json` records the supplied 22 October metadata and original contract: columns, actual named PK indexes and FKs, no checks/triggers, and an imposed no-default assumption. **Attachment review correction:** the historical export actually contains four default definitions; baseline-v1 has_default=0 is therefore not faithful to that evidence and requires a separately reviewed correction. It is not silently changed here. The original `admin-schema.json` remains unchanged. Legacy PK storage/sort properties were not supplied and are not invented; legacy index names/keys/uniqueness and enabled status are checked. New indexes have explicit storage/order/filter signatures. Typed datetime columns are validated by exact type and scale, rather than guessing physical storage length. Existing varchar dimensions and identity/computed/nullability remain guarded. The no-default gate remains closed pending evidence-based correction; it must not be mistaken for a verified absence of historical defaults.

`session-mvp-v1.json` is an additive contract layered on the baseline, **not a second unrelated database**. It adds:

- Service_requests: nullable phase7_version and created_at_utc, paired provenance check and request/version and request/service candidate indexes.
- Online_sessions: nullable request_id, phase7_version, starts_at/ends_at datetimeoffset(0), host_started_at_utc/host_ended_at_utc datetime2(3), revision; trusted FKs to both Service_requests and Request_session_agreements, conditional context/time checks and request/schedule index.
- Both membership tables: nullable revoked_at_utc, revoked_by_person_id, revocation_reason; all-null/all-present nonblank checks, Persons revoker FKs and exact membership/library candidate indexes.
- **Only three new tables:** Request_session_agreements (frozen request/service/exact membership/library/terms/price and acceptance), Session_participations (one exact llid or vlid, eligibility only), Session_events (append-only evidence design, actor/interval/reference metadata). Their precise columns, checks, trusted NO ACTION FKs and filtered/supporting indexes are in the contract and SQL artifacts.
- Services: service/owning-vlid candidate index, no new columns.

No Transactions changes and no completion-certificate, account, ledger or reversal tables are installed. Existing columns are never renamed/retyped/dropped during expansion. All legacy added fields remain NULL without UPDATE/default/backfill; historical nullable values are not coerced. Managed conditional checks explicitly prevent SQL UNKNOWN/NULL bypasses. No cascading delete or global status/person/library deduplication index is introduced.

The agreement's structural FKs bind the request/service/owning vlid and both membership IDs to one library. **Structure alone is not operational authorization:** future controlled procedures must also check request.luid against the selected llid, current actor/role/approvals, accepted terms and same-session event/participation references. Those procedures are not implemented or enabled here. INSERT/UPDATE/DELETE on the three new tables is denied to public in the proposal; no session write path is granted. Sysadmin/owner can bypass DENY and must not be the future financial app principal. Immutability and cross-row actor/evidence invariants must be implemented/tested before educational activation; this preparatory schema is not permission to populate it manually.

## Complete-stage detection and read/write guards

`backend/database/stages.js` accepts exactly baseline-v1 or complete session-mvp-v1. Missing/extra tables/columns/index rows/FKs/checks/triggers, wrong types/nullability/defaults/key order/filter, disabled/untrusted constraints/indexes, partial visibility and an unexpected database fail with 503. Disabled unexpected triggers are rejected as well. Partial migrations are never treated as baseline; no "ignore new objects" fallback exists. Account/package/settlement stages from the design remain **unrecognized** until separately reviewed implementations add complete contracts.

Every production identity/repository read holds a READ COMMITTED transaction with the shared transaction-owned application lock across fresh metadata validation and application SELECTs, preventing a reviewed migration/write from changing the stage between those steps. Static internal `/*active:alias*/` directives compile into exact active-membership predicates on the new stage and disappear on the baseline. They are never browser input; values remain SQL parameters. Malformed directives fail closed. No stage is cached in the session. Each existing write transaction still uses SERIALIZABLE and the transaction-owned `TIMETOCREDITAPP:admin-writes` exclusive lock; the same stage guard runs inside that transaction before DML. All previous column/capability/encoding restrictions remain, and no direct balance/session write capability is added.

`inspect-db` remains read-only metadata export with exclusive-create output files. It now hashes CHECK and filtered-index expressions in memory and omits their SQL bodies. The restricted expression parser preserves string values, Boolean grouping/precedence and comparisons; it normalizes harmless parentheses/brackets/keyword case, associative order and SQL Server IN expansion. Unknown expression syntax fails closed. No procedure/trigger/default body, password value, hash, connection secret or application record is exported. New reports declare definition_hash_version 1. The old report lacks the new metadata fields; export fresh rather than editing its JSON to make it pass.

After exporting locally:

```powershell
npm run inspect-db -- --output schema-before-m1.json
npm run check:db-stage -- schema-before-m1.json
```

Do not weaken a contract/parser if the fresh report fails. Review the actual difference first; native engine formatting/dimensions/permissions remain unverified here.

## Revocation coverage and history

An active session-MVP membership requires all three revocation fields NULL, a real library and a consistent person/role record. Partial tuples fail the schema check; transactional helpers also deny them. Baseline behavior is retained on the verified original stage, with no references to nonexistent columns.

| Surface | Compatibility change |
| --- | --- |
| Identity/login/session and library selector | Both member-role UNION branches require active membership on every request. Revoking the last membership denies authentication and ends the session; another active library remains available. Admin/Operators still derive assignments from their own role table. |
| Volunteer services, requests, credits, dashboard | Require the exact active owning vlid. Request EXISTS/count/can_decide and final SQL also require one active requesting membership locally. Another active library/re-registration cannot restore the old vlid's authority. |
| Library User browsing/requests/credits/dashboard | Require own active local membership and the exact active service-owner membership. Final SQL repeats both checks and active duplicate counts. Each llid balance remains separate; no pooling. Legacy nonfinancial requests retain current-library scope, not invented exact historical wallet ownership. |
| Librarian directories/counts/services/decisions | Active local Library Users/Volunteers only; active owner required for service lists/counts and final approval SQL. Cross-library IDs remain denied. Member management stays read-only. |
| Admin users/counts and membership actions | Default active directory/counts and action targets exclude revoked rows. Registration detects active duplicates but reserves every retained number; a new registration creates a new zero wallet without reactivation/transfer. Shared-person edit safety still considers retained memberships. |
| Admin retained history and balances | Services/requests/transactions/balance oversight remains assigned-library scoped, preserving records. Service/balance APIs provide explicit membership-state labels. Historical visibility never authorizes a revoked person. No historical deletion or automatic financial reclassification. |
| Profile/password writes, references/removal | Member-role transaction guards require an active membership. Metadata-driven reference checks include the new agreement/participation FKs and retained records. Zero/unreferenced removal rules and shared-person protections remain. |

No Admin deactivation UI is added in preparation. Once columns exist, enforcement is unconditional even with all new features disabled. Drain all old workers before schema expansion; an old endpoint/worker must not ignore the columns. Downgrading to Phase 6 after revocation exists would restore invalid access and is prohibited.

## SQL artifacts and review workflow

`migrations/phase7-session-mvp/001-up.sql` proposes nullable additions, three empty tables, keys/indexes/trusted checks/FKs and denied new-table DML. `001-down-empty-only.sql` is the dependency-reversed empty-only proposal. Both are generated from the checked-in session contract by a **filesystem-only** generator:

```powershell
npm run prepare:session-sql
node scripts/prepare-session-migration.js --check
```

No SQL connection is opened by these commands, app startup, npm install, `npm run check` or ordinary `npm test`. There is no production migration runner/startup hook. Do not paste either artifact into a live query window: it deliberately refuses execution without a caller-owned transaction, explicit session approval context and the exclusive application lock. The required caller validates exact before-stage metadata, executes the batch, validates exact after-stage metadata **inside the same transaction**, then decides commit/rollback. Scripts themselves contain no COMMIT and are not independently self-validating deployment tools. The approval context is an interlock, not proof that the owner approved a production change.

Use the restored-copy harness below for testing. Any future production execution wrapper, target, scripts, grants, maintenance window and backup must be concretely reviewed/approved first. Do not initialize Statuses or Transaction_types as part of either script; future reference insert-only deltas have their own approval.

## Windows backup, restore and preflight procedure

1. Obtain a fresh metadata export from the actual laptop and compare with the reviewed baseline. Read-only preflight checks SQL Server/Express version, compatibility, actual reference-name ambiguity, duplicate memberships, null/negative/overflow-prone balances, metadata/DDL permissions and Windows ODBC/zone support. Keep record-level results local; share only non-sensitive metadata/aggregate findings.
2. Before any separately approved schema execution, the database owner prepares a verified **COPY_ONLY full backup with CHECKSUM** at an approved private path, using the existing backup policy. Record the backup timestamp, source instance/version, recovery model, restore-point/log-chain availability, capacity and recovery estimate. RESTORE VERIFYONLY is insufficient: rehearse an actual restore. Do not change the recovery model or claim a log/tail chain exists on a SIMPLE-recovery Express database.
3. Restore onto a **separate disposable SQL Server instance**, with the database named TIMETOCREDITDB to satisfy the app guard. Use separate data/log paths and RESTORE WITH MOVE as appropriate; never WITH REPLACE against the live instance/files. Confirm the connection points to the copy and restrict its credentials/network. Treat restored personal data/backups as private; discard the copy after tests.
4. On that copy, confirm a Windows principal with VIEW DEFINITION and migration/test DDL rights. The later app should use a separate restricted Windows principal; do not give it sysadmin/db_owner for financial activation. Check SQL Server 2016+ (major >=13), compatibility >=130 and sufficient disk/log space/maintenance duration. Existing request timeouts can fail large-copy rehearsals; a timeout is a failed/uncertain attempt requiring rollback/metadata inspection, not permission to skip validation.
5. Read-only diagnostics (no reference records or application rows):

```sql
SELECT SERVERPROPERTY('ServerName') AS server_name,
       SERVERPROPERTY('ProductVersion') AS product_version,
       SERVERPROPERTY('Edition') AS edition, DB_NAME() AS database_name;
SELECT compatibility_level,recovery_model_desc FROM sys.databases WHERE name=DB_NAME();
SELECT name,current_utc_offset FROM sys.time_zone_info WHERE name=N'South Africa Standard Time';
SELECT HAS_PERMS_BY_NAME(DB_NAME(),'DATABASE','VIEW DEFINITION') AS can_view_definition;
```

6. Pause/drain application traffic for a rehearsal/deployment; verify no older worker remains. Never use production application records as fixtures or guess historical ownership. Copy tests below roll back all their schema/data work; test inserts can consume identity values despite rollback, so the copy remains disposable.

## Opt-in restored-copy tests (not run in this cloud)

These tests execute SQL only after deliberate local opt-in and target verification. They reject the known live `LAPTOP-PK6NTIG6\SQLEXPRESS` instance even if opt-in is set. They require an exact expected actual server name and a database-level marker. Set the marker **only after independently verifying the separate disposable instance**; this statement is not part of migration or application startup:

```sql
-- Disposable restored copy ONLY; never the real laptop database.
EXEC sys.sp_addextendedproperty @name=N'TIMETOCREDITAPP_DISPOSABLE_COPY',
  @value=N'phase7-milestone-1-disposable';
```

In a separate PowerShell terminal, supply your real copy host/instance (the following names are examples, not credentials):

```powershell
$env:DB_SERVER = 'COPYHOST'
$env:DB_INSTANCE = 'PHASE7TEST'
$env:DB_NAME = 'TIMETOCREDITDB'
$env:DB_ODBC_DRIVER = 'ODBC Driver 18 for SQL Server'
# Keep encryption/certificate settings appropriate for the copy; Windows Authentication remains mandatory.
$env:PHASE7_COPY_SERVER = 'COPYHOST\PHASE7TEST' # must match SERVERPROPERTY('ServerName')
$env:PHASE7_SQL_COPY_TESTS = 'I_APPROVE_DISPOSABLE_COPY_TESTS'
npm run test:sql-copy
Remove-Item Env:PHASE7_SQL_COPY_TESTS
Remove-Item Env:PHASE7_COPY_SERVER
# Close this terminal to discard its copy-only DB configuration before normal local work.
```

`test/integration/session-migration.test.js` verifies the opt-in/server/marker, begins a SERIALIZABLE transaction, takes the same exclusive lock, checks baseline metadata, applies up, checks the full session contract, hashes original-column rows on SQL Server (only digests/counts leave the server), exercises typed native datetimeoffset/GUID/binary bindings, applies empty down, checks baseline and rolls everything back. Further cases test injected expansion failure, NULL-bypass checks, cross-library agreement FK denial, participation XOR checks, partial-migration rejection, data-bearing down refusal and disabled-check rejection. Synthetic records and error tests run only inside disposable-copy transactions. They do not initialize real reference data, migrate historical ownership, or create financial structures.

Capture restricted before/after metadata, artifact SHA-256 checksums, test output, original-record fingerprint comparison, errors/rollback outcome, executor/server/version, backup/restore evidence and duration. Never capture application rows, password values, SQL definitions containing secrets or meeting links. Native success is required before any production approval; mocked SQL and browser fixtures cannot prove T-SQL execution, engine formatting, msnodesqlv8 behavior or Windows permissions.

## Failure and rollback rules

- The proposed up migration is deliberately not a silent rerun. Unexpected/mixed schema stops before DDL. Inspect an uncertain result; do not guess whether a previous transaction committed.
- On any before/after validation failure, constraint error, timeout or injected failure, roll back the caller transaction and re-inspect using a fresh connection before resuming traffic. Preserve the error/manifest privately. Rollback failure is an unknown outcome, not evidence that nothing changed.
- Empty down requires all three new tables empty and **every added old-table column NULL**, including request provenance and revocations, with no dependent/unknown objects. It preserves every original table/column/row and legitimate old-feature writes made after expansion. Do not clear fields/delete evidence to force it through. Unknown external dependencies cause refusal or transactional failure/rollback, never cascade deletion.
- Once managed requests, agreement/consent, sessions/evidence or revocation exists, disable unfinished features and forward-fix while retaining schema/history/authorization. No old Phase 6 reader is a safe fallback after revocation. Feature switches never disable ownership/revocation enforcement.
- Database corruption/disaster requires the owner's separately approved, rehearsed restore/log recovery plan and explicit data-loss window. An old backup must not overwrite later legitimate work casually. No financial reversal is needed here because posting never activates; later financial rollback rules remain those of the design.

## Validation and dependency status

Automated/API tests cover baseline/new complete stages, missing/extra/partial metadata, definitions/NULL restrictions, active membership reads and final SQL writes, role/library boundaries, profile/password behavior, retained Admin references/history, re-registration and closed session features. Browser regression commands cover all existing CRUD, approvals/requests, reports, menu/submenu actions, header Logout, hidden-scrollbar scrolling, hamburger/open/close/outside/Escape, theme and desktop/mobile layouts. SQL-copy tests default to skipped; report them separately from passing fixture tests.

The inherited production audit still reports **two high** findings: @azure/identity and @azure/msal-node, [GHSA-xcx6-jx8p-x3h5](https://github.com/advisories/GHSA-xcx6-jx8p-x3h5). The unchanged chain is mssql@12.7.11 → tedious@20.3.8 → @azure/identity@4.14.0 → @azure/msal-node@6.0.1. Patched MSAL 7.1.0+ is outside the current Azure Identity MSAL 6 range. Refreshed `npm audit fix --dry-run --ignore-scripts --json` proposes 0 added/changed/removed packages and retains both findings despite npm's fixAvailable flag. No compatible automatic remediation was demonstrated. Windows Authentication/native msnodesqlv8 usage is context, not a vulnerability exemption. No force/override/dependency or lockfile change is bundled; review a supported upstream update separately with native/all-role regressions before financial production activation.

Outstanding approvals/evidence: fresh actual metadata and local data-quality review; successful Windows/native restored-copy rehearsals; review of exact scripts/constraints/permissions/backups and maintenance/rollback plan; separate production migration authorization. Later session/attendance implementation and educational activation, reference initialization, funding/pricing decisions, enrollment and posting remain outside Milestone 1. PR #8 has since merged; keep the schema-variation follow-up Draft and unmerged until reviewed.


### Cloud validation recorded for this milestone

- JavaScript syntax checks and migration-artifact drift/whitespace checks passed.
- Automated suite: **272 passed, 0 failed; 9 native SQL-copy tests skipped**, requiring the Windows procedure above. These are fixture/HTTP/metadata-validation results, not native database certification.
- All six existing Chromium suites passed: Admin read/report (2 viewports), Admin writes (2), sidebar (5), Librarian (5), Volunteer (5), Library User (5). Role suites cover 1440×900, 1366×600, 390×640, 320×568 and 844×390; Admin read/write suites include desktop and mobile. Desktop Librarian and mobile Library User navigation screenshots were also inspected. All screenshots contain synthetic fixture data and are local test artifacts.
- Production audit and audit-fix dry run retain the two high findings described above; dependency/lockfile unchanged.
- **No native SQL test, DDL, real database mutation, reference initialization, backfill, wallet enrollment or credit posting was executed.** Approval to execute any real migration remains outstanding.
